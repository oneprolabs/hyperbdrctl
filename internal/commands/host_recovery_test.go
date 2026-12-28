package commands

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
)

type recoveryTestPlatform struct {
	sync.Mutex
	metadata          map[string]interface{}
	mapping           map[string]interface{}
	writes            []string
	boot              map[string]interface{}
	failure           string
	hostStatus        string
	bootStatus        string
	snapshotStatus    string
	snapshotGood      bool
	snapshotAvailable bool
	missingDisk       bool
}

func newRecoveryTestPlatform(t *testing.T) (*recoveryTestPlatform, *httptest.Server) {
	t.Helper()
	state := &recoveryTestPlatform{
		metadata: map[string]interface{}{
			"cloud_type": "generalstorage", "storage_type": "objectstorage", "storage_id": "bucket-1",
			"network_addr_for_read_data": "internal_endpoint",
			"disk_volume_mapper": []interface{}{
				map[string]interface{}{"index": 0, "disk_id": "data-disk", "is_boot_disk": false, "pool_id": "pool-1", "pool_name": "bucket"},
				map[string]interface{}{"index": 1, "disk_id": "boot-disk", "is_boot_disk": true, "pool_id": "pool-1", "pool_name": "bucket"},
			},
		},
		hostStatus: "sync_snapshot_done", bootStatus: "not_boot",
		snapshotStatus: "create_done", snapshotGood: true, snapshotAvailable: true,
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		state.Lock()
		defer state.Unlock()
		var data interface{}
		code := "00000000"
		query := req.URL.Query()
		switch req.Method + " " + req.URL.Path {
		case "GET /api/v2/getHostDetail":
			if query.Get("host_id") != "host-1" {
				t.Errorf("unexpected host ID: %v", query)
			}
			if query.Get("sheet") == "snapshot" {
				if query.Get("status") != "create_done" || query.Get("integrity") != "true" {
					t.Errorf("unexpected snapshot filters: %v", query)
				}
				data = map[string]interface{}{"snapshots": []map[string]interface{}{{
					"id": "snapshot-1", "status": state.snapshotStatus,
					"integrity": state.snapshotGood, "is_available": state.snapshotAvailable,
				}}}
			} else {
				data = map[string]interface{}{
					"id": "host-1", "cloud_type": "generalstorage", "storage_type": "objectstorage", "os_type": "Linux",
					"status": state.hostStatus, "boot_status": state.bootStatus, "boot_config_id": "config-1",
					"disks": []map[string]interface{}{{"id": "data-disk", "size_gb": "20"}, {"id": "boot-disk", "size_gb": "5"}},
				}
			}
		case "POST /api/v2/batchGetBootConfigs":
			data = map[string]interface{}{"boot_configs": []map[string]interface{}{{"id": "config-1", "metadata": state.metadata}}}
		case "GET /api/v2/getGeneralStorages":
			if query.Get("apply_type") != "objectstorage" {
				t.Errorf("unexpected gateway filters: %v", query)
			}
			data = map[string]interface{}{"general_storages": []map[string]interface{}{{"uuid": "gateway-1", "apply_type": "objectstorage", "available": "online", "status": "available"}}}
		case "GET /api/v2/getStorageDetailInfo":
			if query.Get("storage_id") != "gateway-1" {
				t.Errorf("unexpected gateway ID: %v", query)
			}
			data = map[string]interface{}{"storage": map[string]interface{}{"uuid": "gateway-1", "type": "general", "config": map[string]interface{}{"disk_mapping": state.mapping}}}
		case "GET /api/v2/getGeneralStorageDisks":
			disks := []map[string]interface{}{{"dev_path": "/dev/vdb", "dev_size_gb": 50}, {"dev_path": "/dev/vdc", "dev_size_gb": 20}, {"dev_path": "/dev/vdd", "dev_size_gb": 1}}
			if state.missingDisk {
				disks = disks[1:]
			}
			data = map[string]interface{}{"disks": disks}
		case "POST /api/v2/setGeneralStorageDiskMapping", "POST /api/v2/batchBootConfigs", "POST /hypermotion/v1/hosts/action":
			state.writes = append(state.writes, req.URL.Path)
			if state.failure == req.URL.Path {
				http.Error(w, "test write failure", http.StatusInternalServerError)
				return
			}
			var body map[string]interface{}
			if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
				t.Error(err)
				http.Error(w, "bad body", http.StatusBadRequest)
				return
			}
			switch req.URL.Path {
			case "/api/v2/setGeneralStorageDiskMapping":
				if body["storage_id"] != "gateway-1" {
					t.Errorf("unexpected mapping request: %v", body)
				}
				state.mapping = body["disk_mapping"].(map[string]interface{})
			case "/api/v2/batchBootConfigs":
				update := body["batch_update"].([]interface{})[0].(map[string]interface{})
				meta := update["metadata"].(map[string]interface{})
				if update["id"] != "config-1" || update["migration_id"] != "host-1" || len(meta) != 4 {
					t.Errorf("unexpected update: %v", update)
				}
				for key, value := range meta {
					state.metadata[key] = value
				}
			case "/hypermotion/v1/hosts/action":
				state.boot = body["batch_boot"].([]interface{})[0].(map[string]interface{})
				code, data = "200", body
			}
		default:
			t.Errorf("unexpected request: %s %s", req.Method, req.URL.Path)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]interface{}{"code": code, "data": data})
	}))
	t.Cleanup(server.Close)
	return state, server
}

