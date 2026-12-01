# 对话协议与 checkpoint

## 插件安装后首轮引导

插件安装完成或技能首次被调用时，先用简短消息说明能力：

```text
我可以引导你完成 HyperBDR 环境连接、源端 Linux/Windows 主机注册、
OpenStack/Huawei/Alibaba 目标云配置、boot-config、Sync、Drill 和清理。
```

随后必须展示 `getting-started.md` 中规定的完整七项菜单。已配置的 endpoint、登录
状态或 TLS 状态可以作为简短摘要，但不能跳过菜单或合并入口。选项 2 必须进入新的
源端主机注册流程；选项 7 才启动完整流程。只有用户明确提出具体操作时才可直接路由，
不能把“进入新手引导”解释成自动盘点后提供精简菜单。

不要在首轮索取密码、AK/SK、SSH 私钥或激活码正文。需要登录时由
`hyperbdr-login` 自动创建私有环境文件并返回实际路径，用户填写后只返回“已填写”
或脱敏的字段存在性校验结果。选择目标云时同样由
`init-cloud-input.sh` 自动创建对应的私有云认证文件并返回实际路径；不得让用户
手动复制模板或设置权限。
选择其他平台的 S3-compatible Object Storage 时使用
`init-cloud-input.sh custom-object`，并按
[`custom-object-storage-template.md`](custom-object-storage-template.md) 引导填写
endpoint、AK/SK、region、bucket mode/name、寻址方式和 TLS。
选择 Huawei OBS Object Storage 时使用 `init-cloud-input.sh huawei-object`，并按
[`huawei-object-storage-template.md`](huawei-object-storage-template.md) 引导：私密文件
只填写 AK、SK、Region；当前环境 OSS 目录解析认证地址、协议、寻址和 endpoint，
是否新建 Bucket 与桶名通过对话确认，最终展示含 TLS 的脱敏预览后单独确认提交。
选择 Alibaba OSS Object Storage 时使用 `init-cloud-input.sh aliyun-object`，并按
[`aliyun-object-storage-template.md`](aliyun-object-storage-template.md) 引导：私密文件
只填写 region 与 AK/SK；按当前环境 OSS 目录解析认证地址、协议、寻址和 endpoint，
对话确认 Bucket 名称/模式并展示最终脱敏预览。仅目录缺失、冲突或需覆盖时再询问技术字段。
Huawei OBS 与 Alibaba OSS 的逐轮话术、已填写信息复用、失败恢复与提交结果展示统一见
[`object-storage-onboarding.md`](object-storage-onboarding.md)。不得向用户展示原始凭据请求，
不得把“已填写”当作创建授权，创建成功也不自动开始 Sync 或 Drill。
注册源端时运行 `init-source-input.sh` 自动创建源端连接文件；离线 License 激活时
运行 `init-license-input.sh` 自动创建空的激活文件。两者都返回实际路径，用户只填写
文件后回复“已填写”，不得要求复制模板、设置权限或粘贴敏感内容。

### 入口 1：登录或切换 HyperBDR 环境

入口 1 必须转交插件内的 `hyperbdr-login` 技能，不得由工作流技能用当前
`config get` 结果代替登录。登录技能完成以下 checkpoint 后才交回主流程：

```text
login-target-selected
  -> environment-template-checked
  -> endpoint-confirmed
  -> tls-risk-confirmed (only when insecure is requested)
  -> browser-or-cli-auth-completed
  -> isolated-readonly-verified
  -> license-inventory-checked
  -> license-status-presented
  -> workflow-menu-returned
```

页面凭据、验证码和会话由用户在浏览器中完成；工作流只接收脱敏的结果。成功交接
后先单独醒目展示 License 盘点，再重新显示七项入口。完整读取所有分页；无法完整
读取时标记“暂无法核实”，不猜余额。登录本身不授权注册源端、创建网关、boot-config、
Sync、Drill、清理或注销。

### 测试环境 TLS checkpoint

```text
environment-template-ready
  -> endpoint-and-environment-confirmed
  -> insecure-tls-risk-displayed
  -> insecure-tls-authorized
  -> isolated-config-saved
  -> config-readonly-verified
```

只有 endpoint 被用户确认是非生产测试环境，并且用户明确确认“跳过 TLS 证书校验”
后，才能设置 `HYPERBDR_INSECURE=true` 或调用 `config set --insecure`。该设置只写入
技能专用配置目录；生产环境、其他 CLI 配置和未确认的环境保持证书校验。

### 本机源端 checkpoint

