#!/usr/bin/env python3
"""Direct WinRM Agent operations for one Windows host or a private CSV fleet."""

import argparse
import base64
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
import csv
from dataclasses import dataclass, field
import getpass
import gzip
import hashlib
import io
import ipaddress
import json
import os
from pathlib import Path, PureWindowsPath
import re
import stat
import sys
import zipfile


MARKER = "HYPERBDR_RESULT:"
ALIASES = {
    "ip": "host", "hostname": "host", "username": "username", "user": "username",
    "password": "password", "os": "os", "port": "port", "host": "host",
    "\u64cd\u4f5c\u7cfb\u7edf": "os", "\u7528\u6237\u540d": "username",
    "\u5bc6\u7801": "password", "\u7aef\u53e3": "port",
}


@dataclass
class Host:
    host: str
    username: str = field(repr=False)
    password: str = field(repr=False)
    port: int = 5985


def private_file(path):
    path = Path(path)
    if path.is_symlink() or not path.is_file():
        raise ValueError("Input must be a regular file, not a symlink")
    info = path.stat()
    if os.name == "posix" and (
        info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) & 0o077
    ):
        raise ValueError("Credential/command input must be owner-only (chmod 600)")
    return path


def valid_host(value):
    value = value.strip()
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        if re.fullmatch(r"(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?", value):
            if not re.fullmatch(r"[\d.]+", value):
                return value.lower()
    raise ValueError("Invalid host address")


def load_hosts(path, default_port=5985, encoding=None):
    data = private_file(path).read_bytes()
    if encoding:
        text = data.decode(encoding)
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("gb18030")
    reader = csv.reader(io.StringIO(text, newline=""))
    header = next(reader, [])
    names = [ALIASES.get(x.strip().lower(), x.strip().lower()) for x in header]
    if len(names) != len(set(names)) or not {"host", "username", "password"} <= set(names):
        raise ValueError("CSV needs unique IP/username/password columns")
    result, seen = [], set()
    for line, values in enumerate(reader, 2):
        if not any(values):
            continue
        if len(values) != len(names):
            raise ValueError("CSV column count mismatch at row %d" % line)
        row = dict(zip(names, values))
        os_type = row.get("os", "windows").strip().lower()
        if "linux" in os_type or os_type in {"ubuntu", "centos", "debian"}:
            continue
        if not (os_type.startswith("win") or os_type == "\u7a97\u53e3"):
            raise ValueError("Unknown OS at row %d; use Windows or Linux" % line)
        host = valid_host(row["host"])
        try:
            port = int(row.get("port", "").strip() or default_port)
        except ValueError:
            raise ValueError("Invalid port at row %d" % line) from None
        if not 1 <= port <= 65535 or not row["username"].strip() or not row["password"]:
            raise ValueError("Missing credentials or invalid port at row %d" % line)
        if host in seen:
            raise ValueError("Duplicate Windows host at row %d" % line)
        seen.add(host)
        result.append(Host(host, row["username"].strip(), row["password"], port))
    if not result:
        raise ValueError("CSV contains no Windows hosts")
    return result


def relative_installer(value):
    path = PureWindowsPath(value)
    if (not value or path.root or path.drive or ".." in path.parts
            or ":" in value or "\x00" in value):
        raise ValueError("Installer must be a relative path inside the ZIP")
    return path.as_posix()


def check_package(path, installer):
    path = Path(path)
    if not path.is_file() or path.is_symlink():
        raise ValueError("Package must be a regular local file")
    if path.suffix.lower() != ".zip":
        if path.suffix.lower() not in {".exe", ".bat", ".cmd", ".msi"}:
            raise ValueError("Supported packages: ZIP, EXE, MSI, BAT, CMD")
        return
    wanted = relative_installer(installer or "")
    with zipfile.ZipFile(path) as archive:
        total, members = 0, set()
        for entry in archive.infolist():
            name = relative_installer(entry.filename)
            if name.lower() in members or stat.S_ISLNK(entry.external_attr >> 16):
                raise ValueError("Unsafe or duplicate ZIP member")
            members.add(name.lower())
            total += entry.file_size
            if total > 1024 ** 3 or len(members) > 10000:
                raise ValueError("ZIP expansion exceeds resource limits")
        if wanted.lower() not in members:
            raise ValueError("Installer not found inside ZIP")
        if PureWindowsPath(wanted).suffix.lower() not in {".exe", ".bat", ".cmd", ".msi"}:
            raise ValueError("Unsupported installer type")


