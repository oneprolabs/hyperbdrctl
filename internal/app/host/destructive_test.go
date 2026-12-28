package host

import (
	"errors"
	"net/http"
	"net/url"
	"reflect"
	"testing"

	"hyperbdr-client/internal/client"
)

type destructiveDetail struct {
	host map[string]interface{}
	err  error
}

type destructiveAPI struct {
	details    map[string]destructiveDetail
	events     []string
	postPath   string
	postBody   interface{}
	deletePath string
	deleteBody interface{}
}

func (a *destructiveAPI) Get(path string, q url.Values) (client.APIResponse, error) {
	hostID := q.Get("host_id")
	a.events = append(a.events, "get:"+hostID)
	if path != "/api/v2/getHostDetail" {
		return client.APIResponse{}, errors.New("unexpected GET path: " + path)
	}
	detail, ok := a.details[hostID]
	if !ok {
		return client.APIResponse{}, client.HTTPError{StatusCode: http.StatusNotFound}
	}
	if detail.err != nil {
		return client.APIResponse{}, detail.err
	}
	return client.APIResponse{Data: detail.host}, nil
}

func (a *destructiveAPI) Post(path string, body interface{}) (client.APIResponse, error) {
	a.events = append(a.events, "post:"+path)
	a.postPath = path
	a.postBody = body
	return client.APIResponse{Data: map[string]interface{}{"accepted": true}}, nil
}

func (a *destructiveAPI) Delete(path string, body interface{}) (client.APIResponse, error) {
	a.events = append(a.events, "delete:"+path)
	a.deletePath = path
	a.deleteBody = body
	return client.APIResponse{Data: map[string]interface{}{"accepted": true}}, nil
}

func TestDestructiveHostActionsBlockActiveOrUnverifiedStates(t *testing.T) {
	states := []struct {
		name string
		host map[string]interface{}
	}{
		{"sync doing", map[string]interface{}{"status": "sync_doing", "is_doing": true}},
		{"sync stopping", map[string]interface{}{"status": "sync_stopping", "is_doing": false}},
		{"replication substatus doing", map[string]interface{}{"sub_status": "switch_replicate_doing", "is_doing": false}},
		{"boot doing", map[string]interface{}{"boot_status": "boot_doing", "is_doing": false}},
		{"clean doing", map[string]interface{}{"boot_status": "clean_doing", "is_doing": false}},
		{"is doing boolean", map[string]interface{}{"status": "host_register_done", "is_doing": true}},
		{"missing state", map[string]interface{}{}},
		{"invalid is doing", map[string]interface{}{"is_doing": "unknown"}},
		{"non-string status", map[string]interface{}{"status": float64(1), "is_doing": false}},
	}
	for _, operation := range []string{destructiveClean, destructiveDeregister} {
		for _, tt := range states {
			t.Run(operation+"/"+tt.name, func(t *testing.T) {
				host := make(map[string]interface{}, len(tt.host)+1)
				for key, value := range tt.host {
					host[key] = value
				}
				host["id"] = "host-1"
				api := &destructiveAPI{details: map[string]destructiveDetail{
					"host-1": {host: host},
				}}
				err := callDestructiveHostAction(NewService(api), operation, "host-1", true)
				var blocked *DestructiveHostActionBlockedError
				if !errors.As(err, &blocked) {
					t.Fatalf("error = %T %v, want DestructiveHostActionBlockedError", err, err)
				}
				if blocked.Operation != operation || !reflect.DeepEqual(blocked.IDs, []string{"host-1"}) {
					t.Fatalf("blocked = %+v", blocked)
				}
				if len(api.events) != 1 || api.postPath != "" || api.deletePath != "" {
					t.Fatalf("destructive write followed failed precheck: events = %v", api.events)
				}
			})
		}
	}
}

