# Shared State, Capabilities and Change Approval

Use this reference for new guided workflows. It implements the same state for
progressive, grouped and batch input, without changing the existing CLI or
Agent helpers. From the plugin root:

```bash
node scripts/workflow-state.js init
node scripts/workflow-state.js show <absolute-session-path>
node scripts/workflow-state.js summary <absolute-session-path>
node scripts/workflow-state.js apply <absolute-session-path>
node scripts/workflow-state.js check <absolute-session-path>
```

`init` returns the actual private path under the isolated plugin config home.
Retain it alongside the separate CLI lock path. Do not
create a new session when switching input style or resuming an uncertain task.
`apply` reads one JSON event from stdin; `check` reads `stepId`, `digest` and
sanitized `preview` from stdin. Use structured host tooling, not secret-bearing
shell arguments. `show` does not invoke the CLI, authenticate or contact a cloud.

### Compact Recovery Summary

Use `summary` first after a client/model interruption or "continue". It reads
the existing session locally without invoking the CLI, contacting the model or
cloud, changing the session sequence, approvals, reservations or receipts.
Windows state reads retain the existing protected-DACL check.

The output contains sequence/plan revision/digest, field names and validation
statuses (not values), step IDs/capabilities/outcomes, pause state and pending
original task/resource receipts. Plans, arguments, input/evidence paths,
connection addresses, consent references and history bodies are omitted.
`historicalAttemptCount` is a count, not discarded history. Pending attempts
outside the current plan are still included; at most 32 are displayed and
`pendingCount`/`pendingTruncated` disclose overflow. If truncated, inspect the
original state locally for every pending receipt before proceeding.

`lastStateUpdateAt` is the recorded state update, not the last CLI query,
model heartbeat or evidence of cloud progress. Legacy/new states may have null.
`nextStepId` points to the first actionable step, including a terminal step
explicitly approved again after its original readback;
old-revision success does not complete a changed specification. Pending work
still appears in `pending` with its original receipts. When pending target
scopes are known, `nextAction` can remain `collect-or-review` and `nextStepId`
can identify another independently approved operation whose targets do not
conflict. `host.sync`, `host.drill`, `host.takeover` and `host.stop-sync` may
remain pending together even on the same host. That does not permit replay or
waive original-task readback. Host `status` and `boot_status` are observation
fields, not workflow execution locks. Drill and takeover remain independent
recovery intents when a completed, available and intact snapshot is verified;
a pending Sync is not snapshot evidence. Their normal approval, frozen-context,
duplicate-effect, receipt/readback and live preflight checks still apply. A
legacy pending attempt without mapped targets constrains the same capability
and destructive peers, not unrelated work or recovery intents. Pauses remain
intact. A failed current step returns `investigate-failure` until new approval
after terminal readback. A fully verified plan returns `plan-complete` only
when no pending attempt or newly approved repeat remains.
`executionAuthorized` is always false: summary is recovery guidance, not the
existing live preflight/check/dispatch authorization protocol.

Expand only the necessary facts/plan step from the original state after this
triage. Revalidate volatile dependencies before a later write; do not rebuild
the entire catalog merely because the model context was lost. No summary can
prove a missing receipt means a write was never sent.

## Product Context

Select a verified product connection using
[product-context.md](product-context.md) before starting managed operations.
`init` pins the active immutable revision as `executionContext` and records
verified `product` and `environmentUrl` fields. Retain the session path as
`HYPERBDR_WORKFLOW_SESSION` on all wrapper calls; those calls resolve the
original scene/address even after the active default changes.
`bind-context` accepts a verified `contextFile` for an unbound session with
no pending submissions. To bind a legacy session that has a plan or receipts,
the verified endpoint and original CLI binding must match all terminal
attempts. A legacy session without a recorded product may bind only to
HyperBDR (`dr`). Binding keeps the original plan, lock and receipts, retains
legacy duplicate detection, and invalidates old capabilities and approvals.
Recheck capabilities and propose, show, and approve a new plan before a write.
A bound session cannot change product or endpoint; another context needs a
separate session. Attempts retain the original execution context and receipts.
Legacy receipts retain their original hashes and readback evidence; do not
bind or change the product while an outcome is pending.

