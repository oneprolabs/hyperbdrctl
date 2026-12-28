# VMware Agentless Source Onboarding

Use for VMware backup/protection or adding a VMware Agentless source.
Standalone ESXi and vCenter use this same intake; do not require vCenter for
an ESXi request or start with a version questionnaire. Known obsolete versions
need an applicable compatibility check, not an invented universal cutoff.
Reuse known platform type, selected product and management connection.
SourceLens is not part of this user workflow.

## Collect Two Credential Groups

Explain the two roles, then create the private form from the plugin root:

```bash
node scripts/init-private-input.js vmware-source
node scripts/sync-proxy-ssh.js validate /absolute/private/vmware-source.env
```

Return the actual initializer path. The user fills that file locally; never
ask for passwords in chat or print its completed content.

1. VMware management: `VMWARE_AUTH_URL`, `VMWARE_USERNAME`, `VMWARE_PASSWORD`.
   The address belongs to ESXi or vCenter. The account needs the applicable
   snapshot management, VM configuration and CBT permissions.
2. Sync Proxy machine: `SYNC_PROXY_HOST`, `SYNC_PROXY_USERNAME`,
   `SYNC_PROXY_PASSWORD`. SSH port defaults to22; accept a supplied private key
   through `SYNC_PROXY_IDENTITY_FILE` instead of a password, without fallback.
   This is an existing Linux machine for the proxy software, not the ESXi
   hypervisor. VMware API credentials and Linux login credentials are distinct.

Ask for these groups together when the user wants to proceed or has supplied
them together; do not break completed input into repeated questions. Do not
ask for cloud storage, RPO/RTO, recovery VM settings or licenses to collect this
source intake. If an online suitable proxy is explicitly selected for reuse,
skip installation and its machine credentials.

## Discover And Install Sync Proxy

When an Agentless host is offline, explicitly prompt the user to check:
1. Whether its associated Sync Proxy service is stopped or abnormal.
2. Whether the Sync Proxy machine is powered off, suspended or rebooting.
3. Whether that Sync Proxy can communicate with its configured HyperBDR service;
   diagnose and resolve the actual communication problem before verifying the
   original proxy, site and host online states.

Report which checks are verified versus still pending. Starting services,
powering on machines and changing network settings require impact/consent;
restored connectivity does not authorize replaying Sync or other operations.
For communication failures, report the actual configured HyperBDR destination
and outbound TCP port, separately from a network proxy's listening port. Follow
the troubleshooting port-verification rules; do not infer all required ports
from the browser URL or apply one fixed port list to every environment.
Use the original verified API Key environment for the environment-specific
port/relay prompt in the troubleshooting skill. Display the connected origin's
port immediately, but label Sync Proxy runtime and download ports unverified
until checked. Never derive the environment or proxy capability from Key text.

For preproduction/SaaS access, explicitly explain that Sync Proxy needs network
connectivity to the selected service. If egress restrictions require a network
proxy, configure the approved proxy on the Sync Proxy machine and its actual
service/container, not merely the operator's computer or SSH shell. A lost
Sync Proxy connection can make all associated Agentless hosts appear offline.
Follow the Agentless offline section of the
[troubleshooting skill](../../hyperbdr-troubleshoot/SKILL.md) before suggesting
reinstallation. Confirm the cause and supported deployment configuration first;
proxy/network changes and any service restart require separate impact/consent.

Keep all platform commands in the original verified product/service/session/CLI
lock using the existing wrappers. Inspect installed help before using flags:

```bash
hyperbdrctl sync-proxy install --help
hyperbdrctl sync-proxy install -o json
hyperbdrctl sync-proxy list -o json
hyperbdrctl production-site create --type vmware --help
```

`sync-proxy install` returns guidance, not a remotely completed installation.
Read its structured output privately. Distinguish an OVA download from the
actual Linux installation command; never execute an OVA link as a shell
command or choose the first `install_link` blindly. Use the current selected
environment's actual command and retain it in a separate owner-only file.
Do not hardcode a script URL, service name, OS version or sizing from an example.
If the selected distribution requires an OVA base machine and none exists,
explain that specific missing machine; do not install on ESXi itself or claim
the SSH helper imports OVA.

