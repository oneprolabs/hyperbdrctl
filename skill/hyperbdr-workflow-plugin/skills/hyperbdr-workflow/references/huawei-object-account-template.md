# Huawei Object Account: Key Pair And Region Selection

Use this reference to add a Huawei Cloud account in object-storage mode.
Use `cloud-account create --cloud-type huawei --storage-type object`.
This is NOT OBS bucket registration: do not run `oss create`, ask for a bucket
name or ask new/existing bucket mode. If intent is unclear, clarify account
versus bucket first. Actual OBS bucket requests follow
[`huawei-object-storage-template.md`](huawei-object-storage-template.md).

## Prepare Private Input

Confirm the actual HyperBDR service URL, TLS state and workflow scene. If not
connected, invoke the login skill. Keep the existing isolated configuration
and verified workflow CLI pin; never switch environments implicitly.

From the plugin root, on Windows or POSIX:

```bash
node scripts/init-private-input.js huawei-object-account
```

Report the actual returned absolute path, not a guessed home directory.
The default basename is `huawei-object-account.env`, independent of the old
`huawei-object.env` bucket file. Preserve completed input; do not automatically
copy credentials or stale settings from a deprecated template. Reuse only an
explicitly selected private file or fields the user authorized. Never ask
users to copy/chmod templates or send keys in chat. Packaged examples stay blank.

| Private field | Meaning and source | CLI flag |
| --- | --- | --- |
| HUAWEI_OBS_ACCESS_KEY_ID | Huawei Cloud Access Key ID from Access Keys | --access-key-id |
| HUAWEI_OBS_ACCESS_KEY_SECRET | Matching Secret Access Key from the same key pair | --access-key-secret |

Region is not a user form field. Discover it with the private key pair, display
actual region names/IDs and let the user select. Retain the selected ID as a
separate verified workflow fact for the creation request, not a credential-file
field the user must fill. Preserve an explicit existing region preference and
validate it against discovery rather than silently replace it.

The key pair must permit the intended resource discovery and account/image
preparation operations. Do not suggest administrator access as a default.
Authorization failure is not proof of a wrong key: inspect sanitized error
codes and the denied operation before requesting permission or credential fixes.
Never rotate, guess or silently modify credentials.

### First Conversation

```text
Let's add a Huawei Cloud object-storage account, not an OBS bucket.
HyperBDR service: {actual URL and TLS state}
Private input file {prepared / found}: {actual absolute path}

Please fill in just two fields:
1. HUAWEI_OBS_ACCESS_KEY_ID: your Huawei Access Key ID.
2. HUAWEI_OBS_ACCESS_KEY_SECRET: its matching Secret Access Key.
I will query available regions using this key pair and show their names and
IDs for you to select. You do not need to fill in a Region ID.
Reply "Done" when ready. Do not send keys or the completed file in chat.
I will discover the remaining resources and show a preview before creation.
No bucket, Sync or Drill will be started.
```

Ask only missing information. If an existing usable account is selected,
verify/reuse that exact ID instead of collecting keys or creating a duplicate.

## Validate and Discover

Treat the private env file as data: use Node.js `util.parseEnv`, never shell
`source` or `eval`. Validate locally before authentication:

```bash
node scripts/validate-huawei-object-account-input.js <actual-private-file-path> --allow-missing-region
```

Use `--allow-missing-region` for the two-field intake. This does not
permit creation without a separately selected region. The validator reports only missing/invalid
field names, not values. Empty quote pairs followed by credential text can
parse as empty; ask the user to put the value inside one quote pair. Do not
trim or repair secrets. Read only the key pair from the new form. Legacy files
may contain a region; treat it as a preference requiring current validation.

Inspect current `cloud-account create` and `cloud-resource fetch` help with
`--cloud-type huawei --storage-type object`. The following are command shapes
for secure local execution, not commands for users to paste with secrets:

```text
cloud-resource fetch --cloud-type huawei --storage-type object
  --access-key-id <private value> --access-key-secret <private value>
  --fetch-res regions --output json
```

Show only region names and IDs and wait for the user's selection. A name such
as Beijing can match more than one region: offer the actual returned choices.
Do not guess, choose the first result or replace an explicit valid selection.
Keep the selected ID separately from the key pair and exact-match it against
discovery before preview. Query failures or empty results block creation;
report sanitized evidence rather than invent a default region or require the
user to fill a region ID to bypass discovery.
Region syntax passing local validation is not catalog verification.

The key pair permits initial discovery; the user's selected region is still
required before a complete creation request.
Preview resolves the account display name, region name, Windows boot-loader
and Linux image-preparation resources. Check actual results rather than
silently accepting the first image, network or flavor. If discovery is missing,
ambiguous or conflicts with the user's intent, show sanitized alternatives.
Use read-only `cloud-resource fetch` for the selected region as needed:

