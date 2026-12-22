package commongateway

import (
	"encoding/json"
	"strings"

	"hyperbdr-client/internal/app/waitutil"
	"hyperbdr-client/internal/client"
	"hyperbdr-client/internal/i18n"
)

func RedactResponse(resp client.APIResponse) client.APIResponse {
	resp.Raw, _ = redact(resp.Raw).(map[string]interface{})
	resp.Data = redact(resp.Data)
	return resp
}

func redact(value interface{}) interface{} {
	switch typed := value.(type) {
	case map[string]interface{}:
		if typed == nil {
			return nil
		}
		result := make(map[string]interface{}, len(typed))
		for key, entry := range typed {
			switch strings.ToLower(key) {
			case "auth_cert", "password", "secret_key", "private_key", "auth_password":
				result[key] = "***"
			case "config":
				if text, ok := entry.(string); ok && text != "" {
					var config map[string]interface{}
					result[key] = "***"
					if json.Unmarshal([]byte(text), &config) == nil && config != nil {
						encoded, _ := json.Marshal(redact(config))
						result[key] = string(encoded)
					}
					continue
				}
				result[key] = redact(entry)
			default:
				result[key] = redact(entry)
			}
		}
		return result
	case []interface{}:
		result := make([]interface{}, len(typed))
		for index, item := range typed {
			result[index] = redact(item)
		}
		return result
	default:
		return value
	}
}

func Rows(data interface{}, loc i18n.Localizer) []map[string]interface{} {
	root := waitutil.MapFromData(data)
	items, _ := root["general_storages"].([]interface{})
	rows := make([]map[string]interface{}, 0, len(items))
	for _, item := range items {
		row := waitutil.MapFromData(item)
		if row == nil {
			continue
		}
		methodKey := "value.common_gateway.console_host"
		if manual, _ := row["manual_install"].(bool); manual {
			methodKey = "value.common_gateway.host_console"
		}
		storageType := waitutil.FirstNonEmptyString(row["apply_type"], row["type"])
		switch storageType {
		case "generalstorage":
			storageType = "block"
		case "objectstorage":
			storageType = "object"
		}
		port := row["gateway_port"]
		if port == nil || port == "" {
			port = row["port"]
		}
		rows = append(rows, map[string]interface{}{
			"id":                waitutil.FirstNonEmptyString(row["uuid"], row["id"]),
			"name":              waitutil.FirstNonEmptyString(row["display_name"], row["name"]),
			"storage_type":      storageType,
			"install_method":    loc.T(methodKey),
			"status":            waitutil.FirstNonEmptyString(row["display_status"], row["status"]),
			"display_available": row["display_available"],
			"gateway_ip":        waitutil.FirstNonEmptyString(row["gateway_ip"], row["host"]),
			"gateway_port":      port,
			"created_at":        row["created_at"],
		})
	}
	return rows
}

func ImageRows(images map[string]interface{}) []map[string]interface{} {
	definitions := []struct {
		format string
		key    string
	}{
		{format: "QCOW2", key: "image_download_addr"},
		{format: "ISO", key: "image_download_addr_iso"},
	}
	rows := make([]map[string]interface{}, 0, len(definitions))
	for _, definition := range definitions {
		url, ok := images[definition.key].(string)
		if !ok || strings.TrimSpace(url) == "" {
			continue
		}
		rows = append(rows, map[string]interface{}{"format": definition.format, "url": url})
	}
	return rows
}
