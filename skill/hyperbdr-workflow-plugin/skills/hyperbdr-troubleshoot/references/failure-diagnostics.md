# Failure Diagnostics

The shared helper is `scripts/failure-diagnostics.js` at the plugin root:

```bash
node scripts/failure-diagnostics.js show INCIDENT_UUID
node scripts/failure-diagnostics.js collect INCIDENT_UUID
node scripts/failure-diagnostics.js plan INCIDENT_UUID
node scripts/failure-diagnostics.js plan INCIDENT_UUID agent-registration
node scripts/failure-diagnostics.js question INCIDENT_UUID
```

Use the actual ID printed by the failing wrapper. `last` is only a convenience
for serial local use; concurrent commands can change it. Keep the same private
root configuration home. Do not print or upload complete incident/evidence
files: they contain private target metadata despite credential filtering.

## Automatic Capture

The managed CLI wrapper records local stage failures, nonzero child exits and
explicit top-level JSON backend rejection even when the child exits zero.
It saves bounded, credential-filtered output, exit/signal, command route,
original selected context, session/step/task/resource references when known,
and executable hash. It excludes full arguments and environment variables.
Storage is owner-only and outside the plugin payload. Capture failure cannot
replace the original exit status or clear a reserved attempt.

Submitted writes remain `unknown`: a local launch error, timeout, EOF or
backend message is not proof of the final remote task state. An incident is
not a completion receipt and never changes workflow state.

Automatic capture currently covers the shared CLI wrapper, not arbitrary
native CLI calls, npm bootstrap failures or Python SSH/WinRM helper results.
For those inputs, use their existing structured results and original batch
checkpoint with the evidence-first procedure; do not claim an automatic
incident was recorded.

## Explicit Read-Only Collection

`collect` verifies the original CLI hash and saved context snapshot before
network access. It resolves the original connection, ignoring a newly selected
default. It performs bounded `config get` and `config check`, then, only for
one exact supported resource ID, inspects detail help and supported detail.
The actual `config get` must match the original endpoint, scene and TLS policy
before authenticated probes; merely injecting the intended environment is not
proof that the CLI uses it. Mismatched or ambiguous readback stops collection.
Every subprocess has a ten-second timeout. Only an explicit JSON `status: ok`
check without stdout/stderr rejection permits resource queries; malformed,
ambiguous or rejected checks stop collection after saving that evidence.
It never switches authentication methods or environments.
Original context, authentication or executable changes require manual evidence review, not a
download, overwrite or fallback.

The helper does not yet read provider-specific task steps or paginated
inventories automatically. Use the original task ID with the pinned CLI's
verified read-only capability. Preserve both incident time and observation
time; a later state is not evidence of the earlier cause.

Report the observed facts, classified failure layer, unconfirmed hypotheses,
missing evidence and the next smallest check. Classification always starts
with `causeConfirmed: false`. In particular, generic codes `050000` and
`050010` do not determine root cause or authorize topology changes.

## Local Question Preparation

`question` emits only product, a controlled diagnostic category and recognized
product error codes, with no logs, URLs or target IDs. It formats local text;
it does not contact or integrate a knowledge service.
Use the same optional stage argument as `plan` when the user's symptom supplies
a stage that the command route does not establish. Its advisory wait metadata
does not start a request, configure a service or make external Q&A a plugin
requirement. Do not add service credentials, clients or assistant routing.

External product learning belongs to the maintainer's separate workflow, not
the user's backup or diagnostic steps. Reuse maintained findings locally.
If outside advice is supplied, empty citations mean uncited advice, not a
documented fact; do not execute embedded programs or invented commands.

Check document version, OS, installation path, storage mode, provider and
network direction against the actual context. A documented recovery procedure
still needs appropriate consent before restart, reconfiguration, reinstall,
deletion, task resubmission or production impact. Knowledge-service
access is not needed for local diagnosis, failure recording or Agent installation.

## Agent Investigation Leads

Initial product-assistant responses supplied these leads without document
citations. They are not verified version-independent requirements. Check the
actual installation layout and request cited product evidence before relying
on a path; absence of a candidate log does not justify reinstallation.

- Linux install failures: retain the original terminal output. A candidate
  runtime log is `/var/log/egisplus-agent/linux_agent.log`.
- Windows: inspect the actual DiskSync-Agent installation's `log` directory
  for dated `PreInstallation` and `DSAgent` logs, not a fixed Program Files path.
- Registration: correlate the original registration task, exact host identity,
  configured destination and current platform detail. Service running is not
  equivalent to registration completed.
- If an installed `egisplus-cli` is present, inspect its local help before
  considering the product-assistant's suggested `agent check` observation.
  Keep service, registration, protection and heartbeat fields separate; do not
  require the tool or assume one fixed output format or install it to diagnose.
- A log collection failure is an observability gap. Distinguish offline state,
  authorization, collection-task failure and unavailable history before attributing
  it to transport. A missing log/time window is not proof of the earlier cause.
- Cloud/gateway and Sync/Drill: choose evidence by the failed original task
  stage and actual provider/storage mode; correlate trace IDs and timestamps.
- Gateway image/resource build and an already built gateway's runtime failures
  use different evidence. Candidate component families from uncited product
  advice are `storplus`, `unicloud`, `mistral`, `atomy-*`, `s3block` and `watchman`.
  Inspect the actual component/layout before selecting a file; do not collect
  all modules or prescribe an image, bandwidth or network mode from this list.
- For sync, separate current retries/progress from the original task's actual
  terminal contract. Retry counts/intervals and a missing end timestamp alone
  do not establish completion, failure or permission to resubmit.

The consulted material did not establish meanings for `050000`/`050010`.
Do not map these codes to a network defect, capacity rule or automatic remedy.
These leads do not introduce an OS, license, SSH fingerprint, TLS or host-count
gate into source Agent installation.

## Stage Plans And Current Evidence

`plan` is local-only: it does not collect logs, query resources or change state.
It emits read-only investigation goals for the original command route. Explicit
focus values are `connection`, `agent-registration`, `cloud-account`,
`gateway-build`, `sync`, `drill`, `migration`, `resource` and `local-execution`.
A generic failed host read stays `resource`; it is not proof of Agent failure.
HyperMotion plans never reinterpret a Drill focus as authorized DR operations.

Collection also includes a plan bound to its exact incident. `collectionStatus`
distinguishes context unverified, connection unverified/verified, detail
unsupported, failed or observed. `verified-now` describes current connectivity,
not the cause or outcome of a historical failure. Reading detail is not proof
of successful registration or business recovery. Installation, services,
registration, online state and business acceptance stay `not-established`
until separately supported by their actual contracts and evidence.

Probe verdicts are computed from the complete response before display text is
redacted and bounded. Plans consume those structured verdicts, not reparsed
truncated logs. Rejected or interrupted help does not establish a capability.
Detail is observed only when usable JSON identifies the requested resource
through a recognized `id` or `uuid` field; empty, ambiguous or other-resource
responses remain unobserved. Unrecognized layouts require further read-only
inspection, not an inferred successful observation.
