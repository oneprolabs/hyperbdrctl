package commands

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestTransitionHostManagement(t *testing.T) {
	dir := t.TempDir()
	setUserDirs(t, dir)
	t.Setenv("HYPERBDR_SCENE", "dr")
	mappingFile := filepath.Join(dir, "mapping.json")
	if err := os.WriteFile(mappingFile, []byte(`{"0":"/dev/vda","1":"/dev/vdb"}`), 0600); err != nil {
		t.Fatal(err)
	}
	secretFile := filepath.Join(dir, "credential.txt")
	const secret = "test-only-credential"
	if err := os.WriteFile(secretFile, []byte(secret+"\r\n"), 0600); err != nil {
		t.Fatal(err)
	}
	const list = "GET /api/v2/getGeneralStorages"
	const create = "POST /hypermotion/v1/targets"
	const detail = "GET /hypermotion/v1/cloud_accounts/block-id"
	const disks = "GET /api/v2/getGeneralStorageDisks"
	const setup = "GET /api/v2/getGeneralStorageImageDownloadAddr"
	const remove = "DELETE /hypermotion/v1/cloud_accounts/block-id"
	const setMapping = "POST /api/v2/setGeneralStorageDiskMapping"
	for _, test := range []struct {
		name       string
		args       []string
		requests   []string
		want       []string
		unwanted   []string
		wantErr    string
		applyType  string
		createType string
		createAuth string
	}{
		{name: "list", args: []string{"list", "--page", "2", "--page-size", "20"}, requests: []string{list}, want: []string{"Console Access to Transition Host", "Transition Host Access to Console", "10729", "Online"}},
		{name: "filtered JSON list", args: []string{"list", "--storage-type", "object", "-o", "json"}, requests: []string{list}, applyType: "objectstorage", want: []string{`"general_storages"`, `"apply_type"`, `"manual_install": true`, `"manual_install": false`}, unwanted: []string{`"install_method"`, "Console Access to Transition Host", "Transition Host Access to Console"}},
		{name: "detail", args: []string{"detail", "--id", "block-id", "-o", "json"}, requests: []string{list, detail}, want: []string{`"cloud_account"`, `***`}},
		{name: "wait attached", args: []string{"wait", "--id", "block-id", "--timeout-seconds", "0", "-o", "json"}, requests: []string{list}, want: []string{"success", "attached"}},
		{name: "wait absent", args: []string{"wait", "--id", "unknown", "--timeout-seconds", "0"}, requests: []string{list}, wantErr: "wait timed out"},
		{name: "block password create", args: []string{"create", "--storage-type", "block", "--host", "192.0.2.161", "--username", "root", "--password-file", secretFile, "--debug", "-o", "json"}, requests: []string{create}, createType: "generalstorage", createAuth: "password", want: []string{"block-id", "***"}},
		{name: "object key create", args: []string{"create", "--storage-type", "object", "--host", "192.0.2.164", "--username", "root", "--auth-method", "key", "--private-key-file", secretFile, "-o", "json"}, requests: []string{create}, createType: "objectstorage", createAuth: "key", want: []string{"block-id", "***"}},
		{name: "create preview", args: []string{"create", "--host", "192.0.2.189", "--username", "root", "--password-file", secretFile, "--preview-request"}, want: []string{`"auth_cert": "***"`, `"apply_type": "generalstorage"`}},
		{name: "invalid port", args: []string{"create", "--host", "192.0.2.189", "--username", "root", "--password-file", secretFile, "--port", "65536"}, wantErr: "port must"},
		{name: "reject old install method flag", args: []string{"create", "--host", "192.0.2.189", "--username", "root", "--password-file", secretFile, "--install-method", "console-to-host"}, wantErr: "flag provided but not defined: -install-method"},
		{name: "reject old volume proxy flag", args: []string{"create", "--host", "192.0.2.189", "--username", "root", "--password-file", secretFile, "--volume-proxy-type", "s3"}, wantErr: "flag provided but not defined: -volume-proxy-type"},
		{name: "reverse block", args: []string{"install-command", "--storage-type", "block", "--debug", "-o", "json"}, requests: []string{setup}, want: []string{`"s3gateway_install_url"`, "block-install-only"}, unwanted: []string{"object-install-only"}},
		{name: "reverse object", args: []string{"install-command", "--storage-type", "object", "-o", "json"}, requests: []string{setup}, want: []string{`"s3gateway_obs_install_url"`, "object-install-only"}, unwanted: []string{"block-install-only"}},
		{name: "image links", args: []string{"images", "-o", "json"}, requests: []string{setup}, want: []string{"image_download_addr", "gateway.qcow2", "gateway.iso"}, unwanted: []string{"install-only", "s3gateway"}},
		{name: "image table", args: []string{"images"}, requests: []string{setup}, want: []string{"Image Format", "QCOW2", "ISO", "https://example.invalid/gateway.qcow2"}, unwanted: []string{"image_download_addr"}},
		{name: "disks", args: []string{"disks", "--id", "block-id"}, requests: []string{disks}, want: []string{"/dev/vda", "200", "Capacity"}},
		{name: "mapping", args: []string{"mapping-set", "--id", "block-id", "--file", mappingFile}, requests: []string{list, disks, setMapping}, applyType: "generalstorage"},
		{name: "reject object mapping", args: []string{"mapping-set", "--id", "object-id", "--file", mappingFile}, requests: []string{list}, applyType: "generalstorage", wantErr: "does not match"},
		{name: "delete", args: []string{"delete", "--id", "block-id", "--force"}, requests: []string{list, remove}},
		{name: "reject unverified delete", args: []string{"delete", "--id", "other-resource", "--force"}, requests: []string{list}, wantErr: "common gateway not found"},
		{name: "deployment help", args: []string{"images", "--help", "--lang", "zh_cn"}, want: []string{"QCOW2", "VMware", "4 GiB", "hyperbdrctl transition-host install-command --help"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			requestIndex := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				route := r.Method + " " + r.URL.Path
				if requestIndex >= len(test.requests) || route != test.requests[requestIndex] {
					t.Errorf("unexpected request %d: %s", requestIndex, route)
					w.WriteHeader(http.StatusNotFound)
					return
				}
				requestIndex++
				if r.Header.Get("X-SCENE") != "dr" || r.Header.Get("X-LANG") != "en" {
					t.Error("missing scene or language header")
				}
				data := `{}`
				switch route {
				case list:
					query := r.URL.Query()
					if query.Get("apply_type") != test.applyType || (test.applyType == "" && query.Has("apply_type")) || (test.name == "list" && (query.Get("page_num") != "2" || query.Get("page_size") != "20")) {
						t.Errorf("unexpected list query: %v", query)
					}
					data = `{"total":3,"general_storages":[{"uuid":"block-id","apply_type":"generalstorage","status":"attached","manual_install":false,"gateway_port":10729,"display_available":"Online"},{"uuid":"block-2","apply_type":"generalstorage","status":"available"},{"uuid":"object-id","apply_type":"objectstorage","manual_install":true,"status":"finished"}]}`
				case create:
					var body struct {
						ApplyType string                 `json:"apply_type"`
						Type      string                 `json:"type"`
						Config    map[string]interface{} `json:"config"`
						Metadata  map[string]interface{} `json:"metadata"`
					}
					if json.NewDecoder(r.Body).Decode(&body) != nil || body.ApplyType != test.createType || body.Type != "general" || body.Config["cloud_type"] != "GeneralStorage" || body.Config["port"] != "10729" || body.Config["auth_type"] != test.createAuth {
						t.Error("invalid gateway create payload")
					}
					wantCert := secret
					if test.createAuth == "key" {
						wantCert += "\r\n"
					}
					if body.Config["auth_cert"] != wantCert || (test.createType == "generalstorage" && body.Metadata["volume_proxy_type"] != "s3") || (test.createType == "objectstorage" && body.Metadata["volume_proxy_type"] != nil) {
						t.Error("wrong credential or storage-specific metadata")
					}
					data = `{"storage":{"uuid":"block-id","config":{"auth_cert":"` + secret + `"}}}`
				case detail:
					data = `{"cloud_account":{"uuid":"block-id","config":"{\"auth_cert\":\"` + secret + `\"}"}}`
				case setup:
					if r.URL.RawQuery != "" {
						t.Error("unexpected installation query")
					}
					data = `{"image_download_addr":"https://example.invalid/gateway.qcow2","image_download_addr_iso":"https://example.invalid/gateway.iso","s3gateway_install_url":"block-install-only","s3gateway_obs_install_url":"object-install-only"}`
				case disks:
					if r.URL.Query().Get("storage_id") != "block-id" {
						t.Error("wrong disk query ID")
					}
					data = `{"disks":[{"dev_path":"/dev/vda","dev_size_gb":200},{"dev_path":"/dev/vdb","dev_size_gb":1024}]}`
				case setMapping:
					var body struct {
						ID      string            `json:"storage_id"`
						Mapping map[string]string `json:"disk_mapping"`
					}
					if json.NewDecoder(r.Body).Decode(&body) != nil || body.ID != "block-id" || body.Mapping["0"] != "/dev/vda" || body.Mapping["1"] != "/dev/vdb" {
						t.Error("wrong mapping payload")
					}
				case remove:
					if r.URL.Query().Get("force") != "true" {
						t.Error("force not passed as query parameter")
					}
				}
				_, _ = w.Write([]byte(`{"code":"00000000","data":` + data + `}`))
			}))
			defer server.Close()
			var stdout, stderr bytes.Buffer
			err := Execute(withHost(t, server.URL, append([]string{"transition-host"}, test.args...)...), &stdout, &stderr)
			if test.wantErr == "" && err != nil || test.wantErr != "" && (err == nil || !strings.Contains(err.Error(), test.wantErr)) {
				t.Fatalf("error = %v, want %q", err, test.wantErr)
			}
			if requestIndex != len(test.requests) {
				t.Fatalf("sent %d requests, want %d", requestIndex, len(test.requests))
			}
			for _, text := range test.want {
				if !strings.Contains(stdout.String(), text) {
					t.Errorf("output missing %q: %s", text, stdout.String())
				}
			}
			for _, text := range append(test.unwanted, secret) {
				if strings.Contains(stdout.String(), text) || strings.Contains(stderr.String(), text) {
					t.Error("unexpected or sensitive output")
				}
			}
			if strings.Contains(stderr.String(), "install-only") {
				t.Error("installation command leaked into debug output")
			}
		})
	}
}

