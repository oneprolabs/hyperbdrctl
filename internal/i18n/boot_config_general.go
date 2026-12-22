package i18n

const (
	generalBlockApplyNotesEN = `Before the first sync, find the source disks, transition host and target devices:
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl transition-host list --storage-type block
  hyperbdrctl transition-host disks --id <gateway_id>

Use the transition host ID as --storage-id. Provide one --disk-map per source disk.
Use --boot-disk-id when no single source disk is marked as bootable.

Preview without saving:
  hyperbdrctl host boot-config apply --id <host_id> --cloud-type generalstorage \
    --storage-type block --storage-id <gateway_id> --disk-map <source_disk_id>=/dev/vda \
    --preview-request

Remove --preview-request to save without starting synchronization or recovery. Verify the saved configuration:
  hyperbdrctl host boot-config get --id <host_id> --output json`
	generalObjectApplyNotesEN = `Before the first sync, find the source host and a bucket already configured in HyperBDR:
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl oss list --output json

Use the bucket's storage ID as --storage-id. New configurations default to public_endpoint for writes and internal_endpoint for reads.
Use --network-addr-for-write-data and --network-addr-for-read-data to select endpoints from that bucket. Existing selections are kept unless explicitly changed.

Preview without saving:
  hyperbdrctl host boot-config apply --id <host_id> --cloud-type generalstorage \
    --storage-type object --storage-id <object_storage_id> --preview-request

Remove --preview-request to save without starting synchronization or recovery. Verify the saved configuration:
  hyperbdrctl host boot-config get --id <host_id> --output json

Assign the transition host and target disks after synchronization:
  hyperbdrctl host boot-config update --help`
	generalBlockApplyNotesZH = `首次同步前，查询源盘、过渡主机和目标设备：
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl transition-host list --storage-type block
  hyperbdrctl transition-host disks --id <gateway_id>

--storage-id 填过渡主机 ID。每块源盘指定一次 --disk-map。
源盘没有唯一启动盘标记时，使用 --boot-disk-id。

预览配置，不保存：
  hyperbdrctl host boot-config apply --id <host_id> --cloud-type generalstorage \
    --storage-type block --storage-id <gateway_id> --disk-map <source_disk_id>=/dev/vda \
    --preview-request

去掉 --preview-request 保存配置，不启动同步或恢复。回读配置：
  hyperbdrctl host boot-config get --id <host_id> --output json`
	generalObjectApplyNotesZH = `首次同步前，查询源主机及已在 HyperBDR 配置的 Bucket：
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl oss list --output json

--storage-id 填 Bucket 的存储 ID。新配置默认通过 public_endpoint 写入，通过 internal_endpoint 读取。
使用 --network-addr-for-write-data 和 --network-addr-for-read-data 选择同一 Bucket 的端点。未显式指定时保留已有端点。

预览配置，不保存：
  hyperbdrctl host boot-config apply --id <host_id> --cloud-type generalstorage \
    --storage-type object --storage-id <object_storage_id> --preview-request

去掉 --preview-request 保存配置，不启动同步或恢复。回读配置：
  hyperbdrctl host boot-config get --id <host_id> --output json

同步完成后再设置过渡主机和目标磁盘：
  hyperbdrctl host boot-config update --help`
	generalBlockApplyNotesJA = `初回同期の前にソースディスク、中継ホスト、対象デバイスを確認します。
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl transition-host list --storage-type block
  hyperbdrctl transition-host disks --id <gateway_id>

--storage-id に中継ホスト ID を指定します。ソースディスクごとに --disk-map を指定します。
起動ディスクを一意に判定できない場合は --boot-disk-id を指定します。

保存せずに構成をプレビューします。
  hyperbdrctl host boot-config apply --id <host_id> --cloud-type generalstorage \
    --storage-type block --storage-id <gateway_id> --disk-map <source_disk_id>=/dev/vda \
    --preview-request

--preview-request を外して構成を保存します。同期や復旧は開始しません。保存結果を確認します。
  hyperbdrctl host boot-config get --id <host_id> --output json`
	generalObjectApplyNotesJA = `初回同期の前にソースホストと HyperBDR に設定済みのバケットを確認します。
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl oss list --output json

--storage-id にバケットのストレージ ID を指定します。新規構成ではデフォルトで public_endpoint に書き込み、internal_endpoint から読み取ります。
--network-addr-for-write-data と --network-addr-for-read-data で同じバケットのエンドポイントを選択します。明示的に指定しない場合、既存の選択を維持します。

保存せずに構成をプレビューします。
  hyperbdrctl host boot-config apply --id <host_id> --cloud-type generalstorage \
    --storage-type object --storage-id <object_storage_id> --preview-request

--preview-request を外して構成を保存します。同期や復旧は開始しません。保存結果を確認します。
  hyperbdrctl host boot-config get --id <host_id> --output json

同期後に中継ホストと対象ディスクを指定します。
  hyperbdrctl host boot-config update --help`
)

