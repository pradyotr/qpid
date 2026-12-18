// Package api is the HTTP JSON interface of qpid.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/pradyotr/qpid/server/internal/account"
	"github.com/pradyotr/qpid/server/internal/admin"
	"github.com/pradyotr/qpid/server/internal/auth"
	"github.com/pradyotr/qpid/server/internal/botcheck"
	"github.com/pradyotr/qpid/server/internal/live"
	"github.com/pradyotr/qpid/server/internal/matching"
	"github.com/pradyotr/qpid/server/internal/notebook"
	"github.com/pradyotr/qpid/server/internal/phone"
	"github.com/pradyotr/qpid/server/internal/vault"
)

// Server holds the handlers' dependencies.
type Server struct {
	DB         *pgxpool.Pool
	Auth       *auth.Service
	Matching   *matching.Service
	Notebooks  *notebook.Service
	Live       *live.Hub
	Vault      *vault.Service
	Admin      *admin.Admin // may be nil
	TrustProxy bool
	Bots       *botcheck.Checker // nil: no bot check
	// OpenAuth enables POST /v1/auth/open: sign in with only a phone number.
	// TESTING ONLY. It must never be on in production.
	OpenAuth bool
	// SecureCookies keeps the session cookie off plain HTTP. Off only in the lab.
	SecureCookies bool
}

type ctxKey struct{}

// Routes returns the HTTP handler.
func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	mux.HandleFunc("GET /v1/auth/mode", func(w http.ResponseWriter, r *http.Request) {
		mode := "otp"
		if s.OpenAuth {
			mode = "open"
		}
		// turnstile is the public key of the bot check, or empty.
		writeJSON(w, http.StatusOK, map[string]string{"mode": mode, "turnstile": s.Bots.Key()})
	})
	if s.OpenAuth {
		mux.HandleFunc("POST /v1/auth/open", s.openLogin)
	}
	if s.Auth.SMS != nil {
		mux.HandleFunc("POST /v1/auth/otp/start", s.otpStart)
		mux.HandleFunc("POST /v1/auth/otp/verify", s.otpVerify)
	}
	s.accountRoutes(mux)
	mux.Handle("POST /v1/auth/logout", s.authed(s.logout))

	mux.Handle("GET /v1/me", s.authed(s.getMe))
	mux.Handle("PATCH /v1/me", s.authed(s.patchMe))
	mux.Handle("DELETE /v1/me", s.authed(s.deleteMe))

	mux.Handle("GET /v1/wishes", s.authed(s.listWishes))
	mux.Handle("POST /v1/wishes", s.authed(s.makeWish))
	mux.Handle("DELETE /v1/wishes/{personRef}", s.authed(s.withdrawWish))

	mux.Handle("GET /v1/matches", s.authed(s.listMatches))
	mux.Handle("POST /v1/matches/{id}/seen", s.authed(s.markSeen))
	mux.Handle("DELETE /v1/matches/{id}", s.authed(s.unmatch))

	mux.Handle("POST /v1/blocks", s.authed(s.block))
	mux.Handle("POST /v1/blocks/remove", s.authed(s.unblock))

	mux.Handle("PUT /v1/devices", s.authed(s.putDevice))

	s.notebookRoutes(mux)
	s.liveRoutes(mux)
	s.profileRoutes(mux)
	if s.Admin != nil {
		s.Admin.Network = func(r *http.Request) string { return s.Auth.NetKey(s.clientIP(r)) }
		s.Admin.Routes(mux)
	}

	// A browser adds the session cookie by itself, so refuse writes that another website starts.
	// The apps send no Origin header, so this doesn't affect them.
	return logRequests(http.NewCrossOriginProtection().Handler(limitBody(mux)))
}

// ---------- auth ----------

func (s *Server) otpStart(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Phone string `json:"phone"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if err := s.Auth.StartOTP(r.Context(), in.Phone, s.clientIP(r)); err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"sent": true})
}

func (s *Server) otpVerify(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Phone    string `json:"phone"`
		Code     string `json:"code"`
		Platform string `json:"platform"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	sess, err := s.Auth.VerifyOTP(r.Context(), in.Phone, in.Code, in.Platform)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sess)
}