func runRecoveryCommand(t *testing.T, server *httptest.Server, args ...string) (string, error) {
	t.Helper()
	var out, logs bytes.Buffer
	err := Execute(withHost(t, server.URL, args...), &out, &logs)
	return out.String(), err
}

func recoveryUpdateArgs() []string {
	return []string{"host", "boot-config", "update", "--id", "host-1", "--gateway-id", "gateway-1",
		"--disk-map", "data-disk=/dev/vdc", "--disk-map", "boot-disk=/dev/vdb", "--output", "json", "--lang", "en"}
}

func recoveryBootArgs() []string {
	return recoveryBootArgsForPurpose("take over")
}

func recoveryBootArgsForPurpose(purpose string) []string {
	return []string{"host", "boot", "--id", "host-1", "--snapshot-id", "snapshot-1", "--boot-instance-purpose", purpose, "--output", "json", "--lang", "en"}
}

func TestHostGeneralObjectRecoveryWorkflow(t *testing.T) {
	setUserDirs(t, t.TempDir())
	state, server := newRecoveryTestPlatform(t)
	preview, err := runRecoveryCommand(t, server, append(recoveryUpdateArgs(), "--preview-request")...)
	if err != nil {
		t.Fatal(err)
	}
	var plan struct {
		Requests []struct {
			Path string
			Body map[string]interface{}
		}
	}
	if err := json.Unmarshal([]byte(preview), &plan); err != nil {
		t.Fatal(err)
	}
	if len(plan.Requests) != 2 || plan.Requests[0].Path != "/api/v2/setGeneralStorageDiskMapping" || plan.Requests[1].Path != "/api/v2/batchBootConfigs" ||
		!reflect.DeepEqual(plan.Requests[0].Body["disk_mapping"], map[string]interface{}{"0": "/dev/vdc", "1": "/dev/vdb"}) {
		t.Fatalf("unexpected preview: %s", preview)
	}
	state.Lock()
	if len(state.writes) != 0 {
		t.Error("preview sent a write")
	}
	state.Unlock()
	if _, err := runRecoveryCommand(t, server, recoveryUpdateArgs()...); err != nil {
		t.Fatal(err)
	}
	noOp, err := runRecoveryCommand(t, server, recoveryUpdateArgs()...)
	if err != nil || !strings.Contains(noOp, `"no_op": true`) {
		t.Fatalf("expected no-op: %s, %v", noOp, err)
	}
	bootPreview, err := runRecoveryCommand(t, server, append(recoveryBootArgs(), "--preview-request")...)
	if err != nil || !strings.Contains(bootPreview, `"path": "/hypermotion/v1/hosts/action"`) {
		t.Fatalf("expected prepare-only boot: %s, %v", bootPreview, err)
	}
	state.Lock()
	if len(state.writes) != 2 {
		t.Error("boot preview sent a write")
	}
	state.Unlock()
	if _, err = runRecoveryCommand(t, server, recoveryBootArgs()...); err != nil {
		t.Fatal(err)
	}
	state.Lock()
	defer state.Unlock()
	mapper := state.metadata["disk_volume_mapper"].([]interface{})
	bootDisk := mapper[0].(map[string]interface{})
	if bootDisk["disk_id"] != "boot-disk" || bootDisk["is_boot_disk"] != true || bootDisk["pool_id"] != "pool-1" || bootDisk["target_disk"] != "/dev/vdb" ||
		state.metadata["storage_id"] != "bucket-1" || state.metadata["cloud_account_id"] != "gateway-1" || state.metadata["boot_target_disk"] != "/dev/vdb" {
		t.Fatalf("incorrect saved metadata: %v", state.metadata)
	}
	if !reflect.DeepEqual(state.writes, []string{"/api/v2/setGeneralStorageDiskMapping", "/api/v2/batchBootConfigs", "/hypermotion/v1/hosts/action"}) ||
		!reflect.DeepEqual(state.boot, map[string]interface{}{"migration_id": "host-1", "snapshot_id": "snapshot-1", "boot_instance_purpose": "take over", "driver_fix": true, "reboot": false}) {
		t.Fatalf("incorrect writes: %v, boot: %v", state.writes, state.boot)
	}
}

