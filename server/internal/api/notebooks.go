package api

import (
	"net/http"
	"strconv"

	"github.com/pradyotr/qpid/server/internal/notebook"
)

func (s *Server) notebookRoutes(mux *http.ServeMux) {
	mux.Handle("PUT /v1/keys", s.authed(s.putKeys))
	mux.Handle("POST /v1/bottles", s.authed(s.drawBottle))
	mux.Handle("POST /v1/matches/{id}/notebook", s.authed(s.openMatchNotebook))
	mux.Handle("GET /v1/notebooks", s.authed(s.listNotebooks))
	mux.Handle("GET /v1/notebooks/{id}/entries", s.authed(s.listEntries))
	mux.Handle("POST /v1/notebooks/{id}/entries", s.authed(s.addEntry))
	mux.Handle("POST /v1/notebooks/{id}/read", s.authed(s.markNotebookRead))
	mux.Handle("POST /v1/notebooks/{id}/end", s.authed(s.endNotebook))
	mux.Handle("POST /v1/notebooks/{id}/report", s.authed(s.reportNotebook))
}

func (s *Server) putKeys(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		Bottle []byte `json:"bottle"`
		Match  []byte `json:"match"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s.done(w, s.Notebooks.SetKeys(r.Context(), userID, in.Bottle, in.Match))
}

func (s *Server) drawBottle(w http.ResponseWriter, r *http.Request, userID string) {
	n, err := s.Notebooks.Draw(r.Context(), userID)
	s.reply(w, n, err)
}

func (s *Server) openMatchNotebook(w http.ResponseWriter, r *http.Request, userID string) {
	n, err := s.Notebooks.OpenMatch(r.Context(), userID, r.PathValue("id"))
	s.reply(w, n, err)
}

func (s *Server) listNotebooks(w http.ResponseWriter, r *http.Request, userID string) {
	list, err := s.Notebooks.List(r.Context(), userID)
	s.reply(w, map[string]any{"notebooks": list}, err)
}

func (s *Server) listEntries(w http.ResponseWriter, r *http.Request, userID string) {
	after, _ := strconv.Atoi(r.URL.Query().Get("after")) // missing or bad means from the start
	list, err := s.Notebooks.Entries(r.Context(), userID, r.PathValue("id"), after)
	s.reply(w, map[string]any{"entries": list}, err)
}

func (s *Server) addEntry(w http.ResponseWriter, r *http.Request, userID string) {
	var in notebook.NewEntry
	if !readJSON(w, r, &in) {
		return
	}
	n, err := s.Notebooks.Add(r.Context(), userID, r.PathValue("id"), in)
	s.reply(w, n, err)
}

func (s *Server) markNotebookRead(w http.ResponseWriter, r *http.Request, userID string) {
	var in struct {
		Seq int `json:"seq"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s.done(w, s.Notebooks.MarkRead(r.Context(), userID, r.PathValue("id"), in.Seq))
}

func (s *Server) endNotebook(w http.ResponseWriter, r *http.Request, userID string) {
	s.done(w, s.Notebooks.End(r.Context(), userID, r.PathValue("id")))
}

func (s *Server) reportNotebook(w http.ResponseWriter, r *http.Request, userID string) {
	var in notebook.Complaint
	if r.ContentLength != 0 && !readJSON(w, r, &in) { // older apps send no body
		return
	}
	s.done(w, s.Notebooks.Report(r.Context(), userID, r.PathValue("id"), in))
}

func (s *Server) reply(w http.ResponseWriter, v any, err error) {
	if err != nil {
		s.fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (s *Server) done(w http.ResponseWriter, err error) {
	if err != nil {
		s.fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
