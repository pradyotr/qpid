// Command qpid runs the qpid API server and the push outbox worker.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/pradyotr/qpid/server/internal/admin"
	"github.com/pradyotr/qpid/server/internal/api"
	"github.com/pradyotr/qpid/server/internal/auth"
	"github.com/pradyotr/qpid/server/internal/botcheck"
	"github.com/pradyotr/qpid/server/internal/config"
	"github.com/pradyotr/qpid/server/internal/db"
	"github.com/pradyotr/qpid/server/internal/hashing"
	"github.com/pradyotr/qpid/server/internal/live"
	"github.com/pradyotr/qpid/server/internal/mailer"
	"github.com/pradyotr/qpid/server/internal/matching"
	"github.com/pradyotr/qpid/server/internal/notebook"
	"github.com/pradyotr/qpid/server/internal/push"
	"github.com/pradyotr/qpid/server/internal/ratelimit"
	"github.com/pradyotr/qpid/server/internal/vault"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool); err != nil {
		return err
	}

	keys, err := hashing.Parse(cfg.Peppers, cfg.PepperCurrent)
	if err != nil {
		return err
	}
	limiter := ratelimit.New(pool)

	var sms auth.SMSSender
	switch cfg.SMS {
	case "log":
		slog.Warn("QPID_SMS=log: OTP codes are written to the log. Development only.")
		sms = auth.LogSMS{}
	case "off":
		// The website only: sms stays nil, and the phone routes don't exist.
	default:
		return errors.New("QPID_SMS: unknown provider " + cfg.SMS)
	}

	if cfg.Auth == "open" {
		slog.Warn("QPID_AUTH=open: anyone can sign in as any phone number. TESTING ONLY, never in production.")
	}

	var sender push.Sender = push.LogSender{}
	if cfg.Push == "expo" {
		sender = push.ExpoSender{}
	}
	go (&push.Worker{DB: pool, Sender: sender}).Run(ctx)

	var mail auth.Mailer = mailer.Log{}
	if cfg.Mail == "resend" {
		mail = mailer.NewResend(cfg.ResendKey, cfg.MailFrom)
	}

	accounts := &auth.Service{DB: pool, Keys: keys, SMS: sms, Mail: mail, Limiter: limiter}
	hub := live.New()
	books := &notebook.Service{DB: pool, Keys: keys, Limiter: limiter, NoBottles: !cfg.Bottles, Live: hub}
	hub.OnChange = func(userID string, here bool) {
		ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		if err := books.Presence(ctx, userID, here); err != nil && ctx.Err() == nil {
			slog.Error("presence", "err", err)
		}
	}

	go func() {
		for {
			if err := accounts.ForgetOld(ctx); err != nil && ctx.Err() == nil {
				slog.Error("forget old", "err", err)
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(time.Hour):
			}
		}
	}()

	srv := &http.Server{
		Addr: cfg.Addr,
		Handler: (&api.Server{
			DB:            pool,
			Auth:          accounts,
			Matching:      &matching.Service{DB: pool, Keys: keys, Limiter: limiter, Live: hub},
			Notebooks:     books,
			Live:          hub,
			Vault:         &vault.Service{DB: pool, Limiter: limiter, Live: hub},
			Admin:         &admin.Admin{DB: pool, Live: hub, Limiter: limiter, Password: cfg.AdminPassword},
			TrustProxy:    cfg.TrustProxy,
			OpenAuth:      cfg.Auth == "open",
			Bots:          botcheck.New(cfg.TurnstileKey, cfg.TurnstileSecret),
			SecureCookies: cfg.SecureCookies,
		}).Routes(),
		ReadHeaderTimeout: 5 * time.Second,
		// Long enough for a page with photos on a slow phone connection.
		ReadTimeout:  60 * time.Second,
		WriteTimeout: 90 * time.Second,
	}

	srv.RegisterOnShutdown(hub.Close) // the live connections would hold the server open

	errc := make(chan error, 1)
	go func() {
		slog.Info("qpid listening", "addr", cfg.Addr, "lab", cfg.Lab)
		errc <- srv.ListenAndServe()
	}()
	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdownCtx)
}