# Data is encoded separately, never interpolated as executable PowerShell syntax.
REMOTE = r"""
$ErrorActionPreference = 'Stop'
function Services {
    @(Get-WmiObject Win32_Service | Where-Object {
        if ($p.services.Count -gt 0) { $p.services -contains $_.Name }
        else { ($_.Name + ' ' + $_.DisplayName) -match '(?i)disksync|egisplus|hyper.?exporter' }
    })
}
function Snapshot {
    $services = @(Services)
    $origins = @()
    if ($p.config -and (Test-Path -LiteralPath $p.config -PathType Leaf)) {
        $raw = [IO.File]::ReadAllText($p.config)
        foreach ($m in [regex]::Matches($raw, 'https?://[^/\s"''<>]+')) {
            try {
                $u = [uri]$m.Value
                $origins += ('{0}://{1}' -f $u.Scheme, $u.Authority)
            } catch {}
        }
    }
    foreach ($svc in $services) {
        foreach ($m in [regex]::Matches($svc.PathName, 'https?://[^/\s"''<>]+')) {
            try {
                $u = [uri]$m.Value
                $origins += ('{0}://{1}' -f $u.Scheme, $u.Authority)
            } catch {}
        }
    }
    @{
        services = @($services | ForEach-Object {
            @{name=$_.Name; state=$_.State; start_mode=$_.StartMode}
        })
        origins = @($origins | Select-Object -Unique)
        hostname = $env:COMPUTERNAME
    }
}
function Result($state, $detail) {
    Write-Output ('HYPERBDR_RESULT:' + (@{state=$state; detail=$detail} |
        ConvertTo-Json -Depth 6 -Compress))
}
try {
    switch ($p.step) {
        'status' { Result 'ok' (Snapshot) }
        'start' {
            $s = @(Services)
            if ($s.Count -eq 0) { throw 'No Agent service found' }
            foreach ($v in $s) {
                if ($p.automatic) {
                    Set-Service -Name ([System.Management.Automation.WildcardPattern]::Escape($v.Name)) -StartupType Automatic
                }
                Start-Service -Name ([System.Management.Automation.WildcardPattern]::Escape($v.Name))
                (Get-Service -Name $v.Name).WaitForStatus('Running', [TimeSpan]::FromSeconds(60))
            }
            Result 'ok' (Snapshot)
        }
        'stop' {
            $s = @(Services)
            if ($s.Count -eq 0) { throw 'No Agent service found' }
            foreach ($v in $s) {
                Stop-Service -Name ([System.Management.Automation.WildcardPattern]::Escape($v.Name))
                (Get-Service -Name $v.Name).WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60))
            }
            Result 'ok' (Snapshot)
        }
        'stage' {
            $root = Join-Path $env:ProgramData ('hyperbdr-winrm-' + [guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $root | Out-Null
            $acl = New-Object Security.AccessControl.DirectorySecurity
            $acl.SetAccessRuleProtection($true, $false)
            foreach ($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value,
                'S-1-5-18', 'S-1-5-32-544')) {
                $identity = New-Object Security.Principal.SecurityIdentifier($sid)
                $rule = New-Object Security.AccessControl.FileSystemAccessRule(
                    $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
                $acl.AddAccessRule($rule)
            }
            [IO.Directory]::SetAccessControl($root, $acl)
            Result 'ok' @{stage=$root}
        }
        'upload' {
            $bytes = [Convert]::FromBase64String($p.chunk)
            $f = [IO.File]::Open($p.path, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::Write)
            try {
                if ($f.Length -ne $p.offset) { throw 'Unexpected upload offset' }
                $f.Position = $p.offset
                $f.Write($bytes, 0, $bytes.Length)
            } finally { $f.Dispose() }
            Result 'ok' @{uploaded=$p.offset + $bytes.Length}
        }
        'install' {
            if (@(Services).Count -gt 0) { Result 'exists' (Snapshot); break }
            $encodedPath = $p.path + '.b64'
            if (Test-Path -LiteralPath $encodedPath) {
                [IO.File]::WriteAllBytes($p.path,
                    [Convert]::FromBase64String([IO.File]::ReadAllText($encodedPath)))
            }
            $sha = [Security.Cryptography.SHA256]::Create()
            $f = [IO.File]::OpenRead($p.path)
            try { $hash = [BitConverter]::ToString($sha.ComputeHash($f)).Replace('-', '').ToLower() }
            finally { $f.Dispose(); $sha.Dispose() }
            if ($hash -ne $p.sha256) { throw 'Upload digest mismatch' }
            $exe = $p.path
            if ([IO.Path]::GetExtension($p.path) -eq '.zip') {
                Add-Type -AssemblyName System.IO.Compression.FileSystem
                $dest = Join-Path $p.stage 'package'
                [IO.Compression.ZipFile]::ExtractToDirectory($p.path, $dest)
                $exe = Join-Path $dest $p.installer
            }
            $arguments = $p.arguments
            switch ([IO.Path]::GetExtension($exe).ToLower()) {
                {$_ -in '.bat', '.cmd'} {
                    $arguments = '/d /s /c ""' + $exe + '" ' + $arguments + '"'
                    $exe = $env:ComSpec
                }
                '.msi' {
                    $arguments = '/i "' + $exe + '" ' + $arguments
                    $exe = Join-Path $env:windir 'System32\msiexec.exe'
                }
            }
            $options = @{
                FilePath=$exe; WorkingDirectory=(Split-Path -Parent $p.path); PassThru=$true
                RedirectStandardOutput=(Join-Path $p.stage 'stdout.log')
                RedirectStandardError=(Join-Path $p.stage 'stderr.log')
            }
            if ($p.installer) { $options.WorkingDirectory = Split-Path -Parent (Join-Path $dest $p.installer) }
            if ($arguments) { $options.ArgumentList=$arguments }
            $proc = Start-Process @options
            $handle = $proc.Handle
            if (-not $proc.WaitForExit($p.timeout * 1000)) {
                Result 'pending' @{reason='installer_timeout'; pid=$proc.Id; stage=$p.stage}
                break
            }
            if ($proc.ExitCode -notin @(0, 3010)) {
                Result 'failed' @{reason='installer_exit'; exit_code=$proc.ExitCode; stage=$p.stage}
                break
            }
            $s = @(Services)
            foreach ($v in $s) {
                Set-Service -Name ([System.Management.Automation.WildcardPattern]::Escape($v.Name)) -StartupType Automatic
                Start-Service -Name ([System.Management.Automation.WildcardPattern]::Escape($v.Name))
                (Get-Service -Name $v.Name).WaitForStatus('Running', [TimeSpan]::FromSeconds(60))
            }
            $detail = Snapshot
            $detail.exit_code = $proc.ExitCode
            $detail.reboot_required = ($proc.ExitCode -eq 3010)
            $detail.stage = $p.stage
            if ($s.Count -eq 0) { Result 'failed' $detail } else { Result 'ok' $detail }
        }
        'uninstall' {
            if (-not (Test-Path -LiteralPath $p.uninstaller -PathType Leaf)) {
                if (@(Services).Count -eq 0) { Result 'absent' (Snapshot); break }
                throw 'Uninstaller not found'
            }
            $options = @{FilePath=$p.uninstaller; PassThru=$true}
            if ($p.arguments) { $options.ArgumentList=$p.arguments }
            $proc = Start-Process @options
            $handle = $proc.Handle
            if (-not $proc.WaitForExit($p.timeout * 1000)) {
                Result 'pending' @{reason='uninstaller_timeout'; pid=$proc.Id}; break
            }
            if ($proc.ExitCode -notin @(0, 3010)) {
                Result 'failed' @{reason='uninstaller_exit'; exit_code=$proc.ExitCode}; break
            }
            $deadline = [DateTime]::UtcNow.AddSeconds(60)
            while (@(Services).Count -gt 0 -and [DateTime]::UtcNow -lt $deadline) {
                Start-Sleep -Seconds 2
            }
            $detail = Snapshot
            $detail.reboot_required = ($proc.ExitCode -eq 3010)
            if (@(Services).Count -eq 0) { Result 'ok' $detail }
            else { Result 'pending' $detail }
        }
    }
} catch {
    Result 'failed' @{reason='remote_operation_failed'; error_type=$_.Exception.GetType().Name}
}
"""


