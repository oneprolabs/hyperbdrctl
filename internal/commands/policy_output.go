package commands

import (
	"fmt"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"time"

	"hyperbdr-client/internal/app/policy"
	"hyperbdr-client/internal/client"
	"hyperbdr-client/internal/output"
)

func policyColumns() []output.Column {
	return []output.Column{
		{HeaderKey: "table.id", Field: "uuid"},
		{HeaderKey: "table.name", Field: "name"},
		{HeaderKey: "table.status", Field: "state"},
		{HeaderKey: "policy.column.hosts", Field: "hosts"},
		{HeaderKey: "policy.column.rules", Field: "rules"},
		{HeaderKey: "policy.column.quota", Field: "snapshot_quota"},
		{HeaderKey: "policy.column.timezone", Field: "timezone"},
		{HeaderKey: "policy.column.start", Field: "active_time"},
		{HeaderKey: "table.created_at", Field: "created_at"},
	}
}

func policyDisplayRow(ctx *context, data policy.Object) policy.Object {
	row := policy.Object{}
	for _, key := range []string{"uuid", "name", "state", "snapshot_quota", "timezone", "active_time", "created_at"} {
		row[key] = data[key]
	}
	switch policy.Text(row["state"]) {
	case "0":
		row["state"] = ctx.loc.T("policy.state.disabled")
	case "1":
		row["state"] = ctx.loc.T("policy.state.enabled")
	}
	row["active_time"] = policy.BaseDraft(data).StartTime
	if _, present := data["resource_entities"]; present {
		row["hosts"] = len(policy.Rows(data["resource_entities"]))
	}
	counts := []string{}
	for _, rules := range policyRules(data) {
		for _, rule := range rules.rows {
			if rules.kind == "sync" && policy.Text(rule["enable"]) == "1" {
				counts = append(counts, fmt.Sprintf("%s: %s", policyKind(ctx, policy.Text(rule["sync_mode"])), policyRuleDetails(ctx, rule, rules.key)))
			}
		}
		if rules.kind != "sync" && len(rules.rows) > 0 {
			counts = append(counts, fmt.Sprintf("%s: %d", policyKind(ctx, rules.kind), len(rules.rows)))
		}
	}
	row["rules"] = strings.Join(counts, "; ")
	return row
}

type policyRuleGroup struct {
	key  string
	kind string
	rows []policy.Object
}

func policyRules(data policy.Object) []policyRuleGroup {
	return []policyRuleGroup{
		{policy.SyncRules, "sync", policy.Rows(data[policy.SyncRules])},
		{policy.LimitRules, "limit", policy.Rows(data[policy.LimitRules])},
		{policy.RetentionRules, "retention", policy.Rows(data[policy.RetentionRules])},
	}
}

func policyKind(ctx *context, kind string) string {
	switch kind {
	case "incremental", "full", "sync", "limit", "retention":
		return ctx.loc.T("policy.kind." + kind)
	default:
		return kind
	}
}

func writePolicyDetail(ctx *context, data policy.Object) error {
	if err := writeSectionTitle(ctx, ctx.loc.T("policy.overview")); err != nil {
		return err
	}
	if err := writeRows(ctx, []policy.Object{policyDisplayRow(ctx, data)}, policyColumns()); err != nil {
		return err
	}
	rows := []policy.Object{}
	for _, rules := range policyRules(data) {
		for _, rule := range rules.rows {
			kind := rules.kind
			if kind == "sync" {
				kind = policy.Text(rule["sync_mode"])
			}
			state := ctx.loc.T("policy.state.disabled")
			if policy.Text(rule["enable"]) == "1" {
				state = ctx.loc.T("policy.state.enabled")
			}
			rows = append(rows, policy.Object{"kind": policyKind(ctx, kind), "state": state, "rule": policyRuleDetails(ctx, rule, rules.key)})
		}
	}
	if len(rows) == 0 {
		return nil
	}
	if _, err := fmt.Fprintln(ctx.out); err != nil {
		return err
	}
	if err := writeSectionTitle(ctx, ctx.loc.T("policy.column.rules")); err != nil {
		return err
	}
	return writeRows(ctx, rows, []output.Column{
		{HeaderKey: "policy.column.kind", Field: "kind"}, {HeaderKey: "table.status", Field: "state"}, {HeaderKey: "policy.column.rules", Field: "rule"},
	})
}

func policyRuleDetails(ctx *context, rule policy.Object, group string) string {
	if expr := policy.RuleExpression(group, rule); expr != "" {
		return expr
	}
	return ctx.loc.T("policy.unavailable_expression")
}

