package commands

import (
	"bytes"
	stdcontext "context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"hyperbdr-client/internal/config"
	"hyperbdr-client/internal/i18n"
)

func TestLoginPrintsURLAndWaits(t *testing.T) {
	t.Setenv("HYPERBDR_HOST", "")
	t.Setenv("HYPERBDR_API_KEY", "")
	wait, cancel := stdcontext.WithCancel(stdcontext.Background())
	defer cancel()
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"projectType":"migration"}`)
	}))
	defer server.Close()
	prompt := &loginPromptWriter{cancel: cancel}
	cmd := newLoginCommand(&context{
		out: io.Discard, errOut: prompt, loc: i18n.New("en"),
		cfg: config.Resolved{
			Config:     config.Config{Scene: "dr"},
			ConfigPath: filepath.Join(t.TempDir(), "config.json"),
		},
	})
	cmd.SetArgs([]string{"--host", server.URL, "--insecure"})
	cmd.SetIn(strings.NewReader(""))
	cmd.SilenceErrors, cmd.SilenceUsage = true, true
	if err := cmd.ExecuteContext(wait); !errors.Is(err, stdcontext.Canceled) {
		t.Fatalf("expected login to wait after printing the URL, got %v", err)
	}
	lines := strings.Split(prompt.String(), "\n")
	if len(lines) < 2 || !strings.Contains(prompt.String(), "Paste the authorization code") {
		t.Fatal("login did not print the link and paste instructions")
	}
	u, err := url.Parse(lines[1])
	if err != nil || u.Host != strings.TrimPrefix(server.URL, "https://") || u.Path != "/cli-login" ||
		u.Query().Get("code_challenge") == "" || u.Query().Get("scene") != "migration" {
		t.Fatal("invalid browser authorization URL")
	}
}

func TestLoginSavesSiteScene(t *testing.T) {
	t.Setenv("HYPERBDR_HOST", "")
	t.Setenv("HYPERBDR_API_KEY", "")
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/static/json/config.json":
			_, _ = io.WriteString(w, `{"projectType":"migration"}`)
		case "/api/v2/cliLogin/exchange":
			_, _ = io.WriteString(w, `{"code":"00000000","data":{"token":"sl_agent_`+strings.Repeat("a", 64)+`"}}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	configPath := filepath.Join(t.TempDir(), "config.json")
	cmd := newLoginCommand(&context{
		out: io.Discard, errOut: io.Discard, loc: i18n.New("en"),
		cfg: config.Resolved{Config: config.Config{Scene: "dr"}, ConfigPath: configPath},
	})
	cmd.SetArgs([]string{"--host", server.URL, "--insecure"})
	cmd.SetIn(strings.NewReader("test-code\n"))
	if err := cmd.Execute(); err != nil {
		t.Fatalf("login failed: %v", err)
	}
	stored, err := config.Load(configPath)
	if err != nil || stored.Scene != "migration" {
		t.Fatalf("expected the site scene to be saved, got %q: %v", stored.Scene, err)
	}
}

type loginPromptWriter struct {
	bytes.Buffer
	cancel stdcontext.CancelFunc
}

func (w *loginPromptWriter) Write(p []byte) (int, error) {
	n, err := w.Buffer.Write(p)
	w.cancel()
	return n, err
}
