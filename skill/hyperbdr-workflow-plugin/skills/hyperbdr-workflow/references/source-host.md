# Source Sites and Hosts

For source-only lifecycle requests use the focused
[Agent lifecycle skill](../../hyperbdr-agent-lifecycle/SKILL.md).
Linux reenrollment after deregistration has a fixed dual-service helper and
[procedure](../../hyperbdr-agent-lifecycle/references/linux-reconnect.md);
it does not replace the install, uninstall or Windows paths below.

## Batch Agent Intake

For a single-host private form, use `node scripts/init-private-input.js source`
for Linux (SSH password or private key). For Windows, use
`node scripts/init-private-input.js source-windows`: seven fields with
Windows/WinRM defaults, password login and no SSH private key parameter.
Explain each required field in the user's language. Do not give Windows users
the generic Linux-default form or ask for an SSH key. Keep existing completed
files unchanged and use the actual returned path. This form does not enable
WinRM, authorize installation or bypass the selected execution helper's checks.

For actual single-host or mixed Linux/Windows CSV execution, prefer the
[unified Python Agent entry](agent.md): `scripts/agent.py`. It supports bounded
install/uninstall/start/stop/status without Docker, Ansible or license queries.
The validation/reconciliation utilities below remain separate offline tools.

The offline intake validator is not a remote fleet executor. The bundled
`scripts/validate-agent-batch.js` validates a private CSV and prints only group
counts and a SHA-256 digest. It does not contact hosts, retain credentials,
create a task queue, or install Agents.

Use these columns for a credential-reference inventory:

```text
host,port,user,transport,os,endpoint,group,credential_ref
```

Use `ssh` with `linux` or `winrm` with `windows`. For per-host passwords,
replace `credential_ref` with a `password` column. For per-host SSH keys, use
`identity_file` with an absolute path to a key already present on the
controller; never put private-key contents in the CSV. Use exactly one
authentication column. Passwords and key paths remain in the private input
file; validator summaries and reconciliation output omit them. Keep that file
owner-only readable and do not upload or paste it into chat:

```text
host,port,user,transport,os,endpoint,group,password
```

Key-path variant:

```text
host,port,user,transport,os,endpoint,group,identity_file
```

An identity-file path selects key authentication; otherwise the controller's
configured SSH agent/default key is used. A `password` field selects password
authentication only. The workflow never tries the other method implicitly.
Prefer an approved secret manager when available. The validator does not
execute installations or pass credentials to a remote helper.

Validate locally:

```bash
node scripts/validate-agent-batch.js /absolute/private/agent-hosts.csv
```

The validator rejects unknown secret columns, malformed rows, unsupported
transport combinations, duplicate host/transport/port entries and files with
group/other POSIX permissions. There is no arbitrary host-count limit; the
offline parser still limits the input file to 5 MiB. Its hash binds review and
approval to the exact input bytes; any edit requires a new review.

## Import And Reconcile Executor Results

An approved external fleet runner may export one result row per completed host
using this exact schema:

```text
manifest_sha256,host,port,transport,status,evidence_ref,reason
```

`status` is `verified`, `failed`, `blocked`, `unknown` or `pending`.
`verified` requires a sanitized evidence reference. References and reasons must
not contain credentials, raw command output, URLs or tokens. Keep the result
file owner-only readable and use the same manifest bytes that were reviewed.

```bash
node scripts/reconcile-agent-batch.js /absolute/private/agent-hosts.csv /absolute/private/agent-results.csv
```

The reconciler checks the manifest digest, host membership, duplicate rows and
status/evidence fields. Partial imports are allowed; hosts without a result are
reported as `missing`. Output contains opaque per-host references and status
counts, not hostnames or credential references. `failed` means investigate
before retry, `unknown` means reconcile the original attempt, and `pending`
means query/wait on that attempt. The tool does not declare retries safe,
persist a run ledger, contact hosts or HyperBDR, or resume installations.
Store the report and evidence references in the external runner's audited
ledger; only retry after an operator has reconciled the original host state and
authorized the resulting plan.

## Batch Orchestration

Treat the manifest as an inventory and a plan, not as an instruction to install
every row. Keep credentials in an approved secret manager or private operator
environment; `credential_ref` is only a lookup label. Do not ask the user to
paste passwords, private keys or tokens into chat. If execution credentials
cannot be supplied through an approved protected channel, provide the plan and
per-host commands for the operator's existing management system instead.