func writePolicyCommand(ctx *context, draft policy.Draft) error {
	body, err := draft.Payload()
	if err != nil {
		return err
	}
	parts := []string{"hyperbdrctl", "policy", "create"}
	add := func(flag, value string) {
		parts = append(parts, "--"+flag, "'"+strings.ReplaceAll(value, "'", "''")+"'")
	}
	add("scene", ctx.cfg.Scene)
	add("name", draft.Name)
	add("timezone", draft.Timezone)
	add("start-time", draft.StartTime)
	add("snapshot-quota", strconv.Itoa(draft.SnapshotQuota))
	if !draft.Enabled {
		parts = append(parts, "--disabled")
	}
	for _, group := range policyRules(body) {
		for _, rule := range group.rows {
			flag := map[string]string{"limit": "limit-window", "retention": "retain"}[group.kind]
			if group.kind == "sync" {
				flag = policy.Text(rule["sync_mode"])
			}
			expr := policy.RuleExpression(group.key, rule)
			if expr == "" {
				return policy.Invalid("unsupported_rule", group.key)
			}
			add(flag, expr)
		}
	}
	_, err = fmt.Fprintln(ctx.out, strings.Join(parts, " "))
	return err
}

func policyChanges(ctx *context, before, after policy.Object) []policy.Object {
	changes := []policy.Object{}
	add := func(field string, old, next interface{}) {
		changes = append(changes, policy.Object{"field": field, "before": old, "after": next})
	}
	oldDisplay, newDisplay := policyDisplayRow(ctx, before), policyDisplayRow(ctx, after)
	for _, field := range []output.Column{
		{HeaderKey: "table.name", Field: "name"}, {HeaderKey: "policy.column.timezone", Field: "timezone"},
		{HeaderKey: "policy.column.start", Field: "active_time"}, {HeaderKey: "policy.column.quota", Field: "snapshot_quota"}, {HeaderKey: "table.status", Field: "state"},
	} {
		if policy.Text(oldDisplay[field.Field]) != policy.Text(newDisplay[field.Field]) {
			add(ctx.loc.T(field.HeaderKey), oldDisplay[field.Field], newDisplay[field.Field])
		}
	}
	newGroups := policyRules(after)
	for index, group := range policyRules(before) {
		newRules := newGroups[index].rows
		matched := make([]bool, len(newRules))
		kind := func(rule policy.Object) string {
			if group.key == policy.SyncRules {
				return policyKind(ctx, policy.Text(rule["sync_mode"]))
			}
			return policyKind(ctx, group.kind)
		}
		for _, oldRule := range group.rows {
			oldExpr := policy.RuleExpression(group.key, oldRule)
			found := false
			for candidate, newRule := range newRules {
				if matched[candidate] || kind(oldRule) != kind(newRule) {
					continue
				}
				if reflect.DeepEqual(oldRule, newRule) || oldExpr != "" && oldExpr == policy.RuleExpression(group.key, newRule) {
					matched[candidate], found = true, true
					break
				}
			}
			if !found {
				add(kind(oldRule), policyRuleDetails(ctx, oldRule, group.key), nil)
			}
		}
		for candidate, newRule := range newRules {
			if !matched[candidate] {
				add(kind(newRule), nil, policyRuleDetails(ctx, newRule, group.key))
			}
		}
	}
	return changes
}

func writePolicyChanges(ctx *context, changes []policy.Object) error {
	return writeRows(ctx, changes, []output.Column{
		{HeaderKey: "policy.column.change", Field: "field"}, {HeaderKey: "policy.column.before", Field: "before"}, {HeaderKey: "policy.column.after", Field: "after"},
	})
}

func writePolicyPreview(ctx *context, resp client.APIResponse, timezone string, query url.Values, category string) error {
	data, ok := resp.Data.(policy.Object)
	if !ok {
		return policy.Invalid("preview_data")
	}
	location, err := time.LoadLocation(timezone)
	if err != nil {
		return err
	}
	start, _ := time.Parse(time.RFC3339, query.Get("start_at"))
	end, _ := time.Parse(time.RFC3339, query.Get("end_at"))
	if _, err := fmt.Fprintf(ctx.out, ctx.loc.T("policy.preview_window")+"\n", timezone, start.In(location).Format(policy.LocalTime), end.In(location).Format(policy.LocalTime)); err != nil {
		return err
	}
	rows := policy.PreviewRows(data, category)
	if len(rows) == 0 {
		_, err := fmt.Fprintln(ctx.out, ctx.loc.T("policy.preview_empty"))
		return err
	}
	retention := false
	for _, row := range rows {
		kind := policy.Text(row["kind"])
		retention = retention || kind == "retention"
		row["kind"] = policyKind(ctx, kind)
		for _, key := range []string{"start_time", "end_time", "expired_at"} {
			if parsed, err := time.Parse(time.RFC3339, policy.Text(row[key])); err == nil {
				row[key] = parsed.In(location).Format(policy.LocalTime)
			}
		}
	}
	if retention {
		if _, err := fmt.Fprintln(ctx.out, ctx.loc.T("policy.preview_simulated")); err != nil {
			return err
		}
	}
	return writeRows(ctx, rows, []output.Column{
		{HeaderKey: "policy.column.kind", Field: "kind"}, {HeaderKey: "policy.column.execution", Field: "start_time"},
		{HeaderKey: "policy.column.end", Field: "end_time"}, {HeaderKey: "policy.column.speed", Field: "transfer_speed"},
		{HeaderKey: "policy.column.expiry", Field: "expired_at"},
	})
}
