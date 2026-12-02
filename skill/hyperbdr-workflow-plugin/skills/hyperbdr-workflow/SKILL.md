---
name: hyperbdr-workflow
description: "在对话中编排 HyperBDR License 激活、源端主机注册、目标云与存储配置、boot-config、同步、容灾演练及清理注销。优先使用本机 hyperbdrctl，浏览器仅用于 CLI 不覆盖的登录或页面向导；每个阶段先发现和预览，再单独确认后执行外部变更。"
metadata:
  short-description: "对话式完成 HyperBDR 容灾流程"
---

# HyperBDR 对话式编排

运行要求与安装边界见 [`../../README.md`](../../README.md)。本插件没有安装后自动执行
钩子；加载后由宿主调用本技能开始引导。所有输入初始化脚本依赖 Node.js 22+。
Windows 不执行 Bash 初始化脚本，统一在插件根目录运行
`node scripts/init-private-input.js <类型>`；`environment`、`source`、`license`
分别对应登录、源端和激活文件，云端类型为下文的 provider 名称。
POSIX 的 `init-*.sh` 只是同一个初始化器的兼容入口。初始化失败时先解决错误，
不得退回要求用户在聊天发送凭据。

使用本技能把 HyperBDR 的多步操作保持在当前对话中完成。用户说“进入新手引导”或
首次启动时，必须逐字遵循
[`references/getting-started.md`](references/getting-started.md) 的七项入口菜单。
即使 endpoint、TLS 状态或登录会话已配置，也只能将它们作为菜单前的状态摘要，
不能替代菜单或隐藏“注册源端主机”。选项 2 专用于新主机注册，必须继续引导本机/
远程或本机、Agent 检查/安装和平台注册核验。选择本机时必须检测运行插件的当前
设备的 OS、版本和架构，再按检测结果路由 Linux 或 Windows Agent 流程；不能先问
用户“本机是 Linux 还是 Windows”。选项 7 才是完整流程。不要把菜单压缩成
“完整流程/已有源端/已有网关/只读”四项。
默认通过
`scripts/hyperbdrctl`（Windows 使用 `scripts/hyperbdrctl.ps1`）操作；入口会识别
当前系统和 CPU 架构，从 GitHub `oneprolabs/hyperbdrctl` 的最新正式 Release
下载、校验并检查对应 CLI（成功检查缓存 24 小时），然后使用独立的
用户配置目录（默认 `$HOME/.config/hyperbdr-tool`）与缓存目录，不影响
系统级 hyperbdrctl 或其他 CLI 的默认配置环境。入口 1“登录或切换
HyperBDR 服务环境”必须调用插件内的
[`hyperbdr-login`](../hyperbdr-login/SKILL.md) 技能；它负责环境选择、敏感信息模板、
页面登录/验证码、TLS 确认和隔离配置的只读核验。只有登录技能确认成功后，才能回到
本技能继续七项入口。CLI 没有覆盖的登录、验证码或页面向导由登录技能使用浏览器
处理，不得把登录逻辑简化成直接读取当前 endpoint。

**SaaS OAuth 边界：** 登录技能的 API Adapter 可携带 OAuth 会话调用已确认的
HyperBDR API，但不会注入旧 `hyperbdrctl`。只有当具体业务 API 的 method、请求体、
分页和响应 schema 已从官方契约确认后，才可通过 Adapter 执行该业务；未知契约不得
猜测。OAuth 下不可用的 CLI 操作应明确报告未接入，不得将 CLI 的未认证响应当作
OAuth 已验证结果。

**配置隔离规则：** 禁止修改 `system-level hyperbdrctl` 或其他 CLI 的默认配置，禁止对系统
CLI 执行 `config set`。切换环境时只使用技能副本的显式 `XDG_CONFIG_HOME`
（或 `scripts/hyperbdrctl` 的 `HYPERBDR_WORKFLOW_CONFIG_HOME`）和该配置目录中的
环境；华为云、阿里云及其他 provider 均遵守此规则。

## 强制交互协议

每个阶段都按以下顺序执行，不把多个写操作合并成一次无确认操作：

