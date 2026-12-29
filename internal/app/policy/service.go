package policy

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"hyperbdr-client/internal/client"
)

const (
	listPath      = "/api/v2/getResourcePolicies"
	detailPath    = "/api/v2/getResourcePoliciesDetail"
	hostsPath     = "/api/v2/getResourcePoliciesDetailHosts"
	eligiblePath  = "/api/v2/getResourcePoliciesHosts"
	checkPath     = "/api/v2/checkResourcePolicies"
	previewPath   = "/api/v2/previewResourcePoliciesRuntimes"
	createPath    = "/api/v2/addResourcePolicies"
	updatePath    = "/api/v2/updateResourcePolicies"
	deletePath    = "/api/v2/batchResourcePoliciesDelete"
	togglePath    = "/api/v2/batchResourcePoliciesToggle"
	boundPath     = "/api/v2/postResourceAssociatePolicies"
	hostListPath  = "/api/v2/getHosts"
	associatePath = "/api/v2/batchResourcePoliciesAssociate"
	unbindPath    = "/api/v2/batchResourcePoliciesDisassociate"
)

var uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

type API interface {
	Get(string, url.Values) (client.APIResponse, error)
	Post(string, url.Values, Object) (client.APIResponse, error)
	Write(string, Object) (client.APIResponse, error)
}

type Service struct {
	api   API
	scene string
}

func NewService(api API, scene string) Service { return Service{api: api, scene: scene} }

func PolicyID(value string) (string, error) {
	value = strings.TrimSpace(value)
	if !uuidPattern.MatchString(value) {
		return "", Invalid("id", value)
	}
	return strings.ToLower(value), nil
}

