package policy

import (
	"encoding/json"
	"reflect"
	"testing"
)

func sampleDraft() Draft {
	draft := NewDraft()
	draft.Name = "test"
	draft.StartTime = "2030-01-01 02:00:00"
	draft.Timezone = "Asia/Shanghai"
	return draft
}

func TestPolicySchedulePayload(t *testing.T) {
	for _, test := range []struct {
		name     string
		schedule Schedule
		fields   Object
	}{
		{"minutes", Schedule{Every: "30m"}, Object{"type": "interval", "unit": "min", "mins": "30"}},
		{"hours", Schedule{Every: "2h"}, Object{"type": "interval", "unit": "hour", "hours": "2"}},
		{"days", Schedule{Every: "1d"}, Object{"type": "interval", "unit": "day", "days": "1"}},
		{"weekly", Schedule{Weekly: []string{"mon", "fri", "sun"}, At: "02:05"}, Object{"type": "cron", "unit": "week", "days_of_week": "0,4,6", "hour": "02", "min": "05"}},
		{"monthly", Schedule{Monthly: []string{"1", "last"}, At: "00:00"}, Object{"type": "cron", "unit": "month", "days_of_month": "1,last", "hour": "00", "min": "00"}},
		{"crontab", Schedule{Cron: "0  2 * * mon-fri"}, Object{"type": "crontab", "unit": "crontab", "expr": "0 2 * * mon-fri"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			draft := sampleDraft()
			draft.Incremental = &test.schedule
			body, err := draft.Payload()
			if err != nil {
				t.Fatal(err)
			}
			test.fields["enable"], test.fields["sync_mode"] = 1, "incremental"
			if got := Rows(body["sync_strategies"]); !reflect.DeepEqual(got, []Object{test.fields}) {
				t.Fatalf("rules = %#v, want %#v", got, test.fields)
			}
			if body["state"] != 1 || body["snapshot_quota"] != "7" || body["active_time"] != draft.StartTime {
				t.Fatalf("basic fields = %#v", body)
			}
		})
	}
}

func TestPolicyRejectsInvalidDrafts(t *testing.T) {
	for _, test := range []struct {
		name string
		edit func(*Draft)
	}{
		{"range", func(draft *Draft) { draft.Incremental = &Schedule{Every: "4m"} }},
		{"hour range", func(draft *Draft) { draft.Incremental = &Schedule{Every: "24h"} }},
		{"duplicate day", func(draft *Draft) { draft.Full = &Schedule{Weekly: []string{"MON", "mon"}, At: "01:00"} }},
		{"month time required", func(draft *Draft) { draft.Full = &Schedule{Monthly: []string{"last"}} }},
		{"conflicting schedule", func(draft *Draft) { draft.Full = &Schedule{Every: "20m", Cron: "0 2 * * *"} }},
		{"cron fields", func(draft *Draft) { draft.Full = &Schedule{Cron: "0 2 * * * *"} }},
		{"quota", func(draft *Draft) { draft.SnapshotQuota = 129 }},
		{"wall clock", func(draft *Draft) { draft.Timezone, draft.StartTime = "America/New_York", "2030-03-10 02:30:00" }},
		{"ambiguous clock", func(draft *Draft) { draft.Timezone, draft.StartTime = "America/New_York", "2030-11-03 01:30:00" }},
		{"limit", func(draft *Draft) {
			draft.Limits = &Limits{Period: "day", Windows: []Window{{EveryDays: 1, Start: "18:00", End: "09:00", Mbps: 50}}}
		}},
		{"retention", func(draft *Draft) {
			draft.Retention = []Retention{{Period: "month", Sequence: 1, Duration: 129, Unit: "day"}}
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			draft := sampleDraft()
			test.edit(&draft)
			if _, err := draft.Payload(); err == nil {
				t.Fatal("invalid draft accepted")
			}
		})
	}
}

func TestPolicyDraftRoundTrip(t *testing.T) {
	draft := sampleDraft()
	draft.Enabled = false
	draft.Incremental = &Schedule{Every: "30m"}
	draft.Full = &Schedule{Monthly: []string{"last"}, At: "00:02"}
	if err := draft.SetRuleFlags([]string{"off:week:mon,fri@09:00-18:00=50", "week:tue@09:00-18:00=100"}, []string{"day:#1=7d"}); err != nil {
		t.Fatal(err)
	}
	body, err := draft.Payload()
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	var decoded Object
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatal(err)
	}
	exported, err := Export(decoded)
	if err != nil || !reflect.DeepEqual(draft, exported) {
		t.Fatalf("exported %#v, want %#v, error %v", exported, draft, err)
	}
	if expr := RuleExpression(LimitRules, Rows(body[LimitRules])[0]); expr != "off:week:mon,fri@09:00-18:00=50" {
		t.Fatalf("unexpected display expression: %s", expr)
	}
}

func TestPolicyPreviewUsesCalendarDaysAcrossDST(t *testing.T) {
	draft := sampleDraft()
	draft.StartTime, draft.Timezone = "2030-03-10 00:00:00", "America/New_York"
	body, err := draft.Payload()
	if err != nil {
		t.Fatal(err)
	}
	query, err := PreviewQuery(body, "", 1, "incremental")
	if err != nil {
		t.Fatal(err)
	}
	for key, want := range map[string]string{
		"start_at": "2030-03-10T05:00:00Z", "end_at": "2030-03-11T04:00:00Z", "policy_type": "sync_strategies", "sync_mode": "incremental",
	} {
		if got := query.Get(key); got != want {
			t.Errorf("%s = %q, want %q", key, got, want)
		}
	}
}

func TestPolicyRulesFromFlags(t *testing.T) {
	for _, test := range []struct {
		limit string
		unit  string
		key   string
		value string
	}{
		{"1d@00:00-01:59=100", "day", "days", "1"},
		{"weekly:mon,fri@00:00-01:59=100", "week", "days_of_week", "0,4"},
		{"monthly:1,last@00:00-01:59=100", "month", "days_of_month", "1,last"},
	} {
		t.Run(test.unit, func(t *testing.T) {
			draft := sampleDraft()
			if err := draft.SetRuleFlags([]string{test.limit}, []string{"year:2=3mo"}); err != nil {
				t.Fatal(err)
			}
			body, err := draft.Payload()
			if err != nil {
				t.Fatal(err)
			}
			limit := Rows(body["speed_strategies"])[0]
			if limit["unit"] != test.unit || limit[test.key] != test.value || limit["transfer_speed"] != "100" {
				t.Fatalf("unexpected limit: %#v", limit)
			}
			retention := Rows(body["snapshot_retention_strategies"])[0]
			if !reflect.DeepEqual(retention["source"], Object{"unit": "year", "sequence": "2"}) || !reflect.DeepEqual(retention["retention"], Object{"unit": "month", "duration": "3"}) {
				t.Fatalf("unexpected retention: %#v", retention)
			}
		})
	}
	for _, test := range []struct {
		limits    []string
		retention []string
	}{
		{limits: []string{""}},
		{limits: []string{"1d@00:00-01:59=100", "weekly:mon@02:00-08:59=100"}},
		{limits: []string{"weekly:mon@23:00-02:00=100"}},
		{limits: []string{"monthly:1,last@00:00-01:59=0"}},
		{retention: []string{"month:1=1m"}},
		{retention: []string{"year:129=1d"}},
	} {
		draft := sampleDraft()
		if err := draft.SetRuleFlags(test.limits, test.retention); err == nil {
			if _, err := draft.Payload(); err == nil {
				t.Errorf("accepted limits=%v retention=%v", test.limits, test.retention)
			}
		}
	}
}
