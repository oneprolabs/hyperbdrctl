package host

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"hyperbdr-client/internal/client"
)

const (
	destructiveClean      = "clean"
	destructiveDeregister = "deregister"
)

type DestructiveHostActionBlockedError struct {
	Operation string
	IDs       []string
}

func (e *DestructiveHostActionBlockedError) Error() string {
	operation := strings.TrimSpace(e.Operation)
	if operation == "" {
		operation = "destructive host action"
	}
	return fmt.Sprintf("%s was not submitted; hosts are busy or state could not be confirmed: %s", operation, strings.Join(e.IDs, ", "))
}

func (s Service) preflightDestructiveHostAction(operation string, hostIDs []string) error {
	uniqueIDs := uniqueHostIDs(hostIDs)
	var blocked []string
	for _, hostID := range uniqueIDs {
		resp, err := s.Detail(DetailSpec{ID: hostID})
		if err != nil {
			var httpErr client.HTTPError
			if errors.As(err, &httpErr) && httpErr.StatusCode == http.StatusNotFound {
				blocked = append(blocked, hostID)
				continue
			}
			return err
		}
		if destructiveHostStateUnverified(hostID, mapFromData(resp.Data)) {
			blocked = append(blocked, hostID)
		}
	}
	if len(blocked) > 0 {
		return &DestructiveHostActionBlockedError{
			Operation: operation,
			IDs:       blocked,
		}
	}
	return nil
}

func destructiveHostStateUnverified(hostID string, host map[string]interface{}) bool {
	if host == nil || strings.TrimSpace(stringValue(host["id"])) != hostID {
		return true
	}

	confirmed := false
	if raw, ok := host["is_doing"]; ok && raw != nil {
		doing, valid := booleanValue(raw)
		if !valid || doing {
			return true
		}
		confirmed = true
	}

	for _, key := range []string{"status", "boot_status", "sub_status"} {
		raw, ok := host[key]
		if !ok || raw == nil {
			continue
		}
		state, ok := raw.(string)
		if !ok {
			return true
		}
		state = strings.ToLower(strings.TrimSpace(state))
		if state == "" {
			continue
		}
		confirmed = true
		if hostStateInProgress(state) {
			return true
		}
	}
	return !confirmed
}

func hostStateInProgress(state string) bool {
	switch state {
	case "doing", "running", "stopping", "pending", "queued", "waiting":
		return true
	}
	for _, suffix := range []string{
		"_doing", "_running", "_stopping", "_pending", "_queued", "_waiting", "_in_progress",
	} {
		if strings.HasSuffix(state, suffix) {
			return true
		}
	}
	return false
}

func booleanValue(value interface{}) (bool, bool) {
	switch typed := value.(type) {
	case bool:
		return typed, true
	case string:
		parsed, err := strconv.ParseBool(strings.TrimSpace(typed))
		return parsed, err == nil
	case float64:
		if typed == 0 {
			return false, true
		}
		if typed == 1 {
			return true, true
		}
	case json.Number:
		parsed, err := typed.Int64()
		if err == nil {
			if parsed == 0 {
				return false, true
			}
			if parsed == 1 {
				return true, true
			}
		}
	}
	return false, false
}

func cleanupValidationHostIDs(body map[string]interface{}) ([]string, error) {
	if body == nil {
		return nil, fmt.Errorf("batch_delete_instances must contain at least one item")
	}
	rows, ok := objectList(body["batch_delete_instances"])
	if !ok || len(rows) == 0 {
		return nil, fmt.Errorf("batch_delete_instances must contain at least one item")
	}
	hostIDs := make([]string, 0, len(rows))
	for _, row := range rows {
		hostID, ok := row["migration_id"].(string)
		hostID = strings.TrimSpace(hostID)
		if !ok || hostID == "" {
			return nil, fmt.Errorf("every batch_delete_instances item must include a migration_id")
		}
		hostIDs = append(hostIDs, hostID)
	}
	return uniqueHostIDs(hostIDs), nil
}

func deregisterHostIDs(body map[string]interface{}) ([]string, error) {
	if body == nil {
		return nil, fmt.Errorf("ids must contain at least one host ID")
	}
	hostIDs, ok := stringList(body["ids"])
	if !ok || len(hostIDs) == 0 {
		return nil, fmt.Errorf("ids must contain at least one host ID")
	}
	cleaned := make([]string, 0, len(hostIDs))
	for _, hostID := range hostIDs {
		hostID = strings.TrimSpace(hostID)
		if hostID == "" {
			return nil, fmt.Errorf("ids must not contain empty host IDs")
		}
		cleaned = append(cleaned, hostID)
	}
	return uniqueHostIDs(cleaned), nil
}

func objectList(value interface{}) ([]map[string]interface{}, bool) {
	switch typed := value.(type) {
	case []interface{}:
		rows := make([]map[string]interface{}, 0, len(typed))
		for _, item := range typed {
			row, ok := item.(map[string]interface{})
			if !ok {
				return nil, false
			}
			rows = append(rows, row)
		}
		return rows, true
	case []map[string]interface{}:
		return typed, true
	default:
		return nil, false
	}
}

func stringList(value interface{}) ([]string, bool) {
	switch typed := value.(type) {
	case []interface{}:
		values := make([]string, 0, len(typed))
		for _, item := range typed {
			text, ok := item.(string)
			if !ok {
				return nil, false
			}
			values = append(values, text)
		}
		return values, true
	case []string:
		return typed, true
	default:
		return nil, false
	}
}

func uniqueHostIDs(hostIDs []string) []string {
	seen := make(map[string]bool, len(hostIDs))
	unique := make([]string, 0, len(hostIDs))
	for _, hostID := range hostIDs {
		hostID = strings.TrimSpace(hostID)
		if hostID == "" || seen[hostID] {
			continue
		}
		seen[hostID] = true
		unique = append(unique, hostID)
	}
	return unique
}
