package commands

import (
	"errors"
	"fmt"
	"io"
	"net/url"
	"strings"
	"time"

	appblockstorage "hyperbdr-client/internal/app/blockstorage"
	"hyperbdr-client/internal/client"
	"hyperbdr-client/internal/output"
)

func executeGatewaySubnetConfig(ctx *context, accountID, cloudType, regionID, zoneID, networkID, subnetID string, q url.Values) error {
	service := appblockstorage.NewService(commandAPIAdapter{ctx: ctx})
	resp, err := service.SubnetConfig(appblockstorage.SubnetConfigSpec{
		CloudAccountID: accountID,
		CloudType:      cloudType,
		RegionID:       regionID,
		ZoneID:         zoneID,
		NetworkID:      networkID,
		SubnetID:       subnetID,
		Query:          q,
	})
	if err != nil {
		return err
	}
	return writeResponse(ctx, resp, "", nil)
}

func executeBlockStorageCreateSpec(ctx *context, spec blockStorageCreateSpec, previewRequest bool) (err error) {
	if spec.CloudType == "huawei_bs" && createMetadataKeyPresent(spec.ExplicitMetadataKeys, "region_id") {
		return errors.New(ctx.loc.T("error.cloud_sync_gateway.create.huawei.region_id"))
	}
	var api appblockstorage.API = commandAPIAdapter{ctx: ctx}
	if ctx.cfg.Debug {
		started := time.Now()
		api = gatewayTimingAPI{api: api, out: ctx.errOut}
		defer func() {
			writeGatewayTiming(ctx.errOut, "total", started, err)
		}()
	}
	service := appblockstorage.NewService(api)
	if previewRequest {
		prepared, err := service.PrepareCreate(spec)
		if err != nil {
			return err
		}
		return output.JSON(ctx.out, prepared.Body)
	}
	resp, err := service.Create(spec)
	if err != nil {
		return err
	}
	return writeResponse(ctx, resp, "", nil)
}

// Timing uses fixed labels only; never include account IDs, bodies or errors.
type gatewayTimingAPI struct {
	api appblockstorage.API
	out io.Writer
}

func (a gatewayTimingAPI) Get(path string, q url.Values) (client.APIResponse, error) {
	started := time.Now()
	resp, err := a.api.Get(path, q)
	stage := "account"
	if path == "/api/v3/getCloudInfo" {
		stage = "image-discovery"
		if q.Get("purpose") == "rebuild_bcd" {
			stage = "transition-images"
		}
	}
	writeGatewayTiming(a.out, stage, started, err)
	return resp, err
}

func (a gatewayTimingAPI) Post(path string, body interface{}) (client.APIResponse, error) {
	stage := "submit"
	if payload, ok := body.(map[string]interface{}); ok {
		if info, ok := payload["get_cloud_info"].(map[string]interface{}); ok {
			stage = "resource-discovery"
			options, _ := info["resources_options"].(map[string]interface{})
			var labels []string
			for _, key := range []string{"domain", "zones", "flavors", "images", "system_disk_types", "system_volume_types", "networks", "subnets", "abilities"} {
				if _, ok := options[key]; ok {
					labels = append(labels, key)
				}
			}
			if len(labels) > 0 {
				stage += "/" + strings.Join(labels, ",")
			}
		}
	}
	started := time.Now()
	resp, err := a.api.Post(path, body)
	writeGatewayTiming(a.out, stage, started, err)
	return resp, err
}

func writeGatewayTiming(out io.Writer, stage string, started time.Time, err error) {
	if out == nil {
		return
	}
	status := "success"
	if err != nil {
		status = "failed"
	}
	fmt.Fprintf(out, "GATEWAY_TIMING stage=%s status=%s elapsed_ms=%d\n", stage, status, time.Since(started).Milliseconds())
}

func createMetadataKeyPresent(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}
