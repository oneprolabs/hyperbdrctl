# 目标云与存储

目标云阶段拆为“云账号、云端资源/同步网关、boot-config 依赖”三个可确认步骤。

## 完整参数门槛

本文件的通用规则适用于所有 provider，但不定义跨云通用的字段值。每个云厂商必须
使用自己的网关模板和 boot-config 模板；模板中的参数名、枚举和资源 ID 不能复制
到另一个 provider。

进入网关预览前，必须针对当前云账号动态查询并逐项确认：

- region、project/tenant（若该 provider 要求）和 availability zone
- gateway flavor/规格及其 CPU、内存、架构和容量约束
- gateway image、boot-loader image（若平台单独返回）和系统盘大小
- volume type/storage pool，以及系统盘和数据盘的容量约束
- VPC/network、subnet、地址族、控制面和数据面网络模式
- security group、防火墙或等价访问控制
- NAT、固定 IP、带宽及其他 provider-specific 网络参数
- 该 provider 要求的恢复、启动和磁盘映射参数

“默认”“第一个”“沿用上次”“与网络同名”都不是已解析的参数。必须把它们解析为
本次查询返回的明确 ID/名称，并在预览摘要中展示。候选不唯一、资源查询缺字段、
预览出现 `undefined`/空值、或系统盘类型与镜像未成对返回时，停止并重新查询，
不得创建，也不得用最小配置继续。

网关预览至少应能回显完整目标组合：账号、区域/项目、可用区、规格、镜像、系统盘
类型和大小、网络、子网、安全组、网络模式及 provider-specific 选项。创建成功后
必须用原任务、精确网关 ID 的 `detail`/`wait`，以及账号范围 `list` 交叉核验；不要
把网关 detail 中的认证材料写入对话、日志或 checkpoint。

## 云账号

先选择 storage type，再读取 provider-specific 帮助：

```bash
$HYPERBDRCTL cloud-account create --storage-type block --help
$HYPERBDRCTL cloud-account create --cloud-type huawei --storage-type block --help
```

华为 Block Storage 通常需要：

- `--cloud-type huawei`
- `--storage-type block`
- Access Key ID
- Access Key Secret
- region ID

这些是参数类别，不是让用户在对话中发送的凭据。当前版本具体 flag 以最后一条
`--help` 为准。创建前使用 `--preview-request`，确认后执行，随后：

```bash
$HYPERBDRCTL cloud-account list --storage-type block -o json
$HYPERBDRCTL cloud-account detail --id <cloud_account_id> -o json
$HYPERBDRCTL cloud-account wait --id <cloud_account_id> -o json
```

若账号创建命令未返回可等待的异步任务，仍必须用 detail/list 验证，不得假定成功。

## Block Storage 依赖

使用账号 ID 查看账户特定的同步网关参数，不硬编码字段：

```bash
$HYPERBDRCTL cloud-sync-gateway create \
  --cloud-account-id <cloud_account_id> --help
$HYPERBDRCTL cloud-sync-gateway list \
  --cloud-account-id <cloud_account_id> -o json
$HYPERBDRCTL cloud-sync-gateway create \
  --cloud-account-id <cloud_account_id> --preview-request ...
```

创建后使用返回的 gateway/storage ID 执行 `wait` 和 `detail`。若当前版本要求
先通过 `cloud-resource fetch` 选资源，先读取：

```bash
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> --help
```

### Huawei Block 网关参数与资源发现

完整操作模板见 [`huawei-block-gateway-template.md`](huawei-block-gateway-template.md)。
本节只保留发现规则和兼容性说明；执行时以独立模板和当前账号 `--help` 为准。
Huawei Block 网关创建前，先使用目标账号的动态帮助，并按帮助要求查询依赖资源；
不要把 OpenStack 参数模板照搬到 Huawei：

```bash
$HYPERBDRCTL cloud-sync-gateway create \
  --cloud-account-id <cloud_account_id> --help
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> --help
```

当前账号级帮助给出的 Huawei Block discovery 顺序和字段为：

```bash
# 1) 可用区
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --fetch-res zones -o json

# 2) 规格（按所选可用区和目标主机容量筛选）
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> \
  --fetch-res flavors \
  --purpose make_hg \
  --flavor-vcpus <vcpus> \
  --flavor-ram <ram_gib> -o json

# 3) 网关镜像与系统卷类型
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> \
  --flavor-id <flavor_id> \
  --purpose make_hg \
  --image_type=system \
  --fetch-res images,system_volume_types -o json

# 4) 网络和子网
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --zone-id <zone_id> \
  --fetch-res networks,subnets -o json
```

`system_volume_types` 是此网关场景的资源组名称；使用 `system_disk_types` 可能
返回成功但不包含系统盘类型。字段名、枚举和必填项仍以当前版本、当前账号的
`--help` 及资源查询结果为准。

