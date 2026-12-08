---
name: hyperbdr-workflow
description: "Orchestrate HyperBDR license activation, source registration, target cloud and storage setup, boot-config, synchronization, disaster recovery drills, cleanup and deregistration. Prefer local hyperbdrctl; unsupported login or console flows remain user-operated. Discover and preview each stage, then obtain separate confirmation before external changes."
metadata:
  short-description: "Guided HyperBDR disaster recovery workflows"
---

# HyperBDR Conversational Workflows

See [`../../README.md`](../../README.md) for runtime and installation boundaries.
There is no post-install execution hook: the host invokes this skill to begin.
Require Node.js 22+. From the plugin root use
`node scripts/init-private-input.js <kind>` on every platform, especially Windows.
Kinds `environment`, `source` and `license` prepare login, source and activation
files; cloud kinds are listed below. POSIX `init-*.sh` scripts wrap the same
initializer. Resolve initialization errors; never request credentials in chat.

The bundled instructions, menus, templates and generated messages are English.
Use English for the guided experience by default. Preserve exact user-supplied
resource names and identifiers in any language.

For onboarding or first use, show the exact seven-option menu in
[`references/getting-started.md`](references/getting-started.md). Existing URL,
TLS and session state may appear as a summary, never replace the menu.
Option 2 registers a new local/remote source, including Agent installation and
platform verification; option 7 starts the full workflow. Do not substitute a
four-option full/existing-source/existing-gateway/read-only menu.
For local sources, detect the executing device's OS, version and architecture
before routing to Linux/Windows; do not ask the user to guess its OS.

Use `scripts/hyperbdrctl` (`scripts/hyperbdrctl.ps1` on Windows). It detects
OS/architecture and requires an exact `HYPERBDRCTL_VERSION` plus independently
reviewed `HYPERBDRCTL_ARCHIVE_SHA256` before downloading or reusing a cache.
Never approve a digest fetched only from the same release to bypass this gate;
unattended latest adoption is suspended. A separately reviewed local CLI via
`HYPERBDR_WORKFLOW_CLI` is an alternative. The wrapper
uses isolated configuration (default `$HOME/.config/hyperbdr-tool`) and cache.
Never change system hyperbdrctl or another CLI's defaults or run their
`config set`. Use only the plugin's explicit `XDG_CONFIG_HOME` or
`HYPERBDR_WORKFLOW_CONFIG_HOME`, for every provider.

Option 1 invokes sibling [`hyperbdr-login`](../hyperbdr-login/SKILL.md) for
service selection, private inputs, browser/captcha, TLS consent and isolated
read-only verification. Reading the current URL is not login.

**OAuth boundary:** The login API Adapter can use OAuth for confirmed APIs;
it does not authenticate legacy hyperbdrctl. Confirm business methods, bodies,
pagination and response schemas from official contracts. Report unsupported
CLI/OAuth operations; never guess requests or call unauthenticated results verified.

## Interaction Protocol

1. **Discover:** Read CLI help/state and locate candidates using `-o json`.
2. **Plan:** Show sanitized exact IDs, names, states and proposed changes.
3. **Confirm:** Disclose this stage's targets, parameters and risks; wait for consent.
4. **Execute:** Run only confirmed commands, using secure credential input.
5. **Verify:** Wait for asynchronous tasks and reread exact resources.
6. **Checkpoint:** Save credential-free stage results, resource/task IDs and next action.

"Continue" resumes the latest verified checkpoint. Unknown submissions require
read-only queries, never repeated create, apply, Sync, Drill, clean or deregister.

## Preflight

- Before the first CLI command, run `node scripts/cli-manager.js --new-workflow`
  from the plugin root. Save its absolute `lockFile` and explicitly pass the same
  `HYPERBDR_WORKFLOW_CLI_LOCK` to every wrapper call, including login and resumed
  waits. Record it in checkpoints; do not recreate it on resume.
  Respect `HYPERBDR_WORKFLOW_CLI` overrides without downloads/path changes.
  New workflows may use new versions; preserve old versions and active locks.
  Disclose cache fallback, never claim latest after a failed check.
  Stop on damaged workflow locks rather than unlocking and continuing writes.
- Read `--version`, `config get` and, before configuring, `config set --help`.
- Use installed account-specific `--help`, especially `cloud-account create`,
  `cloud-sync-gateway create` and `boot-config apply`; supply the account ID.
- Prefer JSON reads and `--preview-request`. Preview is not authorization.
- Bind exact IDs; names are for selection, never fuzzy bulk writes.
- Every account/resource creation, registration, boot-config, Sync, Drill,
  cleanup, deregistration or deletion needs explicit stage confirmation.
- **Every cleanup/delete needs separate follow-up consent.** Inventory exact
  IDs, states, dependencies and impact, ask, then wait for a subsequent affirmative
  response. An initial cleanup request is not that confirmation. This includes
  validation instances, source registrations, gateways, accounts and other cloud
  resources. Confirm distinct stages separately; `--force` needs an additional
  explanation of impact and explicit authorization.

## Reference Routing

Read only references needed for the current stage:

