package commands

import (
	"errors"
	"fmt"
	"net/http"
	"net/url"

	applicense "hyperbdr-client/internal/app/license"
	"hyperbdr-client/internal/client"
	"hyperbdr-client/internal/output"

	"github.com/spf13/cobra"
)

func newLicensePaymentLinkCommand(ctx *context) *cobra.Command {
	var spec applicense.PaymentLinkSpec
	cmd := &cobra.Command{
		Use:   "payment-link",
		Short: ctx.loc.T("cmd.licenses.payment_link.short"),
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			spec.Scene = ctx.cfg.Scene
			if spec.Quantity < 1 || spec.Quantity > 999 {
				return missing(ctx, "error.license_payment_link.quantity")
			}
			switch spec.Scene {
			case "dr":
				if spec.Period != "month" && spec.Period != "year" {
					return missing(ctx, "error.license_payment_link.period")
				}
			case "migration":
				if cmd.Flags().Changed("period") || cmd.Flags().Changed("auto-renew") {
					return missing(ctx, "error.license_payment_link.migration_options")
				}
			default:
				return missing(ctx, "error.license_payment_link.scene")
			}
			base, err := url.Parse(ctx.cfg.Host)
			if err != nil || (base.Scheme != "http" && base.Scheme != "https") || base.Hostname() == "" || base.User != nil {
				return missing(ctx, "error.license_payment_link.host")
			}
			spec.Domain = base.Hostname()
			service := applicense.NewService(paymentLinkAPIAdapter{commandAPIAdapter{ctx: ctx}})
			resp, link, err := service.PaymentLink(spec)
			switch {
			case errors.Is(err, applicense.ErrPaymentIdentity):
				return missing(ctx, "error.license_payment_link.identity")
			case errors.Is(err, applicense.ErrPaymentURL):
				return missing(ctx, "error.license_payment_link.url")
			case err != nil:
				return err
			case ctx.cfg.Output == "json":
				return writeResponse(ctx, resp, "", nil)
			default:
				return writeRows(ctx, []map[string]interface{}{{"url": link}}, []output.Column{{HeaderKey: "table.license_payment_link", Field: "url"}})
			}
		},
	}
	cmd.Flags().IntVar(&spec.Quantity, "quantity", 0, ctx.loc.T("flag.license_payment_link.quantity"))
	cmd.Flags().StringVar(&spec.Period, "period", "", ctx.loc.T("flag.license_payment_link.period"))
	cmd.Flags().BoolVar(&spec.AutoRenew, "auto-renew", false, ctx.loc.T("flag.license_payment_link.auto_renew"))
	addHelpLayout(cmd, helpLayoutFourSection)
	addUsageLine(cmd, ctx, "cmd.licenses.payment_link.usage_line")
	addUsageNotes(cmd, ctx, "cmd.licenses.payment_link.usage_notes")
	return cmd
}

type paymentLinkAPIAdapter struct {
	commandAPIAdapter
}

func (adapter paymentLinkAPIAdapter) Post(path string, body interface{}) (client.APIResponse, error) {
	api, err := ensureClient(adapter.ctx)
	if err != nil {
		return client.APIResponse{}, err
	}
	headers := http.Header{}
	headers.Set("X-TIME-ZONE", adapter.ctx.cfg.Timezone)
	resp, err := api.PostOnce(path, body, headers)
	if err == nil {
		return resp, nil
	}
	var status client.HTTPError
	if errors.As(err, &status) && status.StatusCode >= 400 && status.StatusCode < 500 {
		return client.APIResponse{}, fmt.Errorf(adapter.ctx.loc.T("error.license_payment_link.rejected"), status.StatusCode)
	}
	return client.APIResponse{}, missing(adapter.ctx, "error.license_payment_link.submit")
}
