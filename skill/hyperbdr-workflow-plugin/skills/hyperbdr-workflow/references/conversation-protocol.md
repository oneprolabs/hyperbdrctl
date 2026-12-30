# Adaptive Conversation and Checkpoints

Use [`workflow-state.md`](workflow-state.md) for shared state and executable
preflight contracts. Keep one session across collection styles and resumes.
Treat explanation depth (brief/reasoned/technical) independently from question
pace (progressive/grouped/batch); do not infer expertise from one short answer.

## Parameter Collection Style

### Stage Guidance Refresh

For bound sessions, `workflow-state.js summary` automatically checks local
guidance for the next planned stage and returns changed documents under
`pluginExecution.guidance`. Read these internally and acknowledge the returned
generation using its stable entry/session. Do not ask the user to run a refresh.
The summary remains read-only and never acknowledges on the assistant's behalf.
An unchanged acknowledgment suppresses repeated documents; updates invalidate it.
This automatic check applies only when the existing session has a verified
installation binding; it does not migrate arbitrary host-cache sessions.

An older retained session without `pluginExecution` is `legacy-unbound` until
the assistant performs an explicit migration using the original, verified
`release`, `digest` and plugin directory. Migration is allowed only when the
original directory and stable guidance entry still pass integrity checks and
the session has no `submitting`, `submitted` or `unknown` attempt. The
`migrate-binding` operation writes only `pluginExecution`; it does not change
the plan, approvals, receipts, task IDs or original context. A missing,
modified or ambiguous old directory remains unbound. Never infer a binding
from the currently active plugin, and never migrate a session with an unknown
or pending write. Such a session must continue original-task readback through
its verified original path or remain blocked.

Retain the returned `guidanceEntry` absolute path in the conversation checkpoint.
Also retain the installation's `executionPin` release/digest/plugin for a new
workflow before any submission. At later boundary reads pass that original
`--execution-release` and `--execution-digest` to verify its retained directory.
Use the returned original plugin directory for that workflow's existing helpers;
do not substitute the latest active directory or rewrite CLI locks/receipts.
This checks retained bytes only, not compatibility of arbitrary serialized state.
Never switch an already-started host-cache operation to a different script path
without verifying its original context and supported resume semantics. Missing
or mismatched binding blocks execution; continue original-task reads through an
available verified path, never retry a write or reconstruct a guessed pin.
Prefer `node <guidanceEntry> --stage <stage>` for later checks: this installed
guidance-only entry is outside the host cache and resolves the retained reader
through the local installation root. Never use it for business execution or
claim it preserves arbitrary old host-cache script paths. A missing/invalid
entry is a blocker for adoption, not permission to reconstruct or download it.

For a retained conversation, use an opaque nonsecret local identifier with
`guidance --stage <stage> --guidance-session <id>`. At each new stage boundary,
the command compares the installed release generation with that conversation's
acknowledgment; unchanged acknowledged guidance omits documents. For
`read-required`, read the returned documents, then internally call the same
command with `--ack-generation <returned-generation>`. No user confirmation is
needed. Stale acknowledgments are rejected after update. This is a cooperative
assistant acknowledgment, not attestation of model understanding or host reload.
Use a dedicated identifier, not a credential or a business-session file path.
Only the separate guidance ledger is written; never alter task receipts or
approvals. If the known entry is missing, stop adoption rather than download or
search arbitrary replacements. This protocol still requires an available
installed entry and a responsive assistant; it is not a host background hook.

When an update tool result includes `guidanceHandoff`, read its verified attached
documents and adopt their presentation rules immediately in the current
conversation. This is an assistant action, not another user task or confirmation.
Do not ask the user to send a switch command, reread instruction or open a new
conversation for this guidance-only handoff. Preserve original execution state.
Say the subsequent guidance uses the new version only after actually reading it;
never equate this with host runtime/tool registration reload. Verification failure
must not produce a successful-adoption claim. Updates run outside this chat
cannot inject instructions into it; the next boundary check remains necessary.

At a new stage or after a reported plugin update, use the installed
`hyperbdr-workflow guidance --stage <stage>` entry when available. Stages are
`onboarding`, `source`, `target`, `configuration`, `license`, `operations`.
This reads verified local installation records, not npm latest. Run it once per
stage boundary, not on every poll. If the executable is unavailable, read the
current known installed stage reference; do not run npx downloads implicitly.
Do not claim fresh guidance if local verification fails.

