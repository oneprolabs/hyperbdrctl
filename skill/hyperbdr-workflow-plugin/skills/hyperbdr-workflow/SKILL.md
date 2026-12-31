---
name: hyperbdr-workflow
description: "Guide HyperBDR protection or HyperMotion migration setup, VMware ESXi/vCenter Agentless and Sync Proxy onboarding, product questions, resource queries, account/storage/boot configuration and license guidance. Use focused skills for login, Agent lifecycle, task failures and DR execution."
metadata:
  short-description: "Product-aware protection and migration guidance"
---

# Adaptive HyperBDR Workflows

At stage boundaries follow [stage guidance refresh](references/conversation-protocol.md#stage-guidance-refresh)
to adopt locally installed guidance without resetting the current workflow.

Follow the [recommendation-first default](references/conversation-protocol.md#recommendation-first-default):
brief verified result, one recommended next step, only the current blocking
question. Discover/reuse before asking; expand detail on demand, not by default.
This reduces presentation, never evidence, security checks or explicit consent.

Read [intent and stage scope](references/intent-and-scope.md) before choosing a
path. Advice needs no login. Use
[troubleshooting](../hyperbdr-troubleshoot/SKILL.md) for failures and
[DR operations](../hyperbdr-dr-operations/SKILL.md) for Sync, Drill or cleanup.
Route Agent install, removal or reenrollment to
[Agent lifecycle](../hyperbdr-agent-lifecycle/SKILL.md).

Resolve the intended product with
[`references/product-context.md`](references/product-context.md) before
onboarding or source-only work; a CLI default is not a product choice. Use the
workflow-pinned `hyperbdrctl`, not a general orchestrator. Installation does
not start a workflow. Preserve user-supplied names and identifiers.

## Hard Rules

- For verified missing/insufficient License or explicit subscription questions,
  prefer a fresh Stripe link from the supported `license payment-link` command,
  not portal login/page navigation. Reuse known quantity and billing period;
  ask only for missing purchasing choices. Follow the short purchase handoff in
  [License guidance](references/cli-workflow.md#short-purchase-handoff).
  Only if direct links are unavailable, choose the fallback SaaS entry from the confirmed connection endpoint, not Key contents:
  https://hyperbdr.com for HyperBDR; https://motion.hyperbdr.com for HyperMotion.
  On HyperBDR, sign in, open https://hyperbdr.com/set-up/serial and click **ADD**.
  For failback, first click **failback** at that page's upper right to switch
  scenario, then **ADD**. Do not invent a migration deep link. Follow
  [License guidance](references/cli-workflow.md); never invent checkout APIs,
  pay automatically or include credentials in links. Verify the applicable
  entitlement separately; unknown coverage is not a purchase requirement and
  subscription never authorizes production return/cutover.
  For renewal management, use the License page's **manage Subscriptions**
  button in SaaS only; preprod has no such entry. See
  [renewal management](references/cli-workflow.md#manage-automatic-renewal).
- For Object boot configuration, use the provider's complete private metadata
  JSON via `boot-config apply --file`, not a flags-only approximation. Review
  the effective supported preview and compare complete saved metadata/arrays.
  Both `boot-config get` and `host boot-config get` retain the same wrapper,
  CLI lock, session and connection; a local context failure never authorizes
  switching endpoints or resubmitting configuration.
- After login/config verification, run one `node scripts/readiness.js` for
  initial read-only inventory. Do not fan out initial `host`, `cloud-account`,
  `cloud-sync-gateway` and `oss` lists. It reports counts/status, not raw
  resources, and does not replace fresh exact-target checks before a write.
- For supported waits, use `node scripts/wait-resource.js` with the original
  ID; use `scripts/wait-cloud-account.js` for cloud accounts. Never add
  `--include-steps` or spend repeated model turns on raw polling.
- Stop unchanged deterministic failures. A recognized
  `name: no candidates available` or unsupported-dependency error is a
  CLI/dependency defect: do not enumerate unrelated values or reverse-engineer
  the binary. Retry a preview only after relevant evidence changes.
- When a vague request reasonably maps to multiple supported actions, do not
  guess or stop at "what do you mean?". Offer at least three numbered concrete
  actions when that many apply, mark the recommended choice and each
  read-only/write effect, and accept a number or a precise action. A selection
  clarifies intent only and never authorizes a write. Do not present choices
  for a clear request. Follow
  [`references/intent-and-scope.md`](references/intent-and-scope.md#ambiguous-intent).
- Timeout, disconnect or unclear write response is unknown: query/wait on the
  original ID and never replay create, apply, Sync, boot, cleanup or
  deregistration. A local timeout does not cancel backend work.
- Changing an active CLI pin or replacing a usable pinned CLI needs explicit
  approval. Do not invent APIs, cron jobs or remote-shell workarounds.
- Keep progress feedback: report verified state, elapsed time and next check;
  never invent percentages, substeps or ETAs.

## State and Planning

For a new guided workflow, read
[`references/workflow-state.md`](references/workflow-state.md) and run
`node scripts/workflow-state.js init`. Keep it separate from the CLI lock; do
not reinitialize on resume or a style change. Import sanitized facts only;
never invent consent or replay a pending submission.

Use purpose `beginner` by default, `operations` for explicit
commands/checklists/automation, and `presales` for proposals/comparisons. Do
not ask users to select one. Pin verified product context.

Pass `HYPERBDR_WORKFLOW_SESSION` with the CLI lock on every wrapper call. A new
product/environment needs a new session; a style change does not. Track
provenance, capability evidence, plans, per-change consent and outcomes.
Before guided writes, follow approval/dispatch/receipt/readback; direct CLI
calls and helpers do not inherit wrapper reservation.

Pending state does not serialize `host.sync`, `host.drill`, `host.takeover` and
`host.stop-sync`; all four may remain pending together with independent exact
scope and original receipts. Stop Sync does not require a pending Sync. For
every other pending operation, overlapping targets block another proposal or
reservation; an unmappable legacy pending attempt constrains its capability
and destructive peers, not unrelated work. Drill and takeover are independent recovery intents: host
`status`/`boot_status` and unrelated pending operations do not lock them, while
their recovery gate is the exact host plus a verified completed, available and
intact snapshot. A pending Sync is not snapshot evidence. Normal approval,
frozen context, duplicate guards, receipts/readback and live preflights still
apply. Context/product/CLI binding stays frozen until readback.
Normal dispatch records `submitted`, abnormal dispatch `unknown`; both require
original readback. Ordinary terminal effects need new reviewed approval after
that readback to run again; source registration retains its lifecycle guard.
Pending work does not disable eligible discovery cache or exploration budgets.

## Workflow Routes

For VMware backup/Agentless, read
[`references/vmware-agentless.md`](references/vmware-agentless.md), install and
verify the Linux Sync Proxy, then create the site. For new setup, read
[`references/beginner-onboarding.md`](references/beginner-onboarding.md) then
[`references/getting-started.md`](references/getting-started.md).

HyperBDR path (not a HyperMotion migration recipe):

```text
CLI -> environment -> existing hosts -> target account/storage
    -> gateway/object readiness -> boot-config verification
    -> Sync -> Drill/business checks -> explicit takeover/failback
```

Default to progressive questions; allow the full checklist/template and
switching. Validate all-at-once input together, reuse known values and ask only
for gaps/conflicts. For ordinary work use
[`references/goal-driven-planning.md`](references/goal-driven-planning.md); for
architecture, sizing or purchasing use
[`references/presales-solution-plan.md`](references/presales-solution-plan.md).
Advice does not authorize operations.

The pinned CLI's help and read-only JSON discovery define capabilities; newer
source, console, helpers or private APIs do not. Documented Agent/SSH/WinRM
remain helpers, not CLI commands. Report unsupported requests and do not claim
unverified policy/schedule management. For recurring Sync, bandwidth windows or
snapshot retention, read [sync and snapshot policies](references/sync-snapshot-policy.md)
and verify the pinned CLI's `policy` help before proceeding. Configuration is a milestone, not
permission for Sync, Drill, failover or cleanup.

## CLI, Environment and Private Input

Read [`references/cli-installation.md`](references/cli-installation.md) before
first use. Require Node.js 22+. Prepare the official latest stable CLI when
needed; changing or replacing an active pin needs approval. Checksums are
integrity evidence, not independent review; known gaps still block credential
use.

Use `scripts/hyperbdrctl` (`scripts/hyperbdrctl.ps1` on Windows), never system
defaults. For a new workflow run
`node scripts/cli-manager.js --new-workflow --refresh`; retain its lock and
pass `HYPERBDR_WORKFLOW_CLI_LOCK` to every call, including waits. Respect
reviewed `HYPERBDR_WORKFLOW_CLI` overrides. Never unlock a damaged pin or claim
latest after a failed check.

Read `--version`, `--help` and sanitized `config get -o json`; use
[hyperbdr-login](../hyperbdr-login/SKILL.md) when needed. Config presence is not
connectivity. Keep providers in the isolated plugin configuration and never
change system or other defaults. Reuse an installer's exact-address/TLS preset;
never print ApiKey or ask passwords when ApiKey is configured. Disclose disabled
certificate validation; bypass without that preset needs separate
nonproduction/risk consent. OAuth/helper sessions do not authenticate legacy CLI.

Initialize only current or requested inputs with
`node scripts/init-private-input.js <kind>`; see
[`../../templates/README.md`](../../templates/README.md). Return the actual path
and preserve owner-only permissions (0600 POSIX, restricted ACL on Windows).
Never collect secrets in chat, require `chmod`, print raw bodies/previews, or
checkpoint sensitive URLs, tokens, passwords, AK/SK or activation codes.

## Discover, Approve, Execute, Verify

Adding another host is not a new cloud onboarding. Source-only requests stop
after registration readback. For adding protection, follow
[`references/target-reuse.md`](references/target-reuse.md) and run the shared
`workflow-state.js target-plan` decision before entering creation templates.
Discover accounts and storage independently; fill only verified missing parts.

1. Discover candidates using read-only commands and `-o json`.
2. Reuse hosts/accounts/storage; do not re-collect credentials.
3. Resolve dependencies and build sanitized previews.
4. Show ordered targets/choices, cost/risk and stopping point; get one explicit
   approval for the bounded configuration plan.
5. Execute approved steps once; read back exact IDs before dependent work.
   Do not reconfirm unchanged approved steps.
6. Save credential-free checkpoints with exact IDs; finish with a brief verified
   result and next step. Show IDs when needed for target identification or asked.

Unresolved/empty fields block execution; never silently pick the first
network/region/image/disk mapping. Account availability proves neither storage
nor background completion. Preview/"Done" is not authorization. Changing host,
account, region, network, storage, risk or cost needs replanning and approval.
Failure never authorizes rollback, replacement or deletion.

## Explicit Operations and Consent

Source registration, license activation, Sync, boot/Drill and cleanup are
explicit operations: discover exact scope and obtain separate consent.
`agent install` retrieves metadata only; SSH/WinRM and remote control need
separate consent per [`references/source-host.md`](references/source-host.md).
Never implicitly change OS state, purchase or take over production.

Before Sync, Drill or production takeover, read every page of valid unexpired
DR capacity and verify exact bindings; do not silently shrink a batch or veto
solely on `license_valid`. Initial protection uses full Sync; later approved
synchronization uses explicit `--mode incremental` when incremental is
intended. Boot must state `--boot-instance-purpose drill` or
`--boot-instance-purpose "take over"`; a missing purpose is invalid. Every
clean/delete/deregister needs exact IDs, dependencies, impact and a subsequent
affirmative response. Confirm destructive stages separately; force needs
additional impact/approval. Never chain cleanup after a failed Drill or
deregistration after clean.

## Checkpoints and Progress

Read [`references/conversation-protocol.md`](references/conversation-protocol.md)
for resume and
[`references/long-running-tasks.md`](references/long-running-tasks.md) for
readiness/waits. Acknowledge promptly; report changes and roughly 30-second
updates with elapsed time, state and next check. Disclose when local polling
stops while backend work continues.

"Continue" resumes the verified checkpoint, not unapproved writes. Start with
`node scripts/workflow-state.js summary <absolute-session-path>`, not reinit or
transcript/catalog reload. Store plan revision, approved spec/digest/time, IDs,
state and next read; never secrets/raw bodies. Changed specs need a diff; only
affected steps and downstream dependencies lose consent.

## Stage References

Load only the active provider/stage reference or requested all-at-once set.

- Connection/security/license: [`cli-workflow.md`](references/cli-workflow.md)
- HyperMotion: [`hypermotion-onboarding.md`](references/hypermotion-onboarding.md)
- Sources/Agent: [`source-host.md`](references/source-host.md),
  [`agent.md`](references/agent.md)
- Targets/object routing: [`target-cloud.md`](references/target-cloud.md),
  [`object-storage-onboarding.md`](references/object-storage-onboarding.md)
- Huawei: matching `huawei-object-*` templates
- Alibaba: matching `aliyun-object-*` templates
- OpenStack: [`openstack-object-storage-template.md`](references/openstack-object-storage-template.md),
  [`openstack-object-boot-config.md`](references/openstack-object-boot-config.md)
- Custom S3: [`custom-object-storage-template.md`](references/custom-object-storage-template.md)
- Block: matching `huawei-block-*`, `aliyun-block-*` or `openstack-block-*`
  gateway/boot-config template
- Sync/Drill/cleanup: [`dr-lifecycle.md`](references/dr-lifecycle.md)

Accounts and buckets are distinct intents; never route account creation to
`oss create`. Use independent provider templates and metadata gates. Never
launch browsers, including via shell/Orca/host tools; unsupported console steps
stay manual and unverified until CLI readback succeeds.
