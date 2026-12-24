# Gateway Optimization Resource Review

Date: 2026-12-23. Measurement scope: gateway optimization changes on
`fix/huawei-gateway-preview-latency-20261223`, based on `14acd746`.
No installation, cloud request or publication was performed.
For PR preparation the branch was subsequently rebased onto main `8dd8fc6`,
retaining version 0.1.7 and main's default empty-image regression. Explicit
boot-image empty-candidate rejection coverage was added. Measured JS resource
paths are unchanged; synthetic measurements below were not rerun after rebase.

## Findings And Fixes

1. Discovery cache and exploration budget each loaded the complete native CLI
   into a Buffer to verify its identity. Repeated invocations caused large
   transient allocations, not demonstrated retained-memory leaks. Both now
   use exact-byte SHA-256 with a 64 KiB read buffer and descriptor cleanup in
   `finally`. Paused/pending cache sessions skip unnecessary executable reads.
   No global digest cache or identity-check bypass was introduced.
2. Identical-query followers revalidated session JSON during every 50 ms poll,
   often twice. Windows private reads invoke protected-DACL PowerShell helpers.
   Followers now inspect cache-file metadata and perform a full validated read
   only on changes. Metadata does not authorize cache reuse; original session,
   TTL, scope, result and refresh-generation validation remain in place.
   An unchanged owner requires at most three private JSON reads during the
   tested two-second wait, rather than reads on every poll.
3. Oversized results were parsed before being rejected as non-cacheable.
   Both loaded and saved results now enforce the 384 KiB output limit first.
   Synchronous metadata/budget lock waits reuse a fixed four-byte wait buffer
   instead of allocating one on each retry.

## Offline Measurements

Linux, Node v22.22.2, 4 logical CPUs, approximately 8 GiB RAM.
Synthetic 64 MiB CLI identity file; no native CLI execution or network calls.
100 iterations, each creating cache and budget handles, reading a 300 KiB
cached result; periodic saves, 40 eviction writes, and a stalled-owner fallback.
Five post-GC samples distinguish temporary buffers from retained allocations.

| Metric | Before | After |
| --- | ---: | ---: |
| Sampled peak process RSS | 207,220,736 B | 81,068,032 B |
| Sampled peak external memory | 136,574,295 B | 2,948,839 B |
| CPU time | 73,519 ms | 54,412 ms |
| Elapsed time | 74,959 ms | 56,493 ms |
| Post-GC heap, first batch | 5,006,096 B | 6,095,096 B |
| Post-GC heap, fifth batch | 5,075,320 B | 6,163,808 B |
| Open descriptors, before / after | 22 / 22 | 22 / 22 |

Neither run showed sustained retained-memory growth in this short test.
The fixed run retained 16 additional ArrayBuffer bytes relative to its baseline.
Active resources were unchanged: two test-runner pipes, no surviving timers.
No owned flight/metadata locks or temporary files remained; cache stayed bounded.
RSS is sampled, not an operating-system high-water mark.

CPU measurements are indicative single-run results, not a live latency promise.
The deliberately tight loop still consumes approximately one CPU core while
hashing many GiB of synthetic input. Each eligible new invocation still verifies
all CLI bytes; this review does not claim zero CPU/I/O overhead.

Reproduce from repository root:

```bash
HYPERBDR_PERFORMANCE_TEST=1 node --expose-gc --test \
  skill/hyperbdr-workflow-plugin/scripts/resource-performance.test.js
node --test skill/hyperbdr-workflow-plugin/scripts/*.test.js
```

The soak is explicitly opt-in and skipped by the ordinary helper suite.
Tests additionally cover exact digest bytes, bounded reads, descriptor closure
on read failure, oversized-output rejection before parsing, fixed private-read
counts during polling, and existing multi-process query/refresh/budget behavior.

Final verification: helper suite 401 passed, 6 skipped, 0 failed (407 tests).
The skips include the explicitly opt-in soak, which passed separately, and
existing native-environment cases. Installer suite 87 passed, 2 skipped, 0 failed.
`GOMODCACHE=/tmp/hyperbdr-go/pkg/mod GOPROXY=off go test ./...` passed
(cached package results). Plugin source validation passed for 144 files;
the generated npm payload contains 110 verified runtime files.
`git diff --check` passed. No native Windows/macOS run is claimed.
After rebasing onto `8dd8fc6`, the full Go suite passed again, including the
new empty-candidate explicit-image regression; helper and installer totals
remained 401/6 and 87/2 respectively, with zero failures.

## Remaining Boundaries

- Short Linux testing cannot prove absence of all leaks or replace native
  Windows/macOS acceptance and longer production observation.
- Windows subprocess reduction is covered structurally by private-read counts;
  actual Windows CPU/RSS and PowerShell startup savings were not measured.
- Existing CLI-manager downloads/extraction can buffer archives and binaries;
  existing business-command output capture allows up to 16 MiB per stream
  before redaction/JSON copies. These unchanged paths are outside this soak.
- Concurrency multiplies process memory and digest CPU/I/O. No global process
  concurrency limiter was added.
- Abruptly killed owners can leave empty flight locks. Bounded live fallback
  remains available; foreign locks are not automatically stolen or deleted.
- Go changes reduce redundant discovery and add opt-in fixed-label timing.
  Inspection found no new goroutines, background workers or persistent resource
  collections. The Go suite is functional coverage, not a heap-profile run.
