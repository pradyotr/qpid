// Package matching holds the core rule of qpid.
//
// A wish is "I'd like to talk to this person". It targets the keyed hashes of
// that person's phone numbers, or of their account if it is for a profile. Two users match when ALL of these hold:
//   - A has an active wish that targets one of B's hashes (see account.Hashes),
//   - B has an active wish that targets one of A's hashes,
//   - both wishes are active at the same moment (each one lasts the owner's
//     window, which their account level sets),
//   - neither user has blocked the other.
//
// Only a user action can start a match check (making or refreshing a wish).
// No scheduled job runs. Expiry is just `expires_at > now()` in the queries.
package matching

import (
	"bytes"
	"context"
	"errors"
	"regexp"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/pradyotr/qpid/server/internal/account"
	"github.com/pradyotr/qpid/server/internal/hashing"
	"github.com/pradyotr/qpid/server/internal/live"
	"github.com/pradyotr/qpid/server/internal/phone"
	"github.com/pradyotr/qpid/server/internal/ratelimit"
)

const (
	// MaxPhonesPerWish bounds how many numbers one person can have.
	MaxPhonesPerWish = 5
	// Cooldown applies after you withdraw a wish, before you can wish for that person again.
	Cooldown = 7 * 24 * time.Hour
	// DailyWishWrites bounds make/refresh calls per user per day.
	DailyWishWrites = 20
)

var (
	ErrNeedsProfile    = errors.New("make a profile to send wishes")
	ErrCapReached      = errors.New("all your wishes are already in fate's hands")
	ErrCooldown        = errors.New("you withdrew a wish for this person recently")
	ErrAlreadyMatched  = errors.New("you have already matched with this person")
	ErrSelfWish        = errors.New("you can't wish for yourself")
	ErrDuplicateTarget = errors.New("another of your wishes already targets this number")
	ErrRateLimited     = errors.New("too many wishes today, try again tomorrow")
	ErrNotFound        = errors.New("not found")
	ErrBadPersonRef    = errors.New("person_ref must be a UUID")
)

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// Service runs wishes, matches and blocks.
type Service struct {
	DB      *pgxpool.Pool
	Keys    *hashing.Keyring
	Limiter *ratelimit.Limiter
	Live    *live.Hub // may be nil
}

// Wish is how the API shows a wish. It holds no names and no numbers.
type Wish struct {
	PersonRef   string    `json:"person_ref"`
	Status      string    `json:"status"` // active | expired | matched | withdrawn
	CreatedAt   time.Time `json:"created_at"`
	RefreshedAt time.Time `json:"refreshed_at"`
	ExpiresAt   time.Time `json:"expires_at"`
}

// Result is what MakeWish returns.
type Result struct {
	Wish    Wish   `json:"wish"`
	Matched bool   `json:"matched"`
	MatchID string `json:"match_id,omitempty"`
}

// Target is who a wish or a block is for: phone numbers, a profile, or both.
type Target struct {
	Phones  []string `json:"phones"`
	Profile string   `json:"profile"` // the id of the profile
}

type hashed struct {
	kind string
	hash []byte
}

// hashes returns the hashes of a target, and the account behind the profile ("" without one).
func (s *Service) hashes(ctx context.Context, db account.DB, t Target) (out []hashed, userID string, err error) {
	if len(t.Phones) > 0 || t.Profile == "" {
		phones, err := phone.Clean(t.Phones, MaxPhonesPerWish)
		if err != nil {
			return nil, "", err
		}
		for _, p := range phones {
			out = append(out, hashed{"phone", s.Keys.Phone(p)})
		}
	}
	if t.Profile != "" {
		if userID, err = account.Find(ctx, db, t.Profile); err != nil {
			return nil, "", err
		}
		out = append(out, hashed{"user", s.Keys.User(userID)})
	}
	return out, userID, nil
}

func only(list []hashed) [][]byte {
	out := make([][]byte, len(list))
	for i, h := range list {
		out[i] = h.hash
	}
	return out
}

