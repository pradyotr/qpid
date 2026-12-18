// Package notebook holds the notebooks that two people write in together:
//   - bottle: a letter thrown into the sea. The server picks a random reader, if possible one who is here now.
//     The two take turns, and neither one ever learns who the other is.
//   - match: the notebook that two matched people share. Both can add pages at any time.
//
// Pages are encrypted on the phones (NaCl box). The server stores and passes on
// boxes that it can't open. The API never returns a user id.
package notebook

import (
	"context"
	"errors"
	"regexp"
	"sort"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/pradyotr/qpid/server/internal/account"
	"github.com/pradyotr/qpid/server/internal/hashing"
	"github.com/pradyotr/qpid/server/internal/live"
	"github.com/pradyotr/qpid/server/internal/ratelimit"
)

const (
	KindBottle = "bottle"
	KindMatch  = "match"

	// MaxBox bounds one encrypted entry. Photos are shrunk on the phone to fit.
	MaxBox = 3 << 20
	// DailyThrows bounds new bottles per user per day.
	DailyThrows = 30
	// DailyEntries bounds how many entries one user adds per day, over all notebooks.
	DailyEntries = 400

	entriesPerPage = 3
)

var (
	ErrNotFound    = errors.New("that notebook isn't here")
	ErrEmptySea    = errors.New("nobody by the sea is free right now")
	ErrNotYourTurn = errors.New("the bottle is still with them")
	ErrEnded       = errors.New("this notebook is closed")
	ErrNotReady    = errors.New("they need to open the newest qpid first")
	ErrKeyChanged  = errors.New("encryption keys changed, please try again")
	ErrBadEntry    = errors.New("that page can't be sent")
	ErrTooMany     = errors.New("that's a lot for one day, try again tomorrow")
	ErrBottleAtSea = errors.New("you already have a bottle")
	ErrBottlesOff  = errors.New("messages in a bottle are not here yet")
)

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// Service runs notebooks.
type Service struct {
	DB      *pgxpool.Pool
	Limiter *ratelimit.Limiter
	Keys    *hashing.Keyring // to check blocks
	// NoBottles refuses new bottles and keeps everyone away from the sea.
	NoBottles bool
	// Live nudges open tabs and knows who is here. It may be nil.
	Live *live.Hub
}

