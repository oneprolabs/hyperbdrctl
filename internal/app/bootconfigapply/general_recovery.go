package bootconfigapply

import (
	"strconv"
	"strings"

	"hyperbdr-client/internal/app/commongateway"
	"hyperbdr-client/internal/app/objectstorage"
	"hyperbdr-client/internal/client"
)

const (
	recoveryMappingPath = "/api/v2/setGeneralStorageDiskMapping"
	recoveryUpdatePath  = "/api/v2/batchBootConfigs"
	maxRecoveryDisks    = 10
)

type RecoveryUpdateInput struct {
	HostID     string
	GatewayID  string
	DiskMap    map[string]string
	BootDiskID string
}

type RecoveryRequest struct {
	Method string                 `json:"method"`
	Path   string                 `json:"path"`
	Body   map[string]interface{} `json:"body"`
}

type RecoveryUpdateResult struct {
	HostID       string            `json:"migration_id"`
	BootConfigID string            `json:"boot_config_id"`
	GatewayID    string            `json:"gateway_id"`
	NoOp         bool              `json:"no_op"`
	Requests     []RecoveryRequest `json:"requests"`
}

func (s Service) UpdateRecovery(input RecoveryUpdateInput, preview bool) (RecoveryUpdateResult, error) {
	if input.HostID == "" || input.GatewayID == "" || len(input.DiskMap) == 0 {
		return RecoveryUpdateResult{}, generalConfigError("recovery_required")
	}
	host, err := s.hostDetail(input.HostID)
	if err != nil {
		return RecoveryUpdateResult{}, err
	}
	current, err := s.recoveryConfig(input.HostID, host)
	if err != nil {
		return RecoveryUpdateResult{}, err
	}
	bound := mapStringValue(current["cloud_account_id"])
	if bound != "" && bound != input.GatewayID {
		return RecoveryUpdateResult{}, generalConfigError("recovery_bound", input.HostID, bound)
	}
	if err := s.checkRecoverySnapshot(input.HostID, ""); err != nil {
		return RecoveryUpdateResult{}, err
	}
	oldMapping, haveOldMapping := recoverySourceMapping(host.Data, current)
	actual, err := s.recoveryGateway(input.GatewayID)
	if err != nil {
		return RecoveryUpdateResult{}, err
	}
	if (bound == "" && (len(actual) != 0 || recoveryHasTargets(current))) ||
		(bound != "" && (!haveOldMapping || !jsonValueEqual(actual, oldMapping))) {
		return RecoveryUpdateResult{}, generalConfigError("recovery_mapping_conflict", input.GatewayID)
	}
	metadata, desired, err := s.recoveryMetadata(host.Data, current, input)
	if err != nil {
		return RecoveryUpdateResult{}, err
	}
	update := prepareBootConfigMutation(input.HostID, host.BootConfigID, metadata, current)
	changeMapping := !jsonValueEqual(actual, desired)
	result := RecoveryUpdateResult{HostID: input.HostID, BootConfigID: host.BootConfigID, GatewayID: input.GatewayID,
		NoOp: !changeMapping && update.NoOp, Requests: make([]RecoveryRequest, 0, 2)}
	if changeMapping {
		result.Requests = append(result.Requests, RecoveryRequest{"POST", recoveryMappingPath,
			map[string]interface{}{"storage_id": input.GatewayID, "disk_mapping": desired}})
	}
	if !update.NoOp {
		result.Requests = append(result.Requests, RecoveryRequest{"POST", recoveryUpdatePath, update.Body})
	}
	if preview || result.NoOp {
		return result, nil
	}
	for _, request := range result.Requests {
		_, writeErr := s.api.Post(request.Path, request.Body)
		switch request.Path {
		case recoveryMappingPath:
			saved, readErr := s.recoveryGatewayMapping(input.GatewayID)
			if writeErr != nil || readErr != nil || !jsonValueEqual(saved, desired) {
				return result, generalConfigError("recovery_mapping_write", input.GatewayID, recoveryWriteDetail(writeErr, readErr))
			}
		case recoveryUpdatePath:
			saved, readErr := s.bootConfigMetadata(host.BootConfigID)
			if writeErr != nil || readErr != nil || len(diffTopLevelMetadata(metadata, saved)) != 0 ||
				mapStringValue(saved["storage_id"]) != mapStringValue(current["storage_id"]) || !isGeneralObject(saved) {
				return result, generalConfigError("recovery_config_write", input.GatewayID, host.BootConfigID, recoveryWriteDetail(writeErr, readErr))
			}
		}
	}
	return result, nil
}

