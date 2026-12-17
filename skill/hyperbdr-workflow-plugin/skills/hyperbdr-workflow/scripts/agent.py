#!/usr/bin/env python3
"""Private-CSV Agent and Sync Proxy lifecycle: Linux SSH and Windows WinRM."""

import base64
import csv
from dataclasses import dataclass, field
import getpass
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import urlsplit
import zipfile


spec = importlib.util.spec_from_file_location(
    "_hyperbdr_windows_agent", Path(__file__).with_name("windows-agent.py"))
windows = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = windows
previous_bytecode_policy = sys.dont_write_bytecode
try:
    sys.dont_write_bytecode = True
    spec.loader.exec_module(windows)
finally:
    sys.dont_write_bytecode = previous_bytecode_policy


@dataclass
class Host:
    host: str
    username: str = field(repr=False)
    password: str = field(repr=False)
    port: int = 22
    os: str = "linux"
    identity_file: str = field(default="", repr=False)


def os_name(value):
    value = value.strip().lower()
    if value.startswith("win"):
        return "windows"
    if ("linux" in value or value in
            {"ubuntu", "centos", "debian", "rhel", "rocky", "almalinux"}):
        return "linux"
    raise ValueError("OS must be Windows or Linux")


def validate_credentials(host):
    if not host.username or not 1 <= host.port <= 65535:
        raise ValueError("Missing username or invalid port")
    if host.os == "windows":
        if not host.password or host.identity_file:
            raise ValueError("Windows requires password authentication")
    elif bool(host.password) == bool(host.identity_file):
        raise ValueError("Linux requires exactly one password or identity_file")
    if host.identity_file:
        windows.private_file(host.identity_file)


def load_hosts(path, encoding=None, https=False):
    data = windows.private_file(path).read_bytes()
    try:
        text = data.decode(encoding or "utf-8-sig")
    except UnicodeDecodeError:
        if encoding:
            raise
        text = data.decode("gb18030")
    reader = csv.reader(io.StringIO(text, newline=""))
    aliases = dict(windows.ALIASES, user="username")
    names = [aliases.get(x.strip().lower(), x.strip().lower())
             for x in next(reader, [])]
    if len(names) != len(set(names)) or not {"host", "username", "os"} <= set(names):
        raise ValueError("CSV needs unique host/username/os columns")
    hosts, seen = [], set()
    for line, values in enumerate(reader, 2):
        if not any(values):
            continue
        if len(values) != len(names):
            raise ValueError("CSV column count mismatch at row %d" % line)
        row = dict(zip(names, values))
        system = os_name(row["os"])
        transport = row.get("transport", "").strip().lower()
        if transport and transport != ("ssh" if system == "linux" else "winrm"):
            raise ValueError("OS/transport mismatch at row %d" % line)
        default_port = 22 if system == "linux" else (5986 if https else 5985)
        try:
            port = int(row.get("port", "").strip() or default_port)
        except ValueError:
            raise ValueError("Invalid port at row %d" % line) from None
        host = Host(windows.valid_host(row["host"]), row["username"].strip(),
                    row.get("password", ""), port, system,
                    row.get("identity_file", "").strip())
        validate_credentials(host)
        if host.host in seen:
            raise ValueError("Duplicate host at row %d" % line)
        seen.add(host.host)
        hosts.append(host)
    if not hosts:
        raise ValueError("CSV contains no hosts")
    return hosts