func TestHostGeneralObjectRecoveryRejectsUnsafeState(t *testing.T) {
	for _, test := range []struct {
		name, want string
		change     func(*recoveryTestPlatform, []string) []string
	}{
		{"occupied mapping", "unverifiable or conflicting", func(state *recoveryTestPlatform, args []string) []string {
			state.mapping = map[string]interface{}{"0": "/dev/vdc", "1": "/dev/vdb"}
			return args
		}},
		{"wrong snapshot", "complete and intact", func(state *recoveryTestPlatform, args []string) []string { state.snapshotGood = false; return args }},
		{"incomplete sync", "must have completed synchronization", func(state *recoveryTestPlatform, args []string) []string {
			state.hostStatus = "sync_doing"
			return args
		}},
		{"active recovery", "no active recovery", func(state *recoveryTestPlatform, args []string) []string {
			state.bootStatus = "boot_doing"
			return args
		}},
		{"duplicate disk", "mapped more than once", func(_ *recoveryTestPlatform, args []string) []string {
			args[10] = "boot-disk=/dev/vdc"
			return args
		}},
		{"undersized disk", "smaller than source disk", func(_ *recoveryTestPlatform, args []string) []string {
			args[10] = "boot-disk=/dev/vdd"
			return args
		}},
		{"missing pairing", "no complete disk pairing", func(_ *recoveryTestPlatform, _ []string) []string { return recoveryBootArgs() }},
		{"missing explicit snapshot", "requires --snapshot-id", func(_ *recoveryTestPlatform, _ []string) []string {
			return []string{"host", "boot", "--id", "host-1", "--boot-instance-purpose", "take over"}
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			state, server := newRecoveryTestPlatform(t)
			state.Lock()
			args := test.change(state, recoveryUpdateArgs())
			state.Unlock()
			if _, err := runRecoveryCommand(t, server, args...); err == nil || !strings.Contains(err.Error(), test.want) {
				t.Fatalf("wanted %q, got %v", test.want, err)
			}
			state.Lock()
			defer state.Unlock()
			if len(state.writes) != 0 {
				t.Fatalf("unexpected writes: %v", state.writes)
			}
		})
	}
}

