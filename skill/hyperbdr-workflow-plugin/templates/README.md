# HyperBDR workflow input templates

The skill automatically creates private environment and cloud input files and reports their
paths. Fill the reported file locally; do not put completed files back into the plugin ZIP or
send their contents in chat.

The initialization scripts create completed input files with owner-only permissions.
Users should not need to copy these examples or run `chmod`.

On every supported controller, run `node scripts/init-private-input.js <type>`
from the plugin root. Types are `environment`, `source`, `source-windows`, `vmware-source`,
`license`, or the cloud
template name without `.env.example`. This shared initializer requires Node.js
22+, honors `HYPERBDR_WORKFLOW_CONFIG_HOME`, and preserves existing content.
Windows uses this Node entrypoint instead of the POSIX `init-*.sh` wrappers.

The skill reads these files only as local input. It must not print passwords, private
keys, AK/SK, tokens, activation codes, or signed URLs. Empty values and placeholders
must be resolved before the related operation.

The source-host initializer creates `source-host.env`; the offline License initializer
creates an empty `license.activation`. Both files are owner-only and are not packaged.
For Windows use `source-windows`, which creates `source-host-windows.env` with
Windows/WinRM defaults and no SSH private key field. Preserve existing files;
never overwrite an already filled source input when changing operating systems.
The VMware initializer creates `vmware-source.env`; it keeps VMware management
credentials separate from the Linux Sync Proxy login.

The environment template's `HYPERBDR_TEST_ENVIRONMENT` and `HYPERBDR_INSECURE` values
are declarations, not permission by themselves. The skill must still ask the user to
confirm the endpoint is a non-production test environment before skipping TLS verification.

Files:

- `hyperbdr-environment.env.example`: BDR endpoint and login input.
- `source-host.env.example`: eight basic source connection fields with inline
  instructions: mode, OS, IP/hostname, username, connection, password, private
  key path and WinRM HTTPS. Discover disks and confirm protection scope later;
  do not require host naming or platform endpoint entry in this form.
- `source-host-windows.env.example`: seven Windows connection fields with
  per-field instructions; password authentication only, no SSH private key.
- `openstack-block.env.example`: OpenStack Block credentials and account metadata.
- `openstack-object.env.example`: OpenStack Object account authentication:
  auth URL, username, password and user domain ID only. Discover project,
  region and boot resources next; this is not an S3 bucket input.
- `huawei-block.env.example`: Huawei Block credentials and account metadata;
  no Region ID field. Discover available regions and let the user select.
- `huawei-object-account.env.example`: Huawei object-storage cloud-account AK,
  SK only, without a Region ID field. Initialize `huawei-object-account`;
  discover available regions and ask the user to select, then discover
  image-preparation resources, preview and confirm before one
  account submission. No bucket questions or bucket creation.
- `huawei-object.env.example`: Huawei OBS bucket AK, SK and region only. Resolve
  endpoints/protocol/addressing from the current OSS catalog; confirm bucket
  name/mode in conversation and review the sanitized request including TLS.
- `aliyun-block.env.example`: Alibaba Block credentials and account metadata;
  no Region ID field. Discover available regions and let the user select.
- `aliyun-object-account.env.example`: Alibaba object-storage cloud-account
  AK and SK only. Initialize `aliyun-object-account`; discover account regions
  and let the user select. Keep the chosen region as a separate workflow fact,
  not a required user-edited field; an OSS endpoint is not an account region ID.
  No auth URL, bucket name or new/existing bucket mode is required in this form.
  Follow the [account guide](../skills/hyperbdr-workflow/references/aliyun-object-account-template.md)
  for authorized reuse, local validation, region mapping, full preview,
  explicit single-create consent and original-task progress feedback.
- `aliyun-object.env.example`: Alibaba OSS region and AK/SK only. Resolve
  endpoints/protocol/addressing from the current OSS catalog; confirm bucket
  name/mode and the sanitized request preview. Ask about overrides only as needed.
- `custom-object.env.example`: Custom S3-compatible Object Storage credentials,
  endpoints, bucket settings, addressing, and TLS.

For a local source host, set `SOURCE_MODE=local`; the remote connection fields are then
ignored and the skill detects the local OS/version/architecture before selecting the
matching Agent flow.
