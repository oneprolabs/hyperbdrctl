'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');
const { currentHost } = require('./host-context');

const NAME = 'hyperbdr-workflow-plugin';
const SKILL_HOSTS = ['claude', 'opencode', 'gemini', 'copilot', 'cursor', 'qwen', 'kimi', 'workbuddy', 'skills'];
const HOSTS = ['codex', ...SKILL_HOSTS, 'directory'];
const SKILLS = ['hyperbdr-login', 'hyperbdr-workflow', 'hyperbdr-agent-lifecycle',
  'hyperbdr-troubleshoot', 'hyperbdr-dr-operations'];
const PACKAGE = require('../package.json');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const read = file => {
  try {
    // Windows editors may prepend one UTF-8 BOM; schema validation still applies.
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new Error('Invalid installer JSON file; contents were not changed. Restore a valid file instead of resetting registration state');
  }
};
const digestFiles = files => sha(JSON.stringify(Object.keys(files).sort().map(key => [key, files[key]])));
const exists = file => {
  try { fs.lstatSync(file); return true; } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
};

function safeParents(file) {
  let current = path.parse(path.resolve(file)).root;
  for (const part of path.resolve(file).slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (exists(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error(`Refusing symlink path: ${current}`);
    }
  }
}

function atomic(file, value) {
  safeParents(file);
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function inventory(directory, prefix = '', result = {}) {
  safeParents(directory);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isSymbolicLink()) throw new Error('Plugin contains a symlink');
    if (entry.isDirectory()) inventory(path.join(directory, entry.name), relative + '/', result);
    else if (entry.isFile()) result[relative] = sha(fs.readFileSync(path.join(directory, entry.name)));
    else throw new Error('Plugin contains a non-regular file');
  }
  return result;
}

function sameFiles(actual, expected) {
  return Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, hash]) => actual[key] === hash);
}

function payloadInfo(payload) {
  const files = read(path.join(payload, 'integrity.json'));
  if (!files || Array.isArray(files) || !Object.keys(files).length) throw new Error('Invalid payload index');
  if (!sameFiles(inventory(path.join(payload, 'plugin')), files)) throw new Error('Payload integrity check failed');
  const manifest = read(path.join(payload, 'plugin/.codex-plugin/plugin.json'));
  if (manifest.name !== NAME || manifest.skills !== './skills/') throw new Error('Unexpected plugin identity');
  const digest = digestFiles(files);
  return { files, digest, id: `${PACKAGE.version}-${digest.slice(0, 20)}` };
}

function defaultRoot(env = process.env) {
  return env.HYPERBDR_PLUGIN_HOME || (process.platform === 'win32'
    ? path.join(env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'hyperbdr-workflow')
    : path.join(os.homedir(), '.local', 'share', 'hyperbdr-workflow'));
}

function installGuidanceEntry(root, host) {
  const files = {
    'lib/installer.js': fs.readFileSync(__filename),
    'lib/host-context.js': fs.readFileSync(path.join(__dirname, 'host-context.js')),
    'package.json': fs.readFileSync(path.join(__dirname, '../package.json')),
  };
  const id = sha(JSON.stringify(Object.entries(files).map(([name, bytes]) => [name, sha(bytes)])));
  const runtime = path.join(root, 'guidance-runtimes', id);
  for (const [name, bytes] of Object.entries(files)) {
    const file = path.join(runtime, name);
    safeParents(file);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (exists(file)) {
      if (!fs.readFileSync(file).equals(bytes)) throw new Error('Retained guidance runtime differs');
    } else fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
  }
  const entry = path.join(root, 'guidance.js');
  const source = fs.readFileSync(path.join(__dirname, 'guidance-launcher.js'));
  safeParents(entry);
  if (exists(entry)) {
    if (!fs.readFileSync(entry).equals(source)) throw new Error('Stable guidance entry differs; no overwrite permitted');
  } else fs.writeFileSync(entry, source, { flag: 'wx', mode: 0o600 });
  atomic(path.join(root, 'guidance-runtime.json'), { id, host });
  return entry;
}

function hostDirectories(home, env) {
  return {
    codex: env.CODEX_HOME || path.join(home, '.codex'),
    claude: env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'),
    opencode: path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'opencode'),
    gemini: path.join(home, '.gemini'),
    copilot: path.join(home, '.copilot'),
    cursor: path.join(home, '.cursor'),
    qwen: path.join(home, '.qwen'),
    kimi: env.KIMI_CODE_HOME || path.join(home, '.kimi-code'),
    workbuddy: path.join(home, '.workbuddy'),
  };
}

function selectHost(requested, root, home = os.homedir(), env = process.env, ancestors) {
  if (requested !== 'auto') {
    if (!HOSTS.includes(requested)) throw new Error(`Supported hosts: auto, ${HOSTS.join(', ')}`);
    return requested;
  }
  return currentHost(env, ancestors);
}

function skillDirectory(host, selected, home = os.homedir(), env = process.env) {
  const base = SKILL_HOSTS.includes(host) && hostDirectories(home, env)[host];
  const directory = selected || (base ? path.join(base, 'skills') : null);
  if (!directory || !path.isAbsolute(directory) || /[\r\n]/.test(directory)) {
    throw new Error('This host requires an absolute --skills-dir from its documented skill loader');
  }
  safeParents(directory);
  return path.resolve(directory);
}

function skillEntry(root, release, name) {
  const canonical = path.join(pluginPath(root, release.id), 'skills', name, 'SKILL.md');
  const source = fs.readFileSync(canonical, 'utf8').replace(/\r\n/g, '\n');
  const end = source.indexOf('\n---', 4);
  if (!source.startsWith('---\n') || end < 0) throw new Error('Invalid skill frontmatter');
  return source.slice(0, end + 4) +
    `\n\nRead the complete canonical skill at ${JSON.stringify(canonical)} before proceeding.\n` +
    'Resolve all of its relative references from that canonical directory, not this entry directory.\n' +
    'Keep its authorization, credential, safety and confirmation requirements unchanged.\n';
}

