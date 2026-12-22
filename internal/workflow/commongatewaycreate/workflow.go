package commongatewaycreate

import (
	"fmt"
	"strconv"
	"strings"
)

const (
	StorageTypeBlock  = "block"
	StorageTypeObject = "object"

	InstallMethodConsoleToHost = "console-to-host"
	InstallMethodHostToConsole = "host-to-console"
)

type Spec struct {
	DisplayName     string
	StorageType     string
	InstallMethod   string
	Host            string
	Port            string
	AuthType        string
	Username        string
	Password        string
	PrivateKey      string
	VolumeProxyType string
}

type PreparedRequest struct {
	Path string
	Body map[string]interface{}
}

func BuildRequest(spec Spec) (PreparedRequest, error) {
	spec.StorageType = normalizeStorageType(spec.StorageType)
	spec.InstallMethod = normalizeInstallMethod(spec.InstallMethod)
	if spec.StorageType == "" {
		return PreparedRequest{}, fmt.Errorf("storage-type must be block or object")
	}
	if spec.InstallMethod == "" {
		return PreparedRequest{}, fmt.Errorf("install-method must be console-to-host or host-to-console")
	}
	if spec.InstallMethod == InstallMethodHostToConsole {
		return PreparedRequest{}, fmt.Errorf("host-to-console installation does not submit a create request; use install-command")
	}
	if strings.TrimSpace(spec.Host) == "" {
		return PreparedRequest{}, fmt.Errorf("host is required")
	}
	if strings.TrimSpace(spec.Port) == "" {
		spec.Port = "10729"
	}
	port, err := strconv.Atoi(spec.Port)
	if err != nil || port < 1 || port > 65535 {
		return PreparedRequest{}, fmt.Errorf("port must be between 1 and 65535")
	}
	if strings.TrimSpace(spec.AuthType) == "" {
		spec.AuthType = "password"
	}
	if spec.AuthType != "password" && spec.AuthType != "key" {
		return PreparedRequest{}, fmt.Errorf("auth-method must be password or key")
	}
	if strings.TrimSpace(spec.Username) == "" {
		return PreparedRequest{}, fmt.Errorf("username is required")
	}
	if spec.AuthType == "password" && strings.TrimSpace(spec.Password) == "" {
		return PreparedRequest{}, fmt.Errorf("password is required")
	}
	if spec.AuthType == "key" && strings.TrimSpace(spec.PrivateKey) == "" {
		return PreparedRequest{}, fmt.Errorf("private-key is required")
	}
	if (spec.AuthType == "key" && spec.Password != "") || (spec.AuthType == "password" && spec.PrivateKey != "") {
		return PreparedRequest{}, fmt.Errorf("provide only the credential for the selected auth-method")
	}

	if spec.VolumeProxyType != "" && (spec.StorageType != StorageTypeBlock || spec.VolumeProxyType != "s3") {
		return PreparedRequest{}, fmt.Errorf("volume-proxy-type supports only s3 for block storage")
	}
	config := map[string]interface{}{
		"cloud_type": "GeneralStorage",
		"auth_type":  spec.AuthType,
		"auth_key":   spec.Username,
		"auth_url":   spec.Host,
		"port":       spec.Port,
		"driver_fix": nil,
	}
	if spec.AuthType == "key" {
		config["auth_cert"] = spec.PrivateKey
	} else {
		config["auth_cert"] = spec.Password
	}
	metadata := map[string]interface{}{"driver_name": "GeneralStorage"}
	applyType := "objectstorage"
	if spec.StorageType == StorageTypeBlock {
		applyType = "generalstorage"
		metadata["volume_proxy_type"] = "s3"
	}

	return PreparedRequest{
		Path: "/hypermotion/v1/targets",
		Body: map[string]interface{}{
			"display_name": spec.DisplayName,
			"apply_type":   applyType,
			"config":       config,
			"metadata":     metadata,
			"type":         "general",
			"pre_check":    nil,
		},
	}, nil
}

func normalizeStorageType(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "block", "generalstorage", "general_storage":
		return StorageTypeBlock
	case "object", "objectstorage", "object_storage":
		return StorageTypeObject
	default:
		return ""
	}
}

func normalizeInstallMethod(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "console-to-host", "consolehost", "console_host":
		return InstallMethodConsoleToHost
	case "host-to-console", "hostconsole", "host_console":
		return InstallMethodHostToConsole
	default:
		return ""
	}
}
