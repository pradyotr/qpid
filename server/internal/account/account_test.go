package account

import (
	"errors"
	"strings"
	"testing"
)

func TestCleanUsername(t *testing.T) {
	for in, want := range map[string]string{"@Priya": "priya", " a.b_c ": "a.b_c", "abc": "abc"} {
		if got, err := CleanUsername(in); err != nil || got != want {
			t.Errorf("%q = %q, %v", in, got, err)
		}
	}
	for _, in := range []string{"", "ab", ".abc", "abc_", "a b c", "привет", strings.Repeat("a", 25)} {
		if _, err := CleanUsername(in); !errors.Is(err, ErrBadUsername) {
			t.Errorf("%q: got %v, want ErrBadUsername", in, err)
		}
	}
	for _, in := range []string{"qpid", "Support", "q.p.i.d"} {
		if _, err := CleanUsername(in); !errors.Is(err, ErrUsernameTaken) {
			t.Errorf("%q: got %v, want ErrUsernameTaken", in, err)
		}
	}
}

func TestCleanName(t *testing.T) {
	if got, err := cleanName("  प्रिया 🌸 "); err != nil || got != "प्रिया 🌸" {
		t.Errorf("got %q, %v", got, err)
	}
	for _, in := range []string{"", "   ", "\u200b", "a\nb", "abc\u202Edef", strings.Repeat("é", 41)} {
		if _, err := cleanName(in); !errors.Is(err, ErrBadName) {
			t.Errorf("%q: got %v, want ErrBadName", in, err)
		}
	}
}
