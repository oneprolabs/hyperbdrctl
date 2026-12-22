package bootconfigapply

import (
	"fmt"
	"strings"

	"hyperbdr-client/internal/i18n"
)

const generalStorageType = "generalstorage"

type GeneralConfigError struct {
	Key  string
	Args []interface{}
}

func (err *GeneralConfigError) Error() string { return err.Localize(i18n.New("en")) }

func (err *GeneralConfigError) Localize(loc i18n.Localizer) string {
	return fmt.Sprintf(loc.T("error.boot_config.general."+err.Key), err.Args...)
}

func generalConfigError(key string, args ...interface{}) error {
	return &GeneralConfigError{Key: key, Args: args}
}

func (s Service) generalConfigHost(hostID, storageType, storageID string) (hostDetail, map[string]interface{}, error) {
	host, err := s.hostDetail(hostID)
	if err != nil {
		return hostDetail{}, nil, err
	}
	if mapStringValue(host.Data["id"]) != hostID || mapStringValue(host.Data["status"]) != "host_register_done" || mapBoolValue(host.Data["is_prepared"]) {
		return hostDetail{}, nil, generalConfigError("host_state", hostID)
	}
	if host.BootConfigID == "" {
		return host, nil, nil
	}
	current, err := s.bootConfigMetadata(host.BootConfigID)
	if err != nil {
		return hostDetail{}, nil, err
	}
	if !strings.EqualFold(mapStringValue(current["cloud_type"]), generalStorageType) ||
		!strings.EqualFold(mapStringValue(current["storage_type"]), storageType) ||
		mapStringValue(current["storage_id"]) != storageID {
		return hostDetail{}, nil, generalConfigError("existing")
	}
	return host, current, nil
}

func generalRepairDefaults() map[string]interface{} {
	return map[string]interface{}{
		"enable_inject_driver": "1",
		"enable_repair_fs":     "1",
		"enable_dhcp_mode":     "1",
		"enable_cloud_init":    "1",
		"os_display_name":      "auto_check",
	}
}
