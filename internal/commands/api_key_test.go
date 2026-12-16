package commands

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"hyperbdr-client/internal/config"
	"hyperbdr-client/internal/i18n"
)

func TestConfigSetAPIKeyValidatesWithoutPasswordOrCache(t *testing.T) {
	key := "sl_agent_" + strings.Repeat("a", 64)
	for _, cache := range []string{"", "broken cache"} {
		t.Run(cache, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			t.Setenv("HYPERBDR_API_KEY", "")
			path, _ := config.ConfigPath()
			tokenPath, _ := config.TokenPath()
			if cache != "" {
				if err := os.MkdirAll(filepath.Dir(tokenPath), 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(tokenPath, []byte(cache), 0600); err != nil {
					t.Fatal(err)
				}
			}
			calls := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.URL.Path != "/api/v2/getSupportedNotificationMethods" || r.Method != "GET" || r.Header.Get("X-Auth-Token") != key {
					t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
				}
				_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
			}))
			defer srv.Close()
			var out, errOut bytes.Buffer
			if err := Execute([]string{"config", "set", "--host", srv.URL, "--api-key", key}, &out, &errOut); err != nil {
				t.Fatal(err)
			}
			cfg, err := config.Load(path)
			if err != nil || cfg.APIKey != key || cfg.Username != "" || cfg.Password != "" {
				t.Fatalf("config=%+v err=%v", cfg, err)
			}
			if calls != 1 {
				t.Fatalf("calls=%d", calls)
			}
			b, err := os.ReadFile(tokenPath)
			if cache == "" {
				if !os.IsNotExist(err) {
					t.Fatalf("cache created: %s %v", b, err)
				}
			} else if err != nil || string(b) != cache {
				t.Fatalf("cache changed: %s %v", b, err)
			}
		})
	}
}

func TestConfigSetAPIKeyFailurePreservesConfigurationAndCache(t *testing.T) {
	for _, status := range []int{401, 403, 503} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			path, _ := config.ConfigPath()
			tokenPath, _ := config.TokenPath()
			if err := config.Save(path, config.Config{Host: "https://old.invalid", Username: "old", Password: "secret"}); err != nil {
				t.Fatal(err)
			}
			if err := config.SaveToken(tokenPath, config.Token{Token: "old-login"}); err != nil {
				t.Fatal(err)
			}
			before, _ := os.ReadFile(path)
			cacheBefore, _ := os.ReadFile(tokenPath)
			key := "sl_agent_" + strings.Repeat("b", 64)
			calls := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.URL.Path != "/api/v2/getSupportedNotificationMethods" {
					t.Errorf("unexpected request %s", r.URL.Path)
				}
				w.WriteHeader(status)
				_ = json.NewEncoder(w).Encode(map[string]string{"message": "Rejected " + key})
			}))
			defer srv.Close()
			var out, errOut bytes.Buffer
			err := Execute([]string{"config", "set", "--host", srv.URL, "--api-key", key, "--debug"}, &out, &errOut)
			if err == nil {
				t.Fatal("expected failure")
			}
			if strings.Contains(err.Error()+out.String()+errOut.String(), key) {
				t.Fatal("API key leaked")
			}
			after, _ := os.ReadFile(path)
			cacheAfter, _ := os.ReadFile(tokenPath)
			if !bytes.Equal(before, after) || !bytes.Equal(cacheBefore, cacheAfter) {
				t.Fatal("configuration/cache changed after failure")
			}
			if calls != 1 {
				t.Fatalf("calls=%d", calls)
			}
		})
	}
}

