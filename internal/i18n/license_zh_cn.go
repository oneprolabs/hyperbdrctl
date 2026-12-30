package i18n

var licenseZH = map[string]string{
	"cmd.licenses.short":                "许可证查询、激活与支付链接",
	"cmd.licenses.long":                 "列出许可证、读取注册码，或在自动获取注册码后提交激活码完成许可证激活。",
	"cmd.licenses.examples":             "./hyperbdrctl license list\n./hyperbdrctl license reg-code\n./hyperbdrctl license activate --ddty-file <private_file>",
	"cmd.licenses.usage_line":           "hyperbdrctl license <命令> [参数]",
	"cmd.licenses.usage_notes":          "查看当前许可证状态：\n  hyperbdrctl license list\n\n获取当前环境的注册码：\n  hyperbdrctl license reg-code\n\n使用注册码生成激活码后，提交激活：\n  hyperbdrctl license activate --ddty-file <private_file>",
	"cmd.licenses.notes":                "- `list` 与 `reg-code` 为只读操作。\n- `activate` 会对服务端许可证状态产生修改。",
	"cmd.licenses.list.short":           "列出许可证",
	"cmd.licenses.list.long":            "按分页查询许可证，并展示适合操作员查看的摘要列。",
	"cmd.licenses.list.examples":        "./hyperbdrctl license list --page 1 --page-size 10",
	"cmd.licenses.list.usage_line":      "hyperbdrctl license list [参数]",
	"cmd.licenses.list.usage_notes":     "按分页查看当前平台上的许可证摘要。\n\n查看默认分页结果：\n  hyperbdrctl license list\n\n指定分页参数：\n  hyperbdrctl license list --page 1 --page-size 10\n\n输出 JSON 供其他工具处理：\n  hyperbdrctl license list --output json",
	"cmd.licenses.list.notes":           "- 未识别参数会透传为查询参数。\n- 需要完整 API 响应时请使用 JSON 输出。",
	"cmd.licenses.reg_code.short":       "获取许可证注册码",
	"cmd.licenses.reg_code.long":        "读取许可证激活流程所需的注册码。",
	"cmd.licenses.reg_code.examples":    "./hyperbdrctl license reg-code",
	"cmd.licenses.reg_code.usage_line":  "hyperbdrctl license reg-code [参数]",
	"cmd.licenses.reg_code.usage_notes": "读取当前环境许可证激活所需的注册码。\n\n获取注册码：\n  hyperbdrctl license reg-code\n\n该命令只读取注册码，不会修改服务端状态。\n\n使用注册码生成激活码后，继续执行：\n  hyperbdrctl license activate --ddty-file <private_file>",
	"cmd.licenses.reg_code.notes":       "- 未识别参数会透传为查询参数。\n- 不要把注册码写入共享报告。",
	"cmd.licenses.activate.short":       "激活许可证",
	"cmd.licenses.activate.long":        "自动查询当前环境注册码，并提交激活码完成许可证激活。",
	"cmd.licenses.activate.examples":    "./hyperbdrctl license activate --ddty-file <private_file>",
	"cmd.licenses.activate.usage_line":  "hyperbdrctl license activate [参数]",
	"cmd.licenses.activate.usage_notes": "提交许可证激活码，完成当前环境的许可证激活。\n\n参数来源：\n  --ddty string\n    使用基于注册码生成的许可证激活码。\n\n执行前，先获取当前环境的注册码：\n  hyperbdrctl license reg-code\n\n使用注册码生成激活码后，执行：\n  hyperbdrctl license activate --ddty-file <private_file>\n\n激活完成后，查看许可证状态：\n  hyperbdrctl license list",
	"cmd.licenses.activate.notes":       "- 写操作。\n- 避免把激活数据写入共享日志或报告。",

	"cmd.licenses.payment_link.short":      "生成许可证支付链接",
	"cmd.licenses.payment_link.usage_line": "hyperbdrctl license payment-link --quantity <数量> [参数]",
	"cmd.licenses.payment_link.usage_notes": `命令沿用当前登录环境和场景。

容灾场景下，指定计费周期。需要自动续订时，添加 --auto-renew：
  hyperbdrctl license payment-link --quantity 10 --period month

迁移场景下，不传计费周期及自动续订参数：
  hyperbdrctl license payment-link --quantity 10

请在浏览器中私下打开链接，核对价格并付款。生成链接不代表付款或激活。付款后，查询许可证状态：
  hyperbdrctl license list`,
	"flag.license_payment_link.quantity":           "许可证数量，1–999",
	"flag.license_payment_link.period":             "计费周期，仅在容灾场景必填",
	"flag.license_payment_link.auto_renew":         "启用自动续订，仅限容灾场景",
	"table.license_payment_link":                   "支付链接",
	"error.license_payment_link.quantity":          "--quantity 必须为 1–999 的整数",
	"error.license_payment_link.period":            "容灾场景必须指定 --period month 或 --period year",
	"error.license_payment_link.migration_options": "迁移场景不接受 --period 或 --auto-renew",
	"error.license_payment_link.scene":             "仅容灾和迁移场景支持生成支付链接",
	"error.license_payment_link.host":              "请先配置平台地址，再生成支付链接",
	"error.license_payment_link.identity":          "无法确定当前登录的用户名，未提交支付链接请求",
	"error.license_payment_link.url":               "平台未返回有效的 HTTPS 支付链接。请先检查平台，再重新申请链接",
	"error.license_payment_link.rejected":          "平台拒绝了支付链接请求（HTTP %d）。请检查权限及在线支付是否可用",
	"error.license_payment_link.submit":            "无法确认支付链接是否已生成。请求未重试，请先检查平台再重试",
}
