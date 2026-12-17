#!/usr/bin/env python3
"""Validate or package the workflow plugin without local runtime data."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import shlex
import stat
import zipfile


REPO = Path(__file__).resolve().parents[2]
PLUGIN = REPO / "skill" / "hyperbdr-workflow-plugin"
SECRET_INPUT = re.compile(
    r"PASSWORD|SECRET|TOKEN|(?:^|_)AK$|(?:^|_)SK$|ACCESS_KEY_ID|PRIVATE_KEY|CLIENT_ID"
)
TEXT_SUFFIXES = {".md", ".js", ".sh", ".ps1", ".py", ".yaml"}
WRAPPERS = {"hyperbdrctl", "ensure-hyperbdrctl"}


def validate_english_text(text, label):
    """Keep bundled static text ASCII English; runtime user data is unaffected."""
    if not text.isascii():
        raise ValueError(f"Non-ASCII text in English-only distribution: {label}")


def validate(root=PLUGIN):
    root = Path(root)
    files = []
    for file in sorted(root.rglob("*")):
        if file.is_symlink():
            raise ValueError(f"Symlinks are not distributable: {file.relative_to(root)}")
        if file.is_dir():
            continue
        relative = file.relative_to(root)
        allowed = (
            relative.as_posix() == ".codex-plugin/plugin.json"
            or relative.as_posix() in {"README.md", "LICENSE"}
            or (relative.parts[0] in {"scripts", "skills"} and (
                file.suffix in TEXT_SUFFIXES or file.name in WRAPPERS
            ))
            or (relative.parts[0] == "templates" and (
                file.name.endswith(".env.example") or file.name == "README.md"
            ))
        )
        if not allowed:
            raise ValueError(f"Unexpected file; refuse to package: {relative}")
        text = file.read_text(encoding="utf-8")
        validate_english_text(relative.as_posix(), relative)
        validate_english_text(text, relative)
        if re.search(r"192\.168\.\d+\.\d+|/root/|BEGIN [A-Z ]*PRIVATE KEY", text):
            raise ValueError(f"Private lab data or key material in {relative}")
        if file.name.endswith(".env.example"):
            for line in text.splitlines():
                match = re.match(r"^([A-Z_][A-Z_0-9]*)\s*=(.*)$", line)
                if match and SECRET_INPUT.search(match[1]):
                    values = shlex.split(match[2], comments=True)
                    if any(values):
                        raise ValueError(f"Nonempty credential field in {relative}: {match[1]}")
        if file.suffix == ".md":
            for link in re.findall(r"\]\(([^)\s]+)\)", text):
                if "://" in link or link.startswith("#"):
                    continue
                target = (file.parent / link.split("#", 1)[0]).resolve()
                if not target.is_relative_to(root.resolve()) or not target.is_file():
                    raise ValueError(f"Missing or escaping documentation link in {relative}: {link}")
        files.append(file)
    manifest = json.loads((root / ".codex-plugin" / "plugin.json").read_text(encoding="utf-8"))
    if manifest["name"] != root.name or manifest["skills"] != "./skills/":
        raise ValueError("Plugin identity or skill directory mismatch")
    if not re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"]):
        raise ValueError("Invalid plugin version")
    prompts = manifest["interface"]["defaultPrompt"]
    if not isinstance(prompts, list) or not 1 <= len(prompts) <= 3:
        raise ValueError("Expected one to three starter prompts")
    for name in ("hyperbdr-login", "hyperbdr-workflow", "hyperbdr-agent-lifecycle",
                 "hyperbdr-troubleshoot", "hyperbdr-dr-operations"):
        text = (root / "skills" / name / "SKILL.md").read_text(encoding="utf-8")
        if not text.startswith(f"---\nname: {name}\n") or "\ndescription:" not in text:
            raise ValueError(f"Invalid skill frontmatter: {name}")
    if not (root / "LICENSE").is_file():
        raise ValueError("Missing distribution license")
    return files


def package(output, root=PLUGIN):
    root = Path(root)
    files = validate(root)
    output = Path(output)
    if output.resolve().is_relative_to(root.resolve()):
        raise ValueError("Package output must be outside the plugin source directory")
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for file in files:
            if file.name.endswith(".test.js"):
                continue
            relative = Path(root.name) / file.relative_to(root)
            info = zipfile.ZipInfo(relative.as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            executable = file.read_bytes().startswith(b"#!")
            info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, file.read_bytes())
    return hashlib.sha256(output.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["check", "package"])
    parser.add_argument("--output", type=Path, default=REPO / "dist" / "hyperbdr-workflow-plugin.zip")
    args = parser.parse_args()
    if args.action == "check":
        print(f"Validated {len(validate())} plugin source files")
    else:
        print(f"{package(args.output)}  {args.output}")


if __name__ == "__main__":
    main()
