---
name: hyperbdr-login
description: "引导登录或切换 HyperBDR 服务环境，使用隔离的 CLI 配置或浏览器会话完成认证，并在成功后做只读连接核验。适用于 HyperBDR 工作流开始前的环境连接，不负责源端注册、目标云或容灾操作。"
metadata:
  short-description: "登录或切换 HyperBDR 环境"
---

# HyperBDR 登录技能

本技能只负责建立或切换 HyperBDR 环境会话。它由 `hyperbdr-workflow` 的新手引导
入口 1 调用，也可以单独响应“登录/切换 HyperBDR 环境”。登录成功后必须先完成
License 只读盘点并单独、醒目地报告，再把控制权交回 `hyperbdr-workflow`。

## 安全边界

- 需要 Node.js 22+。Windows 上在插件根目录用
  `node scripts/init-private-input.js environment` 创建登录文件，不执行 `.sh`。
  所有平台优先使用这个跨平台入口，POSIX shell 初始化脚本为兼容包装。
- 不在对话中索取、回显或保存密码、验证码、Cookie、Token 或完整敏感 URL。
- 先使用工作流插件提供的 CLI 和专用配置目录；禁止修改 `system-level hyperbdrctl` 或
  其他 CLI 的默认环境。
- CLI 无法处理的页面登录、验证码和会话建立，使用本机浏览器登录流程；
  不猜测登录页、租户或验证码。
- 人工浏览器流程必须使用用户已选择并确认的 HyperBDR 环境地址，不得默认切到 SaaS
  或其他环境。`browser-login.js login` 会先尝试 Orca 内置浏览器；未成功时自动调用当前
  运行主机的默认浏览器启动器（Linux `xdg-open`、macOS `open`、Windows PowerShell）。
  不得直接启动 Chrome 或拼接 shell 命令。远程容器/无桌面环境无法打开用户电脑浏览器时，
  应如实报告启动失败，不得声称页面已打开。
- 用户完成页面操作并在对话中确认后，插件调用一次性本地 callback。不得要求用户
  打开 callback URL。这只能记录用户确认后浏览器流程已返回，不能证明身份、建立
  API 会话或授权工作流操作。
- 对服务方已提供并确认的 OIDC 配置，才使用技能内 PKCE loopback 登录器；
  OAuth 会话保存在插件隔离目录，不写入聊天、插件包或系统级 CLI 配置。
- OAuth issuer 与业务 API base URL 是两个独立配置。只有服务方明确提供业务 API
  地址和只读核验路由后，才能配置 API Adapter；不能假设它们都等于
  `https://hyperbdr.com`。
- 只有用户明确确认服务地址是非生产测试环境后，才允许在插件专用配置中跳过
  TLS 校验。生产环境证书错误必须停止。
- 登录完成不等于已授权任何主机、云账号、网关、Sync、Drill 或清理操作。

## 登录流程

### 1. 准备本地输入

进入本技能后，自动运行
`skills/hyperbdr-login/scripts/init-environment-file.sh` 创建私有配置文件。默认位置为：

`${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/environment.env`

如果该文件已存在，只返回已有路径，不覆盖内容。创建后必须把实际绝对路径告知用户，
让用户只填写服务地址、用户名和密码；文件权限必须为 `600`，且不得放回插件目录或
压缩包。技能只检查文件路径和必需字段是否存在，不输出文件内容。若用户已经登录或
只想切换环境，仍要确认目标服务地址，不能用当前地址猜测目标环境。

### 2. 读取和确认目标环境

先向用户询问最少的信息：

```text
请提供要连接的 HyperBDR 服务地址 URL，例如：
https://192.168.x.x:10443/

用户名和密码请填写到刚刚自动创建的本地环境文件：
<实际文件路径>
完成后只告诉我“已填写”，不要在对话中发送密码。

这是测试环境吗？
只有确认是非生产测试环境时，才可以跳过 TLS 证书校验。
```

得到服务地址和本地文件路径后，通过工作流插件的隔离入口执行只读检查：

进入本技能时复用工作流 checkpoint 中的 `HYPERBDR_WORKFLOW_CLI_LOCK`，
每次调用入口都显式携带该变量；独立登录且无锁时先在插件根目录运行
`node scripts/cli-manager.js --new-workflow`，保存返回的锁路径并用于后续所有命令。
这会自动选择已验证的最新正式 CLI，不在同一登录/容灾流程中途切换版本。
显式本地 CLI 覆盖时不自动下载。更新/回退边界见
[`../../README.md`](../../README.md)。

```text
<workflow-cli> --version
<workflow-cli> config get -o json
```

向用户展示脱敏后的服务地址、场景和 TLS 校验状态，并确认是否连接或切换到该环境。
若需要从模板设置环境，只能将值传给插件专用 CLI 进程或专用配置目录。密码不得作为
命令行参数、日志内容或回复的一部分。实际参数名必须以当前 CLI 的
`config set --help` 为准，不得凭历史命令猜测。

