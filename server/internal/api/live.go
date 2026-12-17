package api

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

const heartbeat = 20 * time.Second

func (s *Server) liveRoutes(mux *http.ServeMux) {
	mux.Handle("GET /v1/live", s.authed(s.live))
	mux.Handle("GET /v1/notifications", s.authed(s.listNotifications))
	mux.Handle("POST /v1/notifications/read", s.authed(s.readNotifications))
}

// live is a stream of server-sent events, open for as long as the tab is.
func (s *Server) live(w http.ResponseWriter, r *http.Request, userID string) {
	events, leave, ok := s.Live.Join(userID)
	if !ok {
		writeErr(w, http.StatusTooManyRequests, "too_many_tabs", "qpid is open in too many tabs")
		return
	}
	defer leave()
	if err := s.Auth.SeenFrom(r.Context(), userID, s.clientIP(r)); err != nil {
		slog.Error("seen from", "err", err)
	}

	rc := http.NewResponseController(w)
	rc.SetReadDeadline(time.Time{}) //nolint:errcheck // the server's read timeout would end the stream
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	send := func(text string) bool {
		rc.SetWriteDeadline(time.Now().Add(10 * time.Second)) //nolint:errcheck
		_, err := fmt.Fprint(w, text)
		return err == nil && rc.Flush() == nil
	}
	if !send("retry: 2000\n\n") {
		return
	}
	beat := time.NewTicker(heartbeat)
	defer beat.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-beat.C:
			if !send(":\n\n") {
				return
			}
		case e, open := <-events:
			if !open {
				return
			}
			b, _ := json.Marshal(e)
			if !send("data: " + string(b) + "\n\n") {
				return
			}
		}
	}
}

type notification struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"` // match | bottle | notebook
	Ref       *string   `json:"ref"`
	CreatedAt time.Time `json:"created_at"`
	Read      bool      `json:"read"`
}

// listNotifications shows the newest one for each notebook, so a long talk is a single line.
func (s *Server) listNotifications(w http.ResponseWriter, r *http.Request, userID string) {
	rows, err := s.DB.Query(r.Context(), `
		SELECT * FROM (
			SELECT DISTINCT ON (coalesce(ref, id::text)) id, kind, ref, created_at, read_at IS NOT NULL
			FROM outbox WHERE user_id = $1 ORDER BY coalesce(ref, id::text), id DESC) newest
		ORDER BY id DESC LIMIT 50`, userID)
	if err != nil {
		s.fail(w, err)
		return
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[notification])
	s.reply(w, map[string]any{"notifications": list}, err)
}

func (s *Server) readNotifications(w http.ResponseWriter, r *http.Request, userID string) {
	_, err := s.DB.Exec(r.Context(), "UPDATE outbox SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", userID)
	s.done(w, err)
}
