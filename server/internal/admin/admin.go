// Package admin is a small page for people who look after qpid. It shows reported bottles and profiles.
package admin

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/nacl/secretbox"

	"github.com/pradyotr/qpid/server/internal/account"
	"github.com/pradyotr/qpid/server/internal/live"
	"github.com/pradyotr/qpid/server/internal/ratelimit"
)

// Admin serves /admin. An empty password turns it off.
type Admin struct {
	DB       *pgxpool.Pool
	Live     *live.Hub
	Limiter  *ratelimit.Limiter
	Password string
	ClientIP func(*http.Request) string
}

// Routes adds the pages.
func (a *Admin) Routes(mux *http.ServeMux) {
	if a.Password == "" {
		return
	}
	mux.Handle("GET /admin", a.guard(a.list))
	mux.Handle("POST /admin/reports/{id}", a.guard(a.close))
	mux.Handle("POST /admin/profiles/{id}", a.guard(a.closeProfile))
}

func (a *Admin) guard(h http.HandlerFunc) http.Handler {
	want := sha256.Sum256([]byte(a.Password))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := a.Limiter.Allow(r.Context(), "admin:"+a.ClientIP(r), 300, time.Hour)
		if err != nil || !ok {
			http.Error(w, "too many requests", http.StatusTooManyRequests)
			return
		}
		_, pass, _ := r.BasicAuth()
		got := sha256.Sum256([]byte(pass))
		if subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
			w.Header().Set("WWW-Authenticate", `Basic realm="qpid"`)
			http.Error(w, "password, please", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'")
		h(w, r)
	})
}

type report struct {
	ID, Reason string
	At         time.Time
	Before     int // how often the reported person was reported before
	notebook   string
	reporter   string
	keys       [][]byte
	Entries    []entry
}

type entry struct {
	By    string
	At    time.Time
	Open  bool
	Pages []page
	Marks int // doodles on older pages
}

type page struct {
	Body    string `json:"body"`
	Strokes []struct {
		Points [][]float64 `json:"points"`
	} `json:"strokes"`
	Stickers []json.RawMessage `json:"stickers"`
}

// Lines returns the doodles as SVG points, on a page 100 wide.
func (p page) Lines() []string {
	out := []string{}
	for _, s := range p.Strokes {
		var b strings.Builder
		for _, pt := range s.Points {
			if len(pt) >= 2 {
				fmt.Fprintf(&b, "%.1f,%.1f ", pt[0]*100, pt[1]*100)
			}
		}
		out = append(out, b.String())
	}
	return out
}

func (a *Admin) list(w http.ResponseWriter, r *http.Request) {
	reports, err := a.open(r.Context())
	var profiles []profile
	if err == nil {
		profiles, err = a.openProfiles(r.Context())
	}
	if err != nil {
		slog.Error("admin", "err", err)
		http.Error(w, "something went wrong", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if err := view.Execute(w, map[string]any{"Bottles": reports, "Profiles": profiles}); err != nil {
		slog.Error("admin page", "err", err)
	}
}

func (a *Admin) open(ctx context.Context) ([]report, error) {
	rows, err := a.DB.Query(ctx, `
		SELECT r.id::text, r.reason, r.created_at, r.notebook_id::text, r.reporter_id::text, r.keys,
		       (SELECT count(*) FROM notebook_reports x WHERE x.reported_id = r.reported_id AND x.id <> r.id)
		FROM notebook_reports r WHERE r.closed_at IS NULL ORDER BY r.created_at LIMIT 20`)
	if err != nil {
		return nil, err
	}
	reports, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (report, error) {
		var x report
		err := row.Scan(&x.ID, &x.Reason, &x.At, &x.notebook, &x.reporter, &x.keys, &x.Before)
		return x, err
	})
	if err != nil {
		return nil, err
	}
	for i := range reports {
		x := &reports[i]
		rows, err := a.DB.Query(ctx, `
			SELECT author_id::text, created_at, box FROM notebook_entries WHERE notebook_id = $1 ORDER BY seq LIMIT 100`, x.notebook)
		if err != nil {
			return nil, err
		}
		x.Entries, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (entry, error) {
			var author string
			var box []byte
			e := entry{By: "reported person"}
			if err := row.Scan(&author, &e.At, &box); err != nil {
				return e, err
			}
			if author == x.reporter {
				e.By = "reporter"
			}
			var in struct{ Pages, Marks []page }
			if text, ok := unlock(box, x.keys); ok && json.Unmarshal(text, &in) == nil {
				e.Open, e.Pages, e.Marks = true, in.Pages, len(in.Marks)
			}
			return e, nil
		})
		if err != nil {
			return nil, err
		}
	}
	return reports, nil
}

