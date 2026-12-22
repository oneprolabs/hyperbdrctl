# Alibaba Block boot-config Template

For Alibaba Block gateways under `aliyun_bs` accounts. Current account-specific
`boot-config apply --help` is authoritative. This is the verified full parameter
set, not a minimal configuration. Discover IDs, regions, flavors, networks and
pools live in the current environment/account; never copy another environment.

## 1. Read Host, Gateway and Dynamic Help

```bash
"$HYPERBDRCTL" host detail --id <host_id> -o json
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id <cloud_account_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <gateway_id> -o json
"$HYPERBDRCTL" boot-config apply --cloud-account-id <cloud_account_id> --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> --help
```

Verify Alibaba Block account type, exact gateway ID/availability and all
registered disks/boot markers. Do not copy gateway credential fields.
For VMware Agentless, use the exact production site and VM UUID to identify
the source. Use the current registration's host and disk IDs, not the VM UUID
or disk IDs from a previous registration. If already registered, use readback
instead of calling `host register` again. The CLI register command is a write,
not a preview; select and review the source from the site's VM inventory first.

## 2. Discover Target Resources

If gateway detail lacks needed IDs, query the same Alibaba account:

```bash
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --fetch-res zones -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> --fetch-res flavors \
  --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> --flavor-id <flavor_id> \
  --fetch-res system_volume_types,volume_types -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> --fetch-res networks,subnets -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --network-id <network_id> --fetch-res security_groups -o json
```

Use the recovery catalog, not the gateway-specific `make_hg` flavor filter.
Read [Alibaba disk selection](aliyun-disk-selection.md): recommend compatible
Standard SSD (`cloud_ssd`) for system/data disks, not `cloud_auto`. If no type
was selected, show live compatible options and confirm the user's choice.
Recovery and gateway flavors must both support the type and the exact gateway
must have its available pool. Do not change an existing choice automatically.
The console reference used `ecs.c6.large` (2 vCPU, 4 GiB) for recovery, distinct
from `ecs.c6e.large` for the gateway; old disk choices are not recommendations.
Match the
vSwitch to the recovery zone and VPC, and the security group to that VPC.
After a change rediscover affected choices. Do not copy the gateway bandwidth
or network modes: the reference left both recovery bandwidth fields unset.
For a requested recovery bandwidth change, follow
[the bandwidth update procedure](aliyun-block-bandwidth.md). It preserves
existing NICs and disk labels and independently checks the minimal patch and
saved metadata, including the observed top-level numeric-to-string conversion.

## 3. Preview Complete Configuration

The verified set is host, account, storage, region, zone, flavor, volume type,
network, subnet and security group. Confirm current help supports these with
the same meanings, then preview:

```bash
"$HYPERBDRCTL" boot-config apply \
  --id <host_id> \
  --cloud-account-id <cloud_account_id> \
  --storage-id <aliyun_block_gateway_id> \
  --region-id <region_id> \
  --zone-id <zone_id> \
  --flavor-id <flavor_id> \
  --volume-type-id <volume_type_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --security-group-id <security_group_id> \
  --preview-request -o json
```

Explicitly pass both `--region-id` and `--zone-id`, even if gateway creation used
only zone. Do not omit flavor, volume type, network, subnet or security group.
Updated native CLI builds also resolve the selected recovery flavor's display
capacity and editor token, the gateway label/flavor and default pool from live discovery. Older builds
only produce disk mappings. Inspect the actual preview rather than assuming a
local source fix is present in a pinned executable. If needed, add these leaf
overrides to the preview (use JSON strings where shown, matching console readback).
Resolve the flavor fields from the selected recovery catalog row, the label
from the current gateway (`display_name`, falling back to `name`), and the default pool from that gateway's
`storage_pools`. Never copy a full console payload.

```text
--set-json 'flavors="<selected recovery flavor ID>"'
--set-json 'flavor_name="<recovery flavor label>"'
--set-json 'flavor_vcpus="<vCPU count>"'
--set-json 'flavor_ram="<GiB count>"'
--set-json 'flavor_id_storage="<current gateway flavor ID>"'
--set-json 'flavor_name_storage="<current gateway flavor label>"'
--set-json 'storage_name="<current gateway name>"'
--set-json 'default_pool_id="<matching pool UUID>"'
--set-json 'default_pool_name="<matching pool name>"'
--set-json 'default_volume_type_id="<selected data volume type>"'
--set-json 'default_volume_type_name="<selected volume type name>"'
--set-json 'default_volume_type_display_name="<selected volume type label>"'
```

