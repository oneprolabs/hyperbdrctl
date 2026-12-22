# Alibaba Object Boot Configuration

Use for a registered source whose recovery account is Alibaba Object
(`cloud_type=aliyun_obs`, `storage_type=objectstorage`). This is neither the
Alibaba Block gateway template nor account/bucket creation. Reuse available
resources; do not reinstall an Agent or register the source again.

## Collect Only Gaps

Keep progressive and grouped input available. Reuse the goal and known source,
account and bucket. Discover candidates before asking for technical IDs.
If several candidates remain suitable, recommend one with its constraints and
alternatives; do not silently pick the first network, flavor or security group.
Cost priority favors evaluating Object, not a claim that one ECS/disk type is
universally cheapest. Preserve explicit user choices.

With the same pinned CLI and isolated environment:

```bash
$HYPERBDRCTL host detail --id <current_host_id> -o json
$HYPERBDRCTL boot-config get --id <current_host_id> -o json
$HYPERBDRCTL cloud-account detail --id <object_account_id> -o json
$HYPERBDRCTL oss list --page 1 --page-size 100 -o json
$HYPERBDRCTL oss detail --id <storage_id> -o json
$HYPERBDRCTL boot-config apply --cloud-account-id <object_account_id> --help
$HYPERBDRCTL cloud-resource fetch --cloud-account-id <object_account_id> --help
```

Read remaining inventory pages. Confirm exact source IP/MAC/registration,
OS/architecture/boot mode and every currently protected disk. Re-registration
changes host/disk IDs; device name/size similarity does not make old IDs valid.
Read account state and original image task separately. A ready account or
storage count alone is not a usable bucket, pool or loader.

## Match Current Resources

- Verify bucket provider, region, endpoints, actual TLS, online/available state
  and its pool. Storage UUID, bucket name and pool UUID are not interchangeable.
  An OSS region such as `oss-cn-beijing` and compute region `cn-beijing` use
  different interfaces; confirm geographic correspondence from current
  discovery, not by blindly stripping `oss-`. Do not rewrite private inputs.
- Discover account-region/zone, flavors, volume types, networks, subnets,
  security groups and loader choices with installed-help-supported fetch
  groups. Verify VPC/subnet/zone membership and account scope; a nonempty ID
  or the offline validator is not resource-existence evidence.
- Recommend recovery CPU/RAM from source requirements and available compatible
  flavors. Loader flavor/image is a separate resource. A Windows preparation
  loader can coexist with a recovered Linux guest in an account-supported
  Object workflow; never set recovered `os_type` to Windows because the loader
  image name says Windows. Verify architecture, BIOS/UEFI compatibility, loader
  image readiness/minimum disk and cloud stock/quota; a filename is not proof.
- Match recovery disks to actual Object volume types using
  [Alibaba disk selection](aliyun-disk-selection.md). Recommend compatible
  Standard SSD (`cloud_ssd`), not `cloud_auto`; when no type was selected,
  show live compatible choices and obtain the user's selection. Do not substitute
  Huawei `GPSSD`, OpenStack `DEFAULT_VOLUME_TYPE`/`__DEFAULT__`, or a Block
  gateway pool. Retain reviewed per-disk overrides supported by the catalog.
- Resolve read/write endpoint choices independently. Public write/internal
  read was verified for one topology, not a default for all deployments.
  Check source-to-OSS and recovery-to-OSS paths separately; do not silently
  downgrade TLS. Keep control-plane TLS consent separate from bucket TLS.
- Reuse the chosen security group only after showing relevant ingress risk,
  especially public SSH/DR ports. Never alter shared rules to make a preview
  pass. Resolve DHCP/fixed IP, public bandwidth and network isolation explicitly;
  creating a drill guest on a connected network can expose applications.

No lab IDs, credentials, fixed instance sizes, disk count, region, bandwidth or
loader image are reusable defaults.

## Build Complete Metadata

Use current CLI discovery/preview. Supplement missing supported fields with
`--file`, `--set` or `--set-json` only after inspecting actual help. The metadata
file is a private JSON object, not an env file or raw API response.

