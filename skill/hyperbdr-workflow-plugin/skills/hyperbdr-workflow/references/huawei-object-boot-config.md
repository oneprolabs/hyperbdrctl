# Huawei Cloud OBS Boot Configuration Template

Use for an already registered source with Huawei Object recovery:
`cloud_type=huawei_obs`, `storage_type=objectstorage`. The OBS bucket provider
is separately `huaweicloud`. This is not Huawei Block, Alibaba Object or
OpenStack Object. Account/image preparation and bucket onboarding remain
separate stages; reuse suitable existing resources without changing them.

## Minimal Questions, Complete Configuration

Retain progressive and all-at-once input. Reuse the user's source, Huawei
account, OBS bucket, region, priority and previous verified choices. Ask only
for unresolved business choices or conflicts, not backend display labels or
dozens of metadata fields. Discover suitable candidates before asking for IDs.
Recommend one resource combination with alternatives and constraints rather
than silently choosing the first result. Preserve explicit overrides.

For cost priority, evaluate compatible recovery CPU/RAM against source needs
and temporary-loader resources separately. Reuse existing networking/storage.
Do not add public IP or bandwidth unless required by verified connectivity and
approved. A smaller loader can take longer and cost more overall. Disk catalog
minimum sizes are not the actual provisioned sizes or permission to shrink
source disks. GPSSD, the smallest returned flavor, empty bandwidth and internal
endpoint selection are not proof of lowest cost.

Use this recommendation shape, filling only with fresh verified selections:

```text
Source: exact current registration and protected disks
Target: Huawei Object account + OBS bucket/pool + region/recovery AZ
Compute: compatible recovery flavor + independent temporary-loader flavor
Disks: current protected disk IDs, boot roles and reviewed Huawei volume types
Network: VPC/subnets/security groups, NICs, fixed/public IP and bandwidth
Paths: source-to-OBS write and recovery-to-OBS read, independently resolved
Repair: source OS/architecture/boot mode, reviewed flags and existing scripts
Scope: one boot-config save and full readback; no Sync, Drill or Agent changes
Unverified: current prices, cloud reachability, stock/quota and recovery acceptance
```

Show the resolved plan with costs/risks and ask for bounded save approval.
Changing an approved target, resource, path or cost requires a revised plan.

## Fresh Huawei Discovery

Use the same pinned workflow CLI, isolated configuration and existing TLS
decision. Confirm available groups/options from its actual help first:

```bash
$HYPERBDRCTL host detail --id <current_host_id> -o json
$HYPERBDRCTL boot-config get --id <current_host_id> -o json
$HYPERBDRCTL cloud-account detail --id <huawei_object_account_id> -o json
$HYPERBDRCTL oss list --page 1 --page-size 100 -o json
$HYPERBDRCTL oss detail --id <obs_storage_id> -o json
$HYPERBDRCTL boot-config apply --cloud-account-id <huawei_object_account_id> --help
$HYPERBDRCTL cloud-resource fetch --cloud-account-id <huawei_object_account_id> --help
```

Read all inventory pages and verify:

- Exact current source registration/IP/MAC, OS, architecture, boot mode and
  protected disk identities. Re-registration invalidates old host/disk IDs.
- Account `huawei_obs`, its region and original preparation/image task
  readiness. An available account is not by itself proof of a ready loader.
- Actual OBS storage/bucket/provider/region, online state, pool, TLS and
  catalog endpoints. Storage ID, bucket name and pool ID are different.
- Account-scoped recovery AZ, recovery and loader flavors, volume types, VPC,
  subnet and security groups using installed-help-supported fetch groups.
  IDs/names must come from these results, not another cloud's example.
- VPC/subnet membership, rules and connectivity. Huawei subnets are not
  AZ-scoped according to observed provider help: a subnet AZ annotation
  different from the recovery AZ is not by itself a mismatch. Do not import
  OpenStack/Aliyun AZ constraints; recheck current provider help.