选择本机时，先检测运行插件的当前设备，不询问用户猜操作系统。读取 OS、发行版/
Windows 产品版本、Build、架构、Agent 服务、通信 endpoint 和磁盘，再按检测结果
分流：Linux 进入 Linux Agent 安装流程，Windows 进入 Windows Agent 安装流程。若
用户想操作的 Windows 设备不是当前运行插件的设备，转为远程 Windows 流程或要求在
目标 Windows 设备运行插件。安装、卸载、启动服务和注册主机仍需分别遵循现有授权
规则；不得把“本机”理解为可以跳过确认或自动注册。

## 首次收集

首次交互按 [`getting-started.md`](getting-started.md) 走新手引导。先展示完整七项
入口，再按用户所选阶段逐步收集信息。不要在菜单前询问多组流程参数：

- 当前阶段所需的 endpoint 或环境状态，不索取密码明文
- 若选择注册源端，先询问本机/远程；仅远程主机再询问操作系统和连接方式，本机由插件检测 OS/版本/架构
- 若选择添加目标云，再询问 provider、storage type 和账号是否已有

区域、规格、镜像、网络、磁盘和演练范围在对应阶段逐步收集；不要在首轮要求用户
提供内部资源 ID 或完整安装命令。

用户说“先看看”时只执行 Discover，不创建任何资源。

### 快速主流程 checkpoint

完整引导使用以下顺序。只读阶段完成后自动进入下一阶段；每个写阶段仍需自己的
确认，且下一阶段不能被前一阶段的确认隐式授权：

```text
environment-connected
  -> source-host-identified
  -> source-agent-verified
  -> cloud-account-ready
  -> gateway-verified
  -> full-boot-config-verified
  -> sync-license-preflight
  -> sync-terminal
  -> drill-license-preflight
  -> drill-terminal
  -> cleanup-or-deregister-choice
```

每个 checkpoint 至少保存当前阶段、脱敏对象、精确 ID、task ID（如有）、状态和
下一步只读动作。若写操作提交结果未知，停留在当前 checkpoint，先恢复原 task/
detail/list，不自动跳到下一阶段。

首轮不要要求用户提供内部资源 ID、完整安装命令或密码。用户不知道区域、规格、
镜像、卷类型、网络、子网或安全组时，先动态查询候选，再让用户选择明确值。
使用“已完成/待确认/需要用户提供”汇报阶段，不把 CLI 参数当成新手必须掌握的知识。

### Windows WinRM 授权 checkpoint

WinRM 相关操作分为两个互不替代的授权阶段：

```text
winrm-readonly-probe
  -> winrm-configuration-authorized
  -> winrm-configured-and-verified
  -> winrm-remote-control-authorized
  -> remote-session-command-or-file-transfer
  -> remote-operation-verified
```

启用/修改 WinRM 服务、监听器或防火墙规则前，必须说明目标主机、控制端来源、
5985/5986 端口、网络范围和影响并取得配置授权。WinRM 配置完成后，建立远程会话、
传输 Agent 包、执行安装/卸载命令、启动服务或修改文件还必须再次取得远程控制授权。
用户只说“继续”不能自动补齐任一授权。没有配置授权时只能做只读连通性检查；没有
远程控制授权时不得建立会话或发送命令。脚本参数 `-Authorized` 只表示用户已完成
当前对应阶段的明确确认，不得由技能隐式添加。

### Agent 清理后重新接入 checkpoint

Agent 清理/替换流程需记录下列无凭据状态，逐项推进，不把“重新添加”当成对卸载、
源主机注销或云端清理的授权：

```text
agent-target-confirmed
  -> existing-endpoint-and-service-checked
  -> existing-registration-checked
  -> uninstall-authorized (only when replacing/removing an existing Agent)
  -> old-agent-uninstalled
  -> target-agent-installed
  -> target-service-and-endpoint-verified
  -> host-discovered-or-exactly-registered
  -> full-boot-config-verified
  -> sync-license-preflight
```

checkpoint 保存主机 IP/脱敏名称、OS、目标 endpoint、服务状态、host ID（若存在）、
当前阶段及下一只读/写入动作；不得保存凭据、签名下载 URL 或完整安装命令。若 endpoint
不明、主机身份冲突、卸载/安装结果不确定或平台注册记录仍存在但状态不清，停在当前
阶段只读查证，不重装、不重复注册。Linux `egisplus-agent` 和 Windows
`DiskSync-Agent` 的卸载方式见 `references/source-host.md`；每个 Agent 卸载都需先
明确告知该主机和影响并获得用户确认。

### 清理与删除授权

