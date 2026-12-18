"""Unified entry regressions: mock transports and local fake systemd only."""

import base64
from contextlib import redirect_stdout, redirect_stderr
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "hyperbdr-workflow-plugin" / "skills" / \
    "hyperbdr-workflow" / "scripts" / "agent.py"
spec = importlib.util.spec_from_file_location("unified_agent", SCRIPT)
agent = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = agent
previous_bytecode_policy = sys.dont_write_bytecode
try:
    sys.dont_write_bytecode = True
    spec.loader.exec_module(agent)
finally:
    sys.dont_write_bytecode = previous_bytecode_policy


def options(action="status", **values):
    args = vars(agent.parser().parse_args([action, "--host", "h", "--os", "linux"]))
    args.update(values)
    return SimpleNamespace(**args)


class FakeSSH:
    def __init__(self, output="STATE|ok\n", code=0, error=None):
        self.output, self.code, self.error = output, code, error
        self.calls = []
        self.closed = False

    def __call__(self, host, args):
        return self

    def execute(self, script, arguments, timeout):
        self.calls.append((script, arguments, timeout))
        if self.error:
            raise self.error
        return self.code, self.output

    def close(self):
        self.closed = True


class InputTests(unittest.TestCase):
    def test_help_keeps_plugin_sources_free_of_bytecode(self):
        with tempfile.TemporaryDirectory() as root:
            for name in ("agent.py", "windows-agent.py"):
                (Path(root) / name).write_bytes(SCRIPT.with_name(name).read_bytes())
            env = dict(os.environ)
            env.pop("PYTHONDONTWRITEBYTECODE", None)
            result = subprocess.run(
                [sys.executable, str(Path(root) / "agent.py"), "--help"],
                env=env, capture_output=True, timeout=20)
            self.assertEqual(result.returncode, 0)
            self.assertFalse((Path(root) / "__pycache__").exists())

    def csv(self, root, text, encoding="utf-8"):
        path = Path(root) / "hosts.csv"
        path.write_bytes(text.encode(encoding))
        path.chmod(0o600)
        return path

    def test_mixed_chinese_csv_password_bytes_and_default_ports(self):
        with tempfile.TemporaryDirectory() as root:
            path = self.csv(root,
                "\u64cd\u4f5c\u7cfb\u7edf,IP,\u7528\u6237\u540d,\u5bc6\u7801\n"
                'Windows,192.0.2.84,Administrator,"  p,a:ss  "\n'
                "Linux,192.0.2.55,root,private\n", "gb18030")
            hosts = agent.load_hosts(path)
            self.assertEqual([h.os for h in hosts], ["windows", "linux"])
            self.assertEqual([h.port for h in hosts], [5985, 22])
            self.assertEqual(agent.load_hosts(path, https=True)[0].port, 5986)
            self.assertEqual(hosts[0].password, "  p,a:ss  ")
            self.assertNotIn("private", repr(hosts))
            self.assertNotIn("Administrator", repr(hosts))

    def test_mixed_key_and_password_rows_no_fallback(self):
        with tempfile.TemporaryDirectory() as root:
            key = Path(root) / "key"
            key.write_text("fake-key")
            key.chmod(0o600)
            path = self.csv(root, "os,host,user,password,identity_file\n"
                            "Linux,l,u,,%s\nWindows,w,u,p,\n" % key)
            hosts = agent.load_hosts(path)
            self.assertEqual(hosts[0].identity_file, str(key))
            for row in ("Linux,h,u,p," + str(key), "Windows,h,u,," + str(key),
                        "Linux,h,u,,"):
                with self.subTest(row=row), self.assertRaises(ValueError):
                    agent.load_hosts(self.csv(root, "os,host,user,password,identity_file\n" + row))

    def test_invalid_inventory_rejected_before_execution(self):
        invalid = (
            "os,host,user,password\nLinux,999.999.999.999,u,p\n",
            "os,host,user,password\nother,h,u,p\n",
            "os,host,user,password\nLinux,h,u,p\nWindows,h,u,p\n",
            "os,host,user,password,port\nLinux,h,u,p,0\n",
            "os,host,user,password,transport\nLinux,h,u,p,winrm\n",
            "host,user,password\nh,u,p\n",
        )
        with tempfile.TemporaryDirectory() as root:
            for text in invalid:
                path = self.csv(root, text)
                with self.subTest(text=text), patch.object(agent.windows, "run_batch") as run, \
                        redirect_stderr(io.StringIO()):
                    self.assertEqual(agent.main(["status", "--csv", str(path)]), 2)
                    run.assert_not_called()

    def test_no_arbitrary_thousand_host_ceiling(self):
        with tempfile.TemporaryDirectory() as root:
            path = self.csv(root, "os,host,user,password\n" + "".join(
                "%s,h%d.example.test,u,p\n" % ("Linux" if n % 2 else "Windows", n)
                for n in range(1100)))
            self.assertEqual(len(agent.load_hosts(path)), 1100)

    def test_selection_and_all_package_validation_before_dispatch(self):
        with tempfile.TemporaryDirectory() as root:
            path = self.csv(root, "os,host,user,password\nLinux,l,u,p\nWindows,w,u,p\n")
            command = Path(root) / "install.sh"
            command.write_text("echo reviewed")
            command.chmod(0o600)
            with patch.object(agent.windows, "run_batch", return_value=0) as run:
                self.assertEqual(agent.main(["install", "--csv", str(path),
                    "--select-host", "l", "--linux-command-file", str(command)]), 0)
                self.assertEqual([h.host for h in run.call_args.args[0]], ["l"])
                self.assertEqual(run.call_args.args[1].linux_command, b"echo reviewed")
            with patch.object(agent.windows, "run_batch") as run, redirect_stderr(io.StringIO()):
                self.assertEqual(agent.main(["install", "--csv", str(path),
                    "--linux-command-file", str(command)]), 2)
                run.assert_not_called()

    def test_private_report_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as root:
            report = Path(root) / "result.jsonl"
            argv = ["status", "--host", "h", "--os", "linux", "--username", "u",
                    "--report", str(report)]
            def batch(hosts, args, emit, worker):
                emit(dict(host=hosts[0].host, os="linux", state="ok"))
                return 0
            with patch.dict(os.environ, {"AGENT_PASSWORD": "private-password"}), \
                    patch.object(agent.windows, "run_batch", side_effect=batch), \
                    redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                self.assertEqual(agent.main(argv), 0)
                original = report.read_bytes()
                self.assertEqual(agent.main(argv), 2)
                self.assertEqual(report.read_bytes(), original)
                self.assertNotIn(b"private-password", original)
                if os.name == "posix":
                    self.assertEqual(report.stat().st_mode & 0o777, 0o600)


