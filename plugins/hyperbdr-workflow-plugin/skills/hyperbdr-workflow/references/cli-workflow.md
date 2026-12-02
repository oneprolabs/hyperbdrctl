# CLI 连接与安全边界

技能统一使用以下入口；首次执行会根据操作系统和 CPU 架构从
GitHub `oneprolabs/hyperbdrctl` 最新正式 Release 下载对应 CLI，
校验 `SHA256SUMS`、版本和必需命令后缓存到插件目录，不会修改其他 CLI 的默认配置。
成功检查缓存 24 小时，过期时使用 ETag 条件请求。安装插件本身不触发下载。

Linux/macOS：

```bash
export HYPERBDR_PLUGIN_ROOT="/path/to/hyperbdr-workflow-plugin"
export HYPERBDRCTL="$HYPERBDR_PLUGIN_ROOT/skills/hyperbdr-workflow/scripts/hyperbdrctl"
```

Windows PowerShell：

```powershell
$env:HYPERBDR_PLUGIN_ROOT = "C:\path\to\hyperbdr-workflow-plugin"
$env:HYPERBDRCTL = Join-Path $env:HYPERBDR_PLUGIN_ROOT "skills\hyperbdr-workflow\scripts\hyperbdrctl.ps1"
```

Release 资产映射为 `linux|darwin` 或 `windows` 加 `amd64|arm64`。不支持的系统或
架构会停止并提示使用 `HYPERBDR_WORKFLOW_CLI` 指定已安装的兼容 CLI。也可以通过
`HYPERBDRCTL_VERSION` 固定已存在的正式 Release 版本；不设置或设为 `latest`
时检测最新正式版。固定版本不因新版发布而升级；下载失败不替换为其他版本。

### 工作流版本锁定

新工作流的首条 CLI 命令前，在插件根目录执行：

```bash
node scripts/cli-manager.js --new-workflow
```

保存 JSON 中的 `lockFile`，每条入口命令都显式设置
`HYPERBDR_WORKFLOW_CLI_LOCK=<返回的绝对路径>`；PowerShell 用同名 `$env:` 变量。
checkpoint 必须记录锁路径，恢复或转入登录技能时复用，不重新选版。
已有锁时即使使用 `--refresh` 也不切换版本；损坏锁或二进制时停止，不静默修复
正在执行的流程。新流程才使用新版本。用户指定本地 CLI 时不自动下载，
也不在流程中改动该路径。

单独检查更新可用 `node scripts/cli-manager.js --refresh`。并发安装、缓存目录、
断网回退和遗留安装锁处理见 [`../../../README.md`](../../../README.md)。
回退警告必须告知用户：“使用已验证缓存，暂未确认最新版本。”
版本更新失败不构成业务重试授权；任务结果不明确时只查询原任务。

## 初始化和只读探测

```bash
$HYPERBDRCTL --version
$HYPERBDRCTL config get -o json
$HYPERBDRCTL host list -o json
$HYPERBDRCTL cloud-account list -o json
$HYPERBDRCTL oss list -o json
```

首次配置前查看帮助。若必须设置环境，只能对技能入口使用显式配置目录或环境变量：

```bash
$HYPERBDRCTL config set --help
HYPERBDR_HOST=https://<server>:10443 \
HYPERBDR_USERNAME=<username> \
HYPERBDR_PASSWORD=<password> \
HYPERBDR_SCENE=dr \
$HYPERBDRCTL host list -o json
$HYPERBDRCTL config get -o json
```

上面的命令应通过 `$HYPERBDRCTL` 执行。禁止调用 `system-level hyperbdrctl` 或其他 CLI
的 `config set` 来切换环境；华为云流程也只使用指定配置目录。

`HYPERBDR_INSECURE=true` 仅适用于用户确认的非生产测试环境。启用前必须展示脱敏
endpoint 和跳过证书校验的风险；启用后只通过技能专用 `XDG_CONFIG_HOME` 生效，
不得修改 `system-level hyperbdrctl` 或其他 CLI 配置。生产环境证书错误必须停止并报告，
不能自动切换到 insecure。

## OAuth API Adapter 边界

