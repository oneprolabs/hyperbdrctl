package bootconfigapply

import (
	"fmt"
	"math"
	"strconv"
)

var aliyunBlockApplyDriver = applyDriverFunc{
	name: "aliyun_block_storage",
	run: func(s Service, spec *applyDriverSpec) error {
		applyAliyunBlockStorageDefaults(spec.Metadata, spec.StorageInfo)
		if err := s.enrichBlockStorageNetworkMetadata(spec.HostID, spec.Metadata, spec.Dynamic); err != nil {
			return err
		}
		return s.enrichAliyunBlockFlavorMetadata(spec.HostID, spec.Metadata)
	},
}

func applyAliyunBlockStorageDefaults(metadata map[string]interface{}, storageInfo storageDefaults) {
	setMissingString(metadata, "zone_id", storageInfo.ZoneID)
	setMissingString(metadata, "storage_name", firstNonEmptyString(storageInfo.GatewayName, storageInfo.StorageDisplayName, storageInfo.StorageName))
	setMissingString(metadata, "flavors", mapStringValue(metadata["flavor_id"]))
	setMissingString(metadata, "flavor_id_storage", storageInfo.GatewayFlavorID)
	setMissingString(metadata, "flavor_name_storage", storageInfo.GatewayFlavorName)
	for _, prefix := range []string{"volume_type", "system_volume_type"} {
		typeID := mapStringValue(metadata[prefix+"_id"])
		if pool, ok := storageInfo.PoolByVolumeType[typeID]; ok {
			setMissingString(metadata, prefix+"_name", pool.Name)
			setMissingString(metadata, prefix+"_display_name", firstNonEmptyString(pool.DisplayName, pool.Name))
		}
	}
	volumeType := firstNonEmptyString(mapStringValue(metadata["default_volume_type_id"]),
		mapStringValue(metadata["volume_type_id"]), mapStringValue(metadata["system_volume_type_id"]))
	if pool, ok := storageInfo.PoolByVolumeType[volumeType]; ok {
		setMissingString(metadata, "default_pool_id", pool.ID)
		setMissingString(metadata, "default_pool_name", pool.Name)
		setMissingString(metadata, "default_volume_type_id", volumeType)
		setMissingString(metadata, "default_volume_type_name", volumeType)
		setMissingString(metadata, "default_volume_type_display_name", firstNonEmptyString(pool.DisplayName, pool.Name))
	}
}

func (s Service) enrichAliyunBlockFlavorMetadata(hostID string, metadata map[string]interface{}) error {
	flavorID := mapStringValue(metadata["flavor_id"])
	if flavorID == "" || mapStringValue(metadata["cloud_account_id"]) == "" {
		return nil
	}
	if mapStringValue(metadata["flavor_name"]) == "" ||
		!positiveFlavorCapacity(metadata["flavor_vcpus"]) || !positiveFlavorCapacity(metadata["flavor_ram"]) {
		data, err := s.blockStorageCloudInfo(hostID, metadata, "flavors")
		if err != nil {
			return err
		}
		row := findResourceRow(data, "flavors", flavorID)
		if row == nil {
			return fmt.Errorf("selected Alibaba recovery flavor %s was not found", flavorID)
		}
		setMissingString(metadata, "flavor_name", resourceDisplayName(row, flavorID))
		setMissingValue(metadata, "flavor_vcpus", row["vcpus"])
		setMissingValue(metadata, "flavor_ram", firstNonNil(row["ram_GB"], row["ram"]))
	}
	if !positiveFlavorCapacity(metadata["flavor_vcpus"]) || !positiveFlavorCapacity(metadata["flavor_ram"]) {
		return fmt.Errorf("selected Alibaba recovery flavor %s is missing CPU or RAM capacity", flavorID)
	}
	return nil
}

func positiveFlavorCapacity(value interface{}) bool {
	number, err := strconv.ParseFloat(fmt.Sprint(value), 64)
	return err == nil && number > 0 && !math.IsInf(number, 0) && !math.IsNaN(number)
}
