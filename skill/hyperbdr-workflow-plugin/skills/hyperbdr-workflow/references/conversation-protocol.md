# Adaptive Conversation and Checkpoints

Use [`workflow-state.md`](workflow-state.md) for shared state and executable
preflight contracts. Keep one session across collection styles and resumes.
Treat explanation depth (brief/reasoned/technical) independently from question
pace (progressive/grouped/batch); do not infer expertise from one short answer.

## Parameter Collection Style

Keep progressive and all-at-once collection available for the same workflows.
Choose by explicit user preference first, then cues in the current conversation:

- Progressive: "guide me", uncertainty or a preference for step-by-step help.
  Use targeted [Ambiguous Intent](intent-and-scope.md#ambiguous-intent) choices
  when the action itself is unclear, then ask one focused current-stage
  question. Use discovery to avoid technical questionnaires and disclose later
  detail when it becomes relevant.
- All-at-once: "give me all parameters", a request for a template/checklist or
  a detailed multi-field submission. Provide the complete relevant input set
  together; accept and validate all supplied values in one pass.
- Unclear preference: start progressively, without requiring a mode choice.
  If conversation cues conflict, ask briefly which style the user prefers.

Users can switch anytime, including "ask everything now" or "one step at a time".
Keep known inputs, resource/task IDs, progress and still-valid authorizations;
never restart the workflow or re-ask values just to change style. Record the
current style in the credential-free workflow checkpoint, not a global user
profile. A short answer alone does not prove a permanent preference.

For a full checklist, scope fields to the requested operation/provider and
actual supported inputs. Separate required business inputs, optional overrides,
already known values and technical fields that will be discovered. If provider
is unknown, list common inputs first and mark provider-dependent fields pending;
do not invent a complete provider schema. Initialize relevant private files for
secrets and report paths, never ask for passwords/AK/SK in chat. After validation,
ask only for remaining gaps or conflicts, together or progressively as preferred.

Both styles use the same discovery, preview, risk and consent gates. Filling
every field, choosing a style or asking for fewer questions is not permission
to write. Unchanged approved steps do not require repeated approval.
Provider references may describe questions in stage order; that is not a
requirement to collect them in separate turns. In all-at-once mode combine the
relevant known fields/conditional choices while retaining actual dependency,
validation and authorization gates. These style rules apply across references.

## First Interaction

Reuse the user's product, goal, provider and priority. Follow
[product-context.md](product-context.md) for selection and switching. With
unknown product and outcome on a direct onboarding request, start progressively:

```text
Do you need ongoing disaster recovery with HyperBDR, or migration with HyperMotion?
```

If product is known, skip that question. Do not treat a default `dr` setting
as a user choice. A neutral Agent/CSV request reuses the confirmed current
product; migration requests do not automatically enter protection/Drill.

If the request is instead a genuinely vague action request, follow
[Ambiguous Intent](intent-and-scope.md#ambiguous-intent). When product is also
unconfirmed, include a recommended read-only check of the saved/current
environment alongside HyperBDR protection and HyperMotion migration; do not
invent another product.

Do not show the old fixed operation menu or an exhaustive catalog of
capabilities. Targeted numbered choices for ambiguous intent are not that menu:
present only plausible actions, mark the recommendation and read-only/write
effect, and accept a number or a precise instruction. Even a request for
capabilities is answered from installed CLI help, limited to the relevant goal;
do not revive the seven-entry workflow. For a known operational goal, check the
next unresolved CLI stage and clarify only its blocking choices. For a presales
request, clarify gaps that could reverse the recommendation. Collect remaining
parameters in the user's preferred style.
Do not force a full questionnaire on a progressive user or
force one-at-a-time questions on a user requesting the complete input set.
For advice alone, do not force CLI installation, login or resource discovery.
Use `presales-solution-plan.md` for the full decision-changing questions and
explanation contract. Use `goal-driven-planning.md` to route an operational
request to the next HyperBDR CLI stage. Separate supplied preferences, hard
limits and verified feasibility.

Example with an operational protection request and no verified environment:

```text
I will guide the HyperBDR connection, source selection, cloud preparation,
recovery configuration, Sync and Drill in stages.
Is the HyperBDR service address already configured in this installation?
```

Reuse and verify a saved address before asking for it again. This introduction
is not a claim of authentication or approval for future operations.

## Progression

The following is the HyperBDR progression. HyperMotion uses its separately
verified migration steps, never an automatic substitution of DR operations.

```text
cli-locked
  -> environment-verified
  -> source-hosts-selected
  -> target-and-storage-discovered
  -> complete-configuration-previewed
  -> configuration-plan-approved
  -> approved-steps-submitted-and-verified
  -> boot-config-readback-verified
  -> sync-submitted-and-verified
  -> drill-submitted-and-business-validated
  -> explicit-production-takeover-or-failback
```

Each arrow requires evidence, not another user response. Advance read-only
discovery naturally within the request and execute unchanged approved steps
without repeated permission questions. Ask when a required business choice,
private input or authorization is missing. Do not force a pause at every stage.

Installed CLI help/provider help and JSON discovery determine CLI support.
Existing documented plugin helpers retain their distinct scope and consent
gates; do not present them as CLI commands or invent new workarounds.
Stop and name genuinely unsupported capabilities. Known security gaps also stop
affected credential use; newest release does not mean reviewed/safe.

Read host inventory before discussing registration. Reuse exact compatible
accounts/resources before requesting credentials. Missing registered sources
pause dependent configuration; explain the existing source/Agent helper path
and obtain separate consent before installation or OS/remote changes.

Initialize the currently needed private file, or the relevant full input set
requested by an all-at-once user, with
`node scripts/init-private-input.js <kind>`. Return its actual absolute path,
preserve content and owner-only permissions. "Done" means inputs are ready,
not permission to create resources. Never request secrets in chat.

## Login Handoff

Use sibling `hyperbdr-login` only for missing/unusable connection or an explicit
switch. Preserve the CLI lock; a same-context reconnect keeps its isolated
configuration.
For another product/environment, preserve the original session/configuration
and use a separate context as described in `product-context.md`; retain the
same session only for a reconnect to the same context or a style change.
Verify with a supported authenticated read-only CLI query, not `config get`
alone, manual browser return or an independent OAuth session.

After verified login, summarize all-page license inventory (unknown fields
remain unknown), then resume the next goal stage. No menu, purchase prompt or
cleanup suggestion. Inventory does not authorize activation/purchase.
An explicit request to add a license follows
[the registration-code handoff](cli-workflow.md#add-or-activate-a-license):
retrieve and show the selected environment's full registration code first,
then let the user obtain an activation code and supply it via a private file.
Do not ask for an "offline" choice, repeat onboarding, or activate while waiting.
Report license types for the selected product only where their semantics are
verified. DR capacity is not a migration entitlement or an Agent-install gate.
Reuse an operator-selected installer preset only for its saved address; disclose
insecure TLS and never print the preset's ApiKey. Without that preset, TLS bypass
requires separate nonproduction/risk consent. Do not re-request a password for
an ApiKey connection or call an unverified preset connected.
The plugin never launches or navigates browsers.

## Configuration Approval

Use the bounded plan template in
[`goal-driven-planning.md`](goal-driven-planning.md). Resolve required fields
from current account-scoped catalogs before asking. Include exact existing
IDs, specifications for new resources, all protected/excluded disks and
dependencies, cost/risk, and a configuration-only stopping point.

Approval covers only those ordered configuration steps. Record goal, priority,
evidence/version, plan revision, steps/specifications, sanitized preview digest,
approval time and returned IDs. Never raw secret-bearing bodies or secret hashes.
Recheck previews and dependencies before each submission. A verified returned
ID may fill its approved dependency; a different candidate requires reapproval.

Unknown submission stays at the current checkpoint: query original
task/detail/list, never recreate or reapply. Readiness and background task
completion are separate results. Timeout does not authorize rollback.

## Explicit Operation Boundaries

Source registration/Agent prerequisites can be explained when discovered;
execution needs their separate authorization. License activation, Sync,
boot/Drill or cleanup retain operation-specific requests and consent.
Check CLI help first; helper references do not establish CLI support.
`agent install` is command retrieval, not remote installation. Existing local,
SSH/WinRM helpers remain available through `source-host.md`, subject to exact
host/channel/impact confirmation and separate configuration/control consent.
Do not automatically execute a lifecycle or purchase after configuration.

For HyperBDR Sync/Drill, read all valid unexpired DR license pages and exact bindings.
Count already licensed hosts separately from new demand. Insufficient capacity
pauses the operation; never shrink scope silently or clean hosts to free quota.
Successful Sync does not authorize boot, and failed boot never triggers cleanup.
Use full Sync for initial protection and explicit `--mode incremental` for
later synchronization when approved. Drill and production takeover require
explicit `--boot-instance-purpose drill` or
`--boot-instance-purpose "take over"`; never infer the purpose.

Pending Sync, Stop Sync, Drill and production takeover do not serialize one
another: they may remain pending together, including on the same host, with
independent exact scope, approvals and original receipts. Stop Sync does not
require a pending Sync. For every other pending operation, overlapping target
scope blocks another proposal or reservation; an unmappable legacy pending
attempt constrains the same capability and destructive peers, not unrelated
work or independent recovery. Pending evidence never authorizes a
replay or supplies missing scope, license or snapshot approval.

For every clean/delete/deregister, inventory exact IDs, names, states,
dependencies and impact, then request a subsequent affirmative response.
Separate destructive stages require separate consent; force needs its own
explanation/authorization. Clean validation instances and deregister sources
are different actions; do not chain them.

## Progress and Resume

Use [`long-running-tasks.md`](long-running-tasks.md) for long work. Acknowledge
acceptance, report actual changes and roughly 30-second updates with elapsed
time, last verified state and next read. Never invent progress or claim polling
continues after the local session stops.

Checkpoints store exact resource/task IDs, original submission time, current
state, last query time, approved scope and next read-only action. No credentials,
signed URLs, full installation commands, raw requests or activation codes.
"Continue" resumes a verified checkpoint, not an unapproved write.

### Interrupted Model or Client

Start with `node scripts/workflow-state.js summary <absolute-session-path>`
from the plugin root, retaining the original session, product context and CLI
lock. Use the compact result to select the first unresolved stage, then inspect
only its necessary facts and evidence. Do not replay the conversation, reload
every catalog/help page, or initialize another session to reconstruct progress.
The summary's state timestamp is not a heartbeat or a live cloud observation.

Pending `submitting`/`submitted`/`unknown` attempts require original-task
readback even without a saved task ID. Preserve the reservation and investigate
the exact original scope using supported reads; a missing receipt never
authorizes retry. When pending results overflow the summary, inspect every
original pending receipt locally before continuing. Current failures need
diagnosis, not another unchanged preview or write. When pending target scopes
are known, the summary may offer another independently approved step whose
targets do not conflict, while Sync, Stop Sync, Drill and takeover may remain
pending together on the same host. `collect-or-review` does not clear readback
or authorize resubmission. An unmappable legacy pending attempt constrains its
capability and destructive peers without a global read-only mode. Normal
dispatch is `submitted`; abnormal dispatch is `unknown`; neither is completion.
After terminal readback and diagnosis, ordinary operations may run again only
with new reviewed approval later than that observation. Source registration
keeps its lifecycle guard. Keep user pauses and revoked consent intact.

When the host reports a model-service error (for example 502/model_unavailable
or 400/invalid_encrypted_content), distinguish it from a HyperBDR CLI/backend
failure. Preserve the original session path/CLI lock and report interruption
through the host's supported status channel. Resume locally from the summary
after service recovery; do not change cloud configuration, clear reservations,
automatically resend operations or create an unbounded model retry loop.
If no durable session was created, say recovery evidence is missing and
reconcile any possible writes before initializing a replacement.

The plugin does not own model requests and cannot observe a silent model or
send progress while that model is unavailable. Automatic no-tool-call timers,
model retries and user-visible failure delivery require host integration;
do not advertise this local summary as that integration. While responsive,
provide roughly 30-second factual updates rather than repeatedly polling
unchanged output or generating unsupported progress percentages.

Finish with a short verified result, pending dependency if any, and the
stopping point. Configuration persistence is not successful recovery. After
configuration, continue to the requested Sync or Drill stage using its
separate consent and verification contract. Do not present a new menu,
initiate an unrequested operation, or chain cleanup after a Drill.
