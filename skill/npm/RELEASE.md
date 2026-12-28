# npm Release Checklist

Status: preparation only. No publication authorization is implied by this file.
Do not commit, push, edit PRs or publish unless the user explicitly requests
the corresponding action. "Continue" is not submission authorization.

## Package Identity

- Proposed package: `@oneprolabs/hyperbdr-workflow`, candidate version `0.1.1`.
- Previously published `0.1.0` must not be reused. A new version does not
  resolve provider findings or authorize publication.
- Registry: `https://registry.npmjs.org/`; public access.
- Node.js 22+; no runtime npm dependencies or install/postinstall hooks.
- Canonical source: `skill/hyperbdr-workflow-plugin/`.
- Runtime payload includes both skills, shared helpers, references and blank
  templates; no native CLI executable or real environment credentials.
- Keep npm package and plugin manifest versions equal. If a version has been
  published, do not rebuild different contents under that version.

## Gates

1. Review the pending diff and obtain separate Git submission authorization.
2. Obtain maintainer review/merge and green CI on the exact candidate source.
   Complete Windows/macOS native Codex new-user acceptance; directory-mode
   CI and mocked host tests do not establish native host activation.
3. Check the intended registry account and organization publish rights.
   Run `npm whoami --registry=https://registry.npmjs.org/` locally. A package
   404 does not establish organization ownership, name reservation or rights.
   Organization administrators must grant the intended release identity
   publish access; configure the required 2FA/approved publishing mechanism.
   Never put tokens or OTPs in templates, chat, reports or committed files.
4. Build once, audit and record the exact archive SHA256 and source revision.
   Explicit Windows Defender scans of both release archives and their expanded
   payloads are also required; functional tests and hash equality are not
   malware clearance. See the antivirus gate below.
5. Run the dry-run against that archive. Obtain explicit npm publication
   authorization identifying package, version, registry and release tag.
6. After publication, test the installed registry artifact in isolated homes
   and compare its contents/integrity with the approved archive.
7. Promote the release to `latest` only after acceptance and explicit approval.
   Until then do not advertise the `@latest` command as publicly available.

### Multi-Host Adapter Acceptance

Connection-option acceptance must additionally verify `--url`,
`--api-key`, default insecure with a warning, explicit `--insecure`,
rejection of removed options, owner-only storage before credential writes, no secrets in logs,
state or skill entries, and no reuse of the previous key after target changes.
Use synthetic keys and a fake local CLI for tests, never real credentials.
Installation makes no HyperBDR requests. Validate runtime consumption separately
on POSIX and native Windows with a CLI that advertises ApiKey support; refusing
an older CLI is not native authentication acceptance. Private settings remain
after uninstall and are shared by clients using the same configuration home.

On 2026-12-10, the official hyperbdrctl v0.1.2 release was confirmed published
at 02:27:18 UTC, including API key authentication and credential checks.
Its tagged command source supports `config set --api-key` (not `--api key`).
Use this official version as the current ApiKey acceptance baseline while
retaining the actual executable's help capability check: a version claim or
new download does not prove that a workflow's old pin/override has changed.
This release-metadata/source check is not native Windows or live-login evidence.

The development installer defaults to host selection rather than requiring
Codex. The default CLI installs all detected configured
Codex/Claude/OpenCode/Gemini/Copilot/Cursor/Qwen/Kimi clients with independent
state under hosts/<client>. Legacy root registrations retain their location.
No detection stops installation instead of silently extracting a directory.
Default doctor/uninstall use recorded installations; update can add clients.
Report partial failures explicitly with exit code 1 and preserve successes.
The dedicated skill adapters use documented user skill discovery directories;
WorkBuddy needs an explicitly selected documented `--skills-dir`.

