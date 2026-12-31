# CLI Connection and Security

The wrapper detects OS/architecture and uses isolated cache/configuration.
Follow [`cli-installation.md`](cli-installation.md): the official latest stable
CLI is downloaded automatically when needed, with publisher checksum and
compatibility checks. No separate approval file or independent digest is required.
Optional exact `HYPERBDRCTL_VERSION`/`HYPERBDRCTL_ARCHIVE_SHA256` pins remain
supported. A local `HYPERBDR_WORKFLOW_CLI` build is an alternative.
Plugin installation itself does not download or execute the CLI.

```bash
export HYPERBDR_PLUGIN_ROOT="/path/to/hyperbdr-workflow-plugin"
export HYPERBDRCTL="$HYPERBDR_PLUGIN_ROOT/skills/hyperbdr-workflow/scripts/hyperbdrctl"
```

```powershell
$env:HYPERBDR_PLUGIN_ROOT = "C:\path\to\hyperbdr-workflow-plugin"
$env:HYPERBDRCTL = Join-Path $env:HYPERBDR_PLUGIN_ROOT "skills\hyperbdr-workflow\scripts\hyperbdrctl.ps1"
```

Assets cover `linux|darwin|windows` and `amd64|arm64`. Unsupported runtimes stop
and may use a compatible `HYPERBDR_WORKFLOW_CLI` override. Explicit
`HYPERBDRCTL_VERSION` pins an existing stable release; an optional
`HYPERBDRCTL_ARCHIVE_SHA256` must match. Never silently substitute another
version after a pinned-version download or verification failure.

## Workflow Version Pin

Before the first CLI command of a new workflow, run from the plugin root:

```bash
node scripts/cli-manager.js --new-workflow --refresh
```

Save JSON `lockFile` and explicitly pass
`HYPERBDR_WORKFLOW_CLI_LOCK=<returned absolute path>` on every invocation
(PowerShell uses `$env:`). Keep the path in checkpoints and reuse it for login,
resume and waits. Even `--refresh` cannot switch an existing workflow pin.
Damaged locks/binaries stop active workflows rather than silently replacing them.
Only new workflows adopt updates. Local overrides are not downloaded/replaced.
Use `node scripts/cli-manager.js --check-latest` for a non-installing update check.
See [`../../../README.md`](../../../README.md) for concurrency/cache/offline/
stale-lock rules. Disclose: "Using a verified cached version; the latest version
could not be confirmed." Update failure does not authorize business retries.

## Read-only Initialization

```bash
$HYPERBDRCTL --version
$HYPERBDRCTL config get -o json
$HYPERBDRCTL host list -o json
$HYPERBDRCTL cloud-account list -o json
$HYPERBDRCTL oss list -o json
$HYPERBDRCTL config set --help
```

Use supported secure input/process variables from the private file:

```bash
HYPERBDR_HOST=https://<server>:10443 \
HYPERBDR_USERNAME=<username> \
HYPERBDR_PASSWORD=<password> \
HYPERBDR_SCENE=dr \
$HYPERBDRCTL host list -o json
```

Placeholders are illustrative, never real secrets saved to chat/logs/history.
Do not use system-level/other CLI `config set`, including Huawei workflows.
Test-only `HYPERBDR_INSECURE=true` requires explicit nonproduction and bypass
consent after showing URL/risk; apply solely to plugin `XDG_CONFIG_HOME`.
Production certificate errors stop, never automatically enable insecure.

## OAuth Adapter Boundary

The independent adapter below is not part of CLI onboarding and must not be
used to bypass unsupported CLI commands or authentication. Its presence does
not expand the progressive guide's capabilities.

`skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js` independently uses OAuth
HTTP sessions, not a simulated hyperbdrctl token cache. Before login confirm
`HYPERBDR_API_BASE_URL` and read-only `HYPERBDR_API_VERIFY_PATH` with the provider;
API base may differ from issuer.

```bash
node "$HYPERBDR_PLUGIN_ROOT/skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js" verify
node "$HYPERBDR_PLUGIN_ROOT/skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js" request \
  --method GET --path /api/<confirmed-read-route>
```

Only `/api/` and `/hypermotion/` under the same HTTPS base are allowed.
Use `X-Auth-Token`, no redirects, automatic expiry refresh; GET retries at most
once after 401, never writes. Redact sensitive responses. Obtain official or
verified-compatible method/body/pagination/schema contracts, never infer them
from route names. Non-GET needs scoped consent, `--allow-write` and private
`--body-file`. Unsupported CLI OAuth remains unsupported, not verified.
If users send secrets, ask them to stop; do not repeat/save those secrets.

## Login License Notice

After verified CLI login/switch, before resuming the next goal stage:

```bash
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
```