1. **Normalize and partition.** Bind the run to the manifest digest. Split hosts
   into cohorts by OS/transport, target HyperBDR endpoint, site/network path,
   credential scope and installer/package version. A cohort must not mix
   incompatible installer guidance or environments.
2. **Preflight without writes.** Check reachability, privilege, OS/version/
   architecture, disk and service state, existing Agent endpoint, and exact
   platform registration. Record each host as `already-correct`, `installable`,
   `stopped-correct-target`, `conflict`, `unreachable` or `unsupported`.
   Exclude conflicts and unknown states from install waves; continue unrelated
   cohorts. Do not reinstall an existing Agent to repair registration.
3. **Propose a bounded plan.** Report totals and per-cohort/per-state counts,
   installer provenance/version, planned operation and wave policy. Bind
   consent to the digest, eligible host set and install action. Service starts,
   uninstall/replacement, reboots, firewall/security changes and endpoint
   switching are separate actions requiring separate disclosure and approval.
   Show the wave sizes separately from executor concurrency and state the stop
   rules before asking for one approval covering that exact plan. Collect the
   user's preference for progressive versus grouped detail, but do not ask them
   to re-enter inventory facts already present in the manifest.
4. **Pilot each materially different cohort.** Install on one representative
   host, then verify service health, exact configured endpoint and exact
   platform host identity before expanding. A Linux pilot does not validate
   Windows; a different network path, OS version or package may need its own
   pilot.
5. **Expand in named waves.** A cautious starting schedule per cohort is pilot
   `1`, then `5`, then `10`, then waves of up to `10%` of that cohort, capped at
   `25` hosts per wave. After each wave, reconcile all results before releasing
   the next one. These are review/rollback boundaries, not guaranteed optimal
   sizes; shrink them for low-capacity or sensitive sites. A wave is not the
   same as concurrency. Start at 1-5 parallel hosts only if the chosen executor
   supports bounded concurrency, then increase after measuring SSH/WinRM,
   package distribution, endpoint/API load and failure rates. Do not infer
   parallel capacity from a successful sequential pilot.
6. **Apply explicit stop rules.** Stop immediately for any wrong endpoint or
   host identity, unexpected reboot, or evidence of cross-environment
   enrollment. Pause the affected cohort if two hosts in one wave fail for the
   same systemic reason, or more than 10% of a wave fails; an isolated
   host-specific reachability failure may be quarantined while unrelated hosts
   proceed only when the cause is understood. Pause all cohorts sharing the
   endpoint/package when there is a platform health issue or installer
   provenance defect. Agree on stricter thresholds before execution when the
   service's risk profile requires them.
7. **Checkpoint every host.** Keep a private run ledger bound to the manifest
   digest and plan revision. Record a nonsecret host reference, cohort/wave,
   preflight classification, consent scope, attempt ID/time, result
   (`pending`, `verified`, `failed`, `blocked` or `unknown`), sanitized reason,
   verification evidence reference and next action. Reconcile runner exports
   with the import procedure above before deciding the next wave. Never record passwords,
   private keys, tokens, signed URLs or raw secret-bearing installer output.
   After a timeout, mark `unknown`, inspect the original host and platform
   state, then reconcile it before any retry. Never blindly replay an install.
8. **Close out by reconciliation.** Count verified successes, already-correct
   hosts, failed, blocked and still-unknown hosts separately. Never report
   submitted commands as installed Agents. Resume only the unchanged manifest
   and plan revision after reconciling uncertain attempts; edits require a new
   digest and review.

For roughly 10 hosts, one pilot followed by a small wave is practical. For
roughly 100, use site/OS cohorts, the named wave schedule and checkpoints. For
roughly 1,000, use an approved fleet orchestrator with durable per-host state,
secret-manager integration, configurable concurrency, pause/circuit-breaker
and audited results; the assistant should coordinate cohorts and interpret
results, not launch 1,000 ad-hoc SSH/WinRM sessions from a chat turn. One
up-front approval can cover the disclosed digest, eligible hosts and bounded
wave policy; do not ask for approval again at each wave unless scope or impact
changes, or a stop rule requires a revised plan.

The validator only checks and summarizes the manifest. The unified Python
helper supports bounded parallel CSV execution, but does not implement a durable
queue, adaptive waves, pause/circuit-breaker or automatic resume. Where
no approved fleet runner is available, the assistant can guide staged batches
and record checkpoints, but must not imply unattended fleet-scale execution.

