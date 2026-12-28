# Alibaba Object Account: Key Pair And Region Selection

Use this reference to add an Alibaba Cloud account in object-storage mode:
`cloud-account create --cloud-type aliyun --storage-type object`.
This is not OSS bucket registration. Do not run `oss create`, ask for a bucket
name or ask new/existing bucket mode. Clarify account versus bucket if intent
is unclear. Bucket requests follow
[`aliyun-object-storage-template.md`](aliyun-object-storage-template.md).

## 1. Prepare Two Private Inputs

Confirm the actual HyperBDR service URL, TLS state and workflow scene; use the
login skill if not connected. Reuse the verified workflow CLI pin and isolated
configuration. Do not silently switch service or alter global CLI settings.

From the plugin root on Windows or POSIX:

```bash
node scripts/init-private-input.js aliyun-object-account
```

Return the actual absolute path printed by the initializer. The default
basename is `aliyun-object-account.env`, separate from the old `aliyun-object.env`
bucket file. Preserve existing content and owner-only permissions. Packaged
examples stay blank; users never need to copy/chmod them or send keys in chat.

| Private field | Meaning/source | CLI flag |
| --- | --- | --- |
| ALIYUN_OSS_ACCESS_KEY_ID | Alibaba AccessKey ID from AccessKey management | --access-key-id |
| ALIYUN_OSS_ACCESS_KEY_SECRET | Matching AccessKey Secret from the same pair | --access-key-secret |

Region ID is not a user form field. Discover available account regions with
the key pair, display names/IDs and let the user select. Retain the selected
ID as a separate verified workflow fact for preview/submission. Legacy files
may contain a region preference; validate it and preserve an explicit valid
selection without asking again.

The historical `ALIYUN_OSS_` field prefix is retained for compatibility.
It does not mean this form accepts an OSS endpoint or bucket-region identifier.
No auth URL, bucket name, network or flavor is an extra mandatory input here.

```text
Let's add an Alibaba Cloud object-storage account, not an OSS bucket.
HyperBDR service: {actual URL and TLS state}
Private input file {prepared / found}: {actual absolute path}

Please fill just two fields: AccessKey ID and AccessKey Secret.
I will query available regions and show their names and IDs for you to select.
You do not need to fill in a Region ID.
Reply "Done" when ready. Do not send keys or the completed file in chat.
I will discover the remaining settings and show a preview before creation.
No bucket, storage binding, Sync or Drill will be started.
```

### Reuse Existing Project Settings

If the user authorizes existing project credentials, locate the relevant
private file and inspect field presence locally without printing values.
If several files/accounts conflict, ask which to use; never combine AK from
one file with SK from another. Read an explicitly selected filled `.example`
without requesting duplicate entry, but exclude it from distribution.
Do not automatically copy keys, overwrite old files or reuse Block resources.
If no usable pair exists, ask only for the missing fields in the private file.
Keys need permissions for the actual discovery and image operations, not
administrator access by default. A denied operation is not proof of bad keys.

## 2. Validate and Resolve the Correct Region

Read env input as data using Node.js `util.parseEnv`, never shell `source` or
`eval`. Before authentication, run:

```bash
node scripts/validate-aliyun-object-account-input.js <actual-private-file-path> --allow-missing-region
```

Use `--allow-missing-region` for the two-field intake. It allows an absent region
only for discovery; creation still requires the separately selected region.
Output contains only missing/invalid
field names. Fix parsed-empty, duplicate or multiline values first; do not
guess/trim/repair a secret. Empty quote pairs followed by credential text may
parse as an empty value: ask the user to put the value inside one quote pair.

Inspect current provider help, then query:

```text
cloud-resource fetch --cloud-type aliyun --storage-type object
  --access-key-id <private value> --access-key-secret <private value>
  --fetch-res regions --output json
```

These are secure local execution shapes, not commands for users to paste
with keys. Local syntax validation is not proof of live region availability.
Show names/IDs only and wait for user selection. Never select the first result
or silently change an explicit region. Exact-match the chosen ID against live
discovery before preview. Failed/empty discovery blocks creation; report the
sanitized problem rather than invent a default or ask users to bypass discovery
by filling a technical Region ID.

### Same Region as an Existing Bucket

When requested, identify the exact existing Alibaba bucket via paginated
`oss list`/detail and confirm its provider, region and endpoint. This read is
for the requested region mapping, not permission to create or bind storage.
Compare its geographic region with the live account-region list.
For example, Beijing OSS uses `oss-cn-beijing`, whereas the account API uses
`cn-beijing`. These are examples, not defaults. Never derive a mapping only by
stripping `oss-`, infer region from an unverified endpoint or rewrite the old
bucket file. If mapping is ambiguous or unavailable, stop for clarification.

An `oss-` value fails account-file validation. Explain the interface difference
and perform read-only discovery using the validated AK/SK pair, without treating
that failed region as a valid account parameter. With the user's same-region
instruction, use the verified mapped ID in the preview; with a conflicting
explicit account ID, ask before replacing it. Update only an authorized target
file/field; otherwise keep the mapping in a credential-free checkpoint.
An empty new form need not be filled again if an authorized usable pair already
exists. Do not rewrite the original bucket settings or print credentials.