class OperationTests(unittest.TestCase):
    def setUp(self):
        self.host = agent.Host("192.0.2.55", "root", "secret")

    def test_dispatch(self):
        with patch.object(agent, "operate_linux", return_value={"state": "ok"}) as linux, \
                patch.object(agent.windows, "operate", return_value={"state": "ok"}) as windows:
            agent.operate(self.host, options())
            linux.assert_called_once()
            windows.assert_not_called()
            host = agent.Host("w", "u", "p", 5985, "windows")
            self.assertEqual(agent.operate(host, options())["os"], "windows")
            windows.assert_called_once()

    def test_two_services_and_endpoint(self):
        remote = FakeSSH("STATE|ok\n"
                         "SERVICE|egisplus-agent.service|active|enabled\n"
                         "SERVICE|hyper-exporter-agent.service|active|enabled\n"
                         "ORIGIN|https://192.0.2.5:10443\n")
        result = agent.operate_linux(self.host, options(endpoint="https://192.0.2.5:10443"), remote)
        self.assertEqual(result["state"], "ok")
        self.assertEqual(len(result["detail"]["services"]), 2)
        self.assertTrue(result["detail"]["endpoint_verified"])
        self.assertTrue(remote.closed)

    def test_endpoint_exact_match(self):
        remote = FakeSSH("STATE|ok\nORIGIN|https://192.0.2.5:104430\n")
        result = agent.operate_linux(self.host, options(endpoint="https://192.0.2.5:10443"), remote)
        self.assertEqual(result["state"], "unverified")

    def test_timeout_pending_no_retry_or_secret_echo(self):
        remote = FakeSSH(error=TimeoutError("password=secret"))
        result = agent.operate_linux(self.host, options("start"), remote)
        self.assertEqual(result["state"], "pending")
        self.assertEqual(len(remote.calls), 1)
        self.assertNotIn("secret", json.dumps(result))
        self.assertTrue(remote.closed)

    def test_reported_failure_and_uninstall_postcondition(self):
        remote = FakeSSH("ERROR|installer_exit|42\n", 1)
        result = agent.operate_linux(self.host, options(), remote)
        self.assertEqual(result["state"], "failed")
        self.assertEqual(result["detail"]["exit_code"], 42)
        remote = FakeSSH("STATE|ok\nSERVICE|egisplus-agent.service|active|enabled\n")
        self.assertEqual(agent.operate_linux(self.host, options("uninstall"), remote)["state"], "pending")

    def test_uninstall_arguments_are_separate_data_not_service_names(self):
        remote = FakeSSH("STATE|absent\n")
        args = options("uninstall", linux_uninstall_args='--confirm "two words" ";"',
                       linux_service=["egisplus-agent.service"])
        result = agent.operate_linux(self.host, args, remote)
        self.assertEqual(result["state"], "absent")
        arguments = remote.calls[0][1]
        self.assertEqual(arguments[4:], ["3", "--confirm", "two words", ";",
                                       "egisplus-agent.service"])

    def test_install_command_not_in_arguments_and_no_false_registration(self):
        with tempfile.TemporaryDirectory() as root:
            command = Path(root) / "install.sh"
            command.write_text("vendor --secret hidden")
            remote = FakeSSH("STATE|ok\nSERVICE|egisplus-agent.service|active|enabled\n")
            result = agent.operate_linux(self.host, options("install", linux_command_file=command), remote)
            script, arguments, _ = remote.calls[0]
            self.assertIn(base64.b64encode(command.read_bytes()).decode(), script)
            self.assertNotIn("hidden", repr(arguments))
            self.assertEqual(result["detail"]["platform_registration"], "not_checked")

    def test_install_zero_exit_without_services_is_not_success(self):
        with tempfile.TemporaryDirectory() as root:
            command = Path(root) / "install.sh"
            command.write_text("true")
            remote = FakeSSH("STATE|ok\n")
            self.assertEqual(agent.operate_linux(self.host, options(
                "install", linux_command_file=command), remote)["state"], "unverified")

    def test_ssh_auth_modes_and_host_key_policy(self):
        captures = []
        class Client:
            def set_missing_host_key_policy(self, policy):
                self.policy = policy
            def load_system_host_keys(self):
                self.loaded = True
            def connect(self, *args, **kwargs):
                captures.append((self, kwargs))
            def close(self):
                pass
        module = SimpleNamespace(SSHClient=Client, AutoAddPolicy=lambda: "accept",
                                 RejectPolicy=lambda: "reject")
        with patch.dict(sys.modules, {"paramiko": module}):
            agent.SSH(self.host, options()).close()
            keyed = agent.Host("h", "u", "", identity_file="/private/key")
            agent.SSH(keyed, options(verify_host_key=True)).close()
        self.assertEqual(captures[0][0].policy, "accept")
        self.assertEqual(captures[0][1]["password"], "secret")
        self.assertNotIn("key_filename", captures[0][1])
        self.assertEqual(captures[1][0].policy, "reject")
        self.assertTrue(captures[1][0].loaded)
        self.assertEqual(captures[1][1]["key_filename"], "/private/key")
        self.assertNotIn("password", captures[1][1])
        for _, params in captures:
            self.assertFalse(params["allow_agent"])
            self.assertFalse(params["look_for_keys"])

    def test_ssh_stdin_drain_and_channel_closed(self):
        class Channel:
            def __init__(self):
                self.output = [b"STATE|ok\n"]
                self.errors = [b"secret-do-not-emit"]
                self.closed = False
            def recv_ready(self):
                return bool(self.output)
            def recv_stderr_ready(self):
                return bool(self.errors)
            def recv(self, size):
                return self.output.pop()
            def recv_stderr(self, size):
                return self.errors.pop()
            def exit_status_ready(self):
                return True
            def recv_exit_status(self):
                return 0
            def shutdown_write(self):
                pass
            def close(self):
                self.closed = True
        remote = agent.SSH.__new__(agent.SSH)
        remote.root = False
        channel = Channel()
        stdin = io.StringIO()
        capture = {}
        def execute(command, **kwargs):
            capture["command"] = command
            return stdin, SimpleNamespace(channel=channel), None
        remote.client = SimpleNamespace(exec_command=execute)
        result = remote.execute("private-script-content", ["status", "0", "/space path", "/vendor"], 1)
        self.assertEqual(result, (0, "STATE|ok\n"))
        self.assertEqual(stdin.getvalue(), "private-script-content")
        self.assertIn("sudo -n bash -s --", capture["command"])
        self.assertIn("'/space path'", capture["command"])
        self.assertNotIn("private-script-content", capture["command"])
        self.assertTrue(channel.closed)

    def test_ssh_timeout_preserves_stage_and_closes_channel(self):
        class Channel:
            output = [b"STAGE|/var/tmp/hyperbdr-sync-proxy-AB12\n"]
            closed = False
            def recv_ready(self):
                return bool(self.output)
            def recv(self, size):
                return self.output.pop()
            def recv_stderr_ready(self):
                return False
            def exit_status_ready(self):
                return False
            def shutdown_write(self):
                pass
            def close(self):
                self.closed = True
        channel = Channel()
        remote = agent.SSH.__new__(agent.SSH)
        remote.root = True
        remote.client = SimpleNamespace(exec_command=lambda *a, **k:
            (io.StringIO(), SimpleNamespace(channel=channel), None))
        with patch.object(agent.time, "monotonic", side_effect=[0, 0, 2]), \
                patch.object(agent.time, "sleep"), self.assertRaises(agent.RemoteTimeout) as caught:
            remote.execute("private-payload", [], 1)
        self.assertIn("STAGE|/var/tmp/hyperbdr-sync-proxy-AB12", caught.exception.output)
        self.assertTrue(channel.closed)


