package i18n

var policyGroupNotes = [3]string{
	`Use --scene dr for disaster recovery or --scene migration for failback or migration. Omit --scene to use the effective CLI configuration; if unset, the default is dr. Keep the same scene for lookup and subsequent changes.

List disaster-recovery policies:
  hyperbdrctl policy list --scene dr

View creation examples:
  hyperbdrctl policy create --help`,
	`容灾使用 --scene dr；回切或迁移使用 --scene migration。省略时沿用 CLI 的有效配置，未设置时默认 dr。查询和后续变更使用同一场景。

查询容灾策略：
  hyperbdrctl policy list --scene dr

查看创建示例：
  hyperbdrctl policy create --help`,
	`災害復旧は --scene dr、フェイルバックや移行は --scene migration を指定します。省略時は CLI の有効な設定を使い、未設定なら dr です。検索から変更まで同じシーンを使用します。

災害復旧ポリシーの一覧を表示：
  hyperbdrctl policy list --scene dr

作成例を表示：
  hyperbdrctl policy create --help`,
}

var policyListNotes = [3]string{
	`List policies in the configured scene:
  hyperbdrctl policy list

Search by policy name and set pagination:
  hyperbdrctl policy list --scene dr --kw web --page 1 --page-size 10

Use the returned UUID in the same scene to view details:
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
	`查询当前配置场景中的策略：
  hyperbdrctl policy list

按策略名称搜索并指定分页：
  hyperbdrctl policy list --scene dr --kw web --page 1 --page-size 10

在同一场景下使用返回的 UUID 查看详情：
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
	`設定されているシーンのポリシーを表示：
  hyperbdrctl policy list

ポリシー名で検索し、ページを指定：
  hyperbdrctl policy list --scene dr --kw web --page 1 --page-size 10

取得した UUID を使い、同じシーンで詳細を表示：
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
}

var policyDetailNotes = [3]string{
	`Find the policy UUID, then view the settings and rules in the same scene:
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy detail --scene dr --id <policy_uuid>

To delete a rule, copy its full expression from the rules table and use it with --delete on the update command. Preview the change before saving:
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete \
    --retain "month:#1=1d" --dry-run`,
	`查询策略 UUID，再在同一场景下查看配置和规则：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy detail --scene dr --id <policy_uuid>

删除规则时，从规则表复制完整表达式，交给更新命令的 --delete。先预览变更再提交：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete \
    --retain "month:#1=1d" --dry-run`,
	`ポリシーの UUID を取得し、同じシーンで設定とルールを表示：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy detail --scene dr --id <policy_uuid>

ルールを削除する場合は、ルール表から式全体をコピーして更新コマンドの --delete で使います。保存前に変更を確認：
  hyperbdrctl policy update --scene dr --id <policy_uuid> --delete \
    --retain "month:#1=1d" --dry-run`,
}

var policyExportNotes = [3]string{
	`Find the policy UUID and export from the same scene:
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy export --scene dr --id <policy_uuid>

Copy the PowerShell command, change the policy name and activation time, and add --dry-run to review the settings before creating a copy. Host bindings are not exported. If a stored rule cannot be represented without loss, export returns an error instead of a partial command.`,
	`查询策略 UUID，再在同一场景下导出：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy export --scene dr --id <policy_uuid>

复制 PowerShell 命令，修改策略名称和生效时间。创建副本前，追加 --dry-run 核对配置。导出不包含主机关联；规则不能无损转换时会报错，不会输出不完整的命令。`,
	`ポリシーの UUID を取得し、同じシーンから出力：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy export --scene dr --id <policy_uuid>

PowerShell コマンドをコピーし、ポリシー名と有効開始時刻を変更します。コピーを作成する前に --dry-run で設定を確認します。ホストの関連付けは出力されません。情報を失わずに変換できないルールがある場合は、不完全なコマンドを出力せずエラーになります。`,
}

var policyEnableNotes = [3]string{
	`Find policy UUIDs in the target scene:
  hyperbdrctl policy list --scene dr

Enable one policy or several comma-separated policies in that scene:
  hyperbdrctl policy enable --scene dr --ids <policy_uuid>
  hyperbdrctl policy enable --scene dr --ids <policy_uuid_1>,<policy_uuid_2>

The command checks the resulting state. If the state cannot be confirmed, check each reported policy before retrying:
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
	`在目标场景中查询策略 UUID：
  hyperbdrctl policy list --scene dr

在同一场景启用单条策略，或用逗号分隔多个 UUID 批量启用：
  hyperbdrctl policy enable --scene dr --ids <policy_uuid>
  hyperbdrctl policy enable --scene dr --ids <policy_uuid_1>,<policy_uuid_2>

提交后会复查状态。状态未确认时，先查看提示中列出的策略，再决定是否重试：
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
	`対象のシーンでポリシーの UUID を取得：
  hyperbdrctl policy list --scene dr

同じシーンで 1 つ、またはカンマ区切りで複数のポリシーを有効化：
  hyperbdrctl policy enable --scene dr --ids <policy_uuid>
  hyperbdrctl policy enable --scene dr --ids <policy_uuid_1>,<policy_uuid_2>

送信後に状態を確認します。状態を確認できない場合は、再試行する前に表示されたポリシーの詳細を確認します：
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
}

