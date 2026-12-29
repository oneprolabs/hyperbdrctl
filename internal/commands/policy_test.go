package commands

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	policyapp "hyperbdr-client/internal/app/policy"
)

const testPolicyID = "12345678-1234-1234-1234-123456789abc"
const secondPolicyID = "22345678-1234-1234-1234-123456789abc"

var testPolicyFlags = []string{"--name", "sample", "--timezone", "Asia/Shanghai", "--start-time", "2030-01-01 02:00:00",
	"--incremental", "month:last@00:00", "--full", "week:mon,fri@01:15"}

func policyTestServer(t *testing.T, handle http.HandlerFunc) {
	t.Helper()
	setUserDirs(t, t.TempDir())
	server := httptest.NewServer(handle)
	t.Cleanup(server.Close)
	t.Setenv("HYPERBDR_HOST", server.URL)
	t.Setenv("HYPERBDR_USERNAME", "")
	t.Setenv("HYPERBDR_PASSWORD", "")
	t.Setenv("HYPERBDR_API_KEY", "")
	t.Setenv("HYPERBDR_SCENE", "dr")
	t.Setenv("HYPERBDR_OUTPUT", "table")
	t.Setenv("HYPERBDR_LANG", "en")
}

func executePolicy(t *testing.T, args ...string) (string, error) {
	t.Helper()
	var output bytes.Buffer
	err := Execute(append([]string{"policy"}, args...), &output, io.Discard)
	return output.String(), err
}

func policyReply(t *testing.T, w http.ResponseWriter, data interface{}) {
	t.Helper()
	if err := json.NewEncoder(w).Encode(policyapp.Object{"code": "200", "data": data}); err != nil {
		t.Error(err)
	}
}

func policyTestBody(t *testing.T, request *http.Request) policyapp.Object {
	t.Helper()
	var body policyapp.Object
	if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
		t.Error(err)
	}
	return body
}

func TestPolicyHelpShowsExpressionsAndUsage(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, lang := range []string{"en", "zh_cn", "ja"} {
		output, err := executePolicy(t, "create", "--help", "--lang", lang)
		if err != nil {
			t.Fatal(err)
		}
		for _, text := range []string{"--incremental", "--full", "week:mon,fri@02:00", "cron:0 2 * * *", "month:#1=1d", "--dry-run", "--scene", "--limit-window", "--retain"} {
			if !strings.Contains(output, text) {
				t.Errorf("%s help missing %q:\n%s", lang, text, output)
			}
		}
		for _, text := range []string{"--file", "--incremental-every", "--preview-request", "--output"} {
			if strings.Contains(output, text) {
				t.Errorf("%s help shows removed flag %q", lang, text)
			}
		}
		update, err := executePolicy(t, "update", "--help", "--lang", lang)
		if err != nil || !strings.Contains(update, "hyperbdrctl policy detail") || !strings.Contains(update, "--delete --retain") || !strings.Contains(update, "--add --limit-window") || strings.Contains(update, "--replace") {
			t.Fatalf("incomplete update help in %s: %s (%v)", lang, update, err)
		}
		deletion, err := executePolicy(t, "delete", "--help", "--lang", lang)
		if err != nil || !strings.Contains(deletion, "hyperbdrctl policy delete --ids") || strings.Contains(deletion, "--confirm") || strings.Contains(deletion, "--force") {
			t.Fatalf("unexpected delete help in %s: %s (%v)", lang, deletion, err)
		}
		if lang == "zh_cn" && (!strings.Contains(output, "默认值 7") || !strings.Contains(output, "en / zh_cn / ja") || strings.Contains(output, "(default 7)")) {
			t.Errorf("unexpected localized flag defaults:\n%s", output)
		}
	}
}

