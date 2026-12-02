# 新手引导

面向第一次使用 HyperBDR、还不了解产品参数的用户。目标是通过对话逐步完成：

`登录环境 -> 注册源端主机 -> 添加目标云 -> 创建网关 -> boot-config -> Sync -> Drill`

每次只询问当前阶段需要的信息，不要求用户一次准备全部命令、资源 ID 或凭据。

## 开场

无论环境是否已经配置或连接成功，首次进入新手引导都必须显示下面这七个入口。
可以在菜单前简要摘要当前 endpoint、DR 场景和 TLS 状态，但不能用这些状态替代菜单，
不能隐藏、合并或改写“注册源端主机”入口，也不能把菜单缩减为四个选项。

```text
欢迎使用 HyperBDR 新手引导。

我可以帮助你：
1. 登录或切换 HyperBDR 服务环境
2. 注册源端主机（Linux/Windows Agent）
3. 添加目标云账号与网关
4. 从已有源端主机继续，进行容灾配置
5. 从已有目标网关继续
6. 只查看当前环境和资源
7. 开始完整容灾流程

请选择序号，或直接描述你要执行的操作。
```

选项 2 是从零注册源端的明确入口。先询问本机还是远程：

- 选择本机：直接检测运行插件的当前设备，不再询问 OS。读取系统名称、发行版或
  Windows 版本、版本号、CPU 架构、Agent 服务状态和磁盘；检测为 Linux 就进入
  Linux Agent 流程，检测为 Windows 就进入 Windows Agent 流程。
- 选择远程：再询问目标主机是 Linux 还是 Windows 及连接方式，然后执行对应远程
  预检和安装引导。

不得把选项 2 解释为只检查已经登记的主机。

选项 1 是独立的登录入口，不是“查看当前配置”。选择后必须先调用插件内
[`hyperbdr-login`](../../hyperbdr-login/SKILL.md)，完成 endpoint 选择、模板字段存在性
检查、必要的页面登录/验证码、TLS 风险确认和隔离 CLI 的只读核验。登录成功后再回到
本菜单；登录不会自动注册主机、创建网关或开始 Sync。

用户明确说“注册主机”“创建网关”或“开始同步”时可直接进入对应阶段；“先看看”
只执行 Discover，不创建、修改或删除资源。用户仅说“进入新手引导”时必须展示
上述完整七项菜单。

## 安装后的第一轮引导

插件安装完成后先告诉用户它支持：

- 连接可选的 HyperBDR 环境并隔离保存 CLI 配置；
- 注册本机或远程 Linux/Windows 源端，检查、安装、启动和核验 Agent；
- 创建 OpenStack、Huawei、Alibaba 的目标云账号和 Block/Object 网关；
- 完整资源发现、网关预览、boot-config、License、Sync、Drill、状态监听和清理。

先让用户选择入口，再只询问该入口当前需要的信息。不要在菜单出现前一次性询问
环境、源端、目标端三组问题：

### 从零开始

```text
1. 现在是否连接 HyperBDR 服务环境？请确认 endpoint，环境凭据是否已填入本地模板。
2. 要注册哪台源端主机？是本机还是远程？本机由插件检测 OS，远程再选择 Linux 或 Windows。
3. 目标端使用 OpenStack、Huawei 还是 Alibaba？使用 Block 还是 Object？
```

### 登录或切换环境

选择入口 1 后，不要直接复用当前会话或只执行 `config get`。先转交
`hyperbdr-login`，按下面顺序完成：

```text
1. 询问要连接的 HyperBDR 服务地址 URL。
2. 自动创建私有环境文件并告知具体路径，用户只需填写用户名和密码。
3. 询问是否为测试环境，并说明只有测试环境需要跳过 TLS 证书校验。
4. 必要时打开登录页面，由用户自行完成登录和验证码。
5. 使用插件专用配置执行只读查询，验证登录和服务地址一致。
6. 回到新手引导，重新显示七项入口供用户选择下一步。
```

### 注册源端主机

```text
请先确认源端主机：
1. 是本机还是远程主机？
2. 如果是远程主机，目标系统是 Linux 还是 Windows，连接方式是 SSH、WinRM、RDP
   还是已有运维通道？
3. 主机上是否可能已有其他 HyperBDR/Agent 程序？
```

然后运行 `skills/hyperbdr-workflow/scripts/init-source-input.sh`，自动创建权限为
`600` 的源端连接文件并告知实际路径。用户只填写该文件后回复“已填写”；不要要求
用户复制模板、设置权限，也不要让用户把密码、私钥或完整安装命令粘贴到对话中。
已有文件不覆盖。

选择本机时不要要求填写远程连接信息或手动选择 OS。先检测当前执行插件的设备：

