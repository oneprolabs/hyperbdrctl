package policy

import (
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const LocalTime = "2006-01-02 15:04:05"

type Object = map[string]interface{}

type Problem struct {
	Key  string
	Args []interface{}
}

func (p Problem) Error() string { return fmt.Sprint(p.Key, ": ", p.Args) }

func Invalid(key string, args ...interface{}) error { return Problem{Key: key, Args: args} }

type Draft struct {
	Name          string
	Timezone      string
	StartTime     string
	SnapshotQuota int
	Enabled       bool
	Incremental   *Schedule
	Full          *Schedule
	Limits        *Limits
	Retention     []Retention
}

type Schedule struct {
	Every    string
	Weekly   []string
	Monthly  []string
	At       string
	Cron     string
	Disabled bool
}

type Limits struct {
	Period  string
	Windows []Window
}

type Window struct {
	EveryDays int
	Weekdays  []string
	MonthDays []string
	Start     string
	End       string
	Mbps      int
	Disabled  bool
}

type Retention struct {
	Period   string
	Sequence int
	Duration int
	Unit     string
	Disabled bool
}

var weekdays = []string{"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
var cronField = regexp.MustCompile(`^[A-Za-z0-9*,/\-]+$`)

func NewDraft() Draft { return Draft{SnapshotQuota: 7, Enabled: true} }

func (draft Draft) Payload() (Object, error) {
	if err := draft.validateBase(); err != nil {
		return nil, err
	}
	syncRules := []Object{}
	for _, entry := range []struct {
		mode     string
		schedule *Schedule
	}{{"incremental", draft.Incremental}, {"full", draft.Full}} {
		if entry.schedule != nil {
			rule, err := entry.schedule.payload(entry.mode)
			if err != nil {
				return nil, err
			}
			syncRules = append(syncRules, rule)
		}
	}
	speedRules, err := draft.Limits.payload()
	if err != nil {
		return nil, err
	}
	retentionRules := []Object{}
	for index, rule := range draft.Retention {
		retention, err := rule.payload(index + 1)
		if err != nil {
			return nil, err
		}
		retentionRules = append(retentionRules, retention)
	}
	for _, group := range []struct {
		key   string
		rules []Object
	}{{LimitRules, speedRules}, {RetentionRules, retentionRules}} {
		seen := map[string]bool{}
		for _, rule := range group.rules {
			expr := strings.TrimPrefix(RuleExpression(group.key, rule), "off:")
			if seen[expr] {
				return nil, Invalid("rule_exists", expr)
			}
			seen[expr] = true
		}
	}
	return Object{
		"name": strings.TrimSpace(draft.Name), "timezone": draft.Timezone, "active_time": draft.StartTime,
		"snapshot_quota": strconv.Itoa(draft.SnapshotQuota), "state": boolInt(draft.Enabled),
		"sync_strategies": syncRules, "speed_strategies": speedRules, "snapshot_retention_strategies": retentionRules,
		"expand_strategies": Object{
			"incrementalSync": draft.Incremental != nil && !draft.Incremental.Disabled, "fullSync": draft.Full != nil && !draft.Full.Disabled,
			"timeLimit": anyEnabled(speedRules), "keepInSequence": anyEnabled(retentionRules),
		},
	}, nil
}

func (rule Retention) payload(index int) (Object, error) {
	if !retentionUnit(rule.Period) || !retentionUnit(rule.Unit) || !within(rule.Sequence, 1, 128) || !within(rule.Duration, 1, 128) {
		return nil, Invalid("retention", index)
	}
	return Object{
		"type": "sequence", "enable": boolInt(!rule.Disabled),
		"source":    Object{"unit": rule.Period, "sequence": strconv.Itoa(rule.Sequence)},
		"retention": Object{"unit": rule.Unit, "duration": strconv.Itoa(rule.Duration)},
	}, nil
}

func (draft Draft) validateBase() error {
	if !within(utf8.RuneCountInString(strings.TrimSpace(draft.Name)), 1, 30) {
		return Invalid("name")
	}
	if !within(draft.SnapshotQuota, 1, 128) {
		return Invalid("quota")
	}
	location, err := policyLocation(draft.Timezone)
	if err != nil {
		return err
	}
	_, err = parseStart(draft.StartTime, location)
	return err
}

func policyLocation(timezone string) (*time.Location, error) {
	location, err := time.LoadLocation(timezone)
	if err != nil || timezone == "Local" || timezone == "" {
		return nil, Invalid("timezone")
	}
	return location, nil
}

func parseStart(value string, location *time.Location) (time.Time, error) {
	start, err := time.ParseInLocation(LocalTime, value, location)
	if err != nil || start.Format(LocalTime) != value || ambiguousLocalTime(start, location) {
		return time.Time{}, Invalid("start")
	}
	return start, nil
}

func ambiguousLocalTime(start time.Time, location *time.Location) bool {
	_, offset := start.Zone()
	for _, adjacent := range []time.Time{start.Add(-24 * time.Hour), start.Add(24 * time.Hour)} {
		_, alternate := adjacent.Zone()
		if offset != alternate && start.Add(time.Duration(offset-alternate)*time.Second).In(location).Format(LocalTime) == start.Format(LocalTime) {
			return true
		}
	}
	return false
}

func (schedule Schedule) payload(mode string) (Object, error) {
	forms := boolInt(schedule.Every != "") + boolInt(len(schedule.Weekly) > 0) + boolInt(len(schedule.Monthly) > 0) + boolInt(schedule.Cron != "")
	if forms != 1 || (schedule.At != "" && len(schedule.Weekly)+len(schedule.Monthly) == 0) {
		return nil, Invalid("schedule_form", mode)
	}
	rule := Object{"enable": boolInt(!schedule.Disabled), "sync_mode": mode}
	switch {
	case schedule.Every != "":
		value := schedule.Every
		if len(value) < 2 {
			return nil, Invalid("every", mode)
		}
		count, err := strconv.Atoi(value[:len(value)-1])
		unit := value[len(value)-1:]
		if err != nil || strconv.Itoa(count) != value[:len(value)-1] {
			return nil, Invalid("every", mode)
		}
		rule["type"] = "interval"
		switch {
		case unit == "m" && within(count, 5, 59):
			rule["unit"], rule["mins"] = "min", strconv.Itoa(count)
		case unit == "h" && within(count, 1, 23):
			rule["unit"], rule["hours"] = "hour", strconv.Itoa(count)
		case unit == "d" && within(count, 1, 30):
			rule["unit"], rule["days"] = "day", strconv.Itoa(count)
		default:
			return nil, Invalid("every", mode)
		}
	case schedule.Cron != "":
		fields := strings.Fields(schedule.Cron)
		if len(fields) != 5 {
			return nil, Invalid("cron", mode)
		}
		for _, field := range fields {
			if !cronField.MatchString(field) {
				return nil, Invalid("cron", mode)
			}
		}
		rule["type"], rule["unit"], rule["expr"] = "crontab", "crontab", strings.Join(fields, " ")
	default:
		if !validClock(schedule.At) {
			return nil, Invalid("at", mode)
		}
		rule["type"], rule["hour"], rule["min"] = "cron", schedule.At[:2], schedule.At[3:]
		if err := calendar(rule, schedule.Weekly, schedule.Monthly); err != nil {
			return nil, err
		}
	}
	return rule, nil
}

func calendar(rule Object, weekly, monthly []string) error {
	if len(weekly) > 0 {
		codes := make([]string, 0, len(weekly))
		for _, day := range weekly {
			code := ""
			for index, name := range weekdays {
				if strings.EqualFold(day, name) {
					code = strconv.Itoa(index)
					break
				}
			}
			if code == "" || contains(codes, code) {
				return Invalid("weekday", day)
			}
			codes = append(codes, code)
		}
		rule["unit"], rule["days_of_week"] = "week", strings.Join(codes, ",")
		return nil
	}
	seen := []string{}
	for _, day := range monthly {
		number, err := strconv.Atoi(day)
		if (day != "last" && (err != nil || !within(number, 1, 31) || strconv.Itoa(number) != day)) || contains(seen, day) {
			return Invalid("monthday", day)
		}
		seen = append(seen, day)
	}
	rule["unit"], rule["days_of_month"] = "month", strings.Join(seen, ",")
	return nil
}

func (limits *Limits) payload() ([]Object, error) {
	rules := []Object{}
	if limits == nil {
		return rules, nil
	}
	if len(limits.Windows) == 0 || !contains([]string{"day", "week", "month"}, limits.Period) {
		return nil, Invalid("limit_period")
	}
	for index, window := range limits.Windows {
		if !validClock(window.Start) || !validClock(window.End) || window.Start >= window.End || window.Mbps < 1 {
			return nil, Invalid("window", index+1)
		}
		rule := Object{"type": "cron", "unit": limits.Period, "hour": "00", "min": "00", "enable": boolInt(!window.Disabled),
			"start_time": window.Start, "end_time": window.End, "transfer_speed": strconv.Itoa(window.Mbps)}
		switch {
		case limits.Period == "day" && len(window.Weekdays)+len(window.MonthDays) == 0 && within(window.EveryDays, 1, 30):
			rule["days"] = strconv.Itoa(window.EveryDays)
		case limits.Period == "week" && len(window.Weekdays) > 0 && len(window.MonthDays) == 0 && window.EveryDays == 0:
			if err := calendar(rule, window.Weekdays, nil); err != nil {
				return nil, err
			}
		case limits.Period == "month" && len(window.MonthDays) > 0 && len(window.Weekdays) == 0 && window.EveryDays == 0:
			if err := calendar(rule, nil, window.MonthDays); err != nil {
				return nil, err
			}
		default:
			return nil, Invalid("window_period", index+1, limits.Period)
		}
		rules = append(rules, rule)
	}
	return rules, nil
}

func PreviewQuery(body Object, date string, days int, category string) (url.Values, error) {
	if !within(days, 1, 90) {
		return nil, Invalid("days")
	}
	location, err := policyLocation(Text(body["timezone"]))
	if err != nil {
		return nil, err
	}
	active, err := parseStart(Text(body["active_time"]), location)
	if err != nil {
		return nil, err
	}
	if date == "" {
		date = active.Format("2006-01-02")
	}
	start, err := time.ParseInLocation("2006-01-02", date, location)
	if err != nil || start.Format("2006-01-02") != date {
		return nil, Invalid("date")
	}
	end := start.AddDate(0, 0, days)
	query := url.Values{"start_at": {start.UTC().Format(time.RFC3339)}, "end_at": {end.UTC().Format(time.RFC3339)}}
	switch category {
	case "all":
	case "incremental", "full":
		query.Set("policy_type", "sync_strategies")
		query.Set("sync_mode", category)
	case "limit":
		query.Set("policy_type", "speed_strategies")
	case "retention":
		query.Set("policy_type", "snapshot_retention_strategies")
	default:
		return nil, Invalid("preview_type")
	}
	return query, nil
}

func validClock(value string) bool {
	clock, err := time.Parse("15:04", value)
	return err == nil && clock.Format("15:04") == value
}

func retentionUnit(unit string) bool { return contains([]string{"day", "week", "month", "year"}, unit) }

func contains(values []string, value string) bool {
	for _, item := range values {
		if item == value {
			return true
		}
	}
	return false
}

func boolInt(value bool) int {
	if value {
		return 1
	}
	return 0
}

func within(value, minimum, maximum int) bool { return value >= minimum && value <= maximum }