- Login: [`../hyperbdr-login/SKILL.md`](../hyperbdr-login/SKILL.md)
- Onboarding/menu: [`references/getting-started.md`](references/getting-started.md)
- Private inputs: [`templates/README.md`](../../templates/README.md)
- CLI/security/license: [`references/cli-workflow.md`](references/cli-workflow.md)
- Source registration: [`references/source-host.md`](references/source-host.md)
- Target clouds: [`references/target-cloud.md`](references/target-cloud.md)
- OpenStack gateway: [`references/openstack-block-gateway-template.md`](references/openstack-block-gateway-template.md)
- OpenStack boot-config: [`references/openstack-block-boot-config-template.md`](references/openstack-block-boot-config-template.md)
- OpenStack Object account: [`references/openstack-object-storage-template.md`](references/openstack-object-storage-template.md)
- OpenStack Object boot-config: [`references/openstack-object-boot-config.md`](references/openstack-object-boot-config.md)
- Huawei gateway: [`references/huawei-block-gateway-template.md`](references/huawei-block-gateway-template.md)
- Huawei boot-config: [`references/huawei-block-boot-config-template.md`](references/huawei-block-boot-config-template.md)
- Huawei Object account: [`references/huawei-object-account-template.md`](references/huawei-object-account-template.md)
- Huawei OBS bucket: [`references/huawei-object-storage-template.md`](references/huawei-object-storage-template.md)
- OBS/OSS conversation: [`references/object-storage-onboarding.md`](references/object-storage-onboarding.md)
- Alibaba gateway: [`references/aliyun-block-gateway-template.md`](references/aliyun-block-gateway-template.md)
- Alibaba boot-config: [`references/aliyun-block-boot-config-template.md`](references/aliyun-block-boot-config-template.md)
- Alibaba Object account: [`references/aliyun-object-account-template.md`](references/aliyun-object-account-template.md)
- Alibaba OSS bucket: [`references/aliyun-object-storage-template.md`](references/aliyun-object-storage-template.md)
- Custom S3: [`references/custom-object-storage-template.md`](references/custom-object-storage-template.md)
- DR lifecycle: [`references/dr-lifecycle.md`](references/dr-lifecycle.md)
- Conversation/checkpoints: [`references/conversation-protocol.md`](references/conversation-protocol.md)
- Long waits/progress: [`references/long-running-tasks.md`](references/long-running-tasks.md)

Use independent provider templates, not cross-provider copies. OpenStack Object
may start with four authentication inputs for discovery; the final request must
still resolve all required fields and be confirmed. For gateways and boot-config,
never submit incomplete minimal requests. Discover and confirm region/zone, flavor, images/boot-loader, system
disk, volume type/pool, network, subnet, security group, network mode, recovery
options and every registered source-disk mapping. Required empty, `undefined`
or unresolved defaults block creation, boot-config and Sync.
For OpenStack Object boot-config, including Custom / Other Platform buckets,
use its dedicated reference and offline metadata gate. Do not apply the Block
volume template or accept a generic preview missing Object data-path fields.
CLI persistence and console loading are separate verification results.

## Guided Preparation

Show the menu first, then ask only the selected stage's missing information.
Discover unfamiliar IDs for the user. The full workflow proceeds through:

1. Service connection via the login skill's automatically created private file.
2. Local or remote source; automatically initialize the source file and report
   its absolute path. Ask OS/connection only for remote hosts; detect local OS.
3. OpenStack/Huawei/Alibaba/other S3 and Block/Object; immediately initialize
   the matching private cloud file and report its actual path. Discover resource
   choices interactively.

Use the cross-platform Node initializer. POSIX may invoke
`skills/hyperbdr-workflow/scripts/init-cloud-input.sh <provider>` without setting
`HYPERBDR_PLUGIN_ROOT`. Files default to
`${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/`, owner-only (0600 on POSIX,
restricted ACL on Windows). Preserve existing files. Users fill the file and
reply "Done"; never require copying/chmod. Packaged `.example` files stay blank.

Huawei Object account creation uses `huawei-object-account` with AK/SK/region.
Follow its independent reference for region discovery, local validation,
resource preview, explicit confirmation and original-task progress feedback.
Do not ask bucket mode/name or run `oss create` for account intent. Clarify
account versus bucket when ambiguous; never silently substitute one operation.

Alibaba Object account creation uses `aliyun-object-account` with AK/SK and
the account API region ID. Follow its independent reference for local
validation, authorized credential reuse and verified same-region mapping from
existing buckets. Do not silently strip OSS region prefixes or change old files.
Confirm the full loader/BIOS/UEFI image-upload preview, submit once and monitor
original account/task status separately. Do not use the bucket questionnaire.

For bucket registration, `aliyun-object` and `huawei-object` collect only region and AK/SK. Resolve technical
fields from the current catalog; ask new/existing bucket and exact name in
conversation. Ask extra technical questions only for missing values or explicit
overrides. Custom S3 uses `custom-object` and its own endpoint/TLS guidance.
OpenStack Object uses `openstack-object` with auth URL, username, password and
user domain ID, then discovers project/region and boot resources. Follow its
independent reference; do not route it to the S3 bucket flow.

