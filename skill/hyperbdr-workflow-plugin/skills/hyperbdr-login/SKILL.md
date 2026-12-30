---
name: hyperbdr-login
description: "Save, list, log in or switch HyperBDR/HyperMotion environments, including successive integration setup prompts; inspect the active connection and verify isolated CLI authentication read-only. Source-machine SSH/WinRM login belongs to Agent lifecycle."
metadata:
  short-description: "Enter or switch HyperBDR and HyperMotion contexts"
---

# HyperBDR Login

At stage boundaries follow [stage guidance refresh](../hyperbdr-workflow/references/conversation-protocol.md#stage-guidance-refresh)
using onboarding guidance, preserving the current connection and task receipts.

Use the [recommendation-first default](../hyperbdr-workflow/references/conversation-protocol.md#recommendation-first-default).
Keep handoff fields internal; show only the connection result, material security
warnings and the next necessary action. Do not output every section below.

First read
[`../hyperbdr-workflow/references/product-context.md`](../hyperbdr-workflow/references/product-context.md).
Reuse an explicit product/current confirmed choice, or ask the beginner's
protection-versus-migration question once. HyperBDR maps to `dr`, HyperMotion
to `migration`; inspect installed help before applying either. Never infer
the product from the plugin name, CLI default or an API path.
Use the selected product name in prompts and summaries below.

For new product contexts and explicit switches, use the runtime `init`,
`save`, `list` and `switch` commands in that reference. Reuse the plugin when a
later setup prompt supplies another service; adding a connection is not an
upgrade. Save-only requests preserve the active environment. Explicit connect,
switch, or configure-and-verify requests already authorize read-only verification
and activation without another confirmation. APIKey and username/password
are the managed authentication methods. Do not use `config set` to overwrite
an active revision. `switch` performs read-only `config get`, `config check`
and one-row `host list`
before activation; failure retains the original context. Independent browser/
OAuth helpers below do not activate a product-managed context.

Establish/switch a CLI connection when the progressive workflow needs it or
on a direct login request. Reuse the known service URL and the workflow's
collection preference: progressive questions or the complete relevant login
input set together. Do not force one style or repeat known fields.
Follow `../hyperbdr-workflow/references/conversation-protocol.md`.
Reuse the same workflow-state session path for the same context; use a separate
session/configuration for another product/environment and retain the original
task's reconciliation path. Record only sanitized
endpoint/verification facts, never login secrets. Login alone grants no resource
write consent, and a separate OAuth session does not verify CLI capabilities.
For workflow onboarding,
prefer supported CLI authentication and verification; independent OAuth/API
helpers below do not substitute for unsupported CLI authentication.
After verified login/switch, retain read-only license evidence before returning
to `hyperbdr-workflow`; show it only when requested or relevant to the current
goal. Use the user's language, preserving supplied names/identifiers exactly.

## Security Boundaries

- Require Node.js 22+. Use `node scripts/init-private-input.js environment`
  from the plugin root, especially on Windows. POSIX shell scripts are wrappers.
- Never request/echo/store passwords, captchas, cookies, tokens or sensitive
  URLs in chat. Use only plugin-isolated CLI configuration, never system defaults.
- For unsupported login pages/captchas, use the confirmed target's browser flow;
  never guess pages, tenants or a default SaaS environment.
- The plugin never launches or navigates browsers, including through Orca,
  shell commands or host browser tools. Ask the user to manually open the
  confirmed environment. Do not claim a browser was opened by the plugin.
- Only after explicit user confirmation of page completion may the plugin call
  the one-time local callback. Do not ask users to open callback URLs.
  Manual return does not prove identity or authorize business operations.
- Use PKCE only with provider-confirmed OIDC settings; isolate encrypted sessions.
  OAuth issuer and business API base URL are separate confirmed settings,
  not assumed to equal `https://hyperbdr.com`.
- Managed connections default to insecure TLS under the plugin's configured
  policy. Disclose disabled certificate verification before connecting; it
  permits interception and is not recommended for production. Preserve an
  explicitly selected or reused policy; do not change it to fix a certificate
  error or add a repeated TLS-confirmation gate.
- Login does not authorize host, cloud, Sync, Drill or cleanup operations.

## 1. Prepare Private Input

Automatically initialize the environment file; POSIX may also use
`skills/hyperbdr-login/scripts/init-environment-file.sh`. Default:

`${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/environment.env`

Preserve existing content and report the actual absolute path. Require
owner-only access (0600 on POSIX, restricted Windows ACL), outside the plugin
and archives. Check required-field presence without printing contents.
For a healthy verified session in the same workflow, resume without asking
for credentials or reconfirming the unchanged target. Confirm a new/switch target.

### Installer Connection Preset

The installer saves named managed environments through `--url` and `--api-key`;
use `list` and reuse the returned context rather than asking for credentials.
Older installations may have `installer-connection.json` in the root private
configuration home. New managed contexts default to insecure TLS. This file is outside the
plugin and skill directories. Do not read or print its secret contents into
the conversation. Use the workflow wrappers, which read it and inject the
address, ApiKey and TLS policy into the CLI process environment without putting
the key in argv. A key requires CLI help advertising `config set --api-key`;
unsupported CLI versions stop instead of silently using password login.

Reuse a supplied address/key; do not ask for a username/password when ApiKey
authentication is selected. Installation reports `connectionVerified:false`:
it does not prove authentication, connectivity or license availability.
Reuse an explicit connection/switch request and perform supported read-only
verification before calling it connected. Changing the saved address must not
reuse its previous ApiKey; use `product-context.js save` for isolated managed
environments rather than replacing the preset. A preset never authorizes Agent
or cloud resource operations.

```text
Which <selected product> service URL would you like to connect to?
For example: https://192.168.x.x:10443/
Enter your username and password in the private file I prepared:
<actual absolute file path>
Reply "Done" when finished; do not send passwords in chat.
```

Without an installer preset, use the managed context's configured TLS policy;
do not introduce a different manual-input default or another confirmation.

## 2. Confirm the Environment

Reuse checkpoint `HYPERBDR_WORKFLOW_CLI_LOCK` on every wrapper call. Standalone
login without a lock first follows
[`../hyperbdr-workflow/references/cli-installation.md`](../hyperbdr-workflow/references/cli-installation.md):
automatically prepare the official latest stable CLI by running
`node scripts/cli-manager.js --new-workflow --refresh`.
No separate CLI installation approval or independent digest is required.
Retain and pass the absolute lock path for the entire login/product workflow. Do not switch
versions mid-flow. Respect explicit local CLI overrides without downloading.
See [`../../README.md`](../../README.md) for updates/cache fallback.

```text
<workflow-cli> --version
<workflow-cli> config get -o json
```

Show sanitized URL, scene and TLS state; clarify only an unresolved target,
not an already explicit connection/switch request.
Verify that scene matches the selected product, not just that a value exists.
Use a separate private configuration for a different context; activate it for
new operations only after authenticated read-only verification succeeds.
Failure must not overwrite the previously verified connection.
Read installed `config set --help`; pass credentials through supported secure
input/isolated process configuration, never password arguments/logs/replies.

## 3. Confirm TLS Policy

Reuse the managed context's exact-address TLS policy, including an explicitly
saved `insecure:false`. New contexts default to `insecure:true`; disclose the
interception risk without a separate confirmation. The npm installer has no
certificate-verification flag; do not invent one. Do not change saved policy
because verification failed. CLI downloads and OAuth discovery retain their
own HTTPS validation; the service policy does not apply to them.

## 4. Authenticate

### Manual Browser Return Is Unverified

For manual login or absent provider-confirmed OIDC:

```bash
node skills/hyperbdr-login/scripts/browser-login.js login --url <confirmed-environment-url>
```

After target/TLS consent, start a one-time loopback callback. The helper reports
`opened=false`, `mode=manual_browser` and waits; this is not a launch failure.
Ask the user to open the confirmed environment URL manually. Do not invoke
browser tools or claim WorkBuddy Connector integration.
The user handles the page; do not read cookies, storage or tokens.
Only after explicit user confirmation of completion:

```bash
node skills/hyperbdr-login/scripts/browser-login.js complete
```

This reads private state and makes one GET to a strictly validated random
`127.0.0.1` port. The user/browser need not open the callback. Its random path,
Host check, GET-only policy and ten-minute expiry must remain intact; never
expose it publicly or bind `0.0.0.0`.

```bash
node skills/hyperbdr-login/scripts/browser-login.js status
node skills/hyperbdr-login/scripts/browser-login.js clear
```

Result: `browser_returned_unverified`, `identity_verified=false`,
`api_verified=false`. This is not a credential, connected claim, license
inventory authorization, API session or source/target-write permission.
Use separately supported OAuth, session exchange or official API authentication
to verify identity. `clear` removes only this local reminder.

### OAuth/OIDC and API Adapter

Only with confirmed discovery, public client ID and PKCE settings:

```bash
node skills/hyperbdr-login/scripts/oauth-login.js login \
  --issuer <confirmed-oidc-issuer> \
  --client-id <registered-public-client-id>
```

Use Authorization Code + PKCE, random loopback callback and `state` validation.
The helper reports only the path to a private `oauth-authorization-*.json`
file. Ask the user to read that file locally and manually open its short-lived
`authorization_url` on the same machine; never read or paste its contents into
chat/logs or invoke a browser tool. The file is removed after return, rejection
or timeout. Stop if the user's browser cannot reach the runtime loopback;
never expose the listener publicly. Exchange tokens and save the encrypted
session in the isolated private directory.

```bash
node skills/hyperbdr-login/scripts/oauth-login.js status
node skills/hyperbdr-login/scripts/oauth-login.js refresh
node skills/hyperbdr-login/scripts/oauth-login.js logout
```

The independent Adapter reads encrypted state, refreshes near expiry and sends
`X-Auth-Token`, without changing hyperbdrctl token caches. GET may refresh/retry
once after 401; never replay writes. Set confirmed `HYPERBDR_API_BASE_URL`
before login; changing it requires fresh OAuth login. Optional
`HYPERBDR_API_VERIFY_PATH` must be a confirmed read-only route.

```bash
node skills/hyperbdr-login/scripts/hyperbdr-api-adapter.js verify
```

Allow only `/api/...` or `/hypermotion/...` at the configured HTTPS base URL.
No redirects. Redact sensitive JSON; never echo non-JSON response bodies.
POST/PUT/PATCH/DELETE require exact-scope consent and `--allow-write`.
Use private JSON `--body-file`, not chat or command-line body data.

Transport validation does not confirm business methods/bodies/pagination/schemas
or authenticate legacy CLI. Obtain official contracts; stop rather than guess.
Claim API connectivity only after the confirmed read-only route returns 2xx.
Without API settings say "OAuth session established; HyperBDR API not yet
verified", mark licenses unknown, and never fall back to unauthenticated CLI.

### Standard CLI Authentication

Prefer supported noninteractive secure CLI authentication. If page login,
captcha or initial confirmation is required, ask the user to manually open the
confirmed environment and complete it. Manual return alone remains unverified.
Verify through the isolated CLI:

```text
<workflow-cli> config get -o json
<workflow-cli> host list -o json
```

Config presence/browser clicks are insufficient. Stop on authentication,
certificate, endpoint mismatch or unauthorized read-only errors. Do not switch
targets or execute subsequent writes.

## 5. Inventory Licenses After Every Login

After verified CLI login, read supported license inventory:

```bash
<workflow-cli> license list --page 1 --page-size 50 -o json
```

For HyperBDR, follow response pagination through every page. Count only effective unexpired
DR licenses using explicit total/used/available/expiry fields. Exclude invalid,
expired and non-DR records. Missing, ambiguous, inconsistent or incomplete data
must say "Unable to verify". Never infer balances from host counts, orders or
`host detail license_valid`; that diagnostic field alone is not a Sync veto.

For HyperMotion, inventory only supported read-only license data and identify
migration entitlement only when the returned contract verifies its meaning.
Otherwise report migration capacity as "Unable to verify"; do not display
DR capacity as migration capacity or apply the DR-only summary below.
License inventory failure does not block Agent installation.

Warn separately for expiry within seven days of now, with exact dates and
advance renewal/additional-license advice. Do not infer unparseable expiry.
Inventory is read-only, does not buy/activate/modify licenses and does not
block resuming the next configuration stage.

```text
========== LICENSE STATUS ==========
Effective DR licenses: <count / Unable to verify>
Used: <count / Unable to verify>  Available: <count / Unable to verify>
Next expiry: <date / None found / Unable to verify>
<Within seven days: prepare renewal or additional licenses now.>
<Zero availability: additional protection cannot be started with this capacity.>
====================================
```

The detailed status block above is for an explicit license-status request, not
the default login reply. Otherwise show at most a brief relevant capacity/expiry
warning and resume the next unresolved goal stage, even on inventory failure.
Do not turn unknown capacity into a purchase requirement or an Agent install
blocker. Do not return an operation menu or cleanup suggestion.
If complete inventory confirms zero usable capacity, show the manual SaaS
subscription guidance in
[`cli-workflow.md`](../hyperbdr-workflow/references/cli-workflow.md): sign in at
the SaaS matching the confirmed API Key service endpoint: https://hyperbdr.com
for HyperBDR or https://motion.hyperbdr.com for HyperMotion. Do not identify the
service from the secret itself. On HyperBDR, open
https://hyperbdr.com/set-up/serial after login, then click **ADD**; for failback,
first click **failback** at the page's upper right to switch scenario. Do not
invent a migration-specific page path. The user completes any purchase manually. Do not
show a purchase-needed message for failed/incomplete queries, put an API Key in
the link, or claim payment proves activation. Recheck inventory after the user
returns. Sync/Drill still require fresh preflights.
Save only totals, used/available, seven-day expiry counts/dates, pagination
completeness and query time, not raw/sensitive records.

## Handoff

Keep this structured handoff in internal state, not the default chat reply.
For users, report verified connection and the next step in one or two sentences,
plus any material TLS warning. The longer examples are reference detail only.

```text
login-complete
product: <HyperBDR or HyperMotion>
context_file: <verified immutable contextFile>
workflow_session: <session file retained as HYPERBDR_WORKFLOW_SESSION, if present>
endpoint: <sanitized service URL>
scene: <scene>
tls: <verified/insecure-authorized>
config_scope: <plugin-isolated>
readonly_check: <successful query category and time>
license_inventory: <all-page summary; mark unknown fields explicitly>
next: <resume the next unresolved configuration stage in hyperbdr-workflow>
```

```text
The <selected product> environment is connected and verified read-only.
License status is shown separately above.
Configuration is stored only in the plugin's isolated directory.
Login does not register hosts, create gateways or start synchronization.
Resume the next unresolved stage of the stated goal.
```
