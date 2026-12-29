package commands

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"hyperbdr-client/internal/app/policy"
	"hyperbdr-client/internal/client"

	"github.com/spf13/cobra"
)

var policyActions = []string{
	"list", "detail", "create", "update", "check", "preview", "export",
	"enable", "disable", "delete", "hosts", "eligible-hosts", "bind", "unbind",
}

var policyDraftFlags = []string{"name", "timezone", "start-time", "snapshot-quota", "disabled", "incremental", "full", "limit-window", "retain"}

type policyAPI struct{ ctx *context }

func (api policyAPI) Get(path string, query url.Values) (client.APIResponse, error) {
	return fetch(api.ctx, path, query)
}

func (api policyAPI) Post(path string, query url.Values, body policy.Object) (client.APIResponse, error) {
	connection, err := ensureClient(api.ctx)
	if err != nil {
		return client.APIResponse{}, err
	}
	return connection.Request(http.MethodPost, path, query, body, nil)
}

func (api policyAPI) Write(path string, body policy.Object) (client.APIResponse, error) {
	return client.PostOnceWithFreshSession(api.ctx.cfg, api.ctx.errOut, path, body)
}

func newPolicyCommand(ctx *context) *cobra.Command {
	group := &cobra.Command{
		Use: "policy", Short: ctx.loc.T("policy.short"), Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error { return renderHelp(cmd, ctx) },
	}
	addHelpLayout(group, helpLayoutGroup)
	addUsageLine(group, ctx, "policy.usage")
	addUsageNotes(group, ctx, "policy.notes")
	var scene string
	group.PersistentFlags().StringVar(&scene, "scene", "", ctx.loc.T("policy.flag.scene"))
	for _, action := range policyActions {
		cmd := &cobra.Command{
			Use: action, Short: ctx.loc.T("policy.short." + action), Args: cobra.NoArgs,
			RunE: func(cmd *cobra.Command, _ []string) error {
				local := *ctx
				if scene != "" || cmd.Flags().Changed("scene") {
					local.cfg.Scene = scene
					local.client = nil
				}
				err := runPolicy(&local, cmd)
				var problem policy.Problem
				if errors.As(err, &problem) {
					return errors.New(fmt.Sprintf(local.loc.T("policy.error."+problem.Key), problem.Args...))
				}
				return err
			},
		}
		addHelpLayout(cmd, helpLayoutFourSection)
		specs := policyFlagSpecs(action)
		cmd.Annotations[usageLineAnnotation] = policyUsageLine(ctx, action, specs)
		addUsageNotes(cmd, ctx, "policy.notes."+action)
		for _, spec := range specs {
			name := spec.name
			help := ctx.loc.T("policy.flag." + name)
			if help == "policy.flag."+name {
				help = ctx.loc.T("flag." + name)
			}
			switch name {
			case "scene", "lang", "debug", "vertical", "help":
			case "dry-run", "disabled", "add", "delete":
				cmd.Flags().Bool(name, false, help)
			case "limit-window", "retain":
				cmd.Flags().StringArray(name, nil, help)
			case "page", "days":
				cmd.Flags().Int(name, 1, help)
			case "page-size":
				cmd.Flags().Int(name, 10, help)
			case "snapshot-quota":
				cmd.Flags().Int(name, 7, help)
			case "type":
				cmd.Flags().String(name, "all", help)
			default:
				cmd.Flags().String(name, "", help)
			}
		}
		group.AddCommand(cmd)
	}
	return group
}

func policyUsageLine(ctx *context, action string, specs []flagHelpSpec) string {
	placeholders := map[string]string{
		"id": "<policy_uuid>", "ids": "<policy_uuids>", "host-ids": "<host_ids>",
		"name": "<name>", "timezone": "<timezone>", "start-time": `"<start_time>"`,
	}
	parts := []string{action}
	for _, spec := range specs {
		if spec.required {
			parts = append(parts, "--"+spec.name, placeholders[spec.name])
		}
	}
	return fmt.Sprintf(ctx.loc.T("policy.usage_leaf"), strings.Join(parts, " "))
}

