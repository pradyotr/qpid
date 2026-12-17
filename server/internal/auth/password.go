package auth

import (
	"context"
	"crypto/hmac"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/pradyotr/qpid/server/internal/account"
)

// Guests, and accounts with a username and a password.
//
// The password stays in the browser. 0004_accounts.sql explains what is sent instead.

const (
	saltLen  = 16
	keyLen   = 32
	vaultLen = 24 + 32 + 16 // NaCl secretbox: nonce, key, tag

	newPerIP       = 30 // new accounts per hour. Phone networks put many people behind one address.
	loginPerUserIP = 10 // per 15 minutes
	loginPerUser   = 60 // per hour, over all addresses
)

var (
	ErrBadLogin    = errors.New("that username and password don't go together")
	ErrBadRecovery = errors.New("that recovery code doesn't open this account")
	ErrBadKeys     = errors.New("the sign-in keys are not valid")
	ErrAdultsOnly  = errors.New("qpid is for people who are 18 or older")
)

// Secrets is what the browser makes from a password.
type Secrets struct {
	Salt            []byte `json:"salt"`
	AuthKey         []byte `json:"auth_key"`
	VaultByPassword []byte `json:"vault_by_password"`
}

func (c Secrets) valid() bool {
	return len(c.Salt) == saltLen && len(c.AuthKey) == keyLen && len(c.VaultByPassword) == vaultLen
}

// NewProfile is a sign-up.
type NewProfile struct {
	Secrets
	Username        string `json:"username"`
	DisplayName     string `json:"display_name"`
	RecoveryKey     []byte `json:"recovery_key"`
	VaultByRecovery []byte `json:"vault_by_recovery"`
	Adult           bool   `json:"adult"`
	Platform        string `json:"platform"`
}

// LoggedIn is a session, with the box that the password opens.
type LoggedIn struct {
	Session
	VaultByPassword []byte `json:"vault_by_password"`
}

func (s *Service) allow(ctx context.Context, key string, n int, window time.Duration) error {
	ok, err := s.Limiter.Allow(ctx, key, n, window)
	if err != nil {
		return err
	}
	if !ok {
		return ErrRateLimited
	}
	return nil
}

// Guest makes an anonymous account. It can only send bottles.
func (s *Service) Guest(ctx context.Context, adult bool, platform, ip string) (Session, error) {
	if !adult {
		return Session{}, ErrAdultsOnly
	}
	if err := s.allow(ctx, "new:ip:"+ip, newPerIP, time.Hour); err != nil {
		return Session{}, err
	}
	out := Session{NewUser: true}
	err := pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "INSERT INTO users (adult_at) VALUES (now()) RETURNING id::text").Scan(&out.UserID); err != nil {
			return err
		}
		return openSession(ctx, tx, &out, platform)
	})
	return out, err
}

// SignUp makes an account with a profile. If userID is not empty, that account (a guest, or
// someone who signed in by phone) gets the profile, and so keeps its bottles.
func (s *Service) SignUp(ctx context.Context, userID string, in NewProfile, ip string) (Session, error) {
	if !in.Adult {
		return Session{}, ErrAdultsOnly
	}
	if !in.valid() || len(in.RecoveryKey) != keyLen || len(in.VaultByRecovery) != vaultLen {
		return Session{}, ErrBadKeys
	}
	username, err := account.CleanUsername(in.Username)
	if err != nil {
		return Session{}, err
	}
	if err := s.allow(ctx, "new:ip:"+ip, newPerIP, time.Hour); err != nil {
		return Session{}, err
	}
	out := Session{UserID: userID, NewUser: userID == ""}
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if out.NewUser {
			if err := tx.QueryRow(ctx, "INSERT INTO users DEFAULT VALUES RETURNING id::text").Scan(&out.UserID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, "UPDATE users SET adult_at = coalesce(adult_at, now()) WHERE id = $1", out.UserID); err != nil {
			return err
		}
		if err := account.Create(ctx, tx, out.UserID, username, in.DisplayName); err != nil {
			return err
		}
		v := s.Keys.Current()
		if _, err := tx.Exec(ctx, `
			INSERT INTO credentials (user_id, salt, auth_hash, recovery_hash, key_version, vault_by_password, vault_by_recovery)
			VALUES ($1, $2, $3, $4, $5, $6, $7)`,
			out.UserID, in.Salt, s.Keys.Login(v, out.UserID, in.AuthKey), s.Keys.Recovery(v, out.UserID, in.RecoveryKey), v,
			in.VaultByPassword, in.VaultByRecovery); err != nil {
			return err
		}
		return openSession(ctx, tx, &out, in.Platform)
	})
	if err != nil {
		return Session{}, err
	}
	return out, nil
}

// Salt returns the salt for a username. An unknown one gets a made-up salt that never changes.
func (s *Service) Salt(ctx context.Context, username string) ([]byte, error) {
	username, err := account.CleanUsername(username)
	if err != nil {
		return nil, ErrBadLogin
	}
	var salt []byte
	err = s.DB.QueryRow(ctx, `
		SELECT c.salt FROM credentials c JOIN profiles p USING (user_id) WHERE p.username = $1`, username).Scan(&salt)
	if errors.Is(err, pgx.ErrNoRows) {
		return s.Keys.FakeSalt(username)[:saltLen], nil
	}
	return salt, err
}

type credentials struct {
	userID                           string
	authHash, recoveryHash           []byte
	vaultByPassword, vaultByRecovery []byte
	version                          int16
}