var policyDisableNotes = [3]string{
	`Find policy UUIDs in the target scene. Disabling does not unbind hosts.
  hyperbdrctl policy list --scene dr

Disable one policy or several comma-separated policies in that scene:
  hyperbdrctl policy disable --scene dr --ids <policy_uuid>
  hyperbdrctl policy disable --scene dr --ids <policy_uuid_1>,<policy_uuid_2>

The command checks the resulting state. If the state cannot be confirmed, check each reported policy before retrying:
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
	`在目标场景中查询策略 UUID。禁用不会解除主机关联。
  hyperbdrctl policy list --scene dr

在同一场景禁用单条策略，或用逗号分隔多个 UUID 批量禁用：
  hyperbdrctl policy disable --scene dr --ids <policy_uuid>
  hyperbdrctl policy disable --scene dr --ids <policy_uuid_1>,<policy_uuid_2>

提交后会复查状态。状态未确认时，先查看提示中列出的策略，再决定是否重试：
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
	`対象のシーンでポリシーの UUID を取得します。無効にしてもホストの関連付けは解除されません。
  hyperbdrctl policy list --scene dr

同じシーンで 1 つ、またはカンマ区切りで複数のポリシーを無効化：
  hyperbdrctl policy disable --scene dr --ids <policy_uuid>
  hyperbdrctl policy disable --scene dr --ids <policy_uuid_1>,<policy_uuid_2>

送信後に状態を確認します。状態を確認できない場合は、再試行する前に表示されたポリシーの詳細を確認します：
  hyperbdrctl policy detail --scene dr --id <policy_uuid>`,
}

var policyDeleteNotes = [3]string{
	`Find the policy UUID and check its host bindings in the same scene:
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

If there are host bindings, remove them using the returned host IDs. Remove any resource-group bindings in the platform console. Deletion does not unbind resources.
  hyperbdrctl policy unbind --scene dr --id <policy_uuid> --host-ids <host_ids>

Delete the unbound policy:
  hyperbdrctl policy delete --scene dr --ids <policy_uuid>`,
	`查询策略 UUID，在同一场景检查主机关联：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

存在主机关联时，使用返回的主机 ID 解除关联。资源组关联需在平台控制台解除；删除策略不会自动解绑。
  hyperbdrctl policy unbind --scene dr --id <policy_uuid> --host-ids <host_ids>

删除无关联资源的策略：
  hyperbdrctl policy delete --scene dr --ids <policy_uuid>`,
	`ポリシーの UUID を取得し、同じシーンでホストの関連付けを確認：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

ホストが関連付けられている場合は、取得したホスト ID で解除します。リソースグループの関連付けはプラットフォームのコンソールで解除します。削除時に自動解除は行いません。
  hyperbdrctl policy unbind --scene dr --id <policy_uuid> --host-ids <host_ids>

関連付けのないポリシーを削除：
  hyperbdrctl policy delete --scene dr --ids <policy_uuid>`,
}