# Only fixed protocol fields leave the host; installer output stays in private logs.
LINUX = r"""
# Bash 4.2 treats initialized empty arrays as unset under nounset.
set -Eeo pipefail
action=$1
automatic=$2
config=$3
uninstaller=$4
shift 4
uninstall_arg_count=$1
shift
uninstall_arguments=("${@:1:$uninstall_arg_count}")
shift "$uninstall_arg_count"
requested=("$@")
command -v systemctl >/dev/null || { echo 'ERROR|systemd_required'; exit 1; }
discover() {
  units=()
  listing=$(systemctl list-unit-files --type=service --no-legend --no-pager) || {
    echo 'ERROR|service_discovery_failed'; exit 1
  }
  while read -r unit rest; do
    [[ $unit =~ ^[A-Za-z0-9_.@-]+\.service$ ]] || continue
    if ((${#requested[@]})); then
      for want in "${requested[@]}"; do
        [[ $unit != "$want" ]] || units+=("$unit")
      done
    else
      lower_unit=$(printf '%s' "$unit" | tr '[:upper:]' '[:lower:]')
      if [[ $lower_unit =~ egisplus.?agent|hyper.?exporter.?agent|disksync|disk.?sync|dsyncagent ]]; then
        units+=("$unit")
      fi
    fi
  done <<< "$listing"
}
snapshot() {
  discover
  for unit in "${units[@]}"; do
    state=$(systemctl is-active "$unit" 2>/dev/null || true)
    mode=$(systemctl is-enabled "$unit" 2>/dev/null || true)
    printf 'SERVICE|%s|%s|%s\n' "$unit" "$state" "$mode"
  done
  {
    for unit in "${units[@]}"; do
      systemctl show "$unit" --property=ExecStart --value 2>/dev/null || true
    done
    for file in "$config" /usr/local/hyper_exporter/.setup_done; do
      [[ ! -f $file ]] || cat -- "$file"
    done
  } | { grep -Eo 'https?://[][A-Za-z0-9.:-]+' || true; } |
    sort -u | while read -r origin; do printf 'ORIGIN|%s\n' "$origin"; done
}
discover
case "$action" in
  status) ;;
  start|stop)
    ((${#units[@]})) || { echo 'ERROR|no_agent_services'; exit 1; }
    for unit in "${units[@]}"; do
      if [[ $action == start && $automatic == 1 ]]; then systemctl enable "$unit" >/dev/null 2>&1; fi
      systemctl "$action" "$unit" >/dev/null 2>&1
    done
    ;;
  install)
    if ((${#units[@]})); then echo 'STATE|exists'; snapshot; exit 0; fi
    stage=$(mktemp -d /var/tmp/hyperbdr-agent-XXXXXXXX)
    chmod 700 "$stage"
    printf 'STAGE|%s\n' "$stage"
    printf '%s' '__INSTALL_PAYLOAD__' | base64 -d > "$stage/install.sh"
    chmod 600 "$stage/install.sh"
    set +e
    (cd "$stage" && bash ./install.sh) >"$stage/install.log" 2>&1
    code=$?
    set -e
    if ((code)); then printf 'ERROR|installer_exit|%s\n' "$code"; exit 1; fi
    discover
    ((${#units[@]})) || { echo 'ERROR|no_agent_services'; exit 1; }
    for unit in "${units[@]}"; do
      systemctl enable "$unit" >/dev/null 2>&1
      systemctl start "$unit" >/dev/null 2>&1
    done
    ;;
  uninstall)
    if [[ ! -f $uninstaller ]]; then
      if ((${#units[@]} == 0)); then echo 'STATE|absent'; exit 0; fi
      echo 'ERROR|uninstaller_missing'; exit 1
    fi
    stage=$(mktemp -d /var/tmp/hyperbdr-agent-XXXXXXXX)
    chmod 700 "$stage"
    printf 'STAGE|%s\n' "$stage"
    set +e
    (cd "$(dirname -- "$uninstaller")" && bash -- "$uninstaller" "${uninstall_arguments[@]}") >"$stage/uninstall.log" 2>&1
    code=$?
    set -e
    if ((code)); then printf 'ERROR|uninstaller_exit|%s\n' "$code"; exit 1; fi
    ;;
esac
echo 'STATE|ok'
snapshot
"""

