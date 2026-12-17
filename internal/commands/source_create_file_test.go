package commands

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestProductionSitePrivateFileCreate(t *testing.T) {
	file := filepath.Join(t.TempDir(), "site.json")
	data := `{"type":"vmware","synch_node_id":"proxy-1","auth_url":"https://esxi.invalid:443","auth_key":"synthetic-user","auth_cert":"synthetic-password"}`
	if err := os.WriteFile(file, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != http.MethodPost || r.URL.Path != "/api/v2/createConnection" {
			t.Errorf("unexpected route %s %s", r.Method, r.URL.Path)
		}
		var body map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			return
		}
		conn := body["connection"].(map[string]interface{})
		auth := conn["vsphere"].(map[string]interface{})
		if auth["auth_key"] != "synthetic-user" || auth["auth_cert"] != "synthetic-password" ||
			conn["synch_node_ids"].([]interface{})[0] != "proxy-1" {
			t.Error("private file fields did not reach the existing request builder")
		}
		_, _ = w.Write([]byte(`{"code":"00000000","data":{"uuid":"site-1"}}`))
	}))
	defer srv.Close()
	var out, errOut bytes.Buffer
	if err := Execute(withHost(t, srv.URL, "production-site", "create", "--file", file, "-o", "json"), &out, &errOut); err != nil {
		t.Fatal(err)
	}
	if calls != 1 || !strings.Contains(out.String(), "site-1") {
		t.Fatalf("calls=%d; expected exactly one creation response", calls)
	}
}

func TestProductionSitePrivateFileRejectsInvalidInputsBeforeRequests(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { calls++ }))
	defer srv.Close()
	for _, raw := range []string{
		`{"unexpected":"synthetic-canary"}`, `{"auth_key":123}`, `null`, `[]`,
		`{"auth_cert":"synthetic-canary"} trailing`, `{"type":"vmware"}`,
	} {
		file := filepath.Join(t.TempDir(), "site.json")
		if err := os.WriteFile(file, []byte(raw), 0600); err != nil {
			t.Fatal(err)
		}
		var out, errOut bytes.Buffer
		err := Execute(withHost(t, srv.URL, "production-site", "create", "--file", file), &out, &errOut)
		if err == nil || strings.Contains(err.Error()+out.String()+errOut.String(), "synthetic-canary") {
			t.Fatal("invalid input was accepted or leaked")
		}
	}
	if calls != 0 {
		t.Fatal("invalid private input made a network request")
	}
}

func TestProductionSitePrivateFileConflictAndHelp(t *testing.T) {
	var out, errOut bytes.Buffer
	err := Execute(withHost(t, "https://example.invalid", "production-site", "create",
		"--file", "not-read.json", "--auth-cert", "synthetic-canary"), &out, &errOut)
	if err == nil || !strings.Contains(err.Error(), "mutually exclusive") || strings.Contains(err.Error(), "synthetic-canary") {
		t.Fatal("expected credential-safe flag conflict")
	}
	out.Reset()
	errOut.Reset()
	if err := Execute([]string{"production-site", "create", "--help"}, &out, &errOut); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "--file") {
		t.Fatal("file transport is not discoverable")
	}
}

func TestProductionSitePrivateFilePermissions(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX private file modes")
	}
	file := filepath.Join(t.TempDir(), "site.json")
	if err := os.WriteFile(file, []byte(`{}`), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := sourceCreateSpecFromFile(file); err == nil {
		t.Fatal("accepted broad permissions")
	}
	if err := os.Chmod(file, 0600); err != nil {
		t.Fatal(err)
	}
	link := file + ".link"
	if err := os.Symlink(file, link); err != nil {
		t.Fatal(err)
	}
	if _, err := sourceCreateSpecFromFile(link); err == nil {
		t.Fatal("accepted a symlink")
	}
}