func TestTransitionHostListMatchesConsoleInstallationLabels(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, test := range []struct{ lang, apiLang, heading, consoleHost, hostConsole string }{
		{"en", "en", "Installation Method", "Console Access to Transition Host", "Transition Host Access to Console"},
		{"zh_cn", "zh", "安装方式", "从控制台访问过渡主机", "从过渡主机访问控制台"},
		{"ja", "ja", "インストール方法", "コンソールから移行ホストへアクセス", "移行ホストからコンソールへアクセス"},
	} {
		t.Run(test.lang, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodGet || r.URL.Path != "/api/v2/getGeneralStorages" || r.Header.Get("X-LANG") != test.apiLang {
					t.Errorf("unexpected list request: %s %s, language %q", r.Method, r.URL.Path, r.Header.Get("X-LANG"))
				}
				_, _ = w.Write([]byte(`{"code":"00000000","data":{"general_storages":[{"uuid":"console-host","manual_install":false},{"uuid":"host-console","manual_install":true},{"uuid":"legacy-host"}]}}`))
			}))
			defer server.Close()
			var out, logs bytes.Buffer
			if err := Execute(withHost(t, server.URL, "transition-host", "list", "--lang", test.lang), &out, &logs); err != nil {
				t.Fatal(err)
			}
			lines := strings.Split(strings.TrimSpace(out.String()), "\n")
			if len(lines) != 4 || !strings.Contains(lines[0], test.heading) {
				t.Fatalf("unexpected table:\n%s", out.String())
			}
			for index, want := range []string{test.consoleHost, test.hostConsole, test.consoleHost} {
				if !strings.Contains(lines[index+1], want) {
					t.Errorf("row %d = %q, want %q", index+1, lines[index+1], want)
				}
			}
		})
	}
}

