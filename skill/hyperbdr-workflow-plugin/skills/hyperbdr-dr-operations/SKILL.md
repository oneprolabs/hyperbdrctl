---
name: hyperbdr-dr-operations
description: "Run or inspect HyperBDR synchronization, snapshots, recovery drills and validation cleanup; assess supported failover/failback. Keep production takeover separate from Drill and verify HyperMotion migration support rather than using DR commands."
---

# DR Operations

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

Before Sync/Drill, verify the complete relevant license inventory and actual
bindings as described in DR lifecycle. License discovery is not an Agent
installation gate. Do not veto solely on a host diagnostic flag, silently
reduce a requested batch, buy licenses or clean another host to free capacity.

Present exact scope, effects, network/cost impact and stopping point. Preserve
existing approval only for unchanged approved work. Sync does not authorize
Drill; Drill does not authorize production traffic changes or cleanup. Clean,
source deregistration and Agent uninstall are distinct destructive stages with
their own impact review and subsequent affirmative confirmation.
An explicitly approved bounded chain may cover disclosed Sync, Drill and
validation cleanup without another unchanged-step prompt; record it using the
shared state's `bounded-workflow` scope. A scheduler still needs concrete
approved invocations and original receipts. Do not promise late-bound automatic
steps that this executor cannot resolve, or add restart/retry effects.

Submit once, retain original task/host IDs, acknowledge acceptance, and follow
[long-running tasks](../hyperbdr-workflow/references/long-running-tasks.md).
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
Do not advertise an automated command based only on this skill or console
capability. If unsupported, state the manual handoff without inventing an API.