func TestDestructiveHostActionsAllowConfirmedTerminalStates(t *testing.T) {
	tests := []struct {
		name      string
		operation string
		host      map[string]interface{}
		wantEvent string
	}{
		{
			name:      "clean after completed drill",
			operation: destructiveClean,
			host:      map[string]interface{}{"is_doing": false, "status": "sync_snapshot_done", "boot_status": "boot_done"},
			wantEvent: "post:/api/v2/batchDeleteInstances",
		},
		{
			name:      "clean after prior cleanup",
			operation: destructiveClean,
			host:      map[string]interface{}{"is_doing": false, "status": "sync_snapshot_done", "boot_status": "clean_done"},
			wantEvent: "post:/api/v2/batchDeleteInstances",
		},
		{
			name:      "clean with confirmed idle flag",
			operation: destructiveClean,
			host:      map[string]interface{}{"is_doing": false},
			wantEvent: "post:/api/v2/batchDeleteInstances",
		},
		{
			name:      "deregister after stopped sync",
			operation: destructiveDeregister,
			host:      map[string]interface{}{"is_doing": false, "status": "sync_stopped", "boot_status": "not_boot"},
			wantEvent: "delete:/hypermotion/v1/hosts",
		},
		{
			name:      "deregister after completed sync",
			operation: destructiveDeregister,
			host:      map[string]interface{}{"is_doing": false, "status": "sync_snapshot_done", "boot_status": "not_boot"},
			wantEvent: "delete:/hypermotion/v1/hosts",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			host := make(map[string]interface{}, len(tt.host)+1)
			for key, value := range tt.host {
				host[key] = value
			}
			host["id"] = "host-1"
			api := &destructiveAPI{details: map[string]destructiveDetail{
				"host-1": {host: host},
			}}
			if err := callDestructiveHostAction(NewService(api), tt.operation, "host-1", true); err != nil {
				t.Fatal(err)
			}
			if len(api.events) != 2 || api.events[0] != "get:host-1" || api.events[1] != tt.wantEvent {
				t.Fatalf("events = %v", api.events)
			}
		})
	}
}

func TestDestructiveHostActionsRejectUnverifiedDetails(t *testing.T) {
	for _, operation := range []string{destructiveClean, destructiveDeregister} {
		for _, tt := range []struct {
			name string
			host map[string]interface{}
		}{
			{name: "wrong id", host: map[string]interface{}{"id": "host-other", "is_doing": false}},
			{name: "missing detail data", host: nil},
		} {
			t.Run(operation+"/"+tt.name, func(t *testing.T) {
				api := &destructiveAPI{details: map[string]destructiveDetail{
					"host-1": {host: tt.host},
				}}
				err := callDestructiveHostAction(NewService(api), operation, "host-1", true)
				var blocked *DestructiveHostActionBlockedError
				if !errors.As(err, &blocked) || !reflect.DeepEqual(blocked.IDs, []string{"host-1"}) {
					t.Fatalf("error = %T %v", err, err)
				}
				if api.postPath != "" || api.deletePath != "" {
					t.Fatalf("write sent after unverified detail: %v", api.events)
				}
			})
		}

		t.Run(operation+"/not found", func(t *testing.T) {
			api := &destructiveAPI{details: map[string]destructiveDetail{}}
			err := callDestructiveHostAction(NewService(api), operation, "host-1", true)
			var blocked *DestructiveHostActionBlockedError
			if !errors.As(err, &blocked) || !reflect.DeepEqual(blocked.IDs, []string{"host-1"}) {
				t.Fatalf("error = %T %v", err, err)
			}
			if api.postPath != "" || api.deletePath != "" {
				t.Fatalf("write sent after 404: %v", api.events)
			}
		})
	}
}

func TestDestructiveHostActionsPreserveDetailErrorsWithoutWriting(t *testing.T) {
	want := errors.New("detail request failed")
	api := &destructiveAPI{details: map[string]destructiveDetail{
		"host-1": {err: want},
	}}
	if err := callDestructiveHostAction(NewService(api), destructiveDeregister, "host-1", true); !errors.Is(err, want) {
		t.Fatalf("error = %v", err)
	}
	if api.deletePath != "" || len(api.events) != 1 {
		t.Fatalf("events = %v", api.events)
	}
}