# Sync Proxy is container-based; never discover or remove source Agent units.
PROXY = r"""
set -Eeo pipefail
action=$1
automatic=$2
config=$3
shift 3
requested=("$@")
inventory() {
  names=()
  states=()
  modes=()
  command -v docker >/dev/null || return 0
  local listing name row state mode
  listing=$(docker ps -a --format '{{.Names}}') || {
    echo 'ERROR|docker_inventory_failed'; exit 1
  }
  for name in "${requested[@]}"; do
    if ! grep -Fxq -- "$name" <<< "$listing"; then continue; fi
    row=$(docker inspect --format '{{.State.Status}}|{{.HostConfig.RestartPolicy.Name}}' "$name") || {
      echo 'ERROR|docker_inventory_failed'; exit 1
    }
    IFS='|' read -r state mode <<< "$row"
    names+=("$name")
    states+=("$state")
    modes+=("$mode")
  done
}
snapshot() {
  inventory
  local i
  for ((i=0; i<${#names[@]}; i++)); do
    printf 'CONTAINER|%s|%s|%s\n' "${names[i]}" "${states[i]}" "${modes[i]}"
  done
  if [[ -n $config && -f $config ]]; then
    { grep -Eo 'https?://[][A-Za-z0-9.:-]+' -- "$config" || true; } |
      sort -u | while read -r origin; do printf 'ORIGIN|%s\n' "$origin"; done
  fi
}
case "$action" in
  status)
    inventory
    if ((${#names[@]} == 0)); then echo 'STATE|absent'; exit 0; fi
    ;;
  start|stop)
    inventory
    if ((${#names[@]} != ${#requested[@]})); then
      echo 'ERROR|proxy_container_missing'; exit 1
    fi
    for name in "${names[@]}"; do
      if [[ $action == start && $automatic == 1 ]]; then
        docker update --restart unless-stopped "$name" >/dev/null 2>&1
      fi
      docker "$action" "$name" >/dev/null 2>&1
    done
    ;;
  install|uninstall)
    if [[ $action == install ]]; then
      inventory
      if ((${#names[@]})); then echo 'STATE|exists'; snapshot; exit 0; fi
    fi
    stage=$(mktemp -d /var/tmp/hyperbdr-sync-proxy-XXXXXXXX)
    chmod 700 "$stage"
    printf 'STAGE|%s\n' "$stage"
    printf '%s' '__INSTALL_PAYLOAD__' | base64 -d > "$stage/command.sh"
    chmod 600 "$stage/command.sh"
    set +e
    (cd "$stage" && bash ./command.sh) >"$stage/$action.log" 2>&1
    code=$?
    set -e
    if ((code)); then printf 'ERROR|%s_exit|%s\n' "$action" "$code"; exit 1; fi
    if [[ $action == install && $automatic == 1 ]]; then
      inventory
      for name in "${names[@]}"; do
        docker update --restart unless-stopped "$name" >/dev/null 2>&1
      done
    fi
    ;;
esac
echo 'STATE|ok'
snapshot
"""


class RemoteTimeout(TimeoutError):
    def __init__(self, output):
        super().__init__()
        self.output = output


class SSH:
    def __init__(self, host, args):
        try:
            import paramiko
        except ImportError:
            raise windows.MissingRuntimeError() from None
        self.client = paramiko.SSHClient()
        try:
            if args.verify_host_key:
                self.client.load_system_host_keys()
                self.client.set_missing_host_key_policy(paramiko.RejectPolicy())
            else:
                # User-selected test workflow: no fingerprint collection gate.
                self.client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
            credentials = (dict(key_filename=host.identity_file) if host.identity_file
                           else dict(password=host.password))
            self.client.connect(host.host, port=host.port, username=host.username,
                                timeout=15, auth_timeout=15, banner_timeout=15,
                                allow_agent=False, look_for_keys=False, **credentials)
        except Exception:
            self.client.close()
            raise
        self.root = host.username == "root"

    def close(self):
        self.client.close()

    def execute(self, script, arguments, timeout):
        command = ("" if self.root else "sudo -n ") + "bash -s -- " + shlex.join(arguments)
        stdin, stdout, stderr = self.client.exec_command(command, timeout=timeout)
        channel = stdout.channel
        output = bytearray()
        deadline = time.monotonic() + timeout
        try:
            stdin.write(script)
            stdin.flush()
            channel.shutdown_write()
            # Drain both streams to avoid blocking SSH's shared channel window.
            while True:
                if time.monotonic() >= deadline:
                    raise RemoteTimeout(output.decode("utf-8", errors="replace"))
                while channel.recv_ready():
                    output.extend(channel.recv(32768))
                    if len(output) > 1024 * 1024:
                        raise ValueError("Remote response exceeds limit")
                while channel.recv_stderr_ready():
                    channel.recv_stderr(32768)
                if channel.exit_status_ready() and not channel.recv_ready() and not channel.recv_stderr_ready():
                    break
                time.sleep(0.02)
            return channel.recv_exit_status(), output.decode("utf-8", errors="replace")
        finally:
            channel.close()


