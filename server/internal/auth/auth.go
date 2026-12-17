// Package auth signs users in and issues opaque session tokens. The app uses a phone OTP
// (qpid stores only the keyed hash of the number). The website uses password.go.
package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/pradyotr/qpid/server/internal/hashing"
	"github.com/pradyotr/qpid/server/internal/phone"
	"github.com/pradyotr/qpid/server/internal/ratelimit"
)

const (
	otpTTL         = 10 * time.Minute
	otpMaxAttempts = 5
	otpPerPhone    = 5 // per hour
	otpPerIP       = 20
)

var (
	ErrRateLimited  = errors.New("too many attempts, try again later")
	ErrInvalidCode  = errors.New("that code is wrong or has expired")
	ErrUnauthorized = errors.New("not signed in")
	ErrBanned       = errors.New("this account was closed after a report")
)

// SMSSender delivers a one-time code. Production will use an SMS or WhatsApp OTP provider.
type SMSSender interface {
	SendOTP(ctx context.Context, e164, code string) error
}

// LogSMS writes the code to the server log. Use it in development only.
type LogSMS struct{}

func (LogSMS) SendOTP(_ context.Context, e164, code string) error {
	slog.Info("DEV OTP", "phone", e164, "code", code)
	return nil
}

// Service handles sign-in and sessions.
type Service struct {
	DB      *pgxpool.Pool
	Keys    *hashing.Keyring
	SMS     SMSSender
	Mail    Mailer
	Limiter *ratelimit.Limiter
}

// StartOTP sends a 6-digit code to the phone.
func (s *Service) StartOTP(ctx context.Context, e164, ip string) error {
	if !phone.Valid(e164) {
		return phone.ErrInvalid
	}
	ph := s.Keys.Phone(e164)
	for _, lim := range []struct {
		key string
		n   int
	}{
		{"otp:phone:" + hex.EncodeToString(ph), otpPerPhone},
		{"otp:net:" + s.NetKey(ip), otpPerIP},
	} {
		ok, err := s.Limiter.Allow(ctx, lim.key, lim.n, time.Hour)
		if err != nil {
			return err
		}
		if !ok {
			return ErrRateLimited
		}
	}

	code, err := randomDigits(6)
	if err != nil {
		return err
	}
	_, err = s.DB.Exec(ctx, `
		INSERT INTO otp_codes (phone_hash, code_hash, attempts, created_at, expires_at)
		VALUES ($1, $2, 0, now(), now() + make_interval(secs => $3))
		ON CONFLICT (phone_hash) DO UPDATE SET
			code_hash = EXCLUDED.code_hash, attempts = 0,
			created_at = EXCLUDED.created_at, expires_at = EXCLUDED.expires_at`,
		ph, s.Keys.OTP(ph, code), otpTTL.Seconds())
	if err != nil {
		return err
	}
	return s.SMS.SendOTP(ctx, e164, code)
}

// Session is what a successful sign-in returns.
type Session struct {
	Token   string `json:"token,omitempty"` // a browser gets it as a cookie instead
	UserID  string `json:"user_id"`
	NewUser bool   `json:"new_user"`
}