TLS bypass requires explicit nonproduction confirmation and separate consent
to skip verification. Show URL/risk. Set `HYPERBDR_INSECURE=true` or
`config set --insecure` only in isolated configuration, never globally/production.

## Licenses

After **every** verified login/switch, read all license pages and prominently
show effective unexpired DR total, used, available and seven-day expiry warnings
before the menu. On zero capacity offer subscription/activation/add-license;
on inventory failure say "Unable to verify". This read-only check does not
block the menu or buy/activate anything. Never use `host detail license_valid`
alone as a local Sync veto.

For insufficient capacity, offer more licenses or assessment of cleanup of an
already synchronized host. Cleanup does not guarantee capacity release and
always needs separately scoped consent.

For online purchase, ask the user to manually open the current environment's
License page and Add/Purchase dialog. Show capacity, then let the user choose
type, quantity and term and handle payment/final order confirmation.
Reread all license pages afterwards.
Only explicit offline activation uses a registration code and private
`license.activation` (`HYPERBDR_ACTIVATION_FILE` override).
Automatically initialize the file; never request activation codes in chat.
Use [`scripts/activate-license.sh`](scripts/activate-license.sh) only after
separate confirmation. Never expose activation codes in output/logs/checkpoints.

## Agent and Resource Boundaries

Existing OpenStack Block accounts follow the target-cloud quick path without
requesting credentials again. "Continue" does not select unconfirmed candidates.

Read source-host guidance before installation. `agent install` retrieves
metadata/commands, not remote installation. Confirm an available execution
channel for RDP, WinRM, file transfer and installer UI.

WinRM configuration requires separate explicit authorization of target,
controller address, ports, network profiles and impact. Without it, only
read-only `Test-WSMan`/network checks are allowed. Bootstrap through local
console, RDP or an existing channel, never nonexistent WinRM.
[`scripts/configure-windows-winrm.ps1`](scripts/configure-windows-winrm.ps1)
requires `-Authorized` and restricted `-RemoteAddress`. Configuration consent
does not authorize remote control: separately confirm sessions, file transfer,
commands, services and installation/uninstallation.
[`scripts/install-windows-agent-winrm.ps1`](scripts/install-windows-agent-winrm.ps1)
also requires `-Authorized` and never logs credentials.

[`scripts/install-linux-agent-ssh.sh`](scripts/install-linux-agent-ssh.sh)
supports read-only SSH preflight and confirmed platform-generated installation.
Prefer keys/agent; explicit password fallback uses `sshpass` and `--password-env`,
never password arguments. Remote sudo must be noninteractive.
Inspect endpoint/services: reuse a running target Agent, confirm starting a
stopped target Agent, ask before vendor uninstall/reinstall for another
environment, and confirm fresh installation when absent. Unknown states stop.
The script does not uninstall or overwrite automatically.

After cleanup distinguish validation instances, source registration and OS
Agent uninstall. Verify exact host identities; avoid duplicate registration.

## Asynchronous Lifecycle

For potentially long discovery, creation or asynchronous work, read
[`references/long-running-tasks.md`](references/long-running-tasks.md).
Acknowledge accepted submissions promptly, relay real state changes immediately
and send concise user-facing heartbeats about every 30 seconds while waiting.
Use bounded reads/short tool yields; hidden tool output is not a progress update.
Report elapsed time, last verified state and next check, never invented
percentages or ETAs. Account `available` does not prove its background image
task finished. When local monitoring ends, disclose pending work and original
IDs; do not claim monitoring continues after exit or repeat the submission.

Before Sync and again before Drill, read all valid unexpired DR license pages
and exact bindings. Count already licensed hosts separately from new allocations.
Sufficient capacity is assigned automatically. If insufficient, pause, report
the maximum supported count and ask for more capacity or an explicitly smaller
exact host set; never silently shrink a batch.

Monitor each original host/task ID until the platform reports a terminal state.
Promptly acknowledge submission, report progress and notify success, failure,
stopped or other terminal results. Timeouts/disconnects are unknown, not
success/failure: read detail/steps and resume the same task, never resubmit.
After successful Sync, report each host and separately ask about Drill.
Do not automatically clean/deregister after failed drills.

Validation cleanup needs separate consent; run `host clean` and monitor its
original task. Verify `boot_status=clean_done`, `is_clean=true`, empty
`last_boot_instance`. Source registration remains intentionally.
Deregistration needs separate consent and `host deregister`; monitor, refresh
the loaded host list and verify exact-ID absence. Never automatically chain them.

## Browser and Stop Conditions

The plugin never launches or navigates browsers, including via shell, Orca or
host browser tools. Login/captcha, license purchase and unsupported console
steps remain user-operated. Verify changes with read-only CLI; stop on
conflicting state, not repeated writes.

Report IDs, final state, executed command category and next required information,
never secrets or sensitive connection strings. Stop for ambiguous targets,
missing parameters/permissions, unknown/intermediate outcomes, uncertain
submissions, or force/deletion requiring a new scoped decision.
