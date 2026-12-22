# boot-config, Sync and Drill Lifecycle

## Complete boot-config

Use the current provider's independent template:

- [`openstack-object-boot-config.md`](openstack-object-boot-config.md)
- [`aliyun-object-boot-config.md`](aliyun-object-boot-config.md)
- [`huawei-object-boot-config.md`](huawei-object-boot-config.md)
- [`aliyun-block-boot-config-template.md`](aliyun-block-boot-config-template.md)
- [`huawei-block-boot-config-template.md`](huawei-block-boot-config-template.md)
- [`openstack-block-boot-config-template.md`](openstack-block-boot-config-template.md)

Preview and verify every disk mapping, never only account/gateway minimal config.

```bash
$HYPERBDRCTL host detail --id <host_id> -o json
$HYPERBDRCTL boot-config get --id <host_id> -o json
$HYPERBDRCTL cloud-sync-gateway list \
  --cloud-account-id <cloud_account_id> -o json
$HYPERBDRCTL boot-config apply \
  --cloud-account-id <cloud_account_id> --help
```

Prepare complete current-account fields, including supported `--set`/
`--set-json` when needed: exact host/account/storage, region/zone, flavor,
network/VPC, subnet, security, boot method, system/data disks, volume type/pool,
system disk size, image/boot-loader, network modes, OS recovery and all source
disk mappings. Discover actual IDs, resolve defaults and confirm each choice.
Do not copy another provider/account.

Map every currently registered source disk from `host detail` to an available,
compatible target pool/type and identify the boot disk. Block uses the selected
gateway pool; Object uses its storage pool and provider-specific recovery
routing, not a Block gateway. For the verified
Huawei path `--volume-type-id` takes the actual pool type name (e.g. `GPSSD`),
not cloud volume UUID or gateway pool UUID; omission may preview successfully
without `disk_volume_mapper`. Other versions still require help/discovery/
preview verification. Do not interchange Huawei `GPSSD`, Alibaba `cloud_essd`
or OpenStack volume IDs.

Verify OS-specific repair/auto-match, DHCP, drivers/filesystem or other required
recovery options against help/existing complete config, not copied booleans.
Required empty/undefined/unresolved defaults or incomplete/incompatible mappings
stop apply/Sync.

```bash
$HYPERBDRCTL boot-config apply --id <host_id> \
  --cloud-account-id <cloud_account_id> \
  --preview-request ...
```

Show sanitized complete target/mappings/recovery options. Obtain stage consent
unless the unchanged exact step is already covered by an approved
[`goal-driven-planning.md`](goal-driven-planning.md) configuration plan.
Submit the same full request without preview once, then:

```bash
$HYPERBDRCTL boot-config get --id <host_id> -o json
```

Verify saved account/gateway/flavor/network/security/boot/recovery/every disk
against the preview. Exit code/preview alone is not persistence verification.
For Object mode, also verify Details and Modify Configuration load without
runtime/request errors or a stuck mask; otherwise report UI acceptance as
unverified. A saved/readback match alone is not console compatibility proof.
Save config ID and sanitized results. boot-config itself needs no license;
license checks apply before Sync/Drill.

## Sync Preflight

For Alibaba Block, immediately before each Sync submission, fetch fresh
`host detail`, `boot-config get` and `cloud-sync-gateway detail` for the
exact host, saved config and gateway. Keep the JSON in private files and
run from the plugin root:

```bash
node scripts/validate-aliyun-block-boot-config.js --saved boot.json host.json gateway.json
```

Stop on any failed read or validation error. The saved default pool and
every protected disk must resolve to a unique available pool with the
matching UUID and volume type in the current gateway detail. Online status
and cloud volume catalogs do not prove pool readiness. Do not substitute
a same-name pool with a different UUID or retry using stale inventory.

Read every license page and each target host:

```bash
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

Count only effective unexpired DR `unused` capacity. Identify already valid
target bindings from host details and actual effective license records.
New demand is hosts without valid bindings; do not use `license_valid` alone
as a local veto. Maximum batch capacity is:

`min(requested hosts, already validly licensed target hosts + unused effective DR capacity)`

Zero new-host capacity blocks new allocations, not hosts already validly
licensed. When sufficient, accept platform automatic allocation without asking
for manual license selection. When insufficient, pause the whole batch, report
the maximum and ask for additional licenses or an explicitly smaller exact set.
Never silently submit a subset. Exclude expired/invalid/non-DR licenses and
never sum only the first page.

For no effective/available capacity, follow [`cli-workflow.md`](cli-workflow.md):
ask the user to manually open the current-environment License Add/Purchase
dialog and choose/pay/submit, then verify inventory. Never open or navigate a
browser through host tools. Offline activation is an explicitly selected
alternative. If the user declines, preserve state and stop.

After verified complete config, usable dependencies and capacity, separately
confirm exact host scope and impact:

```bash
$HYPERBDRCTL host sync --id <host_id> -o json
$HYPERBDRCTL host wait --id <host_id> --operation sync \
  --include-steps -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