type profile struct {
	ID, Reason                 string
	At                         time.Time
	Username, DisplayName, Bio string
	Picture                    *string
	Before                     int
}

func (a *Admin) openProfiles(ctx context.Context) ([]profile, error) {
	rows, err := a.DB.Query(ctx, `
		SELECT r.id::text, r.reason, r.created_at, p.username, p.display_name, p.bio, p.picture::text,
		       (SELECT count(*) FROM profile_reports x WHERE x.reported_id = r.reported_id AND x.id <> r.id)
		FROM profile_reports r JOIN profiles p ON p.user_id = r.reported_id
		WHERE r.closed_at IS NULL ORDER BY r.created_at LIMIT 50`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (profile, error) {
		var x profile
		err := row.Scan(&x.ID, &x.Reason, &x.At, &x.Username, &x.DisplayName, &x.Bio, &x.Picture, &x.Before)
		return x, err
	})
}

// closeProfile finishes a report about a profile: "clear" empties the profile, "ban" bans the person.
func (a *Admin) closeProfile(w http.ResponseWriter, r *http.Request) {
	ctx, outcome := r.Context(), r.FormValue("outcome")
	if outcome != "ban" && outcome != "clear" && outcome != "dismiss" {
		http.Error(w, "unknown outcome", http.StatusBadRequest)
		return
	}
	var reported string
	err := a.DB.QueryRow(ctx, `
		UPDATE profile_reports SET closed_at = now(), outcome = $2
		WHERE id::text = $1 AND closed_at IS NULL RETURNING reported_id::text`, r.PathValue("id"), outcome).Scan(&reported)
	if err == nil && outcome != "dismiss" {
		_, err = a.DB.Exec(ctx, "UPDATE profiles SET display_name = username, bio = '' WHERE user_id = $1", reported)
		if err == nil {
			err = account.RemovePicture(ctx, a.DB, reported)
		}
	}
	if err == nil && outcome == "ban" {
		err = a.Ban(ctx, reported)
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		slog.Error("admin", "err", err)
		http.Error(w, "something went wrong", http.StatusInternalServerError)
		return
	}
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

// unlock opens a box with the first key that fits. A NaCl box is a secretbox whose key both sides can compute.
func unlock(box []byte, keys [][]byte) ([]byte, bool) {
	if len(box) < 24 {
		return nil, false
	}
	for _, k := range keys {
		if len(k) != 32 {
			continue
		}
		if text, ok := secretbox.Open(nil, box[24:], (*[24]byte)(box[:24]), (*[32]byte)(k)); ok {
			return text, true
		}
	}
	return nil, false
}

// close finishes a report: "ban" also bans the reported person.
func (a *Admin) close(w http.ResponseWriter, r *http.Request) {
	outcome := r.FormValue("outcome")
	if outcome != "ban" && outcome != "dismiss" {
		http.Error(w, "unknown outcome", http.StatusBadRequest)
		return
	}
	var reported string
	err := a.DB.QueryRow(r.Context(), `
		UPDATE notebook_reports SET closed_at = now(), outcome = $2, keys = '{}'
		WHERE id::text = $1 AND closed_at IS NULL RETURNING reported_id::text`, r.PathValue("id"), outcome).Scan(&reported)
	if err == nil && outcome == "ban" {
		err = a.Ban(r.Context(), reported)
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		slog.Error("admin", "err", err)
		http.Error(w, "something went wrong", http.StatusInternalServerError)
		return
	}
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

// Ban signs a person out for good, ends their bottles and takes them away from the sea.
func (a *Admin) Ban(ctx context.Context, userID string) error {
	var peers []string
	err := pgx.BeginFunc(ctx, a.DB, func(tx pgx.Tx) error {
		for _, sql := range []string{
			"UPDATE users SET banned_at = now() WHERE id = $1",
			"DELETE FROM sessions WHERE user_id = $1",
			"DELETE FROM user_keys WHERE user_id = $1",
		} {
			if _, err := tx.Exec(ctx, sql, userID); err != nil {
				return err
			}
		}
		rows, err := tx.Query(ctx, `
			UPDATE notebooks SET ended_at = now()
			WHERE kind = 'bottle' AND ended_at IS NULL AND (user_a = $1 OR user_b = $1)
			RETURNING CASE WHEN user_a = $1 THEN user_b ELSE user_a END::text`, userID)
		if err != nil {
			return err
		}
		peers, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err
	})
	if err != nil {
		return err
	}
	a.Live.Kick(userID)
	for _, p := range peers {
		a.Live.Send(p, live.Event{Type: "presence"})
	}
	return nil
}

//go:embed admin.html
var html string

var view = template.Must(template.New("admin").Parse(html))
