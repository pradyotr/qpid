package auth

import "testing"

func TestNetwork(t *testing.T) {
	for in, want := range map[string]string{
		"203.0.113.7": "203.0.113.7", "::ffff:203.0.113.7": "203.0.113.7",
		"2001:db8:1:2:aaaa::1": "2001:db8:1:2::/64", "2001:db8:1:2:bbbb::9": "2001:db8:1:2::/64",
		"": "", "nonsense": "",
	} {
		if got := Network(in); got != want {
			t.Errorf("%q = %q, want %q", in, got, want)
		}
	}
}

func TestCleanEmail(t *testing.T) {
	for in, want := range map[string]string{
		" Priya.Rao+qpid@Gmail.com ": "priyarao@gmail.com", "p.r@googlemail.com": "pr@gmail.com",
		"a.b+c@example.org": "a.b@example.org",
	} {
		if got, err := cleanEmail(in); err != nil || got != want {
			t.Errorf("%q = %q, %v", in, got, err)
		}
	}
	for _, in := range []string{"", "a", "a@b", "a b@c.de", "Priya <p@x.org>", "p@x.org\r\nBcc: q@y.org", "+x@gmail.com"} {
		if got, err := cleanEmail(in); err == nil {
			t.Errorf("%q passed as %q", in, got)
		}
	}
}