Test install, repeat, changed-release update, doctor and uninstall for each
adapter in isolated homes. Preserve the complete resource tree and reject
foreign/modified entries. File registration tests do not prove host discovery,
model invocation, tool access or full workflow support. Verify all shipped skills in
each real host before claiming native acceptance. These source changes require
a new unused package version, new artifact audit and fresh antivirus evidence;
published 0.1.1 and its approval do not cover them.

Local directory lifecycle tests are not acceptance for remote/WSL/cloud agents,
project installations or other products from a vendor. In each native client,
check the canonical resource path, supporting scripts and permission prompts;
the routing entry does not grant filesystem or execution access. Do not claim
all mainstream clients supported. TRAE, Windsurf and CodeBuddy remain without
dedicated adapters; WorkBuddy still requires a documented explicit destination.

Adapter references:
- Claude Code: https://code.claude.com/docs/en/skills
- OpenCode: https://opencode.ai/docs/skills/
- Gemini CLI: https://geminicli.com/docs/cli/skills/
- Copilot harnesses: https://code.visualstudio.com/docs/agents/reference/agent-skills-reference
- Cursor: https://cursor.com/docs/context/skills
- Qwen Code: https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/
- Kimi Code: https://www.kimi.com/code/docs/en/kimi-code-cli/customization/skills.html

## Local Preparation

Run from `skill/npm/` (complete test/prepack operations sequentially):

```bash
npm test
npm pack --pack-destination ../../dist
```

The output directory must exist. The commands below run from the repository
root. Keep the archive unchanged between audit, dry-run and approved release.

```bash
python3 -m unittest discover -s skill/tools -p 'test_*.py'
python3 skill/tools/audit_npm_package.py dist/oneprolabs-hyperbdr-workflow-0.1.1.tgz
npm publish ./dist/oneprolabs-hyperbdr-workflow-0.1.1.tgz --dry-run --ignore-scripts --access public --tag next --registry=https://registry.npmjs.org/
```

The final command is a simulation only. A successful simulation with an
authentication warning does not satisfy the account/organization gate.
Do not silently omit `--dry-run`.

The audit checks tar entry paths/types/modes, exact source inventory and hashes,
plugin/package versions, lifecycle hooks, runtime dependencies, blank secret
template fields and patterns for common tokens, private IPv4 addresses,
credential URLs, local home paths and private keys. It reports categories and
filenames rather than matched secret values. It is not a general secret
detector, a signature check or a replacement for review.

## Release and Verification

Only after explicit publication authorization, publish the previously approved
archive with public access and the agreed tag. Prefer `next` for initial
acceptance; use the exact version for verification rather than `@latest`.
The manual GitHub workflow below can publish only after its separate gates.

Read-only verification:

```bash
npm view @oneprolabs/hyperbdr-workflow@0.1.1 version dist.integrity dist-tags --json --registry=https://registry.npmjs.org/
```

Run install/repeat/doctor/update/uninstall acceptance in isolated homes,
including a real native Codex host on each supported desktop platform.
Record results without credentials. Document limitations before promotion.

## Rollback

- Before release: do not publish a failing candidate; retain the approved
  archive and its checksum. Fix and repeat validation.
- After release: stop promotion. With explicit authorization, move the release
  tag to a previously accepted version and deprecate the faulty version.
  For the initial release, there may be no prior version to restore.
- A registry tag change does not revert installed plugins. Finish active
  conversations, then explicitly install an archived known-good package with
  the same host/home options. Changed-release updates need `--yes`.
- Verify with `doctor` and a new host conversation. Installer rollback must
  not delete private configuration, CLI workflow pins, Agents, cloud resources
  or licenses. Never suggest unpublishing as a guaranteed rollback mechanism.

## Validation Snapshot: December 3, 2026

- Installer: 33 local tests passed, including real isolated Linux Codex
  0.132.0 text-query and 0.156.1 JSON-query installation lifecycles.
- Plugin helpers: 65 passed, one native-Windows test skipped locally.
  Python packaging/audit tests: 15 passed, one native-Windows test skipped.