// MakeWish creates a wish for personRef, or refreshes it if one is active.
// Refreshing restarts the window and replaces the target.
// It then checks for a mutual wish and records a match if there is one.
func (s *Service) MakeWish(ctx context.Context, userID, personRef string, target Target) (Result, error) {
	if !uuidRe.MatchString(personRef) {
		return Result{}, ErrBadPersonRef
	}
	goal, goalUser, err := s.hashes(ctx, s.DB, target)
	if err != nil {
		return Result{}, err
	}
	targets := only(goal)
	if s.Limiter != nil {
		ok, err := s.Limiter.Allow(ctx, "wish:"+userID, DailyWishWrites, 24*time.Hour)
		if err != nil {
			return Result{}, err
		}
		if !ok {
			return Result{}, ErrRateLimited
		}
	}

	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Result{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	// 1. Lock my user row: this serializes my own wish writes (cap check).
	if _, err := tx.Exec(ctx, "SELECT 1 FROM users WHERE id = $1 FOR UPDATE", userID); err != nil {
		return Result{}, err
	}
	// A low cap makes each wish meaningful and stops "fishing" (wishing for everyone to see who wishes back).
	level, err := account.LevelOf(ctx, tx, userID)
	if err != nil {
		return Result{}, err
	}
	limits := level.Limits()
	if limits.WishCap == 0 {
		return Result{}, ErrNeedsProfile
	}

	mine, err := account.Hashes(ctx, tx, s.Keys, userID)
	if err != nil {
		return Result{}, err
	}
	for _, t := range targets {
		for _, m := range mine {
			if bytes.Equal(t, m) {
				return Result{}, ErrSelfWish
			}
		}
	}

	// 2. Lock every hash on both sides, in sorted order. Suppose A (wishing for B)
	//    and B (wishing for A) commit at the same moment. Both transactions
	//    need the locks {hA, hB}, so they run one after the other. The second one
	//    then sees the first one's committed wish, so a match can't be missed.
	if err := lockHashes(ctx, tx, append(append([][]byte{}, mine...), targets...)); err != nil {
		return Result{}, err
	}

	// 3. Mark my old wishes as expired, now, while I hold the lock.
	if _, err := tx.Exec(ctx, `
		UPDATE intents SET status = 'expired'
		WHERE owner_id = $1 AND status = 'active' AND expires_at <= now()`, userID); err != nil {
		return Result{}, err
	}

	// 4. Find the accounts behind the target. Stop if we already matched with one of them.
	rows, err := tx.Query(ctx, "SELECT DISTINCT user_id::text FROM identities WHERE id_hash = ANY($1) AND revoked_at IS NULL", targets)
	if err != nil {
		return Result{}, err
	}
	them, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return Result{}, err
	}
	if goalUser != "" {
		them = append(them, goalUser)
	}
	var already bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM matches
			WHERE (user_lo = $1 AND user_hi::text = ANY($2))
			   OR (user_hi = $1 AND user_lo::text = ANY($2)))`, userID, them,
	).Scan(&already); err != nil {
		return Result{}, err
	}
	if already {
		return Result{}, ErrAlreadyMatched
	}

	// 5. Refresh the active wish for this person, or create a new one.
	var intentID string
	err = tx.QueryRow(ctx, `
		SELECT id::text FROM intents
		WHERE owner_id = $1 AND person_ref = $2 AND status = 'active'`, userID, personRef,
	).Scan(&intentID)
	switch {
	case err == nil:
		if _, err := tx.Exec(ctx, `
			UPDATE intents SET refreshed_at = now(), expires_at = now() + make_interval(days => $2)
			WHERE id = $1`, intentID, limits.WindowDays); err != nil {
			return Result{}, err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM intent_targets WHERE intent_id = $1", intentID); err != nil {
			return Result{}, err
		}
	case errors.Is(err, pgx.ErrNoRows):
		intentID, err = s.newIntent(ctx, tx, userID, personRef, targets, limits)
		if err != nil {
			return Result{}, err
		}
	default:
		return Result{}, err
	}

	// Another of my active wishes must not already point at them.
	var dup bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM intents i JOIN intent_targets t ON t.intent_id = i.id
			WHERE i.owner_id = $1 AND i.status = 'active' AND i.id <> $2 AND t.id_hash = ANY($3))`,
		userID, intentID, targets,
	).Scan(&dup); err != nil {
		return Result{}, err
	}
	if dup {
		return Result{}, ErrDuplicateTarget
	}

	for _, t := range goal {
		if _, err := tx.Exec(ctx, `
			INSERT INTO intent_targets (intent_id, kind, id_hash, key_version)
			VALUES ($1, $2, $3, $4)`, intentID, t.kind, t.hash, s.Keys.Current()); err != nil {
			return Result{}, err
		}
	}

	// 6. Look for the mutual wish.
	res := Result{}
	var otherIntent, otherUser string
	rows, err = tx.Query(ctx, `
		SELECT DISTINCT ON (i.owner_id) i.id::text, i.owner_id::text
		FROM intents i
		JOIN intent_targets t ON t.intent_id = i.id AND t.id_hash = ANY($1)  -- they wish for me
		WHERE i.owner_id::text = ANY($2)                                    -- and I wish for them
		  AND i.status = 'active' AND i.expires_at > now()
		ORDER BY i.owner_id, i.created_at`, mine, them)
	if err != nil {
		return Result{}, err
	}
	type wish struct{ ID, Owner string }
	back, err := pgx.CollectRows(rows, pgx.RowToStructByPos[wish])
	if err != nil {
		return Result{}, err
	}
	for _, b := range back {
		blocked, err := account.Blocked(ctx, tx, s.Keys, userID, b.Owner)
		if err != nil {
			return Result{}, err
		}
		if !blocked {
			otherIntent, otherUser = b.ID, b.Owner
			break
		}
	}
	if otherUser != "" {
		matchID, err := recordMatch(ctx, tx, userID, intentID, otherUser, otherIntent)
		if err != nil {
			return Result{}, err
		}
		res.Matched, res.MatchID = matchID != "", matchID
	}

	if err := tx.QueryRow(ctx, `
		SELECT person_ref::text, status, created_at, refreshed_at, expires_at
		FROM intents WHERE id = $1`, intentID,
	).Scan(&res.Wish.PersonRef, &res.Wish.Status, &res.Wish.CreatedAt, &res.Wish.RefreshedAt, &res.Wish.ExpiresAt); err != nil {
		return Result{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Result{}, err
	}
	if res.Matched {
		s.Live.Send(userID, live.Event{Type: "match", Ref: res.MatchID})
		s.Live.Send(otherUser, live.Event{Type: "match", Ref: res.MatchID})
	}
	return res, nil
}

