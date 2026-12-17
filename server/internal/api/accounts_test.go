package api

// Integration tests over HTTP. They need Postgres, see matching_test.go.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/pradyotr/qpid/server/internal/admin"
	"github.com/pradyotr/qpid/server/internal/auth"
	"github.com/pradyotr/qpid/server/internal/botcheck"
	"github.com/pradyotr/qpid/server/internal/db"
	"github.com/pradyotr/qpid/server/internal/hashing"
	"github.com/pradyotr/qpid/server/internal/live"
	"github.com/pradyotr/qpid/server/internal/matching"
	"github.com/pradyotr/qpid/server/internal/notebook"
	"github.com/pradyotr/qpid/server/internal/ratelimit"
	"github.com/pradyotr/qpid/server/internal/vault"
)

// client is one browser.
type client struct {
	t      *testing.T
	h      http.Handler
	db     *pgxpool.Pool
	inbox  *inbox
	auth   *auth.Service
	cookie *http.Cookie
	header map[string]string
}

func setup(t *testing.T) *client { return setupWith(t, nil) }

func setupWith(t *testing.T, bots *botcheck.Checker) *client {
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
	if _, err := pool.Exec(ctx, "TRUNCATE users, otp_codes, rate_limits, outbox CASCADE"); err != nil {
		t.Fatal(err)
	}
	keys, err := hashing.New(1, map[int16][]byte{1: bytes.Repeat([]byte{9}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	l := ratelimit.New(pool)
	hub, box := live.New(), &inbox{}
	s := &Server{
		Live: hub, Admin: &admin.Admin{DB: pool, Live: hub, Limiter: l, Password: "open sesame"},
		DB: pool, Auth: &auth.Service{DB: pool, Keys: keys, SMS: auth.LogSMS{}, Mail: box, Limiter: l},
		Matching: &matching.Service{DB: pool, Keys: keys, Limiter: l}, Notebooks: &notebook.Service{DB: pool, Keys: keys, Limiter: l, Live: hub},
		Vault:    &vault.Service{DB: pool, Limiter: l, Live: hub},
		OpenAuth: true, SecureCookies: true, Bots: bots,
	}
	return &client{t: t, h: s.Routes(), db: pool, inbox: box, auth: s.Auth}
}

// inbox keeps the last email, or fails.
type inbox struct {
	to, code string
	down     bool
}

func (i *inbox) Send(_ context.Context, to, subject, text string) error {
	if i.down {
		return errors.New("down")
	}
	i.to, i.code = to, subject[len(subject)-6:]
	return nil
}

// another is a second browser on the same server.
func (c *client) another() *client { return &client{t: c.t, h: c.h, db: c.db, inbox: c.inbox} }

type obj = map[string]any

// do sends a request, checks the status, keeps the cookie and returns the body.
func (c *client) do(status int, method, path string, body any) obj {
	c.t.Helper()
	b, _ := json.Marshal(body)
	r := httptest.NewRequest(method, path, bytes.NewReader(b))
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	for k, v := range c.header {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, r)
	if w.Code != status {
		c.t.Fatalf("%s %s = %d %s, want %d", method, path, w.Code, w.Body, status)
	}
	for _, ck := range w.Result().Cookies() {
		c.cookie = ck
		if ck.MaxAge < 0 {
			c.cookie = nil
		}
	}
	out := obj{}
	json.Unmarshal(w.Body.Bytes(), &out) //nolint:errcheck
	return out
}

func (c *client) code(status int, code, method, path string, body any) {
	c.t.Helper()
	if got := c.do(status, method, path, body); got["error"] != code {
		c.t.Fatalf("%s %s: error %v, want %s", method, path, got["error"], code)
	}
}

func k(b byte, n int) []byte { return bytes.Repeat([]byte{b}, n) }

func signUp(username string, password byte) obj {
	return obj{"username": username, "display_name": "Priya", "platform": "web",
		"salt": k(password, 16), "auth_key": k(password, 32), "vault_by_password": k(password, 72),
		"recovery_key": k(200, 32), "vault_by_recovery": k(201, 72)}
}

func login(username string, password byte) obj {
	return obj{"username": username, "auth_key": k(password, 32), "platform": "web"}
}

const ref1, ref2 = "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"

func wish(ref, phone string) obj { return obj{"person_ref": ref, "phones": []string{phone}} }

func TestGuestBecomesProfile(t *testing.T) {
	c := setup(t)
	g := c.do(200, "POST", "/v1/auth/guest", obj{"platform": "web"})
	if g["token"] != nil || c.cookie == nil || !c.cookie.HttpOnly || !c.cookie.Secure {
		t.Fatalf("a browser must get the token only as a safe cookie: %v %+v", g, c.cookie)
	}
	if m := c.do(200, "GET", "/v1/me", nil); m["level"] != "guest" || m["wish_cap"] != 0.0 || m["profile"] != nil {
		t.Fatalf("guest: %v", m)
	}
	c.code(403, "needs_profile", "POST", "/v1/wishes", wish(ref1, "+919800000001"))

	guest := c.cookie
	p := c.do(200, "POST", "/v1/auth/signup", signUp("@Priya", 1))
	if p["user_id"] != g["user_id"] {
		t.Fatal("the guest lost their account")
	}
	m := c.do(200, "GET", "/v1/me", nil)
	if m["level"] != "profile" || m["wish_cap"] != 1.0 || m["match_window_days"] != 7.0 || m["profile"].(obj)["username"] != "priya" {
		t.Fatalf("profile: %v", m)
	}
	c.code(409, "has_profile", "POST", "/v1/auth/signup", signUp("other", 1))
	c.another().code(409, "username_taken", "POST", "/v1/auth/signup", signUp("PRIYA", 1))

	old := c.another()
	old.cookie = guest
	old.do(401, "GET", "/v1/me", nil)
}

// All tabs of a browser share one cookie, so a second "go in as a guest" must not make a second guest.
func TestOneGuestPerBrowser(t *testing.T) {
	c := setup(t)
	guest := obj{"platform": "web"}
	first := c.do(200, "POST", "/v1/auth/guest", guest)
	again := c.do(200, "POST", "/v1/auth/guest", guest)
	if first["new_user"] != true || again["new_user"] != false || first["user_id"] != again["user_id"] {
		t.Fatalf("got %v, then %v", first, again)
	}
	c.do(204, "PUT", "/v1/keys", obj{"bottle": k(1, 32), "match": k(2, 32)})

	// The browser signs in to a profile. Nobody can open the guest any more, so no bottle may go there.
	c.another().do(200, "POST", "/v1/auth/signup", signUp("priya", 1))
	c.do(200, "POST", "/v1/auth/login", login("priya", 1))
	other := c.another()
	other.do(200, "POST", "/v1/auth/guest", guest)
	other.do(204, "PUT", "/v1/keys", obj{"bottle": k(3, 32), "match": k(4, 32)})
	other.code(409, "empty_sea", "POST", "/v1/bottles", nil)
}

func TestBotCheck(t *testing.T) {
	cf := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(obj{"success": r.FormValue("response") == "person"}) //nolint:errcheck
	}))
	defer cf.Close()
	c := setupWith(t, &botcheck.Checker{SiteKey: "public", Secret: "s", URL: cf.URL, Client: cf.Client()})
	if m := c.do(200, "GET", "/v1/auth/mode", nil); m["turnstile"] != "public" {
		t.Fatalf("mode: %v", m)
	}
	with := func(in obj, token string) obj { in["bot_token"] = token; return in }
	guest := func() obj { return obj{"platform": "web"} }

	c.code(403, "bot_check", "POST", "/v1/auth/guest", guest())
	c.code(403, "bot_check", "POST", "/v1/auth/guest", with(guest(), "bot"))
	c.do(200, "POST", "/v1/auth/guest", with(guest(), "person"))
	c.do(200, "POST", "/v1/auth/guest", guest())              // the account is here already
	c.do(200, "POST", "/v1/auth/signup", signUp("guesty", 1)) // and was checked as a guest

	n := c.another()
	n.code(403, "bot_check", "POST", "/v1/auth/signup", signUp("priya", 1))
	n.do(200, "POST", "/v1/auth/signup", with(signUp("priya", 1), "person"))

	// Signing in needs no check, until there were a few wrong passwords.
	l := c.another()
	l.do(200, "POST", "/v1/auth/login", login("priya", 1))
	for range 3 {
		l.code(401, "bad_login", "POST", "/v1/auth/login", login("Priya", 2))
	}
	l.code(403, "bot_check", "POST", "/v1/auth/login", login("priya", 1))
	l.code(401, "bad_login", "POST", "/v1/auth/login", with(login("priya", 2), "person"))
	l.do(200, "POST", "/v1/auth/login", with(login("priya", 1), "person"))
	l.do(200, "POST", "/v1/auth/login", login("guesty", 1)) // others are not affected
}

