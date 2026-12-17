# Unified Python Agent And Sync Proxy Operations

Use `scripts/agent.py` as the single entry for Linux and Windows, singly or in
one private CSV. Linux uses Paramiko SSH; Windows reuses `windows-agent.py`
and encrypted NTLM WinRM. Keep both Python files together. No Docker, Ansible,
license lookup or system HyperBDR connection configuration is required.

Install controller dependencies in an isolated Python 3.9+ environment:

```bash
python3 -m pip install paramiko 'pywinrm>=0.5' 'requests-ntlm>=1.3'
```

Only the dependency for the selected OS is imported. Existing WinRM must accept
the Windows credentials. Linux service operations currently require systemd;
root connects directly, other accounts need noninteractive `sudo -n`.
The helper does not provision an unavailable remote management channel.
Sync Proxy uses the same Python entry with `--component sync-proxy`; see
[Sync Proxy commands](#sync-proxy-commands). Its remote vendor installer may
install Docker; this is not a controller dependency or a source Agent requirement.

## Inventory

```csv
os,ip,username,password,identity_file,port
Linux,192.0.2.55,root,example-password,,22
Windows,192.0.2.84,Administrator,example-password,,5985
Linux,192.0.2.35,ops,,/private/ops_ed25519,22
```

Use real credentials only in an owner-only local file, never chat or shell
arguments. Existing Chinese OS/username/password headers and UTF-8/GB18030 are
supported. `os` is required: the helper never guesses a remote OS. A Linux row
requires exactly one password or local `identity_file`; Windows requires a
password. Empty credential cells are allowed when the other method is used.
Password whitespace is preserved. Authentication never falls back to keys,
ssh-agent or another method.

Port defaults are Linux 22 and Windows 5985 (`--https`: 5986). An optional
`transport` column must match the OS. Duplicate hosts and malformed rows fail
before connecting. Additional inventory metadata is not used to select target
environments or commands; pass the approved target explicitly.
`--select-host` can be repeated to restrict the operation to selected CSV hosts.
There is no arbitrary host-count cap; `--workers` bounds active operations.

For this explicitly requested test workflow, SSH accepts an unknown host key
without prompting or persisting it. This does not authenticate server identity
and permits interception; use `--verify-host-key` with known hosts when needed.
This policy is independent of user/password versus key authentication.
Windows keeps encrypted NTLM and its existing `--https` / `--insecure` options.

## Commands

From the workflow skill's scripts directory:

```bash
python3 agent.py status --csv /private/hosts.csv --workers 4
python3 agent.py start --csv /private/hosts.csv --automatic
python3 agent.py stop --csv /private/hosts.csv
python3 agent.py uninstall --csv /private/hosts.csv \
  --linux-uninstaller /var/lib/egisplus-agent/uninstall_agent.sh \
  --uninstaller 'C:\Program Files (x86)\DiskSync-Agent\uninst.exe'
python3 agent.py install --csv /private/hosts.csv \
  --linux-command-file /private/linux-install.sh \
  --package /private/windows-agent.zip --installer install-cli.exe \
  --install-args /S --endpoint https://192.0.2.5:10443 \
  --workers 4 --report /private/install-results.jsonl
```

Linux install runs the private target-generated shell command over SSH stdin;
it does not require a distribution-specific guidance entry. No command or
password is put in process arguments. Windows uses the reviewed package or
private `--command-file` BAT. For mixed inventories provide both payloads;
all selected-host payload inputs are checked locally before dispatch.
Use separate selected cohorts when architectures or package versions differ.
Do not use a command/package generated for a different target environment.
If the standard installer reports a missing prebuilt current-kernel driver
and offers DKMS, inspect the definite original outcome first. The target's
`agent.linux.install_link_dkms` is the official alternate entry when available;
pass that private command via `--linux-command-file`. Verify build tools and
matching current-kernel headers, and do not substitute a kernel upgrade,
reboot or replay of already successful hosts.
If a package manager returns zero but the expected module is absent, inspect
its original output and installed-package postconditions. An OS licensing plugin
may stop installation without a nonzero exit; this is distinct from HyperBDR
license inventory and does not justify silently disabling the OS plugin.

Use `--linux-service` repeatedly for exact systemd units and `--service`
repeatedly for exact Windows services. Linux default discovery includes both
egisplus and hyper-exporter services, never unrelated generic agent services.
`--linux-config-path` and Windows `--config-path` provide optional endpoint
evidence. They do not rewrite config.

Single-host mode requires `--host`, `--os` and `--username`; use
`AGENT_PASSWORD` (or `--password-env NAME`) or a private prompt. Linux keys use
`--identity-file` instead of a password. `--port` applies only in single-host
mode; in CSV mode use the per-row column.

## Sync Proxy Commands

Use the same SSH, private input, CSV, concurrency, report and batch-state
mechanisms, selecting Linux hosts explicitly. The component defaults to
`agent`, preserving existing callers. A mixed CSV with a selected Windows
host is rejected before any connection when operating Sync Proxy.

```bash
python3 agent.py status --component sync-proxy --csv /private/proxies.csv
python3 agent.py install --component sync-proxy --csv /private/proxies.csv \
  --linux-command-file /private/proxy-install.sh \
  --batch-state /private/proxy-install-task.json --workers 2
python3 agent.py stop --component sync-proxy --csv /private/proxies.csv
python3 agent.py start --component sync-proxy --csv /private/proxies.csv --automatic
python3 agent.py uninstall --component sync-proxy --csv /private/proxies.csv \
  --linux-uninstall-command-file /private/proxy-uninstall.sh
```

Obtain and review the selected environment's actual Linux Sync Proxy command
as described in [VMware onboarding](vmware-agentless.md). Do not substitute the
Agent installer, execute an OVA URL as a shell command or separately install
Docker if the vendor installer handles it. The command runs once over SSH,
with private output at the returned remote staging path.

Default container identity is exactly `hamal`, matching the existing installer.
When the reviewed installation uses different/additional containers, supply
their exact names through repeatable `--proxy-container`. Container start/stop
touches only those names, not Docker itself, unrelated containers or source Agent
services. `--automatic` with start/install selects `unless-stopped` for the
newly installed/started selected containers. An existing container is reported
as `exists`; install does not replace or restart it.

Uninstall requires a separate private file containing the reviewed official
Sync Proxy uninstall command, including any supported noninteractive flags.
There is no guessed uninstall URL or automatic fallback to the source Agent
uninstaller, `docker rm`, image/volume deletion or Docker removal. Disclose the
actual vendor uninstaller's scope, including monitoring/shared dependencies,
before authorizing it. Do not automatically uninstall to fix an install timeout.
Container absence after vendor exit proves only the selected containers are
gone, not removal of every dependency or platform deregistration.

Container inventory is local evidence, not platform registration. Optional
`--linux-config-path` supplies origin evidence without printing full config or
Docker environment variables. When a managed context supplies an expected
endpoint but no origin is available, `unverified` is intentional; use exact
node readback from that original platform for registration acceptance.
New batch files bind the component and exact container names in addition to the
original environment and operation. Do not move a pending legacy JS installation
to a new Python batch to repeat it.

## Product Context And Durable Batches

Managed operations resolve the verified active product context automatically,
or use `--context-file <returned-contextFile>` to pin it explicitly.
The expected endpoint is taken from that context; a conflicting `--endpoint`
fails before any remote connection. Results include sanitized context metadata.
This requires the plugin's Node runtime, not another system CLI or license call.
Standalone operations without a selected context retain the existing behavior.

For a resumable approved batch add:

```bash
python3 agent.py install --csv /private/hosts.csv \
  --linux-command-file /private/linux-install.sh \
  --package /private/windows-agent.zip --installer install-cli.exe \
  --install-args /S --batch-state /private/install-task.json
```

The task stores the original context, selected hosts, action and payload file
identity, never login credentials or installation text. Keep reviewed payload
files and operation flags unchanged. File identity uses path/size/modification
time, not a signature or proof of payload provenance.
Vendor arguments are compared against a separate private
`<batch-state>.inputs.json` snapshot, not copied into result receipts.
Every host is durably marked pending before submission. Reusing the task file
continues only hosts never submitted; it reports prior results without replaying
successful, failed or uncertain attempts. A crash may leave pending hosts:
reconcile their original state separately before authorizing another attempt.
Task locking refuses concurrent controllers; do not remove a lock until the
original controller is confirmed stopped.
Switching the active product/environment never changes this task's original
context. Changed explicit context, endpoint, host selection or recorded inputs
is refused. Use a new separately reviewed task for a different scope.
A per-run `--report` remains a new file; choose another report path on resume.

## Per-Host Results

Each host emits sanitized JSON and optionally flushes it to a new mode-0600
JSONL report, never overwriting existing evidence. Windows result semantics
remain documented in [Windows operations](windows-agent.md). Linux has the
same `ok`, `exists`, `absent`, `unverified`, `failed` and `pending` states.

An existing Agent is not uninstalled, restarted or overwritten by install.
Run uninstall and install as separate explicitly authorized operations.
Linux uses the exact vendor shell uninstaller, not package deletion; disclose
its data/log/package effects before executing. It must run noninteractively.
When the reviewed vendor uninstaller requires a confirmation argument, pass its
exact spelling through `--linux-uninstall-args`; it is parsed as shell words,
not executed as shell syntax. Some versions use a non-ASCII dash in that flag,
so do not substitute a guessed ASCII option. Without a supported confirmation
argument, a `/dev/tty` prompt can leave services stopped but software present.
Inspect that original result before resuming; zero exit alone is not removal.
Successful install starts/enables discovered services; start enables services
only with `--automatic`. Stop preserves startup configuration.

Installer stdout/stderr stays in a private remote staging directory returned
in the result. Linux SSH loss or timeout after submission is `pending`, never
an automatic retry. Closing the channel does not prove the remote process
stopped. Inspect original host state and retained logs before deciding what
to do next; remove owned staging only after reconciliation.

Host-side success is not platform registration. Install explicitly reports
`platform_registration: not_checked`; separately match exact host identity
against the requested isolated environment when registration is requested.
No automatic deregistration, reboot, Sync, disk changes, background resume
scheduler, adaptive waves or distributed fleet queue is implemented.