func (s *Service) newIntent(ctx context.Context, tx pgx.Tx, userID, personRef string, targets [][]byte, limits account.Limits) (string, error) {
	var cooling bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM intents i JOIN intent_targets t ON t.intent_id = i.id
			WHERE i.owner_id = $1 AND i.status = 'withdrawn'
			  AND i.withdrawn_at > now() - make_interval(secs => $2) AND t.id_hash = ANY($3))`,
		userID, Cooldown.Seconds(), targets,
	).Scan(&cooling); err != nil {
		return "", err
	}
	if cooling {
		return "", ErrCooldown
	}

	var active int
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM intents
		WHERE owner_id = $1 AND status = 'active' AND expires_at > now()`, userID,
	).Scan(&active); err != nil {
		return "", err
	}
	if active >= limits.WishCap {
		return "", ErrCapReached
	}

	var id string
	err := tx.QueryRow(ctx, `
		INSERT INTO intents (owner_id, person_ref, expires_at)
		VALUES ($1, $2, now() + make_interval(days => $3))
		RETURNING id::text`, userID, personRef, limits.WindowDays,
	).Scan(&id)
	return id, err
}

func recordMatch(ctx context.Context, tx pgx.Tx, userA, intentA, userB, intentB string) (string, error) {
	lo, hi, ilo, ihi := userA, userB, intentA, intentB
	if hi < lo { // UUID text order matches uuid order for canonical lowercase form
		lo, hi, ilo, ihi = hi, lo, ihi, ilo
	}
	var matchID string
	err := tx.QueryRow(ctx, `
		INSERT INTO matches (user_lo, user_hi, intent_lo, intent_hi)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (user_lo, user_hi) DO NOTHING
		RETURNING id::text`, lo, hi, ilo, ihi,
	).Scan(&matchID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx,
		"UPDATE intents SET status = 'matched' WHERE id = ANY($1::uuid[])", []string{intentA, intentB}); err != nil {
		return "", err
	}
	// Notification rows are written in the same transaction: no match without a notification.
	if _, err := tx.Exec(ctx,
		"INSERT INTO outbox (user_id, kind, ref) VALUES ($1, 'match', $3), ($2, 'match', $3)", userA, userB, matchID); err != nil {
		return "", err
	}
	return matchID, nil
}

