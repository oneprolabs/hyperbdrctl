# Onboarding Guide

For first-time users unfamiliar with HyperBDR. Guide one stage at a time:

`Connect -> Register source -> Add target cloud -> Create gateway -> boot-config -> Sync -> Drill`

Do not require all commands, internal IDs or credentials up front.

## Welcome

Always show these seven entries when onboarding begins, even when already
configured/connected. A short URL, DR scene and TLS summary may precede them,
but cannot hide, merge or replace entries, especially source registration.

```text
Welcome to the HyperBDR onboarding guide.

I can help you:
1. Sign in to or switch HyperBDR service environments
2. Register a source host (Linux/Windows Agent)
3. Add a target cloud account and gateway
4. Continue disaster recovery configuration for an existing source host
5. Continue from an existing target gateway
6. View the current environment and resources only
7. Start the complete disaster recovery workflow

Choose a number, or describe the operation you want to perform.
```

Option 2 is new-source registration, not merely checking registered hosts.
Ask local or remote first. Local: detect the executing device's OS, version,
architecture, Agent and disks without asking the user to select an OS.
Remote: ask Linux/Windows and SSH/WinRM/RDP/existing management channel.

Option 1 invokes [`hyperbdr-login`](../../hyperbdr-login/SKILL.md), not just
`config get`: select the URL, initialize/check private fields, handle required
browser/captcha steps, confirm TLS risk and verify isolated CLI authentication.
After verified login and the separate license notice, return to all seven
entries. Login does not register hosts, create gateways or start Sync.

Explicit requests such as "Register a host", "Create a gateway" or "Start Sync"
may route directly. "Just look" is Discover only. "Start the HyperBDR onboarding
guide" must show the complete menu.

## First Use

Briefly explain capabilities: isolated environment connections; local/remote
Linux/Windows registration and Agent checks/install/start/verification;
OpenStack/Huawei/Alibaba target accounts and Block/Object storage;
complete discovery, gateway previews, boot-config, licenses, Sync, Drill,
task monitoring and cleanup. Then ask for an entry, not three forms at once.

For the full workflow, ask progressively:

```text
1. Would you like to connect to a HyperBDR service now?
   Confirm its URL and fill the private environment file.
2. Which source host should we register: this machine or a remote host?
   I will detect the local OS; only remote hosts need an OS selection.
3. Which target cloud: OpenStack, Huawei or Alibaba? Block or Object storage?
```

## Sign In

Delegate to `hyperbdr-login`:

1. Ask for the service URL using plain language, not "endpoint".
2. Automatically create a private file and give its actual absolute path.
3. Ask whether this is a test environment; explain that TLS bypass is allowed
   only for confirmed nonproduction testing and needs explicit consent.
4. Open the confirmed login page if necessary; the user handles credentials/captcha.
5. Verify identity and matching service URL through isolated read-only queries.
6. Show the separate full-page license inventory, then the seven-entry menu.

## Register a Source

Ask local/remote, remote OS/channel if applicable, and possible existing Agents.
Automatically run `node scripts/init-private-input.js source` from the plugin
root (POSIX compatibility: `skills/hyperbdr-workflow/scripts/init-source-input.sh`).
Return the actual path. The user fills it and replies "Done"; never ask for
copying, chmod, passwords, private keys or signed installation commands in chat.
Preserve existing files.

For local hosts, do not require remote credentials. Detect:

```text
Windows: product name, version/build, system type, architecture, Agent services,
         communication URL and disks through read-only PowerShell.
Linux: uname, /etc/os-release, architecture, systemd Agent services and lsblk.
Other: report OS/version/architecture; if unsupported, stop and recommend a
       supported remote Linux/Windows source.
```

Show detected facts, then retrieve `agent install -o json` from the signed-in
target environment and select only exactly matching guidance.
If running on Linux while the user means another Windows device, explain the
detected controller and switch to remote Windows, or run the plugin on that
Windows device. Unsupported/unknown OS/version/architecture or absent matching
metadata stops installation. Read-only detection does not authorize install,
uninstall, service start or registration.

Read [`source-host.md`](source-host.md). Existing target Agent running: reuse
and verify exact registration. Target Agent stopped: confirm starting it.
Another environment: disclose endpoint/impact and separately authorize vendor
uninstall, then target installation. No Agent: retrieve current guidance and
confirm installation. Unknown states stop. Verify service, URL, exact host ID
and protected/excluded disks; prevent duplicates.

Remote Linux prefers SSH keys with explicit private password fallback.
Windows WinRM configuration and remote-control consent are separate.

## Add a Target

```text
Would you like to use an existing cloud account or create one?
Which cloud: OpenStack, Huawei, Alibaba or another S3-compatible platform?
Which storage type: Block or Object?
```

After selection immediately run `node scripts/init-private-input.js <kind>`.
POSIX may use `skills/hyperbdr-workflow/scripts/init-cloud-input.sh <provider>`.
Use `openstack-block`, `openstack-object`, `huawei-block`, `huawei-object-account`,
`aliyun-block`, `aliyun-object-account`, `huawei-object`, `aliyun-object` or
`custom-object`. Return the actual absolute file path;
preserve existing files and enforce owner-only access (POSIX 0600/Windows ACL).
Do not ask users to copy templates or set permissions.