func TestPolicyHelpLayoutAcrossLanguages(t *testing.T) {
	setUserDirs(t, t.TempDir())
	const policyDefinition = ` --name <name> --timezone <timezone> --start-time "<start_time>"`
	required := map[string]string{
		"create": policyDefinition, "check": policyDefinition, "preview": policyDefinition,
		"detail": " --id <policy_uuid>", "update": " --id <policy_uuid>",
		"export": " --id <policy_uuid>", "hosts": " --id <policy_uuid>",
		"bind": " --id <policy_uuid> --host-ids <host_ids>", "unbind": " --id <policy_uuid> --host-ids <host_ids>",
		"enable": " --ids <policy_uuids>", "disable": " --ids <policy_uuids>", "delete": " --ids <policy_uuids>",
	}
	vertical := map[string]bool{"": true, "list": true, "detail": true, "create": true, "update": true, "preview": true, "hosts": true, "eligible-hosts": true}
	languages := []struct{ lang, usage, flags, commands, notes, command, optional string }{
		{"en", "Usage", "Flags", "Commands", "Usage Notes", "<command>", "[flags]"},
		{"zh_cn", "用法", "参数", "命令", "使用说明", "<命令>", "[参数]"},
		{"ja", "使い方", "フラグ", "コマンド", "使用上の注意", "<コマンド>", "[フラグ]"},
	}
	for _, action := range append([]string{""}, policyActions...) {
		var baseFlags, baseExamples []string
		for index, locale := range languages {
			args := []string{"--help", "--lang", locale.lang}
			command := action + required[action]
			if action != "" {
				args = append([]string{action}, args...)
			} else {
				command = locale.command
			}
			help, err := executePolicy(t, args...)
			if err != nil {
				t.Fatalf("%s %s: %v", action, locale.lang, err)
			}
			usage := "\n" + locale.usage + ": hyperbdrctl policy " + command + " " + locale.optional + "\n"
			flagIndex := strings.Index(help, "\n"+locale.flags+":\n")
			notesIndex := strings.Index(help, "\n"+locale.notes+":\n")
			commandsIndex := strings.Index(help, "\n"+locale.commands+":\n")
			if usageIndex := strings.Index(help, usage); usageIndex < 0 || flagIndex <= usageIndex || notesIndex <= flagIndex ||
				(action == "" && (commandsIndex <= flagIndex || commandsIndex >= notesIndex)) || (action != "" && commandsIndex >= 0) {
				t.Fatalf("unexpected layout for %s %s; expected %q in:\n%s", action, locale.lang, usage, help)
			}
			flags, examples := policyHelpParts(help[flagIndex:notesIndex], help[notesIndex:])
			if (strings.Contains(strings.Join(flags, " "), "--vertical") != vertical[action]) || strings.Contains(strings.Join(flags, " "), "--output") {
				t.Errorf("unexpected output flags for %s %s: %v", action, locale.lang, flags)
			}
			if index == 0 {
				baseFlags, baseExamples = flags, examples
			} else if !reflect.DeepEqual(flags, baseFlags) || !reflect.DeepEqual(examples, baseExamples) {
				t.Errorf("flags or examples differ across languages for %s %s", action, locale.lang)
			}
		}
	}
}

func policyHelpParts(flagSection, notesSection string) ([]string, []string) {
	var flags, examples []string
	for _, line := range strings.Split(flagSection, "\n") {
		fields := strings.Fields(line)
		if len(fields) == 0 {
			continue
		}
		flag := fields[0]
		if strings.HasSuffix(flag, ",") && len(fields) > 1 {
			flag = fields[1]
		}
		if strings.HasPrefix(flag, "--") {
			flags = append(flags, flag)
		}
	}
	for _, line := range strings.Split(notesSection, "\n") {
		if strings.HasPrefix(line, "    hyperbdrctl ") || strings.HasPrefix(line, "      --") && len(examples) > 0 && strings.HasSuffix(examples[len(examples)-1], "\\") {
			examples = append(examples, strings.TrimSpace(line))
		}
	}
	return flags, examples
}