func TestDestructiveHostActionsPrecheckUniqueTargetsBeforeWholeBatchWrite(t *testing.T) {
	for _, tt := range []struct {
		name          string
		secondStatus  string
		wantWrite     bool
		wantBlockedID bool
	}{
		{name: "one busy blocks all", secondStatus: "sync_doing", wantBlockedID: true},
		{name: "all idle writes once", secondStatus: "sync_snapshot_done", wantWrite: true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			api := &destructiveAPI{details: map[string]destructiveDetail{
				"host-1": {host: map[string]interface{}{"id": "host-1", "is_doing": false, "status": "sync_snapshot_done", "boot_status": "boot_done"}},
				"host-2": {host: map[string]interface{}{"id": "host-2", "is_doing": false, "status": tt.secondStatus, "boot_status": "not_boot"}},
				"host-3": {host: map[string]interface{}{"id": "host-3", "is_doing": false, "status": "sync_stopped", "boot_status": "clean_done"}},
			}}
			err := callDestructiveHostAction(NewService(api), destructiveClean, "host-1,host-1,host-2,host-3", false)
			if tt.wantBlockedID {
				var blocked *DestructiveHostActionBlockedError
				if !errors.As(err, &blocked) || !reflect.DeepEqual(blocked.IDs, []string{"host-2"}) {
					t.Fatalf("error = %T %v", err, err)
				}
				if api.postPath != "" {
					t.Fatalf("write sent for partially blocked batch: %v", api.events)
				}
			} else if err != nil {
				t.Fatal(err)
			} else if api.postPath != "/api/v2/batchDeleteInstances" {
				t.Fatalf("POST = %q", api.postPath)
			}
			wantGets := []string{"get:host-1", "get:host-2", "get:host-3"}
			if len(api.events) < len(wantGets) || !reflect.DeepEqual(api.events[:len(wantGets)], wantGets) {
				t.Fatalf("events = %v, want initial GETs %v", api.events, wantGets)
			}
			if tt.wantWrite && (len(api.events) != 4 || api.events[3] != "post:/api/v2/batchDeleteInstances") {
				t.Fatalf("events = %v", api.events)
			}
		})
	}
}

func TestDestructiveHostBodyIDExtraction(t *testing.T) {
	cleanBodies := []map[string]interface{}{
		{"batch_delete_instances": []interface{}{
			map[string]interface{}{"migration_id": "host-1"},
			map[string]interface{}{"migration_id": "host-1"},
			map[string]interface{}{"migration_id": "host-2"},
		}},
		{"batch_delete_instances": []map[string]interface{}{
			{"migration_id": "host-1"},
			{"migration_id": "host-1"},
			{"migration_id": "host-2"},
		}},
	}
	for _, body := range cleanBodies {
		got, err := cleanupValidationHostIDs(body)
		if err != nil || !reflect.DeepEqual(got, []string{"host-1", "host-2"}) {
			t.Fatalf("clean IDs = %v, err = %v", got, err)
		}
	}

	deregisterBodies := []map[string]interface{}{
		{"ids": []interface{}{"host-1", "host-1", "host-2"}},
		{"ids": []string{"host-1", "host-1", "host-2"}},
	}
	for _, body := range deregisterBodies {
		got, err := deregisterHostIDs(body)
		if err != nil || !reflect.DeepEqual(got, []string{"host-1", "host-2"}) {
			t.Fatalf("deregister IDs = %v, err = %v", got, err)
		}
	}
}

func callDestructiveHostAction(service Service, operation, ids string, force bool) error {
	if operation == destructiveClean {
		_, err := service.CleanupValidationHost(CleanupValidationHostSpec{IDs: ids})
		return err
	}
	_, err := service.Deregister(DeregisterSpec{IDs: ids, Force: force})
	return err
}
