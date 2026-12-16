package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPasswordEncodingRule(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	got, err := encodePassword(path, "admin", "secret")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(got, securePasswordPrefix) {
		t.Fatal("password must use authenticated encryption")
	}
	decoded, err := decodePassword(path, "admin", got)
	if err != nil {
		t.Fatal(err)
	}
	if decoded != "secret" {
		t.Fatalf("decoded password = %q", decoded)
	}
}

func TestPasswordEncodingRoundTrip(t *testing.T) {
	tests := []struct {
		name     string
		username string
		password string
	}{
		{name: "ASCII special characters", username: "operator", password: `p@ss-W0rd!#$%`},
		{name: "Chinese", username: "管理员", password: "密码-安全-123"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "config.json")
			encoded, err := encodePassword(path, tt.username, tt.password)
			if err != nil {
				t.Fatal(err)
			}
			decoded, err := decodePassword(path, tt.username, encoded)
			if err != nil {
				t.Fatal(err)
			}
			if decoded != tt.password {
				t.Fatalf("decoded password = %q, want %q", decoded, tt.password)
			}
		})
	}
}

func TestSaveEncodesPasswordAndLoadDecodesIt(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	if err := Save(path, Config{Host: "https://example.com", Username: "admin", Password: "secret"}); err != nil {
		t.Fatal(err)
	}

	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), `"password": "secret"`) {
		t.Fatalf("config contains plaintext password: %s", b)
	}
	var stored Config
	if err := json.Unmarshal(b, &stored); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(stored.Password, securePasswordPrefix) {
		t.Fatalf("stored password = %q", stored.Password)
	}

	loaded, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Password != "secret" {
		t.Fatalf("loaded password = %q", loaded.Password)
	}
}

func TestLegacyPlaintextPasswordMigratesOnNextSave(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	legacy := []byte(`{"username":"admin","password":"legacy-secret"}`)
	if err := os.WriteFile(path, legacy, 0600); err != nil {
		t.Fatal(err)
	}

	loaded, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if loaded.Password != "legacy-secret" {
		t.Fatalf("loaded password = %q", loaded.Password)
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != string(legacy) {
		t.Fatalf("Load modified legacy config: %q", b)
	}

	if err := Save(path, loaded); err != nil {
		t.Fatal(err)
	}
	b, err = os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "legacy-secret") || !strings.Contains(string(b), `"password": "enc:v2:`) {
		t.Fatalf("legacy password was not migrated: %s", b)
	}
}

