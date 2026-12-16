"""Offline tests: no real Windows hosts or credentials are used."""

import base64
from contextlib import redirect_stdout, redirect_stderr
import gzip
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile


SCRIPT = Path(__file__).resolve().parents[1] / "hyperbdr-workflow-plugin" / "skills" / \
    "hyperbdr-workflow" / "scripts" / "windows-agent.py"
spec = importlib.util.spec_from_file_location("windows_agent", SCRIPT)
agent = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = agent
previous_bytecode_policy = sys.dont_write_bytecode
try:
    sys.dont_write_bytecode = True
    spec.loader.exec_module(agent)
finally:
    sys.dont_write_bytecode = previous_bytecode_policy


def options(action="status", **kwargs):
    return SimpleNamespace(**dict(
        dict(action=action, service=[], config_path="", endpoint=None, https=False,
             insecure=False, timeout=120, workers=3, package=None, command_file=None,
             installer="", install_args="/S", uninstall_args="/S",
             uninstaller=r"C:\Program Files (x86)\DiskSync-Agent\uninst.exe"),
        **kwargs,
    ))


class FakeRemote:
    def __init__(self, services=None, fail=None):
        self.services = services or []
        self.fail = fail
        self.calls = []
        self.contents = bytearray()
        self.closed = False

    def close(self):
        self.closed = True

    def __call__(self, host, args):
        return self

    def call(self, step, **params):
        self.calls.append((step, params))
        if step == self.fail:
            raise RuntimeError("password-and-token-must-never-appear")
        detail = {}
        if step == "status":
            detail = dict(services=self.services, origins=[])
        elif step == "stage":
            detail = dict(stage=r"C:\ProgramData\hyperbdr-test")
        elif step == "upload":
            assert params["offset"] == len(self.contents)
            self.contents.extend(base64.b64decode(params["chunk"]))
        elif step == "install":
            detail = dict(services=[dict(name="DiskSyncAgent", state="Running")],
                          origins=["https://bdr.example.test:10443"])
        return dict(state="ok", detail=detail)


