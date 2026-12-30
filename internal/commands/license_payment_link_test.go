package commands

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"hyperbdr-client/internal/config"
)

const (
	testPaymentLink    = "https://checkout.example.test/session/private-id?checkout=private-query"
	testPaymentProfile = `{"code":"00000000","data":{"user":{"username":"signed-in","email":"signed-in@example.test"}}}`
)

func TestLicensePaymentLinkUsesSavedScene(t *testing.T) {
	for _, test := range []struct {
		name   string
		scene  string
		flags  []string
		period string
		renew  bool
		json   bool
	}{
		{name: "DR default renewal", scene: "dr", flags: []string{"--period", "month"}, period: "month"},
		{name: "DR opt-in renewal", scene: "dr", flags: []string{"--period", "year", "--auto-renew"}, period: "year", renew: true},
		{name: "migration", scene: "migration", json: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			var requests []string
			var body map[string]interface{}
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				request := r.Method + " " + r.URL.Path
				requests = append(requests, request)
				if r.Header.Get("X-SCENE") != test.scene || r.Header.Get("X-LANG") != "zh" || r.Header.Get("X-Auth-Token") != "sl_agent_"+strings.Repeat("a", 64) {
					t.Error("request did not reuse the configured scene, language, and credentials")
				}
				switch request {
				case "GET /api/v2/getUserDetail":
					_, _ = io.WriteString(w, testPaymentProfile)
				case "POST /api/v2/createCheckOutSession":
					if got := r.Header.Get("X-TIME-ZONE"); got != "Asia/Shanghai" {
						t.Errorf("X-TIME-ZONE = %q", got)
					}
					if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
						t.Errorf("decode payment request: %v", err)
					}
					_, _ = io.WriteString(w, `{"code":"00000000","data":{"url":"`+testPaymentLink+`"},"trace_id":"trace-1"}`)
				default:
					http.NotFound(w, r)
				}
			}))
			defer srv.Close()
			savePaymentLinkTestConfig(t, srv.URL, test.scene)
			args := append([]string{"license", "payment-link", "--quantity", "10", "--debug"}, test.flags...)
			if test.json {
				args = append(args, "--output", "json")
			}
			var out, errOut bytes.Buffer
			if err := Execute(args, &out, &errOut); err != nil {
				t.Fatal(err)
			}
			wantRequests := []string{"GET /api/v2/getUserDetail", "POST /api/v2/createCheckOutSession"}
			if !reflect.DeepEqual(requests, wantRequests) {
				t.Fatalf("requests = %v, want %v", requests, wantRequests)
			}
			wantBody := map[string]interface{}{
				"platform": "stripe", "domain": "127.0.0.1", "username": "signed-in", "customer_email": "signed-in@example.test",
				"scene": test.scene, "quantity": float64(10),
			}
			if test.scene == "dr" {
				wantBody["period"], wantBody["auto_renew"] = test.period, test.renew
			}
			if !reflect.DeepEqual(body, wantBody) {
				t.Fatalf("request body = %#v, want %#v", body, wantBody)
			}
			if !strings.Contains(out.String(), testPaymentLink) || strings.Contains(errOut.String(), "private-") || strings.Contains(errOut.String(), "signed-in@example.test") {
				t.Fatalf("unexpected stdout or debug output: %q / %q", out.String(), errOut.String())
			}
			if test.json {
				var raw struct {
					Data    map[string]string `json:"data"`
					TraceID string            `json:"trace_id"`
				}
				if err := json.Unmarshal(out.Bytes(), &raw); err != nil || raw.TraceID != "trace-1" || raw.Data["url"] != testPaymentLink {
					t.Fatalf("raw JSON output = %q, err = %v", out.String(), err)
				}
			} else if !strings.Contains(out.String(), "支付链接") {
				t.Fatalf("Chinese table output = %q", out.String())
			}
		})
	}
}

