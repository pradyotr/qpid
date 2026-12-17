package matching

// Integration tests. They need Postgres:
//   QPID_TEST_DATABASE_URL=postgres://qpid:qpid@localhost:5432/qpid_test?sslmode=disable
// Without it the tests are skipped.

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"

	"github.com/pradyotr/qpid/server/internal/db"
	"github.com/pradyotr/qpid/server/internal/hashing"
)

func setup(t *testing.T) *Service {
	t.Helper()
	url := os.Getenv("QPID_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("QPID_TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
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
	keys, err := hashing.New(1, map[int16][]byte{1: bytes.Repeat([]byte{9}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	return &Service{DB: pool, Keys: keys} // no limiter: tests make many wishes
}

// newUser creates a user who owns the given phone number.
func newUser(t *testing.T, s *Service, phone string) string {
	t.Helper()
	ctx := context.Background()
	var id string
	if err := s.DB.QueryRow(ctx, "INSERT INTO users DEFAULT VALUES RETURNING id::text").Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(ctx,
		"INSERT INTO identities (user_id, id_hash, key_version) VALUES ($1, $2, 1)",
		id, s.Keys.Phone(phone)); err != nil {
		t.Fatal(err)
	}
	return id
}

func ref() string {
	b := make([]byte, 16)
	rand.Read(b) //nolint:errcheck
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

const (
	phoneA = "+919800000001"
	phoneB = "+919800000002"
	phoneC = "+919800000003"
	phoneD = "+919800000004"
	phoneE = "+919800000005"
)

func mustWish(t *testing.T, s *Service, user string, phones ...string) Result {
	t.Helper()
	r, err := s.MakeWish(context.Background(), user, ref(), Target{Phones: phones})
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func outboxCount(t *testing.T, s *Service) int {
	var n int
	if err := s.DB.QueryRow(context.Background(), "SELECT count(*) FROM outbox").Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestOneSidedWishDoesNotMatch(t *testing.T) {
	s := setup(t)
	a := newUser(t, s, phoneA)
	newUser(t, s, phoneB)
	if r := mustWish(t, s, a, phoneB); r.Matched {
		t.Fatal("one-sided wish must not match")
	}
	if outboxCount(t, s) != 0 {
		t.Fatal("no notification expected")
	}
}

func TestMutualWishMatches(t *testing.T) {
	s := setup(t)
	ctx := context.Background()
	a := newUser(t, s, phoneA)
	b := newUser(t, s, phoneB)

	refAB := ref()
	if _, err := s.MakeWish(ctx, a, refAB, Target{Phones: []string{phoneB}}); err != nil {
		t.Fatal(err)
	}
	r, err := s.MakeWish(ctx, b, ref(), Target{Phones: []string{phoneC, phoneA}}) // B saved two numbers for A
	if err != nil {
		t.Fatal(err)
	}
	if !r.Matched || r.MatchID == "" {
		t.Fatal("mutual wish must match")
	}
	if outboxCount(t, s) != 2 {
		t.Fatal("both users must be notified")
	}

	// A sees the match under A's own person_ref.
	ms, err := s.ListMatches(ctx, a)
	if err != nil || len(ms) != 1 || ms[0].PersonRef != refAB {
		t.Fatalf("matches for A = %+v, %v", ms, err)
	}
	if err := s.MarkSeen(ctx, a, ms[0].ID); err != nil {
		t.Fatal(err)
	}
	if err := s.MarkSeen(ctx, newUser(t, s, phoneD), ms[0].ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("a stranger must not be able to touch the match")
	}

	// Wishing again for an already-matched person is refused.
	if _, err := s.MakeWish(ctx, a, ref(), Target{Phones: []string{phoneB}}); !errors.Is(err, ErrAlreadyMatched) {
		t.Fatalf("want ErrAlreadyMatched, got %v", err)
	}
}

func TestWishForNonUserMatchesAfterTheyJoin(t *testing.T) {
	s := setup(t)
	a := newUser(t, s, phoneA)
	mustWish(t, s, a, phoneB) // B is not on qpid yet
	b := newUser(t, s, phoneB)
	if r := mustWish(t, s, b, phoneA); !r.Matched {
		t.Fatal("must match once B joins and wishes back")
	}
}

func TestExpiredWishDoesNotMatch(t *testing.T) {
	s := setup(t)
	a := newUser(t, s, phoneA)
	b := newUser(t, s, phoneB)
	mustWish(t, s, a, phoneB)
	if _, err := s.DB.Exec(context.Background(),
		"UPDATE intents SET expires_at = now() - interval '1 second' WHERE owner_id = $1", a); err != nil {
		t.Fatal(err)
	}
	if r := mustWish(t, s, b, phoneA); r.Matched {
		t.Fatal("expired wish must not match")
	}
	ws, err := s.ListWishes(context.Background(), a)
	if err != nil || len(ws) != 1 || ws[0].Status != "expired" {
		t.Fatalf("expired wish must be kept and shown as expired: %+v %v", ws, err)
	}
}

func TestWishCap(t *testing.T) {
	s := setup(t)
	ctx := context.Background()
	a := newUser(t, s, phoneA)
	mustWish(t, s, a, phoneB)
	mustWish(t, s, a, phoneC)
	r3 := ref()
	if _, err := s.MakeWish(ctx, a, r3, Target{Phones: []string{phoneD}}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.MakeWish(ctx, a, ref(), Target{Phones: []string{phoneE}}); !errors.Is(err, ErrCapReached) {
		t.Fatalf("4th wish: want ErrCapReached, got %v", err)
	}
	// Refreshing an existing wish is not a new wish, so the cap doesn't apply.
	if _, err := s.MakeWish(ctx, a, r3, Target{Phones: []string{phoneD}}); err != nil {
		t.Fatalf("refresh must work at the cap: %v", err)
	}
}

func TestWithdrawCooldown(t *testing.T) {
	s := setup(t)
	ctx := context.Background()
	a := newUser(t, s, phoneA)
	r := ref()
	if _, err := s.MakeWish(ctx, a, r, Target{Phones: []string{phoneB}}); err != nil {
		t.Fatal(err)
	}
	if err := s.Withdraw(ctx, a, r); err != nil {
		t.Fatal(err)
	}
	// A new person_ref can't get around the cooldown: it is checked on the number.
	if _, err := s.MakeWish(ctx, a, ref(), Target{Phones: []string{phoneB}}); !errors.Is(err, ErrCooldown) {
		t.Fatalf("want ErrCooldown, got %v", err)
	}
}

func TestBlockPreventsMatch(t *testing.T) {
	s := setup(t)
	ctx := context.Background()
	a := newUser(t, s, phoneA)
	b := newUser(t, s, phoneB)
	if err := s.Block(ctx, b, Target{Phones: []string{phoneA}}); err != nil {
		t.Fatal(err)
	}
	mustWish(t, s, a, phoneB)
	if r := mustWish(t, s, b, phoneA); r.Matched {
		t.Fatal("block must prevent the match")
	}
}

func TestSelfAndDuplicate(t *testing.T) {
	s := setup(t)
	ctx := context.Background()
	a := newUser(t, s, phoneA)
	if _, err := s.MakeWish(ctx, a, ref(), Target{Phones: []string{phoneA}}); !errors.Is(err, ErrSelfWish) {
		t.Fatalf("want ErrSelfWish, got %v", err)
	}
	mustWish(t, s, a, phoneB)
	if _, err := s.MakeWish(ctx, a, ref(), Target{Phones: []string{phoneB}}); !errors.Is(err, ErrDuplicateTarget) {
		t.Fatalf("want ErrDuplicateTarget, got %v", err)
	}
}

// Two people wish for each other at the same instant: exactly one match, never zero.
func TestConcurrentMutualWishesMatchOnce(t *testing.T) {
	s := setup(t)
	for round := 0; round < 20; round++ {
		if _, err := s.DB.Exec(context.Background(), "TRUNCATE users, outbox CASCADE"); err != nil {
			t.Fatal(err)
		}
		a := newUser(t, s, phoneA)
		b := newUser(t, s, phoneB)
		var wg sync.WaitGroup
		results := make([]Result, 2)
		errs := make([]error, 2)
		start := make(chan struct{})
		for i, pair := range [][2]string{{a, phoneB}, {b, phoneA}} {
			wg.Add(1)
			go func(i int, user, target string) {
				defer wg.Done()
				<-start
				results[i], errs[i] = s.MakeWish(context.Background(), user, ref(), Target{Phones: []string{target}})
			}(i, pair[0], pair[1])
		}
		close(start)
		wg.Wait()
		for _, err := range errs {
			if err != nil {
				t.Fatal(err)
			}
		}
		matched := 0
		for _, r := range results {
			if r.Matched {
				matched++
			}
		}
		if matched != 1 {
			t.Fatalf("round %d: %d transactions reported a match, want exactly 1", round, matched)
		}
		var n int
		s.DB.QueryRow(context.Background(), "SELECT count(*) FROM matches").Scan(&n) //nolint:errcheck
		if n != 1 {
			t.Fatalf("round %d: %d match rows", round, n)
		}
	}
}
