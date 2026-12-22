package commongateway

import (
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"

	"hyperbdr-client/internal/client"
	workflow "hyperbdr-client/internal/workflow/commongatewaycreate"
)

type QueryAPI interface {
	Get(path string, q url.Values) (client.APIResponse, error)
}

type API interface {
	QueryAPI
	Post(path string, body interface{}) (client.APIResponse, error)
	Delete(path string, body interface{}) (client.APIResponse, error)
}

type Queries struct{ api QueryAPI }

func NewQueries(api QueryAPI) Queries { return Queries{api: api} }

type Service struct {
	Queries
	api API
}

func NewService(api API) Service { return Service{Queries: NewQueries(api), api: api} }

type ListSpec struct {
	StorageType string
	Page        int
	PageSize    int
}

type CreateSpec = workflow.Spec
type PreparedCreateRequest = workflow.PreparedRequest

func (s Queries) List(spec ListSpec) (client.APIResponse, error) {
	q := url.Values{}
	if strings.TrimSpace(spec.StorageType) != "" {
		kind := normalizeStorageType(spec.StorageType)
		if kind == "" {
			return client.APIResponse{}, fmt.Errorf("storage-type must be block or object")
		}
		q.Set("apply_type", kind)
	}
	if spec.Page > 0 {
		q.Set("page_num", strconv.Itoa(spec.Page))
	}
	if spec.PageSize > 0 {
		q.Set("page_size", fmt.Sprintf("%d", spec.PageSize))
	}
	return s.api.Get("/api/v2/getGeneralStorages", q)
}

func (s Service) Detail(id string) (client.APIResponse, error) {
	if strings.TrimSpace(id) == "" {
		return client.APIResponse{}, fmt.Errorf("id is required")
	}
	if _, err := s.Lookup(id, ""); err != nil {
		return client.APIResponse{}, err
	}
	return s.api.Get(accountPath(id), nil)
}

func (s Service) PrepareCreate(spec CreateSpec) (PreparedCreateRequest, error) {
	return workflow.BuildRequest(spec)
}

func (s Service) Create(spec CreateSpec) (client.APIResponse, error) {
	prepared, err := s.PrepareCreate(spec)
	if err != nil {
		return client.APIResponse{}, err
	}
	return s.api.Post(prepared.Path, prepared.Body)
}

func (s Service) InstallCommand(storageType string) (string, string, error) {
	var field string
	switch normalizeStorageType(storageType) {
	case "generalstorage":
		field = "s3gateway_install_url"
	case "objectstorage":
		field = "s3gateway_obs_install_url"
	default:
		return "", "", fmt.Errorf("storage-type must be block or object")
	}
	resp, err := s.installationInfo()
	if err != nil {
		return "", "", err
	}
	data, _ := resp.Data.(map[string]interface{})
	command, _ := data[field].(string)
	if strings.TrimSpace(command) == "" {
		return "", "", fmt.Errorf("platform did not return %s", field)
	}
	return field, command, nil
}

func (s Service) Images() (map[string]interface{}, error) {
	resp, err := s.installationInfo()
	if err != nil {
		return nil, err
	}
	data, _ := resp.Data.(map[string]interface{})
	images := make(map[string]interface{}, 2)
	for _, key := range []string{"image_download_addr", "image_download_addr_iso"} {
		if link, ok := data[key].(string); ok && strings.TrimSpace(link) != "" {
			images[key] = link
		}
	}
	if len(images) == 0 {
		return nil, fmt.Errorf("platform did not return any transition host image links")
	}
	return images, nil
}

func (s Service) installationInfo() (client.APIResponse, error) {
	resp, err := s.api.Get("/api/v2/getGeneralStorageImageDownloadAddr", nil)
	if err != nil {
		var httpError client.HTTPError
		if errors.As(err, &httpError) {
			return client.APIResponse{}, fmt.Errorf("could not fetch transition host installation information (HTTP %d)", httpError.StatusCode)
		}
		return client.APIResponse{}, fmt.Errorf("could not fetch transition host installation information")
	}
	return resp, nil
}

func (s Service) Delete(id string, force bool) (client.APIResponse, error) {
	if strings.TrimSpace(id) == "" {
		return client.APIResponse{}, fmt.Errorf("id is required")
	}
	if _, err := s.Lookup(id, ""); err != nil {
		return client.APIResponse{}, err
	}
	query := url.Values{"force": {strconv.FormatBool(force)}}
	return s.api.Delete(accountPath(id)+"?"+query.Encode(), map[string]string{"id": id})
}

func accountPath(id string) string {
	return "/hypermotion/v1/cloud_accounts/" + url.PathEscape(id)
}

func (s Queries) Disks(id string) (client.APIResponse, error) {
	if strings.TrimSpace(id) == "" {
		return client.APIResponse{}, fmt.Errorf("id is required")
	}
	return s.api.Get("/api/v2/getGeneralStorageDisks", url.Values{"storage_id": []string{id}})
}

func (s Service) SetMapping(id string, mapping map[string]string) (client.APIResponse, error) {
	if strings.TrimSpace(id) == "" {
		return client.APIResponse{}, fmt.Errorf("id is required")
	}
	if len(mapping) == 0 {
		return client.APIResponse{}, fmt.Errorf("disk-mapping is required")
	}
	devices := make(map[string]bool, len(mapping))
	for index, device := range mapping {
		number, err := strconv.Atoi(index)
		if err != nil || number < 0 || strconv.Itoa(number) != index || !strings.HasPrefix(device, "/dev/") || strings.TrimSpace(device) != device || len(device) == len("/dev/") || devices[device] {
			return client.APIResponse{}, fmt.Errorf("disk mapping requires unique /dev/ paths and nonnegative disk indexes")
		}
		devices[device] = true
	}
	if _, err := s.Lookup(id, "block"); err != nil {
		return client.APIResponse{}, err
	}
	resp, err := s.Disks(id)
	if err != nil {
		return client.APIResponse{}, err
	}
	data, _ := resp.Data.(map[string]interface{})
	disks, _ := data["disks"].([]interface{})
	for _, disk := range disks {
		row, _ := disk.(map[string]interface{})
		path, _ := row["dev_path"].(string)
		delete(devices, path)
	}
	if len(devices) != 0 {
		return client.APIResponse{}, fmt.Errorf("disk mapping contains devices not reported by the gateway")
	}
	return s.api.Post("/api/v2/setGeneralStorageDiskMapping", map[string]interface{}{
		"storage_id":   id,
		"disk_mapping": mapping,
	})
}

func normalizeStorageType(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "block", "generalstorage", "general_storage":
		return "generalstorage"
	case "object", "objectstorage", "object_storage":
		return "objectstorage"
	default:
		return ""
	}
}