func TestNoAddressIsStored(t *testing.T) {
	c := setup(t)
	c.do(200, "POST", "/v1/auth/guest", obj{"platform": "web"})
	c.member("priya", "P")
	c.another().code(401, "bad_login", "POST", "/v1/auth/login", login("priya", 2))
	var all string
	if err := c.db.QueryRow(t.Context(), "SELECT string_agg(key, ' ') FROM rate_limits").Scan(&all); err != nil || strings.Contains(all, "192.0.2.1") {
		t.Fatalf("an address is in the rate limits: %s %v", all, err)
	}
	if _, err := c.db.Exec(t.Context(), "UPDATE rate_limits SET window_start = now() - interval '3 days'"); err != nil {
		t.Fatal(err)
	}
	if err := c.auth.ForgetOld(t.Context()); err != nil {
		t.Fatal(err)
	}
	var left int
	c.db.QueryRow(t.Context(), "SELECT count(*) FROM rate_limits").Scan(&left) //nolint:errcheck
	if left != 0 {
		t.Fatalf("%d old rows are left", left)
	}
}

func TestVerifyEmail(t *testing.T) {
	c := setup(t)
	g := c.another()
	g.do(200, "POST", "/v1/auth/guest", obj{"platform": "web"})
	g.code(409, "no_profile", "POST", "/v1/me/email/start", obj{"email": "p@x.org"})

	a := c.member("priya", "P")
	a.do(200, "POST", "/v1/wishes", wish(ref1, "+919800000001"))
	a.code(400, "bad_email", "POST", "/v1/me/email/start", obj{"email": "nope"})
	a.code(401, "invalid_code", "POST", "/v1/me/email/verify", obj{"code": "000000"}) // none was sent
	a.do(204, "POST", "/v1/me/email/start", obj{"email": "Priya.Rao@gmail.com"})
	if c.inbox.to != "Priya.Rao@gmail.com" {
		t.Fatalf("sent to %q", c.inbox.to)
	}
	a.code(401, "invalid_code", "POST", "/v1/me/email/verify", obj{"code": "x"})
	m := a.do(200, "POST", "/v1/me/email/verify", obj{"code": " " + c.inbox.code})
	if m["level"] != "verified" || m["wish_cap"] != 3.0 || m["match_window_days"] != 30.0 {
		t.Fatalf("me: %v", m)
	}
	w := a.do(200, "GET", "/v1/wishes", nil)["wishes"].([]any)[0].(obj)
	if ends, _ := time.Parse(time.RFC3339, w["expires_at"].(string)); time.Until(ends) < 29*24*time.Hour {
		t.Fatalf("the wish that was out must last longer too: %v", ends)
	}
	var plain int
	c.db.QueryRow(t.Context(), "SELECT count(*) FROM emails WHERE encode(email_hash, 'escape') ILIKE '%gmail%'").Scan(&plain) //nolint:errcheck
	if plain != 0 {
		t.Fatal("the address is in the database")
	}

	// The same inbox, spelled differently, can't verify a second profile. Only its owner learns that.
	b := c.member("rahul", "R")
	b.do(204, "POST", "/v1/me/email/start", obj{"email": "priyarao+2@googlemail.com"})
	b.code(409, "email_taken", "POST", "/v1/me/email/verify", obj{"code": c.inbox.code})
	if b.do(200, "GET", "/v1/me", nil)["level"] != "profile" {
		t.Fatal("b must not be verified")
	}

	// Five tries for a code, and then even the right one is refused.
	b.do(204, "POST", "/v1/me/email/start", obj{"email": "r@x.org"})
	for range 5 {
		b.code(401, "invalid_code", "POST", "/v1/me/email/verify", obj{"code": "nope"})
	}
	b.code(401, "invalid_code", "POST", "/v1/me/email/verify", obj{"code": c.inbox.code})

	c.inbox.down = true
	b.code(503, "mail_down", "POST", "/v1/me/email/start", obj{"email": "r2@x.org"})
}

