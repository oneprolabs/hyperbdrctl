---
name: hyperbdr-troubleshoot
description: "Diagnose HyperBDR/HyperMotion connection, registration, cloud-account, configuration, Sync and Drill failures or stuck tasks. Reconcile original task state read-only before proposing retries, replacements or cleanup."
---

# Troubleshoot HyperBDR And HyperMotion

Read [intent and scope](../hyperbdr-workflow/references/intent-and-scope.md)
and [product context](../hyperbdr-workflow/references/product-context.md).
Reuse the original context, CLI lock, session and exact resource/task IDs.
Do not switch environments to make a query succeed. Advice from supplied
evidence does not require a fresh login; label what remains unverified.

## Failure Receipts And Product Knowledge

For a managed CLI failure, read
[failure diagnostics](references/failure-diagnostics.md). The wrapper prints
a private incident ID. Inspect that incident before collecting bounded
read-only evidence in its original context. Diagnostic capture never retries
the original operation and does not authorize a repair.

Diagnose using maintained guidance and actual read-only evidence. SourceLens
is a separate tool for the maintainer's product learning, not a plugin
integration, runtime dependency or user-workflow step. Do not invoke or install
it as part of onboarding or incident handling, or require its credentials.
Report concrete evidence gaps and the next supported check instead of routing
the user to a knowledge service. Product advice is not live proof.
For explicitly requested maintenance of the guidance, read
[learning cycle](references/learning-cycle.md). Do not start that maintenance
cycle merely because a user asks for backup setup or failure diagnosis.

## Evidence First

1. Identify the failing stage and most recent verified result. Reuse supplied
   errors without asking for secrets or raw credential-bearing logs.
2. Inspect the pinned CLI's relevant help, then supported read-only task,
   detail, steps and complete paginated inventory. Retain original IDs.
3. Separate local launch/configuration, transport, authentication, backend
   rejection and unknown task outcomes. Do not infer a root cause from a
   generic message or an exit code alone.
4. Report the observed state, evidence, unresolved possibilities and the next
   smallest supported check. Redact credentials, sensitive URLs and raw bodies.
5. Propose a bounded remedy only after evidence supports it. Obtain appropriate
   consent for changed configuration, restart, reinstall, delete or resubmission.

"Account already existed" is returned backend text, not proof that the expected
account is visible, healthy or reusable. Inspect all inventory pages and exact
account details in the original context. If no matching record is found, report
the contradiction and original task/error evidence; do not invent a network
failure or submit another create.

An SSH preflight failure alone does not distinguish unreachable transport,
rejected authentication and noninteractive sudo failure. Run the applicable
separate read-only checks without logging credentials. Supplied password means
password authentication; supplied key means key authentication, without hidden
fallback. A running Agent missing from inventory requires endpoint/identity/
communication diagnosis, not automatic reinstallation.

For `050000` and `050010`, preserve the original task/trace and failed step;
their product definitions are not established by the consulted knowledge.
Choose checks from the actual failed stage, not from the code alone.
When task evidence points to networking, identify control endpoint, gateway
and transition host, then verify the actual address, port, direction and proxy
behavior of the failing hop using supported diagnostics.
A public Console hostname does not establish private
routing, and outbound NAT does not establish inbound connectivity. Check the
installed provider's network-mode contract rather than infer it from field
names. Do not prescribe 100 Mbps, switch network modes or rebuild a gateway
without topology evidence and approval for changed cost/exposure.

Account `available` is not proof its original background task finished.
Use each resource's actual terminal states instead of one generic success
string. Compare timestamps and timezones before correlating heartbeat errors
with a failed snapshot; later timeouts do not prove an earlier cause.
Slow downloads, sleeping processes and low CPU are observations, not a
definitive hang. Inspect bytes/progress and the exact original process before
retrying; an outer bootstrap retry may not cover its nested package downloads.

## Offline Source Diagnosis

First identify whether the source uses Agent or Agentless. Explain the checks
for that deployment only; do not mix an Agent service with an Agentless VM.

