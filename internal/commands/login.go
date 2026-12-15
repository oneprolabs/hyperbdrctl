package commands

import (
	"fmt"
	"os"

	"github.com/spf13/cobra"

	"hyperbdr-client/internal/client"
	"hyperbdr-client/internal/config"
	"hyperbdr-client/internal/output"
)

func newLoginCommand(ctx *context) *cobra.Command {
	var host string
	var insecure bool
	cmd := &cobra.Command{
		Use:   "login",
		Short: ctx.loc.T("cmd.login.short"),
		Long:  ctx.loc.T("cmd.login.short"),
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			if os.Getenv("HYPERBDR_API_KEY") != "" {
				return fmt.Errorf("%s", ctx.loc.T("error.login.env_key"))
			}
			stored, err := config.Load(ctx.cfg.ConfigPath)
			if err != nil {
				return err
			}
			cfg := ctx.cfg
			if host != "" {
				cfg.Host = host
			}
			configuredHost := os.Getenv("HYPERBDR_HOST")
			if (stored.Host != "" && stored.Host != cfg.Host) ||
				(configuredHost != "" && configuredHost != cfg.Host) {
				return fmt.Errorf("%s", ctx.loc.T("error.login.host_override"))
			}
			if cmd.Flags().Changed("insecure") {
				cfg.Insecure = insecure
				stored.Insecure = insecure
			}
			login, err := client.BrowserLogin(cmd.Context(), cfg, cmd.InOrStdin(), func(address string) error {
				_, err := fmt.Fprintf(ctx.errOut, "%s\n%s\n\n%s\n",
					ctx.loc.T("login.url"), address, ctx.loc.T("login.code_prompt"))
				return err
			})
			if err != nil {
				return err
			}
			stored.Host, stored.APIKey, stored.Scene = cfg.Host, login.APIKey, login.Scene
			if err := config.Save(ctx.cfg.ConfigPath, stored); err != nil {
				return err
			}
			if ctx.cfg.Output == "json" {
				return output.JSON(ctx.out, map[string]bool{"authenticated": true})
			}
			return writeRows(ctx, []map[string]interface{}{{"status": ctx.loc.T("login.saved")}},
				[]output.Column{{HeaderKey: "table.result", Field: "status"}})
		},
	}
	cmd.Flags().StringVar(&host, "host", "", ctx.loc.T("flag.host"))
	cmd.Flags().BoolVar(&insecure, "insecure", false, ctx.loc.T("flag.insecure"))
	addHelpLayout(cmd, helpLayoutFourSection)
	addUsageLine(cmd, ctx, "cmd.login.usage_line")
	addUsageNotes(cmd, ctx, "cmd.login.usage_notes")
	return cmd
}
