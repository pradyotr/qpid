// Package config reads settings from environment variables.
package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
)

// Config holds the server settings.
type Config struct {
	Addr            string // QPID_ADDR, default :8080
	Lab             bool   // QPID_ENV: "lab" turns on unapproved features and allows the test settings. Default "production"
	DatabaseURL     string // QPID_DATABASE_URL
	Peppers         string // QPID_PEPPERS, "1:BASE64[,2:BASE64]". Production: load from KMS.
	PepperCurrent   int    // QPID_PEPPER_CURRENT, default 1
	Auth            string // QPID_AUTH: "otp" (default) or "open" (lab only: phone number, no code)
	SMS             string // QPID_SMS: "log" (lab only) or "off" (nobody signs in by phone). A real provider comes with the app
	Bottles         bool   // QPID_BOTTLES: "on" allows messages in a bottle in production. The lab always has them
	Push            string // QPID_PUSH: "log" or "expo"
	AdminPassword   string // QPID_ADMIN_PASSWORD: opens /admin. Empty turns that page off
	Mail            string // QPID_MAIL: "log" (lab only) or "resend"
	MailFrom        string // QPID_MAIL_FROM: "qpid <hello@your-domain>"
	ResendKey       string // QPID_RESEND_KEY
	TurnstileKey    string // QPID_TURNSTILE_SITE_KEY and QPID_TURNSTILE_SECRET: the bot check. Production needs both
	TurnstileSecret string
	SecureCookies   bool // always in production. In the lab: QPID_SECURE_COOKIES=on, for a test server with HTTPS
	TrustProxy      bool // QPID_TRUST_PROXY: read the client IP from X-Forwarded-For
}

// Load reads the environment.
func Load() (Config, error) {
	c := Config{
		Addr:            env("QPID_ADDR", ":8080"),
		DatabaseURL:     os.Getenv("QPID_DATABASE_URL"),
		Peppers:         os.Getenv("QPID_PEPPERS"),
		PepperCurrent:   1,
		Auth:            env("QPID_AUTH", "otp"),
		SMS:             env("QPID_SMS", "log"),
		Push:            env("QPID_PUSH", "log"),
		AdminPassword:   os.Getenv("QPID_ADMIN_PASSWORD"),
		Mail:            env("QPID_MAIL", "log"),
		MailFrom:        os.Getenv("QPID_MAIL_FROM"),
		ResendKey:       os.Getenv("QPID_RESEND_KEY"),
		TurnstileKey:    os.Getenv("QPID_TURNSTILE_SITE_KEY"),
		TurnstileSecret: os.Getenv("QPID_TURNSTILE_SECRET"),
		TrustProxy:      os.Getenv("QPID_TRUST_PROXY") == "true",
	}
	if v := os.Getenv("QPID_PEPPER_CURRENT"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			return c, errors.New("QPID_PEPPER_CURRENT must be a number")
		}
		c.PepperCurrent = n
	}
	c.SecureCookies = os.Getenv("QPID_SECURE_COOKIES") == "on"
	// Production is the default, so that a server with a missing setting stops instead of running open.
	switch v := env("QPID_ENV", "production"); v {
	case "lab":
		c.Lab, c.Bottles = true, true
	case "production":
		c.SecureCookies = true
		c.Bottles = os.Getenv("QPID_BOTTLES") == "on"
		if c.Auth != "otp" {
			return c, errors.New(`QPID_AUTH must be "otp" in production. For a test server, set QPID_ENV=lab`)
		}
		if c.SMS == "log" {
			return c, errors.New("QPID_SMS=log writes phone numbers and codes to the log, so production refuses it. For a test server, set QPID_ENV=lab")
		}
		if c.Mail == "log" {
			return c, errors.New("QPID_MAIL=log writes email codes to the log, so production refuses it. Use QPID_MAIL=resend")
		}
		if n := len(c.AdminPassword); n > 0 && n < 16 {
			return c, errors.New("QPID_ADMIN_PASSWORD needs at least 16 characters")
		}
		// Cloudflare's test keys, which let everyone in, have 20 zeros in a row.
		if c.TurnstileKey == "" || c.TurnstileSecret == "" || strings.Contains(c.TurnstileSecret, "00000000000000000000") {
			return c, errors.New("production needs a bot check: set QPID_TURNSTILE_SITE_KEY and QPID_TURNSTILE_SECRET")
		}
	default:
		return c, errors.New(`QPID_ENV must be "lab" or "production"`)
	}
	if c.Mail != "log" && c.Mail != "resend" {
		return c, errors.New(`QPID_MAIL must be "log" or "resend"`)
	}
	if c.Mail == "resend" && (c.ResendKey == "" || c.MailFrom == "") {
		return c, errors.New("QPID_MAIL=resend needs QPID_RESEND_KEY and QPID_MAIL_FROM")
	}
	if (c.TurnstileKey == "") != (c.TurnstileSecret == "") {
		return c, errors.New("set both QPID_TURNSTILE_SITE_KEY and QPID_TURNSTILE_SECRET, or neither")
	}
	if c.Auth != "otp" && c.Auth != "open" {
		return c, errors.New(`QPID_AUTH must be "otp" or "open"`)
	}
	if c.DatabaseURL == "" {
		return c, errors.New("QPID_DATABASE_URL is required")
	}
	if c.Peppers == "" {
		return c, errors.New("QPID_PEPPERS is required")
	}
	return c, nil
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
