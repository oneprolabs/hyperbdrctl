"""Offline distribution and configuration-isolation regressions."""

import os
from pathlib import Path
import hashlib
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile

from workflow_plugin import PLUGIN, REPO, package, validate


class DistributionTests(unittest.TestCase):
    def test_renewal_management_entry_is_saas_only(self):
        base = PLUGIN / "skills/hyperbdr-workflow"
        text = (base / "references/cli-workflow.md").read_text()
        for requirement in (
            "### Manage Automatic Renewal", "**manage Subscriptions**",
            "exists in SaaS, not preprod", "not a prerequisite",
            "do not redirect a preprod subscription",
            "without\nasking for quantity", "not consent to enable",
            "do not invent a License or subscription-management deep link",
        ):
            self.assertIn(requirement, text)
        self.assertIn("#manage-automatic-renewal", (base / "SKILL.md").read_text())

    def test_license_purchase_handoff_is_short_and_context_aware(self):
        base = PLUGIN / "skills/hyperbdr-workflow"
        text = (base / "references/cli-workflow.md").read_text()
        for requirement in (
            "### Short Purchase Handoff", "one clickable entry",
            "provide the matching entry immediately", "do not ask these again",
            "without asking for another confirmation", "Do not ask for payment details",
            "https://hyperbdr.com/set-up/serial", "https://motion.hyperbdr.com",
            "select failback at the upper right", "do not invent its purchase",
            "payment does not authorize new business writes",
            "Prefer the installed CLI's supported `license payment-link`",
            "--period month|year", "Auto-renew defaults false",
            "For migration omit both period and auto-renew",
            "Do not include portal login/ADD steps when this works",
            "hostname exactly checkout.stripe.com", "Portal Fallback Only",
            "verify failback support explicitly",
        ):
            self.assertIn(requirement, text)
        self.assertIn("#short-purchase-handoff", (base / "SKILL.md").read_text())

    def test_sync_snapshot_policy_guidance(self):
        ref = "sync-snapshot-policy.md"
        base = PLUGIN / "skills/hyperbdr-workflow"
        for entry in (base / "SKILL.md", base / "references/intent-and-scope.md",
                      base / "references/goal-driven-planning.md"):
            self.assertIn(ref, entry.read_text())
        text = (base / "references" / ref).read_text()
        for requirement in (
            "Discover policies before proposing creation", "at most one",
            "creating a policy does not bind hosts", "does not unbind hosts",
            "simulated", "resource-group bindings", "policyScene",
            "not an implicit unbind", "not MB/s", "no automatic rollback or replay",
            "host bindings are not exported", "global Sync/Drill/takeover state lock",
        ):
            self.assertIn(requirement, text)

    def test_agent_os_version_documentation_is_advisory(self):
        text = (PLUGIN / "skills/hyperbdr-workflow/references/source-host.md").read_text()
        for requirement in (
            "OS Version Guidance Is Advisory",
            "absent, unmatched or labeled incompatible in documentation",
            "continue the authorized installation and report the actual result",
            "Do not bypass installer checks",
            "let\nthe user choose the next action",
        ):
            self.assertIn(requirement, text)
        self.assertNotIn("OS/version/architecture or absent matching metadata stops installation", text)
        entry = (PLUGIN / "skills/hyperbdr-agent-lifecycle/SKILL.md").read_text()
        self.assertIn("#os-version-guidance-is-advisory", entry)

    def test_license_replies_keep_inventory_audit_internal(self):
        text = (PLUGIN / "skills/hyperbdr-workflow/references/cli-workflow.md").read_text()
        for requirement in (
            "Keep the complete inventory verification internal",
            "not the normal login, activation or pre-Sync reply",
            "Never copy/retype/correct identifiers repeatedly",
            "Report activation verified plus available capacity in one sentence",
            "Do not claim that activation or sufficient capacity authorizes Sync",
        ):
            self.assertIn(requirement, text)

    def test_recommendation_first_guidance_across_entrypoints(self):
        for name in (
            "hyperbdr-workflow", "hyperbdr-login", "hyperbdr-agent-lifecycle",
            "hyperbdr-dr-operations", "hyperbdr-troubleshoot",
        ):
            with self.subTest(skill=name):
                entry = (PLUGIN / "skills" / name / "SKILL.md").read_text()
                self.assertIn("#recommendation-first-default", entry)
        protocol = (PLUGIN / "skills/hyperbdr-workflow/references/conversation-protocol.md").read_text()
        for requirement in (
            "at most one blocking question", "not write consent",
            "Never hide a known security blocker", "unknown writes require original readback",
            "A request for a full template", "no magic phrase required",
        ):
            self.assertIn(requirement, protocol)
        login = (PLUGIN / "skills/hyperbdr-login/SKILL.md").read_text()
        self.assertNotIn("prominently report the read-only license", login)
        self.assertIn("the default login reply", login)

    def test_bucket_preview_omits_hypothetical_disclaimers(self):
        references = PLUGIN / "skills/hyperbdr-workflow/references"
        protocol = (references / "conversation-protocol.md").read_text()
        self.assertIn("Keep generic hypothetical caveats internal", protocol)
        self.assertIn("must still be disclosed, not suppressed", protocol)
        for name in (
            "aliyun-object-storage-template.md", "huawei-object-storage-template.md",
            "object-storage-onboarding.md",
        ):
            with self.subTest(reference=name):
                text = (references / name).read_text()
                self.assertIn("internal", text)
                self.assertIn("explicit question", text)

    def test_linux_self_install_has_minimal_operator_route(self):
        source = (PLUGIN / "skills/hyperbdr-workflow/references/source-host.md").read_text()
        entry = (PLUGIN / "skills/hyperbdr-agent-lifecycle/SKILL.md").read_text()
        self.assertIn("#linux-self-install", entry)
        minimal = source.split("### Linux Self-Install\n", 1)[1].split(
            "### Remote Linux Installation\n", 1
        )[0]
        for requirement in (
            "sudo -i", "agent install -o json", "never chat",
            "Do not request IP, SSH username/password/key",
            "not on the assistant/controller machine",
            "otherwise say verification is pending",
            "never hide a known TLS/provenance failure",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, minimal)

    def test_linux_self_install_dkms_and_failure_guidance(self):
        source = (PLUGIN / "skills/hyperbdr-workflow/references/source-host.md").read_text()
        minimal = source.split("### Linux Self-Install\n", 1)[1].split(
            "### Remote Linux Installation\n", 1
        )[0]
        for requirement in (
            "not a blanket DKMS default",
            "agent.linux.install_link_dkms",
            "never append guessed DKMS flags",
            "attempts to rebuild it after kernel updates",
            "matching kernel headers/devel packages",
            "Do not front-load this diagnostic checklist",
            "redacted final error",
            "a timeout is not proof of failure",
            "No prebuilt driver", "DKMS build fails",
            "Module built but cannot load", "Download or dependency fetch fails",
            "Installer errors after services appear", "Disk space or unmounted-disk",
            "Do not recommend disabling Secure Boot",
            "Never default to",
        ):
            with self.subTest(requirement=requirement):
                self.assertIn(requirement, minimal)

    def test_skill_layout_and_repository_entrypoints(self):
        self.assertEqual(PLUGIN.parent, REPO / "skill")
        self.assertEqual(Path(__file__).resolve().parent, REPO / "skill" / "tools")
        for name in ("README.md", "README.zh-CN.md"):
            self.assertIn(
                "skill/hyperbdr-workflow-plugin/README.md",
                (REPO / name).read_text(encoding="utf-8"),
            )
        workflow = (REPO / ".github" / "workflows" / "workflow-plugin.yml").read_text()
        self.assertIn("'skill/**'", workflow)
        self.assertIn("python skill/tools/workflow_plugin.py package", workflow)
        self.assertNotIn("plugins/", workflow)
        self.assertNotIn("python tools/", workflow)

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
                for skill in ("hyperbdr-login", "hyperbdr-workflow", "hyperbdr-agent-lifecycle",
                              "hyperbdr-troubleshoot", "hyperbdr-dr-operations"):
                    self.assertIn(f"{PLUGIN.name}/skills/{skill}/SKILL.md", names)
                for skill in ("hyperbdr-troubleshoot", "hyperbdr-dr-operations"):
                    self.assertIn(f"{PLUGIN.name}/skills/{skill}/agents/openai.yaml", names)
                self.assertTrue(all(name.startswith(f"{PLUGIN.name}/") for name in names))
                self.assertFalse(any("/bin/" in name or name.endswith(".test.js") for name in names))
                archive.extractall(Path(temp) / "unpacked")
            unpacked = Path(temp) / "unpacked" / PLUGIN.name
            for provider in ("huawei-object", "huawei-object-account", "aliyun-object", "aliyun-object-account"):
                target = Path(temp) / f"{provider}.env"
                result = subprocess.run([
                    "node", str(unpacked / "scripts" / "init-private-input.js"),
                    provider, str(target),
                ], capture_output=True, text=True)
                if result.returncode:
                    # Blank test inputs only: expose the underlying module error,
                    # while the production CLI keeps its credential-safe message.
                    diagnostic = subprocess.run([
                        "node", "-e",
                        "require(process.argv[1]).initialize(process.argv[2], process.argv[3]);",
                        str(unpacked / "scripts" / "init-private-input.js"), provider, str(target),
                    ], capture_output=True, text=True)
                    self.fail(f"Packaged initializer failed: {result.stderr}\n{diagnostic.stderr}")
                self.assertEqual(Path(result.stdout.strip()), target)
                self.assertEqual(
                    target.read_bytes(), (unpacked / "templates" / f"{provider}.env.example").read_bytes()
                )
                if provider in ("huawei-object-account", "aliyun-object-account"):
                    cloud = provider.removesuffix("-object-account")
                    prefix = "HUAWEI_OBS" if cloud == "huawei" else "ALIYUN_OSS"
                    checked = subprocess.run([
                        "node", str(unpacked / "scripts" / f"validate-{cloud}-object-account-input.js"),
                        str(target),
                    ], capture_output=True, text=True)
                    self.assertEqual(checked.returncode, 1)
                    self.assertEqual(json.loads(checked.stdout), {
                        "valid": False,
                        "missing": [
                            f"{prefix}_ACCESS_KEY_ID", f"{prefix}_ACCESS_KEY_SECRET",
                            f"{prefix}_REGION_ID",
                        ],
                        "invalid": [],
                    })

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

    def test_focused_skills_are_required_and_references_resolve(self):
        for skill in ("hyperbdr-troubleshoot", "hyperbdr-dr-operations"):
            with self.subTest(skill=skill), tempfile.TemporaryDirectory() as temp:
                root = Path(temp) / PLUGIN.name
                shutil.copytree(PLUGIN, root)
                entry = root / "skills" / skill / "SKILL.md"
                original = entry.read_text()
                entry.unlink()
                with self.assertRaises((FileNotFoundError, ValueError)):
                    validate(root)
                entry.write_text(original + "\n[Missing reference](missing.md)\n")
                with self.assertRaisesRegex(ValueError, "documentation link"):
                    validate(root)

    def test_english_only_sources_and_archive(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / PLUGIN.name
            shutil.copytree(PLUGIN, root)
            candidates = [
                root / "README.md",
                root / ".codex-plugin" / "plugin.json",
                root / "templates" / "huawei-object.env.example",
                root / "skills" / "hyperbdr-login" / "scripts" / "browser-login.js",
            ]
            for file in candidates:
                original = file.read_bytes()
                file.write_bytes(original + "\n\u4e2d\u6587\n".encode())
                with self.assertRaisesRegex(ValueError, "English-only distribution"):
                    validate(root)
                file.write_bytes(original)
            archive_path = Path(temp) / "english.zip"
            package(archive_path, root)
            with zipfile.ZipFile(archive_path) as archive:
                for name in archive.namelist():
                    self.assertTrue(name.isascii())
                    self.assertTrue(archive.read(name).decode("utf-8").isascii(), name)

    @unittest.skipIf(os.name == "nt", "POSIX wrapper; PowerShell is checked in Windows CI")
    def test_shell_syntax_and_wrapper_isolation(self):
        scripts = PLUGIN / "skills" / "hyperbdr-workflow" / "scripts"
        for file in PLUGIN.rglob("*"):
            if file.is_file() and (
                file.suffix == ".sh" or file.name in {"hyperbdrctl", "ensure-hyperbdrctl"}
            ):
                subprocess.run(["bash", "-n", str(file)], check=True)
        with tempfile.TemporaryDirectory() as temp:
            # macOS system temporary directories can be reached through /var.
            temp = Path(temp).resolve()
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

    @unittest.skipIf(os.name == "nt", "POSIX system temporary-directory aliases")
    def test_posix_wrapper_fixtures_with_symlinked_system_temp(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            actual, alias = root / "actual", root / "alias"
            actual.mkdir()
            alias.symlink_to(actual, target_is_directory=True)
            result = subprocess.run([
                sys.executable, "-B", "-m", "unittest",
                "test_workflow_plugin.DistributionTests.test_shell_syntax_and_wrapper_isolation",
                "test_workflow_plugin.DistributionTests.test_native_updater_and_wrapper_without_approval_or_digest_pin",
            ], cwd=Path(__file__).resolve().parent, env={
                **os.environ, "TMPDIR": str(alias), "TMP": str(alias), "TEMP": str(alias),
            }, capture_output=True, text=True, timeout=60)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("Ran 2 tests", result.stderr)

    @unittest.skipUnless(os.name == "nt", "Native Windows wrapper")
    def test_windows_wrapper_isolates_native_go_paths(self):
        script = PLUGIN / "skills" / "hyperbdr-workflow" / "scripts" / "hyperbdrctl.ps1"
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            stub = temp / "host"
            stub.write_text(
                'import os\n'
                'for name in ("XDG_CONFIG_HOME", "XDG_CACHE_HOME", "APPDATA", "LOCALAPPDATA"):\n'
                '    print(os.environ[name])\n',
                encoding="utf-8",
            )
            isolated = temp / "isolated"
            result = subprocess.run([
                "pwsh", "-NoProfile", "-File", str(script), "host", "list",
            ], env={
                **os.environ, "HYPERBDR_WORKFLOW_CLI": sys.executable,
                "HYPERBDR_WORKFLOW_CONFIG_HOME": str(isolated),
            }, cwd=temp, check=True, text=True, capture_output=True)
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

    def test_release_binary_only_extraction_without_network(self):
        manager = PLUGIN / "scripts" / "cli-manager.js"
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp)
            payload = b"offline archive fixture\n"
            for extension in ("tar.gz", "zip"):
                # Windows production extraction is ZIP-only and is covered by
                # the native Node test; this distribution fixture uses local
                # archive tools on POSIX runners.
                if os.name == "nt":
                    continue
                binary = "hyperbdrctl.exe" if extension == "zip" else "hyperbdrctl"
                asset = temp / f"release.{extension}"
                if extension == "zip":
                    staging = temp / f"release.{extension}.tmp"
                    with zipfile.ZipFile(staging, "w") as archive:
                        archive.writestr(f"release/{binary}", payload)
                        archive.writestr("release/README.md", b"not extracted")
                    os.replace(staging, asset)
                else:
                    with tarfile.open(asset, "w:gz") as archive:
                        member = tarfile.TarInfo(f"release/{binary}")
                        member.mode, member.size = 0o755, len(payload)
                        archive.addfile(member, io.BytesIO(payload))
                # GNU tar does not support ZIP; macOS bsdtar does.
                if extension == "zip" and os.uname().sysname != "Darwin":
                    continue
                result = subprocess.run([
                    "node", "-e",
                    "const m=require(process.argv[1]);"
                    "process.stdout.write(m.extractBinary(process.argv[2],process.argv[3]));",
                    str(manager), str(asset), binary,
                ], capture_output=True)
                self.assertEqual(result.returncode, 0, result.stderr.decode())
                self.assertEqual(result.stdout, payload)
                self.assertFalse((temp / "release").exists())

            if os.name == "nt":
                return
            unsafe = temp / "unsafe.tar.gz"
            with tarfile.open(unsafe, "w:gz") as archive:
                member = tarfile.TarInfo("../hyperbdrctl")
                member.size = len(payload)
                archive.addfile(member, io.BytesIO(payload))
            result = subprocess.run([
                "node", "-e",
                "require(process.argv[1]).extractBinary(process.argv[2], 'hyperbdrctl');",
                str(manager), str(unsafe),
            ], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Unsafe release archive member", result.stderr)

    @unittest.skipIf(os.name == "nt", "Native POSIX fixture executable")
    def test_native_updater_and_wrapper_without_approval_or_digest_pin(self):
        manager = PLUGIN / "scripts" / "cli-manager.js"
        wrapper = PLUGIN / "skills" / "hyperbdr-workflow" / "scripts" / "hyperbdrctl"
        with tempfile.TemporaryDirectory() as temp:
            temp = Path(temp).resolve()
            platform = subprocess.check_output([
                "node", "-e", "console.log(require(process.argv[1]).platformName())", str(manager),
            ], text=True).strip().replace("-", "_")
            asset = f"hyperbdrctl_0.1.0_{platform}.tar.gz"
            payload = (
                '#!/bin/sh\ncase "$*" in\n'
                '*--version*) printf \'%s\\n\' \'{"version":"0.1.0"}\' ;;\n'
                '*) printf \'%s\\n\' "config host license agent oss cloud-account cloud-resource cloud-sync-gateway boot-config" ;;\n'
                'esac\n'
            ).encode()
            with tarfile.open(temp / asset, "w:gz") as archive:
                member = tarfile.TarInfo("release/hyperbdrctl")
                member.size, member.mode = len(payload), 0o755
                archive.addfile(member, io.BytesIO(payload))
            checksum = hashlib.sha256((temp / asset).read_bytes()).hexdigest()
            (temp / "SHA256SUMS").write_text(f"{checksum}  {asset}\n", encoding="utf-8")
            base = "https://github.com/oneprolabs/hyperbdrctl/releases/download/v0.1.0/"
            release = {
                "id": 1, "tag_name": "v0.1.0", "draft": False, "prerelease": False,
                "assets": [
                    {"id": 10, "name": asset, "browser_download_url": base + asset},
                    {"id": 11, "name": "SHA256SUMS", "browser_download_url": base + "SHA256SUMS"},
                ],
            }
            (temp / "release.json").write_text(json.dumps(release), encoding="utf-8")
            env = {
                **os.environ, "HYPERBDR_WORKFLOW_CONFIG_HOME": str(temp / "isolated"),
                "HYPERBDRCTL_VERSION": "", "HYPERBDRCTL_ARCHIVE_SHA256": "",
                "HYPERBDR_WORKFLOW_CLI_APPROVAL": "obsolete-approval.json",
                "HYPERBDR_WORKFLOW_CLI": "",
                "HYPERBDR_WORKFLOW_CLI_LOCK": "", "HYPERBDR_WORKFLOW_CLI_CACHE": str(temp / "cache"),
                "HYPERBDRCTL_RELEASE_REPO": "oneprolabs/hyperbdrctl",
            }
            command = [
                "node", "-e",
                "const fs=require('node:fs/promises'),p=require('node:path');"
                "const manager=require(process.argv[1]),fixtures=process.argv[2];"
                "manager.createManager({request:async url=>{"
                "await fs.appendFile(p.join(fixtures,'requests.log'),url+'\\n');"
                "return {status:200,headers:{},"
                "body:await fs.readFile(p.join(fixtures,url.endsWith('/assets/10')?"
                f"'{asset}':url.endsWith('/assets/11')?'SHA256SUMS':'release.json'))"
                "}}}).newWorkflow()"
                ".then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e);process.exitCode=1});",
                str(manager), str(temp),
            ]
            workers = [
                subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                for _ in range(2)
            ]
            records = []
            try:
                for worker in workers:
                    stdout, stderr = worker.communicate(timeout=30)
                    self.assertEqual(worker.returncode, 0, stderr)
                    records.append(json.loads(stdout))
            finally:
                for worker in workers:
                    if worker.poll() is None:
                        worker.terminate()
                        worker.wait(timeout=10)
            self.assertEqual(records[0]["binary"], records[1]["binary"])
            self.assertNotEqual(records[0]["lockFile"], records[1]["lockFile"])
            self.assertEqual(len((temp / "requests.log").read_text().splitlines()), 3)
            self.assertIn(
                "https://api.github.com/repos/oneprolabs/hyperbdrctl/releases/latest",
                (temp / "requests.log").read_text().splitlines(),
            )
            record = records[0]
            env["HYPERBDR_WORKFLOW_CLI_LOCK"] = record["lockFile"]
            result = subprocess.run(
                ["bash", str(wrapper), "--version"], env=env, capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["version"], "0.1.0")
            self.assertFalse((temp / "isolated" / "hyperbdrctl").exists())


if __name__ == "__main__":
    unittest.main()