For new conversations `nextQuestions` asks `product` before other operational
facts if it is missing. Product changes invalidate capability evidence and
consent even when a caller omitted product from step `uses`.
HyperMotion does not receive the DR storage recommendation or DR-only lifecycle
capability evidence. Follow its staged guide and verify actual support.

## State and Input

Every mutation supplies `expectedSequence` from the latest state. Stale events,
held locks, symlinks, corrupt state and unknown event schemas fail closed.
Writes use a private temporary file and atomic replacement. The
`${state}.lock` file is only a short cross-process write lock around the atomic
store operation, not an operation-state ownership lock. Do not remove a held
lock or replace corrupt state to bypass a pending task. `sequence` rejects
stale writers, while pending attempts, receipts, effect digests and approval
fingerprints continue to prevent duplicate submission. Native Windows uses the
existing protected-DACL helper; POSIX session files are 0600.

Store only nonsecret sanitized facts. Pattern checks are a backstop, not a
vault or proof of secret absence. Do not store raw CLI previews, API bodies,
installation commands, activation codes, AK/SK, tokens or signed URLs. Keep
private input files separate. Error messages deliberately omit input values.

Each field has `value`, `origin` (`user`, `discovery`, `recommendation`), `status`
(`provided`, `verified`, `conflict`) and a sanitized `evidenceRef` when verified.
Use the actual read/validation receipt, not a fabricated evidence label.
Unverified supplied values are accepted together, but never treated as checked
resource IDs. Changed values become conflicts until explicitly resolved with
`replace: true`; a correction is not automatically an execution approval.

Example event, not proof that the region was actually discovered:

```json
{
  "type": "field",
  "expectedSequence": 0,
  "name": "regionId",
  "value": "region-1",
  "origin": "user",
  "status": "provided"
}
```

`interaction` sets `purpose` (`beginner`, `operations`, `presales`), `collection`
(`progressive`, `grouped`, `batch`) and independent `detail`
(`brief`, `reasoned`, `technical`). Default purpose is `beginner`, including
legacy sessions without that field; no migration is needed. Use `presales` only
for a comparison, sizing or proposal request. `source: explicit` beats inferred
cues. A later explicit choice can always switch either setting. Changing style
does not clear fields, progress or valid approval. This is workflow state, not
cross-session user profiling. In beginner and operational mode
`nextQuestions` prioritizes recorded conflicts, then connection/source/target
facts; missing cost/RTO preferences do not block normal onboarding. In presales mode it returns only
decision clarifications, not service URLs or discovered resource IDs.
`outstanding` remains the onboarding inventory, not a mandatory presales
questionnaire or operation-specific prerequisite list.
`nextQuestions` is a starter field queue;
provider-specific missing fields must also come from installed help/discovery,
not from pretending this queue is a complete provider schema.

## Capability Evidence

`bind` records the approved CLI binary SHA256 as `cliDigest` and the unchanged
workflow lock reference as `lockRef`. This does not approve installation or
clear a known CLI security gap.

For new-host configuration, first use the read-only `target-plan` entry described
in [target-reuse.md](target-reuse.md). It normalizes reuse/missing/unknown choices
before proposal construction and never modifies the session or grants consent.

`workflow-catalog.js` contains routing candidates, not a preverified installed
capability list. `capability` records `id`, `status` (`unknown`, `supported`,
`unsupported`, `manual`), `evidenceRef` and, for supported operations, the
SHA256 `evidenceDigest` of the actual sanitized help/helper review.

For CLI support inspect the pinned binary's relevant provider/account-specific
help and JSON discovery. For helper support inspect the existing helper and
its platform prerequisites; do not call it a CLI command. Manual purchase does
not become automation; unverified scheduling cannot be marked supported.
Unlisted functions remain to be inspected, not declared nonexistent. Keep
their existing documented workflow available; this catalog is not a reason
to remove a capability or invent a new API/cron workaround.
For an already existing implementation absent from the seed catalog, record
`capability-definition` with `id`, `channel`, `route`, a separate `consent` group,
and the actual implementation review's `evidenceRef`/`evidenceDigest`. Then
record its scoped capability evidence separately; definition alone is not
support or authorization. Extensions cannot replace built-in routes or receive
configuration-batch consent. This registers inspected existing functionality,
not permission to implement an API/cron/remote-control workaround.