var policyHostsNotes = [3]string{
	`Find the policy UUID and list bound hosts in the same scene:
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

Filter and paginate the results when needed:
  hyperbdrctl policy hosts --scene dr --id <policy_uuid> --kw web --page 1 --page-size 10

Use the returned host IDs to unbind hosts in the same scene.`,
	`查询策略 UUID，再在同一场景查看已关联主机：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

按关键字搜索并指定分页：
  hyperbdrctl policy hosts --scene dr --id <policy_uuid> --kw web --page 1 --page-size 10

返回的主机 ID 用于在同一场景解除关联。`,
	`ポリシーの UUID を取得し、同じシーンで関連付け済みのホストを表示：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

キーワードで絞り込み、ページを指定：
  hyperbdrctl policy hosts --scene dr --id <policy_uuid> --kw web --page 1 --page-size 10

取得したホスト ID を使い、同じシーンで関連付けを解除します。`,
}

var policyEligibleHostsNotes = [3]string{
	`List hosts available for binding in the target scene. Hosts must have a boot configuration and not belong to a resource group.
  hyperbdrctl policy eligible-hosts --scene dr

Use the returned host IDs for binding in the same scene:
  hyperbdrctl policy bind --scene dr --id <policy_uuid> --host-ids <host_ids>`,
	`查询目标场景中可关联的主机。主机须具备启动配置，且不属于资源组。
  hyperbdrctl policy eligible-hosts --scene dr

使用返回的主机 ID 在同一场景关联策略：
  hyperbdrctl policy bind --scene dr --id <policy_uuid> --host-ids <host_ids>`,
	`対象のシーンで関連付け可能なホストを表示します。ホストには起動設定が必要で、リソースグループに属していないことが条件です。
  hyperbdrctl policy eligible-hosts --scene dr

取得したホスト ID を使い、同じシーンでポリシーに関連付け：
  hyperbdrctl policy bind --scene dr --id <policy_uuid> --host-ids <host_ids>`,
}

var policyBindNotes = [3]string{
	`Find the policy UUID and eligible host IDs in the same scene:
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy eligible-hosts --scene dr

Bind the selected hosts. An existing binding to another policy in that scene is not replaced.
  hyperbdrctl policy bind --scene dr --id <policy_uuid> --host-ids <host_ids>

Verify the resulting bindings:
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>`,
	`在同一场景查询策略 UUID 和可关联的主机 ID：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy eligible-hosts --scene dr

关联指定主机；不会覆盖主机在该场景下已有的其他策略关联。
  hyperbdrctl policy bind --scene dr --id <policy_uuid> --host-ids <host_ids>

核对关联结果：
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>`,
	`同じシーンでポリシーの UUID と関連付け可能なホストの ID を取得：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy eligible-hosts --scene dr

指定したホストを関連付けます。同じシーンの別のポリシーとの関連付けは上書きしません。
  hyperbdrctl policy bind --scene dr --id <policy_uuid> --host-ids <host_ids>

関連付けの結果を確認：
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>`,
}

var policyUnbindNotes = [3]string{
	`Find the policy UUID and bound host IDs in the same scene:
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

Remove only the selected hosts' bindings to the specified policy:
  hyperbdrctl policy unbind --scene dr --id <policy_uuid> --host-ids <host_ids>

Verify the remaining bindings:
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>`,
	`在同一场景查询策略 UUID 和已关联的主机 ID：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

仅解除所选主机与指定策略的关联：
  hyperbdrctl policy unbind --scene dr --id <policy_uuid> --host-ids <host_ids>

核对剩余关联：
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>`,
	`同じシーンでポリシーの UUID と関連付け済みホストの ID を取得：
  hyperbdrctl policy list --scene dr
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>

選択したホストと指定したポリシーの関連付けのみ解除：
  hyperbdrctl policy unbind --scene dr --id <policy_uuid> --host-ids <host_ids>

残っている関連付けを確認：
  hyperbdrctl policy hosts --scene dr --id <policy_uuid>`,
}
