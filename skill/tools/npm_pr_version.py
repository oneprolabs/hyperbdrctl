#!/usr/bin/env python3
"""Align plugin PR versions with the current unpublished release cycle."""

import argparse
import base64
import json
import os
from pathlib import Path
import re
import subprocess

from npm_release import PACKAGE, REPOSITORY, VERSION, npm_view


MANIFESTS = {
    "skill/npm/package.json": PACKAGE,
    "skill/hyperbdr-workflow-plugin/.codex-plugin/plugin.json": "hyperbdr-workflow-plugin",
}
PREFIXES = ("skill/npm/", "skill/hyperbdr-workflow-plugin/")
SHA = r"[0-9a-f]{40}"
REPO_NAME = r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+"


def version_tuple(value):
    if not isinstance(value, str) or not re.fullmatch(VERSION, value):
        raise ValueError("Manifests require exact stable versions")
    return tuple(int(part) for part in value.split("."))


def cycle_version(base, head, versions):
    base_tuple, head_tuple = version_tuple(base), version_tuple(head)
    if isinstance(versions, str):
        versions = [versions]
    if (not isinstance(versions, list) or not versions
            or not all(isinstance(value, str) for value in versions)):
        raise ValueError("Unexpected published version inventory")
    published = [version_tuple(value) for value in versions
                 if re.fullmatch(VERSION, value)]
    if not published:
        if versions != ["0.0.0-stage"]:
            raise ValueError("No recognizable stable publication history")
        floor = base_tuple
    else:
        latest = max(published)
        floor = max(base_tuple, (latest[0], latest[1], latest[2] + 1))
    # Preserve an intentional larger, unpublished minor/major version.
    return ".".join(map(str, max(floor, head_tuple)))


def repository(value):
    if not isinstance(value, str) or not re.fullmatch(REPO_NAME, value):
        raise ValueError("Invalid repository identity")
    return value