| Area | Required review |
| --- | --- |
| Identity | `cloud_type=aliyun_obs`, `storage_type=objectstorage`, exact account/storage and source |
| Scope | `region_id` (compute region), `zone_id`, account-scoped VPC/network/subnet/security group |
| Bucket path | Independent read/write `internal_endpoint` or `public_endpoint` choices and `_name` endpoint values; actual bucket pool ID/name |
| Recovery | Flavor ID/name/CPU/RAM/max NIC count; `flavors` raw ID or matching `id-` selection; source `os_type` and `dest_boot_mode` |
| Loader | Separate `boot_loader_flavor_id`/name and `boot_loader_image_id`/name confirmed for this account |
| Disks | Top default/system/data volume types; every protected current disk exactly once, correct boot role, index, pool ID/name and per-disk type/name |
| NIC | Complete indexed `nics`, VPC/subnet, security groups, string fixed-IP selection flags, actual optional bandwidth/IP fields |
| Repair | String `"0"`/`"1"` DHCP/driver/filesystem flags, OS version/auto-match and explicit pre/post script strings |

Use JSON arrays of objects, not arrays of serialized JSON strings. Source disk
`is_boot_disk` is boolean; repair and NIC selection flags are strings. Unlike
the OpenStack Object contract, the observed Alibaba configuration does not
require `multi_nic_mode`, NIC MAC flags, `block_store_zone_id`, `disk_bus_type`
or `is_synced_boot_disk`. Do not import those requirements from another cloud.
If an existing configuration includes optional fields, preserve and review
them; do not reset synchronized boot selection.

## Offline Gate and One Save

Export full current host detail and the complete preview to private files:

```bash
node scripts/validate-aliyun-object-boot-config.js <preview.json> <host-detail.json>
```

This offline/read-only helper accepts one complete metadata object, one
`batch_create` preview entry or one saved `data.boot_configs` entry. Updates
must merge the reviewed diff with current metadata locally first; incomplete
`batch_update` and ambiguous batches are rejected. Direct metadata has no host
envelope, so current disk matching does not replace exact host-ID verification.

It checks structure, source OS/boot mode, current protected disk IDs/boot roles,
pool/NIC consistency and selected field types. It does NOT query clouds,
choose optimal resources, prove authorization, region/zone/VPC membership,
loader compatibility, quota, endpoint reachability or console acceptance.
Its warnings need discovery/review, not automatic submission.

```bash
$HYPERBDRCTL boot-config apply --id <current_host_id> \
  --cloud-account-id <object_account_id> --file <private_metadata.json> \
  --preview-request -o json
```

Before showing anything, redact account usernames/AK/SK, passwords/tokens,
signed URLs and credential aliases, including metadata nested inside
`last_boot_instance`. Never print raw preview/debug bodies. Show the sanitized
effective source, region/zone, bucket/pool/TLS/paths, recovery and loader,
network/security/bandwidth, every disk and repair choices.

Explain that this save does not start Sync or recovery. Later Sync can charge
OSS capacity/requests/traffic; recovery can charge ECS, temporary loader/image,
disks and public bandwidth. Prices/stock/quotas remain unverified unless
separately discovered. Obtain bounded save approval, then fresh read-only
checks and the shared state check/reserve protocol before one exact submission
without preview. An approved preview does not authorize extra defaults.
Unknown outcomes require original-ID reads, not another apply or registration.

## Verify Effective Readback

Read exact host and saved configuration. Compare all approved metadata, not
only a handpicked subset, and run the offline gate again against current disks.
Observed server readback can encode numeric CPU/RAM/max-NIC values as strings;
compare those numeric representations intentionally, not every string/boolean.
Server-added repair fields such as `grub_fix` and
`rebuild_bcd_before_driver_fix` need explicit inspection; do not silently drop
all unknown fields or treat server changes as approved.

Persist exact config ID, sanitized plan digest, original receipt and actual
verification result. Saved values are not evidence that a cloud instance
exists, the console loads or recovery succeeds. Do not launch a browser;
report console loading unverified unless the user supplies independent proof.
Top-level source `storage_id` null or `is_sync`/`is_boot` booleans alone do not
prove failed binding or completed operations.

Stop at verified boot-config. Sync/Drill/cleanup follow
[`dr-lifecycle.md`](dr-lifecycle.md) only when separately requested/authorized,
with fresh license checks before Sync/Drill and original-task tracking.
Platform `disconnected` is not permission to restart/uninstall/re-register the
Agent. Diagnose separately read-only; do not attribute a disconnect to a
configuration field or cloud operation without causal evidence.
