package commands

import (
	"errors"
	"fmt"

	"hyperbdr-client/internal/client"
	"hyperbdr-client/internal/output"
)

func runConfigCheck(ctx *context, args []string) error {
	fs := newFlagSet("config check")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if fs.NArg() != 0 {
		return fmt.Errorf("%s", ctx.loc.T("config.check.error.arguments"))
	}
	method := "password"
	if ctx.cfg.APIKey != "" {
		method = "api_key"
	}
	kind, message := "", ""
	switch {
	case ctx.cfg.Host == "":
		kind, message = "configuration", ctx.loc.T("config.check.error.host")
	case method == "password" && (ctx.cfg.Username == "" || ctx.cfg.Password == ""):
		kind, message = "configuration", ctx.loc.T("config.check.error.credentials")
	default:
		if err := client.CheckCredentials(ctx.cfg, ctx.errOut); err != nil {
			var checkErr client.CredentialCheckError
			kind = "service"
			if errors.As(err, &checkErr) {
				kind = checkErr.Kind
			}
			message = ctx.loc.T("config.check.error." + kind)
		}
	}
	status := "ok"
	if kind != "" {
		status = "failed"
	}
	result := map[string]interface{}{"auth_method": method, "status": status}
	if kind != "" {
		result["error_type"] = kind
	}
	var writeErr error
	if ctx.cfg.Output == "json" {
		writeErr = output.JSON(ctx.out, result)
	} else {
		row := map[string]interface{}{
			"auth_method": ctx.loc.T("config.check.method." + method),
			"status":      ctx.loc.T("config.check.status." + status),
		}
		columns := []output.Column{
			{HeaderKey: "config.check.header.auth_method", Field: "auth_method"},
			{HeaderKey: "table.result", Field: "status"},
		}
		if kind != "" {
			row["error"] = message
			columns = append(columns, output.Column{HeaderKey: "table.error", Field: "error"})
		}
		writeErr = writeRows(ctx, []map[string]interface{}{row}, columns)
	}
	if writeErr != nil {
		return writeErr
	}
	if kind != "" {
		return fmt.Errorf("%s", message)
	}
	return nil
}
