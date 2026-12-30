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

## Manual SaaS Subscription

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

This navigation is user-provided, not a CLI purchase capability or independent
browser verification. Do not promise prices, immediate activation or automatic
binding to another/private deployment. The API Key is not a browser login and
must never appear in the link. Do not call createCheckOutSession, generate or
retain Stripe checkout sessions, launch/navigate browsers, or place/repeat orders.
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
Failback License coverage has not yet been verified.
This does not mean you must purchase an additional License.

To check subscription options:
1. Sign in at https://hyperbdr.com.
2. Open https://hyperbdr.com/set-up/serial.
3. Click failback at the upper right to switch the licensing scenario.
4. Click ADD to open the subscription dialog for that scenario and review coverage.

Reply after confirming or completing the subscription. I will recheck the
available entitlement evidence in the original environment. Payment alone does
not verify failback support or authorize failback, reverse synchronization,
production cutover, cleanup or replay of an existing operation.
```

For verified missing/insufficient failback entitlement, replace the opening with
the exact verified result and counts where meaningful. Retain the manual steps
and execution boundaries. License availability never proves that the installed
CLI supports failback or that the production recovery plan is ready.

Suggested message (localize to the user's language and substitute verified facts;
select missing or insufficient based on evidence, not both; do not invent counts):

```text
There is no usable License for this operation.
Your saved configuration and progress are preserved. The affected operation
has not been submitted.

To subscribe:
1. Open https://hyperbdr.com and sign in to your account.
2. After login, open https://hyperbdr.com/set-up/serial.
3. Click ADD to view the subscription dialog and complete your subscription.

Reply when finished. I will recheck License availability before the next step.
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
