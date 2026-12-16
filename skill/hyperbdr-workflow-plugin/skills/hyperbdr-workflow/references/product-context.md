# Product Selection And Switching

Use this before onboarding, login or an explicit product/environment switch.
The shared runtime is `scripts/product-context.js` in the plugin root.
It isolates connection revisions and binds new sessions/batches, but is not
proof of complete HyperMotion automation.

## Runtime Entry

Keep one plugin root configuration home in `HYPERBDR_WORKFLOW_CONFIG_HOME`.
Use the existing workflow CLI lock for verification and later commands.
From the plugin root:

```bash
node scripts/product-context.js init
node scripts/product-context.js create /absolute/private/context-input.json
node scripts/product-context.js list
node scripts/product-context.js switch /absolute/private/contexts/uuid/context.json
node scripts/product-context.js resolve
```

`init` returns the actual private input path and preserves existing input.
Fill `name`, `product` (`hyperbdr` or `hypermotion`), `url`, `insecure`, and
exactly one authentication method: `apiKey`, or `username` plus `password`.
To reuse already known credentials without asking for them again, set
`credentialsFrom` to a verified `contextFile`, or `installer` for the saved
plugin installer preset, leaving raw credential fields blank.
Reuse is explicit and restricted to the exact same address; another address
requires its own credentials. A different product still needs fresh
scene-scoped verification before activation.
Never print the completed input or put credentials in command arguments.
The TLS value follows the operator's existing policy; a switch is not a new
TLS exception or a certificate-error workaround.
`create` returns an immutable revision's `contextFile` without activating it.
Use that actual returned path, not the illustrative path above.
Changes to address, product or credentials create another revision.

`switch` checks installed scene/authentication support, exact config readback
and authenticated `config check` plus a one-row `host list`, then atomically
updates the active pointer.
Unsupported CLI versions or failed checks leave the previous active context.
The active default applies only to new unpinned commands.
`resolve` returns only sanitized metadata, never credentials.

Run `workflow-state.js init` after selection; it pins the verified active
context. Retain the returned session file as `HYPERBDR_WORKFLOW_SESSION` on
every wrapper call. An explicit `HYPERBDR_WORKFLOW_CONTEXT` pins the same
returned context file for standalone commands. Conflicting pins are refused.
For a fresh unplanned session, `bind-context` with `contextFile` can bind an
already verified context; existing planned/pending sessions cannot be retargeted.
An unverified candidate cannot be selected for business commands.
The Bash and PowerShell wrappers both run through the shared resolver; a
direct system CLI or a legacy remote helper outside these entrypoints is not
intercepted.

## Resolve The Intended Product

- An explicit HyperBDR request selects `dr`; HyperMotion selects `migration`.
- Reuse the current user-confirmed product for neutral requests such as
  installing Agents. Do not ask again just because the input is a CSV.
- If neither product nor goal resolves the choice, ask one plain-language
  question: "Do you need ongoing protection for recovery after a failure
  (HyperBDR), or to move machines to a new environment (HyperMotion)?"
- A clear protection or migration goal can identify a candidate. Briefly
  reflect that interpretation; ambiguous backup, synchronization or cloud
  requests do not determine a product. A goal conflicting with the current
  product requires clarification, not an automatic switch.

The CLI default `dr`, plugin name, service address and `/hypermotion/` API
prefix are not evidence of user intent or product availability.

## Verify The Selected Context

Keep intended product separate from verified connection. Reuse known inputs;
ask for the chosen product's service address only when missing. Follow the
login skill using the existing pinned CLI and plugin-isolated configuration.
Inspect installed help for scene support and explicitly use `dr` or
`migration` through supported configuration/process inputs on subsequent calls.
Read back the exact endpoint and scene, and make a supported authenticated
read-only query under that context. A successful query confirms access, not
every product operation or entitlement.

Keep the previous context untouched while verifying a different context in a
separate private configuration home. Do not edit a live task's configuration
or installer preset in place; a different address must not inherit credentials
without explicit selection and successful verification. Use the shared runtime
above rather than editing a profile revision in place.

Report selected product, sanitized endpoint and verification state. Only after
successful verification may the new context be used for new operations. On
failure retain the previous context and explain the pending requirement.
Keep sanitized product/scene, endpoint and configuration reference in the
checkpoint. The managed wrappers enforce scene/endpoint overrides and session
pins; checkpoint facts alone do not authorize writes or intercept direct CLI use.

## Switch Without Redirecting Existing Work

Accept natural requests such as "Enter HyperMotion", "Switch to HyperBDR" or
"Use the migration test environment". An explicit request supplies the product
choice; clarify only missing address, ambiguous connection or conflicting goal.

A switch affects new operations only. Existing batch jobs, original tasks,
resource IDs and approvals remain bound to their original product, endpoint
and private configuration. Preserve the original checkpoint and use a separate
workflow session for a different product/environment; switching explanation
style within the same context still uses the same session.
If a submission is pending, retain its original read-only reconciliation path.
Never replay it, retarget its remaining hosts or carry its approval to the new
context. Local switching does not cancel remote work.

Switching does not deregister hosts, replace Agents, move resources or start
Sync, Drill or migration cutover.

## Route Only Verified Capabilities

HyperBDR uses the protection/recovery guidance. HyperMotion follows migration
preparation, source/target discovery, supported configuration, synchronization,
validation and separately authorized cutover only where actual CLI/helper
capabilities have been verified. Do not relabel DR Drill/failover commands as
migration cutover or impose DR license rules on migration. Read
[hypermotion-onboarding.md](hypermotion-onboarding.md) for the staged migration
guidance and current cutover limitation.

Reuse CSV, SSH/WinRM and Agent helpers only after checking the selected-context
support of the requested operation. For example, the existing Linux reconnect
helper requires `dr`; do not invoke it for `migration` or remove that check as
part of onboarding. Installation is not blocked by an unrelated license query.
Unsupported migration steps must be reported at that step, without sending the
user through the DR workflow or claiming a complete migration.