func TestPolicyHelpExplainsOperationalBoundaries(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for action, phrases := range map[string][]string{
		"create":  {"创建不会自动关联主机", "--dry-run 不调用后端校验规则冲突", "PowerShell"},
		"update":  {"--delete --incremental", "--dry-run 读取现有策略，不调用后端校验冲突，也不保存", "纵向显示差异表"},
		"check":   {"后端检查传入规则的冲突，不保存策略", "不按 UUID 查询现有策略"},
		"preview": {"快照保留结果为模拟结果", "--days 31 --type incremental", "窗口内没有执行点不代表策略无效"},
		"delete":  {"policy hosts --scene dr", "policy unbind --scene dr", "资源组关联需在平台控制台解除"},
		"bind":    {"policy list --scene dr", "policy eligible-hosts --scene dr", "policy hosts --scene dr"},
		"unbind":  {"policy list --scene dr", "policy hosts --scene dr", "核对剩余关联"},
	} {
		help, err := executePolicy(t, action, "--help", "--lang", "zh_cn")
		if err != nil {
			t.Fatal(err)
		}
		for _, phrase := range phrases {
			if !strings.Contains(help, phrase) {
				t.Errorf("%s help missing %q", action, phrase)
			}
		}
	}
}

func TestPolicyCreatePreviewCheckAndList(t *testing.T) {
	var requests int32
	policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
		atomic.AddInt32(&requests, 1)
		if request.Header.Get("X-SCENE") != "migration" || request.Header.Get("X-LANG") != "zh" {
			t.Errorf("unexpected headers: %v", request.Header)
		}
		switch request.URL.Path {
		case "/api/v2/getResourcePolicies":
			if request.Method != "GET" || request.URL.RawQuery != "kw=web&page=2&page_size=8" {
				t.Errorf("unexpected list request: %s %s", request.Method, request.URL)
			}
			policyReply(t, w, policyapp.Object{"items": []policyapp.Object{{"uuid": testPolicyID, "snapshot_quota": 7}}, "total": 1})
		case "/api/v2/addResourcePolicies", "/api/v2/checkResourcePolicies", "/api/v2/previewResourcePoliciesRuntimes":
			if request.Method != "POST" {
				t.Errorf("unexpected method: %s", request.Method)
			}
			body := policyTestBody(t, request)
			want := []policyapp.Object{
				{"enable": float64(1), "sync_mode": "incremental", "type": "cron", "unit": "month", "days_of_month": "last", "hour": "00", "min": "00"},
				{"enable": float64(1), "sync_mode": "full", "type": "cron", "unit": "week", "days_of_week": "0,4", "hour": "01", "min": "15"},
			}
			if body["snapshot_quota"] != "7" || body["state"] != float64(1) || !reflect.DeepEqual(policyapp.Rows(body["sync_strategies"]), want) {
				t.Errorf("unexpected strategy body: %#v", body)
			}
			if request.URL.Path == "/api/v2/previewResourcePoliciesRuntimes" {
				query := request.URL.Query()
				if query.Get("start_at") != "2030-01-30T16:00:00Z" || query.Get("end_at") != "2030-02-06T16:00:00Z" || query.Get("sync_mode") != "incremental" {
					t.Errorf("unexpected preview query: %v", query)
				}
				policyReply(t, w, policyapp.Object{"sync_strategies": []policyapp.Object{{"sync_mode": "incremental", "runtimes": []policyapp.Object{{"start_time": "2030-01-31 00:00:00"}}}}})
				return
			}
			policyReply(t, w, policyapp.Object{})
		default:
			t.Errorf("unexpected request: %s", request.URL)
			http.NotFound(w, request)
		}
	})
	common := []string{"--scene", "migration", "--lang", "zh_cn"}
	for _, action := range []string{"create", "check", "preview"} {
		args := append(append([]string{action}, common...), testPolicyFlags...)
		if action == "preview" {
			args = append(args, "--from-date", "2030-01-31", "--days", "7", "--type", "incremental")
		}
		output, err := executePolicy(t, args...)
		if err != nil {
			t.Fatal(err)
		}
		if action == "preview" && (!strings.Contains(output, "2030-01-31 00:00:00") || !strings.Contains(output, "增量同步")) {
			t.Fatalf("unexpected preview: %s", output)
		}
	}
	output, err := executePolicy(t, append([]string{"list", "--kw", "web", "--page", "2", "--page-size", "8"}, common...)...)
	if err != nil || !strings.Contains(output, "快照配额") || !strings.Contains(output, testPolicyID) || atomic.LoadInt32(&requests) != 4 {
		t.Fatalf("requests=%d, output=%q, error=%v", atomic.LoadInt32(&requests), output, err)
	}
}

