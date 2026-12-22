package bootconfigapply

import (
	"errors"
	"net/url"
	"reflect"
	"testing"

	"hyperbdr-client/internal/client"
)

func generalObjectFixture(t *testing.T) (*fakeAPI, map[string]interface{}, map[string]interface{}, ApplyInput) {
	t.Helper()
	host := map[string]interface{}{
		"id": "host-1", "status": "host_register_done",
		"disks": []interface{}{
			map[string]interface{}{"id": "data-disk"},
			map[string]interface{}{"id": "boot-disk", "is_boot_disk": true},
		},
	}
	storage := map[string]interface{}{
		"uuid": "oss-1", "type": "objectstorage", "status": "available", "display_name": "Custom S3",
		"config": map[string]interface{}{
			"bucket_name": "backup", "public_endpoint": "public.example:9001", "internal_endpoint": "private.example:9001",
			"auth_cert": "not-for-boot-config",
		},
		"storage_pools": []interface{}{
			map[string]interface{}{"uuid": "pool-1", "name": "backup", "status": "available"},
			map[string]interface{}{"uuid": "pool-2", "name": "different-pool", "status": "available"},
		},
	}
	api := &fakeAPI{gets: []func(string, url.Values) (client.APIResponse, error){
		func(path string, query url.Values) (client.APIResponse, error) {
			if path != "/api/v2/getHostDetail" || query.Get("host_id") != "host-1" {
				t.Fatalf("unexpected host query: %s %v", path, query)
			}
			return client.APIResponse{Data: host}, nil
		},
		func(path string, query url.Values) (client.APIResponse, error) {
			if path != "/api/v2/getStorageDetailInfo" || query.Get("storage_id") != "oss-1" {
				t.Fatalf("unexpected storage query: %s %v", path, query)
			}
			return client.APIResponse{Data: map[string]interface{}{"storage": storage}}, nil
		},
	}}
	return api, host, storage, ApplyInput{HostID: "host-1", GeneralObject: &GeneralObjectInput{StorageID: "oss-1", Language: "zh_cn"}}
}

func TestGeneralObjectPreviewMatchesConsoleConfiguration(t *testing.T) {
	api, _, _, input := generalObjectFixture(t)
	prepared, err := NewService(api).PrepareRequest(input)
	if err != nil {
		t.Fatal(err)
	}
	if prepared.Path != "/api/v2/batchBootConfigs" || api.postPath != "" || len(api.gets) != 0 {
		t.Fatalf("unexpected preview requests: %s %s", prepared.Path, api.postPath)
	}
	metadata := prepared.Metadata
	for key, value := range map[string]string{
		"cloud_type": "generalstorage", "cloud_type_name": "通用平台", "storage_type": "objectstorage",
		"storage_id": "oss-1", "storage_name": "Custom S3(backup)",
		"network_addr_for_write_data": "public_endpoint", "network_addr_for_write_data_name": "public.example:9001(公网)",
		"network_addr_for_read_data": "internal_endpoint", "network_addr_for_read_data_name": "private.example:9001(内网)",
	} {
		if metadata[key] != value {
			t.Errorf("%s = %v, want %s", key, metadata[key], value)
		}
	}
	for _, key := range []string{"cloud_account_id", "system_volume_type_id", "nics", "config", "auth_cert", "os_type"} {
		if _, exists := metadata[key]; exists {
			t.Errorf("unexpected %s in object storage metadata", key)
		}
	}
	wantMapper := []map[string]interface{}{
		{"index": 0, "disk_id": "data-disk", "pool_id": "pool-1", "pool_name": "backup", "is_boot_disk": false},
		{"index": 1, "disk_id": "boot-disk", "pool_id": "pool-1", "pool_name": "backup", "is_boot_disk": true},
	}
	if !reflect.DeepEqual(metadata["disk_volume_mapper"], wantMapper) || !reflect.DeepEqual(metadata["repair_host_mapper"], generalRepairDefaults()) {
		t.Fatalf("unexpected object storage metadata: %v", metadata)
	}
}

