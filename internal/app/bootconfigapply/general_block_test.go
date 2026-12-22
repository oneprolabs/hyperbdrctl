package bootconfigapply

import (
	"encoding/json"
	"errors"
	"net/url"
	"testing"

	"hyperbdr-client/internal/client"
)

func generalBlockFixture(t *testing.T) (*fakeAPI, map[string]interface{}, map[string]interface{}, []interface{}, ApplyInput) {
	t.Helper()
	host := map[string]interface{}{
		"id": "host-1", "os_type": "Linux", "status": "host_register_done",
		"disks": []interface{}{
			map[string]interface{}{"id": "data-disk", "size_gb": 10.0},
			map[string]interface{}{"id": "boot-disk", "size_gb": "5.0", "is_boot_disk": true},
		},
	}
	gateway := map[string]interface{}{
		"uuid": "gateway-1", "apply_type": "generalstorage", "display_name": "test", "volume_proxy_type_name": "S3Block", "status": "available", "available": "online", "in_setting": true,
		"pool": map[string]interface{}{"uuid": "pool-1", "name": "Default", "display_name": "Default"},
	}
	targets := []interface{}{
		map[string]interface{}{"dev_path": "/dev/vda", "dev_size_gb": 100.0},
		map[string]interface{}{"dev_path": "/dev/vdb", "dev_size_gb": "200"},
	}
	api := &fakeAPI{gets: []func(string, url.Values) (client.APIResponse, error){
		func(path string, query url.Values) (client.APIResponse, error) {
			if path != "/api/v2/getHostDetail" || query.Get("host_id") != "host-1" {
				t.Fatalf("unexpected host query: %s %v", path, query)
			}
			return client.APIResponse{Data: host}, nil
		},
		func(path string, query url.Values) (client.APIResponse, error) {
			if path != "/api/v2/getGeneralStorages" || query.Get("apply_type") != "generalstorage" {
				t.Fatalf("unexpected gateway query: %s %v", path, query)
			}
			return client.APIResponse{Data: map[string]interface{}{"general_storages": []interface{}{gateway}}}, nil
		},
		func(path string, query url.Values) (client.APIResponse, error) {
			if path != "/api/v2/getGeneralStorageDisks" || query.Get("storage_id") != "gateway-1" {
				t.Fatalf("unexpected disk query: %s %v", path, query)
			}
			return client.APIResponse{Data: map[string]interface{}{"disks": targets}}, nil
		},
	}}
	input := ApplyInput{HostID: "host-1", GeneralBlock: &GeneralBlockInput{
		StorageID: "gateway-1", DiskMap: map[string]string{"boot-disk": "/dev/vda", "data-disk": "/dev/vdb"},
	}}
	return api, host, gateway, targets, input
}

func TestGeneralBlockPrepareBuildsUICompatibleMetadata(t *testing.T) {
	api, _, _, _, input := generalBlockFixture(t)
	prepared, err := NewService(api).PrepareRequest(input)
	if err != nil {
		t.Fatal(err)
	}
	if prepared.Path != "/api/v2/batchBootConfigs" || api.postPath != "" || len(api.gets) != 0 {
		t.Fatalf("unexpected preview requests: %s %s", prepared.Path, api.postPath)
	}
	metadata := prepared.Metadata
	for key, want := range map[string]string{
		"cloud_type": "generalstorage", "storage_type": "generalstorage", "cloud_account_id": "gateway-1", "storage_id": "gateway-1", "system_volume_type_id": "pool-1", "storage_name": "test (S3Block)", "os_type": "Linux",
	} {
		if metadata[key] != want {
			t.Errorf("%s = %v, want %s", key, metadata[key], want)
		}
	}
	mapper := metadata["disk_volume_mapper"].([]map[string]interface{})
	if mapper[0]["disk_id"] != "boot-disk" || mapper[0]["index"] != 0 || mapper[0]["target_disk"] != "/dev/vda" || mapper[0]["is_boot_disk"] != true || mapper[0]["pool_id"] != "pool-1" || mapper[1]["disk_id"] != "data-disk" || mapper[1]["is_boot_disk"] != false {
		t.Fatalf("incorrect mapper: %v", mapper)
	}
	repair := mapFromData(metadata["repair_host_mapper"])
	if repair["enable_cloud_init"] != "1" || repair["enable_inject_driver"] != "1" || repair["enable_repair_fs"] != "1" || repair["enable_dhcp_mode"] != "1" || repair["os_display_name"] != "auto_check" {
		t.Fatalf("incorrect repair defaults: %v", repair)
	}
	if _, found := metadata["nics"]; found {
		t.Fatal("generic network enrichment should not run")
	}
}

