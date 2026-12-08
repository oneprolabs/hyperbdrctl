# CLI Connection and Security

The wrapper detects OS/architecture and uses isolated cache/configuration.
Before downloading, provide an exact `HYPERBDRCTL_VERSION` and independently
reviewed `HYPERBDRCTL_ARCHIVE_SHA256`. A checksum fetched from the same release
alone is not independent trust. Downloads and cache reuse without a matching
trusted digest stop; never derive/approve a digest automatically to bypass this
gate. A separately reviewed `HYPERBDR_WORKFLOW_CLI` local build is an alternative.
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
`HYPERBDRCTL_VERSION` pins an existing stable release together with its trusted
archive digest. Unattended latest adoption is suspended. Never silently
substitute another version after download or trust-verification failure.

## Workflow Version Pin

Before the first CLI command of a new workflow, from the plugin root:

```bash
node scripts/cli-manager.js --new-workflow
```

Save JSON `lockFile` and explicitly pass
`HYPERBDR_WORKFLOW_CLI_LOCK=<returned absolute path>` on every invocation
(PowerShell uses `$env:`). Keep the path in checkpoints and reuse it for login,
resume and waits. Even `--refresh` cannot switch an existing workflow pin.
Damaged locks/binaries stop active workflows rather than silently replacing them.
Only new workflows adopt updates. Local overrides are not downloaded/replaced.
Use `node scripts/cli-manager.js --refresh` for an independent update check.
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

After every verified login/switch, before the normal login summary/menu:

```bash
$HYPERBDRCTL license list --page 1 --page-size 50 -o json
```

Follow all response pagination. Count effective unexpired DR licenses only,
using explicit total/used/available/expiry fields. Exclude non-DR/invalid/expired
records. Missing/ambiguous/incomplete data remains "Unable to verify"; never
infer balances from hosts, orders, activation output or `license_valid`.
Evaluate expiry within seven days from now only for parseable dates.

```text
========== LICENSE STATUS ==========
Effective DR licenses: <count / Unable to verify>
Used: <count / Unable to verify>  Available: <count / Unable to verify>
Next expiry: <date / None found / Unable to verify>
<Within seven days: prepare renewal or additional licenses.>
<Zero capacity: purchase and activate a subscription, or add a license,
before protecting additional hosts.>
====================================
```

Inventory is read-only and nonblocking for login/menu; no automatic purchase,
activation or cleanup. Sync/Drill still recheck current capacity before writes.
For insufficient new-host capacity show separately:

```text
========== INSUFFICIENT LICENSE CAPACITY ==========
Available: <count>  New host demand: <count>  Shortfall: <count>
1. Purchase and activate a subscription, or add licenses.
2. Assess cleanup of an already synchronized host, then recheck capacity.
Cleanup is not guaranteed to release licenses. I will show exact hosts,
resources, dependencies and impact and ask for separate consent first.
===================================================
```

## Browser Purchase (Preferred)

Read current `config get` and full license inventory. Ask the user to manually
open that BDR environment (never a hardcoded URL), verify tenant/organization,
and open License and Add/Purchase License. Do not launch or navigate a browser
through shell, Orca or host tools. Show type/quantity/term/impact choices.
The user handles credentials/captcha, payment and final order submission.
Do not place unspecified orders or repeat pending orders. Wait read-only,
then reread all license pages. Stop on browser/CLI disagreements.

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
verification. Report sanitized type/state/total/used/available. On errors or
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