func (s *Server) openLogin(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Phone    string `json:"phone"`
		Platform string `json:"platform"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	sess, err := s.Auth.OpenLogin(r.Context(), in.Phone, in.Platform)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sess)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request, _ string) {
	if err := s.Auth.Logout(r.Context(), sessionToken(r)); err != nil {
		s.fail(w, err)
		return
	}
	s.setCookie(w, "")
	w.WriteHeader(http.StatusNoContent)
}

// ---------- me ----------

type me struct {
	UserID          string          `json:"user_id"`
	Level           account.Level   `json:"level"`
	Profile         *account.Public `json:"profile"` // null without one
	MatchWindowDays int             `json:"match_window_days"` // always account.Forever: older apps still read it
	WishCap         int             `json:"wish_cap"`
	ActiveWishes    int             `json:"active_wishes"`
	Badges          []string        `json:"badges"` // crown, captain
}

func (s *Server) loadMe(ctx context.Context, userID string) (me, error) {
	level, limits, err := account.LimitsOf(ctx, s.DB, userID)
	if err != nil {
		return me{}, err
	}
	out := me{UserID: userID, Level: level, WishCap: limits.WishCap, MatchWindowDays: account.Forever}
	if out.Badges, err = account.Badges(ctx, s.DB, userID); err != nil {
		return me{}, err
	}
	if out.Profile, err = account.Get(ctx, s.DB, userID); err != nil {
		return me{}, err
	}
	out.ActiveWishes, err = s.Matching.ActiveCount(ctx, userID)
	return out, err
}

func (s *Server) getMe(w http.ResponseWriter, r *http.Request, userID string) {
	m, err := s.loadMe(r.Context(), userID)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, m)
}

func (s *Server) patchMe(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		DisplayName *string `json:"display_name"`
		Bio         *string `json:"bio"`
		Visibility  *string `json:"visibility"`
		// Older apps still send this. The level sets the window now, so it has no effect.
		MatchWindowDays *int `json:"match_window_days"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if in.DisplayName != nil || in.Bio != nil || in.Visibility != nil {
		c := account.Change{DisplayName: in.DisplayName, Bio: in.Bio, Visibility: in.Visibility}
		if err := account.Update(r.Context(), s.DB, userID, c); err != nil {
			s.fail(w, err)
			return
		}
	}
	s.getMe(w, r, userID)
}

func (s *Server) deleteMe(w http.ResponseWriter, r *http.Request, userID string) {
	// Cascades to identities, sessions, wishes, matches, blocks, devices and outbox.
	if _, err := s.DB.Exec(r.Context(), "DELETE FROM users WHERE id = $1", userID); err != nil {
		s.fail(w, err)
		return
	}
	s.setCookie(w, "")
	w.WriteHeader(http.StatusNoContent)
}

// ---------- wishes ----------

func (s *Server) listWishes(w http.ResponseWriter, r *http.Request, userID string) {
	list, err := s.Matching.ListWishes(r.Context(), userID)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"wishes": list})
}

