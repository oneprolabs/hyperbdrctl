'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const https = require('node:https');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const { windowsExecutable } = require('./windows-permissions');
const {
  createManager, platformName, checksumFor, checkCompatibility, request, extractBinary,
} = require('./cli-manager');

const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const DAY = 86400000;

test('Windows ZIP extraction ignores PATH tar and passes paths as data to system PowerShell', () => {
  const archive = 'C:\\Release files\\test \u6d4b\u8bd5.zip';
  let calls = 0;
  const result = extractBinary(archive, 'hyperbdrctl.exe', {
    platform: 'win32', env: { SystemRoot: 'C:\\Windows', PATH: 'C:\\Git\\usr\\bin' },
    run: (program, args, options) => {
      calls++;
      assert.equal(program, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
      assert.equal(options.env.HYPERBDR_CLI_ARCHIVE, archive);
      assert.equal(options.env.HYPERBDR_CLI_BINARY, 'hyperbdrctl.exe');
      assert.equal(args.includes(archive), false);
      assert.equal(Buffer.from(args.at(-1), 'base64').toString('utf16le').includes(archive), false);
      return Buffer.from('native-binary');
    },
  });
  assert.equal(result.toString(), 'native-binary');
  assert.equal(calls, 1);
});

test('native Windows ZIP extraction validates members and returns only exact binary bytes',
  { skip: process.platform !== 'win32' }, async t => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'hyperbdr-zip-'));
    t.after(() => fs.rm(home, { recursive: true, force: true }));
    const archive = path.join(home, 'release space \u6d4b\u8bd5.zip');
    const make = entries => {
      const script = [
        '$ErrorActionPreference = "Stop"',
        'Add-Type -AssemblyName System.IO.Compression.FileSystem',
        'if (Test-Path -LiteralPath $env:ZIP_FILE) { Remove-Item -LiteralPath $env:ZIP_FILE }',
        '$zip = [System.IO.Compression.ZipFile]::Open($env:ZIP_FILE, "Create")',
        'try { foreach ($spec in ($env:ZIP_ENTRIES | ConvertFrom-Json)) {',
        '  $entry = $zip.CreateEntry($spec.name)',
        '  if ($spec.type) { $entry.ExternalAttributes = [int]$spec.type }',
        '  $stream = $entry.Open()',
        '  try { $bytes = [Convert]::FromBase64String($spec.data); $stream.Write($bytes, 0, $bytes.Length) }',
        '  finally { $stream.Dispose() }',
        '} } finally { $zip.Dispose() }',
      ].join('\n');
      execFileSync(windowsExecutable('WindowsPowerShell\\v1.0\\powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
        { env: { ...process.env, ZIP_FILE: archive, ZIP_ENTRIES: JSON.stringify(entries) }, windowsHide: true });
    };
    const binary = { name: 'bin/hyperbdrctl.exe', data: Buffer.from([0, 1, 13, 10, 255]).toString('base64') };
    make([binary, { name: 'README.md', data: Buffer.from('ignored').toString('base64') }]);
    assert.deepEqual(extractBinary(archive, 'hyperbdrctl.exe'), Buffer.from([0, 1, 13, 10, 255]));
    for (const entries of [
      [binary, binary], [{ ...binary, name: '../hyperbdrctl.exe' }],
      [{ ...binary, name: 'C:/hyperbdrctl.exe' }], [{ ...binary, name: '/hyperbdrctl.exe' }],
      [{ ...binary, type: -1610612736 }], [{ ...binary, data: '' }],
    ]) {
      make(entries);
      assert.throws(() => extractBinary(archive, 'hyperbdrctl.exe'));
    }
  });

