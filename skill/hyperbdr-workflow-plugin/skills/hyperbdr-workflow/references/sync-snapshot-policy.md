# Sync And Snapshot Policies

## Minimal Conversation

Manage platform policies, not cron jobs or immediate `host sync`. Do not restart
source, account, bucket or license onboarding for this request. Follow the
recommendation-first conversation contract: one next action and at most one
blocking question; keep help, IDs, JSON, audit and rule grammar internal unless
the user requests commands or a full template.

Example first reply (translate to the user's language): "I'll check for a
reusable policy first. How often should these hosts sync?" Reuse an already
specified cadence and host scope instead of asking again. For vague "manage
policies", offer view existing policies (recommended, read-only), configure a
schedule (writes after review), or change snapshot retention (writes after
review). A choice is not write consent.

Discover policies before proposing creation. Show matching candidates briefly
with cadence, timezone, enabled state, quota and bound-host count when verified.
Never pick the first policy or modify a shared policy without showing all
affected hosts. Ask only missing business choices: cadence, local timezone,
activation time, snapshot quota, and intended hosts. Advanced full-sync,
bandwidth and retention rules are optional; do not ask about them routinely.
Offer defaults as recommendations, not silent decisions: CLI quota is 7 and
creation is enabled by default. Quota is a snapshot count, not retention days.
Do not promise an RPO or a measured recovery outcome from a schedule.

## Capability And Scene

Verified baseline: CLI v1.4.0 help (2026-12-31); policy first appeared in v1.3.0.
Still inspect the installed workflow-pinned `policy --help` and relevant
subcommand help. If absent, explain the capability gap; do not silently replace
the active pin, invent APIs or install cron. Advice needs no login; live
inventory requires the original verified environment and session.

Resolve the business scene from confirmed context. `--scene dr` is disaster
recovery; `--scene migration` covers migration or failback. HyperBDR failback
must not silently use dr. Reuse the product context without switching products
merely to select a policy scene. Use the same explicit scene on every policy
read, preview and write, after the subcommand. Record verified `policyScene` in
workflow state and include it in each policy step's `uses`; parameters.scene
must match it. Normal wrapper environment/product binding still applies.

Read through all pages of `policy list`, `policy hosts` and
`policy eligible-hosts`; first-page absence is not proof of absence. Read exact
`policy detail --id` before editing or changing enabled state. Eligible hosts
need Boot Config and must not belong to a resource group. Explain a missing
prerequisite briefly; do not create Boot Config, remove group membership or
unbind another policy automatically.

## Definition, Check And Preview

Create/check/preview require `--name` (1-30 characters), `--timezone` (IANA) and
`--start-time "YYYY-MM-DD HH:MM:SS"` in that timezone. Convert natural-language
times to an exact local datetime, confirm ambiguity, and preserve the timezone.
Resolve dates with the current clock; do not invent a historical start time.

Use only requested rules; inspect current help for exact bounds:

- `--incremental` or `--full`: one expression each; `30m`, `2h`, `1d`,
  `week:mon,fri@02:00`, `month:1,last@00:00`, or five-field `cron:0 2 * * *`.
  Intervals allow 5-59 minutes, 1-23 hours, 1-30 days, anchored at activation.
- `--snapshot-quota`: 1-128. Leave room for new snapshots when retaining old ones.
- Repeat `--limit-window`: `1d@09:00-18:00=50`, positive integer Mbps per host,
  not MB/s or a shared aggregate. Same-day start must precede end; windows must
  not overlap. Repeated rules must use the same period type; daily intervals
  allow 1-30 days, weekly/monthly selectors follow Sync rules.
- Repeat `--retain`: `month:#1=1d`. Period is day/week/month/year; sequence and
  duration are 1-128, duration units d/w/mo/y. Preserve stored `off:` prefixes
  when referring to existing disabled rules; do not strip them.

`policy create --dry-run` produces a local definition only. `policy update
--id ... --dry-run` reads current policy and produces a diff without saving.
Neither performs server conflict checking. Run `policy check` with the complete
definition to check server conflicts without saving; it does not accept an
existing UUID in place of the definition and does not calculate execution times.
Use `policy preview` with that same definition to calculate server dates without
saving. `--from-date YYYY-MM-DD`, `--days 1..90` (default 1) and
`--type all|incremental|full|limit|retention` control the window. Dates use the
policy timezone; default preview starts at activation. Widen the window for
weekly/monthly rules before treating an empty result as invalid. Retention
preview is simulated, not evidence that actual snapshots exist or were deleted.

## Review, Save And Bind

Summarize only the selected policy/hosts, scene, local cadence/start/timezone,
quota, enabled state and material transfer/storage/bandwidth impact. Show the
requested advanced settings only. Obtain approval for the exact bounded change;
creating a policy does not bind hosts or authorize an immediate Sync/Drill.

Use the existing workflow-state invocation/review/approval/dispatch/receipt
protocol for every write. Catalog entries are candidates, not capability proof.
Bind exact argv via describeInvocation. For create, targets contains the unique
reviewed policy name and parameters.name matches it; for other writes, targets
contains exact policy UUIDs matching --id/--ids. Each step uses environmentUrl
and policyScene. Bind/unbind also use verified hostIds, with the exact selected
host UUID array in parameters.hostIds matching --host-ids. Bind approvals to the
complete definition and scene, not just a display name. Do not bypass wrappers.

1. Create once, read the returned exact policy detail, verify the definition.
   Use `--disabled` only when the user selected disabled creation.
2. Discover eligible hosts, existing bindings and exact selected IDs. Binding
   an enabled policy can schedule future operations and incur transfer/storage
   cost; include this impact and get binding approval, not just create approval.
3. `policy bind --id UUID --host-ids UUID1,UUID2 --scene ...` does not replace
   another policy in the same scene. A conflict needs a new reviewed decision,
   not an implicit unbind. Read back `policy hosts` and detail after binding.

Finish with one verified result and the next relevant action. A saved policy is
not proof that a scheduled Sync ran or a usable snapshot exists; inspect original
Sync tasks and `host snapshots` separately when requested. Do not introduce a
global Sync/Drill/takeover state lock for policy management.

## Update, Pause And Remove

- Update: read detail and all bound hosts first; preserve unspecified settings.
  Incremental/full schedules can be replaced directly. Retention and bandwidth
  modifications require mutually exclusive `--add` or `--delete`. Delete the
  exact whole stored expression, including any `off:` prefix. An enabled-policy
  edit may rebuild schedules; disclose the affected shared scope.
- Changing a bandwidth value requires two writes: delete old, then add new.
  Review the temporary gap and keep a receipt for each write. If add fails,
  the old rule is not automatically restored; no automatic rollback or replay.
- Enable/disable: `--ids UUID1,UUID2`, then reread each exact policy. Disable
  does not unbind hosts and does not prove a running Sync was stopped. A user
  asking to stop current replication needs the separate `host stop-sync` path;
  do not wait for current Sync to finish before offering that action.
- Unbind: exact policy ID and selected host IDs, separate destructive impact
  confirmation, then binding readback. Do not imply it stops running Sync.
- Delete: read all bindings first. Only unbound policies can be deleted;
  resource-group bindings must be removed manually in the console when no
  supported CLI exists. Delete does not unbind resources. Never chain unbind
  and delete implicitly; obtain subsequent affirmative destructive confirmation
  for each distinct stage. Verify original exact IDs and complete inventory.
  Use only supported exact not-found evidence, not guessed error-text matchers.

For any timeout, disconnect or uncertain write, keep the original receipt and
read the original policy/bindings before further action. Do not replay unknown
writes, delete/recreate policies or silently restore prior settings.

## Export And Clone

`policy export --id UUID --scene ...` is read-only and returns a PowerShell
recreation command; host bindings are not exported. An unrepresentable rule
must fail, not yield a partial clone. Never execute exported text automatically.
Review a new name and activation time, then dry-run/check/preview before a
separately approved create. For requested Windows examples use one-line commands,
not Bash line continuations. Do not dump the export into a normal status reply.