func TestGeneralObjectRejectsInvalidConfigurationWithoutWrites(t *testing.T) {
	for _, test := range []struct {
		name, key string
		change    func(map[string]interface{}, map[string]interface{}, *GeneralObjectInput)
	}{
		{"missing storage ID", "object_required", func(_, _ map[string]interface{}, input *GeneralObjectInput) { input.StorageID = "" }},
		{"invalid selector", "object_selector", func(_, _ map[string]interface{}, input *GeneralObjectInput) { input.ReadNetwork = "invalid" }},
		{"already prepared", "host_state", func(host, _ map[string]interface{}, _ *GeneralObjectInput) { host["is_prepared"] = true }},
		{"wrong storage ID", "object_storage", func(_, storage map[string]interface{}, _ *GeneralObjectInput) { storage["uuid"] = "different-id" }},
		{"not a bucket", "object_storage", func(_, storage map[string]interface{}, _ *GeneralObjectInput) { storage["type"] = "generalstorage" }},
		{"unavailable bucket", "object_storage", func(_, storage map[string]interface{}, _ *GeneralObjectInput) { storage["status"] = "creating" }},
		{"no pool", "object_pool", func(_, storage map[string]interface{}, _ *GeneralObjectInput) { delete(storage, "storage_pools") }},
		{"no endpoint", "object_endpoint", func(_, storage map[string]interface{}, _ *GeneralObjectInput) {
			delete(mapFromData(storage["config"]), "internal_endpoint")
		}},
		{"no disks", "object_disks", func(host, _ map[string]interface{}, _ *GeneralObjectInput) { delete(host, "disks") }},
	} {
		t.Run(test.name, func(t *testing.T) {
			api, host, storage, input := generalObjectFixture(t)
			test.change(host, storage, input.GeneralObject)
			_, err := NewService(api).Apply(input)
			var configErr *GeneralConfigError
			if !errors.As(err, &configErr) || configErr.Key != test.key || api.postPath != "" {
				t.Fatalf("expected %s without writing; got %v and POST %s", test.key, err, api.postPath)
			}
		})
	}
}

func TestGeneralObjectOnlyUpdatesSelectedNetworksOnExistingConfiguration(t *testing.T) {
	for _, name := range []string{"no-op", "change read network", "different bucket", "different mode", "removed pool"} {
		t.Run(name, func(t *testing.T) {
			api, host, storage, input := generalObjectFixture(t)
			host["boot_config_id"] = "config-1"
			input.GeneralObject.Language = "en"
			current := map[string]interface{}{
				"cloud_type": "generalstorage", "storage_type": "objectstorage", "storage_id": "oss-1", "storage_name": "Custom S3(backup)",
				objectWriteKey: internalEndpoint, objectWriteKey + "_name": "private.example:9001(内网)",
				objectReadKey: internalEndpoint, objectReadKey + "_name": "private.example:9001(内网)",
				"disk_volume_mapper": []interface{}{map[string]interface{}{"pool_id": "pool-2"}},
				"repair_host_mapper": map[string]interface{}{"enable_dhcp_mode": "0"},
			}
			wantError := ""
			switch name {
			case "change read network":
				input.GeneralObject.ReadNetwork = publicEndpoint
			case "different bucket":
				current["storage_id"] = "oss-2"
				wantError = "existing"
			case "different mode":
				current["storage_type"] = generalStorageType
				wantError = "existing"
			case "removed pool":
				storage["storage_pools"] = storage["storage_pools"].([]interface{})[:1]
				wantError = "object_pool"
			}
			api.posts = []func(string, interface{}) (client.APIResponse, error){
				func(path string, body interface{}) (client.APIResponse, error) {
					lookup := body.(map[string]interface{})["batch_get"].([]map[string]interface{})[0]
					if path != "/api/v2/batchGetBootConfigs" || lookup["id"] != "config-1" {
						t.Fatalf("unexpected config lookup: %s %v", path, body)
					}
					return client.APIResponse{Data: map[string]interface{}{"boot_configs": []interface{}{map[string]interface{}{"metadata": current}}}}, nil
				},
			}
			result, err := NewService(api).Apply(input)
			if wantError != "" {
				var configErr *GeneralConfigError
				if !errors.As(err, &configErr) || configErr.Key != wantError || api.postPath != "/api/v2/batchGetBootConfigs" {
					t.Fatalf("expected %s without writing, got %v and POST %s", wantError, err, api.postPath)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if name == "no-op" {
				if !result.NoOp || api.postPath != "/api/v2/batchGetBootConfigs" {
					t.Fatalf("unchanged configuration should not write: %+v %s", result, api.postPath)
				}
				return
			}
			if api.postPath != "/api/v2/batchUpdateBootConfigs" || result.BootConfigID != "config-1" {
				t.Fatalf("expected an in-place update: %+v %s", result, api.postPath)
			}
			row := api.postBody.(map[string]interface{})["batch_update"].([]map[string]interface{})[0]
			want := map[string]interface{}{objectReadKey: publicEndpoint, objectReadKey + "_name": "public.example:9001(Public Network)"}
			if !reflect.DeepEqual(row["metadata"], want) {
				t.Fatalf("unexpected fields in update: %v", row)
			}
		})
	}
}