- Independent write/read routes and actual source/recovery access. Identical
  internal/public hostnames do not prove private routing or free transfer.
  Keep control-plane TLS and OBS TLS separate; never silently downgrade either.

Do not create/modify shared accounts, buckets, security-group rules or images
to make boot-config pass. A missing prerequisite needs its own scoped plan.

## Metadata Template Contract

Build a private complete metadata JSON from the current Huawei selections and
existing reviewed configuration. Use supported `--file`/`--set`/`--set-json`
only after reading installed help. This table is the reusable field mapping,
not a raw API request or a credential input questionnaire:

| Selection | Effective metadata to retain or derive |
| --- | --- |
| Identity | `cloud_type=huawei_obs`, `storage_type=objectstorage`, `cloud_account_id`, `storage_id`; account/storage names and display fields from current results |
| Region/AZ | `region_id`, `region_name`, `zone_id`, `zone_name` |
| OBS routes | `network_addr_for_read_data` and `network_addr_for_write_data`, each `internal_endpoint` or `public_endpoint`, with its own `_name` value from discovery |
| Pool/types | `default_pool_id`/name, `default_volume_type_id`/name/display_name, `system_volume_type_id`, `volume_type_id`; actual Huawei catalog IDs, not foreign enum substitutions |
| Recovery | `flavor_id`/name/vcpus/ram, `flavors` matching raw ID or `id-` selection, `max_nic_num`, `arch`, source `os_type` and `dest_boot_mode` plus existing ID/name fields |
| Temporary loader | `boot_loader_flavor_id`/name independently discovered; host-level `boot_loader_image_id` is not universally required |
| Network | `network_id`/name/display_name, `subnet_id`/name/display_name, `security_group_id`/name; `multi_nic_mode`, `cloud_account_use_public`, tenancy ID/name |
| IP/bandwidth | Current reviewed selection flags, fixed/floating IP IDs/addresses and bandwidth ID/name/size; preserve empty values rather than invent defaults |
| NIC array | Every indexed NIC with its network/subnet ID/name/display metadata, security-group objects `{id, name}`, string fixed-IP selection flags, actual IP/bandwidth fields |
| Disk array | Every currently protected disk exactly once: actual `disk_id`, numeric `index`, boolean `is_boot_disk`, pool ID/name, default type ID/name/display_name and per-disk type ID/name/display_name |
| Repair | `repair_host_mapper` with string `"0"`/`"1"` DHCP/driver/filesystem flags, OS auto-match/version and string pre/post scripts; preserve reviewed server fields |
| Existing extras | Preserve and review supported empty placeholders, extension/config objects, synchronized-boot flags, scripts and explicit overrides; do not strip unknown fields wholesale |

Arrays contain objects, not serialized JSON strings. NIC fixed-IP selectors
use `"true"`/`"false"`; Huawei `multi_nic_mode` and
`cloud_account_use_public` use `"0"`/`"1"` in the observed contract. Bandwidth
may be `""` or a supported numeric selection; `""` is not numeric zero.
Do not force every source to single-NIC mode.

Do not require `block_store_zone_id`, `disk_bus_type`, NIC MAC flags or
`is_synced_boot_disk` from OpenStack. Preserve supplied optional flags and their
types. Loader names do not determine the recovered guest OS. Do not inject a
host-level loader image override when absent from a valid Huawei baseline.
Account preparation images are a separate readiness check.

### Why Not A Tiny Apply File?

The studied pinned CLI used generic enrichment for Huawei OBS. A 13-field
logical seed regenerated sparse NIC/disk arrays and lost manual metadata.
Do not assume Alibaba's hydration contract applies to Huawei.

On one manual baseline, 130 offline loopback-only create previews reduced
71 top-level input fields to 58 while preserving all 71 output fields exactly.
Each remaining single-field deletion changed that output. This is baseline-
and-version-specific top-level irreducibility, not a global minimum, mandatory
backend schema or recovery proof. Never publish/reuse the private reduced file
or turn that experiment's omitted-field list into universal deletion logic.
Use full effective metadata until pinned-version create completeness is proven.
An empty update diff proves neither create completeness nor console acceptance.

