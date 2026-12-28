# OpenStack Object: Four-Input Quick Start

Use this reference for an OpenStack object-storage cloud account. This creates
an account with storage type object, not a Block gateway or an S3 bucket.
If the user means a Swift container or S3-compatible bucket, clarify that
choice first. Do not map Keystone credentials onto Custom S3 AK/SK.

## Prepare Private Input

From the plugin root run:

```bash
node scripts/init-private-input.js openstack-object
```

Report the actual returned absolute path. Preserve existing input; never
require the user to copy a template, change permissions or send secrets in chat.
The packaged template stays blank. Ask the user to fill these four fields:

| Private field | Meaning and source | CLI flag |
| --- | --- | --- |
| OPENSTACK_AUTH_URL | OS_AUTH_URL from the OpenStack RC file, normally the Keystone /v3 URL, not the Horizon login URL | --auth-url |
| OPENSTACK_USERNAME | OpenStack login username | --username |
| OPENSTACK_PASSWORD | Password for that user | --password |
| OPENSTACK_USER_DOMAIN_ID | Actual user domain ID, obtainable from the administrator or domain_id in openstack user show | --user-domain-id |

Do not assume that a domain name is an ID or fill "default" automatically.
Treat input as data, not executable shell code. Do not source an untrusted
file. Never print credentials, raw command arguments or unsanitized previews.

### First Conversation

If not connected, invoke the login skill first. For an already connected
environment, summarize its actual URL and TLS state, then initialize the file
and say:

```text
Let's add an OpenStack object-storage cloud account.
Current HyperBDR service: {actual service URL}
Private input file {prepared / found}: {actual absolute path}

Please fill in just four fields:
1. OPENSTACK_AUTH_URL: the OS_AUTH_URL from your OpenStack RC file, not the web console URL.
2. OPENSTACK_USERNAME: your OpenStack login username.
3. OPENSTACK_PASSWORD: the password for that user, inside one quote pair.
4. OPENSTACK_USER_DOMAIN_ID: the actual user domain ID, not its display name.

Reply "Done" when ready. Do not send passwords or the completed file in chat.
I will discover the remaining settings and show you a preview before creation.
This adds a cloud account; it does not create a bucket or start synchronization.
```

Preserve fields already supplied; ask only for missing information. Do not
ask for region/project/flavor IDs as additional mandatory form fields upfront.
If the user already selected an existing usable Object account, verify/reuse
that exact account instead of asking for new credentials or creating another.

### Reuse Existing Block Authentication

When the user asks to reuse Block settings, identify the exact OpenStack Block
account and same service first. If several match, ask which one. With explicit
permission, read its auth_url or a user-selected local credential file and
copy only the requested fields into the private Object file. Do not reuse
Block resource IDs or change other completed fields.

Check the returned schema: detail can return cloud_account directly, not only
data.cloud_account. Verify exact UUID and provider before extracting fields.
Use cloud-account password/metadata.password or OPENSTACK_PASSWORD only;
never use ssh_pass, linux_hd_password or the HyperBDR service password.
If no cloud password is returned and no authorized file contains it, say:

```text
I found the Block account's authentication URL, but its cloud password is not
available from the account details or the selected local file.
Please fill OPENSTACK_PASSWORD in {actual private file path}.
I have not changed your other fields or attempted authentication with another password.
```

Do not infer a missing password or silently change the username to match a
different account. Ask about any credential/account mismatch before reuse.

### Local Input Check

After "Done", run the bundled read-only validator from the plugin root:

```bash
node scripts/validate-openstack-object-input.js <actual-private-file-path>
```

It reports only missing/invalid field names, never values, and does not connect
to HyperBDR or OpenStack. Fix reported fields before making network requests.
Read validated input with Node.js util.parseEnv, never source it as shell code.
Nonempty assignment text is not sufficient: an empty quote pair followed by
password content can parse as an empty password. In that case say:

```text
OPENSTACK_PASSWORD was parsed as empty. Put the password inside one quote pair
in {actual private file path}, then reply "Updated". Do not send the password here.
No authentication or creation request has been sent.
```

Do not automatically trim, guess or repair the password itself.

## Discover Before Creation

Confirm the actual HyperBDR service and login, then reuse the workflow CLI pin.
Inspect current help for cloud-account create and cloud-resource fetch with
--cloud-type openstack --storage-type object. Read the private file locally
and use the four mapped flags through the existing secure execution approach.
Do not pass this env file directly to --file: that flag expects JSON metadata.

Start with the read-only region discovery:

```text
cloud-resource fetch --cloud-type openstack --storage-type object
  --auth-url <private value> --username <private value>
  --password <private value> --user-domain-id <private value>
  --fetch-res region --output json
```