Review the dedicated helper and record `proxy.install` capability evidence.
It needs local OpenSSH and, only for password authentication, `sshpass`.
The helper uses the supplied method only and does not demand a host-key
fingerprint. It follows the operator's accepted unverified host-key policy;
disclose this in the plan, not as a new confirmation gate.
For new remote lifecycle tasks prefer the
[unified Python entry](agent.md#sync-proxy-commands) with
`--component sync-proxy`, reusing its single-host/CSV SSH transport, bounded
workers, private reports and original-context batch state. Installation,
uninstall, start, stop and status share that entry, with distinct vendor payloads
for Agent versus Sync Proxy. Review Python/Paramiko availability when selecting
it. The JS helper below remains compatible for existing approved sessions;
do not migrate an unresolved attempt merely to dispatch again.

Briefly show the machine, target environment, actual installer effects and
stopping point. An ordinary affirmative reply authorizes the unchanged
disclosed installation; do not demand a fixed phrase, repeat approval or expose
internal hashes/plan IDs. Retain internal approval and submit-once records.
Execute the target-generated command over SSH, then verify the exact node online;
the vendor command handles its Docker/dependency installation.

```bash
node scripts/sync-proxy-ssh.js status /absolute/private/vmware-source.env
node scripts/sync-proxy-ssh.js describe /absolute/private/vmware-source.env /absolute/private/proxy-install-command
```

`status` observes SSH access, Linux, UID and architecture; it does not install,
start services or prove platform registration. The installed command needs root
or existing noninteractive sudo. A failure must distinguish login/transport
from privilege failure through actual evidence, not one generic diagnosis.

Use `describe`'s actual `targets` and `parameters` as the `proxy.install` plan
preview, not a hand-invented digest. Review exact host, selected environment,
software/service changes and stopping point. Obtain installation approval
through the existing workflow state. The user may authorize an exact bounded
install-and-add-site chain after both effects are disclosed; filled input is
not approval. Installation does not grant uninstall, replacement, reboot or
network reconfiguration authority.

With `HYPERBDR_WORKFLOW_SESSION`, `HYPERBDR_WORKFLOW_STEP` and the original
`HYPERBDR_WORKFLOW_CLI_LOCK` set:

```bash
node scripts/sync-proxy-ssh.js install /absolute/private/vmware-source.env /absolute/private/proxy-install-command
```

For the unified Python path use its documented private Linux CSV or single-host
inputs, the same approved command and the original product context. Follow the
shared helper check/reserve/receipt protocol around the Python invocation, and
use `--batch-state` for durable per-host submissions. Python does not automatically
emit JS workflow-state events; batch bookkeeping does not replace approval.
Allow at least 30 minutes for installation: Python defaults to `--timeout 1800`
and accepts a longer explicit wait such as `--timeout 3600`. The compatible JS
installer also waits 30 minutes. Do not wrap either installer in a shorter
10-minute controller timeout. Slow progress alone does not authorize replay;
observe the original process and private staging log.

The helper reserves before dispatch, freezes installation/input/key bytes,
streams the command on SSH stdin, keeps passwords out of argv and suppresses
raw terminal output. Bounded redacted output is retained in private evidence.
Controlled markers distinguish an unverified SSH session, reached remote shell,
failed elevation and started installer without inferring a historical cause.
It never invokes the Linux source Agent installer. Installation process success
still leaves the original attempt `unknown` until platform readback.

Query `sync-proxy list` using its actual supported filters/pages. Identify the
new node by the exact proxy machine identity/IP and original install evidence;
do not select the first online node or confuse an older offline node with it.
Record its actual node UUID via `receipt`, then `observe: verified` only after
online state and intended environment are established. On timeout/EOF or missing
node retain the reservation and investigate the original attempt; never reinstall
just to discover whether the first command worked.

For a requested uninstall, obtain/review the actual official Sync Proxy
uninstaller and pass it via Python's `--linux-uninstall-command-file`, separately
from installation consent. Do not substitute the Agent uninstaller or remove
Docker/shared components implicitly. Host uninstall and platform-node
deregistration are different operations.

## Add The VMware Production Site

Combine the exact online proxy UUID with VMware authentication, not proxy SSH
credentials. The current CLI fields are:

- `--type vmware`
- `--synch-node-id`: verified proxy UUID, not proxy IP.
- `--auth-url`: ESXi/vCenter management address.
- `--auth-key`: VMware username.
- `--auth-cert`: VMware password.

Reconfirm the pinned CLI's actual help before dispatch. Use the VMware-only
private request helper:

```text
node scripts/vmware-source-request.js register \
  --input <private-vmware-source-env> --proxy <verified-proxy-UUID> \
  --environment <selected-service-origin> --product hyperbdr
```

The helper copies only VMware management credentials into a fixed private JSON
input, then uses the newly implemented `production-site create --file`
transport and the normal managed executor. The native CLI builds the same
validated site request as before; credentials stay out of argv. It does not
implement Huawei, Alibaba or generic cloud-account file conversion.
If the selected CLI does not expose this transport, stop and report the version
capability gap. Do not silently upgrade an active workflow or fall back to
credentials in flags/chat/shell history.

Build the complete sanitized create preview, bind the exact invocation using
`workflow-executor.js`, review/approve the `site.create` step and submit once
through the wrapper. Show auth fields as private. A proxy UUID learned after
installation requires concretely binding the dependent invocation; preserve
the unchanged installation receipt/approval, never repeat installation.
On timeout preserve original task/connection IDs and reconcile read-only.

Read back the exact site using supported `production-site list/detail`, check
its VMware address, associated proxy UUID and connection state, then use
`production-site vm-list --connection-type vmware --connection-uuid <site_id>`
with installed-help-supported flags and all relevant pages.

Report separately: proxy installed/online; VMware site connected; VM discovery
verified or pending. This completes source access, not a backup. Selecting and
registering the exact VMs is the next source step in
[source-host.md](source-host.md#production-site-discovery-and-registration);
target storage and actual synchronization follow later with their own approval.
