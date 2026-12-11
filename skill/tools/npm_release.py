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
import time

from audit_npm_package import REPO, audit


PACKAGE = "@oneprolabs/hyperbdr-workflow"
REGISTRY = "https://registry.npmjs.org/"
REPOSITORY = "oneprolabs/hyperbdrctl"
VERSION = r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)"
REGISTRY_WAIT_SECONDS = 360
REGISTRY_POLL_SECONDS = 15
REGISTRY_QUERY_SECONDS = 30


class RegistryUnavailable(ValueError):
    """A read-only query failed with a recognized temporary condition."""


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
                and rule.get("reviewers")):
            return
    raise ValueError("npm-release requires at least one required reviewer")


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
        "promotion_tag": "latest",
        "registry": REGISTRY,
        "audit": result,
        "provider_clearance": False,
        "publication_authorized": False,
    }


def verify_record(archive, record, env):
    if archive_record(archive, env) != record:
        raise ValueError("Candidate record differs from exact source/archive/run")


def npm_view(spec, *fields, timeout=90, fresh=False):
    command = ["npm", "view", spec, *fields, "--json", "--registry=" + REGISTRY]
    if fresh:
        command.extend(["--prefer-online", "--fetch-retries=0"])
    result = subprocess.run(
        command, capture_output=True, timeout=timeout, check=False,
    )
    try:
        document = json.loads(result.stdout)
    except (ValueError, UnicodeError):
        raise ValueError("Invalid registry response; do not retry publication") from None
    if result.returncode:
        # Do not echo child output: it may contain account or credential details.
        error = document.get("error") if isinstance(document, dict) else None
        code = error.get("code") if isinstance(error, dict) else None
        if isinstance(code, str) and code in {
            "E404", "ETARGET", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT",
            "ESOCKETTIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EPIPE",
            "E500", "E502", "E503", "E504",
        }:
            raise RegistryUnavailable("Temporary registry unavailability")
        raise ValueError("Read-only registry verification failed; do not retry publication")
    return document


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


def stable_version(version):
    if not isinstance(version, str) or not re.fullmatch(VERSION, version):
        raise ValueError("Unexpected latest version; inspect registry read-only")
    return tuple(int(part) for part in version.split("."))


def require_safe_latest(record, latest):
    # The original empty package used this placeholder before stable releases.
    if latest is None or latest == "0.0.0-stage":
        return
    if stable_version(latest) > stable_version(record["version"]):
        raise ValueError("A newer latest exists; refusing to downgrade")


def wait_for_registry(record, *, latest=False):
    deadline = time.monotonic() + REGISTRY_WAIT_SECONDS
    attempt = 0
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise ValueError(
                "Registry visibility deadline exceeded; publication or tag change may "
                "already have succeeded. Check registry read-only; do not retry publication"
            )
        attempt += 1
        try:
            document = npm_view(
                PACKAGE + "@" + ("latest" if latest else record["version"]),
                "version", "dist.integrity",
                timeout=min(REGISTRY_QUERY_SECONDS, remaining), fresh=True,
            )
            if latest and isinstance(document, dict):
                visible = document.get("version")
                if isinstance(visible, str) and visible != record["version"]:
                    require_safe_latest(record, visible)
                    raise RegistryUnavailable("Latest tag is not yet visible")
        except (RegistryUnavailable, subprocess.TimeoutExpired):
            print(f"Registry query {attempt} temporarily unavailable; waiting read-only",
                  flush=True)
            time.sleep(min(REGISTRY_POLL_SECONDS, max(0, deadline - time.monotonic())))
            continue
        verify_registry(record, document)
        print(("Latest tag" if latest else "Published version")
              + " and integrity verified", flush=True)
        return


def promote_latest(record):
    wait_for_registry(record)
    tags = npm_view(PACKAGE, "dist-tags", timeout=REGISTRY_QUERY_SECONDS, fresh=True)
    if not isinstance(tags, dict) or not all(
        isinstance(tag, str) and isinstance(version, str)
        for tag, version in tags.items()
    ):
        raise ValueError("Unexpected registry dist-tags; refusing promotion")
    require_safe_latest(record, tags.get("latest"))
    if tags.get("latest") != record["version"]:
        # Never retry a write: even a timeout may have changed the registry.
        try:
            result = subprocess.run(
                ["npm", "dist-tag", "add", PACKAGE + "@" + record["version"],
                 "latest", "--registry=" + REGISTRY, "--fetch-retries=0"],
                capture_output=True, timeout=90, check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            raise ValueError(
                "Latest promotion could not be confirmed; inspect dist-tags read-only. "
                "Do not rerun publication"
            ) from None
        if result.returncode:
            raise ValueError(
                "Latest promotion failed or is uncertain; inspect dist-tags read-only "
                "and Trusted Publisher Allow npm dist-tag. Do not rerun publication"
            )
    wait_for_registry(record, latest=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=(
        "validate", "environment", "record", "verify", "unused", "registry", "promote",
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
            if args.command in ("unused", "registry", "promote"):
                if not request(os.environ)[1]:
                    raise ValueError("Registry publication checks require explicit publish mode")
                if args.command == "unused":
                    require_unused_version(record["version"], npm_view(PACKAGE, "versions"))
                elif args.command == "promote":
                    promote_latest(record)
                else:
                    wait_for_registry(record)
    except (ValueError, OSError, KeyError, TypeError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"Release check failed: {error}\n")


if __name__ == "__main__":
    main()
