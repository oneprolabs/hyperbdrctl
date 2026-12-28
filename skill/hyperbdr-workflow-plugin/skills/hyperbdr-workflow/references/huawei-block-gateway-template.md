# Huawei Block Gateway Template

For Huawei Block Storage accounts. Discover every resource and ID live from
the current account; never reuse values from another account or environment.

## 1. Dynamic Help and Discovery

Reuse verified help and resource results within an unchanged workflow scope:
service/product, CLI pin, account, region, zone, flavor, purpose and image type.
Changing a dependency invalidates its downstream results; never carry resource
IDs across accounts. Refresh mutable availability and duplicate-gateway checks before submit.
Discover only missing choices; do not repeat the entire catalog before every
preview.

The updated plugin wrapper automatically caches successful, redacted JSON from
account-scoped `cloud-resource fetch` for 60 seconds in a bound, unpaused ApiKey
workflow. Only allowlisted resource groups/options qualify. The private cache
holds at most 16 entries beside the session, bound to its entire revision,
CLI identity, effective HyperBDR environment and exact arguments. Changed
session choices, credentials, account, region, zone, flavor or purpose cause a
miss. Pending writes do not disable eligible discovery or exploration accounting;
paused sessions and stale scope/revision evidence remain ineligible. Cache hits identify themselves
on stderr and do not refresh the original evidence timestamp.

Concurrent misses for the same exact scope/query now coordinate across wrapper
processes: a follower waits up to two seconds for a successful redacted result,
then either reuses it or runs its own live query. Different queries retain
parallel admission. Only actual live dispatches consume exploration budget;
capability checks still run independently. This bounded window does not guarantee
single dispatch for slow queries or share errors, warnings or partial output.
The opt-in timing includes `discovery-cache-wait`.

Short metadata locks protect cache updates; hashed per-query flight locks carry
no payload. Neither lock type is stolen or automatically removed after a crash.
Busy/unavailable coordination falls back to live reads, not an execution gate;
metadata lock waits are separately bounded to two seconds, excluding filesystem
overhead. A timed-out follower does not overwrite the owner's later evidence.
Session changes while waiting disable sharing and persistence for the old scope.

Set `HYPERBDR_WORKFLOW_DISCOVERY_REFRESH=1` for fresh resource evidence before
submission; refresh discards the matching old entry before querying and never
falls back to it on failure. Refresh generations prevent a pre-refresh in-flight
result from restoring invalidated evidence; refresh never joins that old work.
Generation markers contain no result bodies and count toward the existing
16-entry bound. Cache storage/coordination failures remain optional live-query
fallbacks, not proof that refresh invalidation was durably saved.
Set `HYPERBDR_WORKFLOW_DISCOVERY_CACHE=0` to bypass
all cache reads/writes. No cached result proves current authentication,
availability or authorization. Previews, writes, gateway lists/details, config
checks and unbound workflows always run live. The CLI create path still
performs its own live discovery; this cache does not replace those checks.

```bash
CLOUD_ACCOUNT_ID=<huawei_block_cloud_account_id>

"$HYPERBDRCTL" cloud-sync-gateway create --cloud-account-id "$CLOUD_ACCOUNT_ID" --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" --help

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --fetch-res zones -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res flavors \
  --purpose make_hg --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --flavor-id <flavor_id> \
  --purpose make_hg --image_type=system \
  --fetch-res images,system_volume_types -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res networks,subnets -o json
```

Use resource group `system_volume_types`; `system_disk_types` may return success
without disk types. Discover security groups and other dependencies using
account help. Gateway creation uses zone; do not inject boot-config-only region
parameters into the gateway request.

## 2. Preview, Confirm and Create

Verified required parameters are account, zone, image, flavor, network, subnet
and system disk type. Obtain type values from current discovery:

```bash
"$HYPERBDRCTL" cloud-sync-gateway create \
  --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> \
  --image-id <image_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --system-disk-type-id <system_volume_type_id> \
  --preview-request -o json
```

Review image, flavor, network, subnet, system disk type and control/data network
modes. System disk defaults to 40 GiB; add `--system-disk-size`,
`--bandwidth-size`, `--fixed-ip` and similar flags only
when supported and selected by the user or required by the product.
Do not copy another cloud's defaults. After explicit preview confirmation,
remove `--preview-request` and submit once.

`--boot-loader-image-id` is optional for Huawei gateway creation. When it is
omitted, the CLI does not query Windows BCD repair images and leaves the
transition-image fields out of the request. Only add it when the recovery
workflow explicitly requires a Windows repair image; then the CLI validates
the selected image from the live transition-image candidates.

The shared driver adaptation preference is private networking through the
cloud sync gateway (`fixed_ip_with_hg_proxy`). The current Huawei adapter omits
`hd_control_network` by design (REQ-8965), so do not add it through metadata
overrides or claim the preference is applied. Disclose this compatibility gap.

## 3. Wait and Verify

