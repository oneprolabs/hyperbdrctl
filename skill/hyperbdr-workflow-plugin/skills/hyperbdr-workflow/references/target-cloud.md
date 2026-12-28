# Target Clouds and Storage

Separate cloud account, cloud resources/gateway and boot-config dependencies
into individually confirmed stages.
For a goal-driven request first read
[`goal-driven-planning.md`](goal-driven-planning.md) for operational routing and
the bounded configuration plan. For a storage comparison, use
[`presales-solution-plan.md`](presales-solution-plan.md) subject to hard constraints.
One complete explicit configuration-plan approval may confirm these ordered
configuration stages together. Preserve each stage's discovery, complete preview,
one submission and verification; do not repeat approval for unchanged steps.
Operational/destructive actions retain their separate consent requirements.

## Complete Configuration Gate

For every cloud gateway, prefer driver adaptation control networking over
the private network through the cloud sync gateway:
`hd_control_network=fixed_ip_with_hg_proxy`. Preserve an explicit user override.
This is separate from gateway control/data networking (`hg_control_network`
and `hg_data_network`); do not change those modes to apply this default.
Check the actual request preview, not just the supplied flag. The current Huawei
adapter intentionally omits `hd_control_network` (REQ-8965); disclose that this
preference cannot currently be applied there rather than injecting a removed
field or claiming it was saved. Older CLI versions may also omit the field;
report that compatibility gap before creation.

Use each provider's independent templates. Never copy resource IDs, enums or
flag assumptions across providers. Before gateway preview, dynamically resolve:

- Region, project/tenant if required, and availability zone.
- Flavor CPU, RAM, architecture and capacity constraints.
- Gateway image, separately returned boot-loader image and system disk size.
- Volume type/pool and system/data capacity requirements.
- VPC/network, subnet/address family, control/data network modes.
- Security group/firewall or equivalent access controls.
- NAT, fixed IP, bandwidth and other provider-specific networking.
- Required recovery, boot and disk-mapping parameters.

"Default", "first", "same as last time" or "same name as network" are unresolved
until mapped to current-account IDs/names and shown in the preview. Ambiguity,
missing fields, empty/undefined values or missing paired image/system-volume
types stops creation; never proceed with minimal configuration.

Preview the full account/region/project/zone/flavor/image/system disk/network/
subnet/security/network-mode/provider combination. After creation cross-check
original task, exact-ID wait/detail and account-scoped list. Never expose
gateway authentication material.

## Cloud Accounts

Huawei and Alibaba Block and Object account forms do not ask for Region ID. After private
AK/SK intake, use the pinned CLI's supported read-only credential-based region
discovery, show actual region names/IDs and ask the user to select. Inspect
current `cloud-resource fetch` help for the selected storage mode; do not
invent flags or expose keys in output/history. Keep the selected region as a
verified workflow fact used in preview/submission. A failed/empty discovery is
not permission to default a region or proceed without one. Existing validated
user selections are retained without repeated questions.

First follow [target-reuse.md](target-reuse.md). Complete scoped account discovery
and exact candidate validation before collecting credentials. Missing `accountId`
in a new host session is not proof that no reusable account exists. Enter creation
help below only for a verified missing dependency and an approved creation plan.

Choose storage type, then read provider help:

```bash
$HYPERBDRCTL cloud-account create --storage-type block --help
$HYPERBDRCTL cloud-account create --cloud-type huawei --storage-type block --help
```

Huawei Block commonly needs `--cloud-type huawei`, `--storage-type block`, AK,
SK and region. These are categories, not a request for secrets in chat; actual
flags come from current help. Preview, confirm and submit, then verify:

```bash
$HYPERBDRCTL cloud-account list --storage-type block -o json
$HYPERBDRCTL cloud-account detail --id <cloud_account_id> -o json
node scripts/wait-cloud-account.js --id <cloud_account_id> \
  --task-id <original_task_id> --started-at <submission_ISO_time> \
  --timeout-seconds 180 --interval-seconds 15
```

Omit `--task-id` only when submission did not return one. The account helper
tracks account readiness separately from background-task completion; see
[`long-running-tasks.md`](long-running-tasks.md). Even without an asynchronous
task, exact detail/list verification is required.

## Block Dependencies

```bash
$HYPERBDRCTL cloud-sync-gateway create \
  --cloud-account-id <cloud_account_id> --help
$HYPERBDRCTL cloud-sync-gateway list \
  --cloud-account-id <cloud_account_id> -o json
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> --help
```

Read account-specific help, discover resources and preview a full request
before submitting. Then wait/detail the returned exact storage ID.

### Huawei