def operate_linux(host, args, remote_factory=SSH):
    remote = None
    sent = False
    proxy = getattr(args, "component", "agent") == "sync-proxy"
    try:
        remote = remote_factory(host, args)
        script = PROXY if proxy else LINUX
        if args.action == "install" or (proxy and args.action == "uninstall"):
            uninstall = proxy and args.action == "uninstall"
            content = getattr(args, "linux_uninstall_command" if uninstall else "linux_command", None)
            if content is None:
                file = args.linux_uninstall_command_file if uninstall else args.linux_command_file
                content = file.read_bytes()
            payload = base64.b64encode(content).decode("ascii")
            script = script.replace("__INSTALL_PAYLOAD__", payload)
        uninstall_arguments = shlex.split(getattr(args, "linux_uninstall_args", ""))
        arguments = [args.action, str(int(args.automatic)), args.linux_config_path,
                     args.linux_uninstaller, str(len(uninstall_arguments)),
                     *uninstall_arguments, *args.linux_service]
        if proxy:
            arguments = [args.action, str(int(args.automatic)), args.linux_config_path,
                         *(args.proxy_container or ["hamal"])]
        sent = args.action != "status"
        code, output = remote.execute(script, arguments, args.timeout)
        detail = dict(services=[], origins=[])
        if proxy:
            detail["containers"] = []
        state = None
        for line in output.splitlines():
            parts = line.split("|")
            if parts[0] == "STATE" and len(parts) == 2 and parts[1] in {"ok", "exists", "absent"}:
                state = parts[1]
            elif parts[0] == "SERVICE" and len(parts) == 4:
                if (re.fullmatch(r"[A-Za-z0-9_.@-]+\.service", parts[1])
                        and parts[2] in {"active", "inactive", "failed", "activating",
                                         "deactivating", "reloading", "unknown"}
                        and parts[3] in {"enabled", "disabled", "static", "masked",
                                         "indirect", "generated", "transient",
                                         "enabled-runtime", "masked-runtime", "alias", "linked",
                                         "linked-runtime", "bad", "not-found"}):
                    detail["services"].append(dict(name=parts[1], state=parts[2], start_mode=parts[3]))
            elif parts[0] == "ORIGIN" and len(parts) == 2:
                try:
                    origin = urlsplit(parts[1])
                    _ = origin.port
                    if origin.scheme in {"http", "https"} and origin.hostname and not origin.username:
                        detail["origins"].append(parts[1])
                except ValueError:
                    pass
            elif parts[0] == "STAGE" and len(parts) == 2:
                if re.fullmatch(r"/var/tmp/hyperbdr-(?:agent|sync-proxy)-[A-Za-z0-9]+", parts[1]):
                    detail["stage"] = parts[1]
            elif proxy and parts[0] == "CONTAINER" and len(parts) == 4:
                if (parts[1] in (args.proxy_container or ["hamal"])
                        and parts[2] in {"created", "restarting", "running", "removing",
                                         "paused", "exited", "dead"}
                        and parts[3] in {"no", "always", "on-failure", "unless-stopped"}):
                    detail["containers"].append(
                        dict(name=parts[1], state=parts[2], restart_policy=parts[3]))
            elif parts[0] == "ERROR" and len(parts) >= 2:
                if parts[1] in {"systemd_required", "no_agent_services", "installer_exit",
                                "uninstaller_exit", "uninstaller_missing", "service_discovery_failed",
                                "docker_inventory_failed", "proxy_container_missing",
                                "install_exit", "uninstall_exit"}:
                    detail["reason"] = parts[1]
                    if len(parts) == 3 and parts[2].isdigit():
                        detail["exit_code"] = int(parts[2])
        if code != 0 or state is None:
            state = "failed" if "reason" in detail or not sent else "pending"
            detail.setdefault("reason", "ssh_command_failed")
        services = detail["services"]
        if not proxy and state == "ok" and args.action in {"start", "install"}:
            if not services or any(x["state"] != "active" for x in services):
                state = "unverified"
        if state == "ok" and args.action == "stop" and any(
                x["state"] not in {"inactive", "failed"} for x in services):
            state = "unverified"
        if state == "ok" and args.action == "uninstall" and services:
            state = "pending"
        if proxy:
            containers = detail["containers"]
            if state == "ok" and args.action in {"install", "start"}:
                if ({x["name"] for x in containers} != set(args.proxy_container or ["hamal"])
                        or any(x["state"] != "running" for x in containers)):
                    state = "unverified"
            if state == "ok" and args.action == "stop" and any(
                    x["state"] not in {"exited", "created", "dead"} for x in containers):
                state = "unverified"
            if state == "ok" and args.action == "uninstall" and containers:
                state = "pending"
        if args.endpoint and args.action in {"status", "start", "install"}:
            expected = urlsplit(args.endpoint)
            def identity(url):
                return url.scheme, url.hostname, url.port or (443 if url.scheme == "https" else 80)
            detail["endpoint_verified"] = any(identity(urlsplit(x)) == identity(expected)
                                               for x in detail["origins"])
            if not detail["endpoint_verified"] and state in {"ok", "exists"}:
                state = "unverified"
        if args.action == "install":
            detail["platform_registration"] = "not_checked"
        return dict(host=host.host, os="linux", action=args.action, state=state, detail=detail,
                    **({"component": "sync-proxy"} if proxy else {}))
    except Exception as exc:
        reason = ("controller_ssh_dependency" if isinstance(exc, windows.MissingRuntimeError)
                  else type(exc).__name__)
        detail = dict(reason=reason)
        if isinstance(exc, RemoteTimeout):
            for line in exc.output.splitlines():
                if re.fullmatch(r"STAGE\|/var/tmp/hyperbdr-(?:agent|sync-proxy)-[A-Za-z0-9]+", line):
                    detail["stage"] = line.split("|", 1)[1]
        return dict(host=host.host, os="linux", action=args.action,
                    state="pending" if sent else "failed", detail=detail,
                    **({"component": "sync-proxy"} if proxy else {}))
    finally:
        if remote:
            try:
                remote.close()
            except Exception:
                pass


