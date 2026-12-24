#!/usr/bin/env node
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { restrictWindows, windowsExecutable } = require('./windows-permissions');

const DAY = 24 * 60 * 60 * 1000;
const MAX_ARCHIVE = 128 * 1024 * 1024;
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const tagPattern = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function platformName(platform = process.platform, arch = process.arch) {
  const system = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[platform];
  const cpu = { x64: 'amd64', arm64: 'arm64' }[arch];
  if (!system || !cpu) throw new Error('Unsupported OS/architecture; select a verified local CLI.');
  return `${system}-${cpu}`;
}

// Always validate HTTPS, independently of the selected BDR environment's TLS policy.
async function request(url, headers = {}, limit = MAX_ARCHIVE, redirects = 0) {
  const target = new URL(url);
  const hosts = new Set([
    'api.github.com', 'github.com', 'release-assets.githubusercontent.com',
    'objects.githubusercontent.com',
  ]);
  if (target.protocol !== 'https:' || target.username || target.password ||
      !hosts.has(target.hostname) || (target.port && target.port !== '443')) {
    throw new Error('Untrusted release download URL');
  }
  return new Promise((resolve, reject) => {
    const req = https.get(target, {
      // Release redirects should not inherit a pooled metadata connection.
      agent: false,
      rejectUnauthorized: true,
      headers: { 'User-Agent': 'hyperbdr-workflow-plugin', ...headers },
    }, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        response.resume();
        if (redirects >= 5 || !response.headers.location) {
          reject(new Error('Too many release redirects'));
        } else {
          request(new URL(response.headers.location, target).href, headers, limit, redirects + 1)
            .then(resolve, reject);
        }
        return;
      }
      let length = 0;
      const chunks = [];
      response.on('data', chunk => {
        length += chunk.length;
        if (length > limit) response.destroy(new Error('Release response exceeds size limit'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({
        status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks),
      }));
    });
    const timeoutMs = limit > 2 * 1024 * 1024 ? 10 * 60 * 1000 : 60000;
    req.setTimeout(30000, () => req.destroy(new Error('Release transfer stalled')));
    const timeout = setTimeout(() => req.destroy(new Error('Release request timed out')), timeoutMs);
    req.on('close', () => clearTimeout(timeout));
    req.on('error', reject);
  });
}

