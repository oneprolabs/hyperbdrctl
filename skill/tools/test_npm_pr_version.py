import base64
import copy
import io
import json
import os
import subprocess
import unittest
from unittest.mock import patch

import npm_pr_version as versioning
from npm_release import REPO, REPOSITORY


class CycleVersionTests(unittest.TestCase):
    def test_first_pr_after_publication_advances_one_patch(self):
        self.assertEqual(versioning.cycle_version("0.1.2", "0.1.2", ["0.1.1", "0.1.2"]),
                         "0.1.3")

    def test_more_prs_and_bot_events_do_not_increment_pending_version(self):
        for base, head in (("0.1.2", "0.1.3"), ("0.1.3", "0.1.2"),
                           ("0.1.3", "0.1.3")):
            with self.subTest(base=base, head=head):
                self.assertEqual(versioning.cycle_version(base, head, ["0.1.2"]), "0.1.3")

    def test_next_publication_starts_the_next_cycle(self):
        for head in ("0.1.2", "0.1.3", "0.1.4"):
            self.assertEqual(versioning.cycle_version("0.1.3", head, ["0.1.2", "0.1.3"]),
                             "0.1.4")

    def test_registry_not_tags_controls_cycle_and_comparison_is_numeric(self):
        self.assertEqual(versioning.cycle_version("0.1.9", "0.1.9", ["0.1.9", "0.1.10"]),
                         "0.1.11")
        self.assertEqual(versioning.cycle_version("0.1.2", "0.1.2", "0.1.2"), "0.1.3")

    def test_unpublished_manual_minor_or_major_is_not_downgraded(self):
        self.assertEqual(versioning.cycle_version("0.1.2", "0.2.0", ["0.1.2"]), "0.2.0")
        self.assertEqual(versioning.cycle_version("1.0.0", "0.1.2", ["0.1.2"]), "1.0.0")

    def test_placeholder_and_prereleases_do_not_advance_stable_cycle(self):
        self.assertEqual(versioning.cycle_version("0.1.1", "0.1.1", ["0.0.0-stage"]),
                         "0.1.1")
        self.assertEqual(versioning.cycle_version("0.1.3", "0.1.3",
                                                 ["0.1.2", "0.2.0-beta.1"]), "0.1.3")

    def test_invalid_versions_and_missing_inventory_fail_closed(self):
        for base, head, inventory in (
            ("01.1.2", "0.1.2", ["0.1.2"]), ("0.1.2", "0.1.3-beta", ["0.1.2"]),
            ("0.1.2", "0.1.2", []), ("0.1.2", "0.1.2", {}),
            ("0.1.2", "0.1.2", [1]), ("0.1.2", "0.1.2", ["unknown"]),
        ):
            with self.subTest(base=base, head=head, inventory=inventory):
                with self.assertRaises(ValueError):
                    versioning.cycle_version(base, head, inventory)


def pair(version):
    return {path: {"name": name, "version": version, "description": "Retain other fields"}
            for path, name in versioning.MANIFESTS.items()}


