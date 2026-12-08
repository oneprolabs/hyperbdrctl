#!/usr/bin/env python3
"""Fail-closed checks for automatic candidates and manual npm publication."""

import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

from audit_npm_package import REPO, audit


PACKAGE = "@oneprolabs/hyperbdr-workflow"
REGISTRY = "https://registry.npmjs.org/"
REPOSITORY = "oneprolabs/hyperbdrctl"
VERSION = r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)"


def request(env):
    version = env.get("EXPECTED_VERSION", "")
    if env.get("GITHUB_EVENT_NAME") == "push":
        if (env.get("GITHUB_REPOSITORY") != REPOSITORY
                or env.get("GITHUB_REF") != "refs/heads/main"):
            raise ValueError("Automatic candidates require canonical main")
        if (env.get("PUBLISH_REQUESTED") != "false"
                or env.get("APPROVED_SHA256", "") or version):
            raise ValueError("Automatic candidates cannot accept publication inputs")
        version = json.loads((REPO / "skill/npm/package.json").read_text())["version"]
    if not re.fullmatch(VERSION, version):
        raise ValueError("Expected version must be an exact stable numeric version")
    if env.get("PUBLISH_REQUESTED") not in ("true", "false"):
        raise ValueError("Explicit publication mode is required")
    publishing = env["PUBLISH_REQUESTED"] == "true"
    approved = env.get("APPROVED_SHA256", "")
    if approved and not re.fullmatch(r"[0-9a-f]{64}", approved):
        raise ValueError("Approved SHA-256 must be 64 lowercase hexadecimal characters")
    if not re.fullmatch(r"[0-9a-f]{40}", env.get("GITHUB_SHA", "")):
        raise ValueError("A full source commit is required")
    if publishing:
        if (env.get("GITHUB_REPOSITORY") != REPOSITORY
                or env.get("GITHUB_REF") != "refs/heads/main"
                or env.get("GITHUB_EVENT_NAME") != "workflow_dispatch"):
            raise ValueError("Publication requires a manual run on canonical main")
        if env.get("NPM_PUBLISH_ENABLED") != "true":
            raise ValueError("Administrator publication enablement is missing")
        if not approved:
            raise ValueError("Publication requires the reviewed archive SHA-256")
        if version == "0.1.0":
            raise ValueError("Previously published 0.1.0 must not be reused")
    return version, publishing, approved


def validate_source(env):
    version, publishing, approved = request(env)
    metadata = json.loads((REPO / "skill/npm/package.json").read_text())
    plugin = json.loads((
        REPO / "skill/hyperbdr-workflow-plugin/.codex-plugin/plugin.json"
    ).read_text())
    if metadata["name"] != PACKAGE or metadata["version"] != version:
        raise ValueError("Requested package/version differs from source")
    if plugin["version"] != version:
        raise ValueError("Plugin and npm versions differ")
    return version, publishing, approved


def environment_protected(document):
    for rule in document.get("protection_rules", []):
        if (rule.get("type") == "required_reviewers"
                and rule.get("prevent_self_review") is True
                and rule.get("reviewers")):
            return
    raise ValueError("npm-release requires reviewers and prevention of self-review")


def archive_record(archive, env):
    version, _, approved = validate_source(env)
    result = audit(archive)
    if result["name"] != PACKAGE or result["version"] != version:
        raise ValueError("Archive identity differs from request")
    if approved and result["sha256"] != approved:
        raise ValueError("Archive SHA-256 differs from explicit approval")
    data = Path(archive).read_bytes()
    return {
        "name": PACKAGE,
        "version": version,
        "sha256": result["sha256"],
        "integrity": "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode(),
        "commit": env["GITHUB_SHA"],
        "repository": env["GITHUB_REPOSITORY"],
        "ref": env["GITHUB_REF"],
        "run_id": env["GITHUB_RUN_ID"],
        "run_attempt": env["GITHUB_RUN_ATTEMPT"],
        "tag": "next",
        "registry": REGISTRY,
        "audit": result,
        "provider_clearance": False,
        "publication_authorized": False,
    }


def verify_record(archive, record, env):
    if archive_record(archive, env) != record:
        raise ValueError("Candidate record differs from exact source/archive/run")


def npm_view(spec, *fields):
    result = subprocess.run(
        ["npm", "view", spec, *fields, "--json", "--registry=" + REGISTRY],
        capture_output=True, timeout=90, check=False,
    )
    if result.returncode:
        # Do not echo child output: it may contain account or credential details.
        raise ValueError("Read-only registry verification failed; do not retry publication")
    return json.loads(result.stdout)


def require_unused_version(version, versions):
    if isinstance(versions, str):
        versions = [versions]
    if not isinstance(versions, list) or not all(isinstance(item, str) for item in versions):
        raise ValueError("Unexpected registry version inventory")
    if version in versions:
        raise ValueError("Version already exists; never republish or overwrite")


def verify_registry(record, document):
    if (not isinstance(document, dict)
            or document.get("version") != record["version"]
            or document.get("dist.integrity") != record["integrity"]):
        raise ValueError("Published integrity differs; stop promotion, do not republish")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=(
        "validate", "environment", "record", "verify", "unused", "registry",
    ))
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--record", type=Path)
    parser.add_argument("--environment", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "environment":
            environment_protected(json.loads(args.environment.read_text()))
        elif args.command == "validate":
            validate_source(os.environ)
        elif args.command == "record":
            record = archive_record(args.archive, os.environ)
            args.record.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
            print(json.dumps(record, indent=2))
        else:
            record = json.loads(args.record.read_text())
            verify_record(args.archive, record, os.environ)
            if args.command in ("unused", "registry"):
                if not request(os.environ)[1]:
                    raise ValueError("Registry publication checks require explicit publish mode")
                if args.command == "unused":
                    require_unused_version(record["version"], npm_view(PACKAGE, "versions"))
                else:
                    verify_registry(record, npm_view(
                        PACKAGE + "@" + record["version"], "version", "dist.integrity",
                    ))
    except (ValueError, OSError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"Release check failed: {error}\n")


if __name__ == "__main__":
    main()
