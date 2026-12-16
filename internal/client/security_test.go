package client

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"hyperbdr-client/internal/config"
)

func TestAPIRedirectsNeverForwardCredentialsOrBodies(t *testing.T) {
	for _, status := range []int{301, 302, 303, 307, 308} {
		for _, raw := range []bool{false, true} {
			t.Run(fmt.Sprintf("%d/raw=%v", status, raw), func(t *testing.T) {
				var received atomic.Int32
				target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					received.Add(1)
				}))
				defer target.Close()
				source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					http.Redirect(w, r, target.URL+"/capture", status)
				}))
				defer source.Close()
				c, err := New(config.Resolved{
					Config:    config.Config{Host: source.URL},
					CachePath: filepath.Join(t.TempDir(), "token.json"),
				})
				if err != nil {
					t.Fatal(err)
				}
				c.token = "synthetic-session-token"
				if raw {
					_, err = c.doRawWithHeaders("POST", "/api/test", nil, map[string]string{"password": "synthetic"}, true, nil)
				} else {
					_, err = c.Post("/api/test", map[string]string{"password": "synthetic"})
				}
				if err == nil || received.Load() != 0 {
					t.Fatal("redirect was not rejected before forwarding")
				}
			})
		}
	}
}

func TestDebugRedactsProviderAliasesURLsAndErrors(t *testing.T) {
	input := []byte(`{"Access_Key_Secret":"cloud-value","target:SK":"alias-value","ddty":"license-value","items":[{"auth_cert":"cert-value"}],"install_url":"https://user:pass@example.test/setup?X-Amz-Signature=signed-value","name":"safe"}`)
	got := sanitizeDebugBody(input)
	for _, secret := range []string{"cloud-value", "alias-value", "license-value", "cert-value", "user:pass", "signed-value"} {
		if strings.Contains(got, secret) {
			t.Fatalf("debug body leaks %s", secret)
		}
	}
	if !strings.Contains(got, `"name":"safe"`) {
		t.Fatal("non-sensitive field was lost")
	}
	if strings.Contains(sanitizeDebugBody([]byte("raw-secret")), "raw-secret") {
		t.Fatal("invalid JSON was logged")
	}
	var log bytes.Buffer
	c := &Client{cfg: config.Resolved{Config: config.Config{Debug: true}}, debugOut: &log}
	c.debug("POST", "https://u:p@example.test/api?q=query-secret", got, 500, time.Second,
		"trace-id", fmt.Errorf("server echoed raw-secret"))
	for _, secret := range []string{"u:p", "query-secret", "raw-secret"} {
		if strings.Contains(log.String(), secret) {
			t.Fatal("debug metadata leaks a secret")
		}
	}
}

func TestUnauthorizedMutationIsNotReplayed(t *testing.T) {
	var requests atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer srv.Close()
	c, err := New(config.Resolved{Config: config.Config{Host: srv.URL, Username: "u", Password: "p"},
		CachePath: filepath.Join(t.TempDir(), "token.json")})
	if err != nil {
		t.Fatal(err)
	}
	c.token = "expired"
	if _, err := c.Post("/api/write", nil); err == nil || requests.Load() != 1 {
		t.Fatal("mutating request was retried")
	}
}

func TestResponseBodyLimit(t *testing.T) {
	if _, err := readResponseBody(strings.NewReader(strings.Repeat("x", 32*1024*1024+1))); err == nil {
		t.Fatal("oversized API response accepted")
	}
}