func TestLicensePaymentLinkRejectsInvalidOptionsBeforeRequest(t *testing.T) {
	for _, test := range []struct {
		name  string
		scene string
		flags []string
		want  string
	}{
		{"quantity missing", "dr", []string{"--period", "month"}, "必须为 1–999"},
		{"quantity out of range", "dr", []string{"--quantity", "1000", "--period", "month"}, "必须为 1–999"},
		{"DR period missing", "dr", []string{"--quantity", "10"}, "容灾场景必须指定"},
		{"DR period invalid", "dr", []string{"--quantity", "10", "--period", "week"}, "容灾场景必须指定"},
		{"migration renewal false", "migration", []string{"--quantity", "10", "--auto-renew=false"}, "迁移场景不接受"},
		{"migration empty period", "migration", []string{"--quantity", "10", "--period="}, "迁移场景不接受"},
		{"unsupported scene", "failback", []string{"--quantity", "10"}, "仅容灾和迁移"},
		{"removed confirmation flag", "migration", []string{"--quantity", "10", "--yes"}, "unknown flag: --yes"},
	} {
		t.Run(test.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
				http.NotFound(w, r)
			}))
			defer srv.Close()
			savePaymentLinkTestConfig(t, srv.URL, test.scene)
			args := append([]string{"license", "payment-link"}, test.flags...)
			if err := Execute(args, io.Discard, io.Discard); err == nil || !strings.Contains(err.Error(), test.want) {
				t.Fatalf("err = %v, want %q", err, test.want)
			}
		})
	}
}

func TestLicensePaymentLinkDoesNotResubmitOrExposeInvalidLink(t *testing.T) {
	for _, test := range []struct {
		name    string
		profile string
		status  int
		body    string
		posts   int
	}{
		{"no signed-in username", `{"code":"00000000","data":{"user":{}}}`, 0, "", 0},
		{"missing URL", testPaymentProfile, 200, `{"code":"00000000","data":{}}`, 1},
		{"insecure URL", testPaymentProfile, 200, `{"code":"00000000","data":{"url":"http://checkout.example.test/private-id"}}`, 1},
		{"redirect", testPaymentProfile, http.StatusTemporaryRedirect, "", 1},
		{"server error echoing URL", testPaymentProfile, http.StatusBadGateway, `{"title":"` + testPaymentLink + `"}`, 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			var posts int
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/api/v2/getUserDetail":
					_, _ = io.WriteString(w, test.profile)
				case "/api/v2/createCheckOutSession":
					posts++
					if test.posts == 0 {
						t.Error("submission without a verified username")
						http.NotFound(w, r)
						return
					}
					w.Header().Set("Location", "/redirected")
					w.WriteHeader(test.status)
					_, _ = io.WriteString(w, test.body)
				default:
					t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
					http.NotFound(w, r)
				}
			}))
			defer srv.Close()
			savePaymentLinkTestConfig(t, srv.URL, "migration")
			var out, errOut bytes.Buffer
			err := Execute([]string{"license", "payment-link", "--quantity", "10", "--output", "json", "--debug"}, &out, &errOut)
			if err == nil || posts != test.posts || out.Len() != 0 || strings.Contains(err.Error()+errOut.String(), "private-id") {
				t.Fatalf("err = %v, posts = %d, stdout = %q, stderr = %q", err, posts, out.String(), errOut.String())
			}
		})
	}
}

func TestLicensePaymentLinkHelp(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, test := range []struct{ lang, flags, notes string }{
		{"en", "Flags:", "Usage Notes:"}, {"zh_cn", "参数:", "使用说明:"}, {"ja", "フラグ:", "使用上の注意:"},
	} {
		var out bytes.Buffer
		if err := Execute([]string{"license", "payment-link", "--help", "--lang", test.lang}, &out, io.Discard); err != nil {
			t.Fatal(err)
		}
		help := out.String()
		for _, want := range []string{test.flags, test.notes, "hyperbdrctl license payment-link --quantity 10", "--period", "--auto-renew"} {
			if !strings.Contains(help, want) {
				t.Errorf("%s help missing %q: %s", test.lang, want, help)
			}
		}
		for _, unwanted := range []string{"--scene", "--yes"} {
			if strings.Contains(help, unwanted) {
				t.Errorf("%s help unexpectedly shows %s", test.lang, unwanted)
			}
		}
	}
}

func savePaymentLinkTestConfig(t *testing.T, host, scene string) {
	t.Helper()
	setUserDirs(t, t.TempDir())
	for _, key := range []string{"HOST", "SCENE", "API_KEY", "USERNAME", "LANG", "OUTPUT", "TIMEZONE"} {
		t.Setenv("HYPERBDR_"+key, "")
	}
	path, err := config.ConfigPath()
	if err != nil {
		t.Fatal(err)
	}
	if err := config.Save(path, config.Config{
		Host: host, Scene: scene, APIKey: "sl_agent_" + strings.Repeat("a", 64),
		Username: "not-the-authenticated-user", Lang: "zh_cn", Output: "table", Timezone: "Asia/Shanghai",
	}); err != nil {
		t.Fatal(err)
	}
}
