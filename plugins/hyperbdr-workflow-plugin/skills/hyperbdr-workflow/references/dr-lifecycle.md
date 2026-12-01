# boot-config、同步与演练生命周期

## boot-config

Alibaba Block 主机配置使用完整参数模板：
[`aliyun-block-boot-config-template.md`](aliyun-block-boot-config-template.md)；
Huawei Block 使用 [`huawei-block-boot-config-template.md`](huawei-block-boot-config-template.md)；
OpenStack Block 使用 [`openstack-block-boot-config-template.md`](openstack-block-boot-config-template.md)。
每个云厂商使用自己的模板，都必须先预览并核验逐盘映射，不能只提交账号和网关的
最小配置。

先读取主机现状、目标云依赖和账户特定帮助：

```bash
$HYPERBDRCTL boot-config get --id <host_id> -o json
$HYPERBDRCTL cloud-sync-gateway list \
  --cloud-account-id <cloud_account_id> -o json
$HYPERBDRCTL boot-config apply \
  --cloud-account-id <cloud_account_id> --help
```

按 `--help` 所需的 `--set` / `--set-json` 字段准备完整配置。至少核对并收集：
精确 host ID、目标 cloud account ID、网关/storage ID、目标区域和可用区、实例规格、
VPC/网络、子网、安全组、启动方式及系统盘/数据盘配置。具体字段与格式以当前
账号帮助和资源查询为准，不能只做最小配置，也不能从其他 provider/账号复制 ID。

完整配置还必须包含本次 provider 要求的卷类型/存储池、系统盘大小、镜像或
boot-loader 镜像、网络模式、恢复/启动选项，以及所有已注册源盘的目标映射。
这些值必须从当前账号和当前网关动态查询后逐项确认；“默认”必须解析成明确 ID 或
名称。预览或 `boot-config get` 出现 `undefined`、空字段、未解析的默认值、缺少
任一源盘映射或存储池不匹配时，停止，不进入 Sync。

磁盘映射必须基于 `host detail` 中当前主机的全部注册磁盘和网关可用存储池逐盘
确认。预览输出必须包含每个源盘到目标池/卷类型的映射；缺少任一磁盘映射、目标池
不匹配或配置字段未定义时，不执行 apply。对于已验证的 Huawei Block 命令路径，
`--volume-type-id` 必须传资源池类型名称（例如 `GPSSD`），而不是华为卷类型 UUID
或网关池 UUID；省略该字段可能让预览成功但不生成 `disk_volume_mapper`。这是此
CLI 路径的实测行为，其他版本/provider 仍需以动态帮助、资源结果和预览共同确认。

依据操作系统还要核实恢复选项（例如 Linux 自动修复/自动匹配、DHCP、驱动注入、
文件系统修复等）是否由该配置模型要求。不要盲目复制例子里的布尔值；读取当前
帮助和已有完整配置，对照预览逐项确认。

先预览，再向用户展示关键参数、完整磁盘映射及恢复选项，取得 boot-config 阶段
确认后执行：

```bash
$HYPERBDRCTL boot-config apply --id <host_id> \
  --cloud-account-id <cloud_account_id> \
  --preview-request ...
$HYPERBDRCTL boot-config get --id <host_id> -o json
```

apply 完成后重新读取 `boot-config get`，验证持久化配置的目标账号/网关、规格、
网络、安全组、启动与恢复选项，以及每块磁盘的完整映射；不能仅凭预览或命令退出
码认定配置已落地。保存 config ID 与脱敏结果作为 checkpoint。

### 各 provider 的 boot-config 模板

- Huawei Block：[`huawei-block-boot-config-template.md`](huawei-block-boot-config-template.md)
- OpenStack Block：[`openstack-block-boot-config-template.md`](openstack-block-boot-config-template.md)
- Alibaba Block：[`aliyun-block-boot-config-template.md`](aliyun-block-boot-config-template.md)