func TestTransitionHostCommandName(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, lang := range []string{"en", "zh_cn", "ja"} {
		t.Run(lang, func(t *testing.T) {
			var out, logs bytes.Buffer
			if err := Execute([]string{"transition-host", "--help", "--lang", lang}, &out, &logs); err != nil {
				t.Fatal(err)
			}
			help := out.String()
			if !strings.Contains(help, "transition-host") || strings.Contains(help, "common-gateway") {
				t.Fatalf("unexpected command listing:\n%s", help)
			}
			flowWants := map[string][]string{
				"en":    {"Console-to-host:", "transition-host create --storage-type block", "transition-host wait --id <gateway_id>", "Host-to-console:", "Run the returned command on the transition host."},
				"zh_cn": {"从控制台访问过渡主机：", "transition-host create --storage-type block", "transition-host wait --id <gateway_id>", "从过渡主机访问控制台：", "在过渡主机上执行返回的命令。"},
				"ja":    {"コンソールから中継ホストへアクセス：", "transition-host create --storage-type block", "transition-host wait --id <gateway_id>", "中継ホストからコンソールへアクセス：", "取得したコマンドを中継ホスト上で実行します。"},
			}
			for _, want := range flowWants[lang] {
				if !strings.Contains(help, want) {
					t.Errorf("%s group help missing %q:\n%s", lang, want, help)
				}
			}
		})
	}
	for _, args := range [][]string{{"common-gateway", "list"}, {"help", "common-gateway"}} {
		var out, logs bytes.Buffer
		if err := Execute(args, &out, &logs); err == nil || !strings.Contains(err.Error(), `unknown command "common-gateway"`) {
			t.Errorf("%v: expected unknown command error, got %v", args, err)
		}
	}
}

