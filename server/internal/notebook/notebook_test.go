package notebook

// Integration tests. They need Postgres, see matching_test.go.

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"

	"github.com/pradyotr/qpid/server/internal/db"
	"github.com/pradyotr/qpid/server/internal/hashing"
	"github.com/pradyotr/qpid/server/internal/live"
)

var ctx = context.Background()

func setup(t *testing.T) *Service {
	t.Helper()
	url := os.Getenv("QPID_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("QPID_TEST_DATABASE_URL not set")
	}
	pool, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `TRUNCATE users, otp_codes, rate_limits, outbox CASCADE`); err != nil {
		t.Fatal(err)
	}
	keys, err := hashing.New(1, map[int16][]byte{1: key(9)})
	if err != nil {
		t.Fatal(err)
	}
	return &Service{DB: pool, Keys: keys}
}

func key(b byte) []byte { return bytes.Repeat([]byte{b}, 32) }

// user n has bottle key n, match key n+100 and phone hash n.
func newUser(t *testing.T, s *Service, n byte) string {
	t.Helper()
	var id string
	if err := s.DB.QueryRow(ctx, "INSERT INTO users DEFAULT VALUES RETURNING id::text").Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(ctx, "INSERT INTO identities (user_id, id_hash, key_version) VALUES ($1, $2, 1)", id, key(n)); err != nil {
		t.Fatal(err)
	}
	if err := s.SetKeys(ctx, id, key(n), key(n+100)); err != nil {
		t.Fatal(err)
	}
	return id
}

var counter int

func entry(from, to byte) NewEntry {
	counter++
	return NewEntry{ClientID: fmt.Sprintf("00000000-0000-4000-8000-%012d", counter), SenderKey: key(from), RecipientKey: key(to), Box: make([]byte, 64)}
}

func want(t *testing.T, got, want error) {
	t.Helper()
	if !errors.Is(got, want) {
		t.Fatalf("got error %v, want %v", got, want)
	}
}

func TestBottleGoesBackAndForth(t *testing.T) {
	s := setup(t)
	a := newUser(t, s, 1)
	_, err := s.Draw(ctx, a)
	want(t, err, ErrEmptySea)

	b := newUser(t, s, 2)
	stranger := newUser(t, s, 3)
	// Keep the draw deterministic: only b is by the sea.
	if _, err := s.DB.Exec(ctx, "DELETE FROM user_keys WHERE user_id = $1", stranger); err != nil {
		t.Fatal(err)
	}
	n, err := s.Draw(ctx, a)
	want(t, err, nil)
	if !bytes.Equal(n.PeerKey, key(2)) {
		t.Fatal("wrong peer key")
	}
	// Drawn but not thrown: b can't see it or write in it.
	if l, _ := s.List(ctx, b); len(l) != 0 {
		t.Fatal("b sees a bottle that was not thrown")
	}
	_, err = s.Add(ctx, b, n.ID, entry(2, 1))
	want(t, err, ErrNotFound)

	first := entry(1, 2)
	n, err = s.Add(ctx, a, n.ID, first)
	want(t, err, nil)
	if n.EntryCount != 1 || !n.LastMine {
		t.Fatalf("unexpected %+v", n)
	}
	// A retry of the same entry changes nothing.
	n, err = s.Add(ctx, a, n.ID, first)
	want(t, err, nil)
	if n.EntryCount != 1 {
		t.Fatal("a retry added a second entry")
	}
	_, err = s.Add(ctx, a, n.ID, entry(1, 2))
	want(t, err, ErrNotYourTurn)
	_, err = s.Add(ctx, stranger, n.ID, entry(3, 1))
	want(t, err, ErrNotFound)
	_, err = s.Entries(ctx, stranger, n.ID, 0)
	want(t, err, ErrNotFound)

	_, err = s.Add(ctx, b, n.ID, entry(2, 1))
	want(t, err, nil)
	es, err := s.Entries(ctx, b, n.ID, 0)
	want(t, err, nil)
	if len(es) != 2 || es[0].Mine || !es[1].Mine || !bytes.Equal(es[0].PeerKey, key(1)) || !bytes.Equal(es[1].PeerKey, key(1)) {
		t.Fatalf("unexpected entries %+v", es)
	}

	want(t, s.MarkRead(ctx, a, n.ID, 99), nil)
	l, _ := s.List(ctx, a)
	if len(l) != 1 || l[0].ReadSeq != 2 || l[0].LastMine {
		t.Fatalf("unexpected list %+v", l)
	}
	var out int
	s.DB.QueryRow(ctx, "SELECT count(*) FROM outbox WHERE kind = 'bottle'").Scan(&out) //nolint:errcheck
	if out != 2 {
		t.Fatalf("got %d notifications, want 2", out)
	}
}