Support is scoped to the CLI lock, service, provider, storage mode and account.
Changing that context invalidates capability evidence and dependent consent.
Read-only help is not proof of permissions, quotas or successful cloud changes.

## Conditional Best Practice

`show` returns a `recommendation`:

- `needs-choice`: neither a useful priority nor explicit storage choice exists.
- `candidate`: a provisional Object/Block direction with unresolved evidence.
- `blocked`: a verified prerequisite is false or a required capability unavailable.
- `validated`: recorded recipe conditions/evidence are satisfied, not a claim
  that a complete provider configuration or recovery test has passed.

Explicit storage choices are preserved, but do not override hard constraints;
conflicts require clarification rather than silent substitution.
Cost provisionally favors Object and recovery-time favors Block among feasible
options. A verified `allowedStorageModes` array (`object`, `block`, both or none)
can exclude paths before preference ranking. A single allowed mode can determine
the candidate without another preference question; none blocks selection.
These hard constraints must come from the customer or verified discovery,
not a recommendation promoted into a restriction.
A setup deadline is not a recovery-time priority. Both recipes require verified
source/storage/network/quota/compatibility readiness, list cost categories and
limitations, and prefer verified reusable account/storage resources.

Record relevant customer constraints through ordinary fields: `recoveryObjectives`,
`budget`, `residency`, `networkConstraints` and `workloadProfile`, retaining
origin/status/evidence. Use only constraints that matter to this decision; these
are not a mandatory questionnaire. `provided` values need validation, not another
question asking for the same answer. Conflicting decision fields yield
`needs-choice` before a final recommendation.

Recommendations expose `clarifications` with the field/question/decision impact,
`needsValidation`, separate `discoveryNeeded`, `basis`, applicability, trade-offs,
conditional alternatives and scoped `nextSteps`. `show.nextQuestions` puts
decision conflicts first and respects the chosen question pace.
Its technical onboarding questions are not a compulsory advisory questionnaire;
in advice-only mode resolve relevant business gaps without requiring discovery.
This catalog does not interpret arbitrary budget/RTO/residency text or certify
business fit: assess those constraints using relevant current workload evidence
as described in `presales-solution-plan.md`. Declared RTO/RPO is not a measurement.
Even `validated` means recorded recipe conditions only.
`executionAuthorized` is always false for advice; only exact-plan authorization
can permit writes. Changing a decision field invalidates configuration consent
and affected dependent steps even if a caller omitted it from `uses`.

Use `guidance` to record `recipe`, `title`, actual official `url`, `retrievedAt`,
`applicability` and `limitations`. Retrieve maintained provider/version guidance
for the actual request. Bundled documentation entry points are not current
environment evidence; if retrieval fails retain `candidate` and explain why.
Do not fabricate prices, guaranteed RTO/RPO, savings or a claim of best practice.
See [`presales-solution-plan.md`](presales-solution-plan.md).

## Exact Changes and Differential Consent

`propose` requires a bound CLI and verified evidence for all named capabilities
and used fields. It records `steps` and `stopAfter`. Each step contains:

```json
{
  "id": "boot-config",
  "capability": "boot.apply",
  "action": "update",
  "targets": ["exact-host-id"],
  "parameters": {"networkId": "exact-network-id"},
  "uses": ["environmentUrl", "hostIds", "networkId"],
  "dependsOn": [],
  "cost": "No recovery instance is started by this step",
  "risks": ["Changes persisted recovery settings"]
}
```

This is a minimal state-format example, not a complete executable provider
request. Include all relevant resolved nonsecret fields, every exact target and
every material cost/risk. Do not conceal required defaults or changes. `uses`
must include all field dependencies, not just the example's three keys.

Show the exact changes, reused resources, exclusions, cost/risk and stopping
point concisely. Keep revision IDs, `planDigest` and bookkeeping internal unless
requested. Do not require a fixed confirmation phrase or repeat unchanged
approval. Record a `review` with that digest only after showing the plan.
A subsequent affirmative user response
allows `approve` with the same digest, exact `stepIds` and sanitized `consentRef`
identifying that user response. Never infer approval from filled files, silence,
an inferred preference or a script's success. The helper records the host's
attestation of consent; it cannot authenticate a chat response by itself.
A numbered choice that resolves ambiguous intent selects the action only; it
is not plan approval or consent to write. Convert it into exact sanitized scope
and use the normal review and approval path.