Use this plan summary before authorization:

```text
Manifest: <sha256> | Hosts: <count> | Target: <environment>
Cohort: <OS/transport/site/network/package>
  preflight: already-correct <n>, installable <n>, conflict <n>,
             unreachable <n>, unsupported <n>
  rollout waves: pilot 1 -> 5 -> 10 -> up to 10% (max 25)
  executor concurrency: <configured value or "serial">
  verification: service healthy + exact endpoint + exact platform identity
  stop rules: identity/endpoint mismatch = stop all;
              repeated systemic failure or >10% wave failure = pause cohort
Authorized action: install only the listed installable hosts
Excluded actions: restart/start, uninstall/replace, reboot, endpoint switch
```

The summary is a proposal until the user authorizes it. Do not fill unknown
counts or concurrency with guesses; resolve them during preflight or mark them
pending. If the exact run plan cannot be executed by the available tooling,
say so and offer an export/checklist for the approved fleet runner.

## OS Version Guidance Is Advisory

Apply this rule to local, remote, self-install and batch Agent installation on
both Linux and Windows. Documentation and version-specific metadata may lag
behind the installer. Do not refuse installation solely because the detected
OS version is absent, unmatched or labeled incompatible in documentation.
Briefly say: "This OS version has no matching documented support entry; I will
continue the authorized installation and report the actual result." If a
document explicitly labels it incompatible, mention that label briefly instead
of claiming compatibility. Do not add a separate version-risk confirmation to
an unchanged, already authorized installation.

Prefer the exact documented package when available; otherwise use the current
environment's supplied installer for the known OS family and architecture, or
the user's explicitly selected vendor package. Never invent a package URL or
choose a different OS family's installer to fill a documentation gap. Missing
usable installer material, privileges or execution transport is an actual
blocker, not an OS-version documentation gate. Do not bypass installer checks,
force driver loading, disable security controls, upgrade the kernel or reboot.
If the installer refuses or fails, report its actual outcome briefly and let
the user choose the next action; do not automatically retry, switch variants
or uninstall. Verify services and registration before claiming success; an
uncertain submission still requires original-state readback before any retry.

## Local Source

Do not request SSH/WinRM/RDP credentials for this machine. Detect the executing
device's OS/version/architecture read-only, rather than asking the user its OS:

```bash
uname -s
uname -m
cat /etc/os-release 2>/dev/null || true
systemctl list-units --type=service 2>/dev/null | rg -i 'egisplus|hyper|agent'
lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS
```

On Windows use read-only PowerShell for product/version/build, system type,
architecture, Agent services and disks. Do not perform a "local Windows"
installation from Linux/macOS. Show detected facts, retrieve current target
`agent install -o json` and prefer matching guidance. An unmatched OS version
does not stop installation; follow the advisory rule above. Establish the OS
family and architecture needed to select usable installer material, without
treating missing version-specific documentation as incompatibility proof.
If the intended Windows device differs from the controller, use remote Windows
with separate WinRM permissions, or run the plugin there.

Local access does not authorize installation, uninstall, service start or
registration. Inspect existing Agent endpoint/state before deciding reuse,
start or separately authorized vendor replacement. Afterwards verify service,
target URL, platform identity and protected disks.

## Windows Agent

Confirm Windows version, administrator rights, connectivity and authorized
execution channel (RDP, WinRM or existing management tool).

```bash
$HYPERBDRCTL agent install
$HYPERBDRCTL agent install -o json
$HYPERBDRCTL agent install --help
```

These read current-environment metadata: stable/Beta Windows downloads,
version-specific offline packages and `Windows_install_cmd` download/execute
guidance. They do not remotely log in, transfer files, click installers or
start services. Signed download URLs stay within the controlled install step,
not replies/logs/checkpoints.

### Generated Command

1. Prefer `Windows_install_cmd` matching the exact OS version. If no version
   entry matches, briefly disclose the documentation gap and continue with the
   current environment's supplied Windows installer for the known architecture;
   do not refuse solely because of a version-support label.
2. Enter the target through the confirmed remote channel.
3. Run the platform-generated `.bat` download/install guidance in administrator
   PowerShell/cmd.
