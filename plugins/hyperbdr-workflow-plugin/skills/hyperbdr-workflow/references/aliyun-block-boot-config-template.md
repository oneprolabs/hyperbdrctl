# 阿里云 Block boot-config 模板

适用于 `aliyun_bs` 账号下的 Alibaba Block 网关。命令参数以当前账号级
`boot-config apply --help` 为准；本模板明确列出已验证的完整 Alibaba Block
参数，不使用最小配置。所有 ID、区域、规格、网络和存储池都必须从当前环境和
同一账号实时读取，不得复制其他环境的值。

## 1. 读取主机、网关和动态帮助

```bash
"$HYPERBDRCTL" host detail --id <host_id> -o json
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id <cloud_account_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <gateway_id> -o json
"$HYPERBDRCTL" boot-config apply --cloud-account-id <cloud_account_id> --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> --help
```

核对目标账号类型为 Alibaba Block、精确网关 ID 和可用状态，并读取主机全部注册
磁盘及其启动盘标记。不要从网关 detail 输出复制认证字段。

## 2. 发现目标资源

若已有网关及其详情未包含 boot-config 所需资源 ID，使用同一 Alibaba 账号查询：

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

用用户选定的可用区、主机容量适配规格、网络/子网、安全组和卷类型。Alibaba
Block 已验证的卷类型示例为 `cloud_essd`；必须确认该类型存在于目标网关的实际
存储池中。不要把系统盘类型、云盘类型和网关存储池 ID 混为一谈。

## 3. 预览完整配置

已验证的 Alibaba Block 参数集合为 host、account、storage、region、zone、flavor、
volume type、network、subnet 和 security group。先按当前 help 核实这些选项仍受
支持且字段含义一致，然后执行预览：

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

`--region-id` 与 `--zone-id` 都要显式传入，即使网关创建时只使用 zone。规格、
卷类型、网络、子网和安全组也不可省略。其他 Linux/Windows 恢复 metadata 仅在
账号级帮助、现有完整配置或本次预览能够确认字段及值时添加；不要照搬其他主机的
OS 修复、驱动注入、DHCP 或启动模式选项。

逐项审阅预览中的目标环境和全部磁盘映射：当前主机每块已注册源盘都必须映射到
目标网关中存在且匹配所选卷类型的存储池；确认启动盘对应关系、规格容量、网络、
子网、安全组和恢复设置。任何磁盘遗漏、未定义字段、池类型不符或目标资源不明
时停止，不提交。

## 4. 用户确认、应用和持久化核验

向用户展示脱敏后的精确主机/目标资源、规格、卷类型、网络、安全组及完整逐盘映射，
取得本阶段单独确认后，使用相同参数去掉 `--preview-request` 执行一次。随后读取
保存配置：

```bash
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
```

只有在持久化配置与预览一致，账号、网关、region、zone、flavor、volume type、
network、subnet、security group 均已保存，且所有当前注册磁盘均映射正确时，才标记
`full-boot-config-verified` 并进入独立的 Sync License 预检。apply 结果不明时先
只读读取 `boot-config get`，不要盲目重复 apply。

## 已验证的参数值示例

曾验证成功的 Alibaba Block boot-config 使用 `ecs.c6.xlarge` 和 `cloud_essd`，
全部四块源盘映射至网关 ESSD 存储池。此处只记录参数类型和行为，不复用该操作的
主机、账号、网关或资源 ID；每次都要重新读取当前环境的真实资源。