Configuration steps can share one plan approval. By default operational,
destructive and helper steps require individual consent. If the user explicitly
authorizes a complete bounded chain after all per-step effects, costs and
destructive impacts were disclosed, `approve` may use
`"scope":"bounded-workflow"` with the exact `stepIds`. Do not infer this scope
from monitoring consent. Deletion still needs a subsequent affirmative response
after the inventory/impact disclosure; it can cover the disclosed chain rather
than prompt again at each unchanged step. `force: true` needs a distinct `forceConsentRef`.
`insecure: true` needs a distinct `tlsConsentRef` and verified `nonproduction`.
These references must correspond to real separate risk/consent exchanges.

New proposals report added/changed/removed/unchanged step IDs. Changed field
values, capabilities, parameters, costs, risks or parent dependencies invalidate
only affected step approvals and downstream approvals. Show the actual diff,
not only IDs; obtain consent again for affected changes. Unchanged approved
steps keep consent. Switching style alone never changes plan fingerprints.

New resources use approved specifications, not invented IDs. A dependent
parameter may be `{"fromStep":"account","output":"resourceId"}` if `account`
is a declared dependency. Only its recorded, verified original receipt may
resolve that output. This does not permit a different account or extra fields.
Keep returned account/storage IDs in the original receipt during dependent
execution; do not replace workflow context with those outputs. Context-field
updates, including first-time account selection, are refused while a submission
is pending so they cannot strand readback under a different context.
Reinspect account-specific help/preview after creation; any additional required
field or material change requires a revised preview and affected consent.

## Submit Once and Recover Read-Only

Pending workflow state does not serialize `host.sync`, `host.drill`,
`host.takeover` and `host.stop-sync`: these four may remain pending together and
may be reserved independently with their own exact scope, approvals and
original receipts. Stop Sync does not require a pending Sync and does not
conflict with pending Drill or takeover. The same step and effect still cannot
be re-reserved while pending. For every other pending capability, overlapping
target scope blocks another proposal or reservation; an unmappable legacy
pending attempt constrains the same capability and destructive peers, not the
whole session. Context fields, product, CLI
binding and context binding remain frozen while any attempt is pending so
readback cannot move to a different execution context.

This local target-scope check is separate from the CLI's live platform-state
preflight. `host clean` and `host deregister` check every exact target through
`getHostDetail` immediately before submission and refuse the entire batch while
any host is syncing, booting, cleaning or unverifiable; `--force` does not bypass
it. Different targets may proceed, and an externally started or legacy platform
task can still block submission even when local workflow state has no pending
attempt. Treat the preflight and the write as one attempted submission, not as
an atomic cross-process lock.

Before each external write, normalize its real sanitized preview to
`{"targets":[...],"parameters":{...}}` using structured parsing. Do not compare
only handpicked safe fields while omitting material changes. `check` compares
the actual normalized preview with the approved specification and returns
readiness without executing anything. Do not hash/store a secret-bearing body.
First reread the actual CLI identity, configured endpoint and relevant
account/resource facts; record changed facts and stop for replanning. A stored
session cannot detect an external configuration change that the host never
observes or records.

For CLI writes, attach an `invocation` to each step before review/approval.
Generate it using `scripts/workflow-executor.js`: stdin is the exact final
CLI argument array, and stdout is the descriptor. This describes only; it
does not execute. Generate dynamic names once, retain the argument array
privately, and never regenerate it between preview, approval and submission.
The descriptor contains redacted `displayArgs`, an exact `argvDigest`, and
private input-file hashes plus nonsecret request fields. It is part of the
step fingerprint. Do not type or invent a digest manually.

Set `HYPERBDR_WORKFLOW_SESSION`, `HYPERBDR_WORKFLOW_STEP` and the original
`HYPERBDR_WORKFLOW_CLI_LOCK`, then invoke the existing wrapper with those exact
arguments. The wrapper checks the actual binary hash, lock, product/endpoint,
approved capability, exact arguments/input bytes, force and target scope.
Matching named parameter flags and batch boot snapshot/purpose fields must
also agree with the plan; explanatory metadata is not part of the dispatch
deduplication key. This is not full provider request-schema validation: review
the descriptor's complete arguments and nonsecret body, not only a short
parameter summary.
Existing-bucket registration and `--bucket-mode new` are different capabilities.
Supported creation previews and ordinary queries remain read-only; a delete
with an unsupported `--preview-request` is still a write.
Unknown command routes stop for policy support rather than assume read-only.