def operate(host, args):
    if host.os == "linux":
        return operate_linux(host, args)
    return dict(windows.operate(host, args), os="windows")


def parser():
    p = windows.parser()
    p.description = __doc__
    p.add_argument("--component", choices=["agent", "sync-proxy"], default="agent",
                   help="Source Agent (default) or Linux Sync Proxy")
    p.add_argument("--os", choices=["linux", "windows"], help="Required for --host; CSV has an os column")
    p.add_argument("--identity-file", help="Linux private key; no password/key fallback")
    p.add_argument("--verify-host-key", action="store_true",
                   help="Require a known SSH host key; default accepts test host keys without persisting")
    p.add_argument("--linux-command-file", type=Path, help="Private target-generated Linux install command")
    p.add_argument("--linux-uninstall-command-file", type=Path,
                   help="Private reviewed Sync Proxy vendor uninstall command")
    p.add_argument("--proxy-container", action="append", default=[],
                   help="Exact Sync Proxy container name; repeatable, default hamal")
    p.add_argument("--linux-uninstaller", default="/var/lib/egisplus-agent/uninstall_agent.sh")
    p.add_argument("--linux-uninstall-args", default="",
                   help="Vendor-supported uninstaller arguments; shell words, no shell expansion")
    p.add_argument("--linux-service", action="append", default=[], help="Exact systemd unit; repeatable")
    p.add_argument("--linux-config-path", default="", help="Remote Linux endpoint config")
    p.add_argument("--context-file", type=Path, help="Pin a verified plugin product context")
    p.add_argument("--batch-state", type=Path,
                   help="Private persistent batch file; resume only hosts never submitted")
    p.set_defaults(password_env="AGENT_PASSWORD")
    return p


