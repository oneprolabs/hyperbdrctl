# Alibaba Disk Selection

Apply when selecting gateway system disks or recovery system/data disks.
This is a recommendation policy, not a ban on an explicit user choice.

- Recommend Standard SSD (`cloud_ssd`) when live discovery confirms account,
  region/zone, flavor and disk-role compatibility. For Block recovery also
  check the gateway flavor and exact available pool. Gateway system disks
  and recovery disks are separate selections.
- Never recommend, preselect or silently fall back to `cloud_auto` based on
  catalog order, historical examples or an existing gateway's configuration.
- When the user has not selected a type, show actual compatible display names
  and IDs, mark Standard SSD as recommended when available, and ask for a
  choice before preview approval. Separate system/data choices if different.
- If Standard SSD is unavailable, explain why and list discovered alternatives,
  such as ESSD only when actually supported. Ask the user to choose; do not
  silently upgrade, switch pools or create a gateway.
- For an explicit `cloud_auto` choice, explain the observed snapshot delay and
  cost risk, obtain informed confirmation, and respect that compatible choice.
  Do not invalidate or change existing supported auto-disk configurations.

The user reported snapshot waits exceeding three hours with `cloud_auto` in
this project's Alibaba Block testing, increasing temporary-resource costs.
This is environment-specific experience, not proof that disk type alone caused
the delay or a universal cloud limit. SSD is the preferred starting point,
not a snapshot-duration or recovery-RTO guarantee. Explain snapshot waiting
and temporary-resource billing; exact prices require current evidence.

Record the selected type/pool for every protected disk in the reviewed preview
and verify saved mappings. This guidance does not authorize modifying existing
cloud resources, restarting Sync/Drill, disk migration or cleanup.
