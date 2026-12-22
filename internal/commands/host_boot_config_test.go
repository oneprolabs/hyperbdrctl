package commands

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHostBootConfigGeneralBlockCommand(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, preview := range []bool{true, false} {
		t.Run(fmt.Sprintf("preview=%t", preview), func(t *testing.T) {
			posted := make(chan map[string]interface{}, 1)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
				var body string
				switch request.Method + " " + request.URL.Path {
				case "GET /api/v2/getHostDetail":
					body = `{"id":"host-1","status":"host_register_done","os_type":"Linux","disks":[{"id":"disk-1","size_gb":"5.0","is_boot_disk":true}]}`
				case "GET /api/v2/getGeneralStorages":
					body = `{"general_storages":[{"uuid":"gateway-1","display_name":"test","apply_type":"generalstorage","available":"online","status":"available","pool":{"uuid":"pool-1","name":"Default"}}]}`
				case "GET /api/v2/getGeneralStorageDisks":
					body = `{"disks":[{"dev_path":"/dev/vda","dev_size_gb":100}]}`
				case "POST /api/v2/batchBootConfigs":
					var payload map[string]interface{}
					if preview || json.NewDecoder(request.Body).Decode(&payload) != nil {
						t.Error("unexpected or invalid boot configuration write")
						w.WriteHeader(http.StatusBadRequest)
						return
					}
					posted <- payload
					body = `{"boot_configs":[{"id":"config-1"}]}`
				default:
					t.Errorf("unexpected API call: %s %s", request.Method, request.URL.Path)
					w.WriteHeader(http.StatusNotFound)
					return
				}
				_, _ = fmt.Fprintf(w, `{"code":"00000000","data":%s}`, body)
			}))
			defer server.Close()
			args := withHost(t, server.URL, "host", "boot-config", "apply", "--cloud-type", "generalstorage", "--storage-type", "block", "--id", "host-1", "--storage-id", "gateway-1", "--disk-map", "disk-1=/dev/vda", "--output", "json")
			if preview {
				args = append(args, "--preview-request")
			}
			var out, logs bytes.Buffer
			if err := Execute(args, &out, &logs); err != nil {
				t.Fatal(err)
			}
			var payload map[string]interface{}
			if preview {
				if err := json.Unmarshal(out.Bytes(), &payload); err != nil {
					t.Fatal(err)
				}
			} else {
				select {
				case payload = <-posted:
				default:
					t.Fatal("configuration was not created")
				}
				if !strings.Contains(out.String(), `"config-1"`) {
					t.Fatalf("missing config ID: %s", out.String())
				}
			}
			rows := payload["batch_create"].([]interface{})
			row := rows[0].(map[string]interface{})
			metadata := row["metadata"].(map[string]interface{})
			mapper := metadata["disk_volume_mapper"].([]interface{})[0].(map[string]interface{})
			if row["migration_id"] != "host-1" || metadata["storage_id"] != "gateway-1" || mapper["target_disk"] != "/dev/vda" || mapper["disk_id"] != "disk-1" || mapper["is_boot_disk"] != true {
				t.Fatalf("invalid boot configuration payload: %v", payload)
			}
		})
	}
}

func TestHostBootConfigGeneralBlockRejectsDuplicateSourceFlags(t *testing.T) {
	setUserDirs(t, t.TempDir())
	var out, logs bytes.Buffer
	err := Execute([]string{"host", "boot-config", "apply", "--lang", "en", "--cloud-type", "generalstorage", "--storage-type", "block", "--disk-map", "disk-1=/dev/vda", "--disk-map", "disk-1=/dev/vdb"}, &out, &logs)
	if err == nil || !strings.Contains(err.Error(), "once per source disk") {
		t.Fatalf("expected duplicate source disk error, got %v", err)
	}
}

