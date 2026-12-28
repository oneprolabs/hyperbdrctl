# HyperBDR Workflow Plugin

Conversational disaster recovery using the existing `hyperbdrctl` CLI. Includes
`hyperbdr-workflow`, `hyperbdr-login`, `hyperbdr-agent-lifecycle`,
`hyperbdr-troubleshoot` and `hyperbdr-dr-operations` skills, source-host helpers, and separate
OpenStack, Huawei Cloud and Alibaba Cloud gateway and boot-config references.
The conversational guides, prompts, templates and helper messages are in English.
User-supplied resource names and identifiers are preserved in their original language.
The same plugin also selects HyperMotion migration contexts. Its managed
CLI entrypoints isolate product/scene and endpoint per connection and task;
this does not claim complete migration-cutover support.

## Requirements

- A skill/plugin-capable host with permission-controlled command execution.
- Native 64-bit Node.js 22 or newer for initialization, CLI updates and browser login.
- Linux/macOS: Bash and tar.
- Windows: 64-bit PowerShell and tar (the Windows bsdtar supports ZIP files).
- A reachable HyperBDR deployment and authorized credentials.
- Unified remote operations require Python 3.9+ with Paramiko for Linux SSH
  or pywinrm/requests-ntlm for Windows WinRM. Linux needs root or noninteractive
  sudo. The legacy Bash helper uses sshpass for password authentication; the
  PowerShell WinRM helper remains available for Windows controllers.

No executable or environment credentials are included. On first CLI use, the
plugin automatically downloads the official latest stable release for the
native platform, verifies SHA256SUMS and checks CLI compatibility. No separate
installation approval or independently supplied digest is required.
Publisher checksums verify integrity, not independent security review.
Optional `HYPERBDRCTL_VERSION` and `HYPERBDRCTL_ARCHIVE_SHA256` pins remain
supported; an explicitly configured digest must match.
Alternatively set `HYPERBDR_WORKFLOW_CLI` to bypass
downloads with a separately verified local build. Local overrides remain the
caller's responsibility and must not change during an active workflow.
Supported CLI targets are Linux, macOS and Windows, each amd64 or arm64.
Agent support is separate from controller support: detect the source OS/version
and use only an installer explicitly supported by the selected deployment.

## Load and Start

Point your host's local-plugin loader at this directory, which contains
`.codex-plugin/plugin.json`. Installation syntax depends on the host; this
repository does not install a marketplace entry or run an install hook.
If the host only supports skills, retain the complete plugin directory and load
all folders under `skills/` together so their shared scripts/templates resolve.
The development npm installer additionally supports Claude Code, OpenCode,
Gemini CLI, Copilot, Cursor, Qwen Code, Kimi Code and WorkBuddy user
skill-directory entries. WorkBuddy defaults to `~/.workbuddy/skills` and
supports an explicit `--skills-dir`. Entries
point to canonical skills in the retained full resource tree. They are not
native plugin manifests or proof of runtime activation; use the host's loader
and verify discovery in a fresh conversation. See `skill/npm/README.md` in the
source repository for host selection and the unpublished adapter status.

After loading, ask **Start the HyperBDR onboarding guide**. Installation alone does not launch
a browser, log in, install an Agent, create cloud resources, or start a workflow.
The guide progresses from the user's goal through environment, hosts,
target/storage discovery, authorized configuration, Sync and Drill/business
validation. Failover/failback and cleanup remain explicit later operations.
New users start with one plain-language question at a time; exact commands and
full checklists are available when requested. When a vague request could mean
several supported actions, the guide first offers three or four concrete,
numbered actions with a recommended choice and read-only/write effect; the user
can select one or give a precise instruction. Both progressive
questions and a full relevant parameter checklist/template are supported,
chosen from explicit preference and conversation cues. Users may switch without
losing inputs or progress. Both styles retain the same risk and consent gates.
Architecture comparisons, sizing and customer proposals are kept in
`skills/hyperbdr-workflow/references/presales-solution-plan.md` and are not the
default beginner path.
Existing Agent/SSH/WinRM helpers remain available with separate authorization;
source-only requests route to the focused
[Agent lifecycle skill](skills/hyperbdr-agent-lifecycle/SKILL.md). Its Linux
reconnect helper consolidates parallel preflight, exact multi-origin checks,
approved single service-start submission and independent registration readback.
It does not install/uninstall, deregister or synchronize a host.
For single-host or private mixed-OS CSV operations, use the
[unified Python Agent helper](skills/hyperbdr-workflow/references/agent.md).
It supports install/uninstall/start/stop/status with bounded concurrency,
supplied password or key authentication, private reports and no fixed host-count
cap. Registration is verified separately against the isolated target environment.
It is not a persistent fleet scheduler and never retries uncertain writes.
### Product Entry And Switching