class VersionPlanTests(unittest.TestCase):
    def setUp(self):
        self.repo = "example/hyperbdrctl"
        self.pr = {
            "state": "open", "merged": False, "changed_files": 1,
            "base": {"ref": "main", "repo": {"full_name": REPOSITORY}},
            "head": {"ref": "feature/plugin", "sha": "a" * 40,
                     "repo": {"full_name": self.repo}},
        }
        self.patchers = [
            patch.object(versioning, "pull", return_value=self.pr),
            patch.object(versioning, "files_changed",
                         return_value=[{"filename": "skill/npm/lib/installer.js"}]),
            patch.object(versioning, "main_sha", return_value="b" * 40),
            patch.object(versioning, "manifest_pair", side_effect=lambda *a: pair("0.1.2")),
            patch.object(versioning, "npm_view", return_value=["0.1.2"]),
        ]
        self.pull, self.files, self.base, self.manifests, self.view = [
            patcher.start() for patcher in self.patchers
        ]
        for patcher in self.patchers:
            self.addCleanup(patcher.stop)

    def plan(self):
        return versioning.prepare(25, {REPOSITORY, self.repo})

    def test_plan_changes_only_two_versions_and_preserves_other_metadata(self):
        plan = self.plan()
        self.assertTrue(plan["needs_update"])
        self.assertEqual(plan["version"], "0.1.3")
        self.assertEqual(plan["head_repo"], self.repo)
        self.assertEqual(set(plan["changes"]), set(versioning.MANIFESTS))
        for path, content in plan["changes"].items():
            document = json.loads(content)
            self.assertEqual(document, {**pair("0.1.2")[path], "version": "0.1.3"})
        self.assertTrue(self.view.call_args.kwargs["fresh"])

    def test_unrelated_cli_pr_is_skipped_without_registry_or_manifest_reads(self):
        self.files.return_value = [{"filename": "cmd/hyperbdrctl/main.go"}]
        self.assertFalse(self.plan()["needs_update"])
        self.manifests.assert_not_called()
        self.view.assert_not_called()

    def test_renaming_payload_out_of_tree_still_requires_version_alignment(self):
        self.files.return_value = [{"filename": "legacy/installer.js",
                                    "previous_filename": "skill/npm/lib/installer.js"}]
        self.assertTrue(self.plan()["needs_update"])

    def test_already_pending_version_is_idempotent(self):
        self.manifests.side_effect = lambda *a: pair("0.1.3")
        self.assertFalse(self.plan()["needs_update"])

    def test_unauthorized_fork_cannot_get_a_write_plan(self):
        with self.assertRaisesRegex(ValueError, "not authorized"):
            versioning.prepare(25, {REPOSITORY})

    def test_pr_or_main_changes_during_inspection_are_rejected(self):
        changed = copy.deepcopy(self.pr)
        changed["head"]["sha"] = "c" * 40
        self.pull.side_effect = [self.pr, changed]
        with self.assertRaisesRegex(ValueError, "moved"):
            self.plan()
        self.pull.side_effect = None
        self.base.side_effect = ["b" * 40, "c" * 40]
        with self.assertRaisesRegex(ValueError, "moved"):
            self.plan()

    def test_registry_failure_is_not_treated_as_an_unpublished_version(self):
        self.view.side_effect = ValueError("unavailable")
        with self.assertRaises(ValueError):
            self.plan()

    def test_atomic_write_is_bound_to_original_head_and_exact_two_files(self):
        plan = self.plan()
        result = {"data": {"createCommitOnBranch": {"commit": {"oid": "c" * 40}}}}
        with patch.object(versioning, "api", return_value=result) as api, patch(
            "sys.stdout", new_callable=io.StringIO,
        ):
            versioning.apply(plan, {REPOSITORY, self.repo})
        api.assert_called_once()
        self.assertTrue(api.call_args.kwargs["write"])
        data = api.call_args.args[1]["variables"]["input"]
        self.assertEqual(data["expectedHeadOid"], "a" * 40)
        self.assertEqual(data["branch"], {"repositoryNameWithOwner": self.repo,
                                          "branchName": "feature/plugin"})
        self.assertEqual({item["path"] for item in data["fileChanges"]["additions"]},
                         set(versioning.MANIFESTS))
        for item in data["fileChanges"]["additions"]:
            self.assertEqual(json.loads(base64.b64decode(item["contents"]))["version"],
                             "0.1.3")

    def test_new_publication_or_changed_source_stops_stale_plan_before_write(self):
        plan = self.plan()
        self.view.return_value = ["0.1.2", "0.1.3"]
        with patch.object(versioning, "api") as api:
            with self.assertRaisesRegex(ValueError, "stale"):
                versioning.apply(plan, {REPOSITORY, self.repo})
            api.assert_not_called()

    def test_noop_plan_never_makes_a_commit(self):
        with patch.object(versioning, "api") as api:
            versioning.apply({"needs_update": False}, {REPOSITORY})
        api.assert_not_called()

    def test_closed_or_merged_plan_skips_all_source_and_registry_reads(self):
        for merged in (False, True):
            self.pr.update(state="closed", merged=merged)
            plan = self.plan()
            self.assertFalse(plan["needs_update"])
            self.assertIn("merged" if merged else "closed", plan["reason"])
        self.files.assert_not_called()
        self.base.assert_not_called()
        self.manifests.assert_not_called()
        self.view.assert_not_called()

    def test_pr_closes_before_apply_never_writes(self):
        plan = self.plan()
        self.pr.update(state="closed", merged=True)
        with patch.object(versioning, "api") as api:
            with self.assertRaisesRegex(ValueError, "stale"):
                versioning.apply(plan, {REPOSITORY, self.repo})
            api.assert_not_called()

    def test_pr_closes_during_inspection_is_rejected(self):
        self.pull.side_effect = [self.pr, ValueError("PR closed")]
        with self.assertRaisesRegex(ValueError, "closed"):
            self.plan()