// Notebook is how the API shows a notebook to one of its two writers.
type Notebook struct {
	ID         string  `json:"id"`
	Kind       string  `json:"kind"`
	MatchID    *string `json:"match_id"`
	EntryCount int     `json:"entry_count"`
	ReadSeq    int     `json:"read_seq"`
	LastMine   bool    `json:"last_mine"`
	Ended      bool    `json:"ended"`
	Thrown     bool    `json:"thrown"`   // a bottle that I threw, not one that washed up for me
	PeerKey    []byte  `json:"peer_key"` // base64 in JSON; null if they have no key
	// PeerHere tells if the other person has qpid open. Only for open bottles: there it says nothing about who they are.
	PeerHere  bool      `json:"peer_here"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
	peer      string    // never leaves the server
}

// Entry is one encrypted addition to a notebook.
type Entry struct {
	Seq       int       `json:"seq"`
	Mine      bool      `json:"mine"`
	PeerKey   []byte    `json:"peer_key"` // the other side's key when this was written
	MyKey     []byte    `json:"my_key"`
	Box       []byte    `json:"box"`
	CreatedAt time.Time `json:"created_at"`
	// Photos tells if the writer wears the crown: only then does a bottle show their photos.
	Photos bool `json:"photos"`
}

// NewEntry is what a phone sends.
type NewEntry struct {
	ClientID     string `json:"client_id"`
	SenderKey    []byte `json:"sender_key"`
	RecipientKey []byte `json:"recipient_key"`
	Box          []byte `json:"box"`
}

const selectNotebook = `
	SELECT n.id::text, n.kind, n.match_id::text, n.entry_count,
	       CASE WHEN n.user_a = $1 THEN n.read_a ELSE n.read_b END,
	       coalesce(n.last_author = $1, false), n.ended_at IS NOT NULL, n.kind = 'bottle' AND n.user_a = $1, k.public_key, n.created_at, n.updated_at,
	       CASE WHEN n.user_a = $1 THEN n.user_b ELSE n.user_a END::text
	FROM notebooks n
	LEFT JOIN user_keys k ON k.purpose = n.kind
		AND k.user_id = CASE WHEN n.user_a = $1 THEN n.user_b ELSE n.user_a END `

func (s *Service) scan(r pgx.CollectableRow) (Notebook, error) {
	var n Notebook
	err := r.Scan(&n.ID, &n.Kind, &n.MatchID, &n.EntryCount, &n.ReadSeq, &n.LastMine, &n.Ended, &n.Thrown, &n.PeerKey, &n.CreatedAt, &n.UpdatedAt, &n.peer)
	n.PeerHere = n.Kind == KindBottle && !n.Ended && s.Live.Here(n.peer)
	return n, err
}

// SetKeys saves this phone's public keys. Having a bottle key puts you by the sea.
func (s *Service) SetKeys(ctx context.Context, userID string, bottle, match []byte) error {
	if len(bottle) != 32 || len(match) != 32 {
		return ErrBadEntry
	}
	// The app sends its keys again on every start, so the bottle keys arrive once bottles are allowed.
	if s.NoBottles {
		_, err := s.DB.Exec(ctx, `
			INSERT INTO user_keys (user_id, purpose, public_key) VALUES ($1, 'match', $2)
			ON CONFLICT (user_id, purpose) DO UPDATE SET public_key = EXCLUDED.public_key, updated_at = now()`,
			userID, match)
		return err
	}
	_, err := s.DB.Exec(ctx, `
		INSERT INTO user_keys (user_id, purpose, public_key) VALUES ($1, 'bottle', $2), ($1, 'match', $3)
		ON CONFLICT (user_id, purpose) DO UPDATE SET public_key = EXCLUDED.public_key, updated_at = now()`,
		userID, bottle, match)
	return err
}

// Draw picks a random reader for a new bottle: first from the people who are here now, then from those
// who were here in the last day, then from everyone else. A guest who has been away for a day is left
// out, because most of them can't come back (their account lives in one browser). The bottle stays invisible to them
// until its first entry arrives: the phone needs their key to encrypt it.
func (s *Service) Draw(ctx context.Context, userID string) (Notebook, error) {
	if s.NoBottles {
		return Notebook{}, ErrBottlesOff
	}
	crowned, err := account.Crowned(ctx, s.DB, userID)
	if err != nil {
		return Notebook{}, err
	}
	if !crowned {
		if err := s.allow(ctx, "bottle:"+userID, DailyThrows); err != nil {
			return Notebook{}, err
		}
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Notebook{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if err := lockBottles(ctx, tx, userID); err != nil {
		return Notebook{}, err
	}
	if busy, err := hasBottle(ctx, tx, userID); err != nil {
		return Notebook{}, err
	} else if busy {
		return Notebook{}, ErrBottleAtSea
	}
	// Bottles that were drawn earlier but never thrown are of no use.
	if _, err := tx.Exec(ctx,
		"DELETE FROM notebooks WHERE user_a = $1 AND kind = 'bottle' AND entry_count = 0", userID); err != nil {
		return Notebook{}, err
	}
	rows, err := tx.Query(ctx, `
		SELECT k.user_id::text FROM user_keys k
		WHERE k.purpose = 'bottle' AND k.user_id <> $1
		  AND (NOT EXISTS (SELECT 1 FROM notebooks n WHERE (n.user_a = k.user_id OR n.user_b = k.user_id) AND `+openBottle+`)
			OR EXISTS (SELECT 1 FROM badges b WHERE b.user_id = k.user_id AND b.badge = 'crown'))
		  AND NOT EXISTS (SELECT 1 FROM notebook_reports r
			WHERE (r.reporter_id = $1 AND r.reported_id = k.user_id)
			   OR (r.reporter_id = k.user_id AND r.reported_id = $1))
		  AND (k.user_id::text = ANY($2)
			OR EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = k.user_id AND s.last_used_at > now() - interval '1 day')
			OR EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = k.user_id)
			OR EXISTS (SELECT 1 FROM identities i WHERE i.user_id = k.user_id AND i.revoked_at IS NULL))
		ORDER BY CASE
			WHEN k.user_id::text = ANY($2) THEN 0
			WHEN EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = k.user_id AND s.last_used_at > now() - interval '1 day') THEN 1
			ELSE 2 END,
			-- a crown that is already busy comes after the people who are free
			EXISTS (SELECT 1 FROM notebooks n WHERE (n.user_a = k.user_id OR n.user_b = k.user_id) AND `+openBottle+`),
			random()
		LIMIT 20`, userID, s.Live.Everyone())
	if err != nil {
		return Notebook{}, err
	}
	readers, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return Notebook{}, err
	}
	var id string
	for _, reader := range readers {
		blocked, err := account.Blocked(ctx, tx, s.Keys, userID, reader)
		if err != nil {
			return Notebook{}, err
		}
		if blocked {
			continue
		}
		if err := tx.QueryRow(ctx, "INSERT INTO notebooks (kind, user_a, user_b) VALUES ('bottle', $1, $2) RETURNING id::text",
			userID, reader).Scan(&id); err != nil {
			return Notebook{}, err
		}
		break
	}
	if id == "" {
		return Notebook{}, ErrEmptySea
	}
	if err := tx.Commit(ctx); err != nil {
		return Notebook{}, err
	}
	return s.get(ctx, userID, id)
}

// OpenMatch returns the notebook of a match. The first call creates it.
func (s *Service) OpenMatch(ctx context.Context, userID, matchID string) (Notebook, error) {
	if !uuidRe.MatchString(matchID) {
		return Notebook{}, ErrNotFound
	}
	if _, err := s.DB.Exec(ctx, `
		INSERT INTO notebooks (kind, user_a, user_b, match_id)
		SELECT 'match', user_lo, user_hi, id FROM matches WHERE id = $2 AND (user_lo = $1 OR user_hi = $1)
		ON CONFLICT (match_id) DO NOTHING`, userID, matchID); err != nil {
		return Notebook{}, err
	}
	return s.one(ctx, userID, "WHERE n.match_id = $2 AND (n.user_a = $1 OR n.user_b = $1)", matchID)
}

func (s *Service) get(ctx context.Context, userID, id string) (Notebook, error) {
	if !uuidRe.MatchString(id) {
		return Notebook{}, ErrNotFound
	}
	// A bottle that was drawn but not thrown exists only for the person who drew it.
	return s.one(ctx, userID, `WHERE n.id = $2 AND (n.user_a = $1
		OR (n.user_b = $1 AND (n.kind = 'match' OR n.entry_count > 0)))`, id)
}

func (s *Service) one(ctx context.Context, userID, where, arg string) (Notebook, error) {
	rows, err := s.DB.Query(ctx, selectNotebook+where, userID, arg)
	if err != nil {
		return Notebook{}, err
	}
	n, err := pgx.CollectExactlyOneRow(rows, s.scan)
	if errors.Is(err, pgx.ErrNoRows) {
		return Notebook{}, ErrNotFound
	}
	if err == nil {
		err = s.closeBlocked(ctx, userID, &n)
	}
	return n, err
}

// closeBlocked shows a match's notebook as ended while one of the two blocks the other. Unblocking opens it again.
func (s *Service) closeBlocked(ctx context.Context, userID string, n *Notebook) error {
	if n.Kind != KindMatch || n.Ended {
		return nil
	}
	var err error
	n.Ended, err = account.Blocked(ctx, s.DB, s.Keys, userID, n.peer)
	return err
}

// List returns my notebooks that have pages in them, newest activity first.
func (s *Service) List(ctx context.Context, userID string) ([]Notebook, error) {
	rows, err := s.DB.Query(ctx, selectNotebook+`
		WHERE (n.user_a = $1 OR n.user_b = $1) AND n.entry_count > 0
		ORDER BY n.updated_at DESC LIMIT 500`, userID)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, s.scan)
	if err != nil {
		return nil, err
	}
	for i := range list {
		if err := s.closeBlocked(ctx, userID, &list[i]); err != nil {
			return nil, err
		}
	}
	return list, nil
}

// Entries returns the next few entries after a sequence number. Call it until it returns none.
func (s *Service) Entries(ctx context.Context, userID, id string, after int) ([]Entry, error) {
	if _, err := s.get(ctx, userID, id); err != nil {
		return nil, err
	}
	rows, err := s.DB.Query(ctx, `
		SELECT seq, author_id = $1,
		       CASE WHEN author_id = $1 THEN recipient_key ELSE sender_key END,
		       CASE WHEN author_id = $1 THEN sender_key ELSE recipient_key END, box, created_at,
		       EXISTS (SELECT 1 FROM badges b WHERE b.user_id = author_id AND b.badge = 'crown')
		FROM notebook_entries WHERE notebook_id = $2 AND seq > $3
		ORDER BY seq LIMIT $4`, userID, id, after, entriesPerPage)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (Entry, error) {
		var e Entry
		err := r.Scan(&e.Seq, &e.Mine, &e.PeerKey, &e.MyKey, &e.Box, &e.CreatedAt, &e.Photos)
		return e, err
	})
}

// Add appends an encrypted entry and tells the other person. Sending the same
// client_id again returns the first result, so a phone can retry safely.
func (s *Service) Add(ctx context.Context, userID, id string, in NewEntry) (Notebook, error) {
	if !uuidRe.MatchString(id) {
		return Notebook{}, ErrNotFound
	}
	// 40 = 24-byte nonce + 16-byte tag
	if !uuidRe.MatchString(in.ClientID) || len(in.Box) <= 40 || len(in.Box) > MaxBox {
		return Notebook{}, ErrBadEntry
	}
	// Before the transaction: it takes its own connection, and the pool is small.
	if err := s.allow(ctx, "entry:"+userID, DailyEntries); err != nil {
		return Notebook{}, err
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Notebook{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	// The row lock puts two writers in order, so each entry gets its own number.
	var kind, peer string
	var count int
	var lastMine, ended bool
	err = tx.QueryRow(ctx, `
		SELECT kind, CASE WHEN user_a = $1 THEN user_b ELSE user_a END::text, entry_count,
		       coalesce(last_author = $1, false), ended_at IS NOT NULL
		FROM notebooks
		WHERE id = $2 AND (user_a = $1 OR (user_b = $1 AND (kind = 'match' OR entry_count > 0)))
		FOR UPDATE`, userID, id).Scan(&kind, &peer, &count, &lastMine, &ended)
	if errors.Is(err, pgx.ErrNoRows) {
		return Notebook{}, ErrNotFound
	}
	if err != nil {
		return Notebook{}, err
	}

	var repeat bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM notebook_entries
		WHERE notebook_id = $1 AND client_id = $2 AND author_id = $3)`, id, in.ClientID, userID).Scan(&repeat); err != nil {
		return Notebook{}, err
	}
	if repeat {
		tx.Rollback(ctx) //nolint:errcheck
		return s.get(ctx, userID, id)
	}

	if ended {
		return Notebook{}, ErrEnded
	}
	if kind == KindBottle && lastMine {
		return Notebook{}, ErrNotYourTurn
	}
	if kind == KindBottle && count == 0 {
		if err := lockBottles(ctx, tx, userID, peer); err != nil {
			return Notebook{}, err
		}
		if busy, err := hasBottle(ctx, tx, userID); err != nil {
			return Notebook{}, err
		} else if busy {
			return Notebook{}, ErrBottleAtSea
		}
		// They got another bottle after the draw. The app draws again when it sees "not ready".
		if busy, err := hasBottle(ctx, tx, peer); err != nil {
			return Notebook{}, err
		} else if busy {
			return Notebook{}, ErrNotReady
		}
	}
	blocked, err := account.Blocked(ctx, tx, s.Keys, userID, peer)
	if err != nil {
		return Notebook{}, err
	}
	if blocked {
		return Notebook{}, ErrEnded
	}

	// Both keys must be the current ones, or the other phone can't open the box.
	var peerHasKey, keysMatch bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM user_keys WHERE user_id = $2 AND purpose = $3),
		       EXISTS (SELECT 1 FROM user_keys WHERE user_id = $1 AND purpose = $3 AND public_key = $4)
		   AND EXISTS (SELECT 1 FROM user_keys WHERE user_id = $2 AND purpose = $3 AND public_key = $5)`,
		userID, peer, kind, in.SenderKey, in.RecipientKey).Scan(&peerHasKey, &keysMatch); err != nil {
		return Notebook{}, err
	}
	if !peerHasKey {
		return Notebook{}, ErrNotReady
	}
	if !keysMatch {
		return Notebook{}, ErrKeyChanged
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO notebook_entries (notebook_id, seq, client_id, author_id, sender_key, recipient_key, box)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`,
		id, count+1, in.ClientID, userID, in.SenderKey, in.RecipientKey, in.Box); err != nil {
		return Notebook{}, err
	}
	// read_* is left alone: my own entry must not mark an unread one from them as read.
	if _, err := tx.Exec(ctx,
		"UPDATE notebooks SET entry_count = $2, last_author = $3, updated_at = now() WHERE id = $1", id, count+1, userID); err != nil {
		return Notebook{}, err
	}
	outboxKind := "bottle"
	if kind == KindMatch {
		outboxKind = "notebook"
	}
	if _, err := tx.Exec(ctx, "INSERT INTO outbox (user_id, kind, ref) VALUES ($1, $2, $3)", peer, outboxKind, id); err != nil {
		return Notebook{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Notebook{}, err
	}
	s.nudge(id, peer, userID)
	return s.get(ctx, userID, id)
}

