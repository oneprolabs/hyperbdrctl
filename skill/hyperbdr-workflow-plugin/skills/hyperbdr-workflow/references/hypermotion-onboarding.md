# HyperMotion Migration Guidance

Use after selecting `hypermotion` / `migration` through
[product-context.md](product-context.md). Ask only the next missing fact,
in the user's language. Do not run protection onboarding or DR license gates.

## Discover Before Planning

1. Confirm which machines should move and the intended destination. Reuse an
   existing verified migration connection; otherwise use the shared login
   context entry and read-only verification.
2. Inspect source inventory through the pinned wrapper's `host list -o json`.
   Missing Agents use the existing authorized unified Python/CSV installer
   bound to this context, not a separate migration installer.
3. Inspect target accounts and resources using installed help and supported
   read-only JSON commands. Reuse compatible resources; a listed account is
   not proof of network, image, storage or quota readiness.
4. Inspect help and actual returned fields for the requested migration
   configuration and synchronization. Scope capability evidence to this
   product, endpoint, CLI and target. Do not borrow DR capability receipts.
5. Preview exact changes, affected machines, costs and stopping point.
   Obtain the existing operation-specific authorization before writes.
   Wait on original IDs and verify results in the original context.

## Validation And Cutover

Ask about validation scope, allowed interruption and cutover window only when
needed. Explain that copied data or a running machine is not verified business
service. Record application/data validation separately.

There is currently no product-verified migration-cutover adapter in the seed
catalog. Do not map DR Sync, `host boot` (`drill` or `"take over"`), DR Drill,
failover, failback or cleanup to cutover based on naming or an API prefix. The
managed wrapper refuses `host boot` (both `host.drill` and `host.takeover`) and
`host clean` writes under migration until an explicit migration implementation
is added and tested. State this limitation at that stage. Supported discovery,
Agent operations and independently verified migration configuration/sync are
still available; never advertise complete migration acceptance.

If license inventory is available, report migration entitlement only from
verified product-specific fields. Unknown entitlement remains unknown and is
not inferred from DR capacity. Agent installation does not require this query.

## Resume

Retain `HYPERBDR_WORKFLOW_SESSION` or `HYPERBDR_WORKFLOW_CONTEXT` on each wrapper
call and `--batch-state` for a durable Agent batch. A product switch starts a
different session; the original task retains its scene, endpoint and receipts.
Resume only unsubmitted batch hosts; pending or failed attempts need original
host/task reconciliation, not an automatic retry or migration rollback.