class RemoteError(Exception):
    def __init__(self, detail):
        self.detail = detail


class MissingRuntimeError(Exception):
    pass


class WinRM:
    def __init__(self, host, args):
        try:
            import winrm
        except ImportError:
            raise MissingRuntimeError() from None
        address = "[" + host.host + "]" if ":" in host.host else host.host
        self.protocol = winrm.Protocol(
            endpoint="%s://%s:%d/wsman" % ("https" if args.https else "http", address, host.port),
            username=host.username, password=host.password, transport="ntlm",
            message_encryption="always",
            server_cert_validation="ignore" if args.insecure else "validate",
            operation_timeout_sec=20, read_timeout_sec=90,
        )
        self.shell = None
        self.upload_offsets = {}

    def close(self):
        if self.shell:
            self.protocol.close_shell(self.shell)
            self.shell = None

    def call(self, step, **params):
        if step == "upload":
            path, chunk, offset = params["path"], params["chunk"], params["offset"]
            if (not re.fullmatch(r"[A-Za-z]:\\[A-Za-z0-9 _\\.-]+", path)
                    or not re.fullmatch(r"[A-Za-z0-9+/]*={0,2}", chunk)
                    or offset != self.upload_offsets.get(path, 0)):
                raise ValueError("Unsafe upload path, data or offset")
            if self.shell is None:
                self.shell = self.protocol.open_shell(codepage=65001)
            # cmd appends base64 without launching PowerShell for every chunk.
            command = self.protocol.run_command(
                self.shell, r"C:\Windows\System32\cmd.exe",
                ["/d", "/c", 'echo ' + chunk + '>>"' + path + '.b64"'],
                skip_cmd_shell=True,
            )
            try:
                _, _, code = self.protocol.get_command_output(self.shell, command)
            finally:
                self.protocol.cleanup_command(self.shell, command)
            if code != 0:
                raise ConnectionError("Upload failed")
            self.upload_offsets[path] = offset + len(base64.b64decode(chunk))
            return dict(state="ok", detail=dict(uploaded=self.upload_offsets[path]))
        payload = base64.b64encode(json.dumps(dict(params, step=step)).encode()).decode()
        script = (
            "$p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('%s'))"
            " | ConvertFrom-Json\n" % payload
        ) + REMOTE
        compressed = base64.b64encode(gzip.compress(script.encode("utf-8"))).decode()
        bootstrap = (
            "$b=[Convert]::FromBase64String('%s');"
            "$m=New-Object IO.MemoryStream(,$b);"
            "$g=New-Object IO.Compression.GZipStream($m,[IO.Compression.CompressionMode]::Decompress);"
            "$r=New-Object IO.StreamReader($g);"
            "try { Invoke-Expression ($r.ReadToEnd()) } finally {$r.Dispose();$g.Dispose();$m.Dispose()}"
        ) % compressed
        # Some WinRS servers still impose cmd's 8191-character limit despite
        # skip_cmd_shell. The ASCII bootstrap contains only fixed code/base64.
        command_args = ["-NoLogo", "-NoProfile", "-NonInteractive",
                        "-Command", '"' + bootstrap + '"']
        executable = r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"
        if len(executable) + sum(len(x) + 1 for x in command_args) > 8000:
            raise ValueError("WinRM command exceeds Windows command-line limit")
        if self.shell is None:
            self.shell = self.protocol.open_shell(codepage=65001)
        command = self.protocol.run_command(
            self.shell, executable, command_args, skip_cmd_shell=True)
        try:
            stdout, _, _ = self.protocol.get_command_output(self.shell, command)
        finally:
            self.protocol.cleanup_command(self.shell, command)
        for line in stdout.decode("utf-8-sig", errors="replace").splitlines():
            if line.startswith(MARKER):
                result = json.loads(line[len(MARKER):])
                if result["state"] == "failed":
                    raise RemoteError(result["detail"])
                return result
        raise ConnectionError("Remote response missing; inspect state before retry")


