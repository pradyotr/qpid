package phone

import "testing"

func TestValid(t *testing.T) {
	for _, ok := range []string{"+919876543210", "+14155552671", "+4420123456"} {
		if !Valid(ok) {
			t.Errorf("%s should be valid", ok)
		}
	}
	for _, bad := range []string{"", "9876543210", "+0123456789", "+91 98765 43210", "+1234", "+1234567890123456"} {
		if Valid(bad) {
			t.Errorf("%q should be invalid", bad)
		}
	}
}

func TestClean(t *testing.T) {
	got, err := Clean([]string{"+919876543210", "+919876543210", "+14155552671"}, 5)
	if err != nil || len(got) != 2 {
		t.Fatalf("got %v, %v", got, err)
	}
	if _, err := Clean(nil, 5); err == nil {
		t.Error("empty list must fail")
	}
	if _, err := Clean([]string{"+919876543210", "+919876543211"}, 1); err == nil {
		t.Error("too many numbers must fail")
	}
	if _, err := Clean([]string{"12345"}, 5); err == nil {
		t.Error("bad number must fail")
	}
}
