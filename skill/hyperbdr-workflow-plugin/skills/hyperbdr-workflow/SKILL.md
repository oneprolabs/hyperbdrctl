---
name: hyperbdr-workflow
description: "Guide HyperBDR protection or HyperMotion migration setup, VMware ESXi/vCenter Agentless and Sync Proxy onboarding, product questions, resource queries, account/storage/boot configuration and license guidance. Use focused skills for login, Agent lifecycle, task failures and DR execution."
metadata:
  short-description: "Product-aware protection and migration guidance"
---

# Adaptive HyperBDR Workflows

Read [intent and stage scope](references/intent-and-scope.md) before choosing
an operational path. Answer advice without forcing login; handle direct queries
or a bounded configuration request without restarting beginner onboarding.
For failures use [troubleshooting](../hyperbdr-troubleshoot/SKILL.md); for Sync,
Drill or validation cleanup use [DR operations](../hyperbdr-dr-operations/SKILL.md).

Resolve the intended product with
[`references/product-context.md`](references/product-context.md) before
onboarding or a source-only operation. Reuse a confirmed selection; an unknown
scene is not implicitly HyperBDR just because the CLI defaults to `dr`.

For Agent installation/uninstall, source deregistration or reenrollment, route
directly to the focused [Agent lifecycle skill](../hyperbdr-agent-lifecycle/SKILL.md).
Do not run full storage onboarding for a source-only request.

Use the existing `hyperbdrctl` CLI, not a general infrastructure orchestrator.
See [`../../README.md`](../../README.md) for installation/runtime boundaries.
Installation does not start a workflow. The bundled guidance is English by
default; preserve user-supplied names and identifiers in their original language.

## Shared Workflow State

For new guided workflows, first read
[`references/workflow-state.md`](references/workflow-state.md) and initialize
`node scripts/workflow-state.js init` from the plugin root. Retain its returned
session path separately from the CLI lock; do not initialize again on
resume or interaction-style changes. Import sanitized known facts from a legacy
checkpoint rather than discard them; do not synthesize historic consent or
repeat a legacy pending submission to populate state.
Default session purpose is `beginner`; use `operations` only when the user asks
for exact commands, a full checklist or automation, and `presales` only for a
proposal/comparison request. Do not ask users to choose a mode. Switching
purpose retains existing facts, receipts and consent.
When a verified product context is active, initialization pins it in the
session. Pass the session path as `HYPERBDR_WORKFLOW_SESSION` on every wrapper
call, alongside the CLI lock. The active default is not a task binding.
Use a new session for another product/environment, not for a mere style change.

Use the shared state for parameters/provenance/validation, collection pace and
independent explanation depth, actual capability evidence, conditional recipes,
revisioned plans, per-change consent and original task outcomes. Before guided
writes, follow its invocation/approval/dispatch/receipt/readback protocol.
Known CLI writes through the wrapper require an exact approved invocation and
the original session/step/CLI lock; the wrapper reserves atomically before
dispatch. Direct native CLI calls and remote helpers are not a host sandbox.

## Start With the Beginner Guide

For VMware backup or Agentless source setup, read
[`references/vmware-agentless.md`](references/vmware-agentless.md). Collect the
VMware management credentials and the separate Linux Sync Proxy login, install
and verify the proxy, then create the VMware production site. Do not route this
request to source Agent installation or require a version-first questionnaire.

For a new user's setup request, read
[`references/beginner-onboarding.md`](references/beginner-onboarding.md)
first. Reuse the stated outcome and ask one plain-language question at a time.
Explain why the answer matters before asking. After the user understands the
current stage, use [`references/getting-started.md`](references/getting-started.md)
to perform the next supported operation:

The following sequence is the HyperBDR path, not a HyperMotion migration recipe:

```text
CLI -> environment -> existing source hosts -> target account/storage
    -> gateway or object-storage readiness -> boot-config verification
    -> Sync -> Drill/business validation -> explicit failover/failback
```

Keep both parameter-collection styles. Default to progressive questions when
preference is unknown; provide the full relevant checklist/template when the
user prefers to fill everything at once. Follow explicit preference first,
then current conversation cues; users may switch at any point. A detailed
submission should be validated together, not broken into repeated questions.
Reuse known values and ask only for gaps/conflicts. Do not force the old menu,
a mode-selection question, or a comprehensive questionnaire on every user.
See the interaction-style rules in
[`references/conversation-protocol.md`](references/conversation-protocol.md).
Verify each result before advancing; do not pause or ask again for unchanged
work already authorized. Input style never changes authorization requirements.

