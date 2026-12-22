package commands

import "testing"

func TestParseGatewayDriverControlNetwork(t *testing.T) {
	for _, mode := range []string{"", "floating_ip_with_hg_proxy", "fixed_ip_without_proxy"} {
		args := []string{}
		if mode != "" {
			args = append(args, "--hd-control-network", mode)
		}
		parsed, err := parseBlockStorageCreateArgs("cloud-sync-gateway create", args)
		if err != nil {
			t.Fatal(err)
		}
		want := mode
		if want == "" {
			want = "fixed_ip_with_hg_proxy"
		}
		if parsed.spec.HDControlNetwork != want {
			t.Fatalf("driver network = %q, want %q", parsed.spec.HDControlNetwork, want)
		}
	}
}
