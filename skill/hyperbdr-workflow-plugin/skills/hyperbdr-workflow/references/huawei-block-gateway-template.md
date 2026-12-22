# Huawei Block Gateway Template

For Huawei Block Storage accounts. Discover every resource and ID live from
the current account; never reuse values from another account or environment.

## 1. Dynamic Help and Discovery

```bash
CLOUD_ACCOUNT_ID=<huawei_block_cloud_account_id>

"$HYPERBDRCTL" cloud-sync-gateway create --cloud-account-id "$CLOUD_ACCOUNT_ID" --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" --help

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --fetch-res zones -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res flavors \
  --purpose make_hg --flavor-vcpus <vcpus> --flavor-ram <ram_gib> -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --flavor-id <flavor_id> \
  --purpose make_hg --image_type=system \
  --fetch-res images,system_volume_types -o json

"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> --fetch-res networks,subnets -o json
```

Use resource group `system_volume_types`; `system_disk_types` may return success
without disk types. Discover security groups and other dependencies using
account help. Gateway creation uses zone; do not inject boot-config-only region
parameters into the gateway request.

## 2. Preview, Confirm and Create

Verified required parameters are account, zone, image, flavor, network, subnet
and system disk type. Obtain type values from current discovery:

```bash
"$HYPERBDRCTL" cloud-sync-gateway create \
  --cloud-account-id "$CLOUD_ACCOUNT_ID" \
  --zone-id <zone_id> \
  --image-id <image_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --system-disk-type-id <system_volume_type_id> \
  --preview-request -o json
```

Review image, flavor, network, subnet, system disk type and control/data network
modes. System disk defaults to 40 GiB; add `--system-disk-size`,
`--bandwidth-size`, `--fixed-ip` and similar flags only
when supported and selected by the user or required by the product.
Do not copy another cloud's defaults. After explicit preview confirmation,
remove `--preview-request` and submit once.

The shared driver adaptation preference is private networking through the
cloud sync gateway (`fixed_ip_with_hg_proxy`). The current Huawei adapter omits
`hd_control_network` by design (REQ-8965), so do not add it through metadata
overrides or claim the preference is applied. Disclose this compatibility gap.

## 3. Wait and Verify

```bash
"$HYPERBDRCTL" cloud-sync-gateway wait --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <storage_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id "$CLOUD_ACCOUNT_ID" -o json
```

Verify the exact gateway is `status=available`, created successfully and online.
Unknown results require read-only checks of that same gateway/task, not another
create. Never expose `target:auth_cert`, `target:auth_key` or other gateway
credentials in chat, logs, checkpoints or templates.