Ask to enter HyperBDR, enter HyperMotion, or switch to an exact environment.
An unknown product prompts one protection-versus-migration question; an
explicit selection or confirmed current context is reused. The shared
[product-context runtime](skills/hyperbdr-workflow/references/product-context.md)
creates separate private connection revisions and activates them only after
authenticated read-only verification. Failed verification leaves the original
active pointer and connection unchanged.

New workflows retain their `HYPERBDR_WORKFLOW_SESSION` on every wrapper call.
Standalone calls can pin `HYPERBDR_WORKFLOW_CONTEXT`. A new context needs a new
session; omit old pins when initializing that session. Managed CSV Agent
operations can use `--batch-state` to persist the original context and submitted
hosts. Resume uses the original environment, not the active default, and never
automatically replays submitted hosts.
These protections cover the managed wrappers and unified Python entry, not a
direct system CLI or legacy helpers invoked outside that path.
HyperMotion follows its
[migration guide](skills/hyperbdr-workflow/references/hypermotion-onboarding.md)
and verified capabilities rather than DR Drill/license assumptions.
No new API/cron workaround is added. Configuration does not implicitly start
Sync, Drill, purchase or cleanup.

Guided workflows use a shared private state helper:
[`workflow-state.md`](skills/hyperbdr-workflow/references/workflow-state.md).
It records parameter provenance/validation, independent question pace and
explanation depth, actual capability evidence, conditional Object/Block
recommendations, revisioned changes and scoped consent. Preview checks and
durable submission receipts support read-only recovery after uncertain outcomes.
It does not execute cloud commands or intercept direct CLI/helper calls;
the host follows the protocol before invoking existing operations.

## CLI Updates and Workflow Consistency

Before the first CLI command in a new workflow, follow
[`cli-installation.md`](skills/hyperbdr-workflow/references/cli-installation.md).
Run from the plugin root to prepare the CLI and create a workflow pin:

```bash
node scripts/cli-manager.js --new-workflow --refresh
```

This automatically prepares the latest stable CLI without a separate approval
file and returns an absolute `binary` and `lockFile`.
Supply the lock path as `HYPERBDR_WORKFLOW_CLI_LOCK` to **every** wrapper command in the same
workflow, including after resuming a conversation or entering the login skill.
Persist the lock path with the checkpoint, not credentials. A new shell may not
inherit earlier environment changes; explicitly pass the variable each time.
For another non-installing latest check:

```bash
node scripts/cli-manager.js --check-latest
```

Installation alone does not run the updater. Explicit `--connect` and saved
environment use prepare the CLI for read-only verification. A host may invoke it
for prefetch; otherwise the first wrapper call prepares the CLI. A refresh never overrides
an existing workflow lock. Start a new workflow after the old one ends to adopt
an update; never remove an active lock to upgrade.

The npm installer saves private managed environments outside the plugin using
`--url` and `--api-key`. Later connection prompts reuse an installed compatible
plugin without upgrading it. `env add/list/use` manages the same product-context
store; save-only preserves the effective connection, while explicit `--connect`
verifies and activates for new operations. Failed switches retain the original
connection, and running sessions/batches keep their original immutable revision.
See [product-context.md](skills/hyperbdr-workflow/references/product-context.md).
Existing root-level legacy presets are preserved but not created or overwritten
by new environment saves. Workflow wrappers pass credentials only through the child
environment. Keys require a CLI advertising `config set --api-key`; this does
not replace CLI compatibility checks or read-only connection verification.
New contexts default to insecure TLS; disclose this policy before connecting.
This can expose credentials and traffic to interception,
is not recommended for production, and never disables verification for CLI
downloads or OAuth. The key is plaintext in an owner-only file, not an OS vault.
Clients sharing the same configuration root share its saved environments and
active default, not their running tasks' pinned connections.

