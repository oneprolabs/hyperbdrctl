package commongateway

import (
	"net/url"
	"testing"
	"time"

	"hyperbdr-client/internal/client"
)

type fakeAPI struct {
	getPath  string
	getQ     url.Values
	postPath string
	postBody interface{}
	data     interface{}
	get      func(url.Values) interface{}
}

func (f *fakeAPI) Get(path string, q url.Values) (client.APIResponse, error) {
	f.getPath, f.getQ = path, q
	if f.get != nil {
		return client.APIResponse{Data: f.get(q)}, nil
	}
	return client.APIResponse{Data: f.data}, nil
}

func (f *fakeAPI) Delete(path string, body interface{}) (client.APIResponse, error) {
	return f.Post(path, body)
}

func (f *fakeAPI) Post(path string, body interface{}) (client.APIResponse, error) {
	f.postPath, f.postBody = path, body
	return client.APIResponse{Data: map[string]interface{}{}}, nil
}

func TestListUsesGeneralStorageEndpoint(t *testing.T) {
	api := &fakeAPI{}
	_, err := NewService(api).List(ListSpec{StorageType: "object", Page: 2, PageSize: 10})
	if err != nil {
		t.Fatal(err)
	}
	if api.getPath != "/api/v2/getGeneralStorages" || api.getQ.Get("apply_type") != "objectstorage" || api.getQ.Get("page_num") != "2" {
		t.Fatalf("path=%q query=%v", api.getPath, api.getQ)
	}
}

func TestInstallCommandUsesDownloadEndpoint(t *testing.T) {
	api := &fakeAPI{data: map[string]interface{}{"s3gateway_install_url": "block command", "s3gateway_obs_install_url": "object command"}}
	field, command, err := NewService(api).InstallCommand("block")
	if err != nil {
		t.Fatal(err)
	}
	if api.getPath != "/api/v2/getGeneralStorageImageDownloadAddr" || len(api.getQ) != 0 || field != "s3gateway_install_url" || command != "block command" {
		t.Fatalf("path=%q query=%v", api.getPath, api.getQ)
	}
}

func TestInvalidCommonGatewayInputsNeverCallAPI(t *testing.T) {
	api := &fakeAPI{}
	service := NewService(api)
	if _, err := service.List(ListSpec{StorageType: "HyperGate"}); err == nil {
		t.Fatal("accepted invalid storage type")
	}
	if _, _, err := service.InstallCommand("invalid"); err == nil {
		t.Fatal("accepted invalid installation storage type")
	}
	if _, err := service.SetMapping("gateway", map[string]string{"0": "/dev/vda", "1": "/dev/vda"}); err == nil {
		t.Fatal("accepted duplicate target device")
	}
	if _, err := service.Wait(WaitSpec{ID: "gateway", Timeout: -1}); err == nil {
		t.Fatal("accepted negative wait timeout")
	}
	if api.getPath != "" || api.postPath != "" {
		t.Fatal("invalid input reached the API")
	}
}

func TestCommonGatewayWaitFindsPaginatedRegistration(t *testing.T) {
	var pages []string
	api := &fakeAPI{get: func(query url.Values) interface{} {
		pages = append(pages, query.Get("page_num"))
		data := map[string]interface{}{"total": float64(2)}
		switch len(pages) {
		case 1:
			data["general_storages"] = []interface{}{}
		case 2:
			data["general_storages"] = []interface{}{map[string]interface{}{"uuid": "other"}}
		default:
			data["general_storages"] = []interface{}{map[string]interface{}{"uuid": "gateway", "status": "finished"}}
		}
		return data
	}}
	result, err := NewService(api).Wait(WaitSpec{ID: "gateway", Timeout: time.Second})
	if err != nil || result.Failed || len(pages) != 3 || pages[2] != "2" {
		t.Fatalf("result=%+v error=%v pages=%v", result, err, pages)
	}
}

func TestCommonGatewayWaitDoesNotConfuseHealthAndRegistration(t *testing.T) {
	for _, test := range []struct{ status, want string }{{"creating", "timeout"}, {"create_failed", "failed"}, {"in-use", "success"}} {
		t.Run(test.status, func(t *testing.T) {
			api := &fakeAPI{data: map[string]interface{}{"general_storages": []interface{}{
				map[string]interface{}{"uuid": "gateway", "status": test.status, "display_available": "online"},
			}}}
			result, err := NewService(api).Wait(WaitSpec{ID: "gateway"})
			if err != nil || len(result.Rows) != 1 || result.Rows[0]["result"] != test.want {
				t.Fatalf("result=%+v error=%v", result, err)
			}
		})
	}
}
