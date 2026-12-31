---
name: hyperbdr-dr-operations
description: "Run or inspect HyperBDR synchronization, snapshots, recovery drills, validation cleanup and explicitly assessed production takeover/failover; keep takeover separate from Drill and verify HyperMotion migration support rather than using DR commands."
---

# DR Operations

At stage boundaries follow [stage guidance refresh](../hyperbdr-workflow/references/conversation-protocol.md#stage-guidance-refresh)
for operations guidance; pending tasks retain their original execution context.

Use the [recommendation-first default](../hyperbdr-workflow/references/conversation-protocol.md#recommendation-first-default).
Give a concise scope/impact approval, then verified progress and one next step;
keep full evidence internal without hiding material risk or target identity.

Read [intent and scope](../hyperbdr-workflow/references/intent-and-scope.md),
[product context](../hyperbdr-workflow/references/product-context.md) and the
relevant section of [DR lifecycle](../hyperbdr-workflow/references/dr-lifecycle.md).
Reuse the pinned CLI, original session and bound context. For HyperMotion read
[migration guidance](../hyperbdr-workflow/references/hypermotion-onboarding.md)
instead of translating migration into DR boot/cleanup commands.

For status or snapshot queries use supported read-only commands; do not request
write approval or rerun onboarding. For execution, inspect installed help,
discover exact host IDs and current configuration/dependencies, and use the
[shared state protocol](../hyperbdr-workflow/references/workflow-state.md).
Never infer target IDs, disks, snapshots or a production takeover from "recover".

For scheduled Sync, bandwidth windows, snapshot quota/retention or policy
bindings, use [policy management](../hyperbdr-workflow/references/sync-snapshot-policy.md).
Do not turn a scheduling request into an immediate Sync or a snapshot query
into a retention-policy write.

Pending workflow state does not serialize Sync, Drill, production takeover and
Stop Sync: these four may remain pending together with independent approvals,
exact target scope and original receipts. Stop Sync does not require a pending
Sync and does not conflict with pending Drill or takeover. For every other
pending operation, overlapping target scope blocks another proposal or
reservation; an unmappable legacy pending attempt constrains its capability
and destructive peers, not unrelated work. Same-step/effect duplicate guards and execution-context freeze still
apply. Never replay any pending operation.
Normal dispatch records `submitted`, abnormal dispatch `unknown`; neither is
completion. Ordinary terminal effects require fresh reviewed approval after
original readback for another operation, never reuse of the old approval.

Drill and production takeover are recovery intents, not host-state locks.
Current host `status` or `boot_status`, pending Sync/Stop Sync/cleanup/
deregistration/configuration work, or unrelated local state does not block
them. The recovery gate is the exact host plus a completed, available and
intact snapshot; a pending Sync is not snapshot evidence. Keep normal approval,
frozen context, duplicate guards, original receipts/readback, target conflict
protection for other writes and live destructive preflights.

Use full Sync for initial protection. For later synchronization, use explicit
`host sync --mode incremental` when an incremental update matches the approved
objective; never infer the mode or silently change a requested full rebuild.
Drill uses `--boot-instance-purpose drill`; verified HyperBDR production
takeover uses `--boot-instance-purpose "take over"`. Never omit the purpose or
infer takeover from "recover".

Before Sync, Drill or production takeover, verify the complete relevant license
inventory and actual bindings as described in DR lifecycle. License discovery
is not an Agent installation gate. Do not veto solely on a host diagnostic
flag, silently reduce a requested batch, buy licenses or clean another host to
free capacity.

Present exact scope, effects, network/cost impact and stopping point. Preserve
existing approval only for unchanged approved work. Sync does not authorize
Drill; Drill does not authorize production takeover, traffic changes or
cleanup; takeover does not authorize cleanup or return. Clean, source
deregistration and Agent uninstall are distinct destructive stages with their
own impact review and subsequent affirmative confirmation.
An explicitly approved bounded chain may cover disclosed Sync, Drill and
validation cleanup without another unchanged-step prompt; record it using the
shared state's `bounded-workflow` scope. A scheduler still needs concrete
approved invocations and original receipts. Do not promise late-bound automatic
steps that this executor cannot resolve, or add restart/retry effects.

Submit once, retain original task/host IDs, acknowledge acceptance, and follow
[long-running tasks](../hyperbdr-workflow/references/long-running-tasks.md).
Sync, boot and Stop Sync commands submit without waiting; use the separate
read-only wait after acceptance when completion needs monitoring. Stop Sync
waiting observes the original host and does not require a pending Sync.
Timeouts resume reads/waits, not submissions. Report per-host verified results
and pending/failure reasons. Backend boot completion is not application/data
acceptance; leave business validation explicitly unverified until checked.
Keep created, reused, modified and deleted resources separate in the checkpoint.
Platform clean status is not a cloud-side zero-residual audit; verify owned
instances, volumes and public IPs with supported inventory or mark that audit
unverified. Never remove a reused bucket/VPC or deregister the source as
implicit validation cleanup.

Failover and failback require verified installed support and a plan identifying
data authority, replication direction, shutdown window and traffic changes.
For a verified HyperBDR production takeover, first verify the fresh
license/binding, exact snapshot, target-disk overwrite risk, data authority and
traffic plan, then use `host boot` with
`--boot-instance-purpose "take over"` only within an independently approved
plan and monitor the original boot task. That boot intent does not itself prove
DNS, load-balancer, production traffic or business-service cutover. Do not
advertise any other automated failover/failback command based only on this
skill or console capability. If unsupported, state the manual handoff without
inventing an API. Never translate DR Sync, Drill, takeover or cleanup into a
HyperMotion migration cutover.
