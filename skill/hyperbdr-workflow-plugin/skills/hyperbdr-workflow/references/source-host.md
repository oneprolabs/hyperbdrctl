# 源端站点与主机

## 本机源端流程

用户选择“本机”时，不需要 SSH、WinRM 或 RDP 凭据。先在当前执行插件的机器上只读
检测操作系统和版本；不得再问用户本机是 Linux 还是 Windows：

```bash
uname -s
uname -m
cat /etc/os-release 2>/dev/null || true
systemctl list-units --type=service 2>/dev/null | rg -i 'egisplus|hyper|agent'
lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS
```

在 Windows 执行环境使用 PowerShell 只读查询 Windows 产品名、版本/Build、系统类型
和架构、Agent 服务及磁盘。不得从 Linux/macOS 上以“本机 Windows”名义执行 Windows
安装流程。

将检测到的 OS/版本/架构展示给用户，然后从当前已登录 BDR 环境执行
`agent install -o json`，只选择精确匹配的安装指导：

- 检测到受支持 Linux：进入下方 Linux Agent 安装流程。
- 检测到受支持 Windows：进入下方 Windows Agent 安装流程。
- OS、版本或架构不支持/无法确认，或没有匹配的 Agent 指导：停止并说明原因，不
  猜测下载包或安装参数。

若当前运行插件的设备是 Linux，而用户希望处理另一台 Windows 主机，将其改走远程
Windows 流程（WinRM 配置与远程控制分别授权），或让用户在目标 Windows 机器运行
插件后重新选择“本机”。检测结果必须先展示给用户。安装、卸载、启动服务和平台注册
仍需分别遵循对应授权规则；本机身份不会自动授权写入系统或注册平台。

安装完成后核验 Agent 服务、目标 endpoint、主机列表和磁盘范围。若已有 Agent，
先按下面的 endpoint 分支判断复用、启动或授权卸载重装，不能直接覆盖。

## Windows Agent 安装

在注册 Windows 源端主机前，先确认主机版本、管理员权限、网络连通性以及用户
允许采用的远程方式（例如 RDP、WinRM 或已有运维工具）。`hyperbdrctl` 当前有
Agent 指导命令：

```bash
$HYPERBDRCTL agent install
$HYPERBDRCTL agent install -o json
$HYPERBDRCTL agent install --help
```

该命令的作用是从当前 HyperBDR 环境读取 Agent 安装元数据，通常包含：

- Windows 稳定版和 Beta 版下载入口
- 按 Windows 版本区分的离线安装包链接
- `Windows_install_cmd` 类型的下载并执行指导

它**不会**自动登录 Windows、远程传文件、点击 MSI/EXE 安装向导，也不会替
用户启动 Windows 服务。不要把输出中的带签名下载 URL 写入 checkpoint、日志
或回复；需要使用时只在当前受控安装步骤中传递。

### 路径 A：Windows 安装命令

适用于用户允许在 Windows 主机上执行命令的情况：

1. 在 HyperBDR CLI 中执行 `agent install`，选择与 Windows 版本匹配的
   `Windows_install_cmd` 指导。
2. 通过用户确认的远程方式进入目标 Windows 主机。
3. 在管理员 PowerShell/cmd 中下载并执行平台生成的 `.bat` 安装命令。
4. 按安装程序提示完成每一步；涉及驱动、重启、网络或安全软件放行时暂停并
   请求用户确认。
5. 安装结束后，在 Windows 主机上确认 Agent 服务已启动并设置为自动启动。服务
   的显示名/服务名以安装输出或系统服务列表为准，不要猜固定名称。

### 已有 Windows Agent：目标环境核验与替换

对清理后重新接入或疑似已安装 Agent 的 Windows 主机，先只读识别 Agent 服务、
运行状态和当前通信的 HyperBDR endpoint，再按精确主机身份查询目标环境的
`host list/detail`。不能仅凭“服务存在”判断它连接到目标环境，也不能仅凭主机名
相似认定已注册。

