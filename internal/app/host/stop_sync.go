package host

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"hyperbdr-client/internal/client"
)

var ErrStopSyncMissingIDs = errors.New("id or ids is required")

type StopSyncUnavailableError struct {
	IDs []string
}

func (e *StopSyncUnavailableError) Error() string {
	return fmt.Sprintf("stop-sync eligibility could not be confirmed for hosts: %s", strings.Join(e.IDs, ", "))
}

func (s Service) StopSync(id, ids string) (client.APIResponse, error) {
	hostIDs := stopSyncIDs(id, ids)
	if len(hostIDs) == 0 {
		return client.APIResponse{}, ErrStopSyncMissingIDs
	}

	var unavailable []string
	for _, hostID := range hostIDs {
		resp, err := s.Detail(DetailSpec{ID: hostID})
		if err != nil {
			var httpErr client.HTTPError
			if errors.As(err, &httpErr) && httpErr.StatusCode == http.StatusNotFound {
				unavailable = append(unavailable, hostID)
				continue
			}
			return client.APIResponse{}, err
		}
		host := mapFromData(resp.Data)
		operable := mapFromData(host["operable"])
		// The shared HTTP client decodes JSON numbers as float64.
		value, ok := operable["stop_sync"].(float64)
		if stringValue(host["id"]) != hostID || !ok || value == -1 {
			unavailable = append(unavailable, hostID)
		}
	}
	if len(unavailable) > 0 {
		return client.APIResponse{}, &StopSyncUnavailableError{IDs: unavailable}
	}
	return s.api.Post("/hypermotion/v1/hosts", map[string]interface{}{
		"ids":       hostIDs,
		"stop_sync": struct{}{},
	})
}

func stopSyncIDs(id, ids string) []string {
	hostIDs := splitCSV(ids)
	if id := strings.TrimSpace(id); id != "" {
		hostIDs = append([]string{id}, hostIDs...)
	}
	seen := make(map[string]bool, len(hostIDs))
	unique := hostIDs[:0]
	for _, hostID := range hostIDs {
		if !seen[hostID] {
			unique = append(unique, hostID)
			seen[hostID] = true
		}
	}
	return unique
}
