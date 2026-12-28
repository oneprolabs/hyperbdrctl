package i18n

var hostEN = map[string]string{
	"cmd.host.stop_sync.short":                 "Stop sync for one or more hosts",
	"cmd.host.stop_sync.long":                  "Request to stop sync for one or more hosts.",
	"cmd.host.stop_sync.examples":              "hyperbdrctl host stop-sync --id <host_id>\nhyperbdrctl host stop-sync --ids <host_id_1,host_id_2>",
	"cmd.host.stop_sync.notes":                 "- Nothing is submitted unless every selected host passes the precheck.\n- The command does not wait for sync to stop.",
	"cmd.host.stop_sync.usage_line":            "hyperbdrctl host stop-sync [--id <host_id>] [--ids <host_id_1,host_id_2>] [flags]",
	"cmd.host.stop_sync.usage_notes":           "Find host IDs with:\n  hyperbdrctl host list\n\nProvide at least one of --id and --ids. Separate multiple IDs with commas.\n\nTo stop sync for one host:\n  hyperbdrctl host stop-sync --id <host_id>\n\nTo stop sync for multiple hosts:\n  hyperbdrctl host stop-sync --ids <host_id_1,host_id_2>\n\nIf any host fails the precheck, nothing is submitted.\n\nThe command submits the request without waiting for sync to stop.\n\nAfter submitting, check the host status:\n  hyperbdrctl host detail --id <host_id> --output json",
	"error.host.stop_sync.missing_ids":         "provide at least one host ID with --id or --ids",
	"error.host.stop_sync.unexpected_argument": "unexpected argument %q",
	"error.host.stop_sync.unavailable":         "stop sync was not submitted; unavailable or unverified hosts: %s",
	"error.host.clean.blocked":                 "cleanup was not submitted; hosts are busy or state could not be confirmed: %s",
	"error.host.deregister.blocked":            "deregistration was not submitted; hosts are busy or state could not be confirmed: %s",
	"cmd.host.short":                           "Host lifecycle operations",
	"cmd.host.long":                            "List hosts, inspect details and snapshots, run sync or boot actions, clean up validation hosts, deregister hosts, and wait for operation completion.",
	"cmd.host.examples":                        "./hyperbdrctl host list --page 1 --page-size 10\n./hyperbdrctl host sync --id <host_id>\n./hyperbdrctl host clean --id <host_id>",
	"cmd.host.notes":                           "- Use the top-level boot-config command group for boot configuration workflows.\n- Table output is optimized for operator review; use --output json for scripting.",
	"cmd.host.usage_line":                      "hyperbdrctl host <command> [flags]",
	"cmd.host.usage_notes":                     "Manage the host lifecycle, including queries, registration, sync, boot, cleanup, and deregistration.\n\nStart by locating the target host:\n  hyperbdrctl host list\n\nThen continue with the lifecycle action you need:\n  hyperbdrctl host sync --id <host_id>\n  hyperbdrctl host boot --id <host_id>\n  hyperbdrctl host clean --id <host_id>\n  hyperbdrctl host deregister --id <host_id>\n\nRead the boot configuration or configure a general platform target:\n  hyperbdrctl host boot-config get --id <host_id>\n  hyperbdrctl host boot-config apply --help",
	"cmd.host.list.short":                      "List hosts",
	"cmd.host.list.long":                       "Query hosts by lifecycle, boot status, keyword, cloud type, explicit IDs, or MAC addresses.",
	"cmd.host.list.examples":                   "./hyperbdrctl host list --page 1 --page-size 10\n./hyperbdrctl host list --status sync_snapshot_done --boot-status not_boot --kw web",
	"cmd.host.list.notes":                      "- Unknown flags are passed through as query parameters.\n- Empty output often means the filters are too narrow.",
	"cmd.host.list.usage_line":                 "hyperbdrctl host list [flags]",
	"cmd.host.list.usage_notes":                "Use this command to find candidate hosts before running other host operations.\n\nStart with the minimum query:\n  hyperbdrctl host list\n\nThen add filters only when needed, for example:\n  hyperbdrctl host list --status sync_snapshot_done --boot-status not_boot\n\nWhen another tool needs raw API field names, add the following flag:\n  --output json",
	"cmd.host.detail.short":                    "Show host detail",
	"cmd.host.detail.long":                     "Fetch the full host detail object for one host ID.",
	"cmd.host.detail.examples":                 "./hyperbdrctl host detail --id <host_id>",
	"cmd.host.detail.notes":                    "- Unknown flags are passed through as query parameters.\n- Use --output json to inspect unmodeled fields.",
	"cmd.host.detail.usage_line":               "hyperbdrctl host detail --id <host_id> [flags]",
	"cmd.host.detail.usage_notes":              "Use this command after `host list` when you need the full detail for one host.\n\nRun the minimum command like this:\n  hyperbdrctl host detail --id <host_id>\n\nIf you need raw API field names for follow-up scripting, add the following flag:\n  --output json",
	"cmd.host.snapshots.short":                 "List host snapshots",
	"cmd.host.snapshots.long":                  "Query snapshot entries for a host, optionally including sync detail fields.",
	"cmd.host.snapshots.examples":              "./hyperbdrctl host snapshots --id <host_id>\n./hyperbdrctl host snapshots --id <host_id> --status create_done --sync-detail",
	"cmd.host.snapshots.notes":                 "- Unknown flags are passed through as query parameters.\n- Snapshot status names are left as API values.\n- `--status` accepts: `create_done` (successful), `create_failed` (failed), and `create_doing` (creating).",
	"cmd.host.snapshots.usage_line":            "hyperbdrctl host snapshots --id <host_id> [flags]",
	"cmd.host.snapshots.usage_notes":           "Use this command when you need the available snapshots for one host.\n\nStart with:\n  hyperbdrctl host snapshots --id <host_id>\n\nTo filter snapshots by their creation state, use one of:\n  --status create_done    successful\n  --status create_failed  failed\n  --status create_doing   creating\n\nAdd the following flag only when you need sync detail fields:\n  --sync-detail\n\nFor raw API fields, add:\n  --output json",
	"cmd.host.sync.short":                      "Start sync for one or more hosts",
	"cmd.host.sync.long":                       "Send batchSync requests from explicit IDs or a prepared JSON file.",
	"cmd.host.sync.examples":                   "./hyperbdrctl host sync --id <host_id>\n./hyperbdrctl host sync --id <host_id> --mode incremental --transfer-speed 100\n./hyperbdrctl host sync --file ./tmp/batch-sync.json",
	"cmd.host.sync.notes":                      "- Mutating command.\n- File input must match the original batch_sync request body format.",
	"cmd.host.sync.usage_line":                 "hyperbdrctl host sync --id <host_id> [flags]",
	"cmd.host.sync.usage_notes":                "Start host sync after confirming the host IDs.\n\nParameter Sources:\n  --id string\n    Use for one host.\n\n  --ids string\n    Use for multiple hosts; separate IDs with commas.\n\nProvide at least one of --id and --ids.\n\nThe minimum command is:\n  hyperbdrctl host sync --id <host_id>\n\nFor multiple hosts, run:\n  hyperbdrctl host sync --ids <host_id_1,host_id_2>\n\nTo wait for completion, continue with:\n  hyperbdrctl host wait --id <host_id> --operation sync",
	"cmd.host.register.short":                  "Register source VMs as hosts",
	"cmd.host.register.long":                   "Register one or more source VMs so they become managed hosts.",
	"cmd.host.register.examples":               "./hyperbdrctl host register --vm-id <source_vm_id>\n./hyperbdrctl host register --vm-ids \"<vm_id_1,vm_id_2>\"",
	"cmd.host.register.notes":                  "- Mutating command.\n- Discover candidate VM IDs with production-site vm-list first.",
	"cmd.host.register.usage_line":             "hyperbdrctl host register --vm-id <source_vm_id> [flags]",
	"cmd.host.register.usage_notes":            "List source VMs that can be registered first:\n  hyperbdrctl production-site vm-list\n\nRegister one VM:\n  hyperbdrctl host register --vm-id <source_vm_id>\n\nTo register multiple VMs at once, run:\n  hyperbdrctl host register --vm-ids <vm_id_1,vm_id_2>",
	"cmd.host.boot.short":                      "Start host boot",
	"cmd.host.boot.long":                       "Send batchBoot requests using explicit flags for the common fields and optional extra body flags for additional API fields. When `--snapshot-id` is omitted, the CLI resolves the latest snapshot for the host automatically.",
	"cmd.host.boot.examples":                   "./hyperbdrctl host boot --id <host_id>\n./hyperbdrctl host boot --id <host_id> --snapshot-id <snapshot_id> --boot-instance-purpose drill --cloud-type vmware_obs\n./hyperbdrctl host boot --file ./tmp/batch-boot.json",
	"cmd.host.boot.notes":                      "- Mutating command.\n- When `--snapshot-id` is omitted, the CLI uses the latest snapshot for the host.\n- Unknown body flags are converted from kebab-case to snake_case and forwarded in the request body.",
	"cmd.host.boot.usage_line":                 "hyperbdrctl host boot --id <host_id> [flags]",
	"cmd.host.boot.usage_notes": `Review the saved boot configuration and available recovery points:
  hyperbdrctl host boot-config get --id <host_id> --output json
  hyperbdrctl host snapshots --id <host_id> --status create_done --integrity true --output json

For general platform object storage, save the transition host and disk pairing first:
  hyperbdrctl host boot-config update --help

Specify the snapshot and purpose explicitly. Use drill for a drill or "take over" for a takeover:
  hyperbdrctl host boot --id <host_id> --snapshot-id <snapshot_id> \
    --boot-instance-purpose "take over"

Recovery can overwrite the paired target disks. Driver adaptation is enabled and automatic reboot is disabled by default.
Use --driver-fix=false to skip adaptation or --reboot to allow automatic reboot. Neither flag changes the saved disk pairing.

For other platforms or storage modes, omit --snapshot-id to use the latest snapshot:
  hyperbdrctl host boot --id <host_id>

Wait for the submitted recovery:
  hyperbdrctl host wait --id <host_id> --operation boot`,
	"cmd.host.clean.short":                  "Delete validation hosts",
	"cmd.host.clean.long":                   "Remove validation boot instances by host ID list or file-driven batch body.",
	"cmd.host.clean.examples":               "./hyperbdrctl host clean --id <host_id>\n./hyperbdrctl host clean --file ./tmp/clean-hosts.json",
	"cmd.host.clean.notes":                  "- Mutating command.\n- Active tasks or unverified host states block the entire batch.\n- Follow with host wait --operation clean when you need completion status.",
	"cmd.host.clean.usage_line":             "hyperbdrctl host clean --id <host_id> [flags]",
	"cmd.host.clean.usage_notes":            "Delete validation boot instances for one or more hosts.\n\nAll target hosts are checked before submission. If any host is syncing, booting, cleaning, or cannot be verified, nothing is submitted.\n\nParameter Sources:\n  --id string\n    Use for one host.\n\n  --ids string\n    Use for multiple hosts; separate IDs with commas.\n\nProvide at least one of --id and --ids.\n\nThe minimum command is:\n  hyperbdrctl host clean --id <host_id>\n\nTo wait for completion, continue with:\n  hyperbdrctl host wait --id <host_id> --operation clean",
	"cmd.host.deregister.short":             "Deregister hosts",
	"cmd.host.deregister.long":              "Delete host registrations, optionally forcing the operation.",
	"cmd.host.deregister.examples":          "./hyperbdrctl host deregister --id <host_id>\n./hyperbdrctl host deregister --id <host_id> --force\n./hyperbdrctl host deregister --file ./tmp/deregister-hosts.json",
	"cmd.host.deregister.notes":             "- Mutating command.\n- Active tasks or unverified host states block the entire batch; `--force` does not bypass this protection.\n- Verify the target IDs carefully before forcing deregistration.",
	"cmd.host.deregister.usage_line":        "hyperbdrctl host deregister --id <host_id> [flags]",
	"cmd.host.deregister.usage_notes":       "Use this command to remove host registrations.\n\nAll target hosts are checked before submission. If any host is syncing, booting, cleaning, or cannot be verified, nothing is submitted. `--force` does not bypass this protection.\n\nParameter Sources:\n  --id string\n    Use for one host.\n\n  --ids string\n    Use for multiple hosts; separate IDs with commas.\n\nProvide at least one of --id and --ids.\n\nThe minimum command is:\n  hyperbdrctl host deregister --id <host_id>\n\nAdd `--force` only after confirming the target hosts.\n\nTo wait for completion, continue with:\n  hyperbdrctl host wait --id <host_id> --operation deregister",
	"error.host.wait.operation":             "operation must be one of sync, boot, clean, deregister, stop-sync",
	"error.host.wait.stop_sync.not_found":   "Host not found while waiting for sync to stop.",
	"error.host.wait.stop_sync.rolled_back": "Stop sync did not complete; the host is still syncing.",
	"error.host.wait.stop_sync.status":      "Unexpected host status while waiting for sync to stop: %s",
	"cmd.host.wait.short":                   "Wait for a host operation to finish",
	"cmd.host.wait.long":                    "Poll host detail until sync, boot, clean, deregister, or stop-sync reaches a terminal state.",
	"cmd.host.wait.examples":                "./hyperbdrctl host wait --id <host_id> --operation sync\n./hyperbdrctl host wait --id <host_id> --operation stop-sync\n./hyperbdrctl host wait --id <host_id> --operation clean\n./hyperbdrctl host wait --id <host_id> --operation boot --include-steps",
	"cmd.host.wait.notes":                   "- Read-only polling command.\n- Returns an error when one or more monitored hosts finish unsuccessfully.",
	"cmd.host.wait.usage_line":              "hyperbdrctl host wait --operation <sync|boot|clean|deregister|stop-sync> [flags]",
	"cmd.host.wait.usage_notes":             "Use this command after `host sync`, `host stop-sync`, `host boot`, `host clean`, or `host deregister` to confirm completion.\n\nParameter Sources:\n  --id string\n    Use when waiting for one host.\n\n  --ids string\n    Use when waiting for multiple hosts; separate IDs with commas.\n\nProvide at least one of --id and --ids.\n\nThe minimum example is:\n  hyperbdrctl host wait --id <host_id> --operation sync\n\nFor multiple hosts, run:\n  hyperbdrctl host wait --ids <host_id_1,host_id_2> --operation clean\n\nAfter submitting a stop-sync request, wait for it to finish with:\n  hyperbdrctl host wait --id <host_id> --operation stop-sync\n\nAdd `--include-steps` only when you need the latest task-step error details.",
}