func TestPolicyOfflinePreviewAndRemovedInputs(t *testing.T) {
	policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
		t.Errorf("unexpected network call: %s", request.URL)
		http.NotFound(w, request)
	})
	output, err := executePolicy(t, "create", "--name", "sample", "--timezone", "UTC", "--start-time", "2030-01-01 02:00:00", "--dry-run")
	if err != nil || !strings.Contains(output, "sample") || !strings.Contains(output, "UTC") {
		t.Fatalf("output=%q error=%v", output, err)
	}
	for _, args := range [][]string{
		{"create", "--file", "policy.json"},
		{"create", "--incremental-every", "30m"},
		{"create", "--preview-request"},
		{"update", "--id", testPolicyID, "--replace-limit-window", "1d@00:00-01:59=100 -> 1d@00:00-01:59=80"},
		{"update", "--id", testPolicyID, "--replace-retain", "year:#1=1d -> year:#1=7d"},
		{"update", "--id", testPolicyID, "--replace", "--limit-window", "1d@00:00-01:59=100", "1d@00:00-01:59=80"},
		{"list", "--output", "json"},
		{"init"},
		{"delete"},
		{"delete", "--ids", testPolicyID, "--confirm"},
		{"delete", "--ids", testPolicyID, "--force"},
		{"create", "--scene", "failback"},
	} {
		if _, err := executePolicy(t, args...); err == nil {
			t.Fatalf("expected error for %v", args)
		}
	}
}

func TestPolicyCreateCompleteStrategyFromFlags(t *testing.T) {
	var requests int32
	policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
		atomic.AddInt32(&requests, 1)
		if request.Method != "POST" || request.Header.Get("X-SCENE") != "dr" {
			t.Errorf("unexpected policy request: %s %s", request.Method, request.URL)
		}
		body := policyTestBody(t, request)
		windows := policyapp.Rows(body["speed_strategies"])
		if len(windows) != 2 || windows[0]["days"] != "1" || windows[0]["start_time"] != "00:00" || windows[0]["end_time"] != "01:59" ||
			windows[1]["days"] != "1" || windows[1]["start_time"] != "02:00" || windows[1]["end_time"] != "08:59" || windows[0]["transfer_speed"] != "100" || windows[1]["transfer_speed"] != "100" {
			t.Errorf("unexpected limit windows: %#v", windows)
		}
		retention := policyapp.Rows(body["snapshot_retention_strategies"])
		if len(retention) != 2 || !reflect.DeepEqual(retention[0]["source"], policyapp.Object{"unit": "month", "sequence": "1"}) ||
			!reflect.DeepEqual(retention[1]["source"], policyapp.Object{"unit": "year", "sequence": "1"}) {
			t.Errorf("unexpected retention rules: %#v", retention)
		}
		syncRules := policyapp.Rows(body["sync_strategies"])
		if len(syncRules) != 2 || syncRules[0]["days_of_month"] != "last" || syncRules[1]["days_of_month"] != "11,19" {
			t.Errorf("unexpected sync rules: %#v", syncRules)
		}
		policyReply(t, w, policyapp.Object{})
	})
	flags := []string{"--scene", "dr", "--name", "web-dr", "--timezone", "Asia/Shanghai", "--start-time", "2026-12-29 02:00:00", "--snapshot-quota", "7",
		"--incremental", "month:last@00:00", "--full", "month:11,19@00:00",
		"--limit-window", "1d@00:00-01:59=100", "--limit-window", "1d@02:00-08:59=100", "--retain", "month:#1=1d", "--retain", "year:#1=1d"}
	if output, err := executePolicy(t, append([]string{"create", "--dry-run"}, flags...)...); err != nil || atomic.LoadInt32(&requests) != 0 || !strings.Contains(output, "year:#1=1d") {
		t.Fatalf("local preview made %d requests, error=%v", atomic.LoadInt32(&requests), err)
	}
	for _, action := range []string{"check", "preview", "create"} {
		if _, err := executePolicy(t, append([]string{action}, flags...)...); err != nil {
			t.Fatalf("%s: %v", action, err)
		}
	}
	if atomic.LoadInt32(&requests) != 3 {
		t.Fatalf("made %d requests, want 3", atomic.LoadInt32(&requests))
	}
}

