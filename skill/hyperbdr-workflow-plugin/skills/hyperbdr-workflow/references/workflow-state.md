# Shared State, Capabilities and Change Approval

Use this reference for new guided workflows. It implements the same state for
progressive, grouped and batch input, without changing the existing CLI or
Agent helpers. From the plugin root:

```bash
node scripts/workflow-state.js init
node scripts/workflow-state.js show <absolute-session-path>
node scripts/workflow-state.js apply <absolute-session-path>
node scripts/workflow-state.js check <absolute-session-path>
```

`init` returns the actual private path under the isolated plugin config home.
Retain it alongside the separate CLI lock and release-approval paths. Do not
create a new session when switching input style or resuming an uncertain task.
`apply` reads one JSON event from stdin; `check` reads `stepId`, `digest` and
sanitized `preview` from stdin. Use structured host tooling, not secret-bearing
shell arguments. `show` does not invoke the CLI, authenticate or contact a cloud.

## State and Input

Every mutation supplies `expectedSequence` from the latest state. Stale events,
held locks, symlinks, corrupt state and unknown event schemas fail closed.
Writes use a private temporary file and atomic replacement. Do not remove a
held lock or replace corrupt state to bypass a pending task. Native Windows
uses the existing protected-DACL helper; POSIX session files are 0600.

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

`interaction` sets `collection` (`progressive`, `grouped`, `batch`) independently
of `detail` (`brief`, `reasoned`, `technical`). `source: explicit` beats inferred
cues. A later explicit choice can always switch either setting. Changing style
does not clear fields, progress or valid approval. This is workflow state, not
cross-session user profiling. `nextQuestions` is a starter business-field queue;
provider-specific missing fields must also come from installed help/discovery,
not from pretending this queue is a complete provider schema.

## Capability Evidence

`bind` records the approved CLI binary SHA256 as `cliDigest` and the unchanged
workflow lock reference as `lockRef`. This does not approve installation or
clear a known CLI security gap.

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

Explicit storage choice wins; cost favors Object and recovery-time favors Block.
A setup deadline is not a recovery-time priority. Both recipes require verified
source/storage/network/quota/compatibility readiness, list cost categories and
limitations, and prefer verified reusable account/storage resources.

Use `guidance` to record `recipe`, `title`, actual official `url`, `retrievedAt`,
`applicability` and `limitations`. Retrieve maintained provider/version guidance
for the actual request. Bundled documentation entry points are not current
environment evidence; if retrieval fails retain `candidate` and explain why.
Do not fabricate prices, guaranteed RTO/RPO, savings or a claim of best practice.
See [`goal-driven-planning.md`](goal-driven-planning.md).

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

Show the resulting revision, exact changes, reused resources, exclusions,
cost/risk, stopping point and `planDigest` to the user. Record a `review` with
that digest only after showing the plan. A subsequent affirmative user response
allows `approve` with the same digest, exact `stepIds` and sanitized `consentRef`
identifying that user response. Never infer approval from filled files, silence,
an inferred preference or a script's success. The helper records the host's
attestation of consent; it cannot authenticate a chat response by itself.

Configuration steps can share one plan approval. Operational/destructive/helper
steps retain individual consent; deletion needs follow-up confirmation after
the inventory/impact disclosure. `force: true` needs a distinct `forceConsentRef`.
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

Before each external write, normalize its real sanitized preview to
`{"targets":[...],"parameters":{...}}` using structured parsing. Do not compare
only handpicked safe fields while omitting material changes. `check` compares
the actual normalized preview with the approved specification and returns
readiness without executing anything. Do not hash/store a secret-bearing body.
First reread the actual CLI identity, configured endpoint and relevant
account/resource facts; record changed facts and stop for replanning. A stored
session cannot detect an external configuration change that the host never
observes or records.

Record `reserve` with `stepId`, the current step fingerprint as `digest`, and
that exact `preview` BEFORE invoking the existing wrapper/helper. It atomically
marks `submitting`; only then execute the approved write once. Save returned
`taskId`/`resourceId` with `receipt`, then query the original IDs and record
`observe` (`verified`, `failed`, `unknown`) with real `evidenceRef`.

Crash/timeout after reserve means uncertain submission, even if no receipt was
saved. `read-original-task-only` blocks resubmission and replanning until the
original result is resolved. Do not reset the session, rename the step or
remove an attempt to retry. An identical completed effect is also refused
under a new step ID. Definite failures require investigation, not blind retries.
A genuinely changed effect may run under the same step ID after a revised
preview and new consent. Previous terminal receipts are archived, not erased;
old success is shown as a previous-revision result, not proof of the new state.

`revoke` prevents further submissions and preserves original task receipts.
It does not cancel work already accepted by HyperBDR; explain that distinction
and continue only authorized read-only investigation.

The assistant must invoke this lifecycle before writes in the guided flow.
This helper is local bookkeeping/preflight, NOT a sandbox, global wrapper
interceptor or cloud authorization service. Direct CLI/helper invocation is not
technically intercepted. Existing private-input/TLS/Agent/license/destructive
gates still apply; the helper cannot replace independent evidence or live tests.