Use [`huawei-block-gateway-template.md`](huawei-block-gateway-template.md) and
[`huawei-block-boot-config-template.md`](huawei-block-boot-config-template.md).
The verified discovery sequence is:

```bash
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> --fetch-res zones -o json
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> --zone-id <zone_id> \
  --fetch-res flavors --purpose make_hg \
  --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> --zone-id <zone_id> \
  --flavor-id <flavor_id> --purpose make_hg --image_type=system \
  --fetch-res images,system_volume_types -o json
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> --zone-id <zone_id> \
  --fetch-res networks,subnets -o json
```

`system_volume_types` is the verified gateway resource group.
`system_disk_types` may succeed without returning types. Use paired image/type
results from this account, not OpenStack `volume_types` or gateway pool UUIDs.
Current help/discovery remains authoritative.

### Alibaba

Use [`aliyun-block-gateway-template.md`](aliyun-block-gateway-template.md) and
[`aliyun-block-boot-config-template.md`](aliyun-block-boot-config-template.md),
never minimal boot-config. Required gateway fields include account, zone, image,
flavor, network, subnet and system disk type; `--system-disk-size` explicitly
sets size (verified default 40 GiB). Offer the console-verified reference
profile, confirm any overrides from live discovery and keep gateway and
recovery settings separate. For Boot Config run the provider-specific offline
check on the preview and fresh context before review and submission.
Never reuse IDs across accounts.

### Gateway/Account Cleanup

Read lists/details to identify exact IDs, relationships, usage and references.
Show deletion scope/impact and ask for separate follow-up consent; the initial
request is not enough. Delete and verify gateway first, then confirm account
dependencies are zero before separately authorized account deletion.
Force needs additional impact/consent. Unknown outcomes query the original
task/resource, never repeat deletion.
After source deregistration, refresh the complete paginated host inventory
and check each remaining host's gateway references, assignments and recovery
instance. Read Boot Config only when that host has a `boot_config_id`; absence
of a config does not exempt its other references. Recheck immediately before
deleting a gateway, not only before an earlier cleanup step. An incomplete
inventory or unresolved reference cannot establish that deletion is safe.
After deletion, verify exact-ID absence in the full scoped gateway list and
the original detail read. Preserve VM/site/proxy/account/shared networks unless
separately authorized. Platform absence is not a cloud-volume/IP/billing audit.

## OpenStack Block Quick Path

Use [`openstack-block-gateway-template.md`](openstack-block-gateway-template.md)
and [`openstack-block-boot-config-template.md`](openstack-block-boot-config-template.md).
Existing usable accounts do not need credentials again. Discovery is not
permission to submit a minimal configuration.

```bash
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --fetch-res regions,compute_zones,projects -o json
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --fetch-res flavors,networks,images \
  --region-id <region_id> --compute-zone-id <compute_zone_id> \
  --flavor-vcpus 2 --flavor-ram 4 -o json
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --fetch-res volume_types,subnets,security_groups \
  --region-id <region_id> --compute-zone-id <compute_zone_id> \
  --network-id <network_id> -o json
```

Take `region.id`, `compute_zones[].id`, `projects[].id` from these results, not
unrelated account display fields. Show exact names/IDs for selection.
Network and subnet are distinct: choose a real subnet from the network's
`subnet_ids`, matching name/CIDR when needed. Do not use the network name as ID.
`DEFAULT_VOLUME_TYPE` differs from `__DEFAULT__`; ask if "default" or IPv4/IPv6
choices are ambiguous.

Read account gateway-create help and use the independent complete template.
Resolve project/domain, boot method, block zone, boot-loader, disk size,
network modes and security before preview. A typical verified request is:

```bash
$HYPERBDRCTL cloud-sync-gateway create \
  --cloud-account-id <cloud_account_id> \
  --project-id <project_id> \
  --region-id <region_id> \
  --compute-zone-id <compute_zone_id> \
  --image-id <image_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --volume-type-id <volume_type_id> \
  --system-disk-size 50 \
  --block-store-zone-id <block_store_zone_id> \
  --project-domain-id <project_domain_id> \
  --boot-types-id boot_from_volume \
  --preview-request -o json
```

Verified control/data mode defaults were `floating_ip_without_proxy`, not
universal defaults. Explain if `boot_loader_image_id` differs from `image_id`.
Confirm the preview, remove preview flag, submit once and retain `storage.uuid`
and task ID:

```bash
node scripts/wait-resource.js --resource cloud-sync-gateway \
  --id <storage_id> --timeout-seconds 1800 --interval-seconds 30
$HYPERBDRCTL cloud-sync-gateway detail --id <storage_id> -o json
$HYPERBDRCTL cloud-sync-gateway list \
  --cloud-account-id <cloud_account_id> -o json
```

