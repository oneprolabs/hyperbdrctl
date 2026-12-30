package license

import (
	"errors"
	"net/url"
	"strings"
	"unicode"

	"hyperbdr-client/internal/client"
)

var (
	ErrPaymentIdentity = errors.New("payment identity is missing")
	ErrPaymentURL      = errors.New("payment URL is missing or invalid")
)

type PaymentLinkSpec struct {
	Domain    string
	Scene     string
	Quantity  int
	Period    string
	AutoRenew bool
}

func (s Service) PaymentLink(spec PaymentLinkSpec) (client.APIResponse, string, error) {
	profile, err := s.api.Get("/api/v2/getUserDetail", nil)
	if err != nil {
		return client.APIResponse{}, "", err
	}
	data, _ := profile.Data.(map[string]interface{})
	user, _ := data["user"].(map[string]interface{})
	username, _ := user["username"].(string)
	if strings.TrimSpace(username) == "" {
		return client.APIResponse{}, "", ErrPaymentIdentity
	}

	body := map[string]interface{}{
		"platform": "stripe",
		"domain":   spec.Domain,
		"username": username,
		"scene":    spec.Scene,
		"quantity": spec.Quantity,
	}
	if email, ok := user["email"].(string); ok && email != "" {
		body["customer_email"] = email
	}
	if spec.Scene == "dr" {
		body["period"] = spec.Period
		body["auto_renew"] = spec.AutoRenew
	}
	resp, err := s.api.Post("/api/v2/createCheckOutSession", body)
	if err != nil {
		return client.APIResponse{}, "", err
	}
	data, _ = resp.Data.(map[string]interface{})
	link, _ := data["url"].(string)
	parsed, err := url.Parse(link)
	if err != nil || parsed.Scheme != "https" || parsed.Hostname() == "" || parsed.User != nil ||
		strings.IndexFunc(link, func(char rune) bool { return unicode.IsControl(char) || unicode.IsSpace(char) }) >= 0 {
		return client.APIResponse{}, "", ErrPaymentURL
	}
	return resp, link, nil
}