### Agent Host Offline

Tell the user to check these possibilities rather than assert one cause:

- Machine power: is the physical/virtual machine shut down, suspended, rebooting
  or otherwise unavailable? Verify its actual power state; SSH failure alone
  does not prove shutdown.
- Machine network: can this Agent machine reach its configured service endpoint?
  Check DNS, route, firewall, TLS and outbound access. For preproduction/SaaS,
  explicitly check whether the machine also needs an approved network proxy.
  Configure it for the actual Agent service using supported settings, not just
  the user's computer or an interactive shell; do not assume shell settings
  reach the running service.
- Agent service: is the installed service stopped, disabled, crashed or failing?
  Inspect actual service/process status and redacted recent logs; do not guess
  service names or treat a running process as proof of successful heartbeats.
- Agent installation: was the Agent uninstalled or removed? Check actual package,
  service and installation records before distinguishing absent from stopped.

Report observed versus unverified causes and ask the user to check missing
evidence, or use existing authorized read-only lifecycle diagnostics. If the
machine and service are running, continue with configured endpoint, identity
and communication checks. Missing proxy is a possibility, not a diagnosis from
offline status alone. Power-on, proxy changes, service start/restart and Agent
installation/reinstallation each require their own disclosed impact and consent.
After repair, verify the exact original host heartbeat in its original context;
do not automatically submit Sync or other business operations.

### Agentless Offline Through Sync Proxy

For preproduction or SaaS environments, an offline Sync Proxy can make its
associated Agentless hosts appear offline. Match the exact host -> VMware site
-> Sync Proxy relationship and check proxy heartbeat/connectivity first.
Agentless VMs have no source Agent service to troubleshoot. Keep this path
focused on Sync Proxy, VMware site access and the associated VM's actual state.

Explicitly tell the user: "The Agentless hosts depend on Sync Proxy. When that
proxy cannot reach this preproduction/SaaS service because of network egress
restrictions, configure an approved network proxy on the Sync Proxy machine
and its actual running service/container to restore connectivity. Configuring
only your computer or this SSH shell does not configure the running Sync Proxy."

Label this as a suspected cause until verified. Check the selected service's
actual endpoint, DNS, outbound route/firewall, TLS and proxy authentication,
and preserve direct access to ESXi/vCenter and required internal endpoints.
Use the deployment's supported proxy configuration; do not invent environment
variables, container names, ports, proxy addresses or CLI flags. Ask only for
missing approved proxy details through private inputs, never credentials in
chat. An offline status alone does not prove that a network proxy is required.

Before a configuration change, disclose exact node/service, proxy scope,
internal bypass rules and any restart interruption to all dependent hosts;
obtain separate authorization. Never bypass TLS validation as a network fix.
After an authorized repair, verify the original Sync Proxy is online, then
the original site and associated hosts. Connectivity recovery does not restart
or replay Sync, Drill or an unresolved original task automatically.

## Route Only The Failing Stage

- Platform login/authentication: [login](../hyperbdr-login/SKILL.md).
- Source Agent/services/CSV: [Agent lifecycle](../hyperbdr-agent-lifecycle/SKILL.md).
- Account/storage/boot settings: the matching provider reference in
  [workflow](../hyperbdr-workflow/SKILL.md), not another provider's template.
- Sync/Drill/cleanup: [DR lifecycle](../hyperbdr-workflow/references/dr-lifecycle.md)
  and [wait protocol](../hyperbdr-workflow/references/long-running-tasks.md).
- HyperMotion: [migration capability limits](../hyperbdr-workflow/references/hypermotion-onboarding.md);
  do not import DR cleanup or license semantics.

Timeout, disconnection and stopped local polling leave the outcome unknown.
Read/wait the original task; never replay create/apply/Sync/boot/clean to find
out what happened. Report when monitoring stops and the precise next read.
Do not invent cloud SDK calls, browser automation or unsupported API routes.
