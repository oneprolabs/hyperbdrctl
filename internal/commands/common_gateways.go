package commands

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	appcommongateway "hyperbdr-client/internal/app/commongateway"
	"hyperbdr-client/internal/normalize/commongateway"
	"hyperbdr-client/internal/output"

	"github.com/spf13/cobra"
)

const transitionHostCommandName = "transition-host"

func newTransitionHostCommand(ctx *context) *cobra.Command {
	cmd := newGroupCommand(ctx, transitionHostCommandName, "cmd.common_gateway.short", "cmd.common_gateway.long", "cmd.common_gateway.examples", "cmd.common_gateway.notes", transitionHostCommandName)
	addHelpLayout(cmd, helpLayoutGroup)
	addUsageLine(cmd, ctx, "cmd.common_gateway.usage_line")
	addUsageNotes(cmd, ctx, "cmd.common_gateway.usage_notes")

	listCmd := newRawLeafCommand(ctx, "list", "cmd.common_gateway.list.short", "cmd.common_gateway.list.long", "cmd.common_gateway.list.examples", "cmd.common_gateway.list.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "storage-type")
		addFlagInt(cmd, ctx, "page")
		addFlagInt(cmd, ctx, "page-size")
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"list"}, args...)) })

	detailCmd := newRawLeafCommand(ctx, "detail", "cmd.common_gateway.detail.short", "cmd.common_gateway.detail.long", "cmd.common_gateway.detail.examples", "cmd.common_gateway.detail.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "id")
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"detail"}, args...)) })

	createCmd := newRawLeafCommand(ctx, "create", "cmd.common_gateway.create.short", "cmd.common_gateway.create.long", "cmd.common_gateway.create.examples", "cmd.common_gateway.create.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "display-name")
		addFlagString(cmd, ctx, "storage-type")
		addFlagString(cmd, ctx, "install-method")
		cmd.Flags().String("host", "", ctx.loc.T("cmd.common_gateway.flag.host"))
		addFlagString(cmd, ctx, "port")
		addFlagString(cmd, ctx, "auth-method")
		addFlagString(cmd, ctx, "username")
		addFlagString(cmd, ctx, "password")
		cmd.Flags().String("password-file", "", ctx.loc.T("cmd.common_gateway.flag.password_file"))
		cmd.Flags().String("private-key-file", "", ctx.loc.T("cmd.common_gateway.flag.private_key_file"))
		cmd.Flags().String("private-key", "", ctx.loc.T("flag.private-key"))
		addFlagString(cmd, ctx, "volume-proxy-type")
		addFlagBool(cmd, ctx, "preview-request")
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"create"}, args...)) })

	installCmd := newRawLeafCommand(ctx, "install-command", "cmd.common_gateway.install_command.short", "cmd.common_gateway.install_command.long", "cmd.common_gateway.install_command.examples", "cmd.common_gateway.install_command.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "storage-type")
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"install-command"}, args...)) })
	imagesCmd := newRawLeafCommand(ctx, "images", "cmd.common_gateway.images.short", "", "", "", nil, func(args []string) error {
		return runCommonGateways(ctx, append([]string{"images"}, args...))
	})

	disksCmd := newRawLeafCommand(ctx, "disks", "cmd.common_gateway.disks.short", "cmd.common_gateway.disks.long", "cmd.common_gateway.disks.examples", "cmd.common_gateway.disks.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "id")
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"disks"}, args...)) })

	mappingCmd := newRawLeafCommand(ctx, "mapping-set", "cmd.common_gateway.mapping_set.short", "cmd.common_gateway.mapping_set.long", "cmd.common_gateway.mapping_set.examples", "cmd.common_gateway.mapping_set.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "id")
		cmd.Flags().String("file", "", ctx.loc.T("cmd.common_gateway.flag.mapping_file"))
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"mapping-set"}, args...)) })

	waitCmd := newRawLeafCommand(ctx, "wait", "cmd.common_gateway.wait.short", "cmd.common_gateway.wait.long", "cmd.common_gateway.wait.examples", "cmd.common_gateway.wait.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "id")
		addFlagString(cmd, ctx, "storage-type")
		addFlagInt(cmd, ctx, "interval-seconds")
		addFlagInt(cmd, ctx, "timeout-seconds")
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"wait"}, args...)) })

	deleteCmd := newRawLeafCommand(ctx, "delete", "cmd.common_gateway.delete.short", "cmd.common_gateway.delete.long", "cmd.common_gateway.delete.examples", "cmd.common_gateway.delete.notes", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "id")
		addFlagBool(cmd, ctx, "force")
	}, func(args []string) error { return runCommonGateways(ctx, append([]string{"delete"}, args...)) })

	cmd.AddCommand(listCmd, detailCmd, createCmd, installCmd, imagesCmd, disksCmd, mappingCmd, waitCmd, deleteCmd)
	for _, child := range cmd.Commands() {
		addHelpLayout(child, helpLayoutFourSection)
		addUsageLine(child, ctx, "cmd.common_gateway."+strings.ReplaceAll(child.Name(), "-", "_")+".usage_line")
		addUsageNotes(child, ctx, "cmd.common_gateway."+strings.ReplaceAll(child.Name(), "-", "_")+".usage_notes")
	}
	return cmd
}