func recoveryWriteDetail(writeErr, readErr error) string {
	if writeErr != nil {
		return ": " + writeErr.Error()
	}
	if readErr != nil {
		return ": " + readErr.Error()
	}
	return ""
}

func isGeneralObject(data map[string]interface{}) bool {
	return strings.EqualFold(mapStringValue(data["cloud_type"]), generalStorageType) &&
		normalizeStorageType(mapStringValue(data["storage_type"])) == objectStorageType
}

func (s Service) recoveryConfig(hostID string, host hostDetail) (map[string]interface{}, error) {
	bootStatus := mapStringValue(host.Data["boot_status"])
	if mapStringValue(host.Data["id"]) != hostID || mapStringValue(host.Data["status"]) != "sync_snapshot_done" ||
		(bootStatus != "not_boot" && bootStatus != "clean_done") {
		return nil, generalConfigError("recovery_state", hostID)
	}
	return s.savedRecoveryConfig(hostID, host)
}

func (s Service) recoveryBootConfig(hostID string, host hostDetail) (map[string]interface{}, error) {
	if mapStringValue(host.Data["id"]) != hostID {
		return nil, generalConfigError("recovery_state", hostID)
	}
	return s.savedRecoveryConfig(hostID, host)
}

func (s Service) savedRecoveryConfig(hostID string, host hostDetail) (map[string]interface{}, error) {
	if host.BootConfigID == "" {
		return nil, generalConfigError("recovery_mode", hostID)
	}
	if len(hostDiskRows(host.Data)) > maxRecoveryDisks {
		return nil, generalConfigError("recovery_disk_limit", maxRecoveryDisks)
	}
	current, err := s.bootConfigMetadata(host.BootConfigID)
	if err != nil {
		return nil, err
	}
	if !isGeneralObject(current) || mapStringValue(current["storage_id"]) == "" {
		return nil, generalConfigError("recovery_mode", hostID)
	}
	return current, nil
}

func (s Service) recoveryGateway(gatewayID string) (map[string]string, error) {
	gateway, err := commongateway.NewQueries(s.api).Lookup(gatewayID, "object")
	if err != nil {
		return nil, err
	}
	if mapStringValue(gateway["available"]) != "online" || mapStringValue(gateway["status"]) != "available" ||
		mapBoolValue(gateway["in_use"]) || mapBoolValue(gateway["completed"]) {
		return nil, generalConfigError("gateway_state", gatewayID)
	}
	return s.recoveryGatewayMapping(gatewayID)
}

func (s Service) recoveryGatewayMapping(gatewayID string) (map[string]string, error) {
	resp, err := objectstorage.NewService(s.api).Detail(objectstorage.DetailSpec{ID: gatewayID})
	if err != nil {
		return nil, err
	}
	storage := storageDetailRoot(responseMap(resp))
	config := mapFromData(storage["config"])
	if mapStringValue(storage["uuid"]) != gatewayID || mapStringValue(storage["type"]) != "general" || config == nil {
		return nil, generalConfigError("recovery_mapping_read", gatewayID)
	}
	mapping := make(map[string]string)
	if value := config["disk_mapping"]; value != nil {
		raw := mapFromData(value)
		if raw == nil {
			return nil, generalConfigError("recovery_mapping_read", gatewayID)
		}
		for index, device := range raw {
			if path := mapStringValue(device); path != "" {
				mapping[index] = path
			} else {
				return nil, generalConfigError("recovery_mapping_read", gatewayID)
			}
		}
	}
	return mapping, nil
}

func recoverySourceMapping(host, config map[string]interface{}) (map[string]string, bool) {
	rows := hostDiskRows(host)
	mapper := listMaps(config["disk_volume_mapper"])
	if len(rows) == 0 || len(rows) != len(mapper) {
		return nil, false
	}
	byDisk := make(map[string]string, len(mapper))
	targets := make(map[string]bool, len(mapper))
	var bootTarget string
	for _, disk := range mapper {
		id, device := mapStringValue(disk["disk_id"]), mapStringValue(disk["target_disk"])
		if id == "" || byDisk[id] != "" || !strings.HasPrefix(device, "/dev/") || len(device) <= len("/dev/") || targets[device] {
			return nil, false
		}
		byDisk[id], targets[device] = device, true
		if mapBoolValue(disk["is_boot_disk"]) {
			if bootTarget != "" {
				return nil, false
			}
			bootTarget = device
		}
	}
	mapping := make(map[string]string, len(rows))
	for order, row := range rows {
		id := recoveryDiskID(row)
		if byDisk[id] == "" {
			return nil, false
		}
		mapping[strconv.Itoa(order)] = byDisk[id]
		delete(byDisk, id)
	}
	return mapping, bootTarget != "" && bootTarget == mapStringValue(config["boot_target_disk"])
}

