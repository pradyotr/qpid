package api

import (
	"bufio"
	"context"
	"crypto/rand"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/nacl/box"
)

// Two guests in two browsers: a page arrives live, one reports it, and a moderator reads it and bans.
func TestLiveBottleReportAndBan(t *testing.T) {
	a := setup(t)
	b := a.another()
	srv := httptest.NewServer(a.h)
	defer srv.Close()

	guest := obj{"platform": "web"}
	pubA, secA, _ := box.GenerateKey(rand.Reader)
	pubB, secB, _ := box.GenerateKey(rand.Reader)
	a.do(200, "POST", "/v1/auth/guest", guest)
	a.do(204, "PUT", "/v1/keys", obj{"bottle": pubA[:], "match": k(1, 32)})
	b.do(200, "POST", "/v1/auth/guest", guest)
	b.do(204, "PUT", "/v1/keys", obj{"bottle": pubB[:], "match": k(2, 32)})

	// Opening qpid remembers the network. The recorder's address is the one that later guests have.
	seen := httptest.NewRequest("GET", "/v1/live", nil)
	seen.AddCookie(a.cookie)
	gone, cancel := context.WithTimeout(t.Context(), 200*time.Millisecond)
	a.h.ServeHTTP(httptest.NewRecorder(), seen.WithContext(gone))
	cancel()

	req, _ := http.NewRequest("GET", srv.URL+"/v1/live", nil)
	req.AddCookie(b.cookie)
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("no stream: %v %v", res, err)
	}
	defer res.Body.Close()
	lines := make(chan string, 20)
	go func() {
		defer close(lines)
		for sc := bufio.NewScanner(res.Body); sc.Scan(); {
			if strings.HasPrefix(sc.Text(), "data:") {
				lines <- sc.Text()
			}
		}
	}()

	n := a.do(200, "POST", "/v1/bottles", nil)
	if n["peer_here"] != true {
		t.Fatalf("b is here: %v", n)
	}
	id := n["id"].(string)
	var nonce [24]byte
	rand.Read(nonce[:]) //nolint:errcheck
	sealed := box.Seal(nonce[:], []byte(`{"v":1,"pages":[{"id":"1","body":"<b>hello</b> stranger","strokes":[],"stickers":[]}],"marks":[]}`), &nonce, pubB, secA)
	a.do(200, "POST", "/v1/notebooks/"+id+"/entries", obj{
		"client_id": ref1, "sender_key": pubA[:], "recipient_key": pubB[:], "box": sealed})
	select {
	case l := <-lines:
		if !strings.Contains(l, id) {
			t.Fatalf("event %q", l)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no live event")
	}
	list := b.do(200, "GET", "/v1/notifications", nil)["notifications"].([]any)
	if len(list) != 1 || list[0].(obj)["ref"] != id || list[0].(obj)["read"] != false {
		t.Fatalf("notifications: %v", list)
	}

	var shared [32]byte
	box.Precompute(&shared, pubA, secB)
	b.do(204, "POST", "/v1/notebooks/"+id+"/report", obj{"reason": "not kind", "keys": [][]byte{shared[:]}})

	m := a.another()
	m.do(401, "GET", "/admin", nil)
	page := func(method, path, form string) string {
		r := httptest.NewRequest(method, path, strings.NewReader(form))
		r.SetBasicAuth("", "open sesame")
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		w := httptest.NewRecorder()
		m.h.ServeHTTP(w, r)
		if w.Code >= 400 {
			t.Fatalf("%s %s = %d", method, path, w.Code)
		}
		return w.Body.String()
	}
	html := page("GET", "/admin", "")
	if !strings.Contains(html, "&lt;b&gt;hello&lt;/b&gt; stranger") || !strings.Contains(html, "not kind") {
		t.Fatalf("the moderator can't read the report safely: %s", html)
	}
	_, rest, _ := strings.Cut(html, `action="/admin/reports/`)
	report, _, _ := strings.Cut(rest, `"`)
	page("POST", "/admin/reports/"+report, "outcome=ban")
	a.do(401, "GET", "/v1/me", nil)
	b.do(200, "GET", "/v1/me", nil)

	// a had qpid open, so no new guest can come from the same network today. A profile still can.
	x := a.another()
	x.code(403, "guests_paused", "POST", "/v1/auth/guest", guest)
	x.do(200, "POST", "/v1/auth/signup", signUp("newcomer", 1))
	var banned string
	if err := a.db.QueryRow(t.Context(), "SELECT id::text FROM users WHERE banned_at IS NOT NULL").Scan(&banned); err != nil {
		t.Fatal(err)
	}
	page("POST", "/admin/people/"+banned, "do=unban")
	x.another().do(200, "POST", "/v1/auth/guest", guest)
	if html := page("GET", "/admin", ""); !strings.Contains(html, "No bottles to review") {
		t.Fatal("the report is still open")
	}
}