func runCommonGateways(ctx *context, args []string) error {
	if len(args) == 0 {
		return errUnknown(transitionHostCommandName, "")
	}
	service := appcommongateway.NewService(commandAPIAdapter{ctx: ctx})
	switch args[0] {
	case "list":
		fs := newFlagSet(transitionHostCommandName + " list")
		storageType := fs.String("storage-type", "", "")
		page := fs.Int("page", 1, "")
		pageSize := fs.Int("page-size", 100, "")
		if err := parseCommonGatewayFlags(fs, args[1:]); err != nil {
			return err
		}
		resp, err := service.List(appcommongateway.ListSpec{StorageType: *storageType, Page: *page, PageSize: *pageSize})
		if err != nil {
			return err
		}
		if ctx.cfg.Output == "json" {
			return writeResponse(ctx, commongateway.RedactResponse(resp), "", nil)
		}
		return writeRows(ctx, commongateway.Rows(resp.Data), commonGatewayColumns())
	case "detail":
		fs := newFlagSet(transitionHostCommandName + " detail")
		id := fs.String("id", "", "")
		if err := parseCommonGatewayFlags(fs, args[1:]); err != nil {
			return err
		}
		if *id == "" {
			return missing(ctx, "error.missing_id")
		}
		resp, err := service.Detail(*id)
		if err != nil {
			return err
		}
		return writeResponse(ctx, commongateway.RedactResponse(resp), "", nil)
	case "create":
		return runCommonGatewayCreate(ctx, service, args[1:])
	case "install-command":
		fs := newFlagSet(transitionHostCommandName + " install-command")
		storageType := fs.String("storage-type", "block", "")
		if err := parseCommonGatewayFlags(fs, args[1:]); err != nil {
			return err
		}
		field, command, err := service.InstallCommand(*storageType)
		if err != nil {
			return err
		}
		if ctx.cfg.Output == "json" {
			return output.JSON(ctx.out, map[string]string{field: command})
		}
		_, err = fmt.Fprintln(ctx.out, command)
		return err
	case "images":
		if err := parseCommonGatewayFlags(newFlagSet(transitionHostCommandName+" images"), args[1:]); err != nil {
			return err
		}
		images, err := service.Images()
		if err != nil {
			return err
		}
		return output.JSON(ctx.out, images)
	case "disks":
		fs := newFlagSet(transitionHostCommandName + " disks")
		id := fs.String("id", "", "")
		if err := parseCommonGatewayFlags(fs, args[1:]); err != nil {
			return err
		}
		if *id == "" {
			return missing(ctx, "error.missing_id")
		}
		resp, err := service.Disks(*id)
		if err != nil {
			return err
		}
		return writeResponse(ctx, resp, "disks", []output.Column{
			{HeaderKey: "table.common_gateway.device", Field: "dev_path"},
			{HeaderKey: "table.common_gateway.size", Field: "dev_size_gb"},
		})
	case "mapping-set":
		return runCommonGatewayMapping(ctx, service, args[1:])
	case "wait":
		return runCommonGatewayWait(ctx, service, args[1:])
	case "delete":
		fs := newFlagSet(transitionHostCommandName + " delete")
		id := fs.String("id", "", "")
		force := fs.Bool("force", false, "")
		if err := parseCommonGatewayFlags(fs, args[1:]); err != nil {
			return err
		}
		if *id == "" {
			return missing(ctx, "error.missing_id")
		}
		resp, err := service.Delete(*id, *force)
		if err != nil {
			return err
		}
		return writeResponse(ctx, resp, "", nil)
	default:
		return errUnknown(transitionHostCommandName, args[0])
	}
}