### Alibaba Cloud Block 网关参数与资源发现

阿里云 Block 网关使用账号专属动态帮助。完整的发现、预览、提交、等待和核验
模板见 [`aliyun-block-gateway-template.md`](aliyun-block-gateway-template.md)。
网关创建后为主机配置阿里云 Block 时，使用
[`aliyun-block-boot-config-template.md`](aliyun-block-boot-config-template.md) 的完整模板，
不要沿用最小配置。
当前版本的必填项为账号、可用区、镜像、规格、网络、子网和系统盘类型；系统盘
大小可用 `--system-disk-size` 显式指定，默认是 40 GiB。控制面和数据面网络
模式、固定 IP、NAT、带宽等动态参数只能根据当前账号帮助、资源查询和用户确认
加入。资源 ID 不跨账号复用，提交前必须先生成并复核 `--preview-request`。

### Huawei Block 网关模板

Huawei Block 的完整字段、资源发现和执行模板见
[`huawei-block-gateway-template.md`](huawei-block-gateway-template.md)。本节不再维护
第二份命令模板，避免通用文档与厂商模板出现不一致。该流程的镜像与系统卷类型须
使用同一次 `--fetch-res images,system_volume_types` 返回并由用户确认的值；不能用
OpenStack 的 `volume_types`，也不能把网关池 UUID 当成卷类型。

创建完成后用原 task、精确 gateway ID 的 `detail` 和账号范围 `list` 核验最终状态。
不要把 detail 输出中的 `target:auth_cert`、`target:auth_key` 或其他网关认证值放入
聊天、checkpoint、日志或技能文档。

### 网关和云账号清理

删除网关或云账号前，先查询列表与精确资源详情，确认资源 ID、关联关系、使用量及
账号是否仍被其他网关/配置引用。向用户说明将删除的对象和影响并单独询问授权；
必须等到后续明确肯定答复后才执行，最初的清理请求不等于此项确认。先删除并核验
网关，再检查账号依赖计数归零后删除账号。不要使用 `--force`，除非已说明额外影响
并再次取得用户授权。提交结果未知时只读核验原资源/任务，不重复删除。

## OpenStack Block 快速路径

完整网关模板见 [`openstack-block-gateway-template.md`](openstack-block-gateway-template.md)，
boot-config 模板见 [`openstack-block-boot-config-template.md`](openstack-block-boot-config-template.md)。
本节只说明资源发现原则；创建时以独立模板和当前账号帮助为准，不得把资源发现结果
当成“最小配置”直接提交。

已有可用 OpenStack Block 云账号时，不重复询问账号认证信息，按以下顺序发现
资源：

### 1. 区域、可用区和项目

```bash
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --fetch-res regions,compute_zones,projects -o json
```

从本次结果取 `region.id`、`compute_zones[].id` 和 `projects[].id`。项目 ID
以资源查询结果为准，不混用云账号详情中的其他展示字段。

### 2. 规格、网络和镜像

```bash
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --fetch-res flavors,networks,images \
  --region-id <region_id> \
  --compute-zone-id <compute_zone_id> \
  --flavor-vcpus 2 --flavor-ram 4 -o json
```

按精确名称和 ID 让用户选择镜像、规格和网络，不按返回顺序自动选资源。
网络和子网是两层资源：先选择 `network_id`，再从该网络的 `subnet_ids` 中
选择实际 `subnet_id`。用户说“子网与网络同名”时，按返回的子网名称或 CIDR
匹配，不能把网络名称直接当作 subnet ID。

### 3. 卷类型、子网和安全组

```bash
$HYPERBDRCTL cloud-resource fetch \
  --cloud-account-id <cloud_account_id> \
  --fetch-res volume_types,subnets,security_groups \
  --region-id <region_id> \
  --compute-zone-id <compute_zone_id> \
  --network-id <network_id> -o json
```

`DEFAULT_VOLUME_TYPE` 和 `__DEFAULT__` 是不同卷类型。用户说“默认”时必须
展示候选名称和 ID 并确认；若同时有 IPv4/IPv6 子网，不能静默代选。

### 4. 预览云同步网关

完整参数组合必须以
[`openstack-block-gateway-template.md`](openstack-block-gateway-template.md) 为准。
下面的资源发现不会替代项目、引导方式、boot-loader 镜像、系统盘大小、网络模式、
安全组和块存储可用区等必填项确认。

先读取当前账号特定帮助：

```bash
$HYPERBDRCTL cloud-sync-gateway create \
  --cloud-account-id <cloud_account_id> --help
```

只有所有字段都已从本次账号动态查询并由用户确认后，才生成预览请求。典型请求的
核心参数如下，实际参数以当前帮助和独立模板为准：