def operate(host, args, remote_factory=WinRM):
    mutation_sent = False
    stage = None
    remote = None
    common = dict(services=args.service, config=args.config_path,
                  automatic=getattr(args, "automatic", False))
    try:
        remote = remote_factory(host, args)
        if args.action in {"status", "start", "stop"}:
            mutation_sent = args.action != "status"
            result = remote.call(args.action, **common)
        elif args.action == "uninstall":
            mutation_sent = True
            result = remote.call("uninstall", **common, uninstaller=args.uninstaller,
                                 arguments=args.uninstall_args, timeout=args.timeout)
        else:
            before = remote.call("status", **common)
            if before["detail"]["services"]:
                result = dict(before, state="exists")
            else:
                stage = remote.call("stage")["detail"]["stage"]
                package = Path(args.package or args.command_file)
                name = "install.bat" if args.command_file else "agent" + package.suffix.lower()
                target = str(PureWindowsPath(stage) / name)
                digest = hashlib.sha256()
                with package.open("rb") as stream:
                    offset = 0
                    while True:
                        chunk = stream.read(3072)
                        if not chunk:
                            break
                        digest.update(chunk)
                        remote.call("upload", path=target, offset=offset,
                                    chunk=base64.b64encode(chunk).decode())
                        offset += len(chunk)
                mutation_sent = True
                result = remote.call(
                    "install", **common, stage=stage, path=target, sha256=digest.hexdigest(),
                    installer=args.installer, arguments=args.install_args, timeout=args.timeout,
                )
        detail = result.get("detail", {})
        if args.endpoint:
            from urllib.parse import urlsplit
            expected = urlsplit(args.endpoint)
            origins = detail.get("origins", [])
            matches = any(
                (urlsplit(x).scheme, urlsplit(x).hostname, urlsplit(x).port)
                == (expected.scheme, expected.hostname, expected.port) for x in origins
            )
            detail["endpoint_verified"] = matches
            if not matches and args.action in {"install", "status", "start"}:
                result["state"] = "unverified"
        if args.action == "install":
            detail["platform_registration"] = "not_checked"
        return dict(host=host.host, action=args.action, **result)
    except Exception as exc:
        # Never emit exception text: HTTP/authentication errors can contain credentials.
        if isinstance(exc, RemoteError):
            detail = dict(exc.detail, stage=stage)
            uncertain = mutation_sent and detail.get("reason") == "remote_operation_failed"
            return dict(host=host.host, action=args.action,
                        state="pending" if uncertain else "failed", detail=detail)
        if isinstance(exc, MissingRuntimeError) or "md4" in str(exc).lower():
            return dict(host=host.host, action=args.action, state="failed",
                        detail=dict(reason="controller_ntlm_dependency",
                                    hint="Install pywinrm>=0.5 and requests-ntlm>=1.3"))
        return dict(host=host.host, action=args.action,
                    state="pending" if mutation_sent else "failed",
                    detail=dict(reason=type(exc).__name__, stage=stage))
    finally:
        if remote is not None:
            try:
                remote.close()
            except Exception:
                pass