func policyFlagSpecs(action string) []flagHelpSpec {
	var specs []flagHelpSpec
	add := func(names ...string) {
		for _, name := range names {
			specs = append(specs, flagHelpSpec{name: name})
		}
	}
	switch action {
	case "list":
		add("kw", "page", "page-size")
	case "detail":
		add("id")
	case "hosts":
		add("id", "kw", "page", "page-size")
	case "eligible-hosts":
		add("page", "page-size")
	case "export":
		add("id")
	case "enable", "disable", "delete":
		add("ids")
	case "bind", "unbind":
		add("id", "host-ids")
	case "create", "update", "check", "preview":
		if action == "update" {
			add("id")
		}
		add(policyDraftFlags...)
		if action == "update" {
			add("add", "delete")
		}
		if action == "create" || action == "update" {
			add("dry-run")
		}
		if action == "preview" {
			add("from-date", "days", "type")
		}
	}
	specs = append(specs, flagHelpSpec{name: "scene", choices: []string{"dr", "migration"}})
	add("debug", "lang")
	switch action {
	case "policy", "list", "detail", "create", "update", "preview", "hosts", "eligible-hosts":
		add("vertical")
	}
	add("help")
	for index := range specs {
		switch specs[index].name {
		case "id", "ids", "host-ids":
			specs[index].required = true
		case "lang":
			specs[index].choices, specs[index].defaultValue = []string{"en", "zh_cn", "ja"}, "en"
		case "name", "timezone", "start-time":
			specs[index].required = action == "create" || action == "check" || action == "preview"
		case "type":
			specs[index].choices, specs[index].defaultValue = []string{"all", "incremental", "full", "limit", "retention"}, "all"
		case "page", "days":
			specs[index].defaultValue = "1"
		case "page-size":
			specs[index].defaultValue = "10"
		case "snapshot-quota":
			if action != "update" {
				specs[index].defaultValue = "7"
			}
		}
	}
	return specs
}

func policyString(cmd *cobra.Command, name string) string {
	value, _ := cmd.Flags().GetString(name)
	return value
}

func policyInt(cmd *cobra.Command, name string) int {
	value, _ := cmd.Flags().GetInt(name)
	return value
}

func policyBool(cmd *cobra.Command, name string) bool {
	value, _ := cmd.Flags().GetBool(name)
	return value
}

func policyStrings(cmd *cobra.Command, name string) []string {
	values, _ := cmd.Flags().GetStringArray(name)
	return values
}

func runPolicy(ctx *context, cmd *cobra.Command) error {
	action := cmd.Name()
	if ctx.flags.Output == "json" {
		return policy.Invalid("table_only")
	}
	ctx.cfg.Output = "table"
	if ctx.cfg.Scene != "dr" && ctx.cfg.Scene != "migration" {
		return policy.Invalid("scene", ctx.cfg.Scene)
	}
	service := policy.NewService(policyAPI{ctx}, ctx.cfg.Scene)
	switch action {
	case "list", "hosts", "eligible-hosts":
		return listPolicy(ctx, cmd, service)
	case "detail", "export":
		id, err := policy.PolicyID(policyString(cmd, "id"))
		if err != nil {
			return err
		}
		_, row, err := service.Detail(id)
		if err != nil {
			return err
		}
		if action == "detail" {
			return writePolicyDetail(ctx, row)
		}
		draft, err := policy.Export(row)
		if err != nil {
			return err
		}
		return writePolicyCommand(ctx, draft)
	case "create", "update", "check", "preview":
		return runPolicyDraft(ctx, cmd, service)
	case "enable", "disable", "delete":
		ids, err := policy.IDs(policyString(cmd, "ids"), true)
		if err != nil {
			return err
		}
		if action == "delete" {
			resp, err := service.Delete(ids)
			return policyResult(ctx, resp, err)
		}
		resp, err := service.Toggle(ids, action == "enable")
		return policyResult(ctx, resp, err)
	case "bind", "unbind":
		id, err := policy.PolicyID(policyString(cmd, "id"))
		if err != nil {
			return err
		}
		hosts, err := policy.IDs(policyString(cmd, "host-ids"), false)
		if err != nil {
			return err
		}
		resp, err := service.Bind(id, hosts, action == "bind")
		return policyResult(ctx, resp, err)
	}
	return errUnknown("policy", action)
}

func listPolicy(ctx *context, cmd *cobra.Command, service policy.Service) error {
	query, err := policy.Page(policyInt(cmd, "page"), policyInt(cmd, "page-size"), policyString(cmd, "kw"))
	if err != nil {
		return err
	}
	switch cmd.Name() {
	case "hosts":
		id, err := policy.PolicyID(policyString(cmd, "id"))
		if err != nil {
			return err
		}
		resp, err := service.Hosts(id, query)
		if err != nil {
			return err
		}
		return writeResponse(ctx, resp, "items", hostColumns())
	case "eligible-hosts":
		resp, err := service.Eligible(query)
		if err != nil {
			return err
		}
		return writeResponse(ctx, resp, "hosts", hostColumns())
	default:
		resp, err := service.List(query)
		if err != nil {
			return err
		}
		rows := []policy.Object{}
		for _, row := range listFromData(resp.Data, "items") {
			rows = append(rows, policyDisplayRow(ctx, row))
		}
		return writeRows(ctx, rows, policyColumns())
	}
}

