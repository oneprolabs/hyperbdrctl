package client

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"hyperbdr-client/internal/config"
	"hyperbdr-client/internal/i18n"
)

// CredentialCheckError classifies failures without exposing remote response data.
type CredentialCheckError struct {
	Kind string
	Err  error
}

func (e CredentialCheckError) Error() string { return e.Err.Error() }
func (e CredentialCheckError) Unwrap() error { return e.Err }

// CheckCredentials checks current credentials without reading or writing login
// caches. Password authentication issues a temporary token but never saves it.
func CheckCredentials(cfg config.Resolved, debugOut io.Writer) error {
	loc := i18n.New(cfg.Lang)
	if cfg.Host == "" {
		return CredentialCheckError{Kind: "configuration", Err: fmt.Errorf("%s", loc.T("config.check.error.host"))}
	}
	if cfg.APIKey == "" && (cfg.Username == "" || cfg.Password == "") {
		return CredentialCheckError{Kind: "configuration", Err: fmt.Errorf("%s", loc.T("config.check.error.credentials"))}
	}
	c, err := newWithDebug(cfg, debugOut, false)
	if err != nil {
		return CredentialCheckError{Kind: "configuration", Err: err}
	}
	if cfg.APIKey != "" {
		// Do not use Request: checks must never auto-login or retry credentials.
		_, err = c.do("GET", "/api/v2/getSupportedNotificationMethods", nil, nil, true)
	} else {
		_, err = c.login(false)
	}
	if err == nil {
		return nil
	}
	kind := "service"
	var httpErr HTTPError
	var apiErr APIError
	var connectionErr *url.Error
	switch {
	case errors.As(err, &httpErr):
		switch httpErr.StatusCode {
		case http.StatusUnauthorized:
			kind = "authentication"
		case http.StatusForbidden:
			kind = "permission"
		}
	case errors.As(err, &apiErr):
		switch strings.TrimLeft(apiErr.Code, "0") {
		case "8008", "8009", "999", "1102", "1199":
			kind = "authentication"
		case "8005", "1124":
			kind = "permission"
		}
	case errors.As(err, &connectionErr):
		kind = "connection"
	}
	return CredentialCheckError{Kind: kind, Err: err}
}
