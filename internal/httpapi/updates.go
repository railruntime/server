package httpapi

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
	"github.com/railruntime/server/internal/bench"
	"github.com/railruntime/server/internal/layout"
	"github.com/railruntime/server/internal/throttle"
)

// Server distributes invalidations within the one local server process.
// A slow browser can have at most one pending message. A broader refresh
// covers every change when two different topics arrive before the next read.
type Server struct {
	observations     chan trainObservation
	observationDrops atomic.Uint64
	groups           sync.Map // saved consist ID -> *decoderGroup
	historyDrops     atomic.Uint64
	history          chan historyEvent
	HandheldKey      string
	Devices          bench.Fleet
	detectors        sync.Map // layout ID -> *layout.Detectors
	placement        sync.Mutex
	simulator        throttle.Simulator
	http.Handler
	mu      sync.Mutex
	clients map[chan string]bool
}

func (s *Server) publish(topic string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for ch, admin := range s.clients {
		if topic == "activity" && !admin {
			continue
		}
		next := topic
		select {
		case pending := <-ch:
			if pending != topic {
				next = "all"
			}
		default:
		}
		ch <- next
	}
}

func (s *Server) RunTestTrain(ctx context.Context) {
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			changed := false
			s.detectors.Range(func(_, v any) bool {
				if v.(*layout.Detectors).TickTrain(now) {
					changed = true
				}
				return true
			})
			if changed {
				s.publish("detection")
			}
		}
	}
}

func (s *Server) SimulationChanged() { s.publish("simulation") }

type writeResult struct {
	http.ResponseWriter
	status int
}

func (w *writeResult) WriteHeader(status int) {
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (s *Server) mutation(app http.Handler, w http.ResponseWriter, r *http.Request) {
	out := &writeResult{ResponseWriter: w}
	app.ServeHTTP(out, r)
	if out.status < 200 || out.status >= 300 {
		return
	}
	if id, ok := strings.CutPrefix(r.URL.Path, "/api/consists/"); ok && (r.Method == "PUT" || r.Method == "DELETE") {
		s.simulator.InvalidateConsist(id)
	}
	switch {
	case r.URL.Path == "/api/layout/trace":
		return // A read-only preview of an unsaved drawing.
	case r.URL.Path == "/api/layout/hub" || r.URL.Path == "/api/layout/train" || r.URL.Path == "/api/layout/detection" || r.URL.Path == "/api/layout/turnout" || r.URL.Path == "/api/layout/route":
		s.publish("detection")
	case r.URL.Path == "/api/layout/plan":
		s.publish("plan")
	case strings.HasPrefix(r.URL.Path, "/api/economy/"):
		s.SimulationChanged()
	case strings.HasPrefix(r.URL.Path, "/api/freight"):
		s.publish("freight")
	default:
		s.publish("railroad")
	}
}

type session struct {
	identity account
	expiry   time.Time
	revoked  chan struct{}
}

func (s *Server) updates(w http.ResponseWriter, r *http.Request, login session) {
	scheme := "http://"
	if r.TLS != nil {
		scheme = "https://"
	}
	if !strings.EqualFold(r.Header.Get("Origin"), scheme+r.Host) {
		send(w, 403, "Same-origin browser required.")
		return
	}
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithDeadline(r.Context(), login.expiry)
	defer cancel()
	ctx = conn.CloseRead(ctx)
	events := make(chan string, 1)
	events <- "all"
	s.mu.Lock()
	s.clients[events] = login.identity.Role == "admin"
	s.mu.Unlock()
	defer func() { s.mu.Lock(); delete(s.clients, events); s.mu.Unlock() }()
	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()
	for {
		var topic string
		select {
		case <-login.revoked:
			return
		case <-ctx.Done():
			return
		case <-heartbeat.C:
		case topic = <-events:
			if topic == "rfid" && login.identity.Role == "viewer" {
				continue
			}
		}
		op, stop := context.WithTimeout(ctx, 5*time.Second)
		if topic == "" {
			err = conn.Ping(op)
		} else {
			err = conn.Write(op, websocket.MessageText, []byte(topic))
		}
		stop()
		if err != nil {
			return
		}
	}
}