class ProxyTests(unittest.TestCase):
    def setUp(self):
        self.host = agent.Host("192.0.2.15", "root", "private-password")

    def args(self, action="status", **values):
        return options(action, component="sync-proxy", **values)

    def test_proxy_status_is_container_inventory_not_agent_services(self):
        remote = FakeSSH("STATE|ok\nCONTAINER|hamal|running|unless-stopped\n")
        result = agent.operate_linux(self.host, self.args(), remote)
        self.assertEqual(result["component"], "sync-proxy")
        self.assertEqual(result["state"], "ok")
        self.assertEqual(result["detail"]["containers"][0]["name"], "hamal")
        self.assertEqual(remote.calls[0][0], agent.PROXY)
        self.assertEqual(remote.calls[0][1], ["status", "0", "", "hamal"])
        self.assertNotIn("egisplus", remote.calls[0][0])

    def test_private_vendor_install_and_uninstall_payloads(self):
        for action in ("install", "uninstall"):
            with self.subTest(action=action):
                remote = FakeSSH("STATE|ok\n" + (
                    "CONTAINER|hamal|running|unless-stopped\n" if action == "install" else ""))
                args = self.args(action, linux_command=b"vendor --secret=private-install",
                                 linux_uninstall_command=b"vendor --secret=private-uninstall")
                result = agent.operate_linux(self.host, args, remote)
                script, arguments, _ = remote.calls[0]
                self.assertIn(base64.b64encode(getattr(args,
                    "linux_command" if action == "install" else "linux_uninstall_command")).decode(),
                    script)
                self.assertNotIn("private-", repr(arguments))
                self.assertNotIn("private-", json.dumps(result))
                self.assertEqual(result["state"], "ok")
                if action == "install":
                    self.assertEqual(result["detail"]["platform_registration"], "not_checked")

    def test_exact_containers_and_postconditions(self):
        cases = [
            ("install", "STATE|ok\n", "unverified"),
            ("install", "STATE|ok\nCONTAINER|hamal|exited|no\n", "unverified"),
            ("start", "STATE|ok\nCONTAINER|hamal|running|no\n", "ok"),
            ("stop", "STATE|ok\nCONTAINER|hamal|running|no\n", "unverified"),
            ("uninstall", "STATE|ok\nCONTAINER|hamal|exited|no\n", "pending"),
            ("status", "STATE|absent\n", "absent"),
            ("status", "ERROR|docker_inventory_failed\n", "failed"),
        ]
        for action, output, expected in cases:
            with self.subTest(action=action, output=output):
                args = self.args(action, linux_command=b"true", linux_uninstall_command=b"true")
                result = agent.operate_linux(self.host, args, FakeSSH(output))
                self.assertEqual(result["state"], expected)
        result = agent.operate_linux(self.host, self.args("start", proxy_container=["hamal", "monitor"]),
                                     FakeSSH("STATE|ok\nCONTAINER|hamal|running|always\n"))
        self.assertEqual(result["state"], "unverified")
        result = agent.operate_linux(self.host, self.args(),
                                     FakeSSH("STATE|ok\nCONTAINER|unrelated|running|always\n"))
        self.assertEqual(result["detail"]["containers"], [])

    def test_timeout_keeps_only_valid_stage_no_retry(self):
        remote = FakeSSH(error=agent.RemoteTimeout(
            "STAGE|/var/tmp/hyperbdr-sync-proxy-AB12\nprivate-password\n"
            "STAGE|/tmp/untrusted\n"))
        result = agent.operate_linux(self.host, self.args("install", linux_command=b"true"), remote)
        self.assertEqual(result["state"], "pending")
        self.assertEqual(result["detail"]["stage"], "/var/tmp/hyperbdr-sync-proxy-AB12")
        self.assertNotIn("private-password", json.dumps(result))
        self.assertEqual(len(remote.calls), 1)
        self.assertTrue(remote.closed)

    def test_invalid_proxy_scope_or_missing_uninstall_command_never_connects(self):
        for extras in (["--os", "windows"],
                       ["--linux-service", "egisplus-agent.service"],
                       ["--proxy-container", "hamal;other"],
                       ["--proxy-container", "hamal", "--proxy-container", "hamal"],
                       ["--linux-uninstall-args=--agent-flag"], []):
            argv = ["uninstall", "--component", "sync-proxy", "--host", "h", "--os", "linux",
                    "--username", "u", *extras]
            with self.subTest(extras=extras), patch.dict(os.environ, {"AGENT_PASSWORD": "private"}), \
                    patch.object(agent.windows, "run_batch") as run, redirect_stderr(io.StringIO()):
                self.assertEqual(agent.main(argv), 2)
                run.assert_not_called()

    def test_private_uninstall_validation_and_csv_linux_selection(self):
        with tempfile.TemporaryDirectory() as root:
            csv_file = Path(root) / "hosts.csv"
            csv_file.write_text("os,host,username,password\nLinux,l,u,p\nWindows,w,u,p\n")
            csv_file.chmod(0o600)
            command = Path(root) / "uninstall.sh"
            command.write_text("reviewed-vendor-uninstall")
            command.chmod(0o600)
            argv = ["uninstall", "--component", "sync-proxy", "--csv", str(csv_file),
                    "--linux-uninstall-command-file", str(command)]
            with patch.object(agent.windows, "run_batch", return_value=0) as run, \
                    redirect_stderr(io.StringIO()):
                self.assertEqual(agent.main(argv), 2)
                run.assert_not_called()
                self.assertEqual(agent.main(argv + ["--select-host", "l"]), 0)
                self.assertEqual([h.host for h in run.call_args.args[0]], ["l"])
                self.assertEqual(run.call_args.args[1].linux_uninstall_command,
                                 b"reviewed-vendor-uninstall")