// Withdraw cancels the active wish for personRef. The row is kept as history.
func (s *Service) Withdraw(ctx context.Context, userID, personRef string) error {
	if !uuidRe.MatchString(personRef) {
		return ErrBadPersonRef
	}
	tag, err := s.DB.Exec(ctx, `
		UPDATE intents SET status = 'withdrawn', withdrawn_at = now()
		WHERE owner_id = $1 AND person_ref = $2 AND status = 'active' AND expires_at > now()`,
		userID, personRef)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ListWishes returns my wishes, newest first. Expired ones are included on purpose.
func (s *Service) ListWishes(ctx context.Context, userID string) ([]Wish, error) {
	rows, err := s.DB.Query(ctx, `
		SELECT person_ref::text,
		       CASE WHEN status = 'active' AND expires_at <= now() THEN 'expired' ELSE status END,
		       created_at, refreshed_at, expires_at
		FROM intents WHERE owner_id = $1
		ORDER BY created_at DESC LIMIT 500`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Wish, error) {
		var w Wish
		err := r.Scan(&w.PersonRef, &w.Status, &w.CreatedAt, &w.RefreshedAt, &w.ExpiresAt)
		return w, err
	})
}

// Match is how the API shows a match. PersonRef is MY OWN ref for the other person.
// The app turns it into the name I saved. The server never knows names.
type Match struct {
	ID        string     `json:"id"`
	PersonRef string     `json:"person_ref"`
	MatchedAt time.Time  `json:"matched_at"`
	SeenAt    *time.Time `json:"seen_at"`
}

// ListMatches returns my matches, newest first.
func (s *Service) ListMatches(ctx context.Context, userID string) ([]Match, error) {
	rows, err := s.DB.Query(ctx, `
		SELECT m.id::text, i.person_ref::text, m.matched_at,
		       CASE WHEN m.user_lo = $1 THEN m.seen_lo_at ELSE m.seen_hi_at END
		FROM matches m
		JOIN intents i ON i.id = CASE WHEN m.user_lo = $1 THEN m.intent_lo ELSE m.intent_hi END
		WHERE m.user_lo = $1 OR m.user_hi = $1
		ORDER BY m.matched_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Match, error) {
		var m Match
		err := r.Scan(&m.ID, &m.PersonRef, &m.MatchedAt, &m.SeenAt)
		return m, err
	})
}

// MarkSeen records that I opened the match, and reads its notification.
func (s *Service) MarkSeen(ctx context.Context, userID, matchID string) error {
	if !uuidRe.MatchString(matchID) {
		return ErrNotFound
	}
	tag, err := s.DB.Exec(ctx, `
		UPDATE matches SET
			seen_lo_at = CASE WHEN user_lo = $1 THEN coalesce(seen_lo_at, now()) ELSE seen_lo_at END,
			seen_hi_at = CASE WHEN user_hi = $1 THEN coalesce(seen_hi_at, now()) ELSE seen_hi_at END
		WHERE id = $2 AND (user_lo = $1 OR user_hi = $1)`, userID, matchID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	tag, err = s.DB.Exec(ctx, "UPDATE outbox SET read_at = now() WHERE user_id = $1 AND ref = $2 AND read_at IS NULL", userID, matchID)
	if err == nil && tag.RowsAffected() > 0 {
		s.Live.Send(userID, live.Event{Type: "read"})
	}
	return err
}

// Unmatch ends a match for both: the notebook they shared is deleted, with every page in it.
// They can wish for each other again later. Nobody is told, but the match is gone for both.
func (s *Service) Unmatch(ctx context.Context, userID, matchID string) error {
	if !uuidRe.MatchString(matchID) {
		return ErrNotFound
	}
	var lo, hi string
	err := pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		var ilo, ihi string
		if err := tx.QueryRow(ctx, `
			SELECT user_lo::text, user_hi::text, intent_lo::text, intent_hi::text FROM matches
			WHERE id = $2 AND (user_lo = $1 OR user_hi = $1) FOR UPDATE`, userID, matchID).Scan(&lo, &hi, &ilo, &ihi); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			DELETE FROM outbox WHERE ref = $1 OR ref IN (SELECT id::text FROM notebooks WHERE match_id::text = $1)`, matchID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM matches WHERE id = $1", matchID); err != nil { // and its notebook
			return err
		}
		_, err := tx.Exec(ctx, "UPDATE intents SET status = 'expired' WHERE id::text = ANY($1)", []string{ilo, ihi})
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	for _, u := range []string{lo, hi} {
		s.Live.Send(u, live.Event{Type: "match"}) // no ref: look again, but there is nothing to celebrate
	}
	return nil
}

