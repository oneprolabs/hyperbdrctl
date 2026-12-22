package commongatewaycreate

import "testing"

func TestBuildBlockConsoleToHostRequest(t *testing.T) {
	prepared, err := BuildRequest(Spec{
		DisplayName:   "gateway-1",
		StorageType:   "block",
		InstallMethod: "console-to-host",
		Host:          "192.0.2.10",
		Username:      "root",
		Password:      "password",
	})
	if err != nil {
		t.Fatal(err)
	}
	if prepared.Path != "/hypermotion/v1/targets" {
		t.Fatalf("path=%q", prepared.Path)
	}
	if prepared.Body["apply_type"] != "generalstorage" || prepared.Body["type"] != "general" {
		t.Fatalf("body=%#v", prepared.Body)
	}
	metadata := prepared.Body["metadata"].(map[string]interface{})
	if metadata["volume_proxy_type"] != "s3" {
		t.Fatalf("metadata=%#v", metadata)
	}
}

func TestBuildObjectRequestOmitsBlockProxy(t *testing.T) {
	prepared, err := BuildRequest(Spec{
		StorageType:   "object",
		InstallMethod: "console-to-host",
		Host:          "192.0.2.10",
		Username:      "root",
		Password:      "password",
	})
	if err != nil {
		t.Fatal(err)
	}
	if prepared.Body["apply_type"] != "objectstorage" {
		t.Fatalf("body=%#v", prepared.Body)
	}
	metadata := prepared.Body["metadata"].(map[string]interface{})
	if _, ok := metadata["volume_proxy_type"]; ok {
		t.Fatalf("object metadata unexpectedly contains volume_proxy_type: %#v", metadata)
	}
}

func TestBuildHostToConsoleRejectsCreate(t *testing.T) {
	_, err := BuildRequest(Spec{StorageType: "block", InstallMethod: "host-to-console"})
	if err == nil {
		t.Fatal("expected host-to-console create to be rejected")
	}
}