Verify `status=available`, creation success and `online=1`/online. Silence,
timeout/disconnect means detail/list cross-check, never recreate. Local wait
exit `2` is pending, not backend cancellation; see
[`long-running-tasks.md`](long-running-tasks.md).
Checkpoints exclude `target:auth_cert`, `target:auth_key`, raw requests/passwords.

## Object Storage

All creation/initializer paths below are conditional on the reuse gate above.
Reuse a compatible registered Object target without registering it again.
For an existing unregistered cloud bucket, register it rather than create one.
Validate recovery accounts independently; do not repeat valid credential entry.

OpenStack Object cloud accounts follow
[`openstack-object-storage-template.md`](openstack-object-storage-template.md).
Initialize `openstack-object` for four authentication inputs and discover
remaining scope/resources before confirmed cloud-account creation.
This is distinct from creating a Swift container or S3 bucket.
For source boot-config with this account, including Custom / Other Platform
storage, use [`openstack-object-boot-config.md`](openstack-object-boot-config.md)
and its offline gate, not the OpenStack Block template.

Huawei Object cloud accounts follow
[`huawei-object-account-template.md`](huawei-object-account-template.md).
Initialize `huawei-object-account` for AK/SK only. Query current regions and
let the user select; never guess between multiple Beijing regions.
Validate locally, discover and confirm the full boot-loader/image-preparation
configuration, then use `cloud-account create --cloud-type huawei --storage-type object`
once after consent. Monitor original account/task separately with bounded,
user-visible progress. Do not use the OBS bucket questionnaire or `oss create`.
If intent is ambiguous, ask account versus bucket before routing.
For a registered source using Huawei Object recovery, follow
[`huawei-object-boot-config.md`](huawei-object-boot-config.md) and its offline
complete-metadata gate. Do not use Huawei Block or Alibaba enrichment rules.

Alibaba Object cloud accounts follow
[`aliyun-object-account-template.md`](aliyun-object-account-template.md).
Initialize `aliyun-object-account` with AK/SK only, not a Region ID,
auth URL or bucket settings. Validate parsed input with `--allow-missing-region`;
discover current regions and let the user select the account region.
For requested bucket-region reuse, verify same geography across bucket/account
interfaces and disclose the mapping, preserving old files and explicit values.
Preview full loader and BIOS/UEFI uploads, confirm costs/choices, then use
`cloud-account create --cloud-type aliyun --storage-type object` once.
Monitor account and original task separately; never substitute `oss create`.
For source boot-config with an Alibaba Object account, use
[`aliyun-object-boot-config.md`](aliyun-object-boot-config.md) and its offline
gate, not the Alibaba Block gateway or OpenStack Object metadata contract.

S3-compatible bucket targets use `oss`, not Block gateways. Read `oss catalog`,
`oss buckets --help`, `oss create --help`; verify provider/region/bucket/
addresses before preview. Never mix Object and Block schemas.

Custom S3: use [`custom-object-storage-template.md`](custom-object-storage-template.md)
and automatically initialize `custom-object`. Collect AK/SK, auth URL, region,
protocol, addressing, TLS, new/existing bucket/name and public/internal endpoints.
Do not request file contents in chat. Omit `--provider` (CLI defaults to custom).
Do not infer scheme/TLS/lookup from one another. Authorization errors stop;
TLS/format issues need explanation and confirmed service protocol, not silent
rewrites. Confirm separately, wait original task and verify exact storage/pool.

Huawei OBS buckets: provider `huaweicloud`, initializer `huawei-object`, reference
[`huawei-object-storage-template.md`](huawei-object-storage-template.md).
Only AK/SK/region in private input. Exact-match current
`oss catalog --provider huaweicloud`; resolve auth/protocol/lookup/endpoints.
Ask bucket mode/name, show sanitized TLS-inclusive preview and obtain consent.
Preserve old private files but do not treat stale extra fields as new choices.
Explicit overrides conflicting with catalog need separate confirmation.

Alibaba OSS buckets: provider `aliyun`, initializer `aliyun-object`, reference
[`aliyun-object-storage-template.md`](aliyun-object-storage-template.md).
Only region/AK/SK; exact-match current OSS catalog, derive technical fields,
ask bucket mode/name and confirm final sanitized TLS preview.
Neither provider uses Block credentials/templates or generic Custom routing.

Regions, disk types, networks, subnets, security groups and flavors have high
impact. Show alternatives when multiple candidates exist; never silently choose
the first/default resource.
