package host

import (
	"errors"
	"net/url"
	"testing"

	"hyperbdr-client/internal/client"
)

func TestStopSyncDoesNotSubmitWhenLaterDetailRequestFails(t *testing.T) {
	want := errors.New("detail request failed")
	api := &fakeAPI{gets: []func(string, url.Values) (client.APIResponse, error){
		func(_ string, _ url.Values) (client.APIResponse, error) {
			return client.APIResponse{Data: map[string]interface{}{
				"id": "host-1", "operable": map[string]interface{}{"stop_sync": float64(1)},
			}}, nil
		},
		func(_ string, _ url.Values) (client.APIResponse, error) {
			return client.APIResponse{}, want
		},
	}}
	_, err := NewService(api).StopSync("", "host-1,host-2")
	if !errors.Is(err, want) || api.postPath != "" {
		t.Fatalf("error = %v, POST = %q", err, api.postPath)
	}
}
