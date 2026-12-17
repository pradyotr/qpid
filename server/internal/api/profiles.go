package api

import (
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/pradyotr/qpid/server/internal/account"
	"github.com/pradyotr/qpid/server/internal/auth"
)

const maxPicture = 1 << 20

func (s *Server) profileRoutes(mux *http.ServeMux) {
	mux.Handle("GET /v1/profiles", s.members(s.searchProfiles))
	mux.Handle("POST /v1/profiles/look", s.members(s.lookProfiles))
	mux.Handle("POST /v1/profiles/{id}/report", s.members(s.reportProfile))
	mux.Handle("PUT /v1/me/picture", s.members(s.putPicture))
	mux.Handle("DELETE /v1/me/picture", s.members(s.deletePicture))
	// Open to all, because a picture is public and its id can't be guessed.
	mux.HandleFunc("GET /v1/pictures/{id}", s.getPicture)

	mux.Handle("GET /v1/vault", s.members(s.vaultChanges))
	mux.Handle("PUT /v1/vault/{id}", s.members(s.putVaultItem))
}

// members lets everyone in except guests.
func (s *Server) members(h authedHandler) http.Handler {
	return s.authed(func(w http.ResponseWriter, r *http.Request, userID string) {
		level, err := account.LevelOf(r.Context(), s.DB, userID)
		if err == nil && level == account.Guest {
			err = account.ErrNoProfile
		}
		if err != nil {
			s.fail(w, err)
			return
		}
		h(w, r, userID)
	})
}

func (s *Server) searchProfiles(w http.ResponseWriter, r *http.Request, userID string) {
	ok, err := s.Auth.Limiter.Allow(r.Context(), "search:"+userID, 600, time.Hour)
	if err == nil && !ok {
		err = auth.ErrRateLimited
	}
	if err != nil {
		s.fail(w, err)
		return
	}
	list, err := account.Search(r.Context(), s.DB, s.Auth.Keys, userID, r.URL.Query().Get("q"))
	s.reply(w, map[string]any{"profiles": list}, err)
}

func (s *Server) lookProfiles(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		IDs []string `json:"ids"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	list, err := account.Look(r.Context(), s.DB, s.Auth.Keys, userID, in.IDs)
	s.reply(w, map[string]any{"profiles": list}, err)
}

func (s *Server) reportProfile(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		Reason string `json:"reason"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s.done(w, account.Report(r.Context(), s.DB, userID, r.PathValue("id"), in.Reason))
}

func (s *Server) putPicture(w http.ResponseWriter, r *http.Request, userID string) {
	file, err := io.ReadAll(r.Body) // limitBody bounds it
	if err != nil {
		s.fail(w, account.ErrBadPicture)
		return
	}
	if err := account.SetPicture(r.Context(), s.DB, userID, file); err != nil {
		s.fail(w, err)
		return
	}
	s.getMe(w, r, userID)
}

func (s *Server) deletePicture(w http.ResponseWriter, r *http.Request, userID string) {
	if err := account.RemovePicture(r.Context(), s.DB, userID); err != nil {
		s.fail(w, err)
		return
	}
	s.getMe(w, r, userID)
}

func (s *Server) getPicture(w http.ResponseWriter, r *http.Request) {
	b, err := account.Picture(r.Context(), s.DB, r.PathValue("id"))
	if err != nil {
		s.fail(w, err)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Write(b) //nolint:errcheck
}

func (s *Server) vaultChanges(w http.ResponseWriter, r *http.Request, userID string) {
	after, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64) // missing or bad means from the start
	list, err := s.Vault.Changes(r.Context(), userID, after)
	s.reply(w, map[string]any{"items": list}, err)
}

func (s *Server) putVaultItem(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		Box []byte `json:"box"` // null deletes
	}
	if !readJSON(w, r, &in) {
		return
	}
	rev, err := s.Vault.Put(r.Context(), userID, r.PathValue("id"), in.Box)
	s.reply(w, map[string]int64{"rev": rev}, err)
}
