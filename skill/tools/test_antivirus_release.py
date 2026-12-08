import copy
from datetime import datetime, timedelta, timezone
import io
import json
from pathlib import Path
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
        self.assertIn("runs-on: windows-latest", workflow)
        self.assertIn("antivirus_release.py scan", workflow)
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


if __name__ == "__main__":
    unittest.main()
