package commands

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	"hyperbdr-client/internal/i18n"
)

func TestHostsStopSyncSubmission(t *testing.T) {
	for _, tt := range []struct {
		name string
		args []string
		ids  []string
	}{
		{"single", []string{"--id", " host-1 "}, []string{"host-1"}},
		{"batch", []string{"--ids", "host-2, , host-3"}, []string{"host-2", "host-3"}},
		{"combined", []string{"--id", "host-1", "--ids", "host-2,host-1"}, []string{"host-1", "host-2"}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			t.Setenv("HYPERBDR_USERNAME", "")
			t.Setenv("HYPERBDR_PASSWORD", "")
			t.Setenv("HYPERBDR_SCENE", "migration")
			var reads, writes int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("X-SCENE") != "migration" || r.Header.Get("X-LANG") != "zh" {
					t.Errorf("unexpected scene or language: %q, %q", r.Header.Get("X-SCENE"), r.Header.Get("X-LANG"))
				}
				switch {
				case r.Method == http.MethodGet && r.URL.Path == "/api/v2/getHostDetail":
					index := int(atomic.AddInt32(&reads, 1)) - 1
					q := r.URL.Query()
					id := q.Get("host_id")
					if index >= len(tt.ids) || id != tt.ids[index] || len(q) != 1 {
						t.Errorf("unexpected precheck query: %v", q)
					}
					_ = json.NewEncoder(w).Encode(map[string]interface{}{
						"data": map[string]interface{}{
							"id": id, "sub_status": "switch_replicate_doing",
							"operable": map[string]int{"stop_sync": 1},
						},
					})
				case r.Method == http.MethodPost && r.URL.Path == "/hypermotion/v1/hosts":
					atomic.AddInt32(&writes, 1)
					if int(atomic.LoadInt32(&reads)) != len(tt.ids) {
						t.Error("POST did not wait for all detail prechecks")
					}
					var body map[string]interface{}
					if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
						t.Errorf("decode request body: %v", err)
					}
					wantIDs := make([]interface{}, 0, len(tt.ids))
					for _, id := range tt.ids {
						wantIDs = append(wantIDs, id)
					}
					want := map[string]interface{}{"ids": wantIDs, "stop_sync": map[string]interface{}{}}
					if !reflect.DeepEqual(body, want) {
						t.Errorf("body = %#v, want %#v", body, want)
					}
					_, _ = io.WriteString(w, `{"code":"200","data":{"request_state":"accepted"}}`)
				default:
					t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
					http.NotFound(w, r)
				}
			}))
			defer srv.Close()

			args := append([]string{"--lang", "zh_cn", "--output", "json", "host", "stop-sync"}, tt.args...)
			var out bytes.Buffer
			if err := Execute(withHost(t, srv.URL, args...), &out, io.Discard); err != nil {
				t.Fatal(err)
			}
			if reads, writes := int(atomic.LoadInt32(&reads)), atomic.LoadInt32(&writes); reads != len(tt.ids) || writes != 1 {
				t.Fatalf("GETs = %d, POSTs = %d", reads, writes)
			}
			var got map[string]interface{}
			if err := json.Unmarshal(out.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			want := map[string]interface{}{"code": "200", "data": map[string]interface{}{"request_state": "accepted"}}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("output = %#v, want %#v", got, want)
			}
		})
	}
}

func TestHostsStopSyncRefusesWholeSelection(t *testing.T) {
	setUserDirs(t, t.TempDir())
	t.Setenv("HYPERBDR_USERNAME", "")
	t.Setenv("HYPERBDR_PASSWORD", "")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/api/v2/getHostDetail" {
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
			http.NotFound(w, r)
			return
		}
		switch id := r.URL.Query().Get("host_id"); id {
		case "allowed":
			_, _ = io.WriteString(w, `{"data":{"id":"allowed","operable":{"stop_sync":1}}}`)
		case "denied":
			_, _ = io.WriteString(w, `{"data":{"id":"denied","status":"sync_doing","percent":0,"operable":{"stop_sync":-1}}}`)
		case "no-flag":
			_, _ = io.WriteString(w, `{"data":{"id":"no-flag","is_stop_sync":true}}`)
		case "invalid-flag":
			_, _ = io.WriteString(w, `{"data":{"id":"invalid-flag","operable":{"stop_sync":"1"}}}`)
		case "wrong-id":
			_, _ = io.WriteString(w, `{"data":{"id":"other-host","operable":{"stop_sync":1}}}`)
		case "not-found":
			http.NotFound(w, r)
		default:
			t.Errorf("unexpected detail request for %q", id)
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	err := Execute(withHost(t, srv.URL, "--lang", "zh_cn", "host", "stop-sync", "--ids", "allowed,denied,no-flag,invalid-flag,wrong-id,not-found"), io.Discard, io.Discard)
	want := "未提交停止同步请求；以下主机不可停止或无法确认是否可停止：denied, no-flag, invalid-flag, wrong-id, not-found"
	if err == nil || err.Error() != want {
		t.Fatalf("error = %v, want %q", err, want)
	}
}

func TestHostsStopSyncMissingIDsMakesNoRequests(t *testing.T) {
	setUserDirs(t, t.TempDir())
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
		http.NotFound(w, r)
	}))
	defer srv.Close()

	err := Execute(withHost(t, srv.URL, "--lang", "en", "host", "stop-sync", "--id", " ", "--ids", " , "), io.Discard, io.Discard)
	if err == nil || err.Error() != "provide at least one host ID with --id or --ids" {
		t.Fatalf("error = %v", err)
	}
}