- Both Linux CLI generations passed actual archived-package offline npx
  install, doctor and repeat checks in separate temporary user/config paths.
- The user confirmed Windows installation success with the compatibility
  candidate. This is user-reported installation acceptance, not an assertion
  that every native Windows lifecycle, macOS host or remote Agent flow passed.
- The source and npm archive are English-only and contain blank credential
  templates. Inventory and pattern scans do not prove absence of every secret.
- Initial registry preparation did not verify publishing rights. The user
  subsequently reported workstation organization access and 2FA; any eventual
  release must recheck the workstation registry identity and publish mechanism.
  Never request transferring npm credentials to the build server.
- CI must validate the exact submitted revision and actual tarball. Build and
  record fresh archive hashes after source changes; do not reuse an obsolete
  checksum from an earlier candidate.

## Windows Candidate Diagnostics

- Prefer JSON independently for each supported list query. For CLIs without
  that flag, accept only the captured English text grammar with exact plugin,
  marketplace, enabled state and release-path evidence.
- Reject unknown layouts and contradictory rows. Never retry failed JSON as
  text, implicitly enable a disabled plugin or manufacture installer state.
- A repeated obsolete error requires the Windows archive hash and selected
  executable to be checked. Local same-path cache experiments selected updated
  bytes successfully; do not claim stale-cache reuse without platform evidence.
- Use content-hash filenames and recorded checksums for local candidates.
  A separate temporary npm cache is available without deleting shared caches.
- Git/PR submission approval does not grant npm publication, release-tag
  promotion, cloud operations or cleanup authorization.

## GitHub Trusted Publishing Setup

`.github/workflows/publish-npm.yml` automatically builds a candidate after a
push to canonical `main` that changes the npm package, plugin source or this workflow.
This includes merging a version PR and merging the workflow itself. Fork
pushes skip the candidate job. These runs read the version from source and
cannot publish, even when the administrator publication switch is enabled.
Other source changes do not trigger an automatic candidate; use a manual
candidate run when needed. No npm token secret is used.

Publication remains manual-only. It never runs automatically on PR, merge,
push or native CLI release tags. Candidate jobs have neither an npm identity
token permission nor a protected environment approval. Saving or merging a
workflow change is not publication authorization.
The candidate version is `0.1.3`; actual publication explicitly rejects the
previously published `0.1.0`. Confirm that the candidate version is still unused
and review both manifests before release. Do not change names or versions to
evade registry restrictions. OIDC does not resolve the prior provider finding
or restore an inaccessible npm account.

An administrator must complete these settings after the workflow is reviewed
and merged into the canonical repository:

1. In GitHub `oneprolabs/hyperbdrctl`, create environment `npm-release`.
   Configure at least one required reviewer. Self-review may be enabled or
   disabled according to the administrator-approved release policy. Restrict
   deployment branches to `main` and disable administrator bypass where
   supported.
   Required-reviewer support depends on the repository plan/visibility; if
   unavailable, stop rather than remove the guard.
2. A publisher with npm package-settings rights must configure the package's
   Trusted Publisher: GitHub owner `oneprolabs`, repository `hyperbdrctl`,
   workflow filename `publish-npm.yml`, environment `npm-release`. These
   values are case-sensitive. Allow direct `npm publish`, not only staged
   publication. Also enable **Allow npm dist-tag** on this Trusted Publisher
   so the verified release can be promoted to `latest`. This is a separate
   permission; publishing access alone does not grant it.
   Do not configure the PR fork as the publisher.
3. After maintainer, provider, native acceptance and publication-rights
   review, set GitHub **repository** variable `NPM_PUBLISH_ENABLED=true`.
   Leave it unset while blocked. This variable is not itself approval.
   No npm password, OTP, automation token or recovered old login is needed
   in GitHub; the administrator must still have legitimate settings rights.

