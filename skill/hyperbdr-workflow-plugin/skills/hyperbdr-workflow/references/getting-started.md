# Adaptive Onboarding

Keep CLI operations inside installed `hyperbdrctl` support and preserve existing
documented plugin helper workflows with their own authorization gates.
Verify each stage before advancing; do not pause unchanged approved work.
Default to progressive questions, but retain all-at-once parameter collection
when the user prefers it. Follow the interaction-style rules in
[`conversation-protocol.md`](conversation-protocol.md); do not force a menu.
Use [`workflow-state.md`](workflow-state.md) to retain one shared session,
capability evidence, recipe conditions and exact approved changes. Collection
pace and explanation depth can change independently without restarting.

## Stage Order

```text
CLI -> environment -> source hosts -> target account/storage
     -> gateway or object-storage readiness -> boot-config
```

`host sync`, `host boot` and cleanup are later, explicit operations. Enter them
only when the user asks for that operation. Do not present policy management,
license purchase, browser navigation, production takeover or other work as part
of this onboarding flow unless the installed CLI exposes a corresponding
command and the user explicitly requests it.

## Start

In progressive mode, if the outcome is missing, ask:

```text
What do you want to achieve with HyperBDR?
```

If priority is needed to choose a path and is still unknown, ask it next.
Select source hosts later from inventory. Reuse any facts already supplied.
In all-at-once mode, provide one relevant checklist of missing inputs for the
requested goal/operation. Include current known values for review, mark
discoverable IDs as discovery results, and put secrets only in private files.
Do not delay accepting later-stage values that the user already knows.
For recovery-time
priority, provisionally evaluate Block Storage. For ongoing-cost priority,
provisionally evaluate Object Storage. Recheck this recommendation against the
provider, source disks, region, quota and current `hyperbdrctl` capabilities.

## CLI Stage

Before the first CLI command, follow
[`cli-installation.md`](cli-installation.md). The check is read-only; install
only the exact release the user approved. Obtain a workflow lock and retain it
for all later commands.

Read only:

```bash
hyperbdrctl --version
hyperbdrctl config get -o json
```

If the CLI is unavailable, stop at this stage. Do not begin login or resource
discovery with another executable without telling the user.

## Environment Stage

Confirm the actual configured HyperBDR service from `config get`. If no usable
environment is configured, ask for the service URL and prepare the private
environment input. Credentials stay in that file and never in chat.
The workflow wrappers also consume the installer's private connection preset.
Reuse its address/ApiKey/TLS preference without printing the secret file or
asking for a password. Report disabled certificate verification and retain
read-only verification: a saved preset alone is not a connected session.

After the user completes the private input, verify connectivity with a
read-only command supported by the installed CLI. Do not change TLS settings
or other configuration automatically.

## Source Stage

Read the current host inventory before asking for registration details:

```bash
hyperbdrctl host list -o json
```

Ask the user to select exact host IDs or names from the returned inventory.
Report OS, state, disks and existing registration. If the requested server is
not registered, explain the available registration/Agent helper path from
[`source-host.md`](source-host.md). Pause dependent configuration until it is
verified; obtain separate host/channel/impact consent before installation or
remote changes. Do not infer remote access or discard supplied source details.

## Target Stage

Read existing targets before asking for credentials or creation parameters:

```bash
hyperbdrctl cloud-account list -o json
hyperbdrctl oss list -o json
hyperbdrctl cloud-sync-gateway list -o json
```

Reuse an exact compatible account/storage resource when it satisfies the goal.
If cost is the priority, evaluate an Object Storage path first. If recovery
time is the priority, evaluate Block Storage first. An account being listed
does not prove that its storage, pool or gateway is ready.

Ask only for unresolved business choices: provider, region/residency, exact
source scope and whether to reuse or create a target. Resolve technical IDs
through the CLI's JSON output and provider-specific help.

## Configuration Stage

Use the installed CLI help and read-only discovery to build one complete preview:

```bash
hyperbdrctl cloud-account create --help
hyperbdrctl cloud-sync-gateway create --help
hyperbdrctl boot-config apply --help
hyperbdrctl boot-config get --id <host_id> -o json
```

Show the exact host, account/storage, gateway or object-storage path, region,
network, image/boot-loader, disk mapping and recovery settings that the CLI
supports. Do not invent fields that are absent from help or discovery.

Ask once:

```text
The CLI can apply this exact configuration:
<sanitized preview>
This changes only the listed HyperBDR configuration. It does not start Sync,
boot a recovery instance or delete anything. Do you authorize it?
```

After approval, apply once, wait on the original task when applicable, and reread
the exact resource. Do not repeat approval for unchanged listed configuration.
Changed IDs, region, storage mode, network, risk or cost require a new preview
and approval.

## Finish This Flow

Finish after configuration is verified:

```text
Configuration verified: <exact IDs and state>
Pending: <task or unresolved dependency, if any>
Not performed: Sync, boot/drill, cleanup and deletion
Next available CLI operation: <one explicit command category>
```

Never claim a recovery time, savings, policy schedule or successful recovery
unless the installed `hyperbdrctl` command and returned state prove it.
