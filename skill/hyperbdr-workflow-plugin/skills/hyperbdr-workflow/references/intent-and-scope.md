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
| Failed, stuck, duplicate, not registered, timeout | Troubleshoot; inspect original task before any replay |
| Continue, retry, how far along | Resume the original bound session/task; not permission for a new stage |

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
