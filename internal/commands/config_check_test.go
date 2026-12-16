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

func checkFiles(t *testing.T, cache string, cfg config.Config) (string, string, []byte, []byte) {
	t.Helper()
	path, err := config.ConfigPath()
	if err != nil {
		t.Fatal(err)
	}
	tokenPath, err := config.TokenPath()
	if err != nil {
		t.Fatal(err)
	}
	if err := config.Save(path, cfg); err != nil {
		t.Fatal(err)
	}
	if cache != "" {
		if err := os.MkdirAll(filepath.Dir(tokenPath), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(tokenPath, []byte(cache), 0600); err != nil {
			t.Fatal(err)
		}
	}
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return path, tokenPath, before, []byte(cache)
}

func assertCheckFilesUnchanged(t *testing.T, path, tokenPath string, before, cache []byte) {
	t.Helper()
	after, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatalf("config changed: %v", err)
	}
	actual, err := os.ReadFile(tokenPath)
	if len(cache) == 0 {
		if !os.IsNotExist(err) {
			t.Fatalf("check created login cache: %v", err)
		}
	} else if err != nil || !bytes.Equal(actual, cache) {
		t.Fatalf("cache changed: %v", err)
	}
}

func TestConfigCheckSuccessNeverTouchesConfigurationOrCache(t *testing.T) {
	key := "sl_agent_" + strings.Repeat("a", 64)
	for _, method := range []string{"api_key", "password"} {
		for _, cache := range []string{"", "broken cache", `{"token":"stale-token","refresh_token":"old-refresh"}`} {
			t.Run(method+"/"+cache, func(t *testing.T) {
				setUserDirs(t, t.TempDir())
				calls := 0
				srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					calls++
					if r.Header.Get("X-SCENE") != "migration" || r.Header.Get("X-LANG") != "zh" {
						t.Errorf("incorrect scene/language: %v", r.Header)
					}
					if method == "api_key" {
						if r.Method != "GET" || r.URL.Path != "/api/v2/getSupportedNotificationMethods" || r.Header.Get("X-Auth-Token") != key {
							t.Errorf("unexpected key check: %s %s", r.Method, r.URL.Path)
						}
						_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
					} else {
						if r.Method != "POST" || r.URL.Path != "/api/v2/loginNoImageCaptcha" || r.Header.Get("X-Auth-Token") != "" {
							t.Errorf("unexpected login check: %s %s", r.Method, r.URL.Path)
						}
						var body map[string]string
						if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
							t.Error(err)
						}
						if body["username"] != "admin" || body["password"] != "check-secret" {
							t.Error("wrong password credentials")
						}
						_, _ = w.Write([]byte(`{"code":"00000000","data":{"token":"temporary-token","refresh_token":"temporary-refresh"}}`))
					}
				}))
				defer srv.Close()
				cfg := config.Config{Host: srv.URL, Username: "admin", Password: "check-secret", Scene: "migration", Lang: "zh_cn"}
				if method == "api_key" {
					cfg.APIKey = key
				}
				path, tokenPath, before, cacheBefore := checkFiles(t, cache, cfg)
				var out, errOut bytes.Buffer
				if err := Execute([]string{"config", "check", "--output", "json", "--debug"}, &out, &errOut); err != nil {
					t.Fatal(err)
				}
				var result map[string]interface{}
				if err := json.Unmarshal(out.Bytes(), &result); err != nil {
					t.Fatal(err)
				}
				if result["auth_method"] != method || result["status"] != "ok" || len(result) != 2 {
					t.Fatalf("unexpected result: %v", result)
				}
				for _, secret := range []string{key, "check-secret", "stale-token", "old-refresh", "temporary-token", "temporary-refresh"} {
					if strings.Contains(out.String()+errOut.String(), secret) {
						t.Fatalf("check leaked secret %q", secret)
					}
				}
				if calls != 1 {
					t.Fatalf("requests=%d, expected one check", calls)
				}
				assertCheckFilesUnchanged(t, path, tokenPath, before, cacheBefore)
			})
		}
	}
}