Follow all response pagination. Count effective unexpired DR licenses only,
using explicit total/used/available/expiry fields. Exclude non-DR/invalid/expired
records. Missing/ambiguous/incomplete data remains "Unable to verify"; never
infer balances from hosts, orders, activation output or `license_valid`.
Evaluate expiry within seven days from now only for parseable dates.

Keep the complete inventory verification internal. Default replies show only
the relevant outcome and available capacity; add one short expiry warning with
the exact date/time and timezone when expiry is imminent. Do not show license
UUIDs, `apply_scene`, `license_valid`, null bindings, pagination counts, validity
start times or a per-field audit trail unless explicitly requested or necessary
to explain a verified blocker. Never copy/retype/correct identifiers repeatedly
in the reply; resolve discrepancies against structured evidence before replying.
Do not assert that a null binding is normal or auto-allocation is guaranteed
without verified support; diagnose internally if it affects the operation.
The detailed block below is optional for an explicit detailed-status request,
not the normal login, activation or pre-Sync reply.

```text
========== LICENSE STATUS ==========
Effective DR licenses: <count / Unable to verify>
Used: <count / Unable to verify>  Available: <count / Unable to verify>
Next expiry: <date / None found / Unable to verify>
<Within seven days: prepare renewal or additional licenses.>
<Zero capacity: additional protection cannot be started with this capacity.>
====================================
```

Inventory is read-only and nonblocking for configuration; no automatic purchase,
activation or cleanup. For verified zero usable capacity, show the manual SaaS
subscription entry below once, then resume unrelated configuration.
Sync/Drill still recheck capacity before writes.
For an explicitly requested operation with insufficient new-host capacity:

```text
========== INSUFFICIENT LICENSE CAPACITY ==========
Available: <count>  New host demand: <count>  Shortfall: <count>
This operation is paused. No hosts will be omitted or cleaned automatically.
===================================================
```

## License Subscription

### Short Purchase Handoff

Prefer the installed CLI's supported `license payment-link` over SaaS login,
page navigation and ADD instructions. Verify pinned help first (verified here
with v1.4.0 help); do not silently replace an active CLI pin. This command
creates a checkout link, not a payment or an activated License. Keep it a managed
write under capability license.payment-link, not a read-only inventory command.
Use the original verified connection/scene, exact invocation, bounded approval
and dispatch/receipt protocol. A purchase request can authorize preparing the
specified link, never submitting payment; do not add a separate "show link?"
round trip. If context is already verified, do not require browser login.

Reuse known quantity, period and renewal preference. Quantity is 1-999. If the
only quantity is a verified shortfall, propose that quantity for confirmation
alongside any missing period rather than silently choosing a purchase size.
For DR, --period month|year is required; ask one combined question for missing
choices, e.g. "How many licenses, and monthly or yearly?" Do not silently choose
an annual commitment. Auto-renew defaults false; do not add --auto-renew unless
explicitly selected. For migration omit both period and auto-renew. The command
uses the current environment and scene, not a guessed --scene flag. Current
help documents DR and migration; verify failback support explicitly before
offering a failback checkout. Never switch a pending workflow context to obtain
a link. Represent the selected purchase scope in the reviewed plan targets and
parameters; prepare the link through the wrapper, never a raw checkout API.

Supported command shapes (use the workflow wrapper, not a system CLI):

```text
license payment-link --quantity 2 --period month -o json
license payment-link --quantity 2 -o json
```

Return only a fresh, verified command-result URL as one clickable purchase
link and one completion cue: "[Buy License](<returned Stripe URL>). Review the
plan, quantity, renewal terms and total on Stripe, then pay. Tell me when done;
I'll check availability." Do not include portal login/ADD steps when this works.
Use a URL parser to check HTTPS, hostname exactly checkout.stripe.com, no
userinfo and no nonstandard port before offering a Stripe URL. Never build a
URL from an ID, reuse a historic live link, strip URL fragments or alter the
returned URL. Unexpected hosts, malformed links or credential-bearing URLs
must not be presented as verified Stripe checkout. Do not open or submit the
checkout yourself. Keep session URLs out of source, memory, logs, checkpoints
and shared reports; show only in the requesting user's private conversation.
Retain only credential-free preparation receipts. A timeout or unknown result
is not permission to replay link generation; inspect supported original evidence
or explain the unresolved outcome. Generate a replacement only on an explicit
new request after resolving the previous outcome as far as supported.

After "paid", "done" or equivalent, recheck applicable entitlement in the
original context without another approval just for the read. Never equate a
generated URL, checkout visit or user's payment statement with activation.
Payment does not authorize Sync/Drill/takeover or replay of a pending task.
If link generation is unavailable/unsupported, explain briefly and use the
fallback below, without upgrading a pin or changing the scene silently.

### Manage Automatic Renewal