For normal use read
[`references/goal-driven-planning.md`](references/goal-driven-planning.md) and
resume the first unresolved CLI stage. It contains operation routing and
minimal clarification rules. For a customer proposal, architecture comparison,
sizing or purchasing discussion, read the preserved
[`references/presales-solution-plan.md`](references/presales-solution-plan.md)
instead. Presales advice remains conditional and does not authorize operations.

The installed workflow-pinned CLI's `--help`, provider/account-specific help
and read-only JSON discovery are the capability boundary. A newer source tree,
console feature, helper script or API endpoint is not proof of CLI support.
Preserve existing plugin helpers, including separately authorized Agent/SSH/
WinRM workflows; describe them as helper capabilities, not CLI commands.
Do not invent new API, cron or remote-shell workarounds for missing features.
Report the limitation when neither the installed CLI nor an existing documented
plugin capability supports a request. Do not advertise policy/schedule
management unless actual supported functionality has been verified.

Configuration is the first operational milestone, not the default end of the
HyperBDR guide. For HyperMotion, follow the migration path in the beginner
guide and verify each capability instead of reusing DR stages or entitlements.
When the user asks to continue protection, route to Sync; when they ask
to validate recovery, route to Drill and business validation. Failover,
failback and cleanup remain explicit operations with separate impact review and
consent. A successful configuration or Sync never implies that the next
operation is authorized.

## CLI and Environment

Before first use read
[`references/cli-installation.md`](references/cli-installation.md). Require
Node.js 22+. Prepare the official latest stable CLI automatically when needed;
do not request a separate CLI installation approval or independent digest.
Publisher checksums establish integrity, not independent security review.
Known security gaps remain blockers for affected credential use.

Use `scripts/hyperbdrctl` (`scripts/hyperbdrctl.ps1` on Windows), never a
system CLI's defaults. For a new workflow run
`node scripts/cli-manager.js --new-workflow --refresh` from the plugin root.
Retain the returned absolute lock path; explicitly pass the same
`HYPERBDR_WORKFLOW_CLI_LOCK` on every call,
including login/resume/waits. Respect reviewed `HYPERBDR_WORKFLOW_CLI` overrides.
Do not change an active workflow's version, repair a damaged lock by unlocking,
or claim latest after an unsuccessful check.

Read `--version`, `--help` and sanitized `config get -o json`. Login/switch
uses sibling [`hyperbdr-login`](../hyperbdr-login/SKILL.md) only when needed.
Config presence is not connectivity verification. Keep all providers in the
plugin's explicit isolated configuration; never change system/other CLI defaults.
Reuse an operator-selected installer's exact-address connection/TLS preset
through the workflow wrappers; never print its ApiKey or ask for password
credentials when ApiKey is configured. Disclose disabled certificate validation.
Without that preset, TLS bypass requires separate nonproduction and risk consent,
never an automatic certificate-error fix. OAuth/helper sessions do not authenticate legacy CLI.

## Discover, Approve, Execute, Verify

1. Discover exact candidates using supported read-only commands and `-o json`.
2. Reuse suitable existing hosts/accounts/storage; do not ask for credentials again.
3. Resolve required dependencies and construct sanitized, supported previews.
4. Show the exact ordered configuration, targets, cost/risk and stopping point.
   Obtain one explicit approval for the complete bounded configuration plan.
5. Execute only approved steps once. Wait and reread exact results before using
   returned IDs in dependent steps. Do not reconfirm unchanged approved steps.
6. Save credential-free checkpoints and finish with actual IDs and verified state.

Required unresolved/empty fields block execution. Do not silently pick the
first network, region, image or disk mapping. Account availability does not
prove storage readiness or background-task completion. Provider references
explain prerequisites, but use only fields supported by the installed CLI.
Preview and "Done" after private input are not authorization.

Changed hosts, account, region, network, storage mode, risk or cost require
replanning and renewed approval. Timeouts/disconnects mean unknown outcome:
query original resource/task IDs, never repeat create/apply/Sync/boot/cleanup.
Failure does not authorize rollback, replacement or deletion.

## Private Inputs

Initialize the files needed for the current stage, or the user's requested
full input set, using
`node scripts/init-private-input.js <kind>` from the plugin root.
Read [`../../templates/README.md`](../../templates/README.md) for kinds.
Return the actual absolute path; preserve existing content and owner-only
permissions (0600 on POSIX, restricted ACL on Windows). Never collect secrets
in chat, require copying/chmod, print raw requests/previews, or store sensitive
URLs, tokens, passwords, AK/SK or activation codes in checkpoints.

## Explicit Operations Only

