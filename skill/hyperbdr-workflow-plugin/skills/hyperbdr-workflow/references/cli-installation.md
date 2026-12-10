# CLI Installation Approval

Read before the first CLI invocation in a new workflow, including standalone
login. This is a local software installation, not a cloud configuration approval.
Respect an explicitly selected local CLI or exact version; never silently
replace it. Resumed workflows keep their original CLI lock and approval path.

## Check First

From the plugin root run:

```bash
node scripts/cli-manager.js --check-latest
```

This fetches the official latest stable release metadata and SHA256SUMS, selects
the native OS/architecture and returns an unapproved candidate. It does not
download the executable, execute a probe, create a cache or change configuration.
If initial lookup fails, stop new-candidate approval/install; an already verified
cache may still support an existing authorized workflow without being called
"latest".

Compare with the workflow's previously verified install, not only a PATH
executable. If the exact candidate was already approved and installed, no new
installation consent is needed. If missing, older, damaged or changed, show:

```text
CLI: <current version or not installed> -> <latest stable tag, publication date>
Source: <official repository and exact archive>
Install location: <isolated cache root>
Impact: download and execute this local CLI; preserve existing versions and
workflow locks; no cloud changes or credential migration.
Risk: publisher-provided code; same-source checksums prove integrity, not
independent publisher identity or security review. <known version limitations>
Do you authorize installing this exact release?
```

An explicit request to install/update latest supplies installation consent for
the freshly resolved candidate; disclose its exact version and risks and proceed
without asking the same question again. It does not approve credential use or
business operations. For releases with known unresolved credential-handling
vulnerabilities, pause credential-bearing use until a reviewed build containing
the fixes is selected; disclosure alone is not remediation. Do not call such a
release remediated because its basic compatibility probes pass.

## Install After Consent

Only after actual user consent, save the inspected JSON at its returned
`approvalFile` path, with `approved: true` and `approvedAt` set to the approval
record time. Preserve all exact candidate identity and checksum fields. Record
the actual user response in the workflow checkpoint, not a fabricated approval.
Use private owner-only files outside the plugin/package and do not overwrite
another release's approval. A candidate's default `approved: false` is not consent.

Set `HYPERBDR_WORKFLOW_CLI_APPROVAL` to that absolute path, then run:

```bash
node scripts/cli-manager.js --new-workflow --refresh
```

The manager rechecks the release, binds approval to repository/platform/tag/
release ID/asset ID/archive digest, verifies the download before extraction and
checks version/basic commands in a private empty environment. Changed releases
require fresh consent, not fallback. Compatibility or checksum failures stop
adoption; do not bypass the checks. On a network failure a verified cache may
remain usable, but report its actual version and that latest is unconfirmed.

Retain both `HYPERBDR_WORKFLOW_CLI_APPROVAL` and returned
`HYPERBDR_WORKFLOW_CLI_LOCK` in the checkpoint and pass both on every wrapper
invocation. The environment variable value is a path, not a credential.
Verify `--version` through the wrapper and report actual tag/commit/build date.
Do not overwrite system executables, change PATH, delete old caches, migrate
credentials or restart active workflows unless separately requested.

Independently reviewed exact `HYPERBDRCTL_VERSION` and
`HYPERBDRCTL_ARCHIVE_SHA256` pins remain supported. Never label a hash copied
from this release as independently reviewed. Installation approval records
explicit acceptance of official-release provenance, not an independent audit.
