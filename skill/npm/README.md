# HyperBDR One-Command Installer

Installs the complete HyperBDR workflow plugin, including login, source Agent
onboarding, cloud targets, License, complete boot configuration, Sync, Drill
and separately authorized cleanup.

## Status

Public installation recommendations and publication are suspended pending
publisher security review, exact published-artifact verification and native
acceptance. Local source fixes and passing tests do not clear a distribution
security warning. Do not bypass a malware warning, rename the package to evade
it, or overwrite the original 0.1.0 candidate. This checkout is an unpublished
remediation candidate, not a verified public release.

CLI downloads now require an exact `HYPERBDRCTL_VERSION` and independently
reviewed `HYPERBDRCTL_ARCHIVE_SHA256`, or a separately reviewed local CLI through
`HYPERBDR_WORKFLOW_CLI`. Unapproved first downloads and cache records are blocked
before execution. See the bundled plugin README for the trust and migration
requirements. Installer tests alone do not certify remote Agent payloads.

The default host is Codex CLI. Installation verifies that Codex reports the
plugin installed and not disabled. Start a new conversation afterwards and ask
`Start the HyperBDR onboarding guide`. The installer cannot inject a conversation into a
running host and does not automatically authenticate or start cloud operations.

For other hosts:

```bash
npx @oneprolabs/hyperbdr-workflow@latest install --host directory
```

This installs a complete persistent directory and prints its absolute path.
It **does not activate** a plugin in WorkBuddy, Orca or another host. Load that
directory with the host's documented plugin loader; copying just a skill folder
breaks the shared resource layout.

## Requirements

- Node.js 22+ and npm/npx already installed. The installer does not install Node.
- Default mode: a Codex CLI supporting `plugin marketplace add`, `plugin add`,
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
- Windows: native Codex executable or the npm `@openai/codex` installation.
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
npx --offline --yes --package ./oneprolabs-hyperbdr-workflow-0.1.0.tgz hyperbdr-workflow install --host directory --home /absolute/test/home
```

On Windows, supply an absolute Windows path for `--home`.

To install the packed artifact into Codex before publication, use its actual
absolute path (PowerShell accepts the same command on one line):

```bash
npx --offline --yes --package /absolute/path/oneprolabs-hyperbdr-workflow-0.1.0.tgz hyperbdr-workflow install
npx --offline --yes --package /absolute/path/oneprolabs-hyperbdr-workflow-0.1.0.tgz hyperbdr-workflow doctor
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
python3 skill/tools/audit_npm_package.py dist/oneprolabs-hyperbdr-workflow-0.1.0.tgz
```

The audit rejects unexpected files, symlinks, traversal, unsafe modes, changed
source, extra lifecycle hooks, runtime dependencies and known sensitive-data
indicators. Matching an inventory and passing pattern scans cannot prove
absence of every secret or grant npm organization access.

Maintainer preparation, approval gates and rollback steps are documented in
`skill/npm/RELEASE.md` in the repository. A dry-run is not publication and does
not prove account permissions. Git submissions and npm publication each need
explicit user authorization.
