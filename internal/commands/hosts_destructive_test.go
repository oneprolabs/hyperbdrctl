package commands

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func TestHostsCleanBlocksBusyOrUnverifiedBatchWithoutWriting(t *testing.T) {
	for _, tt := range []struct {
		name      string
		args      []string
		hosts     map[string]map[string]interface{}
		wantError string
	}{
		{
			name: "flags",
			args: []string{"--id", "host-ok", "--ids", "host-busy,host-unknown"},
			hosts: map[string]map[string]interface{}{
				"host-ok":      {"id": "host-ok", "is_doing": false, "status": "sync_snapshot_done", "boot_status": "boot_done"},
				"host-busy":    {"id": "host-busy", "is_doing": false, "status": "sync_stopping", "boot_status": "not_boot"},
				"host-unknown": {"id": "host-unknown"},
			},
			wantError: "未提交清理验证主机请求；以下主机正在执行任务或状态无法确认：host-busy, host-unknown",
		},
		{
			name: "file",
			args: []string{"--file", ""},
			hosts: map[string]map[string]interface{}{
				"host-file": {"id": "host-file", "is_doing": false, "boot_status": "boot_doing"},
			},
			wantError: "未提交清理验证主机请求；以下主机正在执行任务或状态无法确认：host-file",
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			setUserDirs(t, dir)
			args := append([]string(nil), tt.args...)
			if tt.name == "file" {
				bodyPath := filepath.Join(dir, "clean-hosts.json")
				if err := os.WriteFile(bodyPath, []byte(`{"batch_delete_instances":[{"migration_id":"host-file"}]}`), 0600); err != nil {
					t.Fatal(err)
				}
				args[len(args)-1] = bodyPath
			}

			var reads, writes int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodPost {
					atomic.AddInt32(&writes, 1)
					http.Error(w, "unexpected write", http.StatusInternalServerError)
					return
				}
				if r.Method != http.MethodGet || r.URL.Path != "/api/v2/getHostDetail" {
					t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
					http.NotFound(w, r)
					return
				}
				atomic.AddInt32(&reads, 1)
				hostID := r.URL.Query().Get("host_id")
				host, ok := tt.hosts[hostID]
				if !ok {
					http.NotFound(w, r)
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]interface{}{"code": "00000000", "data": host})
			}))
			defer srv.Close()

			allArgs := append([]string{"--lang", "zh_cn", "host", "clean"}, args...)
			err := Execute(withHost(t, srv.URL, allArgs...), io.Discard, io.Discard)
			if err == nil || err.Error() != tt.wantError {
				t.Fatalf("error = %v, want %q", err, tt.wantError)
			}
			if atomic.LoadInt32(&writes) != 0 {
				t.Fatalf("cleanup write count = %d", writes)
			}
			if atomic.LoadInt32(&reads) != int32(len(tt.hosts)) {
				t.Fatalf("detail reads = %d, want %d", reads, len(tt.hosts))
			}
		})
	}
}

func TestHostsDeregisterBlocksActiveHostEvenWithForce(t *testing.T) {
	for _, tt := range []struct {
		name     string
		status   map[string]interface{}
		withFile bool
	}{
		{
			name:   "boot doing with force",
			status: map[string]interface{}{"id": "host-1", "is_doing": false, "boot_status": "boot_doing"},
		},
		{
			name:     "sync stopping from file",
			status:   map[string]interface{}{"id": "host-1", "is_doing": false, "status": "sync_stopping"},
			withFile: true,
		},
	} {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			setUserDirs(t, dir)
			var writes int32
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method == http.MethodDelete {
					atomic.AddInt32(&writes, 1)
					http.Error(w, "unexpected write", http.StatusInternalServerError)
					return
				}
				if r.Method != http.MethodGet || r.URL.Path != "/api/v2/getHostDetail" || r.URL.Query().Get("host_id") != "host-1" {
					t.Errorf("unexpected request: %s %s?%s", r.Method, r.URL.Path, r.URL.RawQuery)
					http.NotFound(w, r)
					return
				}
				_ = json.NewEncoder(w).Encode(map[string]interface{}{"code": "00000000", "data": tt.status})
			}))
			defer srv.Close()

			args := []string{"--lang", "zh_cn", "host", "deregister", "--force"}
			if tt.withFile {
				bodyPath := filepath.Join(dir, "deregister.json")
				if err := os.WriteFile(bodyPath, []byte(`{"ids":["host-1"],"clean":{"force":true}}`), 0600); err != nil {
					t.Fatal(err)
				}
				args = append(args, "--file", bodyPath)
			} else {
				args = append(args, "--id", "host-1")
			}

			err := Execute(withHost(t, srv.URL, args...), io.Discard, io.Discard)
			want := "未提交注销主机请求；以下主机正在执行任务或状态无法确认：host-1"
			if err == nil || err.Error() != want {
				t.Fatalf("error = %v, want %q", err, want)
			}
			if atomic.LoadInt32(&writes) != 0 {
				t.Fatalf("deregister write count = %d", writes)
			}
		})
	}
}

func TestHostsDestructiveHelpDocumentsActiveTaskProtection(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, tt := range []struct {
		lang  string
		clean string
		dereg string
	}{
		{
			lang:  "en",
			clean: "If any host is syncing, booting, cleaning, or cannot be verified, nothing is submitted.",
			dereg: "`--force` does not bypass this protection.",
		},
		{
			lang:  "zh_cn",
			clean: "只要任一主机正在同步、演练、清理或状态无法确认，整批不提交。",
			dereg: "`--force` 不能绕过该保护。",
		},
		{
			lang:  "ja",
			clean: "1 台でも同期、ブート、クリーンアップ中、または状態を確認できない場合は一括送信しません。",
			dereg: "`--force` でもこの保護は回避できません。",
		},
	} {
		t.Run(tt.lang, func(t *testing.T) {
			var cleanOut bytes.Buffer
			if err := Execute([]string{"--lang", tt.lang, "host", "clean", "--help"}, &cleanOut, io.Discard); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(cleanOut.String(), tt.clean) {
				t.Fatalf("clean help missing protection text: %s", &cleanOut)
			}
			var deregOut bytes.Buffer
			if err := Execute([]string{"--lang", tt.lang, "host", "deregister", "--help"}, &deregOut, io.Discard); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(deregOut.String(), tt.dereg) {
				t.Fatalf("deregister help missing protection text: %s", &deregOut)
			}
		})
	}
}
