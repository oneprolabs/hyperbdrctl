package client

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"hyperbdr-client/internal/config"
	"hyperbdr-client/internal/i18n"
)

var loginCodePattern = regexp.MustCompile(`^[A-Za-z0-9_.-]+$`)

type BrowserLoginResult struct {
	APIKey string
	Scene  string
}

// BrowserLogin prints an authorization URL through showURL and waits for either the
// loopback callback or a code pasted into input. It never sends cached credentials.
func BrowserLogin(ctx context.Context, cfg config.Resolved, input io.Reader, showURL func(string) error) (BrowserLoginResult, error) {
	loc := i18n.New(cfg.Lang)
	base, err := url.Parse(cfg.Host)
	if err != nil || base.Scheme != "https" || base.Hostname() == "" || base.User != nil {
		return BrowserLoginResult{}, fmt.Errorf("%s", loc.T("error.login.https"))
	}
	cfg.APIKey = ""
	c, err := newWithDebug(cfg, io.Discard, false)
	if err != nil {
		return BrowserLoginResult{}, err
	}
	// Discover the scene on the same site, and never redirect the code exchange.
	c.httpClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	scene, err := c.browserLoginScene(ctx, base)
	if err != nil {
		return BrowserLoginResult{}, fmt.Errorf("%s: %w", loc.T("error.login.scene"), err)
	}
	c.cfg.Scene = scene

	verifier, err := randomLoginValue()
	if err != nil {
		return BrowserLoginResult{}, err
	}
	state, err := randomLoginValue()
	if err != nil {
		return BrowserLoginResult{}, err
	}
	digest := sha256.Sum256([]byte(verifier))
	codes := make(chan string, 1)
	query := url.Values{
		"state":          {state},
		"code_challenge": {base64.RawURLEncoding.EncodeToString(digest[:])},
		"scene":          {scene},
	}
	var server *http.Server
	// Pasting the code still works if the environment does not allow a listener.
	if listener, err := net.Listen("tcp4", "127.0.0.1:0"); err == nil {
		defer listener.Close()
		query.Set("port", strconv.Itoa(listener.Addr().(*net.TCPAddr).Port))
		server = loginCallbackServer(listener.Addr().String(), state, loc.T("login.callback"), codes)
		defer server.Close()
		go func() { _ = server.Serve(listener) }()
	}

	authURL, err := c.url("/cli-login", query)
	if err != nil {
		return BrowserLoginResult{}, err
	}
	if err := showURL(authURL); err != nil {
		return BrowserLoginResult{}, err
	}
	wait, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	if input != nil {
		go readLoginCode(wait, input, codes)
	}
	var code string
	select {
	case code = <-codes:
	case <-wait.Done():
		return BrowserLoginResult{}, fmt.Errorf("%s: %w", loc.T("error.login.wait"), wait.Err())
	}

	if server != nil {
		_ = server.Close()
	}

	resp, err := c.do(http.MethodPost, "/api/v2/cliLogin/exchange", nil, map[string]string{
		"code": code, "code_verifier": verifier,
	}, false)
	if err != nil {
		if status, ok := err.(HTTPError); ok {
			return BrowserLoginResult{}, fmt.Errorf("%s (HTTP %d)", loc.T("error.login.exchange"), status.StatusCode)
		}
		return BrowserLoginResult{}, fmt.Errorf("%s", loc.T("error.login.exchange"))
	}
	data, _ := resp.Data.(map[string]interface{})
	token, _ := data["token"].(string)
	if !apiKeyPattern.MatchString(token) {
		return BrowserLoginResult{}, fmt.Errorf("%s", loc.T("error.login.exchange"))
	}
	return BrowserLoginResult{APIKey: token, Scene: scene}, nil
}

func (c *Client) browserLoginScene(ctx context.Context, base *url.URL) (string, error) {
	// The web frontend loads this config from the site root, without authentication.
	address := base.ResolveReference(&url.URL{Path: "/static/json/config.json"})
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address.String(), nil)
	if err != nil {
		return "", err
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	raw, err := readResponseBody(resp.Body)
	if err != nil {
		return "", err
	}
	var site *struct {
		ProjectType string `json:"projectType"`
	}
	if err := json.Unmarshal(raw, &site); err != nil || site == nil {
		return "", fmt.Errorf("invalid site config JSON")
	}
	switch site.ProjectType {
	case "":
		return config.DefaultScene, nil
	case "dr", "migration":
		return site.ProjectType, nil
	default:
		return "", fmt.Errorf("invalid projectType in site config")
	}
}

func loginCallbackServer(address, state, message string, codes chan<- string) *http.Server {
	return &http.Server{
		ReadHeaderTimeout: 5 * time.Second,
		WriteTimeout:      5 * time.Second,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			query := r.URL.Query()
			code := query.Get("code")
			if r.Host != address || r.URL.Path != "/callback" || r.Method != http.MethodGet ||
				subtle.ConstantTimeCompare([]byte(query.Get("state")), []byte(state)) != 1 ||
				!validLoginCode(code) {
				http.Error(w, http.StatusText(http.StatusBadRequest), http.StatusBadRequest)
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("Referrer-Policy", "no-referrer")
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.Header().Set("Content-Length", strconv.Itoa(len(message)))
			_, _ = io.WriteString(w, message)
			w.(http.Flusher).Flush()
			select {
			case codes <- code:
			default:
			}
		}),
	}
}

func readLoginCode(ctx context.Context, input io.Reader, codes chan<- string) {
	scanner := bufio.NewScanner(input)
	for ctx.Err() == nil && scanner.Scan() {
		code := strings.TrimSpace(scanner.Text())
		if !validLoginCode(code) {
			continue
		}
		select {
		case codes <- code:
		case <-ctx.Done():
		}
		return
	}
}

func validLoginCode(code string) bool {
	return len(code) <= 2048 && loginCodePattern.MatchString(code)
}

func randomLoginValue() (string, error) {
	var value [32]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(value[:]), nil
}
