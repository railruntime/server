package layout

import "strings"

// Ports are local to a plan revision. Segment i has ports 2*i (A) and
// 2*i+1 (B). Crossing paths and operational pins never create ports.
type Turnout struct {
	ID       string `json:"id,omitempty"`
	Name     string `json:"name"`
	Common   int    `json:"common"`
	Through  int    `json:"through"`
	Branch   int    `json:"branch"`
	Position string `json:"position"`
}

type TraceRequest struct {
	Drawing Drawing `json:"drawing"`
	Start   *int    `json:"start"`
}
type Trace struct {
	Entries  []int  `json:"entries"`
	Segments []int  `json:"segments"`
	End      int    `json:"end"`
	Reason   string `json:"reason"`
	Turnout  string `json:"turnout,omitempty"`
}

type topology struct {
	next    map[int]int
	stops   map[int]string
	blocked map[int]string
}

func (d Drawing) topology() (topology, error) {
	graph := topology{make(map[int]int), make(map[int]string), make(map[int]string)}
	joints := make(map[Point][]int)
	for i, s := range d.Segments {
		joints[s.A] = append(joints[s.A], 2*i)
		joints[s.B] = append(joints[s.B], 2*i+1)
	}
	for _, ports := range joints {
		switch len(ports) {
		case 1:
			graph.stops[ports[0]] = "end"
		case 2:
			graph.next[ports[0]] = ports[1]
			graph.next[ports[1]] = ports[0]
		default:
			for _, p := range ports {
				graph.stops[p] = "junction"
			}
		}
	}
	names := map[string]bool{}
	assigned := map[Point]bool{}
	for _, t := range d.Turnouts {
		name := strings.ToLower(strings.TrimSpace(t.Name))
		if name == "" || !valid(t.Name, 48) || names[name] {
			return graph, Invalid("Give each turnout a unique name up to 48 characters.")
		}
		names[name] = true
		if t.Common < 0 || t.Common >= len(d.Segments)*2 || t.Common == t.Through || t.Common == t.Branch || t.Through == t.Branch {
			return graph, Invalid("Choose three distinct turnout legs.")
		}
		segment := d.Segments[t.Common/2]
		joint := segment.A
		if t.Common%2 == 1 {
			joint = segment.B
		}
		ports := joints[joint]
		if assigned[joint] || len(ports) != 3 {
			return graph, Invalid("Each turnout needs a separate three-way joint.")
		}
		for _, p := range ports {
			if p != t.Common && p != t.Through && p != t.Branch {
				return graph, Invalid("All three turnout legs must meet at one endpoint.")
			}
		}
		assigned[joint] = true
		active, blocked := t.Through, t.Branch
		switch t.Position {
		case "normal":
		case "reverse":
			active, blocked = blocked, active
		default:
			return graph, Invalid("Select normal or reverse for each turnout.")
		}
		graph.next[t.Common] = active
		graph.next[active] = t.Common
		graph.stops[blocked] = "blocked"
		graph.blocked[blocked] = t.Name
	}
	return graph, nil
}

// Trace follows a directed path without reversing or throwing any switches.
func (r TraceRequest) Trace() (Trace, error) {
	var out Trace
	if r.Start == nil || *r.Start < 0 || *r.Start >= 2*len(r.Drawing.Segments) {
		return out, Invalid("Select a starting track endpoint.")
	}
	if err := r.Drawing.validateGeometry(); err != nil {
		return out, err
	}
	graph, err := r.Drawing.topology()
	if err != nil {
		return out, err
	}
	seen := make(map[int]bool)
	for port := *r.Start; ; {
		if seen[port] {
			out.Reason = "loop"
			return out, nil
		}
		seen[port] = true
		out.Entries = append(out.Entries, port)
		out.Segments = append(out.Segments, port/2)
		out.End = port ^ 1
		next, ok := graph.next[out.End]
		if !ok {
			out.Reason = graph.stops[out.End]
			out.Turnout = graph.blocked[out.End]
			return out, nil
		}
		port = next
	}
}
