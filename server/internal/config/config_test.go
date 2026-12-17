package config

import "testing"

func TestProductionRefusesTestSettings(t *testing.T) {
	for _, c := range []struct {
		env, auth, sms string
		ok             bool
	}{
		{"", "open", "log", false}, // production is the default
		{"", "", "", false},        // QPID_SMS defaults to log
		{"production", "open", "provider", false},
		{"production", "otp", "log", false},
		{"production", "otp", "provider", true},
		{"prod", "otp", "provider", false},
		{"lab", "open", "log", true},
	} {
		t.Setenv("QPID_DATABASE_URL", "postgres://x")
		t.Setenv("QPID_PEPPERS", "1:x")
		t.Setenv("QPID_ENV", c.env)
		t.Setenv("QPID_AUTH", c.auth)
		t.Setenv("QPID_SMS", c.sms)
		cfg, err := Load()
		if (err == nil) != c.ok {
			t.Errorf("%+v: err = %v", c, err)
		}
		if c.ok && cfg.Lab != (c.env == "lab") {
			t.Errorf("%+v: Lab = %v", c, cfg.Lab)
		}
	}
}
