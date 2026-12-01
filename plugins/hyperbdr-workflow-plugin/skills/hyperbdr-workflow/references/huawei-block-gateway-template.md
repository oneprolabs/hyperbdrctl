# 华为云 Block 网关模板

适用于 Huawei Block Storage 云账号。所有资源和 ID 必须通过当前账号实时发现；
不可复用其他账号或环境的资源值。

## 1. 动态帮助与资源发现

```bash
CLOUD_ACCOUNT_ID=<huawei_block_cloud_account_id>

"$HYPERBDRCTL" cloud-sync-gateway create --cloud-account-id "$CLOUD_ACCOUNT_ID" --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" --help

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --fetch-res zones -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res flavors \
  --purpose make_hg --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --flavor-id <flavor_id> \
  --purpose make_hg --image_type=system \
  --fetch-res images,system_volume_types -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res networks,subnets -o json
```

`system_volume_types` 是该网关流程使用的资源组；`system_disk_types` 可能返回成功
但不包含系统盘类型。按账号帮助查询安全组等额外依赖。网关创建使用 zone，不要
把 boot-config 才需要的 region 参数混入网关请求。

## 2. 预览、确认与创建

已验证的必需参数为账号、可用区、镜像、规格、网络、子网和系统盘类型。类型值
必须来自当前资源结果：

```bash
"$HYPERBDRCTL" cloud-sync-gateway create \
  --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> \
  --image-id <image_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --system-disk-type-id <system_volume_type_id> \
  --preview-request -o json
```

检查预览中的镜像、规格、网络、子网、系统盘类型，以及控制面/数据面网络模式。
系统盘大小默认 40 GiB；`--system-disk-size`、`--bandwidth-size`、`--fixed-ip`
和 `--hd-control-network` 等仅在当前帮助支持且用户选择或产品要求时添加，不能
从另一云模板复制默认值。取得用户对明确预览的确认后，移除
`--preview-request` 执行一次。

## 3. 等待与核验

```bash
"$HYPERBDRCTL" cloud-sync-gateway wait --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

成功需确认精确网关 `status=available`、创建成功且在线。结果不明时只读核验同一
网关和任务，不重新创建。禁止将 `target:auth_cert`、`target:auth_key` 或其他网关
认证材料写入对话、日志、checkpoint 或模板。
