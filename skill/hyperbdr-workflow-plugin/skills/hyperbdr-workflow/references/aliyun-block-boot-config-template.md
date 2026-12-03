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

## 2. Discover Target Resources

If gateway detail lacks needed IDs, query the same Alibaba account:

```bash
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --fetch-res zones -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> --fetch-res flavors \
  --purpose make_hg --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> --flavor-id <flavor_id> \
  --fetch-res system_volume_types,volume_types -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> --fetch-res networks,subnets -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> \
  --network-id <network_id> --fetch-res security_groups -o json
```

Use the user-selected zone, capacity-compatible flavor, network/subnet,
security group and volume type. `cloud_essd` is a previously verified example;
confirm the type exists in the target gateway's actual pools.
System disk types, cloud volume types and gateway pool IDs are distinct.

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
Add Linux/Windows recovery metadata only when account help, existing complete
configuration or current preview confirms fields/values. Do not copy another
host's OS repair, driver injection, DHCP or boot-mode settings.

Review target environment and every disk mapping. Each registered source disk
must map to an actual gateway pool matching the selected volume type.
Check boot-disk correspondence, flavor capacity, network, subnet, security and
recovery settings. Missing disks, undefined fields, incompatible pools or
unknown targets stop submission.

## 4. Confirm, Apply and Verify Persistence

Show sanitized exact source/target resources, flavor, volume type, network,
security group and full disk mappings. Obtain separate stage consent, remove
`--preview-request` from the same parameters and submit once. Read saved values:

```bash
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
```

Mark `full-boot-config-verified` only after saved configuration matches the
preview: account, gateway, region, zone, flavor, volume type, network, subnet,
security group and every current disk mapping. Then perform separate Sync
license preflight. Unknown apply outcome requires `boot-config get`, not retry.

## Previously Verified Examples

A previously successful flow used `ecs.c6.xlarge` and `cloud_essd`, mapping four
source disks to the gateway ESSD pool. This records behavior only, not reusable
host/account/gateway/resource IDs. Discover actual current resources every time.