## Read-Only Gate, Then One Save

Export complete effective metadata and fresh host detail to owner-only private
files. Run from the plugin root:

```bash
node scripts/validate-huawei-object-boot-config.js <complete-preview.json> <host-detail.json>
```

The helper is offline and nonmutating. It accepts raw metadata, one identified
`batch_create` entry or one saved `data.boot_configs` entry. For updates,
materialize the reviewed patch over complete current metadata locally first;
arrays replace as complete arrays according to actual preview semantics.
Unmerged `batch_update`, ambiguous batches and mismatched host envelopes fail.
Raw metadata has no host envelope: independently verify the target host ID.

It checks a structural compatibility policy based on the manual baseline,
including display metadata, source boot/OS, protected disks, pool/NIC consistency
and selected field types. Missing review fields block this guided template,
not proof that every such field is backend-mandatory. It does not establish
resource existence, compatibility, quota, subnet membership, authorization,
endpoint reachability, prices, UI loading or recovery success. Unknown source
architecture needs independent evidence; the validator does not invent it.

```bash
$HYPERBDRCTL boot-config apply --id <current_host_id> \
  --cloud-account-id <huawei_object_account_id> --file <private_metadata.json> \
  --preview-request -o json
```

Use the complete private metadata file for Object storage, not a flags-only
approximation. The file contains one metadata object, not a `batch_create` or
`batch_update` wrapper. Review the effective preview, including all Object
fields and arrays, and submit the same reviewed file once. Older CLI help can
omit `--file`; that omission does not justify dropping fields or guessing another
input format. Verify support in the pinned version before use.

Both `boot-config get` and `host boot-config get` are read-only CLI entries.
Keep the same wrapper, CLI lock, session and selected connection for readback;
never switch endpoints or credentials merely to make an alias succeed.

Redact before showing any result: account usernames, AK/SK, passwords, tokens,
signed URLs, credential aliases and account display labels containing access
identifiers, including nested metadata. Never print raw preview/debug bodies.

Show all effective selections, not just the input subset. Explain later OBS
capacity/requests/traffic, temporary-loader runtime, recovery compute/disks
and public networking costs. Do not claim exact savings without current
price/path/duration evidence. Saving alone starts neither Sync nor recovery.

After exact save consent, fresh read-only preflight and shared state
check/reserve, submit the approved specification once without preview.
For unknown outcomes, query original host/config/task IDs; never repeat apply,
re-register a source or alter shared resources to resolve uncertainty.

Read back the complete saved configuration independently and rerun the gate
against current protected disks. Compare every approved effective field and
array; normalize only known numeric readback strings intentionally.
Inspect server-added `grub_fix`/`rebuild_bcd_before_driver_fix` and other extras
without silently dropping or declaring them approved. Retain sanitized digest,
receipt, exact config ID and the actual verification result.

Stop at verified boot-config. Do not install/restart Agents, Sync, Drill, clean,
deregister, change retention/storage class or schedule work implicitly.
Explicit subsequent operations follow [`dr-lifecycle.md`](dr-lifecycle.md).
Do not launch a browser. New-save/UI-reopen and separately authorized recovery
acceptance remain unverified until actually tested.

## Documentation Provenance

Reviewed on 2026-12-10 alongside pinned CLI help and private manual metadata:

- [Huawei OBS account preparation](https://docs.oneprocloud.com/userguide/dr/dr-site-configuration-obs/huawei.html)
- [Host recovery settings](https://docs.oneprocloud.com/userguide/dr/dr/host-dr.html)
- [Backup traffic cost practice](https://docs.oneprocloud.com/userguide/technical-practices/hyperbdr-backup-traffic-cost-best-practice.html)

Documentation examples are not current prices or authoritative resource
catalogs. In particular, cross-cloud-looking instance/disk labels in the Huawei
preparation guide must not become Huawei defaults.