var generalBootConfigEN = map[string]string{
	"cmd.host.boot_config.short":           "Manage host boot configuration",
	"cmd.host.boot_config.usage_line":      "hyperbdrctl host boot-config <command> [flags]",
	"cmd.host.boot_config.usage_notes":     "Read an existing configuration:\n  hyperbdrctl host boot-config get --id <host_id>\n\nConfigure general platform storage before synchronization:\n  hyperbdrctl host boot-config apply --help\n\nAssign the transition host and target disks after object-storage synchronization:\n  hyperbdrctl host boot-config update --help",
	"cmd.host.boot_config.get.usage_notes": "Read the boot configuration of the specified host:\n  hyperbdrctl host boot-config get --id <host_id>",
	"cmd.host.boot_config.apply.short":     "Configure host recovery on a general platform",
	"cmd.host.boot_config.apply.usage_notes": `Select the help for the storage type:
  hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type block --help
  hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type object --help

Block Storage:
` + generalBlockApplyNotesEN + `

Object Storage:
` + generalObjectApplyNotesEN,
	"cmd.host.boot_config.apply.block.short":        "Configure general platform block storage before synchronization",
	"cmd.host.boot_config.apply.block.usage_line":   "hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type block [flags]",
	"cmd.host.boot_config.apply.block.usage_notes":  generalBlockApplyNotesEN,
	"cmd.host.boot_config.apply.object.short":       "Configure general platform object storage before synchronization",
	"cmd.host.boot_config.apply.object.usage_line":  "hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type object [flags]",
	"cmd.host.boot_config.apply.object.usage_notes": generalObjectApplyNotesEN,
	"cmd.host.boot_config.update.short":             "Update the recovery target for a general platform object-storage host",
	"cmd.host.boot_config.update.usage_notes": `Complete object-storage synchronization before updating the recovery target.

Find the source disks, transition host and target disks:
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl transition-host list --storage-type object
  hyperbdrctl transition-host disks --id <gateway_id>

Preview the disk pairing without saving:
  hyperbdrctl host boot-config update --id <host_id> --gateway-id <gateway_id> \
    --disk-map <source_disk_id>=/dev/vdb --preview-request

Repeat --disk-map for every source disk. Use --boot-disk-id to select a different boot disk or resolve an ambiguous selection.
Use only target disks reserved for recovery. Recovery can overwrite those disks.
Remove --preview-request to save the pairing. This neither changes the bucket nor starts recovery.
If the saves cannot both be verified, inspect the saved pairing before retrying or starting recovery.

Verify the configuration and find a recovery point:
  hyperbdrctl host boot-config get --id <host_id> --output json
  hyperbdrctl host snapshots --id <host_id> --status create_done --integrity true --output json`,
	"flag.gateway-id":      "Transition host ID",
	"flag.driver-fix":      "Run driver adaptation for general platform object storage",
	"flag.reboot":          "Allow automatic reboot for general platform object storage",
	"table.gateway_id":     "Gateway ID",
	"table.no_op":          "No Change",
	"table.boot_config_id": "Boot Configuration ID",
	"error.boot_config.general.recovery_disk_limit":       "This recovery workflow supports at most %d source disks to prevent incorrect disk ordering",
	"error.boot_config.general.recovery_required":         "--id, --gateway-id and one --disk-map per source disk are required",
	"error.boot_config.general.recovery_bound":            "Host %s already uses transition host %s; switching targets is not supported",
	"error.boot_config.general.recovery_mapping_conflict": "Gateway %s has an unverifiable or conflicting disk mapping; inspect both configurations before retrying",
	"error.boot_config.general.recovery_mapping_write":    "Gateway %s disk mapping could not be confirmed; the host boot configuration was not changed. Read back both configurations before retrying%s",
	"error.boot_config.general.recovery_config_write":     "Gateway %s disk mapping was verified, but boot configuration %s could not be confirmed. Inspect both configurations before retrying or starting recovery%s",
	"error.boot_config.general.recovery_state":            "Host %s must have completed synchronization and have no active recovery instance",
	"error.boot_config.general.recovery_mode":             "Host %s does not have a usable general platform object-storage boot configuration",
	"error.boot_config.general.recovery_mapping_read":     "Could not read the persisted disk mapping of gateway %s",
	"error.boot_config.general.recovery_snapshot":         "No matching complete and intact recovery snapshot for host %s",
	"error.boot_config.general.recovery_boot_required":    "General platform object storage requires --snapshot-id and --boot-instance-purpose with drill or \"take over\"",
	"error.boot_config.general.recovery_boot_flags":       "Unsupported option or value for general platform object-storage boot: %s",
	"error.boot_config.general.recovery_unpaired":         "Host %s has no complete disk pairing; run host boot-config update before starting recovery",
	"error.boot_config.general.recovery_boot_submit":      "Could not confirm recovery submission for host %s; inspect the host state before retrying: %s",
	"flag.disk-map":                                  "Source disk ID and target device, <source_disk_id>=<device_path> (repeatable)",
	"flag.boot-disk-id":                              "Source boot disk ID",
	"error.boot_config.general.required":             "--id, --storage-id and at least one --disk-map are required",
	"error.boot_config.general.host_state":           "Host %s is not a registered host eligible for boot configuration before sync",
	"error.boot_config.general.existing":             "The existing boot configuration uses a different platform, storage type or storage target; it was not overwritten",
	"error.boot_config.general.gateway_state":        "Gateway %s is offline, in use, completed or reserved by another configuration",
	"error.boot_config.general.gateway_fields":       "Gateway %s did not return a name and storage pool",
	"error.boot_config.general.os_type":              "Could not determine Linux or Windows for host %s",
	"error.boot_config.general.disk_coverage":        "Provide one mapping for every source disk ID returned by host detail",
	"error.boot_config.general.disk_capacity":        "Source disk %s has no valid capacity",
	"error.boot_config.general.boot_disk":            "Use --boot-disk-id to select exactly one mapped source disk as the boot disk",
	"error.boot_config.general.target_disk":          "Target device %s is missing, ambiguous or has no valid capacity",
	"error.boot_config.general.duplicate_disk":       "Target device %s is mapped more than once",
	"error.boot_config.general.undersized":           "Target %s (%g GB) is smaller than source disk %s (%g GB)",
	"error.boot_config.general.arguments":            "Unexpected positional argument; use named flags",
	"error.boot_config.general.mode":                 "Use --cloud-type generalstorage and select --storage-type block or object",
	"error.boot_config.general.disk_flag":            "Use --disk-map <source_disk_id>=<device_path> once per source disk",
	"error.boot_config.general.object_required":      "--id and --storage-id are required for object storage",
	"error.boot_config.general.object_storage":       "Storage %s is not an available configured object storage bucket",
	"error.boot_config.general.object_pool":          "Object storage %s has no usable storage pool for this configuration",
	"error.boot_config.general.object_disks":         "Host %s has missing or duplicate source disk IDs, or multiple boot disks",
	"error.boot_config.general.object_selector":      "Invalid endpoint selector %q; use public_endpoint or internal_endpoint",
	"error.boot_config.general.object_endpoint":      "The bucket has no address configured for %s",
	"error.boot_config.general.object_network_flags": "The read and write endpoint flags are only for --storage-type object",
	"error.boot_config.general.block_disk_flags":     "--disk-map and --boot-disk-id are only for --storage-type block",
	"boot_config.general.platform_name":              "General Platform",
	"boot_config.general.public_network":             "Public Network",
	"boot_config.general.private_network":            "Private Network",
}