任何清理/删除操作前，先只读盘点并给出精确资源 ID、名称、状态、依赖关系和可
预见影响，再明确询问是否授权。用户最初提出“清理掉/删除”仅表示目标意图，不
替代此处的确认；必须等待后续明确肯定答复，不能在同一轮提出确认后立即执行。
验证实例 clean、源主机 deregister、网关删除、云账号删除及其他云资源删除均适用。
不同对象或阶段分别确认；若要使用 `--force`，先说明额外影响并再次单独询问。

### License 页面购买 checkpoint

网页购买按以下状态推进：

```text
license-preflight-failed
  -> bdr-browser-opened
  -> license-page-opened
  -> purchase-dialog-opened
  -> purchase-confirmed-by-user
  -> purchase-submitted
  -> license-inventory-verified
```

技能只负责打开当前 BDR 环境的 License 添加/购买弹窗；购买、支付和订单提交必须
由用户在页面完成。订单提交后只读等待并核验，不重复创建订单。

### 离线 License 激活 checkpoint

离线 License 激活按以下状态推进：

```text
license-registration-read
  -> activation-methods-explained
  -> activation-file-detected
  -> activation-confirmed
  -> license-activation-submitted
  -> license-activation-verified
```

注册码可以记录在 checkpoint 中；激活码、激活文件内容、文件哈希、命令完整参数和
任何授权凭据都不能记录。`activation-file-detected` 只保存脱敏路径、文件存在/非空
和读取时间。`activation-confirmed` 必须是用户在看到当前环境和脱敏路径后的单独确认，
不能由“继续”或此前的同步/演练确认替代。

激活提交结果未知时，进入只读 `license list` 核验，不重复提交。核验需读取全部分页，
保存类型、状态、总量、已使用量、可用量和结果时间；最终回复不得包含激活码。

### 登录后 License 盘点 checkpoint

每次新登录或切换环境成功后，在显示入口菜单前执行，不因已有连接配置或先前环境的
检查结果而跳过：

```text
license-inventory-read
  -> all-pages-verified
  -> seven-day-expiry-evaluated
  -> license-status-presented
  -> workflow-menu-returned
```

仅统计适用 DR、有效且未过期的授权；已用量和可用量必须来自 CLI 明确字段。对到期
时间在当前时刻起 7 天内的 License 单独提醒提前准备续购/补充。缺少字段、分页不完整、
时间无法解析或口径有歧义时，对应值标记“无法确认”，不得推算。该盘点只读且不阻塞
菜单。

登录后必须将 License 状态作为独立区块，置于普通登录摘要和七项菜单之前：

```text
━━━━━━━━━━ License 状态 ━━━━━━━━━━
适用 DR 的有效 License：<数量/无法确认>
已用：<数量/无法确认>    可用：<数量/无法确认>
最近到期：<日期/未发现/无法确认>
<7 天内到期时：醒目提醒提前准备续购或补充 License>
<可用量为 0 时：醒目提示当前无可用 License；新增主机进行容灾前需购买订阅并激活，
或添加 License>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

当用户计划新增主机进行容灾且当前额度不足时，提示两条选择：购买订阅并激活/添加
License；或评估是否清理一台已同步主机资源。后者只是评估路径，不承诺必然释放额度；
清理前必须展示精确主机和资源、状态、依赖及影响，并另行取得明确授权。不得因额度
不足自动清理，也不得把清理授权合并到 License 提示中。

## 已有云账号的快速路径

如果 checkpoint 或当前会话已经确认云账号可用，不要再次询问认证信息。只收集
当前资源阶段缺少的选择：

- 区域、可用区和项目
- 网络、子网和必要的安全组
- 镜像、规格和系统盘大小
- 卷类型
- 控制面/数据面网络模式（有默认值时也要在预览摘要中展示）

所有选择必须落到当前账号动态查询返回的明确 ID/名称。不能把“默认”、返回列表
第一项、跨云同名资源或旧 checkpoint 中的 provider-specific 值当作已确认参数。
网关和 boot-config 预览若缺少规格、镜像/boot-loader 镜像、系统盘、卷类型/存储池、
网络、子网、安全组、网络模式、恢复参数或逐盘映射，必须停在 Discover/Plan 阶段
继续查询和询问；不得使用最小配置进入 Sync。

对 OpenStack Block，先按 `references/target-cloud.md` 的快速路径完成只读资源
发现，再一次性展示候选和待确认组合。网络与子网必须分别确认；“默认卷类型”
也必须落到明确的候选 ID 后才能进入预览。

## “继续”状态机

为每个目标云/网关流程维护以下无凭据 checkpoint。用户说“继续”只推进到下一
个未完成阶段，不重新执行已完成的写操作：

```text
cloud-account-ready
  -> resources-discovered
  -> resource-selection-confirmed
  -> gateway-previewed
  -> gateway-create-confirmed
  -> gateway-submitted
  -> gateway-verified
