# Alibaba Block Gateway Template

For `aliyun_bs` accounts. All resource IDs must come from live
`cloud-resource fetch` results for the same account; examples are not values
to reuse across accounts or environments.

## 1. Start With the Console-Verified Reference

Read [Alibaba disk selection](aliyun-disk-selection.md) before choosing a disk:
recommend compatible Standard SSD (`cloud_ssd`), never auto-select `cloud_auto`,
and confirm the user's choice from live candidates.

Treat this as a selectable profile, not universal defaults. For the historical
Beijing example, the gateway used `ecs.c6e.large` (2 vCPU, 4 GiB), a 40 GiB
system disk, and 50 Mbps. Its driver control network
(`hd_control_network`) used `fixed_ip_with_hg_proxy`, now the shared default
for adapters supporting this field. Gateway control and data
networks (`hg_control_network`, `hg_data_network`) both used
`floating_ip_without_proxy`. Those are three distinct choices.

Ask only about unresolved or changed choices. Recheck stock, image/disk
compatibility, VPC/vSwitch, connectivity and public ingress/cost for this
account. Changing zone or flavor invalidates dependent image/disk/network
choices; redo discovery before previewing again. Do not silently substitute
`cloud_essd`, 100 Mbps or a different network mode.

## 2. Dynamic Help and Discovery

```bash
export HYPERBDR_PLUGIN_ROOT="/path/to/hyperbdr-workflow-plugin"
export HYPERBDR_WORKFLOW_CONFIG_HOME="${HYPERBDR_WORKFLOW_CONFIG_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool}"
export HYPERBDRCTL="$HYPERBDR_PLUGIN_ROOT/skills/hyperbdr-workflow/scripts/hyperbdrctl"
export CLOUD_ACCOUNT_ID=<aliyun_block_cloud_account_id>

"$HYPERBDRCTL" \
  cloud-sync-gateway create --cloud-account-id "$CLOUD_ACCOUNT_ID" --help

"$HYPERBDRCTL" \
  cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --fetch-res zones -o json

"$HYPERBDRCTL" \
  cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res flavors \
  --purpose make_hg --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json

"$HYPERBDRCTL" \
  cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --flavor-id <flavor_id> \
  --purpose make_hg --image_type=system \
  --fetch-res images,system_volume_types -o json

"$HYPERBDRCTL" \
  cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res networks,subnets -o json
```

## 3. Preview and Submit

Required: account, zone, image, flavor, network, subnet and system disk type.
The system disk defaults to 40 GiB; this template explicitly sets 40 GiB:

```bash
"$HYPERBDRCTL" \
  cloud-sync-gateway create \
  --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> \
  --image-id <image_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --system-disk-type-id <system_disk_type_id> \
  --system-disk-size 40 \
  --bandwidth-size 50 \
  --hd-control-network fixed_ip_with_hg_proxy \
  --hg-control-network floating_ip_without_proxy \
  --hg-data-network floating_ip_without_proxy \
  --preview-request -o json
```

Replace the example values with the agreed choices and discover the actual
system disk type using the disk-selection guidance, not historical auto-disk
examples. Check effective values
in `create_storage.metadata`, including the three network modes and bandwidth.
Do not infer a fixed IP address from the driver network mode. Add fixed IP,
NAT or boot-loader options only when confirmed or platform-required. Approve
the exact preview before removing `--preview-request` and submitting once.

## 4. Wait and Verify

```bash
node scripts/wait-resource.js --resource cloud-sync-gateway \
  --id <storage_id> --timeout-seconds 1800 --interval-seconds 30

"$HYPERBDRCTL" \
  cloud-sync-gateway detail --id <storage_id> -o json

"$HYPERBDRCTL" \
  cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

Success requires the exact gateway's `status=available`, successful creation
display state and `online=1` or online display. After timeout/disconnect,
query the original gateway/task; do not recreate it. The helper's 30-second
read-only updates and exit-code contract are defined in
[`long-running-tasks.md`](long-running-tasks.md); exit `2` is a local pending
observation, not cancellation.
Read `storage_pools` for the next stage. The gateway system disk type is not
the recovery volume type, and 50 Mbps is not the recovery NIC bandwidth.

Never copy `target:auth_cert`, `target:auth_key` or other gateway credentials
from detail output into templates, logs, replies or checkpoints.
