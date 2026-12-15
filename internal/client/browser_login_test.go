package client

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"hyperbdr-client/internal/config"
)

func TestBrowserLoginExchangesCodeWithPKCE(t *testing.T) {
	t.Run("callback", func(t *testing.T) {
		assertBrowserLoginExchange(t, strings.NewReader(""), true, `{"projectType":"migration"}`, "migration")
	})
	t.Run("pasted code", func(t *testing.T) {
		assertBrowserLoginExchange(t, strings.NewReader("\nnot a URL-safe code\n  test-code \r\n"), false, `{}`, "dr")
	})
}

func assertBrowserLoginExchange(t *testing.T, input io.Reader, callback bool, siteConfig, scene string) {
	t.Helper()
	key := "sl_agent_" + strings.Repeat("a", 64)
	challenge := make(chan string, 1)
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/static/json/config.json" {
			if r.Method != http.MethodGet || r.Header.Get("X-Auth-Token") != "" || r.Header.Get("X-Scene") != "" {
				t.Error("config discovery must not send credentials or a guessed scene")
			}
			_, _ = io.WriteString(w, siteConfig)
			return
		}
		if r.Method != http.MethodPost || r.URL.Path != "/api/v2/cliLogin/exchange" ||
			r.Header.Get("X-Auth-Token") != "" || r.Header.Get("X-Scene") != scene {
			t.Error("invalid token exchange request")
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		digest := sha256.Sum256([]byte(body["code_verifier"]))
		if body["code"] != "test-code" || base64.RawURLEncoding.EncodeToString(digest[:]) != <-challenge {
			t.Error("exchange code or PKCE verifier does not match")
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"code": "00000000", "data": map[string]string{"token": key},
		})
	}))
	defer server.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	got, err := BrowserLogin(ctx, config.Resolved{Config: config.Config{
		Host: server.URL, Insecure: true, Scene: "dr", APIKey: "ignored",
	}}, input, func(address string) error {
		browserURL, err := url.Parse(address)
		if err != nil {
			return err
		}
		query := browserURL.Query()
		if browserURL.Path != "/cli-login" || len(query.Get("state")) != 43 ||
			len(query.Get("code_challenge")) != 43 || query.Get("scene") != scene {
			t.Fatal("invalid authorization URL")
		}
		challenge <- query.Get("code_challenge")
		if !callback {
			return nil
		}
		callbackURL := "http://127.0.0.1:" + query.Get("port") + "/callback?code=test-code&state="
		for _, attempt := range []struct {
			state  string
			status int
		}{{"wrong", 400}, {query.Get("state"), 200}} {
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, callbackURL+attempt.state, nil)
			if err != nil {
				return err
			}
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				return err
			}
			resp.Body.Close()
			if resp.StatusCode != attempt.status {
				return fmt.Errorf("callback returned %d, want %d", resp.StatusCode, attempt.status)
			}
		}
		return nil
	})
	if err != nil || got.APIKey != key || got.Scene != scene {
		t.Fatalf("expected an API key and scene %q; got scene %q, error: %v", scene, got.Scene, err)
	}
}

func TestBrowserLoginDoesNotGuessSceneOnConfigErrors(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
	}{
		{"not found", http.StatusNotFound, ""},
		{"not JSON", http.StatusOK, "<html>Not a site config</html>"},
		{"unsupported project", http.StatusOK, `{"projectType":"unknown"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer server.Close()
			_, err := BrowserLogin(context.Background(), config.Resolved{Config: config.Config{
				Host: server.URL, Insecure: true,
			}}, nil, func(string) error {
				t.Fatal("invalid site config was accepted")
				return nil
			})
			if err == nil {
				t.Fatal("expected site config error")
			}
		})
	}
}

func TestBrowserLoginRefusesHTTP(t *testing.T) {
	_, err := BrowserLogin(context.Background(), config.Resolved{Config: config.Config{
		Host: "http://example.test", Scene: "dr",
	}}, nil, func(string) error {
		t.Fatal("insecure login displayed an authorization URL")
		return nil
	})
	if err == nil {
		t.Fatal("expected insecure login to fail")
	}
}
