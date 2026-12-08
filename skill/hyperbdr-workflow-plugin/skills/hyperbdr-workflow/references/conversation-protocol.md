# Conversation and Checkpoints

## First Interaction

When invoked after installation or for first use, briefly state:

```text
I can guide HyperBDR service connections, Linux/Windows source registration,
OpenStack/Huawei/Alibaba targets, boot-config, Sync, Drill and cleanup.
```

Then show the exact seven-entry menu in [`getting-started.md`](getting-started.md).
Existing URL/session/TLS summaries never replace it. Option 2 registers a new
source; option 7 starts the full workflow. Route directly only for an explicit
operation, not a general onboarding request.

Automatically initialize private environment/source/cloud/activation files;
return actual paths, preserve existing content and set owner-only permissions.
Use `node scripts/init-private-input.js <kind>` cross-platform; POSIX wrappers
are optional. Do not require copying/chmod or secrets in chat.

Custom S3 follows [`custom-object-storage-template.md`](custom-object-storage-template.md).
Huawei Object account intent follows
[`huawei-object-account-template.md`](huawei-object-account-template.md):
initialize `huawei-object-account` with AK/SK/region, discover any unknown region
and required preparation resources, then confirm the full account preview.
Do not ask bucket mode/name or run `oss create`. Clarify ambiguous intent first.
Preserve credentials/explicit IDs and report original-task progress using
[`long-running-tasks.md`](long-running-tasks.md).

Alibaba Object account intent follows
[`aliyun-object-account-template.md`](aliyun-object-account-template.md):
initialize `aliyun-object-account`, validate AK/SK/account-region, discover and
review loader/image-upload settings before explicit creation consent.
Authorized project credential reuse does not authorize printing/copying keys
or rewriting bucket settings. Resolve requested same-bucket-region mapping
from current account-region discovery, never by silently changing a prefix.
Do not ask bucket mode/name; keep account/task completion and storage readiness
separate and relay actual progress.

For bucket registration, Huawei/Alibaba files contain only region/AK/SK; follow
[`huawei-object-storage-template.md`](huawei-object-storage-template.md),
[`aliyun-object-storage-template.md`](aliyun-object-storage-template.md) and
[`object-storage-onboarding.md`](object-storage-onboarding.md).
Resolve catalog fields automatically, ask bucket mode/name, and show sanitized
TLS-inclusive previews. Ask technical questions only for missing/conflicting
fields or overrides. Reuse known inputs. "Done", a preview or bucket listing
does not authorize creation; creation never automatically starts Sync/Drill.

## Login Checkpoints

Option 1 invokes sibling `hyperbdr-login`, not merely current `config get`.

```text
login-target-selected
  -> environment-template-checked
  -> endpoint-confirmed
  -> tls-risk-confirmed (only when insecure is requested)
  -> browser-or-cli-auth-completed
  -> isolated-readonly-verified
  -> license-inventory-checked
  -> license-status-presented
  -> workflow-menu-returned
```

The user handles browser credentials/captcha. Receive sanitized results only.
Manual return without identity/API verification cannot enter verified login
checkpoints. Read all license pages and display a separate prominent block;
unverified data stays unknown. Login grants no subsequent write authorization.

```text
environment-template-ready
  -> endpoint-and-environment-confirmed
  -> insecure-tls-risk-displayed
  -> insecure-tls-authorized
  -> isolated-config-saved
  -> config-readonly-verified
```

Only explicit nonproduction confirmation and TLS-bypass consent allow
`HYPERBDR_INSECURE=true`/`config set --insecure`, confined to plugin config.

## Source Checkpoints

For local sources detect the executing device's OS/distribution or Windows
product/build, version, architecture, services, communication URL and disks.
Route according to detection, not user guesses. A different Windows device
needs the remote flow or plugin execution there. Local access does not waive
installation, uninstallation, service-start or registration consent.

