# OpenStack Block boot-config Template

For OpenStack Block gateways. Region, zone, networks and recovery metadata vary
by deployment; current account help, discovery and preview govern all fields.

## 1. Read State and Discover

```bash
"$HYPERBDRCTL" host detail --id <host_id> -o json
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway list --cloud-account-id <cloud_account_id> -o json
"$HYPERBDRCTL" cloud-sync-gateway detail --id <openstack_block_gateway_id> -o json
"$HYPERBDRCTL" boot-config apply --cloud-account-id <cloud_account_id> --help
"$HYPERBDRCTL" cloud-resource fetch --cloud-account-id <cloud_account_id> --help
```

Discover and confirm region, compute zone, project, flavor, network, subnet,
security group and volume type for the current account. See
[`openstack-block-gateway-template.md`](openstack-block-gateway-template.md).

## 2. Preview Complete Target Configuration

Check account help supports the following target fields. Do not force
unsupported flags; add any required fields identified by current help:

```bash
"$HYPERBDRCTL" boot-config apply \
  --id <host_id> \
  --cloud-account-id <cloud_account_id> \
  --storage-id <openstack_block_gateway_id> \
  --region-id <region_id> \
  --zone-id <zone_id> \
  --flavor-id <flavor_id> \
  --network-id <network_id> \
  --subnet-id <subnet_id> \
  --security-group-id <security_group_id> \
  --volume-type-id <volume_type_id> \
  --preview-request -o json
```

This template does not imply all deployments support identical options.
Adapt to the account's `boot-config apply --help` contract before preview.
Add recovery metadata only when help, current configuration or preview confirms it.

Verify all registered disks against actual gateway pools/types: boot disk,
volume type, flavor capacity, region/zone, network, subnet, security group and
recovery options. Undefined fields, unmapped disks or incompatible pools stop.

## 3. Confirm, Apply and Verify

Show sanitized target parameters and disk mappings. Obtain separate consent,
remove `--preview-request` from the same request, submit once and verify persistence:

```bash
"$HYPERBDRCTL" boot-config get --id <host_id> -o json
```

Proceed to Sync license preflight only when saved configuration matches the
preview and all disk mappings are complete. Unknown results require
`boot-config get`, never blind apply retries.