1. **Discover**：读取 CLI 帮助和当前状态，定位候选资源，使用 `-o json`。
2. **Plan**：用脱敏的 ID、名称、状态和将要改变的对象生成摘要。
3. **Confirm**：把本阶段的具体写操作、目标 ID、关键参数和风险列出，等待用户明确确认。
4. **Execute**：只执行已确认的命令；凭据通过安全输入或已有环境变量提供，不在消息中回显。
5. **Verify**：等待异步任务并重新读取精确资源，确认最终状态。
6. **Checkpoint**：记录无凭据的阶段结果、资源 ID、状态和下一步，不记录密钥或密码。

用户说“继续”时，只从最近一个已验证 checkpoint 继续。若上次提交结果不明确，
先只读查询，不重试创建、同步、演练、清理或注销。

## 运行前检查

- 新工作流的首条 CLI 命令前，在插件根目录执行
  `node scripts/cli-manager.js --new-workflow`，保存返回的 `lockFile` 绝对路径，
  每条入口命令都显式传入同一个 `HYPERBDR_WORKFLOW_CLI_LOCK`，并将路径记入
  checkpoint。恢复对话、进入登录技能和等待原任务时复用该锁，不重新创建。
  用户指定 `HYPERBDR_WORKFLOW_CLI` 时尊重本地覆盖，不触发下载，不在流程内改路径。
  不同工作流可采用新版本，但不删除旧版本/活跃锁；检查更新失败时展示缓存回退警告，
  不声称已是最新版本。损坏的流程锁须停止处理，不能自动解除后继续写操作。
  下载/并发锁及更新规则见 [`../../README.md`](../../README.md)。
- 先执行 `scripts/hyperbdrctl --version`、`config get`；首次配置时只读取
  `config set --help`，写入也只能写入技能专用配置目录。不要在对话中要求用户
  粘贴密码或密钥。
- 命令和参数以当前安装版本的 `--help` 为准。尤其是 provider-specific 的
  `cloud-account create`、`cloud-sync-gateway create`、`boot-config apply`；
  先带目标账号 ID 查看帮助，再准备最终请求。
- 查询优先 `-o json`，执行前优先使用 `--preview-request`。预览不是执行授权。
- 精确绑定资源 ID。名称只用于让用户选择，禁止按模糊名称批量变更。
- 不执行用户没有明确确认的云账号创建、云资源创建、主机注册、boot-config、
  同步、演练、清理、注销或删除。
- **任何清理或删除都必须先单独询问授权。** 先盘点并展示精确资源 ID、状态、
  依赖和可能影响，再等待用户后续明确确认；用户最初提出“清理/删除”不代替这次
  确认，不能在同一轮提问后立即执行。此规则覆盖验证主机清理、源主机注销、云同步
  网关、云账号及其他云资源删除。不同资源/阶段分别确认；`--force` 还需再次说明
  额外影响并取得单独确认。

## 阶段路由

按需阅读对应参考文档，不要一次加载全部细节：

- 登录或切换环境：[`../hyperbdr-login/SKILL.md`](../hyperbdr-login/SKILL.md)
- 新手准备清单、分阶段提问和完整流程入口：[`references/getting-started.md`](references/getting-started.md)
- 安装后环境、源主机和目标云的文件模板：[`templates/README.md`](../../templates/README.md)
- 连接、凭据边界和 CLI 初始化：[`references/cli-workflow.md`](references/cli-workflow.md)
- License 注册码、激活码文件和激活核验：[`references/cli-workflow.md`](references/cli-workflow.md)
- 源端站点和主机注册：[`references/source-host.md`](references/source-host.md)
- 目标云、阿里云/Huawei Block Storage 和依赖资源：[`references/target-cloud.md`](references/target-cloud.md)
- OpenStack Block 网关模板：[`references/openstack-block-gateway-template.md`](references/openstack-block-gateway-template.md)
- OpenStack Block boot-config 模板：[`references/openstack-block-boot-config-template.md`](references/openstack-block-boot-config-template.md)
- Huawei Block 网关模板：[`references/huawei-block-gateway-template.md`](references/huawei-block-gateway-template.md)
- Huawei Block boot-config 模板：[`references/huawei-block-boot-config-template.md`](references/huawei-block-boot-config-template.md)
- Huawei OBS Object Storage 模板与引导：[`references/huawei-object-storage-template.md`](references/huawei-object-storage-template.md)
- Huawei OBS / Alibaba OSS 简化逐轮对话：[`references/object-storage-onboarding.md`](references/object-storage-onboarding.md)
- 阿里云 Block 网关可复用模板：[`references/aliyun-block-gateway-template.md`](references/aliyun-block-gateway-template.md)
- 阿里云 Block 完整 boot-config 模板：[`references/aliyun-block-boot-config-template.md`](references/aliyun-block-boot-config-template.md)
- 阿里云 OSS Object Storage 模板与引导：[`references/aliyun-object-storage-template.md`](references/aliyun-object-storage-template.md)
- Custom S3-compatible Object Storage 模板与引导：[`references/custom-object-storage-template.md`](references/custom-object-storage-template.md)
- boot-config、同步、演练、清理和注销：[`references/dr-lifecycle.md`](references/dr-lifecycle.md)
- 对话消息、确认和 checkpoint 格式：[`references/conversation-protocol.md`](references/conversation-protocol.md)