```

`gateway-submitted` 表示请求已发出但最终状态可能未知。恢复时先用精确网关 ID
执行 `detail`，再用账号范围 `list` 交叉核验；只有明确不存在且提交明确失败时
才允许重新规划。禁止因为 `wait` 超时、无输出、连接中断或会话重连而再次
`create`。

进入下一阶段前，checkpoint 至少包含阶段名、云账号 ID、资源/网关 ID、任务 ID、
状态和下一步；不得包含密码、密钥、`target:auth_cert`、`target:auth_key` 或
完整请求体。

网关和 boot-config checkpoint 还应记录已解析的 provider、区域/可用区、规格、
镜像、系统盘、卷类型/存储池、网络、子网、安全组、网络模式、恢复参数和完整磁盘
映射的脱敏摘要。若任何一项是空值、`undefined` 或未解析的默认值，checkpoint
不得推进到 `gateway-create-confirmed` 或 `full-boot-config-verified`。

异步 Sync 的 checkpoint 还应保存每台主机的精确 host ID、task ID、最近一次状态/
进度、最近查询时间和下次只读查询动作。`wait` 超时不代表任务失败或完成；恢复时
查询原任务并继续等待，禁止重新提交。Sync 终态成功后先向用户报告，再单独询问
是否授权对明确范围的主机执行 Drill；不得自动进入 `host boot`。

异步 Drill 也必须逐台保存精确 host ID、boot task ID、状态/进度、最近查询时间和
下次只读查询动作。提交受理后立即通知用户；运行期间及时更新，任一终态（成功、
失败、停止或其他平台终态）都立即报告。超时/断连时标记“结果待确认”，查询同一
任务并继续等待，不得重复 boot，也不得因失败自动清理或注销。
Drill checkpoint 还要记录完整分页 DR License 清单的有效未过期可用额度、已有效
授权的目标主机数、待新增授权数和本次请求主机数；额度不足时暂停整批并请求用户
补充 License 或明确选择主机范围。

清理验证实例是独立的异步阶段：先展示精确主机 ID、验证实例及清理影响，等待用户
明确确认后，再保存 clean
task ID、状态/进度、最近查询时间和下次只读查询动作。提交后及时报告进度和任一
终态；超时/断连时查询并继续等待同一任务，不重复 clean。完成后核验
`boot_status=clean_done`、`is_clean=true`、`last_boot_instance={}`；源主机仍注册
是预期状态。注销源端主机必须另行确认。

注销 checkpoint 需保存精确 host ID、deregister task ID、状态/进度、最近查询时间
及下次只读查询动作。先展示注销范围和移除登记的影响并等待用户明确授权后提交；
超时/断连时恢复同一任务，不自动
重提或使用 `--force`。任务成功后确认主机列表已加载/刷新，并核实精确 host ID
已移除；clean 与 deregister 不得作为单一未经分阶段确认的操作。

提交 Sync 前，checkpoint/计划摘要还应记录有效且未过期的 DR License 可用数量、
本次目标主机数、已有效授权主机数及尚需分配数量。额度充足时接受平台自动分配；
额度不足时停止提交并请用户选定可执行的主机范围或先补充 License，不得静默缩小
批次。

## 阶段确认模板

```text
阶段：<阶段名>
发现：<精确资源 ID、脱敏名称、当前状态>
将执行：<命令类别和关键参数>
不会执行：<未确认的后续动作>
影响：<云资源/主机/数据/成本>
请确认是否执行本阶段。
```

“好的”“继续”只授权当前摘要中的本阶段。用户改变目标后重新 Discover。

## 阶段完成模板

```text
已完成：<阶段>
核验：<最终状态和精确资源 ID>
checkpoint：<不含凭据的可续跑信息>
下一步：<下一阶段或需要用户选择的内容>
```

## 错误处理

区分三类结果：

- 明确失败：保留错误摘要，先修复输入或权限。
- 明确成功：重新读取资源并进入下一阶段。
- 提交结果未知：只读查询任务、detail、list；不重试破坏性动作。

候选冲突、状态不一致、接口返回未定义或需要删除资源时，暂停并让用户决定；即使
用户已提出删除目标，也必须先完成删除范围说明和单独授权确认。