OAuth token 由
`skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js` 独立用于 HTTP API；它不会写入
或伪装成 `hyperbdrctl` 的本地 token cache。登录前必须由服务方确认并在私有
`environment.env` 配置 `HYPERBDR_API_BASE_URL`，它可能与 OAuth issuer 不同。只读
验证还需要服务方确认 `HYPERBDR_API_VERIFY_PATH`：

```bash
node "$HYPERBDR_PLUGIN_ROOT/skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js" verify
node "$HYPERBDR_PLUGIN_ROOT/skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js" request \
  --method GET --path /api/<confirmed-read-route>
```

Adapter 仅接受同一 HTTPS base URL 下的 `/api/`、`/hypermotion/` 路径，发送
`X-Auth-Token`，不跟随重定向，自动刷新；401 后仅 GET 最多重试一次，写请求绝不重放。
响应中的已知敏感字段会脱敏。业务 API 的 method、body、分页及响应 schema 必须来自服务方/官方契约或已验证
的兼容实现，不能从路由名称推断。非 GET 请求需在单独取得本次操作授权后显式加
`--allow-write`，请求 JSON 从私有文件 `--body-file` 读取。

Adapter 尚未使旧版 `hyperbdrctl` 自动使用 OAuth。若工作流 CLI 命令没有 OAuth 支持，
不要将 CLI 查询结果说成通过 OAuth 验证；未知业务 API 契约时保持停止，不猜测请求。

不要把上述占位符替换成真实值写入技能、checkpoint、日志或回复。若用户主动
贴出密钥，提醒其停止发送，并且不要复述或保存。

## License 页面购买、离线激活与核验

### 每次登录后的余额与到期提示

每次成功登录或切换环境后、显示工作流菜单前，立即只读读取完整 License 清单：

```bash
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
```

按响应分页字段读取所有后续页面，确认没有遗漏后再汇总。仅统计适用 DR、有效且未
过期的 License；总量、已用量、可用量和到期时间只使用 CLI 明确提供且语义可确认的
字段。对 7 天内到期项，结合当前时间计算并单独提醒用户提前准备续购/补充授权。若
分页不完整、字段缺失或语义不明确、到期时间不可解析，则将对应结果标为“无法确认”，
不得从主机数、订单、激活结果或 `host detail license_valid` 推算余额。

无论结果如何，登录流程都必须在普通登录摘要与入口菜单之前单独展示醒目的 License
状态区块：

```text
━━━━━━━━━━ License 状态 ━━━━━━━━━━
适用 DR 的有效 License：<数量/无法确认>
已用：<数量/无法确认>    可用：<数量/无法确认>
最近到期：<日期/未发现/无法确认>
<若 7 天内到期：请提前准备续购或补充 License>
<若可用量为 0：当前没有可用 License。新增主机进行容灾前，请购买订阅并完成激活，
或通过支持的流程添加 License。>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

此检查仅盘点和提示，不阻塞登录/菜单，不购买、不激活、不自动清理资源。若后续计划
新增主机而可用额度不足，另行明确提示用户可购买订阅并激活/添加 License，或评估清理
一台已同步主机资源。清理不保证会释放 License；执行前须单独展示精确目标、依赖和
影响并取得明确授权。Sync/Drill 仍按生命周期规则在提交前重新预检最新额度。

新增主机额度不足时使用独立提示，不要埋在普通流程说明里：

```text
━━━━━━━━━━ License 额度不足 ━━━━━━━━━━
当前可用：<数量>    新增主机容灾需要：<数量>    缺少：<数量>
你可以：
1. 购买订阅并完成激活，或添加 License；
2. 评估清理一台已同步主机的资源后再核对 License 余额。
注意：清理资源不保证会释放 License。清理前我会列出精确主机、资源、依赖和影响，
并单独征求授权；未经授权不会清理。
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### 页面购买（默认路径）

同步或演练前发现没有有效/可用 License 时，先用 CLI 只读确认当前环境：

```bash
$HYPERBDRCTL config get -o json
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
```