func TestHostBootConfigGeneralObjectCommand(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, preview := range []bool{true, false} {
		t.Run(fmt.Sprintf("preview=%t", preview), func(t *testing.T) {
			posted := make(chan map[string]interface{}, 1)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
				var body string
				switch request.Method + " " + request.URL.Path {
				case "GET /api/v2/getHostDetail":
					body = `{"id":"host-1","status":"host_register_done","disks":[{"id":"disk-1"}]}`
				case "GET /api/v2/getStorageDetailInfo":
					body = `{"storage":{"uuid":"oss-1","type":"objectstorage","status":"available","display_name":"test","config":{"bucket_name":"bucket","public_endpoint":"s3.example:9001","internal_endpoint":"s3.example:9001"},"storage_pools":[{"uuid":"pool-1","name":"bucket"}]}}`
				case "POST /api/v2/batchBootConfigs":
					var payload map[string]interface{}
					if preview || json.NewDecoder(request.Body).Decode(&payload) != nil {
						t.Error("unexpected or invalid boot configuration write")
						w.WriteHeader(http.StatusBadRequest)
						return
					}
					posted <- payload
					body = `{"boot_configs":[{"id":"config-1"}]}`
				default:
					t.Errorf("unexpected API call: %s %s", request.Method, request.URL.Path)
					w.WriteHeader(http.StatusNotFound)
					return
				}
				_, _ = fmt.Fprintf(w, `{"code":"00000000","data":%s}`, body)
			}))
			defer server.Close()
			args := withHost(t, server.URL, "host", "boot-config", "apply", "--cloud-type", "generalstorage", "--storage-type", "object", "--id", "host-1", "--storage-id", "oss-1", "--network-addr-for-write-data", "internal_endpoint", "--network-addr-for-read-data", "public_endpoint", "--output", "json")
			if preview {
				args = append(args, "--preview-request")
			}
			var out, logs bytes.Buffer
			if err := Execute(args, &out, &logs); err != nil {
				t.Fatal(err)
			}
			var payload map[string]interface{}
			if preview {
				if err := json.Unmarshal(out.Bytes(), &payload); err != nil {
					t.Fatal(err)
				}
			} else {
				select {
				case payload = <-posted:
				default:
					t.Fatal("configuration was not created")
				}
				if !strings.Contains(out.String(), `"config-1"`) {
					t.Fatalf("missing config ID: %s", out.String())
				}
			}
			row := payload["batch_create"].([]interface{})[0].(map[string]interface{})
			metadata := row["metadata"].(map[string]interface{})
			mapper := metadata["disk_volume_mapper"].([]interface{})[0].(map[string]interface{})
			if row["migration_id"] != "host-1" || metadata["storage_id"] != "oss-1" || metadata["cloud_type"] != "generalstorage" || metadata["storage_type"] != "objectstorage" ||
				metadata["network_addr_for_write_data"] != "internal_endpoint" || metadata["network_addr_for_read_data"] != "public_endpoint" ||
				metadata["cloud_account_id"] != nil || mapper["pool_id"] != "pool-1" || mapper["target_disk"] != nil || mapper["is_boot_disk"] != true {
				t.Fatalf("invalid object storage payload: %v", payload)
			}
		})
	}
}

func TestHostBootConfigRejectsFlagsForOtherStorageType(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, test := range []struct{ storageType, flag, value, want string }{
		{"object", "--disk-map", "disk-1=/dev/vda", "only for --storage-type block"},
		{"object", "--boot-disk-id", "disk-1", "only for --storage-type block"},
		{"block", "--network-addr-for-read-data", "internal_endpoint", "only for --storage-type object"},
	} {
		t.Run(test.flag, func(t *testing.T) {
			var out, logs bytes.Buffer
			err := Execute([]string{"host", "boot-config", "apply", "--lang", "en", "--cloud-type", "generalstorage", "--storage-type", test.storageType, test.flag, test.value}, &out, &logs)
			if err == nil || !strings.Contains(err.Error(), test.want) {
				t.Fatalf("expected %q, got %v", test.want, err)
			}
		})
	}
}

func TestHostBootConfigGeneralHelp(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, lang := range []string{"en", "zh_cn", "ja"} {
		var out, logs bytes.Buffer
		if err := Execute([]string{"host", "boot-config", "apply", "--help", "--lang", lang}, &out, &logs); err != nil {
			t.Fatal(err)
		}
		for _, expected := range []string{"--disk-map", "--boot-disk-id", "--cloud-type", "--preview-request", "block / object", "--network-addr-for-write-data", "--network-addr-for-read-data", "hyperbdrctl oss list", "hyperbdrctl transition-host list --storage-type block", "hyperbdrctl transition-host disks", "hyperbdrctl host boot-config get", "--storage-type block --help", "--storage-type object --help"} {
			if !strings.Contains(out.String(), expected) {
				t.Errorf("%s help missing %q: %s", lang, expected, out.String())
			}
		}
		for _, removed := range []string{"--cloud-account-id", "--target-platform", "common-gateway"} {
			if strings.Contains(out.String(), removed) {
				t.Errorf("%s help should not include %s", lang, removed)
			}
		}
	}
}

