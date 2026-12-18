// Package admin is a small page for people who look after qpid. It shows reports and accounts. It can't show
// letters, wishes or matches.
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
	"net/url"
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
	Network  func(*http.Request) string // a key for the limit on tries
}

// Routes adds the pages.
func (a *Admin) Routes(mux *http.ServeMux) {
	if a.Password == "" {
		return
	}
	mux.Handle("GET /admin", a.guard(a.list))
	mux.Handle("GET /admin/people", a.guard(a.people))
	mux.Handle("POST /admin/people/{id}", a.guard(a.changePerson))
	mux.Handle("POST /admin/reports/{id}", a.guard(a.close))
	mux.Handle("POST /admin/profiles/{id}", a.guard(a.closeProfile))
}

func (a *Admin) guard(h http.HandlerFunc) http.Handler {
	want := sha256.Sum256([]byte(a.Password))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, err := a.Limiter.Allow(r.Context(), "admin:"+a.Network(r), 300, time.Hour)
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
	a.show(w, r, "reports", map[string]any{"Bottles": reports, "Profiles": profiles})
}

// show renders a page, with the numbers at the top.
func (a *Admin) show(w http.ResponseWriter, r *http.Request, page string, data map[string]any) {
	var n struct{ Profiles, Guests, Today, Reports, Banned int }
	if err := a.DB.QueryRow(r.Context(), `
		SELECT (SELECT count(*) FROM users u WHERE EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.id)),
		       (SELECT count(*) FROM users u WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.id)),
		       (SELECT count(DISTINCT user_id) FROM sessions WHERE last_used_at > now() - interval '1 day'),
		       (SELECT count(*) FROM notebook_reports WHERE closed_at IS NULL) + (SELECT count(*) FROM profile_reports WHERE closed_at IS NULL),
		       (SELECT count(*) FROM users WHERE banned_at IS NOT NULL)`).
		Scan(&n.Profiles, &n.Guests, &n.Today, &n.Reports, &n.Banned); err != nil {
		a.oops(w, err)
		return
	}
	data["Page"], data["N"], data["Here"] = page, n, len(a.Live.Everyone())
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if err := view.Execute(w, data); err != nil {
		slog.Error("admin page", "err", err)
	}
}

func (a *Admin) oops(w http.ResponseWriter, err error) {
	slog.Error("admin", "err", err)
	http.Error(w, "something went wrong", http.StatusInternalServerError)
}

type person struct {
	ID, Name, Username, Bio string
	Picture                 *string
	Joined                  time.Time
	Seen                    *time.Time
	Reported                int
	Guest, Banned, Here     bool
	Crown, Captain          bool
}

// people lists accounts. Guests appear only when they are banned: there is nothing to know about the others.
func (a *Admin) people(w http.ResponseWriter, r *http.Request) {
	q, show := strings.TrimSpace(r.URL.Query().Get("q")), r.URL.Query().Get("show")
	like := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(strings.TrimPrefix(q, "@"))
	rows, err := a.DB.Query(r.Context(), `
		SELECT u.id::text, coalesce(p.display_name, 'guest'), coalesce(p.username, ''), coalesce(p.bio, ''), p.picture::text, u.created_at,
		       (SELECT max(last_used_at) FROM sessions s WHERE s.user_id = u.id),
		       (SELECT count(*) FROM notebook_reports x WHERE x.reported_id = u.id) + (SELECT count(*) FROM profile_reports x WHERE x.reported_id = u.id),
		       p.user_id IS NULL, u.banned_at IS NOT NULL,
		       EXISTS (SELECT 1 FROM badges b WHERE b.user_id = u.id AND b.badge = 'crown'),
		       EXISTS (SELECT 1 FROM badges b WHERE b.user_id = u.id AND b.badge = 'captain')
		FROM users u LEFT JOIN profiles p ON p.user_id = u.id
		WHERE (p.user_id IS NOT NULL OR u.banned_at IS NOT NULL)
		  AND ($1 = '' OR p.username ILIKE '%' || $1 || '%' OR p.display_name ILIKE '%' || $1 || '%')
		  AND ($2 <> 'banned' OR u.banned_at IS NOT NULL)
		  AND ($2 <> 'badges' OR EXISTS (SELECT 1 FROM badges b WHERE b.user_id = u.id))
		ORDER BY u.created_at DESC LIMIT 100`, like, show)
	if err != nil {
		a.oops(w, err)
		return
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (person, error) {
		var x person
		err := row.Scan(&x.ID, &x.Name, &x.Username, &x.Bio, &x.Picture, &x.Joined, &x.Seen, &x.Reported, &x.Guest, &x.Banned, &x.Crown, &x.Captain)
		x.Here = a.Live.Here(x.ID)
		return x, err
	})
	if err != nil {
		a.oops(w, err)
		return
	}
	a.show(w, r, "people", map[string]any{"People": list, "Q": q, "Show": show})
}