func TestPolicyUpdatePreservesRulesAndGuardsScene(t *testing.T) {
	for _, wrongScene := range []bool{false, true} {
		t.Run(fmt.Sprintf("wrong scene %t", wrongScene), func(t *testing.T) {
			var writes int32
			speed := []policyapp.Object{{"type": "cron", "unit": "day", "transfer_speed": "10"}}
			full := policyapp.Object{"enable": float64(1), "sync_mode": "full", "legacy": "preserve"}
			policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
				switch request.URL.Path {
				case "/api/v2/getResourcePoliciesDetail":
					scene := "dr"
					if wrongScene {
						scene = "migration"
					}
					policyReply(t, w, policyapp.Object{"uuid": testPolicyID, "name": "test", "scene": scene, "state": 0,
						"snapshot_quota": 7, "active_time": "2030-01-01 01:00:00", "timezone": "UTC",
						"sync_strategies": []policyapp.Object{full}, "speed_strategies": speed, "expand_strategies": policyapp.Object{"retry_sync_cnt": 5}})
				case "/api/v2/updateResourcePolicies", "/api/v2/checkResourcePolicies":
					if request.URL.Path == "/api/v2/updateResourcePolicies" {
						atomic.AddInt32(&writes, 1)
					}
					body := policyTestBody(t, request)
					rules := policyapp.Rows(body["sync_strategies"])
					metadata, _ := body["expand_strategies"].(policyapp.Object)
					if request.Method != "POST" || body["resource_policy_uuid"] != testPolicyID || body["uuid"] != testPolicyID || body["snapshot_quota"] != "14" || body["state"] != float64(0) ||
						!reflect.DeepEqual(policyapp.Rows(body["speed_strategies"]), speed) || len(rules) != 2 || !reflect.DeepEqual(rules[0], full) || rules[1]["mins"] != "25" || metadata["retry_sync_cnt"] != float64(5) {
						t.Errorf("unexpected update body: %#v", body)
					}
					policyReply(t, w, nil)
				default:
					t.Errorf("unexpected request: %s", request.URL)
					http.NotFound(w, request)
				}
			})
			_, err := executePolicy(t, "update", "--id", testPolicyID, "--snapshot-quota", "14", "--incremental", "25m")
			if wrongScene {
				if err == nil || atomic.LoadInt32(&writes) != 0 {
					t.Fatalf("cross-scene write was not rejected: %v", err)
				}
			} else if err != nil || atomic.LoadInt32(&writes) != 1 {
				t.Fatalf("update writes=%d, error=%v", atomic.LoadInt32(&writes), err)
			}
		})
	}
}

