// SPDX-License-Identifier: AGPL-3.0-only
package bench

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Sample struct {
	Levels    []int  `json:"levels,omitempty"`
	Functions *uint8 `json:"functions,omitempty"`
	Boot      uint64 `json:"boot,string"`
	Seq       uint64 `json:"seq,string"`
	Demand    int    `json:"demand"`
	Motion    int    `json:"motion"`
	Trip      bool   `json:"trip"`
}
type Counters struct {
	TX           *uint32 `json:"tx"`
	RX           *uint32 `json:"rx"`
	Watchdog     uint32  `json:"watchdog"`
	Rejected     uint32  `json:"rejected"`
	StorageError bool    `json:"storageError"`
	Dropped      uint32  `json:"dropped"`
}
type Observation struct {
	Journal     string   `json:"journal,omitempty"`
	Control     *Control `json:"control,omitempty"`
	Instance    string   `json:"instance"`
	Ready       bool     `json:"ready"`
	Trip        bool     `json:"trip"`
	Link        string   `json:"link"`
	Age         *int     `json:"age,omitempty"`
	Sample      *Sample  `json:"sample"`
	Diagnostics struct {
		Decoder Counters `json:"decoder"`
		Cab     Counters `json:"cab"`
	} `json:"diagnostics"`
}
type Status struct {
	Device  string       `json:"device"`
	Online  bool         `json:"online"`
	Reading *Observation `json:"reading"`
}
type Monitor struct {
	key           []byte
	url           string
	client        http.Client
	device        string
	mu            sync.Mutex
	current       *Observation
	fresh         bool
	last, expires time.Time
	instance      string
	boot, seq     uint64
}

func New(key, port string) (*Monitor, error) {
	if key == "" {
		return nil, nil
	}
	raw, err := hex.DecodeString(key)
	if err != nil || len(raw) != 32 || hex.EncodeToString(raw) != key {
		return nil, errors.New("RAILRUNTIME_BENCH_KEY requires 64 lowercase hex characters")
	}
	if port == "" {
		port = "8765"
	}
	n, err := strconv.ParseUint(port, 10, 16)
	if err != nil || n == 0 {
		return nil, errors.New("invalid RAILRUNTIME_BENCH_PORT")
	}
	id := sha256.Sum256(raw)
	return &Monitor{key: raw, device: hex.EncodeToString(id[:16]), url: fmt.Sprintf("http://127.0.0.1:%d/observation", n),
		client: http.Client{Timeout: 450 * time.Millisecond, Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}

func (m *Monitor) poll(ctx context.Context) *Observation {
	challenge := make([]byte, 16)
	if _, err := rand.Read(challenge); err != nil {
		return nil
	}
	nonce := hex.EncodeToString(challenge)
	req, err := http.NewRequestWithContext(ctx, "GET", m.url, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("X-Rail-Challenge", nonce)
	res, err := m.client.Do(req)
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 8193))
	if err != nil || len(data) > 8192 {
		return nil
	}
	proof, err := hex.DecodeString(res.Header.Get("X-Rail-Proof"))
	mac := hmac.New(sha256.New, m.key)
	mac.Write([]byte(nonce))
	mac.Write(data)
	if err != nil || !hmac.Equal(mac.Sum(nil), proof) {
		return nil
	}
	var o Observation
	if json.Unmarshal(data, &o) != nil || len(o.Instance) != 32 {
		return nil
	}
	if c := o.Control; c != nil && c.PeerControl {
		suffix := m.device[:11]
		if c.DecoderID != "D"+suffix || c.HandheldID != "T"+suffix || c.GatewayID != "W"+suffix {
			return nil
		}
	}
	return &o
}

// The first receipt sets the deadline. Polling the same sample never extends it.
func (m *Monitor) update(o *Observation, now time.Time) []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var events []string
	old := m.current
	if o == nil {
		if old != nil {
			events = append(events, "Bench disconnected")
		}
		m.current = nil
		return events
	}
	if m.instance != o.Instance {
		m.instance = o.Instance
		m.boot, m.seq = 0, 0
		old = nil
		events = append(events, "Bench started")
	} else if old == nil {
		events = append(events, "Bench reconnected")
	}
	// Observing an existing browser owner after a gap never reinstates
	// control. A handheld can continue independently while the server is down.
	if c := o.Control; c != nil && c.Owner == "web" {
		c.Recovery = old == nil || !old.Ready || old.Control == nil || old.Control.Recovery || now.Sub(m.last) >= 2*time.Second
		if c.Recovery && (old == nil || old.Control == nil || !old.Control.Recovery) {
			events = append(events, "Web supervision interrupted · stop required")
		}
	}
	d := o.Diagnostics.Decoder
	if d.StorageError && (old == nil || !old.Diagnostics.Decoder.StorageError) {
		events = append(events, "Storage failure")
	}
	if o.Trip && (old == nil || !old.Trip) {
		events = append(events, "Decoder trip")
	}
	if old != nil {
		if a, b := old.Control, o.Control; a != nil && b != nil {
			if b.State == "uncertain" && a.State != "uncertain" {
				events = append(events, "Command outcome uncertain")
			}
			if b.State == "inhibited" && a.State != "inhibited" {
				events = append(events, "Cab reports inhibition")
			}
			if a.Owner != b.Owner || a.Actor != b.Actor {
				if b.Owner == "none" {
					events = append(events, "Control ended")
				} else {
					events = append(events, "Control · "+ControllerLabel(b.Actor))
				}
			}
			if a.Requester != b.Requester && b.Requester != "" {
				events = append(events, "Control requested · "+ControllerLabel(b.Requester))
			}
			if a.Reserved != b.Reserved && b.Reserved != "" {
				events = append(events, "Transfer reserved · "+ControllerLabel(b.Reserved))
			}
		}
		prev := old.Diagnostics.Decoder
		if old.Trip && o.Ready && !o.Trip {
			events = append(events, "Trip cleared")
		}
		if d.Watchdog > prev.Watchdog {
			events = append(events, "Watchdog stop")
		}
		if d.Rejected > prev.Rejected {
			events = append(events, "Command rejected")
		}
		if old.Link != o.Link {
			events = append(events, "Radio mode · "+o.Link)
		}
	}
	s := o.Sample
	valid := o.Ready && !d.StorageError && s != nil && o.Age != nil && *o.Age >= 0 && *o.Age < 2000 &&
		s.Boot > 0 && s.Seq > 0 && s.Motion >= 0 && s.Motion <= 2 && s.Demand >= -1000 && s.Demand <= 1000
	switch {
	case !valid || s.Boot < m.boot || (s.Boot == m.boot && s.Seq < m.seq):
		o.Sample = nil
	case s.Boot == m.boot && s.Seq == m.seq:
		o.Sample = nil
		if old != nil {
			o.Sample = old.Sample
		}
	default:
		if m.boot != 0 && s.Boot != m.boot {
			events = append(events, "Decoder rebooted")
		}
		m.boot, m.seq = s.Boot, s.Seq
		m.expires = now.Add(time.Duration(2000-*o.Age) * time.Millisecond)
	}
	if old != nil {
		fresh := o.Sample != nil && now.Before(m.expires)
		if fresh != m.fresh {
			if fresh {
				events = append(events, "Telemetry restored")
			} else {
				events = append(events, "Telemetry lost")
			}
		}
		if fresh && m.fresh && old.Sample != nil && old.Sample.Motion != o.Sample.Motion {
			if o.Sample.Motion == 1 {
				events = append(events, "Reported stationary")
			} else if o.Sample.Motion == 2 {
				events = append(events, "Reported moving")
			}
		}
	}
	m.fresh = o.Sample != nil && now.Before(m.expires)
	o.Age = nil
	m.current = o
	m.last = now
	return events
}