async function fixture(t, overrides = {}) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'hyperbdr-updater-test-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  let clock = 1700000000000;
  let tag = 'v0.1.0';
  let downloadVersion = tag;
  let offline = false;
  let corrupt = false;
  let incompatible = false;
  let changedId = false;
  let changedPayload = false;
  let notModified = false;
  let prerelease = false;
  let assetDigest;
  const calls = [], warnings = [], probes = [];
  const env = { HYPERBDR_WORKFLOW_CONFIG_HOME: home };
  const platform = overrides.platform || 'linux-amd64';
  const [system, arch] = platform.split('-');
  function release(version) {
    const name = `hyperbdrctl_${version.replace(/^v/, '')}_${system}_${arch}.${system === 'windows' ? 'zip' : 'tar.gz'}`;
    const base = `https://github.com/oneprolabs/hyperbdrctl/releases/download/${version}/`;
    return {
      id: Number(version.replace(/\D/g, '')) + 1, tag_name: version,
      draft: false, prerelease,
      assets: [
        { id: changedId ? 999 : 10, name, browser_download_url: base + name, digest: assetDigest },
        { id: 11, name: 'SHA256SUMS', browser_download_url: base + 'SHA256SUMS' },
      ],
    };
  }
  const get = async (url, headers) => {
    calls.push({ url, headers });
    await new Promise(resolve => setTimeout(resolve, 2));
    if (offline) throw new Error('Network unavailable');
    if (url.startsWith('https://api.github.com/') && !url.includes('/assets/')) {
      if (notModified) return { status: 304, headers: {}, body: Buffer.alloc(0) };
      const version = url.includes('/tags/') ? decodeURIComponent(url.split('/tags/')[1]) : tag;
      downloadVersion = version;
      return {
        status: 200, headers: { etag: `"${version}"` }, body: Buffer.from(JSON.stringify(release(version))),
      };
    }
    assert.equal(headers.Accept, 'application/octet-stream');
    const version = downloadVersion;
    const data = Buffer.from(`archive-${version}${changedPayload ? '-changed' : ''}`);
    if (url.endsWith('/assets/11')) {
      const name = release(version).assets[0].name;
      return { status: 200, headers: {}, body: Buffer.from(`${hash(data)}  ${name}\n`) };
    }
    return { status: 200, headers: {}, body: corrupt ? Buffer.from('broken-download') : data };
  };
  const options = {
    env, platform, request: get, now: () => clock,
    warn: message => warnings.push(message),
    extract: async archive => Buffer.from(`binary:${(await fs.readFile(archive)).toString()}`),
    probe: async (binary, version) => {
      probes.push({ binary, version });
      if (incompatible) throw new Error('Missing required command');
    },
    ...overrides,
  };
  const manager = () => createManager(options);
  return {
    home, env, options, manager, calls, warnings, probes, release,
    advance: () => { clock += DAY + 1; },
    version: value => { tag = value; },
    offline: () => { offline = true; },
    corrupt: () => { corrupt = true; },
    incompatible: () => { incompatible = true; },
    changedId: () => { changedId = true; },
    changedPayload: () => { changedPayload = true; },
    notModified: () => { notModified = true; },
    prerelease: () => { prerelease = true; },
    assetDigest: value => { assetDigest = value; },
    state: async () => JSON.parse(await fs.readFile(path.join(manager().root, 'state.json'))),
  };
}

test('CLI preparation timing is opt-in, fixed-label and preserves cache reuse and original failures', async t => {
  const output = [];
  t.mock.method(process.stderr, 'write', chunk => { output.push(String(chunk)); return true; });
  const f = await fixture(t);
  const binary = await f.manager().ensure();
  assert.deepEqual(output, []);
  const calls = f.calls.length;
  f.env.HYPERBDR_WORKFLOW_TIMING = '1';
  f.env.HYPERBDR_API_KEY = 'synthetic-private-token';
  assert.equal(await f.manager().ensure(), binary);
  assert.equal(f.calls.length, calls, 'timing must not force a release lookup/download');
  assert.match(output.join(''), /stage=cli-cache-integrity status=success /);
  assert.match(output.join(''), /stage=cli-ensure-total status=success /);
  const fresh = await fixture(t);
  fresh.env.HYPERBDR_WORKFLOW_TIMING = '1';
  await fresh.manager().ensure();
  for (const stage of ['cli-release-lookup', 'cli-asset-download',
    'cli-archive-extract', 'cli-compatibility']) {
    assert.match(output.join(''), new RegExp(`stage=${stage} status=success `));
  }
  const broken = await fixture(t);
  broken.env.HYPERBDR_WORKFLOW_TIMING = '1';
  broken.offline();
  await assert.rejects(broken.manager().ensure(), /Network unavailable/);
  assert.match(output.join(''), /stage=cli-release-lookup status=failed /);
  assert.match(output.join(''), /stage=cli-ensure-total status=failed /);
  for (const line of output.join('').trim().split('\n')) {
    assert.match(line, /^WORKFLOW_TIMING stage=cli-[a-z-]+ status=(success|failed) elapsed_ms=\d+$/);
  }
  assert.equal(output.join('').includes(f.home), false);
  assert.equal(output.join('').includes('synthetic-private-token'), false);
});

