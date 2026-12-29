package policy

import (
	"encoding/json"
	"sort"
	"strconv"
	"strings"
	"time"
)

func Text(value interface{}) string {
	switch typed := value.(type) {
	case string:
		return typed
	case float64:
		return strconv.FormatFloat(typed, 'f', -1, 64)
	case int:
		return strconv.Itoa(typed)
	case json.Number:
		return typed.String()
	default:
		return ""
	}
}

func number(value interface{}) int {
	integer, _ := strconv.Atoi(Text(value))
	return integer
}

func enabled(value interface{}) bool {
	if state, ok := value.(bool); ok {
		return state
	}
	return Text(value) == "1"
}

func anyEnabled(rules []Object) bool {
	for _, rule := range rules {
		if enabled(rule["enable"]) {
			return true
		}
	}
	return false
}

func objects(value interface{}) ([]Object, bool) {
	if rows, ok := value.([]Object); ok {
		return rows, true
	}
	items, ok := value.([]interface{})
	if !ok {
		return nil, value == nil
	}
	rows := make([]Object, 0, len(items))
	for _, item := range items {
		row, ok := item.(Object)
		if !ok {
			return nil, false
		}
		rows = append(rows, row)
	}
	return rows, true
}

func Rows(value interface{}) []Object {
	rows, _ := objects(value)
	return rows
}

func BaseDraft(row Object) Draft {
	start := Text(row["active_time"])
	if normalized, err := time.ParseInLocation("2006-01-02T15:04:05", start, time.UTC); err == nil {
		start = normalized.Format(LocalTime)
	} else if parsed, err := time.Parse(time.RFC3339, start); err == nil {
		if location, err := policyLocation(Text(row["timezone"])); err == nil {
			start = parsed.In(location).Format(LocalTime)
		}
	}
	return Draft{Name: Text(row["name"]), Timezone: Text(row["timezone"]), StartTime: start,
		SnapshotQuota: number(row["snapshot_quota"]), Enabled: enabled(row["state"])}
}

func Export(row Object) (Draft, error) {
	draft := BaseDraft(row)
	if metadata, ok := row["expand_strategies"].(Object); ok && !onlyFields(metadata, "incrementalSync", "fullSync", "timeLimit", "keepInSequence") {
		return Draft{}, Invalid("unsupported_rule", "expand_strategies")
	}
	for _, key := range []string{"sync_strategies", "speed_strategies", "snapshot_retention_strategies"} {
		if _, ok := objects(row[key]); !ok {
			return Draft{}, Invalid("unsupported_rule", key)
		}
	}
	for _, rule := range Rows(row["sync_strategies"]) {
		if !onlyFields(rule, "enable", "sync_mode", "type", "unit", "mins", "hours", "days", "days_of_week", "days_of_month", "hour", "min", "expr") {
			return Draft{}, Invalid("unsupported_rule", "sync_strategies")
		}
		schedule, err := exportSchedule(rule)
		if err != nil {
			return Draft{}, err
		}
		switch mode := Text(rule["sync_mode"]); {
		case mode == "incremental" && draft.Incremental == nil:
			draft.Incremental = schedule
		case mode == "full" && draft.Full == nil:
			draft.Full = schedule
		default:
			return Draft{}, Invalid("unsupported_rule", "sync_strategies")
		}
	}
	for _, rule := range Rows(row["speed_strategies"]) {
		if Text(rule["type"]) != "cron" || !onlyFields(rule, "enable", "type", "unit", "days", "days_of_week", "days_of_month", "hour", "min", "start_time", "end_time", "transfer_speed") {
			return Draft{}, Invalid("unsupported_rule", "speed_strategies")
		}
		period := Text(rule["unit"])
		if draft.Limits == nil {
			draft.Limits = &Limits{Period: period}
		}
		if period != draft.Limits.Period {
			return Draft{}, Invalid("unsupported_rule", "speed_strategies")
		}
		window := Window{Start: Text(rule["start_time"]), End: Text(rule["end_time"]), Mbps: number(rule["transfer_speed"]), Disabled: !enabled(rule["enable"])}
		switch period {
		case "day":
			window.EveryDays = number(rule["days"])
		case "week":
			window.Weekdays = exportDays(Text(rule["days_of_week"]))
		case "month":
			window.MonthDays = strings.Split(Text(rule["days_of_month"]), ",")
		}
		draft.Limits.Windows = append(draft.Limits.Windows, window)
	}
	for _, rule := range Rows(row["snapshot_retention_strategies"]) {
		source, sourceOK := rule["source"].(Object)
		retention, retentionOK := rule["retention"].(Object)
		if Text(rule["type"]) != "sequence" || !sourceOK || !retentionOK || !onlyFields(rule, "enable", "type", "source", "retention") ||
			!onlyFields(source, "unit", "sequence") || !onlyFields(retention, "unit", "duration") {
			return Draft{}, Invalid("unsupported_rule", "snapshot_retention_strategies")
		}
		draft.Retention = append(draft.Retention, Retention{Period: Text(source["unit"]), Sequence: number(source["sequence"]),
			Duration: number(retention["duration"]), Unit: Text(retention["unit"]), Disabled: !enabled(rule["enable"])})
	}
	if _, err := draft.Payload(); err != nil {
		return Draft{}, err
	}
	return draft, nil
}

