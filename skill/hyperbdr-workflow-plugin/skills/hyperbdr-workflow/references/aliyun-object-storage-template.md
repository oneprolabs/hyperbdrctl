# Alibaba OSS Bucket Guide

For adding an Alibaba Cloud account in object-storage mode, use
[`aliyun-object-account-template.md`](aliyun-object-account-template.md)
and initialize `aliyun-object-account`. This reference is for bucket
registration only. Do not substitute an OSS bucket for a cloud account.
Clarify intent first when ambiguous.

Use native provider `aliyun`, distinct from Alibaba Block, Huawei OBS and Custom
S3. The private file contains only Region ID, AK and SK. Confirm bucket name and
new/existing mode conversationally. Use isolated CLI config, not other defaults.

Follow [`object-storage-onboarding.md`](object-storage-onboarding.md) first;
this reference supplies provider fields/commands. Reuse known information,
not a mandatory technical questionnaire.

## Guided Minimal User Input

1. Automatically initialize `aliyun-object` and return its actual private path
   (POSIX wrapper: `skills/hyperbdr-workflow/scripts/init-cloud-input.sh aliyun-object`;
   cross-platform: `node scripts/init-private-input.js aliyun-object`).
   Preserve existing files; owner-only permissions.
2. Ask the user to fill Region ID, AK and SK locally, never in chat.
3. Ask new/existing bucket and exact name. Suggest a unique suffix for new names;
   never rename or switch to existing silently.
4. Query current `oss catalog --provider aliyun -o json`, exact-match
   `.regions[].id` and read `auth_url`, `protocol`, `bucket_lookup`,
   `external_endpoint`, `internal_endpoint`. Do not guess from domain strings.
5. Show catalog resolution and preview, not another form. Ask technical fields
   only for missing/ambiguous catalog data or explicit custom networking.

| Private field | Guidance |
| --- | --- |
| `ALIYUN_OSS_REGION_ID` | Exact current-catalog OSS region ID; Beijing was verified as `oss-cn-beijing`. Do not rewrite to a compute/signing region. |
| `ALIYUN_OSS_ACCESS_KEY_ID` | AK authorized for the required OSS operations. |
| `ALIYUN_OSS_ACCESS_KEY_SECRET` | Corresponding SK; private-file input only, never echoed. |

`auth-url` is still required by current `oss create`, but the skill resolves it
from catalog without extra user input. Preserve legacy user-supplied auth URLs,
compare with catalog, disclose/confirm conflicts and never overwrite input.

## Verified Reduced Command Shape

Current help/preview governs other versions. Run from the plugin root with
credential variables read privately from the initialized file. Never print
them. Bucket name/mode must be confirmed, and catalog lookup must match exactly
one region:

```bash
set -o pipefail
CTL=./skills/hyperbdr-workflow/scripts/hyperbdrctl
CATALOG=$("$CTL" oss catalog --provider aliyun -o json) || exit 1
AUTH_URL=$(printf '%s' "$CATALOG" | jq -er \
  --arg region "$ALIYUN_OSS_REGION_ID" \
  '[.regions[] | select(.id == $region)] |
   if length == 1 then .[0].auth_url | select(type == "string" and length > 0)
   else error("Expected exactly one OSS region") end') || exit 1

"$CTL" oss create \
  --provider aliyun \
  --auth-url "$AUTH_URL" \
  --region-id "$ALIYUN_OSS_REGION_ID" \
  --access-key-id "$ALIYUN_OSS_ACCESS_KEY_ID" \
  --access-key-secret "$ALIYUN_OSS_ACCESS_KEY_SECRET" \
  --bucket-mode "$BUCKET_MODE" \
  --bucket-name "$BUCKET_NAME" \
  --preview-request -o json |
  jq 'walk(if type == "object" then with_entries(
    if (.key | test("auth_key|auth_cert|secret|password|token|access.?key"; "i"))
    then .value = "<redacted>" else . end) else . end)'
```

Preview `auth_key` and `auth_cert` contain AK/SK; redact them and other sensitive
fields before display/evidence. Redacting only `access_key`/`secret` is insufficient.
Do not enable credential-leaking `--debug`.

For the verified region, omission of optional flags resolved S3, DNS, enabled
TLS, public `oss-cn-beijing.aliyuncs.com` and internal
`oss-cn-beijing-internal.aliyuncs.com`. Generic help TLS defaults can differ from
the provider's final request; inspect preview. Do not re-request protocol,
lookup, TLS, endpoints, display name or APPID; pass optional flags only for
explicit overrides. Verify internal data-path reachability for the deployment;
online creation does not validate future Sync connectivity.

## Authentication, Submission and Verification

- Read `oss create --help` and `oss buckets --help`. Perform read-only bucket
  listing with the preview-resolved endpoint/region/protocol/lookup/TLS.
- List success proves only that query's authentication/permissions, not create/
  object permissions or global name availability. Absence from a list does not
  establish name availability across accounts.
  This is an internal evidence boundary, not a default user-facing disclaimer.
  In a normal preview report only the observed result; discuss name availability
  or permission limits only for an actual error or an explicit question.
- After sanitized preview obtain separate create/register consent. Remove
  `--preview-request` and submit once. Parameter exploration needs explicitly
  bounded user authorization; unknown results require original-resource reads.
- Stop exploration once storage/task IDs return. Observe the original storage
  with `node scripts/wait-resource.js --resource oss --id <storage_id>
  --timeout-seconds 1800 --interval-seconds 30`, then run
  `oss detail --id <storage_id>`; verify original task, bucket, provider,
  region, status, online and pool ID. Local wait timeout does not cancel backend
  work; see [`long-running-tasks.md`](long-running-tasks.md) for exit codes and
  heartbeat behavior.
- `00210001` is not necessarily bad AK/SK. Record Trace ID; when listing succeeds
  but creation is denied, inspect create permissions, bucket access/name conflict
  and API behavior, obtaining the original OSS error when necessary.
  No unauthorized renaming, region/permission/mode changes or repeated creates.

## Name Conflict Diagnosis

A name conflict is one possible cause after successful listing, not proof of
third-party ownership. Retain original error/Trace ID and obtain explicit
confirmation before testing a new unique name.

## Source Boot Configuration

After bucket/pool readiness, use
[`aliyun-object-boot-config.md`](aliyun-object-boot-config.md) when recovery
uses an Alibaba Object cloud account. This requires a separately reviewed
complete source configuration; bucket registration does not authorize it.
