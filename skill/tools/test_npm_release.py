import copy
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import npm_release as release
from audit_npm_package import expected_files


SOURCE_VERSION = json.loads((release.REPO / "skill/npm/package.json").read_text())["version"]


class ReleaseRequestTests(unittest.TestCase):
    def setUp(self):
        self.env = {
            "EXPECTED_VERSION": "0.1.1",
            "PUBLISH_REQUESTED": "true",
            "APPROVED_SHA256": "a" * 64,
            "NPM_PUBLISH_ENABLED": "true",
            "GITHUB_SHA": "b" * 40,
            "GITHUB_REPOSITORY": release.REPOSITORY,
            "GITHUB_REF": "refs/heads/main",
            "GITHUB_EVENT_NAME": "workflow_dispatch",
            "GITHUB_RUN_ID": "123",
            "GITHUB_RUN_ATTEMPT": "1",
        }

    def test_exact_publication_request(self):
        self.assertEqual(release.request(self.env), ("0.1.1", True, "a" * 64))

    def test_candidate_needs_no_publication_rights(self):
        self.env.update(PUBLISH_REQUESTED="false", EXPECTED_VERSION=SOURCE_VERSION,
                        APPROVED_SHA256="", NPM_PUBLISH_ENABLED="",
                        GITHUB_REPOSITORY="example/fork", GITHUB_REF="refs/heads/topic")
        self.assertEqual(release.validate_source(self.env), (SOURCE_VERSION, False, ""))

    def test_push_reads_version_from_source_without_publication_rights(self):
        env = {
            **self.env, "GITHUB_EVENT_NAME": "push", "EXPECTED_VERSION": "",
            "PUBLISH_REQUESTED": "false", "APPROVED_SHA256": "",
            "NPM_PUBLISH_ENABLED": "",
        }
        self.assertEqual(release.validate_source(env), (SOURCE_VERSION, False, ""))
        # Even an enabled publication switch cannot turn a push into a release.
        env["NPM_PUBLISH_ENABLED"] = "true"
        self.assertEqual(release.validate_source(env), (SOURCE_VERSION, False, ""))

    def test_push_rejects_publication_inputs_forks_and_other_refs(self):
        env = {
            **self.env, "GITHUB_EVENT_NAME": "push", "EXPECTED_VERSION": "",
            "PUBLISH_REQUESTED": "false", "APPROVED_SHA256": "",
        }
        for key, value in (
            ("GITHUB_REPOSITORY", "example/fork"),
            ("GITHUB_REF", "refs/heads/topic"),
            ("GITHUB_REF", "refs/tags/v0.1.1"),
            ("PUBLISH_REQUESTED", "true"),
            ("PUBLISH_REQUESTED", ""),
            ("EXPECTED_VERSION", SOURCE_VERSION),
            ("APPROVED_SHA256", "a" * 64),
        ):
            with self.subTest(key=key, value=value):
                with self.assertRaises(ValueError):
                    release.validate_source({**env, key: value})

    def test_publication_gates_fail_closed(self):
        for key, value in (
            ("NPM_PUBLISH_ENABLED", ""),
            ("NPM_PUBLISH_ENABLED", "TRUE"),
            ("APPROVED_SHA256", ""),
            ("APPROVED_SHA256", "a" * 63),
            ("APPROVED_SHA256", "../escape"),
            ("GITHUB_REPOSITORY", "example/fork"),
            ("GITHUB_REF", "refs/tags/v0.1.1"),
            ("GITHUB_EVENT_NAME", "push"),
            ("GITHUB_SHA", "short"),
            ("PUBLISH_REQUESTED", ""),
            ("PUBLISH_REQUESTED", "yes"),
            ("EXPECTED_VERSION", "0.1.0"),
            ("EXPECTED_VERSION", "01.2.3"),
            ("EXPECTED_VERSION", "1.2.3;echo injected"),
            ("EXPECTED_VERSION", "1.2.3\n"),
            ("EXPECTED_VERSION", "1.2.3-next.1"),
        ):
            with self.subTest(key=key, value=value):
                with self.assertRaises(ValueError):
                    release.request({**self.env, key: value})

    def test_version_must_match_source(self):
        different = "99.0.0" if SOURCE_VERSION != "99.0.0" else "98.0.0"
        self.env.update(PUBLISH_REQUESTED="false", APPROVED_SHA256="",
                        EXPECTED_VERSION=different)
        with self.assertRaisesRegex(ValueError, "differs from source"):
            release.validate_source(self.env)

    def test_environment_requires_actual_reviewers(self):
        rule = {"type": "required_reviewers", "prevent_self_review": True,
                "reviewers": [{"type": "Team", "reviewer": {"id": 123}}]}
        release.environment_protected({"protection_rules": [rule]})
        for rules in ([], [{**rule, "reviewers": []}],
                      [{**rule, "type": "wait_timer"}]):
            with self.assertRaises(ValueError):
                release.environment_protected({"protection_rules": rules})
        release.environment_protected({"protection_rules": [
            {**rule, "prevent_self_review": False}
        ]})

    def test_registry_version_and_integrity(self):
        release.require_unused_version("0.1.1", ["0.0.0-stage"])
        release.require_unused_version("0.1.1", "0.0.0-stage")
        for versions in (["0.1.1"], "0.1.1", None, {}, [1]):
            with self.assertRaises(ValueError):
                release.require_unused_version("0.1.1", versions)
        record = {"version": "0.1.1", "integrity": "sha512-fixture"}
        release.verify_registry(record, {"version": "0.1.1",
                                         "dist.integrity": "sha512-fixture"})
        for document in ({}, {"version": "0.1.0", "dist.integrity": "sha512-fixture"},
                         {"version": "0.1.1", "dist.integrity": "sha512-other"}, []):
            with self.assertRaises(ValueError):
                release.verify_registry(record, document)

    def test_registry_failure_does_not_print_child_output(self):
        result = subprocess.CompletedProcess([], 1, b"private output", b"private error")
        with patch.object(release.subprocess, "run", return_value=result) as run:
            with self.assertRaises(ValueError) as caught:
                release.npm_view(release.PACKAGE, "versions")
        self.assertNotIn("private", str(caught.exception))
        self.assertIn("--registry=" + release.REGISTRY, run.call_args.args[0])
        self.assertEqual(run.call_args.args[0][:2], ["npm", "view"])

    def test_registry_queries_parse_structured_json(self):
        for document in (["0.0.0-stage"], {"version": "0.1.1",
                                          "dist.integrity": "sha512-fixture"}):
            result = subprocess.CompletedProcess([], 0, json.dumps(document).encode(), b"")
            with patch.object(release.subprocess, "run", return_value=result):
                self.assertEqual(release.npm_view(release.PACKAGE, "versions"), document)


