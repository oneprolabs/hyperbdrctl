# Operational Goal Routing

Use this reference to turn a user's stated objective into the next supported
HyperBDR operation. The full architecture comparison and customer-facing
recommendation format is preserved in
[`presales-solution-plan.md`](presales-solution-plan.md); use it when the user
explicitly asks for a proposal, comparison, sizing or purchasing advice.
For a new user, read [`beginner-onboarding.md`](beginner-onboarding.md) first.

## Default Direction

Unless the user asks for presales advice, guide the user toward completing the
HyperBDR workflow with the installed `hyperbdrctl`:

```text
CLI/version -> service connection -> source inventory/registration
  -> cloud account and target resources
  -> recovery configuration and readback
  -> Sync and verification
  -> Drill and business validation
  -> failover/failback guidance when explicitly requested
  -> cleanup only after a separate destructive confirmation
```

Start with the user's requested outcome and resume the first unresolved stage.
This sequence is not a requirement to recreate dependencies for each new host.
Source-only addition stops after source readback. Adding protection must follow
[target-reuse.md](target-reuse.md), independently resolve reusable accounts and
storage, and include only verified missing dependencies in the bounded plan.
Do not restart a completed stage or ask for a full presales questionnaire.
Ask only for a value that blocks the next supported command, changes scope,
or changes risk/cost. Technical IDs should be discovered with read-only CLI
queries, not requested from a nontechnical user.

## Operation Routing

| User intent | Route |
| --- | --- |
| Connect, inspect or choose an environment | `cli-workflow.md`, login skill |
| Register or install a source | `source-host.md`, Agent lifecycle skill |
| Create or inspect cloud resources | `target-cloud.md` and provider template |
| Configure recovery boot settings | provider boot-config reference |
| Start protection or replication | `dr-lifecycle.md`, explicit `host sync` |
| Schedule replication or manage snapshot retention | `sync-snapshot-policy.md`, verified `policy` commands |
| Test recovery | `dr-lifecycle.md`, explicit `host boot`/Drill |
| Return service to the source | `dr-lifecycle.md`, explicit failback procedure if supported |
| Remove a test resource or source | exact-ID inventory, separate destructive approval |
| Compare options or prepare a customer proposal | `presales-solution-plan.md` |

## Guided Execution Contract

For each stage:

1. Read current state and supported `--help`/JSON discovery.
2. Reuse compatible existing resources and previously supplied facts.
3. Show the exact scope, dependencies, impact and stopping point.
4. Obtain the operation-specific approval required by the workflow.
5. Submit once, wait on the original task, and reread the exact result.
6. Resume from the verified checkpoint and state the next operation.

Configuration approval does not approve Sync, Drill, failover, failback,
cleanup, license purchase or production takeover. Each has its own request and
confirmation. A successful Sync does not prove application recovery; a
successful boot does not prove business service readiness. Ask the user to
validate the recovered workload and record the result before calling the
exercise successful.

When the user says "continue", resume the last verified operation checkpoint.
Do not interpret it as permission to submit an unapproved operation or repeat
an uncertain request. If a submission outcome is unknown, read the original
task/resource first and never create a replacement automatically.

## Minimal Clarification

For a missing parameter or blocking choice of one known action, ask one focused
question:

- Which exact source host or protected workload is in scope?
- Is the target an existing cloud resource or should the workflow prepare one?
- Is this configuration, Sync, Drill, takeover/failback or cleanup? When more
  than one supported operation is plausible, use
  [Ambiguous Intent](intent-and-scope.md#ambiguous-intent) instead of asking
  only this sentence.
- What business validation must pass after the recovered host starts?

A vague request can map to several operations even when no parameter is
missing. In that case infer three or four plausible concrete actions (at least
three when that many apply), number them, mark one recommendation and each
read-only/write effect, and invite a number or a precise instruction. A
selection clarifies intent; it does not authorize execution.

Do not force cost, residency, RTO/RPO or provider comparison questions unless
they affect the requested operation. If they do, ask the smallest clarifying
question and link the user to the presales plan for a full comparison.

## Bounded Configuration Plan

Before requesting configuration approval, resolve required parameters using
the selected provider's reference and current account-scoped catalogs.
Include every protected/excluded disk and full effective mapping. Do not pick
the first network, image or flavor without a justified match and user choices.
An account being available does not prove storage or gateway readiness.

```text
Goal: <requested outcome and exact source scope>
Configuration: <service, provider/account, region/zone, storage/gateway,
network/subnet/security, images, sizing, recovery options and all disks>
Steps: <ordered reuse/create/apply steps and dependencies>
Cost and risk: <recurring resources, transfer/recovery charges, source and
network impact; unknown costs explicit>
Stop after: <configuration readback verified; no Sync, Drill or deletion>
Do you authorize this exact configuration plan?
```

New resource IDs are pending outputs, not fabricated inputs. Bind approved
specifications to returned IDs only after original-task verification. Record
the plan revision, credential-free preview digest and exact approval; before
each write recheck dependencies, quota and preview. Use the shared state
check/reserve/receipt/readback contract. Preserve unchanged approval; material
changes require a revised diff and approval for affected steps only.
