import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

from audit_npm_package import audit, expected_files, scan_text


class PackageAuditTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.archive = Path(self.directory.name) / "package.tgz"
        self.expected = expected_files()

    def pack(self, files=None, extra=None):
        with tarfile.open(self.archive, "w:gz") as package:
            for name, data in (self.expected if files is None else files).items():
                member = tarfile.TarInfo(name)
                member.size = len(data)
                member.mode = 0o644
                package.addfile(member, io.BytesIO(data))
            if extra:
                package.addfile(extra)

    def test_canonical_package_passes(self):
        self.pack()
        self.assertTrue(audit(self.archive)["sourceMatched"])

    def test_host_detector_is_required_and_source_matched(self):
        name = "package/lib/host-context.js"
        self.assertIn(name, self.expected)
        for data in (None, b"'use strict'; // drift\n"):
            files = dict(self.expected)
            if data is None:
                del files[name]
            else:
                files[name] = data
            self.pack(files)
            with self.assertRaises(ValueError):
                audit(self.archive)

    def test_browser_launcher_is_not_distributed(self):
        name = "package/payload/plugin/skills/hyperbdr-login/scripts/browser-launcher.js"
        self.assertNotIn(name, self.expected)
        self.pack()
        with tarfile.open(self.archive, "r:gz") as package:
            self.assertNotIn(name, package.getnames())

    def test_non_english_text_fails_even_with_matching_inventory(self):
        files = dict(self.expected)
        files["package/README.md"] += "\n\u4e2d\u6587\n".encode()
        self.pack(files)
        with self.assertRaisesRegex(ValueError, "English-only distribution"):
            audit(self.archive, expected=files)

    def test_missing_and_changed_content_fail(self):
        for value in (None, b"changed"):
            files = dict(self.expected)
            name = "package/README.md"
            if value is None:
                del files[name]
            else:
                files[name] = value
            self.pack(files)
            with self.assertRaises(ValueError):
                audit(self.archive)

    def test_extra_runtime_file_fails(self):
        files = {**self.expected, "package/.env": b"fixture"}
        self.pack(files)
        with self.assertRaisesRegex(ValueError, "Unexpected archive file"):
            audit(self.archive)

    def test_unsafe_entries_fail(self):
        for name, kind, mode in (
            ("../escape", tarfile.REGTYPE, 0o644),
            ("/absolute", tarfile.REGTYPE, 0o644),
            ("package\\escape", tarfile.REGTYPE, 0o644),
            ("package/link", tarfile.SYMTYPE, 0o644),
            ("package/package.json", tarfile.REGTYPE, 0o644),
            ("package/unsafe", tarfile.REGTYPE, 0o666),
        ):
            member = tarfile.TarInfo(name)
            member.type = kind
            member.mode = mode
            self.pack(extra=member)
            with self.assertRaises(ValueError):
                audit(self.archive)

    def test_secret_indicators_are_redacted(self):
        for value in ("ghp_" + "x" * 30, "npm_" + "y" * 30,
                      "sl_agent_" + "a" * 64, "sl_agent_" + "Zz_-" * 12,
                      "https://someone:fake-password@example.com",
                      "172.20.1.2", "10.2.3.4"):
            with self.assertRaises(ValueError) as error:
                scan_text("fixture", value.encode())
            self.assertNotIn(value, str(error.exception))
        scan_text("fixture", b"http://127.0.0.1:1234 https://example.com")

    def test_hooks_and_version_drift_fail_even_if_inventory_matches(self):
        for change in ({"scripts": {"postinstall": "unexpected"}},
                       {"version": "99.0.0"}):
            files = dict(self.expected)
            metadata = json.loads(files["package/package.json"])
            metadata.update(change)
            files["package/package.json"] = json.dumps(metadata).encode()
            self.pack(files)
            with self.assertRaises(ValueError):
                audit(self.archive, expected=files)


if __name__ == "__main__":
    unittest.main()
