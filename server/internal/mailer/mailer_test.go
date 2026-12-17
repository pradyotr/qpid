package mailer

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestResend(t *testing.T) {
	status := 200
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			From, Subject, Text string
			To                  []string
		}
		json.NewDecoder(r.Body).Decode(&in) //nolint:errcheck
		if r.Header.Get("Authorization") != "Bearer k" || in.From != "qpid <a@b.c>" || len(in.To) != 1 || in.To[0] != "p@x.org" || in.Subject != "s" || in.Text != "t" {
			t.Errorf("sent %+v", in)
		}
		w.WriteHeader(status)
		w.Write([]byte(`{"name":"daily_quota_exceeded","message":"p@x.org"}`)) //nolint:errcheck
	}))
	defer srv.Close()
	r := NewResend("k", "qpid <a@b.c>")
	r.URL = srv.URL
	if err := r.Send(t.Context(), "p@x.org", "s", "t"); err != nil {
		t.Fatal(err)
	}
	status = 429
	if err := r.Send(t.Context(), "p@x.org", "s", "t"); err == nil || !strings.Contains(err.Error(), "daily_quota") || strings.Contains(err.Error(), "p@x.org") {
		t.Fatalf("got %v", err)
	}
}