func runCommonGatewayCreate(ctx *context, service appcommongateway.Service, args []string) error {
	fs := newFlagSet(transitionHostCommandName + " create")
	displayName := fs.String("display-name", "", "")
	storageType := fs.String("storage-type", "block", "")
	installMethod := fs.String("install-method", "console-to-host", "")
	host := fs.String("host", "", "")
	port := fs.String("port", "10729", "")
	authMethod := fs.String("auth-method", "password", "")
	username := fs.String("username", "", "")
	password := fs.String("password", "", "")
	passwordFile := fs.String("password-file", "", "")
	privateKey := fs.String("private-key", "", "")
	privateKeyFile := fs.String("private-key-file", "", "")
	volumeProxyType := fs.String("volume-proxy-type", "", "")
	preview := fs.Bool("preview-request", false, "")
	if err := parseCommonGatewayFlags(fs, args); err != nil {
		return err
	}
	if *passwordFile != "" {
		if flagWasSet(fs, "password") {
			return fmt.Errorf("password and password-file cannot be used together")
		}
		data, err := os.ReadFile(*passwordFile)
		if err != nil {
			return err
		}
		*password = strings.TrimRight(string(data), "\r\n")
	} else if !flagWasSet(fs, "password") && *authMethod == "password" {
		*password = os.Getenv("HYPERBDR_COMMON_GATEWAY_PASSWORD")
	}
	if *privateKeyFile != "" {
		if flagWasSet(fs, "private-key") {
			return fmt.Errorf("private-key and private-key-file cannot be used together")
		}
		data, err := os.ReadFile(*privateKeyFile)
		if err != nil {
			return err
		}
		*privateKey = string(data)
	}
	spec := appcommongateway.CreateSpec{
		DisplayName: *displayName, StorageType: *storageType, InstallMethod: *installMethod,
		Host: *host, Port: *port, AuthType: *authMethod, Username: *username,
		Password: *password, PrivateKey: *privateKey, VolumeProxyType: *volumeProxyType,
	}
	if *preview {
		prepared, err := service.PrepareCreate(spec)
		if err != nil {
			return err
		}
		if config, ok := prepared.Body["config"].(map[string]interface{}); ok {
			config["auth_cert"] = "***"
		}
		return output.JSON(ctx.out, prepared.Body)
	}
	resp, err := service.Create(spec)
	if err != nil {
		text := err.Error()
		for _, secret := range []string{*password, *privateKey} {
			if secret != "" {
				text = strings.ReplaceAll(text, secret, "***")
				encoded, _ := json.Marshal(secret)
				text = strings.ReplaceAll(text, string(encoded[1:len(encoded)-1]), "***")
			}
		}
		return fmt.Errorf("%s", text)
	}
	return writeResponse(ctx, commongateway.RedactResponse(resp), "", nil)
}

func runCommonGatewayMapping(ctx *context, service appcommongateway.Service, args []string) error {
	fs := newFlagSet(transitionHostCommandName + " mapping-set")
	id := fs.String("id", "", "")
	file := fs.String("file", "", "")
	if err := parseCommonGatewayFlags(fs, args); err != nil {
		return err
	}
	if *id == "" {
		return missing(ctx, "error.missing_id")
	}
	if *file == "" {
		return fmt.Errorf("file is required")
	}
	data, err := os.ReadFile(*file)
	if err != nil {
		return err
	}
	var mapping map[string]string
	if err := json.Unmarshal(data, &mapping); err != nil {
		return err
	}
	resp, err := service.SetMapping(*id, mapping)
	if err != nil {
		return err
	}
	return writeResponse(ctx, resp, "", nil)
}

func runCommonGatewayWait(ctx *context, service appcommongateway.Service, args []string) error {
	fs := newFlagSet(transitionHostCommandName + " wait")
	id := fs.String("id", "", "")
	storageType := fs.String("storage-type", "", "")
	interval := fs.Int("interval-seconds", 60, "")
	timeout := fs.Int("timeout-seconds", 3600, "")
	if err := parseCommonGatewayFlags(fs, args); err != nil {
		return err
	}
	if *id == "" {
		return missing(ctx, "error.missing_id")
	}
	result, err := service.Wait(appcommongateway.WaitSpec{ID: *id, StorageType: *storageType, Interval: time.Duration(*interval) * time.Second, Timeout: time.Duration(*timeout) * time.Second})
	if err != nil {
		return err
	}
	if err := writeWaitResult(ctx, result.Rows); err != nil {
		return err
	}
	if result.Failed {
		return waitRowsError(result.Rows, transitionHostCommandName+" wait failed")
	}
	return nil
}

func parseCommonGatewayFlags(flags *flag.FlagSet, args []string) error {
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("unexpected positional argument")
	}
	return nil
}

func commonGatewayColumns() []output.Column {
	return []output.Column{
		{HeaderKey: "table.id", Field: "id"},
		{HeaderKey: "table.name", Field: "name"},
		{HeaderKey: "table.storage_type", Field: "storage_type"},
		{HeaderKey: "table.common_gateway.install_method", Field: "install_method"},
		{HeaderKey: "table.common_gateway.gateway_ip", Field: "gateway_ip"},
		{HeaderKey: "table.common_gateway.gateway_port", Field: "gateway_port"},
		{HeaderKey: "table.status", Field: "status"},
		{HeaderKey: "table.health_status", Field: "display_available"},
		{HeaderKey: "table.created_at", Field: "created_at"},
	}
}
