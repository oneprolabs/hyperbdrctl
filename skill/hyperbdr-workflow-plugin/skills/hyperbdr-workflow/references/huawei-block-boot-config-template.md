# 华为云 Block boot-config 模板

适用于 Huawei Block Storage 网关。参数和资源必须属于当前配置环境、当前主机和
同一云账号；先读账号级帮助，不要只提交账号与网关的最小配置。

## 1. 读取现状与动态帮助

```bash
"$HYPERBDRCTL" host detail --id <host_id> -o json
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id <cloud_account_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <huawei_block_gateway_id> -o json
"$HYPERBDRCTL" boot-config apply --cloud-account-id <cloud_account_id> --help
```

核实主机注册磁盘、启动盘标记、目标账号、网关状态和可用存储池。需要补查资源时，
使用 [`huawei-block-gateway-template.md`](huawei-block-gateway-template.md) 对应账号
实时发现流程；boot-config 的 region 与 zone 均需明确。

## 2. 预览完整配置

账号级帮助要求 `--id`、`--cloud-account-id`、`--storage-id`。下面显式填写已验证
的完整目标参数，避免最小配置：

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

对已验证的 Huawei Block 命令路径，`--volume-type-id` 必须传目标网关实际存在的
存储池类型名称，例如 `GPSSD`；不可传云卷类型 UUID 或网关 pool UUID。省略此参数
可能使预览成功但不生成 `disk_volume_mapper`。其他版本或池类型仍须按动态帮助、
资源结果及预览共同确认，不能照抄 `GPSSD`。

其他 Linux/Windows 恢复 metadata 仅在当前帮助、现有完整配置或预览证实字段和值
后添加。检查所有已注册源盘到目标池/类型的映射，确认启动盘、规格、网络、子网、
安全组和恢复参数；任一磁盘缺映射或目标值未定义时停止。

## 3. 确认、应用与核验

向用户展示目标参数、恢复选项和全部逐盘映射，取得本阶段确认后，使用完全相同参数
去掉 `--preview-request` 执行一次，再读取持久化配置：

```bash
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
```

只有持久化配置与预览一致且所有当前注册磁盘映射正确，才标记
`full-boot-config-verified` 并进入独立的 Sync License 检查。结果不明时先读取配置，
不要盲目重复 apply。
