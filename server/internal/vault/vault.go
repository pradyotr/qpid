// Package vault keeps a person's letters, locked. Every item is encrypted in the browser with a key
// that the server never sees, so this package only stores boxes and counts their changes.
package vault

import (
	"context"
	"errors"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/pradyotr/qpid/server/internal/live"
	"github.com/pradyotr/qpid/server/internal/ratelimit"
)

const (
	// MaxBox bounds one item: a letter with its photos.
	MaxBox = 3 << 20
	// MaxBytes bounds everything that one person keeps.
	MaxBytes = 100 << 20
	// DailyWrites bounds changes per person per day.
	DailyWrites = 3000

	pageBytes = 4 << 20
	pageItems = 200
)

var (
	ErrBadItem = errors.New("that letter can't be saved")
	ErrFull    = errors.New("your diary is full. delete a few letters with photos to make room")
	ErrTooMany = errors.New("that's a lot of writing for one day, try again tomorrow")
)

var uuidRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// Service stores vaults.
type Service struct {
	DB      *pgxpool.Pool
	Limiter *ratelimit.Limiter
	Live    *live.Hub
}

// Item is one locked thing. A null box means that it was deleted.
type Item struct {
	ID  string `json:"id"`
	Rev int64  `json:"rev"`
	Box []byte `json:"box"`
}

// Changes returns what changed after rev, oldest first, in parts. Call it until it returns nothing.
func (s *Service) Changes(ctx context.Context, userID string, after int64) ([]Item, error) {
	rows, err := s.DB.Query(ctx, `
		SELECT id::text, rev, box FROM (
			SELECT id, rev, box, row_number() OVER w AS n, sum(coalesce(octet_length(box), 0)) OVER w AS upto
			FROM vault_items WHERE user_id = $1 AND rev > $2 WINDOW w AS (ORDER BY rev)) x
		WHERE n = 1 OR (n <= $3 AND upto <= $4) ORDER BY rev`, userID, after, pageItems, pageBytes)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Item])
}

// Put saves one item, or deletes it if the box is nil. The last write wins. It returns the new rev.
func (s *Service) Put(ctx context.Context, userID, id string, box []byte) (int64, error) {
	// 40 = 24-byte nonce + 16-byte tag
	if !uuidRe.MatchString(id) || (box != nil && len(box) <= 40) || len(box) > MaxBox {
		return 0, ErrBadItem
	}
	if s.Limiter != nil {
		ok, err := s.Limiter.Allow(ctx, "vault:"+userID, DailyWrites, 24*time.Hour)
		if err != nil {
			return 0, err
		}
		if !ok {
			return 0, ErrTooMany
		}
	}
	var rev int64
	err := pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		// The row lock puts writers in order, so a browser never misses a rev that commits late.
		var total int64
		if err := tx.QueryRow(ctx, `
			UPDATE users SET vault_rev = vault_rev + 1, vault_bytes = vault_bytes + $3
				- coalesce((SELECT octet_length(box) FROM vault_items WHERE user_id = $1 AND id = $2), 0)
			WHERE id = $1 RETURNING vault_rev, vault_bytes`, userID, id, len(box)).Scan(&rev, &total); err != nil {
			return err
		}
		if box != nil && total > MaxBytes {
			return ErrFull
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO vault_items (user_id, id, rev, box) VALUES ($1, $2, $3, $4)
			ON CONFLICT (user_id, id) DO UPDATE SET rev = EXCLUDED.rev, box = EXCLUDED.box, updated_at = now()`,
			userID, id, rev, box)
		return err
	})
	if err != nil {
		return 0, err
	}
	s.Live.Send(userID, live.Event{Type: "vault"}) // other browsers of the same person
	return rev, nil
}