// nudge tells the open tabs of these people to look at a notebook again.
func (s *Service) nudge(id string, userIDs ...string) {
	for _, u := range userIDs {
		s.Live.Send(u, live.Event{Type: "notebook", Ref: id})
	}
}

// Presence is called when a person opens or closes qpid. It tells whoever shares a bottle with them.
func (s *Service) Presence(ctx context.Context, userID string, here bool) error {
	if !here {
		// Draw needs to know when they were here last.
		if _, err := s.DB.Exec(ctx, `UPDATE sessions SET last_used_at = now()
			WHERE token_hash = (SELECT token_hash FROM sessions WHERE user_id = $1 ORDER BY last_used_at DESC LIMIT 1)`, userID); err != nil {
			return err
		}
	}
	rows, err := s.DB.Query(ctx, `SELECT n.id::text, CASE WHEN n.user_a = $1 THEN n.user_b ELSE n.user_a END::text
		FROM notebooks n WHERE (n.user_a = $1 OR n.user_b = $1) AND `+openBottle, userID)
	if err != nil {
		return err
	}
	var id, peer string
	_, err = pgx.ForEachRow(rows, []any{&id, &peer}, func() error {
		s.Live.Send(peer, live.Event{Type: "presence", Ref: id})
		return nil
	})
	return err
}