OpenStack Object account creation follows
[`openstack-object-storage-template.md`](openstack-object-storage-template.md).
Initially ask only auth URL, username, password and user domain ID; discover
the project, region and boot resources, then confirm the full resolved request.
Validate parsed input locally first. On explicit request, reuse only authorized
Block authentication fields, never Block resource settings or SSH passwords.
Do not confuse this account mode with S3 bucket creation.

Huawei Object account creation follows
[`huawei-object-account-template.md`](huawei-object-account-template.md).
Initialize `huawei-object-account`, collect only AK/SK/region and validate
locally. If the user knows only a region name, discover current regions and
ask for selection when ambiguous; preserve supplied IDs and credentials.
Discover boot-loader/image-preparation resources, confirm a sanitized full
preview, submit once and monitor the original account/task with progress
updates. This is not bucket creation; never ask bucket mode/name for it.
Clarify account versus bucket if the user's intent is unclear.

Alibaba Object account creation follows
[`aliyun-object-account-template.md`](aliyun-object-account-template.md).
Initialize `aliyun-object-account` with AK/SK/account-region only. Validate
locally; on authorized reuse, read the selected existing pair without
printing or copying it to templates. If the requested region is "same as the
bucket", verify its geographic mapping against live account regions, not a
blind OSS prefix removal. Preserve the bucket file. Discover boot-loader and
image choices, confirm auto-upload/costs, submit once and relay original-task
progress. No bucket questions, auth URL or automatic storage binding.

For bucket registration, Huawei OBS and Alibaba OSS files contain only region, AK and SK. Resolve
authentication URL, protocol, lookup and public/internal addresses from the
current catalog; ask new/existing bucket and exact name conversationally.
Do not re-ask known choices or require catalog-resolvable technical values.
Ask additional fields only for missing/conflicting catalog data or explicit
overrides. Follow [`object-storage-onboarding.md`](object-storage-onboarding.md),
[`huawei-object-storage-template.md`](huawei-object-storage-template.md) and
[`aliyun-object-storage-template.md`](aliyun-object-storage-template.md).
Custom services follow [`custom-object-storage-template.md`](custom-object-storage-template.md)
for authentication URL, region, credentials, protocol, lookup, TLS and addresses.

For Block, discover region/project/zone, flavor, images/boot-loader, system
disk type/size, volume type/pool, network/subnet/security group and network mode.
Do not choose the first candidate or unresolved defaults. Use each provider's
independent gateway and boot-config templates. Never submit a minimal request.

## Credentials and TLS

All sensitive inputs are automatically created private files outside the plugin.
Initialize offline activation with `node scripts/init-private-input.js license`;
the user writes the code to `license.activation`, never chat.
Read only explicitly selected files, without echoing contents or saving keys,
tokens, passwords, activation codes, private keys or signed URLs.
`.example` files in distributed packages must remain blank.

Read `config get`, never guess a URL or modify other CLI defaults. Before test
TLS bypass, ask:

```text
This connection will skip TLS certificate verification: <sanitized service URL>
This is allowed only for a nonproduction test environment. Production must
retain certificate verification. Do you authorize this test-only setting?
```

After consent set insecure only in plugin-isolated configuration. Without it,
retain verification; do not automatically bypass certificate errors.

## Configure and Synchronize

After every successful login/switch, display the separate license block from
[`cli-workflow.md`](cli-workflow.md) before this menu. Insufficient capacity may
lead to purchase/activation or assessing cleanup of a synchronized host;
cleanup is not guaranteed to release licenses and needs separate consent.

Preview host, account, gateway, region/zone, flavor, images, system disk,
volume type/pool, network/subnet/security group, network mode, recovery settings
and every source-disk mapping. Confirm, apply, then reread `boot-config get`.
Empty/undefined/unresolved values or unmapped disks stop progression.

Before Sync read all effective unexpired DR license pages and host bindings:

```text
Effective available DR capacity: <count>
Hosts requested: <count>
Already licensed hosts: <count>
```

If insufficient, report the maximum supported count; offer current-environment
License add/purchase or an explicitly smaller host set. Never silently shrink.
If sufficient, confirm exact scope and Sync separately. Monitor the same
task IDs, report all terminal results; timeouts resume reads, never submissions.

## Drill and Finish

Only after Sync succeeds ask:

```text
Synchronization is complete. Would you like to run a disaster recovery drill?
Which hosts, and should we use the latest snapshot or a specific snapshot?
```

Recheck licenses, host states and snapshots. Monitor each original Drill task
and promptly report success/failure/other terminal states. Timeout is unknown.
Afterwards ask separately about exact validation-instance cleanup and source
deregistration. Cleanup removes drill resources, not source registration.
Every clean, deregister, gateway/account deletion and force action needs an
impact/dependency summary and separate explicit follow-up authorization.

## Conversation and Resume

Ask only missing information for the current stage; discover internal IDs.
Reuse known selections. "Continue" resumes a verified checkpoint, not blanket
permission. Sync does not authorize Drill, and Drill does not authorize cleanup.
Unknown outcomes require original task/detail/list reads, not repeated writes.
Checkpoints store stages, sanitized names, exact IDs, task IDs, state and next
read-only action only, never credentials.