执行时必须先打开当前 provider 的独立模板，再结合当前版本 `boot-config apply
--help` 和实际资源结果生成完整预览。不得把 Huawei 的 `GPSSD`、OpenStack 的
`volume_type_id` 或 Alibaba 的 `cloud_essd` 互相套用；它们只是各自 provider
可能返回的值。所有源盘映射、启动盘、存储池/卷类型、系统盘、规格、网络、子网、
安全组和恢复选项都要在预览与持久化的 `boot-config get` 中逐项核验。

## 同步

如果同步前发现没有有效 License 或可用额度不足，先转到
[`cli-workflow.md`](cli-workflow.md) 的 License 页面购买流程：用当前 CLI 配置的
环境地址打开 BDR，进入 License 页面并打开添加/购买弹窗，由用户选择数量、期限并
完成购买/提交。购买核验完成前不要提交 Sync。若用户选择离线激活，再使用该文档的
注册码和本地激活文件备用流程；若用户暂不补充授权，则保留检查结果并停止。

同步前先做 License 额度预检，再确认 host ID、boot-config 已落地、目标依赖可用。
分页读取完整 License 列表，只统计适用于 DR、状态有效且未过期的 License 的
`unused` 数量；逐台读取目标 host detail，识别已经 `license_valid=true` 的主机。
本次需新授权数量为尚未有效授权的目标主机数。
本批最多可执行数量按 `min(目标主机数, 已有效授权的目标主机数 + 有效 DR License
未使用额度)` 计算。

```bash
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

- 没有有效 DR License 或可用额度为 0：不提交 Sync，告知用户需要添加/购买
  License 后再继续。
- 可用额度足以覆盖本次所有尚未授权主机：平台会自动分配 License，不要求用户
  手工提交 License；继续常规同步确认与提交。
- 可用额度大于 0 但不足：不自动挑选或提交部分主机。告知用户最多还能覆盖几台，
  请用户选择本次要同步的精确主机，或添加/购买 License 后再继续。

若 License 列表分页，必须读取全部页再汇总；不得把无效、过期或非 DR License
计入可用额度。

```bash
$HYPERBDRCTL host sync --id <host_id> -o json
$HYPERBDRCTL host wait --id <host_id> --operation sync \
  --include-steps -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

同步失败或超时先读取 detail 和 wait steps，不能在没有用户确认时重发。

### 等待、通知与演练交接

`host sync` 返回成功只表示提交已受理，不表示数据已同步完成。提交后为每个精确
host ID 持续调用 `host wait --operation sync --include-steps`，直到观察到终态；
同时按需读取 `host detail` 获取当前进度。异步任务仍运行时，向用户说明当前状态/
进度，并保存 host ID、task ID、最近进度和下一次查询动作的 checkpoint。

单次 `wait` 超时、连接中断或返回结果不确定时，先只读查询 `host detail` 和已有
任务步骤，再继续等待同一任务；绝不重新提交 Sync。只有终态成功才报告“同步完成”。
失败则报告平台错误和步骤证据，不进入演练。

所有目标主机同步成功后，向用户逐台报告结果，再询问是否进行容灾演练以及演练
主机范围。Sync 的确认不包含 `host boot` 授权；没有新的明确确认不得启动演练。

## 演练

演练前执行与 Sync 相同的 DR License 预检：分页读取完整 License 清单，只统计
适用于 DR、有效且未过期的 License 和 `unused` 额度；逐台读取本次演练主机的
detail，确认 `license_valid=true` 且绑定的 `license_id` 对应有效 License。已有效
授权的目标主机不重复计入新额度需求；未有效授权的主机数才是新增需求。

```bash
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

若任一目标主机 License 无效/过期，或有效未用额度不足以覆盖本次目标范围，
暂停所有演练提交，报告当前最多可演练的主机数，并请用户补充/购买 License 或
明确选择较小的主机范围；不得静默缩小批次。额度充足时不要求用户手动提供 License。

演练使用 `host boot`。默认可由 CLI 选择最新 snapshot；若用户指定快照，先从
`host snapshots` 读取并确认精确 ID：

```bash
$HYPERBDRCTL host snapshots --id <host_id> -o json
$HYPERBDRCTL host boot --id <host_id> \
  --snapshot-id <snapshot_id> --boot-instance-purpose drill -o json
