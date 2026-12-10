# Source Sites and Hosts

For source-only lifecycle requests use the focused
[Agent lifecycle skill](../../hyperbdr-agent-lifecycle/SKILL.md).
Linux reenrollment after deregistration has a fixed dual-service helper and
[procedure](../../hyperbdr-agent-lifecycle/references/linux-reconnect.md);
it does not replace the install, uninstall or Windows paths below.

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
`agent install -o json` and select only matching guidance. Unsupported/unknown
OS/version/architecture or absent matching metadata stops installation.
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

1. Select `Windows_install_cmd` matching the exact OS version.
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

Use [`../scripts/install-linux-agent-ssh.sh`](../scripts/install-linux-agent-ssh.sh)
for systemd hosts. Prefer SSH key/agent. Explicit password fallback needs local
`sshpass` and `--password-env`; the remote account still needs `sudo -n`.
The script never prints/saves passwords and defaults to read-only preflight.

1. Confirm exact supplied host/IP, SSH user and HyperBDR target; do not guess.
2. Retrieve `agent install -o json` from that environment and choose matching
   distribution/architecture guidance. Keep signed URLs/full commands out of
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

Password fallback uses an existing private process environment variable:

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
  --connection-type vmware --registered 0 -o json
```

Other connection types require `production-site vm-list --help`, not guessed
flags. After precise `source_vm_id`, preview/check and separately confirm:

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