- Endpoint 已是目标环境且服务运行：不卸载、不重装。检查目标 HyperBDR 是否已有
  对应源主机记录；已存在则报告已注册并继续核对配置，未出现则排查网络、证书、
  Agent 日志和注册状态。
- Endpoint 是目标环境但服务停止：启动已识别的 Agent 服务，核验服务运行和目标
  环境通信；不要重装。
- Endpoint 指向其他环境：停止并告知用户发现的 endpoint、服务状态和替换影响。
  只有用户针对该 Windows 主机明确授权卸载后，才执行厂商卸载程序
  `C:\Program Files (x86)\DiskSync-Agent\uninst.exe`；等待卸载完成并确认旧服务已
  移除，再从目标 HyperBDR 获取新的 `agent install` 指导并安装。不要静默覆盖。
- Endpoint 无法识别、发现多个 Agent 服务或卸载结果不明确：停止并先澄清，不猜测。

卸载、重装、启动服务是不同的主机变更；先说明精确主机、旧 endpoint、目标 endpoint
和预期影响。Agent 替换授权不等于允许清理云端验证实例或注销 HyperBDR 中的源主机；
这些资源清理/注销仍须分别提前询问并确认。

### 路径 B：Windows 离线包

适用于用户需要先下载、审计或通过文件传输安装包的情况：

1. 从 `agent install` 选择精确 Windows 版本的稳定版或 Beta 版下载入口。
2. 在受控环境下载并校验文件来源；通过用户确认的远程方式传到目标主机。
3. 解压到临时目录并运行其中的安装程序，按向导完成安装。
4. 安装结束后确认 Agent 服务已启动、自动启动配置和 HyperBDR 连通性。
5. 清理临时压缩包/目录前先确认不再需要安装日志；不要删除可能用于诊断的
   日志或驱动文件。

### WinRM 控制端模板

#### WinRM 配置授权

启用或修改 WinRM 前必须单独向用户确认。确认内容至少包括目标主机、控制端来源
地址、HTTP 5985 端口、网络配置文件和影响范围。未确认时只做只读探测：

```powershell
Test-WSMan -ComputerName 192.0.2.20
Test-NetConnection 192.0.2.20 -Port 5985
```

目标机未启用 WinRM 时，下面的初始化脚本必须在目标机本地管理员 PowerShell、
RDP 或已有受控管理通道中运行；它不能在 WinRM 尚未存在时从远端自动启动连接。
脚本要求显式 `-Authorized`，并默认只允许 Domain/Private 网络配置文件：

```powershell
.\configure-windows-winrm.ps1 `
  -Authorized `
  -RemoteAddress '192.0.2.10/32'
```

`-AllowPublicProfile` 会把规则扩展到 Public 网络配置文件，必须另行说明风险并
单独确认；不要把 5985 暴露到公网。当前脚本配置 HTTP WinRM，生产环境应优先使用
受信任证书的 HTTPS 5986，并按组织安全策略配置证书和监听器。

#### Agent 远程安装

技能提供 `scripts/install-windows-agent-winrm.ps1`。它运行在管理员 Windows
 PowerShell 控制端，通过 `New-PSSession`/`Invoke-Command` 执行远程安装。即使 WinRM
 已经配置完成，也必须为本次远程控制/安装单独取得用户授权；脚本强制要求
 `-Authorized`，未传入时不会建立会话、传输文件或执行命令：

命令模式（把 `agent install -o json` 返回的 `Windows_install_cmd` 内容作为
参数传入）：

```powershell
$cred = Get-Credential
.\install-windows-agent-winrm.ps1 `
  -Authorized `
  -ComputerName 192.0.2.20 `
  -Credential $cred `
  -ExpectedEndpoint 'https://bdr.example.com:10443' `
  -ConfigPath 'C:\ProgramData\HyperBDR\agent.conf' `
  -InstallCommand '<platform-generated-bat-content>' `
  -UseSSL
