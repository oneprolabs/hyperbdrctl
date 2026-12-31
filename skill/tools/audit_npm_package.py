#!/usr/bin/env python3
"""Audit an npm tarball against canonical local sources without extracting it."""

import argparse
import hashlib
import ipaddress
import json
from pathlib import Path, PurePosixPath
import re
import tarfile

from workflow_plugin import PLUGIN, REPO, validate, validate_english_text


def digest(data):
    return hashlib.sha256(data).hexdigest()


def expected_files():
    source = REPO / "skill" / "npm"
    expected = {
        "package/" + name: (source / name).read_bytes()
        for name in ("package.json", "README.md", "bin/hyperbdr-workflow.js",
                     "lib/installer.js", "lib/host-context.js", "lib/guidance-launcher.js")
    }
    expected["package/LICENSE"] = (PLUGIN / "LICENSE").read_bytes()
    files = {}
    for file in validate():
        if file.name.endswith(".test.js"):
            continue
        relative = file.relative_to(PLUGIN).as_posix()
        data = file.read_bytes()
        expected["package/payload/plugin/" + relative] = data
        files[relative] = digest(data)
    expected["package/payload/integrity.json"] = (
        json.dumps(files, indent=2) + "\n"
    ).encode()
    return expected


def scan_text(name, data):
    text = data.decode("utf-8")
    validate_english_text(name, "archive entry name")
    validate_english_text(text, name)
    # Findings report categories and filenames only, never matched values.
    patterns = {
        "private-key": r"-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----",
        "github-token": r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b",
        "npm-token": r"\bnpm_[A-Za-z0-9]{20,}\b",
        "agent-token": r"\bsl_agent_[A-Za-z0-9_-]{20,}",
        "aws-access-key": r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
        "jwt": r"\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b",
        "local-home": r"(?:/root/|/home/[A-Za-z0-9_.-]+/|[A-Za-z]:\\Users\\[^\\\s]+\\)",
        "credential-url": r"https?://[^/\s:@]+:[^/\s@]+@",
    }
    findings = [category for category, pattern in patterns.items() if re.search(pattern, text)]
    for candidate in re.findall(r"(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])", text):
        try:
            address = ipaddress.ip_address(candidate)
        except ValueError:
            continue
        if any(address in network for network in PRIVATE_NETWORKS):
            findings.append("private-network-address")
            break
    if findings:
        raise ValueError(f"Sensitive-data indicator in {name}: {', '.join(findings)}")


PRIVATE_NETWORKS = tuple(ipaddress.ip_network(value) for value in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10",
))


def audit(archive, expected=None):
    expected = expected_files() if expected is None else expected
    actual = {}
    with tarfile.open(archive, "r:gz") as package:
        for member in package:
            name = member.name
            path = PurePosixPath(name)
            if (path.is_absolute() or ".." in path.parts or "\\" in name
                    or path.as_posix() != name or name in actual):
                raise ValueError("Unsafe or duplicate archive entry")
            if not member.isfile() or member.mode & 0o7022:
                raise ValueError(f"Unsafe archive type or mode: {name}")
            if name not in expected:
                raise ValueError(f"Unexpected archive file: {name}")
            if member.size > 4 * 1024 * 1024:
                raise ValueError(f"Oversized archive file: {name}")
            data = package.extractfile(member).read()
            scan_text(name, data)
            actual[name] = data
    if actual.keys() != expected.keys():
        raise ValueError("Archive file set differs from canonical source inventory")
    for name, data in actual.items():
        if name.endswith("/payload/integrity.json"):
            if json.loads(data) != json.loads(expected[name]):
                raise ValueError("Payload integrity index differs from canonical source")
        elif data != expected[name]:
            raise ValueError(f"Archive content differs from canonical source: {name}")
    metadata = json.loads(actual["package/package.json"])
    if set(metadata.get("scripts", {})) - {"prepack", "pretest", "test"}:
        raise ValueError("Unexpected package lifecycle script")
    if metadata.get("dependencies") or metadata.get("optionalDependencies"):
        raise ValueError("Unexpected runtime dependencies")
    manifest = json.loads(actual["package/payload/plugin/.codex-plugin/plugin.json"])
    if metadata["version"] != manifest["version"]:
        raise ValueError("Installer and plugin versions differ")
    if metadata.get("publishConfig") != {"access": "public"}:
        raise ValueError("Unexpected publication configuration")
    return {
        "passed": True,
        "name": metadata["name"],
        "version": metadata["version"],
        "files": len(actual),
        "sha256": digest(Path(archive).read_bytes()),
        "sourceMatched": True,
        "englishOnly": True,
        "runtimeDependencies": 0,
        "limitations": [
            "Pattern scanning cannot prove absence of all secrets.",
            "Registry rights, native-host acceptance and publication are separate gates.",
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(audit(args.archive), indent=2))
    except (ValueError, OSError, KeyError, tarfile.TarError) as error:
        parser.exit(1, f"Audit failed: {error}\n")


if __name__ == "__main__":
    main()