func TestHostsStopSyncPreservesAPIError(t *testing.T) {
	setUserDirs(t, t.TempDir())
	t.Setenv("HYPERBDR_USERNAME", "")
	t.Setenv("HYPERBDR_PASSWORD", "")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/v2/getHostDetail" {
			_, _ = io.WriteString(w, `{"data":{"id":"host-1","operable":{"stop_sync":1}}}`)
			return
		}
		if r.Method != http.MethodPost || r.URL.Path != "/hypermotion/v1/hosts" {
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
			http.NotFound(w, r)
			return
		}
		w.WriteHeader(http.StatusConflict)
		_, _ = io.WriteString(w, `{"message":"Host is no longer syncing"}`)
	}))
	defer srv.Close()

	err := Execute(withHost(t, srv.URL, "--lang", "en", "host", "stop-sync", "--id", "host-1"), io.Discard, io.Discard)
	if err == nil || !strings.Contains(err.Error(), "Host is no longer syncing") {
		t.Fatalf("error = %v", err)
	}
}

func TestHostsWaitStopSync(t *testing.T) {
	for _, tt := range []struct {
		status, result, taskID, message string
	}{
		{"sync_stopped", "success", "stop-task", ""},
		{"sync_doing", "failed", "sync-task", "停止同步未成功，主机仍在同步。 stop step failed"},
	} {
		t.Run(tt.result, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			t.Setenv("HYPERBDR_USERNAME", "")
			t.Setenv("HYPERBDR_PASSWORD", "")
			var polls int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch {
				case r.Method == http.MethodGet && r.URL.Path == "/api/v2/getHostDetail" && r.URL.Query().Get("host_id") == "host-1":
					status, taskID := tt.status, tt.taskID
					if atomic.AddInt32(&polls, 1) == 1 {
						status, taskID = "sync_stopping", "stop-task"
					}
					_ = json.NewEncoder(w).Encode(map[string]interface{}{"data": map[string]interface{}{
						"id": "host-1", "status": status, "task_id": taskID, "boot_status": "boot_done",
					}})
				case tt.result == "failed" && r.Method == http.MethodGet && r.URL.Path == "/hypermotion/v1/job/steps" && r.URL.Query().Get("task_id") == "stop-task":
					_, _ = io.WriteString(w, `{"data":[{"message":"stop step failed"}]}`)
				default:
					t.Errorf("unexpected request: %s %s", r.Method, r.URL)
					http.NotFound(w, r)
				}
			}))
			defer srv.Close()

			var out bytes.Buffer
			err := Execute(withHost(t, srv.URL, "--lang", "zh_cn", "--output", "json", "host", "wait", "--id", "host-1",
				"--operation", "stop-sync", "--interval-seconds", "0", "--timeout-seconds", "5", "--include-steps"), &out, io.Discard)
			if (err != nil) != (tt.result == "failed") || atomic.LoadInt32(&polls) != 2 {
				t.Fatalf("polls=%d err=%v output=%s", atomic.LoadInt32(&polls), err, &out)
			}
			var rows []map[string]interface{}
			if err := json.Unmarshal(out.Bytes(), &rows); err != nil {
				t.Fatal(err)
			}
			if len(rows) != 1 || rows[0]["operation"] != "stop-sync" || rows[0]["status"] != tt.status || rows[0]["result"] != tt.result || rows[0]["task_id"] != "stop-task" || rows[0]["error"] != tt.message {
				t.Fatalf("output = %s", &out)
			}
		})
	}
}

func TestHostsStopSyncHelp(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, tt := range []struct {
		lang, description, noWaitHint, statusHint string
	}{
		{"en", "Stop sync for one or more hosts", "The command submits the request without waiting for sync to stop.", "After submitting, check the host status:"},
		{"zh_cn", "停止主机同步", "命令仅提交停止请求，不等待同步实际停止。", "提交后，查看主机状态："},
		{"ja", "ホストの同期を停止", "停止リクエストを送信しますが、同期が停止するまで待機しません。", "送信後、ホストの状態を確認します："},
	} {
		t.Run(tt.lang, func(t *testing.T) {
			var out bytes.Buffer
			if err := Execute([]string{"--lang", tt.lang, "host", "--help"}, &out, io.Discard); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(out.String(), "stop-sync ") {
				t.Fatalf("host help does not list stop-sync: %s", &out)
			}
			out.Reset()
			if err := Execute([]string{"--lang", tt.lang, "host", "stop-sync", "--help"}, &out, io.Discard); err != nil {
				t.Fatal(err)
			}
			loc := i18n.New(tt.lang)
			want := []string{tt.description, loc.T("help.section_usage") + ":", loc.T("help.section_flags") + ":", loc.T("help.section_usage_notes") + ":",
				"--id string", "--ids string", "hyperbdrctl host stop-sync --id <host_id>", "hyperbdrctl host stop-sync --ids <host_id_1,host_id_2>", tt.noWaitHint, tt.statusHint, "hyperbdrctl host detail --id <host_id> --output json"}
			for _, text := range want {
				if !strings.Contains(out.String(), text) {
					t.Fatalf("help missing %q: %s", text, &out)
				}
			}
			assertNoHelpFooter(t, out.String())
		})
	}
}