func TestHostBootConfigGroupHelpUsesCommandGroupUsage(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, test := range []struct {
		lang, usage, flags, commands, notes string
	}{
		{"en", "Usage: hyperbdrctl host boot-config <command> [flags]", "Flags:", "Commands:", "Usage Notes:"},
		{"zh_cn", "用法: hyperbdrctl host boot-config <命令> [参数]", "参数:", "命令:", "使用说明:"},
		{"ja", "使い方: hyperbdrctl host boot-config <コマンド> [フラグ]", "フラグ:", "コマンド:", "使用上の注意:"},
	} {
		t.Run(test.lang, func(t *testing.T) {
			var out, logs bytes.Buffer
			if err := Execute([]string{"host", "boot-config", "--help", "--lang", test.lang}, &out, &logs); err != nil {
				t.Fatal(err)
			}
			help := out.String()
			for _, want := range []string{test.usage, test.flags, test.commands, test.notes, "apply", "get", "update"} {
				if !strings.Contains(help, want) {
					t.Errorf("%s help missing %q:\n%s", test.lang, want, help)
				}
			}
			if strings.Contains(help, "host boot-config [flags]") {
				t.Errorf("%s help still uses leaf-command usage:\n%s", test.lang, help)
			}
		})
	}
}

func TestHostBootConfigGeneralHelpByStorageType(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, lang := range []struct{ name, required string }{{"en", "(required)"}, {"zh_cn", "（必须）"}, {"ja", "(必須)"}} {
		for _, test := range []struct {
			storage   string
			want, ban []string
		}{
			{"block", []string{"--disk-map", "--boot-disk-id", "hyperbdrctl transition-host list --storage-type block", "hyperbdrctl transition-host disks", "--storage-id <gateway_id>"}, []string{"--network-addr-for-read-data", "--network-addr-for-write-data", "hyperbdrctl oss list", "--storage-type object"}},
			{"object", []string{"--network-addr-for-read-data", "--network-addr-for-write-data", "hyperbdrctl oss list", "--storage-id <object_storage_id>", "hyperbdrctl host boot-config update --help"}, []string{"--disk-map", "--boot-disk-id", "hyperbdrctl transition-host disks", "--storage-type block"}},
		} {
			t.Run(lang.name+"/"+test.storage, func(t *testing.T) {
				var out, logs bytes.Buffer
				if err := Execute([]string{"host", "boot-config", "apply", "--cloud-type=generalstorage", "--storage-type", test.storage, "-h", "--lang", lang.name}, &out, &logs); err != nil {
					t.Fatal(err)
				}
				help := out.String()
				for _, want := range append(test.want, "--cloud-type generalstorage --storage-type "+test.storage, "--preview-request", lang.required) {
					if !strings.Contains(help, want) {
						t.Errorf("help missing %q:\n%s", want, help)
					}
				}
				for _, ban := range append(test.ban, "--target-platform", "--cloud-account-id", "common-gateway") {
					if strings.Contains(help, ban) {
						t.Errorf("help includes %q:\n%s", ban, help)
					}
				}
			})
		}
	}
}

func TestHostBootConfigGeneralRejectsUnsupportedSelectors(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, test := range []struct {
		args []string
		want string
	}{
		{[]string{"--target-platform", "general", "--storage-type", "block"}, "flag provided but not defined"},
		{[]string{"--cloud-type", "aliyun", "--storage-type", "block", "--help"}, "Use --cloud-type generalstorage"},
		{[]string{"--cloud-type", "generalstorage", "--storage-type", "invalid", "--help"}, "select --storage-type block or object"},
		{[]string{"--storage-type", "block"}, "Use --cloud-type generalstorage"},
	} {
		var out, logs bytes.Buffer
		args := append([]string{"host", "boot-config", "apply", "--lang", "en"}, test.args...)
		if err := Execute(args, &out, &logs); err == nil || !strings.Contains(err.Error(), test.want) {
			t.Errorf("%v: expected %q, got %v", test.args, test.want, err)
		}
	}
}