Release state is isolated by repository and OS/architecture under the plugin's
`cli/` cache. Version directories are immutable; updates and damaged-cache repair
create a new binary path. Pointer files are published atomically under an exclusive
installation lock. Concurrent initializers recheck the cache after taking the lock.
Old versions are retained for running workflows; no automatic cache cleanup runs.
The old fixed-version cache layout is left untouched and is not trusted/migrated.

If latest lookup, download or compatibility verification fails, a previously
verified default binary may be used with a stderr warning that latest is unknown.
With no verified cache, or with an unavailable explicitly pinned version, stop.
A damaged/incompatible workflow lock also stops rather than silently changing CLI.
An interrupted updater can leave `install.lock`: after its timeout, confirm no
updater is running before manually removing that exact stale installation lock.
Never remove workflow pins or binary versions as part of stale-lock recovery.

Downloads always verify HTTPS even for an insecure test BDR connection. A known
release tag whose asset identity/checksum changes is refused, not silently replaced.
Published checksums verify integrity, not an independent publisher signature.
Cache reuse verifies the recorded binary digest and any explicitly configured
archive digest pin. Legacy CLI approval files are no longer read or required.
Compatibility checks are read-only and use temporary empty config/cache directories;
they do not prove every provider-specific flag or server contract is compatible.
Upgrade/fallback never retries a business operation. Continue original task IDs.

## Private Inputs

The assistant creates a private input file and returns its exact absolute path;
fill that file locally, not a distributed `.env.example` or a chat message.
For example, from this plugin directory on any supported controller:

```text
node scripts/init-private-input.js environment
node scripts/init-private-input.js source
node scripts/init-private-input.js vmware-source
node scripts/init-private-input.js openstack-block
node scripts/init-private-input.js huawei-object
node scripts/init-private-input.js huawei-object-account
node scripts/init-private-input.js aliyun-object-account
node scripts/init-private-input.js aliyun-object
```

Other input types: `huawei-block`, `aliyun-block`, `custom-object`, `license`.
An optional second argument specifies the file path. Existing content is
preserved; POSIX mode 600 or a current-user Windows ACL protects the file.
An explicit initialization failure must stop credential collection.

For a Huawei object-storage cloud account, use `huawei-object-account` and
the [three-input account guide](skills/hyperbdr-workflow/references/huawei-object-account-template.md).
It collects AK/SK/region, discovers preparation resources and confirms a full
preview before a single submission with task progress updates.
`huawei-object` is the separate OBS bucket flow; account onboarding never asks
for a bucket name or new/existing bucket mode.

For an Alibaba object-storage cloud account, use `aliyun-object-account` and
the [three-input account guide](skills/hyperbdr-workflow/references/aliyun-object-account-template.md).
It validates AK/SK/account-region, supports authorized credential reuse and
verified same-region mapping from a bucket, confirms image-upload settings and
monitors original-task progress. `aliyun-object` remains the OSS bucket flow.

For a registered source using Alibaba Object recovery, follow the
[boot-config guide](skills/hyperbdr-workflow/references/aliyun-object-boot-config.md).
It covers resource matching, the offline metadata gate, one authorized save
and complete readback verification without starting Sync or Drill.

For a registered source using Huawei OBS recovery, follow the independent
[Huawei boot-config template](skills/hyperbdr-workflow/references/huawei-object-boot-config.md).
It minimizes user questions while preserving complete effective metadata,
uses fresh Huawei catalogs and an offline compatibility gate, and does not
require a host loader image or replace empty bandwidth with numeric defaults.
It supports progressive and grouped input without starting Sync or Drill.

## Isolation and Safety

Private files and CLI configuration default to
`$HOME/.config/hyperbdr-tool` (Windows: the equivalent user profile directory).
`HYPERBDR_WORKFLOW_CONFIG_HOME` overrides the whole plugin directory;
`XDG_CONFIG_HOME` overrides its parent. Always invoke the supplied wrapper:

```bash
./skills/hyperbdr-workflow/scripts/hyperbdrctl --version
```