The editor selection token `flavors` is separate from `flavor_id`: use the
selected recovery ID for an explicit selection. Preserve an existing `id-`
auto-match token only when its unprefixed ID still matches `flavor_id`.
Resolve `flavor_id_storage` and `flavor_name_storage` from the selected
gateway's `metadata.flavor_id` and `metadata.flavor_name` (or its equivalent
top-level descriptors). These describe the gateway, not recovery capacity.
Never hardcode these from a previous host or copy recovery sizing into them.
The Alibaba editor filters disk options against BOTH recovery and gateway
flavor IDs and the selected gateway's supported storage pools. A single-flavor
catalog response cannot establish this dual-flavor editor compatibility.
Missing descriptors require further supported read-only discovery, not guesses.

For names containing JSON-special characters, encode with a JSON serializer
and pass arguments as an array. For a distinct boot disk volume type, confirm
`--system-volume-type-id` in current help, resolve its pool separately and
review the boot disk mapping. Do not copy stale per-disk overrides by index.
For the reference Linux VM, observed settings were BIOS, no forced boot
mode, OS auto-detection, DHCP, driver injection and filesystem repair. Verify
the source OS and boot mode; preserve or change existing settings only as
agreed. Use leaf overrides for selected changes, not an entire repair object.

Review target environment and every disk mapping. Each registered source disk
must map to an actual gateway pool matching the selected volume type.
Check boot-disk correspondence, flavor capacity, network, subnet, security and
recovery settings. Missing disks, undefined fields, incompatible pools or
unknown targets stop submission.

From the plugin root, run the offline structural check on private JSON files:

```bash
node scripts/validate-aliyun-block-boot-config.js preview.json host.json gateway.json
```

For `batch_update` append `saved.json` from a fresh `boot-config get` for the
same host. The update preview is a top-level patch, not full metadata; review
the patch itself and the effective merged values. The helper checks account,
gateway, pool, disk identity, selected boot/data volume types, boot marker
and primary NIC consistency. Mixed per-disk policies beyond boot vs data
are outside this template and need separate review. Quota,
stock, network reachability, guest repair and recovery bandwidth still require
live discovery and operator review. Keep raw files private and show only a
sanitized diff. Re-preview and revalidate after overrides.

## 4. Confirm, Apply and Verify Persistence

Show sanitized exact source/target resources, flavor, volume type, network,
security group and full disk mappings. Obtain separate stage consent, remove
`--preview-request` from the same parameters and submit once. Read saved values:

```bash
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
```

Run the same validator on the saved configuration, not just the preview:

```bash
node scripts/validate-aliyun-block-boot-config.js --saved saved.json host.json gateway.json
```

Do not call the configuration complete just because its IDs and disk mappings
match the preview. That comparison cannot detect a field omitted from both.
Require `flavor_name`, `flavor_vcpus`, `flavor_ram`, `storage_name` and all
default pool/type fields independently. Use recovery flavor capacity, never the
source host's or gateway's CPU/RAM as a substitute.
Also require `flavors`, `flavor_id_storage` and `flavor_name_storage` for editor
round-trip compatibility. Verify the saved editor token matches the selected
recovery ID, and gateway descriptors match fresh gateway discovery.
For metadata-only updates, inspect the full patch: older CLI builds can
regenerate disk display labels. Retain already verified leaf overrides and
re-preview so unrelated disk metadata is not removed.

Check the Host Details display contract separately: target CPU/RAM must not
render as `undefined`, and Volume Info must identify the gateway as well as its
pool. `assignments[].storage.storage_name` may remain null even with a correct
Boot Config label; that is a separate platform response/UI fallback defect.
Do not patch the running platform frontend or resubmit Sync to hide it.
Without supported UI acceptance, explicitly report display verification as
unverified rather than claiming the console is fixed.
Check editing separately from the details view: selected recovery flavor
must refill and disk type candidates must include the intended type.
Saved-field validation and offline filter tests are not live editor acceptance.

Mark `full-boot-config-verified` only after saved configuration matches the
preview: account, gateway, region, zone, flavor, volume type, network, subnet,
security group and every current disk mapping. Then perform separate Sync
license preflight. Unknown apply outcome requires `boot-config get`, not retry.

## Previously Verified Examples

A previously successful flow used `ecs.c6.xlarge` and `cloud_essd`, mapping four
source disks to the gateway ESSD pool. This records behavior only, not reusable
host/account/gateway/resource IDs. Discover actual current resources every time.