func exportSchedule(rule Object) (*Schedule, error) {
	schedule := &Schedule{Disabled: !enabled(rule["enable"])}
	typeName, unit := Text(rule["type"]), Text(rule["unit"])
	switch {
	case typeName == "interval" && unit == "min":
		schedule.Every = Text(rule["mins"]) + "m"
	case typeName == "interval" && unit == "hour" && Text(rule["min"]) == "":
		schedule.Every = Text(rule["hours"]) + "h"
	case typeName == "interval" && unit == "day":
		schedule.Every = Text(rule["days"]) + "d"
	case typeName == "crontab" && unit == "crontab":
		schedule.Cron = Text(rule["expr"])
	case typeName == "cron" && unit == "week":
		schedule.Weekly = exportDays(Text(rule["days_of_week"]))
		schedule.At = Text(rule["hour"]) + ":" + Text(rule["min"])
	case typeName == "cron" && unit == "month":
		schedule.Monthly = strings.Split(Text(rule["days_of_month"]), ",")
		schedule.At = Text(rule["hour"]) + ":" + Text(rule["min"])
	default:
		return nil, Invalid("unsupported_rule", "sync_strategies")
	}
	return schedule, nil
}

func exportDays(value string) []string {
	days := strings.Split(value, ",")
	for index, day := range days {
		if number, err := strconv.Atoi(day); err == nil && within(number, 0, 6) {
			days[index] = weekdays[number]
		}
	}
	return days
}

func onlyFields(obj Object, allowed ...string) bool {
	for key := range obj {
		if !contains(allowed, key) {
			return false
		}
	}
	return true
}

func PreviewRows(data Object, category string) []Object {
	rows := []Object{}
	for _, grouping := range []struct{ key, kind string }{
		{"sync_strategies", ""}, {"speed_strategies", "limit"}, {"snapshot_retention_strategies", "retention"},
	} {
		for _, rule := range Rows(data[grouping.key]) {
			kind := grouping.kind
			if kind == "" {
				kind = Text(rule["sync_mode"])
			}
			if category != "all" && category != kind {
				continue
			}
			for _, run := range Rows(rule["runtimes"]) {
				rows = append(rows, Object{"kind": kind, "start_time": run["start_time"], "end_time": run["end_time"],
					"expired_at": run["expired_at"], "transfer_speed": rule["transfer_speed"]})
			}
		}
	}
	sort.SliceStable(rows, func(left, right int) bool { return Text(rows[left]["start_time"]) < Text(rows[right]["start_time"]) })
	return rows
}