```powershell
& .\skills\hyperbdr-workflow\scripts\hyperbdrctl.ps1 --version
```

This does not modify another CLI's default configuration. TLS verification stays
enabled unless the user separately authorizes skipping it for a test deployment.
Both config and token-cache paths are isolated. Since Go ignores XDG paths on
macOS/Windows, wrappers also scope HOME (macOS) or APPDATA/LOCALAPPDATA (Windows)
to the CLI process; the caller's environment is preserved.
Login checks all license pages and highlights quota and near-term expiry.
Sync and Drill repeat the checks; boot-config does not require license quota.
Writes require preview/discovery and stage-specific confirmation. Every cleanup,
uninstall, deregistration or deletion needs separate confirmation.

Gateway and boot-config templates require complete resource discovery and disk
mapping, not a minimum request. Unknown outcomes resume the original task rather
than resubmit it. Monitoring runs while the host keeps the command/session alive;
this package does not install a background notification service.

Remote helpers require administrator privileges and do not replace a security
review. WinRM bootstrap needs an existing local/RDP/management channel; it cannot
remotely enable WinRM without a channel. Existing WinRM firewall rules are
preserved and may allow broader access than the plugin-specific rule: review
them before use. Private file permissions are not a vault or a substitute for
credential rotation. Legacy CLI secret flags (including license `--ddty`) may
be visible to privileged process observers; avoid shared/untrusted controllers,
shell tracing and debug logs. Raw previews/details can contain AK/SK.

License automation requires a reviewed CLI with `license activate --ddty-file`
support; the helper passes the private file through stdin and never falls back
to legacy secret arguments. Windows offline Agent installation requires
`-ExpectedPackageSha256` from an independent trusted source, checks it before and
after transfer, rejects archive/path traversal and uses a private unique stage.
Command-based Agent installation remains explicitly authorized arbitrary code:
review the complete command and separately verify every downloaded payload.

New CLI configuration saves use AES-256-GCM and a random private `config.json.key`.
Legacy plaintext/XOR passwords remain readable and migrate only on explicit save.
Back up the config and key securely together; losing the key requires restoring
it or resetting credentials. Adjacent-key encryption is not an OS credential
vault and does not defend against the same user, administrator or a stolen
complete profile. Windows config, token and OAuth files require protected DACLs.

## Browser and SaaS Limits

The plugin never launches or navigates browsers. Users manually open the
confirmed environment URL; a manual return is explicitly **unverified**, not
API login. OAuth writes its short-lived authorization URL to a private local
file and reports only that file's path. Open it locally on the same machine;
never paste its contents into chat or logs. The temporary file is removed when
authorization completes, fails or times out.

OAuth/PKCE and API Adapter helpers are experimental integration foundations.
They require a service-provided issuer, registered client and confirmed API
contract. They are not a working SaaS integration by default, do not validate
OIDC ID-token claims as an identity proof, and do not inject sessions into the
CLI. Local encryption uses a key in the same private directory and does not
protect against compromise of that user account. No fixed SaaS URL is selected.

## Develop and Package

From the repository root:

```bash
python3 skill/tools/workflow_plugin.py check
python3 -m unittest discover -s skill/tools -p 'test_*.py'
node --test skill/hyperbdr-workflow-plugin/scripts/*.test.js skill/hyperbdr-workflow-plugin/skills/hyperbdr-login/scripts/*.test.js
npm --prefix skill/npm test
python3 skill/tools/workflow_plugin.py package
```

Before reporting a PR as verified, check its exact head commit's complete
Linux/macOS/Windows workflow matrix, not only the local Linux results. Report
pending, failed and skipped checks separately. macOS shell fixtures exercise
the system Bash 3.2; avoid newer-only shell syntax in shared remote snippets.
POSIX executable fixtures run on Linux/macOS, not native Windows. Python SSH
authentication, CSV and WinRM controller tests still run on native Windows.

The reproducible ZIP has a single `hyperbdr-workflow-plugin/` root and includes
the Apache-2.0 license. Packaging rejects unexpected files, symlinks and filled
credential fields; it is not a general-purpose secret scanner. Review the diff
and run your organization's secret scanner before publishing. Do not commit
private `.env` files, session state, activation files, binaries or test evidence.
