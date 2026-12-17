package config

import "testing"

func TestProductionRefusesTestSettings(t *testing.T) {
	for _, c := range []struct {
		env, auth, sms, turnstile string
		ok                        bool
	}{
		{"", "open", "log", "real", false}, // production is the default
		{"", "", "", "real", false},        // QPID_SMS defaults to log
		{"production", "open", "provider", "real", false},
		{"production", "otp", "log", "real", false},
		{"production", "otp", "provider", "real", true},
		{"production", "otp", "off", "real", true},
		{"production", "otp", "provider", "", false},
		{"production", "otp", "provider", "1x0000000000000000000000000000000AA", false}, // the test key
		{"prod", "otp", "provider", "real", false},
		{"lab", "open", "log", "", true},
	} {
		t.Setenv("QPID_DATABASE_URL", "postgres://x")
		t.Setenv("QPID_PEPPERS", "1:x")
		t.Setenv("QPID_ENV", c.env)
		t.Setenv("QPID_AUTH", c.auth)
		t.Setenv("QPID_SMS", c.sms)
		t.Setenv("QPID_TURNSTILE_SITE_KEY", c.turnstile)
		t.Setenv("QPID_TURNSTILE_SECRET", c.turnstile)
		t.Setenv("QPID_MAIL", map[bool]string{true: "log", false: "resend"}[c.env == "lab"])
		t.Setenv("QPID_RESEND_KEY", "k")
		t.Setenv("QPID_MAIL_FROM", "qpid <a@b.c>")
		cfg, err := Load()
		if (err == nil) != c.ok {
			t.Errorf("%+v: err = %v", c, err)
		}
		if c.ok && cfg.Lab != (c.env == "lab") {
			t.Errorf("%+v: Lab = %v", c, cfg.Lab)
		}
	}
}

func TestProductionSendsRealEmail(t *testing.T) {
	for k, v := range map[string]string{"QPID_DATABASE_URL": "postgres://x", "QPID_PEPPERS": "1:x", "QPID_ENV": "production", "QPID_SMS": "provider",
		"QPID_TURNSTILE_SITE_KEY": "real", "QPID_TURNSTILE_SECRET": "real", "QPID_MAIL": "", "QPID_RESEND_KEY": "", "QPID_MAIL_FROM": ""} {
		t.Setenv(k, v)
	}
	if _, err := Load(); err == nil {
		t.Error("production must refuse to log email codes")
	}
	t.Setenv("QPID_MAIL", "resend")
	if _, err := Load(); err == nil {
		t.Error("resend needs a key")
	}
	t.Setenv("QPID_RESEND_KEY", "k")
	t.Setenv("QPID_MAIL_FROM", "qpid <a@b.c>")
	if _, err := Load(); err != nil {
		t.Error(err)
	}
}
