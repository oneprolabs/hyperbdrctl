# Intent And Stage Scope

Choose the smallest entry matching the current request, not every skill merely
because it mentions HyperBDR. Reuse known product, endpoint, session and inputs.

| Request | Entry and boundary |
| --- | --- |
| Product explanation, prerequisites, sizing, comparison | Workflow advice; no login or resource writes |
| Enter/switch service, check active connection | Login; not source-machine SSH login |
| List hosts, accounts, storage, configuration | Workflow read-only discovery in the selected context |
| Add account, register bucket, configure recovery | Workflow; collect only that stage's actual dependencies |
| Install/remove/start/stop/check source Agent or CSV fleet | Agent lifecycle; SSH/WinRM credentials are not platform credentials |
| Sync, Drill, snapshots, cleanup, takeover/return | DR operations; verify installed support and separate impact/consent |
| Scheduled Sync, snapshot quota/retention, policy binding or bandwidth windows | [Sync and snapshot policies](sync-snapshot-policy.md); not an immediate host Sync |
| Failed, stuck, duplicate, not registered, timeout | Troubleshoot; inspect original task before any replay |
| Continue, retry, how far along | Resume the original bound session/task; not permission for a new stage |

## Ambiguous Intent

Use this protocol only when the requested action is genuinely unclear because
several supported operations fit the statement, or important wording could map
to different effects. Do not use it for a precise action, a verified checkpoint
resume, or one missing parameter of an already chosen operation.

1. Reuse the confirmed product and service context, known fields, pending
   original receipts and recorded capability evidence. Do not mutate anything
   or scan the full capability catalog just to form options.
2. Infer three or four plausible concrete actions in that context. When the
   statement can reasonably mean at least three supported actions, show at
   least three. Include an unverified workflow action only when it is labeled
   as requiring capability verification. Never pad the list with invented,
   irrelevant or high-impact actions. Include stop, cleanup, deregistration or
   production takeover only when the wording or pending state makes it
   plausible.
3. Order choices by fit with the user's wording and the safest useful next
   step, and mark one recommended choice when evidence supports it. For each
   choice state:
   - the concrete outcome;
   - whether it is read-only or can change product, cloud or OS state;
   - material cost or impact; and
   - the exact missing input needed before execution, if any.
4. Present the choices in the user's language and finish with one prompt that
   accepts either a number or a precise action with target scope. A numbered
   reply selects intent only. It is not approval for a write, cleanup, Drill or
   production takeover; continue through the normal discovery, capability,
   preview, approval and readback flow.

Example for an ambiguous request to "handle" a host:

```text
Your request could mean:
1. [Recommended] Inspect <host> status and its latest Sync/Drill task receipts
   (read-only; no changes)
2. Prepare an incremental Sync for <host> (read-only preview first; Sync needs
   exact host scope and separate write approval)
3. Prepare a Drill for <host> (read-only preview first; Drill starts a
   recovery machine after separate approval, needs exact host scope and may
   incur cloud cost)
Reply with a number, or give the exact action and host scope.
```

Advice does not require a live environment unless the answer needs live facts.
State the basis and missing assumptions for sizing, ports, capacity and RTO/RPO.
Do not promise universal 4C8G sizing, VM counts or recovery times. Distinguish a
verified requirement from an example, estimate or unsupported feature.

For a bounded operation, ask only for unresolved parameters needed by its
installed help and provider reference. Do not request recovery-VM network,
flavor or boot settings for merely registering an existing bucket. Some Object
account creation paths prepare temporary image resources and legitimately need
zone/flavor/network; explain their purpose, lifetime and cost before approval.
SyncProxy and VMware Agentless are not source Linux Agent installs: inspect
their own supported deployment path rather than repurposing the SSH installer.

Existing-resource selection, new-resource creation and modification are
different effects. In each plan specify exact existing IDs versus resources
to create, affected hosts/context, dependencies, costs and the stopping point.
"New environment" is not consent to create every missing resource. Registering
an existing bucket does not authorize creating a bucket. A missing prerequisite
requires a plan revision, not a silent change from reuse to create.

Keep unchanged bounded approval across approved steps and waves. Installation,
replacement/uninstall, source deregistration, Sync, Drill, cleanup and production
traffic changes are distinct effects; one does not authorize the next. Follow
the existing destructive-operation follow-up confirmation rule. A "continue"
can resume already approved unchanged work but cannot expand targets or effects.
After timeouts, query the original task/resource; never interpret "retry" as
permission to duplicate an outcome that is still unknown.

Read [workflow state](workflow-state.md) before guided writes. CLI writes through
the wrapper require a frozen invocation and original session/step/CLI lock; the
wrapper atomically reserves before dispatch. Existing remote helpers retain
their explicit preflight/reserve protocol. Neither intercepts arbitrary native
CLI calls or sandboxes a host.

A supported host scheduler is different from a HyperBDR sync policy. Inspect
the actual scheduler capability before offering it; missing platform policy
commands do not prove the host has no scheduling capability. Keep the same
approved session and executor in scheduled runs. Monitoring consent does not
add service restarts, sync retries, network changes or paused-task reactivation.
Explain an existing pause and obtain explicit resume consent; do not clear it
just because an old plan was approved.

Report facts as observed, inferred or unverified. For each submitted task retain
its ID, selected product/context, target IDs, latest state, query time and next
read. Distinguish accepted, backend complete, readback matched and business
validated. Do not label installation, CLI setup or cloud boot as end-to-end
acceptance. Follow [long-running tasks](long-running-tasks.md) for waits.