class GitHubInputTests(unittest.TestCase):
    def test_fork_head_main_is_allowed_but_canonical_main_is_never_written(self):
        pr = {"state": "open", "merged": False,
              "base": {"ref": "main", "repo": {"full_name": REPOSITORY}},
              "head": {"ref": "main", "sha": "a" * 40,
                       "repo": {"full_name": "example/hyperbdrctl"}}}
        with patch.object(versioning, "api", return_value=pr):
            versioning.pull(25)
            pr["head"]["repo"]["full_name"] = REPOSITORY
            with self.assertRaisesRegex(ValueError, "canonical main"):
                versioning.pull(25)

    def test_closed_pr_and_non_main_base_are_rejected(self):
        pr = {"state": "closed", "merged": True,
              "base": {"ref": "main", "repo": {"full_name": REPOSITORY}}}
        with patch.object(versioning, "api", return_value=pr):
            with self.assertRaises(ValueError):
                versioning.pull(25)
            self.assertEqual(versioning.pull(25, allow_closed=True), pr)
            pr.update(state="open", merged=False)
            pr["base"]["ref"] = "dev"
            with self.assertRaises(ValueError):
                versioning.pull(25, allow_closed=True)

    def test_changed_file_inventory_is_complete_and_paginated(self):
        batches = [[{"filename": f"file-{index}"} for index in range(100)],
                   [{"filename": "last"}]]
        with patch.object(versioning, "api", side_effect=batches) as api:
            self.assertEqual(len(versioning.files_changed(25, 101)), 101)
        self.assertIn("page=2", api.call_args.args[0])
        for count, result in ((2, [{"filename": "one"}]),
                              (2, [{"filename": "same"}, {"filename": "same"}]),
                              (3001, [])):
            with patch.object(versioning, "api", return_value=result):
                with self.assertRaises(ValueError):
                    versioning.files_changed(25, count)

    def test_symlink_executable_missing_and_truncated_trees_are_rejected(self):
        for tree in (
            {"truncated": True},
            {"truncated": False, "tree": []},
            {"truncated": False, "tree": [{"path": "skill/npm/package.json",
                                          "type": "blob", "mode": "120000", "sha": "a" * 40}]},
            {"truncated": False, "tree": [{"path": "skill/npm/package.json",
                                          "type": "blob", "mode": "100755", "sha": "a" * 40}]},
        ):
            with self.subTest(tree=tree), patch.object(versioning, "api", return_value=tree):
                with self.assertRaises(ValueError):
                    versioning.manifest_pair(REPOSITORY, "a" * 40)

    def test_manifests_are_only_parsed_never_executed(self):
        documents = pair("0.1.2")
        documents["skill/npm/package.json"]["scripts"] = {"preinstall": "never execute this"}
        blobs = {}
        tree = []
        for index, (path, document) in enumerate(documents.items()):
            sha = str(index + 1) * 40
            raw = json.dumps(document).encode()
            blobs[sha] = {"encoding": "base64", "size": len(raw),
                          "content": base64.b64encode(raw).decode()}
            tree.append({"path": path, "sha": sha, "mode": "100644", "type": "blob"})
        def api(endpoint):
            if "/git/trees/" in endpoint:
                return {"truncated": False, "tree": tree}
            return blobs[endpoint.rsplit("/", 1)[-1]]
        with patch.object(versioning, "api", side_effect=api), patch.object(
            versioning.subprocess, "run",
        ) as run:
            self.assertEqual(versioning.manifest_pair(REPOSITORY, "a" * 40), documents)
        run.assert_not_called()
        documents["skill/npm/package.json"]["version"] = "0.1.3"
        raw = json.dumps(documents["skill/npm/package.json"]).encode()
        blobs["1" * 40].update(size=len(raw), content=base64.b64encode(raw).decode())
        with patch.object(versioning, "api", side_effect=api):
            with self.assertRaisesRegex(ValueError, "versions differ"):
                versioning.manifest_pair(REPOSITORY, "a" * 40)

    def test_api_failure_does_not_disclose_child_output_or_raw_errors(self):
        for result in (
            subprocess.CompletedProcess([], 1, b"private", b"private token"),
            subprocess.CompletedProcess([], 0, b"private not json", b""),
            subprocess.CompletedProcess([], 0, b'{"errors":[{"message":"private"}]}', b""),
        ):
            with patch.dict(os.environ, {"GH_TOKEN": "private token"}), patch.object(
                versioning.subprocess, "run", return_value=result,
            ):
                with self.assertRaises(ValueError) as caught:
                    versioning.api("graphql")
                self.assertNotIn("private", str(caught.exception))

    def test_write_token_is_not_used_for_reads_and_endpoint_is_not_a_shell(self):
        with patch.dict(os.environ, {"GH_TOKEN": "read token", "VERSION_WRITE_TOKEN": "write token",
                                    "GH_DEBUG": "api"}), patch.object(
            versioning.subprocess, "run",
            return_value=subprocess.CompletedProcess([], 0, b"{}", b""),
        ) as run:
            versioning.api("graphql")
            self.assertEqual(run.call_args.kwargs["env"]["GH_TOKEN"], "read token")
            self.assertNotIn("GH_DEBUG", run.call_args.kwargs["env"])
            versioning.api("graphql", {"query": "mutation"}, write=True)
            self.assertEqual(run.call_args.kwargs["env"]["GH_TOKEN"], "write token")
            self.assertIsInstance(run.call_args.args[0], list)
            self.assertNotIn("shell", run.call_args.kwargs)


