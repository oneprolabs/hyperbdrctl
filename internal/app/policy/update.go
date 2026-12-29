package policy

import "strings"

type RuleEdits struct {
	Add        bool
	Delete     bool
	Limits     []string
	Retentions []string
}

func (edits RuleEdits) Validate(hasSync bool) error {
	if edits.Add && edits.Delete {
		return Invalid("edit_conflict")
	}
	if edits.Add || edits.Delete {
		if !hasSync && len(edits.Limits)+len(edits.Retentions) == 0 {
			return Invalid("edit_missing_rule")
		}
	} else if len(edits.Limits)+len(edits.Retentions) > 0 {
		return Invalid("edit_missing_action")
	}
	return nil
}

func UpdatePayload(id string, current, proposed Object, edits RuleEdits) (Object, error) {
	result := Object{"resource_policy_uuid": id, "uuid": id}
	for _, key := range []string{"name", "timezone", "active_time", "snapshot_quota", "state"} {
		result[key] = proposed[key]
	}
	metadata := Object{}
	if stored, ok := current["expand_strategies"].(Object); ok {
		for key, value := range stored {
			metadata[key] = value
		}
	}
	for _, key := range []string{SyncRules, LimitRules, RetentionRules} {
		rules, ok := objects(current[key])
		if !ok {
			return nil, Invalid("unsupported_rule", key)
		}
		result[key] = append([]Object{}, rules...)
	}
	for _, rule := range Rows(proposed[SyncRules]) {
		mode := Text(rule["sync_mode"])
		rules, changeEnabled, err := editSyncRule(Rows(result[SyncRules]), rule, edits)
		if err != nil {
			return nil, err
		}
		result[SyncRules], metadata[mode+"Sync"] = rules, changeEnabled
	}
	for _, group := range []struct {
		key, metadataKey string
		values           []string
	}{
		{LimitRules, "timeLimit", edits.Limits},
		{RetentionRules, "keepInSequence", edits.Retentions},
	} {
		if len(group.values) == 0 {
			continue
		}
		rules, err := editRuleList(group.key, Rows(result[group.key]), group.values, edits.Delete)
		if err != nil {
			return nil, err
		}
		result[group.key], metadata[group.metadataKey] = rules, anyEnabled(rules)
	}
	result["expand_strategies"] = metadata
	return result, nil
}

func editSyncRule(rules []Object, rule Object, edits RuleEdits) ([]Object, bool, error) {
	mode := Text(rule["sync_mode"])
	index := -1
	for position, current := range rules {
		if Text(current["sync_mode"]) != mode {
			continue
		}
		if index != -1 {
			return nil, false, Invalid("rule_ambiguous", mode)
		}
		index = position
	}
	expr := RuleExpression(SyncRules, rule)
	if edits.Delete {
		if index == -1 || RuleExpression(SyncRules, rules[index]) != expr {
			return nil, false, Invalid("rule_not_found", expr)
		}
		return append(rules[:index], rules[index+1:]...), false, nil
	}
	if index != -1 && edits.Add {
		return nil, false, Invalid("rule_exists", mode)
	}
	if index == -1 {
		return append(rules, rule), enabled(rule["enable"]), nil
	}
	rules[index] = preserveDisabled(rules[index], rule)
	return rules, enabled(rules[index]["enable"]), nil
}

func editRuleList(group string, rules []Object, values []string, remove bool) ([]Object, error) {
	for _, value := range values {
		rule, err := parseListRule(group, value)
		if err != nil {
			return nil, err
		}
		if remove {
			index, err := matchRule(group, rules, RuleExpression(group, rule))
			if err != nil {
				return nil, err
			}
			rules = append(rules[:index], rules[index+1:]...)
		} else {
			if err := rejectDuplicate(group, rules, rule); err != nil {
				return nil, err
			}
			rules = append(rules, rule)
		}
	}
	if group == LimitRules && len(rules) > 0 {
		unit := Text(rules[0]["unit"])
		for index, rule := range rules {
			if Text(rule["unit"]) != unit {
				return nil, Invalid("window_period", index+1, unit)
			}
		}
	}
	return rules, nil
}

func preserveDisabled(old, replacement Object) Object {
	if !enabled(old["enable"]) && enabled(replacement["enable"]) {
		copy := Object{}
		for key, value := range replacement {
			copy[key] = value
		}
		copy["enable"] = 0
		return copy
	}
	return replacement
}

func parseListRule(group, value string) (Object, error) {
	if group == RetentionRules {
		rule, err := parseRetentionFlag(value)
		if err != nil {
			return nil, err
		}
		return rule.payload(1)
	}
	period, window, err := parseLimitFlag(value)
	if err != nil {
		return nil, err
	}
	rules, err := (&Limits{Period: period, Windows: []Window{window}}).payload()
	if err != nil {
		return nil, err
	}
	return rules[0], nil
}

func matchRule(group string, rules []Object, expr string) (int, error) {
	match := -1
	for index, rule := range rules {
		if expr != RuleExpression(group, rule) {
			continue
		}
		if match != -1 {
			return -1, Invalid("rule_ambiguous", expr)
		}
		match = index
	}
	if match == -1 {
		return -1, Invalid("rule_not_found", expr)
	}
	return match, nil
}

func rejectDuplicate(group string, rules []Object, newRule Object) error {
	expr := strings.TrimPrefix(RuleExpression(group, newRule), "off:")
	for _, rule := range rules {
		if strings.TrimPrefix(RuleExpression(group, rule), "off:") == expr {
			return Invalid("rule_exists", expr)
		}
	}
	return nil
}