每个云厂商的网关和 boot-config 必须使用对应独立模板；不得跨厂商复制参数。模板
都要求按账号动态查询资源、先预览、确认后执行，并验证每块源盘到目标存储池的映射。
通用文档中的资源发现示例不等于可执行的最小请求：区域/可用区、规格、镜像、
boot-loader 镜像、系统盘、卷类型/存储池、网络、子网、安全组、网络模式、恢复选项
和完整磁盘映射必须逐项解析并由用户确认。任何 `undefined`、空值或未解析的“默认”
都必须阻止创建、boot-config 和 Sync，直到当前账号的动态查询与预览补齐。

首次使用或用户不熟悉产品时，先按
[`references/getting-started.md`](references/getting-started.md) 进行范围确认和准备
清单引导。必须先展示入口菜单；用户选定后只询问该入口当前所需信息。不要在菜单
前一次性索取环境、源端和目标端信息，也不要要求用户一次填写全部资源 ID。用户
不知道参数时由技能动态查询，不能要求用户猜测或填写内部 ID。

用户从零开始并选择完整流程时，按顺序逐步询问：

1. 是否登录/连接测试环境；若是，选择环境并使用 `hyperbdr-login` 自动生成的私有
   配置文件填写用户名和密码。
2. 要注册哪台源主机，是本机还是远程；先运行 `scripts/init-source-input.sh` 自动
   创建权限为 `600` 的源端输入文件并返回路径，仅远程主机才询问 Linux/Windows 和连接方式。
   本机 OS/版本/架构由插件直接检测，不让用户手动猜。
3. 目标端选择 OpenStack、Huawei、Alibaba 或其他平台，以及 Block/Object 类型；
   选择厂商后立即运行初始化脚本生成私有认证文件，返回实际路径供用户填写。
   Alibaba OSS 使用 `aliyun-object` 模板，Huawei OBS 使用 `huawei-object` 模板；
   其他平台的 S3-compatible Object Storage 使用 `custom-object` 模板；按对应参考文档处理
   endpoint、区域、bucket、寻址和 TLS。阿里云 OSS 与华为云 OBS 只填写 Region 与 AK/SK，技能从当前
   OSS 目录解析技术字段，确认 Bucket 名称/模式与脱敏预览；缺失或覆盖需求再询问。
   区域、规格、镜像、
   网络、子网、安全组、卷类型和存储池通过交互式动态查询确认。

选择目标云后，必须自动运行
`skills/hyperbdr-workflow/scripts/init-cloud-input.sh <provider>` 创建对应的私有
配置文件，并把实际路径告诉用户。脚本可直接从插件内运行，不要求设置
`HYPERBDR_PLUGIN_ROOT`。默认文件位于
`${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/`，权限为 `600`；文件已存在时不得
覆盖。用户只填写认证信息并回复“已填写”，不得再要求用户手动复制模板或执行
`chmod`。插件目录内的 `.example` 文件只能是空模板，不能写入真实凭据。

