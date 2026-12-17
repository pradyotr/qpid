// Package ratelimit is a fixed-window counter kept in Postgres. It needs no extra
// infrastructure for the MVP. Move it to Redis when the write load needs that.
package ratelimit

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Limiter counts events per key.
type Limiter struct{ db *pgxpool.Pool }

// New returns a Limiter that uses the given pool.
func New(db *pgxpool.Pool) *Limiter { return &Limiter{db: db} }

// Count returns how many events key has in its current window, without adding one.
func (l *Limiter) Count(ctx context.Context, key string, window time.Duration) (int, error) {
	var n int
	err := l.db.QueryRow(ctx, `SELECT coalesce(max(count), 0) FROM rate_limits
		WHERE key = $1 AND window_start >= now() - make_interval(secs => $2)`, key, window.Seconds()).Scan(&n)
	return n, err
}

// Allow records one event for key and reports whether it is within limit for the window.
// Keys must never contain raw phone numbers. Use hashes.
func (l *Limiter) Allow(ctx context.Context, key string, limit int, window time.Duration) (bool, error) {
	var count int
	err := l.db.QueryRow(ctx, `
		INSERT INTO rate_limits AS r (key, window_start, count) VALUES ($1, now(), 1)
		ON CONFLICT (key) DO UPDATE SET
			count = CASE WHEN r.window_start < now() - make_interval(secs => $2) THEN 1 ELSE r.count + 1 END,
			window_start = CASE WHEN r.window_start < now() - make_interval(secs => $2) THEN now() ELSE r.window_start END
		RETURNING count`, key, window.Seconds()).Scan(&count)
	if err != nil {
		return false, err
	}
	return count <= limit, nil
}
