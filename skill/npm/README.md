# HyperBDR One-Command Installer

Installs the complete HyperBDR workflow plugin, including login, source Agent
onboarding, cloud targets, License, complete boot configuration, Sync, Drill
and separately authorized cleanup.

## CLI Setup

CLI first use automatically downloads the official latest stable release,
verifies publisher SHA256SUMS and checks compatibility. No separate CLI approval
file or independently supplied digest is required. Optional exact version/digest
pins and a local `HYPERBDR_WORKFLOW_CLI` remain supported. Active workflows keep
their pinned CLI version. Publisher checksums are not independent security review;
installer tests alone do not certify remote Agent payloads. Plugin installation
itself does not download the CLI; first use prepares it.

### Host Selection

Without a `--host` argument, the installer identifies the current running
client from its nearest client process ancestor or explicit session markers,
and installs only that client's integration. Existing configuration directories
and historical installation records never expand the selection to other clients.
If the current client cannot be identified reliably, it stops before installation
and asks for `--host`; it does not guess from installed applications or IDE terminals.
Each new client gets independent state under
`<installation-home>/hosts/<client>`. Existing legacy registrations are reused
without moving their files. Detection is not evidence that a host can load the skill.

Install version `0.1.2` with automatic client detection:

```bash
npx @oneprolabs/hyperbdr-workflow@0.1.2 install
```

## Plugin Updates

For the current stable npm version, use:

```bash
npx --prefer-online @oneprolabs/hyperbdr-workflow@latest install
npx --prefer-online @oneprolabs/hyperbdr-workflow@latest check-update --force
npx --prefer-online @oneprolabs/hyperbdr-workflow@latest doctor
```

Installation checks the public npm `latest` tag with a two-second deadline.
`next` and prereleases are not selected. The result distinguishes the running
installer, each client's installed version, and registry latest. Offline errors
mean unknown, not up to date; installation can still use its bundled payload.
`check-update` reuses a 24-hour cache; `--force` queries again. Failed queries
have a 15-minute cooldown. Set `HYPERBDR_UPDATE_CHECK=0` to disable these checks.
The query sends no HyperBDR address, ApiKey or npm credentials.

When using the workflow CLI wrapper, the first invocation and the first one
after cache expiry check for a newer plugin and print a reminder to stderr.
Existing installed versions without this functionality cannot remind until
upgraded. Hosts that never invoke the wrapper require a manual check.
There is no background service, startup hook or silent update.

Finish active conversations before upgrading:

```bash
npx --prefer-online @oneprolabs/hyperbdr-workflow@latest update --yes
```

The installed npm package determines the payload being registered. An old
installer that detects a newer `latest` refuses `update` before changing
clients and returns a command pinned to the detected exact version. Use that
command to avoid a moving-tag race. It does not download or execute another
package by itself. Explicit host and custom-home selections must be repeated
when running the upgrade command. Saved connections, ApiKeys, workflow state
and pinned native `hyperbdrctl` versions are retained; npm plugin upgrades
do not upgrade a running workflow's CLI.

To test source changes instead, run `npm test` in `skill/npm`, then use the
repository installer:

```bash
node skill/npm/bin/hyperbdr-workflow.js install
node skill/npm/bin/hyperbdr-workflow.js install --host claude
node skill/npm/bin/hyperbdr-workflow.js install --host opencode
node skill/npm/bin/hyperbdr-workflow.js install --host gemini
```

Run these commands from the repository root. The first command needs no client
selection. Explicit `--host` remains optional for targeted installations.
Default `update`, `doctor`, `check-update` and `uninstall --yes` also select only
the current client. Existing installations for other clients are left untouched.
Use an explicit host and its recorded `--home` when managing another installation.
Each client retains its own lock, journal and result.

| Host | Integration |
| --- | --- |
| `codex` | Existing marketplace adapter; requires installed and enabled evidence |
| `claude` | Skill entries in `~/.claude/skills`, or `CLAUDE_CONFIG_DIR/skills` |
| `opencode` | Skill entries in `~/.config/opencode/skills`, respecting `XDG_CONFIG_HOME` |
| `gemini` | Skill entries in `~/.gemini/skills` for Gemini CLI |
| `copilot` | Skill entries in `~/.copilot/skills` for supported local Copilot agents |
| `cursor` | Skill entries in `~/.cursor/skills` for local Cursor agents |
| `qwen` | Skill entries in `~/.qwen/skills` for Qwen Code |
| `kimi` | Skill entries in `~/.kimi-code/skills`, or `KIMI_CODE_HOME/skills` |
| `workbuddy` | Skill entries in `~/.workbuddy/skills`; supports explicit `--skills-dir` |
| `skills` | Generic adapter for another host's documented absolute `--skills-dir` |
| `directory` | Complete portable plugin tree; no automatic host registration |

