# OpenStack Object Boot Configuration

Use this path for an OpenStack **Object mode cloud account**, including when
the S3 bucket is registered as Custom / Other Platform. The account identifies
the recovery compute cloud; the storage identifies the data bucket. Their
providers and regions need not have identical strings. This is not the
OpenStack Block gateway template and does not create an account or bucket.

## Discover Before Building

Use the same pinned CLI and isolated environment for all reads and previews:

```bash
$HYPERBDRCTL host detail --id <current_host_id> -o json
$HYPERBDRCTL boot-config get --id <current_host_id> -o json
$HYPERBDRCTL cloud-account detail --id <object_account_id> -o json
$HYPERBDRCTL oss list --page 1 --page-size 100 -o json
$HYPERBDRCTL boot-config apply --cloud-account-id <object_account_id> --help
$HYPERBDRCTL cloud-resource fetch --cloud-account-id <object_account_id> --help
```

Read remaining storage pages when needed. Confirm exact source identity,
current protected disks, Object account readiness and original image task,
available bucket, actual bucket pool, endpoints and TLS. Discover current
project/domain, region, compute and block-store zones, flavor, network, subnet,
security groups and loader flavor. Do not choose security groups by list order.
After re-registration, reread all source disk IDs; matching device names and
sizes do not make the old IDs reusable.

Inspect the installed CLI's preview: OpenStack Object versions using the
generic request builder may omit Object-specific fields despite exit code 0.
Supply verified missing metadata with `--file`, `--set` or `--set-json`;
do not assume an updated plugin updates the pinned CLI binary.

## Complete Metadata Contract

Prepare a private local metadata JSON object, not an API response or batch body,
for `boot-config apply --file`. Resolve values from the selected resources:

| Area | Fields and semantics |
| --- | --- |
| Identity | `cloud_type=openstack`, `storage_type=objectstorage`, exact `cloud_account_id`, `storage_id` |
| Scope | `region_id`, `project_id`, `project_domain_id`, `compute_zone_id`, `block_store_zone_id`; these are cloud scope, not the HyperBDR tenant project |
| Data path | `network_addr_for_write_data`, `network_addr_for_read_data` with actual `public_endpoint` or `internal_endpoint` choices; matching `_name` strings for display |
| Bucket pool | `default_pool_id`, `default_pool_name`, plus the matching pool on every disk; bucket name, storage UUID and pool UUID are distinct |
| Recovery compute | `flavor_id`, display name/CPU/RAM/max NIC count; `flavors` must reference that same ID, with `id-` for the UI's auto-match selection or a raw ID for explicit selection |
| Loader | Account-compatible `boot_loader_flavor_id` and name, separately confirmed from the recovered machine's flavor |
| Volume | `default_volume_type_id`, `volume_type_id`, `system_volume_type_id` and disk type IDs/names from the Object-mode catalog/contract |
| NIC | `multi_nic_mode` string `"0"` for single or `"1"` for multiple; complete `nics` array with indexes, network/subnet/security groups and fixed-IP/MAC selection flags |
| Disks | Exact current `disk_id`, index, `is_boot_disk`, boolean `is_synced_boot_disk`, pool and volume type on every protected disk |
| Repair | OS-specific `repair_host_mapper`, string `"0"`/`"1"` repair flags, OS auto-match/version and explicit pre/post script strings |

The observed OpenStack Object default volume is the literal
`DEFAULT_VOLUME_TYPE`. It is not the cloud's named `__DEFAULT__` volume UUID.
Do not replace the sentinel merely because generic compute resource discovery
returns a real Cinder volume type. Conversely, do not overwrite an explicitly
selected real type: confirm it is supported by this Object-mode configuration.

Use real booleans for `is_boot_disk` and `is_synced_boot_disk`; NIC selection
flags are strings `"true"`/`"false"`. Newly registered, unsynchronized disks
have `is_synced_boot_disk=false`; preserve actual synchronized boot selection
on an existing source. Do not reset it to a new-source default.

Keep optional empty object fields (`metadata`, `extend_param`,
`cinder_metadata`, `instance_config_mapper`) as objects when the current
console contract includes them. Preserve optional IP/MAC/bandwidth fields and
display names used by that version. Do not copy a Windows account loader image
into the recovered Linux image/boot-mode selection. Some console requests omit
`arch`, `dest_boot_mode`, `os_type_id` and explicit loader-image fields; absence
alone is not a defect. Any supplied source architecture/boot mode must match.

For `--set-json`, quote string flags explicitly, for example
`multi_nic_mode="0"` and `network_addr_for_read_data="internal_endpoint"`.
Review every override: do not silently replace the user's network, volume type,
security group, repair choice or current saved config.

## Local Gate, Preview and Consent

Export current host detail and a complete preview to private local JSON files.
Then, from the plugin root:

```bash
node scripts/validate-openstack-object-boot-config.js <preview.json> <host-detail.json>
```

The helper is offline and read-only. It accepts one complete metadata object,
one create-preview entry or one saved `data.boot_configs` entry. It rejects
ambiguous batches and incomplete update diffs. For updates, combine the known
saved metadata and reviewed diff locally, then validate that full object.
Its warnings require resource/UI verification, not automatic submission.
It checks structure and source references, not cloud permissions, endpoint
reachability, resource existence, image readiness or the frontend loading state.

Preview the full reviewed metadata file with the exact account and host:

```bash
$HYPERBDRCTL boot-config apply --id <current_host_id> \
  --cloud-account-id <object_account_id> --file <private_metadata.json> \
  --preview-request -o json
```

Show sanitized bucket/pool/read-write endpoints, TLS, cloud scope, compute,
network/security, every disk and repair choices. Get separate save consent,
revalidate the same preview and submit once without `--preview-request`.
An unknown response resumes reads; never reapply or deregister as a retry.

## Verify More Than Persistence

Read exact saved config and host detail and compare the complete effective
metadata, not just the submitted update diff. Run the offline gate against
the saved response/current disks. Keep intentional selection differences,
registration ID changes and display-only differences separate from missing
fields. The host's top-level `storage_id` can remain null before Sync even
after console configuration; this alone does not establish a broken binding.

Verify the actual Details and Modify Configuration views load without a stuck
mask or runtime/request error, without clicking Save or starting Sync. If no
browser/session is available, explicitly report "persistence verified; console
loading unverified" and ask for that UI check. Do not claim the precise cause
of a previous loading failure from a field diff alone.

Preserve sanitized before/after metadata and checkpoints. Do not change a
user-configured cloud object to test a hypothesis. Sync, Drill, deregistration,
Agent restart and reinstall remain separate authorized stages.