$HYPERBDRCTL host wait --id <host_id> --operation boot \
  --include-steps -o json
$HYPERBDRCTL host detail --id <host_id> -o json
```

只有同步完成且演练参数已确认时才允许 boot。演练中的验证主机属于外部资源，
必须把云成本、网络和数据影响告知用户。

`host boot` 是异步任务。提交受理后立即告知用户，并对每台主机持续等待原 boot
任务，保存 host ID、task ID、最近状态/进度、最近查询时间和下一次只读查询动作。
运行期间及时向用户更新进度；成功、失败、停止或平台报告的其他终态都要立即通知，
同时给出主机名称、精确 ID、最终状态和可见错误摘要。

`wait` 超时、连接中断、无输出或状态不明确时，不能宣称演练成功/失败，也不能重发
`host boot`。先用 `host detail` 和 `host wait --include-steps` 查询同一任务，随后
继续轮询；任务仍运行时向用户说明仍在执行并保留 checkpoint。只有平台明确返回
终态才关闭监听。演练失败后不自动清理或注销验证主机，先通知用户并等待决定。

## 清理和注销

清理或注销前必须先向用户说明精确 host ID、将被移除的实例/登记及影响，并询问
是否授权；等待后续明确确认后再执行。用户最初提出清理请求不算此步骤的确认。
清理和注销分别授权，顺序不可颠倒：

1. 演练完成且用户单独确认清理验证实例：`host clean --id <host_id>`
2. 等待 clean 任务终态，并核验 `boot_status=clean_done`、`is_clean=true`、
   `last_boot_instance={}`
3. 用户另行单独确认注销源主机：`host deregister --id <host_id>`
4. 等待 deregister 完成，按精确 host ID 验证已不在已加载主机列表

```bash
$HYPERBDRCTL host clean --id <host_id> -o json
$HYPERBDRCTL host wait --id <host_id> --operation clean \
  --include-steps -o json
$HYPERBDRCTL host deregister --id <host_id> -o json
$HYPERBDRCTL host wait --id <host_id> --operation deregister \
  --include-steps -o json
```

`Cleaning`、`Deregistering` 等中间态不是成功。`--force` 只能在用户明确知道
影响并再次确认后使用。清理或注销结果未知时只读核验，不自动重试。

清理与注销是两个独立的授权阶段。`host clean` 删除的是演练验证实例，不会移除
源端主机记录；清理成功后主机仍出现在主机列表中是预期行为。提交 clean 后立即
告知用户已受理，按精确 host ID 持续等待原 clean task；运行中及时报告进度，
成功/失败/停止等终态都立即通知。超时、断连或无输出时标记结果待确认，查询
`host detail` 与原任务步骤后继续等待同一任务，禁止重复提交 clean。

```bash
$HYPERBDRCTL host detail --id <host_id> -o json
```

清理完成需核验 `boot_status=clean_done`、`is_clean=true` 且
`last_boot_instance` 为空对象。不要仅凭主机列表中仍有源端记录判定清理失败；
也不要在 clean 后自动执行 deregister。

### 注销源端主机

注销会移除 HyperBDR 中的源主机登记，是独立于验证实例清理的外部变更。仅当用户
已看到精确主机范围和移除影响，并在询问后明确授权时执行；提交后立即通知用户，并按 host ID 持续等待原
deregister task，报告运行进度及每种终态。超时、断连或无输出不是失败，先读取
任务状态/步骤后继续等待同一任务，禁止自动重提或加 `--force`。

```bash
$HYPERBDRCTL host deregister --id <host_id> -o json
$HYPERBDRCTL host wait --id <host_id> --operation deregister \
  --include-steps -o json
```

只有任务终态成功后才刷新主机列表；确认列表已加载且目标精确 host ID 不存在后，
才报告注销完成。若仍可见、列表未就绪或任务状态冲突，继续只读核验并报告，不重提。
