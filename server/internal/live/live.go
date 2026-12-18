// Package live tells open browser tabs that something changed, and knows who is here now.
//
// An event carries no content, only "look again". The tab then fetches what is new, so a
// missed event loses nothing: a tab also looks again each time it connects.
//
// Everything is in memory, which is right for one server. With more than one,
// Postgres LISTEN/NOTIFY can carry the events between them.
package live

import (
	"sync"
	"time"
)

// Event is one nudge.
type Event struct {
	Type string `json:"type"`          // notebook | match | presence | vault | read | badge
	Ref  string `json:"ref,omitempty"` // the notebook it is about
}

const (
	maxTabs = 8  // per person
	buffer  = 16 // events that may wait for a slow tab
)

// Hub holds the open tabs. A nil Hub works and does nothing.
type Hub struct {
	// Grace is how long someone still counts as here after the last tab closes, so a reload doesn't show.
	Grace time.Duration
	// OnChange is called when a person arrives or leaves. Set it before the first Join.
	OnChange func(userID string, here bool)

	mu     sync.Mutex
	people map[string]*person
	closed bool
}

type person struct {
	tabs    map[chan Event]bool
	leaving *time.Timer
}

// New returns an empty hub.
func New() *Hub { return &Hub{Grace: 6 * time.Second, people: map[string]*person{}} }

// Join adds a tab. The channel closes when the tab must go. Call leave when the tab is gone.
func (h *Hub) Join(userID string) (events <-chan Event, leave func(), ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	p := h.people[userID]
	if h.closed || p != nil && len(p.tabs) >= maxTabs {
		return nil, nil, false
	}
	if p == nil {
		p = &person{tabs: map[chan Event]bool{}}
		h.people[userID] = p
		h.changed(userID, true)
	}
	if p.leaving != nil {
		p.leaving.Stop()
		p.leaving = nil
	}
	ch := make(chan Event, buffer)
	p.tabs[ch] = true
	return ch, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		h.drop(userID, p, ch)
	}, true
}

// drop removes a tab. After the last one, the person leaves when the grace time is over.
func (h *Hub) drop(userID string, p *person, ch chan Event) {
	if !p.tabs[ch] {
		return
	}
	delete(p.tabs, ch)
	close(ch)
	if len(p.tabs) > 0 || h.closed {
		return
	}
	var t *time.Timer
	t = time.AfterFunc(h.Grace, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if p.leaving == t { // nobody came back in the meantime
			delete(h.people, userID)
			h.changed(userID, false)
		}
	})
	p.leaving = t
}

func (h *Hub) changed(userID string, here bool) {
	if h.OnChange != nil {
		go h.OnChange(userID, here)
	}
}

// Send nudges every tab of a person.
func (h *Hub) Send(userID string, e Event) {
	if h == nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	p := h.people[userID]
	if p == nil {
		return
	}
	for ch := range p.tabs {
		select {
		case ch <- e:
		default:
			h.drop(userID, p, ch) // too slow: it connects again and catches up
		}
	}
}

// Kick closes every tab of a person.
func (h *Hub) Kick(userID string) {
	if h == nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if p := h.people[userID]; p != nil {
		for ch := range p.tabs {
			h.drop(userID, p, ch)
		}
	}
}

// Here tells if a person has qpid open.
func (h *Hub) Here(userID string) bool {
	if h == nil {
		return false
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.people[userID] != nil
}

// Everyone returns the ids of all people who have qpid open.
func (h *Hub) Everyone() []string {
	out := []string{}
	if h == nil {
		return out
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for id := range h.people {
		out = append(out, id)
	}
	return out
}

// Close ends every connection, so that the server can stop.
func (h *Hub) Close() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = true
	for id, p := range h.people {
		for ch := range p.tabs {
			h.drop(id, p, ch)
		}
	}
}