func TestPolicyUpdateEditsMatchedRules(t *testing.T) {
	for _, test := range []struct {
		name     string
		args     []string
		limits   []string
		retain   []string
		wantErr  string
		dryRun   bool
		conflict bool
	}{
		{name: "add", args: []string{"--add", "--limit-window", "1d@09:00-18:00=50", "--retain", "year:#1=7d"},
			limits: []string{"1d@00:00-01:59=100", "off:1d@02:00-08:59=100", "1d@09:00-18:00=50"}, retain: []string{"month:#1=1d", "year:#1=7d"}},
		{name: "delete", args: []string{"--delete", "--limit-window", "off:1d@02:00-08:59=100", "--retain", "month:#1=1d"}, limits: []string{"1d@00:00-01:59=100"}},
		{name: "dry run", args: []string{"--delete", "--limit-window", "1d@00:00-01:59=100", "--dry-run"}, dryRun: true},
		{name: "duplicate", args: []string{"--add", "--limit-window", "1d@00:00-01:59=100"}, wantErr: "already exists"},
		{name: "missing", args: []string{"--delete", "--limit-window", "1d@00:00-01:59=80"}, wantErr: "No rule matches"},
		{name: "conflicting flags", args: []string{"--add", "--delete", "--limit-window", "1d@00:00-01:59=100"}, wantErr: "Do not combine"},
		{name: "check failure", args: []string{"--add", "--limit-window", "1d@00:00-21:00=80"}, conflict: true, wantErr: "Windows overlap"},
	} {
		t.Run(test.name, func(t *testing.T) {
			var checks, writes int32
			draft := policyapp.NewDraft()
			draft.Name, draft.Timezone, draft.StartTime = "test", "UTC", "2030-01-01 01:00:00"
			if err := draft.SetRuleFlags([]string{"1d@00:00-01:59=100", "off:1d@02:00-08:59=100"}, []string{"month:#1=1d"}); err != nil {
				t.Fatal(err)
			}
			current, err := draft.Payload()
			if err != nil {
				t.Fatal(err)
			}
			current["uuid"], current["scene"] = testPolicyID, "dr"
			policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
				switch request.URL.Path {
				case "/api/v2/getResourcePoliciesDetail":
					policyReply(t, w, current)
				case "/api/v2/checkResourcePolicies", "/api/v2/updateResourcePolicies":
					if request.URL.Path == "/api/v2/checkResourcePolicies" {
						atomic.AddInt32(&checks, 1)
						if test.conflict {
							_ = json.NewEncoder(w).Encode(policyapp.Object{"code": "bad-policy", "title": "Windows overlap"})
							return
						}
					} else {
						atomic.AddInt32(&writes, 1)
					}
					body := policyTestBody(t, request)
					if body["uuid"] != testPolicyID || body["snapshot_quota"] != "7" {
						t.Errorf("update lost policy identity or quota: %#v", body)
					}
					for group, want := range map[string][]string{policyapp.LimitRules: test.limits, policyapp.RetentionRules: test.retain} {
						var got []string
						for _, rule := range policyapp.Rows(body[group]) {
							got = append(got, policyapp.RuleExpression(group, rule))
						}
						if !reflect.DeepEqual(got, want) {
							t.Errorf("%s = %v, want %v", group, got, want)
						}
					}
					policyReply(t, w, nil)
				default:
					t.Errorf("unexpected request %s", request.URL)
					http.NotFound(w, request)
				}
			})
			output, err := executePolicy(t, append([]string{"update", "--id", testPolicyID}, test.args...)...)
			if test.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), test.wantErr) || atomic.LoadInt32(&writes) != 0 || !test.conflict && atomic.LoadInt32(&checks) != 0 {
					t.Fatalf("unexpected result: %v, checks=%d, writes=%d", err, checks, writes)
				}
			} else if test.dryRun {
				if err != nil || atomic.LoadInt32(&checks) != 0 || atomic.LoadInt32(&writes) != 0 || !strings.Contains(output, "1d@00:00-01:59=100") {
					t.Fatalf("unexpected dry run: %q, %v, checks=%d, writes=%d", output, err, checks, writes)
				}
			} else if err != nil || atomic.LoadInt32(&checks) != 1 || atomic.LoadInt32(&writes) != 1 {
				t.Fatalf("unexpected result: %v, checks=%d, writes=%d", err, checks, writes)
			}
		})
	}
}

func TestPolicyToggleReportsPartialStateChange(t *testing.T) {
	var writes int32
	policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/api/v2/getResourcePoliciesDetail":
			id := request.URL.Query().Get("resource_policy_uuid")
			state := 0
			if id == testPolicyID && atomic.LoadInt32(&writes) != 0 {
				state = 1
			}
			policyReply(t, w, policyapp.Object{"uuid": id, "state": state, "scene": "dr"})
		case "/api/v2/batchResourcePoliciesToggle":
			atomic.AddInt32(&writes, 1)
			if payloads := policyapp.Rows(policyTestBody(t, request)["payloads"]); len(payloads) != 2 || payloads[1]["uuid"] != secondPolicyID || payloads[1]["state"] != float64(1) {
				t.Errorf("unexpected toggle payloads: %#v", payloads)
			}
			policyReply(t, w, nil)
		default:
			t.Errorf("unexpected path %s", request.URL)
			http.NotFound(w, request)
		}
	})
	if _, err := executePolicy(t, "enable", "--ids", testPolicyID+","+secondPolicyID); err == nil || !strings.Contains(err.Error(), secondPolicyID) || strings.Contains(err.Error(), testPolicyID) || atomic.LoadInt32(&writes) != 1 {
		t.Fatalf("writes=%d error=%v", atomic.LoadInt32(&writes), err)
	}
}