func TestHostGeneralObjectRecoveryIgnoresUnrelatedHostState(t *testing.T) {
	for _, test := range []struct {
		name, purpose, hostStatus, bootStatus string
	}{
		{"drill during active sync and previous boot", "drill", "sync_doing", "boot_doing"},
		{"takeover after stopped sync and completed boot", "take over", "sync_stopped", "boot_done"},
		{"drill after failed boot", "drill", "sync_failed", "boot_failed"},
	} {
		t.Run(test.name, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			state, server := newRecoveryTestPlatform(t)
			if _, err := runRecoveryCommand(t, server, recoveryUpdateArgs()...); err != nil {
				t.Fatal(err)
			}
			state.Lock()
			state.writes = nil
			state.hostStatus = test.hostStatus
			state.bootStatus = test.bootStatus
			state.Unlock()

			if _, err := runRecoveryCommand(t, server, recoveryBootArgsForPurpose(test.purpose)...); err != nil {
				t.Fatal(err)
			}
			state.Lock()
			defer state.Unlock()
			if !reflect.DeepEqual(state.writes, []string{"/hypermotion/v1/hosts/action"}) {
				t.Fatalf("unexpected writes: %v", state.writes)
			}
			if state.boot["migration_id"] != "host-1" || state.boot["snapshot_id"] != "snapshot-1" ||
				state.boot["boot_instance_purpose"] != test.purpose {
				t.Fatalf("unexpected boot submission: %v", state.boot)
			}
		})
	}
}

func TestHostGeneralObjectRecoveryRequiresUsableCompletedSnapshot(t *testing.T) {
	for _, test := range []struct {
		name, hostStatus, snapshotStatus string
		snapshotGood, snapshotAvailable  bool
	}{
		{"pending sync is not snapshot evidence", "sync_doing", "create_doing", true, true},
		{"unavailable snapshot", "sync_snapshot_done", "create_done", true, false},
		{"non-intact snapshot", "sync_snapshot_done", "create_done", false, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			state, server := newRecoveryTestPlatform(t)
			if _, err := runRecoveryCommand(t, server, recoveryUpdateArgs()...); err != nil {
				t.Fatal(err)
			}
			state.Lock()
			state.writes = nil
			state.hostStatus = test.hostStatus
			state.snapshotStatus = test.snapshotStatus
			state.snapshotGood = test.snapshotGood
			state.snapshotAvailable = test.snapshotAvailable
			state.Unlock()

			if _, err := runRecoveryCommand(t, server, recoveryBootArgs()...); err == nil ||
				!strings.Contains(err.Error(), "complete and intact") {
				t.Fatalf("expected usable snapshot error, got %v", err)
			}
			state.Lock()
			defer state.Unlock()
			if len(state.writes) != 0 {
				t.Fatalf("unexpected writes: %v", state.writes)
			}
		})
	}
}

func TestHostGeneralObjectRecoveryReportsPartialWriteWithoutRetry(t *testing.T) {
	setUserDirs(t, t.TempDir())
	state, server := newRecoveryTestPlatform(t)
	state.Lock()
	state.failure = "/api/v2/batchBootConfigs"
	state.Unlock()
	if _, err := runRecoveryCommand(t, server, recoveryUpdateArgs()...); err == nil || !strings.Contains(err.Error(), "disk mapping was verified") {
		t.Fatalf("expected a partial-write error, got %v", err)
	}
	if _, err := runRecoveryCommand(t, server, recoveryUpdateArgs()...); err == nil || !strings.Contains(err.Error(), "unverifiable or conflicting") {
		t.Fatalf("expected unresolved mapping to be blocked, got %v", err)
	}
	state.Lock()
	defer state.Unlock()
	if !reflect.DeepEqual(state.writes, []string{"/api/v2/setGeneralStorageDiskMapping", "/api/v2/batchBootConfigs"}) || state.metadata["cloud_account_id"] != nil {
		t.Fatalf("unexpected writes after partial failure: %v", state.writes)
	}
}