func TestOneBottleAtSea(t *testing.T) {
	s := setup(t)
	a, b := newUser(t, s, 1), newUser(t, s, 2)
	n, err := s.Draw(ctx, a)
	want(t, err, nil)
	n, err = s.Add(ctx, a, n.ID, entry(1, 2))
	want(t, err, nil)
	if !n.Thrown {
		t.Fatal("a's own bottle is not marked as thrown")
	}
	if l, _ := s.List(ctx, b); len(l) != 1 || l[0].Thrown {
		t.Fatalf("b sees the bottle as thrown by b: %+v", l)
	}
	var ref string
	s.DB.QueryRow(ctx, "SELECT ref FROM outbox WHERE user_id = $1", b).Scan(&ref) //nolint:errcheck
	if ref != n.ID {
		t.Fatalf("push points at %q, want the notebook %q", ref, n.ID)
	}

	// While it is at sea, a can't throw another, even if it was drawn before.
	_, err = s.Draw(ctx, a)
	want(t, err, ErrBottleAtSea)
	if _, err := s.DB.Exec(ctx, "INSERT INTO notebooks (kind, user_a, user_b) VALUES ('bottle', $1, $2)", a, b); err != nil {
		t.Fatal(err)
	}
	var early string
	s.DB.QueryRow(ctx, "SELECT id::text FROM notebooks WHERE user_a = $1 AND entry_count = 0", a).Scan(&early) //nolint:errcheck
	_, err = s.Add(ctx, a, early, entry(1, 2))
	want(t, err, ErrBottleAtSea)

	// b's reply doesn't free it. b holds this bottle too, so b can't throw one, and nobody else can reach them.
	_, err = s.Add(ctx, b, n.ID, entry(2, 1))
	want(t, err, nil)
	_, err = s.Draw(ctx, a)
	want(t, err, ErrBottleAtSea)
	_, err = s.Draw(ctx, b)
	want(t, err, ErrBottleAtSea)
	c := newUser(t, s, 3)
	_, err = s.Draw(ctx, c)
	want(t, err, ErrEmptySea)

	// Once it drifts away, a may throw again.
	want(t, s.End(ctx, a, n.ID), nil)
	_, err = s.Draw(ctx, a)
	want(t, err, nil)
}

// Two people draw the same reader before either one throws. Only one throw reaches them.
func TestReaderGetsOnlyOneBottle(t *testing.T) {
	s := setup(t)
	for range 10 {
		if _, err := s.DB.Exec(ctx, "TRUNCATE users CASCADE"); err != nil {
			t.Fatal(err)
		}
		reader := newUser(t, s, 3)
		users := []string{newUser(t, s, 1), newUser(t, s, 2)}
		ids := make([]string, 2)
		for i, u := range users {
			if err := s.DB.QueryRow(ctx, "INSERT INTO notebooks (kind, user_a, user_b) VALUES ('bottle', $1, $2) RETURNING id::text",
				u, reader).Scan(&ids[i]); err != nil {
				t.Fatal(err)
			}
		}
		es := []NewEntry{entry(1, 3), entry(2, 3)}
		errs := make([]error, 2)
		var wg sync.WaitGroup
		for i := range users {
			wg.Add(1)
			go func() {
				defer wg.Done()
				_, errs[i] = s.Add(ctx, users[i], ids[i], es[i])
			}()
		}
		wg.Wait()
		if errs[0] != nil {
			errs[0], errs[1] = errs[1], errs[0]
		}
		want(t, errs[0], nil)
		want(t, errs[1], ErrNotReady)
	}
}

