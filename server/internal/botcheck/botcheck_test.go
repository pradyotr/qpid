package botcheck

import (
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCheck(t *testing.T) {
	status, body := 200, ""
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("secret") != "s" || r.FormValue("response") != "token" {
			t.Errorf("sent %v", r.Form)
		}
		w.WriteHeader(status)
		fmt.Fprint(w, body)
	}))
	c := &Checker{SiteKey: "k", Secret: "s", URL: srv.URL, Client: srv.Client()}

	for _, x := range []struct {
		name   string
		status int
		body   string
		bot    bool
		err    bool
	}{
		{"a person", 200, `{"success":true}`, false, false},
		{"a bad token", 200, `{"success":false,"error-codes":["invalid-input-response"]}`, true, true},
		{"a token that was used", 200, `{"success":false,"error-codes":["timeout-or-duplicate"]}`, true, true},
		{"a wrong secret is our mistake", 200, `{"success":false,"error-codes":["invalid-input-secret"]}`, false, true},
		{"Cloudflare is down", 503, "", false, false},
		{"Cloudflare has a problem", 200, `{"success":false,"error-codes":["internal-error"]}`, false, false},
	} {
		status, body = x.status, x.body
		err := c.Check(t.Context(), "token")
		if (err != nil) != x.err || errors.Is(err, ErrBot) != x.bot {
			t.Errorf("%s: %v", x.name, err)
		}
	}
	if err := c.Check(t.Context(), ""); !errors.Is(err, ErrBot) {
		t.Errorf("no token: %v", err)
	}
	srv.Close()
	if err := c.Check(t.Context(), "token"); err != nil {
		t.Errorf("no connection: %v", err)
	}
	if err := New("", "").Check(t.Context(), ""); err != nil {
		t.Errorf("switched off: %v", err)
	}
}