test('maps six native platforms and rejects unsupported runtimes', () => {
  for (const [system, expected] of [['linux', 'linux'], ['darwin', 'darwin'], ['win32', 'windows']]) {
    for (const [arch, cpu] of [['x64', 'amd64'], ['arm64', 'arm64']]) {
      assert.equal(platformName(system, arch), `${expected}-${cpu}`);
    }
  }
  assert.throws(() => platformName('linux', 'ia32'), /Unsupported/);
  assert.throws(() => platformName('freebsd', 'x64'), /Unsupported/);
});

for (const platform of ['linux-amd64', 'linux-arm64', 'darwin-amd64', 'darwin-arm64',
  'windows-amd64', 'windows-arm64']) {
  test(`first use installs official latest on ${platform} without approval or an independent digest`, async t => {
    const f = await fixture(t, { platform });
    const binary = await f.manager().ensure();
    assert.match(await fs.readFile(binary, 'utf8'), /archive-v0.1.0/);
    assert.equal((await f.state()).current.trust, 'publisher-checksum');
    assert.equal(f.probes.length, 1);
    assert.equal(f.calls.length, 3);
    assert.equal(await f.manager().ensure(), binary);
    assert.deepEqual(await fs.readdir(f.home), ['cli']);
  });
}

test('latest inspection returns exact release metadata without cache writes or execution', async t => {
  const f = await fixture(t);
  const candidate = await f.manager().inspectLatest();
  assert.equal(candidate.tag, 'v0.1.0');
  assert.equal(candidate.trust, 'publisher-checksum');
  assert.equal(candidate.approved, undefined);
  assert.equal(candidate.archiveSha256, hash(Buffer.from('archive-v0.1.0')));
  assert.equal(candidate.assetId, 10);
  assert.equal(candidate.approvalFile, undefined);
  assert.equal(f.calls.length, 2);
  assert.equal(f.probes.length, 0);
  assert.deepEqual(await fs.readdir(f.home), []);
});

test('legacy approval files and environment settings do not block installation or updates', async t => {
  const f = await fixture(t);
  const legacy = path.join(f.home, 'cli-approval.json');
  await fs.writeFile(legacy, 'invalid legacy approval');
  f.env.HYPERBDR_WORKFLOW_CLI_APPROVAL = 'relative-and-obsolete.json';
  const binary = await f.manager().ensure();
  f.version('v0.2.0');
  const updated = await f.manager().ensure({ refresh: true });
  assert.notEqual(updated, binary);
  assert.match(await fs.readFile(updated, 'utf8'), /archive-v0.2.0/);
  assert.equal(await fs.readFile(legacy, 'utf8'), 'invalid legacy approval');
});

test('optional exact version and checksum pins still enforce the requested archive', async t => {
  const f = await fixture(t);
  f.env.HYPERBDRCTL_VERSION = 'v0.0.9';
  f.env.HYPERBDRCTL_ARCHIVE_SHA256 = hash(Buffer.from('archive-v0.0.9'));
  const binary = await f.manager().ensure();
  assert.match(await fs.readFile(binary, 'utf8'), /archive-v0.0.9/);
  assert.equal((await f.state()).installed['v0.0.9'].trust, 'independent-digest');
  const before = await f.state();
  f.env.HYPERBDRCTL_ARCHIVE_SHA256 = '0'.repeat(64);
  await assert.rejects(f.manager().ensure(), /configured SHA256 pin/);
  assert.deepEqual(await f.state(), before);
  assert.equal(f.probes.length, 1);
});