class InputTests(unittest.TestCase):
    def csv(self, root, text, encoding="utf-8"):
        path = Path(root) / "hosts.csv"
        path.write_bytes(text.encode(encoding))
        path.chmod(0o600)
        return path

    def test_existing_chinese_gb18030_schema_and_exact_password(self):
        with tempfile.TemporaryDirectory() as root:
            path = self.csv(root,
                '\u64cd\u4f5c\u7cfb\u7edf,IP,\u7528\u6237\u540d,\u5bc6\u7801\n'
                'Windows,192.0.2.84,Administrator,"  p,a:ss  "\n'
                'Linux,192.0.2.55,root,unused\n', "gb18030")
            hosts = agent.load_hosts(path)
            self.assertEqual(len(hosts), 1)
            self.assertEqual(hosts[0].password, "  p,a:ss  ")
            self.assertNotIn("p,a", repr(hosts[0]))

    def test_no_thousand_host_limit(self):
        with tempfile.TemporaryDirectory() as root:
            path = self.csv(root, "host,username,password\n" + "".join(
                "host%d.example.test,admin,p\n" % n for n in range(1001)))
            self.assertEqual(len(agent.load_hosts(path)), 1001)

    def test_duplicate_host_alias_and_bad_address_rejected(self):
        with tempfile.TemporaryDirectory() as root:
            for rows in (
                "host,username,password\nh.example.test,u,p\nh.example.test,u,q\n",
                "host,ip,username,password\nh,a,u,p\n",
                "host,username,password\n192,168.0.1,u,p\n",
                "host,username,password\n999.999.999.999,u,p\n",
                "host,username,password,os\nh,u,p,unknown\n",
            ):
                with self.subTest(rows=rows), self.assertRaises(ValueError):
                    agent.load_hosts(self.csv(root, rows))

    @unittest.skipUnless(os.name == "posix", "POSIX file mode")
    def test_private_file_required_and_symlink_rejected(self):
        with tempfile.TemporaryDirectory() as root:
            path = self.csv(root, "host,username,password\nh,u,p\n")
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                agent.load_hosts(path)
            path.chmod(0o600)
            link = Path(root) / "link.csv"
            link.symlink_to(path)
            with self.assertRaises(ValueError):
                agent.load_hosts(link)

    def test_zip_paths_and_installer_validation(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "agent.zip"
            for name in ("../evil.exe", "/evil.exe", r"C:\evil.exe", r"..\evil.exe",
                         "bad:stream", r"\root.exe"):
                with self.subTest(relative=name), self.assertRaises(ValueError):
                    agent.relative_installer(name)
                with zipfile.ZipFile(path, "w") as z:
                    z.writestr(name, b"test")
                with self.subTest(name=name), self.assertRaises(ValueError):
                    agent.check_package(path, "setup.exe")
            with zipfile.ZipFile(path, "w") as z:
                z.writestr("folder/setup.exe", b"test")
            agent.check_package(path, "folder/setup.exe")
            with self.assertRaises(ValueError):
                agent.check_package(path, "missing.exe")


class OperationTests(unittest.TestCase):
    def setUp(self):
        self.host = agent.Host("192.0.2.84", "admin", "not-a-real-password")

    def test_start_stop_status_call_only_requested_operation(self):
        for action in ("status", "start", "stop", "uninstall"):
            remote = FakeRemote()
            result = agent.operate(self.host, options(action), remote)
            self.assertEqual([x[0] for x in remote.calls], [action])
            self.assertEqual(result["state"], "ok")
            self.assertTrue(remote.closed)

    def test_existing_agent_never_reinstalled_or_started(self):
        remote = FakeRemote([dict(name="DiskSyncAgent", state="Stopped")])
        result = agent.operate(self.host, options("install"), remote)
        self.assertEqual(result["state"], "exists")
        self.assertEqual([x[0] for x in remote.calls], ["status"])

    def test_automatic_start_is_explicit_and_rejected_for_status(self):
        remote = FakeRemote()
        agent.operate(self.host, options("start", automatic=True), remote)
        self.assertTrue(remote.calls[0][1]["automatic"])
        with redirect_stderr(io.StringIO()), patch.object(agent, "run_batch") as run:
            self.assertEqual(agent.main([
                "status", "--host", "host.example.test", "--username", "u", "--automatic",
            ]), 2)
            run.assert_not_called()

    def test_install_upload_hash_and_endpoint(self):
        with tempfile.TemporaryDirectory() as root:
            package = Path(root) / "installer.exe"
            content = os.urandom(7001)
            package.write_bytes(content)
            remote = FakeRemote()
            result = agent.operate(self.host, options(
                "install", package=package, endpoint="https://bdr.example.test:10443"), remote)
            self.assertEqual(remote.contents, content)
            self.assertEqual(result["state"], "ok")
            self.assertTrue(result["detail"]["endpoint_verified"])
            self.assertEqual(result["detail"]["platform_registration"], "not_checked")
            self.assertEqual(sum(x[0] == "install" for x in remote.calls), 1)
            import hashlib
            self.assertEqual(remote.calls[-1][1]["sha256"], hashlib.sha256(content).hexdigest())

    def test_endpoint_mismatch_cannot_report_verified_success(self):
        remote = FakeRemote()
        result = agent.operate(self.host, options(
            endpoint="https://bdr.example.test:10443"), remote)
        self.assertEqual(result["state"], "unverified")

    def test_ambiguous_mutation_is_pending_never_retried_and_error_redacted(self):
        remote = FakeRemote(fail="start")
        result = agent.operate(self.host, options("start"), remote)
        self.assertEqual(result["state"], "pending")
        self.assertEqual(len(remote.calls), 1)
        self.assertNotIn("password", json.dumps(result))

    def test_read_failure_does_not_claim_mutation(self):
        result = agent.operate(self.host, options(), FakeRemote(fail="status"))
        self.assertEqual(result["state"], "failed")

    def test_md4_failure_has_actionable_safe_hint(self):
        def missing(host, args):
            raise ValueError("unsupported hash type md4; hidden-password")
        result = agent.operate(self.host, options(), missing)
        self.assertEqual(result["detail"]["reason"], "controller_ntlm_dependency")
        self.assertNotIn("hidden-password", json.dumps(result))
        self.assertIn("pywinrm", result["detail"]["hint"])

    def test_reported_installer_failure_retains_exit_code(self):
        class Failed(FakeRemote):
            def call(self, step, **params):
                raise agent.RemoteError(dict(reason="installer_exit", exit_code=42))
        result = agent.operate(self.host, options("uninstall"), Failed())
        self.assertEqual(result["state"], "failed")
        self.assertEqual(result["detail"]["exit_code"], 42)

    def test_bounded_concurrency_and_independent_failure(self):
        active = peak = 0
        lock = threading.Lock()
        def worker(host, args):
            nonlocal active, peak
            with lock:
                active += 1
                peak = max(peak, active)
            time.sleep(0.005)
            with lock:
                active -= 1
            return dict(host=host.host, state="failed" if host.host == "h2" else "ok")
        results = []
        hosts = [agent.Host("h%d" % n, "u", "p") for n in range(20)]
        code = agent.run_batch(hosts, options(), results.append, worker)
        self.assertEqual(code, 1)
        self.assertEqual(len(results), 20)
        self.assertLessEqual(peak, 3)

    def test_direct_ntlm_encrypted_session_and_compressed_ps_command(self):
        captured = {}
        def run_cmd(shell, exe, args, **kwargs):
            captured["exe"], captured["args"] = exe, args
            captured["command_options"] = kwargs
            return "command-id"
        def protocol(**kwargs):
            captured["kwargs"] = kwargs
            captured["shells"] = 0
            def open_shell(**_):
                captured["shells"] += 1
                return "shell-id"
            return SimpleNamespace(
                run_command=run_cmd, open_shell=open_shell,
                get_command_output=lambda *a: (
                    (agent.MARKER + '{"state":"ok","detail":{}}\n').encode(), b"", 0),
                cleanup_command=lambda *a: None, close_shell=lambda *a: None,
            )
        with patch.dict(sys.modules, {"winrm": SimpleNamespace(Protocol=protocol)}):
            remote = agent.WinRM(self.host, options())
            remote.call("status", services=[], config="")
            remote.call("upload", path=r"C:\safe\agent.exe", offset=0,
                        chunk=base64.b64encode(os.urandom(3072)).decode())
            self.assertEqual(captured["exe"], r"C:\Windows\System32\cmd.exe")
            with self.assertRaises(ValueError):
                remote.call("upload", path=r"C:\safe\a&b.exe", offset=0, chunk="QQ==")
            remote.call("status", services=[], config="")
            remote.close()
        self.assertEqual(captured["shells"], 1)
        self.assertTrue(captured["command_options"]["skip_cmd_shell"])
        self.assertEqual(captured["kwargs"]["transport"], "ntlm")
        self.assertEqual(captured["kwargs"]["message_encryption"], "always")
        self.assertEqual(captured["kwargs"]["server_cert_validation"], "validate")
        self.assertNotIn("password", str(captured["args"]))
        self.assertEqual(captured["args"][-2], "-Command")
        self.assertLess(len(captured["exe"]) +
                        sum(len(x) + 1 for x in captured["args"]), 8000)
        self.assertTrue(captured["args"][-1].isascii())
        bootstrap = captured["args"][-1]
        self.assertEqual(bootstrap.count('"'), 2)
        self.assertTrue(bootstrap.startswith('"') and bootstrap.endswith('"'))
        data = re.search(r"FromBase64String\('([^']+)'\)", bootstrap).group(1)
        script = gzip.decompress(base64.b64decode(data)).decode()
        self.assertIn("ConvertFrom-Json", script)
        self.assertIn("'upload'", script)

    def test_missing_package_rejected_without_remote_calls(self):
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()), \
                patch.object(agent, "run_batch") as run:
            self.assertEqual(agent.main(["install", "--host", "h", "--username", "u"]), 2)
            run.assert_not_called()

    def test_csv_selection_never_sends_other_hosts(self):
        with tempfile.TemporaryDirectory() as root:
            csv = Path(root) / "hosts.csv"
            csv.write_text("host,username,password\n192.0.2.84,u,p\n192.0.2.85,u,q\n")
            csv.chmod(0o600)
            args = ["status", "--csv", str(csv), "--select-host", "192.0.2.84"]
            with patch.object(agent, "run_batch", return_value=0) as run:
                self.assertEqual(agent.main(args), 0)
                self.assertEqual([h.host for h in run.call_args.args[0]], ["192.0.2.84"])
            with patch.object(agent, "run_batch") as run, redirect_stderr(io.StringIO()):
                self.assertEqual(agent.main(args[:-1] + ["192.0.2.99"]), 2)
                run.assert_not_called()

    def test_report_not_overwritten_and_secret_not_persisted(self):
        with tempfile.TemporaryDirectory() as root:
            report = Path(root) / "report.jsonl"
            args = ["status", "--host", "h", "--username", "u", "--report", str(report)]
            def run(hosts, opts, emit):
                emit(dict(host=hosts[0].host, state="ok"))
                return 0
            with patch.dict(os.environ, {"WINRM_PASSWORD": "private"}), \
                    patch.object(agent, "run_batch", side_effect=run), \
                    redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                self.assertEqual(agent.main(args), 0)
                original = report.read_bytes()
                self.assertEqual(agent.main(args), 2)
            self.assertEqual(report.read_bytes(), original)
            self.assertNotIn(b"private", original)
            if os.name == "posix":
                self.assertEqual(report.stat().st_mode & 0o777, 0o600)


if __name__ == "__main__":
    unittest.main()
