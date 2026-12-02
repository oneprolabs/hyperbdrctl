# 阿里云 Block 网关模板

本模板适用于 `aliyun_bs` 云账号。所有资源 ID 必须来自同一云账号的实时
`cloud-resource fetch` 结果；不要把示例值直接用于其他账号或环境。

## 1. 动态帮助与资源发现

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

## 2. 预览与提交

必填项为账号、可用区、镜像、规格、网络、子网和系统盘类型。系统盘大小默认
40 GiB，模板显式指定 40 GiB：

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

确认预览中的区域、可用区、镜像、规格、网络、子网、控制面/数据面网络模式
和系统盘大小后，才移除 `--preview-request` 提交。固定 IP、NAT、带宽和引导
加载器只有在用户确认或平台要求时才增加。

## 3. 等待与核验

```bash
"$HYPERBDRCTL" \
  cloud-sync-gateway wait --id <storage_id> -o json

"$HYPERBDRCTL" \
  cloud-sync-gateway detail --id <storage_id> -o json

"$HYPERBDRCTL" \
  cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

成功条件：精确网关 `status=available`、显示状态为创建成功、`online=1` 或
显示在线。等待超时或连接中断时只查询原网关 ID 和原任务，不重新创建。

不得从 `detail`
输出中复制 `target:auth_cert`、`target:auth_key` 或其他网关认证值到模板、日志、
回复或 checkpoint。