- `boot_loader_images` with `--boot-mode bios` for loader candidates.
- `zones`; `flavors` with `--flavor-vcpus 2 --flavor-ram 4`.
- Image-preparation `flavors` with `--zone-id` and `--purpose make_image`.
- `networks,subnets`, or `subnets` with `--network-id`.
- `images` with `--image-type system --os-type linux --purpose make_image`.
- `system_volume_types` with `--zone-id`.

Use only flags supported by current help. Do not require additional technical
IDs upfront, assume a default VPC/subnet or reuse Block resource IDs.

## Preview and Confirmation

```text
cloud-account create --cloud-type huawei --storage-type object
  --access-key-id <private value> --access-key-secret <private value>
  --region-id <confirmed ID> [confirmed resource overrides] --preview-request
```

Preview may perform read-only discovery; it is not offline validation. Do not
pass an env file to `--file`, which expects JSON metadata. Sanitize before any
output: redact `access_id`, `access_secret`, `auth_key`, `auth_cert`, passwords,
tokens and the exact credential values, including nested metadata and errors.
Never display raw argv, private file contents or unsanitized responses.

Review resolved settings and present:

```text
Discovery and creation preview passed. No creation request has been sent.

HyperBDR service: {actual URL, TLS state and scene}
Operation: add a Huawei Cloud object-storage account
Account name: {resolved name}
Region: {confirmed name and ID}
Console access: {actual public/internal mode and any configured control IP}
Windows boot-loader: {resolved image name/ID and optional loader flavor}
Linux image preparation: {actual image settings and automatic-upload behavior}
Preparation zone/flavor: {resolved IDs and CPU/RAM}
Preparation network/subnet: {resolved names/IDs}
Preparation base image/system disk type: {resolved values}

Creation may prepare/upload boot images and use temporary cloud resources,
which can incur charges. This is more than saving credentials.
These are resolved choices for review, not resources already created.
Do you confirm creation with this configuration?
No OBS bucket, source configuration, Sync or Drill will be created.
```

Missing required values block submission. Optional fields may remain omitted;
label them omitted rather than inventing a value. `auth-project-id` and
`boot-loader-flavor-id` are not extra mandatory user form fields.
`use-internal-ip` defaults to `0` (public); review the actual console mode.
Do not add `control-access-ip` unless selected and valid.

Check all pages of the account list for an existing matching provider,
storage mode and scope. If a match exists, offer exact-ID reuse; never
automatically duplicate or assume a name alone proves an identical account.

Retain a credential-free approved preview and pin resource choices with
supported explicit flags: `--account-name`, `--region-name`,
`--boot-loader-image-id`, optional `--boot-loader-flavor-id`, and
`--linux-boot-image-host-config-{zone,flavor,network,subnet,image,system-disk-type}-id`
(expand to individual flags from current help).
Use `--use-internal-ip` and any explicitly approved overrides as applicable.
Re-preview the pinned request and compare to approval. Changed service,
region, credentials or resolved resources require review before submission.

## Submit Once and Report Progress

After explicit full-preview confirmation, submit the same resolved request
without `--preview-request` once. Save the returned account UUID/ID, original
task UUID when present, submission time, unchanged service/scene and CLI lock.
Do not persist credentials in checkpoints.

Immediately acknowledge the returned IDs and latest observed state.
Use [`long-running-tasks.md`](long-running-tasks.md) for bounded observation:

```bash
node scripts/wait-cloud-account.js --id <original_account_id> \
  --task-id <original_task_id> --started-at <submission_ISO_time> \
  --timeout-seconds 180 --interval-seconds 15
```

Omit task ID only if none was returned. Use the original CLI lock and isolated
configuration. Relay state changes immediately and provide user-facing
commentary about every 30 seconds, including real elapsed time and status
freshness. Tool stderr alone does not notify the user. Do not invent a percent,
ETA or upload step. Account `available` does not prove the background task done.
If waiting ends or a response is uncertain, resume reads for the original IDs;
never repeat create, claim a cancelled backend or promise background monitoring.

Verify exact-ID detail and all relevant account-list pages against provider,
object mode and approved fields. Detail may return `cloud_account` directly
or under `data`; use the actual schema, and distinguish cloud project scope
from the HyperBDR project. Report account status, original task status,
image count and storage count independently, including unknown values.

```text
Huawei Cloud object-storage account: {actual name and exact ID}
Account status: {last verified status}
Background task: {original ID and last verified status}
Images / storage: {actual counts, or not reported}
Last checked: {actual time}

{If task pending: The account is available, but background completion is not verified.}
{If storage count is zero: No ready storage pool or OBS bucket has been verified.}
```

Do not claim image/instance creation solely from configuration or account
availability. Bucket registration, storage binding and boot-config require
explicit authorization; an approved goal-driven configuration plan can cover
these exact unchanged steps without repeated consent. Sync, Drill, backend
cancellation and cleanup still require separate explicit authorization.