```

离线 ZIP 模式：

```powershell
$cred = Get-Credential
.\install-windows-agent-winrm.ps1 `
  -Authorized `
  -ComputerName 192.0.2.20 `
  -Credential $cred `
  -ExpectedEndpoint 'https://bdr.example.com:10443' `
  -ConfigPath 'C:\ProgramData\HyperBDR\agent.conf' `
  -PackagePath .\agent.zip `
  -InstallerRelativePath 'agent\setup.exe' `
  -InstallerArguments '/quiet /norestart' `
  -ServiceName 'ActualServiceName' `
  -UseSSL
```

`-ExpectedEndpoint` 必填，`-ConfigPath` 在 endpoint 不出现在服务命令行时也必须
填写。脚本会先校验已有服务确实连接目标环境；如果连接其他环境或无法确认，
不会启动、覆盖或重装，必须单独授权并使用厂商卸载流程。目标服务已运行则不重复
安装，已停止则只启动；安装后要求精确识别到一个 Agent 服务并确认 `Running` 和
目标 endpoint。`-InstallerArguments` 只在厂商安装程序明确支持时填写；不能假定
所有 EXE 都支持 `/quiet`。如果自动匹配到多个服务，必须用 `-ServiceName` 重跑，
不能按第一个服务操作。

该模板不会绕过安装向导，也不会模拟“下一步”点击。命令模式要求平台生成的
批处理本身可无人值守；离线模式要求安装程序支持可用的静默参数。若只能使用
图形化向导，应改用 RDP/交互式计划任务，并把 UI 安装作为单独的人工确认步骤。
WinRM 安装成功后仍需回到 HyperBDR 只读确认主机出现。

两条路径都必须以“服务运行且平台可发现主机”为安装完成条件。CLI 当前没有
`agent install --host <windows-host>`、RDP/WinRM 执行、安装向导自动点击或
服务启动子命令。服务状态可在 Windows 上用“服务”管理器或 PowerShell 查询，
但具体服务名必须从目标机实际安装结果确认。

安装命令执行完成后，回到 HyperBDR 只读核验：

```bash
$HYPERBDRCTL host list -o json
$HYPERBDRCTL production-site list -o json
```

如果 Agent 尚未出现在列表中，先检查 Windows 服务、主机到 HyperBDR 的网络、
证书/代理和安装日志；不要重复执行安装命令或重复注册。

## Linux Agent 安装

Linux 当前使用技能内的控制端脚本
[`../scripts/install-linux-agent-ssh.sh`](../scripts/install-linux-agent-ssh.sh)。
它适用于支持 systemd 的 Linux 主机，优先使用 SSH key/agent；没有密钥时可在控制端
安装 `sshpass` 后通过 `--password-env` 使用密码认证。远端账号仍需配置非交互
`sudo -n`。脚本不打印或保存 SSH 密码。

### 标准决策流程

1. 确认目标 HyperBDR 环境与主机 IP/SSH 用户。只在用户提供的主机上执行，不猜
   账号、端点或安装参数。
2. 从当前 CLI 读取安装指导：

   ```bash
   $HYPERBDRCTL agent install -o json
   ```

   按 Linux 发行版和架构选择匹配的指导。签名下载 URL 和完整安装命令只在当前
   安装步骤中使用，不写入对话、日志、shell 历史或 checkpoint。
3. 运行脚本只读预检，记录发行版、架构、服务名、服务状态和检测到的端点；不要
   输出或保存凭据。
4. 按预检结果分流：
   - `TARGET` 且 `active`：不重装、不重启；用 HyperBDR `host list/detail` 按
     IP、名称和精确 host ID 核验是否已注册。已登记则报告现有 Agent，未登记则
     排查通信/注册状态，不重复安装。
   - `TARGET` 但服务未运行：只启动已识别的现有服务，再检查服务为 `active`、
     端点仍匹配目标环境，并核验平台是否已发现主机。
   - `OTHER`：停止并向用户说明发现的 Agent 连接其他环境，询问是否卸载并切换。
     用户未明确同意时停止；同意后按下文厂商卸载步骤执行，再重新预检并安装。
   - `NO_AGENT`：确认用户授权安装目标环境 Agent 后，使用本环境当前生成的 Linux
     安装命令执行安装。
   - `UNKNOWN_ENDPOINT`、`AMBIGUOUS`、`UNMANAGED_AGENT` 或 `UNSUPPORTED`：停止，
     先人工识别服务/端点或处理平台兼容性，不猜测、不覆盖。
5. 安装后重新检查服务状态、通信端点和 HyperBDR 主机列表。三项分别记录；不能
   以“安装命令执行过”单独判定安装成功。

脚本默认只读。安装命令经标准输入传入 `--install`；避免将命令放入参数、shell
历史或调试日志。`--install` 遇到目标环境已有但停止的服务时只启动该服务，不会
重新安装；遇到无 Agent 时才执行标准输入中的安装命令。

### 替换已有 Agent

将 `egisplus-agent` 和 `hyper-exporter-agent` 相关 systemd 服务都视为已有 Linux
Agent。端点可从服务启动配置或 `/usr/local/hyper_exporter/.setup_done` 识别。
发现已有服务后，先向用户说明已识别的端点和服务状态，并询问是否卸载原 Agent
后改装目标环境；用户不同意或未明确答复时停止，不启动、覆盖或卸载服务。

用户明确同意替换后，按厂商流程执行：

```bash
cd /var/lib/egisplus-agent/
./uninstall_agent.sh
```

卸载会删除 Agent 程序数据/日志，并在 Ubuntu 上清除 Agent、`partclone`、
`dattobd`、`datto-utils` 包。等待卸载脚本正常结束后，重新获取目标 HyperBDR
环境当前生成的安装指导，再安装并核验服务和端点；不要用手工包删除代替厂商卸载。
卸载失败、目录/脚本不存在或结果不明确时停止，不要继续覆盖安装。

先通过技能副本的 `agent install -o json` 获取当前目标环境的 Linux 安装指导。
签名下载 URL 是短期敏感数据，只在当前安装步骤内传递，不写入命令日志、checkpoint
或回复。先仅预检：

```bash
./install-linux-agent-ssh.sh \
  --target ops@192.0.2.30 \
  --endpoint https://hyperbdr.example.com:10443