Accepted submission is not completed synchronization. Track each original
host/task ID continuously, report progress and terminal results. Save status/
progress/query time/next read. On timeout, silence or disconnect, read detail/
steps and keep waiting on the original task, never resubmit. Only terminal
success warrants "Synchronization complete"; failures need platform error/step
evidence and must not enter Drill.
The host's current subtask ID can change during Sync. Preserve the submission
receipt and record subsequent IDs separately with their exact host/operation
and query time; do not overwrite the original task or treat a new subtask ID
as a reason to resubmit. Verify an available, intact recovery point separately
from observing a started or completed task.

After every selected host succeeds, report each result. Unless exact Drill
scope is already part of an explicitly approved bounded chain, separately ask
whether and which hosts to Drill. Sync authorization alone does not authorize boot.

## Drill

Repeat the same full DR license/binding check before Drill, confirming each
`license_id` refers to an effective unexpired license. Already valid bindings
do not consume new demand. Invalid/expired bindings or insufficient capacity
pause all boot submissions pending added licenses or explicit smaller scope;
report maximum count, never silently shrink.

Confirm host state, successful Sync, snapshot and drill settings. For a specific
snapshot read exact IDs; latest may be selected by the supported CLI behavior.

```bash
$HYPERBDRCTL host snapshots --id <host_id> -o json
$HYPERBDRCTL host boot --id <host_id> \
  --snapshot-id <snapshot_id> --boot-instance-purpose drill -o json
$HYPERBDRCTL host wait --id <host_id> --operation boot \
  --include-steps -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

Validation hosts are external cloud resources: disclose costs, network and data
impact and obtain consent before boot, either as its own stage or within an
explicitly approved bounded chain. Unchanged approved work needs no repeated prompt.
Immediately acknowledge accepted submission and monitor every original boot
task. Save exact host/task, latest progress/state, time and next query.
Promptly notify success, failure, stopped or other platform terminal states
with name, ID, final state and sanitized error summary.

Timeout/disconnect/no output is unknown, not failure/success. Read the same
task's details/steps and continue polling; do not resubmit boot. Close monitoring
only at confirmed terminal state. Failed Drill does not authorize cleanup or
deregistration.

After platform boot completion, record business validation separately: expected
services, data point, application transaction and recovery-network isolation.
Do not run guest commands or alter production traffic without the corresponding
authorization. Unchecked application health remains unverified even when the
platform reports a successful boot.

## Explicit Failover And Failback

Cloud recovery and return to the local machine are distinct from an isolated
Drill. Inspect the pinned CLI's actual help and existing documented procedures
before promising an automated failover/failback command. This reference does
not establish such a command. If unsupported, explain the exact manual handoff;
do not invent an API or shell workaround.

Before any supported execution, identify the currently authoritative workload,
exact source/destination, required data direction, connectivity, shutdown
window, validation criteria and production traffic change. Show one bounded
operation plan and obtain separate approval. Never start the stale local copy
alongside the active cloud workload or reverse replication without checking
the data authority. Keep the cloud copy until the return and business
validation are verified; its deletion needs separate destructive confirmation.

## Cleanup and Deregistration

Before any cleanup/deregistration show exact hosts, instances/registration,
dependencies and impact, ask separately and wait for a subsequent affirmative
answer. The initial request is not follow-up consent. Force needs an additional
impact explanation and confirmation.

1. After Drill and explicit consent, clean exact validation instances. A previously
   disclosed and approved bounded chain may already cover this exact effect.
2. Wait original clean task; verify `boot_status=clean_done`, `is_doing=false`,
   `is_clean=true`, `last_boot_instance={}`. `is_clean=true` alone can coexist
   with a nonempty `create_done` instance and is not proof of cleanup.
3. Only after separate source-deregistration consent, deregister exact host.
4. Wait original task, refresh/load list and verify exact-ID absence.

```bash
$HYPERBDRCTL host clean --id <host_id> -o json
$HYPERBDRCTL host wait --id <host_id> --operation clean \
  --include-steps -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

`Cleaning` is not success. Acknowledge submission, monitor progress and promptly
report all terminal outcomes. Timeout/disconnect resumes reads/wait on the same
task, not another clean. Source registration remains intentionally; its presence
does not mean clean failed. Do not automatically deregister afterwards.

```bash
$HYPERBDRCTL host deregister --id <host_id> -o json
$HYPERBDRCTL host wait --id <host_id> --operation deregister \
  --include-steps -o json
$HYPERBDRCTL host list -o json
```

Source deregistration removes the platform record, not the same resource as
validation cleanup. Separately authorize it, acknowledge and monitor the
original task, report progress/all terminal states. `Deregistering` is not
success. Never automatically retry/add force after uncertain outcomes.
After terminal success, confirm the refreshed list is loaded and exact ID is
absent. If still present, list not ready or state conflicts, continue read-only
verification and report uncertainty, not resubmission.

Record each resource as created, reused, modified or deleted. Keep platform
cleanup evidence distinct from cloud-side inventory reconciliation; `is_clean`
or failed SSH alone cannot prove that no volume, public IP or transition resource
remains. If supported cloud-side inventory is unavailable, state that limitation
instead of making ad hoc signed requests or deleting shared resources.