func (s *Server) makeWish(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		matching.Target
		PersonRef string `json:"person_ref"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	res, err := s.Matching.MakeWish(r.Context(), userID, in.PersonRef, in.Target)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) withdrawWish(w http.ResponseWriter, r *http.Request, userID string) {
	if err := s.Matching.Withdraw(r.Context(), userID, r.PathValue("personRef")); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- matches ----------

func (s *Server) listMatches(w http.ResponseWriter, r *http.Request, userID string) {
	list, err := s.Matching.ListMatches(r.Context(), userID)
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"matches": list})
}

func (s *Server) markSeen(w http.ResponseWriter, r *http.Request, userID string) {
	if err := s.Matching.MarkSeen(r.Context(), userID, r.PathValue("id")); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) unmatch(w http.ResponseWriter, r *http.Request, userID string) {
	s.done(w, s.Matching.Unmatch(r.Context(), userID, r.PathValue("id")))
}

// ---------- blocks ----------

func (s *Server) block(w http.ResponseWriter, r *http.Request, userID string) {
	var in matching.Target
	if !readJSON(w, r, &in) {
		return
	}
	if err := s.Matching.Block(r.Context(), userID, in); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) unblock(w http.ResponseWriter, r *http.Request, userID string) {
	var in matching.Target
	if !readJSON(w, r, &in) {
		return
	}
	if err := s.Matching.Unblock(r.Context(), userID, in); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- devices ----------

func (s *Server) putDevice(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		Platform  string `json:"platform"`
		PushToken string `json:"push_token"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if (in.Platform != "ios" && in.Platform != "android") || in.PushToken == "" || len(in.PushToken) > 512 {
		writeErr(w, http.StatusBadRequest, "bad_device", "platform must be ios or android, with a push token")
		return
	}
	// A token moves to whoever signed in last on that device.
	if _, err := s.DB.Exec(r.Context(), `
		INSERT INTO devices (user_id, platform, push_token) VALUES ($1, $2, $3)
		ON CONFLICT (push_token) DO UPDATE SET user_id = EXCLUDED.user_id,
			platform = EXCLUDED.platform, updated_at = now()`,
		userID, in.Platform, in.PushToken); err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------- plumbing ----------

type authedHandler func(w http.ResponseWriter, r *http.Request, userID string)

func (s *Server) authed(h authedHandler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		userID, err := s.Auth.Authenticate(r.Context(), sessionToken(r))
		if err != nil {
			s.fail(w, err)
			return
		}
		h(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, userID)), userID)
	})
}

// sessionToken reads the token from the header (the apps) or the cookie (the website).
func sessionToken(r *http.Request) string {
	h := r.Header.Get("Authorization")
	if t, ok := strings.CutPrefix(h, "Bearer "); ok {
		return strings.TrimSpace(t)
	}
	if c, err := r.Cookie(sessionCookie); err == nil {
		return c.Value
	}
	return ""
}