```text
Windows:
  PowerShell 只读获取 Windows 产品名、版本/Build、系统类型和架构，
  查询 Agent 服务及磁盘。
Linux:
  读取 uname、/etc/os-release、架构、systemd Agent 服务及 lsblk 磁盘。
macOS 或其他系统:
  报告当前 OS/版本/架构；若 HyperBDR Agent 不支持该系统，停止安装并说明
  需要选择受支持的远程 Linux/Windows 主机。
```

展示检测到的 OS、版本和架构后，调用当前 BDR 环境的 `agent install -o json`，
只选择与检测结果匹配的 Agent 指引：

```text
Linux   -> Linux Agent 安装流程
Windows -> Windows Agent 安装流程
```

若插件当前运行在 Linux，而用户所说的“本机 Windows”实际指另一台 Windows 设备，
不得将 Linux 控制端当作 Windows 本机；说明当前检测到的执行设备，并请用户改选
远程 Windows 流程，或在目标 Windows 设备上运行插件后重新选择本机。版本或架构
不受支持、无法可靠识别，或 Agent 元数据没有精确匹配项时停止，不猜测安装包。
OS 检测本身是只读操作；安装、卸载、启动 Agent 服务和平台注册仍按源端流程分别
确认。

### 添加目标云

```text
目标云账号已经存在，还是需要创建？
目标云是 OpenStack、Huawei、Alibaba，还是其他 S3-compatible 平台？
存储类型是 Block 还是 Object？
```

选择厂商和存储类型后，技能必须立即运行插件内的
`skills/hyperbdr-workflow/scripts/init-cloud-input.sh <provider>`。例如 OpenStack
Block 类型使用各自云厂商的 `openstack-block`、`huawei-block` 或 `aliyun-block`，
Alibaba OSS Object Storage 使用 `aliyun-object`，Huawei OBS 使用 `huawei-object`，
其他平台的 Object Storage 使用 `custom-object`。
脚本自动在用户配置目录创建权限为 `600` 的私有认证文件，并返回真实路径；告诉用户
打开该文件填写后只回复“已填写”。不得要求用户手动复制模板、创建文件或设置权限。
已有文件不覆盖。Alibaba OSS 字段与完整创建流程见
[`aliyun-object-storage-template.md`](aliyun-object-storage-template.md)；
Huawei OBS 字段与完整创建流程见
[`huawei-object-storage-template.md`](huawei-object-storage-template.md)；其他平台
Object Storage 见 [`custom-object-storage-template.md`](custom-object-storage-template.md)；
阿里云 OSS 私密模板只收集 region 与 AK/SK；技能查询当前环境 OSS 目录解析技术字段，
用户确认 Bucket 名称/模式和最终脱敏预览，无须重复填写目录已提供的参数；
华为云 OBS 同样只填写 AK、SK、Region，是否创建新桶与桶名通过对话确认，
其余技术字段由当前环境目录解析并展示含 TLS 的脱敏预览；
两家云具体逐轮对话按
[`object-storage-onboarding.md`](object-storage-onboarding.md) 执行，不把目录可解析的
技术字段作为必答问题，不重复询问用户已提供的选择；
区域、规格、
镜像、网络等参数在查询后逐项确认。

## 凭据和模板

凭据不通过对话传递。技能从插件模板自动创建私有文件，用户只填写技能返回的文件：

- HyperBDR 环境：由 `hyperbdr-login` 自动创建并返回路径
- 源端连接：由 `init-source-input.sh` 自动创建并返回路径
- OpenStack Block：由 `init-cloud-input.sh openstack-block` 自动创建并返回路径
- Huawei Block：由 `init-cloud-input.sh huawei-block` 自动创建并返回路径
- Alibaba Block：由 `init-cloud-input.sh aliyun-block` 自动创建并返回路径
- Huawei OBS：由 `init-cloud-input.sh huawei-object` 自动创建并返回路径，仅填 AK、SK、Region
- Alibaba OSS：由 `init-cloud-input.sh aliyun-object` 自动创建并返回路径，仅填 Region、AK、SK
- 其他 S3-compatible 对象存储：由 `init-cloud-input.sh custom-object` 自动创建并返回路径

离线 License 激活时，运行 `init-license-input.sh` 自动创建空的
`license.activation` 文件（权限 `600`）；用户只把激活码写入该文件，不在对话中粘贴。

技能只读取用户明确指定的文件，或接收脱敏的字段存在性检查结果，不回显文件内容。
不保存密码、AK/SK、Token、私钥、激活码或签名下载链接。

## 环境连接

读取 CLI 的 `config get` 和连接状态，不能猜 endpoint，也不能修改 `system-level hyperbdrctl`
或其他 CLI 的默认配置。

只有用户明确确认 endpoint 是非生产测试环境，并明确授权跳过证书校验，才显示：

```text
当前连接将跳过 TLS 证书校验：<脱敏 endpoint>
这只允许用于非生产测试环境，生产环境必须保持证书校验。是否确认？
```