func (m *Monitor) Status(now time.Time) Status {
	if m == nil {
		return Status{}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	status := Status{Device: m.device}
	if m.current == nil || now.Sub(m.last) >= 2*time.Second {
		return status
	}
	o := *m.current
	if !now.Before(m.expires) {
		o.Sample = nil
	}
	status.Online = true
	status.Reading = &o
	return status
}

func (m *Monitor) Run(ctx context.Context, db *pgxpool.Pool) {
	go m.reconcile(ctx, db)
	tick := time.NewTicker(500 * time.Millisecond)
	defer tick.Stop()
	for {
		start := time.Now()
		o := m.poll(ctx)
		if ctx.Err() != nil {
			return
		}
		events := m.update(o, start)
		if o != nil && o.Ready && o.Control != nil && o.Control.ProfileID != nil &&
			!o.Trip && o.Control.State != "uncertain" && (o.Control.Owner == "none" || o.Control.Demand == 0) {
			syncCtx, cancel := context.WithTimeout(ctx, 400*time.Millisecond)
			m.syncProfile(syncCtx, db, o)
			cancel()
		}
		if len(events) > 0 {
			save, cancel := context.WithTimeout(ctx, time.Second)
			err := recordAt(save, db, m.device, events, start)
			cancel()
			if err != nil {
				log.Printf("bench history: %v", err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// RecordEvents keeps the same bounded history for observations and registration changes.
func RecordEvents(ctx context.Context, db interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}, device string, events []string) error {
	return recordAt(ctx, db, device, events, time.Now())
}
func recordAt(ctx context.Context, db interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}, device string, events []string, observed time.Time) error {
	_, err := db.Exec(ctx, `INSERT INTO bench_event(device,message,observed) SELECT $1,unnest($2::text[]),$3`, device, events, observed)
	if err == nil {
		_, err = db.Exec(ctx, `DELETE FROM bench_event WHERE device=$1 AND id IN (SELECT id FROM bench_event WHERE device=$1 ORDER BY id DESC OFFSET 100)`, device)
	}
	return err
}