func TestCrownHasManyBottles(t *testing.T) {
	s := setup(t)
	crown, a, b := newUser(t, s, 1), newUser(t, s, 2), newUser(t, s, 3)
	if _, err := s.DB.Exec(ctx, "INSERT INTO badges (user_id, badge) VALUES ($1, 'crown')", crown); err != nil {
		t.Fatal(err)
	}
	// Only the crown is by the sea for a and b: they both reach it, one after the other.
	if _, err := s.DB.Exec(ctx, "DELETE FROM user_keys WHERE purpose = 'bottle' AND user_id <> $1", crown); err != nil {
		t.Fatal(err)
	}
	for i, u := range []string{a, b} {
		if err := s.SetKeys(ctx, u, key(byte(i+2)), key(byte(i+102))); err != nil {
			t.Fatal(err)
		}
		if _, err := s.DB.Exec(ctx, "DELETE FROM user_keys WHERE purpose = 'bottle' AND user_id <> $1 AND user_id <> $2", crown, u); err != nil {
			t.Fatal(err)
		}
		n, err := s.Draw(ctx, u)
		want(t, err, nil)
		_, err = s.Add(ctx, u, n.ID, entry(byte(i+2), 1))
		want(t, err, nil)
	}
	// The crown throws one of its own as well, while two are open. a and b are busy, so c gets it.
	c := newUser(t, s, 4)
	n, err := s.Draw(ctx, crown)
	want(t, err, nil)
	_, err = s.Add(ctx, crown, n.ID, entry(1, 4))
	want(t, err, nil)

	// Entries tell whether their writer may show photos.
	es, err := s.Entries(ctx, c, n.ID, 0)
	want(t, err, nil)
	if len(es) != 1 || !es[0].Photos {
		t.Fatalf("the crown's entry should allow photos: %+v", es)
	}
}

func TestDrawPrefersPeopleWhoAreHere(t *testing.T) {
	s := setup(t)
	s.Live = live.New()
	s.Live.Grace = 0
	me := newUser(t, s, 1)
	ids := map[string]string{}
	for i, name := range []string{"here", "today", "old", "lost guest"} {
		ids[name] = newUser(t, s, byte(i+2))
	}
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := s.DB.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO sessions (token_hash, user_id) VALUES ('1', $1)", ids["today"])
	exec("DELETE FROM identities WHERE user_id = $1", ids["lost guest"])
	_, leave, _ := s.Live.Join(ids["here"])

	// Whoever is picked leaves the sea, so the next draw shows the next choice.
	for _, name := range []string{"here", "today", "old"} {
		n, err := s.Draw(ctx, me)
		want(t, err, nil)
		if n.peer != ids[name] {
			t.Fatalf("the draw skipped %q", name)
		}
		if n.PeerHere != (name == "here") {
			t.Fatalf("%q: PeerHere = %v", name, n.PeerHere)
		}
		exec("DELETE FROM user_keys WHERE user_id = $1", ids[name])
	}
	_, err := s.Draw(ctx, me)
	want(t, err, ErrEmptySea)
	leave()
}

func TestEventsAndUnopenedBottle(t *testing.T) {
	s := setup(t)
	s.Live = live.New()
	a, b := newUser(t, s, 1), newUser(t, s, 2)
	tab, _, _ := s.Live.Join(b)
	n, err := s.Draw(ctx, a)
	want(t, err, nil)
	if len(tab) != 0 {
		t.Fatal("b was told about a bottle that was not thrown yet")
	}
	_, err = s.Add(ctx, a, n.ID, entry(1, 2))
	want(t, err, nil)
	if e := <-tab; e.Type != "notebook" || e.Ref != n.ID {
		t.Fatalf("got %+v", e)
	}
	want(t, s.Presence(ctx, a, true), nil)
	if e := <-tab; e.Type != "presence" {
		t.Fatalf("got %+v", e)
	}

	// b never opened it, so when a lets it go, nothing of it stays with b.
	want(t, s.End(ctx, a, n.ID), nil)
	<-tab
	var left int
	s.DB.QueryRow(ctx, "SELECT count(*) FROM outbox WHERE user_id = $1", b).Scan(&left) //nolint:errcheck
	if l, _ := s.List(ctx, b); len(l) != 0 || left != 0 {
		t.Fatalf("b still has %d bottles and %d notifications", len(l), left)
	}

	// A bottle that b did open stays, as ended.
	n, _ = s.Draw(ctx, a)
	_, err = s.Add(ctx, a, n.ID, entry(1, 2))
	want(t, err, nil)
	want(t, s.MarkRead(ctx, b, n.ID, 1), nil)
	s.DB.QueryRow(ctx, "SELECT count(*) FROM outbox WHERE user_id = $1 AND read_at IS NULL", b).Scan(&left) //nolint:errcheck
	if left != 0 {
		t.Fatal("reading the bottle must read its notification")
	}
	want(t, s.End(ctx, a, n.ID), nil)
	if l, _ := s.List(ctx, b); len(l) != 1 || !l[0].Ended {
		t.Fatalf("unexpected %+v", l)
	}
}

