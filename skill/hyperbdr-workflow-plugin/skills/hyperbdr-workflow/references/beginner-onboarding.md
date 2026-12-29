# Beginner HyperBDR And HyperMotion Guide

Use this as the default conversation path for a new or uncertain user. Speak
in the user's language and avoid CLI, provider and storage terminology until
it is useful. For a known stage, ask one focused question per turn. When the
request itself is genuinely ambiguous across multiple supported actions, use
the numbered action choices in
[intent-and-scope.md](intent-and-scope.md#ambiguous-intent) instead of a generic
question; that targeted disambiguation is not a capability menu. Do not present
a capability menu or a long parameter form.

## Conversation Contract

Use the [recommendation-first default](conversation-protocol.md#recommendation-first-default).
The stages below are an internal route, not an opening checklist to show users.

First follow [product-context.md](product-context.md). Reuse an explicitly
named product or the current user-confirmed context. When both product and
goal are unknown, ask only:

```text
Do you need ongoing protection so machines can recover after a failure
(HyperBDR), or to move machines to a new environment (HyperMotion)?
```

Explain the distinction only as needed: HyperBDR is for ongoing disaster
recovery; HyperMotion is for migration to a new environment. Do not ask a
newcomer for `scene`, `dr` or `migration` values. If the product is already
known, skip this question and ask the next missing fact.

For "Enter HyperMotion", acknowledge the selected migration context, then
reuse or ask for its service address; do not ask what needs protection.
For another installation prompt with a different service, reuse the installed
plugin and save an independent environment using
[product-context.md](product-context.md). "Save/add" keeps the current connection;
"connect/switch" or "configure and verify" verifies and activates without asking
again. Repeated information reuses the saved environment. Offer a sanitized
environment list when asked which connections are available; resolve only genuine
account/name ambiguity. Switching does not redirect running tasks.
For "Install Agents from this CSV", retain the current confirmed product;
without one, resolve the product before connecting or installing.
Explain the next stage before asking for its input. For HyperBDR:

1. Goal: what machines and services need protection, and where they should run
   after a failure.
2. Connection: HyperBDR is the management platform; first confirm its address
   and read-only connection status.
3. Source: the source is the physical or virtual machine being protected;
   first inspect registered hosts.
4. Cloud target: this is where a recovery machine runs; inspect existing
   accounts and resources before deciding whether to reuse or create them.
5. Recovery configuration: disk, network, image and recovery-machine settings;
   show supported choices instead of asking the user to invent technical IDs.
6. Sync: copy source data to the cloud; this is a real operation and needs
   separate confirmation.
7. Drill: start an isolated recovery machine to test recoverability; cloud
   resources may incur cost.
8. Business validation: a booted machine is not proof that the application is
   usable; validate services and data.
9. Takeover/failback: discuss production switching only when explicitly
   requested and after reviewing its impact.

For HyperMotion, guide the user through the migration goal, management
connection, source machines, destination resources, supported migration
configuration, synchronization and validation. Ask about cutover only when
requested and after checking actual support and impact. Do not insert Drill,
DR capacity requirements or failback as mandatory migration stages. Verify
each requested capability; an unavailable step is a stated limitation, not
permission to invent an API or substitute a DR action.

## First Questions

For another host, retain the confirmed product and connection. Source-only
addition ends at registration readback. If protection is also requested,
follow [target-reuse.md](target-reuse.md): discover existing targets before asking
whether the user has an account or bucket. Recommend a single validated match
within one bounded approval; show a concise choice only for multiple matches.

Ask only the first unresolved question, unless the request itself is ambiguous
across multiple actions; in that case apply Ambiguous Intent first:

- Product unknown: use the protection-versus-migration question above.
- HyperBDR known but no goal: "Which machines or services need protection?"
- HyperMotion known but no goal: "Which machines do you want to move, and
  where should they run?"
- Goal known but destination unknown: "Should the service run in the cloud
  after a failure, or do you only need a downloadable backup?"
- Cloud destination but connection unknown: "Do you already have a HyperBDR
  service address? I can check it without creating resources."
- Connection ready but source unknown: "Is the machine already visible in the
  HyperBDR host list? I can inspect it without installing an Agent."
- Source ready but target unknown: "Is a cloud recovery location ready, or
  should we first inspect available cloud accounts and resources?"

The recovery/failure questions above apply to HyperBDR. For HyperMotion,
ask about the selected migration service address, existing source inventory
and destination instead, one unresolved question at a time.

Do not ask RTO, RPO, region, storage mode, database version or bandwidth until
the answer could change the next step. When one becomes necessary, explain it:

```text
This affects recovery speed and cost, so I need to confirm one thing:
which matters more, faster recovery or lower ongoing cost?
```

## Beginner Safety And Progress

Use read-only commands first and describe the effect before running them.
Translate returned IDs into names and purposes. Keep secrets in the private
input flow; never ask users to paste an API key into chat.

Separate these confirmations:

- Choose/switch product or management connection: no host or cloud changes.
- View information: no cloud changes.
- Create or modify cloud resources or recovery configuration: configuration
  approval.
- Start synchronization: Sync approval.
- Start a recovery machine: Drill approval.
- Production takeover or failback: separate impact plan and approval.
- Migration cutover: separate support check, impact plan and approval.
- Delete a drill machine, deregister a host or clean resources: exact-ID
  destructive approval.

After each stage, give a brief verified result and one next action/question.
Do not repeat context, IDs or unrequested-operation lists unless the environment
changed or the distinction matters to safety. For example:

```text
The source is registered. Next I will check existing recovery accounts to reuse.
```

"Continue" means resume the last verified checkpoint. It does not authorize a
new write, production switch, failback or deletion.

For a mid-guide product/environment switch, preserve known facts and original
task receipts under their original context. Verify the new connection before
using it; a failed switch leaves the old context intact. Explain briefly that
switching does not move installed Agents or redirect a running batch. Do not
restart the entire questionnaire or reuse old environment-specific approvals.

## Exit To Other Modes

Switch to the advanced operational references when the user asks for exact
commands, a full parameter checklist or automation. Switch to
`presales-solution-plan.md` only for architecture, comparison, sizing or
purchasing advice. Switching modes preserves known facts, task IDs and valid
approvals.