func TestLevelsLimitWishes(t *testing.T) {
	c := setup(t)
	c.do(200, "POST", "/v1/auth/signup", signUp("priya", 1))
	w := c.do(200, "POST", "/v1/wishes", wish(ref1, "+919800000001"))["wish"].(obj)
	ends, _ := time.Parse(time.RFC3339, w["expires_at"].(string))
	if d := time.Until(ends).Hours() / 24; d < 6.9 || d > 7.1 {
		t.Fatalf("the wish lasts %.1f days, want 7", d)
	}
	c.code(409, "wish_cap_reached", "POST", "/v1/wishes", wish(ref2, "+919800000002"))
	c.do(200, "POST", "/v1/wishes", wish(ref1, "+919800000001")) // a refresh is free

	// A phone account is verified. An older app may still send a window, which changes nothing.
	a := c.another()
	tok := a.do(200, "POST", "/v1/auth/open", obj{"phone": "+919800000009", "platform": "ios"})["token"]
	a.header = map[string]string{"Authorization": "Bearer " + tok.(string)}
	m := a.do(200, "PATCH", "/v1/me", obj{"match_window_days": 90})
	if m["level"] != "verified" || m["wish_cap"] != 3.0 || m["match_window_days"] != 30.0 {
		t.Fatalf("verified: %v", m)
	}
}