The workflow uses GitHub-hosted Ubuntu and Node 24. The publishing job installs
the pinned npm 11.21.0 and checks npm >=11.21.0, required for trusted `dist-tag`
operations. It does not introduce a long-lived npm token.
It checks the environment protection API before building a publication and
again after environment approval. Missing reviewers, an unreadable API or a
registry query failure stops the run. Do not add an administrator token or
weaken checks to bypass an API/plan limitation.
GitHub administrators still control workflow/branch/environment protections;
use protected main and review workflow changes as privileged code.

### Candidate and Publication Runs

1. After the version PR merges, find the automatic **npm candidate and approved
   publication** run on canonical `main`. A qualifying workflow merge also
   builds a candidate for the current source version. Alternatively, manually
   run it with the exact source version and `publish=false`. Download
   `npm-candidate` (`candidate.tgz`, `plugin.zip`, `record.json`); independently review the
   tarball, source commit and recorded SHA-256. No approval prompt is expected
   for candidate-only runs. The record is evidence, not authorization.
   Packing and functional candidate checks run on Linux; a separate Windows
   antivirus gate scans exact artifacts. Neither replaces cross-platform CI
   or native workstation acceptance.
2. Obtain explicit publication approval for that source commit, version,
   SHA-256, public registry, initial `next` tag and automatic promotion to
   `latest` after exact registry verification. Confirm green cross-platform CI on
   the exact revision and the outstanding release gates above.
3. Run the workflow on **the same main commit**, with `publish=true`, the
   version and `approved_sha256` from review. Candidate rebuild must produce
   the identical approved hash; any source or byte drift stops publication.
   The required environment reviewer must inspect the run commit, input hash,
   candidate record and release authorization before approving.
4. A fresh runner downloads that run's exact tarball, audits it against the
   same source, verifies the commit/run binding and approved hash, and checks
   that the version is unused. It publishes the tarball without lifecycle
   scripts, using OIDC and the fixed `next` tag, then compares the registry's
   version and SHA-512 integrity with the local artifact. Post-publication
   verification waits up to 360 seconds for visibility, polling every 15
   seconds with individual queries limited to 30 seconds or the remaining
   budget. Only temporary missing-version, network or registry 5xx failures
   retry; authorization errors, invalid responses and version/integrity
   mismatches stop immediately. Queries revalidate cached metadata and disable
   npm's internal fetch retries. No upload, tag change or rollback is retried.
5. Only after the exact published version and integrity match, the workflow
   reads current dist-tags and refuses to replace a newer stable `latest`.
   It promotes that exact version with one `npm dist-tag add` operation.
   If `latest` already points to it, no tag write is needed. The candidate
   record binds both `tag: next` and `promotion_tag: latest` to release review.
   Unexpected current tag formats stop promotion for manual inspection;
   the historical `0.0.0-stage` placeholder is explicitly supported.
6. Verify `@latest` resolves to the approved version and SHA-512 integrity,
   using a separate 360-second read-only budget with 15-second retry delays.
   Stale older tags and temporary query errors retry; newer versions, integrity
   mismatches and permanent errors stop. The publishing job allows 20 minutes
   for both visibility windows and setup. No upload or tag write is retried.
   The workflow concurrency lock serializes this repository's releases, not
   external publishers; coordinate external tag changes during releases.
7. Complete independent installed-registry acceptance. If publication or tag
   promotion may have succeeded but verification failed, investigate read-only;
   do not rerun publication blindly. A failed promotion leaves the published
   version available via its explicit version or `next`; it does not roll back.

For an already published version such as `0.1.2`, an authorized npm maintainer
can promote it without republishing, after read-only version/integrity review:

```sh
npm dist-tag add @oneprolabs/hyperbdr-workflow@0.1.2 latest --registry=https://registry.npmjs.org/
npm view @oneprolabs/hyperbdr-workflow@latest version dist.integrity --json --registry=https://registry.npmjs.org/ --prefer-online
```

Do not dispatch a new publication of an existing version just to change its tag.