使用 `config get` 返回的 BDR 地址唤起浏览器，完成登录后进入 License 页面，打开
“添加 License”或“购买 License”弹窗。不能硬编码任何环境地址。
页面操作顺序：

1. 核对页面环境地址和当前租户/企业身份。
2. 打开 License 页面和添加/购买弹窗。
3. 展示用户需要选择的 License 类型、数量、期限和预计影响。
4. 用户自行选择并确认购买、支付或提交；技能不代替付款，也不提交未明确确认的订单。
5. 购买完成后关闭弹窗或等待订单完成，再回到 CLI 查询全部 License 分页。

页面登录、验证码、支付和二次确认由用户完成；不得在聊天中索取或回显密码、支付
信息或验证码。若订单处于处理中，不得重复创建订单，按订单/License 状态继续只读
等待。页面与 CLI 结果不一致时暂停并报告。

### 离线激活（备用路径）

License 流程分为只读注册码发现和需要确认的激活提交，不能把二者合并：

```bash
$HYPERBDRCTL license reg-code -o json
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
```

`reg-code` 只读取当前 HyperBDR 环境的注册码，不会激活 License。仅在用户选择离线
激活或页面提供导入激活码时使用。注册码可以返回给
用户；激活码不能在对话中传输。通常可通过以下方式获得激活码，具体以当前授权策略
为准：

1. 在厂商/授权管理平台提交注册码，选择产品、版本、授权类型和数量后下载或复制。
2. 将注册码提供给厂商或渠道支持，由其生成并返回激活码。
3. 在隔离或离线授权环境中，用授权平台的离线激活页面或工具导入注册码生成激活码，
   再通过受控方式带回目标环境。

不要猜测门户地址、授权类型或有效期；如果当前平台只提供其中一部分渠道，只告知
已确认的渠道。不要要求用户在聊天中发送激活码。

建议激活文件为：

```text
${HYPERBDR_ACTIVATION_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/license.activation}
```

文件只放一行激活码，去除首尾空白；文件应由用户在本机写入并限制为仅属主可读
（例如 `chmod 600`）。技能读取后不得把内容放入日志、checkpoint、回复或 shell
trace。文件不存在、为空或含不明确的多行内容时停止，不尝试激活。

执行前必须发送一次确认：

```text
已检测到激活文件：<脱敏后的路径>
将使用其中的激活码激活当前 HyperBDR 环境，激活码不会显示在回复或日志中。
请确认是否执行 License 激活。
```

取得确认后使用技能内的 `scripts/activate-license.sh`，避免在对话中拼接敏感命令。
激活成功不等于额度核验完成，必须继续读取全部分页的 License 清单：

```bash
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
```

根据返回的分页字段继续读取所有页，汇总每个 License 的类型、状态、总量、已使用量
和可用量。若激活命令返回错误、连接中断或结果不明确，先查询 License 清单确认
是否已生效，不得盲目重复激活。最终只报告脱敏后的激活结果和数量，不报告激活码或
激活文件内容。

## 统一预览规则

对支持预览的写操作先执行同一命令加 `--preview-request`，检查 provider、region、
资源名、主机 ID 和依赖 ID。预览输出中的密钥字段也不得复制到回复。

```bash
$HYPERBDRCTL cloud-account create --cloud-type huawei --storage-type block --help
$HYPERBDRCTL cloud-account create --cloud-type huawei --storage-type block \
  --preview-request ...
```

当前版本华为 Block Storage 的已知最小认证字段是 AK、SK 和 region；实际 flag
名称必须由 provider-specific `--help` 确认。不要把旧版本的 `--auth-region-id`
或其他历史参数直接套用到当前版本。

## 异步任务

写操作返回任务或资源 ID 后，使用对应的 `wait`，再用 `detail` 或 `list` 验证。
超时、部分成功和未知提交结果都只能转为只读核验；不能直接重试。

## 脱敏 checkpoint

允许保存：阶段名、时间、脱敏资源名称、资源 ID、状态、任务 ID、下一步。
禁止保存：密码、AK/SK、Token、私钥、验证码、Cookie、完整 URL 中的凭据和原始
请求体。checkpoint 不是授权凭证，也不能代替再次确认。