4. Follow installer steps; pause for drivers, reboots, firewall/security changes.
5. Verify the actual discovered Agent service is running and set to automatic.
   Do not guess a fixed service name.

### Existing Agent

Read exact services, state and communication URL, then match exact host identity
in target `host list/detail`. A service's existence does not prove the target
environment; similar host names do not establish identity.

- Target URL and running: reuse, never reinstall/restart. Verify registration;
  if missing, inspect network/certificates/logs/registration.
- Target URL and stopped: separately authorize starting the identified service,
  then verify communication; do not reinstall.
- Another URL: show endpoint/state/replacement impact and stop for explicit
  uninstall consent. Only then use vendor
  `C:\Program Files (x86)\DiskSync-Agent\uninst.exe`, await completion/old-service
  removal, retrieve fresh target guidance and install.
- Unknown URL, multiple Agents or uncertain uninstall: stop and clarify.

Uninstall, install and service start are separate host changes. Show exact host,
old/target URLs and impact. Replacement does not authorize cloud cleanup or
source deregistration.

### Offline Package

Choose the exact Windows stable/Beta package, download in a controlled
environment and verify provenance. Transfer through the confirmed channel,
extract to a temporary directory and follow its installer. Verify running/
automatic service and target connectivity. Before removing temporary packages,
confirm diagnostics are no longer needed; do not delete driver/log evidence.

### WinRM Configuration

Before enabling/modifying WinRM, separately disclose target, controller source,
HTTP 5985, network profile and impact, and obtain consent. Without it only:

```powershell
Test-WSMan -ComputerName 192.0.2.20
Test-NetConnection 192.0.2.20 -Port 5985
```

Bootstrap on the target through local administrator console, RDP or an existing
controlled channel; unavailable WinRM cannot bootstrap itself remotely.

```powershell
.\configure-windows-winrm.ps1 `
  -Authorized `
  -RemoteAddress '192.0.2.10/32'
```

The script defaults to Domain/Private profiles. `-AllowPublicProfile` needs
separate risk disclosure/consent. Do not expose 5985 publicly. This script uses
HTTP WinRM; production should prefer trusted-certificate HTTPS 5986 according
to organizational policy.

### WinRM Remote Installation

For a Linux, macOS or Windows controller, prefer the direct Python
[`windows-agent.py`](../scripts/windows-agent.py) helper. It runs `status`,
`install`, `uninstall`, `start` and `stop` against one host or a private CSV,
without Docker, Ansible, license checks or local HyperBDR configuration.
Read [Python Windows Agent operations](windows-agent.md) for arguments and
result semantics. Reuse known credentials and the approved operation scope;
do not add an unrelated orchestration setup to a single-host request.

`scripts/install-windows-agent-winrm.ps1` runs on an administrator Windows
PowerShell controller using `New-PSSession`/`Invoke-Command`. Configuration
consent does not authorize control: separately confirm sessions, file transfer,
commands, services and install/uninstall. The script requires `-Authorized`;
without it no session, transfer or command is permitted.

Command mode uses reviewed current `Windows_install_cmd` content from a private
file. Do not type signed installation commands into shell history or an external
PowerShell process's arguments. This mode executes arbitrary authorized code;
verify the origin/signature or trusted digest of every payload before consent.

```powershell
$cred = Get-Credential
.\install-windows-agent-winrm.ps1 `
  -Authorized `
  -ComputerName 192.0.2.20 `
  -Credential $cred `
  -ExpectedEndpoint 'https://bdr.example.com:10443' `
  -ConfigPath 'C:\ProgramData\HyperBDR\agent.conf' `
  -InstallCommand (Get-Content -LiteralPath $privateCommandFile -Raw) `
  -UseSSL
```

Offline ZIP mode:

```powershell
$cred = Get-Credential
.\install-windows-agent-winrm.ps1 `
  -Authorized `
  -ComputerName 192.0.2.20 `
  -Credential $cred `
  -ExpectedEndpoint 'https://bdr.example.com:10443' `
  -ConfigPath 'C:\ProgramData\HyperBDR\agent.conf' `
  -PackagePath .\agent.zip `
  -ExpectedPackageSha256 '<independently-reviewed-64-hex-sha256>' `
  -InstallerRelativePath 'agent\setup.exe' `
  -InstallerArguments '/quiet /norestart' `
  -ServiceName 'ActualServiceName' `
  -UseSSL
```

