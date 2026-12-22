package commongateway

import (
	"errors"
	"fmt"
	"time"

	"hyperbdr-client/internal/app/waitutil"
)

var errNotFound = errors.New("common gateway not found")

type WaitSpec struct {
	ID          string
	StorageType string
	Interval    time.Duration
	Timeout     time.Duration
}

type WaitResult = waitutil.WaitExecutionResult

func (s Service) Wait(spec WaitSpec) (WaitResult, error) {
	if err := waitutil.ValidateSingleWaitSpec(waitutil.WaitSpec{ID: spec.ID, Interval: spec.Interval, Timeout: spec.Timeout}); err != nil {
		return WaitResult{}, err
	}
	start := time.Now()
	deadline := start.Add(spec.Timeout)
	result := func(outcome, status, displayStatus, message string) WaitResult {
		row := waitutil.WaitResult(spec.ID, "create-common-gateway", outcome, status, displayStatus, int(time.Since(start).Seconds()), message)
		return WaitResult{Rows: []map[string]interface{}{row}, Failed: outcome != "success"}
	}
	for {
		storage, err := s.Lookup(spec.ID, spec.StorageType)
		if err != nil && !errors.Is(err, errNotFound) {
			return result("failed", "", "", err.Error()), nil
		}
		status := waitutil.StringValue(storage["status"])
		displayStatus := waitutil.StringValue(storage["display_status"])
		if errors.Is(err, errNotFound) {
			status = "not_found"
		}
		if waitutil.IsFailureStatus(status) {
			return result("failed", status, displayStatus, ""), nil
		}
		switch status {
		case "available", "attached", "in-use", "in_use", "finished", "completed":
			return result("success", status, displayStatus, ""), nil
		}
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return result("timeout", status, displayStatus, "wait timed out"), nil
		}
		interval := spec.Interval
		if interval > remaining {
			interval = remaining
		}
		time.Sleep(interval)
	}
}

func (s Queries) Lookup(id, kind string) (map[string]interface{}, error) {
	const pageSize = 100
	seen := make(map[string]bool)
	for page := 1; ; page++ {
		resp, err := s.List(ListSpec{StorageType: kind, Page: page, PageSize: pageSize})
		if err != nil {
			return nil, err
		}
		data, _ := resp.Data.(map[string]interface{})
		items, ok := data["general_storages"].([]interface{})
		if !ok && data["general_storages"] != nil {
			return nil, fmt.Errorf("invalid common gateway list response")
		}
		newItems := 0
		for _, item := range items {
			row, _ := item.(map[string]interface{})
			rowID := waitutil.FirstNonEmptyString(row["uuid"], row["id"])
			if rowID == id {
				if kind != "" && normalizeStorageType(waitutil.StringValue(row["apply_type"])) != normalizeStorageType(kind) {
					return nil, fmt.Errorf("common gateway does not match the requested storage type")
				}
				return row, nil
			}
			if rowID != "" && !seen[rowID] {
				seen[rowID] = true
				newItems++
			}
		}
		total, hasTotal := data["total"].(float64)
		if newItems == 0 || (hasTotal && len(seen) >= int(total)) || (!hasTotal && len(items) < pageSize) {
			return nil, errNotFound
		}
	}
}