def run_batch(hosts, args, emit, worker=operate):
    failed = False
    iterator = iter(hosts)
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        jobs = set()
        for _ in range(min(len(hosts), args.workers)):
            jobs.add(pool.submit(worker, next(iterator), args))
        while jobs:
            done, jobs = wait(jobs, return_when=FIRST_COMPLETED)
            for job in done:
                result = job.result()
                emit(result)
                failed |= result["state"] not in {"ok", "absent"}
                host = next(iterator, None)
                if host:
                    jobs.add(pool.submit(worker, host, args))
    return int(failed)


def parser():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["status", "install", "uninstall", "start", "stop"])
    source = p.add_mutually_exclusive_group(required=True)
    source.add_argument("--host")
    source.add_argument("--csv", type=Path)
    p.add_argument("--select-host", action="append", default=[],
                   help="Operate only on this CSV host; repeatable")
    p.add_argument("--username")
    p.add_argument("--password-env", default="WINRM_PASSWORD")
    p.add_argument("--encoding", help="CSV encoding; default detects UTF-8/GB18030")
    p.add_argument("--https", action="store_true")
    p.add_argument("--insecure", action="store_true", help="Skip WinRM HTTPS certificate checks")
    p.add_argument("--port", type=int)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--timeout", type=int, default=1800)
    p.add_argument("--service", action="append", default=[], help="Exact Agent service name; repeatable")
    p.add_argument("--automatic", action="store_true",
                   help="Set services to automatic startup with start")
    p.add_argument("--config-path", default="", help="Remote config file for endpoint verification")
    p.add_argument("--endpoint", help="Expected Agent endpoint, independent of local CLI config")
    packages = p.add_mutually_exclusive_group()
    packages.add_argument("--package", type=Path)
    packages.add_argument("--command-file", type=Path, help="Private vendor-generated BAT")
    p.add_argument("--installer", default="", help="Installer path inside a ZIP")
    p.add_argument("--install-args", default="", help="Vendor-supported silent arguments")
    p.add_argument("--uninstaller", default=r"C:\Program Files (x86)\DiskSync-Agent\uninst.exe")
    p.add_argument("--uninstall-args", default="/S")
    p.add_argument("--report", type=Path, help="New private JSONL results file; never overwritten")
    return p