func TestPolicyBindingSafety(t *testing.T) {
	for _, scenario := range []string{"bind", "unbind", "already-bound", "ineligible"} {
		t.Run(scenario, func(t *testing.T) {
			var writes int32
			policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
				switch request.URL.Path {
				case "/api/v2/getResourcePoliciesDetail":
					policyReply(t, w, policyapp.Object{"uuid": testPolicyID, "scene": "dr"})
				case "/api/v2/postResourceAssociatePolicies":
					if want := []policyapp.Object{{"type": "hosts", "external_id": "host-a"}}; !reflect.DeepEqual(policyapp.Rows(policyTestBody(t, request)["payloads"]), want) {
						t.Errorf("wrong association query, want %#v", want)
					}
					items := []policyapp.Object{}
					if scenario == "already-bound" {
						items = append(items, policyapp.Object{"external_id": "host-a", "resource_policy_uuid": secondPolicyID, "resource_policy": policyapp.Object{"scene": "dr"}})
					} else if scenario == "unbind" {
						items = append(items, policyapp.Object{"external_id": "host-a", "resource_policy_uuid": testPolicyID})
					}
					policyReply(t, w, policyapp.Object{"items": items})
				case "/api/v2/getHosts":
					query := request.URL.Query()
					if query.Get("ids") != "host-a" || query.Get("is_boot_configs") != "1" || query.Get("is_group_id") != "0" {
						t.Errorf("wrong eligibility query: %v", query)
					}
					hosts := []policyapp.Object{}
					if scenario == "bind" {
						hosts = append(hosts, policyapp.Object{"id": "host-a"})
					}
					policyReply(t, w, policyapp.Object{"hosts": hosts})
				case "/api/v2/batchResourcePoliciesAssociate", "/api/v2/batchResourcePoliciesDisassociate":
					atomic.AddInt32(&writes, 1)
					if (scenario == "unbind") != strings.HasSuffix(request.URL.Path, "Disassociate") {
						t.Errorf("wrong binding endpoint: %s", request.URL)
					}
					want := []policyapp.Object{{"type": "hosts", "external_id": "host-a", "resource_policy_uuid": testPolicyID}}
					if !reflect.DeepEqual(policyapp.Rows(policyTestBody(t, request)["payloads"]), want) {
						t.Errorf("wrong association change, want %#v", want)
					}
					policyReply(t, w, nil)
				default:
					t.Errorf("unexpected path %s", request.URL)
					http.NotFound(w, request)
				}
			})
			command := "bind"
			if scenario == "unbind" {
				command = "unbind"
			}
			_, err := executePolicy(t, command, "--id", testPolicyID, "--host-ids", "host-a,host-a")
			if scenario == "bind" || scenario == "unbind" {
				if err != nil || atomic.LoadInt32(&writes) != 1 {
					t.Fatalf("writes=%d error=%v", atomic.LoadInt32(&writes), err)
				}
			} else if err == nil || atomic.LoadInt32(&writes) != 0 {
				t.Fatalf("invalid binding was not rejected: %v", err)
			}
		})
	}
}