func TestConfigCheckFailuresAreClassifiedWithoutLoginFallback(t *testing.T) {
	cases := []struct {
		name       string
		status     int
		body, kind string
	}{
		{"unauthorized", 401, `{"message":"rejected"}`, "authentication"},
		{"forbidden", 403, `{"message":"no permission"}`, "permission"},
		{"unavailable", 503, `{"message":"unavailable"}`, "service"},
		{"missing endpoint", 404, `{}`, "service"},
		{"api invalid", 200, `{"code":"00008008"}`, "authentication"},
		{"api expired", 200, `{"code":"00001199"}`, "authentication"},
		{"api forbidden", 200, `{"code":"00001124"}`, "permission"},
		{"api nezha forbidden", 200, `{"code":"00008005"}`, "permission"},
		{"api failure", 200, `{"code":"00008001"}`, "service"},
		{"bad response", 200, `not json`, "service"},
	}
	for _, method := range []string{"api_key", "password"} {
		for _, tc := range cases {
			t.Run(method+"/"+tc.name, func(t *testing.T) {
				setUserDirs(t, t.TempDir())
				key := "sl_agent_" + strings.Repeat("b", 64)
				calls := 0
				srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					calls++
					expected := "/api/v2/getSupportedNotificationMethods"
					if method == "password" {
						expected = "/api/v2/loginNoImageCaptcha"
					}
					if r.URL.Path != expected {
						t.Errorf("unexpected fallback/request: %s", r.URL.Path)
					}
					w.WriteHeader(tc.status)
					_, _ = w.Write([]byte(tc.body))
				}))
				defer srv.Close()
				cfg := config.Config{Host: srv.URL, Username: "admin", Password: "check-secret"}
				if method == "api_key" {
					cfg.APIKey = key
				}
				path, tokenPath, before, cacheBefore := checkFiles(t, `{"token":"valid-but-irrelevant-cache"}`, cfg)
				var out, errOut bytes.Buffer
				err := Execute([]string{"config", "check", "--output", "json"}, &out, &errOut)
				if err == nil {
					t.Fatal("expected failed check")
				}
				var result map[string]interface{}
				if jsonErr := json.Unmarshal(out.Bytes(), &result); jsonErr != nil {
					t.Fatal(jsonErr)
				}
				if result["status"] != "failed" || result["error_type"] != tc.kind || result["auth_method"] != method {
					t.Fatalf("result=%v err=%v", result, err)
				}
				if calls != 1 {
					t.Fatalf("requests=%d", calls)
				}
				assertCheckFilesUnchanged(t, path, tokenPath, before, cacheBefore)
			})
		}
	}
}

func TestConfigCheckUsesEnvironmentWithoutCreatingFiles(t *testing.T) {
	setUserDirs(t, t.TempDir())
	key := "sl_agent_" + strings.Repeat("c", 64)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Auth-Token") != key {
			t.Error("environment key was not used")
		}
		_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
	}))
	defer srv.Close()
	t.Setenv("HYPERBDR_HOST", srv.URL)
	t.Setenv("HYPERBDR_API_KEY", key)
	var out, errOut bytes.Buffer
	if err := Execute([]string{"config", "check"}, &out, &errOut); err != nil {
		t.Fatal(err)
	}
	for _, fn := range []func() (string, error){config.ConfigPath, config.TokenPath} {
		path, err := fn()
		if err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("check created file: %s %v", path, err)
		}
	}
}