class VersionWorkflowContractTests(unittest.TestCase):
    def test_privileged_workflow_runs_only_trusted_code_and_never_publishes(self):
        workflow = (REPO / ".github/workflows/npm-pr-version.yml").read_text()
        self.assertIn("pull_request_target:", workflow)
        self.assertIn("ref: ${{ github.event.pull_request.base.sha }}", workflow)
        self.assertNotIn("pull_request.head.sha", workflow)
        self.assertIn("persist-credentials: false", workflow)
        self.assertNotRegex(workflow, r"(?m)^\s+contents: write$")
        self.assertNotIn("id-token: write", workflow)
        self.assertNotIn("npm install", workflow)
        self.assertNotIn("npm publish", workflow)
        self.assertNotIn("npm test", workflow)
        self.assertNotIn("git push", workflow)
        self.assertIn("permission-contents: write", workflow)
        self.assertIn("NPM_VERSION_PR_REPOSITORIES", workflow)
        self.assertIn("owner: ${{ steps.plan.outputs.head_owner }}", workflow)
        self.assertIn("repositories: ${{ steps.plan.outputs.head_repository }}", workflow)
        self.assertLess(workflow.index("id: plan"), workflow.index("create-github-app-token@"))
        for line in workflow.splitlines():
            if "uses:" in line:
                self.assertRegex(line, r"@[0-9a-f]{40} #")
        for line in workflow.splitlines():
            if "run:" in line:
                self.assertNotIn("${{", line)

    def test_pending_version_payload_merges_still_trigger_candidate_not_publication(self):
        workflow = (REPO / ".github/workflows/publish-npm.yml").read_text()
        self.assertIn("      - 'skill/npm/**'", workflow)
        self.assertIn("      - 'skill/hyperbdr-workflow-plugin/**'", workflow)
        self.assertIn("github.event_name == 'workflow_dispatch' && inputs.publish", workflow)


if __name__ == "__main__":
    unittest.main()
