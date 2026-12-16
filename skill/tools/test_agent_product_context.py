"""Offline native-process context selection and durable batch isolation."""

from contextlib import redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from test_agent import agent


class ProductBatchTests(unittest.TestCase):
    def environment(self, root):
        return dict(os.environ, HYPERBDR_WORKFLOW_CONFIG_HOME=root,
                    HYPERBDR_WORKFLOW_CONTEXT_ROOT="", HYPERBDR_WORKFLOW_CONTEXT="",
                    HYPERBDR_WORKFLOW_SESSION="", AGENT_PASSWORD="private-password")

    def activate(self, env, product):
        script = """
const p = require(process.argv[1]);
const ctx = p.createContext({name:'test',product:process.argv[2],
 url:'https://' + process.argv[2] + '.example.test',
 apiKey:'sl_agent_' + 'a'.repeat(64)});
const run = (cli,args,options) => ({status:0,stdout:args.includes('--help')
 ? '--scene string --api-key string'
 : JSON.stringify(args[1] === 'get' ? {host:options.env.HYPERBDR_HOST,
 scene:options.env.HYPERBDR_SCENE,insecure:true} : {status:'ok'})});
console.log(JSON.stringify(p.activateContext(ctx.contextFile,process.execPath,process.env,run)));
"""
        result = subprocess.run(["node", "-e", script, str(agent.CONTEXT_SCRIPT), product],
                                env=env, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)
        context = json.loads(result.stdout)
        context.pop("connectionVerified")
        return context

    def hosts(self, root):
        file = Path(root) / "hosts.csv"
        file.write_text("os,host,username,password\nLinux,h1,user,private-one\n"
                        "Windows,h2,user,private-two\n", encoding="utf-8")
        file.chmod(0o600)
        return file

    def test_batch_resumes_only_unsubmitted_hosts_using_original_context_after_switch(self):
        with tempfile.TemporaryDirectory() as root:
            root = str(Path(root).resolve())
            env = self.environment(root)
            dr = self.activate(env, "hyperbdr")
            hosts = self.hosts(root)
            state = Path(root) / "task.json"
            argv = ["status", "--csv", str(hosts), "--batch-state", str(state), "--workers", "1"]
            calls = []

            def interrupted(host, args):
                calls.append((host.host, args.endpoint))
                raise RuntimeError("simulated-controller-crash")

            with patch.dict(os.environ, env, clear=True), patch.object(agent, "operate", interrupted), \
                    redirect_stdout(io.StringIO()), self.assertRaises(RuntimeError):
                agent.main(argv)
            stored = json.loads(state.read_text())
            self.assertEqual(stored["attempts"]["h1"]["state"], "pending")
            self.assertEqual(stored["context"], dr)
            self.assertFalse(Path(str(state) + ".lock").exists())
            self.activate(env, "hypermotion")
            calls.clear()

            def succeeds(host, args):
                calls.append((host.host, args.endpoint))
                return dict(host=host.host, os=host.os, action=args.action, state="ok")

            with patch.dict(os.environ, env, clear=True), patch.object(agent, "operate", succeeds), \
                    redirect_stdout(io.StringIO()):
                self.assertEqual(agent.main(argv), 1)  # Original pending host still needs reconciliation.
            self.assertEqual(calls, [("h2", dr["endpoint"])])
            stored = json.loads(state.read_text())
            self.assertEqual(stored["context"]["product"], "hyperbdr")
            self.assertEqual(stored["attempts"]["h2"]["context"]["scene"], "dr")
            self.assertNotIn("private-one", state.read_text())
            self.assertNotIn("private-two", state.read_text())
            if os.name == "posix":
                self.assertEqual(state.stat().st_mode & 0o777, 0o600)

    def test_changed_explicit_context_endpoint_scope_and_held_lock_block_before_dispatch(self):
        with tempfile.TemporaryDirectory() as root:
            root = str(Path(root).resolve())
            env = self.environment(root)
            dr = self.activate(env, "hyperbdr")
            state = Path(root) / "task.json"
            argv = ["status", "--csv", str(self.hosts(root)), "--batch-state", str(state)]
            def succeeds(host, args):
                return dict(host=host.host, os=host.os, action=args.action, state="ok")
            with patch.dict(os.environ, env, clear=True), patch.object(agent, "operate", succeeds), \
                    redirect_stdout(io.StringIO()):
                self.assertEqual(agent.main(argv), 0)
            original = state.read_bytes()
            migration = self.activate(env, "hypermotion")
            for extras in [
                ["--context-file", migration["contextFile"]],
                ["--endpoint", migration["endpoint"]],
                ["--select-host", "h1"],
                ["--linux-uninstall-args=--different-reviewed-argument"],
            ]:
                with patch.dict(os.environ, env, clear=True), patch.object(agent, "operate") as run, \
                        redirect_stderr(io.StringIO()):
                    self.assertEqual(agent.main(argv + extras), 2)
                    run.assert_not_called()
                    self.assertEqual(state.read_bytes(), original)
            lock = Path(str(state) + ".lock")
            lock.write_text("held")
            with patch.dict(os.environ, env, clear=True), patch.object(agent, "operate") as run, \
                    redirect_stderr(io.StringIO()):
                self.assertEqual(agent.main(argv), 2)
                run.assert_not_called()
            self.assertEqual(lock.read_text(), "held")
            self.assertEqual(json.loads(original)["context"], dr)

    def test_managed_single_host_inherits_selected_scene_and_endpoint(self):
        with tempfile.TemporaryDirectory() as root:
            root = str(Path(root).resolve())
            env = self.environment(root)
            ctx = self.activate(env, "hypermotion")
            output = io.StringIO()
            def batch(hosts, args, emit, worker):
                self.assertEqual(args.endpoint, ctx["endpoint"])
                emit(dict(host="h1", action=args.action, state="ok"))
                return 0
            with patch.dict(os.environ, env, clear=True), \
                    patch.object(agent.windows, "run_batch", batch), redirect_stdout(output):
                self.assertEqual(agent.main(["status", "--host", "h1", "--os", "linux",
                                             "--username", "user"]), 0)
            self.assertEqual(json.loads(output.getvalue())["context"]["scene"], "migration")


if __name__ == "__main__":
    unittest.main()