func TestTransitionHostHelpShowsLocalizedFlags(t *testing.T) {
	setUserDirs(t, t.TempDir())
	for _, locale := range []struct {
		lang, usage, flags, commands, notes, title, createNote, installNote, mappingFile, required string
	}{
		{"en", "Usage", "Flags", "Commands", "Usage Notes", "Register a transition host", "the console can reach the transition host", "registers the transition host automatically", "Disk mapping JSON file", "(required)"},
		{"zh_cn", "用法", "参数", "命令", "使用说明", "创建通用模式过渡主机", "控制台可访问过渡主机", "安装成功后自动注册过渡主机", "磁盘映射 JSON 文件", "（必须）"},
		{"ja", "使い方", "フラグ", "コマンド", "使用上の注意", "汎用中継ホストを作成", "コンソールから中継ホストのサービスポート", "中継ホストが自動で登録されます", "ディスクマッピングの JSON ファイル", "(必須)"},
	} {
		for _, test := range []struct {
			command                        string
			flags                          []string
			wantTitle, wantNotes, required string
		}{
			{command: ""},
			{command: "list", flags: []string{"--storage-type", "--page", "--page-size"}},
			{command: "detail", flags: []string{"--id"}, required: "--id"},
			{command: "create", flags: []string{"--host", "--username", "--display-name", "--storage-type", "--port", "--auth-method", "--password-file", "--private-key-file", "--preview-request"}, wantTitle: locale.title, wantNotes: locale.createNote, required: "--host"},
			{command: "install-command", flags: []string{"--storage-type"}, wantNotes: locale.installNote},
			{command: "images"},
			{command: "disks", flags: []string{"--id"}, required: "--id"},
			{command: "mapping-set", flags: []string{"--id", "--file"}, required: "--file"},
			{command: "wait", flags: []string{"--id", "--storage-type", "--interval-seconds", "--timeout-seconds"}, required: "--id"},
			{command: "delete", flags: []string{"--id", "--force"}, required: "--id"},
		} {
			t.Run(locale.lang+"/"+test.command, func(t *testing.T) {
				args := []string{"transition-host"}
				if test.command != "" {
					args = append(args, test.command)
				}
				var out, logs bytes.Buffer
				if err := Execute(append(args, "--help", "--lang", locale.lang), &out, &logs); err != nil {
					t.Fatal(err)
				}
				help := out.String()
				usage := "\n" + locale.usage + ": hyperbdrctl " + strings.Join(args, " ") + " "
				if !strings.Contains(help, usage) || strings.Contains(help, "common-gateway") {
					t.Fatalf("unexpected command name in help:\n%s", help)
				}
				for _, removed := range []string{"--install-method", "--volume-proxy-type"} {
					if strings.Contains(help, removed) {
						t.Errorf("help mentions removed flag %s:\n%s", removed, help)
					}
				}
				if test.command == "create" && (!strings.Contains(help, "S3Block") || !strings.Contains(help, "hyperbdrctl transition-host install-command --help")) {
					t.Errorf("create help lacks the fixed block protocol or reverse installation guidance:\n%s", help)
				}
				usageIndex := strings.Index(help, "\n"+locale.usage+":")
				flagsIndex := strings.Index(help, "\n"+locale.flags+":\n")
				notesIndex := strings.Index(help, "\n"+locale.notes+":\n")
				commandsIndex := strings.Index(help, "\n"+locale.commands+":\n")
				if usageIndex < 0 || flagsIndex <= usageIndex || notesIndex <= flagsIndex || (test.command == "" && (commandsIndex <= flagsIndex || commandsIndex >= notesIndex)) || (test.command != "" && commandsIndex != -1) {
					t.Fatalf("unexpected help layout:\n%s", help)
				}
				if !strings.HasPrefix(help, test.wantTitle) || !strings.Contains(help[notesIndex:], test.wantNotes) {
					t.Errorf("wrong help wording:\n%s", help)
				}
				flagsEnd := notesIndex
				if test.command == "" {
					flagsEnd = commandsIndex
				}
				flagBlock := help[flagsIndex:flagsEnd]
				previous := -1
				for _, name := range append(test.flags, "--debug", "--lang", "--output", "--help") {
					index := strings.Index(flagBlock, name+" ")
					if index <= previous {
						t.Fatalf("flag %s is missing or out of order:\n%s", name, flagBlock)
					}
					previous = index
				}
				for _, line := range strings.Split(flagBlock, "\n") {
					if test.required != "" && strings.HasPrefix(strings.TrimSpace(line), test.required+" ") {
						if !strings.Contains(line, locale.required) {
							t.Errorf("missing required marker: %q", line)
						}
					}
				}
				if test.command == "mapping-set" && !strings.Contains(flagBlock, locale.mappingFile) {
					t.Errorf("unexpected mapping file description: %s", flagBlock)
				}
				if locale.lang == "ja" && (strings.Contains(help, "Manage transition hosts") || strings.Contains(help, "Register a transition host") || strings.Contains(help, "Prepare a transition host")) {
					t.Errorf("Japanese help contains English copy:\n%s", help)
				}
			})
		}
	}
}