function checkSkillEntries(root, state, required = false) {
  // Older retained releases predate optional skills; do not read missing entries.
  const supports = (release, name) => exists(path.join(
    pluginPath(root, release.id), 'skills', name, 'SKILL.md'));
  const entries = SKILLS.filter(name => state.releases.some(release =>
    (!required || release.id === state.active) && supports(release, name))).map(name => {
    const directory = path.join(state.skillsDirectory, name);
    safeParents(directory);
    const file = path.join(directory, 'SKILL.md');
    if (!exists(directory)) {
      if (required) throw new Error('Host skill entry is missing');
      return { name, directory, file };
    }
    const files = inventory(directory);
    const allowed = state.releases.filter(release =>
      (!required || release.id === state.active) && supports(release, name))
      .map(release => sha(skillEntry(root, release, name)));
    if (Object.keys(files).length !== 1 || !allowed.includes(files['SKILL.md'])) {
      throw new Error('Host skill entry is foreign or modified; refusing to overwrite or remove it');
    }
    return { name, directory, file };
  });
  return entries;
}

function registerSkills(root, state, release) {
  const entries = checkSkillEntries(root, state).map(entry => ({
    ...entry,
    content: exists(path.join(pluginPath(root, release.id), 'skills', entry.name, 'SKILL.md'))
      ? skillEntry(root, release, entry.name) : null,
  }));
  for (const { directory, file, content } of entries.filter(entry => entry.content !== null)) {
    fs.mkdirSync(path.dirname(directory), { recursive: true });
    if (!exists(directory)) {
      const temporary = path.join(state.skillsDirectory, `.hyperbdr-entry-${crypto.randomUUID()}`);
      try {
        fs.mkdirSync(temporary);
        fs.writeFileSync(path.join(temporary, 'SKILL.md'), content, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, directory);
      } finally {
        fs.rmSync(temporary, { recursive: true, force: true });
      }
      continue;
    }
    if (exists(file) && fs.readFileSync(file, 'utf8') === content) continue;
    const temporary = path.join(directory, `.entry-${crypto.randomUUID()}.tmp`);
    try {
      fs.writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, file);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
  for (const { directory, file } of entries.filter(entry => entry.content === null)) {
    if (exists(file)) {
      fs.unlinkSync(file);
      fs.rmdirSync(directory);
    }
  }
}

function hostCommand(platform = process.platform, env = process.env) {
  if (platform !== 'win32') return { executable: 'codex', prefix: [] };
  for (const directory of (env.Path || env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const native = path.join(directory, 'codex.exe');
    if (exists(native) && fs.statSync(native).isFile()) return { executable: native, prefix: [] };
    // npm's .cmd shim needs a shell. Execute its known JS entry with Node instead.
    const entry = path.join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (exists(entry) && fs.statSync(entry).isFile()) return { executable: process.execPath, prefix: [entry] };
  }
  throw new Error('Cannot find a native Codex executable or the npm Codex entry. Install Codex CLI or use --host directory');
}

function invoke(args, runner = spawnSync) {
  const command = runner === spawnSync ? hostCommand() : { executable: 'codex', prefix: [] };
  const result = runner(command.executable, [...command.prefix, ...args], {
    encoding: 'utf8', shell: false, timeout: 60000, maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    // Report only stable, non-sensitive process metadata; never echo OS error text or child output.
    const rawCode = result.error?.code;
    const spawnError = typeof rawCode === 'string' && /^[A-Z0-9_]{1,32}$/.test(rawCode)
      ? rawCode : (result.error ? 'UNKNOWN' : 'none');
    const exitCode = Number.isInteger(result.status) ? result.status : 'unavailable';
    const timedOut = rawCode === 'ETIMEDOUT' || result.error?.name === 'TimeoutError';
    const launcher = ['node-js', 'native-exe'].includes(result.launcherKind) ? result.launcherKind : 'unknown';
    const diagnostics = `launcher=${launcher}, spawnError=${spawnError}, exitCode=${exitCode}, timeout=${timedOut ? 'yes' : 'no'}`;
    throw new Error(`Codex command failed: codex ${args.slice(0, 3).join(' ')} (${diagnostics}). Check that a compatible Codex CLI is installed; no login or cloud action was attempted.`);
  }
  return result.stdout;
}

function installedRows(value) {
  // CLI releases may wrap the plugin list, but an arbitrary success object is not evidence.
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.installed)) return value.installed;
  if (Array.isArray(value?.plugins)) return value.plugins;
  if (Array.isArray(value?.data?.plugins)) return value.data.plugins;
  throw new Error('Unrecognized Codex plugin list; cannot confirm loading');
}

const hostName = '[A-Za-z0-9][A-Za-z0-9._-]*';
const absoluteHostPath = value => !/[\x00-\x1f\x7f]/.test(value) &&
  (path.posix.isAbsolute(value) ||
    (path.win32.isAbsolute(value) && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(value)));
const outputError = kind => new Error(
  `Unrecognized Codex ${kind} output; cannot confirm host state. ` +
  'Do not edit installation.json manually. Check codex --version and the corresponding list command. ' +
  'Directory-only extraction is available with --host directory --home <separate-absolute-path>; it does not register or enable the plugin.'
);

function outputLines(output, kind) {
  // Only cosmetic SGR escapes and CRLF are supported; never echo child output.
  const text = output.replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n/g, '\n');
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(text) || !text.trim()) throw outputError(kind);
  return text.split('\n').filter(line => line.trim());
}

