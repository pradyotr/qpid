package api

import (
	"bytes"
	"fmt"
	"image"
	"image/png"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/pradyotr/qpid/server/internal/vault"
)

// member signs up a new browser.
func (c *client) member(username, name string) *client {
	c.t.Helper()
	n := c.another()
	in := signUp(username, 1)
	in["display_name"] = name
	n.do(200, "POST", "/v1/auth/signup", in)
	return n
}

func (c *client) names(q string) string {
	c.t.Helper()
	out := []string{}
	for _, p := range c.do(200, "GET", "/v1/profiles?q="+q, nil)["profiles"].([]any) {
		out = append(out, p.(obj)["username"].(string))
	}
	return strings.Join(out, " ")
}

func (c *client) id(username string) string {
	c.t.Helper()
	for _, p := range c.do(200, "GET", "/v1/profiles?q="+username, nil)["profiles"].([]any) {
		if p.(obj)["username"] == username {
			return p.(obj)["id"].(string)
		}
	}
	c.t.Fatalf("%s is not in the search", username)
	return ""
}

func wishFor(ref, profile string) obj { return obj{"person_ref": ref, "profile": profile} }

func TestSearchRespectsVisibilityAndBlocks(t *testing.T) {
	c := setup(t)
	me := c.member("rahul", "Rahul")
	priya := c.member("priya", "Priya Rao")
	c.member("priyanka", "Priyanka")
	c.member("x_rao", "100% Real")

	for q, want := range map[string]string{
		"priya": "priya priyanka", "@PRIYA": "priya priyanka", "rao": "priya x_rao", "p": "", "rahul": "",
		"%25%25": "", "x_": "x_rao", "100%25": "x_rao",
	} {
		if got := me.names(q); got != want {
			t.Errorf("search %q = %q, want %q", q, got, want)
		}
	}
	priya.do(200, "PATCH", "/v1/me", obj{"visibility": "link"})
	if me.names("priya") != "priya priyanka" || me.names("rao") != "x_rao" {
		t.Error("a link profile must show only for its exact username")
	}
	id := me.id("priya")
	priya.do(200, "PATCH", "/v1/me", obj{"visibility": "hidden"})
	if me.names("priya") != "priyanka" {
		t.Error("a hidden profile shows up")
	}
	priya.do(200, "PATCH", "/v1/me", obj{"visibility": "everyone"})
	me.do(204, "POST", "/v1/blocks", obj{"profile": id})
	if me.names("priya") != "priyanka" || priya.names("rahul") != "" {
		t.Error("people who blocked each other must not find each other")
	}
	me.do(204, "POST", "/v1/blocks/remove", obj{"profile": id})
	if me.names("priya") != "priya priyanka" {
		t.Error("unblocking must undo it")
	}

	g := c.another()
	g.do(200, "POST", "/v1/auth/guest", obj{"adult": true, "platform": "web"})
	g.code(409, "no_profile", "GET", "/v1/profiles?q=priya", nil)
}

func TestProfileWishes(t *testing.T) {
	c := setup(t)
	a, b := c.member("aaa", "A"), c.member("bbb", "B")
	toA, toB := b.id("aaa"), a.id("bbb")
	a.code(400, "self_wish", "POST", "/v1/wishes", wishFor(ref1, toA))
	a.code(404, "profile_gone", "POST", "/v1/wishes", wishFor(ref1, ref2))
	if r := a.do(200, "POST", "/v1/wishes", wishFor(ref1, toB)); r["matched"] != false {
		t.Fatal("a one-sided wish matched")
	}

	// Nothing in the database ties the wish to B's account without the secret key.
	var linked int
	if err := c.db.QueryRow(t.Context(), `SELECT count(*) FROM intent_targets t JOIN identities i USING (id_hash)`).Scan(&linked); err != nil || linked != 0 {
		t.Fatalf("a stolen database shows who A wishes for: %d %v", linked, err)
	}

	// B hides, and then wishes back. Hiding doesn't stop a match that both want.
	b.do(200, "PATCH", "/v1/me", obj{"visibility": "hidden"})
	if r := b.do(200, "POST", "/v1/wishes", wishFor(ref2, toA)); r["matched"] != true {
		t.Fatal("a mutual wish must match")
	}
	m := a.do(200, "GET", "/v1/matches", nil)["matches"].([]any)
	if len(m) != 1 || m[0].(obj)["person_ref"] != ref1 {
		t.Fatalf("matches: %v", m)
	}
	a.code(409, "already_matched", "POST", "/v1/wishes", wishFor(ref2, toB))

	// A blocked person's wish looks normal and never matches.
	x, y := c.member("xxx", "X"), c.member("yyy", "Y")
	toX, toY := y.id("xxx"), x.id("yyy")
	y.do(204, "POST", "/v1/blocks", obj{"profile": toX})
	x.do(200, "POST", "/v1/wishes", wishFor(ref1, toY))
	if r := y.do(200, "POST", "/v1/wishes", wishFor(ref1, toX)); r["matched"] != false {
		t.Fatal("a block must stop the match")
	}
}

// One wishes for a profile and the other for a phone number of the same two people.
func TestProfileWishMeetsPhoneWish(t *testing.T) {
	c := setup(t)
	web := c.member("webby", "W")
	phone := c.another()
	tok := phone.do(200, "POST", "/v1/auth/open", obj{"phone": "+919800000009", "platform": "ios"})["token"].(string)
	phone.header = map[string]string{"Authorization": "Bearer " + tok}
	phone.do(200, "POST", "/v1/auth/signup", func() obj { s := signUp("phony", 2); s["platform"] = "ios"; return s }())
	tok = phone.do(200, "POST", "/v1/auth/login", obj{"username": "phony", "auth_key": k(2, 32), "platform": "ios"})["token"].(string)
	phone.header = map[string]string{"Authorization": "Bearer " + tok}

	phone.do(200, "POST", "/v1/wishes", wishFor(ref1, phone.id("webby")))
	if r := web.do(200, "POST", "/v1/wishes", wish(ref1, "+919800000009")); r["matched"] != true {
		t.Fatal("the two wishes must meet")
	}
}

