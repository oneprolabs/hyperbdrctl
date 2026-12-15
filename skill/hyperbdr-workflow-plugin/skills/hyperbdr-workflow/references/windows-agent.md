# Python Windows Agent Operations

For a single Python entry covering both Windows and Linux, use
[`agent.py`](../scripts/agent.py) and [unified operations](agent.md). It reuses
this Windows implementation without changing the existing Windows-only entry.

Use [`windows-agent.py`](../scripts/windows-agent.py) on a Python 3.9+
controller. It connects directly through encrypted NTLM WinRM, with no Docker,
Ansible, CLI login, license lookup or platform configuration dependency.
WinRM must already accept the supplied administrator credentials. This helper
does not bootstrap an unavailable remote management channel.

Install controller dependencies in your Python environment:

```bash
python3 -m pip install 'pywinrm>=0.5' 'requests-ntlm>=1.3'
```

Use a maintained requests-ntlm/pyspnego stack rather than the old OpenSSL MD4
dependent stack. Do not fall back to Basic over unencrypted HTTP.
HTTP 5985 uses NTLM message encryption; `--https` selects HTTPS 5986.
`--insecure` only disables HTTPS certificate checks for this WinRM connection;
it does not change the Agent or any saved HyperBDR TLS policy.

## Commands

From the workflow skill's `scripts` directory:

```bash
python3 windows-agent.py status --csv /private/hosts.csv
python3 windows-agent.py install --csv /private/hosts.csv \
  --package /private/windows-agent.zip --installer install-cli.exe \
  --install-args /S --workers 4 --report /private/install-results.jsonl
python3 windows-agent.py start --csv /private/hosts.csv --service DiskSyncAgent
python3 windows-agent.py stop --csv /private/hosts.csv --service DiskSyncAgent
python3 windows-agent.py uninstall --csv /private/hosts.csv \
  --uninstaller 'C:\Program Files (x86)\DiskSync-Agent\uninst.exe' \
  --uninstall-args /S
```

Service names above are examples; use the actual vendor service names.
Without `--service`, discovery matches DiskSync, egisplus and hyper-exporter
service identities only, never every service containing the word "agent".
Repeat `--service` to select multiple exact services.

For one host, replace `--csv` with `--host host.example.test --username admin`.
The script reads `WINRM_PASSWORD` (or `--password-env NAME`) or prompts privately.
Passwords are never command-line arguments. CSV columns accept
`IP,username,password` and optional `os,port`. The existing Chinese column names
for OS, username and password are accepted. UTF-8 and GB18030 are detected;
`--encoding` overrides detection. Password whitespace is preserved.
Linux rows are skipped; malformed or duplicate Windows rows fail locally before
any connection. POSIX credential/command files must be owner-only.
Use repeatable `--select-host host.example.test` to restrict an existing CSV
to explicitly selected Windows hosts; unknown selections fail before connecting.
There is no 1,000-host ceiling; `--workers` bounds active host operations.

Install accepts a local EXE, MSI, BAT, CMD or ZIP. ZIP requires `--installer`
relative to its root. Supply only vendor-supported silent arguments:
`--install-args=/quiet`, for example, is not valid for every vendor EXE.
A private generated batch file can be supplied via `--command-file` instead.
For reviewed HyperBDR packages containing `Install.exe`, `install-cli.exe` and
`install.bat`, prefer the vendor `install-cli.exe /S` entry. Direct execution of
`install.bat /S` has returned zero without creating services on a Windows
Server 2016 host. Do not count that outcome as success or repeatedly replay it.
Verify the product family as well as the OS label: legacy Windows-Agent/CDP
bundles are not interchangeable with DiskSync-Agent. Silent arguments must
match the actual installer, not another package's example.
Use an installer for the explicitly requested target environment; do not derive
it from the controller's system CLI configuration. Package bytes are checked
after upload using SHA256; source/provenance review remains the caller's job.

## Results

Each host emits one sanitized JSON line; `--report` also appends and flushes
that result to a new private JSONL file. An existing report is never overwritten.
The script does not persist login credentials or echo remote stdout/stderr.
It keeps a single WinRM shell per host and closes it at completion.

- `ok`: requested host-side operation verified; installation requires discovered
  services to be running, not merely a zero installer exit code.
- `exists`: Agent services already exist; installation is skipped without restart.
- `absent`: neither the requested uninstaller nor Agent services exist.
- `unverified`: the optional expected endpoint was not evidenced.
- `failed`: validation/read or a definite reported operation failure.
- `pending`: a modifying call lost its result, timed out, or still has services
  after uninstall. Inspect status and original logs; do not automatically retry.

Use `--endpoint https://bdr.example.test:10443 --config-path 'C:\path\agent.conf'`
to verify an exact endpoint from the remote config or service command line.
Do not invent a universal Agent config path. These flags do not rewrite config.
An install never uninstalls/replaces an existing Agent automatically: invoke
uninstall only for the separately authorized host set, then install.

Successful install starts the identified services and sets automatic startup.
For an existing Agent, `start --automatic` explicitly enables automatic startup;
plain `start` preserves its startup mode. Exit code 3010 is reported as
`reboot_required` but the helper never reboots. Remote private staging and
installer logs are retained for diagnostics, including failed/uncertain runs;
do not delete them while needed to reconcile an operation.
Inspect and remove the returned staging directory after diagnostics are complete.

Platform registration is deliberately `not_checked`: a running Agent is not
proof of registration. When requested, separately query the isolated target
platform's current host list and match the exact host identity. An endpoint
check, license lookup or platform query is not a prerequisite for using this
standalone host-management script.
