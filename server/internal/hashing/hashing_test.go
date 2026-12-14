package hashing

import (
	"bytes"
	"encoding/base64"
	"testing"
)

func testKeyring(t *testing.T, fill byte) *Keyring {
	t.Helper()
	k, err := New(1, map[int16][]byte{1: bytes.Repeat([]byte{fill}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func TestPhoneHashIsStableAndKeyed(t *testing.T) {
	a := testKeyring(t, 1)
	b := testKeyring(t, 2)
	if !bytes.Equal(a.Phone("+919876543210"), a.Phone("+919876543210")) {
		t.Fatal("same input must give the same hash")
	}
	if bytes.Equal(a.Phone("+919876543210"), a.Phone("+919876543211")) {
		t.Fatal("different numbers must give different hashes")
	}
	if bytes.Equal(a.Phone("+919876543210"), b.Phone("+919876543210")) {
		t.Fatal("a different pepper must give a different hash")
	}
}

func TestParse(t *testing.T) {
	key := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))
	k, err := Parse("1:"+key+", 2:"+key, 2)
	if err != nil {
		t.Fatal(err)
	}
	if k.Current() != 2 {
		t.Fatalf("current = %d", k.Current())
	}
	if _, err := Parse("1:"+base64.StdEncoding.EncodeToString([]byte("short")), 1); err == nil {
		t.Fatal("short key must be rejected")
	}
	if _, err := Parse("1:"+key, 3); err == nil {
		t.Fatal("missing current version must be rejected")
	}
}