test('checksum pins require an exact version and a valid SHA256', async t => {
  const f = await fixture(t);
  for (const version of [undefined, 'latest', 'v0.1.0']) {
    f.env.HYPERBDRCTL_VERSION = version;
    f.env.HYPERBDRCTL_ARCHIVE_SHA256 = version === 'v0.1.0' ? 'invalid' : '0'.repeat(64);
    assert.throws(() => f.manager(), /SHA256 requires an exact/);
  }
  assert.equal(f.calls.length, 0);
});

test('GitHub asset digest and publisher checksum must agree before execution', async t => {
  const f = await fixture(t);
  f.assetDigest(`sha256:${'0'.repeat(64)}`);
  await assert.rejects(f.manager().inspectLatest(), /digest disagrees/);
  await assert.rejects(f.manager().ensure(), /digest disagrees/);
  assert.equal(f.probes.length, 0);
  assert.equal(f.calls.some(call => call.url.endsWith('/assets/10')), false);
});

for (const reason of ['corrupt', 'incompatible', 'prerelease']) {
  test(`first-use ${reason} release fails without publishing a cache or workflow lock`, async t => {
    const f = await fixture(t);
    f[reason]();
    await assert.rejects(f.manager().newWorkflow(), /checksum mismatch|Missing required command|stable/);
    await assert.rejects(fs.stat(path.join(f.manager().root, 'state.json')), { code: 'ENOENT' });
    await assert.rejects(fs.stat(path.join(f.home, 'workflows')), { code: 'ENOENT' });
    assert.equal((await fs.readdir(f.manager().root)).some(name => name.startsWith('.download-')), false);
    if (reason !== 'incompatible') assert.equal(f.probes.length, 0);
  });
}

for (const trust of ['user-approved-official-release', 'independent-digest']) {
  test(`existing ${trust} cache and workflow locks remain usable without approval`, async t => {
    const f = await fixture(t);
    const first = await f.manager().newWorkflow();
    const state = await f.state();
    state.current.trust = trust;
    state.installed[state.current.tag].trust = trust;
    const stateFile = path.join(f.manager().root, 'state.json');
    await fs.writeFile(stateFile, JSON.stringify(state));
    const lock = JSON.parse(await fs.readFile(first.lockFile));
    await fs.writeFile(first.lockFile, JSON.stringify({ ...lock, trust }));
    f.offline();
    assert.equal(await f.manager().ensure(), first.binary);
    assert.equal(await f.manager().ensure({ lockFile: first.lockFile, refresh: true }), first.binary);
    assert.equal(f.probes.length, 1);
  });
}

test('compatibility probes never inherit unrelated cloud or package credentials', () => {
  process.env.AWS_SECRET_ACCESS_KEY = 'synthetic-cloud-secret';
  process.env.NPM_TOKEN = 'synthetic-package-token';
  try {
    checkCompatibility('unused', 'v0.1.0', '/private-probe', (_binary, args, options) => {
      assert.equal(options.env.AWS_SECRET_ACCESS_KEY, undefined);
      assert.equal(options.env.NPM_TOKEN, undefined);
      assert.equal(options.env.TMPDIR, '/private-probe');
      return args.includes('--version') ? '{"version":"0.1.0"}'
        : 'config host license agent oss cloud-account cloud-resource cloud-sync-gateway boot-config';
    });
  } finally {
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.NPM_TOKEN;
  }
});

test('initial install is verified; repeats do not download, probe or rewrite state', async t => {
  const f = await fixture(t);
  const first = await f.manager().ensure();
  const before = await fs.readFile(path.join(f.manager().root, 'state.json'), 'utf8');
  assert.equal(await f.manager().ensure(), first);
  assert.equal(f.calls.length, 3);
  assert.equal(f.probes.length, 1);
  assert.equal(await fs.readFile(path.join(f.manager().root, 'state.json'), 'utf8'), before);
  assert.match(await fs.readFile(first, 'utf8'), /binary:archive-v0.1.0/);
});