Skill-directory entries preserve skill names and descriptions
and direct the host to the complete canonical skill and its resource tree.
They do not copy isolated skill folders or rewrite shared references.
Use `--skills-dir` to select a documented custom discovery directory. WorkBuddy
can also use the complete portable directory through its supported import UI.
Other hosts can use `--host directory` and
their documented loader, or `--host skills --skills-dir ABSOLUTE_PATH` for a
documented SKILL.md discovery directory. A Codex manifest alone does not
establish compatibility.

These are user-level registrations in the current operating-system profile.
They do not deploy to remote SSH, WSL, cloud agents, other machines or every
product from the same vendor. Copilot support depends on the selected agent
harness. Cursor cloud skill synchronization is not managed by this installer.
TRAE, Windsurf and CodeBuddy do not yet have dedicated adapters here; use only
a documented skill directory with the generic adapter, not a guessed path.
Project-level installation is not implemented. Automatic installation recognizes
a running WorkBuddy executable, not merely its configuration directory.
If its process identity is unavailable, use `--host workbuddy`. Generic loaders
still need an explicit documented destination.

Registration is not runtime activation: `skillsRegistered: true` and
`integrityVerified: true` check files only, while `verified` remains false
without native host evidence. Verify all bundled skills in a new host conversation
and ask `Start the HyperBDR onboarding guide`. No installation starts a
conversation or initiates cloud operations. Installation alone does not
authenticate; explicit `--connect` performs read-only authentication.
The host must permit reading the canonical skill outside its discovery
directory and running the required local tools. Registration does not grant
those permissions or bypass a host's trust prompts.

## Connection Options

### Multiple Environments

Successive setup prompts share one plugin installation and keep independent
connection revisions. With a compatible integration already installed,
`install --url ...` saves/reuses an environment without upgrading or reinstalling
that client's plugin. Explicit `update` remains the upgrade operation.
Plain `install --url` and `env add` save only; `--connect` verifies read-only and
switches the default for new work. `--save-only` makes save-only intent explicit.
Failed verification retains the previous active connection. Existing sessions
and Agent batches remain pinned to their original immutable revision.

```bash
# Supply HYPERBDR_API_KEY through private process input, not a shared transcript.
npx @oneprolabs/hyperbdr-workflow@latest install --url https://first.example.test --name test --connect
npx @oneprolabs/hyperbdr-workflow@latest env add --url https://second.example.test --name staging
npx @oneprolabs/hyperbdr-workflow@latest env list
npx @oneprolabs/hyperbdr-workflow@latest env use --name staging
```

`env` commands do not detect or change client installations. `env use --name`
accepts an unambiguous saved name or revision UUID and re-verifies before switching.
`--product hypermotion` on add/install selects migration. Unspecified product
reuses an unambiguous named/current/saved context; a new unknown address defaults
to `hyperbdr`. Ambiguous products require `--product`.
Exact repeated credentials reuse a revision; a named credential update creates a
new revision, leaving old task credentials unchanged. Different accounts on one
service may use different names; ambiguous reuse requires `--name` or a credential.
Lists show sanitized names, product/address, active/latest and verification time,
never account credentials or credential hashes.
API keys stay in private files under `<configuration-home>/contexts/<uuid>/`.
Username/password environments use the plugin's private `product-context.js save`
input rather than npm flags. Upgrade an older plugin lacking product contexts
once before using this workflow; a new npx command cannot update loaded old skills.

