package i18n

var hostJA = japaneseFragment(hostEN)

var hostStopSyncJA = map[string]string{
	"cmd.host.stop_sync.short":                 "ホストの同期を停止",
	"cmd.host.stop_sync.long":                  "1 台以上のホストの同期停止を要求します。",
	"cmd.host.stop_sync.examples":              "hyperbdrctl host stop-sync --id <host_id>\nhyperbdrctl host stop-sync --ids <host_id_1,host_id_2>",
	"cmd.host.stop_sync.notes":                 "- 選択したホストがすべて事前確認を通過した場合のみ送信します。\n- 同期が停止するまで待機しません。",
	"cmd.host.stop_sync.usage_line":            "hyperbdrctl host stop-sync [--id <host_id>] [--ids <host_id_1,host_id_2>] [オプション]",
	"cmd.host.stop_sync.usage_notes":           "最初にホスト ID を確認します。\n  hyperbdrctl host list\n\n--id または --ids を少なくとも一方指定します。複数の ID はカンマで区切ります。\n\n1 台のホストの同期を停止する場合：\n  hyperbdrctl host stop-sync --id <host_id>\n\n複数のホストの同期を停止する場合：\n  hyperbdrctl host stop-sync --ids <host_id_1,host_id_2>\n\n事前確認を通過しないホストが 1 台でもあれば、送信しません。\n\n停止リクエストを送信しますが、同期が停止するまで待機しません。\n\n送信後、ホストの状態を確認します：\n  hyperbdrctl host detail --id <host_id> --output json",
	"error.host.stop_sync.missing_ids":         "--id または --ids でホスト ID を 1 つ以上指定してください",
	"error.host.stop_sync.unexpected_argument": "予期しない引数 %q",
	"error.host.wait.operation":                "--operation には sync / boot / clean / deregister / stop-sync を指定してください",
	"error.host.wait.stop_sync.not_found":      "同期停止を待機中にホストが見つかりませんでした。",
	"error.host.wait.stop_sync.rolled_back":    "同期停止が完了せず、ホストは引き続き同期中です。",
	"error.host.wait.stop_sync.status":         "同期停止を待機中に予期しないホストの状態が返されました：%s",
	"error.host.stop_sync.unavailable":         "同期停止リクエストは送信されませんでした。停止できないか、停止可能か確認できないホスト：%s",
}
