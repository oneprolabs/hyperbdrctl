# Long-Running Task Feedback

Use this contract during resource discovery, confirmed account/gateway/storage
creation, image preparation, Agent installation, Sync, Drill and cleanup.
Feedback describes observed work, not simulated activity. It does not authorize
another stage, write, cancellation, retry or cleanup.

## Conversation Cadence

- Before a potentially slow call, name the actual check and its scope.
  While submission has no response, say "Submitting; acceptance is not yet
  verified", not "Created" or "Accepted".
- As soon as submission returns, acknowledge it with the resource/task ID,
  completed stage, current verified state and next read-only check. An ID
  receipt is not a terminal result.
- Report meaningful state/count changes and terminal results immediately.
  Otherwise give one short heartbeat about every 30 seconds. Do not expose
  every poll or repeat an unchanging paragraph every few seconds.
- Each heartbeat contains elapsed time, the last verified state/check time,
  what is still unverified, and the next check or an in-flight read. Prefer
  one or two conversational sentences, not raw JSON, command transcripts,
  approval narration or tool implementation details.
- Poll using bounded commands and short tool-yield windows so the host can
  send commentary during execution. Tool output is not a substitute for a
  user-facing progress message. Relay helper events through commentary;
  do not keep them hidden until a blocking wait exits.
- If a state stays unchanged for two minutes, say so once and explain the
  evidence limit: unchanged status alone does not prove a stuck or healthy
  task. Subsequent heartbeats still show freshness and elapsed time.
- Never invent percentages, completed subtasks, throughput, "almost done",
  a countdown or an ETA. Show such metrics only when the backend explicitly
  reports them with known units. Counts without a known total are not a percent.

## Separate Account Readiness From Background Completion

`cloud-account wait` can report success at `status=available` while the account's
`task_status` is still `running`. Read exact-ID detail, not only the wait exit
code. Track the original `task_uuid` independently; never follow a replacement
task silently. A reported failed/stopped task is not successful just because
the account is available. If task ID/status is missing, its result is unverified.

For an existing submitted account, from the plugin root:

```bash
node scripts/wait-cloud-account.js --id <original_account_id> \
  --task-id <original_task_id> --started-at <submission_ISO_time> \
  --timeout-seconds 180 --interval-seconds 15
```

The same Node command works on Windows. Pass the original
`HYPERBDR_WORKFLOW_CLI_LOCK` and unchanged isolated service configuration;
do not initialize a new workflow to resume. A verified absolute
`HYPERBDR_WORKFLOW_CLI` override is also supported. Omit `--task-id` only
when the submission did not return one: the helper pins the first reported task
and will not declare background completion without a task ID and terminal state.

The helper only calls `cloud-account detail`. It outputs immediate changes and
30-second heartbeats to stderr, with one allowlisted JSON result on stdout.
It never exposes raw credential-bearing responses or child stderr. Exit codes:
`0` means account ready and reported task complete, `1` means failed/stopped
or a setup error, `2` means still pending/unverified. After success, reread
exact-ID detail and the account list (including pagination) before declaring
the stage verified. Account/task success is not bucket/storage-pool readiness,
image usability or a tested Sync data path.

Keep account status, task status and image/storage counts separate in the
checkpoint. Do not interpret `image_uploaded_count=0` as an error or invent a
required total. Without a reported substep, say "Background task is running;
the precise substep is not reported", not "Uploading" or "Building the host".

## Bounded Waiting and Recovery

Explain the local observation window before waiting (normally three minutes).
It is not an estimate for backend completion. At its end, state the latest
verified result, what remains pending, last check time and original IDs.
Ending local monitoring does not cancel the backend task. Do not claim that
monitoring continues after the local process exits.

Preserve the original submission time, exact environment/CLI lock and original
resource/task IDs. Resume with read-only queries; do not restart or resubmit.
Repeated read failures mean "Unable to refresh status"; retain the timestamped
last successful observation, not "Still running normally".

On "stop waiting", stop only local polling. Backend cancellation needs its own
supported operation and explicit impact/consent. Never convert timeout or
silence into failure, cancellation or permission for recreation/cleanup.

For other resource types, use their supported read-only detail/step commands
with the same feedback cadence and original-ID rules; do not pass host/gateway/
storage IDs to the account helper.

## Example Messages

These are examples, not claims to repeat without matching observations:

```text
The account request was accepted. I will check the original account and task
every 15 seconds for up to three minutes; this is a local observation window,
not a completion estimate.

Elapsed 45s. The account is available; its background task is still running.
The latest status check just succeeded; the next read is in 15 seconds.

Elapsed 2m 15s. The reported state has not changed for two minutes. The precise
background step is not reported, so I cannot tell whether it is stalled.
I am continuing read-only checks of the same task.

The local observation window ended. The account remains available, but the
background task was still running at the last check. I have saved both IDs;
the backend was not cancelled and no creation request was repeated.
```
