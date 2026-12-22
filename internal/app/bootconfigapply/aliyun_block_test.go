package bootconfigapply

import (
	"net/url"
	"testing"

	"hyperbdr-client/internal/client"
)

func TestAliyunBlockConsoleMetadataUsesRecoveryFlavorAndGatewayLabel(t *testing.T) {
	api := &fakeAPI{gets: []func(string, url.Values) (client.APIResponse, error){
		func(path string, q url.Values) (client.APIResponse, error) {
			if path != "/api/v3/getCloudInfo" || q.Get("storage_type") != "HyperGate" ||
				q.Get("fetch_res") != "flavors" || q.Get("flavor_id") != "recovery-2c2g" ||
				q.Get("cloud_account_id") != "account" {
				t.Fatalf("unexpected recovery query: %s %v", path, q)
			}
			return client.APIResponse{Data: map[string]interface{}{"cloud_info": map[string]interface{}{
				"flavors": []interface{}{map[string]interface{}{
					"id": "recovery-2c2g", "name": "Recovery 2C2G", "vcpus": 2, "ram": 2,
				}},
			}}}, nil
		},
	}}
	m := map[string]interface{}{
		"cloud_account_id": "account", "cloud_type": "aliyun_bs",
		"flavor_id": "recovery-2c2g", "volume_type_id": "cloud_ssd",
	}
	err := aliyunBlockApplyDriver.Enrich(NewService(api), &applyDriverSpec{
		HostID: "host", Metadata: m,
		StorageInfo: storageDefaults{
			StorageDisplayName: "Current Gateway", ZoneID: "zone",
			GatewayFlavorID: "gateway-2c4g", GatewayFlavorName: "Gateway 2C4G",
			PoolByVolumeType: map[string]poolRef{
				"cloud_ssd": {ID: "new-ssd-pool", Name: "cloud_ssd", DisplayName: "Standard SSD"},
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]interface{}{
		"storage_name": "Current Gateway", "flavor_name": "Recovery 2C2G",
		"flavor_vcpus": 2, "flavor_ram": 2, "default_pool_id": "new-ssd-pool",
		"default_pool_name": "cloud_ssd", "default_volume_type_id": "cloud_ssd",
		"default_volume_type_display_name": "Standard SSD",
		"flavors":                          "recovery-2c2g", "flavor_id_storage": "gateway-2c4g",
		"flavor_name_storage": "Gateway 2C4G",
		"volume_type_name":    "cloud_ssd", "volume_type_display_name": "Standard SSD",
	} {
		if m[key] != want {
			t.Errorf("%s = %v, want %v", key, m[key], want)
		}
	}
	if len(api.gets) != 0 || api.postPath != "" {
		t.Fatal("expected only the selected recovery catalog read")
	}
}

func TestAliyunBlockFlavorMetadataRejectsMissingCatalogCapacity(t *testing.T) {
	for _, row := range []map[string]interface{}{
		nil,
		{"id": "recovery", "vcpus": 2},
		{"id": "recovery", "vcpus": 2, "ram": 0},
	} {
		api := &fakeAPI{gets: []func(string, url.Values) (client.APIResponse, error){
			func(string, url.Values) (client.APIResponse, error) {
				rows := []interface{}{}
				if row != nil {
					rows = append(rows, row)
				}
				return client.APIResponse{Data: map[string]interface{}{
					"cloud_info": map[string]interface{}{"flavors": rows},
				}}, nil
			},
		}}
		m := map[string]interface{}{"cloud_account_id": "account", "cloud_type": "aliyun_bs", "flavor_id": "recovery"}
		if err := NewService(api).enrichAliyunBlockFlavorMetadata("host", m); err == nil {
			t.Fatalf("accepted incomplete flavor: %v", row)
		}
		if api.postPath != "" {
			t.Fatal("incomplete metadata must not be submitted")
		}
	}
}

func TestAliyunBlockMetadataPreservesExplicitValues(t *testing.T) {
	api := &fakeAPI{}
	m := map[string]interface{}{
		"cloud_account_id": "account", "flavor_id": "selected", "flavor_name": "Selected",
		"flavor_vcpus": "4", "flavor_ram": "8", "storage_name": "Custom label",
		"volume_type_id": "cloud_ssd", "default_pool_id": "explicit-pool",
		"flavors": "id-selected", "flavor_id_storage": "explicit-gateway",
		"flavor_name_storage": "Explicit gateway",
	}
	applyAliyunBlockStorageDefaults(m, storageDefaults{
		StorageDisplayName: "Gateway",
		PoolByVolumeType:   map[string]poolRef{"cloud_ssd": {ID: "ssd-pool", Name: "cloud_ssd"}},
		GatewayFlavorID:    "discovered-gateway", GatewayFlavorName: "Discovered gateway",
	})
	if err := NewService(api).enrichAliyunBlockFlavorMetadata("host", m); err != nil {
		t.Fatal(err)
	}
	if m["flavor_vcpus"] != "4" || m["flavor_ram"] != "8" ||
		m["storage_name"] != "Custom label" || m["default_pool_id"] != "explicit-pool" ||
		m["flavors"] != "id-selected" || m["flavor_id_storage"] != "explicit-gateway" ||
		m["flavor_name_storage"] != "Explicit gateway" || api.getPath != "" {
		t.Fatalf("explicit metadata changed: %v", m)
	}
}

func TestAliyunBlockPreparedRequestIncludesConsoleMetadata(t *testing.T) {
	for _, update := range []bool{false, true} {
		name := "create"
		if update {
			name = "update"
		}
		t.Run(name, func(t *testing.T) {
			api := &fakeAPI{gets: []func(string, url.Values) (client.APIResponse, error){
				func(string, url.Values) (client.APIResponse, error) {
					return client.APIResponse{Data: map[string]interface{}{"cloud_type": "aliyun_bs"}}, nil
				},
				func(string, url.Values) (client.APIResponse, error) {
					return client.APIResponse{Data: map[string]interface{}{
						"cloud_type": "aliyun_bs", "type": "HyperGate", "display_name": "New Gateway",
						"metadata": map[string]interface{}{"flavor_id": "gateway", "flavor_name": "Gateway 2C4G"},
						"storage_pools": []interface{}{
							map[string]interface{}{"uuid": "ssd-pool", "name": "cloud_ssd"},
						},
					}}, nil
				},
				func(string, url.Values) (client.APIResponse, error) {
					host := map[string]interface{}{"id": "host", "disks": []interface{}{
						map[string]interface{}{"id": "boot", "is_boot_disk": true},
						map[string]interface{}{"id": "data", "is_boot_disk": false},
					}}
					if update {
						host["boot_config_id"] = "existing-config"
					}
					return client.APIResponse{Data: host}, nil
				},
				func(path string, q url.Values) (client.APIResponse, error) {
					if path != "/api/v3/getCloudInfo" || q.Get("fetch_res") != "flavors" {
						t.Fatalf("unexpected request: %s %v", path, q)
					}
					return client.APIResponse{Data: map[string]interface{}{"cloud_info": map[string]interface{}{
						"flavors": []interface{}{map[string]interface{}{
							"id": "recovery", "name": "Recovery 2C2G", "vcpus": 2, "ram_GB": 2,
						}},
					}}}, nil
				},
			}}
			if update {
				api.posts = append(api.posts, func(path string, _ interface{}) (client.APIResponse, error) {
					if path != "/api/v2/batchGetBootConfigs" {
						t.Fatalf("unexpected write during preview: %s", path)
					}
					return client.APIResponse{Data: map[string]interface{}{
						"boot_configs": []interface{}{map[string]interface{}{
							"id": "existing-config", "metadata": map[string]interface{}{"flavor_id": "recovery"},
						}},
					}}, nil
				})
			}
			request, err := NewService(api).PrepareRequest(ApplyInput{
				HostID: "host", Dynamic: map[string]string{
					"cloud_account_id": "account", "cloud_type": "aliyun_bs",
					"storage_id": "gateway", "flavor_id": "recovery", "volume_type_id": "cloud_ssd",
				},
			})
			if err != nil {
				t.Fatal(err)
			}
			body := request.Body
			key := "batch_create"
			if update {
				key = "batch_update"
			}
			row := body[key].([]map[string]interface{})[0]
			metadata := row["metadata"].(map[string]interface{})
			if metadata["flavor_vcpus"] != 2 || metadata["flavor_ram"] != 2 ||
				metadata["storage_name"] != "New Gateway" || metadata["default_pool_id"] != "ssd-pool" ||
				metadata["flavors"] != "recovery" || metadata["flavor_id_storage"] != "gateway" ||
				metadata["flavor_name_storage"] != "Gateway 2C4G" {
				t.Fatalf("request omitted console metadata: %v", metadata)
			}
			if row["migration_id"] != "host" || len(api.gets) != 0 || len(api.posts) != 0 ||
				(api.postPath != "" && api.postPath != "/api/v2/batchGetBootConfigs") {
				t.Fatal("unexpected scope, omitted discovery, or write during preview")
			}
			for _, disk := range metadata["disk_volume_mapper"].([]interface{}) {
				if disk.(map[string]interface{})["volume_type_display_name"] != "cloud_ssd" {
					t.Fatal("request omitted the discovered disk display label")
				}
			}
		})
	}
}

func TestAliyunBlockGatewayDescriptorsUseCurrentStorage(t *testing.T) {
	for _, nested := range []bool{false, true} {
		gateway := map[string]interface{}{
			"type": "HyperGate", "name": "Gateway", "display_name": "Current Gateway",
			"flavor_id": "gateway-fallback", "flavor_name": "Fallback 2C4G",
		}
		wantID, wantName := "gateway-fallback", "Fallback 2C4G"
		if nested {
			gateway["metadata"] = map[string]interface{}{"flavor_id": "gateway-live", "flavor_name": "Live 2C4G"}
			wantID, wantName = "gateway-live", "Live 2C4G"
		}
		api := &fakeAPI{gets: []func(string, url.Values) (client.APIResponse, error){
			func(string, url.Values) (client.APIResponse, error) {
				return client.APIResponse{Data: map[string]interface{}{"storage": gateway}}, nil
			},
		}}
		m := map[string]interface{}{"storage_id": "gateway", "flavor_id": "recovery-2c2g"}
		info, err := NewService(api).enrichStorageMetadata(m)
		if err != nil {
			t.Fatal(err)
		}
		applyAliyunBlockStorageDefaults(m, info)
		if m["storage_name"] != "Current Gateway" || m["flavors"] != "recovery-2c2g" ||
			m["flavor_id_storage"] != wantID || m["flavor_name_storage"] != wantName {
			t.Fatalf("gateway and recovery descriptors mixed: %v", m)
		}
	}
}