func TestGeneralBlockRejectsUnsafeRequestsWithoutWrites(t *testing.T) {
	for _, test := range []struct{ name, key string }{
		{"undersized", "undersized"}, {"duplicate", "duplicate_disk"}, {"absent", "target_disk"}, {"offline", "gateway_state"}, {"in use", "gateway_state"}, {"reserved", "gateway_state"}, {"unknown source", "disk_coverage"}, {"ambiguous boot", "boot_disk"}, {"already synced", "host_state"},
	} {
		t.Run(test.name, func(t *testing.T) {
			api, host, gateway, targets, input := generalBlockFixture(t)
			switch test.name {
			case "undersized":
				targets[0].(map[string]interface{})["dev_size_gb"] = "2"
			case "duplicate":
				input.GeneralBlock.DiskMap["data-disk"] = "/dev/vda"
			case "absent":
				input.GeneralBlock.DiskMap["data-disk"] = "/dev/vdc"
			case "offline":
				gateway["available"] = "offline"
			case "in use":
				gateway["in_use"] = true
			case "reserved":
				gateway["status"] = "attached"
			case "unknown source":
				delete(input.GeneralBlock.DiskMap, "data-disk")
				input.GeneralBlock.DiskMap["other-disk"] = "/dev/vdb"
			case "ambiguous boot":
				host["disks"].([]interface{})[0].(map[string]interface{})["is_boot_disk"] = true
			case "already synced":
				host["status"] = "host_sync_done"
			}
			_, err := NewService(api).Apply(input)
			var configErr *GeneralConfigError
			if !errors.As(err, &configErr) || configErr.Key != test.key || api.postPath != "" {
				t.Fatalf("expected %q without writes; got %v (POST %q)", test.key, err, api.postPath)
			}
		})
	}
}

func TestGeneralBlockUpdatesInPlaceAndKeepsExistingAdvancedFields(t *testing.T) {
	api, _, _, _, input := generalBlockFixture(t)
	initial, err := NewService(api).PrepareRequest(input)
	if err != nil {
		t.Fatal(err)
	}
	var current map[string]interface{}
	encoded, _ := json.Marshal(initial.Metadata)
	if err := json.Unmarshal(encoded, &current); err != nil {
		t.Fatal(err)
	}
	current["repair_host_mapper"] = map[string]interface{}{"enable_dhcp_mode": "0", "other": true}
	for _, test := range []string{"no-op", "changed disk", "different mode"} {
		t.Run(test, func(t *testing.T) {
			api, host, gateway, _, input := generalBlockFixture(t)
			host["boot_config_id"] = "config-1"
			gateway["status"] = "attached"
			fixture := cloneMap(current)
			switch test {
			case "changed disk":
				input.GeneralBlock.DiskMap["boot-disk"], input.GeneralBlock.DiskMap["data-disk"] = "/dev/vdb", "/dev/vda"
			case "different mode":
				fixture["storage_type"] = "objectstorage"
			}
			api.posts = []func(string, interface{}) (client.APIResponse, error){
				func(path string, _ interface{}) (client.APIResponse, error) {
					if path != "/api/v2/batchGetBootConfigs" {
						t.Fatalf("unexpected config lookup: %s", path)
					}
					return client.APIResponse{Data: map[string]interface{}{"boot_configs": []interface{}{map[string]interface{}{"metadata": fixture}}}}, nil
				},
			}
			result, err := NewService(api).Apply(input)
			if test == "different mode" {
				if err == nil || api.postPath != "/api/v2/batchGetBootConfigs" {
					t.Fatalf("expected no write; got %v and %s", err, api.postPath)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if test == "no-op" {
				if !result.NoOp || api.postPath != "/api/v2/batchGetBootConfigs" {
					t.Fatal("identical request should not write")
				}
				return
			}
			if api.postPath != "/api/v2/batchUpdateBootConfigs" || result.NoOp || result.BootConfigID != "config-1" {
				t.Fatalf("expected in-place update, got %s %+v", api.postPath, result)
			}
			update := api.postBody.(map[string]interface{})["batch_update"].([]map[string]interface{})[0]
			diff := update["metadata"].(map[string]interface{})
			if len(diff) != 2 || diff["storage_id"] != "gateway-1" || diff["disk_volume_mapper"] == nil {
				t.Fatalf("unexpected update fields: %v", diff)
			}
		})
	}
}
