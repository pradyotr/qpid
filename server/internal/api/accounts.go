package api

import (
	"log/slog"
	"net/http"

	"github.com/pradyotr/qpid/server/internal/account"
	"github.com/pradyotr/qpid/server/internal/auth"
)

// The website keeps its session in this cookie, where scripts can't read it.
const sessionCookie = "qpid_session"

const platformWeb = "web"

func (s *Server) accountRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /v1/auth/guest", s.guest)
	mux.HandleFunc("POST /v1/auth/signup", s.signUp)
	mux.HandleFunc("POST /v1/auth/salt", s.salt)
	mux.HandleFunc("POST /v1/auth/login", s.login)
	mux.HandleFunc("POST /v1/auth/recover/start", s.startRecovery)
	mux.HandleFunc("POST /v1/auth/recover", s.recoverAccount)
	mux.Handle("POST /v1/auth/password", s.authed(s.changePassword))
}

// setCookie sets the session cookie. An empty token removes it.
func (s *Server) setCookie(w http.ResponseWriter, token string) {
	age := 365 * 24 * 60 * 60
	if token == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: token, Path: "/", MaxAge: age,
		HttpOnly: true, Secure: s.SecureCookies, SameSite: http.SameSiteLaxMode,
	})
}

// handOver gives a browser its token as a cookie only, and leaves it in the answer for an app.
func (s *Server) handOver(w http.ResponseWriter, platform string, sess *auth.Session) {
	if platform == platformWeb {
		s.setCookie(w, sess.Token)
		sess.Token = ""
	}
}

// leaveGuest is called when a browser signs in to an account. If it was a guest until now, nobody
// can ever open that guest again, so the guest must not get or hold bottles.
func (s *Server) leaveGuest(r *http.Request, newUserID string) {
	old := sessionToken(r)
	if old == "" {
		return
	}
	userID, err := s.Auth.Authenticate(r.Context(), old)
	if err != nil || userID == newUserID {
		return
	}
	s.Auth.Logout(r.Context(), old) //nolint:errcheck // the new session replaces it
	if level, err := account.LevelOf(r.Context(), s.DB, userID); err != nil || level != account.Guest {
		return
	}
	if err := s.Notebooks.Leave(r.Context(), userID); err != nil {
		slog.Error("leave guest", "err", err)
	}
}

// guest returns the account that this browser already has, if any. All tabs of a browser share one
// cookie: a second guest would replace the first one, and leave the other tabs with a ghost.
func (s *Server) guest(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Adult    bool   `json:"adult"`
		Platform string `json:"platform"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if userID, err := s.Auth.Authenticate(r.Context(), sessionToken(r)); err == nil {
		writeJSON(w, http.StatusOK, auth.Session{UserID: userID})
		return
	}
	sess, err := s.Auth.Guest(r.Context(), in.Adult, in.Platform, s.clientIP(r))
	if err == nil {
		s.handOver(w, in.Platform, &sess)
	}
	s.reply(w, sess, err)
}

// signUp also works while signed in: a guest then keeps the account and its bottles.
func (s *Server) signUp(w http.ResponseWriter, r *http.Request) {
	var in auth.NewProfile
	if !readJSON(w, r, &in) {
		return
	}
	userID := ""
	old := sessionToken(r)
	if old != "" {
		var err error
		if userID, err = s.Auth.Authenticate(r.Context(), old); err != nil {
			s.fail(w, err)
			return
		}
	}
	sess, err := s.Auth.SignUp(r.Context(), userID, in, s.clientIP(r))
	if err != nil {
		s.fail(w, err)
		return
	}
	if old != "" {
		s.Auth.Logout(r.Context(), old) //nolint:errcheck // the new session replaces it
	}
	s.handOver(w, in.Platform, &sess)
	writeJSON(w, http.StatusOK, sess)
}

func (s *Server) salt(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username string `json:"username"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	salt, err := s.Auth.Salt(r.Context(), in.Username)
	s.reply(w, map[string][]byte{"salt": salt}, err)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username string `json:"username"`
		AuthKey  []byte `json:"auth_key"`
		Platform string `json:"platform"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	out, err := s.Auth.Login(r.Context(), in.Username, in.AuthKey, in.Platform, s.clientIP(r))
	if err == nil {
		s.leaveGuest(r, out.UserID)
		s.handOver(w, in.Platform, &out.Session)
	}
	s.reply(w, out, err)
}

func (s *Server) startRecovery(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username    string `json:"username"`
		RecoveryKey []byte `json:"recovery_key"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	box, err := s.Auth.StartRecovery(r.Context(), in.Username, in.RecoveryKey, s.clientIP(r))
	s.reply(w, map[string][]byte{"vault_by_recovery": box}, err)
}

func (s *Server) recoverAccount(w http.ResponseWriter, r *http.Request) {
	var in struct {
		auth.Secrets
		Username    string `json:"username"`
		RecoveryKey []byte `json:"recovery_key"`
		Platform    string `json:"platform"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	sess, err := s.Auth.Recover(r.Context(), in.Username, in.RecoveryKey, in.Secrets, in.Platform, s.clientIP(r))
	if err == nil {
		s.leaveGuest(r, sess.UserID)
		s.handOver(w, in.Platform, &sess)
	}
	s.reply(w, sess, err)
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		auth.Secrets
		auth.NewRecovery
		OldAuthKey []byte `json:"old_auth_key"`
		Platform   string `json:"platform"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	sess, err := s.Auth.ChangePassword(r.Context(), userID, in.OldAuthKey, in.Secrets, in.NewRecovery, in.Platform, s.clientIP(r))
	if err == nil {
		s.handOver(w, in.Platform, &sess)
	}
	s.reply(w, sess, err)
}
