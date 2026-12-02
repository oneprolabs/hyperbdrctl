# OpenStack Block 网关模板

适用于 OpenStack Block 云账号。资源发现和创建参数必须来自同一账号、区域和项目；
不要将 Huawei 或 Alibaba 参数照搬到 OpenStack。

## 1. 资源发现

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

用户选择精确项目、区域、可用区、镜像、规格和网络。网络与子网是不同资源，子网
必须从所选网络的候选中匹配。`DEFAULT_VOLUME_TYPE` 与 `__DEFAULT__` 不可互换；
同时存在 IPv4/IPv6 子网或多个默认卷类型时，先展示候选并询问，不静默代选。

## 2. 预览网关请求

先根据当前账号级 `--help` 核对参数。典型 Block 请求如下：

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
  --preview-request -o json
```

上述为已验证路径的典型参数；若当前帮助的必填项或字段不同，以当前账号帮助为准。
预览中核对项目、区域/可用区、镜像、规格、网络/子网、卷类型和系统盘大小。平台
可能自动填入与所选实例镜像不同的 boot-loader 镜像，需在确认摘要中说明。控制面
和数据面网络模式需明确展示；已验证路径默认 `floating_ip_without_proxy`，不要
把默认值套用到不匹配的版本。

用户确认预览后，去掉 `--preview-request` 执行一次。

## 3. 等待与核验

```bash
"$HYPERBDRCTL" cloud-sync-gateway wait --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

成功需核验精确网关 `status=available`、创建成功且在线。超时或结果不明时只读查询
原网关和任务，不重复创建。不得将网关认证材料写入消息、日志或 checkpoint。