func TestClearAPIKeyRestoresPasswordLogin(t *testing.T) {
	setUserDirs(t, t.TempDir())
	key := "sl_agent_" + strings.Repeat("c", 64)
	// Clearing explicitly overrides the environment for this save; future commands
	// still see the environment until the caller unsets it.
	t.Setenv("HYPERBDR_API_KEY", key)
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/api/v2/loginNoImageCaptcha" || r.Header.Get("X-Auth-Token") != "" {
			t.Errorf("unexpected login: %s headers=%v", r.URL.Path, r.Header)
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		if body["username"] != "admin" || body["password"] != "secret" {
			t.Errorf("login body=%v", body)
		}
		_, _ = w.Write([]byte(`{"code":"00000000","data":{"token":"password-login"}}`))
	}))
	defer srv.Close()
	path, _ := config.ConfigPath()
	if err := config.Save(path, config.Config{Host: srv.URL, Username: "admin", Password: "secret", APIKey: key}); err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	if err := Execute([]string{"config", "set", "--clear-api-key"}, &out, &errOut); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.Load(path)
	if err != nil || cfg.APIKey != "" || cfg.Username != "admin" {
		t.Fatalf("config=%+v err=%v", cfg, err)
	}
	tokenPath, _ := config.TokenPath()
	tok, err := config.LoadToken(tokenPath)
	if err != nil || tok.Token != "password-login" {
		t.Fatalf("token=%+v err=%v", tok, err)
	}
	resolved, err := config.Resolve(config.Flags{})
	if err != nil || resolved.APIKey != key {
		t.Fatalf("environment lost: %+v %v", resolved, err)
	}
	if calls != 1 {
		t.Fatalf("calls=%d", calls)
	}
}

func TestAPIKeyArgumentErrorsDoNotChangeConfiguration(t *testing.T) {
	setUserDirs(t, t.TempDir())
	key := "sl_agent_" + strings.Repeat("d", 64)
	path, _ := config.ConfigPath()
	if err := config.Save(path, config.Config{Host: "https://example.invalid", APIKey: key}); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(path)
	for _, args := range [][]string{
		{"config", "set", "--clear-api-key", "--api-key", key},
		{"config", "set", "--api-key="},
		{"config", "set", "--api-key", "invalid-secret"},
	} {
		var out, errOut bytes.Buffer
		err := Execute(args, &out, &errOut)
		if err == nil || strings.Contains(err.Error(), key) || strings.Contains(err.Error(), "invalid-secret") {
			t.Fatalf("err=%v", err)
		}
		after, _ := os.ReadFile(path)
		if !bytes.Equal(before, after) {
			t.Fatal("configuration changed")
		}
	}
}

func TestConfigGetMasksAPIKeyInAllFormats(t *testing.T) {
	setUserDirs(t, t.TempDir())
	key := "sl_agent_" + strings.Repeat("e", 64)
	path, _ := config.ConfigPath()
	if err := config.Save(path, config.Config{APIKey: key, Username: "admin", Password: "test-password"}); err != nil {
		t.Fatal(err)
	}
	for _, format := range []string{"table", "json"} {
		for _, show := range []bool{false, true} {
			var out, errOut bytes.Buffer
			args := []string{"config", "get", "--output", format}
			if show {
				args = append(args, "--show-secret")
			}
			if err := Execute(args, &out, &errOut); err != nil {
				t.Fatal(err)
			}
			text := out.String()
			if strings.Contains(text, key) != show || strings.Contains(text, "test-password") != show {
				t.Fatalf("incorrect secret visibility: %s", text)
			}
			if !strings.Contains(text, "api_key") {
				t.Fatalf("missing api_key: %s", text)
			}
		}
	}
}

func TestAPIKeyIsOnlyAcceptedByConfigSet(t *testing.T) {
	setUserDirs(t, t.TempDir())
	key := "sl_agent_" + strings.Repeat("f", 64)
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		t.Errorf("misplaced API key reached server: %s", r.URL.Path)
	}))
	defer srv.Close()
	path, _ := config.ConfigPath()
	if err := config.Save(path, config.Config{Host: srv.URL, APIKey: key}); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(path)
	for _, args := range [][]string{
		{"--api-key", key, "host", "list"},
		{"host", "--api-key=" + key, "list"},
		{"host", "list", "--api-key", key},
		{"config", "--api-key", key, "set"},
		{"config", "get", "--api-key", key},
		{"agent", "install", "--api-key", key},
		{"cloud-account", "create", "--api-key", key},
	} {
		var out, errOut bytes.Buffer
		err := Execute(args, &out, &errOut)
		if err == nil || !strings.Contains(err.Error(), "unknown flag: --api-key") {
			t.Fatalf("args=%v err=%v", args, err)
		}
		if strings.Contains(err.Error()+out.String()+errOut.String(), key) {
			t.Fatal("misplaced key leaked in output")
		}
	}
	after, _ := os.ReadFile(path)
	if !bytes.Equal(before, after) || calls != 0 {
		t.Fatalf("config changed=%v calls=%d", !bytes.Equal(before, after), calls)
	}
}

