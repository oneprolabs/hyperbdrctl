package client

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
)

func TestAPIKeyBypassesLoginCache(t *testing.T) {
	key := "sl_agent_" + strings.Repeat("a", 64)
	for _, cache := range []string{"", "not json", `{"token":"old-login-token"}`} {
		for _, raw := range []bool{false, true} {
			t.Run(cache+map[bool]string{false: "/json", true: "/raw"}[raw], func(t *testing.T) {
				path := filepath.Join(t.TempDir(), "token.json")
				if cache != "" {
					if err := os.WriteFile(path, []byte(cache), 0600); err != nil {
						t.Fatal(err)
					}
				}
				calls := 0
				srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					calls++
					if r.Method != "GET" || r.URL.Path != "/api/v2/test" || r.Header.Get("X-Auth-Token") != key || r.Header.Get("X-SCENE") != "dr" || r.Header.Get("X-LANG") != "zh" {
						t.Errorf("unexpected request: %s %s headers=%v", r.Method, r.URL.Path, r.Header)
					}
					_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
				}))
				defer srv.Close()
				c, err := New(config.Resolved{Config: config.Config{Host: srv.URL, APIKey: key, Username: "admin", Password: "secret", Scene: "dr", Lang: "zh_cn"}, CachePath: path})
				if err != nil {
					t.Fatal(err)
				}
				if raw {
					_, err = c.GetRaw("/api/v2/test", nil)
				} else {
					_, err = c.Get("/api/v2/test", nil)
				}
				if err != nil {
					t.Fatal(err)
				}
				if calls != 1 {
					t.Fatalf("calls=%d", calls)
				}
				data, err := os.ReadFile(path)
				if cache == "" {
					if !os.IsNotExist(err) {
						t.Fatalf("cache created: %s %v", data, err)
					}
				} else if err != nil || string(data) != cache {
					t.Fatalf("cache changed: %s %v", data, err)
				}
			})
		}
	}
}

func TestAPIKeyFailuresNeverLoginAndRedactSecrets(t *testing.T) {
	key := "sl_agent_" + strings.Repeat("b", 64)
	for _, status := range []int{401, 403, 503, 200} {
		for _, raw := range []bool{false, true} {
			t.Run(http.StatusText(status)+map[bool]string{false: "/json", true: "/raw"}[raw], func(t *testing.T) {
				calls := 0
				srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					calls++
					if r.URL.Path != "/api/v2/test" {
						t.Errorf("unexpected login: %s", r.URL.Path)
					}
					w.WriteHeader(status)
					_ = json.NewEncoder(w).Encode(map[string]interface{}{"code": "00008008", "title": "Credential rejected: " + key, "error": map[string]interface{}{"message": "Rejected " + key}})
				}))
				defer srv.Close()
				var logs bytes.Buffer
				path := filepath.Join(t.TempDir(), "token.json")
				c, err := NewWithDebug(config.Resolved{Config: config.Config{Host: srv.URL, APIKey: key, Username: "admin", Password: "password", Lang: "en", Debug: true}, CachePath: path}, &logs)
				if err != nil {
					t.Fatal(err)
				}
				if raw {
					_, err = c.GetRaw("/api/v2/test", nil)
				} else {
					_, err = c.Get("/api/v2/test", nil)
				}
				// Raw responses intentionally preserve successful HTTP bodies.
				if !(raw && status == 200) && err == nil {
					t.Fatal("expected request failure")
				}
				if err != nil && strings.Contains(err.Error(), key) {
					t.Fatalf("key leaked in error: %v", err)
				}
				if strings.Contains(logs.String(), key) {
					t.Fatalf("key leaked in debug: %s", logs.String())
				}
				if calls != 1 {
					t.Fatalf("calls=%d", calls)
				}
				if _, err := os.Stat(path); !os.IsNotExist(err) {
					t.Fatalf("cache created: %v", err)
				}
			})
		}
	}
}

func TestAPIKeyValidationAndLoginGuard(t *testing.T) {
	key := "sl_agent_" + strings.Repeat("c", 64)
	path := filepath.Join(t.TempDir(), "token.json")
	if err := os.WriteFile(path, []byte("broken cache"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"sl_agent_short", "sl_agent_" + strings.Repeat("A", 64), key + "\n"} {
		_, err := New(config.Resolved{Config: config.Config{APIKey: bad, Lang: "zh_cn"}, CachePath: path})
		if err == nil || strings.Contains(err.Error(), bad) || !strings.Contains(err.Error(), "API Key 格式无效") {
			t.Fatalf("error=%v", err)
		}
	}
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != "GET" || r.URL.Path != "/api/v2/getSupportedNotificationMethods" || r.Header.Get("X-Auth-Token") != key {
			t.Errorf("unexpected validation request: %s %s", r.Method, r.URL.Path)
		}
		_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
	}))
	defer srv.Close()
	c, err := New(config.Resolved{Config: config.Config{Host: srv.URL, APIKey: key}, CachePath: path})
	if err != nil {
		t.Fatal(err)
	}
	if err := c.ValidateCredentials(); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Login(); err == nil {
		t.Fatal("password login must be blocked")
	}
	if calls != 1 {
		t.Fatalf("calls=%d", calls)
	}
}

func TestAPIKeyDebugFieldsAreRedacted(t *testing.T) {
	got := sanitizeDebugBody([]byte(`{"api_key":"secret-api","API-KEY":"secret-case","X-Auth-Token":"secret-header","Authorization":"secret-bearer","nested":{"token":"secret-token"}}`))
	if strings.Contains(got, "secret-") {
		t.Fatalf("secret leaked: %s", got)
	}
}

func TestAPIKeyRedirectsStayOnTheSameOrigin(t *testing.T) {
	key := "sl_agent_" + strings.Repeat("d", 64)
	leakedRequests := 0
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		leakedRequests++
		t.Error("API key request followed a cross-origin redirect")
	}))
	defer other.Close()
	sameOriginRequests := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Auth-Token") != key {
			t.Error("missing API key")
		}
		switch r.URL.Path {
		case "/api/v2/cross":
			http.Redirect(w, r, other.URL+"/other", http.StatusFound)
		case "/api/v2/same":
			http.Redirect(w, r, "/api/v2/destination", http.StatusFound)
		case "/api/v2/destination":
			sameOriginRequests++
			_, _ = w.Write([]byte(`{"code":"00000000","data":{}}`))
		case "/api/v2/loop":
			http.Redirect(w, r, "/api/v2/loop", http.StatusFound)
		default:
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
	}))
	defer srv.Close()
	c, err := New(config.Resolved{Config: config.Config{Host: srv.URL, APIKey: key}})
	if err != nil {
		t.Fatal(err)
	}
	for _, raw := range []bool{false, true} {
		if raw {
			_, err = c.GetRaw("/api/v2/cross", nil)
		} else {
			_, err = c.Get("/api/v2/cross", nil)
		}
		if httpErr, ok := err.(HTTPError); !ok || httpErr.StatusCode != http.StatusFound {
			t.Fatalf("cross-origin redirect error=%v", err)
		}
		if raw {
			_, err = c.GetRaw("/api/v2/same", nil)
		} else {
			_, err = c.Get("/api/v2/same", nil)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if leakedRequests != 0 || sameOriginRequests != 2 {
		t.Fatalf("cross=%d same=%d", leakedRequests, sameOriginRequests)
	}
	if _, err := c.Get("/api/v2/loop", nil); err == nil {
		t.Fatal("unbounded redirect chain")
	}
}