func IDs(value string, policies bool) ([]string, error) {
	ids := []string{}
	seen := map[string]bool{}
	for _, item := range strings.Split(value, ",") {
		id := strings.TrimSpace(item)
		if policies {
			var err error
			if id, err = PolicyID(id); err != nil {
				return nil, err
			}
		} else if id == "" || strings.ContainsAny(id, " \r\n\t") {
			return nil, Invalid("host_ids")
		}
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	return ids, nil
}

func Page(page, size int, keyword string) (url.Values, error) {
	if page < 1 || size < 1 {
		return nil, Invalid("pagination")
	}
	query := url.Values{"page": {strconv.Itoa(page)}, "page_size": {strconv.Itoa(size)}}
	if keyword = strings.TrimSpace(keyword); keyword != "" {
		query.Set("kw", keyword)
	}
	return query, nil
}

func (s Service) List(query url.Values) (client.APIResponse, error) {
	return s.api.Get(listPath, query)
}

func (s Service) Detail(id string) (client.APIResponse, Object, error) {
	resp, err := s.api.Get(detailPath, url.Values{"resource_policy_uuid": {id}})
	if err != nil {
		return resp, nil, err
	}
	row, ok := resp.Data.(Object)
	if !ok || !strings.EqualFold(Text(row["uuid"]), id) {
		return resp, nil, Invalid("not_found", id)
	}
	if Text(row["scene"]) != s.scene {
		return resp, nil, Invalid("scene_mismatch", id, s.scene)
	}
	return resp, row, nil
}

func (s Service) Hosts(id string, query url.Values) (client.APIResponse, error) {
	if _, _, err := s.Detail(id); err != nil {
		return client.APIResponse{}, err
	}
	query.Set("resource_policy_uuid", id)
	return s.api.Get(hostsPath, query)
}

func (s Service) Eligible(query url.Values) (client.APIResponse, error) {
	query.Set("status", "unbound")
	query.Set("rt_vm", "1")
	query.Set("rt_boot_config", "1")
	return s.api.Get(eligiblePath, query)
}

func (s Service) Check(body Object) (client.APIResponse, error) {
	return s.api.Post(checkPath, nil, body)
}

func (s Service) Preview(query url.Values, body Object) (client.APIResponse, error) {
	return s.api.Post(previewPath, query, body)
}

func (s Service) Create(body Object) (client.APIResponse, error) {
	return s.api.Write(createPath, body)
}

func (s Service) Update(body Object) (client.APIResponse, error) {
	return s.api.Write(updatePath, body)
}

func (s Service) Delete(ids []string) (client.APIResponse, error) {
	for _, id := range ids {
		if _, _, err := s.Detail(id); err != nil {
			return client.APIResponse{}, err
		}
	}
	return s.api.Write(deletePath, Object{"uuids": ids, "payload": Object{"force": 0}})
}

func (s Service) Toggle(ids []string, on bool) (client.APIResponse, error) {
	payloads := []Object{}
	for _, id := range ids {
		if _, _, err := s.Detail(id); err != nil {
			return client.APIResponse{}, err
		}
		payloads = append(payloads, Object{"uuid": id, "state": boolInt(on)})
	}
	resp, err := s.api.Write(togglePath, Object{"payloads": payloads})
	if err != nil {
		return resp, err
	}
	failed := []string{}
	for _, id := range ids {
		_, row, err := s.Detail(id)
		state := Text(row["state"])
		if err != nil || (state != "0" && state != "1") || enabled(row["state"]) != on {
			failed = append(failed, id)
		}
	}
	if len(failed) > 0 {
		return resp, Invalid("toggle_unconfirmed", strings.Join(failed, ", "))
	}
	return resp, nil
}

func (s Service) Bind(id string, hostIDs []string, bind bool) (client.APIResponse, error) {
	if _, _, err := s.Detail(id); err != nil {
		return client.APIResponse{}, err
	}
	lookup := make([]Object, 0, len(hostIDs))
	for _, hostID := range hostIDs {
		lookup = append(lookup, Object{"type": "hosts", "external_id": hostID})
	}
	resp, err := s.api.Post(boundPath, nil, Object{"payloads": lookup})
	if err != nil {
		return resp, err
	}
	data, ok := resp.Data.(Object)
	if !ok || data["items"] == nil {
		return client.APIResponse{}, Invalid("binding_data")
	}
	associations, ok := objects(data["items"])
	if !ok {
		return client.APIResponse{}, Invalid("binding_data")
	}
	bound := map[string]bool{}
	for _, row := range associations {
		hostID, current := Text(row["external_id"]), Text(row["resource_policy_uuid"])
		if !contains(hostIDs, hostID) || current == "" {
			continue
		}
		if strings.EqualFold(current, id) {
			bound[hostID] = true
			continue
		}
		nested, _ := row["resource_policy"].(Object)
		scene := Text(nested["scene"])
		if bind && (scene == s.scene || (scene != "dr" && scene != "migration")) {
			return client.APIResponse{}, Invalid("already_bound", hostID, current)
		}
	}
	payloads := []Object{}
	changes := []string{}
	for _, hostID := range hostIDs {
		if bind == bound[hostID] {
			continue
		}
		payloads = append(payloads, Object{"type": "hosts", "external_id": hostID, "resource_policy_uuid": id})
		changes = append(changes, hostID)
	}
	if len(payloads) == 0 {
		return client.APIResponse{}, Invalid("no_binding_change")
	}
	if !bind {
		return s.api.Write(unbindPath, Object{"payloads": payloads})
	}
	if err := s.checkEligible(changes); err != nil {
		return client.APIResponse{}, err
	}
	return s.api.Write(associatePath, Object{"payloads": payloads})
}

func (s Service) checkEligible(ids []string) error {
	const chunkSize = 30
	for offset := 0; offset < len(ids); offset += chunkSize {
		end := offset + chunkSize
		if end > len(ids) {
			end = len(ids)
		}
		chunk := ids[offset:end]
		resp, err := s.api.Get(hostListPath, url.Values{
			"ids": {strings.Join(chunk, ",")}, "is_boot_configs": {"1"}, "is_group_id": {"0"},
			"page": {"1"}, "page_size": {strconv.Itoa(len(chunk))},
		})
		if err != nil {
			return err
		}
		data, _ := resp.Data.(Object)
		found := map[string]bool{}
		for _, row := range Rows(data["hosts"]) {
			found[Text(row["id"])] = true
		}
		for _, id := range chunk {
			if !found[id] {
				return Invalid("host_ineligible", id)
			}
		}
	}
	return nil
}
