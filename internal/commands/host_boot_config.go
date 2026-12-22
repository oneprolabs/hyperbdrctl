package commands

import (
	"errors"
	"strings"

	"hyperbdr-client/internal/app/bootconfigapply"
	"hyperbdr-client/internal/output"

	"github.com/spf13/cobra"
)

const hostBootConfigStorageHelpAnnotation = "host-boot-config-storage-help"

func newHostBootConfigCommand(ctx *context) *cobra.Command {
	const prefix = "cmd.host.boot_config"
	group := newGroupCommand(ctx, "boot-config", prefix+".short", prefix+".short", "", "", "host boot-config")
	addHelpLayout(group, helpLayoutGroup)
	addUsageLine(group, ctx, prefix+".usage_line")
	addUsageNotes(group, ctx, prefix+".usage_notes")
	get := newRawLeafCommand(ctx, "get", "cmd.boot_config.get.short", "cmd.boot_config.get.long", "", "", func(cmd *cobra.Command) {
		addFlagString(cmd, ctx, "id")
	}, func(args []string) error {
		return runBootConfig(ctx, append([]string{"get"}, args...))
	})
	apply := &cobra.Command{
		Use:                "apply",
		Short:              ctx.loc.T(prefix + ".apply.short"),
		DisableFlagParsing: true,
		RunE: func(cmd *cobra.Command, args []string) error {
			return runHostBootConfigApply(ctx, cmd, args)
		},
	}
	for _, flag := range []string{"id", "cloud-type", "storage-type", "storage-id", "boot-disk-id", "network-addr-for-write-data", "network-addr-for-read-data"} {
		addFlagString(apply, ctx, flag)
	}
	apply.Flags().StringArray("disk-map", nil, ctx.loc.T("flag.disk-map"))
	addFlagBool(apply, ctx, "preview-request")
	update := newRawLeafCommand(ctx, "update", prefix+".update.short", prefix+".update.short", "", "", func(cmd *cobra.Command) {
		for _, flag := range []string{"id", "gateway-id", "boot-disk-id"} {
			addFlagString(cmd, ctx, flag)
		}
		cmd.Flags().StringArray("disk-map", nil, ctx.loc.T("flag.disk-map"))
		addFlagBool(cmd, ctx, "preview-request")
	}, func(args []string) error { return runHostBootConfigUpdate(ctx, args) })
	for _, child := range []*cobra.Command{get, apply, update} {
		addHelpLayout(child, helpLayoutFourSection)
		addUsageNotes(child, ctx, prefix+"."+child.Name()+".usage_notes")
	}
	group.AddCommand(get, apply, update)
	return group
}

func runHostBootConfigApply(ctx *context, cmd *cobra.Command, args []string) error {
	flags := newFlagSet("host boot-config apply")
	hostID := flags.String("id", "", "")
	cloudType := flags.String("cloud-type", "", "")
	storageType := flags.String("storage-type", "", "")
	storageID := flags.String("storage-id", "", "")
	bootDiskID := flags.String("boot-disk-id", "", "")
	writeNetwork := flags.String("network-addr-for-write-data", "", "")
	readNetwork := flags.String("network-addr-for-read-data", "", "")
	preview := flags.Bool("preview-request", false, "")
	help := flags.Bool("help", false, "")
	flags.BoolVar(help, "h", false, "")
	var mappings stringListFlag
	flags.Var(&mappings, "disk-map", "")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New(ctx.loc.T("error.boot_config.general.arguments"))
	}
	validCloud := *cloudType == "generalstorage"
	validStorage := *storageType == "block" || *storageType == "object"
	if *help {
		if (flagWasSet(flags, "cloud-type") && !validCloud) || (flagWasSet(flags, "storage-type") && !validStorage) {
			return errors.New(ctx.loc.T("error.boot_config.general.mode"))
		}
		return renderHostBootConfigApplyHelp(ctx, cmd, *storageType)
	}
	if !validCloud || !validStorage {
		return errors.New(ctx.loc.T("error.boot_config.general.mode"))
	}
	input := bootconfigapply.ApplyInput{HostID: strings.TrimSpace(*hostID)}
	if *storageType == "block" {
		if flagWasSet(flags, "network-addr-for-write-data") || flagWasSet(flags, "network-addr-for-read-data") {
			return errors.New(ctx.loc.T("error.boot_config.general.object_network_flags"))
		}
		diskMap, err := parseBootDiskMap(ctx, mappings)
		if err != nil {
			return err
		}
		input.GeneralBlock = &bootconfigapply.GeneralBlockInput{
			StorageID: strings.TrimSpace(*storageID), DiskMap: diskMap, BootDiskID: strings.TrimSpace(*bootDiskID),
		}
	} else {
		if flagWasSet(flags, "disk-map") || flagWasSet(flags, "boot-disk-id") {
			return errors.New(ctx.loc.T("error.boot_config.general.block_disk_flags"))
		}
		input.GeneralObject = &bootconfigapply.GeneralObjectInput{
			StorageID: strings.TrimSpace(*storageID), WriteNetwork: strings.TrimSpace(*writeNetwork),
			ReadNetwork: strings.TrimSpace(*readNetwork), Language: ctx.loc.Lang(),
		}
	}
	service := bootconfigapply.NewService(commandAPIAdapter{ctx: ctx})
	if *preview {
		prepared, err := service.PrepareRequest(input)
		if err != nil {
			return localizeGeneralBootConfigError(ctx, err)
		}
		return output.JSON(ctx.out, prepared.Body)
	}
	result, err := service.Apply(input)
	if err != nil {
		return localizeGeneralBootConfigError(ctx, err)
	}
	if ctx.cfg.Output == "json" && !result.NoOp {
		return writeResponse(ctx, result.Response, "", nil)
	}
	return writeValue(ctx, bootconfigapply.MutationView(result))
}