These are command-shape placeholders, not literal user commands with secrets.
The create workflow queries region and flavor resources to resolve project,
region, boot-loader image/flavor and disk bus. Four inputs are the discovery
minimum, not a guarantee that the platform returns every required value.

If the project or region is missing/ambiguous, show sanitized choices and ask
for the exact selection. Use --project-id, --project-name, --project-domain-id,
--region-id and --region-name only as needed by the current result/help.
Persist extra selections in a credential-free checkpoint rather than expanding
the initial authentication form. Never silently select a first project/region.

Inspect the selected scope's flavor resources and final preview. Review the
resolved boot-loader image/flavor, disk bus and console endpoint mode; ask
about missing or conflicting values. Use explicit overrides supported by the
current CLI if its automatic choice does not match the confirmed selection.
Do not change existing Block or boot-config full-configuration requirements.

## Preview, Confirm, Submit Once

```text
cloud-account create --cloud-type openstack --storage-type object
  --auth-url <private value> --username <private value>
  --password <private value> --user-domain-id <private value>
  [confirmed scope/resource overrides] --preview-request
```

Preview may make resource-discovery calls; it is not an offline validation.
Redact metadata.password and other credentials before displaying any result.
Show service URL, account mode, project/domain, region, resolved boot resources,
disk bus, console mode and image-upload behavior. Current CLI defaults to image
upload and can return auto_upload image choices: explain possible cloud-side
image operations before consent. Stop if required values remain unresolved.
Preview and successful authentication do not authorize creation.

Use a concise confirmation, not a dump of the raw request:

```text
Authentication and creation preview passed. Nothing has been created.

HyperBDR service: {actual URL and TLS state}
Operation: create an OpenStack object-storage cloud account
Account name: {resolved display name}
Project/domain: {confirmed project and domain}
Region: {confirmed name and ID}
Boot-loader image: {resolved name and ID}
Boot-loader flavor: {resolved ID and CPU/RAM/disk}
Disk bus: {resolved value}
Console access: {resolved public/internal mode}
Linux/Windows boot images: {actual settings and automatic-upload behavior}

These are the CLI-resolved choices; please review them.
Do you confirm creation with this configuration?
Creation may trigger image uploads. It will not create a bucket or start Sync/Drill.
```

Unknown/missing candidates block submission; present alternatives on request.
Do not treat the first image or a recommended flavor as already user-approved.
Retain the approved sanitized preview, exact service and CLI workflow pin.
Before submission check for an existing matching Object account and pin
confirmed scope/resource selections with supported explicit flags. Re-preview
and compare against approval. If the service, input scope or resolved resources
changed, stop for a fresh review rather than submitting a different request.

After explicit confirmation, run the same resolved request without preview
once. Save the returned exact account/task ID, then observe it with
`node scripts/wait-cloud-account.js --id <original_account_id>
--task-id <original_task_id> --started-at <submission_ISO_time>
--timeout-seconds 180 --interval-seconds 15`; omit `--task-id` only when
submission did not return one. Follow
[`long-running-tasks.md`](long-running-tasks.md) for account readiness versus
task completion, local timeout and pending exit behavior. Then read exact
`cloud-account detail` and every relevant object-storage account list page for
verification. Do not treat submission as success; on an unknown result query
the original ID instead of resubmitting. Account creation does not create a
bucket or prove a storage pool is ready. Ask separately about storage binding,
source boot-config and later Sync/Drill; none are automatically authorized.

Immediately acknowledge submission with the returned account/task IDs and
monitor the original account. Verify detail and the paginated Object account
list, matching the exact ID once, provider, storage type and approved fields.
The backend can return task_status succeeded in detail and done in the list;
interpret both using current CLI terminal-state behavior. Keep cloud
auth_project_id separate from the HyperBDR-side project_id.

```text
OpenStack object-storage cloud account created successfully.
Name: {actual display/account name}
Account ID: {exact ID}
Status: {actual terminal status}
Task: {actual task result}
Storage count: {actual count}

{If zero: No bucket or ready storage pool has been verified.}
Would you like to prepare storage binding or a specific source's DR configuration next?
```

Do not claim every image upload completed based solely on account success.
Timeout/disconnect is pending verification, not permission to submit again.
No automatic cleanup, source configuration, Sync or Drill follows success.

For a selected source's recovery configuration, follow
[`openstack-object-boot-config.md`](openstack-object-boot-config.md), including
Custom / Other Platform buckets. It defines the complete Object metadata,
offline validation and separate persistence/console checks; do not substitute
the OpenStack Block gateway or volume template.