test('refresh uses ETag; 304 reuses verified binary without extracting again', async t => {
  const f = await fixture(t);
  const first = await f.manager().ensure();
  f.advance();
  f.notModified();
  assert.equal(await f.manager().ensure(), first);
  assert.equal(f.calls[3].headers['If-None-Match'], '"v0.1.0"');
  assert.equal(f.probes.length, 1);
});

test('new version installs separately; existing workflow stays pinned even with refresh', async t => {
  const f = await fixture(t);
  const lockFile = path.join(f.home, 'workflows', 'first.json');
  const first = await f.manager().ensure({ lockFile });
  f.version('v0.2.0');
  f.advance();
  const second = await f.manager().ensure();
  assert.notEqual(first, second);
  const count = f.calls.length;
  assert.equal(await f.manager().ensure({ lockFile, refresh: true }), first);
  assert.equal(f.calls.length, count);
  assert.match(await fs.readFile(first, 'utf8'), /v0.1.0/);
  const nextLock = path.join(f.home, 'workflows', 'second.json');
  assert.equal(await f.manager().ensure({ lockFile: nextLock }), second);
});

test('new workflows return distinct absolute pins and reuse the same cached binary', async t => {
  const f = await fixture(t);
  const first = await f.manager().newWorkflow();
  const second = await f.manager().newWorkflow();
  assert.equal(first.binary, second.binary);
  assert.notEqual(first.lockFile, second.lockFile);
  assert.equal(path.isAbsolute(first.lockFile), true);
  assert.equal(path.isAbsolute(first.binary), true);
  f.offline();
  f.env.HYPERBDR_WORKFLOW_CLI_LOCK = first.lockFile;
  assert.equal(await f.manager().ensure(), first.binary);
});

test('offline uses verified cache with warning and never advances latest-check time', async t => {
  const f = await fixture(t);
  const first = await f.manager().ensure();
  const before = await f.state();
  f.advance();
  f.offline();
  assert.equal(await f.manager().ensure(), first);
  assert.match(f.warnings[0], /Latest version is NOT confirmed/);
  assert.equal((await f.state()).checkedAt, before.checkedAt);
});

test('first use without network fails and releases install lock', async t => {
  const f = await fixture(t);
  f.offline();
  await assert.rejects(f.manager().ensure(), /Network unavailable/);
  await assert.rejects(fs.stat(path.join(f.manager().root, 'install.lock')), { code: 'ENOENT' });
});

for (const reason of ['corrupt', 'incompatible', 'prerelease']) {
  test(`${reason} update preserves prior binary and state`, async t => {
    const f = await fixture(t);
    const first = await f.manager().ensure();
    const before = await f.state();
    f.version('v0.2.0');
    f.advance();
    f[reason]();
    assert.equal(await f.manager().ensure(), first);
    assert.equal(f.warnings.length, 1);
    assert.deepEqual(await f.state(), before);
    assert.equal((await fs.readdir(f.manager().root)).some(name => name.startsWith('.download-')), false);
  });
}

for (const reason of ['changedId', 'changedPayload']) {
  test(`same-version ${reason} refuses replacement`, async t => {
    const f = await fixture(t);
    const first = await f.manager().ensure();
    f.advance();
    f[reason]();
    assert.equal(await f.manager().ensure(), first);
    assert.match(f.warnings[0], /Published content changed/);
    assert.equal(f.probes.length, 1);
  });
}

test('tampered cache repairs to a new path; damaged workflow never silently switches', async t => {
  const f = await fixture(t);
  const lockFile = path.join(f.home, 'workflow.json');
  const first = await f.manager().ensure({ lockFile });
  await fs.writeFile(first, 'tampered');
  await assert.rejects(f.manager().ensure({ lockFile }), /damaged/);
  const second = await f.manager().ensure();
  assert.notEqual(first, second);
  assert.equal(await fs.readFile(first, 'utf8'), 'tampered');
  assert.match(await fs.readFile(second, 'utf8'), /binary:archive-v0.1.0/);
});

