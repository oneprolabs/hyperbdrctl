package i18n

var policyCreateNotes = [3]string{
	`Set the policy name, IANA time zone, and activation time in that zone. The default snapshot quota is 7. Policies are enabled by default; use --disabled to create a disabled policy. Rules are optional, and creation does not bind hosts.

Multi-line examples use Bash continuation. In PowerShell, remove the trailing backslashes and enter the command on one line.

Create an incremental policy:
  hyperbdrctl policy create --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental 30m

Define rules:
  --incremental and --full each accept one expression. Use 30m, 2h, or 1d for intervals
    of 5–59 minutes, 1–23 hours, or 1–30 days, anchored to the activation time.
    Use "week:mon,fri@02:00" or "month:1,last@00:00" for calendar schedules.
    Weekdays use mon through sun; month days use 1–31 or last. HH:MM is local time.
    For advanced schedules, use a five-field Crontab, e.g. "cron:0 2 * * *".
  --limit-window uses PERIOD@START-END=MBPS. Daily intervals use 1d through 30d;
    weekly and monthly selectors use the same syntax as sync rules. Use HH:MM on
    the same day, with start before end, and a positive integer Mbps per host.
    Repeat the flag for multiple windows of the same period type. Windows must not overlap.
  --retain uses PERIOD:#SEQUENCE=DURATION, for example "month:#1=1d".
    PERIOD is day / week / month / year; #1 selects the first snapshot of that period.
    Sequence and duration are integers from 1 to 128; duration uses d / w / mo / y.
    Repeat for additional rules. Leave snapshot quota for new snapshots.

Review a complete definition locally. --dry-run does not run server-side conflict checks:
  hyperbdrctl policy create --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00" \
    --full "month:11,19@00:00" --limit-window "1d@00:00-01:59=100" \
    --limit-window "1d@02:00-08:59=100" --retain "month:#1=1d" \
    --retain "year:#1=1d" --dry-run

Use the same rule inputs with hyperbdrctl policy check for server validation or
hyperbdrctl policy preview for execution times. Remove --dry-run to create the policy.`,
	`准备策略名称、IANA 时区及该时区下的生效时间。快照配额默认 7；策略默认启用，使用 --disabled 创建禁用策略。规则均可省略；创建不会自动关联主机。

多行示例使用 Bash 续行。在 PowerShell 中去掉行尾的反斜杠，合并为一行执行。

创建增量同步策略：
  hyperbdrctl policy create --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental 30m

定义规则：
  --incremental 和 --full 分别接受一条表达式。用 30m、2h 或 1d 表示间隔；
    分钟允许 5–59，小时允许 1–23，天数允许 1–30，从生效时间起算。
    按日历执行时，使用 "week:mon,fri@02:00" 或 "month:1,last@00:00"。
    星期使用 mon 至 sun；月内日期使用 1–31 或 last（月末）；HH:MM 按策略时区填写。
    高级规则使用五段 Crontab，例如 "cron:0 2 * * *"。
  --limit-window 格式为 周期@开始-结束=限速。按天用 1d 至 30d；按周、按月使用与同步规则相同的选择器。
    开始和结束使用同一天的 HH:MM，开始早于结束；每台主机限速填正整数，单位 Mbps。
    重复传入可添加多个时段，周期类型须一致，时段不得重叠。
  --retain 格式为 周期:#序号=时长，例如 "month:#1=1d"。
    周期为 day / week / month / year，#1 表示该周期内第 1 个快照，不是日期。
    序号和时长均为 1–128 的整数，时长单位为 d / w / mo / y（天 / 周 / 月 / 年）。
    重复传入可添加多条保留规则；快照配额须为新快照留出空间。

在本地查看完整配置。--dry-run 不调用后端校验规则冲突：
  hyperbdrctl policy create --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00" \
    --full "month:11,19@00:00" --limit-window "1d@00:00-01:59=100" \
    --limit-window "1d@02:00-08:59=100" --retain "month:#1=1d" \
    --retain "year:#1=1d" --dry-run

使用相同规则参数运行 hyperbdrctl policy check 可检查冲突，运行 hyperbdrctl policy preview 可查看执行时间。去掉 --dry-run 后创建策略。`,
	`ポリシー名、IANA タイムゾーン、そのタイムゾーンでの有効開始時刻を指定します。スナップショット上限の既定値は 7 です。ポリシーは既定で有効になり、--disabled で無効のまま作成できます。ルールは省略可能で、作成時にホストは関連付けられません。

複数行の例は Bash の行継続を使います。PowerShell では行末のバックスラッシュを除き、1 行にまとめて実行します。

増分同期ポリシーを作成：
  hyperbdrctl policy create --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental 30m

ルールを定義：
  --incremental と --full にはそれぞれ式を 1 つ指定します。30m、2h、1d は間隔を表します。
    5～59 分、1～23 時間、1～30 日を指定し、有効開始時刻を基準に実行します。
    カレンダーで指定するには "week:mon,fri@02:00" または "month:1,last@00:00" を使用します。
    曜日は mon ～ sun、日付は 1～31 または last、時刻はポリシーのタイムゾーンの HH:MM を指定します。
    詳細なスケジュールには "cron:0 2 * * *" のような 5 フィールドの Crontab 式を指定します。
  --limit-window は PERIOD@START-END=MBPS 形式で指定します。日単位は 1d～30d、
    週次と月次は同期と同じ形式です。開始と終了は同日の HH:MM で、開始を終了より前にします。
    ホストごとの制限は正の整数 Mbps です。複数の時間帯には同種の周期を使い、重複させません。
  --retain は PERIOD:#SEQUENCE=DURATION 形式です。例："month:#1=1d"。
    周期は day / week / month / year です。#1 は日付ではなく周期内の最初のスナップショットです。
    順番と期間は 1～128 の整数、期間の単位は d / w / mo / y です。
    複数指定できます。新しいスナップショット用に上限に余裕を残します。

ローカルで設定全体を確認します。--dry-run はサーバー側の競合チェックを実行しません：
  hyperbdrctl policy create --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00" \
    --full "month:11,19@00:00" --limit-window "1d@00:00-01:59=100" \
    --limit-window "1d@02:00-08:59=100" --retain "month:#1=1d" \
    --retain "year:#1=1d" --dry-run

同じルールを hyperbdrctl policy check で検証し、hyperbdrctl policy preview で実行時刻を確認します。作成時は --dry-run を外します。`,
}

