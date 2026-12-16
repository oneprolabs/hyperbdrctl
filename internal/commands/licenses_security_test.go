package commands

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestLicenseActivateReadsPrivateFile(t *testing.T) {
	file := filepath.Join(t.TempDir(), "activation")
	if err := os.WriteFile(file, []byte("synthetic-activation\n"), 0600); err != nil {
		t.Fatal(err)
	}
	var submitted bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "GET" {
			fmtResponse := map[string]interface{}{"code": "00000000", "data": map[string]string{"kkty": "registration"}}
			json.NewEncoder(w).Encode(fmtResponse)
			return
		}
		var body map[string]string
		json.NewDecoder(r.Body).Decode(&body)
		if body["ddty"] != "synthetic-activation" {
			t.Error("activation input not read")
		}
		submitted = true
		json.NewEncoder(w).Encode(map[string]interface{}{"code": "00000000", "data": map[string]string{}})
	}))
	defer srv.Close()
	var out, errOut bytes.Buffer
	err := Execute(withHost(t, srv.URL, "license", "activate", "--ddty-file", file), &out, &errOut)
	if err != nil || !submitted {
		t.Fatalf("activation file contract failed: %v", err)
	}
	if bytes.Contains(out.Bytes(), []byte("synthetic-activation")) {
		t.Fatal("activation value echoed")
	}
}

func TestActivationInputRejectsMultilineAndOversize(t *testing.T) {
	for _, input := range []string{"", "one\ntwo", string(make([]byte, 65537))} {
		file := filepath.Join(t.TempDir(), "activation")
		os.WriteFile(file, []byte(input), 0600)
		if _, err := readActivationCode(file); err == nil {
			t.Fatal("invalid activation input accepted")
		}
	}
}