func recoveryDiskID(row map[string]interface{}) string {
	return firstNonEmptyString(mapStringValue(row["disk_id"]), mapStringValue(row["id"]), mapStringValue(row["uuid"]))
}

func recoveryHasTargets(config map[string]interface{}) bool {
	if mapStringValue(config["boot_target_disk"]) != "" {
		return true
	}
	for _, disk := range listMaps(config["disk_volume_mapper"]) {
		if mapStringValue(disk["target_disk"]) != "" {
			return true
		}
	}
	return false
}

func (s Service) recoveryMetadata(host, current map[string]interface{}, input RecoveryUpdateInput) (map[string]interface{}, map[string]string, error) {
	rows := hostDiskRows(host)
	oldMapper := listMaps(current["disk_volume_mapper"])
	if len(rows) == 0 || len(rows) != len(input.DiskMap) || len(rows) != len(oldMapper) {
		return nil, nil, generalConfigError("disk_coverage")
	}
	byDisk := make(map[string]map[string]interface{}, len(rows))
	bootDisk := input.BootDiskID
	for _, disk := range oldMapper {
		id := mapStringValue(disk["disk_id"])
		if id == "" || byDisk[id] != nil || mapStringValue(disk["pool_id"]) == "" || mapStringValue(disk["pool_name"]) == "" {
			return nil, nil, generalConfigError("recovery_mode", input.HostID)
		}
		byDisk[id] = disk
		if input.BootDiskID == "" && mapBoolValue(disk["is_boot_disk"]) {
			if bootDisk != "" {
				return nil, nil, generalConfigError("boot_disk")
			}
			bootDisk = id
		}
	}
	if byDisk[bootDisk] == nil || input.DiskMap[bootDisk] == "" {
		return nil, nil, generalConfigError("boot_disk")
	}
	source := make([]generalBlockDisk, 0, len(rows))
	orderMap := make(map[string]string, len(rows))
	mappedIDs := make(map[string]bool, len(rows))
	for order, row := range rows {
		id := recoveryDiskID(row)
		if byDisk[id] == nil || input.DiskMap[id] == "" || mappedIDs[id] {
			return nil, nil, generalConfigError("disk_coverage")
		}
		capacity := diskCapacity(row["size_gb"])
		if capacity == 0 {
			return nil, nil, generalConfigError("disk_capacity", id)
		}
		mappedIDs[id] = true
		orderMap[strconv.Itoa(order)] = input.DiskMap[id]
		source = append(source, generalBlockDisk{id: id, size: capacity})
	}
	resp, err := commongateway.NewQueries(s.api).Disks(input.GatewayID)
	if err != nil {
		return nil, nil, err
	}
	for index, disk := range source {
		if disk.id == bootDisk {
			copy(source[1:index+1], source[:index])
			source[0] = disk
			break
		}
	}
	validated, err := generalBlockDiskMapper(source, input.DiskMap, listMaps(responseMap(resp)["disks"]), poolRef{})
	if err != nil {
		return nil, nil, err
	}
	mapper := make([]map[string]interface{}, 0, len(source))
	for _, target := range validated {
		disk := cloneMap(byDisk[mapStringValue(target["disk_id"])])
		for _, key := range []string{"index", "is_boot_disk", "target_disk", "target_disk_name"} {
			disk[key] = target[key]
		}
		mapper = append(mapper, disk)
	}
	osType := strings.ToLower(firstNonEmptyString(mapStringValue(current["os_type"]), mapStringValue(host["os_type"])))
	if osType != "linux" && osType != "windows" {
		return nil, nil, generalConfigError("os_type", input.HostID)
	}
	return map[string]interface{}{
		"cloud_account_id": input.GatewayID, "os_type": osType, "disk_volume_mapper": mapper, "boot_target_disk": input.DiskMap[bootDisk],
	}, orderMap, nil
}

func (s Service) checkRecoverySnapshot(hostID, snapshotID string) error {
	const pageSize = 300
	seen := make(map[string]bool)
	for page := 1; ; page++ {
		resp, err := s.api.Get("/api/v2/getHostDetail", queryFromPairs("host_id", hostID, "sheet", "snapshot",
			"status", "create_done", "integrity", "true", "page_size", strconv.Itoa(pageSize), "page", strconv.Itoa(page)))
		if err != nil {
			return err
		}
		data := responseMap(resp)
		rows := listMaps(data["snapshots"])
		newRows := 0
		for _, row := range rows {
			id := mapStringValue(row["id"])
			if id != "" && !seen[id] {
				seen[id], newRows = true, newRows+1
				if recoverySnapshotMatches(row, snapshotID) {
					return nil
				}
			}
		}
		total := mapIntValue(data["total"], -1)
		if newRows == 0 || (total >= 0 && len(seen) >= total) || (total < 0 && len(rows) < mapIntValue(data["page_size"], pageSize)) {
			break
		}
	}
	return generalConfigError("recovery_snapshot", hostID)
}