### One Pending Version Per Publication Cycle

`npm-pr-version.yml` aligns the two version manifests on an existing plugin PR.
It does not create an empty follow-up PR when a release finishes.

- After `0.1.2` is published, plugin PRs using that version are aligned to `0.1.3`.
- Further commits and further PRs remain on `0.1.3` while it is unpublished.
  This also works before the first version-aligned PR merges: the same registry
  history and main version select the same pending patch.
- Only after `0.1.3` is published do subsequent PR events select `0.1.4`.
  All published stable versions count, even if they are tagged `next`, not `latest`.
- An already unpublished main version and intentional larger manual minor/major
  versions are preserved. Mismatched manifests require correction, not guessing.
- Unrelated CLI-only PRs do not get version commits. Plugin/npm PR merges trigger
  fresh candidate and Defender review even if their pending version is unchanged.
  Rebuilt bytes need fresh source/run/hash approval. Review is not publication.

The workflow uses `pull_request_target` only for trusted automation: it checks out
the exact trusted base SHA, never the PR head. It reads PR Git blobs as JSON data;
it never installs or executes PR code. The only write is a two-manifest commit,
using GitHub's `expectedHeadOid` mutation to reject concurrent branch changes.
It rechecks main, PR head and registry history before writing. Registry errors,
unsafe file types, incomplete inventories and unexpected identities stop the run.
It never writes directly to canonical main, merges, publishes or changes npm tags.

One-time administrator setup:

1. Create a GitHub App with **Contents: read and write**, and install it only
   on repositories whose PR branches it should update. For a fork PR, install
   it on that fork; an installation on the upstream repository alone is not enough.
2. In canonical repository Actions settings, set variable `NPM_VERSION_APP_ID`
   and secret `NPM_VERSION_APP_PRIVATE_KEY`.
3. For permitted forks, set variable `NPM_VERSION_PR_REPOSITORIES` to a
   comma-separated list of exact names, for example `wjw112524/hyperbdrctl`.
   Canonical same-repository branches are implicitly permitted. Unknown forks
   needing an update fail without minting a write token.

The App token is short-lived, scoped to the single permitted head repository,
and requested only when a version commit is needed. App commits can trigger
normal PR CI, unlike writes made using the workflow's default `GITHUB_TOKEN`.
Existing workflow approvals and branch protection still apply; do not bypass them.
No npm credentials or publication permission are granted to version automation.
The helper must first be merged to main to be available to this trusted workflow.
Reopen an existing PR or push a new commit to request alignment afterward.
If a release or main changes during inspection, rerun the alignment job.
Rerunning an old workflow after its PR is closed or merged skips alignment with
an explicit reason, without reading manifests, querying npm or minting an App
token. Closing a PR during inspection or before applying a plan still prevents
any version commit.

### Exact-Artifact Windows Antivirus Gate

After packing on Linux, a separate read-only Windows job downloads the same
run's artifacts. It checks the npm record against source/run/SHA and audits
the plugin ZIP against the same committed source. It stages only audited
regular files in a new isolated directory; it never runs the plugin.

The job requires an active Microsoft Defender engine in Normal mode, verifies
the Microsoft Authenticode signature of MpCmdRun.exe, updates signatures and
requires signature freshness within 24 hours. It scans both original archives
and expanded files using custom scans with `-DisableRemediation`. This mode
scans archives, ignores file exclusions and does not remediate detections;
the standard nonzero exit code blocks the job. Do not use `-ReturnHR`, change
exclusions, bypass execution policy, or treat unavailable/failed scans as pass.

The separate `npm-antivirus` artifact contains report.json and scanner logs.
Reports record engine/signature versions, timestamps, source/run identity and
the hash/size of every scanned file. The input hashes must remain unchanged.
Logs/reports are retained even when scanning fails, where they were generated.
An upload or signature-update failure is not a clean result.

