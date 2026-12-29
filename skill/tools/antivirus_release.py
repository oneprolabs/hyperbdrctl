#!/usr/bin/env python3
"""Bind explicit Windows Defender evidence to the exact release artifacts."""

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import zipfile

from npm_release import REPO, verify_record
from workflow_plugin import PLUGIN, validate


FAILURE_CODES = frozenset((
    "input-validation-failed", "status-command-unavailable", "status-query-failed",
    "status-metadata-invalid", "readiness-timeout",
    "antivirus-disabled", "service-disabled", "running-mode-not-normal",
    "scanner-discovery-failed", "scanner-missing", "scanner-signature-query-failed",
    "scanner-signature-invalid", "signature-update-failed", "updated-status-query-failed",
    "signature-metadata-invalid", "signatures-stale", "scan-failed", "scan-timeout",
    "scan-nonzero", "post-scan-input-changed",
))


class ScanBlocked(ValueError):
    """Only a fixed, allowlisted failure code may reach console output."""


def blocked_report(report):
    try:
        path = Path(report)
        if path.stat().st_size > 1024 * 1024:
            return {}
        document = json.loads(path.read_text(encoding="utf-8-sig"))
        code = document.get("failure_code")
        if (document.get("status") == "BLOCKED"
                and isinstance(code, str) and code in FAILURE_CODES):
            return document
    except (OSError, ValueError, AttributeError):
        pass
    return {}


def failure_code(report):
    return blocked_report(report).get("failure_code", "scan-failed")


def failure_summary(report):
    document = blocked_report(report)
    code = document.get("failure_code", "scan-failed")
    if code != "signature-update-failed":
        return code
    update = document.get("signature_update")
    if not isinstance(update, dict):
        return code
    attempts = update.get("attempts")
    if not isinstance(attempts, list) or not 1 <= len(attempts) <= 3:
        return code
    summary = [code, f"attempts={len(attempts)}"]
    for index, entry in enumerate(attempts, 1):
        if not isinstance(entry, dict):
            continue
        hresults = entry.get("hresults")
        if (isinstance(hresults, list) and 1 <= len(hresults) <= 4
                and all(isinstance(value, str) and re.fullmatch(r"0x[0-9A-F]{8}", value)
                        for value in hresults)):
            summary.append(f"attempt{index}_hresults=" + ",".join(hresults))
    return "; ".join(summary)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def artifacts(directory, env):
    directory = Path(directory)
    archive = directory / "candidate.tgz"
    record = json.loads((directory / "record.json").read_text(encoding="utf-8"))
    verify_record(archive, record, env)
    data = archive.read_bytes()
    if digest(data) != record["sha256"]:
        raise ValueError("Candidate archive changed after source audit")
    files = {"archives/candidate.tgz": data}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as package:
        for member in package:
            # verify_record already audited every member against canonical source.
            files["expanded/npm/" + member.name] = package.extractfile(member).read()

    plugin = directory / "plugin.zip"
    plugin_data = plugin.read_bytes()
    expected = {
        PLUGIN.name + "/" + file.relative_to(PLUGIN).as_posix(): file.read_bytes()
        for file in validate() if not file.name.endswith(".test.js")
    }
    with zipfile.ZipFile(io.BytesIO(plugin_data)) as package:
        if (len(package.infolist()) != len(expected)
                or set(package.namelist()) != expected.keys()):
            raise ValueError("Plugin archive inventory differs from canonical source")
        for member in package.infolist():
            if (member.filename not in expected or member.is_dir()
                    or (member.external_attr >> 16) & 0o170000 != 0o100000
                    or member.file_size != len(expected[member.filename])
                    or member.file_size > 4 * 1024 * 1024):
                raise ValueError("Unexpected plugin archive member")
            if package.read(member) != expected[member.filename]:
                raise ValueError("Plugin archive content differs from canonical source")
    files["archives/plugin.zip"] = plugin_data
    for name, data in expected.items():
        files["expanded/plugin/" + name] = data
    manifest = {
        "schema": 1,
        "binding": {
            key: record[key] for key in (
                "commit", "repository", "ref", "run_id", "run_attempt", "version",
            )
        },
        "files": [
            {"path": name, "sha256": digest(data), "size": len(data)}
            for name, data in sorted(files.items())
        ],
    }
    return manifest, files