func recoverySnapshotMatches(row map[string]interface{}, snapshotID string) bool {
	id := mapStringValue(row["id"])
	if id == "" || (snapshotID != "" && id != snapshotID) ||
		mapStringValue(row["status"]) != "create_done" || !mapBoolValue(row["integrity"]) {
		return false
	}
	for _, key := range []string{"is_available", "available"} {
		if value, exists := row[key]; exists && !mapBoolValue(value) {
			return false
		}
	}
	return true
}

func (s Service) BootGeneralObject(hostID string, known map[string]string, options map[string]interface{}) (client.APIResponse, bool, error) {
	request, handled, err := s.PrepareGeneralObjectBoot(hostID, known, options)
	if !handled || err != nil {
		return client.APIResponse{}, handled, err
	}
	resp, err := s.SubmitGeneralObjectBoot(hostID, request)
	return resp, true, err
}

func (s Service) SubmitGeneralObjectBoot(hostID string, request RecoveryRequest) (client.APIResponse, error) {
	resp, err := s.api.Post(request.Path, request.Body)
	if err != nil {
		return resp, generalConfigError("recovery_boot_submit", hostID, err.Error())
	}
	return resp, nil
}

func (s Service) PrepareGeneralObjectBoot(hostID string, known map[string]string, options map[string]interface{}) (RecoveryRequest, bool, error) {
	host, err := s.hostDetail(hostID)
	if err != nil {
		return RecoveryRequest{}, false, err
	}
	if !isGeneralObject(host.Data) {
		return RecoveryRequest{}, false, nil
	}
	purpose, snapshotID := known["boot_instance_purpose"], strings.TrimSpace(known["snapshot_id"])
	if snapshotID == "" || (purpose != "take over" && purpose != "drill") {
		return RecoveryRequest{}, true, generalConfigError("recovery_boot_required")
	}
	if known["cloud_type"] != "" && known["cloud_type"] != generalStorageType {
		return RecoveryRequest{}, true, generalConfigError("recovery_boot_flags", "--cloud-type")
	}
	driverFix, reboot := true, false
	for key, value := range options {
		boolean, ok := value.(bool)
		if !ok || (key != "driver_fix" && key != "reboot") {
			return RecoveryRequest{}, true, generalConfigError("recovery_boot_flags", "--"+strings.ReplaceAll(key, "_", "-"))
		}
		if key == "driver_fix" {
			driverFix = boolean
		} else {
			reboot = boolean
		}
	}
	current, err := s.recoveryBootConfig(hostID, host)
	if err != nil {
		return RecoveryRequest{}, true, err
	}
	gatewayID := mapStringValue(current["cloud_account_id"])
	expected, paired := recoverySourceMapping(host.Data, current)
	if gatewayID == "" || !paired {
		return RecoveryRequest{}, true, generalConfigError("recovery_unpaired", hostID)
	}
	actual, err := s.recoveryGateway(gatewayID)
	if err != nil {
		return RecoveryRequest{}, true, err
	}
	if !jsonValueEqual(actual, expected) {
		return RecoveryRequest{}, true, generalConfigError("recovery_mapping_conflict", gatewayID)
	}
	saved := RecoveryUpdateInput{HostID: hostID, GatewayID: gatewayID, DiskMap: make(map[string]string, len(expected))}
	for _, disk := range listMaps(current["disk_volume_mapper"]) {
		saved.DiskMap[mapStringValue(disk["disk_id"])] = mapStringValue(disk["target_disk"])
	}
	if _, _, err := s.recoveryMetadata(host.Data, current, saved); err != nil {
		return RecoveryRequest{}, true, err
	}
	if err := s.checkRecoverySnapshot(hostID, snapshotID); err != nil {
		return RecoveryRequest{}, true, err
	}
	return RecoveryRequest{Method: "POST", Path: "/hypermotion/v1/hosts/action", Body: map[string]interface{}{"batch_boot": []map[string]interface{}{{
		"migration_id": hostID, "snapshot_id": snapshotID, "boot_instance_purpose": purpose, "driver_fix": driverFix, "reboot": reboot,
	}}}}, true, nil
}