var generalBootConfigZH = map[string]string{
	"cmd.host.boot_config.short":           "管理主机启动配置",
	"cmd.host.boot_config.usage_line":      "hyperbdrctl host boot-config <命令> [参数]",
	"cmd.host.boot_config.usage_notes":     "查看已有配置：\n  hyperbdrctl host boot-config get --id <host_id>\n\n同步前配置通用平台存储：\n  hyperbdrctl host boot-config apply --help\n\n对象存储同步完成后，设置过渡主机及目标磁盘：\n  hyperbdrctl host boot-config update --help",
	"cmd.host.boot_config.get.usage_notes": "查看指定主机的启动配置：\n  hyperbdrctl host boot-config get --id <host_id>",
	"cmd.host.boot_config.apply.short":     "配置主机的通用平台启动配置",
	"cmd.host.boot_config.apply.usage_notes": `按存储类型查看帮助：
  hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type block --help
  hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type object --help

块存储：
` + generalBlockApplyNotesZH + `

对象存储：
` + generalObjectApplyNotesZH,
	"cmd.host.boot_config.apply.block.short":        "在同步前配置通用平台块存储",
	"cmd.host.boot_config.apply.block.usage_line":   "hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type block [参数]",
	"cmd.host.boot_config.apply.block.usage_notes":  generalBlockApplyNotesZH,
	"cmd.host.boot_config.apply.object.short":       "在同步前配置通用平台对象存储",
	"cmd.host.boot_config.apply.object.usage_line":  "hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type object [参数]",
	"cmd.host.boot_config.apply.object.usage_notes": generalObjectApplyNotesZH,
	"cmd.host.boot_config.update.short":             "更新通用平台对象存储主机的恢复目标",
	"cmd.host.boot_config.update.usage_notes": `完成对象存储同步后，再更新恢复目标。

查询源盘、过渡主机和目标磁盘：
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl transition-host list --storage-type object
  hyperbdrctl transition-host disks --id <gateway_id>

预览磁盘配对，不保存：
  hyperbdrctl host boot-config update --id <host_id> --gateway-id <gateway_id> \
    --disk-map <source_disk_id>=/dev/vdb --preview-request

每块源盘指定一次 --disk-map。指定其他启动盘或无法唯一确定启动盘时，使用 --boot-disk-id。
仅选择专用于恢复的目标盘。恢复可能覆盖目标盘数据。
去掉 --preview-request 保存配对。不更换 Bucket，也不启动恢复。
若未能确认两处均已保存，先核对配对，再决定是否重试或启动。

回读配置并查询恢复点：
  hyperbdrctl host boot-config get --id <host_id> --output json
  hyperbdrctl host snapshots --id <host_id> --status create_done --integrity true --output json`,
	"flag.gateway-id":      "过渡主机 ID",
	"flag.driver-fix":      "为通用平台对象存储执行驱动适配",
	"flag.reboot":          "允许通用平台对象存储恢复时自动重启",
	"table.gateway_id":     "过渡主机 ID",
	"table.no_op":          "无变更",
	"table.boot_config_id": "启动配置 ID",
	"error.boot_config.general.recovery_disk_limit":       "为避免磁盘顺序错配，此恢复流程最多支持 %d 块源盘",
	"error.boot_config.general.recovery_required":         "必须指定 --id、--gateway-id，并为每块源盘指定一项 --disk-map",
	"error.boot_config.general.recovery_bound":            "主机 %s 已绑定过渡主机 %s，不支持直接切换",
	"error.boot_config.general.recovery_mapping_conflict": "过渡主机 %s 的磁盘映射有冲突或归属不明，请核对两处配置再重试",
	"error.boot_config.general.recovery_mapping_write":    "未能确认过渡主机 %s 的磁盘映射；未更新主机启动配置。重试前先回读两处配置%s",
	"error.boot_config.general.recovery_config_write":     "过渡主机 %s 的磁盘映射已验证，但未能确认启动配置 %s。重试或启动前先核对两处配置%s",
	"error.boot_config.general.recovery_state":            "主机 %s 必须已完成同步，且没有活动的恢复实例",
	"error.boot_config.general.recovery_mode":             "主机 %s 没有可用的通用平台对象存储启动配置",
	"error.boot_config.general.recovery_mapping_read":     "无法读取过渡主机 %s 已保存的磁盘映射",
	"error.boot_config.general.recovery_snapshot":         "主机 %s 没有匹配的已完成且完整的恢复快照",
	"error.boot_config.general.recovery_boot_required":    "通用平台对象存储必须指定 --snapshot-id，并将 --boot-instance-purpose 设为 drill 或 \"take over\"",
	"error.boot_config.general.recovery_boot_flags":       "通用平台对象存储启动不支持该参数或取值：%s",
	"error.boot_config.general.recovery_unpaired":         "主机 %s 的磁盘配对不完整，启动前先执行 host boot-config update",
	"error.boot_config.general.recovery_boot_submit":      "无法确认主机 %s 的恢复启动请求是否受理；重试前先查看主机状态：%s",
	"flag.disk-map":                                  "源盘 ID 与目标设备，格式 <source_disk_id>=<device_path>，可重复",
	"flag.boot-disk-id":                              "源端启动盘 ID",
	"error.boot_config.general.required":             "必须指定 --id、--storage-id 和至少一项 --disk-map",
	"error.boot_config.general.host_state":           "主机 %s 未处于可在同步前修改启动配置的注册完成状态",
	"error.boot_config.general.existing":             "已有启动配置使用不同的平台、存储类型或存储目标，未覆盖",
	"error.boot_config.general.gateway_state":        "过渡主机 %s 离线、已使用、已完成或被其他配置占用",
	"error.boot_config.general.gateway_fields":       "过渡主机 %s 未返回名称或存储池",
	"error.boot_config.general.os_type":              "无法判定主机 %s 的系统类型为 Linux 或 Windows",
	"error.boot_config.general.disk_coverage":        "请为主机详情返回的每个源盘 ID 提供一项映射",
	"error.boot_config.general.disk_capacity":        "源盘 %s 未返回有效容量",
	"error.boot_config.general.boot_disk":            "请用 --boot-disk-id 从已映射源盘中指定唯一的启动盘",
	"error.boot_config.general.target_disk":          "目标设备 %s 不存在、不唯一或容量无效",
	"error.boot_config.general.duplicate_disk":       "目标设备 %s 不能重复映射",
	"error.boot_config.general.undersized":           "目标设备 %s（%g GB）小于源盘 %s（%g GB）",
	"error.boot_config.general.arguments":            "不支持位置参数，请使用命名参数",
	"error.boot_config.general.mode":                 "请指定 --cloud-type generalstorage，并选择 --storage-type block 或 object",
	"error.boot_config.general.disk_flag":            "请为每块源盘指定一次 --disk-map <source_disk_id>=<device_path>",
	"error.boot_config.general.object_required":      "对象存储必须指定 --id 和 --storage-id",
	"error.boot_config.general.object_storage":       "存储 %s 不是已配置且可用的对象存储 Bucket",
	"error.boot_config.general.object_pool":          "对象存储 %s 没有此配置可用的存储池",
	"error.boot_config.general.object_disks":         "主机 %s 的源盘 ID 缺失、重复，或标记了多块启动盘",
	"error.boot_config.general.object_selector":      "端点选择值 %q 无效，请使用 public_endpoint 或 internal_endpoint",
	"error.boot_config.general.object_endpoint":      "该 Bucket 未配置 %s 的地址",
	"error.boot_config.general.object_network_flags": "读写端点参数只适用于 --storage-type object",
	"error.boot_config.general.block_disk_flags":     "--disk-map 和 --boot-disk-id 只适用于 --storage-type block",
	"boot_config.general.platform_name":              "通用平台",
	"boot_config.general.public_network":             "公网",
	"boot_config.general.private_network":            "内网",
}