function tablePlugins(lines) {
  const rows = [], markets = new Set(), identities = new Set();
  let market, marketplacePath, header = false;
  const finish = () => {
    if (market && (!marketplacePath || !header)) throw outputError('plugin list');
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = new RegExp('^Marketplace `(' + hostName + ')`$').exec(line);
    if (heading) {
      finish();
      if (markets.has(heading[1])) throw outputError('plugin list');
      market = heading[1];
      markets.add(market);
      marketplacePath = undefined;
      header = false;
      continue;
    }
    if (!market) throw outputError('plugin list');
    if (!marketplacePath) {
      if (!absoluteHostPath(line)) throw outputError('plugin list');
      marketplacePath = line;
      continue;
    }
    if (!header) {
      if (!/^PLUGIN {2,}STATUS {2,}VERSION {2,}PATH$/.test(line)) throw outputError('plugin list');
      header = true;
      continue;
    }
    const fields = line.split(/ {2,}/);
    const identity = new RegExp('^(' + hostName + ')@(' + hostName + ')$').exec(fields[0]);
    if (!identity || identity[2] !== market || identities.has(fields[0]) ||
        !['installed, enabled', 'installed, disabled', 'not installed'].includes(fields[1]) ||
        ![3, 4].includes(fields.length)) throw outputError('plugin list');
    const installed = fields[1] !== 'not installed';
    const source = fields.at(-1);
    if (!absoluteHostPath(source) && !(!installed && /^https:\/\/[^\s]+(?:, path `[^`]+`)?$/.test(source))) {
      throw outputError('plugin list');
    }
    if (fields.length === 4 && !/^[A-Za-z0-9][A-Za-z0-9.+_-]*$/.test(fields[2])) throw outputError('plugin list');
    identities.add(fields[0]);
    rows.push({ name: identity[1], marketplaceName: market, marketplacePath,
      installed, enabled: fields[1] === 'installed, enabled' });
  }
  finish();
  if (!market) throw outputError('plugin list');
  return rows;
}

function textPlugins(output) {
  const lines = outputLines(output, 'plugin list');
  if (lines.length === 1 && lines[0] === 'No marketplace plugins found.') return [];
  if (lines.some(line => /^PLUGIN {2,}STATUS {2,}VERSION {2,}PATH\s*$/.test(line))) return tablePlugins(lines);
  const rows = [];
  const markets = new Set();
  const identities = new Set();
  let market;
  let hasPath = false;
  let marketplacePath;
  for (const line of lines) {
    const heading = new RegExp('^Marketplace `(' + hostName + ')`$').exec(line);
    if (heading) {
      if ((market && !hasPath) || markets.has(heading[1])) throw outputError('plugin list');
      market = heading[1];
      markets.add(market);
      hasPath = false;
      continue;
    }
    if (line.startsWith('Path: ')) {
      if (!market || hasPath || !absoluteHostPath(line.slice(6))) throw outputError('plugin list');
      hasPath = true;
      marketplacePath = line.slice(6);
      continue;
    }
    const row = new RegExp('^  (' + hostName + ')@(' + hostName + ') \\((installed, enabled|installed, disabled|not installed)\\)$').exec(line);
    if (!market || !hasPath || !row || row[2] !== market || identities.has(`${row[1]}@${market}`)) {
      throw outputError('plugin list');
    }
    identities.add(`${row[1]}@${market}`);
    rows.push({ name: row[1], marketplaceName: market, marketplacePath,
      installed: row[3] !== 'not installed', enabled: row[3] === 'installed, enabled' });
  }
  if (!market || !hasPath) throw outputError('plugin list');
  return rows;
}

function textMarketplaces(output) {
  const lines = outputLines(output, 'marketplace list');
  if (lines.length === 1 && ['No configured plugin marketplaces.',
    'No plugin marketplaces in scope.'].includes(lines[0])) return [];
  if (/^MARKETPLACE {2,}ROOT\s*$/.test(lines[0])) {
    lines.shift();
    if (!lines.length) return [];
  }
  const seen = new Set();
  return lines.map(raw => {
    const line = raw.trimEnd();
    const row = new RegExp('^(' + hostName + ')(?: {2,}|\\t+)(.+)$').exec(line);
    if (!row || !absoluteHostPath(row[2]) || seen.has(row[1])) throw outputError('marketplace list');
    seen.add(row[1]);
    return { name: row[1], localRoot: row[2] };
  });
}

function hostJson(output, kind) {
  try { return JSON.parse(output); } catch { throw outputError(kind); }
}

function hostAdapter(runner) {
  const queries = [['plugin', 'list'], ['plugin', 'marketplace', 'list']];
  const writes = [
    ['plugin', 'marketplace', 'add'], ['plugin', 'add'],
    ['plugin', 'remove'], ['plugin', 'marketplace', 'remove'],
  ];
  const json = new Set();
  // Query capabilities are independent; mutations never need optional JSON flags.
  for (const command of [...queries, ...writes]) {
    const help = invoke([...command, '--help'], runner);
    if (!/\bUsage:/i.test(help)) throw new Error(`Cannot verify Codex command support: ${command.join(' ')}`);
    if (queries.includes(command) && /(?:^|\s)--json(?=\s|[=,]|$)/m.test(help)) {
      json.add(command.join(' '));
    }
  }
  const adapter = {
    plugins: () => json.has('plugin list')
      ? installedRows(hostJson(invoke(['plugin', 'list', '--json'], runner), 'plugin list JSON'))
      : textPlugins(invoke(['plugin', 'list'], runner)),
    marketplaces: () => {
      if (!json.has('plugin marketplace list')) {
        return textMarketplaces(invoke(['plugin', 'marketplace', 'list'], runner));
      }
      const response = hostJson(invoke(['plugin', 'marketplace', 'list', '--json'], runner), 'marketplace list JSON');
      if (!Array.isArray(response?.marketplaces)) throw new Error('Cannot verify configured Codex marketplaces');
      return response.marketplaces;
    },
    // Mutation results are never parsed, so do not require optional JSON flags.
    write: args => invoke(args, runner),
  };
  // Validate unfamiliar text before staging or writing any registration journal.
  if (!json.has('plugin list')) adapter.plugins();
  if (!json.has('plugin marketplace list')) adapter.marketplaces();
  return adapter;
}

function normalizeHostPath(value) {
  if (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(value)) {
    const unprefixed = value.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '');
    return path.win32.normalize(unprefixed).replace(/[\\]+$/, '').toLowerCase();
  }
  return path.posix.normalize(value).replace(/\/+$/, '');
}

function configuredMarketplace(marketplace, directory, adapter) {
  const matches = adapter.marketplaces().filter(item => item.name === marketplace);
  if (matches.length > 1 || (matches[0]?.localRoot !== undefined &&
      normalizeHostPath(matches[0].localRoot) !== normalizeHostPath(directory))) {
    throw new Error('Codex marketplace path does not match this release; registration was not overwritten');
  }
  return matches.length === 1;
}

function matchingHostRow(row, marketplace, directory) {
  const matches = (row.name === NAME || row.plugin?.name === NAME) &&
    row.marketplaceName === marketplace;
  if (matches && row.marketplacePath !== undefined &&
      normalizeHostPath(row.marketplacePath) !== normalizeHostPath(path.join(directory, '.agents/plugins/marketplace.json'))) {
    throw new Error('Codex plugin snapshot path does not match this release; cannot confirm host state');
  }
  return matches && (row.installed === true || row.status === 'installed');
}

function verifyHost(marketplace, directory, adapter) {
  if (!configuredMarketplace(marketplace, directory, adapter) ||
      !adapter.plugins().some(row => matchingHostRow(row, marketplace, directory) && row.enabled === true)) {
    throw new Error('Codex did not report the plugin installed');
  }
}

function checkState(state, root) {
  if (state?.schema !== 1 || !Array.isArray(state.releases) ||
      !HOSTS.includes(state.host)) throw new Error('Invalid installer state');
  if (SKILL_HOSTS.includes(state.host)) {
    if (typeof state.skillsDirectory !== 'string') throw new Error('Invalid host skill directory');
    skillDirectory(state.host, state.skillsDirectory);
  }
  if (new Set(state.releases.map(item => item.id)).size !== state.releases.length) {
    throw new Error('Duplicate release records');
  }
  for (const release of state.releases) {
    if (!/^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{20}$/.test(release.id) ||
        release.marketplace !== `hyperbdr-${sha(root).slice(0, 10)}-${release.id.replaceAll('.', '-')}` ||
        !/^[a-f0-9]{64}$/.test(release.digest) || !release.id.endsWith(release.digest.slice(0, 20)) ||
        !['staged', 'marketplace', 'installed', 'verified', 'plugin-removed', 'detached'].includes(release.phase)) {
      throw new Error('Invalid release record');
    }
  }
  if (state.guidanceEntryDigest !== undefined &&
      !/^[a-f0-9]{64}$/.test(state.guidanceEntryDigest)) {
    throw new Error('Invalid guidance entry digest');
  }
  if (state.active !== null && !state.releases.some(release => release.id === state.active)) {
    throw new Error('Active release is missing');
  }
  return state;
}

function releaseRoot(root, id) {
  const target = path.join(root, 'releases', id);
  safeParents(target);
  return target;
}

function pluginPath(root, id) {
  return path.join(releaseRoot(root, id), 'plugins', NAME);
}

function stage(root, info, payload) {
  const target = releaseRoot(root, info.id);
  if (exists(target)) {
    if (!sameFiles(inventory(pluginPath(root, info.id)), info.files)) {
      throw new Error('Installed release was modified; refusing to overwrite it');
    }
    return;
  }
  const temporary = path.join(root, 'releases', `.stage-${crypto.randomUUID()}`);
  fs.mkdirSync(path.join(temporary, 'plugins'), { recursive: true });
  try {
    fs.cpSync(path.join(payload, 'plugin'), path.join(temporary, 'plugins', NAME), { recursive: true });
    if (!sameFiles(inventory(path.join(temporary, 'plugins', NAME)), info.files)) {
      throw new Error('Staged payload integrity check failed');
    }
    fs.renameSync(temporary, target);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function addMarketplace(root, release) {
  const directory = releaseRoot(root, release.id);
  const file = path.join(directory, '.agents/plugins/marketplace.json');
  const value = {
    name: release.marketplace,
    interface: { displayName: 'HyperBDR Workflow' },
    plugins: [{
      name: NAME, source: { source: 'local', path: `./plugins/${NAME}` },
      policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
      category: 'Productivity',
    }],
  };
  if (exists(file)) {
    safeParents(file);
    if (JSON.stringify(read(file)) !== JSON.stringify(value)) throw new Error('Marketplace metadata was modified');
  } else {
    safeParents(path.dirname(file));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    atomic(file, value);
  }
  return directory;
}

function detach(root, release, adapter, save) {
  if (release.phase === 'detached') return;
  const configured = configuredMarketplace(release.marketplace, releaseRoot(root, release.id), adapter);
  if (release.phase !== 'plugin-removed') {
    if (adapter.plugins().some(row => matchingHostRow(row, release.marketplace, releaseRoot(root, release.id)))) {
      adapter.write(['plugin', 'remove', `${NAME}@${release.marketplace}`]);
    }
    release.phase = 'plugin-removed';
    save();
  }
  if (configured) {
    adapter.write(['plugin', 'marketplace', 'remove', release.marketplace]);
  }
  release.phase = 'detached';
  save();
}

function perform({ command = 'install', root = defaultRoot(), host = 'auto', skillsDir,
  userHome = os.homedir(), env = process.env, ancestors,
  payload = path.resolve(__dirname, '../payload'), yes = false, runner = spawnSync } = {}) {
  if (!path.isAbsolute(root)) throw new Error('Installation home must be an absolute path');
  root = path.resolve(root);
  host = selectHost(host, root, userHome, env, ancestors);
  const skillHost = SKILL_HOSTS.includes(host);
  if (skillsDir && !skillHost) throw new Error(`--skills-dir requires a skill host: ${SKILL_HOSTS.join(', ')}`);
  if (!['install', 'update', 'doctor', 'uninstall'].includes(command)) throw new Error('Unknown command');
  safeParents(root);
  const stateFile = path.join(root, 'installation.json');
  if (command === 'doctor' && !exists(stateFile)) return { installed: false, root };
  if (command === 'uninstall' && !yes) throw new Error('Uninstall requires explicit --yes confirmation; private configuration will be retained');
  if (command === 'uninstall' && !exists(stateFile)) return { installed: false, root };
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const lock = path.join(root, 'install.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx', 0o600); } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Another installer or an interrupted installation holds install.lock; do not remove it until the process is confirmed stopped');
    throw error;
  }
  try {
    safeParents(stateFile);
    let state = exists(stateFile) ? checkState(read(stateFile), root)
      : { schema: 1, host, active: null, releases: [] };
    const save = () => atomic(stateFile, state);
    if (state.host !== host) throw new Error(`This installation uses ${state.host}; select that host or a separate installation home`);
    if (skillHost) {
      const selected = skillDirectory(host, skillsDir || state.skillsDirectory, userHome, env);
      if (state.skillsDirectory && state.skillsDirectory !== selected) {
        throw new Error('Skill directory changed; use the recorded directory or a separate installation home');
      }
      state.skillsDirectory = selected;
    }
    const adapter = host === 'codex' ? hostAdapter(runner) : null;
    if (command === 'doctor') {
      if (!state.active) return { installed: false, pending: state.releases.length > 0, root };
      const release = state.releases.find(item => item.id === state.active);
      const plugin = pluginPath(root, release.id);
      const files = inventory(plugin);
      const digest = digestFiles(files);
      if (digest !== release.digest) throw new Error('Installed release integrity check failed');
      if (adapter) verifyHost(release.marketplace, releaseRoot(root, release.id), adapter);
      if (skillHost) checkSkillEntries(root, state, true);
      return { installed: true, verified: host === 'codex', integrityVerified: true,
        version: read(path.join(plugin, '.codex-plugin/plugin.json')).version,
        ...(skillHost ? { skillsRegistered: true, skillsDirectory: state.skillsDirectory } : {}),
        pending: state.releases.some(item => item.id !== state.active), host, plugin, root };
    }
    if (command === 'uninstall') {
      if (skillHost) {
        for (const { directory, file } of checkSkillEntries(root, state)) {
          if (exists(file)) {
            fs.unlinkSync(file);
            fs.rmdirSync(directory);
          }
        }
      }
      for (const release of [...state.releases]) {
        if (adapter) detach(root, release, adapter, save);
        // Retain immutable payloads: a running workflow may still reference them.
        state.releases = state.releases.filter(item => item.id !== release.id);
        if (state.active === release.id) state.active = null;
        save();
      }
      return { installed: false, retainedFiles: true, privateConfigurationRetained: true, root };
    }
    const info = payloadInfo(payload);
    if (host === 'codex' && state.active && state.active !== info.id && !yes) {
      throw new Error('Codex update may remove its old plugin cache. Finish active HyperBDR conversations, then retry with --yes. Existing CLI pins and private inputs will be retained');
    }
    stage(root, info, payload);
    let release = state.releases.find(item => item.id === info.id);
    if (!release) {
      release = {
        id: info.id, digest: info.digest, phase: 'staged',
        marketplace: `hyperbdr-${sha(root).slice(0, 10)}-${info.id.replaceAll('.', '-')}`,
      };
      state.releases.push(release);
    }
    const previous = state.active;
    // Journal before host writes so interrupted registration is discoverable.
    save();
    if (skillHost) registerSkills(root, state, release);
    if (host === 'codex') {
      if (previous === release.id) {
        verifyHost(release.marketplace, releaseRoot(root, release.id), adapter);
      } else {
        const marketplace = addMarketplace(root, release);
        // Reconcile actual host state after interruptions or manual registration.
        if (!configuredMarketplace(release.marketplace, marketplace, adapter)) {
          adapter.write(['plugin', 'marketplace', 'add', marketplace]);
        }
        release.phase = 'marketplace';
        save();
        if (!adapter.plugins().some(row => matchingHostRow(row, release.marketplace, marketplace))) {
          adapter.write(['plugin', 'add', `${NAME}@${release.marketplace}`]);
        }
        release.phase = 'installed';
        save();
        verifyHost(release.marketplace, marketplace, adapter);
        release.phase = 'verified';
        save();
      }
    }
    state.active = release.id;
    save();
    // Activate and verify the new release before detaching old host registrations.
    for (const old of [...state.releases].filter(item => item.id !== release.id)) {
      if (adapter) detach(root, old, adapter, save);
      state.releases = state.releases.filter(item => item.id !== old.id);
      save();
    }
    const guidanceEntry = installGuidanceEntry(root, host);
    state.guidanceEntryDigest = sha(fs.readFileSync(guidanceEntry));
    save();
    const executionPin = { release: release.id, digest: release.digest,
      plugin: pluginPath(root, release.id), guidanceDigest: state.guidanceEntryDigest };
    return { installed: true, host, verified: host === 'codex', unchanged: previous === release.id,
      ...(skillHost ? { skillsRegistered: true, skillsDirectory: state.skillsDirectory } : {}),
      plugin: pluginPath(root, release.id), root, version: PACKAGE.version, guidanceEntry, executionPin };
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

function inspectInstalled({ root = defaultRoot(), host = 'auto', env = process.env, ancestors } = {}) {
  if (!path.isAbsolute(root)) throw new Error('Installation home must be an absolute path');
  const base = path.resolve(root);
  if (host !== 'auto' && !HOSTS.includes(host)) throw new Error('Unknown host');
  const targets = host === 'auto' ? automaticTarget({ root: base, env, ancestors }) : new Map([[host, base]]);
  return [...targets].map(([selected, directory]) => {
    try {
      const file = path.join(directory, 'installation.json');
      safeParents(file);
      if (!exists(file)) return { host: selected, installed: false };
      const state = checkState(read(file), directory);
      if (state.host !== selected) throw new Error('Host differs from recorded installation');
      if (!state.active) return { host: selected, installed: false };
      const release = state.releases.find(item => item.id === state.active);
      const plugin = pluginPath(directory, release.id);
      if (digestFiles(inventory(plugin)) !== release.digest) throw new Error('Installed release integrity check failed');
      return { host: selected, installed: true,
        version: read(path.join(plugin, '.codex-plugin/plugin.json')).version };
    } catch {
      return { host: selected, installed: true, version: null, error: 'Cannot verify recorded installed version' };
    }
  });
}

const GUIDANCE_STAGES = Object.freeze({
  onboarding: ['conversation-protocol.md', 'beginner-onboarding.md'],
  source: ['conversation-protocol.md', 'source-host.md'],
  target: ['conversation-protocol.md', 'target-reuse.md'],
  configuration: ['conversation-protocol.md', 'goal-driven-planning.md'],
  license: ['conversation-protocol.md', 'cli-workflow.md'],
  operations: ['conversation-protocol.md', 'dr-lifecycle.md'],
});

function guidance({ stage, root = defaultRoot(), host = 'auto', env = process.env, ancestors,
  guidanceSession, acknowledge, executionRelease, executionDigest } = {}) {
  if (!Object.hasOwn(GUIDANCE_STAGES, stage)) throw new Error('Unknown guidance stage');
  if (guidanceSession !== undefined && !/^[A-Za-z0-9_-]{1,128}$/.test(guidanceSession)) {
    throw new Error('Invalid guidance session identifier');
  }
  if (acknowledge !== undefined && !guidanceSession) throw new Error('Acknowledgment requires guidance session');
  const selected = host === 'auto' ? automaticTarget({ root, env, ancestors }) : new Map([[host, root]]);
  const [client, directory] = [...selected][0];
  const installed = inspectInstalled({ root: directory, host: client, env, ancestors })[0];
  if (!installed?.installed || installed.error) throw new Error('No verified installed guidance available');
  const state = checkState(read(path.join(directory, 'installation.json')), directory);
  const plugin = pluginPath(directory, state.active);
  let executionPin;
  if (executionRelease !== undefined || executionDigest !== undefined) {
    if (!/^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{20}$/.test(executionRelease || '') ||
        !/^[a-f0-9]{64}$/.test(executionDigest || '') ||
        !executionRelease.endsWith(executionDigest.slice(0, 20))) {
      throw new Error('Invalid execution binding');
    }
    const retained = pluginPath(directory, executionRelease);
    if (digestFiles(inventory(retained)) !== executionDigest) {
      throw new Error('Retained execution binding integrity check failed');
    }
    executionPin = { release: executionRelease, digest: executionDigest, plugin: retained,
      guidanceDigest: sha(fs.readFileSync(path.join(directory, 'guidance.js'))) };
  } else if (/^[a-f0-9]{64}$/.test(state.guidanceEntryDigest || '')) {
    executionPin = { release: state.active, digest: state.releases.find(row => row.id === state.active).digest,
      plugin, guidanceDigest: state.guidanceEntryDigest };
  }
  const generation = sha(JSON.stringify([client, state.active, stage]));
  let adoption = 'untracked';
  if (guidanceSession) {
    const ledger = path.join(directory, 'guidance-sessions', sha(guidanceSession), stage + '.json');
    safeParents(ledger);
    const previous = exists(ledger) ? read(ledger) : null;
    adoption = previous?.generation === generation ? 'acknowledged' : 'read-required';
    if (acknowledge !== undefined) {
      if (acknowledge !== generation) throw new Error('Stale guidance acknowledgment; read current guidance first');
      fs.mkdirSync(path.dirname(ledger), { recursive: true, mode: 0o700 });
      atomic(ledger, { generation, stage, acknowledgedAt: new Date().toISOString() });
      adoption = 'acknowledged';
    }
  }
  const references = path.join(plugin, 'skills/hyperbdr-workflow/references');
  const documents = adoption === 'acknowledged' ? [] : GUIDANCE_STAGES[stage].map(name => {
    const file = path.join(references, name);
    safeParents(file);
    return { name, text: fs.readFileSync(file, 'utf8') };
  });
  return { stage, version: installed.version, host: client, generation, adoption, documents, executionPin,
    scope: 'guidance-only', runtimeReloaded: false,
    preserve: 'Keep original context, session, CLI pin, approvals and task receipts; do not replay writes.' };
}

function updateHandoff(result) {
  const rows = result.automatic ? result.results : [result];
  return rows.filter(row => row.installed && row.success !== false).map(row => {
    try {
      const fresh = guidance({ stage: 'onboarding', root: row.root, host: row.host });
      return { host: row.host, version: fresh.version, status: 'ready-for-adoption',
        guidanceEntry: path.join(row.root, 'guidance.js'),
        userActionRequired: false, runtimeReloaded: false,
        instruction: 'Read and adopt the attached guidance now in this conversation. Do not ask the user to switch, reread files or start a new chat. Continue the original goal, retaining session, context, CLI pin, valid approvals and original task receipts. Pending operations retain their original execution code. Read the matching stage through guidance before the next unstarted step. Do not claim host runtime reload.',
        documents: fresh.documents };
    } catch {
      return { host: row.host, status: 'verification-failed', runtimeReloaded: false,
        instruction: 'Do not claim guidance adoption. Preserve the original workflow and diagnose the local installation read-only.' };
    }
  });
}

function automaticTarget({ root = defaultRoot(), env = process.env, ancestors } = {}) {
  const host = currentHost(env, ancestors);
  const base = path.resolve(root);
  const legacyFile = path.join(base, 'installation.json');
  safeParents(legacyFile);
  if (exists(legacyFile) && checkState(read(legacyFile), base).host === host) {
    return new Map([[host, base]]);
  }
  const destination = path.join(base, 'hosts', host);
  safeParents(destination);
  return new Map([[host, destination]]);
}

function performAutomatic(options = {}) {
  const { command = 'install', root = defaultRoot(), userHome = os.homedir(),
    env = process.env, skillsDir, yes = false } = options;
  if (!path.isAbsolute(root)) throw new Error('Installation home must be an absolute path');
  if (!['install', 'update', 'doctor', 'uninstall'].includes(command)) throw new Error('Unknown command');
  if (skillsDir) throw new Error('Automatic installation uses each host discovery directory; --skills-dir requires an explicit host');
  if (command === 'uninstall' && !yes) throw new Error('Uninstall requires explicit --yes confirmation');
  const base = path.resolve(root);
  const targets = automaticTarget({ ...options, root: base, env });
  const results = [];
  for (const [host, destination] of targets) {
    try {
      results.push({ host, success: true, ...perform({
        ...options, command, root: destination, host, userHome, env,
      }) });
    } catch (error) {
      results.push({ host, root: destination, success: false, error: error.message });
    }
  }
  return { automatic: true, success: results.every(result => result.success),
    detectedHosts: [...targets.keys()], results, root: base };
}

function versionStatus(result, update) {
  const { compareLatest: compare, upgradeCommand } = require('../payload/plugin/scripts/npm-update.js');
  const clients = result.automatic ? result.results : [result];
  return { ...result, installerVersion: PACKAGE.version, update,
    versions: clients.map(item => ({ host: item.host || null,
      installed: item.installed === undefined ? null : Boolean(item.installed),
      installedVersion: item.version || null,
      upgradeCommand: item.installed && compare(item.version, update.latestVersion) === 'update-available'
        ? upgradeCommand(update.latestVersion) : null,
      status: item.success === false || item.error ? 'unknown'
        : item.installed ? compare(item.version, update.latestVersion) : 'not-installed' })) };
}

async function connectEnvironment(contexts, context) {
  const cli = process.env.HYPERBDR_WORKFLOW_CLI ||
    await require('../payload/plugin/scripts/cli-manager.js').createManager().ensure();
  const verified = contexts.activateContext(context.contextFile, cli);
  return { ...context, ...verified, active: true,
    verifiedAt: contexts.readJSON(path.join(verified.configHome, 'verified.json')).verifiedAt };
}

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true, options: {
      host: { type: 'string', default: 'auto' }, home: { type: 'string' },
      'skills-dir': { type: 'string' },
      stage: { type: 'string' },
      'guidance-session': { type: 'string' }, 'ack-generation': { type: 'string' },
      'execution-release': { type: 'string' }, 'execution-digest': { type: 'string' },
      url: { type: 'string' }, 'api-key': { type: 'string' },
      name: { type: 'string' }, product: { type: 'string' },
      connect: { type: 'boolean' }, 'save-only': { type: 'boolean' },
      insecure: { type: 'boolean' },
      force: { type: 'boolean', default: false },
      yes: { type: 'boolean', default: false }, json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(`hyperbdr-workflow [install|update|doctor|uninstall|check-update] [--url URL] [--api-key KEY] [--insecure] [--name NAME] [--product hyperbdr|hypermotion] [--connect|--save-only] [--host auto|${HOSTS.join('|')}] [--home ABSOLUTE_PATH] [--skills-dir ABSOLUTE_PATH] [--json] [--yes] [--force]
hyperbdr-workflow env add --url URL [--name NAME] [--product hyperbdr|hypermotion] [--connect|--save-only]
hyperbdr-workflow env list
hyperbdr-workflow env use --name NAME_OR_ID
hyperbdr-workflow guidance --stage onboarding|source|target|configuration|license|operations [--host CLIENT] [--home ABSOLUTE_PATH]
Node.js 22+ required. Automatic installation identifies only the current client; ambiguous detection requires --host. WorkBuddy defaults to ~/.workbuddy/skills; generic skills require --skills-dir.
Connection prompts reuse an installed plugin without upgrading it. Save-only is the default; --connect and env use verify read-only before activating. Failed checks retain the original connection. Existing tasks stay pinned. Environment commands do not install clients.
New connections default to insecure TLS. Direct ApiKey arguments may appear in shell history/process listings; prefer private HYPERBDR_API_KEY with --url. Credentials stay in private configuration outside plugin files.
Uninstall requires --yes. Changed Codex releases require --yes after active conversations finish. Private inputs and release files are retained. check-update --force refreshes npm latest; HYPERBDR_UPDATE_CHECK=0 disables checks. Plugin upgrades do not update pinned CLI versions.`);
    return;
  }
  if (positionals.length > (positionals[0] === 'env' ? 2 : 1)) throw new Error('Unexpected command arguments');
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22 or newer is required');
  const command = positionals[0] || 'install';
  if (!['install', 'update', 'doctor', 'uninstall', 'check-update', 'env', 'guidance'].includes(command)) throw new Error('Unknown command');
  if (command === 'guidance') {
    if (values.force || values.yes || values['skills-dir'] ||
        ['url', 'api-key', 'name', 'product', 'insecure', 'connect', 'save-only'].some(key => values[key] !== undefined)) {
      throw new Error('Guidance cannot change installation or connection settings');
    }
    console.log(JSON.stringify(guidance({ stage: values.stage,
      root: values.home || defaultRoot(), host: values.host,
      guidanceSession: values['guidance-session'], acknowledge: values['ack-generation'],
      executionRelease: values['execution-release'], executionDigest: values['execution-digest'] }), null, 2));
    return;
  }
  if (values.stage !== undefined) throw new Error('--stage requires guidance');
  if (['guidance-session', 'ack-generation', 'execution-release', 'execution-digest']
    .some(key => values[key] !== undefined)) {
    throw new Error('Guidance session options require guidance');
  }
  if (values.force && command !== 'check-update') throw new Error('--force requires check-update');
  if (values.connect && values['save-only']) throw new Error('Choose --connect or --save-only');
  const configure = ['url', 'api-key', 'insecure', 'product', 'save-only', 'connect']
    .some(key => values[key] !== undefined) || (command !== 'env' && values.name !== undefined);
  let connection;
  let contexts;
  let settings;
  if (configure || command === 'env') {
    if (!['install', 'update', 'env'].includes(command)) throw new Error('Connection options require install, update or env');
    const payload = path.resolve(__dirname, '../payload');
    payloadInfo(payload);
    contexts = require(path.join(payload, 'plugin/scripts/product-context.js'));
    settings = require(path.join(payload, 'plugin/scripts/connection-settings.js'));
    if (command === 'env' && !['list', 'add', 'use'].includes(positionals[1])) {
      throw new Error('Use env list, env add --url URL, or env use --name NAME_OR_ID');
    }
    if (command === 'env' && ['list', 'use'].includes(positionals[1])) {
      if (configure) throw new Error('env list/use cannot change connection settings');
      if (positionals[1] === 'list') {
        console.log(JSON.stringify({ environments: contexts.listContexts() }, null, 2));
      } else {
        const ctx = contexts.findContext(values.name);
        console.log(JSON.stringify(await connectEnvironment(contexts, ctx), null, 2));
      }
      return;
    }
    const previous = settings.readConnection();
    const active = contexts.selectedContext({ ...process.env,
      HYPERBDR_WORKFLOW_CONTEXT: '', HYPERBDR_WORKFLOW_SESSION: '' });
    const savedRows = contexts.listContexts().filter(row => row.latest &&
      (!values.name || row.name === values.name));
    const savedFallback = savedRows.length === 1 ? savedRows[0] : null;
    const url = settings.normalizeUrl(values.url ||
      (values.name ? savedFallback?.endpoint : null) ||
      active?.endpoint || previous?.host || savedFallback?.endpoint);
    const candidates = savedRows.filter(row =>
      row.endpoint === url && (!values.name || row.name === values.name));
    const products = new Set(candidates.map(row => row.product));
    let product = values.product?.toLowerCase();
    if (!product && values.name && products.size === 1) product = candidates[0].product;
    if (!product && active?.endpoint === url) product = active.product;
    if (!product && products.size > 1) throw new Error('Multiple products match; specify --product');
    product ||= candidates[0]?.product || 'hyperbdr';
    const rows = candidates.filter(row => row.product === product);
    let apiKey = values['api-key'] ??
      (values.url !== undefined ? process.env.HYPERBDR_API_KEY || undefined : undefined);
    let source;
    if (apiKey === undefined) {
      if (rows.length > 1) throw new Error('Multiple saved accounts match; specify --name or provide this account credential');
      source = rows[0];
      const preset = source ? settings.readConnection({
        ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: source.configHome }) : previous;
      if (preset?.host === url) apiKey = preset.apiKey;
    } else {
      source = rows.find(row => settings.readConnection({
        ...process.env, HYPERBDR_WORKFLOW_CONFIG_HOME: row.configHome }).apiKey === apiKey);
    }
    connection = { name: values.name, product, url, apiKey,
      insecure: values.insecure ?? source?.insecure ??
        (previous?.host === url ? previous.insecure : true) };
    contexts.prepareContext({ ...connection, name: connection.name || 'pending' });
    if (command === 'env') {
      const saved = contexts.saveContext(connection);
      if (values.connect) {
        console.log(JSON.stringify(await connectEnvironment(contexts, saved), null, 2));
      } else console.log(JSON.stringify(saved, null, 2));
      return;
    }
    // Connection prompts reuse the current client's recorded release, even when
    // this npx package contains a newer payload. Upgrades remain explicit.
    if (command === 'install') {
      const installed = inspectInstalled({ root: values.home || defaultRoot(), host: values.host });
      if (installed.some(row => row.error)) throw new Error('Recorded plugin integrity could not be verified; run doctor');
      if (installed.length === 1 && installed[0].installed) {
        const saved = contexts.saveContext(connection);
        let result = { ...installed[0], pluginReused: true, connection: {
          ...saved, apiKeyConfigured: true,
        } };
        if (values.connect) {
          result.connection = await connectEnvironment(contexts, result.connection);
        }
        console.log(JSON.stringify(result, null, 2));
        return;
      }
    }
  }
  let update;
  if (command !== 'uninstall') {
    const payload = path.resolve(__dirname, '../payload');
    payloadInfo(payload);
    update = await require(path.join(payload, 'plugin/scripts/npm-update.js')).checkUpdate({
      currentVersion: PACKAGE.version,
      force: values.force || ['install', 'update'].includes(command),
    });
    if (command === 'check-update') {
      const installed = inspectInstalled({ root: values.home || defaultRoot(), host: values.host });
      const summary = versionStatus({ automatic: true, results: installed }, update);
      console.log(JSON.stringify({ ...update, installerVersion: PACKAGE.version,
        versions: summary.versions }, null, 2));
      return;
    }
    if (command === 'update' && update.status === 'update-available') {
      throw new Error(`This installer is ${PACKAGE.version}, but npm latest is ${update.latestVersion}. No clients changed. Finish active conversations, then run: ${update.upgradeCommand}. Preserve any --host, --home and --skills-dir selections when rerunning`);
    }
    if (update.status === 'update-available') {
      console.error(`A newer plugin is available: ${update.latestVersion}. This installer contains ${PACKAGE.version}. After active conversations finish, run: ${update.upgradeCommand}`);
    } else if (update.status === 'unknown' && !update.disabled) {
      console.error('npm latest is unknown; continuing with the bundled plugin, not claiming it is up to date.');
    }
  }
  const execute = values.host === 'auto' ? performAutomatic : perform;
  let result = execute({ command, host: values.host,
    root: values.home || defaultRoot(), skillsDir: values['skills-dir'], yes: values.yes });
  if (update) result = versionStatus(result, update);
  if (command === 'update') result.guidanceHandoff = updateHandoff(result);
  if (connection && (result.installed || result.results?.some(item => item.success && item.installed))) {
    try {
      result.connection = { ...contexts.saveContext(connection), apiKeyConfigured: true };
      if (values.connect) {
        result.connection = await connectEnvironment(contexts, result.connection);
      }
    } catch {
      throw new Error('Plugin installed, but saving or verifying the environment failed. Previous active connection was retained; retry env add/use');
    }
    if (result.connection.insecure) {
      console.error('Warning: HyperBDR certificate validation is disabled. This permits interception of credentials and traffic. CLI downloads retain HTTPS validation.');
    }
  }
  if (result.automatic && !result.success) process.exitCode = 1;
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(JSON.stringify(result, null, 2));
    if (command === 'update') {
      console.log('Update handoff is included above for the current assistant to adopt automatically. Existing configuration and task receipts are retained. Host runtime loading is not verified.');
    } else if (result.automatic) {
      console.log('Each client result is independent. Skill registration does not prove runtime loading. Start a new client conversation and verify the bundled HyperBDR skills; no cloud operations were started.');
    }
    if (result.installed && command !== 'update') {
      console.log('Capabilities: environment login, source Agents, target clouds, licenses, recovery configuration, synchronization, drills and authorized cleanup.');
      console.log(result.skillsRegistered
        ? 'Host skill entries registered. Start a new host conversation and verify all bundled HyperBDR skills are discoverable. Registration does not prove runtime loading or start cloud operations.'
        : result.host === 'codex'
        ? 'Start a new conversation and enter: Start the HyperBDR onboarding guide. Installation does not start conversations or resource operations automatically.'
        : 'Directory installation is complete but not enabled in the host. Load the plugin path above using a supported full-plugin loader.');
    }
  }
}

module.exports = { perform, main, payloadInfo, defaultRoot, inventory, installedRows, hostCommand,
  textPlugins, textMarketplaces, normalizeHostPath, selectHost, skillDirectory, performAutomatic,
  versionStatus, inspectInstalled, automaticTarget, guidance, updateHandoff };