CONTEXT_SCRIPT = (Path(__file__).resolve().parent / "../../../scripts/product-context.js").resolve()


def product_context(args, previous=None):
    env = dict(os.environ)
    explicit = str(args.context_file) if args.context_file else env.get("HYPERBDR_WORKFLOW_CONTEXT")
    if previous:
        if explicit and explicit != previous["contextFile"]:
            raise ValueError("Batch is bound to its original product context")
        env["HYPERBDR_WORKFLOW_CONTEXT"] = previous["contextFile"]
        # A resumed task uses its own original session, not a newer active session.
        env.pop("HYPERBDR_WORKFLOW_SESSION", None)
    elif explicit:
        env["HYPERBDR_WORKFLOW_CONTEXT"] = explicit
    home = Path(env.get("HYPERBDR_WORKFLOW_CONTEXT_ROOT") or
                env.get("HYPERBDR_WORKFLOW_CONFIG_HOME") or
                str(Path(env.get("XDG_CONFIG_HOME") or str(Path.home() / ".config")) / "hyperbdr-tool"))
    if not (explicit or previous or env.get("HYPERBDR_WORKFLOW_SESSION") or
            (home / "active-context.json").exists() or (home / "active-context.json").is_symlink()):
        return None
    result = subprocess.run(["node", str(CONTEXT_SCRIPT), "resolve"], env=env,
                            capture_output=True, timeout=30, text=True)
    if result.returncode:
        raise ValueError("Cannot verify original product context")
    try:
        context = json.loads(result.stdout)
        if not isinstance(context, dict) or context["product"] not in {"hyperbdr", "hypermotion"}:
            raise ValueError()
        if previous and context != previous:
            raise ValueError()
        if args.endpoint and args.endpoint.rstrip("/") != context["endpoint"]:
            raise ValueError()
    except (ValueError, KeyError):
        raise ValueError("Product context or expected endpoint does not match") from None
    args.endpoint = context["endpoint"]
    return context