## 3. Discover and Confirm the Full Preview

```text
cloud-account create --cloud-type aliyun --storage-type object
  --access-key-id <private value> --access-key-secret <private value>
  --region-id <verified account region> --preview-request --output json
```

Preview performs resource discovery and is not offline validation.
Do not pass the env file to `--file`, which expects JSON metadata.
Inspect the actual boot-loader candidate and image-upload choices. If needed,
query `boot_loader_images` with `--boot-mode bios`; for an optional loader
flavor use `flavors` with `--flavor-vcpus 2 --flavor-ram 4`.
Image overrides require current help and actual candidates for the chosen
OS/boot mode. Do not reuse Huawei Linux preparation settings or Block IDs.

Current defaults can select the first loader and auto-upload Linux/Windows
BIOS and UEFI images. These are proposals for review, not user-approved choices
or proof that images already exist. Missing loader candidates block creation.
An omitted loader flavor is optional, not another required form field.
Review actual public/internal control mode; do not silently change networking.

Before displaying any preview/error, redact nested `access_key_id`,
`access_key_secret`, `access_id`, `access_secret`, `auth_key`, `auth_cert`,
passwords/tokens and exact credential values. Never expose raw argv, input
contents, unsanitized stderr or debug logs.

```text
Discovery and preview passed. No creation request has been sent.

HyperBDR service: {actual URL, TLS state and scene}
Operation: add an Alibaba Cloud object-storage account
Account/display name: {actual resolved name; indicate if generated on submission}
Region: {verified name and account ID}
Same-region mapping, if requested: {original bucket region -> account region}
Console access: {actual public/internal mode}
Boot loader: {actual image name/ID and optional flavor, or explicitly omitted flavor}
Linux/Windows BIOS and UEFI images: {actual choices and auto-upload settings}

Creation may upload boot images and incur cloud image/storage charges.
These settings do not prove the images have been created.
Do you confirm creation with this configuration?
No bucket, storage binding, boot-config, Sync or Drill will be started.
```

Check every account-list page for an existing matching provider, storage mode
and scope. Offer exact-ID reuse if a match exists; never create another merely
because its display name differs. A filled file, successful discovery or
preview is not creation consent.

Retain the sanitized approved preview. Pin current-help-supported flags for
region/name, `--custom-name`, `--use-internal-ip`, `--boot-loader-image-id`,
`--boot-loader-image-name`, optional loader flavor, and the four image choices:
`--linux-boot-image-id`, `--windows-boot-image-id`,
`--linux-uefi-boot-image-id`, `--windows-uefi-boot-image-id`.
Re-preview and compare; changed service, credentials, region or resolved
settings require review before submission.

## 4. Submit Once, Monitor and Verify

After explicit full-preview confirmation, submit that resolved request once
without `--preview-request`. Save the exact account UUID/ID, original task UUID
when returned, submission time, unchanged service/scene and CLI workflow pin
in a credential-free checkpoint. Unknown outcomes never authorize another create.

Immediately acknowledge the returned IDs and observed state. Follow
[`long-running-tasks.md`](long-running-tasks.md) with bounded read-only checks:

```bash
node scripts/wait-cloud-account.js --id <original_account_id> \
  --task-id <original_task_id> --started-at <submission_ISO_time> \
  --timeout-seconds 180 --interval-seconds 15
```

If submission did not report a task ID, read exact-ID detail for it or omit
that flag so the helper pins the first reported task. Never silently follow
a replacement task. Use the same isolated environment and CLI pin.
Relay actual changes immediately and user-facing commentary about every
30 seconds with elapsed time, check freshness and next read. Tool output alone
does not notify users; do not invent percentages, upload substeps or an ETA.

Verify exact-ID detail and the complete paginated account list: ID appears
once, provider is Alibaba, storage mode Object, region and approved values
match. Detail can return `cloud_account` directly or under `data`.
Report account status, original task status, image count and storage count
separately; unavailable values remain unknown.

```text
Alibaba Cloud object-storage account: {actual name and exact ID}
Region: {verified name and account region ID}
Account status: {last verified status}
Background image task: {original task ID and actual status}
Images / storage: {reported counts, or unknown}
Last checked: {actual timestamp}

{If available/running: Account creation is verified; background image completion is not.}
{If storage is zero: No bound storage pool or ready data path has been verified.}
```

`cloud-account wait` success at `available` is not background-task completion.
At the end of local monitoring disclose pending work and that polling stopped,
not backend cancellation/failure. Resume reads for original IDs, never recreate.
Do not modify/bind the original bucket or automatically start later stages.
Cleanup, cancellation and every later cloud write require separate consent.
When configuring an existing source, continue with the independent
[`Alibaba Object boot-config guide`](aliyun-object-boot-config.md); do not
create another account/bucket or import Block configuration requirements.