func TestPasswordEncodingErrors(t *testing.T) {
	if _, err := encodePassword(filepath.Join(t.TempDir(), "config.json"), "", "secret"); err == nil || !strings.Contains(err.Error(), "username is required") {
		t.Fatalf("encode error = %v", err)
	}
	if _, err := decodePassword(filepath.Join(t.TempDir(), "unused.json"), "", "enc:v1:00"); err == nil || !strings.Contains(err.Error(), "username is required") {
		t.Fatalf("decode username error = %v", err)
	}
	if _, err := decodePassword(filepath.Join(t.TempDir(), "unused.json"), "admin", "enc:v1:not-hex"); err == nil || !strings.Contains(err.Error(), "decode stored password") {
		t.Fatalf("decode hex error = %v", err)
	}

	dir := t.TempDir()
	path := filepath.Join(dir, "config.json")
	if err := Save(path, Config{Password: "secret"}); err == nil || !strings.Contains(err.Error(), "username is required to encode password") {
		t.Fatalf("Save error = %v", err)
	}
	if err := os.WriteFile(path, []byte(`{"username":"admin","password":"enc:v1:not-hex"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := Load(path); err == nil || !strings.Contains(err.Error(), "decode stored password") {
		t.Fatalf("Load error = %v", err)
	}
}

func TestResolvePrecedence(t *testing.T) {
	dir := t.TempDir()
	configPath := filepath.Join(dir, "config.json")
	tokenPath := filepath.Join(dir, "token.json")
	if err := Save(configPath, Config{
		Host:     "https://config.example",
		Username: "config-user",
		Password: "config-pass",
		Scene:    "dr",
		Lang:     "en",
		Output:   "table",
	}); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HYPERBDR_HOST", "https://env.example")
	t.Setenv("HYPERBDR_USERNAME", "env-user")
	t.Setenv("HYPERBDR_PASSWORD", "env-pass")
	t.Setenv("HYPERBDR_LANG", "zh_cn")
	t.Setenv("HYPERBDR_OUTPUT", "json")
	t.Setenv("HYPERBDR_INSECURE", "true")
	t.Setenv("HYPERBDR_DEBUG", "true")

	resolved, err := ResolveWithPaths(Flags{
		Host:        "https://flag.example",
		Password:    "flag-pass",
		Insecure:    false,
		InsecureSet: true,
		Debug:       false,
		DebugSet:    true,
	}, configPath, tokenPath)
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Host != "https://flag.example" {
		t.Fatalf("host = %q", resolved.Host)
	}
	if resolved.Username != "env-user" {
		t.Fatalf("username = %q", resolved.Username)
	}
	if resolved.Password != "flag-pass" {
		t.Fatalf("password = %q", resolved.Password)
	}
	if resolved.Lang != "zh_cn" {
		t.Fatalf("lang = %q", resolved.Lang)
	}
	if resolved.Output != "json" {
		t.Fatalf("output = %q", resolved.Output)
	}
	if resolved.Insecure {
		t.Fatal("flag insecure=false should override env insecure=true")
	}
	if resolved.Debug {
		t.Fatal("flag debug=false should override env debug=true")
	}
}

func TestResolveDefaults(t *testing.T) {
	dir := t.TempDir()
	resolved, err := ResolveWithPaths(Flags{}, filepath.Join(dir, "missing.json"), filepath.Join(dir, "token.json"))
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Scene != DefaultScene || resolved.Lang != DefaultLang || resolved.Output != DefaultOutput || resolved.Timezone == "" || resolved.Timezone == "Local" {
		t.Fatalf("defaults = scene:%q lang:%q output:%q timezone:%q", resolved.Scene, resolved.Lang, resolved.Output, resolved.Timezone)
	}
}

func TestNormalizeLocalTimezoneToSystemTimezone(t *testing.T) {
	want, err := systemTimezone()
	if err != nil {
		t.Fatal(err)
	}
	for _, input := range []string{"", "Local"} {
		got, err := Normalize(Config{Timezone: input})
		if err != nil {
			t.Fatal(err)
		}
		if got.Timezone != want {
			t.Errorf("Normalize(timezone=%q) = %q, want system zone %q", input, got.Timezone, want)
		}
	}

	path := filepath.Join(t.TempDir(), "config.json")
	if err := Save(path, Config{Timezone: "Local"}); err != nil {
		t.Fatal(err)
	}
	saved, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Timezone != want {
		t.Fatalf("saved timezone = %q, want concrete system zone %q", saved.Timezone, want)
	}
}

func TestResolveTimezonePrecedence(t *testing.T) {
	dir := t.TempDir()
	configPath := filepath.Join(dir, "config.json")
	if err := Save(configPath, Config{Timezone: "Asia/Tokyo"}); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HYPERBDR_TIMEZONE", "America/Los_Angeles")

	resolved, err := ResolveWithPaths(Flags{Timezone: "Asia/Shanghai"}, configPath, filepath.Join(dir, "token.json"))
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Timezone != "Asia/Shanghai" {
		t.Fatalf("flag timezone = %q", resolved.Timezone)
	}

	resolved, err = ResolveWithPaths(Flags{}, configPath, filepath.Join(dir, "token.json"))
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Timezone != "America/Los_Angeles" {
		t.Fatalf("environment timezone = %q", resolved.Timezone)
	}
	t.Setenv("HYPERBDR_TIMEZONE", "")
	resolved, err = ResolveWithPaths(Flags{}, configPath, filepath.Join(dir, "token.json"))
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Timezone != "Asia/Tokyo" {
		t.Fatalf("config timezone = %q", resolved.Timezone)
	}
}

func TestValidateTimezone(t *testing.T) {
	for _, timezone := range []string{"Local", "Asia/Shanghai", "America/Los_Angeles"} {
		if err := Validate(Config{Timezone: timezone}); err != nil {
			t.Errorf("Validate(%q): %v", timezone, err)
		}
	}
	if err := Validate(Config{Timezone: "+08:00"}); err == nil {
		t.Fatal("expected fixed offset to be rejected")
	}
}

func TestResolveLangWithPathUsesPrecedence(t *testing.T) {
	dir := t.TempDir()
	configPath := filepath.Join(dir, "config.json")
	if err := Save(configPath, Config{Lang: "zh_cn"}); err != nil {
		t.Fatal(err)
	}

	t.Setenv("HYPERBDR_LANG", "en")

	lang, err := ResolveLangWithPath(Flags{Lang: "zh_cn"}, configPath)
	if err != nil {
		t.Fatal(err)
	}
	if lang != "zh_cn" {
		t.Fatalf("lang = %q", lang)
	}
}

func TestValidateRejectsAPILangAlias(t *testing.T) {
	if err := Validate(Config{Lang: "zh"}); err == nil {
		t.Fatal("expected zh to remain unsupported as a CLI config lang")
	}
}