For a conversation already following the stage-refresh protocol, the installed
entry `hyperbdr-workflow guidance --stage source` reads current verified local
guidance without network requests or workflow-state changes. Other stages are
`onboarding`, `target`, `configuration`, `license` and `operations`. Explicitly
select the client with `--host` if automatic detection is ambiguous; custom
installation homes require `--home`. The command returns internal documents,
not user-facing installation steps. After an update, ask the assistant to read
this stage guidance and continue the original workflow. Updates performed by
the assistant now return a `guidanceHandoff` containing verified current
documents: the assistant should read and adopt them automatically, without
asking the user for another switch command or a new conversation. This handoff
is included in JSON output too; it is model-facing context, not text to repeat
to the user. `ready-for-adoption` does not mean the model has already read it or
the host has reloaded its registrations. A separately run terminal update cannot
inject context into an existing chat. If the installed entry
is not on PATH, use its known installed bin path, not an implicit npx download.
This does not reload host skills/tools, move CLI pins or replace pending-task
execution code. Older conversations need an explicit reread once; new tools or
host registrations can still require client reload or a new conversation.

An older workflow session that predates `pluginExecution` is not silently
attached to the active release. The assistant may explicitly run the
state-layer `migrate-binding` operation only after verifying the original
release, digest and plugin directory, and only when no write is pending or
unknown. That migration records the execution binding only; it preserves the
plan, approvals, receipts, task IDs and original connection context. Missing,
tampered or ambiguous retained files stay legacy-unbound. Never guess a
binding from the newest installed plugin, and never migrate a pending write.

Codex 0.136 human-readable plugin/marketplace tables are supported alongside
legacy records and advertised JSON output. Unknown or inconsistent host output
still blocks updates. If Codex itself rejects a marketplace JSON file because
of a UTF-8 BOM, the updater does not edit it automatically: retain the original
file, obtain approval for a backed-up encoding-only repair, then verify the
marketplace through Codex commands before retrying. Do not edit plugin entries
or installation records to force a successful update.

Codex updates can remove the previous host cache. Existing immutable installer
payloads do not prove every running workflow references those retained paths.
The changed-release confirmation therefore remains; automatic guidance handoff
is not a guarantee that old cached script paths survive a host update.

Conversation-aware guidance checks support `--guidance-session <opaque-id>`.
The first read or a changed installed release returns `adoption: read-required`
with documents and a generation. After reading, the assistant can acknowledge
that exact generation with `--ack-generation`; unchanged checks omit documents.
Acknowledgments live in a separate private local guidance ledger, never in
business task state. Stale generation acknowledgments fail. This records a
cooperative read acknowledgment, not proof of host runtime hot reload. It does
not remove Codex cache-update restrictions or bootstrap an unavailable entry.

Successful installation also returns a stable absolute `guidanceEntry` under
the installation home. The assistant can retain it and invoke
`node <guidanceEntry> --stage source` across upgrades, independent of host plugin
cache paths. The entry permits only guidance arguments and verifies the retained
reader bytes before loading them. Old reader directories remain available;
this is not a general execution launcher or a host runtime reload mechanism.

Installation results also expose an `executionPin` for new workflows. Preserve
that release/digest/path rather than replacing it on upgrade. Guidance checks
accept `--execution-release` and `--execution-digest` to verify and return the
original retained payload location. They do not execute any business command,
rewrite a workflow or prove that an old host-cache invocation is resumable.
Missing or modified retained files fail verification; never retry a write to
test a recovered path. Existing workflows without a verified pin are not
automatically migrated to this mechanism.

New workflow sessions initialized from a retained installation payload now
automatically persist their verified plugin execution binding. Session summaries
check that binding against current installation evidence, and managed writes
reject a missing/mismatched retained binding or execution from another payload.
Legacy and host-cache sessions are not guessed or silently rebound. This does
not enforce model reading of refreshed guidance or reload host tool definitions.

The installer accepts connection settings without selecting a client:

```bash
npx @oneprolabs/hyperbdr-workflow@0.1.2 install --url "https://bdr.example.test:10443" --api-key "YOUR_API_KEY"
```

`--api-key KEY` exposes the key to shell history and process listings.
Alternatively supply `HYPERBDR_API_KEY` in the installer environment with `--url`.
ApiKey format must match the CLI: `sl_agent_` followed by 64 lowercase hex digits.
Never put actual keys in chat, issue reports, shared scripts or transcripts.

New saved connections default to `--insecure` (certificate validation disabled).
This permits interception of credentials and traffic and is not recommended for
production. An existing policy is preserved unless `--insecure` is explicitly
supplied. The installer has no certificate-verification switch.
This policy applies only to the saved HyperBDR endpoint, not CLI downloads,
OAuth discovery or other network traffic.