```

密码兜底时，密码只放在当前进程环境中，不放入命令参数：

```bash
export HYPERBDR_SSH_PASSWORD='<password>'
./install-linux-agent-ssh.sh \
  --target ops@192.0.2.30 \
  --endpoint https://hyperbdr.example.com:10443 \
  --password-env HYPERBDR_SSH_PASSWORD
unset HYPERBDR_SSH_PASSWORD
```

不要把真实密码写入技能、日志、checkpoint、shell 历史或对话；优先使用密钥，
密码兜底仅在用户明确要求时启用。

预检会检测 systemd Agent 服务/进程，并尽可能从服务启动配置或指定配置文件识别
通信端点。用户请求安装或切换目标环境时，只要发现已有 Agent 服务，就先说明端点
和状态并询问是否卸载后重装；用户不同意或未明确确认时停止。存在多个候选服务、
已有进程但没有可识别 systemd 服务或端点无法判断时，也停止并先澄清。该脚本不会
自动卸载 Agent。

只有用户明确确认对指定主机安装后，才可从 `agent install` 的当前 Linux 指导中
取得安装命令，并将它通过标准输入传递给脚本。不要把命令放在参数、shell 历史或
日志中：

```bash
printf '%s\n' "$LINUX_INSTALL_COMMAND" |
  ./install-linux-agent-ssh.sh \
    --target ops@192.0.2.30 \
    --endpoint https://hyperbdr.example.com:10443 \
    --install