User-confirmed SaaS navigation: on the License page, click **manage
Subscriptions** to manage whether automatic renewal is enabled. Preserve the
button label as **manage Subscriptions** in user-facing replies. This entry
exists in SaaS, not preprod. Resolve the actual connection environment, not its
display name or API Key contents. Do not show this button or claim a self-service
renewal control exists in preprod; do not redirect a preprod subscription to a
different SaaS account. For other/private environments, availability is unverified.

For HyperBDR SaaS, link to https://hyperbdr.com/set-up/serial. For HyperMotion
SaaS, direct the user to its License page from https://motion.hyperbdr.com;
do not invent a License or subscription-management deep link. Do not invent a
Stripe customer-portal URL from a checkout URL. This is optional management,
not a prerequisite for using the direct Stripe purchase link.

When renewal is relevant to a SaaS purchase, append at most one short sentence:
"To turn automatic renewal on or off, open the License page and click manage
Subscriptions." Make License page clickable only when its path is confirmed.
When asked specifically how to change renewal, give that entry directly without
asking for quantity, billing period or creating another payment link. The user
changes the setting manually; do not claim it was changed or that cancellation
has an immediate refund/termination effect without evidence. Renewal terms
must remain visible before payment; a management entry is not consent to enable
renewal silently. Preprod replies omit the unavailable entry; if asked, briefly
state that preprod has no manage Subscriptions button and that self-service
renewal management there is unavailable through this documented path.

### Portal Fallback Only

Default to a short purchase handoff, not a purchasing questionnaire. Reuse the
confirmed service endpoint, business scenario and verified capacity shortfall;
do not ask these again or ask whether the user wants the link. For an explicit
purchase/subscription request, provide the matching entry immediately without
requiring CLI login, a fresh inventory or a host/configuration questionnaire.
For a prerequisite failure, establish the applicable shortfall first; unknown
coverage is not proof that a purchase is required.

Use one clickable entry, one short navigation sentence and one return cue.
For HyperBDR the direct entry is https://hyperbdr.com/set-up/serial; tell the
user to sign in to https://hyperbdr.com first if not already signed in, then
open that entry and click ADD. Do not repeat the home URL and serial URL in a
long numbered checklist. Add only the failback switch when that scene applies.
For HyperMotion use https://motion.hyperbdr.com; do not invent its purchase
deep link or page controls. Ask at most one question only if the portal or
scenario is genuinely unresolved. Do not ask for payment details, billing
identity, a screenshot, order ID, activation code or API Key merely to provide
the link. The user chooses the offered plan, quantity and payment in the portal;
mention a verified shortfall once if useful, without inventing a price or SKU.

Keep execution safeguards internal unless they explain an actual blocker.
Do not append routine disclaimers about every unrelated operation or repeat
the saved-progress explanation. Never claim payment or activation succeeded
without evidence. After "paid", "done" or equivalent, recheck applicable
entitlement in the original context without asking for another confirmation
just to perform the read. Return only the verified capacity and next step;
payment does not authorize new business writes or replay an uncertain task.

When complete inventory confirms no usable License or insufficient capacity for
the requested operation, provide this user-confirmed SaaS entry. Also provide it
on an explicit subscription request. Query failures, incomplete inventory and
unknown entitlement semantics are not evidence that the user needs to buy.

Select the SaaS entry from the API Key's confirmed service endpoint in the
original connection context, never from the secret's prefix or contents:

- https://hyperbdr.com: provide https://hyperbdr.com for HyperBDR sign-in.
  After login, open https://hyperbdr.com/set-up/serial and click **ADD**.
- Failback in the HyperBDR context: sign in at https://hyperbdr.com and open
  https://hyperbdr.com/set-up/serial. Click **failback** at the upper right of
  the page to switch the licensing scenario, then click **ADD** to subscribe
  in that scenario. This page selection does not execute operational failback.
- https://motion.hyperbdr.com: provide https://motion.hyperbdr.com for
  HyperMotion sign-in and subscription guidance. Do not route this account to
  HyperBDR or invent a migration deep link or ADD/page layout not yet confirmed.
- Other/private endpoints: do not infer a SaaS account association or send its
  API Key to either SaaS. Confirm the intended licensing portal separately.

1. Ask the user to sign in at the matching SaaS entry using their intended account.
2. Follow only the confirmed page/scenario steps above.
3. Review subscription options and complete the subscription manually.
4. Ask the user to reply when finished; re-read the complete License inventory
   in the original workflow context. Report actual capacity before resuming.

This fallback navigation is user-provided, not an independent
browser verification. Do not promise prices, immediate activation or automatic
binding to another/private deployment. The API Key is not a browser login and
must never appear in the link. Do not call createCheckOutSession directly or
retain live Stripe checkout URLs, launch/navigate browsers, or place/repeat orders.
Do not replay a pending operation or start Sync/Drill/takeover merely because the
user completed payment; preserve existing authorization and original-task checks.
This also applies to migration, failover and failback.

