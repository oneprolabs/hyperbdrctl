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

Resolve product/scene first using
[product-context.md](product-context.md) and the plain-language
[beginner guide](beginner-onboarding.md). The product choice precedes
environment-specific operations, not advice-only conversation.

This order is the default for an operational HyperBDR request. For a proposal,
comparison or sizing discussion, use `presales-solution-plan.md` and do not
require login, installation or resource changes just to provide advice.

```text
CLI -> environment -> source hosts -> target account/storage
     -> gateway or object-storage readiness -> boot-config
     -> Sync -> Drill/business validation -> explicit failover/failback
```

`host sync` and `host boot` are the next operational stages when the user asks
to protect or test recovery. Failover/failback and cleanup remain separate,
explicit operations. Do not present policy management, license purchase,
browser navigation, production takeover or other work unless the installed CLI
exposes a corresponding command and the user explicitly requests it.

## Start

In progressive mode, if product and outcome are missing, ask:

```text
Do you need ongoing disaster recovery with HyperBDR, or migration with HyperMotion?
```

Reuse an explicit product or confirmed current context. With HyperMotion
selected, ask about the migration goal rather than protection after a failure.
The DR sequence below applies only to HyperBDR; validate the migration steps
from actual installed capabilities, not from DR command names.

If priority is needed to choose a path and is still unknown, ask it next.
Select source hosts later from inventory. Reuse any facts already supplied.
In all-at-once mode, provide one relevant checklist of missing inputs for the
requested goal/operation. Include current known values for review, mark
discoverable IDs as discovery results, and put secrets only in private files.
Do not delay accepting later-stage values that the user already knows.
For a user who asks which storage mode to choose, use the full
`presales-solution-plan.md` and return to this operational sequence after the
choice. Do not turn an inferred storage preference into an automatic resource
change.

## CLI Stage

Before the first CLI command, follow
[`cli-installation.md`](cli-installation.md). Prepare the official stable CLI
automatically when needed, respecting any explicit version/checksum pin.
Obtain a workflow lock and retain it for all later commands; this dependency
setup does not require a separate installation approval.

Read only:

```bash
hyperbdrctl --version
hyperbdrctl config get -o json
```

If the CLI is unavailable, stop at this stage. Do not begin login or resource
discovery with another executable without telling the user.

## Environment Stage

Confirm the actual selected service and scene from `config get`. If no usable
environment is configured, ask for the service URL and prepare the private
environment input. Credentials stay in that file and never in chat.
The workflow wrappers also consume the installer's private connection preset.
Reuse its address/ApiKey/TLS preference without printing the secret file or
asking for a password. Report disabled certificate verification and retain
read-only verification: a saved preset alone is not a connected session.

After the user completes the private input, verify connectivity with a
read-only command supported by the installed CLI. Do not change TLS settings
or other configuration automatically.
Product/environment switches follow `product-context.md`: verify a separate
context before use and keep existing jobs bound to their original connection.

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

Source-only addition stops after Source Stage readback; do not enter this stage
without a target/protection configuration goal. For another protected host, follow
[target-reuse.md](target-reuse.md) and run its deterministic proposal first.
Reuse the initial readiness summary and query only the relevant resource kind;
the commands below are discovery options, not a mandatory three-command fan-out.
Read complete scoped targets before asking for credentials or creation parameters:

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

## Continue Through Protection And Recovery

After configuration readback is verified, ask whether to start the next
requested operation rather than presenting the workflow as complete:

```text
Configuration verified: <exact IDs and state>
Next available operation: Sync, Drill/business validation, or another
explicitly requested lifecycle operation
Not performed: <operations not requested or approved>
```

For Sync and Drill, load `dr-lifecycle.md`, recheck exact host/resource/license
state, obtain the operation-specific confirmation, submit once, wait on the
original task and reread the exact result. A started host is not proof that the
application is usable; record business validation separately. Never claim a
recovery time, savings, policy schedule or successful recovery unless the
installed `hyperbdrctl` command and returned state prove it.
