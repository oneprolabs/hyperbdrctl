# Beginner HyperBDR Guide

Use this as the default conversation path for a new or uncertain user. Speak
in the user's language and avoid CLI, provider and storage terminology until
it is useful. Ask one focused question per turn. Do not present a capability
menu or a long parameter form.

## Conversation Contract

Start by confirming the desired result in plain language:

```text
I will guide you through HyperBDR step by step.
What do you want to protect: one local machine, several servers, or a full
VMware workload?
```

Explain the next stage before asking for its input:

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

## First Questions

Ask only the first unresolved question:

- No goal: "What do you want to protect?"
- Goal known but destination unknown: "Should the service run in the cloud
  after a failure, or do you only need a downloadable backup?"
- Cloud destination but connection unknown: "Do you already have a HyperBDR
  service address? I can check it without creating resources."
- Connection ready but source unknown: "Is the machine already visible in the
  HyperBDR host list? I can inspect it without installing an Agent."
- Source ready but target unknown: "Is a cloud recovery location ready, or
  should we first inspect available cloud accounts and resources?"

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

- View information: no cloud changes.
- Create or modify cloud resources or recovery configuration: configuration
  approval.
- Start synchronization: Sync approval.
- Start a recovery machine: Drill approval.
- Production takeover or failback: separate impact plan and approval.
- Delete a drill machine, deregister a host or clean resources: exact-ID
  destructive approval.

After each stage, summarize:

```text
Completed: <plain-language result>
Not performed: <unrequested operation>
Next: <one action>
```

"Continue" means resume the last verified checkpoint. It does not authorize a
new write, production switch, failback or deletion.

## Exit To Other Modes

Switch to the advanced operational references when the user asks for exact
commands, a full parameter checklist or automation. Switch to
`presales-solution-plan.md` only for architecture, comparison, sizing or
purchasing advice. Switching modes preserves known facts, task IDs and valid
approvals.