确认后仅对技能专用配置启用 `HYPERBDR_INSECURE=true` 或 `config set --insecure`。
未确认时保持 TLS 校验，证书错误不得自动绕过。

## 注册源端主机

先执行只读预检：

- 本机/远程、Linux/Windows、系统版本和架构；
- SSH、WinRM、RDP 或已有管理通道；
- Agent 服务状态、通信 endpoint 和 HyperBDR 注册状态；
- 要保护的磁盘范围和需要排除的磁盘。

本机模式下先检测正在运行插件的设备 OS、版本、架构和磁盘，由检测结果自动选择
Linux 或 Windows Agent 流程，不询问用户猜测操作系统。若插件运行于 Linux 而用户
实际想操作另一台 Windows 设备，切换到远程 Windows 流程或让用户在该 Windows
设备运行插件。远程 Windows 的 WinRM 配置授权和远程控制授权必须分开；远程 Linux
优先 SSH key，密码只通过私有环境变量兜底。

Agent 已连接当前环境且运行时，只核验服务和平台注册状态；已连接但停止时，单独
确认后启动。连接其他环境时，先展示 endpoint 和影响，询问是否卸载旧 Agent；确认
后才执行 Windows `DiskSync-Agent` 或 Linux `egisplus-agent` 的卸载和重装。没有
Agent 时获取当前环境安装指导，确认后执行。完成后核验服务、endpoint 和精确 host ID，
防止重复注册。

## 添加目标云和网关

先确认使用已有账号还是创建新账号。认证成功后按账号动态查询：

- 区域、项目/租户和可用区；
- 规格、镜像、boot-loader 镜像；
- 系统盘类型和大小、卷类型/存储池；
- 网络、子网、安全组；
- 控制面/数据面网络模式及其他厂商参数。

用户不知道参数时由技能查询候选，不默认使用列表第一项。网关创建遵循：

`Discover -> Plan -> 完整预览 -> 当前阶段确认 -> Create -> Wait -> Verify`

预览中的任何 `undefined`、空值、未解析的“默认”、缺少系统盘/卷类型/网络或依赖
不匹配，都必须停止，不能创建最小配置，也不能直接进入 Sync。每个云厂商使用自己
独立的网关模板和 boot-config 模板。

## boot-config 和 Sync

每次登录或切换环境成功后，必须在本菜单之前显示独立的 License 状态区块。完整
规则和文案见 [`cli-workflow.md`](cli-workflow.md)；不得把余额提示藏在普通登录摘要中。
额度不足以支持新增主机时，除购买/激活或添加 License 外，可以提示评估清理一台已
同步主机资源，但必须说明清理不保证释放额度，且任何清理都需另行授权。

boot-config 预览必须显示主机、账号、网关、区域/可用区、规格、镜像、系统盘、卷类型/
存储池、网络、子网、安全组、网络模式、恢复参数，以及每一块源盘到目标池的映射。
用户确认后执行 `boot-config apply`，再用 `boot-config get` 核验持久化结果。字段为空、
`undefined`、未解析或源盘未映射时停止。

boot-config 验证成功后，读取完整分页的有效、未过期 DR License，并核对主机绑定状态：

```text
当前有效可用 License：<数量>
本次计划同步主机：<数量>
已绑定主机：<数量>
```

License 不足时停止 Sync，告知最多可同步几台，并引导用户在当前 BDR 环境的 License
页面添加/购买，或明确缩小主机范围。额度足够后，展示精确主机范围和影响，单独询问
是否开始 Sync。提交后持续监听同一个 task；超时只查询原 task，不重复提交，并及时
通知每台主机的成功、失败或待确认状态。

## Drill 和收尾

只有 Sync 成功后才询问：

```text
同步已完成。是否进行容灾演练？
演练哪些主机？使用最新快照还是指定快照？
```

Drill 前再次检查 License、主机状态和快照。每台 Drill 任务独立监听，成功和失败都
及时通知；超时只恢复原 task，不重复提交。

演练完成后分别询问：

1. 是否清理明确列出的验证主机实例？
2. 是否注销明确列出的源端主机？

清理验证实例只移除演练资源，不注销源端。清理、注销、网关删除、云账号删除和
`--force` 都必须先展示精确对象、影响和依赖，并等待单独明确授权。

## 对话节奏和恢复

- 首轮只确认入口、环境、源端类型和目标云，不要求用户猜内部 ID。
- 用户不知道参数时先动态查询候选，再逐项让用户选择。
- 一次只问当前阶段缺少的信息，不把完整参数清单变成长表单。
- “继续”只推进最近一个已验证 checkpoint，不代表后续写操作授权。
- Sync 不授权 Drill，Drill 不授权清理或注销。
- 上次结果未知时先查询原 task/detail/list，不重复 create、apply、Sync、Drill、clean
  或 deregister。
- checkpoint 只保存阶段、脱敏名称、资源 ID、task ID、状态和下一只读动作，不保存
 任何敏感凭据。
