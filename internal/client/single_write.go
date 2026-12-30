package client

import (
	"errors"
	"fmt"
	"io"
	"net/http"

	"hyperbdr-client/internal/config"
)

func (c *Client) PostOnce(path string, body interface{}, headers http.Header) (APIResponse, error) {
	if err := c.ensureAuthenticated(); err != nil {
		return APIResponse{}, err
	}
	requestClient := *c
	httpClient := *c.httpClient
	httpClient.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	requestClient.httpClient = &httpClient
	return requestClient.doWithHeaders(http.MethodPost, path, nil, body, true, headers)
}

// PostOnceWithFreshSession uses a temporary session when password credentials
// are configured. API keys and token-only configurations keep their auth mode.
func PostOnceWithFreshSession(cfg config.Resolved, debugOut io.Writer, path string, body interface{}) (APIResponse, error) {
	passwordAuth := cfg.APIKey == "" && cfg.Username != "" && cfg.Password != ""
	c, err := newWithDebug(cfg, debugOut, !passwordAuth)
	if err != nil {
		return APIResponse{}, err
	}
	defer c.httpClient.CloseIdleConnections()
	if passwordAuth {
		if _, err := c.login(false); err != nil {
			return APIResponse{}, fmt.Errorf("authentication before submission: %w", err)
		}
	}

	// Do not follow redirects: 307/308 could resend the business POST.
	c.httpClient.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	resp, err := c.do(http.MethodPost, path, nil, body, true)
	var apiErr APIError
	if !passwordAuth || !(isUnauthorized(err) || (errors.As(err, &apiErr) && apiErr.Code == "00000999")) {
		return resp, err
	}

	// Reauthenticate once, but keep the original write result and never replay it.
	if _, loginErr := c.login(false); loginErr != nil {
		return resp, fmt.Errorf("%w\nReauthentication failed; the request was not resubmitted.", err)
	}
	return resp, fmt.Errorf("%w\nReauthentication succeeded; the request was not resubmitted.", err)
}
