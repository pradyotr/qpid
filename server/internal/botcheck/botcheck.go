// Package botcheck asks Cloudflare Turnstile if a browser is run by a person.
//
// The browser gets a token from Cloudflare and sends it with the request. Only the server can
// check the token, and each token works once and for five minutes.
package botcheck

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

// ErrBot means: no token, or one that Cloudflare doesn't accept. The website then runs the check (again).
var ErrBot = errors.New("we couldn't check that you're a person. try again?")

const siteverify = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

// Checker checks tokens. A nil Checker lets everyone through.
type Checker struct {
	SiteKey string // public: the browser needs it
	Secret  string
	URL     string       // for tests
	Client  *http.Client // for tests
}

// New returns nil without keys, which turns the check off.
func New(siteKey, secret string) *Checker {
	if siteKey == "" || secret == "" {
		return nil
	}
	return &Checker{SiteKey: siteKey, Secret: secret, URL: siteverify, Client: &http.Client{Timeout: 5 * time.Second}}
}

// Key returns the public key, or "" if the check is off.
func (c *Checker) Key() string {
	if c == nil {
		return ""
	}
	return c.SiteKey
}

// Check returns nil for a person and ErrBot for a bad token. If Cloudflare can't be reached it lets
// the request through: a visitor can't cause that, and the limits per address still hold.
func (c *Checker) Check(ctx context.Context, token string) error {
	if c == nil {
		return nil
	}
	if token == "" || len(token) > 2048 {
		return ErrBot
	}
	form := url.Values{"secret": {c.Secret}, "response": {token}}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.URL, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	var out struct {
		Success bool     `json:"success"`
		Errors  []string `json:"error-codes"`
	}
	res, err := c.Client.Do(req)
	if err == nil {
		defer res.Body.Close()
		if res.StatusCode >= 500 {
			err = fmt.Errorf("status %d", res.StatusCode)
		} else {
			err = json.NewDecoder(res.Body).Decode(&out)
		}
	}
	switch {
	case err != nil || slices.Contains(out.Errors, "internal-error"):
		if ctx.Err() != nil {
			return ctx.Err()
		}
		slog.Error("turnstile can't be reached, letting the request through", "err", err)
		return nil
	case out.Success:
		return nil
	case slices.Contains(out.Errors, "invalid-input-secret"), slices.Contains(out.Errors, "missing-input-secret"):
		return errors.New("QPID_TURNSTILE_SECRET is wrong") // our mistake, so it must be loud
	default:
		return ErrBot
	}
}