```bash
node scripts/wait-resource.js --resource cloud-sync-gateway \
  --id <storage_id> --timeout-seconds 1800 --interval-seconds 30
"$HYPERBDRCTL" cloud-sync-gateway detail --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

Verify the exact gateway is `status=available`, created successfully and online.
Unknown results require read-only checks of that same gateway/task, not another
create. The helper emits progress about every 30 seconds; exit `2` means the
local observation window ended with work still pending, not backend failure or
cancellation. See [`long-running-tasks.md`](long-running-tasks.md). Never expose
`target:auth_cert`, `target:auth_key` or other gateway credentials in chat,
logs, checkpoints or templates.

## 4. Bounded Diagnostics

Run one complete preview after resolving the required choices. On a deterministic
missing-candidate or unsupported-dependency error, stop and check the installed
CLI contract/version before any further preview. Do not swap unrelated flavors
or enumerate alternative resource spellings. Retry a read-only preview only
after relevant input, dependency or CLI evidence has changed; record that change.
After ten minutes without a new verified result, stop exploration and report the
blocker and smallest next check. This does not cancel submitted backend work.

The updated wrapper enforces a local exploration round for sessions with verified
`provider=huawei`, `storageMode=block`, and a matching CLI/environment binding.
A round permits at most 12 live resource/preview dispatches or 600 seconds of
cumulative child CLI execution before stopping the next dispatch. Cache hits
and local capability-help probes do not consume that budget. This is not a
wall-clock deadline or an in-flight command timeout; model decision gaps are
not measured. Concurrent admissions are serialized with a short private lock.

An unsuccessful preview with a recognized `<dependency>: no candidates available`
message prevents another preview with the same implicated input. Changing an
unrelated flavor does not clear a missing boot-loader-image dependency. Resource
diagnosis remains possible within the remaining round budget. Help, config
checks, list/detail/wait, and actual writes are outside this exploration limiter;
all existing write approval and original-task rules remain unchanged.

Changing the session revision, CLI binding, connection, account, region or zone
starts a new round. After genuinely new help/resource evidence or a corrected
dependency, record that evidence in the session or set
`HYPERBDR_WORKFLOW_EXPLORATION_EVIDENCE` to its private evidence reference for the
next round. Correcting the implicated CLI flag also permits a new preview
within the remaining budget. Cache refresh alone is not new diagnostic evidence
and does not reset the budget. For a deliberately extended investigation,
`HYPERBDR_WORKFLOW_EXPLORATION_BUDGET=0` disables this optimization, not any
write guard. Never reset solely to repeat an unchanged failure.

Stops emit `[EXPLORATION_STOP]` with a fixed reason and preserve the original
failure receipt. A busy local budget lock stops only that exploratory attempt;
do not delete another process's lock. Unreadable/unwritable budget evidence
produces a safe warning and live execution without enforcement. These are local
efficiency controls, not authentication, authorization or backend cancellation.

## 5. Timing Evidence

Builds with gateway timing support emit `GATEWAY_TIMING` to stderr under
`--debug`, preserving stdout JSON. Labels cover account lookup, grouped resource
discovery, image discovery, optional transition images, submission and total.
These durations measure CLI API-adapter calls (including authentication and
transport), not pure cloud-provider time. They do not measure wrapper startup
or model decision gaps. Existing HTTP debug logs provide request durations;
keep raw debug evidence private and share only sanitized timing summaries.
Do not rerun a write to collect timings.

For the plugin wrapper, set `HYPERBDR_WORKFLOW_TIMING=1` to emit fixed-label
`WORKFLOW_TIMING` lines to stderr without enabling verbose debug or printing
arguments, paths, addresses or credentials. This measures the update reminder,
connection/policy preparation, capability probe when needed, CLI execution,
cleanup and wrapper total from the Node entrypoint. CLI execution includes child
startup and backend waits; wrapper total excludes shell/PowerShell startup,
CLI download/ensure and model decision gaps. A successful CLI-execution timing
means child exit zero, not backend acceptance; inspect the wrapper's final exit
and existing outcome evidence. Saved connections still prohibit `--debug`;
do not weaken that policy to collect native debug timings.

The same opt-in now also measures `shell-prepare`, `shell-cli-ensure` (when
ensuring a managed CLI) and `shell-handoff` before Node dispatch. Shell handoff
starts at script-body entry and includes preparation/ensure; it excludes
interpreter startup and subsequent Node startup. Bash reports `resolution_ms=1`
when its high-resolution clock is available, otherwise `1000`; zero at coarse
resolution does not prove zero cost. PowerShell uses a Stopwatch.

CLI setup additionally reports fixed `cli-*` stages for cache paths/integrity,
workflow pin checks, install-lock waiting, state reads, release lookup, asset
downloads, extraction, compatibility probes and ensure total. These are nested
durations: do not add them to each other or to shell ensure as independent costs.
Stage success means the timed operation completed, not cache eligibility,
latest-version verification or backend acceptance. Download/compatibility work
should remain absent on a normal valid-cache hit. Existing non-timing setup
errors/warnings are separate; keep raw evidence private.

On Windows, invoke the wrapper with a PowerShell argument array; do not construct
a single shell command string from discovered names or IDs.