func TestPolicyDeleteWithoutConfirmation(t *testing.T) {
	for _, test := range []struct {
		name     string
		conflict string
	}{
		{name: "unbound"},
		{name: "host bound", conflict: "Policy has a host association"},
		{name: "resource group bound", conflict: "Policy has a resource group association"},
	} {
		t.Run(test.name, func(t *testing.T) {
			var writes int32
			policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
				switch request.URL.Path {
				case "/api/v2/getResourcePoliciesDetail":
					policyReply(t, w, policyapp.Object{"uuid": testPolicyID, "scene": "dr"})
				case "/api/v2/batchResourcePoliciesDelete":
					atomic.AddInt32(&writes, 1)
					body := policyTestBody(t, request)
					if request.Method != "POST" || !reflect.DeepEqual(body["uuids"], []interface{}{testPolicyID}) || !reflect.DeepEqual(body["payload"], policyapp.Object{"force": float64(0)}) {
						t.Errorf("unexpected delete request: %s %#v", request.Method, body)
					}
					if test.conflict != "" {
						w.WriteHeader(http.StatusConflict)
						_ = json.NewEncoder(w).Encode(policyapp.Object{"title": test.conflict})
						return
					}
					policyReply(t, w, nil)
				default:
					t.Errorf("unexpected path %s", request.URL)
					http.NotFound(w, request)
				}
			})
			_, err := executePolicy(t, "delete", "--ids", testPolicyID)
			if atomic.LoadInt32(&writes) != 1 || (test.conflict == "" && err != nil) || (test.conflict != "" && (err == nil || !strings.Contains(err.Error(), test.conflict))) {
				t.Fatalf("unexpected delete result: writes=%d error=%v", writes, err)
			}
		})
	}
}

func TestPolicyCheckSurfacesBackendConflictsWithoutWriting(t *testing.T) {
	for _, conflict := range []string{"Sync schedules collide", "Limit windows overlap", "Retention exhausts the snapshot quota"} {
		t.Run(conflict, func(t *testing.T) {
			var checks int32
			policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
				if request.Method != "POST" || request.URL.Path != "/api/v2/checkResourcePolicies" {
					t.Errorf("unexpected request %s %s", request.Method, request.URL)
					http.NotFound(w, request)
					return
				}
				atomic.AddInt32(&checks, 1)
				_ = json.NewEncoder(w).Encode(policyapp.Object{"code": "bad-policy", "title": conflict})
			})
			if _, err := executePolicy(t, append([]string{"check"}, testPolicyFlags...)...); err == nil || !strings.Contains(err.Error(), conflict) || atomic.LoadInt32(&checks) != 1 {
				t.Fatalf("checks=%d, got %v, want %q", atomic.LoadInt32(&checks), err, conflict)
			}
		})
	}
}

func TestPolicyExportAndHostLists(t *testing.T) {
	policyTestServer(t, func(w http.ResponseWriter, request *http.Request) {
		query := request.URL.Query()
		switch request.URL.Path {
		case "/api/v2/getResourcePoliciesDetail":
			policyReply(t, w, policyapp.Object{"uuid": testPolicyID, "scene": "dr", "name": "web", "state": 0,
				"snapshot_quota": 7, "active_time": "2030-01-01 01:00:00", "timezone": "UTC",
				"sync_strategies": []policyapp.Object{{"sync_mode": "incremental", "type": "interval", "unit": "min", "mins": "20", "enable": 1}}})
		case "/api/v2/getResourcePoliciesDetailHosts":
			if query.Get("resource_policy_uuid") != testPolicyID || query.Get("kw") != "web" {
				t.Errorf("unexpected bound hosts query: %v", query)
			}
			policyReply(t, w, policyapp.Object{"items": []policyapp.Object{{"id": "web-1"}}})
		case "/api/v2/getResourcePoliciesHosts":
			if query.Get("status") != "unbound" || query.Get("rt_boot_config") != "1" || query.Get("rt_vm") != "1" {
				t.Errorf("unexpected eligible hosts query: %v", query)
			}
			policyReply(t, w, policyapp.Object{"hosts": []policyapp.Object{{"id": "web-2"}}})
		default:
			t.Errorf("unexpected request %s", request.URL)
			http.NotFound(w, request)
		}
	})
	createCommand, err := executePolicy(t, "export", "--id", testPolicyID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(createCommand, "hyperbdrctl policy create ") || !strings.Contains(createCommand, "--disabled --incremental '20m'") || strings.Contains(createCommand, testPolicyID) {
		t.Fatalf("unexpected exported command %s", createCommand)
	}
	for _, test := range []struct {
		args []string
		want string
	}{
		{[]string{"hosts", "--id", testPolicyID, "--kw", "web"}, "web-1"},
		{[]string{"eligible-hosts"}, "web-2"},
	} {
		output, err := executePolicy(t, test.args...)
		if err != nil || !strings.Contains(output, test.want) {
			t.Fatalf("got %q %v, want %q", output, err, test.want)
		}
	}
}