The expected digest must come from an independently trusted channel, not just
from hashing an untrusted downloaded ZIP. The helper compares it locally and
after transfer, uses a current-user-only unique staging directory, and rejects
archive traversal, symlinks/reparse points and installers outside that stage.

`-ExpectedEndpoint` is required; `-ConfigPath` is also required if the service
command does not contain the URL. Existing Agents must match the target;
unknown/other URLs block start/overwrite/reinstall pending separately authorized
vendor uninstall. Running target service is reused; stopped target service is
started only. Afterwards require exactly one matching Running service and URL.
Use `-ServiceName` for multiple matches, never select the first.
Use silent arguments only when supported; not every EXE accepts `/quiet`.

The script does not bypass/click graphical wizards. Command mode needs an
unattended batch; offline mode needs supported silent options. Otherwise use
RDP/interactive scheduled execution with a separately confirmed manual UI step.
Installation completion means both running service and platform discovery.
There is no CLI `agent install --host`, RDP/WinRM execution, wizard clicking or
service-start subcommand.

```bash
$HYPERBDRCTL host list -o json
$HYPERBDRCTL production-site list -o json
```

If absent, inspect services, target connectivity, certificates/proxy and logs;
do not reinstall or duplicate registration.

## Linux Agent

### Linux Self-Install

When the user will install the Agent themselves, prefer this minimal route,
not the SSH helper or batch intake. Reuse the known environment and OS. If the
OS is unknown, ask only whether the source is Linux or Windows. For Linux, ask
for version/architecture only when needed to select current installer guidance;
do not ask again for facts already supplied. The controller OS is not evidence
of a different source machine's OS.

Retrieve `agent install -o json` from the current target and select its reviewed
Linux command. Never invent an installer URL, token, flag or generic command.
If unavailable, state the single blocker instead of providing a fake command.
Preserve existing provenance and secret-handling requirements: signed URLs or
token-bearing commands go into a protected local file, never chat, logs or
checkpoints. Give the actual file path and exact execution step; if the source
is another machine, explain how to transfer that file through the user's
existing secure channel. Do not present a controller-only path as source-local.

Before the execution steps, recommend one standard/DKMS variant using the
current target's guidance and known source OS/kernel, not a blanket DKMS default.
If selection needs missing facts, ask only for the source distribution/version,
running kernel (`uname -r`) or architecture as needed. Do not force an unexplained
two-option choice. Use `agent.linux.install_link_dkms` only when provided by the
current target; never append guessed DKMS flags to the standard command.
When recommending DKMS, explain once: "DKMS builds the Agent's kernel driver for
the current kernel and attempts to rebuild it after kernel updates; it needs
build tools and matching kernel headers/devel packages." This does not guarantee
compatibility or authorize dependency installation, kernel upgrades or reboots.
If standard installation is recommended, say it uses the supplied prebuilt
driver when supported; do not claim it supports every kernel.

Keep the user-facing reply to the following steps in the user's language:

1. Log in to the Linux source machine's terminal as `root`. If already logged
   in as another user with sudo rights, run `sudo -i` to switch to root.
2. Run the current target-generated install command there. Show the reviewed
   command only if it contains no secrets; otherwise give the protected file
   execution step. Explain once that the command downloads and installs the
   Agent on this source machine and connects it to the selected environment,
   not on the assistant/controller machine.
3. Wait for completion. Ask the user to report completion or a redacted error;
   do not request the full secret-bearing command or claim success in advance.

Do not request IP, SSH username/password/key, a source template or WinRM setup
for this route. Do not show batch plans, service inventories, platform IDs,
license/cloud/storage setup, TLS flags, doctor/integrity fields or internal
verification details by default. Show an actual installation blocker briefly
when it occurs; never hide a known TLS/provenance failure, existing-Agent
conflict, reboot/security change or unmounted-disk decision. No automatic
reinstall, uninstall, disk bypass or retry is authorized by this route.
After the user reports completion, verify registration read-only when possible;
otherwise say verification is pending. Continue other onboarding only when
requested. User execution does not authorize assistant-side SSH or installation.

#### Self-Install Failure Advice

Do not front-load this diagnostic checklist. On an error, first ask for only
the redacted final error (and relevant build-log excerpt if needed), not the full
token-bearing command or complete logs. Tell the user not to repeat installation
yet. Check the original attempt's outcome, existing services/endpoint and
registration before deciding on a retry; a timeout is not proof of failure.
Use read-only platform checks where available; ask the user to run necessary
source-side checks rather than silently opening an SSH session.

