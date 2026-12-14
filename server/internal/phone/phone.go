// Package phone validates phone numbers. The app normalizes numbers to E.164
// with libphonenumber. The server only checks the shape and never stores them.
package phone

import (
	"errors"
	"regexp"
)

var e164 = regexp.MustCompile(`^\+[1-9][0-9]{6,14}$`)

// ErrInvalid means a number is not in E.164 form.
var ErrInvalid = errors.New("phone number must be in E.164 form, like +919876543210")

// Valid reports whether s is an E.164 number.
func Valid(s string) bool { return e164.MatchString(s) }

// Clean checks every number and removes duplicates. It keeps the input order.
func Clean(nums []string, max int) ([]string, error) {
	if len(nums) == 0 || len(nums) > max {
		return nil, ErrInvalid
	}
	seen := make(map[string]bool, len(nums))
	out := make([]string, 0, len(nums))
	for _, n := range nums {
		if !Valid(n) {
			return nil, ErrInvalid
		}
		if !seen[n] {
			seen[n] = true
			out = append(out, n)
		}
	}
	return out, nil
}
