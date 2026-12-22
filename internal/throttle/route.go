package throttle

import "time"

// CanPlace checks the same controller identity as the drive controls without
// extending its lease. Only a cab, never an individual consist member, drives.
func (s *Simulator) CanPlace(id string, actor Controller) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.cabs[id]
	now := time.Now()
	return c != nil && c.parent == nil && c.Owner != "" && c.driver == actor && actor.active(now) && now.Before(c.deadline) && c.Connected && !c.Emergency && !c.Reverse && c.Speed == 0 && c.Target == 0
}

// RouteSpeed samples actual signed speed without renewing the cab or advancing
// its momentum clock. A boundary stops only motion toward that end of the path.
func (s *Simulator) RouteSpeed(id string, boundary int) (int, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.cabs[id]
	now := time.Now()
	if c == nil || c.parent != nil || c.Owner == "" || !c.Connected || c.Emergency || !now.Before(c.deadline) || !c.driver.active(now) {
		return 0, false
	}
	direction := 1
	if c.Reverse {
		direction = -1
	}
	if boundary == direction && (c.Speed != 0 || c.Target != 0) {
		c.Target, c.Speed = 0, 0
		c.Revision++
		return 0, true
	}
	return direction * c.Speed, false
}
