package bootconfigapply

import (
	"fmt"
	"math"
	"path"
	"strconv"
	"strings"

	"hyperbdr-client/internal/app/commongateway"
)

type GeneralBlockInput struct {
	StorageID  string
	DiskMap    map[string]string
	BootDiskID string
}

func (s Service) prepareGeneralBlock(hostID string, input GeneralBlockInput) (PreparedRequest, error) {
	if strings.TrimSpace(hostID) == "" || strings.TrimSpace(input.StorageID) == "" || len(input.DiskMap) == 0 {
		return PreparedRequest{}, generalConfigError("required")
	}
	hostInfo, current, err := s.generalConfigHost(hostID, generalStorageType, input.StorageID)
	if err != nil {
		return PreparedRequest{}, err
	}

	source, err := generalBlockSourceDisks(hostInfo.Data, input)
	if err != nil {
		return PreparedRequest{}, err
	}
	gateways := commongateway.NewQueries(s.api)
	gateway, err := gateways.Lookup(input.StorageID, "block")
	if err != nil {
		return PreparedRequest{}, err
	}
	status := mapStringValue(gateway["status"])
	if mapStringValue(gateway["available"]) != "online" || mapBoolValue(gateway["in_use"]) ||
		mapBoolValue(gateway["completed"]) || (status != "available" && !(status == "attached" && current != nil)) {
		return PreparedRequest{}, generalConfigError("gateway_state", input.StorageID)
	}
	pool := mapFromData(gateway["pool"])
	poolID, poolName := mapStringValue(pool["uuid"]), mapStringValue(pool["name"])
	storageName := mapStringValue(gateway["display_name"])
	if poolID == "" || poolName == "" || storageName == "" {
		return PreparedRequest{}, generalConfigError("gateway_fields", input.StorageID)
	}
	resp, err := gateways.Disks(input.StorageID)
	if err != nil {
		return PreparedRequest{}, err
	}
	if proxyName := mapStringValue(gateway["volume_proxy_type_name"]); proxyName != "" {
		storageName += " (" + proxyName + ")"
	}
	targets := listMaps(responseMap(resp)["disks"])
	diskMapper, err := generalBlockDiskMapper(source, input.DiskMap, targets, poolRef{
		ID: poolID, Name: poolName, DisplayName: firstNonEmptyString(mapStringValue(pool["display_name"]), poolName),
	})
	if err != nil {
		return PreparedRequest{}, err
	}
	metadata := map[string]interface{}{
		"cloud_type":            generalStorageType,
		"storage_type":          generalStorageType,
		"cloud_account_id":      input.StorageID,
		"storage_id":            input.StorageID,
		"storage_name":          storageName,
		"system_volume_type_id": poolID,
		"disk_volume_mapper":    diskMapper,
	}
	osType := firstNonEmptyString(mapStringValue(current["os_type"]), mapStringValue(hostInfo.Data["os_type"]))
	switch strings.ToLower(osType) {
	case "linux", "windows":
		metadata["os_type"] = inferOSFamilyTitle(strings.ToLower(osType))
	default:
		return PreparedRequest{}, generalConfigError("os_type", hostID)
	}
	if current == nil {
		metadata["repair_host_mapper"] = generalRepairDefaults()
	}
	result := prepareBootConfigMutation(hostID, hostInfo.BootConfigID, metadata, current)
	if result.Operation == "update" && !result.NoOp {
		diff := result.Body["batch_update"].([]map[string]interface{})[0]["metadata"].(map[string]interface{})
		if _, changed := diff["disk_volume_mapper"]; changed {
			diff["storage_id"] = input.StorageID
		}
	}
	return result, nil
}

type generalBlockDisk struct {
	id   string
	size float64
}

func generalBlockSourceDisks(data map[string]interface{}, input GeneralBlockInput) ([]generalBlockDisk, error) {
	rows := hostDiskRows(data)
	if len(rows) == 0 || len(rows) != len(input.DiskMap) {
		return nil, generalConfigError("disk_coverage")
	}
	var marked []string
	seen := make(map[string]bool, len(rows))
	disks := make([]generalBlockDisk, 0, len(rows))
	for _, row := range rows {
		diskID := firstNonEmptyString(mapStringValue(row["disk_id"]), mapStringValue(row["id"]), mapStringValue(row["uuid"]))
		if diskID == "" || seen[diskID] || strings.TrimSpace(input.DiskMap[diskID]) == "" {
			return nil, generalConfigError("disk_coverage")
		}
		seen[diskID] = true
		size := diskCapacity(row["size_gb"])
		if size == 0 {
			return nil, generalConfigError("disk_capacity", diskID)
		}
		disks = append(disks, generalBlockDisk{id: diskID, size: size})
		if diskMarkedBootable(row) {
			marked = append(marked, diskID)
		}
	}
	bootID := input.BootDiskID
	if bootID == "" && len(marked) == 1 {
		bootID = marked[0]
	}
	if !seen[bootID] {
		return nil, generalConfigError("boot_disk")
	}
	for index, disk := range disks {
		if disk.id == bootID {
			copy(disks[1:index+1], disks[:index])
			disks[0] = disk
			break
		}
	}
	return disks, nil
}

func generalBlockDiskMapper(source []generalBlockDisk, mapping map[string]string, targets []map[string]interface{}, pool poolRef) ([]map[string]interface{}, error) {
	byPath := make(map[string]float64, len(targets))
	for _, row := range targets {
		device := mapStringValue(row["dev_path"])
		if _, exists := byPath[device]; exists {
			return nil, generalConfigError("target_disk", device)
		}
		byPath[device] = diskCapacity(row["dev_size_gb"])
	}
	mapper := make([]map[string]interface{}, 0, len(source))
	used := make(map[string]bool, len(source))
	for index, disk := range source {
		device := mapping[disk.id]
		if !strings.HasPrefix(device, "/dev/") || len(device) <= len("/dev/") || byPath[device] == 0 {
			return nil, generalConfigError("target_disk", device)
		}
		if used[device] {
			return nil, generalConfigError("duplicate_disk", device)
		}
		used[device] = true
		if byPath[device] < disk.size {
			return nil, generalConfigError("undersized", device, byPath[device], disk.id, disk.size)
		}
		mapper = append(mapper, map[string]interface{}{
			"index":             index,
			"is_boot_disk":      index == 0,
			"disk_id":           disk.id,
			"pool_id":           pool.ID,
			"pool_name":         pool.Name,
			"pool_display_name": pool.DisplayName,
			"target_disk":       device,
			"target_disk_name":  fmt.Sprintf("%s / %g", path.Base(device), byPath[device]),
		})
	}
	return mapper, nil
}

func diskCapacity(value interface{}) float64 {
	size, err := strconv.ParseFloat(strings.TrimSpace(fmt.Sprint(value)), 64)
	if err != nil || math.IsNaN(size) || math.IsInf(size, 0) || size <= 0 {
		return 0
	}
	return size
}