Managed settings are stored as owner-only private JSON at
`<HYPERBDR_WORKFLOW_CONFIG_HOME>/contexts/<uuid>/installer-connection.json`, or
under `~/.config/hyperbdr-tool/contexts/` by default (respecting `XDG_CONFIG_HOME`).
The ApiKey is plaintext in that protected file, not an OS credential vault.
It is not written into skill entries, installation state, package payload or
logs. All clients using that private configuration home share the connection.
Existing root-level legacy bootstrap presets are retained but never created or
replaced by environment additions, even on the first save-only install.
Managed environments have separate
private homes in the same configuration root, and changing addresses cannot
reuse another endpoint's ApiKey. Uninstall retains private settings.

The workflow wrappers load the preset only for the CLI process. ApiKey usage
requires the actual reviewed CLI to advertise `config set --api-key`; older
versions stop. Saving these options does not download a CLI or authorize
cloud/Agent operations. `--connect` and `env use` prepare/reuse the managed official
CLI when needed and perform read-only verification before activation.

## Requirements

- Node.js 22+ and npm/npx already installed. The installer does not install Node.
- Codex mode only: a Codex CLI supporting `plugin marketplace add`, `plugin add`,
  both plugin/marketplace list queries and corresponding remove commands.
- The installer probes each subcommand before registration. Each list query
  independently prefers `--json` when its help advertises it. Otherwise, it
  strictly parses the English text layout supplied from Windows Codex 0.132.0:
  marketplace headings, absolute snapshot paths, and exact plugin states.
  Mutations never receive optional JSON flags. A failed or malformed JSON
  response does not trigger a second attempt using text.
- Text queries must explicitly report `(installed, enabled)` for the exact
  plugin and marketplace. `(installed, disabled)` is not silently enabled.
  Marketplace roots and plugin snapshot paths must match this release;
  Windows extended-length prefixes and path casing are normalized.
  Built-in plugin snapshots need not appear in the configured-marketplace list.
  Unknown or ambiguous text is rejected before registration during preflight.
  Empty inventories require an explicit recognized empty-list message, not
  blank output or merely a successful exit code.
- A version number alone does not establish capability: some builds may lack
  `plugin list --json`. Check `codex --version`, `codex plugin list --help` and
  `codex plugin marketplace list --help` on the actual Windows machine.
  `Get-Command codex -All` helps identify older executables earlier in PATH.
  The 0.132.0 text fixtures come from user-provided native output. The user
  confirmed a successful Windows installation with the compatibility archive;
  this does not establish every Windows lifecycle or Agent workflow. Unknown
  layouts need a captured fixture or a separately chosen compatible CLI build.
  The installer does not upgrade Codex. Directory mode with a separate absolute
  `--home` remains available, but extraction is not host activation.
- Windows Codex mode: native Codex executable or the npm `@openai/codex` installation.
  The installer never executes `.cmd` shims through a command shell.
- Agent/cloud workflow prerequisites remain as documented in the plugin README.
- Building this npm package requires Python 3 for the existing distribution
  validator; end users installing a published package do not need Python.

## Management

```bash
npx @oneprolabs/hyperbdr-workflow@latest doctor
npx @oneprolabs/hyperbdr-workflow@latest update --yes
npx @oneprolabs/hyperbdr-workflow@latest uninstall --yes
```

Use the same `--host` and `--home` options on subsequent commands. `--home` must
be an absolute path. `--json` returns machine-readable results. Directory-mode
health checks verify file integrity, not host activation.
Skill-directory adapters remember their destination for subsequent auto runs.
They refuse foreign or modified entries, including on uninstall; unrelated
skills and the full retained plugin tree are never removed. Uninstall removes
only unmodified installer-owned skill entries. Finish active host
conversations before switching releases. If the host directory changes, use
the original directory for uninstall and a separate home for the new location.

The default installation home is `~/.local/share/hyperbdr-workflow` on Linux/
macOS and `%LOCALAPPDATA%/hyperbdr-workflow` on Windows. Override with
`HYPERBDR_PLUGIN_HOME` or `--home`.

