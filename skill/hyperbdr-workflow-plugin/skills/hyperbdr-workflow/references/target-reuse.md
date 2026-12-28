# Discover And Reuse Targets

This gate precedes account, gateway and bucket creation templates for every
new-host configuration. Adding/installing/registering a host alone stops after
source readback: do not expand it into target onboarding. Adding a host with
protection continues through this gate; Sync still needs separate authorization.

## Bounded Discovery

Reuse the one initial `readiness.js` summary, not another broad inventory fan-out.
That summary is not complete candidate evidence. Read complete pagination and
exact details only for the requested target kind using installed supported help.
Reuse scoped discovery caches; refresh selected exact targets before writes.
Another host's pending Sync does not block new-host setup or replay that Sync.

Validate product, immutable connection/tenant context, provider, region,
storage mode, account access, permissions, readiness and provider-specific
compatibility. Do not invent a same-account restriction between recovery
accounts and Object targets; validate their actual supported relationship.
An account and a storage target are separate dependencies.

## Deterministic Proposal

From the plugin root run the existing private session entry with a sanitized
normalized JSON object on stdin, not raw API responses or credentials:

```text
node scripts/workflow-state.js target-plan /absolute/private/session.json
```

Input schema example (IDs are illustrative, never defaults):

```json
{
  "intent": "configure",
  "mode": "object",
  "contextId": "verified-session-context-id",
  "hostId": "new-source-id",
  "inventories": {
    "account": {
      "contextId": "verified-session-context-id",
      "status": "verified",
      "complete": true,
      "candidates": [{"id": "account-id", "compatible": true, "ready": true}]
    },
    "storage": {
      "contextId": "verified-session-context-id",
      "status": "verified",
      "complete": true,
      "candidates": [{"id": "storage-id", "compatible": true, "ready": true}]
    }
  }
}
```

Use the session's pinned `executionContext.id` as `contextId`; endpoint alone
does not isolate different tenants. `mode` is `object` or `block`. Normalize
only observed evidence: `complete` means every page was read; `compatible`
and `ready` require current detail checks, not names or historic checkpoints.
Set `pending: true` for unresolved original creation tasks. Query errors,
missing checks or incomplete pagination remain unknown, never absent.

- Explicit selection: pass `selected.account` and/or `selected.storage` IDs.
  Exact-match and validate; a missing selected ID requires resolution, not a
  silent fallback to creation or another candidate.
- One compatible candidate: propose reuse in the bounded approval. Do not
  silently apply or ask for its already stored valid credentials again.
- Multiple compatible candidates: show names, provider/region and short IDs,
  ask for a choice; never choose the first item.
- Previous target: only when the user requests it, pass `reusePrevious: true`
  and sanitized `previous: {contextId, account, storage}`. Fresh validation is
  still mandatory. Persist only these scoped IDs as hints, not evidence or
  authorization; never copy credentials or a previous host configuration.
- No compatible registered target: create only the missing dependency after
  bounded approval. For Object, first resolve cloud bucket existence. Pass
  `bucket: {contextId, status: "verified", exists: true, id}` to register an
  existing bucket. New bucket creation requires verified `exists: false` and
  explicit `createNewBucket: true`; neither is consent to execute.

`discover`, `validate`, `reconcile`, `resolve-selected`, `resolve-bucket` and
`choose` mean resolve that gap before proposing writes. Read original pending
tasks, never submit replacements. The planner does not fetch data or assert
that supplied evidence is true. Its output is not an approved executable plan:
translate a complete proposal into the existing revisioned
[workflow-state.md](workflow-state.md) propose/review/approve protocol with
exact supported invocations, fresh exact-target detail, quota and full previews.

## New Host, Shared Target

Reusing storage does not mean cloning a previous host's boot configuration.
Regenerate source ID, all disks and mappings, OS/architecture/BIOS/UEFI checks,
capacities, full Object metadata and instance/IP-specific fields. Prior network,
security, image and flavor preferences are candidates only; validate them for
this host. Use the complete provider configuration file and metadata gates.
Do not modify shared accounts, buckets or gateways implicitly.

Present one short bounded proposal in the user's language:

```text
Found reusable targets: <account and storage names / IDs / region>.
Will reuse: <exact existing resources>; create/register: <only missing items or none>.
Will configure: <new host and fresh disk/recovery settings>.
Impact/cost: <new changes and ongoing shared storage usage; unknowns explicit>.
Stop after: configuration readback. No Sync, Drill, takeover or deletion.
Do you authorize this exact configuration plan?
```

An exact selected resource becoming unavailable before execution requires
replanning, not automatic replacement. No measured latency reduction is implied.