### Migration And Failback Entitlement Scope

Identify the requested operation before judging License eligibility. DR capacity
does not establish migration or failback entitlement; migration capacity does not
establish failback entitlement either. Conversely, do not assume failback needs
a separate paid License when the product contract has not established that rule.
Only report missing/insufficient entitlement when supported inventory explicitly
establishes the applicable type, validity and capacity. Otherwise say that
migration/failback authorization cannot yet be verified, not that it must be bought.

For migration, use the confirmed motion.hyperbdr.com connection's SaaS entry,
not the HyperBDR License page. For failback, use the user-confirmed **failback**
scenario switch at the upper right of the HyperBDR License page before **ADD**.
Navigation is confirmed by the user; entitlement coverage, prices and capacity
still require evidence. For ambiguous account/scenario combinations, confirm
the intended context rather than redirect credentials or change active tasks.

Suggested failback message when entitlement cannot be verified:

```text
Failback coverage is not yet verified; an additional purchase may not be needed.
Open [License subscriptions](https://hyperbdr.com/set-up/serial) after signing
in to HyperBDR, select failback at the upper right, then ADD to review options.
When finished, reply "done" and I will recheck coverage.
```

For verified missing/insufficient failback entitlement, replace the opening with
the exact verified result and counts where meaningful. Retain the manual steps
and execution boundaries. License availability never proves that the installed
CLI supports failback or that the production recovery plan is ready.

Suggested message (localize to the user's language and substitute verified facts;
select missing or insufficient based on evidence, not both; do not invent counts):

```text
There is no usable License for this operation.
Open [License subscriptions](https://hyperbdr.com/set-up/serial) after signing
in to HyperBDR, then click ADD to select a plan and complete payment.
When finished, reply "done" and I will recheck availability.
```

For an explicit purchase request, omit the missing-License claim unless already
verified. For insufficient capacity, replace it with the verified shortfall.
For an explicit HyperMotion purchase request, use this shorter portal handoff:

```text
Open [HyperMotion](https://motion.hyperbdr.com), sign in and complete your
subscription in the portal. When finished, reply "done" and I will recheck
the available migration entitlement.
```

## Offline Activation (Alternative)

Only for explicit offline selection or a page offering activation-code import:

```bash
$HYPERBDRCTL license reg-code -o json
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
```

`reg-code` is read-only, not activation. Registration codes may be shown.
Explain only verified available channels: vendor licensing portal with product/
edition/type/quantity selection; authorized vendor/channel support; or official
offline activation tools with controlled transfer back. Never invent portal
addresses, entitlement types, validity or supported channels.
Activation codes belong in a local file, never chat:

```text
${HYPERBDR_ACTIVATION_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/license.activation}
```

Automatically initialize it using `node scripts/init-private-input.js license`;
preserve existing files, enforce owner-only permissions and report the actual
path. The user writes one code line. Reject missing, empty or ambiguous multiline
input. Never log contents, hashes, shell traces or raw sensitive arguments.

```text
Activation file detected: <sanitized path>
I will use its code to activate the current HyperBDR environment.
The code will not appear in replies or logs.
Do you confirm license activation?
```

After separate consent use `scripts/activate-license.sh`; do not construct
sensitive chat commands. Activation success still needs all-page license
verification. Report activation verified plus available capacity in one sentence;
add only a relevant short expiry warning and the next action/question. For example:
"License activated and verified; 20 units available. Expires <date/time/timezone>;
renew before expiry." Use the user's language and verified entitlement units.
Keep IDs and inventory/binding diagnostics internal unless specifically needed.
Do not claim that activation or sufficient capacity authorizes Sync. On errors or
uncertain submission, read inventory first and never blindly repeat activation.

## Preview, Wait and Checkpoint

For supported writes run the same command with `--preview-request`, checking
provider, region, name, host and dependency IDs. Redact secret preview fields
before displaying, including `auth_key`/`auth_cert`.

```bash
$HYPERBDRCTL cloud-account create --cloud-type huawei --storage-type block --help
$HYPERBDRCTL cloud-account create --cloud-type huawei --storage-type block \
  --preview-request ...
```

Huawei Block authentication commonly needs AK/SK/region, but actual flags come
from current provider help, not historical `--auth-region-id` assumptions.
This does not permit minimal gateway or boot-config requests.

After task/resource submission, wait on the original ID, then detail/list.
Use the feedback and account-monitoring helper in
[`long-running-tasks.md`](long-running-tasks.md) for long waits. A successful
`cloud-account wait` can coexist with a running background task; check both.
Timeout, partial success and unknown submission require read-only verification,
not retries. Checkpoints retain stage/time/sanitized names/IDs/state/task/next
action, never credentials, cookies, signed URLs or raw requests.
A checkpoint is not a substitute for authorization.
