# Huawei Cloud OBS Buckets

Use this reference only for OBS bucket registration. To add a Huawei Cloud
account in object-storage mode, follow
[`huawei-object-account-template.md`](huawei-object-account-template.md)
and initialize `huawei-object-account`. Do not substitute bucket creation for
account creation. Clarify intent first if the distinction is not explicit.

Use provider `huaweicloud`, not Huawei Block or Custom S3. Use the skill's
isolated CLI configuration; do not change another CLI's default environment.

Follow the staged conversation in
[`object-storage-onboarding.md`](object-storage-onboarding.md) first; this file
supplies Huawei-specific fields and CLI behavior. Do not re-ask known choices
or turn the internal parameter checklist into a user questionnaire.

## Three-field private input

Run the initializer and return its exact output path:

```bash
skills/hyperbdr-workflow/scripts/init-cloud-input.sh huawei-object
```

It creates an owner-only file (mode 600), preserving any existing file. Ask the
user to fill it locally and reply "Done"; never request credentials in chat.
The template has only:

- `HUAWEI_OBS_ACCESS_KEY_ID`: AK authorized for the intended OSS operations.
- `HUAWEI_OBS_ACCESS_KEY_SECRET`: corresponding SK.
- `HUAWEI_OBS_REGION_ID`: exact OBS region ID from the current environment's
  catalog, for example `cn-north-1`; do not silently rewrite it.

Do not add endpoint, protocol, lookup, TLS, display name, APPID, bucket mode or
bucket name to the private template. Preserve older completed files, but do not
silently use their extra fields as current choices. If the user explicitly
requests a legacy endpoint override, compare it with the catalog and confirm
any mismatch; never overwrite the private file automatically.

## Guided bucket choice and catalog discovery

After credentials are filled, ask in conversation:

```text
Would you like to create a Huawei OBS bucket or connect an existing one?
What is the exact bucket name?
```

Map the answer to `new` or `existing`. Explain that new creates a cloud bucket,
while existing registers one already present. For new mode, suggest a unique
suffix and confirm the exact name; never silently rename or switch modes.

Read current CLI help, then query:

```bash
hyperbdrctl oss catalog --provider huaweicloud -o json
```

Match exactly one `.regions[]` by `.id == HUAWEI_OBS_REGION_ID`. Obtain
`auth_url`, `protocol`, `bucket_lookup`, `external_endpoint` and
`internal_endpoint` from that entry. Missing fields or absent/duplicate region
matches must stop automatic resolution; ask only for the missing information.
Do not construct endpoints by string concatenation or copy another cloud's ID.

For example, a catalog may map `cn-north-1` to
`obs.cn-north-1.myhuaweicloud.com`, S3 and DNS. Query the actual target catalog
each time rather than hardcoding this example.

Explain the resolved settings in the preview, not as another form for the user.
Use HTTPS/TLS for the standard workflow and disclose it in the preview; catalog
entries do not themselves contain a TLS flag. An explicit nonstandard network
or TLS request needs separate review. Do not confuse object API `s3` with the
HTTP transport scheme or with skipping the HyperBDR server certificate check.

## Preview and creation

Resolve `OBS_AUTH_URL`, `OBS_PROTOCOL`, `OBS_BUCKET_LOOKUP` from the catalog;
`BUCKET_MODE` and `BUCKET_NAME` come from conversation, not old private values.
The following command shape preserves the previously verified Huawei flow
while minimizing user input, not claiming the fewest possible CLI flags:

```bash
set -o pipefail
hyperbdrctl oss create \
  --provider huaweicloud \
  --auth-url "$OBS_AUTH_URL" \
  --region-id "$HUAWEI_OBS_REGION_ID" \
  --access-key-id "$HUAWEI_OBS_ACCESS_KEY_ID" \
  --access-key-secret "$HUAWEI_OBS_ACCESS_KEY_SECRET" \
  --protocol "$OBS_PROTOCOL" \
  --bucket-lookup "$OBS_BUCKET_LOOKUP" \
  --use-tls \
  --bucket-mode "$BUCKET_MODE" \
  --bucket-name "$BUCKET_NAME" \
  --preview-request -o json |
  jq 'walk(if type == "object" then with_entries(
    if (.key | test("auth_key|auth_cert|secret|password|token|access.?key"; "i"))
    then .value = "<redacted>" else . end) else . end)'
```

Use the plugin CLI wrapper for the actual invocation. Do not run the preview
without redaction: `auth_key` and `auth_cert` contain credentials. Do not use
`--debug` or save a raw preview to ordinary evidence.

Public/internal endpoint flags can be omitted when the preview matches the
catalog. If not, resolve and explicitly pass the catalog values, then preview
again. No APPID is required for this test flow; display name is optional.
Show bucket mode/name, region, endpoints, protocol, lookup and final TLS.

Use `oss buckets` with the same resolved settings as a read-only check. List
success does not prove create/object permissions or global bucket-name
availability. If a requested new bucket already exists, do not silently
register it; explain the issue and ask for a new name or explicit mode change.
Keep the list/availability evidence boundary internal, not a default preview
disclaimer. Discuss it only for an actual relevant error or an explicit question;
never replace the omitted caveat with a guarantee that creation will succeed.

Obtain confirmation after the sanitized preview unless the unchanged exact step
is already covered by an approved goal-driven configuration plan, then submit once
with those same values and without `--preview-request`. Record storage/task IDs,
wait on the original resource via
`node scripts/wait-resource.js --resource oss --id <storage_id>
--timeout-seconds 1800 --interval-seconds 30`, then read
`oss detail --id <storage_id>`. Verify task success, available/online, provider,
bucket, region, protocol, addressing, TLS, endpoints and pool ID. The helper's
30-second updates and exit `2` pending contract are defined in
[`long-running-tasks.md`](long-running-tasks.md); a local timeout does not cancel
backend work. Unknown outcomes require read-only recovery, not another create.
Creation success does not prove the later Sync data path is reachable.

For a registered source's recovery configuration, continue with the independent
[`Huawei OBS boot-config template`](huawei-object-boot-config.md), not a Block
template or another provider's metadata defaults.
