# Alibaba Block Gateway Template

For `aliyun_bs` accounts. All resource IDs must come from live
`cloud-resource fetch` results for the same account; examples are not values
to reuse across accounts or environments.

## 1. Dynamic Help and Discovery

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

## 2. Preview and Submit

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
  --preview-request -o json
```

Confirm region, zone, image, flavor, network, subnet, control/data network modes
and system disk size before removing `--preview-request`. Add fixed IP, NAT,
bandwidth or boot-loader options only when user-confirmed or platform-required.

## 3. Wait and Verify

```bash
"$HYPERBDRCTL" \
  cloud-sync-gateway wait --id <storage_id> -o json

"$HYPERBDRCTL" \
  cloud-sync-gateway detail --id <storage_id> -o json

"$HYPERBDRCTL" \
  cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

Success requires the exact gateway's `status=available`, successful creation
display state and `online=1` or online display. After timeout/disconnect,
query the original gateway/task; do not recreate it.

Never copy `target:auth_cert`, `target:auth_key` or other gateway credentials
from detail output into templates, logs, replies or checkpoints.