var policyUpdateNotes = [3]string{
	`Find the policy UUID and copy current rule expressions from its details. Use the same scene for every step:
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy detail --scene dr --id <policy_uuid>

Change only the quota or replace one sync schedule:
  hyperbdrctl policy update --scene dr --id <policy_uuid> --snapshot-quota 14
  hyperbdrctl policy update --scene dr --id <policy_uuid> --full "month:11,19@03:00"

Add a rule without replacing existing rules, or delete exactly the rule shown in the details:
  hyperbdrctl policy update --scene dr --id <policy_uuid> --add --limit-window "1d@09:00-18:00=50"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --retain "month:#1=1d"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --incremental "30m"

Change the rate of an existing window by deleting it and then adding the new one:
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --limit-window "1d@00:00-01:59=100"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --add --limit-window "1d@00:00-01:59=80"

Updating --limit-window or --retain requires --add or --delete; do not combine these actions. Repeat limit or retention flags
to edit several rules together. Delete matches the entire expression, including any off: prefix
shown in the details. Unspecified rules are preserved. Updating an enabled policy can rebuild schedules.
Delete and add are separate updates. If adding fails, the deleted rule is not automatically restored.

Review the differences against the current policy. --dry-run reads the policy but does not run server-side conflict checks or save changes:
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --retain "month:#1=1d" --dry-run

Add --vertical to display the difference table vertically. Remove --dry-run to validate and submit the update.`,
	`先查策略 UUID，再从详情复制现有规则表达式。查询和更新使用同一场景：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy detail --scene dr --id <policy_uuid>

只修改快照配额，或只替换一条同步规则：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --snapshot-quota 14
  hyperbdrctl policy update --scene dr --id <policy_uuid> --full "month:11,19@03:00"

追加规则不覆盖已有规则；删除时填写详情中的完整表达式：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --add --limit-window "1d@09:00-18:00=50"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --retain "month:#1=1d"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --incremental "30m"

修改已有时段的限速时，先删除原规则，再添加新规则：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --limit-window "1d@00:00-01:59=100"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --add --limit-window "1d@00:00-01:59=80"

更新 --limit-window 或 --retain 时必须搭配 --add 或 --delete，两者不可同用。可重复传入限速或保留规则，合并为一次更新。
删除按完整表达式匹配；详情显示 off: 前缀时一并复制。未指定的规则原样保留。
更新已启用的策略可能重建调度。
删除和添加是两次更新；添加失败时，已删除的规则不会自动恢复。

查看与现有策略的差异。--dry-run 读取现有策略，不调用后端校验冲突，也不保存：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --retain "month:#1=1d" --dry-run

追加 --vertical 可纵向显示差异表。去掉 --dry-run 后校验并提交更新。`,
	`UUID を取得して詳細から現在のルール式をコピーします。検索と更新は同じシーンで行います：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy detail --scene dr --id <policy_uuid>

上限のみを変更、または同期ルールを 1 つ置換：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --snapshot-quota 14
  hyperbdrctl policy update --scene dr --id <policy_uuid> --full "month:11,19@03:00"

既存ルールを上書きせずに追加、または詳細の式と一致するルールを削除：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --add --limit-window "1d@09:00-18:00=50"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --retain "month:#1=1d"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --incremental "30m"

既存の時間帯の制限を変更するには、旧ルールを削除して新しいルールを追加：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --limit-window "1d@00:00-01:59=100"
  hyperbdrctl policy update --scene dr --id <policy_uuid> --add --limit-window "1d@00:00-01:59=80"

--limit-window または --retain の更新には --add または --delete が必要です。両方は同時に指定しません。時間帯と保持ルールは繰り返し指定してまとめて更新できます。
削除時は完全な式を指定し、詳細に off: が表示される場合は含めます。未指定のルールは保持されます。
有効なポリシーの更新時はスケジュールが再作成されることがあります。
削除と追加は別々の更新です。追加に失敗しても削除したルールは自動で復元されません。

既存ポリシーとの差分を表示します。--dry-run は既存ポリシーを読み取りますが、サーバー側の競合チェックや保存は行いません：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete --retain "month:#1=1d" --dry-run

--vertical で差分を縦方向に表示します。--dry-run を外すと検証して更新します。`,
}