测试环境可在用户明确确认后使用 `HYPERBDR_INSECURE=true` 或 `config set --insecure`。
必须同时展示当前 endpoint、这是跳过证书校验的测试连接，并明确禁止将该设置用于
生产环境；不得把跳过 TLS 验证作为全局默认或写入其他 CLI 配置。

每次登录或切换环境成功后，必须先按
[`references/cli-workflow.md`](references/cli-workflow.md) 读取完整分页 License 清单，
单独醒目展示有效/未过期总量、已用量、可用量和 7 天内到期提醒，再显示七项菜单。
余额为零时明确提示购买订阅并激活/添加 License；盘点失败时显示“暂无法核实”。
该登录盘点只读、不阻塞菜单、不执行购买或激活。额度不足以支持新增主机时，提示
购买/激活额外 License，或评估清理已同步主机资源；清理不保证释放 License，必须先
展示精确目标与影响并另行取得明确授权。不得将 `host detail license_valid` 单独作为
Sync 的本地阻断条件。

已有 OpenStack Block 云账号时，直接走
[`references/target-cloud.md`](references/target-cloud.md) 的“OpenStack Block
快速路径”：只询问资源选择，按资源发现、组合确认、请求预览、创建和核验推进。
不要重复索取认证，也不要把用户说“继续”解释为对未确认候选的自动选择。

Windows 源端需要安装 Agent 时，先读取
[`references/source-host.md`](references/source-host.md) 的 Agent 安装流程。
`hyperbdrctl agent install` 只生成当前平台的安装指导、下载链接或 Windows
安装命令，不代表已经远程安装；远程桌面、WinRM、文件传输和安装向导点击需要
用户提供并确认可用的远程执行方式。

配置或使用 WinRM 是独立的高权限主机变更，必须先向用户展示目标主机、控制端来源
地址、端口、网络配置和预期影响，单独取得明确授权；用户只说“继续”不能替代该授权。
未授权时只能做只读 `Test-WSMan`/网络检查。目标机尚未启用 WinRM 时，初始化脚本必须
通过目标机本地控制台、RDP 或已有受控管理通道执行，不能假设插件可以无通道远程开启。
授权后才可运行
[`scripts/configure-windows-winrm.ps1`](scripts/configure-windows-winrm.ps1)，且必须
显式传入 `-Authorized` 和受限的 `-RemoteAddress`；随后再使用 WinRM 安装脚本。
WinRM 配置授权不包含远程控制授权。建立 WinRM 会话、传输文件、执行命令、启动服务
或安装/卸载 Agent 前，必须再次说明目标主机、控制端、操作内容和影响，并取得单独
明确授权；远程安装脚本同样强制要求 `-Authorized`。

技能内提供了可审计的 WinRM 控制端模板：
[`scripts/install-windows-agent-winrm.ps1`](scripts/install-windows-agent-winrm.ps1)。
使用前先阅读源端参考文档并单独确认远程安装；脚本不会记录或回显凭据。

Linux 源端可使用技能内的 SSH 脚本做只读预检，或在明确确认后执行平台生成的
安装命令。脚本优先使用 SSH key/agent；用户明确要求时可用 `sshpass` 加
`--password-env` 作为密码兜底，密码不得出现在参数、日志或回复中：
[`scripts/install-linux-agent-ssh.sh`](scripts/install-linux-agent-ssh.sh)。
按源端参考文档执行完整决策链：先识别现有 Agent 与通信端点；已连接目标环境
且服务运行时只核验平台注册状态，不重复安装；已连接目标环境但服务停止时启动
现有服务；连接其他环境时先询问用户，只有明确同意才执行厂商卸载并安装目标
环境版本；没有 Agent 时获取当前环境安装命令，确认安装后执行。脚本要求 SSH
key/agent 和非交互 sudo；它不会自动卸载或覆盖 Agent。

License 不足或用户要求补充授权时，优先唤起浏览器进入当前 CLI 配置对应的 BDR
环境，打开 License 页面并直接打开“添加/购买 License”弹窗。先展示当前有效/可用
额度，再把页面交给用户选择产品、数量和期限。购买、支付或最终提交必须由用户在
页面确认；技能不得代替用户付款或提交不明确的订单。用户完成后回到 CLI 读取完整
分页 License 清单，返回购买/激活结果、License 类型、状态、总量、已使用量和可用量。