The wrapper performs atomic `reserve` immediately before starting the CLI.
Do not manually reserve then invoke the wrapper: an existing reservation
correctly blocks another dispatch. Private `--file`/`--ddty-file` inputs must
be absolute regular owner-only files, not stdin or raw `--body`. Their approved
bytes are copied into a private dispatch file so later edits do not change the
request. CLI arguments still use the installed CLI's transport; digesting or
redacting them does not make credential flags private at the OS process level.
Prefer existing supported file-based credential inputs.
Dependent arguments that cannot yet be concretely bound require a later
invocation/plan revision; this is not a new late-bound automation engine.

For existing helpers not invoked through the CLI wrapper, retain the explicit
`check`/`reserve` protocol before invoking the helper once. Helper execution
is not automatically intercepted by the CLI policy. Save returned
`taskId`/`resourceId` with `receipt`, then query the original IDs and record
`observe` (`submitted`, `verified`, `failed`, `unknown`) with real `evidenceRef`.
A normal zero-exit wrapper dispatch without backend rejection records
`submitted`; launch errors, signals, nonzero exits or backend rejection record
`unknown`. Both remain pending and require original readback, never automatic
replay. Terminal observations still require an original receipt. Buffered
stdout/stderr are redacted before display (16 MiB
per stream); use the original task for progress rather than claiming live
streaming. Output overflow or process start failure must not reset the attempt.

The license activation helper does call the wrapper. In a managed session,
describe `license activate --ddty-file <absolute-private-file> -o json`,
approve that invocation and set the session/step/lock before calling the helper
with the same file. Do not reserve outside the wrapper. Standalone helper use
retains stdin transport; neither mode puts the activation code in arguments.

Crash/timeout after reserve means uncertain submission, even if no receipt was
saved. It blocks re-reserving the same step and effect. Pending attempts whose
target scope cannot be mapped constrain their capability and destructive peers.
Do not reset the session, rename the step or remove an attempt to retry.
After verified or failed original readback, an ordinary effect can run again
only with fresh reviewed approval strictly later than that observation, under
the same or a new step ID. Old or unorderable approval cannot authorize it.
Previous receipts remain archived. Definite failures require investigation,
not blind retries. Source registration retains its lifecycle effect guard.
A single VMware VM registration can start a new cycle in the same workflow
after the precise host ID returned by the previous registration has been
deregistered and independently verified absent. Record the exact removed host
ID on the deregistration receipt; a task ID alone does not link the two cycles.
Use a new step ID, fresh eligibility discovery and approval after the removal
readback. The `source.register` preview for this case is
`{"targets":["<vm-id>"],"parameters":{"vmId":"<vm-id>"}}`. Keep the old
receipts. Unknown, failed or unrelated removals cannot reopen registration.
A genuinely changed effect may run under the same step ID after a revised
preview and new consent. Previous terminal receipts are archived, not erased;
old success is shown as a previous-revision result, not proof of the new state.

`revoke` prevents further submissions and preserves original task receipts.
It does not cancel work already accepted by HyperBDR; explain that distinction
and continue only authorized read-only investigation.

`pause` records `source` (`user`, `scheduler`, `failure`, `unknown`), `reason`
and `evidenceRef`, retaining approvals and receipts. It does not cancel backend
work. Approval alone cannot clear a pause. After explicit user resume, use
`resume` with the current plan `digest`, original `pauseSequence` (null only
for a legacy pause without metadata) and the new `consentRef`. Pause history is
retained. Revoked approvals are not restored by resume. A scheduler must not
clear an unknown/user pause or add restart/retry steps under monitoring consent.
An observation-only session without a write plan resumes with `digest: null`;
this does not grant write authority.

The wrapper enforces this lifecycle for its known CLI write routes. It is NOT
a host sandbox or cloud authorization service: direct native CLI calls,
arbitrary scripts and remote helpers remain outside this interception.
Never claim it can prevent a host tool from bypassing the wrapper. Existing
private-input/TLS/Agent/license/destructive gates still apply; the executor
cannot authenticate the user's chat consent or replace live evidence.
