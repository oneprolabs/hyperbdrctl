# Huawei Block boot-config Template

For Huawei Block Storage gateways. Parameters/resources must belong to the
current environment, host and same cloud account. Read account-specific help;
do not submit a minimal account-and-gateway configuration.

## 1. Read State and Dynamic Help

```bash
"$HYPERBDRCTL" host detail --id <host_id> -o json
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id <cloud_account_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <huawei_block_gateway_id> -o json
"$HYPERBDRCTL" boot-config apply --cloud-account-id <cloud_account_id> --help
```

Verify registered disks, boot-disk markers, target account, gateway state and
available pools. For additional resources use live account discovery in
[`huawei-block-gateway-template.md`](huawei-block-gateway-template.md).
Resolve both boot-config region and zone explicitly.

## 2. Preview Complete Configuration

Account help requires `--id`, `--cloud-account-id` and `--storage-id`.
Explicitly supply the verified full target parameters:

```bash
"$HYPERBDRCTL" boot-config apply \
  --id <host_id> \
  --cloud-account-id <cloud_account_id> \
  --storage-id <huawei_block_gateway_id> \
  --region-id <region_id> \
  --zone-id <zone_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --security-group-id <security_group_id> \
  --volume-type-id <gateway_pool_type_name> \
  --preview-request -o json
```

For the verified Huawei path, `--volume-type-id` takes an actual gateway pool
type name such as `GPSSD`, not a cloud volume UUID or gateway pool UUID.
Omission may produce a successful preview without `disk_volume_mapper`.
Confirm other versions/types through help, discovery and preview; do not
blindly copy `GPSSD`.

Add Linux/Windows recovery metadata only when current help, complete existing
configuration or preview confirms fields/values. Check every registered disk's
pool/type mapping, boot disk, flavor, network, subnet, security group and
recovery settings. Missing mappings or undefined target values stop execution.

## 3. Confirm, Apply and Verify

Show target parameters, recovery options and every disk mapping. After stage
consent, remove `--preview-request` from the same request, submit once and
reread saved configuration:

```bash
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
```

Mark `full-boot-config-verified` only when saved values match the preview and
all current registered disks map correctly. Then perform separate Sync license
preflight. Unknown apply outcomes require reads, not blind repetition.
