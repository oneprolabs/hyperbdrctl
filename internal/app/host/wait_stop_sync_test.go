package host

import (
	"net/http"
	"net/url"
	"testing"
	"time"

	"hyperbdr-client/internal/client"
)

func TestWaitStopSyncStates(t *testing.T) {
	for _, tt := range []struct {
		name                        string
		statuses                    []string
		wantResult, wantStatus, msg string
	}{
		{"already stopped", []string{"sync_stopped"}, "success", "sync_stopped", ""},
		{"stop completes", []string{"sync_doing", "sync_stopping", "sync_stopped"}, "success", "sync_stopped", ""},
		{"rolls back", []string{"sync_stopping", "sync_doing"}, "failed", "sync_doing", "停止同步未成功，主机仍在同步。"},
		{"still syncing", []string{"sync_doing"}, "timeout", "sync_doing", "wait timed out"},
		{"still stopping", []string{"sync_stopping"}, "timeout", "sync_stopping", "wait timed out"},
		{"sync finishes instead", []string{"sync_snapshot_done"}, "failed", "sync_snapshot_done", "等待同步停止时遇到非预期的主机状态：sync_snapshot_done"},
		{"host missing", []string{"not_found"}, "failed", "not_found", "等待同步停止时未找到主机。"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			api := &fakeAPI{}
			for _, status := range tt.statuses {
				status := status
				api.gets = append(api.gets, func(path string, q url.Values) (client.APIResponse, error) {
					if path != "/api/v2/getHostDetail" || q.Get("host_id") != "host-1" {
						t.Fatalf("unexpected GET %s %v", path, q)
					}
					if status == "not_found" {
						return client.APIResponse{}, client.HTTPError{StatusCode: http.StatusNotFound}
					}
					return client.APIResponse{Data: map[string]interface{}{"status": status}}, nil
				})
			}
			api.gets = append(api.gets, func(string, url.Values) (client.APIResponse, error) {
				t.Fatal("polled past the expected result")
				return client.APIResponse{}, nil
			})
			var timeout time.Duration
			if len(tt.statuses) > 1 {
				timeout = time.Second
			}
			result, err := NewService(api).Wait(WaitSpec{ID: "host-1", Operation: "stop-sync", Timeout: timeout, Lang: "zh_cn"})
			if err != nil || len(result.Rows) != 1 || result.Failed != (tt.wantResult != "success") {
				t.Fatalf("result=%+v err=%v", result, err)
			}
			row := result.Rows[0]
			if row["result"] != tt.wantResult || row["status"] != tt.wantStatus || row["error"] != tt.msg {
				t.Fatalf("row=%+v, want result=%q status=%q error=%q", row, tt.wantResult, tt.wantStatus, tt.msg)
			}
			if len(api.gets) != 1 || api.postPath != "" || api.deletePath != "" {
				t.Fatalf("remaining GETs=%d POST=%q DELETE=%q", len(api.gets), api.postPath, api.deletePath)
			}
		})
	}
}
