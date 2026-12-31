---
name: hyperbdr-agent-lifecycle
description: "Install, uninstall, start, stop or inspect HyperBDR/HyperMotion source Agents over SSH/WinRM, singly or from a private CSV; deregister source hosts or reconnect Linux Agents. SyncProxy and VMware Agentless deployment are separate source workflows."
---

# Agent Lifecycle

At stage boundaries follow [stage guidance refresh](../hyperbdr-workflow/references/conversation-protocol.md#stage-guidance-refresh)
for locally installed source guidance without resetting the current task.

Use the [recommendation-first default](../hyperbdr-workflow/references/conversation-protocol.md#recommendation-first-default).
Ask only what blocks this host action; do not print internal preflight checklists.

Use this focused entry for Agent installation, removal, source deregistration
and reenrollment. Do not enter cloud-account/storage onboarding for these tasks.
Resolve paths from this canonical skill directory.
First resolve or reuse the product using the shared
[product context](../hyperbdr-workflow/references/product-context.md).
Keep the original session/context on every platform read and bind managed CSV
batches with `--batch-state`. A switch does not move installed Agents or
change a running batch's endpoint. The fixed Linux reconnect helper remains
HyperBDR-only; do not invoke it for HyperMotion.

## Fast Routing

Reuse the current environment, pinned CLI/session, source identity and private
credential location. Ask only for missing/conflicting facts; keep progressive
and all-at-once input equally available. A plan is not authorization.

| User outcome | Route |
| --- | --- |
| User installs Linux Agent themselves | Minimal operator-run steps in [Linux self-install](../hyperbdr-workflow/references/source-host.md#linux-self-install); no SSH intake or remote execution |
| Install an Agent | Existing Linux SSH or Windows WinRM installer; first inspect OS, endpoint and services |
| Install Agents from a host list | Use the [unified Python entry](../hyperbdr-workflow/references/agent.md) for private mixed Linux/Windows CSV and bounded execution |
| Uninstall an Agent | Exact vendor uninstaller with separate data/package-removal disclosure |
| Deregister a source | Supported `host deregister`; retain original host/task ID and wait for absence |
| Register back after deregistration | Existing Agent reuse/start; never substitute production-site VM registration |
| Delete a drill machine only | Validation cleanup, not Agent uninstall or source deregistration |

For operator-run Linux installation, use the minimal self-install route before
the remote preflight/batch procedure below. Ask only for unknown OS facts, then
give root login, the current target-generated command and how to run it.
Recommend the appropriate standard/DKMS variant with a one-sentence explanation;
use the self-install reference's error-specific advice only after a failure.
Keep diagnostics, internal checks and unrelated onboarding out of the reply;
expand only for an actual blocker or a user request. Do not execute the install.

Read only the relevant section of the shared
[source-host reference](../hyperbdr-workflow/references/source-host.md).
For source deregistration/validation cleanup use the relevant section of the
[DR lifecycle](../hyperbdr-workflow/references/dr-lifecycle.md).
For single-host or mixed Linux/Windows CSV operations, prefer the
[unified Python entry](../hyperbdr-workflow/references/agent.md): SSH for Linux,
encrypted NTLM WinRM for Windows. Windows-only callers can keep the standalone
[Python WinRM helper](../hyperbdr-workflow/references/windows-agent.md) for
single-host or CSV install, uninstall, service start/stop and status.
Do not require Docker, Ansible, license queries or CLI setup for those host-side
operations. The existing PowerShell controller helper remains an alternative;
the reconnect helper below is Linux/systemd only.

## One Preflight, Then The Authorized Action

Before first use/resume, retain the workflow's existing CLI lock, approval and
isolated config home. Use the
[shared state protocol](../hyperbdr-workflow/references/workflow-state.md);
do not initialize a replacement session or erase an uncertain attempt.
CLI installation and TLS exceptions keep their existing separate gates.

Group independent platform inventory and SSH reads. Verify exact IP/MAC,
filesystem identity, endpoint origins, both Agent services and markers. Do not
repeat help/metadata discovery within unchanged pinned context. Recheck mutable
identity/registration/service facts immediately before the approved write.

For a host list, follow the [batch orchestration procedure](../hyperbdr-workflow/references/source-host.md#batch-orchestration).
Bind review and installation approval to the exact validated manifest digest,
eligible host set and action. Use the shared workflow state for per-host
preflight, consent, attempt and verification checkpoints, but do not imply it
is a remote execution queue. Partition by OS/transport, endpoint, site/network,
credential scope and installer version; pilot every materially different
cohort, then expand in measured waves. Retry only after checking the original
host state. The unified Python helper executes bounded mixed-OS CSV batches;
its optional private batch state persists submissions and resumes only
never-submitted hosts, not a background scheduler or automatic retry queue.

For Linux SSH authentication, use the method the user supplied: an explicit
private-key path or configured SSH agent/default key selects key authentication;
a password supplied through the protected input selects password authentication.
Do not silently fall back to the other method. Never place private-key contents
or passwords in chat, process arguments, logs or workflow state.

Present the complete bounded wave policy and stop rules before execution so one
approval can cover that unchanged scope; do not require repetitive per-host or
per-wave confirmation. A changed manifest, newly eligible host, different
installer, endpoint switch or newly discovered impact requires a revised plan
and approval. For large fleets, use an approved orchestrator with durable
per-host state rather than treating conversational state as the job queue.

- Already registered correctly: verify and finish without restarting.
- Old deregistration pending: read its original task; never force/replay.
- Running correct-target Agent but missing platform record: investigate
  communication read-only; do not reinstall/restart.
- Stopped correct-target Agent after old record removal: authorize only the
  identified service start and, if desired, enabling at boot.
- No Agent: reuse the reviewed command/package generated for the exact target
  and installation consent. Do not block Linux solely because the guidance
  omits its distribution. OS-version documentation is advisory for both Linux
  and Windows: an absent, unmatched or incompatible version label gets one
  brief notice, not an installation refusal. Continue the authorized install
  with available target-supplied or user-selected vendor material; report actual
  success/refusal/failure and leave remediation to the user. Never bypass the
  installer's own checks or automatically retry. Follow the shared
  [OS version rule](../hyperbdr-workflow/references/source-host.md#os-version-guidance-is-advisory).
  Download/execute provenance checks still apply.
- Other/unknown endpoint or partial/ambiguous service state: stop for the
  exact conflict; no automatic uninstall or marker deletion.

Show host, environment, exact changes, impact and stopping point once. A later
"continue" applies to that unchanged disclosed scope; do not ask again for it.
Installation, uninstall, service changes and source deregistration remain
separate consent groups. Never turn one approval into another operation.

## Linux Reconnect

Use [the fixed reconnect procedure](references/linux-reconnect.md) instead of
writing host-specific scripts. It supports the known exporter/Agent service pair,
explicit multiple origins on the same destination, guarded single submission,
and read-only verification. It never installs, uninstalls, deregisters or syncs.

## Result And Timing

Report backend waiting separately from local checks. Use bounded supported
waits, report changes promptly and provide roughly 30-second updates. A timeout
is pending, not permission to resubmit. On resume query original IDs only.

Installation success requires service + endpoint + exact platform discovery;
uninstall requires actual vendor completion and old-service removal;
deregistration requires complete inventory proving original ID absent.
Reenrollment requires the new identity, current disks and requested configuration
state. Record new IDs; old config/disk IDs must not be reused.
No promise of physical bucket-object deletion follows from deregistration.
