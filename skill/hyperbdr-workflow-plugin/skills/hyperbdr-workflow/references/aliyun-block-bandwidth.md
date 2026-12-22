# Alibaba Block Recovery Bandwidth Update

Use this for an explicit recovery public-bandwidth change, not gateway
bandwidth or replication transfer speed. Discover current account/zone limits,
explain recovery resource costs, and confirm the requested Mbps. Never infer
the recovery setting from the gateway.

Fetch fresh `boot-config get`, `host detail` and `cloud-sync-gateway detail`
for the exact host/config/gateway through the existing workflow wrapper.
Keep responses in owner-only private files. Do not reuse historic resource IDs.

From the plugin root, prepare an absolute, new private metadata file:

```bash
node scripts/aliyun-block-bandwidth.js prepare \
  /absolute/saved-before.json /absolute/host.json /absolute/gateway.json \
  --mbps 50 --output /absolute/bandwidth-update.json
```

The helper is offline: it does not authenticate, dispatch or approve a write.
It checks the complete current configuration, copies every NIC and existing
disk label, and changes only the top-level and primary-NIC bandwidth.
Secondary NICs, IP choices, security groups and disk mappings remain unchanged.
For multiple NICs, require distinct integer indices with index `0` in the first
row; otherwise clarify the primary NIC rather than guessing from array order.
If it returns `noOp: true`, no file is created and no update is necessary.

Use the returned file with the pinned CLI's supported `--file` option. Older
CLI versions build an empty update patch, so a bare `nics[0]` leaf override
does not load existing NICs. Do not replace their arrays with minimal examples.

```bash
"$HYPERBDRCTL" boot-config apply --id <host_id> \
  --file /absolute/bandwidth-update.json --preview-request -o json

node scripts/aliyun-block-bandwidth.js preview \
  /absolute/preview.json /absolute/saved-before.json \
  /absolute/host.json /absolute/gateway.json --mbps 50
```

Require a passing check of the exact minimal patch. Unrelated default
regeneration or metadata changes stop submission; do not apply them as part
of a bandwidth-only request. Review and approve the exact managed invocation,
including the input file hash, before submitting once without preview.
Follow the existing session/CLI-lock protocol, not a direct native invocation.

Read saved config and fresh host/gateway evidence, then verify:

```bash
node scripts/aliyun-block-bandwidth.js verify \
  /absolute/saved-after.json /absolute/saved-before.json \
  /absolute/host-after.json /absolute/gateway-after.json --mbps 50
```

The readback must preserve all metadata except the reviewed bandwidth change.
Only the observed top-level numeric Mbps to canonical string conversion is
accepted; NIC values and all unrelated fields are compared without coercion.
A mismatch is unresolved verification, not permission to submit again.
After a lost response or timeout, reread the original configuration/task only.
Saving recovery bandwidth does not start Sync or Drill or prove allocation on
a cloud instance; those remain independently authorized and verified stages.
