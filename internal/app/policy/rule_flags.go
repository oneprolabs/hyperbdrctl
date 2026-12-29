package policy

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
)

const (
	SyncRules      = "sync_strategies"
	LimitRules     = "speed_strategies"
	RetentionRules = "snapshot_retention_strategies"
)

var retentionUnits = []struct{ suffix, name string }{{"mo", "month"}, {"d", "day"}, {"w", "week"}, {"y", "year"}}

func ParseSchedule(mode, value string) (*Schedule, error) {
	expr, off := ruleInput(value)
	schedule := &Schedule{Disabled: off}
	if strings.HasPrefix(expr, "cron:") {
		cron := strings.TrimPrefix(expr, "cron:")
		if strings.TrimSpace(cron) == "" {
			return nil, Invalid("cron", mode)
		}
		schedule.Cron = cron
	} else if selector, clock, ok := strings.Cut(expr, "@"); ok {
		period, days, ok := calendarParts(selector)
		if !ok {
			return nil, Invalid("sync_expression", mode, value)
		}
		if period == "week" {
			schedule.Weekly = days
		} else {
			schedule.Monthly = days
		}
		schedule.At = clock
	} else {
		schedule.Every = expr
	}
	if _, err := schedule.payload(mode); err != nil {
		return nil, err
	}
	return schedule, nil
}

func (draft *Draft) SetRuleFlags(limitValues, retentionValues []string) error {
	for index, value := range limitValues {
		period, window, err := parseLimitFlag(value)
		if err != nil {
			return err
		}
		if draft.Limits == nil {
			draft.Limits = &Limits{Period: period}
		} else if period != draft.Limits.Period {
			return Invalid("window_period", index+1, draft.Limits.Period)
		}
		draft.Limits.Windows = append(draft.Limits.Windows, window)
	}
	for _, value := range retentionValues {
		rule, err := parseRetentionFlag(value)
		if err != nil {
			return err
		}
		draft.Retention = append(draft.Retention, rule)
	}
	return nil
}

func parseLimitFlag(value string) (string, Window, error) {
	expr, off := ruleInput(value)
	period, rest, hasPeriod := strings.Cut(expr, "@")
	span, rate, hasRate := strings.Cut(rest, "=")
	start, end, hasSpan := strings.Cut(span, "-")
	mbps, err := strconv.Atoi(rate)
	if !hasPeriod || !hasRate || !hasSpan || err != nil {
		return "", Window{}, Invalid("limit_flag", value)
	}
	window := Window{Start: start, End: end, Mbps: mbps, Disabled: off}
	if unit, days, ok := calendarParts(period); ok {
		if unit == "week" {
			window.Weekdays = days
		} else {
			window.MonthDays = days
		}
		return unit, window, nil
	}
	if strings.HasSuffix(period, "d") {
		count, err := strconv.Atoi(strings.TrimSuffix(period, "d"))
		if err == nil {
			window.EveryDays = count
			return "day", window, nil
		}
	}
	return "", Window{}, Invalid("limit_flag", value)
}

func parseRetentionFlag(value string) (Retention, error) {
	expr, off := ruleInput(value)
	source, duration, hasDuration := strings.Cut(expr, "=")
	period, sequence, hasSequence := strings.Cut(source, ":")
	count, err := strconv.Atoi(strings.TrimPrefix(sequence, "#"))
	if !hasDuration || !hasSequence || err != nil || !retentionUnit(period) {
		return Retention{}, Invalid("retain_flag", value)
	}
	for _, unit := range retentionUnits {
		if !strings.HasSuffix(duration, unit.suffix) {
			continue
		}
		length, err := strconv.Atoi(strings.TrimSuffix(duration, unit.suffix))
		if err == nil {
			return Retention{Period: period, Sequence: count, Duration: length, Unit: unit.name, Disabled: off}, nil
		}
		break
	}
	return Retention{}, Invalid("retain_flag", value)
}

func ruleInput(value string) (string, bool) {
	value = strings.TrimSpace(value)
	return strings.TrimPrefix(value, "off:"), strings.HasPrefix(value, "off:")
}

func calendarParts(value string) (string, []string, bool) {
	unit, text, ok := strings.Cut(value, ":")
	if !ok {
		return "", nil, false
	}
	switch unit {
	case "week", "weekly":
		unit = "week"
	case "month", "monthly":
		unit = "month"
	default:
		return "", nil, false
	}
	days := strings.Split(text, ",")
	for index, day := range days {
		days[index] = strings.TrimSpace(day)
	}
	return unit, days, true
}

func RuleExpression(group string, rule Object) string {
	expr := ""
	switch group {
	case SyncRules:
		switch Text(rule["type"]) {
		case "interval":
			switch Text(rule["unit"]) {
			case "min":
				expr = Text(rule["mins"]) + "m"
			case "hour":
				if Text(rule["min"]) == "" {
					expr = Text(rule["hours"]) + "h"
				}
			case "day":
				expr = Text(rule["days"]) + "d"
			}
		case "cron":
			if selector := calendarExpression(rule); selector != "" {
				expr = selector + "@" + Text(rule["hour"]) + ":" + Text(rule["min"])
			}
		case "crontab":
			expr = "cron:" + strings.Join(strings.Fields(Text(rule["expr"])), " ")
		}
		if expr != "" {
			if _, err := ParseSchedule(Text(rule["sync_mode"]), expr); err != nil {
				return ""
			}
		}
	case LimitRules:
		if Text(rule["type"]) != "cron" {
			return ""
		}
		selector := calendarExpression(rule)
		if Text(rule["unit"]) == "day" {
			selector = Text(rule["days"]) + "d"
		}
		if selector != "" {
			expr = fmt.Sprintf("%s@%s-%s=%s", selector, Text(rule["start_time"]), Text(rule["end_time"]), Text(rule["transfer_speed"]))
		}
	case RetentionRules:
		source, sourceOK := rule["source"].(Object)
		retention, retentionOK := rule["retention"].(Object)
		if Text(rule["type"]) != "sequence" || !sourceOK || !retentionOK {
			return ""
		}
		for _, unit := range retentionUnits {
			if unit.name == Text(retention["unit"]) {
				expr = fmt.Sprintf("%s:#%s=%s%s", Text(source["unit"]), Text(source["sequence"]), Text(retention["duration"]), unit.suffix)
			}
		}
	}
	if expr != "" && !enabled(rule["enable"]) {
		return "off:" + expr
	}
	return expr
}

func calendarExpression(rule Object) string {
	switch Text(rule["unit"]) {
	case "week":
		codes := strings.Split(Text(rule["days_of_week"]), ",")
		sort.Strings(codes)
		days := make([]string, 0, len(codes))
		for _, code := range codes {
			index, err := strconv.Atoi(code)
			if err != nil || !within(index, 0, len(weekdays)-1) {
				return ""
			}
			days = append(days, weekdays[index])
		}
		return "week:" + strings.Join(days, ",")
	case "month":
		days := strings.Split(Text(rule["days_of_month"]), ",")
		dayNumber := func(day string) int {
			if day == "last" {
				return 32
			}
			return number(day)
		}
		sort.Slice(days, func(left, right int) bool { return dayNumber(days[left]) < dayNumber(days[right]) })
		return "month:" + strings.Join(days, ",")
	default:
		return ""
	}
}
