// Package hashing turns identifiers into keyed hashes.
//
// A plain SHA-256 of a phone number can be brute-forced: there are only about
// 10^10 numbers. qpid uses HMAC-SHA256 with a secret "pepper" that never lives
// in the database. A stolen database dump is then useless without the pepper.
// In production the pepper comes from a KMS or HSM. Locally it comes from an env var.
package hashing

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// Keyring holds the pepper versions. New hashes always use the current version.
type Keyring struct {
	current int16
	keys    map[int16][]byte
}

// New builds a keyring. Each key must be at least 32 bytes.
func New(current int16, keys map[int16][]byte) (*Keyring, error) {
	if _, ok := keys[current]; !ok {
		return nil, fmt.Errorf("hashing: no key for current version %d", current)
	}
	for v, k := range keys {
		if len(k) < 32 {
			return nil, fmt.Errorf("hashing: key v%d is %d bytes, need at least 32", v, len(k))
		}
	}
	return &Keyring{current: current, keys: keys}, nil
}

// Parse reads a spec such as "1:BASE64,2:BASE64".
func Parse(spec string, current int) (*Keyring, error) {
	keys := map[int16][]byte{}
	for _, part := range strings.Split(spec, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		vs, b64, ok := strings.Cut(part, ":")
		if !ok {
			return nil, errors.New("hashing: pepper spec must look like 1:BASE64")
		}
		v, err := strconv.Atoi(vs)
		if err != nil || v < 1 || v > 32767 {
			return nil, fmt.Errorf("hashing: bad key version %q", vs)
		}
		key, err := base64.StdEncoding.DecodeString(b64)
		if err != nil {
			return nil, fmt.Errorf("hashing: key v%d is not base64: %w", v, err)
		}
		keys[int16(v)] = key
	}
	return New(int16(current), keys)
}

// Current returns the version used for new hashes.
func (k *Keyring) Current() int16 { return k.current }

// Phone hashes an E.164 phone number with the current key.
func (k *Keyring) Phone(e164 string) []byte {
	return k.sum(k.current, "phone:"+e164)
}

// User hashes an account id. A wish for a profile points at this. Never store it next to the account.
func (k *Keyring) User(userID string) []byte {
	return k.sum(k.current, "user:"+userID)
}

// Net hashes a network address. See auth.Network.
func (k *Keyring) Net(network string) []byte {
	return k.sum(k.current, "net:"+network)
}

// Email hashes a cleaned email address.
func (k *Keyring) Email(clean string) []byte {
	return k.sum(k.current, "email:"+clean)
}

// OTP hashes a one-time code, bound to the phone hash it was sent to.
func (k *Keyring) OTP(phoneHash []byte, code string) []byte {
	return k.sum(k.current, "otp:"+hex.EncodeToString(phoneHash)+":"+code)
}

// Login hashes the sign-in key that a browser made from a password.
func (k *Keyring) Login(version int16, userID string, key []byte) []byte {
	return k.sum(version, "login:"+userID+":"+hex.EncodeToString(key))
}

// Recovery hashes the sign-in key that a browser made from a recovery code.
func (k *Keyring) Recovery(version int16, userID string, key []byte) []byte {
	return k.sum(version, "recovery:"+userID+":"+hex.EncodeToString(key))
}

// FakeSalt is what an unknown username gets in place of a salt.
func (k *Keyring) FakeSalt(username string) []byte {
	return k.sum(k.current, "salt:"+username)
}

func (k *Keyring) sum(version int16, msg string) []byte {
	m := hmac.New(sha256.New, k.keys[version])
	m.Write([]byte(msg))
	return m.Sum(nil)
}

// LockKey maps a hash to a Postgres advisory-lock key.
func LockKey(h []byte) int64 {
	return int64(binary.BigEndian.Uint64(h[:8]))
}
