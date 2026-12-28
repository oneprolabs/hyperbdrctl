package i18n

var hostZH = map[string]string{
	"cmd.host.stop_sync.short":                 "停止主机同步",
	"cmd.host.stop_sync.long":                  "请求停止一台或多台主机的同步。",
	"cmd.host.stop_sync.examples":              "hyperbdrctl host stop-sync --id <host_id>\nhyperbdrctl host stop-sync --ids <host_id_1,host_id_2>",
	"cmd.host.stop_sync.notes":                 "- 所有选中主机通过预检后才提交。\n- 命令不等待同步实际停止。",
	"cmd.host.stop_sync.usage_line":            "hyperbdrctl host stop-sync [--id <host_id>] [--ids <host_id_1,host_id_2>] [参数]",
	"cmd.host.stop_sync.usage_notes":           "先查询主机 ID：\n  hyperbdrctl host list\n\n--id 和 --ids 至少传入一个。多个 ID 用英文逗号分隔。\n\n停止单台主机同步：\n  hyperbdrctl host stop-sync --id <host_id>\n\n停止多台主机同步：\n  hyperbdrctl host stop-sync --ids <host_id_1,host_id_2>\n\n任一主机未通过预检，整批不提交。\n\n命令仅提交停止请求，不等待同步实际停止。\n\n提交后，查看主机状态：\n  hyperbdrctl host detail --id <host_id> --output json",
	"error.host.stop_sync.missing_ids":         "请通过 --id 或 --ids 指定至少一个主机 ID",
	"error.host.stop_sync.unexpected_argument": "不接受位置参数 %q",
	"error.host.stop_sync.unavailable":         "未提交停止同步请求；以下主机不可停止或无法确认是否可停止：%s",
	"error.host.clean.blocked":                 "未提交清理验证主机请求；以下主机正在执行任务或状态无法确认：%s",
	"error.host.deregister.blocked":            "未提交注销主机请求；以下主机正在执行任务或状态无法确认：%s",
	"cmd.host.short":                           "主机生命周期操作",
	"cmd.host.long":                            "列出主机、查看详情和快照、执行同步或启动、清理验证主机、注销主机，并等待操作完成。",
	"cmd.host.examples":                        "./hyperbdrctl host list --page 1 --page-size 10\n./hyperbdrctl host sync --id <host_id>\n./hyperbdrctl host clean --id <host_id>",
	"cmd.host.notes":                           "- 启动配置相关流程统一使用顶层 boot-config 命令组。\n- 表格输出适合人工查看；脚本场景请使用 --output json。",
	"cmd.host.usage_line":                      "hyperbdrctl host <命令> [参数]",
	"cmd.host.usage_notes":                     "管理主机生命周期，包括查询、注册、同步、启动、清理和注销。\n\n建议先定位目标主机：\n  hyperbdrctl host list\n\n再按需继续执行生命周期操作：\n  hyperbdrctl host sync --id <host_id>\n  hyperbdrctl host boot --id <host_id>\n  hyperbdrctl host clean --id <host_id>\n  hyperbdrctl host deregister --id <host_id>\n\n查看启动配置或配置通用平台目标：\n  hyperbdrctl host boot-config get --id <host_id>\n  hyperbdrctl host boot-config apply --help",
	"cmd.host.list.short":                      "列出主机",
	"cmd.host.list.long":                       "按生命周期、启动状态、关键字、云类型、显式 ID 或 MAC 地址查询主机。",
	"cmd.host.list.examples":                   "./hyperbdrctl host list --page 1 --page-size 10\n./hyperbdrctl host list --status sync_snapshot_done --boot-status not_boot --kw web",
	"cmd.host.list.notes":                      "- 未识别参数会透传为查询参数。\n- 没有结果通常表示过滤条件过窄。",
	"cmd.host.list.usage_line":                 "hyperbdrctl host list [参数]",
	"cmd.host.list.usage_notes":                "建议先用这个命令查找后续操作需要的主机。\n\n最小查询命令：\n  hyperbdrctl host list\n\n需要缩小范围时，再追加过滤条件，例如：\n  hyperbdrctl host list --status sync_snapshot_done --boot-status not_boot\n\n如需保留原始 API 字段名，便于脚本处理，可附加下面的参数：\n  --output json",
	"cmd.host.detail.short":                    "查看主机详情",
	"cmd.host.detail.long":                     "根据主机 ID 拉取完整主机详情对象。",
	"cmd.host.detail.examples":                 "./hyperbdrctl host detail --id <host_id>",
	"cmd.host.detail.notes":                    "- 未识别参数会透传为查询参数。\n- 查看未建模字段时请使用 --output json。",
	"cmd.host.detail.usage_line":               "hyperbdrctl host detail --id <host_id> [参数]",
	"cmd.host.detail.usage_notes":              "在 `host list` 确认主机 ID 后，可用这个命令读取完整详情。\n\n最小命令如下：\n  hyperbdrctl host detail --id <host_id>\n\n如需查看原始 API 字段，便于后续脚本处理，可附加下面的参数：\n  --output json",
	"cmd.host.snapshots.short":                 "查看主机快照",
	"cmd.host.snapshots.long":                  "查询主机的快照列表，可选附带同步细节字段。",
	"cmd.host.snapshots.examples":              "./hyperbdrctl host snapshots --id <host_id>\n./hyperbdrctl host snapshots --id <host_id> --status create_done --sync-detail",
	"cmd.host.snapshots.notes":                 "- 未识别参数会透传为查询参数。\n- 快照状态值保持 API 原值，不做翻译。\n- `--status` 可选值：`create_done`（成功）、`create_failed`（失败）、`create_doing`（创建中）。",
	"cmd.host.snapshots.usage_line":            "hyperbdrctl host snapshots --id <host_id> [参数]",
	"cmd.host.snapshots.usage_notes":           "当需要确认主机可用快照时，使用这个命令。\n\n先执行最小命令：\n  hyperbdrctl host snapshots --id <host_id>\n\n如需按创建状态过滤，可使用：\n  --status create_done    成功\n  --status create_failed  失败\n  --status create_doing   创建中\n\n只有在需要同步细节字段时，才附加下面的参数：\n  --sync-detail\n\n如需保留原始 API 字段名，可附加下面的参数：\n  --output json",
	"cmd.host.sync.short":                      "启动主机同步",
	"cmd.host.sync.long":                       "通过显式 ID 或预先准备好的 JSON 文件发起 batchSync 请求。",
	"cmd.host.sync.examples":                   "./hyperbdrctl host sync --id <host_id>\n./hyperbdrctl host sync --id <host_id> --mode incremental --transfer-speed 100\n./hyperbdrctl host sync --file ./tmp/batch-sync.json",
	"cmd.host.sync.notes":                      "- 写操作。\n- 文件输入需符合原始 batch_sync 请求体格式。",
	"cmd.host.sync.usage_line":                 "hyperbdrctl host sync --id <host_id> [参数]",
	"cmd.host.sync.usage_notes":                "确认主机 ID 后，可用这个命令发起同步。\n\n参数来源：\n  --id string\n    操作单个主机时使用。\n\n  --ids string\n    操作多个主机时使用，多个 ID 使用英文逗号分隔。\n\n--id 和 --ids 至少传入一个。\n\n最小命令如下：\n  hyperbdrctl host sync --id <host_id>\n\n如果已有批量 ID，也可以执行：\n  hyperbdrctl host sync --ids <host_id_1,host_id_2>\n\n如需等待同步完成，可继续执行：\n  hyperbdrctl host wait --id <host_id> --operation sync",
	"cmd.host.register.short":                  "将源虚拟机注册为主机",
	"cmd.host.register.long":                   "把一个或多个源虚拟机注册为受管主机。",
	"cmd.host.register.examples":               "./hyperbdrctl host register --vm-id <source_vm_id>\n./hyperbdrctl host register --vm-ids \"<vm_id_1,vm_id_2>\"",
	"cmd.host.register.notes":                  "- 写操作。\n- 建议先通过 production-site vm-list 查找可用的源虚拟机 ID。",
	"cmd.host.register.usage_line":             "hyperbdrctl host register --vm-id <source_vm_id> [参数]",
	"cmd.host.register.usage_notes":            "先查询可注册的源虚拟机：\n  hyperbdrctl production-site vm-list\n\n单个虚拟机注册命令：\n  hyperbdrctl host register --vm-id <source_vm_id>\n\n如需一次注册多个虚拟机，可执行：\n  hyperbdrctl host register --vm-ids <vm_id_1,vm_id_2>",
	"cmd.host.boot.short":                      "启动主机引导",
	"cmd.host.boot.long":                       "通过常用显式参数和可选扩展 body 参数发送 batchBoot 请求。省略 `--snapshot-id` 时，CLI 会自动为主机解析最新快照。",
	"cmd.host.boot.examples":                   "./hyperbdrctl host boot --id <host_id>\n./hyperbdrctl host boot --id <host_id> --snapshot-id <snapshot_id> --boot-instance-purpose drill --cloud-type vmware_obs\n./hyperbdrctl host boot --file ./tmp/batch-boot.json",
	"cmd.host.boot.notes":                      "- 写操作。\n- 省略 `--snapshot-id` 时，CLI 默认使用该主机的最新快照。\n- 未建模的 body 参数会从 kebab-case 转成 snake_case 后透传。",
	"cmd.host.boot.usage_line":                 "hyperbdrctl host boot --id <host_id> [参数]",
	"cmd.host.boot.usage_notes": `查看已保存的启动配置和可用恢复点：
  hyperbdrctl host boot-config get --id <host_id> --output json
  hyperbdrctl host snapshots --id <host_id> --status create_done --integrity true --output json

通用平台对象存储在启动前必须保存过渡主机与磁盘配对：
  hyperbdrctl host boot-config update --help

显式指定快照和启动用途。演练使用 drill，接管使用 "take over"：
  hyperbdrctl host boot --id <host_id> --snapshot-id <snapshot_id> \
    --boot-instance-purpose "take over"

恢复可能覆盖已配对的目标磁盘。默认执行驱动适配，不自动重启。
使用 --driver-fix=false 跳过驱动适配，使用 --reboot 允许自动重启。这两个参数均不修改已保存的磁盘配对。

其他平台或存储模式可省略 --snapshot-id，使用最新快照：
  hyperbdrctl host boot --id <host_id>

等待已提交的恢复任务：
  hyperbdrctl host wait --id <host_id> --operation boot`,
	"cmd.host.clean.short":                  "删除验证主机",
	"cmd.host.clean.long":                   "通过主机 ID 列表或文件驱动的批量请求删除验证启动实例。",
	"cmd.host.clean.examples":               "./hyperbdrctl host clean --id <host_id>\n./hyperbdrctl host clean --file ./tmp/clean-hosts.json",
	"cmd.host.clean.notes":                  "- 写操作。\n- 任一目标主机正在执行任务或状态无法确认时，整批不提交。\n- 如果需要等待完成，请配合 host wait --operation clean。",
	"cmd.host.clean.usage_line":             "hyperbdrctl host clean --id <host_id> [参数]",
	"cmd.host.clean.usage_notes":            "删除一个或多个主机的验证启动实例。\n\n提交前会检查全部目标主机；只要任一主机正在同步、演练、清理或状态无法确认，整批不提交。\n\n参数来源：\n  --id string\n    操作单个主机时使用。\n\n  --ids string\n    操作多个主机时使用，多个 ID 使用英文逗号分隔。\n\n--id 和 --ids 至少传入一个。\n\n最小命令如下：\n  hyperbdrctl host clean --id <host_id>\n\n如需等待清理完成，可继续执行：\n  hyperbdrctl host wait --id <host_id> --operation clean",
	"cmd.host.deregister.short":             "注销主机",
	"cmd.host.deregister.long":              "删除主机注册记录，可选强制执行。",
	"cmd.host.deregister.examples":          "./hyperbdrctl host deregister --id <host_id>\n./hyperbdrctl host deregister --id <host_id> --force\n./hyperbdrctl host deregister --file ./tmp/deregister-hosts.json",
	"cmd.host.deregister.notes":             "- 写操作。\n- 任一目标主机正在执行任务或状态无法确认时，整批不提交；`--force` 不能绕过该保护。\n- 强制注销前请仔细核对目标 ID。",
	"cmd.host.deregister.usage_line":        "hyperbdrctl host deregister --id <host_id> [参数]",
	"cmd.host.deregister.usage_notes":       "当需要删除主机注册记录时，使用这个命令。\n\n提交前会检查全部目标主机；只要任一主机正在同步、演练、清理或状态无法确认，整批不提交。`--force` 不能绕过该保护。\n\n参数来源：\n  --id string\n    操作单个主机时使用。\n\n  --ids string\n    操作多个主机时使用，多个 ID 使用英文逗号分隔。\n\n--id 和 --ids 至少传入一个。\n\n最小命令如下：\n  hyperbdrctl host deregister --id <host_id>\n\n只有在确认目标主机无误后，才附加下面的参数：\n  --force\n\n如需等待注销完成，可继续执行：\n  hyperbdrctl host wait --id <host_id> --operation deregister",
	"error.host.wait.operation":             "--operation 可选值 sync / boot / clean / deregister / stop-sync",
	"error.host.wait.stop_sync.not_found":   "等待同步停止时未找到主机。",
	"error.host.wait.stop_sync.rolled_back": "停止同步未成功，主机仍在同步。",
	"error.host.wait.stop_sync.status":      "等待同步停止时遇到非预期的主机状态：%s",
	"cmd.host.wait.short":                   "等待主机操作完成",
	"cmd.host.wait.long":                    "轮询主机详情，直到 sync、boot、clean、deregister 或 stop-sync 到达终态。",
	"cmd.host.wait.examples":                "./hyperbdrctl host wait --id <host_id> --operation sync\n./hyperbdrctl host wait --id <host_id> --operation stop-sync\n./hyperbdrctl host wait --id <host_id> --operation clean\n./hyperbdrctl host wait --id <host_id> --operation boot --include-steps",
	"cmd.host.wait.notes":                   "- 只读轮询命令。\n- 只要有任一主机最终失败，命令会返回错误。",
	"cmd.host.wait.usage_line":              "hyperbdrctl host wait --operation <sync|boot|clean|deregister|stop-sync> [参数]",
	"cmd.host.wait.usage_notes":             "当 `host sync`、`host stop-sync`、`host boot`、`host clean` 或 `host deregister` 之后需要确认完成状态时，使用这个命令。\n\n参数来源：\n  --id string\n    等待单个主机操作时使用。\n\n  --ids string\n    等待多个主机操作时使用，多个 ID 使用英文逗号分隔。\n\n--id 和 --ids 至少传入一个。\n\n最小命令示例：\n  hyperbdrctl host wait --id <host_id> --operation sync\n\n如果需要一次等待多个主机，可执行：\n  hyperbdrctl host wait --ids <host_id_1,host_id_2> --operation clean\n\n提交停止同步请求后，可等待同步停止：\n  hyperbdrctl host wait --id <host_id> --operation stop-sync\n\n只有在需要补充最新任务步骤报错时，才附加下面的参数：\n  --include-steps",
}