// openBottle is the condition for a bottle that keeps its two writers busy: thrown, and not ended.
const openBottle = "n.kind = 'bottle' AND n.entry_count > 0 AND n.ended_at IS NULL"

// hasBottle tells if a user has an open bottle, thrown or found, and so can't take another. Everyone has at most
// one, and lets it drift away before the next one. A crown can have any number. Call lockBottles first.
func hasBottle(ctx context.Context, tx pgx.Tx, userID string) (bool, error) {
	var busy bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM notebooks n
		WHERE (n.user_a = $1 OR n.user_b = $1) AND `+openBottle+`)
		AND NOT EXISTS (SELECT 1 FROM badges WHERE user_id = $1 AND badge = 'crown')`, userID).Scan(&busy)
	return busy, err
}

// lockBottles puts throws that involve the same people in order. The locks are taken
// in sorted order, so two people who throw to each other can't wait for each other forever.
func lockBottles(ctx context.Context, tx pgx.Tx, userIDs ...string) error {
	sort.Strings(userIDs)
	for _, id := range userIDs {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended('bottle:' || $1, 0))", id); err != nil {
			return err
		}
	}
	return nil
}

// MarkRead records how far I have read. Once I have read it all, its notifications are read too.
func (s *Service) MarkRead(ctx context.Context, userID, id string, seq int) error {
	if err := s.update(ctx, `
		UPDATE notebooks SET
			read_a = CASE WHEN user_a = $1 THEN greatest(read_a, least($3, entry_count)) ELSE read_a END,
			read_b = CASE WHEN user_b = $1 THEN greatest(read_b, least($3, entry_count)) ELSE read_b END
		WHERE id = $2 AND (user_a = $1 OR user_b = $1)`, userID, id, seq); err != nil {
		return err
	}
	tag, err := s.DB.Exec(ctx, `
		UPDATE outbox SET read_at = now() WHERE user_id = $1 AND ref = $2 AND read_at IS NULL
		  AND $3 >= (SELECT entry_count FROM notebooks WHERE id::text = $2)`, userID, id, seq)
	if err == nil && tag.RowsAffected() > 0 {
		s.Live.Send(userID, live.Event{Type: "read"}) // the bell counts again
	}
	return err
}

// End lets a bottle drift away: nobody can write in it any more. A bottle that its reader never
// opened disappears, so that they don't find one that is already over.
func (s *Service) End(ctx context.Context, userID, id string) error {
	if !uuidRe.MatchString(id) {
		return ErrNotFound
	}
	var reader string
	err := s.DB.QueryRow(ctx, `
		WITH gone AS (DELETE FROM notebooks
			WHERE id = $2 AND kind = 'bottle' AND user_a = $1 AND entry_count = 1 AND read_b = 0 AND ended_at IS NULL
			RETURNING id, user_b),
		quiet AS (DELETE FROM outbox USING gone WHERE outbox.user_id = gone.user_b AND outbox.ref = gone.id::text)
		SELECT user_b::text FROM gone`, userID, id).Scan(&reader)
	if err == nil {
		s.nudge(id, reader, userID)
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	return s.close(ctx, userID, id)
}

func (s *Service) close(ctx context.Context, userID, id string) error {
	if err := s.update(ctx, `
		UPDATE notebooks SET ended_at = coalesce(ended_at, now())
		WHERE id = $2 AND kind = 'bottle' AND (user_a = $1 OR user_b = $1)`, userID, id); err != nil {
		return err
	}
	n, err := s.get(ctx, userID, id)
	if err == nil {
		s.nudge(id, n.peer, userID)
	}
	return err
}

// Leave takes a person away from the sea for good: no new bottles, and the open one drifts away.
func (s *Service) Leave(ctx context.Context, userID string) error {
	if _, err := s.DB.Exec(ctx, "DELETE FROM user_keys WHERE user_id = $1", userID); err != nil {
		return err
	}
	rows, err := s.DB.Query(ctx, `
		UPDATE notebooks n SET ended_at = now() WHERE (n.user_a = $1 OR n.user_b = $1) AND `+openBottle+`
		RETURNING n.id::text, CASE WHEN n.user_a = $1 THEN n.user_b ELSE n.user_a END::text`, userID)
	if err != nil {
		return err
	}
	var id, peer string
	_, err = pgx.ForEachRow(rows, []any{&id, &peer}, func() error {
		s.nudge(id, peer)
		return nil
	})
	return err
}

// Complaint is what someone says about a bottle.
type Complaint struct {
	Reason string `json:"reason"`
	// Keys open the pages between these two people, so that a moderator can read them. The app computes
	// them from its own secret key and the other person's public key. They open nobody else's pages.
	Keys [][]byte `json:"keys"`
}

// Report ends a bottle and keeps these two apart from now on.
func (s *Service) Report(ctx context.Context, userID, id string, c Complaint) error {
	if utf8.RuneCountInString(c.Reason) > 500 || len(c.Keys) > 10 {
		return ErrBadEntry
	}
	for _, k := range c.Keys {
		if len(k) != 32 {
			return ErrBadEntry
		}
	}
	if c.Keys == nil {
		c.Keys = [][]byte{}
	}
	if err := s.close(ctx, userID, id); err != nil {
		return err
	}
	_, err := s.DB.Exec(ctx, `
		INSERT INTO notebook_reports (reporter_id, reported_id, notebook_id, reason, keys)
		SELECT $1, CASE WHEN user_a = $1 THEN user_b ELSE user_a END, id, $3, $4 FROM notebooks WHERE id = $2
		ON CONFLICT DO NOTHING`, userID, id, c.Reason, c.Keys)
	return err
}

func (s *Service) update(ctx context.Context, sql, userID, id string, args ...any) error {
	if !uuidRe.MatchString(id) {
		return ErrNotFound
	}
	tag, err := s.DB.Exec(ctx, sql, append([]any{userID, id}, args...)...)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) allow(ctx context.Context, key string, limit int) error {
	if s.Limiter == nil {
		return nil
	}
	ok, err := s.Limiter.Allow(ctx, key, limit, 24*time.Hour)
	if err != nil {
		return err
	}
	if !ok {
		return ErrTooMany
	}
	return nil
}
