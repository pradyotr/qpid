package auth

import (
	"context"
	"crypto/hmac"
	"encoding/hex"
	"errors"
	"log/slog"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/pradyotr/qpid/server/internal/account"
)

// A verified email raises the level of a profile. The address is used to send one code and then
// forgotten: the database keeps only its keyed hash.

const (
	emailTTL      = 15 * time.Minute
	emailPerUser  = 5  // codes per hour
	emailPerEmail = 3  // codes per hour to one address, so that nobody's inbox gets flooded
	emailPerNet   = 20 // codes per hour
)

var (
	ErrBadEmail   = errors.New("that doesn't look like an email address")
	ErrEmailTaken = errors.New("that email already belongs to another profile")
	ErrMailDown   = errors.New("we couldn't send the email. try again in a while?")
)

// Mailer sends an email. See package mailer.
type Mailer interface {
	Send(ctx context.Context, to, subject, text string) error
}

// cleanEmail returns one form for all spellings that reach the same inbox.
func cleanEmail(s string) (string, error) {
	s = strings.TrimSpace(s)
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s || len(s) > 254 {
		return "", ErrBadEmail
	}
	at := strings.LastIndex(s, "@")
	name, domain := strings.ToLower(s[:at]), strings.ToLower(s[at+1:])
	name, _, _ = strings.Cut(name, "+")
	if domain == "googlemail.com" {
		domain = "gmail.com"
	}
	if domain == "gmail.com" {
		name = strings.ReplaceAll(name, ".", "")
	}
	if name == "" || !strings.Contains(domain, ".") || strings.ContainsAny(s, " \"\r\n") {
		return "", ErrBadEmail
	}
	return name + "@" + domain, nil
}

// StartEmail sends a code to an address. It doesn't say if the address is taken: only its owner may learn that.
func (s *Service) StartEmail(ctx context.Context, userID, address, ip string) error {
	address = strings.TrimSpace(address)
	clean, err := cleanEmail(address)
	if err != nil {
		return err
	}
	if p, err := account.Get(ctx, s.DB, userID); err != nil {
		return err
	} else if p == nil {
		return account.ErrNoProfile
	}
	h := s.Keys.Email(clean)
	for _, l := range []struct {
		key string
		n   int
	}{{"email:user:" + userID, emailPerUser}, {"email:net:" + s.NetKey(ip), emailPerNet}, {"email:to:" + hex.EncodeToString(h), emailPerEmail}} {
		if err := s.allow(ctx, l.key, l.n, time.Hour); err != nil {
			return err
		}
	}
	code, err := randomDigits(6)
	if err != nil {
		return err
	}
	if _, err := s.DB.Exec(ctx, `
		INSERT INTO email_codes (user_id, email_hash, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4))
		ON CONFLICT (user_id) DO UPDATE SET email_hash = EXCLUDED.email_hash, code_hash = EXCLUDED.code_hash,
			attempts = 0, expires_at = EXCLUDED.expires_at`, userID, h, s.Keys.OTP(h, code), emailTTL.Seconds()); err != nil {
		return err
	}
	if err := s.Mail.Send(ctx, address, "your qpid code: "+code,
		"your qpid code is "+code+"\n\nit works for 15 minutes. if you didn't ask for it, you can ignore this email.\n"); err != nil {
		slog.Error("email", "err", err) // never the address
		return ErrMailDown
	}
	return nil
}

// VerifyEmail checks the code. The wishes that are out now get the longer time too.
func (s *Service) VerifyEmail(ctx context.Context, userID, code string) error {
	result := error(nil) // a wrong code must still count, so it can't roll the transaction back
	err := pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		var h, want []byte
		err := tx.QueryRow(ctx, `UPDATE email_codes SET attempts = attempts + 1
			WHERE user_id = $1 AND expires_at > now() AND attempts < $2 RETURNING email_hash, code_hash`, userID, otpMaxAttempts).Scan(&h, &want)
		if errors.Is(err, pgx.ErrNoRows) {
			result = ErrInvalidCode
			return nil
		}
		if err != nil {
			return err
		}
		if !hmac.Equal(want, s.Keys.OTP(h, strings.TrimSpace(code))) {
			result = ErrInvalidCode
			return nil
		}
		if _, err := tx.Exec(ctx, `INSERT INTO emails (user_id, email_hash, key_version) VALUES ($1, $2, $3)
			ON CONFLICT (user_id) DO UPDATE SET email_hash = EXCLUDED.email_hash, key_version = EXCLUDED.key_version, verified_at = now()`,
			userID, h, s.Keys.Current()); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM email_codes WHERE user_id = $1", userID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE intents SET expires_at = greatest(expires_at, refreshed_at + make_interval(days => $2))
			WHERE owner_id = $1 AND status = 'active' AND expires_at > now()`, userID, account.Verified.Limits().WindowDays)
		return err
	})
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" { // unique_violation
		return ErrEmailTaken
	}
	if err != nil {
		return err
	}
	return result
}