def main(argv=None):
    p = parser()
    args = p.parse_args(argv)
    try:
        if args.workers < 1 or args.timeout < 1 or args.timeout > 86400:
            raise ValueError("Workers must be positive; timeout must be 1..86400 seconds")
        if args.automatic and args.action not in {"start", "install"}:
            raise ValueError("--automatic requires start or install")
        port = args.port if args.port is not None else (5986 if args.https else 5985)
        if not 1 <= port <= 65535:
            raise ValueError("Invalid WinRM port")
        if args.endpoint:
            from urllib.parse import urlsplit
            url = urlsplit(args.endpoint)
            if url.scheme not in {"https", "http"} or not url.hostname or url.username or url.password:
                raise ValueError("Invalid expected endpoint")
            _ = url.port
        if args.action == "install":
            if not (args.package or args.command_file):
                raise ValueError("Install requires --package or --command-file")
            if args.package:
                check_package(args.package, args.installer)
            else:
                private_file(args.command_file)
        if args.csv:
            hosts = load_hosts(args.csv, port, args.encoding)
            if args.select_host:
                selected = {valid_host(x) for x in args.select_host}
                if not selected <= {h.host for h in hosts}:
                    raise ValueError("Selected host is not in the Windows CSV inventory")
                hosts = [h for h in hosts if h.host in selected]
        else:
            if args.select_host:
                raise ValueError("--select-host requires --csv")
            if not args.username:
                raise ValueError("Single-host mode requires --username")
            password = os.environ.get(args.password_env) or getpass.getpass("WinRM password: ")
            if not password:
                raise ValueError("Password is required")
            hosts = [Host(valid_host(args.host), args.username, password, port)]
        if args.report:
            fd = os.open(args.report, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            report = os.fdopen(fd, "w", encoding="utf-8")
        else:
            report = None
        try:
            def emit(result):
                text = json.dumps(result, ensure_ascii=True)
                if report:
                    report.write(text + "\n")
                    report.flush()
                    os.fsync(report.fileno())
                print(text, flush=True)
            return run_batch(hosts, args, emit)
        finally:
            if report:
                report.close()
    except (ValueError, OSError, UnicodeError, zipfile.BadZipFile) as exc:
        # Local validation messages contain field descriptions, never supplied credentials.
        print("Input error: " + (str(exc) if isinstance(exc, ValueError)
                                and not isinstance(exc, UnicodeError)
                                else type(exc).__name__), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