Blocked reports also include a fixed `failure_code` and a small `prerequisites`
object: status-command availability, antivirus/service flags, a known running
mode, scanner availability and signature checks. Null means not reached or
unavailable, not false. Raw exception messages and arbitrary running-mode text
are not serialized. The console prints only an allowlisted reason code.
`engine: null` with `scans: []` means scanning did not start; it is neither a
malware detection nor a clean result. Older reports lacking reason codes
cannot retrospectively identify the exact failed prerequisite.

For `scanner-discovery-failed`, `prerequisites.discovery_step` distinguishes
root resolution, platform enumeration, candidate construction and file probes.
Directory names that are not platform versions are ignored; numeric versions
are ordered newest first, with the standard Program Files path last. Directory
access errors still block scanning. Finding a path does not skip the subsequent
Microsoft signature, active-engine, signature-freshness or scan checks.

Before selecting a Windows scanning environment, inspect its actual Defender
status read-only with `Get-MpComputerStatus | Select-Object AntivirusEnabled,
AMServiceEnabled,AMRunningMode,AntivirusSignatureLastUpdated`. An ordinary
GitHub Windows build runner is not assumed to meet the scanner prerequisites.
The workflow runs `prepare_defender_windows.ps1` only when GitHub identifies
the runner as `github-hosted`; the helper also checks this identity. On a
disposable hosted VM with inactive Defender it starts WinDefend, clears the
hosted-image forced-passive setting if its policy path exists, and enables
archive and real-time scanning. Readiness is checked at most 12 times, five
seconds apart. Configuration errors or readiness exhaustion fail the job;
scanning still runs to capture its own prerequisite report. No exclusions are
added or removed, no component is downloaded, and no security check is skipped.
Self-hosted runner configuration is never changed automatically.

Upstream image configuration reference:
https://github.com/actions/runner-images/blob/main/images/windows/scripts/build/Configure-WindowsDefender.ps1

An administrator may set repository variable `NPM_ANTIVIRUS_RUNNER` to the
unique label of an approved Windows scanning runner. It affects only the
read-only antivirus job, not packing, publication or OIDC permissions.
With no variable, `windows-latest` remains the default and fails closed if
Defender cannot be activated. A label does not establish scanner readiness: the same
engine/signature/hash checks still apply.

Before registering a self-hosted runner, review its trust boundary: use an
isolated disposable machine without unrelated credentials or workloads and
restrict it to the intended trusted workflows. Do not attach a normal user
workstation to a public repository just to pass this check. This change does
not register a runner or set the repository variable automatically.

Publication depends on the antivirus job succeeding. A fresh publishing runner
checks that downloaded PASS evidence matches this exact source/run/attempt and
the current archive bytes, and is less than 24 hours old, before npm publish.
Evidence from another candidate/run or an older signature set cannot be reused.
Neither the scanner job nor its artifacts have OIDC publication permission.

GitHub-hosted Windows engine/service availability is not assumed. If the
Defender prerequisite cannot be met, stop and arrange a compatible approved
Windows scanning environment through a separately reviewed change; never
remove the dependency or add continue-on-error to make the release green.

This gate is part of the release-candidate workflow. Ordinary cross-platform
CI artifacts are not thereby certified scanned. A clean scan is limited to
that engine/signature set and bytes; it does not prove general safety, resolve
the prior npm advisory, replace native acceptance or authorize publication.
No real Defender scan has been performed on the local Linux development host.

Microsoft reference: Defender Antivirus command-line arguments, especially
the documented custom-scan return codes and `-DisableRemediation` behavior.

Artifacts expire after 14 days. Preserve approved evidence independently.
Only post-publication read-only verification has a bounded retry; there is no
automatic publication retry, repeated tag write or unpublish/rollback action.
Automatic `latest` promotion happens once, only after exact-byte verification.
The separate native CLI GitHub Release workflow remains unchanged.

References: npm documentation `Trusted publishing with OIDC`, and GitHub
documentation `Managing environments for deployment`.