// find loads the credentials for a username, and counts the try.
func (s *Service) find(ctx context.Context, username, ip string, wrong error) (credentials, error) {
	var c credentials
	username, err := account.CleanUsername(username)
	if err != nil {
		return c, wrong
	}
	if err := s.allow(ctx, "login:"+username+":"+ip, loginPerUserIP, 15*time.Minute); err != nil {
		return c, err
	}
	if err := s.allow(ctx, "login:"+username, loginPerUser, time.Hour); err != nil {
		return c, err
	}
	err = s.DB.QueryRow(ctx, `
		SELECT user_id::text, auth_hash, recovery_hash, vault_by_password, vault_by_recovery, key_version
		FROM credentials JOIN profiles USING (user_id) WHERE username = $1`, username).
		Scan(&c.userID, &c.authHash, &c.recoveryHash, &c.vaultByPassword, &c.vaultByRecovery, &c.version)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, wrong
	}
	return c, err
}

// Login signs in with a username and the key that the browser made from the password.
func (s *Service) Login(ctx context.Context, username string, authKey []byte, platform, ip string) (LoggedIn, error) {
	c, err := s.find(ctx, username, ip, ErrBadLogin)
	if err != nil {
		return LoggedIn{}, err
	}
	if !hmac.Equal(c.authHash, s.Keys.Login(c.version, c.userID, authKey)) {
		return LoggedIn{}, ErrBadLogin
	}
	out := LoggedIn{Session: Session{UserID: c.userID}, VaultByPassword: c.vaultByPassword}
	if err := pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error { return openSession(ctx, tx, &out.Session, platform) }); err != nil {
		return LoggedIn{}, err
	}
	return out, nil
}

// StartRecovery checks a recovery code and returns the box that it opens. The browser then
// locks the same vault key with the new password, and calls Recover.
func (s *Service) StartRecovery(ctx context.Context, username string, recoveryKey []byte, ip string) ([]byte, error) {
	c, err := s.recovery(ctx, username, recoveryKey, ip)
	return c.vaultByRecovery, err
}

func (s *Service) recovery(ctx context.Context, username string, recoveryKey []byte, ip string) (credentials, error) {
	c, err := s.find(ctx, username, ip, ErrBadRecovery)
	if err != nil {
		return credentials{}, err
	}
	if !hmac.Equal(c.recoveryHash, s.Keys.Recovery(c.version, c.userID, recoveryKey)) {
		return credentials{}, ErrBadRecovery
	}
	return c, nil
}

// Recover sets a new password with the recovery code, and signs out everywhere else.
func (s *Service) Recover(ctx context.Context, username string, recoveryKey []byte, in Secrets, platform, ip string) (Session, error) {
	if !in.valid() {
		return Session{}, ErrBadKeys
	}
	c, err := s.recovery(ctx, username, recoveryKey, ip)
	if err != nil {
		return Session{}, err
	}
	return s.setPassword(ctx, c, in, NewRecovery{}, platform)
}

// NewRecovery replaces the recovery code. Both fields empty means: keep the old one.
type NewRecovery struct {
	RecoveryKey     []byte `json:"recovery_key"`
	VaultByRecovery []byte `json:"vault_by_recovery"`
}

func (n NewRecovery) valid() bool {
	return len(n.RecoveryKey) == 0 && len(n.VaultByRecovery) == 0 || len(n.RecoveryKey) == keyLen && len(n.VaultByRecovery) == vaultLen
}

// ChangePassword needs the old password too, so that a borrowed browser is not enough.
func (s *Service) ChangePassword(ctx context.Context, userID string, oldKey []byte, in Secrets, code NewRecovery, platform, ip string) (Session, error) {
	if !in.valid() || !code.valid() {
		return Session{}, ErrBadKeys
	}
	p, err := account.Get(ctx, s.DB, userID)
	if err != nil {
		return Session{}, err
	}
	if p == nil {
		return Session{}, account.ErrNoProfile
	}
	c, err := s.find(ctx, p.Username, ip, ErrBadLogin)
	if err != nil {
		return Session{}, err
	}
	if !hmac.Equal(c.authHash, s.Keys.Login(c.version, userID, oldKey)) {
		return Session{}, ErrBadLogin
	}
	return s.setPassword(ctx, c, in, code, platform)
}

// setPassword replaces the password and every session, and the recovery code if there is a new one.
// Both hashes share one key version, and the old recovery hash can't be made again here, so the version stays.
func (s *Service) setPassword(ctx context.Context, c credentials, in Secrets, code NewRecovery, platform string) (Session, error) {
	out := Session{UserID: c.userID}
	err := pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			UPDATE credentials SET salt = $2, auth_hash = $3, vault_by_password = $4, updated_at = now() WHERE user_id = $1`,
			c.userID, in.Salt, s.Keys.Login(c.version, c.userID, in.AuthKey), in.VaultByPassword); err != nil {
			return err
		}
		if len(code.RecoveryKey) > 0 {
			if _, err := tx.Exec(ctx, "UPDATE credentials SET recovery_hash = $2, vault_by_recovery = $3 WHERE user_id = $1",
				c.userID, s.Keys.Recovery(c.version, c.userID, code.RecoveryKey), code.VaultByRecovery); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, "DELETE FROM sessions WHERE user_id = $1", c.userID); err != nil {
			return err
		}
		return openSession(ctx, tx, &out, platform)
	})
	return out, err
}
