package throttle

import (
	"slices"
	"time"
)

func routeUnits(id string, c *cab) []string {
	if c == nil {
		return nil
	}
	if len(c.Units) == 0 {
		return []string{id}
	}
	ids := make([]string, 0, len(c.Units))
	for _, u := range c.Units {
		ids = append(ids, u.ID)
	}
	return ids
}

// PlacementUnits snapshots the locomotive IDs while the caller owns the cab.
func (s *Simulator) PlacementUnits(id string, actor Controller) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.canPlace(id, actor) {
		return nil
	}
	return routeUnits(id, s.cabs[id])
}

// CanPlace checks the same controller identity as the drive controls without
// extending its lease. Only a cab, never an individual consist member, drives.
func (s *Simulator) CanPlace(id string, actor Controller) bool {
	return len(s.PlacementUnits(id, actor)) > 0
}
func (s *Simulator) canPlace(id string, actor Controller) bool {
	c := s.cabs[id]
	now := time.Now()
	return c != nil && c.parent == nil && c.Owner != "" && c.driver == actor && actor.active(now) && now.Before(c.deadline) && c.Connected && !c.Emergency && !c.Reverse && c.Speed == 0 && c.Target == 0
}

// RouteSpeed samples actual signed speed without renewing the cab or advancing
// its momentum clock. A boundary stops only motion toward that end of the path.
func (s *Simulator) RouteSpeed(id string, units []string, boundary int) (int, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.cabs[id]
	now := time.Now()
	if c == nil || c.parent != nil || c.Owner == "" || !c.Connected || c.Emergency || !now.Before(c.deadline) || !c.driver.active(now) {
		return 0, false
	}
	if !slices.Equal(units, routeUnits(id, c)) {
		return 0, false
	}
	direction := 1
	if c.Reverse {
		direction = -1
	}
	if boundary == direction && (c.Speed != 0 || c.Target != 0) {
		c.aim(0, now)
		c.Speed = 0
		for _, u := range c.children {
			u.Speed = 0
		}
		c.event(c.Owner, "boundary")
		c.Revision++
		return 0, true
	}
	return direction * c.Speed, false
}