```

实际对话中应由助手从 CLI 输出安全地取得命令并直接管道传输，不要求用户把带签名
URL 粘贴到聊天。脚本执行后会重新读取服务状态和端点；仍需回到 HyperBDR 用
`host list -o json` 只读确认主机已出现，再进入注册或后续容灾配置流程。

如果安装命令末尾返回非零或报告空间错误，但服务已安装/启动，不要据此直接重跑；
先只读核验服务状态、目标端点和平台主机记录。保留安装器退出错误作为独立结果，
并在磁盘空间或其他阻断问题解决前停止后续操作。

如果安装器发现没有挂载点的数据盘，先向用户展示准确设备名和检测状态并询问是否
需要同步该盘。需要同步或用户无法确认时停止，等待用户提供正确挂载方案；只有用户
明确确认该盘无需同步后，才可按安装器提示使用 `--ignore-no-mount-disks`。不得
自动跳过该检查。

脚本不支持非 systemd 主机，也不模拟交互式安装向导。遇到交互安装器、需要重启、
需要变更防火墙/安全软件，或安装执行结果不明确时停止并报告，不自动重试。

## 清理后重新接入 BDR 环境

先判断用户所说的“清理”具体指什么：验证实例 `host clean`、HyperBDR 源主机
`host deregister`、还是操作系统内卸载 Agent。三者影响不同，任何清理/删除都先展示
精确对象和影响并取得单独确认；不得把“重新添加”理解成允许自动清理旧资源。

1. 对目标主机只读查询 Agent 服务、通信 endpoint 和目标 HyperBDR 中的主机记录。
   如果目标环境记录仍存在，先核对 exact host ID 与主机身份，避免重复注册。
2. 如果 Agent 指向其他环境，分别按 Windows 或 Linux 的厂商卸载流程，在用户明确
   授权后卸载；如果已指向目标环境，则依服务状态决定复用或启动，不重复安装。
3. 重新安装时只使用当前目标 HyperBDR 的 `agent install` 指导，并验证服务运行、
   endpoint 正确、目标环境可以发现对应主机。遇到重复/旧记录、身份不匹配或发现延迟
   时暂停查明，不按名称模糊匹配或直接再注册。
4. 只有当前环境确实需要显式 source-host registration 时，才查看
   `production-site`/`host register` 的当前帮助并按精确 VM/host identity 执行。
   Agent 注册与 VMware 等生产站点 VM 注册是不同路径，不能因为某一条 CLI 命令存在
   就用于 Agent 主机。
5. 主机重新出现后，读取 exact host detail 和 `boot-config get`。确认源端磁盘、OS、
   endpoint/host identity 与目标云均正确，再从完整目标资源参数创建或更新 boot-config；
   验证持久化配置后才可进入 Sync。Sync 前另行执行 License 预检和确认。

Linux 替换已有 Agent 时，先按前述 endpoint 分支决策。若确认需卸载，唯一已验证的
厂商流程为：

```bash
cd /var/lib/egisplus-agent/
./uninstall_agent.sh
```

等待脚本正常结束并确认旧 Agent 服务消失后，再获取目标环境安装指导和重新安装。
卸载失败、脚本缺失或状态未知时停止，不能覆盖安装。不要清理 `/usr` 或其他空间作为
Agent 重装的隐含步骤；磁盘空间问题要单独报告并获得明确处理授权。

## 发现候选

先确定源端类型和站点，再列出未注册候选；如果候选不唯一，回到对话让用户
按名称、UUID 或来源信息选择。

```bash
$HYPERBDRCTL production-site list --type vmware -o json
$HYPERBDRCTL production-site vm-list \
  --connection-type vmware --registered 0 -o json
```

其他连接类型先执行 `production-site vm-list --help`，不要猜参数。

## 注册阶段

确认精确 `source_vm_id` 后，先预览/检查，再单独确认：

```bash
$HYPERBDRCTL host register --vm-id <source_vm_id> -o json
$HYPERBDRCTL host list -o json
```

注册成功后保存返回的 `host_id`，以后所有操作都使用它。注册多个主机必须逐个
确认目标集合，不能把名称匹配结果直接传给 `--vm-ids`。

## 核验

注册后读取主机详情和当前 boot-config。没有 boot-config 时的“未配置”错误是
正常发现结果，不代表注册失败：

```bash
$HYPERBDRCTL host detail --id <host_id> -o json
$HYPERBDRCTL boot-config get --id <host_id> -o json
```

若主机已经存在，先报告现状；禁止为了“重新开始”自动注销再注册。
