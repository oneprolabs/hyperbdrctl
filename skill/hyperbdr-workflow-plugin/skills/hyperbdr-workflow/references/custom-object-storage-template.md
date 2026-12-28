# Custom S3 Object Storage

Use this flow for an S3-compatible service that is not represented by a native
provider in `hyperbdrctl`, such as private or on-premises object storage.
For Huawei or Alibaba native Object Storage, use the provider-specific flow.

## Collect input

Ask whether the user is registering an existing bucket or creating a new one.
For a new bucket, ask for its name. The user should not need to know CLI flag
names or internal IDs.

Run the plugin initializer:

```bash
skills/hyperbdr-workflow/scripts/init-cloud-input.sh custom-object
```

Return the exact path printed by the script and ask the user to fill that local
file, then reply only "Done". The initializer does not overwrite an existing
file and creates new files with mode `600`. Never request file contents in chat,
print secrets, or copy the completed file into the plugin.

Guide the user through the non-secret fields with plain-language questions:

1. "Create a new bucket or register an existing bucket? What is its exact name?"
2. "What are the S3 authentication address and Region ID? The authentication
   address may differ from the bucket access domain."
3. "Does the client use S3? Is bucket addressing path or DNS/virtual-host style?"
4. "Should TLS be enabled? What are the public and internal addresses?
   If they are identical, enter the same address for both."
5. "Fill AK/SK in the private file I prepared, not in chat. Reply 'Done' afterwards."

Do not guess endpoint, region, addressing style, or TLS from the service brand.
When the user is unsure, explain the distinction and ask their storage
administrator rather than silently selecting a value.

Required values:

- Authentication endpoint (`CUSTOM_S3_AUTH_URL`)
- Region ID
- Access Key ID and Access Key Secret
- Protocol (`s3` in the current CLI)
- Bucket lookup (`dns` or `path`)
- TLS enabled (`true` or `false`)
- Bucket mode (`new` or `existing`) and bucket name
- Public and internal bucket endpoints

`CLOUD_PROVIDER=custom` and `AUTH_TYPE=aksk` are fixed template values. Do not
pass `--provider` for custom storage; the CLI defaults to `custom`. APPID is
optional and should only be used when the service requires it.

The auth URL and public/internal bucket endpoints serve different purposes;
do not assume they are identical. If public and internal routes are the same,
the same host and port may be entered in both endpoint fields. Validate endpoint
format against the installed `oss create --help`. A bare `host:port` was accepted
for the validated custom S3 flow with `use_tls=false`; do not add `http://` or
`https://` based on guesswork.

## Validate and create

1. Read `oss create --help` and `oss buckets --help`. Confirm required flags and
   accepted protocol and lookup values for the installed CLI.
2. Read the local file without echoing it. Check required values, valid enum
   choices, explicit TLS setting, and unresolved placeholders. Never put secrets
   in logs or checkpoints.
3. Run the bucket visibility check when supported by the endpoint and
   credentials. A credential or authorization failure is a hard stop. If the
   probe reports a TLS or endpoint-format problem, do not silently change the
   address or TLS setting. Explain the mismatch and confirm the service's
   intended protocol with the user before proceeding to a preview. A failed
   probe does not prove that a bucket was created.
4. Build an `oss create --preview-request` from the file. For custom storage,
   omit `--provider`; explicitly set region, auth URL, protocol, lookup, TLS,
   bucket mode/name, and both endpoints. Include `--app-id` only when required.
   Keep the preview shown in chat free of credentials.
5. Summarize cloud type `custom`, bucket name/mode, region, protocol, lookup,
   TLS, and public/internal endpoints. Obtain explicit confirmation before
   submitting creation, even if credentials were already provided.
6. Submit exactly once and capture the storage/task IDs. Observe the original
   storage with
   `node scripts/wait-resource.js --resource oss --id <storage_id>
   --timeout-seconds 1800 --interval-seconds 30`; see
   [`long-running-tasks.md`](long-running-tasks.md) for heartbeat, exit-code and
   observation-window rules. If the result is unknown, query that same task and
   storage; never resubmit create automatically.
7. Read detail by exact storage ID. Verify `status=available`,
   `display_status=Creation Success`, `online=1`, `cloud_type=custom`, and the
   saved bucket name, region, protocol, lookup, TLS, and endpoints. Report the
   storage ID and storage-pool ID, never credentials.

## CLI shape

Use values from the private file, not values copied from chat:

```bash
hyperbdrctl oss create \
  --auth-url "$CUSTOM_S3_AUTH_URL" \
  --region-id "$CUSTOM_S3_REGION_ID" \
  --access-key-id "$CUSTOM_S3_ACCESS_KEY_ID" \
  --access-key-secret "$CUSTOM_S3_ACCESS_KEY_SECRET" \
  --protocol "$CUSTOM_S3_PROTOCOL" \
  --bucket-lookup "$CUSTOM_S3_BUCKET_LOOKUP" \
  --bucket-mode "$CUSTOM_S3_BUCKET_MODE" \
  --bucket-name "$CUSTOM_S3_BUCKET_NAME" \
  --public-endpoint "$CUSTOM_S3_PUBLIC_ENDPOINT" \
  --internal-endpoint "$CUSTOM_S3_INTERNAL_ENDPOINT" \
  --preview-request -o json
```

For final submission, use the same confirmed values and omit
`--preview-request`. `--use-tls` is a boolean enable flag: include it only when
the file explicitly says `true`; omit it when the file says `false`.
