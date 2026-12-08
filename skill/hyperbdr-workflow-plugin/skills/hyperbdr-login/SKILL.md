---
name: hyperbdr-login
description: "Guide login or switching between HyperBDR service environments using isolated CLI configuration or browser sessions, then verify connectivity read-only. Use before a HyperBDR workflow; source registration, target clouds and DR operations are outside this skill."
metadata:
  short-description: "Sign in to or switch HyperBDR environments"
---

# HyperBDR Login

Establish/switch a session through workflow option 1 or a direct login request.
After every verified login/switch, prominently report the read-only license
inventory before returning to `hyperbdr-workflow`. Use English for the guided
experience by default, preserving user-supplied names/identifiers exactly.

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
- TLS bypass requires nonproduction confirmation and separate consent.
  Production certificate errors stop the flow.
- Login does not authorize host, cloud, Sync, Drill or cleanup operations.

## 1. Prepare Private Input

Automatically initialize the environment file; POSIX may also use
`skills/hyperbdr-login/scripts/init-environment-file.sh`. Default:

`${XDG_CONFIG_HOME:-$HOME/.config}/hyperbdr-tool/environment.env`

Preserve existing content and report the actual absolute path. Require
owner-only access (0600 on POSIX, restricted Windows ACL), outside the plugin
and archives. Check required-field presence without printing contents.
Confirm the target even if a session already exists.

```text
Which HyperBDR service URL would you like to connect to?
For example: https://192.168.x.x:10443/
Enter your username and password in the private file I prepared:
<actual absolute file path>
Reply "Done" when finished; do not send passwords in chat.
Is this a test environment? Skipping TLS certificate verification is allowed
only for a confirmed nonproduction test environment.
```

## 2. Confirm the Environment

Reuse checkpoint `HYPERBDR_WORKFLOW_CLI_LOCK` on every wrapper call. Standalone
login without a lock first runs `node scripts/cli-manager.js --new-workflow`.
Retain the absolute lock path for the entire login/DR workflow; do not switch
versions mid-flow. Respect explicit local CLI overrides without downloading.
See [`../../README.md`](../../README.md) for updates/cache fallback.

```text
<workflow-cli> --version
<workflow-cli> config get -o json
```

Show sanitized URL, scene and TLS state, then confirm connection/switch.
Read installed `config set --help`; pass credentials through supported secure
input/isolated process configuration, never password arguments/logs/replies.

## 3. Confirm TLS Policy

`HYPERBDR_INSECURE=true` in a file is not authorization. Separately confirm
nonproduction status and permission to skip verification. Explain this is only
for test environments. Without consent retain TLS verification, never
automatically enable insecure to fix certificate errors.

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

Before the menu, always read:

```bash
<workflow-cli> license list --page 1 --page-size 50 -o json
```

Follow response pagination through every page. Count only effective unexpired
DR licenses using explicit total/used/available/expiry fields. Exclude invalid,
expired and non-DR records. Missing, ambiguous, inconsistent or incomplete data
must say "Unable to verify". Never infer balances from host counts, orders or
`host detail license_valid`; that diagnostic field alone is not a Sync veto.

Warn separately for expiry within seven days of now, with exact dates and
advance renewal/additional-license advice. Do not infer unparseable expiry.
Inventory is read-only, does not buy/activate/modify licenses and does not
block the menu.

```text
========== LICENSE STATUS ==========
Effective DR licenses: <count / Unable to verify>
Used: <count / Unable to verify>  Available: <count / Unable to verify>
Next expiry: <date / None found / Unable to verify>
<Within seven days: prepare renewal or additional licenses now.>
<Zero availability: purchase a subscription and activate it, or add a license,
before protecting additional hosts.>
====================================
```

Show this separately before the ordinary login summary and seven-option menu,
even on inventory failure. Sync/Drill still require fresh preflights.
Save only totals, used/available, seven-day expiry counts/dates, pagination
completeness and query time, not raw/sensitive records.

## Handoff

```text
login-complete
endpoint: <sanitized service URL>
scene: <scene>
tls: <verified/insecure-authorized>
config_scope: <plugin-isolated>
readonly_check: <successful query category and time>
license_inventory: <all-page summary; mark unknown fields explicitly>
next: <return to hyperbdr-workflow and let the user choose from seven options>
```

```text
The HyperBDR environment is connected and verified read-only.
License status is shown separately above.
Configuration is stored only in the plugin's isolated directory.
Login does not register hosts, create gateways or start synchronization.
Return to the HyperBDR onboarding guide to choose your next step.
```
