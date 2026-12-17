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
		cfg, err := Load()
		if (err == nil) != c.ok {
			t.Errorf("%+v: err = %v", c, err)
		}
		if c.ok && cfg.Lab != (c.env == "lab") {
			t.Errorf("%+v: Lab = %v", c, cfg.Lab)
		}
	}
}
