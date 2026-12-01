# HyperBDR Workflow Plugin

Conversational disaster recovery using the existing `hyperbdrctl` CLI. Includes
`hyperbdr-workflow` and `hyperbdr-login` skills, source-host helpers, and separate
OpenStack, Huawei Cloud and Alibaba Cloud gateway and boot-config references.
The conversational guides are currently in Chinese.

## Requirements

- A skill/plugin-capable host with permission-controlled command execution.
- Node.js 22 or newer for private-input initialization, browser login and tests.
- Linux/macOS: Bash, curl, tar and sha256sum or shasum.
- Windows: 64-bit PowerShell and the matching amd64/arm64 CLI.
- A reachable HyperBDR deployment and authorized credentials.
- Remote Linux installation additionally requires SSH and noninteractive sudo;
  password fallback requires sshpass. Remote Windows installation uses WinRM
  from a Windows controller, with separate authorization to configure and use it.

No executable or environment credentials are included. The wrapper downloads the
matching `v0.1.0` release and verifies its published SHA256SUMS on first use.
Set `HYPERBDRCTL_VERSION` to select another released version, or
`HYPERBDR_WORKFLOW_CLI` to use a separately verified local build.
Supported CLI targets are Linux, macOS and Windows, each amd64 or arm64.
Agent support is separate from controller support: detect the source OS/version
and use only an installer explicitly supported by the selected deployment.

## Load and Start

Point your host's local-plugin loader at this directory, which contains
`.codex-plugin/plugin.json`. Installation syntax depends on the host; this
repository does not install a marketplace entry or run an install hook.
If the host only supports skills, retain the complete plugin directory and load
both folders under `skills/` together so their shared scripts/templates resolve.

After loading, ask **进入 HyperBDR 新手引导**. Installation alone does not launch
a browser, log in, install an Agent, create cloud resources, or start a workflow.
The seven-entry guide includes login, source registration, target setup, existing
source/gateway continuation, read-only inventory, and the full workflow.

The assistant creates a private input file and returns its exact absolute path;
fill that file locally, not a distributed `.env.example` or a chat message.
For example, from this plugin directory on any supported controller:

```text
node scripts/init-private-input.js environment
node scripts/init-private-input.js source
node scripts/init-private-input.js openstack-block
node scripts/init-private-input.js huawei-object
node scripts/init-private-input.js aliyun-object
```

Other input types: `huawei-block`, `aliyun-block`, `custom-object`, `license`.
An optional second argument specifies the file path. Existing content is
preserved; POSIX mode 600 or a current-user Windows ACL protects the file.
An explicit initialization failure must stop credential collection.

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
credential rotation. Current CLI secret flags (including license `--ddty`) may
be visible to privileged process observers; avoid shared/untrusted controllers,
shell tracing and debug logs. Raw previews/details can contain AK/SK.

## Browser and SaaS Limits

Browser login tries Orca when available, then the controller's system browser.
A headless/remote controller cannot guarantee a browser opens on the user's
desktop. A manual browser return is explicitly **unverified**, not API login.

OAuth/PKCE and API Adapter helpers are experimental integration foundations.
They require a service-provided issuer, registered client and confirmed API
contract. They are not a working SaaS integration by default, do not validate
OIDC ID-token claims as an identity proof, and do not inject sessions into the
CLI. Local encryption uses a key in the same private directory and does not
protect against compromise of that user account. No fixed SaaS URL is selected.

## Develop and Package

From the repository root:

```bash
python3 tools/workflow_plugin.py check
python3 -m unittest discover -s tools -p 'test_workflow_plugin.py'
node --test plugins/hyperbdr-workflow-plugin/scripts/*.test.js plugins/hyperbdr-workflow-plugin/skills/hyperbdr-login/scripts/*.test.js
python3 tools/workflow_plugin.py package
```

The reproducible ZIP has a single `hyperbdr-workflow-plugin/` root and includes
the Apache-2.0 license. Packaging rejects unexpected files, symlinks and filled
credential fields; it is not a general-purpose secret scanner. Review the diff
and run your organization's secret scanner before publishing. Do not commit
private `.env` files, session state, activation files, binaries or test evidence.
