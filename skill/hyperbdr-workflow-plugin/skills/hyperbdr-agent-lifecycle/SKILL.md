---
name: hyperbdr-agent-lifecycle
description: "Install or uninstall a HyperBDR source Agent, deregister a source host, or reconnect an existing Linux Agent. Distinguish host software removal, platform deregistration and validation-instance cleanup; reuse known inputs and execute only separately authorized operations."
---

# Agent Lifecycle

Use this focused entry for Agent installation, removal, source deregistration
and reenrollment. Do not enter cloud-account/storage onboarding for these tasks.
Resolve paths from this canonical skill directory.

## Fast Routing

Reuse the current environment, pinned CLI/session, source identity and private
credential location. Ask only for missing/conflicting facts; keep progressive
and all-at-once input equally available. A plan is not authorization.

| User outcome | Route |
| --- | --- |
| Install an Agent | Existing Linux SSH or Windows WinRM installer; first inspect OS, endpoint and services |
| Uninstall an Agent | Exact vendor uninstaller with separate data/package-removal disclosure |
| Deregister a source | Supported `host deregister`; retain original host/task ID and wait for absence |
| Register back after deregistration | Existing Agent reuse/start; never substitute production-site VM registration |
| Delete a drill machine only | Validation cleanup, not Agent uninstall or source deregistration |

Read only the relevant section of the shared
[source-host reference](../hyperbdr-workflow/references/source-host.md).
For source deregistration/validation cleanup use the relevant section of the
[DR lifecycle](../hyperbdr-workflow/references/dr-lifecycle.md).
Windows keeps its existing platform-specific helpers; the reconnect helper
below is Linux/systemd only.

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

- Already registered correctly: verify and finish without restarting.
- Old deregistration pending: read its original task; never force/replay.
- Running correct-target Agent but missing platform record: investigate
  communication read-only; do not reinstall/restart.
- Stopped correct-target Agent after old record removal: authorize only the
  identified service start and, if desired, enabling at boot.
- No Agent: obtain matching current target install guidance and installation
  consent. Download/execute provenance checks still apply.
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