只有用户明确选择离线激活，或页面提供“导入激活码”路径时，才使用注册码和本地激活
文件流程。此时注册码可以返回给用户，但禁止让用户把激活码粘贴到对话中；激活码应
放入由 `scripts/init-license-input.sh` 自动创建的
`${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/license.activation`
（或用户通过 `HYPERBDR_ACTIVATION_FILE` 指定的路径），并在
单独确认后由 [`scripts/activate-license.sh`](scripts/activate-license.sh) 读取。
激活码不得写入回复、checkpoint、日志、命令输出或技能文档。

Windows/Linux 主机清理后重新接入时，先区分验证实例清理、源主机注销和 OS 内
Agent 卸载；按目标 endpoint 与服务状态决定复用、启动或在单独授权后卸载重装。
遵循 `references/source-host.md` 的精确主机核验和防重复注册流程。

同步是异步任务：提交后按精确 host ID 持续等待并轮询，直到平台报告终态；
任务未结束时向用户报告仍在进行并保留 checkpoint，不得宣称完成或重提同步。
同步成功后明确告知结果，并单独询问用户是否对哪些主机进行容灾演练；此前的
同步确认不构成演练授权。

演练提交前也必须执行与同步一致的 DR License 检查：读取完整分页清单，仅计入
有效、未过期的 DR License；逐台确认目标主机 License 有效。按已有效授权主机数
和未使用额度计算本次范围是否足够，不足时暂停并请用户补充 License 或明确选择
较小主机范围，不得静默缩小批次。详见演练生命周期参考。

容灾演练也是异步任务。提交后立即告知已受理，并按每台精确 host ID 持续轮询
原 boot task；运行期间及时报告状态/进度，成功或失败等任一终态都要立即通知用户。
等待超时、断连或结果不明确时，说明结果待确认，读取 detail/任务步骤后继续等待
同一任务；不得把超时当作成功或失败，也不得重复提交 boot。

演练结束后可继续执行验证主机清理：先告知目标主机和将删除的演练实例，取得本阶段
明确确认后，按精确 host ID 提交 `host clean`，持续监听原 clean task 并及时报告
进度和终态。完成后核验 `clean_done`、`is_clean=true` 且 `last_boot_instance` 为空。
清理只移除验证实例，不注销源端主机；不得把源主机仍在主机列表中判断为清理失败。
超时/断连时继续查询同一任务，不重提 clean。注销源主机属于独立阶段，必须另行确认。

用户另行确认注销后，按精确 host ID 执行 `host deregister`，持续监听原任务并及时
通知进度及成功/失败终态；超时后查询同一任务，不重复注销。最终刷新主机列表并核验
精确 ID 已移除。不得把 `host clean` 和 `host deregister` 合并或自动连续执行。

同步前先检查可用 DR License 和本次主机额度。额度足够时平台自动分配，不要求
用户手动提供 License；无可用额度或额度不足时停止并说明当前最多可同步几台，
请用户添加/购买 License 或选择本次主机范围。

## 浏览器 License 与兜底

License 不可用时，浏览器是默认的购买入口：读取 `config get` 得到的当前 BDR 地址，
进入 License 页面并打开添加/购买弹窗，将选择和支付动作交给用户。保持当前登录会话，
遵循登录技能的人工验证码和凭据规则。

除 License 购买外，浏览器只在以下情况使用：登录/验证码、页面向导没有 CLI 等价物、
或用户明确要求在控制台页面完成。
浏览器完成页面动作后，回到 CLI 做只读核验；若 CLI 与页面状态冲突，暂停并报告，
不要盲目重复提交。

## 结果和停止条件

每一阶段结束时报告：已确认的资源 ID、状态、实际执行的命令类别、下一阶段所需
信息。不得报告密钥、密码、Token、完整连接串或验证码。

以下情况必须停止并请求用户决定：候选资源不唯一、权限或参数不完整、状态处于
未知/中间态、出现外部错误但提交结果不确定、需要 `--force`、或动作会删除云资源。
