package blockstoragecreate

import "testing"

func TestDriverControlNetworkDefaultsAndOverrides(t *testing.T) {
	cases := []struct {
		name    string
		fetcher Fetcher
		spec    Spec
	}{
		{"aliyun", aliyunFetcher{}, Spec{CloudType: "aliyun_bs", RegionID: "cn-beijing"}},
		{"tencent", &tencentGatewayFetcher{}, Spec{CloudType: "tencent_bs", RegionID: "ap-beijing"}},
		{"openstack", minimumFlavorOpenStackFetcher{flavors: []map[string]interface{}{
			{"id": "flavor-1", "name": "2C4G", "vcpus": 2, "ram": 4096},
		}}, Spec{CloudType: "openstack"}},
		{"generic", noopFetcher{}, Spec{CloudType: "custom_bs"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			for _, mode := range []string{"", "floating_ip_with_hg_proxy", "fixed_ip_without_proxy", "floating_ip_without_proxy"} {
				t.Run("mode="+mode, func(t *testing.T) {
					spec := tc.spec
					spec.CloudAccountID = "account-1"
					spec.HDControlNetwork = mode
					spec.HGControlNetwork = "fixed_ip_without_proxy"
					spec.HGDataNetwork = "floating_ip_without_proxy"
					_, body, err := BuildRequest(tc.fetcher, spec)
					if err != nil {
						t.Fatal(err)
					}
					metadata := body["create_storage"].(map[string]interface{})["metadata"].(map[string]interface{})
					want := mode
					if want == "" {
						want = "fixed_ip_with_hg_proxy"
					}
					if metadata["hd_control_network"] != want || metadata["hd_control_network_name"] != aliyunDriverAdaptNetworkModeName(want) {
						t.Fatalf("driver network = %#v / %#v, want %q", metadata["hd_control_network"], metadata["hd_control_network_name"], want)
					}
					if metadata["hg_control_network"] != spec.HGControlNetwork || metadata["hg_data_network"] != spec.HGDataNetwork {
						t.Fatal("driver preference changed gateway control/data networking")
					}
				})
			}
		})
	}
}
