# OpenStack Block Gateway Template

For OpenStack Block accounts. Discovery/creation parameters must belong to the
same account, region and project. Do not copy Huawei or Alibaba parameters.

## 1. Discover Resources

```bash
CLOUD_ACCOUNT_ID=<openstack_block_cloud_account_id>

"$HYPERBDRCTL" cloud-sync-gateway create --cloud-account-id "$CLOUD_ACCOUNT_ID" --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" --help

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --fetch-res regions,compute_zones,projects -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --fetch-res flavors,networks,images \
  --region-id <region_id> --compute-zone-id <compute_zone_id> \
  --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --fetch-res volume_types,subnets,security_groups \
  --region-id <region_id> --compute-zone-id <compute_zone_id> \
  --network-id <network_id> -o json
```

Have the user select exact project, region, zone, image, flavor and network.
Network/subnet are distinct; select a subnet belonging to the chosen network.
`DEFAULT_VOLUME_TYPE` and `__DEFAULT__` are not interchangeable. Show candidates
and ask when IPv4/IPv6 subnets or multiple default types exist; never silently select.

## 2. Preview Gateway Request

Check current account-specific help first. A typical Block request:

```bash
"$HYPERBDRCTL" cloud-sync-gateway create \
  --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --project-id <project_id> \
  --region-id <region_id> \
  --compute-zone-id <compute_zone_id> \
  --image-id <image_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --volume-type-id <volume_type_id> \
  --system-disk-size <size_gib> \
  --block-store-zone-id <block_store_zone_id> \
  --project-domain-id <project_domain_id> \
  --boot-types-id boot_from_volume \
  --hd-control-network fixed_ip_with_hg_proxy \
  --preview-request -o json
```

These parameters describe a verified path; current account help overrides
different requirements. Review project, region/zone, image, flavor, network/
subnet, volume type and system disk size. Explain any automatically resolved
boot-loader image differing from the instance image. Show control/data network
modes explicitly; `floating_ip_without_proxy` is the verified default, not a
value to assume in incompatible versions. Driver adaptation control networking
defaults separately to `fixed_ip_with_hg_proxy` (private network through the
cloud sync gateway); verify that value in the actual request preview.

After preview confirmation, remove `--preview-request` and submit once.

## 3. Wait and Verify

```bash
node scripts/wait-resource.js --resource cloud-sync-gateway \
  --id <storage_id> --timeout-seconds 1800 --interval-seconds 30
"$HYPERBDRCTL" cloud-sync-gateway detail --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

Verify exact gateway `status=available`, creation success and online.
Timeout/unknown outcomes require original gateway/task reads, not recreation.
The helper reports 30-second heartbeats and uses exit `2` for pending without
cancelling backend work; see [`long-running-tasks.md`](long-running-tasks.md).
Never expose gateway credentials in messages, logs or checkpoints.