func TestBusinessCommandsUseSavedOrEnvironmentAPIKey(t *testing.T) {
	for _, source := range []string{"config", "environment"} {
		t.Run(source, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			savedKey := "sl_agent_" + strings.Repeat("a", 64)
			envKey := "sl_agent_" + strings.Repeat("b", 64)
			want := savedKey
			t.Setenv("HYPERBDR_API_KEY", "")
			if source == "environment" {
				t.Setenv("HYPERBDR_API_KEY", envKey)
				want = envKey
			}
			calls := 0
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				if r.Header.Get("X-Auth-Token") != want || r.URL.Path == "/api/v2/loginNoImageCaptcha" {
					t.Errorf("unexpected authentication for %s", r.URL.Path)
				}
				_, _ = w.Write([]byte(`{"code":"00000000","data":{"hosts":[]}}`))
			}))
			defer srv.Close()
			path, _ := config.ConfigPath()
			if err := config.Save(path, config.Config{Host: srv.URL, APIKey: savedKey}); err != nil {
				t.Fatal(err)
			}
			before, _ := os.ReadFile(path)
			var out, errOut bytes.Buffer
			if err := Execute([]string{"host", "list"}, &out, &errOut); err != nil {
				t.Fatal(err)
			}
			after, _ := os.ReadFile(path)
			if !bytes.Equal(before, after) || calls != 1 {
				t.Fatalf("config changed=%v calls=%d", !bytes.Equal(before, after), calls)
			}
		})
	}
}

func TestAPIKeyHelpIsLocalizedAndOffline(t *testing.T) {
	setUserDirs(t, t.TempDir())
	t.Setenv("HYPERBDR_API_KEY", "invalid-key-must-not-be-validated-by-help")
	for _, lang := range []string{"en", "zh_cn", "ja"} {
		for _, command := range [][]string{nil, {"config"}, {"config", "set"}, {"config", "get"}, {"host", "list"}, {"cloud-account", "create"}} {
			var out, errOut bytes.Buffer
			args := append([]string{"--lang", lang}, command...)
			args = append(args, "--help")
			if err := Execute(args, &out, &errOut); err != nil {
				t.Fatal(err)
			}
			text := out.String()
			flagsTitle := map[string]string{"en": "Flags:", "zh_cn": "参数:", "ja": "フラグ:"}[lang]
			notesTitle := map[string]string{"en": "Usage Notes:", "zh_cn": "使用说明:", "ja": "使用上の注意:"}[lang]
			// Count flag definitions, not mentions in examples or notes.
			count := 0
			for _, line := range strings.Split(text, "\n") {
				if strings.HasPrefix(line, "      --api-key string") {
					count++
				}
			}
			wantCount := 0
			if len(command) == 2 && command[0] == "config" && command[1] == "set" {
				wantCount = 1
			}
			if count != wantCount || strings.Contains(text, "flag.api-key") || !strings.Contains(text, flagsTitle) {
				t.Fatalf("API key help missing or duplicated (%d): %s", count, text)
			}
			if len(command) == 2 && command[0] == "config" && command[1] == "set" {
				if !strings.Contains(text, "--clear-api-key") || !strings.Contains(text, "HYPERBDR_API_KEY") {
					t.Fatalf("missing configuration guidance: %s", text)
				}
				if i := strings.Index(text, notesTitle); i >= 0 {
					for _, line := range strings.Split(text[:i], "\n") {
						if (strings.Contains(line, "--username") || strings.Contains(line, "--password")) && (strings.Contains(line, "required") || strings.Contains(line, "必须") || strings.Contains(line, "必須")) {
							t.Fatalf("password fields unconditionally required: %s", line)
						}
					}
				}
			}
			if strings.Contains(text, "invalid-key-must-not-be-validated-by-help") {
				t.Fatal("configured key leaked in help")
			}
		}
	}
}

func TestConfigSetAPIKeyFromEnvironment(t *testing.T) {
	setUserDirs(t, t.TempDir())
	key := "sl_agent_" + strings.Repeat("a", 64)
	t.Setenv("HYPERBDR_API_KEY", key)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.URL.Path != "/api/v2/getSupportedNotificationMethods" || r.Header.Get("X-Auth-Token") != key {
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
		_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
	}))
	defer srv.Close()
	t.Setenv("HYPERBDR_HOST", srv.URL)
	var out, errOut bytes.Buffer
	if err := Execute([]string{"config", "set"}, &out, &errOut); err != nil {
		t.Fatal(err)
	}
	path, _ := config.ConfigPath()
	cfg, err := config.Load(path)
	if err != nil || cfg.APIKey != key {
		t.Fatalf("cfg=%+v err=%v", cfg, err)
	}
}

