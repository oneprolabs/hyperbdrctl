---
name: hyperbdr-troubleshoot
description: "Diagnose HyperBDR/HyperMotion connection, registration, cloud-account, configuration, Sync and Drill failures or stuck tasks. Reconcile original task state read-only before proposing retries, replacements or cleanup."
---

# Troubleshoot HyperBDR And HyperMotion

After an update follow [stage guidance refresh](../hyperbdr-workflow/references/conversation-protocol.md#stage-guidance-refresh)
for the failing stage; retain original receipts and never retry to test an update.

Use the [recommendation-first default](../hyperbdr-workflow/references/conversation-protocol.md#recommendation-first-default).
Show the observed problem and next useful check, not every possible cause.
Preserve explicitly required targeted checks (such as the three Sync Proxy
checks) concisely; expand only the relevant branch after evidence arrives.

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

An offline Sync Proxy can make its associated Agentless hosts appear offline
in private, preproduction or SaaS environments. Match the exact host -> VMware
site -> Sync Proxy relationship before diagnosing the affected connection.
Agentless VMs have no source Agent service to troubleshoot. Keep this path
focused on Sync Proxy, VMware site access and the associated VM's actual state.

Explicitly give the user these three checks, in this order, in their language:

1. Check whether the Sync Proxy service is stopped or abnormal. Inspect the
   actual service/container state and redacted recent logs; do not guess names
   or treat a running process as proof that communication is healthy.
2. Check whether the Sync Proxy machine is powered off, suspended or rebooting.
   Confirm its actual power state; failed SSH alone does not prove shutdown.
3. Check whether communication between this Sync Proxy and its configured
   HyperBDR service is abnormal. If so, identify and resolve the communication
   problem, then verify the original proxy heartbeat and associated hosts.

Provide a next step for the observed cause, not a generic reinstall suggestion.
Network proxy configuration is one possible communication remedy, not the
default diagnosis. For preproduction/SaaS egress restrictions, explicitly explain
that an approved network proxy may be needed on the Sync Proxy machine and its
actual service/container. Configuring only the operator's computer or SSH shell
does not configure the running Sync Proxy.

Label this as a suspected cause until verified. Check the selected service's
actual endpoint, DNS, outbound route/firewall, TLS and proxy authentication,
and preserve direct access to ESXi/vCenter and required internal endpoints.
Use the deployment's supported proxy configuration; do not invent environment
variables, container names, ports, proxy addresses or CLI flags. Ask only for
missing approved proxy details through private inputs, never credentials in
chat. An offline status alone does not prove that a network proxy is required.

For firewall or relay guidance, show source Sync Proxy, actual destination
hostname/IP, outbound TCP destination port and purpose. Read the configured
control endpoint from sanitized deployment configuration: HTTPS without an
explicit port uses 443, HTTP uses 80; an explicit port takes precedence. The
Console browser address is not proof of the Sync Proxy control endpoint.
Download/update endpoints may be separate.

#### Environment-Specific Port And Relay Prompt

Use the original verified API Key connection's endpoint from the pinned product
context, never the Key string or an unrelated active default. Do not print the
Key. Saved but unverified installer settings are not verified connectivity.

- Verified `https://hyperbdr.com`: show `hyperbdr.com:443/TCP` as the connected
  HyperBDR SaaS service destination.
- Verified `https://motion.hyperbdr.com`: show `motion.hyperbdr.com:443/TCP` as
  the connected HyperMotion SaaS destination; do not relabel it HyperBDR.
- Other verified endpoints: use the exact configured hostname and explicit
  port, otherwise HTTPS 443 or HTTP 80. Preserve custom SaaS ports too. Call it
  the selected service, not preproduction merely because of its hostname.

These values establish the connected service's port, not every Sync Proxy
runtime requirement. Compare the actual Sync Proxy control endpoint with that
environment. If it differs or is unread, say the runtime destination is pending
verification and do not claim a complete forwarding plan. List separately any
verified download/update destinations; do not infer them from the API Key.

Present this bounded message in the user's language, filling only known facts:

```text
Environment: <verified product and service origin; API Key omitted>
Connected service: <hostname>:<port>/TCP
Sync Proxy control destination: <verified runtime hostname:port or unverified>
Direction: Sync Proxy -> destination (outbound)
If direct access is blocked, ask your network administrator to allow this
destination or provide an approved relay reachable from the Sync Proxy machine.
Relay path: Sync Proxy -> <relay address:operator-selected listening port>
           -> <verified control destination:original port>
The relay listening port is your network's choice, not necessarily the target port.
```

For a supported forward HTTP proxy, verify HTTPS CONNECT support for the exact
target and configure the actual service/container using its supported mechanism.
For TCP forwarding, verify the deployment supports that topology and preserve
TLS hostname/SNI and certificate validation; simply replacing an HTTPS hostname
with a relay IP can break TLS. Keep internal VMware/storage routes and approved
bypass rules. Do not invent proxy flags, silently edit the endpoint/context or
claim shell proxy variables configure the running service. Ask for only missing
relay details privately; require impact/consent before applying or restarting.

Uncited maintenance knowledge reports private-deployment candidates TCP
10443/30080 and SaaS candidates TCP 443/80. These are investigation hints, not
universal firewall requirements. No separate preproduction port table was
verified. Confirm each actual endpoint/port from deployment configuration or
version-matched documentation before prescribing forwarding. Do not require
all four ports or invent inbound access to Sync Proxy.

Distinguish the operator-provided proxy listening port from HyperBDR's
destination port and show both separately when known. Do not assume an HTTP
proxy forwards arbitrary TCP or that Sync Proxy supports a specific proxy
setting; verify the actual runtime's supported configuration. Keep VMware and
storage data paths separate from HyperBDR control/heartbeat communication.

Before power-on, service start/restart or configuration changes, disclose the
exact machine/service, affected dependent hosts and required impact/consent.
For network changes also disclose proxy scope,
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