// VerifyOTP checks the code. It creates the user on first sign-in and returns a new session.
func (s *Service) VerifyOTP(ctx context.Context, e164, code, platform string) (Session, error) {
	if !phone.Valid(e164) {
		return Session{}, phone.ErrInvalid
	}
	ph := s.Keys.Phone(e164)

	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Session{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var stored []byte
	var attempts int
	var expired bool
	err = tx.QueryRow(ctx, `
		SELECT code_hash, attempts, expires_at <= now()
		FROM otp_codes WHERE phone_hash = $1 FOR UPDATE`, ph).Scan(&stored, &attempts, &expired)
	if errors.Is(err, pgx.ErrNoRows) {
		return Session{}, ErrInvalidCode
	}
	if err != nil {
		return Session{}, err
	}
	if expired || attempts >= otpMaxAttempts {
		return Session{}, ErrInvalidCode
	}
	if !hmac.Equal(stored, s.Keys.OTP(ph, code)) {
		if _, err := tx.Exec(ctx, "UPDATE otp_codes SET attempts = attempts + 1 WHERE phone_hash = $1", ph); err != nil {
			return Session{}, err
		}
		if err := tx.Commit(ctx); err != nil {
			return Session{}, err
		}
		return Session{}, ErrInvalidCode
	}
	if _, err := tx.Exec(ctx, "DELETE FROM otp_codes WHERE phone_hash = $1", ph); err != nil {
		return Session{}, err
	}
	out, err := s.signInPhone(ctx, tx, ph, platform)
	if err != nil {
		return Session{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Session{}, err
	}
	return out, nil
}

// OpenLogin signs in with only a phone number and NO proof of ownership.
// Use it for device testing only (QPID_AUTH=open). Anyone could claim any number.
func (s *Service) OpenLogin(ctx context.Context, e164, platform string) (Session, error) {
	if !phone.Valid(e164) {
		return Session{}, phone.ErrInvalid
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Session{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	out, err := s.signInPhone(ctx, tx, s.Keys.Phone(e164), platform)
	if err != nil {
		return Session{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Session{}, err
	}
	return out, nil
}

// signInPhone finds or creates the user who owns the phone hash and opens a session.
func (s *Service) signInPhone(ctx context.Context, tx pgx.Tx, ph []byte, platform string) (Session, error) {
	var out Session
	err := tx.QueryRow(ctx, `
		SELECT user_id::text FROM identities
		WHERE kind = 'phone' AND id_hash = $1 AND revoked_at IS NULL`, ph).Scan(&out.UserID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		out.NewUser = true
		if err := tx.QueryRow(ctx, "INSERT INTO users DEFAULT VALUES RETURNING id::text").Scan(&out.UserID); err != nil {
			return Session{}, err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO identities (user_id, kind, id_hash, key_version)
			VALUES ($1, 'phone', $2, $3)`, out.UserID, ph, s.Keys.Current()); err != nil {
			return Session{}, err
		}
	case err != nil:
		return Session{}, err
	}

	if err := openSession(ctx, tx, &out, platform); err != nil {
		return Session{}, err
	}
	return out, nil
}

// openSession adds a session for out.UserID and puts its token in out.
func openSession(ctx context.Context, tx pgx.Tx, out *Session, platform string) error {
	var banned bool
	if err := tx.QueryRow(ctx, "SELECT banned_at IS NOT NULL FROM users WHERE id = $1", out.UserID).Scan(&banned); err != nil {
		return err
	}
	if banned {
		return ErrBanned
	}
	token, tokenHash, err := newToken()
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO sessions (token_hash, user_id, platform) VALUES ($1, $2, $3)`,
		tokenHash, out.UserID, platform); err != nil {
		return err
	}
	out.Token = token
	return nil
}

// Authenticate maps a bearer token to a user id.
func (s *Service) Authenticate(ctx context.Context, token string) (string, error) {
	if token == "" {
		return "", ErrUnauthorized
	}
	h := sha256.Sum256([]byte(token))
	var userID string
	var stale bool
	err := s.DB.QueryRow(ctx, `
		SELECT user_id::text, last_used_at < now() - interval '1 hour' FROM sessions WHERE token_hash = $1`, h[:]).Scan(&userID, &stale)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrUnauthorized
	}
	if err != nil {
		return "", err
	}
	// This runs on every request, so write at most once an hour.
	if stale {
		if _, err := s.DB.Exec(ctx, "UPDATE sessions SET last_used_at = now() WHERE token_hash = $1", h[:]); err != nil {
			return "", err
		}
	}
	return userID, nil
}

// Logout deletes the session.
func (s *Service) Logout(ctx context.Context, token string) error {
	h := sha256.Sum256([]byte(token))
	_, err := s.DB.Exec(ctx, "DELETE FROM sessions WHERE token_hash = $1", h[:])
	return err
}

func newToken() (string, []byte, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, err
	}
	tok := base64.RawURLEncoding.EncodeToString(b)
	h := sha256.Sum256([]byte(tok))
	return tok, h[:], nil
}

func randomDigits(n int) (string, error) {
	max := big.NewInt(1)
	for i := 0; i < n; i++ {
		max.Mul(max, big.NewInt(10))
	}
	v, err := rand.Int(rand.Reader, max)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%0*d", n, v), nil
}