class RegistryVisibilityTests(unittest.TestCase):
    def setUp(self):
        self.record = {"version": "0.1.2", "integrity": "sha512-fixture"}
        self.document = {"version": "0.1.2", "dist.integrity": "sha512-fixture"}
        self.now = 0
        self.sleeps = []
        self.patchers = [
            patch.object(release.time, "monotonic", side_effect=lambda: self.now),
            patch.object(release.time, "sleep", side_effect=self.sleep),
            patch("sys.stdout", new_callable=io.StringIO),
        ]
        self.clock, self.sleep_mock, self.output = [p.start() for p in self.patchers]
        for p in self.patchers:
            self.addCleanup(p.stop)

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds

    def result(self, code=None, document=None):
        payload = ({"error": {"code": code, "summary": "private registry text"}}
                   if code else self.document if document is None else document)
        return subprocess.CompletedProcess(
            [], 1 if code else 0, json.dumps(payload).encode(), b"private stderr",
        )

    def test_delayed_version_is_verified_using_only_fresh_read_queries(self):
        with patch.object(release.subprocess, "run", side_effect=[
            self.result("E404"), self.result("ETARGET"), self.result(),
        ]) as run:
            release.wait_for_registry(self.record)
        self.assertEqual(self.sleeps, [15, 15])
        for call in run.call_args_list:
            self.assertEqual(call.args[0][:3], [
                "npm", "view", release.PACKAGE + "@0.1.2",
            ])
            self.assertIn("--prefer-online", call.args[0])
            self.assertIn("--fetch-retries=0", call.args[0])
            self.assertLessEqual(call.kwargs["timeout"], 30)
        self.assertNotIn("private", self.output.getvalue())

    def test_network_timeout_and_service_failure_can_recover(self):
        with patch.object(release.subprocess, "run", side_effect=[
            subprocess.TimeoutExpired(["private"], 30, output=b"private"),
            self.result("E503"), self.result("ECONNRESET"), self.result(),
        ]) as run:
            release.wait_for_registry(self.record)
        self.assertEqual(run.call_count, 4)
        self.assertEqual(self.now, 45)
        self.assertNotIn("private", self.output.getvalue())

    def test_permanent_errors_do_not_retry_or_disclose_output(self):
        for code in ("E401", "E403", "EUNKNOWN"):
            with self.subTest(code=code), patch.object(
                release.subprocess, "run", return_value=self.result(code),
            ) as run:
                with self.assertRaisesRegex(ValueError, "do not retry publication"):
                    release.wait_for_registry(self.record)
                self.assertEqual(run.call_count, 1)
        self.assertEqual(self.sleeps, [])

    def test_visible_mismatch_and_malformed_metadata_fail_immediately(self):
        for document in (
            {**self.document, "version": "0.1.1"},
            {**self.document, "dist.integrity": "sha512-other"},
            {}, [],
        ):
            with self.subTest(document=document), patch.object(
                release.subprocess, "run", return_value=self.result(document=document),
            ) as run:
                with self.assertRaisesRegex(ValueError, "Published integrity differs"):
                    release.wait_for_registry(self.record)
                self.assertEqual(run.call_count, 1)
        self.assertEqual(self.sleeps, [])

    def test_invalid_json_fails_without_echoing_child_output(self):
        result = subprocess.CompletedProcess([], 0, b"private not json", b"")
        with patch.object(release.subprocess, "run", return_value=result) as run:
            with self.assertRaisesRegex(ValueError, "Invalid registry response") as caught:
                release.wait_for_registry(self.record)
        self.assertEqual(run.call_count, 1)
        self.assertNotIn("private", str(caught.exception))
        self.assertEqual(self.sleeps, [])

    def test_unavailable_registry_stops_at_deadline_without_publication(self):
        with patch.object(
            release.subprocess, "run", return_value=self.result("E404"),
        ) as run:
            with self.assertRaisesRegex(ValueError, "do not retry publication"):
                release.wait_for_registry(self.record)
        self.assertEqual(self.now, 360)
        self.assertEqual(run.call_count, 24)
        self.assertTrue(all(call.args[0][1] == "view" for call in run.call_args_list))

    def test_slow_queries_are_limited_to_remaining_budget(self):
        def query(*args, **kwargs):
            self.now += kwargs["timeout"]
            raise subprocess.TimeoutExpired(["private"], kwargs["timeout"])
        with patch.object(release, "REGISTRY_WAIT_SECONDS", 340), patch.object(
            release.subprocess, "run", side_effect=query,
        ) as run:
            with self.assertRaisesRegex(ValueError, "deadline exceeded"):
                release.wait_for_registry(self.record)
        self.assertEqual(self.now, 340)
        self.assertEqual([c.kwargs["timeout"] for c in run.call_args_list],
                         [30] * 7 + [25])

    def test_unused_version_lookup_is_still_single_attempt(self):
        with patch.object(
            release.subprocess, "run", return_value=self.result("E503"),
        ) as run:
            with self.assertRaises(ValueError):
                release.npm_view(release.PACKAGE, "versions")
        self.assertEqual(run.call_count, 1)
        self.assertNotIn("--prefer-online", run.call_args.args[0])
        self.assertEqual(self.sleeps, [])

    def test_latest_visibility_retries_old_tag_without_writes(self):
        with patch.object(release.subprocess, "run", side_effect=[
            self.result(document={"version": "0.1.1", "dist.integrity": "old"}),
            self.result("E404"), self.result(),
        ]) as run:
            release.wait_for_registry(self.record, latest=True)
        self.assertEqual(self.sleeps, [15, 15])
        for call in run.call_args_list:
            self.assertEqual(call.args[0][:3], [
                "npm", "view", release.PACKAGE + "@latest",
            ])

    def test_latest_mismatch_and_newer_version_fail_without_retry(self):
        for document in (
            {**self.document, "dist.integrity": "wrong"},
            {**self.document, "version": "0.1.3"},
            {**self.document, "version": "invalid"},
            {}, [],
        ):
            with self.subTest(document=document), patch.object(
                release.subprocess, "run", return_value=self.result(document=document),
            ) as run:
                with self.assertRaises(ValueError):
                    release.wait_for_registry(self.record, latest=True)
                self.assertEqual(run.call_count, 1)
        self.assertEqual(self.sleeps, [])

    def test_latest_visibility_has_same_six_minute_read_only_budget(self):
        with patch.object(
            release.subprocess, "run",
            return_value=self.result(document={"version": "0.1.1"}),
        ) as run:
            with self.assertRaisesRegex(ValueError, "deadline exceeded"):
                release.wait_for_registry(self.record, latest=True)
        self.assertEqual(self.now, 360)
        self.assertEqual(run.call_count, 24)
        self.assertTrue(all(call.args[0][1] == "view" for call in run.call_args_list))


