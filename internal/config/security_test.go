package config

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestPasswordEncryptionAuthenticatesAndRequiresPrivateKey(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	first, err := encodePassword(path, "operator", "synthetic-password")
	if err != nil {
		t.Fatal(err)
	}
	second, err := encodePassword(path, "operator", "synthetic-password")
	if err != nil {
		t.Fatal(err)
	}
	if first == second || strings.Contains(first, "synthetic-password") {
		t.Fatal("encryption must use a random nonce")
	}
	if _, err := decodePassword(path, "different-user", first); err == nil {
		t.Fatal("username binding was not authenticated")
	}
	tampered := first[:len(first)-8] + "AAAAAAAA"
	if _, err := decodePassword(path, "operator", tampered); err == nil {
		t.Fatal("tampered ciphertext was accepted")
	}
	if err := os.Remove(path + ".key"); err != nil {
		t.Fatal(err)
	}
	if _, err := decodePassword(path, "operator", first); err == nil {
		t.Fatal("missing key silently regenerated")
	}
	got, err := decodePassword(path, "admin", "enc:v1:12010e1b0b15")
	if err != nil || got != "secret" {
		t.Fatal("legacy read compatibility lost")
	}
}

func TestPrivateFilesRejectSymlinksAndRepairPermissions(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX mode and symlink test")
	}
	dir := t.TempDir()
	target := filepath.Join(dir, "unrelated")
	if err := os.WriteFile(target, []byte("unchanged"), 0644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(dir, "token.json")
	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	if err := SaveToken(link, Token{Token: "synthetic"}); err == nil {
		t.Fatal("symlink token path accepted")
	}
	if _, err := LoadToken(link); err == nil {
		t.Fatal("symlink token read accepted")
	}
	data, _ := os.ReadFile(target)
	if string(data) != "unchanged" {
		t.Fatal("symlink target modified")
	}
	if err := SaveToken(target, Token{Token: "synthetic"}); err != nil {
		t.Fatal(err)
	}
	info, _ := os.Stat(target)
	if info.Mode().Perm() != 0600 {
		t.Fatal("existing broad file mode retained")
	}
}