test('concurrent installers recheck cache under the lock and download once', async t => {
  const f = await fixture(t);
  const binaries = await Promise.all(Array.from({ length: 5 }, () => f.manager().ensure()));
  assert.equal(new Set(binaries).size, 1);
  assert.equal(f.probes.length, 1);
  assert.equal(f.calls.length, 3);
});

test('concurrent same-workflow initializers preserve one lock record', async t => {
  const f = await fixture(t);
  const lockFile = path.join(f.home, 'workflow.json');
  const binaries = await Promise.all(Array.from({ length: 3 }, () => f.manager().ensure({ lockFile })));
  assert.equal(new Set(binaries).size, 1);
  const record = JSON.parse(await fs.readFile(lockFile));
  assert.equal(path.join(record.cacheRoot, record.binary), binaries[0]);
});

test('stale/busy lock times out without stealing or deleting it', async t => {
  const f = await fixture(t, { lockTimeoutMs: 20 });
  await fs.mkdir(f.manager().root, { recursive: true });
  const file = path.join(f.manager().root, 'install.lock');
  await fs.writeFile(file, '{"pid":0}');
  await assert.rejects(f.manager().ensure(), /installation is locked/);
  assert.equal(await fs.readFile(file, 'utf8'), '{"pid":0}');
  assert.equal(f.calls.length, 0);
});

test('explicit version uses tag API and never falls back to a different version', async t => {
  const f = await fixture(t);
  const first = await f.manager().ensure();
  f.options.version = 'v0.0.9';
  const pinned = await f.manager().ensure();
  assert.notEqual(first, pinned);
  assert.ok(f.calls.some(call => call.url.endsWith('/tags/v0.0.9')));
  const count = f.calls.length;
  f.offline();
  assert.equal(await f.manager().ensure(), pinned);
  assert.equal(f.calls.length, count);
  f.options.version = 'v0.0.8';
  await assert.rejects(f.manager().ensure(), /Network unavailable/);
  assert.equal((await f.state()).current.tag, 'v0.1.0');
});

test('workflow lock rejects platform/repository/version mismatch and relative paths', async t => {
  const f = await fixture(t);
  const lockFile = path.join(f.home, 'workflow.json');
  await f.manager().ensure({ lockFile });
  f.options.version = 'v0.2.0';
  await assert.rejects(f.manager().ensure({ lockFile }), /incompatible/);
  await assert.rejects(f.manager().ensure({ lockFile: 'relative.json' }), /absolute/);
  f.options.version = '';
  f.options.repo = 'someone/else';
  await assert.rejects(f.manager().ensure({ lockFile }), /incompatible/);
  f.options.repo = 'oneprolabs/hyperbdrctl';
  f.options.platform = 'windows-arm64';
  await assert.rejects(f.manager().ensure({ lockFile }), /incompatible/);
});

test('workflow lock cannot overwrite manager state', async t => {
  const f = await fixture(t);
  await assert.rejects(f.manager().ensure({
    lockFile: path.join(f.manager().root, 'state.json'),
  }), /outside/);
});

test('rejects symlink state and corrupt state without deleting either', {
  skip: process.platform === 'win32' ? 'Windows symlink privilege is host-dependent' : false,
}, async t => {
  const f = await fixture(t);
  await f.manager().ensure();
  const stateFile = path.join(f.manager().root, 'state.json');
  const outside = path.join(f.home, 'outside.json');
  await fs.rename(stateFile, outside);
  await fs.symlink(outside, stateFile);
  await assert.rejects(f.manager().ensure(), /Invalid state/);
  await fs.unlink(stateFile);
  await fs.writeFile(stateFile, 'broken');
  await assert.rejects(f.manager().ensure(), /Invalid state/);
  assert.equal(await fs.readFile(stateFile, 'utf8'), 'broken');
});