```bash
$HYPERBDRCTL cloud-sync-gateway create \
  --cloud-account-id <cloud_account_id> \
  --project-id <project_id> \
  --region-id <region_id> \
  --compute-zone-id <compute_zone_id> \
  --image-id <image_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --volume-type-id <volume_type_id> \
  --system-disk-size 50 \
  --block-store-zone-id <block_store_zone_id> \
  --project-domain-id <project_domain_id> \
  --boot-types-id boot_from_volume \
  --preview-request -o json
```

默认控制面和数据面网络为 `floating_ip_without_proxy`。预览时检查目标镜像、
自动填充的引导加载器镜像、网络/子网/卷类型、区域/项目以及系统盘大小。
`boot_loader_image_id` 可能与用户选择的 `image_id` 不同，必须在确认摘要中说明。

### 5. 创建和核验

用户确认预览后去掉 `--preview-request` 执行，保存 `storage.uuid` 和任务 ID：

```bash
$HYPERBDRCTL cloud-sync-gateway wait --id <storage_id> -o json
$HYPERBDRCTL cloud-sync-gateway detail --id <storage_id> -o json
$HYPERBDRCTL cloud-sync-gateway list \
  --cloud-account-id <cloud_account_id> -o json
```

成功必须核验 `status=available`、显示状态为创建成功，以及 `online=1` 或在线。
若 `wait` 长时间无输出、超时或连接中断，不重试创建，改用 `detail` 和 `list`
交叉核验；资源已存在时只继续等待或报告状态。

checkpoint 只保存账号 ID、网关 ID、任务 ID、状态和下一阶段，禁止保存网关
`target:auth_cert`、`target:auth_key`、完整请求体或任何密码。

## Object Storage 分支

Object Storage 使用 `oss` 资源而不是 Block Storage 的同步网关。先执行
`oss catalog`、`oss buckets --help` 和 `oss create --help`，确认 bucket、endpoint、
region 与 provider，再预览和创建。不要把 object 的字段混用于 block。

对于其他平台或自建 S3-compatible 服务，使用
[`custom-object-storage-template.md`](custom-object-storage-template.md)。
用户选择 custom Object Storage 后，运行
`skills/hyperbdr-workflow/scripts/init-cloud-input.sh custom-object` 自动生成权限为
`600` 的本地认证文件并告知实际路径。引导用户填写 AK/SK、认证地址、区域、协议、
bucket 寻址方式、TLS、新建/已有 bucket、bucket 名称及公网/内网 endpoint；不得要求
用户把文件或密钥粘贴到对话。

custom provider 不传 `--provider`，由 CLI 默认识别为 `custom`。所有字段必须从用户
填写文件明确读取，不得把 endpoint scheme、TLS 或寻址方式互相推断。Bucket 探测如遇
授权错误必须停止；如遇 TLS/endpoint 格式错误，不得静默改写地址，应先向用户说明并
确认服务实际协议，再生成脱敏预览。创建提交需要独立确认。之后等待原 task，并用精确
storage ID 核验状态、bucket、region、TLS、endpoint 和 storage pool；未知结果不得
重复提交。

Huawei OBS 使用独立 provider `huaweicloud`，不得套用 Huawei Block 的账号模板，
也不得把它路由成 generic custom。运行
`skills/hyperbdr-workflow/scripts/init-cloud-input.sh huawei-object` 自动生成权限为
`600` 的本地文件；字段、交互、预览、确认和核验流程见
[`huawei-object-storage-template.md`](huawei-object-storage-template.md)。
Huawei OBS 私密模板只填写 AK、SK、Region。通过当前环境
`oss catalog --provider huaweicloud` 精确匹配 Region 并取得认证地址、协议、寻址和
endpoint；不从域名猜测，不要求用户重复填写。是否新建 Bucket 与准确桶名在对话中确认，
展示含 TLS 的脱敏预览后再取得提交授权。旧私密文件保留但不能将旧字段当作新选择；
显式 endpoint 等覆盖与目录冲突时须单独确认。详见独立华为云 OBS 引导。

Alibaba OSS 使用独立 provider `aliyun`，不得套用 Alibaba Block 或 generic
Custom S3 模板。运行
`skills/hyperbdr-workflow/scripts/init-cloud-input.sh aliyun-object` 创建权限为
`600` 的私有文件，仅填写 region 与 AK/SK。按
[`aliyun-object-storage-template.md`](aliyun-object-storage-template.md) 精确查询当前环境的
OSS 地域目录，获取认证地址、协议、寻址与 endpoint；Bucket 名称和模式在对话中确认。
展示脱敏预览中的最终 TLS 等配置，不要求用户重复填写目录已提供的字段；冲突或覆盖需求再询问。

## 资源选择原则

目标区域、磁盘类型、网络、子网、安全组和实例规格属于高影响参数。若候选资源
超过一个，列出脱敏选项让用户选择；不自动选择“第一个”或当前默认资源。