@unittest.skipUnless(os.name == "posix", "Local bash fixture")
class ShellTests(unittest.TestCase):
    def test_proxy_vendor_lifecycle_is_exact_and_preserves_other_components(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            docker = root / "docker"
            docker.write_text("""#!/bin/bash
printf '%s\\n' "$*" >> "$TEST_CALLS"
case "$1" in
ps) [[ ! -f $TEST_INSTALLED ]] || echo hamal; echo unrelated;;
inspect) printf '%s|unless-stopped\\n' "$(cat "$TEST_STATE")";;
update) exit 0;;
start) echo running > "$TEST_STATE";;
stop) echo exited > "$TEST_STATE";;
*) exit 91;;
esac
""")
            docker.chmod(0o700)
            mktemp = root / "mktemp"
            mktemp.write_text('#!/bin/bash\nmkdir -p "$TEST_STAGE"\nprintf "%s\\n" "$TEST_STAGE"\n')
            mktemp.chmod(0o700)
            installed, state = root / "installed", root / "state"
            calls, stage = root / "calls", root / "stage"
            env = dict(os.environ, PATH=str(root) + os.pathsep + os.environ["PATH"],
                       TEST_INSTALLED=str(installed), TEST_STATE=str(state),
                       TEST_CALLS=str(calls), TEST_STAGE=str(stage))

            def execute(action, payload=b"exit 92", automatic="0"):
                script = agent.PROXY.replace("__INSTALL_PAYLOAD__", base64.b64encode(payload).decode())
                return subprocess.run(["bash", "-s", "--", action, automatic, "", "hamal"],
                                      input=script, capture_output=True, text=True, env=env, timeout=15)

            self.assertIn("STATE|absent", execute("status").stdout)
            result = execute("install", b'touch "$TEST_INSTALLED"\necho running > "$TEST_STATE"\necho private-token')
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("CONTAINER|hamal|running|unless-stopped", result.stdout)
            self.assertNotIn("private-token", result.stdout)
            self.assertIn("private-token", (stage / "install.log").read_text())
            self.assertIn("STATE|exists", execute("install").stdout)
            result = execute("stop")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("CONTAINER|hamal|exited|unless-stopped", result.stdout)
            result = execute("start", automatic="1")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("CONTAINER|hamal|running|unless-stopped", result.stdout)
            result = execute("uninstall", b'rm -- "$TEST_INSTALLED"\necho private-uninstall')
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertNotIn("CONTAINER|", result.stdout)
            self.assertNotIn("private-uninstall", result.stdout)
            log = calls.read_text()
            self.assertIn("update --restart unless-stopped hamal", log)
            for prohibited in ("stop unrelated", "start unrelated", "rm ", "systemctl", "egisplus"):
                self.assertNotIn(prohibited, log)

    def test_proxy_inventory_failure_does_not_run_install(self):
        with tempfile.TemporaryDirectory() as root:
            fake = Path(root) / "docker"
            fake.write_text("#!/bin/bash\nexit 1\n")
            fake.chmod(0o700)
            result = subprocess.run(["bash", "-s", "--", "install", "0", "", "hamal"],
                input=agent.PROXY, text=True, capture_output=True,
                env=dict(os.environ, PATH=root + os.pathsep + os.environ["PATH"]))
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("ERROR|docker_inventory_failed", result.stdout)
            self.assertNotIn("STAGE|", result.stdout)

    def test_discovery_is_case_insensitive_but_requested_units_are_exact(self):
        with tempfile.TemporaryDirectory() as root:
            fake = Path(root) / "systemctl"
            fake.write_text("""#!/bin/bash
case "$1" in
list-unit-files)
  echo 'EGISPLUS-AGENT.service enabled'
  echo 'Hyper-Exporter-Agent.service enabled'
  echo 'unrelated-agent.service enabled';;
is-active) echo active;;
is-enabled) echo enabled;;
show) exit 0;;
*) exit 1;;
esac
""")
            fake.chmod(0o700)
            env = dict(os.environ, PATH=root + os.pathsep + os.environ["PATH"])
            for requested, expected in (
                ([], ["EGISPLUS-AGENT.service", "Hyper-Exporter-Agent.service"]),
                (["EGISPLUS-AGENT.service"], ["EGISPLUS-AGENT.service"]),
                (["egisplus-agent.service"], []),
            ):
                with self.subTest(requested=requested):
                    result = subprocess.run(
                        ["bash", "-s", "--", "status", "0", "", "/absent", "0", *requested],
                        input=agent.LINUX, text=True, capture_output=True, env=env)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    actual = [line.split("|")[1] for line in result.stdout.splitlines()
                              if line.startswith("SERVICE|")]
                    self.assertEqual(actual, expected)

    def test_empty_service_inventory_status_and_uninstall(self):
        with tempfile.TemporaryDirectory() as root:
            fake = Path(root) / "systemctl"
            fake.write_text("#!/bin/bash\nexit 0\n")
            fake.chmod(0o700)
            env = dict(os.environ, PATH=root + os.pathsep + os.environ["PATH"])
            for action, state in (("status", "ok"), ("uninstall", "absent")):
                result = subprocess.run(["bash", "-s", "--", action, "0", "", "/absent", "0"],
                                        input=agent.LINUX, text=True, capture_output=True, env=env)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("STATE|" + state, result.stdout)
                self.assertNotIn("SERVICE|", result.stdout)

    def test_discovery_failure_never_runs_installer(self):
        with tempfile.TemporaryDirectory() as root:
            fake = Path(root) / "systemctl"
            fake.write_text("#!/bin/bash\nexit 1\n")
            fake.chmod(0o700)
            env = dict(os.environ, PATH=root + os.pathsep + os.environ["PATH"])
            result = subprocess.run(["bash", "-s", "--", "install", "0", "", "/vendor", "0"],
                                    input=agent.LINUX, text=True, capture_output=True, env=env)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("ERROR|service_discovery_failed", result.stdout)
            self.assertNotIn("STAGE|", result.stdout)

    def test_real_bash_installer_and_vendor_uninstaller(self):
        with tempfile.TemporaryDirectory() as root:
            root = Path(root)
            fake = root / "systemctl"
            fake.write_text("""#!/bin/bash
case "$1" in
list-unit-files) if [[ -f $TEST_INSTALLED ]]; then echo 'egisplus-agent.service enabled'; fi;;
is-active) echo active;;
is-enabled) echo enabled;;
show) echo 'ExecStart=/vendor --url=https://192.0.2.5:10443';;
enable|start) exit 0;;
*) exit 1;;
esac
""")
            fake.chmod(0o700)
            mktemp = root / "mktemp"
            mktemp.write_text('#!/bin/bash\nmkdir -p "$TEST_STAGE"\nprintf "%s\\n" "$TEST_STAGE"\n')
            mktemp.chmod(0o700)
            installed = root / "installed"
            stage = root / "stage"
            env = dict(os.environ, PATH=str(root) + os.pathsep + os.environ["PATH"],
                       TEST_INSTALLED=str(installed), TEST_STAGE=str(stage))
            payload = base64.b64encode(b'touch "$TEST_INSTALLED"\necho hidden-token\n').decode()
            script = agent.LINUX.replace("__INSTALL_PAYLOAD__", payload)
            result = subprocess.run(["bash", "-s", "--", "install", "0", "", "/absent", "0"],
                                    input=script, text=True, capture_output=True, env=env)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue(installed.exists())
            self.assertIn("STATE|ok", result.stdout)
            self.assertIn("SERVICE|egisplus-agent.service|active|enabled", result.stdout)
            self.assertNotIn("hidden-token", result.stdout)
            self.assertIn("hidden-token", (stage / "install.log").read_text())
            uninstaller = root / "uninstall.sh"
            uninstaller.write_text('[[ $1 == "--approved-confirm" ]] || exit 42\nrm -- "$TEST_INSTALLED"\n')
            result = subprocess.run(["bash", "-s", "--", "uninstall", "0", "", str(uninstaller),
                                     "1", "--approved-confirm"],
                                    input=agent.LINUX, text=True, capture_output=True, env=env)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertFalse(installed.exists())
            self.assertNotIn("SERVICE|", result.stdout)
            self.assertIn("STATE|ok", result.stdout)

    def test_real_bash_dual_service_discovery_and_start_stop(self):
        with tempfile.TemporaryDirectory() as root:
            fake = Path(root) / "systemctl"
            fake.write_text("""#!/bin/bash
case "$1" in
list-unit-files)
  echo 'egisplus-agent.service enabled'
  echo 'hyper-exporter-agent.service enabled'
  echo 'unrelated-agent.service enabled';;
is-active) echo "${TEST_STATE:-active}";;
is-enabled) echo enabled;;
show) echo 'ExecStart=/vendor --url=https://192.0.2.5:10443/api?secret=hidden';;
enable|start|stop) printf '%s\\n' "$*" >> "$TEST_CALLS";;
*) exit 1;;
esac
""")
            fake.chmod(0o700)
            calls = Path(root) / "calls"
            env = dict(os.environ, PATH=root + os.pathsep + os.environ["PATH"], TEST_CALLS=str(calls))
            for action in ("status", "start", "stop", "install"):
                result = subprocess.run(["bash", "-s", "--", action, "1", "", "/absent", "0"],
                                        input=agent.LINUX, text=True, capture_output=True, env=env)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout.count("SERVICE|"), 2)
                self.assertNotIn("unrelated", result.stdout)
                self.assertIn("ORIGIN|https://192.0.2.5:10443", result.stdout)
                self.assertNotIn("hidden", result.stdout)
                if action == "install":
                    self.assertIn("STATE|exists", result.stdout)
            self.assertEqual(calls.read_text().splitlines(), [
                "enable egisplus-agent.service", "start egisplus-agent.service",
                "enable hyper-exporter-agent.service", "start hyper-exporter-agent.service",
                "stop egisplus-agent.service", "stop hyper-exporter-agent.service",
            ])


if __name__ == "__main__":
    unittest.main()