def prepare(directory, work, env):
    manifest, files = artifacts(directory, env)
    work = Path(work)
    work.mkdir(parents=True, exist_ok=False)
    for name, data in files.items():
        target = work / name
        if not target.resolve().is_relative_to(work.resolve()):
            raise ValueError("Scan input escapes the isolated work directory")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    (work / "manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8",
    )
    return manifest


def verify_report(document, manifest, now=None):
    now = now or datetime.now(timezone.utc)
    if (type(document.get("schema")) is not int or document["schema"] != 1
            or document.get("status") != "PASS"
            or document.get("manifest") != manifest
            or document.get("hashes_unchanged") is not True):
        raise ValueError("Antivirus report is missing, failed, or bound to other bytes/run")
    engine = document.get("engine", {})
    if (engine.get("name") != "Microsoft Defender Antivirus"
            or engine.get("authenticode_status") != "Valid"
            or engine.get("microsoft_signed") is not True
            or engine.get("antivirus_enabled") is not True
            or engine.get("service_enabled") is not True
            or engine.get("running_mode") != "Normal"):
        raise ValueError("A working Microsoft-signed Defender engine is required")
    for name in ("platform_version", "engine_version", "signature_version"):
        if not isinstance(engine.get(name), str) or not engine[name].strip():
            raise ValueError("Antivirus engine/signature versions are missing")
    updated = datetime.fromisoformat(engine["signature_updated_at"].replace("Z", "+00:00"))
    completed = datetime.fromisoformat(document["completed_at"].replace("Z", "+00:00"))
    if (updated.tzinfo is None or completed.tzinfo is None
            or not -timedelta(minutes=5) <= now - updated <= timedelta(hours=24)
            or not -timedelta(minutes=5) <= now - completed <= timedelta(hours=24)):
        raise ValueError("Antivirus evidence or signatures are stale")
    scans = document.get("scans", [])
    if len(scans) != 2 or {item.get("target") for item in scans} != {"archives", "expanded"}:
        raise ValueError("Both archives and expanded payloads must be scanned")
    for scan in scans:
        if (type(scan.get("exit_code")) is not int or scan["exit_code"] != 0
                or scan.get("remediation_disabled") is not True
                or scan.get("timed_out") is not False):
            raise ValueError("Antivirus detection, error, timeout or unsafe scan mode")


def scan(directory, work, report, env, runner=subprocess.run, platform=sys.platform):
    if platform != "win32":
        raise ValueError("Actual Defender scanning requires Windows; never substitute mocks")
    if Path(report).exists():
        raise ValueError("A fresh scan report is required; do not reuse existing evidence")
    manifest = prepare(directory, work, env)
    Path(report).parent.mkdir(parents=True, exist_ok=True)
    result = runner([
        "pwsh", "-NoProfile", "-NonInteractive", "-File",
        str(REPO / "skill/tools/scan_release_windows.ps1"),
        "-ScanRoot", str(Path(work).resolve()),
        "-Report", str(Path(report).resolve()),
    ], capture_output=True, timeout=1250, check=False)
    if result.returncode:
        raise ScanBlocked(
            f"Defender scan failed or was unavailable: {failure_summary(report)}",
        )
    verify_report(json.loads(Path(report).read_text(encoding="utf-8-sig")), manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("scan", "verify"))
    parser.add_argument("--candidate", required=True, type=Path)
    parser.add_argument("--work", type=Path)
    parser.add_argument("--report", required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.command == "scan":
            if args.work is None:
                raise ValueError("An isolated new scan directory is required")
            scan(args.candidate, args.work, args.report, os.environ)
        else:
            manifest, _ = artifacts(args.candidate, os.environ)
            verify_report(
                json.loads(args.report.read_text(encoding="utf-8-sig")), manifest,
            )
        print("Exact-artifact antivirus evidence verified; not provider clearance.")
    except ScanBlocked as error:
        parser.exit(1, f"Antivirus release gate blocked ({error}).\n")
    except (ValueError, OSError, KeyError, TypeError, AttributeError,
            tarfile.TarError, zipfile.BadZipFile, subprocess.TimeoutExpired) as error:
        # Never echo scanner output or local paths/credentials from exceptions.
        parser.exit(1, f"Antivirus release gate blocked ({type(error).__name__}).\n")


if __name__ == "__main__":
    main()