Each payload is installed into a content-addressed release directory. Repeating
an installation verifies content and does not replace unchanged plugin files.
Codex gets a dedicated local marketplace per release, isolated from personal
marketplaces. An update verifies the new installation before removing old host
registrations; previous source files remain. Codex may delete its own old plugin
cache when detaching a registration, so finish active HyperBDR conversations
before updating to a changed release and explicitly confirm with `--yes`.
The same guard applies when `install` would update an existing Codex release.
Host changes require
a separate home. A lock serializes mutations, and a journal tracks interrupted
host operations. On failure, inspect `doctor` and retry the same command; do not
delete locks while an installer is running.

If a previous install stopped after registering or installing the plugin,
rerun the same install command with the same host/home. The installer checks
the exact marketplace and enabled/installed evidence, then resumes its journal
without repeating completed registrations. Do not manually edit
`installation.json`. Disabled plugins are not silently re-enabled.
Reading an existing JSON state file accepts a single leading UTF-8 BOM from
Windows editors. Schema and integrity checks still apply, malformed data is not
reset, and all newly saved state remains UTF-8 without BOM.

Uninstall requires `--yes`, removes only recorded host registrations and keeps
release files and user configuration. Finish active plugin conversations before
uninstalling because Codex may remove its plugin cache. It never deletes BDR hosts, Agents, cloud
resources, License, CLI caches or private credential files. No purge command is
provided. Existing workflows and CLI version pins are not upgraded.

The npm package ships only the validated, sanitized plugin source. It does not
ship a CLI binary, `.env` credentials, tokens, screenshots or development data.
CLI download and SHA256 verification remain in the plugin's first-use manager.
The local payload hash detects corruption; it is not an independent publisher
signature.

## Build and Test

From this directory:

```bash
npm test
npm pack
```

With a compatible Codex CLI installed, `HYPERBDR_TEST_CODEX=1 npm test` also
exercises real install/update/uninstall in temporary isolated user/config paths
(set that environment variable using the equivalent syntax on Windows).
Set `HYPERBDR_TEST_CODEX_LEGACY` to an absolute native executable path for a
separately installed Codex 0.132.0 to exercise its real text-only lifecycle too.
Both Linux CLI generations were checked locally. Windows installation was
confirmed by the user; automated native Windows lifecycle and macOS host
acceptance remain separate release gates. Do not force a newer CLI into text mode:
its text layout may differ, and JSON remains preferred when advertised.

`prepack` runs the repository's fail-closed distribution validator, prepares a
complete payload without tests and copies the distribution license. There are
no runtime npm dependencies or install/postinstall lifecycle hooks. Do not run
`npm publish` without reviewing the packed file list and obtaining release
authorization.

To test the actual npm artifact before publication:

```bash
npx --offline --yes --package ./oneprolabs-hyperbdr-workflow-0.1.3.tgz hyperbdr-workflow install --host directory --home /absolute/test/home
```

On Windows, supply an absolute Windows path for `--home`.

To install the packed artifact into Codex before publication, use its actual
absolute path (PowerShell accepts the same command on one line):

```bash
npx --offline --yes --package /absolute/path/oneprolabs-hyperbdr-workflow-0.1.3.tgz hyperbdr-workflow install
npx --offline --yes --package /absolute/path/oneprolabs-hyperbdr-workflow-0.1.3.tgz hyperbdr-workflow doctor
```

The local archive has no runtime npm dependencies and can be tested with a
separate temporary npm cache. For local candidates, retain each archive with
its SHA-256 and a unique filename instead of distributing different bytes under
an ambiguous generic filename. If an obsolete error appears, verify the actual
downloaded file hash and executable before retrying. Do not assume cache reuse
without evidence, clear shared caches, or edit installation state manually.
Start a new conversation after installation and request
`Start the HyperBDR onboarding guide`.

## Release Checks

From the repository root, audit the actual archive against canonical sources:

```bash
python3 skill/tools/audit_npm_package.py dist/oneprolabs-hyperbdr-workflow-0.1.3.tgz
```

The audit rejects unexpected files, symlinks, traversal, unsafe modes, changed
source, extra lifecycle hooks, runtime dependencies and known sensitive-data
indicators. Matching an inventory and passing pattern scans cannot prove
absence of every secret or grant npm organization access.

Maintainer preparation, approval gates and rollback steps are documented in
`skill/npm/RELEASE.md` in the repository. A dry-run is not publication and does
not prove account permissions. Git submissions and npm publication each need
explicit user authorization.
