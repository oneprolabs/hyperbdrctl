package commands

import (
	"bytes"
	"errors"
	"net/url"
	"strings"
	"testing"

	"hyperbdr-client/internal/client"
)

type gatewayTimingFake struct {
	gets, posts int
	err         error
}

func (f *gatewayTimingFake) Get(string, url.Values) (client.APIResponse, error) {
	f.gets++
	return client.APIResponse{Code: "sentinel"}, f.err
}

func (f *gatewayTimingFake) Post(string, interface{}) (client.APIResponse, error) {
	f.posts++
	return client.APIResponse{Code: "sentinel"}, f.err
}

func TestGatewayTimingPreservesErrorsAndDoesNotRetryOrLogInputs(t *testing.T) {
	original := errors.New("private-server-message")
	fake := &gatewayTimingFake{err: original}
	var logs bytes.Buffer
	api := gatewayTimingAPI{api: fake, out: &logs}
	resp, err := api.Get("/api/v3/getCloudInfo", url.Values{
		"purpose": {"rebuild_bcd"}, "api_key": {"private-query-value"},
	})
	if !errors.Is(err, original) || resp.Code != "sentinel" {
		t.Fatalf("response or error changed: %#v %v", resp, err)
	}
	resp, err = api.Post("/private-account-id/action", map[string]interface{}{
		"get_cloud_info": map[string]interface{}{"resources_options": map[string]interface{}{
			"flavors":        map[string]interface{}{"password": "private-body-value"},
			"private-option": true,
		}},
	})
	if !errors.Is(err, original) || resp.Code != "sentinel" || fake.gets != 1 || fake.posts != 1 {
		t.Fatalf("unexpected retries or altered result: %#v %v %+v", resp, err, fake)
	}
	for _, label := range []string{"stage=transition-images", "stage=resource-discovery/flavors", "status=failed", "elapsed_ms="} {
		if !strings.Contains(logs.String(), label) {
			t.Fatalf("missing %q: %s", label, logs.String())
		}
	}
	if strings.Contains(logs.String(), "private-") {
		t.Fatalf("private input leaked: %s", logs.String())
	}
}

func TestHuaweiPreviewTimingIsOptInAndKeepsJSONUnchanged(t *testing.T) {
	setUserDirs(t, t.TempDir())
	var baseline string
	for _, debug := range []bool{false, true} {
		srv, state := newHuaweiCreateTestServer(t)
		args := withHost(t, srv.URL, "--output", "json",
			"cloud-sync-gateway", "create", "--cloud-account-id", "account-1", "--preview-request")
		if debug {
			args = append([]string{"--debug"}, args...)
		}
		var out, logs bytes.Buffer
		err := Execute(args, &out, &logs)
		srv.Close()
		if err != nil {
			t.Fatal(err)
		}
		if state.createBody != nil {
			t.Fatal("preview dispatched a create")
		}
		if !debug {
			baseline = out.String()
			if strings.Contains(logs.String(), "GATEWAY_TIMING") {
				t.Fatal("timing must be opt-in")
			}
			continue
		}
		if out.String() != baseline {
			t.Fatal("debug altered preview JSON")
		}
		for _, label := range []string{"stage=account", "stage=resource-discovery/", "stage=image-discovery", "stage=total status=success"} {
			if !strings.Contains(logs.String(), label) {
				t.Fatalf("missing %q: %s", label, logs.String())
			}
		}
		if strings.Contains(logs.String(), "stage=submit") || strings.Contains(logs.String(), "stage=transition-images") {
			t.Fatal("default preview must not submit or fetch transition images")
		}
	}
}

func TestHuaweiFailedPreviewTimingReportsFailureWithoutSubmission(t *testing.T) {
	setUserDirs(t, t.TempDir())
	srv, state := newHuaweiCreateTestServer(t)
	defer srv.Close()
	var out, logs bytes.Buffer
	err := Execute(withHost(t, srv.URL, "--debug", "--output", "json",
		"cloud-sync-gateway", "create", "--cloud-account-id", "account-1",
		"--flavor-id", "missing", "--preview-request"), &out, &logs)
	if err == nil || !strings.Contains(err.Error(), "flavor-id:") {
		t.Fatalf("expected original selection error: %v", err)
	}
	if state.createBody != nil || out.Len() != 0 {
		t.Fatal("failed preview must not submit or output a request")
	}
	if !strings.Contains(logs.String(), "stage=total status=failed") {
		t.Fatalf("missing failed total: %s", logs.String())
	}
	if strings.Contains(logs.String(), "stage=image-discovery") ||
		strings.Contains(logs.String(), "stage=submit") {
		t.Fatal("later stages must not run after selection failure")
	}
}