func TestLoginRecoverAndChangePassword(t *testing.T) {
	c := setup(t)
	c.do(200, "POST", "/v1/auth/signup", signUp("priya", 1))

	b := c.another()
	salt := b.do(200, "POST", "/v1/auth/salt", obj{"username": "Priya"})["salt"]
	fake := b.do(200, "POST", "/v1/auth/salt", obj{"username": "nobody"})["salt"]
	if want, _ := json.Marshal(k(1, 16)); string(want) != `"`+salt.(string)+`"` || fake == nil || fake == salt {
		t.Fatalf("salts %v %v", salt, fake)
	}
	b.code(401, "bad_login", "POST", "/v1/auth/login", login("priya", 2))
	b.code(401, "bad_login", "POST", "/v1/auth/login", login("nobody", 1))
	if l := b.do(200, "POST", "/v1/auth/login", login("priya", 1)); l["vault_by_password"] == nil || l["token"] != nil {
		t.Fatalf("login: %v", l)
	}

	// A new password signs the other browser out.
	change := obj{"old_auth_key": k(9, 32), "salt": k(2, 16), "auth_key": k(2, 32), "vault_by_password": k(2, 72), "platform": "web"}
	b.code(401, "bad_login", "POST", "/v1/auth/password", change)
	change["old_auth_key"] = k(1, 32)
	b.do(200, "POST", "/v1/auth/password", change)
	b.do(200, "GET", "/v1/me", nil)
	c.do(401, "GET", "/v1/me", nil)

	// The recovery code sets a third one.
	r := c.another()
	start := obj{"username": "priya", "recovery_key": k(7, 32)}
	r.code(401, "bad_recovery", "POST", "/v1/auth/recover/start", start)
	start["recovery_key"] = k(200, 32)
	if got := r.do(200, "POST", "/v1/auth/recover/start", start)["vault_by_recovery"]; got == nil {
		t.Fatal("no vault box")
	}
	r.do(200, "POST", "/v1/auth/recover", obj{"username": "priya", "recovery_key": k(200, 32),
		"salt": k(3, 16), "auth_key": k(3, 32), "vault_by_password": k(3, 72), "platform": "web"})
	b.do(401, "GET", "/v1/me", nil)
	r.code(401, "bad_login", "POST", "/v1/auth/login", login("priya", 2))
	r.do(200, "POST", "/v1/auth/login", login("priya", 3))

	// A new recovery code replaces the old one.
	fresh := obj{"old_auth_key": k(3, 32), "salt": k(3, 16), "auth_key": k(3, 32), "vault_by_password": k(3, 72), "platform": "web", "recovery_key": k(50, 32)}
	r.code(400, "bad_keys", "POST", "/v1/auth/password", fresh)
	fresh["vault_by_recovery"] = k(51, 72)
	r.do(200, "POST", "/v1/auth/password", fresh)
	if _, err := c.db.Exec(context.Background(), "TRUNCATE rate_limits"); err != nil {
		t.Fatal(err)
	}
	r.code(401, "bad_recovery", "POST", "/v1/auth/recover/start", start)
	start["recovery_key"] = k(50, 32)
	r.do(200, "POST", "/v1/auth/recover/start", start)

	// Guessing stops working after a while, even with the right password.
	g := c.another()
	for range 12 {
		b, _ := json.Marshal(login("priya", 8))
		g.h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("POST", "/v1/auth/login", bytes.NewReader(b)))
	}
	g.code(429, "rate_limited", "POST", "/v1/auth/login", login("priya", 3))
}