// changePerson bans, unbans, empties a profile, or gives or takes a badge.
func (a *Admin) changePerson(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("id")
	var exists bool
	if err := a.DB.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM users WHERE id::text = $1)", id).Scan(&exists); err != nil {
		a.oops(w, err)
		return
	}
	if !exists {
		http.Error(w, "that account is gone", http.StatusNotFound)
		return
	}
	var err error
	switch r.FormValue("do") {
	case "ban":
		err = a.Ban(ctx, id)
	case "unban":
		if _, err = a.DB.Exec(ctx, "UPDATE users SET banned_at = NULL WHERE id = $1", id); err == nil {
			_, err = a.DB.Exec(ctx, "DELETE FROM banned_nets WHERE user_id = $1", id)
		}
	case "clear":
		err = a.clear(ctx, id)
	case "crown", "captain":
		err = a.SetBadge(ctx, id, r.FormValue("do"), true)
	case "uncrown":
		err = a.SetBadge(ctx, id, account.Crown, false)
	case "uncaptain":
		err = a.SetBadge(ctx, id, account.Captain, false)
	default:
		http.Error(w, "unknown action", http.StatusBadRequest)
		return
	}
	if err != nil {
		a.oops(w, err)
		return
	}
	http.Redirect(w, r, "/admin/people?q="+url.QueryEscape(r.FormValue("q"))+"&show="+url.QueryEscape(r.FormValue("show")), http.StatusSeeOther)
}

// SetBadge gives or takes a badge. Only profiles get badges: they are shown next to a profile.
// The crown makes the wishes that are out now last forever, and taking it gives them their usual end again.
// The captain's hat comes with a thank-you in the notifications, so that the badge doesn't appear out of nowhere.
func (a *Admin) SetBadge(ctx context.Context, userID, badge string, on bool) error {
	err := pgx.BeginFunc(ctx, a.DB, func(tx pgx.Tx) error {
		if on {
			tag, err := tx.Exec(ctx, `INSERT INTO badges (user_id, badge) SELECT user_id, $2 FROM profiles WHERE user_id = $1
				ON CONFLICT DO NOTHING`, userID, badge)
			if err != nil || tag.RowsAffected() == 0 {
				return err // no profile, or they have it already
			}
			if badge == account.Captain {
				_, err = tx.Exec(ctx, "INSERT INTO outbox (user_id, kind) VALUES ($1, 'captain')", userID)
			}
		} else {
			_, err := tx.Exec(ctx, "DELETE FROM badges WHERE user_id = $1 AND badge = $2", userID, badge)
			if err != nil {
				return err
			}
		}
		if badge != account.Crown {
			return nil
		}
		_, limits, err := account.LimitsOf(ctx, tx, userID)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE intents SET expires_at = refreshed_at + make_interval(days => $2)
			WHERE owner_id = $1 AND status = 'active' AND expires_at > now()`, userID, limits.WindowDays)
		return err
	})
	if err != nil {
		return err
	}
	a.Live.Send(userID, live.Event{Type: "badge"})
	return nil
}

// clear removes the picture, the name and the bio of a profile.
func (a *Admin) clear(ctx context.Context, userID string) error {
	if _, err := a.DB.Exec(ctx, "UPDATE profiles SET display_name = username, bio = '' WHERE user_id = $1", userID); err != nil {
		return err
	}
	return account.RemovePicture(ctx, a.DB, userID)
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
		err = a.clear(ctx, reported)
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
			// No new guests from their networks for a day. Others there can still make a profile.
			`INSERT INTO banned_nets (net_hash, user_id, until)
				SELECT DISTINCT net_hash, user_id, now() + interval '1 day' FROM sessions WHERE user_id = $1 AND net_hash IS NOT NULL
				ON CONFLICT (net_hash, user_id) DO UPDATE SET until = EXCLUDED.until`,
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