func TestPictureAndProfileReport(t *testing.T) {
	c := setup(t)
	a, b := c.member("aaa", "A"), c.member("bbb", "B")
	send := func(status int, file []byte) {
		t.Helper()
		r := httptest.NewRequest("PUT", "/v1/me/picture", bytes.NewReader(file))
		r.AddCookie(a.cookie)
		w := httptest.NewRecorder()
		a.h.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("picture = %d %s, want %d", w.Code, w.Body, status)
		}
	}
	pic := func(side int) []byte {
		var f bytes.Buffer
		png.Encode(&f, image.NewGray(image.Rect(0, 0, side, side))) //nolint:errcheck
		return f.Bytes()
	}
	send(400, []byte("<svg onload=alert(1)>"))
	send(400, pic(2000))
	send(200, pic(64))
	found := b.do(200, "GET", "/v1/profiles?q=aaa", nil)["profiles"].([]any)[0].(obj)
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, httptest.NewRequest("GET", "/v1/pictures/"+found["picture"].(string), nil))
	if w.Code != 200 || w.Header().Get("Content-Type") != "image/jpeg" || !bytes.HasPrefix(w.Body.Bytes(), []byte{0xff, 0xd8}) {
		t.Fatalf("picture: %d %v", w.Code, w.Header())
	}

	for range 2 {
		b.do(204, "POST", "/v1/profiles/"+found["id"].(string)+"/report", obj{"reason": "not them"})
	}
	admin := func(method, path, form string) string {
		r := httptest.NewRequest(method, path, strings.NewReader(form))
		r.SetBasicAuth("", "open sesame")
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		w := httptest.NewRecorder()
		c.h.ServeHTTP(w, r)
		return w.Body.String()
	}
	html := admin("GET", "/admin", "")
	if strings.Count(html, "not them") != 1 || !strings.Contains(html, "/v1/pictures/") {
		t.Fatalf("admin page: %s", html)
	}
	_, rest, _ := strings.Cut(html, `action="/admin/profiles/`)
	id, _, _ := strings.Cut(rest, `"`)
	admin("POST", "/admin/profiles/"+id, "outcome=clear")
	p := a.do(200, "GET", "/v1/me", nil)["profile"].(obj)
	if p["picture"] != nil || p["display_name"] != "aaa" || strings.Contains(admin("GET", "/admin", ""), "not them") {
		t.Fatalf("the profile was not cleared: %v", p)
	}
}

func TestVault(t *testing.T) {
	c := setup(t)
	a, b := c.member("aaa", "A"), c.member("bbb", "B")
	put := func(status int, ref string, box any) obj {
		return a.do(status, "PUT", "/v1/vault/"+ref, obj{"box": box})
	}
	put(200, ref1, k(1, 100))
	put(200, ref2, k(2, 100))
	put(200, ref1, k(3, 120))
	items := a.do(200, "GET", "/v1/vault", nil)["items"].([]any)
	if len(items) != 2 || items[0].(obj)["id"] != ref2 || items[1].(obj)["rev"] != 3.0 {
		t.Fatalf("items: %v", items)
	}
	put(200, ref2, nil)
	items = a.do(200, "GET", "/v1/vault?after=3", nil)["items"].([]any)
	if len(items) != 1 || items[0].(obj)["box"] != nil || items[0].(obj)["id"] != ref2 {
		t.Fatalf("a deletion must arrive: %v", items)
	}
	if l := b.do(200, "GET", "/v1/vault", nil)["items"].([]any); len(l) != 0 {
		t.Fatal("B sees A's vault")
	}
	put(400, ref1, k(1, 10))
	put(400, "nope", k(1, 100))

	var size int64
	c.db.QueryRow(t.Context(), "SELECT vault_bytes FROM users WHERE vault_bytes > 0").Scan(&size) //nolint:errcheck
	if size != 120 {
		t.Fatalf("vault_bytes = %d, want 120", size)
	}
	c.db.Exec(t.Context(), "UPDATE users SET vault_bytes = $1 WHERE vault_bytes > 0", vault.MaxBytes) //nolint:errcheck
	a.code(409, "vault_full", "PUT", "/v1/vault/"+ref2, obj{"box": k(1, 200)})
	put(200, ref1, nil) // deleting always works

	// Big items come in parts, and none is lost.
	c.db.Exec(t.Context(), "UPDATE users SET vault_bytes = 0") //nolint:errcheck
	for i := range 4 {
		a.do(200, "PUT", fmt.Sprintf("/v1/vault/00000000-0000-4000-8000-0000000001%02d", i), obj{"box": k(1, 3<<20)})
	}
	n, after := 0, 0.0
	for range 10 {
		l := a.do(200, "GET", fmt.Sprintf("/v1/vault?after=%.0f", after), nil)["items"].([]any)
		if len(l) == 0 {
			break
		}
		if len(l) > 3 {
			t.Fatalf("%d items in one part", len(l))
		}
		n += len(l)
		after = l[len(l)-1].(obj)["rev"].(float64)
	}
	if n != 6 {
		t.Fatalf("got %d items, want 6", n)
	}
}