class BatchTask:
    """Persist submission before dispatch; never automatically replay an attempt."""

    def __init__(self, args):
        self.file = args.batch_state
        self.lock = None
        self.fd = None
        self.state = None
        self.mutex = threading.Lock()
        if not self.file:
            self.context = product_context(args)
            return
        self.file = self.file.absolute()
        for parent in (self.file, *self.file.parents):
            if parent.is_symlink():
                raise ValueError("Batch state paths cannot contain symlinks")
        self.lock = self.file.with_name(self.file.name + ".lock")
        self.fd = os.open(self.lock, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            if self.file.exists():
                self.state = json.loads(windows.private_file(self.file).read_text(encoding="utf-8"))
                if (self.state.get("schema") != 1 or
                        not isinstance(self.state.get("context"), dict) or
                        not isinstance(self.state.get("scope"), dict) or
                        not isinstance(self.state.get("attempts"), dict) or
                        any(not isinstance(row, dict) or row.get("host") != host or
                            row.get("state") not in {"ok", "absent", "exists", "failed",
                                                     "pending", "unverified"}
                            for host, row in self.state["attempts"].items())):
                    raise ValueError("Invalid batch state")
            self.context = product_context(args, self.state["context"] if self.state else None)
            if not self.context:
                raise ValueError("Persistent batches require a verified product context")
        except Exception:
            self.close()
            raise

    def prepare(self, hosts, args):
        if not self.file:
            return
        files = {}
        for name in ("linux_command_file", "linux_uninstall_command_file", "command_file", "package"):
            file = getattr(args, name, None)
            if file:
                stat = file.stat()
                # Keep file identity, not command text or hashes of embedded secrets.
                files[name] = dict(path=str(file.absolute()), size=stat.st_size,
                                   modified=stat.st_mtime_ns)
        scope = dict(action=args.action,
                     hosts=[dict(host=h.host, os=h.os, port=h.port) for h in hosts],
                     files=files, automatic=args.automatic,
                     linux_service=args.linux_service, service=args.service,
                     linux_config_path=args.linux_config_path, config_path=args.config_path,
                     installer=args.installer, https=args.https, insecure=args.insecure)
        if args.component == "sync-proxy":
            scope.update(component=args.component, proxy_container=args.proxy_container or ["hamal"])
        operation_inputs = {name: getattr(args, name) for name in (
            "linux_uninstaller", "linux_uninstall_args", "uninstaller",
            "install_args", "uninstall_args")}
        private_inputs = self.file.with_name(self.file.name + ".inputs.json")
        if self.state:
            if self.state["context"] != self.context or self.state.get("scope") != scope:
                raise ValueError("Batch context, host scope or operation inputs changed")
            if json.loads(windows.private_file(private_inputs).read_text(encoding="utf-8")) != operation_inputs:
                raise ValueError("Batch operation arguments changed")
            allowed = {host.host for host in hosts}
            if not set(self.state["attempts"]) <= allowed:
                raise ValueError("Invalid batch host state")
        else:
            # Arbitrary vendor arguments may contain secrets; keep them out of
            # receipts and compare a separate owner-only input snapshot on resume.
            self.write_json(private_inputs, operation_inputs, exclusive=True)
            self.state = dict(schema=1, context=self.context, scope=scope, attempts={})
            self.save()

    def save(self):
        self.write_json(self.file, self.state)

    @staticmethod
    def write_json(file, value, exclusive=False):
        fd, temp = tempfile.mkstemp(prefix=".agent-task-", dir=file.parent)
        try:
            if os.name == "nt":
                permissions = CONTEXT_SCRIPT.with_name("windows-permissions.js")
                result = subprocess.run(["node", "-e",
                    "require(process.argv[1]).restrictWindows(process.argv[2])",
                    str(permissions), temp], capture_output=True, timeout=30)
                if result.returncode:
                    raise ValueError("Cannot protect private batch state")
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                fd = None
                json.dump(value, stream, ensure_ascii=True)
                stream.flush()
                os.fsync(stream.fileno())
            if exclusive:
                os.link(temp, file)
                os.unlink(temp)
            else:
                os.replace(temp, file)
        finally:
            if fd is not None:
                os.close(fd)
            if os.path.exists(temp):
                os.unlink(temp)

    def worker(self, host, args):
        if self.file:
            with self.mutex:
                self.state["attempts"][host.host] = dict(
                    host=host.host, os=host.os, action=args.action, state="pending",
                    detail=dict(reason="submission_reserved"))
                self.save()
        return operate(host, args)

    def record(self, result):
        if self.file:
            with self.mutex:
                self.state["attempts"][result["host"]] = result
                self.save()

    def close(self):
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None
            self.lock.unlink()


def main(argv=None):
    p = parser()
    args = p.parse_args(argv)
    task = None
    try:
        if args.workers < 1 or not 1 <= args.timeout <= 86400:
            raise ValueError("Workers must be positive; timeout must be 1..86400")
        if args.automatic and args.action not in {"start", "install"}:
            raise ValueError("--automatic requires start or install")
        if args.endpoint:
            url = urlsplit(args.endpoint)
            if (url.scheme not in {"https", "http"} or not url.hostname or
                    url.username or url.password or url.path not in {"", "/"} or
                    url.query or url.fragment):
                raise ValueError("Expected endpoint must be an HTTP(S) origin")
            _ = url.port
        if args.csv:
            if args.os or args.port is not None or args.identity_file or args.username:
                raise ValueError("Use CSV columns for OS/port/identity_file/username")
            hosts = load_hosts(args.csv, args.encoding, args.https)
            if args.select_host:
                selected = {windows.valid_host(x) for x in args.select_host}
                if not selected <= {h.host for h in hosts}:
                    raise ValueError("Selected host is not in CSV")
                hosts = [h for h in hosts if h.host in selected]
        else:
            if not args.os or not args.username or args.select_host:
                raise ValueError("Single-host mode needs --os and --username, not --select-host")
            password = os.environ.get(args.password_env, "")
            if args.identity_file and password:
                raise ValueError("Supply password or key, not both")
            if not args.identity_file and not password:
                password = getpass.getpass("Agent host password: ")
            port = args.port if args.port is not None else (
                22 if args.os == "linux" else (5986 if args.https else 5985))
            hosts = [Host(windows.valid_host(args.host), args.username, password,
                          port, args.os, args.identity_file or "")]
            validate_credentials(hosts[0])
        if args.component == "sync-proxy":
            if any(h.os != "linux" for h in hosts):
                raise ValueError("Sync Proxy operations require selected Linux hosts")
            if (args.linux_service or args.linux_uninstall_args
                    or args.linux_uninstaller != "/var/lib/egisplus-agent/uninstall_agent.sh"):
                raise ValueError("Sync Proxy uses containers and its own vendor uninstall command")
            if any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", name)
                   for name in args.proxy_container):
                raise ValueError("Proxy container must be an exact container name")
            if len(args.proxy_container) != len(set(args.proxy_container)):
                raise ValueError("Duplicate proxy container")
            if args.action == "uninstall":
                if not args.linux_uninstall_command_file:
                    raise ValueError("Sync Proxy uninstall requires --linux-uninstall-command-file")
                args.linux_uninstall_command = windows.private_file(
                    args.linux_uninstall_command_file).read_bytes()
                if not args.linux_uninstall_command.strip():
                    raise ValueError("Sync Proxy uninstall command file is empty")
        elif args.proxy_container or args.linux_uninstall_command_file:
            raise ValueError("Sync Proxy flags require --component sync-proxy")
        for unit in args.linux_service:
            if not re.fullmatch(r"[A-Za-z0-9_.@-]+\.service", unit):
                raise ValueError("Linux service must be an exact .service unit")
        if not args.linux_uninstaller.startswith("/") or "\x00" in args.linux_uninstaller:
            raise ValueError("Linux uninstaller must be an absolute path")
        shlex.split(args.linux_uninstall_args)
        if args.action == "install":
            if any(h.os == "linux" for h in hosts):
                if not args.linux_command_file:
                    raise ValueError("Linux install requires --linux-command-file")
                args.linux_command = windows.private_file(args.linux_command_file).read_bytes()
                if not args.linux_command.strip():
                    raise ValueError("Linux command file is empty")
            if any(h.os == "windows" for h in hosts):
                if args.package:
                    windows.check_package(args.package, args.installer)
                elif args.command_file:
                    windows.private_file(args.command_file)
                else:
                    raise ValueError("Windows install requires --package or --command-file")
        task = BatchTask(args)
        task.prepare(hosts, args)
        report = None
        if args.report:
            fd = os.open(args.report, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            report = os.fdopen(fd, "w", encoding="utf-8")
        try:
            def emit(result):
                if task.context:
                    result = dict(result, context=task.context)
                task.record(result)
                text = json.dumps(result, ensure_ascii=True)
                if report:
                    report.write(text + "\n")
                    report.flush()
                    os.fsync(report.fileno())
                print(text, flush=True)
            previous = task.state["attempts"] if task.state else {}
            for host in hosts:
                if host.host in previous:
                    print(json.dumps(dict(previous[host.host], resumed=True),
                                     ensure_ascii=True), flush=True)
            remaining = [host for host in hosts if host.host not in previous]
            prior_failed = any(row["state"] not in {"ok", "absent"} for row in previous.values())
            result = windows.run_batch(remaining, args, emit, worker=task.worker)
            return int(prior_failed or result)
        finally:
            if report:
                report.close()
    except (ValueError, OSError, UnicodeError, zipfile.BadZipFile, subprocess.SubprocessError) as exc:
        # Avoid echoing credentials, CSV values, installer text or exception strings.
        message = str(exc) if type(exc) is ValueError else type(exc).__name__
        print("Input error: " + message, file=sys.stderr)
        return 2
    finally:
        if task:
            task.close()


if __name__ == "__main__":
    sys.exit(main())
