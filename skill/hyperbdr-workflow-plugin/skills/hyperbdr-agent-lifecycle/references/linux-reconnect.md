# Linux Reconnect Without Reinstalling

Use only for an existing Linux/systemd Agent after source deregistration.
For installation, uninstall or Windows use the shared
[source-host reference](../../hyperbdr-workflow/references/source-host.md).
No live host/credentials are bundled. The helper is not a new CLI capability.

From the plugin root run:

```bash
node scripts/linux-agent-reconnect.js inspect /absolute/private/reconnect.json
node scripts/linux-agent-reconnect.js start /absolute/private/reconnect.json /absolute/session.json agent-start
node scripts/linux-agent-reconnect.js verify /absolute/private/reconnect.json
```

The input file must be owned by the current user, nonsymlink and 0600. Create
it through the host's structured file editing tool. Its exact fields are:

```json
{
  "target": "ops@203.0.113.20",
  "ip": "203.0.113.20",
  "mac": "00:50:56:00:00:01",
  "interface": "ens160",
  "endpoint": "https://bdr.example.com:10443",
  "origins": ["https://bdr.example.com:10443", "https://bdr.example.com:30080"],
  "filesystems": {"/": "11111111-2222-3333-4444-555555555555"},
  "expectedDisks": [{"name": "/dev/sda", "size": "32768"}],
  "previousHostId": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  "enableAtBoot": true,
  "insecure": false
}
```

Use discovered origins, filesystem UUIDs and the previous verified disk manifest,
not these example values. Copy disk names and size strings from the same pinned
CLI's source manifest; do not reinterpret units or guess disks. Include all
previously verified source mounts. Both listed ports are examples, not
defaults to assume. Exact origin-set mismatch stops before service changes;
different hosts are rejected. Root uses `bash -s`; other accounts need `sudo -n`.
Strict known-host checking is mandatory. Default authentication uses SSH
key/agent; an explicitly authorized password fallback may add `passwordEnv`
containing only the name of an existing private environment variable. Do not
put its value in this file, argv, logs or checkpoint. The minimal child
environment forwards that password only to sshpass, not to the CLI.

Retain the approved `HYPERBDR_WORKFLOW_CLI`, config home, lock and approval
environment variables. `start` requires an explicit absolute reviewed binary
matching the session's bound SHA256; do not silently pick an installed binary.
The helper reads `config get` and requires matching endpoint, scene and TLS mode.
TLS bypass is never repaired implicitly and still needs the existing
nonproduction risk consent.

## Inspection And Approval

`inspect` reads all host pages and one SSH probe concurrently after endpoint
verification. Its route is one of:

- `wait-original-deregistration`: old host still exists; continue original
  read-only task tracking.
- `verify-existing-registration`: one exact-IP/MAC host already exists; no start.
- `ready-to-start`: old ID absent, no matching registration, both services
  inactive/disabled, registration/protection markers absent, identities and
  exact configured origin set match.
- `blocked`: partial services, stale markers or identity ambiguity. Diagnose
  rather than forcing/removing/reinstalling.

Save sanitized inspection output privately as evidence. Register inspected
helper support under `agent.service-start` with actual helper SHA256. Add or
revise the same workflow step; preserve completed/uncertain previous receipts.
Use `inspect.preview` verbatim as the step's `targets` and `parameters`.
Declare verified field dependencies, original deregistration step dependency,
cost/risk and service-specific consent. Show the complete preview to the user,
review and approve only after a real subsequent confirmation. No helper flag
can create user consent.

`start` performs another fresh preflight, checks the reviewed approved preview,
reserves the step BEFORE SSH, and enables at boot only if explicitly selected.
It starts exporter then Agent once. A successful return means services started,
not registration verified. A timeout/error is `unknown-readback-only` even if
it may have failed before writing: never auto-replay. Investigate and preserve
original evidence; a proven prewrite failure requires a corrected preview and
appropriate approval, not a reset/new step to bypass uncertain state.

## Independent Readback

Use bounded `verify` reads; it never starts services. It requires one new
exact-IP/MAC host, old ID absent, services active, endpoint and original source
filesystem UUIDs matching, registered marker present and protected marker absent.
It also requires `host_register_done`, active health, no active task, empty
boot-config and zero snapshots in both detail and independent snapshot list.
Do not use `is_sync` or `is_boot` capability flags as completed-operation evidence.

The helper compares the full current disk-name/size set against `expectedDisks`,
then returns current disk IDs and `diskMappingVerified: true`. Source filesystem
UUID checks and platform disk manifest checks are distinct; neither proves
recovery or data integrity. Save the sanitized readback and service receipt
privately. Only after successful readback, attach the original service target
receipt (source IP) and mark the
step verified with real evidence. Store the newly discovered host ID separately;
do not overwrite the original receipt's resource ID. Unknown discovery remains
pending; stop polling with a truthful status and no background-monitor claim.