class LatestPromotionTests(unittest.TestCase):
    def setUp(self):
        self.record = {"version": "0.1.2", "integrity": "sha512-fixture"}

    def test_exact_version_verification_precedes_one_tag_write_and_latest_check(self):
        events = []
        with patch.object(
            release, "wait_for_registry",
            side_effect=lambda *a, **kw: events.append(("verify", kw)),
        ), patch.object(
            release, "npm_view",
            side_effect=lambda *a, **kw: events.append(("tags", kw)) or {"latest": "0.1.1"},
        ), patch.object(
            release.subprocess, "run",
            side_effect=lambda *a, **kw: events.append(("write", a[0]))
            or subprocess.CompletedProcess([], 0, b"", b""),
        ) as run:
            release.promote_latest(self.record)
        self.assertEqual([event[0] for event in events],
                         ["verify", "tags", "write", "verify"])
        self.assertEqual(events[-1][1], {"latest": True})
        self.assertEqual(run.call_args.args[0], [
            "npm", "dist-tag", "add", release.PACKAGE + "@0.1.2", "latest",
            "--registry=" + release.REGISTRY, "--fetch-retries=0",
        ])
        self.assertTrue(run.call_args.kwargs["capture_output"])
        self.assertEqual(run.call_count, 1)

    def test_version_integrity_failure_prevents_promotion(self):
        with patch.object(
            release, "wait_for_registry", side_effect=ValueError("integrity mismatch"),
        ), patch.object(release, "npm_view") as view, patch.object(
            release.subprocess, "run",
        ) as run:
            with self.assertRaises(ValueError):
                release.promote_latest(self.record)
        view.assert_not_called()
        run.assert_not_called()

    def test_newer_or_invalid_latest_prevents_write(self):
        for tags in ({"latest": "0.1.3"}, {"latest": "1.0.0"},
                     {"latest": "garbage"}, {"latest": None}, [], None):
            with self.subTest(tags=tags), patch.object(
                release, "wait_for_registry",
            ), patch.object(release, "npm_view", return_value=tags), patch.object(
                release.subprocess, "run",
            ) as run:
                with self.assertRaises(ValueError):
                    release.promote_latest(self.record)
                run.assert_not_called()

    def test_same_latest_is_read_only_but_still_verified(self):
        with patch.object(release, "wait_for_registry") as wait, patch.object(
            release, "npm_view", return_value={"latest": "0.1.2"},
        ), patch.object(release.subprocess, "run") as run:
            release.promote_latest(self.record)
        run.assert_not_called()
        self.assertEqual(wait.call_count, 2)
        self.assertEqual(wait.call_args.kwargs, {"latest": True})

    def test_unavailable_dist_tags_prevent_write(self):
        with patch.object(release, "wait_for_registry"), patch.object(
            release, "npm_view", side_effect=release.RegistryUnavailable("unavailable"),
        ), patch.object(release.subprocess, "run") as run:
            with self.assertRaises(release.RegistryUnavailable):
                release.promote_latest(self.record)
        run.assert_not_called()

    def test_first_stable_release_and_numeric_version_comparison(self):
        for version in (None, "0.0.0-stage", "0.1.1"):
            release.require_safe_latest(self.record, version)
        release.require_safe_latest({"version": "0.1.10"}, "0.1.9")
        with self.assertRaisesRegex(ValueError, "downgrade"):
            release.require_safe_latest({"version": "0.1.9"}, "0.1.10")

    def test_failed_or_uncertain_tag_write_is_never_retried_or_disclosed(self):
        for outcome in (
            subprocess.CompletedProcess([], 1, b"private stdout", b"private stderr"),
            subprocess.TimeoutExpired(["private command"], 90, output=b"private token"),
            OSError("private OS error"),
        ):
            with self.subTest(outcome=type(outcome)), patch.object(
                release, "wait_for_registry",
            ) as wait, patch.object(
                release, "npm_view", return_value={"latest": "0.1.1"},
            ), patch.object(
                release.subprocess, "run",
                **({"side_effect": outcome} if isinstance(outcome, Exception)
                   else {"return_value": outcome}),
            ) as run:
                with self.assertRaisesRegex(ValueError, "Do not rerun publication") as caught:
                    release.promote_latest(self.record)
                self.assertNotIn("private", str(caught.exception))
                self.assertEqual(run.call_count, 1)
                self.assertEqual(wait.call_count, 1)

    def test_post_tag_verification_failure_does_not_repeat_write(self):
        with patch.object(
            release, "wait_for_registry", side_effect=[None, ValueError("deadline")],
        ), patch.object(
            release, "npm_view", return_value={"latest": "0.1.1"},
        ), patch.object(
            release.subprocess, "run",
            return_value=subprocess.CompletedProcess([], 0, b"", b""),
        ) as run:
            with self.assertRaisesRegex(ValueError, "deadline"):
                release.promote_latest(self.record)
        self.assertEqual(run.call_count, 1)

    def test_promotion_command_requires_publication_mode_and_exact_record(self):
        with tempfile.TemporaryDirectory() as directory:
            record = Path(directory) / "record.json"
            record.write_text(json.dumps(self.record))
            with patch("sys.argv", ["npm_release.py", "promote", "--archive", "fixture",
                                    "--record", str(record)]), patch.object(
                release, "verify_record",
            ) as verify, patch.object(
                release, "request", return_value=("0.1.2", False, ""),
            ), patch.object(release, "promote_latest") as promote, patch(
                "sys.stderr", new_callable=io.StringIO,
            ):
                with self.assertRaises(SystemExit) as caught:
                    release.main()
            self.assertEqual(caught.exception.code, 1)
            verify.assert_called_once()
            promote.assert_not_called()

    def test_changed_candidate_stops_promotion_command(self):
        with tempfile.TemporaryDirectory() as directory:
            record = Path(directory) / "record.json"
            record.write_text(json.dumps(self.record))
            with patch("sys.argv", ["npm_release.py", "promote", "--archive", "fixture",
                                    "--record", str(record)]), patch.object(
                release, "verify_record", side_effect=ValueError("different candidate"),
            ), patch.object(release, "promote_latest") as promote, patch(
                "sys.stderr", new_callable=io.StringIO,
            ):
                with self.assertRaises(SystemExit) as caught:
                    release.main()
            self.assertEqual(caught.exception.code, 1)
            promote.assert_not_called()


class ReleaseArchiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory()
        cls.archive = Path(cls.directory.name) / "candidate.tgz"
        with tarfile.open(cls.archive, "w:gz") as package:
            for name, data in expected_files().items():
                member = tarfile.TarInfo(name)
                member.size = len(data)
                member.mode = 0o644
                package.addfile(member, io.BytesIO(data))
        cls.env = {
            "EXPECTED_VERSION": SOURCE_VERSION, "PUBLISH_REQUESTED": "false",
            "GITHUB_SHA": "b" * 40, "GITHUB_REPOSITORY": release.REPOSITORY,
            "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ID": "123",
            "GITHUB_RUN_ATTEMPT": "1",
        }
        cls.record = release.archive_record(cls.archive, cls.env)

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def test_canonical_archive_record_is_bound_to_run_and_source(self):
        release.verify_record(self.archive, self.record, self.env)
        self.assertFalse(self.record["provider_clearance"])
        self.assertFalse(self.record["publication_authorized"])
        self.assertEqual(self.record["tag"], "next")
        self.assertEqual(self.record["promotion_tag"], "latest")
        for field in ("sha256", "integrity", "commit", "run_id", "run_attempt",
                      "repository", "ref", "tag", "promotion_tag", "registry", "version"):
            with self.subTest(field=field):
                changed = {**self.record, field: "different"}
                with self.assertRaises(ValueError):
                    release.verify_record(self.archive, changed, self.env)

    def test_approval_must_match_exact_bytes(self):
        with self.assertRaisesRegex(ValueError, "differs from explicit approval"):
            release.archive_record(self.archive, {**self.env, "APPROVED_SHA256": "0" * 64})
        release.archive_record(self.archive, {
            **self.env, "APPROVED_SHA256": self.record["sha256"],
        })

    def test_automatic_archive_record_uses_source_version_and_is_not_authorization(self):
        env = {**self.env, "EXPECTED_VERSION": "", "GITHUB_EVENT_NAME": "push"}
        record = release.archive_record(self.archive, env)
        self.assertEqual(record, self.record)
        self.assertFalse(record["publication_authorized"])
        release.verify_record(self.archive, record, env)

    def test_changed_archive_is_rejected(self):
        archive = Path(self.directory.name) / "changed.tgz"
        with tarfile.open(archive, "w:gz") as package:
            for name, data in expected_files().items():
                if name == "package/README.md":
                    data += b"\nchanged\n"
                member = tarfile.TarInfo(name)
                member.size = len(data)
                member.mode = 0o644
                package.addfile(member, io.BytesIO(data))
        with self.assertRaisesRegex(ValueError, "differs from canonical source"):
            release.verify_record(archive, self.record, self.env)

    def test_changed_audit_record_is_rejected(self):
        record = copy.deepcopy(self.record)
        record["audit"]["files"] = 0
        with self.assertRaises(ValueError):
            release.verify_record(self.archive, record, self.env)


