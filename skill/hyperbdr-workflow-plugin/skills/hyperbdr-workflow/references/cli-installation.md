# Automatic CLI Setup

Read before the first CLI invocation in a new workflow, including standalone
login. The plugin depends on `hyperbdrctl` and automatically prepares the
official latest stable native CLI when needed. No separate installation
approval file or independently supplied archive digest is required.
CLI setup does not authorize cloud changes or production operations.

## Prepare a New Workflow

From the plugin root run:

```bash
node scripts/cli-manager.js --new-workflow --refresh
```

The manager resolves the stable GitHub release and native platform asset,
verifies HTTPS, publisher SHA256SUMS and any GitHub asset digest, then downloads
and verifies the archive before extraction. It checks version and basic commands
in a private empty environment and installs into an isolated cache.
Publisher checksums establish integrity, not independent security review.
Windows ZIP extraction uses the absolute system Windows PowerShell and .NET
ZipArchive, not whichever `tar` Git Bash put on PATH. Paths are passed as data;
only one bounded executable member is returned. Do not change PATH to mask an
extraction error or treat an old cache as a successful new-version installation.

Retain the returned absolute `lockFile` as `HYPERBDR_WORKFLOW_CLI_LOCK` and pass
it on every wrapper invocation, including login, resume and waits. Verify
`--version` through the wrapper and report the actual version. Do not replace an
explicitly selected local CLI or change a running workflow's version.
Legacy `HYPERBDR_WORKFLOW_CLI_APPROVAL` settings and approval files are ignored;
do not create or edit them.

To inspect latest metadata without installing or executing the CLI:

```bash
node scripts/cli-manager.js --check-latest
```

Inspection is optional; it is not an approval prerequisite. Plugin installation
itself does not download the CLI; first use prepares it.

## Pins, Verification and Offline Use

- `HYPERBDRCTL_VERSION` optionally selects an exact stable version.
- `HYPERBDRCTL_ARCHIVE_SHA256` optionally adds an exact archive digest and
  requires an exact version. Mismatches stop that pinned installation.
- `HYPERBDR_WORKFLOW_CLI` selects a local binary without downloading.
- Existing workflow locks continue to select their original verified binary,
  even when a newer release is available. Damaged locks stop rather than switch.
- Same-version asset identity or checksum changes are refused. Cache repair
  creates a new binary path without overwriting an active workflow's binary.
- If latest lookup/download/compatibility checks fail, an existing verified
  default cache may be used with a warning that latest is unconfirmed. Without
  a verified cache, setup fails. Do not claim installation or latest on failure.

Do not overwrite system executables, change PATH, delete old caches, migrate
credentials or restart active workflows as part of CLI setup. Known unresolved
credential-handling vulnerabilities still require a fixed build before affected
credential use; basic compatibility probes do not certify remediation.
