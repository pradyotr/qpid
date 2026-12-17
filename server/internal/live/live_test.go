package live

import (
	"testing"
	"time"
)

func TestHub(t *testing.T) {
	h := New()
	h.Grace = 30 * time.Millisecond
	changes := make(chan bool, 10)
	h.OnChange = func(_ string, here bool) { changes <- here }

	one, leaveOne, _ := h.Join("a")
	two, leaveTwo, _ := h.Join("a")
	if !<-changes || !h.Here("a") || h.Here("b") || len(h.Everyone()) != 1 {
		t.Fatal("a must be here, and b not")
	}
	h.Send("a", Event{Type: "notebook", Ref: "x"})
	h.Send("b", Event{Type: "notebook"})
	if e := <-one; e.Ref != "x" {
		t.Fatalf("got %+v", e)
	}
	if e := <-two; e.Ref != "x" {
		t.Fatalf("got %+v", e)
	}

	// A reload: the last tab closes and a new one opens at once. Nobody notices.
	leaveOne()
	leaveTwo()
	leaveTwo() // twice is harmless
	_, leave, _ := h.Join("a")
	time.Sleep(60 * time.Millisecond)
	if len(changes) != 0 || !h.Here("a") {
		t.Fatal("a reload must not look like leaving")
	}
	leave()
	if <-changes || h.Here("a") {
		t.Fatal("a must be gone")
	}

	// A tab that doesn't read is closed, and so is a kicked one.
	slow, _, _ := h.Join("a")
	for range buffer + 1 {
		h.Send("a", Event{})
	}
	for range slow {
	}
	kicked, _, _ := h.Join("a")
	h.Kick("a")
	if _, open := <-kicked; open {
		t.Fatal("the kicked tab is still open")
	}
	var none *Hub
	none.Send("a", Event{})
	if none.Here("a") {
		t.Fatal("a nil hub has nobody")
	}
}
