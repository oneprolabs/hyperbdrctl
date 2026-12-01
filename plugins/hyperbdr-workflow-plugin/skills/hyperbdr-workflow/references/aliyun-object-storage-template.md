# 阿里云 OSS 对象存储引导

本流程使用原生 provider `aliyun`，与 Alibaba Block、Huawei OBS 和 Custom S3 分开处理。
用户填写的私密模板只保留 Region ID、AK、SK；Bucket 名称及 new/existing 模式在对话中确认。
使用技能专用 CLI 配置，不能修改其他 CLI 默认环境。

用户对话先遵循
[`object-storage-onboarding.md`](object-storage-onboarding.md)，本文件补充阿里云专属
字段和命令。已提供的信息不重复询问，不把技术参数清单变成用户的必答问卷。

## 新手引导与最少输入

1. 运行 `skills/hyperbdr-workflow/scripts/init-cloud-input.sh aliyun-object`，
   告知实际返回的私密文件路径。文件权限为 `600`，已有文件不覆盖。
2. 用户填写 Region ID、AK、SK；不得要求在聊天里提供密钥。
3. 询问新建 Bucket 还是登记已有 Bucket，以及 Bucket 名称。新建时建议用户确认一个
   带唯一后缀的名称；不得擅自改名或把 new 改成 existing。
4. 查询当前目标环境的 `oss catalog --provider aliyun -o json`，精确匹配用户填写的
   `.regions[].id`，取得 `auth_url`、`protocol`、`bucket_lookup`、
   `external_endpoint` 和 `internal_endpoint`。以当前目录为依据，不按域名字符串猜测。
5. 展示目录解析结果与创建预览。正常目录已完整时，不再要求用户逐项填写这些技术参数。
   目录缺失、地域匹配不唯一或用户有自定义网络要求时，才单独询问对应字段。

| 私密字段 | 填写方式 |
| --- | --- |
| `ALIYUN_OSS_REGION_ID` | 当前环境目录中的 OSS 地域 ID；已验证的北京 ID 为 `oss-cn-beijing`，不要自动改成计算服务或签名 Region。 |
| `ALIYUN_OSS_ACCESS_KEY_ID` | 有权执行所需 OSS 操作的 AccessKey ID。 |
| `ALIYUN_OSS_ACCESS_KEY_SECRET` | 对应 Secret，仅在私密文件中读取，不回显。 |

`auth-url` 对当前 `oss create` 命令仍是必填 flag，但技能可以从目录获取后传入，
不必增加用户输入。旧私密文件如有用户填写的 auth URL，则保留并核对目录；不一致时
展示冲突并确认，不覆盖用户输入。

## 最少已验证的命令形状

以下展示目录解析后的参数组合；其他版本的必需参数以当前帮助和预览为准。
在插件根目录执行，凭据变量来自初始化器返回的本地私密文件，不能在聊天或日志中输出。
Bucket 名称和模式必须来自用户确认。示例中的 endpoint 查询必须只匹配一个地域：

```bash
set -o pipefail
CTL=./skills/hyperbdr-workflow/scripts/hyperbdrctl
CATALOG=$("$CTL" oss catalog --provider aliyun -o json) || exit 1
AUTH_URL=$(printf '%s' "$CATALOG" | jq -er \
  --arg region "$ALIYUN_OSS_REGION_ID" \
  '[.regions[] | select(.id == $region)] |
   if length == 1 then .[0].auth_url | select(type == "string" and length > 0)
   else error("Expected exactly one OSS region") end') || exit 1

"$CTL" oss create \
  --provider aliyun \
  --auth-url "$AUTH_URL" \
  --region-id "$ALIYUN_OSS_REGION_ID" \
  --access-key-id "$ALIYUN_OSS_ACCESS_KEY_ID" \
  --access-key-secret "$ALIYUN_OSS_ACCESS_KEY_SECRET" \
  --bucket-mode "$BUCKET_MODE" \
  --bucket-name "$BUCKET_NAME" \
  --preview-request -o json |
  jq 'walk(if type == "object" then with_entries(
    if (.key | test("auth_key|auth_cert|secret|password|token|access.?key"; "i"))
    then .value = "<redacted>" else . end) else . end)'
```

预览可能包含 `auth_key`、`auth_cert`；两项分别为 AK、SK，连同其他凭据字段必须先脱敏，
不能直接将原始预览打印给用户或写入普通证据。不要仅按 `access_key`/`secret` 名称脱敏。
不要开启可能输出凭据的 `--debug`。

当前已验证地域在省略可选 flags 后，预览补齐 S3、DNS、TLS 开启、公网 endpoint
`oss-cn-beijing.aliyuncs.com` 和内网 endpoint `oss-cn-beijing-internal.aliyuncs.com`。
注意 `--help` 的通用 TLS 默认值与 provider 最终请求可能不同，必须检查预览。
协议、寻址、TLS、公网/内网 endpoint、显示名称和 APPID 不要求用户重复填写；
有明确覆盖需求时才传入相应可选 flags。阿里云内网 endpoint 的实际数据面可达性
仍需按部署网络确认；创建在线不代表后续同步链路已验证。

## 认证、提交与核验

- 先核对当前版本 `oss create --help`、`oss buckets --help`。
  按预览解析的 endpoint/Region/协议/寻址/TLS 做只读列桶检查。
- 列桶成功只证明该查询的凭据和权限有效，不证明创建、读写对象权限或桶名可用。
  列表里没有某个桶，也不证明该名称在所有账号中可用。
- 展示脱敏预览后，另行取得创建/登记确认。移除 `--preview-request` 后只提交一次。
  仅在用户明确授权限定范围的逐项试探时才可测试调整；结果不明先核验原资源，不能重提。
- 创建返回 storage/task ID 后立即停止参数试探，执行 `oss wait --id <storage_id>`，
  再 `oss detail --id <storage_id>`，确认原创建任务、Bucket、provider、Region、
  status、online 及 storage pool ID。等待超时只停止本地等待，不取消后端任务。
- 创建失败不要把 `00210001` 一律认定为 AK/SK 错误。记录 Trace ID；列桶成功但创建
  被拒绝时，检查创建权限、桶级访问/名称冲突和创建接口行为，必要时取原始 OSS 错误。
  未获授权不得改名、换地域、改变权限、转 existing 或反复创建。

## 名称冲突诊断

列桶成功而创建失败时，桶名冲突是可能原因之一，但不能据此认定第三方占用。
先保留原始服务错误与 Trace ID；如需试用唯一桶名，必须取得用户对新名称的明确确认。