func (s *Server) clientIP(r *http.Request) string {
	if s.TrustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			first, _, _ := strings.Cut(xff, ",")
			return strings.TrimSpace(first)
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// fail maps domain errors to stable error codes that the app switches on.
func (s *Server) fail(w http.ResponseWriter, err error) {
	type m struct {
		status int
		code   string
	}
	table := map[error]m{
		phone.ErrInvalid:            {http.StatusBadRequest, "invalid_phone"},
		auth.ErrRateLimited:         {http.StatusTooManyRequests, "rate_limited"},
		auth.ErrInvalidCode:         {http.StatusUnauthorized, "invalid_code"},
		auth.ErrUnauthorized:        {http.StatusUnauthorized, "unauthorized"},
		auth.ErrGuestsPaused:        {http.StatusForbidden, "guests_paused"},
		auth.ErrBadEmail:            {http.StatusBadRequest, "bad_email"},
		auth.ErrEmailTaken:          {http.StatusConflict, "email_taken"},
		auth.ErrMailDown:            {http.StatusServiceUnavailable, "mail_down"},
		botcheck.ErrBot:             {http.StatusForbidden, "bot_check"},
		auth.ErrBanned:              {http.StatusForbidden, "banned"},
		auth.ErrBadLogin:            {http.StatusUnauthorized, "bad_login"},
		auth.ErrBadRecovery:         {http.StatusUnauthorized, "bad_recovery"},
		auth.ErrBadKeys:             {http.StatusBadRequest, "bad_keys"},
		account.ErrNoProfile:        {http.StatusConflict, "no_profile"},
		account.ErrHasProfile:       {http.StatusConflict, "has_profile"},
		account.ErrUsernameTaken:    {http.StatusConflict, "username_taken"},
		account.ErrBadUsername:      {http.StatusBadRequest, "bad_username"},
		account.ErrBadName:          {http.StatusBadRequest, "bad_name"},
		account.ErrBadBio:           {http.StatusBadRequest, "bad_bio"},
		account.ErrBadVisibility:    {http.StatusBadRequest, "bad_visibility"},
		account.ErrProfileGone:      {http.StatusNotFound, "profile_gone"},
		account.ErrBadPicture:       {http.StatusBadRequest, "bad_picture"},
		account.ErrBadReason:        {http.StatusBadRequest, "bad_reason"},
		vault.ErrBadItem:            {http.StatusBadRequest, "bad_item"},
		vault.ErrFull:               {http.StatusConflict, "vault_full"},
		vault.ErrTooMany:            {http.StatusTooManyRequests, "rate_limited"},
		matching.ErrNeedsProfile:    {http.StatusForbidden, "needs_profile"},
		matching.ErrCapReached:      {http.StatusConflict, "wish_cap_reached"},
		matching.ErrCooldown:        {http.StatusConflict, "cooldown"},
		matching.ErrAlreadyMatched:  {http.StatusConflict, "already_matched"},
		matching.ErrSelfWish:        {http.StatusBadRequest, "self_wish"},
		matching.ErrDuplicateTarget: {http.StatusConflict, "duplicate_target"},
		matching.ErrRateLimited:     {http.StatusTooManyRequests, "rate_limited"},
		matching.ErrNotFound:        {http.StatusNotFound, "not_found"},
		matching.ErrBadPersonRef:    {http.StatusBadRequest, "bad_person_ref"},
		notebook.ErrNotFound:        {http.StatusNotFound, "not_found"},
		notebook.ErrEmptySea:        {http.StatusConflict, "empty_sea"},
		notebook.ErrNotYourTurn:     {http.StatusConflict, "not_your_turn"},
		notebook.ErrEnded:           {http.StatusConflict, "ended"},
		notebook.ErrNotReady:        {http.StatusConflict, "not_ready"},
		notebook.ErrKeyChanged:      {http.StatusConflict, "key_changed"},
		notebook.ErrBadEntry:        {http.StatusBadRequest, "bad_entry"},
		notebook.ErrTooMany:         {http.StatusTooManyRequests, "rate_limited"},
		notebook.ErrBottleAtSea:     {http.StatusConflict, "bottle_at_sea"},
		notebook.ErrBottlesOff:      {http.StatusForbidden, "bottles_off"},
	}
	for e, v := range table {
		if errors.Is(err, e) {
			writeErr(w, v.status, v.code, err.Error())
			return
		}
	}
	slog.Error("internal error", "err", err)
	writeErr(w, http.StatusInternalServerError, "internal", "something went wrong")
}

func readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_json", "request body is not valid JSON")
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v) //nolint:errcheck
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]string{"error": code, "message": msg})
}

func limitBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		limit := int64(16 << 10)
		// Notebook pages can hold photos. base64 makes them 4/3 larger.
		switch {
		case strings.HasSuffix(r.URL.Path, "/entries"), strings.HasPrefix(r.URL.Path, "/v1/vault/"):
			limit = notebook.MaxBox*4/3 + 4<<10
		case r.URL.Path == "/v1/me/picture":
			limit = maxPicture
		}
		r.Body = http.MaxBytesReader(w, r.Body, limit)
		next.ServeHTTP(w, r)
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (sw *statusWriter) WriteHeader(code int) {
	sw.status = code
	sw.ResponseWriter.WriteHeader(code)
}

// Unwrap lets http.ResponseController reach the real writer, to flush live events.
func (sw *statusWriter) Unwrap() http.ResponseWriter { return sw.ResponseWriter }

// logRequests logs the method, the route pattern and the status. It never logs bodies,
// so phone numbers never reach the logs.
func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(sw, r)
		slog.Info("req", "method", r.Method, "route", r.Pattern, "status", sw.status,
			"ms", time.Since(start).Milliseconds())
	})
}