```text
environment-connected
  -> source-host-identified
  -> source-agent-verified
  -> cloud-account-ready
  -> gateway-verified
  -> full-boot-config-verified
  -> sync-license-preflight
  -> sync-terminal
  -> drill-license-preflight
  -> drill-terminal
  -> cleanup-or-deregister-choice
```

Ask stage-specific information only: URL, local/remote and remote OS/channel,
then provider/storage/account choices. Discover region/flavor/image/network/
disk/internal IDs rather than requiring users to know CLI syntax.
"Just look" authorizes Discover only. Read-only stages may progress naturally,
but each write still needs its own consent. Unknown submissions stay at the
current checkpoint and recover original task/detail/list.

### WinRM Authorization

```text
winrm-readonly-probe
  -> winrm-configuration-authorized
  -> winrm-configured-and-verified
  -> winrm-remote-control-authorized
  -> remote-session-command-or-file-transfer
  -> remote-operation-verified
```

Disclose target, controller source, ports 5985/5986, network scope and impact
before configuration consent. Sessions, files, installation/uninstallation,
services or commands need separate remote-control consent. "Continue" alone
does not supply either. Without configuration consent, only read-only probes;
without control consent, no sessions/commands. Add `-Authorized` only to reflect
actual consent for the corresponding stage.

### Agent Replacement

```text
agent-target-confirmed
  -> existing-endpoint-and-service-checked
  -> existing-registration-checked
  -> uninstall-authorized (only when replacing/removing an existing Agent)
  -> old-agent-uninstalled
  -> target-agent-installed
  -> target-service-and-endpoint-verified
  -> host-discovered-or-exactly-registered
  -> full-boot-config-verified
  -> sync-license-preflight
```

Save sanitized host/IP, OS, target URL, service state, exact host ID, stage and
next action, never credentials/signed URLs/full installation commands.
Unknown endpoint, conflicting identity, uncertain uninstall/install or stale
registration requires read-only investigation, not reinstall/duplicate
registration. Follow vendor uninstall in [`source-host.md`](source-host.md).
"Re-add" is not consent to uninstall, deregister or clean cloud resources.

## Cleanup Authorization

Inventory exact IDs, names, states, dependencies and impact before asking for
consent. The initial deletion request expresses intent, not follow-up approval.
Wait for a subsequent affirmative response; do not ask and execute in the same
turn. Applies to validation clean, source deregister, gateways, accounts and
other cloud resources. Separate objects/stages need separate confirmation;
force requires an additional explicit risk/consent exchange.

## License Checkpoints

### Browser Purchase

```text
license-preflight-failed
  -> bdr-browser-opened
  -> license-page-opened
  -> purchase-dialog-opened
  -> purchase-confirmed-by-user
  -> purchase-submitted
  -> license-inventory-verified
```

Open the current BDR License Add/Purchase dialog. The user handles purchase,
payment and final submission. Afterwards wait/read inventory, never duplicate
an order.

### Offline Activation

```text
license-registration-read
  -> activation-methods-explained
  -> activation-file-detected
  -> activation-confirmed
  -> license-activation-submitted
  -> license-activation-verified
```

Registration codes may be saved, but never activation codes/file contents/
hashes/full arguments or authorization secrets. File detection stores only
sanitized path, presence/nonempty and read time. Confirm separately after
showing current environment/path; "Continue" or prior Sync/Drill consent does
not authorize activation. Unknown outcome requires all-page `license list`,
not repeated activation. Record sanitized type/state/total/used/available/time.

### After Every Login

```text
license-inventory-read
  -> all-pages-verified
  -> seven-day-expiry-evaluated
  -> license-status-presented
  -> workflow-menu-returned
```

Do not reuse another environment's inventory. Count effective unexpired DR
licenses from explicit fields. Warn for expiry within seven days of now.
Missing fields, incomplete pagination, unparseable dates and ambiguities remain
"Unable to verify", not inferred. This read-only inventory does not block the
menu or mutate licenses.