### 3. 处理 TLS

当模板声明 `HYPERBDR_INSECURE=true` 时，声明本身不构成授权。必须再次确认这是
非生产测试环境，并明确授权跳过 TLS。向用户说明“只有测试环境需要跳过 TLS 验证”；
未得到明确授权时保持证书校验，不能为解决证书错误自动启用 insecure。生产环境必须
保持 TLS 校验。

### 4. 完成认证

#### 浏览器人工登录（未验证往返）

当用户要人工登录当前选定的环境，或尚无服务方确认的 OIDC 配置时，使用下述登录命令。
命令会先尝试 Orca 内置浏览器；必须检查 JSON 中的 `ok` 字段，不得仅凭命令退出码为零
就宣称内置页面已打开。否则尝试运行插件所在主机的默认浏览器启动器。启动器返回成功
只代表系统接受打开请求，不保证用户界面可见或登录完成。此插件不声称实现 WorkBuddy
Connector 集成。

确认 endpoint 和 TLS 策略后，启动本地等待流程：

```bash
node skills/hyperbdr-login/scripts/browser-login.js login --url <confirmed-environment-url>
```

命令先在 `127.0.0.1` 启动一次性本地 callback，再依次尝试 Orca 和系统默认浏览器。
输出 JSON 中的 `opened` 和 `mode` 表示启动请求是否成功。若 `opened=false`，命令会
关闭 callback 并立即退出。页面及认证信息由用户操作；
不要读取或保存 Cookie、网页存储或 Token。用户在对话中明确表示页面操作已完成后，插件
立即运行：

```bash
node skills/hyperbdr-login/scripts/browser-login.js complete
```

该命令从权限为 `600` 的插件私有状态文件读取 callback 地址，并只向严格校验过的
`127.0.0.1` 随机端口发起一次 GET。浏览器本身不需要访问本地 callback；用户无需复制
或打开 callback URL。只有用户明确确认操作完成后才能运行 `complete`；它只记录
`browser_returned_unverified`，不是登录成功/身份/API 验证。callback 使用随机一次性
路径、校验 Host、限制 GET，并在十分钟后超时。不得把监听地址改为公网或 `0.0.0.0`。

完成后查看状态：

```bash
node skills/hyperbdr-login/scripts/browser-login.js status
```

状态只能是 `browser_returned_unverified`，并明确保持
`identity_verified=false`、`api_verified=false`。它不是登录凭证，不能据此宣称
“HyperBDR 环境已连接”、执行 License 盘点、继续源端/目标端写操作，或让 API Adapter
调用业务接口。要验证身份并访问 API，必须另行接入服务方支持的 OAuth、回调会话交换或
官方 API 认证方式。清除此本地提示状态：

```bash
node skills/hyperbdr-login/scripts/browser-login.js clear
```

#### SaaS OAuth/OIDC 与 API Adapter

当服务方提供 OIDC discovery、公开客户端 ID 和 PKCE 配置时，优先执行：

```bash
node skills/hyperbdr-login/scripts/oauth-login.js login \
  --issuer <confirmed-oidc-issuer> \
  --client-id <registered-public-client-id>
```

登录器使用 Authorization Code + PKCE，在 `127.0.0.1` 随机端口启动一次性 callback，
校验 `state`，并输出短时授权 URL。优先交给 Orca 内置浏览器；不可用时可由本机默认
浏览器启动器打开。如果运行环境没有可用桌面，则停止并说明原因。用户完成授权后，不要
把授权 URL 当作普通说明复述；仅作为浏览器导航目标传递。登录器交换 token 并将会话加密保存到
插件专用目录。若宿主
浏览器无法访问登录器所在运行环境的 loopback callback，停止 OAuth 流程；不得将监听
暴露到公网或 `0.0.0.0`。可使用：

```bash
node skills/hyperbdr-login/scripts/oauth-login.js status
node skills/hyperbdr-login/scripts/oauth-login.js refresh
node skills/hyperbdr-login/scripts/oauth-login.js logout
```

OAuth 会话可由独立 API Adapter 使用，不注入 `hyperbdrctl` 私有 token cache。
Adapter 读取隔离的加密会话，接近过期时刷新 token，调用 HyperBDR API 时使用
`X-Auth-Token`。GET 在 401 后最多刷新并重试一次；写请求遇到 401 绝不重放。
API base URL 必须先由服务方确认并写入
`HYPERBDR_API_BASE_URL`；修改该地址后必须重新 OAuth 登录，使加密会话绑定到新地址。
可选的 `HYPERBDR_API_VERIFY_PATH` 必须是服务方确认的只读路由，不能照抄猜测的路径。

只读连接核验：

```bash
node skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js verify
```

