"""Offline distribution and configuration-isolation regressions."""

import os
from pathlib import Path
import hashlib
import io
import re
import shutil
import subprocess
import tarfile
import tempfile
import unittest
import zipfile

from workflow_plugin import PLUGIN, package, validate


class DistributionTests(unittest.TestCase):
    def test_source_and_reproducible_archive(self):
        validate()
        with tempfile.TemporaryDirectory() as temp:
            first, second = Path(temp) / "first.zip", Path(temp) / "second.zip"
            self.assertEqual(package(first), package(second))
            with zipfile.ZipFile(first) as archive:
                self.assertIsNone(archive.testzip())
                names = archive.namelist()
                self.assertIn(f"{PLUGIN.name}/.codex-plugin/plugin.json", names)
                self.assertIn(f"{PLUGIN.name}/LICENSE", names)
                self.assertTrue(all(name.startswith(f"{PLUGIN.name}/") for name in names))
                self.assertFalse(any("/bin/" in name or name.endswith(".test.js") for name in names))
                archive.extractall(Path(temp) / "unpacked")
            unpacked = Path(temp) / "unpacked" / PLUGIN.name
            for provider in ("huawei-object", "aliyun-object"):
                target = Path(temp) / f"{provider}.env"
                result = subprocess.run([
                    "node", str(unpacked / "scripts" / "init-private-input.js"),
                    provider, str(target),
                ], check=True, capture_output=True, text=True)
                self.assertEqual(Path(result.stdout.strip()), target)
                self.assertEqual(
                    target.read_bytes(), (unpacked / "templates" / f"{provider}.env.example").read_bytes()
                )

    def test_reject_runtime_data_and_filled_templates(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / PLUGIN.name
            shutil.copytree(PLUGIN, root)
            unwanted = root / "templates" / "credentials.env"
            unwanted.write_text('PASSWORD="not-a-real-secret"\n', encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Unexpected file"):
                validate(root)
            unwanted.unlink()
            filled = root / "templates" / "huawei-object.env.example"
            for value in ['"not-a-real-secret"', "'not-a-real-secret'", "not-a-real-secret"]:
                filled.write_text(f"HUAWEI_OBS_ACCESS_KEY_SECRET={value}\n", encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "Nonempty credential"):
                    validate(root)

    @unittest.skipIf(os.name == "nt", "POSIX wrapper; PowerShell is checked in Windows CI")
    def test_shell_syntax_and_wrapper_isolation(self):
        scripts = PLUGIN / "skills" / "hyperbdr-workflow" / "scripts"
        for file in PLUGIN.rglob("*"):
            if file.is_file() and (
                file.suffix == ".sh" or file.name in {"hyperbdrctl", "ensure-hyperbdrctl"}
            ):
                subprocess.run(["bash", "-n", str(file)], check=True)
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            stub = temp / "fake-cli"
            stub.write_text(
                '#!/bin/sh\nprintf "%s\\n" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$HOME" "$@"\n',
                encoding="utf-8",
            )
            stub.chmod(0o755)
            env = {
                **os.environ, "XDG_CONFIG_HOME": str(temp / "global"),
                "HYPERBDR_WORKFLOW_CONFIG_HOME": str(temp / "isolated"),
                "HYPERBDR_WORKFLOW_CLI": str(stub),
            }
            result = subprocess.run(
                ["bash", str(scripts / "hyperbdrctl"), "host", "list"],
                env=env, check=True, capture_output=True, text=True,
            )
            darwin = subprocess.check_output(["uname", "-s"], text=True).strip() == "Darwin"
            expected_home = str(temp / "isolated" / "cli-home") if darwin else os.environ["HOME"]
            self.assertEqual(result.stdout.splitlines(), [
                str(temp / "isolated"), str(temp / "isolated" / "cache"), expected_home,
                "host", "list",
            ])
            self.assertFalse((temp / "global").exists())

    @unittest.skipUnless(os.name == "nt", "Native Windows wrapper")
    def test_windows_wrapper_isolates_native_go_paths(self):
        script = PLUGIN / "skills" / "hyperbdr-workflow" / "scripts" / "hyperbdrctl.ps1"
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            stub = temp / "fake-cli.cmd"
            stub.write_text(
                '@echo off\n'
                'echo %XDG_CONFIG_HOME%\n'
                'echo %XDG_CACHE_HOME%\n'
                'echo %APPDATA%\n'
                'echo %LOCALAPPDATA%\n',
                encoding="utf-8",
            )
            isolated = temp / "isolated"
            result = subprocess.run([
                "pwsh", "-NoProfile", "-File", str(script), "host", "list",
            ], env={
                **os.environ, "HYPERBDR_WORKFLOW_CLI": str(stub),
                "HYPERBDR_WORKFLOW_CONFIG_HOME": str(isolated),
            }, check=True, text=True, capture_output=True)
            self.assertEqual(result.stdout.splitlines(), [
                str(isolated), str(isolated / "cache"), str(isolated), str(isolated / "cache"),
            ])

    @unittest.skipIf(os.name == "nt", "POSIX remote preflight")
    def test_agent_origin_requires_exact_match(self):
        script = PLUGIN / "skills" / "hyperbdr-workflow" / "scripts" / "install-linux-agent-ssh.sh"
        program = re.search(r"<<'REMOTE'\n(.*?)\nREMOTE", script.read_text(), re.S).group(1)
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            # Keep the extracted read-only preflight independent of any controller Agent.
            program = program.replace("/usr/local/hyper_exporter/.setup_done", str(temp / "absent"))
            systemctl = temp / "systemctl"
            systemctl.write_text(
                '#!/bin/sh\ncase "$1" in\n'
                'list-unit-files) echo "egisplus-agent.service enabled" ;;\n'
                'is-active) echo active ;;\n'
                'show) printf "%s\\n" "$AGENT_ORIGIN" ;;\n'
                'esac\n',
                encoding="utf-8",
            )
            systemctl.chmod(0o755)
            endpoint = "https://bdr.example.test:10443"
            for origin, expected in [
                (endpoint, "TARGET"),
                (endpoint + "/api/path", "TARGET"),
                (endpoint + "0", "OTHER"),
                ("https://bdr.example.test.attacker.test:10443", "OTHER"),
                ("no endpoint available", "UNKNOWN_ENDPOINT"),
            ]:
                result = subprocess.run(
                    ["bash", "-s", "--", endpoint, "egisplus-agent.service", ""],
                    input=program, text=True, capture_output=True, check=True,
                    env={**os.environ, "PATH": f"{temp}{os.pathsep}{os.environ['PATH']}", "AGENT_ORIGIN": origin},
                )
                self.assertIn(f"RESULT|{expected}|", result.stdout)

    @unittest.skipIf(os.name == "nt", "POSIX release installer")
    def test_release_checksum_and_cache_recovery_without_network(self):
        script = PLUGIN / "skills" / "hyperbdr-workflow" / "scripts" / "ensure-hyperbdrctl"
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            fixtures, commands, cache = temp / "fixtures", temp / "commands", temp / "cache"
            fixtures.mkdir()
            commands.mkdir()
            os_name = subprocess.check_output(["uname", "-s"], text=True).strip().lower()
            arch = subprocess.check_output(["uname", "-m"], text=True).strip()
            arch = "amd64" if arch in {"x86_64", "amd64"} else "arm64"
            asset = f"hyperbdrctl_0.1.0_{os_name}_{arch}.tar.gz"
            payload = b"#!/bin/sh\nprintf 'offline fixture\\n'\n"
            with tarfile.open(fixtures / asset, "w:gz") as archive:
                member = tarfile.TarInfo("release/hyperbdrctl")
                member.mode, member.size = 0o755, len(payload)
                archive.addfile(member, io.BytesIO(payload))
            expected = hashlib.sha256((fixtures / asset).read_bytes()).hexdigest()
            (fixtures / "SHA256SUMS").write_text(f"{expected}  {asset}\n", encoding="utf-8")
            curl = commands / "curl"
            curl.write_text(
                '#!/bin/bash\nset -eu\nurl=""\nout=""\n'
                'while (($#)); do\n'
                'case "$1" in\n'
                '  https://*) url=$1; shift ;;\n'
                '  -o) out=$2; shift 2 ;;\n'
                '  *) shift ;;\nesac\ndone\n'
                'cp "$FIXTURES/${url##*/}" "$out"\n',
                encoding="utf-8",
            )
            curl.chmod(0o755)
            env = {
                **os.environ, "PATH": f"{commands}{os.pathsep}{os.environ['PATH']}",
                "FIXTURES": str(fixtures), "HYPERBDR_WORKFLOW_CLI_CACHE": str(cache),
            }
            def install():
                return subprocess.run(["bash", str(script)], env=env, capture_output=True, text=True)
            first = install()
            self.assertEqual(first.returncode, 0, first.stderr)
            self.assertEqual((cache / "hyperbdrctl").read_bytes(), payload)
            self.assertEqual(Path(first.stdout.strip()), cache / "hyperbdrctl")
            (cache / "hyperbdrctl").write_bytes(b"tampered")
            self.assertEqual(install().returncode, 0)
            self.assertEqual((cache / "hyperbdrctl").read_bytes(), payload)
            (fixtures / "SHA256SUMS").write_text(f"{'0' * 64}  {asset}\n", encoding="utf-8")
            (cache / "hyperbdrctl").write_bytes(b"tampered")
            failed = install()
            self.assertNotEqual(failed.returncode, 0)
            self.assertIn("checksum mismatch", failed.stderr)
            self.assertEqual((cache / "hyperbdrctl").read_bytes(), b"tampered")


if __name__ == "__main__":
    unittest.main()