class WorkflowContractTests(unittest.TestCase):
    def test_guidance_changes_trigger_candidate_validation(self):
        workflow = (release.REPO / ".github/workflows/publish-npm.yml").read_text()
        push_trigger = workflow.split("  push:\n", 1)[1].split(
            "  workflow_dispatch:\n", 1
        )[0]
        for path in (
            "skill/hyperbdr-workflow-plugin/skills/hyperbdr-workflow/SKILL.md",
            "skill/hyperbdr-workflow-plugin/skills/hyperbdr-workflow/references/cli-workflow.md",
            "skill/hyperbdr-workflow-plugin/skills/hyperbdr-agent-lifecycle/SKILL.md",
        ):
            with self.subTest(path=path):
                self.assertIn("      - 'skill/hyperbdr-workflow-plugin/**'", push_trigger)
                self.assertTrue(path.startswith("skill/hyperbdr-workflow-plugin/"))

    def test_automatic_candidate_and_manual_publication_contract(self):
        workflow = (release.REPO / ".github/workflows/publish-npm.yml").read_text()
        self.assertIn("workflow_dispatch:", workflow)
        self.assertIn("  push:\n    branches: [main]\n    paths:\n", workflow)
        push_trigger = workflow.split("  push:\n", 1)[1].split("  workflow_dispatch:\n", 1)[0]
        for path in ("skill/npm/**", "skill/hyperbdr-workflow-plugin/**", "skill/tools/**"):
            self.assertIn("      - '" + path + "'", push_trigger)
        for path in ("skill/npm/package.json",
                     "skill/hyperbdr-workflow-plugin/.codex-plugin/plugin.json",
                     ".github/workflows/publish-npm.yml"):
            self.assertIn("      - '" + path + "'", workflow)
        for event in ("pull_request:", "release:", "schedule:"):
            self.assertNotIn("\n  " + event, workflow)
        self.assertIn("github.repository == 'oneprolabs/hyperbdrctl'", workflow)
        self.assertIn(
            "PUBLISH_REQUESTED: ${{ github.event_name == 'workflow_dispatch'"
            " && inputs.publish && 'true' || 'false' }}", workflow,
        )
        candidate, publish = workflow.split("\n  publish:\n", 1)
        self.assertNotIn("id-token: write", candidate)
        self.assertNotIn("npm publish ", candidate)
        self.assertNotIn("environment: npm-release", candidate)
        self.assertTrue(publish.startswith(
            "    if: github.event_name == 'workflow_dispatch' && inputs.publish\n"
        ))
        self.assertEqual(workflow.count("id-token: write"), 1)
        self.assertIn("environment: npm-release", workflow)
        self.assertIn("cancel-in-progress: false", workflow)
        self.assertIn("needs: [candidate, antivirus]", workflow)
        self.assertIn("default: false", workflow)
        self.assertNotIn("NODE_AUTH_TOKEN", workflow)
        self.assertNotIn("NPM_TOKEN", workflow)
        self.assertNotIn("secrets.", workflow)
        self.assertEqual(workflow.count("npm publish "), 1)
        self.assertIn("--ignore-scripts --access public --tag next", workflow)
        self.assertIn("npm install --global npm@11.21.0 --ignore-scripts", publish)
        self.assertIn("a===11 && b<21", publish)
        self.assertIn("timeout-minutes: 20", publish)
        self.assertEqual(publish.count("npm_release.py promote "), 1)
        self.assertLess(publish.index("npm publish "), publish.index("npm_release.py promote "))
        self.assertNotIn("npm_release.py promote ", candidate)
        for line in workflow.splitlines():
            if "uses:" in line:
                self.assertRegex(line, r"@[0-9a-f]{40} #")
        # Untrusted dispatch values enter scripts through environment variables.
        for line in workflow.splitlines():
            if "inputs." in line:
                self.assertTrue(line.startswith("  ") and (
                    line.strip().startswith(("EXPECTED_", "PUBLISH_", "APPROVED_", "if:"))
                ))


if __name__ == "__main__":
    unittest.main()
