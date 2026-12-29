# Huawei and Alibaba Bucket Conversation

This questionnaire is for bucket registration only. Huawei object-storage
cloud-account creation follows
[`huawei-object-account-template.md`](huawei-object-account-template.md)
and Alibaba account creation follows
[`aliyun-object-account-template.md`](aliyun-object-account-template.md).
Neither account flow asks new/existing bucket or bucket name. Clarify account versus
bucket intent before using this questionnaire.

For Huawei OBS/Alibaba OSS only. Follow the corresponding provider reference
for technical commands, not Block or Custom S3. Preserve known provider,
bucket name and new/existing choices; do not re-ask.

## 0. Reuse Before Private Input

First follow [target-reuse.md](target-reuse.md). A compatible platform-registered
target skips this entire bucket-creation questionnaire. An existing cloud bucket
not registered on the platform uses the existing-bucket path, not new creation.
Initialize credential input only for a verified missing dependency whose supported
command actually requires it; do not ask again for valid stored credentials.
Read failures or pending creation never justify creating another bucket.

## 1. Prepare Three Inputs

Confirm the actual connected HyperBDR environment; if unconnected, invoke login,
never guess. Immediately initialize `huawei-object` or `aliyun-object` using
`node scripts/init-private-input.js <kind>` from the plugin root (POSIX may
use `init-cloud-input.sh`). Return the actual absolute path, not only an
`.example` link or an assumed path. Never require copying/chmod.

```text
Let's add {Huawei OBS / Alibaba OSS}.
Current HyperBDR service: {actual URL}
Private input file prepared: {actual absolute path returned by initializer}
Fill in AK, SK and Region, then reply "Done".
I will discover the other connection settings. Do not send keys in chat.
```

If existing, say "Private input file found", not newly created; preserve content.
If region is unknown, query the current catalog and show names/IDs only.
Examples: Huawei Beijing 1 `cn-north-1`, Alibaba Beijing `oss-cn-beijing`.
These are not defaults and must not be rewritten across clouds.

If the user explicitly filled a plugin `.example`, acknowledge/read that exact
path rather than requiring duplicate entry. Explain it now contains credentials
and cannot be distributed. Do not automatically migrate, overwrite or clear it.
Packages must use separately generated blank copies and be audited for secrets.

## 2. New or Existing Bucket

Check three nonempty inputs and unique exact catalog region match, then ask
only missing choices:

```text
Would you like to create a new bucket or connect an existing bucket?
Creating a new bucket creates cloud resources; connecting an existing one does not.
```

```text
New: What bucket name would you like? I can suggest a name with a unique suffix.
Existing: Which bucket should we connect? I will first check account access.
```

If asked to name it, include the proposed name in final confirmation; generation
is not authorization. Candidate names are not guaranteed globally available;
keep this evidence limit internal rather than adding a hypothetical name-conflict
warning to a normal preview. Explain it only for an actual relevant error or an
explicit question, without guaranteeing creation success.
Conflicts do not authorize renaming or changing new to existing.
Do not require users to understand `bucket-mode`, `lookup` or `auth-url`.

## 3. Discover and Confirm

Exact-match current catalog region; resolve auth URL, protocol, lookup and
endpoints, generate a sanitized provider-specific preview, and perform a
read-only authentication check with those same settings.
Only missing catalog fields, conflicts or explicit custom networks need extra
questions. Report actual preview TLS, not generic help/catalog assumptions.

```text
The authentication check passed. Please confirm:
HyperBDR service: {actual URL}
Cloud and region: {provider / region name and ID}
Operation: {create new bucket / connect existing bucket}
Bucket: {exact name}
Connection settings: resolved from the current catalog, {actual TLS state}
Do you confirm submission?
```

Show auth/public/internal endpoints, protocol/lookup only if requested, always
redacting `auth_key`, `auth_cert` and other credentials. Catalog resolution does
not override explicit user choices. Filled files, listing success and preview
are not consent. Creating storage does not require host DR licenses or start
Sync/Drill.

## 4. Submit and Recover

After consent submit once and bind exact storage/task IDs:

```text
Request accepted: {creating / connecting} bucket {name}.
I will monitor the original task and verify its result. No resubmission is needed.
```

Wait original resource, then reread exact detail. Check original task, name,
provider, region, availability/online and pool ID. Creating/task ID is not success.

```text
Bucket {created / connected} successfully.
Bucket: {exact name}
Region: {name and ID}
Storage and storage pool: available, online
Storage ID: {exact ID}
```

Continue a source configuration only if it is an unchanged exact step in the
approved goal-driven configuration plan; otherwise ask whether to configure a
specific source next. Never automatically Sync or Drill.
Timeout/disconnect means "Outcome pending verification": query
original resource, not another create.
For authentication failures report sanitized reason/Trace ID; do not assume
bad AK/SK. Check selected file/format/region/endpoints and original error;
never substitute historical credentials or guess missing APPID.
Misfilled region fields may contain secrets, so validate before echoing values.
Without explicitly scoped exploration consent, changed names/regions/modes
require fresh preview and confirmation.