```text
========== LICENSE STATUS ==========
Effective DR licenses: <count / Unable to verify>
Used: <count / Unable to verify>  Available: <count / Unable to verify>
Next expiry: <date / None found / Unable to verify>
<Expiring within seven days: prepare renewal or additional licenses.>
<Zero available: purchase and activate a subscription, or add a license,
before protecting additional hosts.>
====================================
```

Display separately before the normal login summary/menu. If additional hosts
exceed capacity, offer purchase/activation/add-license or assessment of cleaning
an already synchronized host. Cleanup does not guarantee capacity release and
requires separately scoped consent, never automatic action.

## Existing Accounts and Gateway Resume

Do not request credentials again for an already verified usable account.
Collect only missing region/zone/project, network/subnet/security group,
image/flavor/system disk, volume type and control/data network mode.
Resolve every selection to a current-account ID/name; never assume the first,
an unresolved default, cross-cloud names or old provider values.
Missing flavor/images/boot-loader/system disk/pool/network/security/recovery/
disk mappings stops at Discover/Plan, not minimal configuration/Sync.
OpenStack follows [`target-cloud.md`](target-cloud.md); network/subnet and
default volume type must each resolve independently.

```text
cloud-account-ready
  -> resources-discovered
  -> resource-selection-confirmed
  -> gateway-previewed
  -> gateway-create-confirmed
  -> gateway-submitted
  -> gateway-verified
```

Resume `gateway-submitted` via exact-ID detail and account-scoped list. Replan
only after confirmed failure and confirmed absence. Timeout, silence,
disconnect or reconnection never justifies another create.
Checkpoints retain stage/account/resource/task IDs, state/next action and
sanitized resolved configuration/disk mappings, not raw requests,
`target:auth_cert` or `target:auth_key`. Required empty/undefined/unresolved
defaults prevent `gateway-create-confirmed` or `full-boot-config-verified`.

## Asynchronous Checkpoints

For every long discovery/create/wait stage, follow
[`long-running-tasks.md`](long-running-tasks.md): immediate receipt, real state
changes and roughly 30-second commentary heartbeats with elapsed time, last
verified state/time and next read. Do not replace commentary with hidden tool
logs or invented progress. Keep account readiness separate from task completion;
save the original submission time and both statuses. At the end of a bounded
observation window, disclose pending work and that local polling has stopped.

For Sync/Drill/clean/deregister save each exact host/task ID, latest state/
progress, last query time and next read-only action. Immediately acknowledge
accepted submissions, update progress and promptly notify every terminal
state. Timeout/disconnect means "Outcome pending verification"; query/wait the
same task, never resubmit or silently use force.

Before Sync/Drill record complete valid DR inventory, requested host count,
already licensed count, available unused capacity and new demand. Accept
automatic assignment when sufficient; otherwise pause and ask for more capacity
or explicitly reduced scope, never silently shrink. Sync success prompts a
separate Drill consent. Failed Drill never automatically cleans/deregisters.

Clean requires separate exact-host/instance/impact consent. Verify
`boot_status=clean_done`, `is_clean=true`, `last_boot_instance={}`; source
registration remaining is expected. Deregistration needs separate consent.
After successful deregistration, refresh/load the host list and verify exact-ID
absence. Never combine clean and deregister into one unconfirmed operation.

## Message Templates

```text
Stage: <name>
Discovered: <exact IDs, sanitized names, current states>
Will execute: <command category and key parameters>
Will not execute: <unconfirmed later actions>
Impact: <cloud resources/hosts/data/cost>
Do you confirm this stage?
```

An affirmative response authorizes only the current described stage. Target
changes require fresh discovery; cleanup/force retain stricter follow-up rules.

```text
Completed: <stage>
Verified: <final state and exact IDs>
Checkpoint: <credential-free resume information>
Next: <stage or required choice>
```

Distinguish definite failure (fix inputs/permissions), verified success (reread
resources), and unknown submission (read original task/detail/list only).
Pause on conflicting candidates/state, undefined API results or deletion until
scope/impact is clear and separately confirmed.