// lookAgain tells both sides of a match that their notebook opened or closed. Someone who
// isn't matched with this person hears nothing: that would give a block away.
func (s *Service) lookAgain(ctx context.Context, userID string, list []hashed, profileUser string) error {
	rows, err := s.DB.Query(ctx, `
		SELECT DISTINCT other FROM (
			SELECT CASE WHEN user_lo = $1 THEN user_hi ELSE user_lo END::text AS other FROM matches WHERE user_lo = $1 OR user_hi = $1) m
		WHERE other = $3 OR other IN (SELECT user_id::text FROM identities WHERE id_hash = ANY($2) AND revoked_at IS NULL)`,
		userID, only(list), profileUser)
	if err != nil {
		return err
	}
	var other string
	_, err = pgx.ForEachRow(rows, []any{&other}, func() error {
		s.Live.Send(other, live.Event{Type: "presence"})
		s.Live.Send(userID, live.Event{Type: "presence"})
		return nil
	})
	return err
}

// Block means "keep this person away from me": no match, no bottle, not in each other's search, and
// if they are matched already, nobody can write in their notebook (see notebook.Service).
func (s *Service) Block(ctx context.Context, userID string, target Target) error {
	list, profileUser, err := s.hashes(ctx, s.DB, target)
	if err != nil {
		return err
	}
	for _, h := range list {
		if _, err := s.DB.Exec(ctx, `
			INSERT INTO blocks (owner_id, kind, id_hash, key_version) VALUES ($1, $2, $3, $4)
			ON CONFLICT DO NOTHING`, userID, h.kind, h.hash, s.Keys.Current()); err != nil {
			return err
		}
	}
	return s.lookAgain(ctx, userID, list, profileUser)
}

// Unblock removes the block.
func (s *Service) Unblock(ctx context.Context, userID string, target Target) error {
	list, profileUser, err := s.hashes(ctx, s.DB, target)
	if err != nil {
		return err
	}
	_, err = s.DB.Exec(ctx, "DELETE FROM blocks WHERE owner_id = $1 AND id_hash = ANY($2)", userID, only(list))
	if err != nil {
		return err
	}
	return s.lookAgain(ctx, userID, list, profileUser)
}

// ActiveCount is how many wishes are active now.
func (s *Service) ActiveCount(ctx context.Context, userID string) (int, error) {
	var n int
	err := s.DB.QueryRow(ctx, `
		SELECT count(*) FROM intents
		WHERE owner_id = $1 AND status = 'active' AND expires_at > now()`, userID).Scan(&n)
	return n, err
}

func lockHashes(ctx context.Context, tx pgx.Tx, hashes [][]byte) error {
	keys := make([]int64, 0, len(hashes))
	seen := map[int64]bool{}
	for _, h := range hashes {
		k := hashing.LockKey(h)
		if !seen[k] {
			seen[k] = true
			keys = append(keys, k)
		}
	}
	sort.Slice(keys, func(i, j int) bool { return keys[i] < keys[j] })
	for _, k := range keys {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock($1)", k); err != nil {
			return err
		}
	}
	return nil
}