Give only the next check and advice matching the observed error:

| Observed failure | Focused advice |
| --- | --- |
| No prebuilt driver for the running kernel | Check the original outcome and current target's official DKMS command; assess matching headers/build tools before proposing DKMS. Do not rerun or switch variants automatically. |
| DKMS build fails | Compare `uname -r` with installed kernel headers/devel, check compiler/build dependencies and the relevant DKMS build-log error. Suggest exact distribution-specific dependencies only after identifying the OS and error. |
| Module built but cannot load | Inspect the module-load error for kernel compatibility, signing or Secure Boot rejection. Do not recommend disabling Secure Boot or other security controls as a default fix. |
| Download or dependency fetch fails | Check source-side connectivity, proxy, DNS, certificate validation and the relevant package repository. Do not bypass TLS checks, disable OS licensing plugins or change repositories silently. |
| Installer errors after services appear | Inspect service state, configured target and platform registration before any retry. A zero package-manager exit alone does not prove the module or Agent was installed. |
| Disk space or unmounted-disk error | Identify the filesystem/device and ask for a cleanup or mount/protection decision; do not delete files or add a disk-bypass flag automatically. |

If evidence is insufficient, request one missing diagnostic instead of guessing
the cause. Explain any proposed dependency install or configuration change and
its impact before user execution; it is not a read-only check. Never default to
kernel upgrades, reboot, uninstall/reinstall or replay after an unknown outcome.
After a confirmed successful install, verify service, endpoint and exact platform
identity when possible; distinguish user-reported completion from verification.

### Remote Linux Installation

For the unified Python SSH/WinRM entry, including Linux dual-service operations
and mixed CSV batches, use [Python Agent operations](agent.md). The legacy
Bash helper below remains compatible but is not the unified batch entry.

Use [`../scripts/install-linux-agent-ssh.sh`](../scripts/install-linux-agent-ssh.sh)
for systemd hosts. Select the supplied authentication method: key authentication
uses `--identity-file` or the configured SSH agent/default key; password
authentication uses `--password-env` and local `sshpass`. These modes are
mutually exclusive and do not fall back to each other. The remote account still
needs `sudo -n`. The script never prints/saves passwords and defaults to
read-only preflight. SSH host-key verification remains enabled by default;
`--skip-host-key-check` disables server identity verification when explicitly
authorized. This removes MITM detection and must not be confused with selecting
password versus key authentication.

1. Confirm exact supplied host/IP, SSH user and HyperBDR target; do not guess.
2. Retrieve `agent install -o json` from that environment and use its reviewed
   Linux command for the source architecture. Do not block installation solely
   because the metadata lacks a distribution-specific guidance entry; report
   actual installer failures separately. Keep signed URLs/full commands out of
   chat, logs, history and checkpoints.
3. Preflight distribution, architecture, service names/states and endpoint.
4. Route on observed state:
   - `TARGET` + `active`: no install/restart; verify exact platform host ID/IP/
     identity. Missing registration needs communication investigation.
   - `TARGET` + stopped: authorize service start only, then verify endpoint and
     platform discovery.
   - `OTHER`: disclose and ask about switching; stop without explicit consent.
     Use vendor uninstall before fresh target installation.
   - `NO_AGENT`: confirm installation and use current target-generated command.
   - `UNKNOWN_ENDPOINT`, `AMBIGUOUS`, `UNMANAGED_AGENT`, `UNSUPPORTED`: stop;
     identify endpoint/services or compatibility, never overwrite.
5. Separately verify service, target URL and platform host record. Command
   execution alone is not success.

`--install` reads the install command from stdin, never argv/history/debug logs.
It starts an existing stopped target service instead of reinstalling; it runs
the supplied command only when no Agent exists.

### Existing Agent Replacement

Both `egisplus-agent` and `hyper-exporter-agent` services count as existing
Agents. Inspect service configuration or
`/usr/local/hyper_exporter/.setup_done` for the endpoint. Disclose state/URL and
ask before replacing; absent consent, never start/overwrite/uninstall.
After explicit vendor uninstall authorization:

```bash
cd /var/lib/egisplus-agent/
./uninstall_agent.sh
```