func TestChangedKeyIsRefused(t *testing.T) {
	s := setup(t)
	a, b := newUser(t, s, 1), newUser(t, s, 2)
	n, err := s.Draw(ctx, a)
	want(t, err, nil)
	want(t, s.SetKeys(ctx, b, key(9), key(109)), nil)
	_, err = s.Add(ctx, a, n.ID, entry(1, 2))
	want(t, err, ErrKeyChanged)
	_, err = s.Add(ctx, a, n.ID, entry(1, 9))
	want(t, err, nil)
}

func TestReportKeepsThemApart(t *testing.T) {
	s := setup(t)
	a, b := newUser(t, s, 1), newUser(t, s, 2)
	n, _ := s.Draw(ctx, a)
	_, err := s.Add(ctx, a, n.ID, entry(1, 2))
	want(t, err, nil)
	want(t, s.Report(ctx, b, n.ID, Complaint{Reason: "rude", Keys: [][]byte{key(1)}}), nil)
	_, err = s.Add(ctx, b, n.ID, entry(2, 1))
	want(t, err, ErrEnded)
	for _, u := range []string{a, b} {
		_, err = s.Draw(ctx, u)
		want(t, err, ErrEmptySea)
	}
}

func TestBlockedPeopleNeverShareABottle(t *testing.T) {
	s := setup(t)
	a, b := newUser(t, s, 1), newUser(t, s, 2)
	if _, err := s.DB.Exec(ctx, "INSERT INTO blocks (owner_id, id_hash, key_version) VALUES ($1, $2, 1)", a, key(2)); err != nil {
		t.Fatal(err)
	}
	for _, u := range []string{a, b} {
		_, err := s.Draw(ctx, u)
		want(t, err, ErrEmptySea)
	}
}

func TestMatchNotebook(t *testing.T) {
	s := setup(t)
	a, b, c := newUser(t, s, 1), newUser(t, s, 2), newUser(t, s, 3)
	var match string
	if err := s.DB.QueryRow(ctx, `
		WITH i AS (INSERT INTO intents (owner_id, person_ref, expires_at)
			VALUES ($1, gen_random_uuid(), now()), ($2, gen_random_uuid(), now()) RETURNING id)
		INSERT INTO matches (user_lo, user_hi, intent_lo, intent_hi)
		SELECT least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), (SELECT id FROM i LIMIT 1), (SELECT id FROM i OFFSET 1)
		RETURNING id::text`, a, b).Scan(&match); err != nil {
		t.Fatal(err)
	}
	n, err := s.OpenMatch(ctx, a, match)
	want(t, err, nil)
	m, err := s.OpenMatch(ctx, b, match)
	want(t, err, nil)
	if n.ID != m.ID {
		t.Fatal("they got different notebooks")
	}
	_, err = s.OpenMatch(ctx, c, match)
	want(t, err, ErrNotFound)

	// No turns here, and simultaneous pages must all be kept.
	var wg sync.WaitGroup
	errs := make([]error, 10)
	es := make([]NewEntry, 10)
	for i := range es {
		if i%2 == 0 {
			es[i] = entry(101, 102)
		} else {
			es[i] = entry(102, 101)
		}
	}
	for i := range es {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, errs[i] = s.Add(ctx, []string{a, b}[i%2], n.ID, es[i])
		}()
	}
	wg.Wait()
	for _, e := range errs {
		want(t, e, nil)
	}
	n, _ = s.OpenMatch(ctx, a, match)
	if n.EntryCount != 10 {
		t.Fatalf("got %d entries, want 10", n.EntryCount)
	}
	// Blocking them afterwards closes the notebook.
	if _, err := s.DB.Exec(ctx, "INSERT INTO blocks (owner_id, id_hash, key_version) VALUES ($1, $2, 1)", a, key(2)); err != nil {
		t.Fatal(err)
	}
	_, err = s.Add(ctx, b, n.ID, entry(102, 101))
	want(t, err, ErrEnded)
}

func TestBottlesOff(t *testing.T) {
	s := setup(t)
	s.NoBottles = true
	a := newUser(t, s, 1)
	newUser(t, s, 2)
	_, err := s.Draw(ctx, a)
	want(t, err, ErrBottlesOff)
	var bottle, match int
	if err := s.DB.QueryRow(ctx, `SELECT count(*) FILTER (WHERE purpose = 'bottle'), count(*) FILTER (WHERE purpose = 'match')
		FROM user_keys`).Scan(&bottle, &match); err != nil {
		t.Fatal(err)
	}
	if bottle != 0 || match != 2 {
		t.Fatalf("saved %d bottle keys and %d match keys, want 0 and 2", bottle, match)
	}
}