func TestConfigCheckLocalErrorsAndArguments(t *testing.T) {
	for _, tc := range []struct {
		name string
		cfg  config.Config
	}{
		{"missing host", config.Config{}},
		{"missing credentials", config.Config{Host: "https://example.invalid"}},
		{"missing password", config.Config{Host: "https://example.invalid", Username: "admin"}},
		{"malformed key", config.Config{Host: "https://example.invalid", APIKey: "malformed-private-key"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			path, tokenPath, before, cacheBefore := checkFiles(t, `{"token":"irrelevant-cache"}`, tc.cfg)
			var out, errOut bytes.Buffer
			err := Execute([]string{"config", "check", "--output", "json"}, &out, &errOut)
			if err == nil {
				t.Fatal("expected local validation failure")
			}
			var result map[string]interface{}
			if err := json.Unmarshal(out.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if result["error_type"] != "configuration" {
				t.Fatalf("result=%v", result)
			}
			if strings.Contains(out.String()+errOut.String()+err.Error(), "malformed-private-key") {
				t.Fatal("key leaked")
			}
			assertCheckFilesUnchanged(t, path, tokenPath, before, cacheBefore)
		})
	}
	setUserDirs(t, t.TempDir())
	for _, args := range [][]string{
		{"config", "check", "extra"},
		{"config", "check", "--api-key", "private-key"},
		{"config", "check", "--host", "https://example.invalid"},
		{"config", "check", "--show-secret"},
	} {
		var out, errOut bytes.Buffer
		if err := Execute(args, &out, &errOut); err == nil {
			t.Fatalf("accepted arguments: %v", args)
		}
	}
}

func TestConfigCheckTLSAndConnectionErrors(t *testing.T) {
	for _, insecure := range []bool{false, true} {
		t.Run(map[bool]string{false: "verify", true: "explicit insecure"}[insecure], func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			key := "sl_agent_" + strings.Repeat("d", 64)
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{"code":"00000000","data":{}}`)) }))
			defer srv.Close()
			path, tokenPath, before, cacheBefore := checkFiles(t, "", config.Config{Host: srv.URL, APIKey: key, Insecure: insecure})
			var out, errOut bytes.Buffer
			err := Execute([]string{"config", "check", "--output", "json"}, &out, &errOut)
			var result map[string]interface{}
			if jsonErr := json.Unmarshal(out.Bytes(), &result); jsonErr != nil {
				t.Fatal(jsonErr)
			}
			if insecure {
				if err != nil || result["status"] != "ok" {
					t.Fatalf("result=%v err=%v", result, err)
				}
			} else if err == nil || result["error_type"] != "connection" {
				t.Fatalf("result=%v err=%v", result, err)
			}
			assertCheckFilesUnchanged(t, path, tokenPath, before, cacheBefore)
		})
	}
	setUserDirs(t, t.TempDir())
	srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	srv.Close()
	t.Setenv("HYPERBDR_HOST", srv.URL)
	t.Setenv("HYPERBDR_API_KEY", "sl_agent_"+strings.Repeat("e", 64))
	var out, errOut bytes.Buffer
	err := Execute([]string{"config", "check", "--output", "json"}, &out, &errOut)
	if err == nil || !strings.Contains(out.String(), `"error_type": "connection"`) {
		t.Fatalf("result=%s err=%v", out.String(), err)
	}
}

func TestConfigCheckLocalizedTableAndOfflineHelp(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, lang := range []string{"en", "zh_cn", "ja"} {
		var out, errOut bytes.Buffer
		t.Setenv("HYPERBDR_API_KEY", "invalid-key-for-help")
		if err := Execute([]string{"config", "check", "--help", "--lang", lang}, &out, &errOut); err != nil {
			t.Fatal(err)
		}
		loc := i18n.New(lang)
		text := out.String()
		for _, want := range []string{loc.T("cmd.config.check.short"), "hyperbdrctl config check --output json", loc.T("help.section_usage_notes") + ":"} {
			if !strings.Contains(text, want) {
				t.Fatalf("%s help missing %q: %s", lang, want, text)
			}
		}
		if strings.Contains(text, "--api-key") || strings.Contains(text, "--host") || strings.Contains(text, "cmd.config.check") || strings.Contains(text, "invalid-key-for-help") {
			t.Fatalf("unexpected flags or missing translation: %s", text)
		}
		if len(strings.Split(loc.T("cmd.config.check.usage_notes"), "\n")) > 10 {
			t.Fatal("check help is too long")
		}
		t.Setenv("HYPERBDR_API_KEY", "")
		out.Reset()
		errOut.Reset()
		err := Execute([]string{"config", "check", "--lang", lang}, &out, &errOut)
		if err == nil {
			t.Fatal("expected missing host error")
		}
		for _, want := range []string{loc.T("config.check.header.auth_method"), loc.T("config.check.status.failed"), loc.T("config.check.error.host")} {
			if !strings.Contains(out.String(), want) {
				t.Fatalf("missing localized result %q: %s", want, out.String())
			}
		}
	}
}

func TestConfigCheckFailureDoesNotExposeCredentials(t *testing.T) {
	for _, method := range []string{"api_key", "password"} {
		t.Run(method, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			key := "sl_agent_" + strings.Repeat("f", 64)
			secret := "check-private-password"
			echo := secret
			if method == "api_key" {
				echo = key
			}
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]interface{}{"title": "Rejected credential: " + echo, "error": map[string]interface{}{"message": echo}})
			}))
			defer srv.Close()
			cfg := config.Config{Host: srv.URL, Username: "admin", Password: secret}
			if method == "api_key" {
				cfg.APIKey = key
			}
			path, tokenPath, before, cacheBefore := checkFiles(t, "", cfg)
			var out, errOut bytes.Buffer
			err := Execute([]string{"config", "check", "--debug", "--output", "json"}, &out, &errOut)
			if err == nil {
				t.Fatal("expected failure")
			}
			combined := out.String() + errOut.String() + err.Error()
			if strings.Contains(combined, echo) {
				t.Fatal("remote error leaked credentials")
			}
			assertCheckFilesUnchanged(t, path, tokenPath, before, cacheBefore)
		})
	}
}

func TestConfigCheckSuccessTableIsLocalized(t *testing.T) {
	setUserDirs(t, t.TempDir())
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{"code":"00000000","data":{}}`)) }))
	defer srv.Close()
	t.Setenv("HYPERBDR_HOST", srv.URL)
	t.Setenv("HYPERBDR_API_KEY", "sl_agent_"+strings.Repeat("a", 64))
	for _, lang := range []string{"en", "zh_cn", "ja"} {
		var out, errOut bytes.Buffer
		if err := Execute([]string{"config", "check", "--lang", lang}, &out, &errOut); err != nil {
			t.Fatal(err)
		}
		loc := i18n.New(lang)
		for _, want := range []string{loc.T("config.check.header.auth_method"), loc.T("table.result"), loc.T("config.check.method.api_key"), loc.T("config.check.status.ok")} {
			if !strings.Contains(out.String(), want) {
				t.Fatalf("%s table missing %q: %s", lang, want, out.String())
			}
		}
	}
}