This removes Agent data/logs and, on Ubuntu, Agent, `partclone`, `dattobd` and
`datto-utils` packages. Await successful completion and old-service removal,
then fetch fresh target guidance and install. Missing script, failure or
uncertainty stops; manual package deletion is not a substitute.

Preflight example:

```bash
./install-linux-agent-ssh.sh \
  --target ops@192.0.2.30 \
  --endpoint https://hyperbdr.example.com:10443
```

Key authentication can name a specific local private-key file:

```bash
./install-linux-agent-ssh.sh \
  --target ops@192.0.2.30 \
  --endpoint https://hyperbdr.example.com:10443 \
  --identity-file /run/secrets/ops_ed25519
```

Otherwise, omit `--identity-file` to use the configured SSH agent/default key.
Password authentication uses an existing private process environment variable:

```bash
./install-linux-agent-ssh.sh \
  --target ops@192.0.2.30 \
  --endpoint https://hyperbdr.example.com:10443 \
  --password-env HYPERBDR_SSH_PASSWORD
unset HYPERBDR_SSH_PASSWORD
```

Never put the actual password in chat/history/arguments. After exact-host
installation consent, safely pipe the current generated command:

```bash
printf '%s\n' "$LINUX_INSTALL_COMMAND" |
  ./install-linux-agent-ssh.sh \
    --target ops@192.0.2.30 \
    --endpoint https://hyperbdr.example.com:10443 \
    --install
```

The assistant obtains/pipes guidance securely; do not ask users to paste signed
URLs. The script rereads services/URL, but still verify platform `host list`.
Multiple services, unmanaged processes or unidentified endpoints stop; the
script never automatically uninstalls.

Nonzero/space errors after services install/start do not justify rerunning.
Record the installer error separately, check service/endpoint/platform and stop
until blocking problems are resolved. Do not implicitly clean `/usr`.
If unmounted data disks are detected, show exact devices and ask if protection
is needed. If yes/unknown, stop for a correct mount plan. Only explicit exclusion
permits installer `--ignore-no-mount-disks`; never automatically bypass it.
Non-systemd, interactive installers, reboot/security changes or unknown outcomes
stop for a decision, not retries.

## Reconnect After Cleanup

Clarify whether cleanup meant validation `host clean`, source `host deregister`
or OS Agent uninstall. These are distinct impacts with separate scoped
follow-up consent; "re-add" does not authorize prior cleanup.

1. Read services, endpoint and current target registration. Match exact host
   identity/ID to prevent duplicates.
2. Other endpoint: separately authorize vendor uninstall. Target endpoint:
   reuse/start according to service state, not reinstall.
3. Install using current target guidance only; verify service/endpoint/discovery.
   Pause for stale records, identity mismatch or delayed discovery.
4. Only if explicit source registration is needed, read current
   `production-site`/`host register` help. Agent enrollment differs from VMware
   production-site VM registration; do not apply a VM command just because it exists.
5. Reread exact host detail and boot-config. Confirm OS/disks/identity/target;
   build complete target config, verify persistence, then separately license-check
   and authorize Sync.

## Production Site Discovery and Registration

Confirm source type/site and list unregistered candidates. Ambiguity requires
user selection by exact name, UUID or provenance.

```bash
$HYPERBDRCTL production-site list --type vmware -o json
$HYPERBDRCTL production-site vm-list \
  --connection-type vmware --connection-uuid <site_id> --registered 0 -o json
```

Other connection types require `production-site vm-list --help`, not guessed
flags. Match the exact VM UUID against the same site's `--registered 1`
results and current HyperBDR host inventory. Paginate before treating absence
as evidence. If both filters return the VM, or the registration state remains
unclear, do not use `host register` as a probe. Ask the operator to confirm a
dedicated, unregistered test VM in the console; a missing host-list match
alone does not resolve conflicting filter results.

After verifying the exact `source_vm_id` and its registration state,
preview/check and separately confirm:

```bash
$HYPERBDRCTL host register --vm-id <source_vm_id> -o json
$HYPERBDRCTL host list -o json
$HYPERBDRCTL host detail --id <host_id> -o json
$HYPERBDRCTL boot-config get --id <host_id> -o json
```

Save returned `host_id` for every later action. Confirm exact batch membership,
never feed fuzzy name matches into `--vm-ids`. An unconfigured boot-config
discovery error is normal, not registration failure. If already registered,
report state; never automatically deregister to "start over".
