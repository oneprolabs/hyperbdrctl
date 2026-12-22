package bootconfigapply

import (
	"strings"

	"hyperbdr-client/internal/app/objectstorage"
	"hyperbdr-client/internal/i18n"
)

const (
	objectStorageType = "objectstorage"
	publicEndpoint    = "public_endpoint"
	internalEndpoint  = "internal_endpoint"
	objectWriteKey    = "network_addr_for_write_data"
	objectReadKey     = "network_addr_for_read_data"
)

type GeneralObjectInput struct {
	StorageID    string
	WriteNetwork string
	ReadNetwork  string
	Language     string
}

func (s Service) prepareGeneralObject(hostID string, input GeneralObjectInput) (PreparedRequest, error) {
	if strings.TrimSpace(hostID) == "" || strings.TrimSpace(input.StorageID) == "" {
		return PreparedRequest{}, generalConfigError("object_required")
	}
	for _, selector := range []string{input.WriteNetwork, input.ReadNetwork} {
		if selector != "" && selector != publicEndpoint && selector != internalEndpoint {
			return PreparedRequest{}, generalConfigError("object_selector", selector)
		}
	}
	host, current, err := s.generalConfigHost(hostID, objectStorageType, input.StorageID)
	if err != nil {
		return PreparedRequest{}, err
	}
	resp, err := objectstorage.NewService(s.api).Detail(objectstorage.DetailSpec{ID: input.StorageID})
	if err != nil {
		return PreparedRequest{}, err
	}
	storage := storageDetailRoot(responseMap(resp))
	config := mapFromData(storage["config"])
	bucket := strings.TrimSpace(mapStringValue(config["bucket_name"]))
	name := strings.TrimSpace(mapStringValue(storage["display_name"]))
	if mapStringValue(storage["uuid"]) != input.StorageID || !isObjectStorage(storage) ||
		mapStringValue(storage["status"]) != "available" || name == "" || bucket == "" {
		return PreparedRequest{}, generalConfigError("object_storage", input.StorageID)
	}
	pool, err := generalObjectPool(storage, current, input.StorageID)
	if err != nil {
		return PreparedRequest{}, err
	}
	loc := i18n.New(input.Language)
	metadata := map[string]interface{}{
		"cloud_type":   generalStorageType,
		"storage_type": objectStorageType,
		"storage_id":   input.StorageID,
		"storage_name": name + "(" + bucket + ")",
	}
	if err := setGeneralObjectNetwork(metadata, current, config, loc, objectWriteKey, input.WriteNetwork, publicEndpoint); err != nil {
		return PreparedRequest{}, err
	}
	if err := setGeneralObjectNetwork(metadata, current, config, loc, objectReadKey, input.ReadNetwork, internalEndpoint); err != nil {
		return PreparedRequest{}, err
	}
	if current == nil {
		mapper, err := generalObjectDiskMapper(hostDiskRows(host.Data), pool, hostID)
		if err != nil {
			return PreparedRequest{}, err
		}
		metadata["disk_volume_mapper"] = mapper
		metadata["repair_host_mapper"] = generalRepairDefaults()
		metadata["cloud_type_name"] = loc.T("boot_config.general.platform_name")
	}
	return prepareBootConfigMutation(hostID, host.BootConfigID, metadata, current), nil
}

func generalObjectPool(storage, current map[string]interface{}, storageID string) (poolRef, error) {
	pools := listMaps(storage["storage_pools"])
	var selected map[string]interface{}
	if current == nil && len(pools) != 0 {
		selected = pools[0]
	} else if current != nil {
		var existingID string
		for _, row := range listMaps(current["disk_volume_mapper"]) {
			id := mapStringValue(row["pool_id"])
			if id == "" || (existingID != "" && id != existingID) {
				return poolRef{}, generalConfigError("object_pool", storageID)
			}
			existingID = id
		}
		for _, pool := range pools {
			if existingID != "" && mapStringValue(pool["uuid"]) == existingID {
				selected = pool
				break
			}
		}
	}
	id, name := mapStringValue(selected["uuid"]), mapStringValue(selected["name"])
	status := mapStringValue(selected["status"])
	if id == "" || name == "" || (status != "" && status != "available") {
		return poolRef{}, generalConfigError("object_pool", storageID)
	}
	return poolRef{ID: id, Name: name}, nil
}

func setGeneralObjectNetwork(metadata, current, config map[string]interface{}, loc i18n.Localizer, key, explicit, fallback string) error {
	previous := mapStringValue(current[key])
	selector := firstNonEmptyString(explicit, previous, fallback)
	labelKey := "boot_config.general.public_network"
	switch selector {
	case internalEndpoint:
		labelKey = "boot_config.general.private_network"
	case publicEndpoint:
	default:
		return generalConfigError("object_selector", selector)
	}
	address := strings.TrimSpace(mapStringValue(config[selector]))
	if address == "" {
		return generalConfigError("object_endpoint", selector)
	}
	name := address + "(" + loc.T(labelKey) + ")"
	previousName := mapStringValue(current[key+"_name"])
	if previous == selector && strings.HasPrefix(previousName, address+"(") && strings.HasSuffix(previousName, ")") {
		name = previousName
	}
	metadata[key] = selector
	metadata[key+"_name"] = name
	return nil
}

func generalObjectDiskMapper(rows []map[string]interface{}, pool poolRef, hostID string) ([]map[string]interface{}, error) {
	if len(rows) == 0 {
		return nil, generalConfigError("object_disks", hostID)
	}
	mapper := make([]map[string]interface{}, 0, len(rows))
	seen := make(map[string]bool, len(rows))
	bootIndex := -1
	for index, row := range rows {
		id := firstNonEmptyString(mapStringValue(row["disk_id"]), mapStringValue(row["id"]), mapStringValue(row["uuid"]))
		if id == "" || seen[id] {
			return nil, generalConfigError("object_disks", hostID)
		}
		seen[id] = true
		if diskMarkedBootable(row) {
			if bootIndex != -1 {
				return nil, generalConfigError("object_disks", hostID)
			}
			bootIndex = index
		}
		mapper = append(mapper, map[string]interface{}{
			"index":        index,
			"disk_id":      id,
			"pool_id":      pool.ID,
			"pool_name":    pool.Name,
			"is_boot_disk": false,
		})
	}
	if bootIndex == -1 {
		bootIndex = 0
	}
	mapper[bootIndex]["is_boot_disk"] = true
	return mapper, nil
}