func TestHostGeneralObjectBootChecksSavedPairingAndSnapshot(t *testing.T) {
	for _, test := range []struct{ name, want string }{
		{"mismatch", "unverifiable or conflicting"},
		{"missing target device", "missing, ambiguous or has no valid capacity"},
		{"snapshot not found", "complete and intact"},
		{"typed boot options", ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			setUserDirs(t, t.TempDir())
			state, server := newRecoveryTestPlatform(t)
			if _, err := runRecoveryCommand(t, server, recoveryUpdateArgs()...); err != nil {
				t.Fatal(err)
			}
			args := recoveryBootArgs()
			state.Lock()
			state.writes = nil
			switch test.name {
			case "mismatch":
				state.mapping["1"] = "/dev/vdd"
			case "missing target device":
				state.missingDisk = true
			case "snapshot not found":
				args[5] = "different-snapshot"
			case "typed boot options":
				args[7] = "drill"
				args = append(args, "--driver-fix=false", "--reboot")
			}
			state.Unlock()
			_, err := runRecoveryCommand(t, server, args...)
			state.Lock()
			defer state.Unlock()
			if test.want != "" {
				if err == nil || !strings.Contains(err.Error(), test.want) || len(state.writes) != 0 {
					t.Fatalf("wanted %q without writes, got %v and %v", test.want, err, state.writes)
				}
				return
			}
			if err != nil || len(state.writes) != 1 || state.boot["driver_fix"] != false || state.boot["reboot"] != true || state.boot["boot_instance_purpose"] != "drill" {
				t.Fatalf("unexpected submission: %v %v %v", err, state.writes, state.boot)
			}
		})
	}
}

func TestHostGeneralObjectRecoveryHelp(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, locale := range []struct{ lang, usage, flags, notes, required, purpose string }{
		{"en", "Usage", "Flags", "Usage Notes", "(required)", "Boot purpose"},
		{"zh_cn", "用法", "参数", "使用说明", "（必须）", "启动用途"},
		{"ja", "使い方", "フラグ", "使用上の注意", "(必須)", "起動目的"},
	} {
		t.Run(locale.lang, func(t *testing.T) {
			for _, test := range []struct {
				command []string
				wants   []string
			}{
				{[]string{"host", "boot-config", "update"}, []string{"--gateway-id", "--disk-map", "--preview-request", "hyperbdrctl transition-host list --storage-type object", "hyperbdrctl transition-host disks", locale.required}},
				{[]string{"host", "boot"}, []string{"--driver-fix", "--reboot", "--snapshot-id", `"take over"`, "hyperbdrctl host boot-config update --help"}},
			} {
				var out, logs bytes.Buffer
				if err := Execute(append(test.command, "--help", "--lang", locale.lang), &out, &logs); err != nil {
					t.Fatal(err)
				}
				help := out.String()
				if strings.Contains(help, "common-gateway") {
					t.Errorf("%v help includes the removed command name:\n%s", test.command, help)
				}
				for _, want := range append(test.wants, locale.usage+":", locale.flags+":", locale.notes+":") {
					if !strings.Contains(help, want) {
						t.Errorf("%v missing %s\n%s", test.command, want, help)
					}
				}
				if test.command[1] == "boot" {
					flagBlock, notes, _ := strings.Cut(help, "\n"+locale.notes+":\n")
					var purposeLine []string
					for _, line := range strings.Split(flagBlock, "\n") {
						if strings.HasPrefix(strings.TrimSpace(line), "--boot-instance-purpose ") {
							purposeLine = strings.Fields(line)
						}
					}
					if len(purposeLine) < 3 || strings.Join(purposeLine[2:], " ") != locale.purpose {
						t.Errorf("unexpected boot-purpose flag copy: %v", purposeLine)
					}
					if !strings.Contains(notes, "drill") || !strings.Contains(notes, `--boot-instance-purpose "take over"`) {
						t.Errorf("missing drill or takeover guidance: %s", notes)
					}
				}
			}
		})
	}
}