var generalBootConfigJA = map[string]string{
	"cmd.host.boot_config.short":           "ホストの起動構成を管理",
	"cmd.host.boot_config.usage_line":      "hyperbdrctl host boot-config <コマンド> [フラグ]",
	"cmd.host.boot_config.usage_notes":     "既存の構成を確認します。\n  hyperbdrctl host boot-config get --id <host_id>\n\n同期前に汎用プラットフォームのストレージを設定します。\n  hyperbdrctl host boot-config apply --help\n\nオブジェクトストレージの同期後に中継ホストと対象ディスクを指定します。\n  hyperbdrctl host boot-config update --help",
	"cmd.host.boot_config.get.usage_notes": "指定したホストの起動構成を確認します。\n  hyperbdrctl host boot-config get --id <host_id>",
	"cmd.host.boot_config.apply.short":     "汎用プラットフォームのホスト起動構成を設定",
	"cmd.host.boot_config.apply.usage_notes": `ストレージ種別に対応するヘルプを表示します。
  hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type block --help
  hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type object --help

ブロックストレージ：
` + generalBlockApplyNotesJA + `

オブジェクトストレージ：
` + generalObjectApplyNotesJA,
	"cmd.host.boot_config.apply.block.short":        "同期前に汎用プラットフォームのブロックストレージを設定",
	"cmd.host.boot_config.apply.block.usage_line":   "hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type block [フラグ]",
	"cmd.host.boot_config.apply.block.usage_notes":  generalBlockApplyNotesJA,
	"cmd.host.boot_config.apply.object.short":       "同期前に汎用プラットフォームのオブジェクトストレージを設定",
	"cmd.host.boot_config.apply.object.usage_line":  "hyperbdrctl host boot-config apply --cloud-type generalstorage --storage-type object [フラグ]",
	"cmd.host.boot_config.apply.object.usage_notes": generalObjectApplyNotesJA,
	"cmd.host.boot_config.update.short":             "汎用プラットフォームのオブジェクトストレージホストの復旧先を更新",
	"cmd.host.boot_config.update.usage_notes": `オブジェクトストレージへの同期を完了してから復旧先を更新します。

ソースディスク、中継ホスト、対象ディスクを確認します。
  hyperbdrctl host detail --id <host_id> --output json
  hyperbdrctl transition-host list --storage-type object
  hyperbdrctl transition-host disks --id <gateway_id>

ディスクの割り当てを書き込まずにプレビューします。
  hyperbdrctl host boot-config update --id <host_id> --gateway-id <gateway_id> \
    --disk-map <source_disk_id>=/dev/vdb --preview-request

ソースディスクごとに --disk-map を指定します。起動ディスクの変更や一意に特定できない場合は --boot-disk-id を指定します。
復旧専用のディスクを選択します。復旧時に対象ディスクのデータが上書きされる場合があります。
--preview-request を外して割り当てを保存します。バケットの変更や復旧の開始は行いません。
両方の保存を確認できない場合は、再試行や復旧の前に割り当てを確認します。

保存した構成と復旧ポイントを確認します。
  hyperbdrctl host boot-config get --id <host_id> --output json
  hyperbdrctl host snapshots --id <host_id> --status create_done --integrity true --output json`,
	"flag.gateway-id":      "中継ホスト ID",
	"flag.driver-fix":      "汎用プラットフォームのオブジェクトストレージでドライバーを適応",
	"flag.reboot":          "汎用プラットフォームのオブジェクトストレージ復旧で自動再起動を許可",
	"table.gateway_id":     "中継ホスト ID",
	"table.no_op":          "変更なし",
	"table.boot_config_id": "起動構成 ID",
	"error.boot_config.general.recovery_disk_limit":       "ディスク順序の誤りを防ぐため、この復旧フローで使用できるソースディスクは最大 %d 台です",
	"error.boot_config.general.recovery_required":         "--id、--gateway-id、および各ソースディスクの --disk-map が必要です",
	"error.boot_config.general.recovery_bound":            "ホスト %s は中継ホスト %s に割り当て済みです。復旧先は切り替えられません",
	"error.boot_config.general.recovery_mapping_conflict": "中継ホスト %s のディスクの割り当てが競合しているか、所有者を確認できません。再試行前に両方の構成を確認してください",
	"error.boot_config.general.recovery_mapping_write":    "中継ホスト %s のディスクの割り当てを確認できませんでした。起動構成は更新していません。再試行前に両方の構成を確認してください%s",
	"error.boot_config.general.recovery_config_write":     "中継ホスト %s の割り当ては確認できましたが、起動構成 %s は確認できません。再試行や復旧の前に両方の構成を確認してください%s",
	"error.boot_config.general.recovery_state":            "ホスト %s は同期を完了しており、アクティブな復旧インスタンスがない状態である必要があります",
	"error.boot_config.general.recovery_mode":             "ホスト %s に利用可能な汎用プラットフォームのオブジェクトストレージ起動構成がありません",
	"error.boot_config.general.recovery_mapping_read":     "中継ホスト %s に保存されたディスクの割り当てを取得できません",
	"error.boot_config.general.recovery_snapshot":         "ホスト %s に一致する作成済みで完全な復旧スナップショットがありません",
	"error.boot_config.general.recovery_boot_required":    "汎用プラットフォームのオブジェクトストレージでは --snapshot-id と、drill または \"take over\" を指定する --boot-instance-purpose が必要です",
	"error.boot_config.general.recovery_boot_flags":       "汎用プラットフォームのオブジェクトストレージの起動に未対応のオプションまたは値です：%s",
	"error.boot_config.general.recovery_unpaired":         "ホスト %s のディスクの割り当てが未完了です。復旧の前に host boot-config update を実行してください",
	"error.boot_config.general.recovery_boot_submit":      "ホスト %s の復旧リクエストを確認できませんでした。再試行前にホストの状態を確認してください：%s",
	"flag.disk-map":                                  "ソースディスク ID と対象デバイス、形式 <source_disk_id>=<device_path>（繰り返し指定可能）",
	"flag.boot-disk-id":                              "ソース起動ディスク ID",
	"error.boot_config.general.required":             "--id、--storage-id および少なくとも 1 つの --disk-map が必要です",
	"error.boot_config.general.host_state":           "ホスト %s は同期前に起動構成を変更できる登録完了状態ではありません",
	"error.boot_config.general.existing":             "既存の構成は異なるプラットフォーム、ストレージ種別または保存先を使用しています。上書きしませんでした",
	"error.boot_config.general.gateway_state":        "ゲートウェイ %s はオフライン、使用中、完了済み、または別の構成で予約されています",
	"error.boot_config.general.gateway_fields":       "ゲートウェイ %s の名前またはストレージプールを取得できませんでした",
	"error.boot_config.general.os_type":              "ホスト %s の OS を Linux または Windows と判定できませんでした",
	"error.boot_config.general.disk_coverage":        "ホスト詳細の各ソースディスク ID にマッピングを指定してください",
	"error.boot_config.general.disk_capacity":        "ソースディスク %s の容量が無効です",
	"error.boot_config.general.boot_disk":            "--boot-disk-id でマッピング済みの起動ディスクを 1 つ指定してください",
	"error.boot_config.general.target_disk":          "対象デバイス %s が見つからないか、一意でないか、容量が無効です",
	"error.boot_config.general.duplicate_disk":       "対象デバイス %s は既にマッピングされています",
	"error.boot_config.general.undersized":           "対象デバイス %s（%g GB）はソースディスク %s（%g GB）より小さいです",
	"error.boot_config.general.arguments":            "位置引数は使用できません。名前付きフラグを使用してください",
	"error.boot_config.general.mode":                 "--cloud-type generalstorage を指定し、--storage-type block または object を選択してください",
	"error.boot_config.general.disk_flag":            "各ソースディスクにつき --disk-map <source_disk_id>=<device_path> を 1 回指定してください",
	"error.boot_config.general.object_required":      "オブジェクトストレージには --id と --storage-id が必要です",
	"error.boot_config.general.object_storage":       "ストレージ %s は利用可能な設定済みオブジェクトストレージバケットではありません",
	"error.boot_config.general.object_pool":          "オブジェクトストレージ %s にこの構成で使用できるプールがありません",
	"error.boot_config.general.object_disks":         "ホスト %s のソースディスク ID がないか重複しているか、複数の起動ディスクが指定されています",
	"error.boot_config.general.object_selector":      "エンドポイントセレクター %q は無効です。public_endpoint または internal_endpoint を指定してください",
	"error.boot_config.general.object_endpoint":      "バケットに %s のアドレスが設定されていません",
	"error.boot_config.general.object_network_flags": "読み書きのエンドポイントは --storage-type object 専用です",
	"error.boot_config.general.block_disk_flags":     "--disk-map と --boot-disk-id は --storage-type block 専用です",
	"boot_config.general.platform_name":              "汎用プラットフォーム",
	"boot_config.general.public_network":             "パブリックネットワーク",
	"boot_config.general.private_network":            "プライベートネットワーク",
}