通用请求仅允许 `/api/...` 或 `/hypermotion/...` 路径，且始终固定到配置的 HTTPS
API base URL，不跟随重定向；响应 JSON 中常见 token、密码、密钥和凭据字段会脱敏，
非 JSON 响应正文不回显。GET 可直接使用。POST、PUT、PATCH、DELETE 默认拒绝；
只有披露精确目标和影响、取得本次操作明确授权后，才可加 `--allow-write`。Body
使用本地 JSON 文件通过 `--body-file` 传入，不放入命令行或对话。

已验证的 Adapter 传输层不代表所有 HyperBDR 业务 API 的 method、请求体、分页或响应
schema 都已确认，也不等于旧 `hyperbdrctl` 已获得 OAuth 登录。不得用 Adapter 猜测
业务请求格式；未知接口先停下，取得官方契约后再调用。OAuth 登录只有在已确认的只读
核验路由返回 2xx 后才可报告为“API 已连接”。若 API 地址/路由尚未提供，报告
“OAuth 会话已建立，HyperBDR API 尚未核验”，并将 License 清单标记为无法确认；
不能回退到未认证 CLI 并声称工作流已登录。

对于非 OAuth 认证，优先使用当前 CLI 支持的非交互认证方式。若 CLI 返回需要网页登录、
验证码、首次登录确认或会话建立，则打开当前已确认 endpoint 的登录页，交由用户在浏览器
中完成凭据输入、验证码和页面确认。不要让用户把密码或验证码粘贴回对话。除非 CLI/API
只读核验明确成功，否则人工页面往返只能记为未验证，不能进入登录后 License 盘点。

非 OAuth 浏览器登录后回到隔离 CLI，不能仅凭页面打开或登录按钮点击判断成功。使用只读查询
验证会话，例如：

```text
<workflow-cli> config get -o json
<workflow-cli> host list -o json
```

认证失败、证书错误、endpoint 不一致或只读查询未授权时停止并报告原因，不尝试切换
其他环境，也不执行后续写操作。

### 5. 登录后 License 盘点

每次成功登录或切换环境后，在交回主技能和显示入口菜单前执行只读盘点。不得因为
刚刚检查过另一个环境、已有 checkpoint 或菜单已配置而跳过：

```bash
<workflow-cli> license list --page 1 --page-size 50 -o json
```

依据响应中的分页元数据继续读取所有页面，直到完整清单已取得；不得只汇总第一页。
仅按 CLI 明确返回的字段统计 DR 适用范围内有效、未过期的 License 总量、已用量、
可用量及到期时间。不要把非 DR、失效或已过期的 License 计入可用额度。若字段缺失、
字段意义不明、分页不完整或数据互相矛盾，对相应项目写“无法确认”，不得根据主机数、
购买记录或 `host detail license_valid` 推算余额。后者是只读诊断字段，不是登录检查的
额度来源，也不得因此阻断后续 Sync。

若有 License 将在未来 7 天内到期，单独提示具体到期时间，并提醒用户提前准备续购/
补充授权。日期缺失或无法解析时不触发到期推断。登录盘点只提醒，不购买、不激活、
不改变 License，也不阻塞菜单。

交接 checkpoint 只保留有效/未过期总量、已用量、可用量、7 天内到期数量及日期、
分页是否完整和查询时间；不保存 License 明细或敏感字段。

必须在普通登录成功消息和七项入口之前独立展示 License 区块，例如：

```text
━━━━━━━━━━ License 状态 ━━━━━━━━━━
适用 DR 的有效 License：<数量或“无法确认”>
已用：<数量或“无法确认”>    可用：<数量或“无法确认”>
最近到期：<日期或“未发现/无法确认”>
<若 7 天内到期，单独醒目提示提前准备续购或补充 License>
<若可用量为 0，单独醒目提示：当前没有可用 License；新增主机进行容灾前需购买订阅
并完成激活，或通过已支持的添加 License 流程补充授权>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

如果清单读取失败或分页不能完成，仍须显示单独的“License 状态：暂无法核实”提示，
告知不会据此声称有余额；可继续显示菜单，但 Sync/Drill 阶段仍按其各自预检规则处理。

## 交接给工作流

成功后只保存无敏感信息的阶段结果：

```text
login-complete
endpoint: <脱敏 endpoint>
scene: <scene>
tls: <verified/insecure-authorized>
config_scope: <plugin-isolated>
readonly_check: <成功的查询类别和时间>
license_inventory: <完整分页汇总；未确认字段明确标注>
next: <回到 hyperbdr-workflow，由用户选择七项入口>
```

然后返回：

```text
HyperBDR 环境已连接并完成只读核验。License 状态已在上方单独列出。
当前配置仅保存在插件专用目录。登录不会自动注册主机、创建网关或开始同步。
请返回 HyperBDR 新手引导选择下一步。
```