def api(endpoint, payload=None, *, write=False):
    token = os.environ.get("VERSION_WRITE_TOKEN" if write else "GH_TOKEN", "")
    if not token:
        raise ValueError("GitHub API credential is unavailable")
    env = {"PATH": os.environ.get("PATH", ""), "GH_TOKEN": token,
           "GH_HOST": "github.com", "GH_PROMPT_DISABLED": "1"}
    command = ["gh", "api", "--hostname", "github.com", endpoint]
    if payload is not None:
        command.extend(["--method", "POST", "--input", "-"])
    try:
        result = subprocess.run(
            command, input=json.dumps(payload).encode() if payload is not None else None,
            capture_output=True, timeout=45, check=False, env=env,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise ValueError("GitHub API unavailable; inspect the branch before retrying") from None
    if result.returncode:
        raise ValueError("GitHub API rejected request; check App installation and branch permissions")
    try:
        document = json.loads(result.stdout)
    except (ValueError, UnicodeError):
        raise ValueError("Invalid GitHub API response") from None
    if isinstance(document, dict) and document.get("errors"):
        raise ValueError("GitHub rejected the expected-head commit; inspect PR read-only")
    return document


def pull(number, *, allow_closed=False):
    document = api(f"repos/{REPOSITORY}/pulls/{number}")
    if (document["base"]["repo"]["full_name"] != REPOSITORY
            or document["base"]["ref"] != "main"):
        raise ValueError("Version updates require an open PR targeting canonical main")
    if document["state"] == "closed" and isinstance(document["merged"], bool) and allow_closed:
        return document
    if document["state"] != "open" or document["merged"] is not False:
        raise ValueError("Version updates require an open PR targeting canonical main")
    head = document["head"]
    repository(head["repo"]["full_name"])
    if not re.fullmatch(SHA, head["sha"]):
        raise ValueError("Invalid PR head identity")
    if (not isinstance(head["ref"], str) or not head["ref"]
            or any(ord(char) < 32 for char in head["ref"])
            or head["ref"].startswith("refs/")):
        raise ValueError("Invalid PR branch")
    if head["repo"]["full_name"] == REPOSITORY and head["ref"] == "main":
        raise ValueError("Never write directly to canonical main")
    return document


def files_changed(number, count):
    if not isinstance(count, int) or not 0 <= count <= 3000:
        raise ValueError("PR change inventory is too large to verify completely")
    files = []
    for page in range(1, max(1, (count + 99) // 100) + 1):
        batch = api(f"repos/{REPOSITORY}/pulls/{number}/files?per_page=100&page={page}")
        if not isinstance(batch, list):
            raise ValueError("Invalid PR file inventory")
        files.extend(batch)
    if len(files) != count or len({item["filename"] for item in files}) != count:
        raise ValueError("Incomplete PR file inventory")
    return files


def main_sha():
    sha = api(f"repos/{REPOSITORY}/git/ref/heads/main")["object"]["sha"]
    if not re.fullmatch(SHA, sha):
        raise ValueError("Invalid main identity")
    return sha


def manifest_pair(repo, sha):
    tree = api(f"repos/{repository(repo)}/git/trees/{sha}?recursive=1")
    if tree.get("truncated") is not False:
        raise ValueError("Incomplete source tree")
    entries = {item["path"]: item for item in tree["tree"] if item["path"] in MANIFESTS}
    documents = {}
    for path, name in MANIFESTS.items():
        entry = entries.get(path, {})
        if (entry.get("type") != "blob" or entry.get("mode") != "100644"
                or not re.fullmatch(SHA, entry.get("sha", ""))):
            raise ValueError("Version manifest must be a regular non-executable Git blob")
        blob = api(f"repos/{repo}/git/blobs/{entry['sha']}")
        if (blob.get("encoding") != "base64" or not isinstance(blob.get("size"), int)
                or not 0 < blob["size"] <= 65536):
            raise ValueError("Invalid version manifest blob")
        raw = base64.b64decode("".join(blob["content"].split()), validate=True)
        if len(raw) != blob["size"]:
            raise ValueError("Manifest size differs from Git metadata")
        document = json.loads(raw)
        if document.get("name") != name:
            raise ValueError("Manifest identity differs from the expected plugin")
        version_tuple(document.get("version"))
        documents[path] = document
    if len({document["version"] for document in documents.values()}) != 1:
        raise ValueError("Plugin and npm versions differ; resolve before automatic alignment")
    return documents


def prepare(number, allowed):
    original = pull(number, allow_closed=True)
    if original["state"] == "closed":
        return {"needs_update": False, "reason": (
            "PR is already merged; alignment skipped" if original["merged"] else
            "PR is closed; alignment skipped"
        )}
    head = original["head"]
    files = files_changed(number, original["changed_files"])
    if not any(
        path.startswith(PREFIXES)
        for item in files
        for path in (item["filename"], item.get("previous_filename", ""))
    ):
        return {"needs_update": False, "reason": "No plugin or npm package changes"}
    base_sha = main_sha()
    base = manifest_pair(REPOSITORY, base_sha)
    head_repo = head["repo"]["full_name"]
    current = manifest_pair(head_repo, head["sha"])
    version = cycle_version(
        base["skill/npm/package.json"]["version"],
        current["skill/npm/package.json"]["version"],
        npm_view(PACKAGE, "versions", timeout=30, fresh=True),
    )
    changes = {}
    for path, document in current.items():
        if document["version"] != version:
            changes[path] = json.dumps({**document, "version": version}, indent=2) + "\n"
    fresh = pull(number)
    if fresh["head"] != head or main_sha() != base_sha:
        raise ValueError("PR or main moved during inspection; rerun against the new head")
    if changes and head_repo not in allowed:
        raise ValueError(
            "PR needs version alignment, but its repository is not authorized. "
            "Configure NPM_VERSION_PR_REPOSITORIES and install the version App there"
        )
    owner, repo = head_repo.split("/")
    return {
        "needs_update": bool(changes), "number": number, "head_repo": head_repo,
        "head_owner": owner, "head_repository": repo, "head_ref": head["ref"],
        "head_sha": head["sha"], "base_sha": base_sha, "version": version,
        "changes": changes,
    }


def apply(plan, allowed):
    if not plan.get("needs_update"):
        return
    # Re-read versions and identities with the read-only token before minting a commit.
    fresh = prepare(plan["number"], allowed)
    if fresh != plan:
        raise ValueError("Release cycle or PR changed; refusing to write a stale version plan")
    if set(plan["changes"]) != set(MANIFESTS):
        raise ValueError("Only the two canonical version manifests may be changed")
    additions = [
        {"path": path, "contents": base64.b64encode(content.encode()).decode()}
        for path, content in plan["changes"].items()
    ]
    document = api("graphql", {
        "query": (
            "mutation($input: CreateCommitOnBranchInput!) {"
            " createCommitOnBranch(input: $input) { commit { oid } } }"
        ),
        "variables": {"input": {
            "branch": {"repositoryNameWithOwner": plan["head_repo"],
                       "branchName": plan["head_ref"]},
            "expectedHeadOid": plan["head_sha"],
            "message": {"headline": f"chore(npm): align pending release to {plan['version']}"},
            "fileChanges": {"additions": additions},
        }},
    }, write=True)
    sha = document["data"]["createCommitOnBranch"]["commit"]["oid"]
    if not re.fullmatch(SHA, sha):
        raise ValueError("Commit result is uncertain; inspect PR read-only")
    print(f"Aligned both manifests to {plan['version']}; new head {sha}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("plan", "apply"))
    parser.add_argument("--number", type=int)
    parser.add_argument("--plan", type=Path, required=True)
    args = parser.parse_args()
    try:
        if (os.environ.get("GITHUB_REPOSITORY") != REPOSITORY
                or os.environ.get("GITHUB_EVENT_NAME") != "pull_request_target"):
            raise ValueError("Automatic alignment requires canonical pull_request_target")
        allowed = {REPOSITORY}
        for value in os.environ.get("NPM_VERSION_PR_REPOSITORIES", "").split(","):
            if value.strip():
                allowed.add(repository(value.strip()))
        if args.command == "plan":
            if not args.number or args.number < 1:
                raise ValueError("A positive PR number is required")
            plan = prepare(args.number, allowed)
            args.plan.write_text(json.dumps(plan), encoding="utf-8")
            with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
                output.write(f"needs_update={str(plan['needs_update']).lower()}\n")
                if plan["needs_update"]:
                    for key in ("head_owner", "head_repository", "version"):
                        output.write(f"{key}={plan[key]}\n")
            print("Version inspection complete: " + (
                f"align to {plan['version']}" if plan["needs_update"] else
                plan.get("reason", "no version commit needed")
            ))
        else:
            apply(json.loads(args.plan.read_text()), allowed)
    except (ValueError, OSError, KeyError, TypeError, subprocess.TimeoutExpired):
        # No PR contents, child output, API response or credential details in diagnostics.
        parser.exit(1, "Version alignment failed. Check manifest versions, registry access, "
                    "App permissions, repository allowlist and whether PR/main moved.\n")


if __name__ == "__main__":
    main()