test('Windows arm64 selects ZIP asset and executable name', async t => {
  const f = await fixture(t, { platform: 'windows-arm64' });
  const binary = await f.manager().ensure();
  assert.equal(path.basename(binary), 'hyperbdrctl.exe');
  assert.ok(f.calls.some(call => call.url.endsWith('/assets/10')));
  assert.equal(f.release('v0.1.0').assets[0].name, 'hyperbdrctl_0.1.0_windows_arm64.zip');
});

test('checksum matching is exact and duplicate entries are refused', () => {
  const sha = 'a'.repeat(64);
  assert.equal(checksumFor(`${sha} *cli.tar.gz\n`, 'cli.tar.gz'), sha);
  assert.throws(() => checksumFor(`${sha} cli.tar.gz.extra\n`, 'cli.tar.gz'), /exactly one/);
  assert.throws(() => checksumFor(`${sha} cli.tar.gz\n${sha} cli.tar.gz`, 'cli.tar.gz'), /exactly one/);
});

test('compatibility probes are read-only and isolate config plus sensitive environment', () => {
  const calls = [];
  const prior = process.env.HYPERBDR_PASSWORD;
  process.env.HYPERBDR_PASSWORD = 'test-only-not-a-real-credential';
  try {
    const runner = (binary, args, options) => {
      calls.push({ args, env: options.env });
      if (args.includes('--version')) return '{"version":"0.1.0"}';
      return 'config host license agent oss cloud-account cloud-resource cloud-sync-gateway boot-config';
    };
    checkCompatibility('unused', 'v0.1.0', '/isolated-probe', runner);
    assert.equal(calls.length, 11);
    assert.ok(calls.every(call => call.args.includes('--help') || call.args.includes('--version')));
    assert.ok(calls.every(call => !call.env.HYPERBDR_PASSWORD && call.env.APPDATA === '/isolated-probe'));
    assert.throws(() => checkCompatibility('unused', 'v9.9.9', '/isolated-probe', runner), /does not match/);
    assert.throws(() => checkCompatibility('unused', 'v0.1.0', '/isolated-probe',
      (binary, args) => args.includes('--version') ? '{"version":"0.1.0"}' : 'config'), /missing required/);
  } finally {
    if (prior === undefined) delete process.env.HYPERBDR_PASSWORD;
    else process.env.HYPERBDR_PASSWORD = prior;
  }
});

test('rejects insecure or untrusted download URLs before network access', async () => {
  for (const url of ['http://github.com/file', 'https://evil.example/file',
    'https://user:pass@github.com/file', 'https://github.com:8080/file']) {
    await assert.rejects(request(url), /Untrusted/);
  }
});

test('release transport verifies TLS, avoids pooled connections and validates redirects', async () => {
  const original = https.get;
  const calls = [];
  let redirectURL = 'https://release-assets.githubusercontent.com/fixture';
  try {
    https.get = (url, options, callback) => {
      calls.push({ url: url.href, options });
      const req = new EventEmitter();
      req.setTimeout = (ms, callback) => {
        assert.equal(ms, 30000);
        return req;
      };
      req.destroy = error => { req.emit('error', error); req.emit('close'); };
      setImmediate(() => {
        const response = new EventEmitter();
        response.resume = () => {};
        response.headers = calls.length === 1 ? { location: redirectURL } : {};
        response.statusCode = calls.length === 1 ? 302 : 200;
        callback(response);
        response.emit('data', Buffer.from('fixture'));
        response.emit('end');
        req.emit('close');
      });
      return req;
    };
    const result = await request('https://api.github.com/repos/oneprolabs/hyperbdrctl/releases/latest');
    assert.equal(result.body.toString(), 'fixture');
    assert.equal(calls.length, 2);
    assert.ok(calls.every(call => call.options.rejectUnauthorized === true && call.options.agent === false));
    calls.length = 0;
    redirectURL = 'https://untrusted.example/fixture';
    await assert.rejects(request('https://api.github.com/fixture'), /Untrusted/);
    assert.equal(calls.length, 1);
  } finally {
    https.get = original;
  }
});
