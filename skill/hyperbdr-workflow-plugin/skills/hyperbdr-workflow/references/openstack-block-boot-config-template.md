# OpenStack Block boot-config 模板

适用于 OpenStack Block 网关。不同 OpenStack 部署的区域、可用区、网络和恢复
metadata 可能不同；所有字段和值均以当前账号帮助、资源查询和预览为准。

## 1. 读取现状和发现

```bash
"$HYPERBDRCTL" host detail --id <host_id> -o json
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id <cloud_account_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <openstack_block_gateway_id> -o json
"$HYPERBDRCTL" boot-config apply --cloud-account-id <cloud_account_id> --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> --help
```

按当前 OpenStack 账号返回值发现并确认 region、compute zone、project、flavor、
network、subnet、security group 和 volume type。网关资源发现流程见
[`openstack-block-gateway-template.md`](openstack-block-gateway-template.md)。

## 2. 预览完整目标配置

根据账号级帮助确认以下完整目标字段是否由当前版本支持；不支持的字段不要强行传入，
缺失的必填项则按帮助补齐：

```bash
"$HYPERBDRCTL" boot-config apply \
  --id <host_id> \
  --cloud-account-id <cloud_account_id> \
  --storage-id <openstack_block_gateway_id> \
  --region-id <region_id> \
  --zone-id <zone_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --security-group-id <security_group_id> \
  --volume-type-id <volume_type_id> \
  --preview-request -o json
```

以上是参数模板，不代表所有 OpenStack 部署都支持同一组选项。先按
`boot-config apply --help` 调整到账号实际契约，再执行预览。其他系统恢复 metadata
只有在帮助、现有配置或预览能够证实时才添加。

检查所有已注册源盘到该网关实际存储池/卷类型的映射，逐盘核对启动盘、卷类型、
规格容量、区域/可用区、网络、子网、安全组和恢复选项。任何字段未定义、盘未映射
或池与卷类型不兼容时停止。

## 3. 确认、应用和核验

展示脱敏后的目标参数及逐盘映射，取得单独确认后，使用相同参数去掉
`--preview-request` 执行一次。随后核验持久化结果：

```bash
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
```

配置与预览一致且所有源盘映射完整后，才进入 Sync License 预检。提交结果不确定时
先只读读取 `boot-config get`，不得盲目重复 apply。