func runPolicyDraft(ctx *context, cmd *cobra.Command, service policy.Service) error {
	action := cmd.Name()
	draft := policy.NewDraft()
	if action == "update" {
		return runPolicyUpdate(ctx, cmd, service)
	}
	if err := applyPolicyFlags(cmd, &draft); err != nil {
		return err
	}
	if err := draft.SetRuleFlags(policyStrings(cmd, "limit-window"), policyStrings(cmd, "retain")); err != nil {
		return err
	}
	body, err := draft.Payload()
	if err != nil {
		return err
	}
	switch action {
	case "create":
		if policyBool(cmd, "dry-run") {
			return writePolicyDetail(ctx, body)
		}
		resp, err := service.Create(body)
		if err == nil {
			if row, ok := resp.Data.(policy.Object); ok && policy.Text(row["uuid"]) != "" {
				return writeRows(ctx, []policy.Object{policyDisplayRow(ctx, row)}, policyColumns())
			}
		}
		return policyResult(ctx, resp, err)
	case "check":
		resp, err := service.Check(body)
		return policyResult(ctx, resp, err)
	case "preview":
		category := policyString(cmd, "type")
		query, err := policy.PreviewQuery(body, policyString(cmd, "from-date"), policyInt(cmd, "days"), category)
		if err != nil {
			return err
		}
		resp, err := service.Preview(query, body)
		if err != nil {
			return err
		}
		return writePolicyPreview(ctx, resp, draft.Timezone, query, category)
	}
	return errUnknown("policy", action)
}

func runPolicyUpdate(ctx *context, cmd *cobra.Command, service policy.Service) error {
	edits := policy.RuleEdits{
		Add: policyBool(cmd, "add"), Delete: policyBool(cmd, "delete"),
		Limits: policyStrings(cmd, "limit-window"), Retentions: policyStrings(cmd, "retain"),
	}
	if err := edits.Validate(cmd.Flags().Changed("incremental") || cmd.Flags().Changed("full")); err != nil {
		return err
	}
	changed := false
	for _, name := range policyDraftFlags {
		changed = changed || cmd.Flags().Changed(name)
	}
	if !changed {
		return policy.Invalid("update_empty")
	}
	id, err := policy.PolicyID(policyString(cmd, "id"))
	if err != nil {
		return err
	}
	_, current, err := service.Detail(id)
	if err != nil {
		return err
	}
	draft := policy.BaseDraft(current)
	if err := applyPolicyFlags(cmd, &draft); err != nil {
		return err
	}
	proposed, err := draft.Payload()
	if err != nil {
		return err
	}
	next, err := policy.UpdatePayload(id, current, proposed, edits)
	if err != nil {
		return err
	}
	changes := policyChanges(ctx, current, next)
	if len(changes) == 0 {
		return policyMessage(ctx, "policy.no_changes")
	}
	if policyBool(cmd, "dry-run") {
		return writePolicyChanges(ctx, changes)
	}
	if _, err := service.Check(next); err != nil {
		return err
	}
	resp, err := service.Update(next)
	return policyResult(ctx, resp, err)
}

func applyPolicyFlags(cmd *cobra.Command, draft *policy.Draft) error {
	for name, value := range map[string]*string{"name": &draft.Name, "timezone": &draft.Timezone, "start-time": &draft.StartTime} {
		if cmd.Flags().Changed(name) {
			*value = policyString(cmd, name)
		}
	}
	if cmd.Flags().Changed("snapshot-quota") {
		draft.SnapshotQuota = policyInt(cmd, "snapshot-quota")
	}
	if cmd.Flags().Changed("disabled") {
		draft.Enabled = !policyBool(cmd, "disabled")
	}
	for _, mode := range []string{"incremental", "full"} {
		if !cmd.Flags().Changed(mode) {
			continue
		}
		schedule, err := policy.ParseSchedule(mode, policyString(cmd, mode))
		if err != nil {
			return err
		}
		if mode == "incremental" {
			draft.Incremental = schedule
		} else {
			draft.Full = schedule
		}
	}
	return nil
}

func policyResult(ctx *context, resp client.APIResponse, err error) error {
	if err != nil {
		return err
	}
	message := resp.Title
	if message == "" {
		message = ctx.loc.T("policy.success")
	}
	_, err = fmt.Fprintln(ctx.out, message)
	return err
}

func policyMessage(ctx *context, key string) error {
	_, err := fmt.Fprintln(ctx.out, ctx.loc.T(key))
	return err
}
