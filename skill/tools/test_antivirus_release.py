import copy
from datetime import datetime, timedelta, timezone
import io
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import Mock
import warnings
import zipfile

import antivirus_release as antivirus
import npm_release as release
from audit_npm_package import expected_files
from workflow_plugin import package as plugin_package


def passing_report(manifest):
    now = datetime.now(timezone.utc).isoformat()
    return {
        "schema": 1,
        "status": "PASS",
        "manifest": manifest,
        "completed_at": now,
        "hashes_unchanged": True,
        "engine": {
            "name": "Microsoft Defender Antivirus",
            "authenticode_status": "Valid",
            "microsoft_signed": True,
            "antivirus_enabled": True,
            "service_enabled": True,
            "running_mode": "Normal",
            "platform_version": "synthetic-platform",
            "engine_version": "synthetic-engine",
            "signature_version": "synthetic-signature",
            "signature_updated_at": now,
        },
        "scans": [
            {"target": target, "exit_code": 0, "remediation_disabled": True,
             "timed_out": False}
            for target in ("archives", "expanded")
        ],
    }


class AntivirusReportTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("pwsh"), "PowerShell is unavailable")
    def test_scanner_readiness_requires_consecutive_samples_and_stays_bounded(self):
        script = release.REPO / "skill/tools/scan_release_windows.ps1"
        for pattern, expected_calls, expected_pass in (
            ("1,1,1", 3, True), ("1,0,1,1,1", 5, True),
            ("0", 12, False), ("0,0,0,0,0,0,0,0,0,0,0,1", 12, False),
        ):
            with self.subTest(pattern=pattern), tempfile.TemporaryDirectory() as directory:
                harness = Path(directory) / "readiness.ps1"
                quoted = "'" + str(script).replace("'", "''") + "'"
                harness.write_text(
                    "$ErrorActionPreference='Stop'\n$t=$null;$e=$null\n"
                    f"$ast=[Management.Automation.Language.Parser]::ParseFile({quoted},[ref]$t,[ref]$e)\n"
                    "if ($e) { throw 'parse-failed' }\n"
                    "$fn=$ast.Find({param($n) $n -is "
                    "[Management.Automation.Language.FunctionDefinitionAst] -and "
                    "$n.Name -eq 'Wait-DefenderReadiness'},$true)\n"
                    ". ([scriptblock]::Create($fn.Extent.Text))\n"
                    f"$script:pattern=@({pattern});$script:calls=0\n"
                    "function Start-Sleep { param($Seconds) }\n"
                    "function Get-MpComputerStatus {\n"
                    " $i=[Math]::Min($script:calls,$script:pattern.Count-1);$script:calls++\n"
                    " $ok=[bool]$script:pattern[$i]\n"
                    " [pscustomobject]@{AntivirusEnabled=$ok;AMServiceEnabled=$ok;"
                    "AMRunningMode=$(if($ok){'Normal'}else{'Other'})}\n}\n"
                    "$result=@{prerequisites=@{readiness_samples=@()}}\n"
                    "$passed=$false;try {$s=Wait-DefenderReadiness;"
                    "$passed=$s.AntivirusEnabled -and $s.AMServiceEnabled -and "
                    "$s.AMRunningMode -ceq 'Normal'}catch{}\n"
                    "@{passed=$passed;calls=$script:calls;samples=$result.prerequisites.readiness_samples.Count}"
                    "|ConvertTo-Json\n", encoding="utf-8")
                child = subprocess.run(["pwsh", "-NoProfile", "-NonInteractive", "-File", str(harness)],
                                       capture_output=True, timeout=30, check=False)
                self.assertEqual(child.returncode, 0, child.stderr)
                result = json.loads(child.stdout.decode("utf-8-sig"))
                self.assertEqual(result["calls"], expected_calls)
                self.assertEqual(result["samples"], expected_calls)
                self.assertEqual(result["passed"], expected_pass)

    @unittest.skipUnless(shutil.which("pwsh"), "PowerShell is unavailable")
    def test_hosted_defender_preparation_is_bounded_and_fails_closed(self):
        script = release.REPO / "skill/tools/prepare_defender_windows.ps1"
        for environment, ready_after, broken, expected_calls, passed in (
            ("self-hosted", 0, False, 0, False),
            ("", 0, False, 0, False),
            ("github-hosted", 0, False, 3, True),
            ("github-hosted", 3, False, 6, True),
            ("github-hosted", 99, False, 13, False),
            ("github-hosted", 3, True, 1, False),
        ):
            with self.subTest(environment=environment, ready_after=ready_after, broken=broken), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                quote = lambda path: "'" + str(path).replace("'", "''") + "'"
                trace = root / "trace.json"
                harness = root / "prepare-test.ps1"
                harness.write_text(
                    f"$env:RUNNER_ENVIRONMENT = '{environment}'\n"
                    "$global:calls=0; $global:delays=@(); $global:changes=@()\n"
                    "function Get-MpComputerStatus { $global:calls++; "
                    f"$ready = $global:calls -gt {ready_after}; "
                    "[pscustomobject]@{AntivirusEnabled=$ready;AMServiceEnabled=$ready;"
                    "AMRunningMode=$(if ($ready) {'Normal'} else {'Passive Mode'})} }\n"
                    "function Start-Service { param($Name); "
                    "$global:changes += 'start'; "
                    + ("throw 'private-token-and-local-path'" if broken else "") + " }\n"
                    "function Test-Path { param($LiteralPath); $true }\n"
                    "function Set-ItemProperty { param($LiteralPath,$Name,$Value,$Type); "
                    "if ($Name -ne 'ForceDefenderPassiveMode' -or $Value -ne 0) { throw 'bad policy' }; "
                    "$global:changes += 'active' }\n"
                    "function Set-MpPreference { param($DisableArchiveScanning,$DisableRealtimeMonitoring); "
                    "if ($DisableArchiveScanning -eq $true -or $DisableRealtimeMonitoring -eq $true) "
                    "{ throw 'protection weakened' }; $global:changes += 'preference' }\n"
                    "function Start-Sleep { param($Seconds); $global:delays += $Seconds }\n"
                    f"try {{ & {quote(script)} }} finally {{\n"
                    "@{calls=$global:calls;delays=@($global:delays);changes=@($global:changes)} "
                    f"| ConvertTo-Json | Set-Content -LiteralPath {quote(trace)}\n"
                    "}\nexit $LASTEXITCODE\n", encoding="utf-8",
                )
                child = subprocess.run(
                    ["pwsh", "-NoProfile", "-NonInteractive", "-File", str(harness)],
                    capture_output=True, timeout=30, check=False,
                )
                self.assertEqual(child.returncode == 0, passed, child.stderr)
                self.assertNotIn(b"private-token", child.stdout + child.stderr)
                document = json.loads(trace.read_text(encoding="utf-8-sig"))
                self.assertEqual(document["calls"], expected_calls)
                self.assertEqual(document["delays"], [5] * max(0, expected_calls - 1))
                if ready_after == 0 and not broken:
                    self.assertEqual(document["changes"], [])
                elif not broken:
                    self.assertEqual(document["changes"],
                                     ["active", "start", "preference", "preference"])

    def setUp(self):
        self.manifest = {"schema": 1, "binding": {"commit": "b" * 40}, "files": []}
        self.report = passing_report(self.manifest)

    def test_fresh_explicit_engine_report_passes(self):
        antivirus.verify_report(self.report, self.manifest)

    def test_failed_missing_or_wrong_run_report_is_blocked(self):
        for change in (
            {"status": "BLOCKED"}, {"hashes_unchanged": False},
            {"manifest": {}}, {"schema": 2}, {"scans": []},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                antivirus.verify_report({**self.report, **change}, self.manifest)

    def test_detection_error_timeout_and_remediation_fail_closed(self):
        for change in (
            {"exit_code": 2}, {"exit_code": 1}, {"exit_code": -1},
            {"exit_code": False}, {"exit_code": "0"}, {"timed_out": True},
            {"remediation_disabled": False}, {"target": "unscanned"},
        ):
            report = copy.deepcopy(self.report)
            report["scans"][0].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                antivirus.verify_report(report, self.manifest)

    def test_engine_missing_unsigned_inactive_or_stale_is_blocked(self):
        for change in (
            {"name": "mock scanner"}, {"authenticode_status": "UnknownError"},
            {"microsoft_signed": False}, {"antivirus_enabled": False},
            {"service_enabled": False}, {"running_mode": "Passive Mode"},
            {"signature_version": ""}, {"engine_version": ""},
            {"platform_version": None},
            {"signature_updated_at": (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()},
            {"signature_updated_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()},
        ):
            report = copy.deepcopy(self.report)
            report["engine"].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                antivirus.verify_report(report, self.manifest)

    def test_old_and_timezone_free_reports_are_rejected(self):
        for completed in (
            (datetime.now(timezone.utc) - timedelta(days=2)).isoformat(),
            datetime.now().isoformat(),
        ):
            with self.assertRaises(ValueError):
                antivirus.verify_report(
                    {**self.report, "completed_at": completed}, self.manifest,
                )

    def test_failure_diagnostics_are_allowlisted_and_never_echo_raw_errors(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.json"
            self.assertEqual(antivirus.failure_code(path), "scan-failed")
            for code in antivirus.FAILURE_CODES:
                path.write_text(json.dumps({
                    "status": "BLOCKED", "failure_code": code,
                    "error": "private-token-and-local-path",
                }))
                self.assertEqual(antivirus.failure_code(path), code)
            for content in (
                "{bad json", "[]", "null",
                json.dumps({"status": "BLOCKED", "failure_code": ["private-token"]}),
                json.dumps({"status": "BLOCKED", "failure_code": "private-token"}),
                json.dumps({"status": "PASS", "failure_code": "antivirus-disabled"}),
                "x" * (1024 * 1024 + 1),
            ):
                path.write_text(content)
                self.assertEqual(antivirus.failure_code(path), "scan-failed")

    def test_signature_update_summary_only_exposes_bounded_numeric_codes(self):
        with tempfile.TemporaryDirectory() as directory:
            report = Path(directory) / "report.json"
            document = {
                "status": "BLOCKED", "failure_code": "signature-update-failed",
                "signature_update": {"attempts": [
                    {"hresults": ["0x80072EE2", "0x80004005"],
                     "error": "private-token-and-local-path"},
                    {"hresults": ["private-token-and-local-path"]},
                    {"hresults": ["0x80070005"]},
                ]},
            }
            report.write_text(json.dumps(document))
            self.assertEqual(
                antivirus.failure_summary(report),
                "signature-update-failed; attempts=3; "
                "attempt1_hresults=0x80072EE2,0x80004005; attempt3_hresults=0x80070005",
            )
            for update in (
                None, [], {"attempts": None}, {"attempts": []},
                {"attempts": [{}] * 4}, {"attempts": ["private-token"]},
                {"attempts": [{"hresults": ["0x80070005"] * 5}]},
                {"attempts": [{"hresults": ["0x80070005\nprivate-token"]}]},
            ):
                document["signature_update"] = update
                report.write_text(json.dumps(document))
                summary = antivirus.failure_summary(report)
                self.assertTrue(summary.startswith("signature-update-failed"))
                self.assertNotIn("private-token", summary)
                self.assertNotIn("hresults", summary)

    @unittest.skipUnless(shutil.which("pwsh"), "PowerShell is unavailable")
    def test_powershell_signature_update_is_bounded_and_preserves_safe_attempts(self):
        scanner = release.REPO / "skill/tools/scan_release_windows.ps1"
        for failures in range(4):
            with self.subTest(failures=failures), tempfile.TemporaryDirectory() as directory:
                quote = lambda path: "'" + str(path).replace("'", "''") + "'"
                harness = Path(directory) / "update-test.ps1"
                harness.write_text(
                    "$ErrorActionPreference = 'Stop'\n"
                    "$tokens = $null; $errors = $null\n"
                    f"$ast = [Management.Automation.Language.Parser]::ParseFile({quote(scanner)}, "
                    "[ref]$tokens, [ref]$errors)\n"
                    "if ($errors) { throw 'Scanner parsing failed' }\n"
                    "$function = $ast.Find({param($node) "
                    "$node -is [Management.Automation.Language.FunctionDefinitionAst] -and "
                    "$node.Name -eq 'Update-DefenderSignatures'}, $true)\n"
                    ". ([scriptblock]::Create($function.Extent.Text))\n"
                    "$script:calls = 0; $script:delays = @(); $script:sources = @()\n"
                    "function Start-Sleep { param($Seconds); $script:delays += $Seconds }\n"
                    "function Update-MpSignature {\n"
                    "  [CmdletBinding()] param($UpdateSource)\n"
                    "  $script:calls++\n"
                    "  $script:sources += if ($UpdateSource) { $UpdateSource } else { 'Configured' }\n"
                    "  Write-Warning 'private-token-and-local-path'\n"
                    "  Write-Information 'private-token-and-local-path'\n"
                    "  Write-Output 'private-token-and-local-path'\n"
                    f"  if ($script:calls -le {failures}) {{\n"
                    "    throw [Runtime.InteropServices.COMException]::new("
                    "'private-token-and-local-path', -2147012894)\n"
                    "  }\n"
                    "}\n"
                    "$result = @{signature_update = @{max_attempts = 3; attempts = @()}}\n"
                    "$passed = $true\n"
                    "try { Update-DefenderSignatures } catch { $passed = $false }\n"
                    "@{passed=$passed;calls=$script:calls;delays=@($script:delays);"
                    "sources=@($script:sources);"
                    "update=$result.signature_update} | ConvertTo-Json -Depth 10\n",
                    encoding="utf-8",
                )
                child = subprocess.run(
                    ["pwsh", "-NoProfile", "-NonInteractive", "-File", str(harness)],
                    capture_output=True, timeout=30, check=False,
                )
                self.assertEqual(child.returncode, 0, child.stderr)
                self.assertNotIn(b"private-token", child.stdout + child.stderr)
                document = json.loads(child.stdout.decode("utf-8-sig"))
                count = min(failures + 1, 3)
                self.assertEqual(document["calls"], count)
                self.assertEqual(document["delays"], [5, 10][:count - 1])
                self.assertEqual(document["sources"],
                                 ["Configured", "MicrosoftUpdateServer", "MMPC"][:count])
                self.assertEqual(document["passed"], failures < 3)
                attempts = document["update"]["attempts"]
                self.assertEqual(len(attempts), count)
                for index, attempt in enumerate(attempts, 1):
                    self.assertEqual(attempt["attempt"], index)
                    self.assertEqual(attempt["source"], document["sources"][index - 1])
                    self.assertEqual(attempt["status"], "FAILED" if index <= failures else "PASS")
                    if index <= failures:
                        self.assertIn("0x80072EE2", attempt["hresults"])
                        self.assertIsInstance(attempt["error_category"], int)
                    else:
                        self.assertEqual(attempt["hresults"], [])

    @unittest.skipUnless(shutil.which("pwsh"), "PowerShell is unavailable")
    def test_native_signature_fallback_requires_success_and_no_timeout(self):
        scanner = release.REPO / "skill/tools/scan_release_windows.ps1"
        for code, timeout, passed in ((0, False, True), (2, False, False),
                                      (0, True, False), (None, False, False)):
            with self.subTest(code=code, timeout=timeout), tempfile.TemporaryDirectory() as directory:
                harness = Path(directory) / "native-update-test.ps1"
                quoted = "'" + str(scanner).replace("'", "''") + "'"
                harness.write_text(
                    "$ErrorActionPreference = 'Stop'\n"
                    "$tokens=$null; $errors=$null\n"
                    f"$ast=[Management.Automation.Language.Parser]::ParseFile({quoted},"
                    "[ref]$tokens,[ref]$errors)\n"
                    "if ($errors) { throw 'parse-failed' }\n"
                    "$fn=$ast.Find({param($n) $n -is "
                    "[Management.Automation.Language.FunctionDefinitionAst] -and "
                    "$n.Name -eq 'Update-DefenderSignatures'},$true)\n"
                    ". ([scriptblock]::Create($fn.Extent.Text))\n"
                    "function Start-Sleep { param($Seconds) }\n"
                    "function Update-MpSignature { [CmdletBinding()] param($UpdateSource); "
                    "throw 'private-update-error' }\n"
                    "$script:nativeCalls=0\n"
                    "function Invoke-DefenderSignatureUpdateNative { param($Scanner)\n"
                    " $script:nativeCalls++; if ($Scanner -ne 'verified-scanner') { throw 'wrong-scanner' }\n"
                    f" return @{{exit_code={'$null' if code is None else code};"
                    f"timed_out={'$true' if timeout else '$false'}}}\n"
                    "}\n"
                    "$result=@{signature_update=@{attempts=@()}}\n"
                    "$passed=$true; try { Update-DefenderSignatures -Scanner 'verified-scanner' } "
                    "catch { $passed=$false }\n"
                    "@{passed=$passed;calls=$script:nativeCalls;update=$result.signature_update} "
                    "| ConvertTo-Json -Depth 10\n", encoding="utf-8")
                child = subprocess.run(["pwsh", "-NoProfile", "-NonInteractive", "-File", str(harness)],
                                       capture_output=True, timeout=30, check=False)
                self.assertEqual(child.returncode, 0, child.stderr)
                self.assertNotIn(b"private-update-error", child.stdout + child.stderr)
                result = json.loads(child.stdout.decode("utf-8-sig"))
                self.assertEqual(result["passed"], passed)
                self.assertEqual(result["calls"], 1)
                self.assertEqual(len(result["update"]["attempts"]), 3)

    @unittest.skipUnless(shutil.which("pwsh"), "PowerShell is unavailable")
    def test_powershell_scanner_discovery_ignores_nonversion_directories(self):
        scanner = release.REPO / "skill/tools/scan_release_windows.ps1"
        fixtures = (
            (["cache", "private-token", "4.18.9.0-0", "4.18.10.0-0"],
             ["cache", "private-token", "4.18.9.0-0", "4.18.10.0-0"],
             False, "4.18.10.0-0"),
            (["4.18.10.0-0", "4.18.9.0-0"], ["4.18.9.0-0"],
             False, "4.18.9.0-0"),
            (["cache", "private-token"], ["cache", "private-token"], True, "fallback"),
            ([], [], True, "fallback"),
            (["cache"], ["cache"], False, None),
        )
        for directories, scanners, fallback, selected in fixtures:
            with self.subTest(selected=selected), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                platform = root / "Platform"
                programs = root / "Programs"
                for name in directories:
                    (platform / name).mkdir(parents=True)
                    if name in scanners:
                        (platform / name / "MpCmdRun.exe").write_bytes(b"synthetic-not-executable")
                if fallback:
                    (programs / "Windows Defender").mkdir(parents=True)
                    (programs / "Windows Defender/MpCmdRun.exe").write_bytes(b"synthetic-not-executable")
                quote = lambda path: "'" + str(path).replace("'", "''") + "'"
                harness = root / "discovery-test.ps1"
                harness.write_text(
                    "$ErrorActionPreference = 'Stop'\n"
                    "$tokens = $null; $errors = $null\n"
                    f"$ast = [Management.Automation.Language.Parser]::ParseFile({quote(scanner)}, "
                    "[ref]$tokens, [ref]$errors)\n"
                    "if ($errors) { throw 'Scanner parsing failed' }\n"
                    "$function = $ast.Find({param($node) "
                    "$node -is [Management.Automation.Language.FunctionDefinitionAst] -and "
                    "$node.Name -eq 'Find-DefenderScanner'}, $true)\n"
                    ". ([scriptblock]::Create($function.Extent.Text))\n"
                    "$legacyFailed = $false\n"
                    f"if (Test-Path -LiteralPath {quote(platform)}) {{\n"
                    f"try {{ $legacy = @(Get-ChildItem -LiteralPath {quote(platform)} -Directory | "
                    "Sort-Object { [version](($_.Name -split '-')[0]) } -Descending) }\n"
                    "catch { $legacyFailed = $true }\n"
                    "}\n"
                    "$result = @{prerequisites = @{discovery_step = $null}}\n"
                    f"$selected = Find-DefenderScanner {quote(platform)} {quote(programs)}\n"
                    "@{selected=$selected;step=$result.prerequisites.discovery_step;"
                    "legacy_failed=$legacyFailed} | ConvertTo-Json\n",
                    encoding="utf-8",
                )
                child = subprocess.run(
                    ["pwsh", "-NoProfile", "-NonInteractive", "-File", str(harness)],
                    capture_output=True, timeout=30, check=False,
                )
                self.assertEqual(child.returncode, 0, child.stderr)
                document = json.loads(child.stdout.decode("utf-8-sig"))
                expected = (programs / "Windows Defender/MpCmdRun.exe"
                            if selected == "fallback" else
                            platform / selected / "MpCmdRun.exe" if selected else None)
                if expected is None:
                    self.assertIsNone(document["selected"])
                else:
                    self.assertTrue(Path(document["selected"]).samefile(expected))
                self.assertEqual(document["step"], "complete")
                self.assertEqual(document["legacy_failed"],
                                 any(name in ("cache", "private-token") for name in directories))

    @unittest.skipUnless(shutil.which("pwsh"), "PowerShell is unavailable")
    def test_powershell_preflight_failures_preserve_safe_diagnostics_without_scans(self):
        scanner = release.REPO / "skill/tools/scan_release_windows.ps1"
        fixtures = (
            ("status-command-unavailable", "$null", "$null"),
            ("status-query-failed", "@{Name='Get-MpComputerStatus'}",
             "throw 'private-token-and-local-path'"),
            ("status-metadata-invalid", "@{Name='Get-MpComputerStatus'}",
             "[pscustomobject]@{AntivirusEnabled='private-token-and-local-path'}"),
            ("antivirus-disabled", "@{Name='Get-MpComputerStatus'}",
             "[pscustomobject]@{AntivirusEnabled=$false;AMServiceEnabled=$true;AMRunningMode='Normal'}"),
            ("service-disabled", "@{Name='Get-MpComputerStatus'}",
             "[pscustomobject]@{AntivirusEnabled=$true;AMServiceEnabled=$false;AMRunningMode='Normal'}"),
            ("running-mode-not-normal", "@{Name='Get-MpComputerStatus'}",
             "[pscustomobject]@{AntivirusEnabled=$true;AMServiceEnabled=$true;AMRunningMode='Passive Mode'}"),
            ("running-mode-not-normal", "@{Name='Get-MpComputerStatus'}",
             "[pscustomobject]@{AntivirusEnabled=$true;AMServiceEnabled=$true;AMRunningMode='private-token-and-local-path'}"),
            ("scanner-discovery-failed", "@{Name='Get-MpComputerStatus'}",
             "[pscustomobject]@{AntivirusEnabled=$true;AMServiceEnabled=$true;AMRunningMode='Normal'}",
             "function Test-Path { param($LiteralPath,$PathType); $true }\n"
             "function Get-ChildItem { throw 'private-token-and-local-path' }\n"),
        )
        for fixture in fixtures:
            expected, command, status, *extra = fixture
            overrides = extra[0] if extra else ""
            with self.subTest(expected=expected), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                report = root / "report.json"
                (root / "manifest.json").write_text(json.dumps({
                    "schema": 1, "binding": {}, "files": [],
                }))
                quote = lambda path: "'" + str(path).replace("'", "''") + "'"
                harness = root / "preflight-test.ps1"
                harness.write_text(
                    f"function Get-Command {{ param($Name, $ErrorAction); {command} }}\n"
                    f"function Get-MpComputerStatus {{ {status} }}\n"
                    "function Start-Sleep { param($Seconds) }\n"
                    "function Update-MpSignature { throw 'must-not-update-or-scan' }\n"
                    f"{overrides}"
                    f"& {quote(scanner)} -ScanRoot {quote(root)} -Report {quote(report)}\n"
                    "exit $LASTEXITCODE\n",
                    encoding="utf-8",
                )
                child = subprocess.run(
                    ["pwsh", "-NoProfile", "-NonInteractive", "-File", str(harness)],
                    capture_output=True, timeout=30, check=False,
                )
                self.assertNotEqual(child.returncode, 0)
                document = json.loads(report.read_text(encoding="utf-8-sig"))
                self.assertEqual(document["status"], "BLOCKED")
                self.assertEqual(document["failed_stage"], "defender-prerequisites")
                self.assertEqual(document["failure_code"], expected)
                self.assertEqual(document["scans"], [])
                self.assertIsNone(document["engine"])
                self.assertNotIn("private-token", json.dumps(document))
                self.assertNotIn(b"private-token", child.stdout + child.stderr)
                self.assertNotIn("must-not-update-or-scan", json.dumps(document))
                if expected == "running-mode-not-normal" and "private-token" in status:
                    self.assertEqual(document["prerequisites"]["running_mode"], "Other")
                if expected == "scanner-discovery-failed":
                    self.assertEqual(document["prerequisites"]["discovery_step"],
                                     "enumerate-platform")


class AntivirusArtifactTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.candidate = self.root / "candidate"
        self.candidate.mkdir()
        self.archive = self.candidate / "candidate.tgz"
        self.files = expected_files()
        with tarfile.open(self.archive, "w:gz") as archive:
            for name, data in self.files.items():
                member = tarfile.TarInfo(name)
                member.size = len(data)
                member.mode = 0o644
                archive.addfile(member, io.BytesIO(data))
        version = json.loads(self.files["package/package.json"])["version"]
        self.env = {
            "EXPECTED_VERSION": version, "PUBLISH_REQUESTED": "false",
            "GITHUB_SHA": "b" * 40, "GITHUB_REPOSITORY": release.REPOSITORY,
            "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ID": "123",
            "GITHUB_RUN_ATTEMPT": "1",
        }
        record = release.archive_record(self.archive, self.env)
        (self.candidate / "record.json").write_text(json.dumps(record))
        plugin_package(self.candidate / "plugin.zip")
        self.work = self.root / "scan"
        self.report = self.root / "report.json"

    def test_prepare_materializes_only_audited_files_and_records_every_hash(self):
        manifest = antivirus.prepare(self.candidate, self.work, self.env)
        self.assertEqual(manifest["binding"]["run_id"], "123")
        self.assertGreater(len(manifest["files"]), len(self.files))
        self.assertEqual({
            entry["path"] for entry in manifest["files"]
            if entry["path"].startswith("archives/")
        }, {"archives/candidate.tgz", "archives/plugin.zip"})
        for entry in manifest["files"]:
            data = (self.work / entry["path"]).read_bytes()
            self.assertEqual(antivirus.digest(data), entry["sha256"])
            self.assertEqual(len(data), entry["size"])
        with self.assertRaises(FileExistsError):
            antivirus.prepare(self.candidate, self.work, self.env)

    def test_plugin_traversal_extra_changed_and_duplicate_entries_are_rejected(self):
        archive = self.candidate / "plugin.zip"
        original = archive.read_bytes()
        for mode in ("extra", "duplicate", "changed"):
            archive.write_bytes(original)
            if mode == "changed":
                with zipfile.ZipFile(io.BytesIO(original)) as package:
                    members = {name: package.read(name) for name in package.namelist()}
                members[next(iter(members))] = b"changed"
                with zipfile.ZipFile(archive, "w") as package:
                    for name, data in members.items():
                        package.writestr(name, data)
            else:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", UserWarning)
                    with zipfile.ZipFile(archive, "a") as package:
                        name = "../escape" if mode == "extra" else package.namelist()[0]
                        package.writestr(name, b"changed")
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                antivirus.artifacts(self.candidate, self.env)
        self.assertFalse(self.work.exists())

    def test_different_run_and_changed_npm_bytes_are_rejected(self):
        with self.assertRaises(ValueError):
            antivirus.artifacts(self.candidate, {**self.env, "GITHUB_RUN_ID": "456"})
        self.archive.write_bytes(self.archive.read_bytes() + b"changed")
        with self.assertRaises(ValueError):
            antivirus.artifacts(self.candidate, self.env)

    def test_non_windows_never_runs_or_simulates_defender(self):
        runner = Mock()
        with self.assertRaisesRegex(ValueError, "requires Windows"):
            antivirus.scan(self.candidate, self.work, self.report, self.env,
                           runner=runner, platform="linux")
        runner.assert_not_called()
        self.assertFalse(self.work.exists())

    def test_mock_process_failure_cannot_claim_antivirus_success(self):
        runner = Mock(return_value=subprocess.CompletedProcess(
            [], 2, b"sensitive scanner output", b"private failure",
        ))
        with self.assertRaisesRegex(ValueError, "scan failed") as caught:
            antivirus.scan(self.candidate, self.work, self.report, self.env,
                           runner=runner, platform="win32")
        self.assertNotIn("sensitive", str(caught.exception))
        self.assertNotIn("private", str(caught.exception))
        self.assertNotIn("Bypass", runner.call_args.args[0])
        self.assertFalse(self.report.exists())

    def test_mock_failure_preserves_only_the_fixed_prerequisite_code(self):
        def runner(command, **kwargs):
            self.report.write_text(json.dumps({
                "status": "BLOCKED", "failure_code": "antivirus-disabled",
                "error": "private-token-and-local-path",
            }))
            return subprocess.CompletedProcess(command, 1, b"private-token", b"private-token")

        with self.assertRaisesRegex(antivirus.ScanBlocked, "antivirus-disabled") as caught:
            antivirus.scan(self.candidate, self.work, self.report, self.env,
                           runner=runner, platform="win32")
        self.assertNotIn("private-token", str(caught.exception))

    def test_mock_success_without_report_is_not_accepted(self):
        runner = Mock(return_value=subprocess.CompletedProcess([], 0, b"", b""))
        with self.assertRaises(FileNotFoundError):
            antivirus.scan(self.candidate, self.work, self.report, self.env,
                           runner=runner, platform="win32")

    def test_existing_report_is_not_reused(self):
        self.report.write_text("{}")
        runner = Mock()
        with self.assertRaisesRegex(ValueError, "fresh scan report"):
            antivirus.scan(self.candidate, self.work, self.report, self.env,
                           runner=runner, platform="win32")
        runner.assert_not_called()

    def test_mock_report_must_still_bind_to_the_same_bytes(self):
        manifest, _ = antivirus.artifacts(self.candidate, self.env)
        document = passing_report(manifest)
        document["manifest"]["binding"]["run_id"] = "different-run"

        def runner(*args, **kwargs):
            self.report.write_text(json.dumps(document))
            return subprocess.CompletedProcess([], 0, b"", b"")

        with self.assertRaisesRegex(ValueError, "other bytes/run"):
            antivirus.scan(self.candidate, self.work, self.report, self.env,
                           runner=runner, platform="win32")

    def test_mock_transport_accepts_only_complete_bound_evidence(self):
        manifest, _ = antivirus.artifacts(self.candidate, self.env)

        def runner(command, **kwargs):
            self.assertEqual(command[0:4], ["pwsh", "-NoProfile", "-NonInteractive", "-File"])
            self.assertEqual(kwargs["timeout"], 1250)
            self.report.write_text(json.dumps(passing_report(manifest)))
            return subprocess.CompletedProcess(command, 0, b"", b"")

        antivirus.scan(self.candidate, self.work, self.report, self.env,
                       runner=runner, platform="win32")


class AntivirusWorkflowTests(unittest.TestCase):
    def test_publishing_depends_on_explicit_same_run_antivirus_verification(self):
        workflow = (release.REPO / ".github/workflows/publish-npm.yml").read_text()
        self.assertIn("needs: [candidate, antivirus]", workflow)
        self.assertIn("runs-on: ${{ vars.NPM_ANTIVIRUS_RUNNER || 'windows-latest' }}", workflow)
        self.assertIn("antivirus_release.py scan", workflow)
        self.assertIn("if: runner.environment == 'github-hosted'", workflow)
        self.assertIn("run: ./skill/tools/prepare_defender_windows.ps1", workflow)
        self.assertIn("if: ${{ !cancelled() }}", workflow)
        self.assertNotIn("continue-on-error", workflow)
        self.assertIn("antivirus_release.py verify", workflow)
        self.assertIn("name: npm-antivirus", workflow)
        self.assertLess(workflow.index("antivirus_release.py verify"),
                        workflow.index("run: npm publish "))
        self.assertEqual(workflow.count("id-token: write"), 1)
        self.assertNotIn("continue-on-error", workflow)
        scanner = (release.REPO / "skill/tools/scan_release_windows.ps1").read_text()
        self.assertIn("-DisableRemediation", scanner)
        self.assertNotIn("-ReturnHR", scanner)
        self.assertNotIn("Set-MpPreference", scanner)
        self.assertNotIn("-ExecutionPolicy", scanner)
        self.assertNotIn("Add-MpPreference", scanner)
        self.assertNotIn("Start-Service", scanner)
        self.assertNotIn("Set-Service", scanner)


if __name__ == "__main__":
    unittest.main()