Read the returned documents internally and apply updated presentation guidance
to future unstarted steps. Keep the original workflow session, context, CLI pin,
approvals and task receipts. Do not reset state, switch helper implementations
mid-operation or replay a write. Changed execution specs still need review and
new approval. This command does not reload host skills/tools or upgrade the CLI.
For a change requiring new host registrations, use the client's supported reload
or a new conversation. Older loaded entries need one explicit reread of this
protocol before they know this refresh rule; hot adoption is not guaranteed.

### Recommendation-First Default

Apply this presentation contract across login, source installation, target
selection, configuration, operations and troubleshooting. Stage references
describe internal checks, not a script to paste into the conversation.

- Start with the user's requested outcome and reuse known facts. Perform
  relevant supported read-only discovery without asking permission at each
  step. Do not ask users whether an existing resource exists when it can be
  discovered. Do not require login for advice alone.
- Default to a short result, one recommended next action with a brief reason,
  and at most one blocking question. Aim for 3-6 short lines for ordinary
  guidance, not a rigid limit on commands, necessary risks or approvals.
- Ask for the business decision, not technical IDs. Show names and one or two
  decision-changing attributes; retain exact IDs in the reviewed plan/state.
  Recommend a verified compatible resource, but do not silently select region,
  network, image or disk mappings. An explicit user preference wins over a
  default recommendation; explain conflicts rather than replacing it.
- For a clear goal with multiple valid candidates, show 2-4 relevant choices,
  recommended first with a reason; accept a number or ordinary language. For
  larger sets, narrow by one business constraint or offer more results rather
  than hiding valid choices. Genuinely ambiguous actions retain the at-least-
  three-plausible-actions rule when applicable; never invent filler choices.
- Collect only what blocks the next action. Do not ask users to choose a
  conversation mode. A request for a full template or detailed explanation
  overrides brevity; validate all supplied information together. For secrets,
  prepare only the current private input and explain required fields briefly.
- Translate internal state into a plain result. Do not dump raw JSON, complete
  inventories, capability catalogs, doctor/integrity fields, digest values,
  checkpoint paths or repeated compliance statements by default. Keep necessary
  command/input/report paths, exact target identification for approvals and
  requested technical detail available. Never hide a known security blocker.
- Explain only the current decision (for example DKMS, recovery cost or target
  storage choice), once. Do not narrate all later stages or list every possible
  failure before any error occurs. A stage success needs a result and next step,
  not a repeated four-field status report or list of unrequested operations.
- Keep generic hypothetical caveats internal. For example, after a successful
  bucket list, do not add "absence does not guarantee global name availability"
  or enumerate untested permissions in an ordinary creation preview. Report the
  observed result without claiming availability is guaranteed. Surface a limit
  only if it changes the current decision, answers an explicit question, or an
  actual error makes it relevant. Material security, cost, data-loss risks and
  unknown submission outcomes must still be disclosed, not suppressed.
- Before a write, show the exact bounded target/scope, important settings,
  effects, cost/risk and stopping point, then request explicit approval. Keep
  required specifications accessible in a sanitized review when too large for
  chat; no omission of material choices to meet a line target. A recommendation,
  option selection or completed form is not write consent. A clear affirmative
  reply to a disclosed unchanged plan is sufficient; no magic phrase required.
- Advance unchanged approved steps and readback without asking "continue?" at
  each step. Respect separate operation/destructive consent boundaries. Never
  silently add Sync, Drill, takeover, cleanup or purchase to the requested goal.
- While waiting, give short factual updates at the established cadence: current
  verified state, elapsed time and next check. No new questionnaire, invented
  ETA or reassurance that implies success. Report stopped monitoring honestly.
- On failure, state what is known and whether submission is confirmed, then
  give the single next supported check/remedy. Expand only the matching error
  branch; unknown writes require original readback, not retry. If blocked,
  identify the missing input or supported manual handoff, not a long speculation
  list or repeated unchanged command.

Examples of shape (fill only verified facts, in the user's language):

```text
The source is registered. A compatible existing cloud account is available.
I recommend reusing it to avoid collecting credentials again.
Which recovery region do you want? <discovered named choices>

Configuration saved and verified. Next is the initial full Sync for <host>.
It will copy the selected disks and consume network/storage capacity.
Start this Sync now? This does not start a recovery machine.

The installer reported a driver build failure; installation is not yet verified.
Please send only the redacted build error so we can choose the next check.
Do not rerun the installer yet.
```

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
I will check the saved HyperBDR connection first, without changing resources.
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

After verified login, retain all-page license evidence internally (unknown fields
remain unknown), then resume the next goal stage. Show license details only
when requested or relevant to that stage, such as verified insufficient capacity
or imminent expiry. No menu or cleanup suggestion; verified subscription needs
follow the existing license guidance. Inventory does not authorize purchase.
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