func TestClearAPIKeyWithoutPasswordDoesNotSave(t *testing.T) {
	setUserDirs(t, t.TempDir())
	path, _ := config.ConfigPath()
	key := "sl_agent_" + strings.Repeat("b", 64)
	if err := config.Save(path, config.Config{Host: "https://example.invalid", APIKey: key}); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(path)
	var out, errOut bytes.Buffer
	if err := Execute([]string{"config", "set", "--clear-api-key"}, &out, &errOut); err == nil {
		t.Fatal("missing password credentials must fail")
	}
	after, _ := os.ReadFile(path)
	if !bytes.Equal(before, after) {
		t.Fatal("key cleared despite credential validation failure")
	}
}

func TestAuthenticationHelpNotesAreConciseAndParallel(t *testing.T) {
	// Keep setup instructions on config set instead of duplicating the tutorial
	// on root, config, and config get. Limits apply only to these edited pages.
	for _, tc := range []struct {
		key      string
		maxLines int
	}{
		{"cmd.root.usage_notes", 12},
		{"cmd.config.usage_notes", 10},
		{"cmd.config.get.usage_notes", 12},
		{"cmd.config.set.usage_notes", 30},
	} {
		var englishExamples string
		for _, lang := range []string{"en", "zh_cn", "ja"} {
			notes := i18n.New(lang).T(tc.key)
			lines := strings.Split(strings.TrimSpace(notes), "\n")
			if len(lines) > tc.maxLines {
				t.Fatalf("%s/%s has %d lines; keep at most %d", tc.key, lang, len(lines), tc.maxLines)
			}
			var examples []string
			for _, line := range lines {
				trimmed := strings.TrimSpace(line)
				if strings.HasPrefix(trimmed, "hyperbdrctl ") || strings.HasPrefix(trimmed, "--") {
					examples = append(examples, trimmed)
				}
			}
			got := strings.Join(examples, "\n")
			if lang == "en" {
				englishExamples = got
			} else if got != englishExamples {
				t.Fatalf("%s/%s command examples differ from English:\n%s\nwant:\n%s", tc.key, lang, got, englishExamples)
			}
			if tc.key != "cmd.config.set.usage_notes" && strings.Contains(notes, "HYPERBDR_") {
				t.Fatalf("%s/%s duplicates environment setup guidance", tc.key, lang)
			}
			for _, unwanted := range []string{"Secret", "secret store", "token cache", "Token 缓存", "ログインキャッシュ", "api_key config field", "配置文件的 api_key"} {
				if strings.Contains(notes, unwanted) {
					t.Fatalf("%s/%s contains unnecessary implementation or policy detail %q", tc.key, lang, unwanted)
				}
			}
		}
	}
}

func TestConfigSetAPIKeyOverridesEnvironmentAndSavedKey(t *testing.T) {
	setUserDirs(t, t.TempDir())
	savedKey := "sl_agent_" + strings.Repeat("a", 64)
	envKey := "sl_agent_" + strings.Repeat("b", 64)
	flagKey := "sl_agent_" + strings.Repeat("c", 64)
	t.Setenv("HYPERBDR_API_KEY", envKey)
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/api/v2/getSupportedNotificationMethods" || r.Header.Get("X-Auth-Token") != flagKey {
			t.Errorf("incorrect authentication for %s", r.URL.Path)
		}
		_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
	}))
	defer srv.Close()
	path, _ := config.ConfigPath()
	if err := config.Save(path, config.Config{Host: srv.URL, APIKey: savedKey}); err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	if err := Execute([]string{"config", "set", "--api-key=" + flagKey}, &out, &errOut); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.Load(path)
	if err != nil || cfg.APIKey != flagKey || calls != 1 {
		t.Fatalf("saved key mismatch=%v calls=%d err=%v", cfg.APIKey != flagKey, calls, err)
	}
}

func TestExtractGlobalFlagsLeavesAPIKeyLocal(t *testing.T) {
	input := []string{"config", "set", "--api-key", "local-key", "--lang", "zh_cn"}
	args, flags, err := extractGlobalFlags(input)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(args, " ") != "config set --api-key local-key" || flags.Lang != "zh_cn" {
		t.Fatalf("args=%v flags=%+v", args, flags)
	}
}
