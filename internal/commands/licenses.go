package commands

import (
	"fmt"
	applicense "hyperbdr-client/internal/app/license"
	"hyperbdr-client/internal/client"
	"hyperbdr-client/internal/output"
	"io"
	"os"
	"strings"
)

func runLicenses(ctx *context, args []string) error {
	if len(args) == 0 {
		return errUnknown("license", "")
	}
	service := applicense.NewService(commandAPIAdapter{ctx: ctx})
	switch args[0] {
	case "list":
		fs := newFlagSet("license list")
		page := fs.Int("page", 1, "")
		pageSize := fs.Int("page-size", 10, "")
		q := queryFromPairs()
		if err := parseQueryFlagsIntoPassthrough(fs, args[1:], q); err != nil {
			return err
		}
		resp, err := service.List(applicense.ListSpec{
			Page:     *page,
			PageSize: *pageSize,
			Query:    q,
		})
		if err != nil {
			return err
		}
		return writeResponse(ctx, resp, "pages", licenseColumns())
	case "reg-code":
		fs := newFlagSet("license reg-code")
		q := queryFromPairs()
		if err := parseQueryFlagsIntoPassthrough(fs, args[1:], q); err != nil {
			return err
		}
		resp, err := service.RegCode(applicense.RegCodeSpec{Query: q})
		if err != nil {
			return err
		}
		return writeLicenseRegCodeResponse(ctx, resp)
	case "activate":
		fs := newFlagSet("license activate")
		ddty := fs.String("ddty", "", "")
		ddtyFile := fs.String("ddty-file", "", "")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		if *ddtyFile != "" {
			if *ddty != "" {
				return fmt.Errorf("--ddty and --ddty-file are mutually exclusive")
			}
			code, err := readActivationCode(*ddtyFile)
			if err != nil {
				return err
			}
			*ddty = code
		}
		if *ddty == "" {
			return missing(ctx, "error.missing_ddty")
		}
		regCodeResp, err := service.RegCode(applicense.RegCodeSpec{})
		if err != nil {
			return err
		}
		kkty := licenseRegCodeValue(regCodeResp)
		if kkty == "" {
			return missing(ctx, "error.missing_kkty")
		}
		resp, err := service.Activate(applicense.ActivateSpec{
			KKTY: kkty,
			DDTY: *ddty,
		})
		if err != nil {
			return err
		}
		return writeResponse(ctx, resp, "", nil)
	default:
		return errUnknown("license", args[0])
	}
}

func readActivationCode(file string) (string, error) {
	var reader io.Reader = os.Stdin
	if file != "-" {
		stat, err := os.Lstat(file)
		if err != nil || !stat.Mode().IsRegular() {
			return "", fmt.Errorf("activation input must be a readable regular file")
		}
		f, err := os.Open(file)
		if err != nil {
			return "", fmt.Errorf("cannot open activation input")
		}
		defer f.Close()
		reader = f
	}
	data, err := io.ReadAll(io.LimitReader(reader, 65537))
	if err != nil || len(data) > 65536 {
		return "", fmt.Errorf("activation input is unreadable or exceeds 64 KiB")
	}
	code := strings.TrimSpace(string(data))
	if code == "" || strings.ContainsAny(code, "\r\n\x00") {
		return "", fmt.Errorf("activation input must contain exactly one non-empty line")
	}
	return code, nil
}

func licenseColumns() []output.Column {
	return []output.Column{
		{HeaderKey: "table.id", Field: "id"},
		{HeaderKey: "table.amount", Field: "amount"},
		{HeaderKey: "table.unused", Field: "unused"},
		{HeaderKey: "table.used", Field: "used"},
		{HeaderKey: "table.status", Field: "status"},
		{HeaderKey: "table.display_status", Field: "display_status"},
		{HeaderKey: "table.start_at", Field: "start_at"},
		{HeaderKey: "table.expire_at", Field: "expire_at"},
	}
}

func writeLicenseRegCodeResponse(ctx *context, resp client.APIResponse) error {
	if ctx.cfg.Output == "json" {
		return writeResponse(ctx, resp, "", nil)
	}

	code := licenseRegCodeValue(resp)
	if err := writeSectionTitle(ctx, ctx.loc.T("table.kkty")); err != nil {
		return err
	}
	_, err := fmt.Fprintln(ctx.out, code)
	return err
}

func licenseRegCodeValue(resp client.APIResponse) string {
	if data := mapFromData(resp.Data); data != nil {
		if code := mapString(data, "kkty"); code != "" {
			return code
		}
	}
	if resp.Raw != nil {
		if data := nestedMap(resp.Raw, "data"); data != nil {
			return mapString(data, "kkty")
		}
	}
	return ""
}