func TestEditProfileAndLogout(t *testing.T) {
	c := setup(t)
	c.do(200, "POST", "/v1/auth/guest", obj{"platform": "web"})
	c.code(409, "no_profile", "PATCH", "/v1/me", obj{"bio": "hi"})
	c.do(200, "POST", "/v1/auth/signup", signUp("priya", 1))
	c.code(400, "bad_visibility", "PATCH", "/v1/me", obj{"visibility": "friends"})
	p := c.do(200, "PATCH", "/v1/me", obj{"bio": " tea and rain ", "visibility": "hidden"})["profile"].(obj)
	if p["bio"] != "tea and rain" || p["visibility"] != "hidden" || p["display_name"] != "Priya" {
		t.Fatalf("profile: %v", p)
	}
	// Another website can't act with this browser's cookie.
	c.header = map[string]string{"Sec-Fetch-Site": "cross-site"}
	c.do(403, "DELETE", "/v1/me", nil)
	c.header = map[string]string{"Sec-Fetch-Site": "same-origin"}
	c.do(204, "POST", "/v1/auth/logout", nil)
	if c.cookie != nil {
		t.Fatal("the cookie is still there")
	}
	c.do(401, "GET", "/v1/me", nil)
}

func TestSessionRemembersWhenItWasUsed(t *testing.T) {
	c := setup(t)
	c.do(200, "POST", "/v1/auth/guest", obj{"platform": "web"})
	age := func() (hours float64) {
		t.Helper()
		if err := c.db.QueryRow(context.Background(), "SELECT extract(epoch FROM now() - last_used_at)::float8 / 3600 FROM sessions").Scan(&hours); err != nil {
			t.Fatal(err)
		}
		return hours
	}
	for _, x := range []struct{ before, after float64 }{{0.5, 0.5}, {2, 0}} { // a recent one is not written again
		if _, err := c.db.Exec(context.Background(), "UPDATE sessions SET last_used_at = now() - make_interval(secs => $1)", x.before*3600); err != nil {
			t.Fatal(err)
		}
		c.do(200, "GET", "/v1/me", nil)
		if got := age(); got < x.after-0.1 || got > x.after+0.1 {
			t.Errorf("last used %.1f h ago, then a request: %.1f h, want %.1f", x.before, got, x.after)
		}
	}
}