async function readJSON(file) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected regular state file');
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Invalid state file: ${file}`, { cause: error });
  }
}

async function atomicJSON(file, value, exclusive = false) {
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    if (exclusive) await fs.link(temp, file);
    else await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

async function safeDirectories(dir, boundary = dir) {
  // Ancestors outside our managed tree can be OS aliases (e.g. macOS /var).
  await fs.mkdir(path.dirname(boundary), { recursive: true, mode: 0o700 });
  let current = boundary;
  const parts = path.relative(boundary, dir).split(path.sep).filter(Boolean);
  for (let index = 0; index <= parts.length; index++) {
    try { await fs.mkdir(current, { mode: 0o700 }); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const stat = await fs.lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Cache path is not a real directory');
    restrictWindows(current, { directory: true });
    await fs.chmod(current, 0o700);
    if (index < parts.length) current = path.join(current, parts[index]);
  }
}

function extractBinary(archive, binaryName, settings = {}) {
  const options = { timeout: 30000, maxBuffer: MAX_ARCHIVE, windowsHide: true };
  const run = settings.run || execFileSync;
  if ((settings.platform || process.platform) === 'win32') {
    const env = settings.env || process.env;
    const script = [
      '$ErrorActionPreference = "Stop"',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      '$zip = [System.IO.Compression.ZipFile]::OpenRead($env:HYPERBDR_CLI_ARCHIVE)',
      'try {',
      '  if ($zip.Entries.Count -gt 4096) { throw "Too many archive entries" }',
      '  $matchingEntries = @()',
      '  foreach ($entry in $zip.Entries) {',
      '    $name = $entry.FullName',
      '    $type = ($entry.ExternalAttributes -shr 16) -band 61440',
      '    if ($name -cnotmatch "^[A-Za-z0-9_./-]+$" -or $name.StartsWith("/") -or',
      '        ($name.Split("/") -contains "..") -or $type -notin @(0, 32768, 16384)) {',
      '      throw "Unsafe release archive member"',
      '    }',
      '    if (($name.Split("/") | Select-Object -Last 1) -ceq $env:HYPERBDR_CLI_BINARY) { $matchingEntries += $entry }',
      '  }',
      `  if ($matchingEntries.Count -ne 1 -or $matchingEntries[0].Length -le 0 -or $matchingEntries[0].Length -gt ${MAX_ARCHIVE}) {`,
      '    throw "Expected one bounded CLI binary"',
      '  }',
      '  $inputStream = $matchingEntries[0].Open()',
      '  try {',
      '    $buffer = New-Object byte[] 65536',
      '    $outputStream = [Console]::OpenStandardOutput()',
      '    $total = 0L',
      '    while (($count = $inputStream.Read($buffer, 0, $buffer.Length)) -gt 0) {',
      `      $total += $count; if ($total -gt ${MAX_ARCHIVE}) { throw "CLI binary exceeds limit" }`,
      '      $outputStream.Write($buffer, 0, $count)',
      '    }',
      '    if ($total -ne $matchingEntries[0].Length) { throw "Truncated CLI binary" }',
      '  } finally { $inputStream.Dispose() }',
      '} finally { $zip.Dispose() }',
    ].join('\n');
    return run(windowsExecutable('WindowsPowerShell\\v1.0\\powershell.exe', env),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64')],
      { ...options, env: { ...env, HYPERBDR_CLI_ARCHIVE: archive, HYPERBDR_CLI_BINARY: binaryName } });
  }
  const names = run('tar', ['-tf', archive], { ...options, encoding: 'utf8' })
    .trim().split(/\r?\n/);
  for (const name of names) {
    if (!/^[A-Za-z0-9_./-]+$/.test(name) || name.startsWith('/') ||
        name.split('/').includes('..')) throw new Error('Unsafe release archive member');
  }
  const matches = names.filter(name => path.posix.basename(name) === binaryName);
  if (matches.length !== 1) throw new Error('Expected exactly one CLI binary in release');
  // Extract only the binary to stdout; never write archive paths into the filesystem.
  return run('tar', ['-xOf', archive, matches[0]], options);
}

function checkCompatibility(binary, tag, probeHome, run = execFileSync) {
  const allowed = /^(SystemRoot|WINDIR|COMSPEC|PATHEXT|LANG|LC_ALL|TZ)$/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key)));
  Object.assign(env, {
    HOME: probeHome, USERPROFILE: probeHome, XDG_CONFIG_HOME: probeHome,
    XDG_CACHE_HOME: probeHome, APPDATA: probeHome, LOCALAPPDATA: probeHome,
    TMPDIR: probeHome, TMP: probeHome, TEMP: probeHome,
  });
  const options = { env, encoding: 'utf8', timeout: 10000, maxBuffer: 2 * 1024 * 1024, windowsHide: true };
  const info = JSON.parse(run(binary, ['--output', 'json', '--version'], options));
  if (String(info.version).replace(/^v/, '') !== tag.replace(/^v/, '')) {
    throw new Error('Downloaded CLI version does not match release tag');
  }
  const help = run(binary, ['--help'], options);
  for (const command of ['config', 'host', 'license', 'agent', 'oss', 'cloud-account',
    'cloud-resource', 'cloud-sync-gateway', 'boot-config']) {
    if (!new RegExp(`\\b${command}\\b`).test(help)) {
      throw new Error(`CLI is missing required command: ${command}`);
    }
    run(binary, [command, '--help'], options);
  }
}

function checksumFor(text, name) {
  const matches = text.split(/\r?\n/).map(line =>
    /^([a-fA-F0-9]{64})\s+\*?(\S+)\s*$/.exec(line)).filter(match => match && match[2] === name);
  if (matches.length !== 1) throw new Error('Expected exactly one release checksum entry');
  return matches[0][1].toLowerCase();
}

function createManager(options = {}) {
  const env = options.env || process.env;
  const timed = async (stage, operation) => {
    const started = process.hrtime.bigint();
    let failed = true;
    try {
      const value = await operation();
      failed = false;
      return value;
    } finally {
      if (env.HYPERBDR_WORKFLOW_TIMING === '1') {
        const elapsed = Number((process.hrtime.bigint() - started) / 1000000n);
        process.stderr.write(`WORKFLOW_TIMING stage=${stage} status=${failed ? 'failed' : 'success'} elapsed_ms=${elapsed}\n`);
      }
    }
  };
  const repo = options.repo || env.HYPERBDRCTL_RELEASE_REPO || 'oneprolabs/hyperbdrctl';
  if (!/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(repo) || repo.includes('..')) {
    throw new Error('Invalid release repository');
  }
  const platform = options.platform || platformName();
  if (!/^(linux|darwin|windows)-(amd64|arm64)$/.test(platform)) throw new Error('Invalid platform');
  const configHome = env.HYPERBDR_WORKFLOW_CONFIG_HOME ||
    path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'hyperbdr-tool');
  const root = path.resolve(options.cache || env.HYPERBDR_WORKFLOW_CLI_CACHE ||
    path.join(configHome, 'cli'), repo.replace('/', '--'), platform);
  const get = options.request || request;
  const extract = options.extract || extractBinary;
  const probe = options.probe || checkCompatibility;
  const now = options.now || Date.now;
  const warn = options.warn || (message => console.error(`hyperbdrctl: ${message}`));
  const stateFile = path.join(root, 'state.json');
  const binaryName = platform.startsWith('windows-') ? 'hyperbdrctl.exe' : 'hyperbdrctl';
  const requestedVersion = options.version || env.HYPERBDRCTL_VERSION || '';
  if (requestedVersion && requestedVersion !== 'latest' && !tagPattern.test(requestedVersion)) {
    throw new Error('Invalid CLI release version');
  }
  const pinnedVersion = requestedVersion === 'latest' ? '' : requestedVersion;
  const trustedChecksums = { ...options.trustedChecksums };
  if (env.HYPERBDRCTL_ARCHIVE_SHA256) {
    if (!pinnedVersion || !/^[a-fA-F0-9]{64}$/.test(env.HYPERBDRCTL_ARCHIVE_SHA256)) {
      throw new Error('A trusted archive SHA256 requires an exact HYPERBDRCTL_VERSION');
    }
    trustedChecksums[pinnedVersion] = env.HYPERBDRCTL_ARCHIVE_SHA256.toLowerCase();
  }
  const matchesChecksumPin = record => /^[a-f0-9]{64}$/.test(record.archiveSha256 || '') &&
    (!Object.hasOwn(trustedChecksums, record.tag) ||
      trustedChecksums[record.tag] === record.archiveSha256);

  function verified(record) {
    return timed('cli-cache-integrity', () => verifyRecord(record));
  }
  async function verifyRecord(record) {
    if (!record || record.repo !== repo || record.platform !== platform ||
        !tagPattern.test(record.tag) || !/^[a-f0-9]{64}$/.test(record.binarySha256) ||
        !matchesChecksumPin(record)) return false;
    const relative = record.binary;
    if (typeof relative !== 'string' || !relative.startsWith('versions/') ||
        relative.includes('\\') || relative.split('/').includes('..')) return false;
    try {
      let current = root;
      for (const part of relative.split('/')) {
        current = path.join(current, part);
        const stat = await fs.lstat(current);
        if (stat.isSymbolicLink()) return false;
      }
      const stat = await fs.stat(current);
      if (!stat.isFile() || (process.platform !== 'win32' && !(stat.mode & 0o100))) return false;
      return sha256(await fs.readFile(current)) === record.binarySha256;
    } catch { return false; }
  }

  async function lockedWorkflow(lockFile) {
    if (!lockFile) return null;
    const record = await readJSON(lockFile);
    if (!record) return null;
    if (record.cacheRoot !== root || (pinnedVersion && record.tag !== pinnedVersion) ||
        !await verified(record)) {
      throw new Error('Workflow CLI lock is incompatible or damaged; do not switch a running workflow.');
    }
    return record;
  }

  function release(tag, state) {
    return timed('cli-release-lookup', () => releaseLookup(tag, state));
  }
  async function releaseLookup(tag, state) {
    const route = tag ? `tags/${encodeURIComponent(tag)}` : 'latest';
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (!tag && state.etag && state.release) headers['If-None-Match'] = state.etag;
    const response = await get(`https://api.github.com/repos/${repo}/releases/${route}`, headers, 2 * 1024 * 1024);
    if (response.status === 304 && !tag && state.release) {
      return { data: state.release, etag: state.etag };
    }
    if (response.status !== 200) throw new Error(`Release lookup failed (HTTP ${response.status})`);
    const data = JSON.parse(response.body.toString());
    return { data, etag: response.headers.etag || null };
  }

  function assetInfo(data, tag) {
    if (!data || data.draft || data.prerelease || !tagPattern.test(data.tag_name) ||
        (tag && data.tag_name !== tag) || !Number.isSafeInteger(data.id)) {
      throw new Error('Expected a stable, non-draft release');
    }
    const [system, arch] = platform.split('-');
    const assetName = `hyperbdrctl_${data.tag_name.replace(/^v/, '')}_${system}_${arch}.${system === 'windows' ? 'zip' : 'tar.gz'}`;
    const find = name => {
      const matches = (data.assets || []).filter(asset => asset.name === name);
      if (matches.length !== 1 || !Number.isSafeInteger(matches[0].id)) {
        throw new Error(`Release is missing an unambiguous asset: ${name}`);
      }
      const asset = matches[0];
      const expected = `https://github.com/${repo}/releases/download/${data.tag_name}/${name}`;
      if (asset.browser_download_url !== expected) throw new Error('Unexpected release asset URL');
      return asset;
    };
    return { asset: find(assetName), sums: find('SHA256SUMS') };
  }

  async function download(asset, limit) {
    const response = await timed('cli-asset-download', () => get(
      `https://api.github.com/repos/${repo}/releases/assets/${asset.id}`,
      { Accept: 'application/octet-stream' }, limit,
    ));
    if (response.status !== 200) throw new Error(`Release download failed (HTTP ${response.status})`);
    return response.body;
  }

  async function inspectLatest() {
    const { data } = await release('', {});
    const { asset, sums } = assetInfo(data);
    const checksum = checksumFor((await download(sums, 2 * 1024 * 1024)).toString(), asset.name);
    if (asset.digest && asset.digest !== `sha256:${checksum}`) {
      throw new Error('Release asset digest disagrees with SHA256SUMS');
    }
    return {
      schema: 1, repo, platform, tag: data.tag_name, releaseId: data.id,
      assetId: asset.id, archiveSha256: checksum,
      publishedAt: data.published_at || null, checkedAt: new Date(now()).toISOString(),
      assetName: asset.name, source: asset.browser_download_url,
      installRoot: root,
      trust: 'publisher-checksum',
    };
  }

  async function install(data, state) {
    const { asset, sums } = assetInfo(data, pinnedVersion);
    const previous = state.installed[data.tag_name];
    const checksum = checksumFor((await download(sums, 2 * 1024 * 1024)).toString(), asset.name);
    if (asset.digest && asset.digest !== `sha256:${checksum}`) {
      throw new Error('Release asset digest disagrees with SHA256SUMS');
    }
    if (previous && (previous.releaseId !== data.id || previous.assetId !== asset.id ||
        previous.archiveSha256 !== checksum)) {
      throw new Error('Published content changed for an installed version; refusing silent replacement');
    }
    const candidate = {
      repo, platform, tag: data.tag_name, releaseId: data.id,
      assetId: asset.id, archiveSha256: checksum,
    };
    if (!matchesChecksumPin(candidate)) throw new Error('Release checksum differs from configured SHA256 pin');
    if (await verified(previous)) return previous;
    const archive = await download(asset, MAX_ARCHIVE);
    if (sha256(archive) !== checksum) throw new Error('Release checksum mismatch');
    const temp = await fs.mkdtemp(path.join(root, '.download-'));
    try {
      const archivePath = path.join(temp, asset.name);
      await fs.writeFile(archivePath, archive, { mode: 0o600 });
      const payload = await timed('cli-archive-extract', () => extract(archivePath, binaryName));
      if (!payload.length || payload.length > MAX_ARCHIVE) throw new Error('Invalid extracted CLI');
      const binary = path.join(temp, binaryName);
      await fs.writeFile(binary, payload, { flag: 'wx', mode: 0o755 });
      const probeHome = path.join(temp, 'probe-home');
      await fs.mkdir(probeHome, { mode: 0o700 });
      await timed('cli-compatibility', () => probe(binary, data.tag_name, probeHome));
      await fs.rm(probeHome, { recursive: true, force: true });
      await fs.rm(archivePath);
      const parent = path.join(root, 'versions', data.tag_name);
      await safeDirectories(parent, root);
      // Never overwrite a binary used by another workflow, including during cache repair.
      const destination = path.join(parent, crypto.randomUUID());
      await fs.rename(temp, destination);
      return {
        ...candidate,
        trust: Object.hasOwn(trustedChecksums, data.tag_name) ? 'independent-digest' : 'publisher-checksum',
        archiveSha256: checksum, binarySha256: sha256(payload),
        binary: path.relative(root, path.join(destination, binaryName)).split(path.sep).join('/'),
      };
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  }

  function ensure(settings = {}) {
    return timed('cli-ensure-total', () => ensureCLI(settings));
  }
  async function ensureCLI({ lockFile = env.HYPERBDR_WORKFLOW_CLI_LOCK, refresh = false } = {}) {
    if (lockFile && !path.isAbsolute(lockFile)) throw new Error('Workflow lock path must be absolute');
    if (lockFile && (lockFile === root || lockFile.startsWith(root + path.sep))) {
      throw new Error('Workflow lock must be outside the managed CLI cache');
    }
    await timed('cli-cache-path', () => safeDirectories(root));
    const existing = await timed('cli-workflow-lock-check', () => lockedWorkflow(lockFile));
    if (existing) return path.join(root, existing.binary);
    const installLock = path.join(root, 'install.lock');
    const deadline = Date.now() + (options.lockTimeoutMs ?? 30000);
    const handle = await timed('cli-install-lock-wait', async () => {
      let acquired;
      while (!acquired) {
        try { acquired = await fs.open(installLock, 'wx', 0o600); } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          if (Date.now() >= deadline) {
            throw new Error(`CLI installation is locked: ${installLock}. Confirm no updater is running before removing a stale lock.`);
          }
          await delay(100);
        }
      }
      return acquired;
    });
    try {
      await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: now() }));
      const resumed = await lockedWorkflow(lockFile);
      if (resumed) return path.join(root, resumed.binary);
      const state = await timed('cli-cache-state', () => readJSON(stateFile)) || { schema: 1, installed: {} };
      if (state.schema !== 1 || !state.installed || typeof state.installed !== 'object') {
        throw new Error('Unsupported CLI cache state');
      }
      let selected;
      if (pinnedVersion && await verified(state.installed[pinnedVersion])) {
        selected = state.installed[pinnedVersion];
      } else if (!pinnedVersion && !refresh && Number.isFinite(state.checkedAt) &&
          now() >= state.checkedAt && now() - state.checkedAt < DAY && await verified(state.current)) {
        selected = state.current;
      } else {
        let updated;
        try {
          const latest = await release(pinnedVersion, state);
          selected = await install(latest.data, state);
          updated = { ...state, installed: { ...state.installed, [selected.tag]: selected } };
          if (!pinnedVersion) {
            updated.current = selected;
            updated.checkedAt = now();
            updated.etag = latest.etag;
            updated.release = latest.data;
          }
        } catch (error) {
          if (pinnedVersion || !await verified(state.current)) throw error;
          selected = state.current;
          warn(`${error.message}; using verified cached ${selected.tag}. Latest version is NOT confirmed.`);
        }
        if (updated) await atomicJSON(stateFile, updated);
      }
      if (lockFile) {
        await safeDirectories(path.dirname(lockFile));
        try {
          await atomicJSON(lockFile, { ...selected, cacheRoot: root }, true);
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          const winner = await lockedWorkflow(lockFile);
          if (!winner) throw new Error('Workflow lock disappeared during creation');
          return path.join(root, winner.binary);
        }
      }
      return path.join(root, selected.binary);
    } finally {
      await handle.close();
      await fs.rm(installLock, { force: true });
    }
  }
  async function newWorkflow({ refresh = false } = {}) {
    const lockFile = path.resolve(configHome, 'workflows', `${crypto.randomUUID()}.json`);
    const binary = await ensure({ lockFile, refresh });
    return { binary, lockFile };
  }
  return { ensure, newWorkflow, inspectLatest, root };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let lockFile, refresh = false, newWorkflow = false, checkLatest = false;
  try {
    while (args.length) {
      const flag = args.shift();
      if (flag === '--refresh') refresh = true;
      else if (flag === '--new-workflow') newWorkflow = true;
      else if (flag === '--check-latest') checkLatest = true;
      else if (flag === '--lock' && args.length) lockFile = args.shift();
      else throw new Error('Usage: cli-manager.js --check-latest | [--refresh] [--new-workflow | --lock <absolute-path>]');
    }
    if (checkLatest && (newWorkflow || lockFile || refresh)) throw new Error('Use --check-latest alone');
    if (newWorkflow && lockFile) throw new Error('Choose --new-workflow or --lock, not both');
    const manager = createManager();
    const result = checkLatest ? manager.inspectLatest()
      : newWorkflow ? manager.newWorkflow({ refresh }) : manager.ensure({ lockFile, refresh });
    result.then(value => console.log(typeof value === 'string' ? value : JSON.stringify(value))).catch(error => {
      console.error(`hyperbdrctl setup failed: ${error.message}`);
      process.exitCode = 1;
    });
  } catch (error) {
    console.error(`hyperbdrctl setup failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { createManager, platformName, checksumFor, checkCompatibility, extractBinary, request };
