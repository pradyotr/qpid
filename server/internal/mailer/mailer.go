// Package mailer sends emails.
package mailer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"
)

// Log writes the email to the server log. Development only.
type Log struct{}

func (Log) Send(_ context.Context, to, subject, _ string) error {
	slog.Info("DEV EMAIL", "to", to, "subject", subject)
	return nil
}

// Resend sends through resend.com.
type Resend struct {
	Key    string
	From   string // "qpid <hello@example.com>". The domain must be verified at Resend
	URL    string // for tests
	Client *http.Client
}

// NewResend returns a sender with a short timeout, because someone is waiting for the code.
func NewResend(key, from string) *Resend {
	return &Resend{Key: key, From: from, URL: "https://api.resend.com/emails", Client: &http.Client{Timeout: 10 * time.Second}}
}

func (r *Resend) Send(ctx context.Context, to, subject, text string) error {
	body, err := json.Marshal(map[string]any{"from": r.From, "to": []string{to}, "subject": subject, "text": text})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.URL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+r.Key)
	req.Header.Set("Content-Type", "application/json")
	res, err := r.Client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		var e struct {
			Name string `json:"name"` // the message can hold the address, so it stays out of the log
		}
		json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&e) //nolint:errcheck
		return fmt.Errorf("resend: status %d %s", res.StatusCode, e.Name)
	}
	return nil
}
