# HyperBDR One-Command Installer

Installs the complete HyperBDR workflow plugin, including login, source Agent
onboarding, cloud targets, License, complete boot configuration, Sync, Drill
and separately authorized cleanup.

## Status

The npm package is implemented here but has **not been published**. The proposed
name requires permission to publish under the `oneprolabs` npm organization.
Do not advertise a working public npx command until publication is verified.
Release also requires the Windows private-input/ACL fixes from PR #5 (or an
equivalent reviewed fix) in the source being packaged. Installer matrix tests
alone do not certify the Agent/login helpers or make a preview artifact safe
for production release.

After publication:

```bash
npx @oneprolabs/hyperbdr-workflow@latest install
```

The default host is Codex CLI. Installation verifies that Codex reports the
plugin installed and not disabled. Start a new conversation afterwards and ask
`进入 HyperBDR 新手引导`. The installer cannot inject a conversation into a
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
  `plugin list --json` and corresponding remove commands.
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