var policyCheckNotes = [3]string{
	`Use the same rule expressions and scene as for creation. The server checks the submitted rules for conflicts without saving a policy. This command does not look up an existing policy by UUID or calculate execution times.

Check a monthly sync rule (Bash example):
  hyperbdrctl policy check --scene dr --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00"`,
	`使用与创建时相同的规则表达式和场景。后端检查传入规则的冲突，不保存策略。本命令不按 UUID 查询现有策略，也不计算执行时间。

校验月度同步规则（Bash 示例）：
  hyperbdrctl policy check --scene dr --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00"`,
	`作成時と同じルール式とシーンを指定します。サーバーは送信されたルールの競合を検証しますが、ポリシーは保存しません。UUID による既存ポリシーの検索や実行時刻の計算は行いません。

月次同期ルールを検証（Bash の例）：
  hyperbdrctl policy check --scene dr --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00"`,
}

var policyPreviewNotes = [3]string{
	`Use the same rule expressions and scene as for creation. The server calculates execution times for the selected window without saving a policy. Snapshot retention results are simulated, not live snapshot data.

Filter the 31-day preview to incremental sync (Bash example):
  hyperbdrctl policy preview --scene dr --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00" \
    --days 31 --type incremental

The window starts on the activation date in the policy time zone. Set --from-date to start on a different date. No events in the window does not mean the policy is invalid; extend --days for weekly or monthly schedules. Use the check command to validate conflicts.`,
	`使用与创建时相同的规则表达式和场景。后端计算指定窗口内的执行时间，不保存策略。快照保留结果为模拟结果，不代表实际快照。

预览 31 天，仅显示增量同步（Bash 示例）：
  hyperbdrctl policy preview --scene dr --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00" \
    --days 31 --type incremental

窗口默认从策略时区下的生效日期开始；用 --from-date 更改起始日期。窗口内没有执行点不代表策略无效；预览周、月规则时增大 --days。检查规则冲突使用 check 命令。`,
	`作成時と同じルール式とシーンを指定します。サーバーは指定期間内の実行時刻を計算しますが、ポリシーは保存しません。スナップショット保持の結果はシミュレーションであり、実際のスナップショットではありません。

31 日間の増分同期のみをプレビュー（Bash の例）：
  hyperbdrctl policy preview --scene dr --name web-dr --timezone Asia/Shanghai \
    --start-time "2030-01-01 02:00:00" --incremental "month:last@00:00" \
    --days 31 --type incremental

既定ではポリシーのタイムゾーンでの有効開始日から表示します。--from-date で開始日を変更します。期間内に実行予定がなくてもポリシーが無効とは限りません。週次や月次では --days を増やします。競合は check コマンドで検証します。`,
}