func renderHostBootConfigApplyHelp(ctx *context, cmd *cobra.Command, storageType string) error {
	if storageType != "" {
		prefix := "cmd.host.boot_config.apply." + storageType
		addAnnotationValue(cmd, hostBootConfigStorageHelpAnnotation, storageType)
		addLocalizedAnnotation(cmd, ctx, helpDescriptionAnnotation, prefix+".short")
		addUsageLine(cmd, ctx, prefix+".usage_line")
		addUsageNotes(cmd, ctx, prefix+".usage_notes")
	}
	return renderHelp(cmd, ctx)
}

func runHostBootConfigUpdate(ctx *context, args []string) error {
	flags := newFlagSet("host boot-config update")
	hostID := flags.String("id", "", "")
	gatewayID := flags.String("gateway-id", "", "")
	bootDiskID := flags.String("boot-disk-id", "", "")
	preview := flags.Bool("preview-request", false, "")
	var mappings stringListFlag
	flags.Var(&mappings, "disk-map", "")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New(ctx.loc.T("error.boot_config.general.arguments"))
	}
	diskMap, err := parseBootDiskMap(ctx, mappings)
	if err != nil {
		return err
	}
	result, err := bootconfigapply.NewService(commandAPIAdapter{ctx: ctx}).UpdateRecovery(bootconfigapply.RecoveryUpdateInput{
		HostID: strings.TrimSpace(*hostID), GatewayID: strings.TrimSpace(*gatewayID), BootDiskID: strings.TrimSpace(*bootDiskID), DiskMap: diskMap,
	}, *preview)
	if err != nil {
		return localizeGeneralBootConfigError(ctx, err)
	}
	if *preview {
		return output.JSON(ctx.out, result)
	}
	row := map[string]interface{}{
		"migration_id": result.HostID, "boot_config_id": result.BootConfigID, "gateway_id": result.GatewayID, "no_op": result.NoOp,
	}
	if ctx.cfg.Output == "json" {
		return output.JSON(ctx.out, row)
	}
	return writeRows(ctx, []map[string]interface{}{row}, []output.Column{
		{HeaderKey: "table.migration_id", Field: "migration_id"},
		{HeaderKey: "table.boot_config_id", Field: "boot_config_id"},
		{HeaderKey: "table.gateway_id", Field: "gateway_id"},
		{HeaderKey: "table.no_op", Field: "no_op"},
	})
}

func parseBootDiskMap(ctx *context, mappings []string) (map[string]string, error) {
	diskMap := make(map[string]string, len(mappings))
	for _, mapping := range mappings {
		diskID, device, present := strings.Cut(mapping, "=")
		diskID, device = strings.TrimSpace(diskID), strings.TrimSpace(device)
		if !present || diskID == "" || device == "" || diskMap[diskID] != "" {
			return nil, errors.New(ctx.loc.T("error.boot_config.general.disk_flag"))
		}
		diskMap[diskID] = device
	}
	return diskMap, nil
}

func localizeGeneralBootConfigError(ctx *context, err error) error {
	var localizable *bootconfigapply.GeneralConfigError
	if errors.As(err, &localizable) {
		return errors.New(localizable.Localize(ctx.loc))
	}
	return err
}