Source registration, license activation, Sync, boot/Drill and cleanup are not
automatic configuration writes. Route to existing capabilities when requested
or when a prerequisite is discovered, explain the next action and
read the relevant reference, discover exact scope and obtain separate consent.
`agent install` retrieves metadata/commands; it does not perform remote
installation. Existing local/SSH/WinRM installation helpers remain available
under [`references/source-host.md`](references/source-host.md). Missing sources
pause dependent configuration, not disable registration/installation guidance.
Confirm the exact host, execution channel and impact; installation/replacement,
service start, WinRM configuration and remote control retain separate consent.
Do not perform OS changes, purchase or production takeover implicitly.

For HyperBDR Sync/Drill, verify all pages of current valid unexpired DR capacity and
exact host bindings. Do not silently reduce a batch or veto solely on
`host detail license_valid`. Insufficient/unverifiable capacity pauses that
operation, not permission to buy licenses or clean another host.

Every clean/delete/deregister requires exact IDs, states, dependencies and
impact, then a subsequent affirmative response. Intent alone is insufficient.
Confirm distinct destructive stages separately; explain and separately approve
force. Never chain cleanup after failed Drill or deregistration after clean.

## Checkpoints and Progress

Read [`references/conversation-protocol.md`](references/conversation-protocol.md)
for stage/resume contracts and
[`references/long-running-tasks.md`](references/long-running-tasks.md) for waits.
Acknowledge accepted work promptly; report real state changes and roughly
30-second updates with elapsed time, verified state and next read, never invented
percentages/ETAs. Disclose when polling stops and work remains pending.

"Continue" resumes the last verified checkpoint, not unapproved writes.
Start recovery with `node scripts/workflow-state.js summary <absolute-session-path>`
from the plugin root, not another initialization or full transcript/catalog
reload. See the interruption contract in
[`references/conversation-protocol.md`](references/conversation-protocol.md#interrupted-model-or-client).
Store plan revision, approved specifications, sanitized preview digest,
approval time, exact resource/task IDs, state and next read; never secrets or
raw bodies. CLI persistence is not console compatibility or recovery acceptance.
Changing an exact specification requires a revised diff; only affected steps
and downstream dependencies lose consent. Revoke authorization without claiming
that already submitted cloud work was cancelled.

## Stage References

Load references for the relevant provider/stage, or the requested full input
set in all-at-once mode, not unrelated providers or the whole collection:

- Connection/security/license readback: [`references/cli-workflow.md`](references/cli-workflow.md)
- HyperMotion stages and capability limits: [`references/hypermotion-onboarding.md`](references/hypermotion-onboarding.md)
- Source registration and existing authorized Agent helpers: [`references/source-host.md`](references/source-host.md)
- VMware ESXi/vCenter Agentless and remote Sync Proxy setup: [`references/vmware-agentless.md`](references/vmware-agentless.md)
- Single-host and mixed-OS CSV Agent operations: [`references/agent.md`](references/agent.md)
- Target discovery: [`references/target-cloud.md`](references/target-cloud.md)
- Object storage: [`references/object-storage-onboarding.md`](references/object-storage-onboarding.md)
- Huawei Object account: [`references/huawei-object-account-template.md`](references/huawei-object-account-template.md)
- Huawei OBS bucket: [`references/huawei-object-storage-template.md`](references/huawei-object-storage-template.md)
- Huawei OBS boot-config: [`references/huawei-object-boot-config.md`](references/huawei-object-boot-config.md)
- Alibaba Object account: [`references/aliyun-object-account-template.md`](references/aliyun-object-account-template.md)
- Alibaba OSS bucket: [`references/aliyun-object-storage-template.md`](references/aliyun-object-storage-template.md)
- Alibaba Object boot-config: [`references/aliyun-object-boot-config.md`](references/aliyun-object-boot-config.md)
- OpenStack Object account: [`references/openstack-object-storage-template.md`](references/openstack-object-storage-template.md)
- OpenStack Object boot-config: [`references/openstack-object-boot-config.md`](references/openstack-object-boot-config.md)
- Custom S3: [`references/custom-object-storage-template.md`](references/custom-object-storage-template.md)
- Block gateway/boot-config: load the matching `huawei-block-*`,
  `aliyun-block-*` or `openstack-block-*` template under `references/`.
- Explicit Sync/Drill/cleanup: [`references/dr-lifecycle.md`](references/dr-lifecycle.md)

Accounts and buckets are distinct intents: do not route account creation to
`oss create` or ask bucket questions during account setup. Use independent
provider templates, not cross-provider copies. OpenStack Object requires its
Object data-path/metadata gate, not a Block volume template. Alibaba Object
also has its own metadata gate. Huawei OBS has an independent complete-metadata
template and gate; do not assume Alibaba hydration or import OpenStack-only
required fields.

The plugin never launches or navigates browsers, including via shell, Orca or
host tools. Unsupported login/console steps remain manual and unverified until
supported CLI readback succeeds; they do not extend onboarding's capability.
