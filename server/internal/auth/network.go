package auth

import (
	"context"
	"errors"
	"net/netip"
)

// ErrGuestsPaused is what a new guest sees on a network that a banned person used.
var ErrGuestsPaused = errors.New("guests can't come in from your connection right now. you can still make a profile")

// Network is the part of an address that stays with one home or phone: all of an IPv4
// address, and the first 64 bits of an IPv6 address (the rest changes all the time).
func Network(ip string) string {
	a, err := netip.ParseAddr(ip)
	if err != nil {
		return ""
	}
	a = a.Unmap()
	if a.Is4() {
		return a.String()
	}
	p, err := a.WithZone("").Prefix(64)
	if err != nil {
		return ""
	}
	return p.String()
}

// SeenFrom remembers the network of a session, for the case that this person is banned later.
func (s *Service) SeenFrom(ctx context.Context, userID, ip string) error {
	network := Network(ip)
	if network == "" {
		return nil
	}
	_, err := s.DB.Exec(ctx, `UPDATE sessions SET net_hash = $2, net_at = now()
		WHERE token_hash = (SELECT token_hash FROM sessions WHERE user_id = $1 ORDER BY last_used_at DESC LIMIT 1)`,
		userID, s.Keys.Net(network))
	return err
}

// guestsAllowed also forgets what is too old.
func (s *Service) guestsAllowed(ctx context.Context, ip string) error {
	for _, sql := range []string{
		"DELETE FROM banned_nets WHERE until < now()",
		"UPDATE sessions SET net_hash = NULL WHERE net_hash IS NOT NULL AND net_at < now() - interval '30 days'",
	} {
		if _, err := s.DB.Exec(ctx, sql); err != nil {
			return err
		}
	}
	var paused bool
	if err := s.DB.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM banned_nets WHERE net_hash = $1)", s.Keys.Net(Network(ip))).Scan(&paused); err != nil {
		return err
	}
	if paused {
		return ErrGuestsPaused
	}
	return nil
}
