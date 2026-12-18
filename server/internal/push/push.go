// Package push delivers notifications from the outbox table.
//
// A match push never contains a name, a number or any note text. Someone
// glancing at the lock screen must learn nothing. The app opens, fetches
// /v1/matches and shows the name the user saved on their own phone.
package push

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Message is one notification.
type Message struct {
	Title string
	Body  string
	Data  map[string]string
}

// Sender delivers a message to device tokens.
type Sender interface {
	Send(ctx context.Context, tokens []string, msg Message) error
}

// LogSender only writes to the log. Use it in development.
type LogSender struct{}

func (LogSender) Send(_ context.Context, tokens []string, msg Message) error {
	slog.Info("DEV PUSH", "devices", len(tokens), "title", msg.Title, "body", msg.Body)
	return nil
}

// ExpoSender uses Expo's push service, which sends through APNs and FCM.
// The payload is generic, so going through a third party reveals nothing.
type ExpoSender struct {
	Client *http.Client
	URL    string // default https://exp.host/--/api/v2/push/send
}

func (e ExpoSender) Send(ctx context.Context, tokens []string, msg Message) error {
	if len(tokens) == 0 {
		return nil
	}
	url := e.URL
	if url == "" {
		url = "https://exp.host/--/api/v2/push/send"
	}
	type expoMsg struct {
		To    string            `json:"to"`
		Title string            `json:"title"`
		Body  string            `json:"body"`
		Data  map[string]string `json:"data,omitempty"`
		Sound string            `json:"sound"`
	}
	batch := make([]expoMsg, len(tokens))
	for i, t := range tokens {
		batch[i] = expoMsg{To: t, Title: msg.Title, Body: msg.Body, Data: msg.Data, Sound: "default"}
	}
	body, _ := json.Marshal(batch)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	client := e.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("expo push: status %d", resp.StatusCode)
	}
	return nil
}

// MessageFor returns the text for an outbox kind. ref, if set, is the id of the
// notebook to open when the push is tapped (or of the match, which the app finds by itself).
func MessageFor(kind, ref string) Message {
	m := messageFor(kind)
	if ref != "" && kind != "match" {
		m.Data["notebook"] = ref
	}
	return m
}

func messageFor(kind string) Message {
	switch kind {
	case "match":
		return Message{
			Title: "qpid 💌",
			Body:  "something lovely just happened. open me?",
			Data:  map[string]string{"type": "match"},
		}
	case "bottle":
		return Message{
			Title: "qpid 🌊",
			Body:  "something washed up on your shore",
			Data:  map[string]string{"type": "bottle"},
		}
	case "notebook":
		return Message{
			Title: "qpid 📖",
			Body:  "there's a new page waiting for you",
			Data:  map[string]string{"type": "notebook"},
		}
	case "captain":
		return Message{
			Title: "qpid ⚓",
			Body:  "thank you, captain. your tip keeps qpid afloat",
			Data:  map[string]string{"type": "captain"},
		}
	default:
		return Message{Title: "qpid", Body: "you have something new", Data: map[string]string{"type": kind}}
	}
}

// Worker drains the outbox. It is a delivery loop for rows that already exist,
// not a scheduled job: it finds nothing to do until a user's action writes a row.
type Worker struct {
	DB       *pgxpool.Pool
	Sender   Sender
	Interval time.Duration
}

// Run blocks until ctx is cancelled.
func (w *Worker) Run(ctx context.Context) {
	interval := w.Interval
	if interval == 0 {
		interval = 2 * time.Second
	}
	t := time.NewTicker(interval)
	defer t.Stop()
	for {
		if err := w.drain(ctx); err != nil && ctx.Err() == nil {
			slog.Error("push worker", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (w *Worker) drain(ctx context.Context) error {
	tx, err := w.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	type item struct {
		id     int64
		userID string
		kind   string
		ref    string
	}
	rows, err := tx.Query(ctx, `
		SELECT id, user_id::text, kind, coalesce(ref, '') FROM outbox
		WHERE sent_at IS NULL AND attempts < 5
		ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (item, error) {
		var it item
		err := r.Scan(&it.id, &it.userID, &it.kind, &it.ref)
		return it, err
	})
	if err != nil || len(items) == 0 {
		return err
	}

	for _, it := range items {
		trows, err := tx.Query(ctx, "SELECT push_token FROM devices WHERE user_id = $1", it.userID)
		if err != nil {
			return err
		}
		tokens, err := pgx.CollectRows(trows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		if sendErr := w.Sender.Send(ctx, tokens, MessageFor(it.kind, it.ref)); sendErr != nil {
			if _, err := tx.Exec(ctx,
				"UPDATE outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1",
				it.id, sendErr.Error()); err != nil {
				return err
			}
			continue
		}
		if _, err := tx.Exec(ctx, "UPDATE outbox SET sent_at = now() WHERE id = $1", it.id); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
