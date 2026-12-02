'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { parseArgs } = require('node:util');

const NAME = 'hyperbdr-workflow-plugin';
const PACKAGE = require('../package.json');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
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
    throw new Error(`Codex command failed: codex ${args.slice(0, 3).join(' ')}. Check that a compatible Codex CLI is installed; no login or cloud action was attempted.`);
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

function verifyHost(marketplace, runner) {
  const rows = installedRows(JSON.parse(invoke(['plugin', 'list', '--marketplace', marketplace, '--json'], runner)));
  if (!rows.some(row => (row.name === NAME || row.plugin?.name === NAME) &&
      (!row.marketplaceName || row.marketplaceName === marketplace) &&
      row.enabled !== false && (row.installed === true || row.status === 'installed'))) {
    throw new Error('Codex did not report the plugin installed');
  }
}

function checkState(state, root) {
  if (state?.schema !== 1 || !Array.isArray(state.releases) ||
      !['codex', 'directory'].includes(state.host)) throw new Error('Invalid installer state');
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

function detach(release, runner, save) {
  if (release.phase === 'detached') return;
  if (release.phase !== 'plugin-removed') {
    const rows = installedRows(JSON.parse(invoke(['plugin', 'list', '--json'], runner)));
    if (rows.some(row => row.name === NAME && row.marketplaceName === release.marketplace && row.installed === true)) {
      invoke(['plugin', 'remove', `${NAME}@${release.marketplace}`, '--json'], runner);
    }
    release.phase = 'plugin-removed';
    save();
  }
  const response = JSON.parse(invoke(['plugin', 'marketplace', 'list', '--json'], runner));
  if (!Array.isArray(response.marketplaces)) throw new Error('Cannot verify configured Codex marketplaces');
  if (response.marketplaces.some(item => item.name === release.marketplace)) {
    invoke(['plugin', 'marketplace', 'remove', release.marketplace, '--json'], runner);
  }
  release.phase = 'detached';
  save();
}

function perform({ command = 'install', root = defaultRoot(), host = 'codex',
  payload = path.resolve(__dirname, '../payload'), yes = false, runner = spawnSync } = {}) {
  if (!path.isAbsolute(root)) throw new Error('Installation home must be an absolute path');
  root = path.resolve(root);
  if (!['codex', 'directory'].includes(host)) throw new Error('Supported hosts: codex, directory');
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
    if (command === 'doctor') {
      if (!state.active) return { installed: false, pending: state.releases.length > 0, root };
      const release = state.releases.find(item => item.id === state.active);
      const plugin = pluginPath(root, release.id);
      const files = inventory(plugin);
      const digest = digestFiles(files);
      if (digest !== release.digest) throw new Error('Installed release integrity check failed');
      if (host === 'codex') verifyHost(release.marketplace, runner);
      return { installed: true, verified: host === 'codex', integrityVerified: true,
        pending: state.releases.some(item => item.id !== state.active), host, plugin, root };
    }
    if (command === 'uninstall') {
      for (const release of [...state.releases]) {
        if (host === 'codex') detach(release, runner, save);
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
    if (host === 'codex') {
      if (previous === release.id) {
        verifyHost(release.marketplace, runner);
      } else {
        const marketplace = addMarketplace(root, release);
        invoke(['plugin', 'marketplace', 'add', marketplace, '--json'], runner);
        release.phase = 'marketplace';
        save();
        invoke(['plugin', 'add', `${NAME}@${release.marketplace}`, '--json'], runner);
        release.phase = 'installed';
        save();
        verifyHost(release.marketplace, runner);
        release.phase = 'verified';
        save();
      }
    }
    state.active = release.id;
    save();
    // Activate and verify the new release before detaching old host registrations.
    for (const old of [...state.releases].filter(item => item.id !== release.id)) {
      if (host === 'codex') detach(old, runner, save);
      state.releases = state.releases.filter(item => item.id !== old.id);
      save();
    }
    return { installed: true, host, verified: host === 'codex', unchanged: previous === release.id,
      plugin: pluginPath(root, release.id), root, version: PACKAGE.version };
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(lock);
  }
}

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true, options: {
      host: { type: 'string', default: 'codex' }, home: { type: 'string' },
      yes: { type: 'boolean', default: false }, json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log('hyperbdr-workflow [install|update|doctor|uninstall] [--host codex|directory] [--home ABSOLUTE_PATH] [--json] [--yes]\nNode.js 22+ required. Uninstall needs --yes. A changed Codex release needs --yes after active conversations finish. Private inputs and release files are retained.');
    return;
  }
  if (positionals.length > 1) throw new Error('Expected one command');
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22 or newer is required');
  const result = perform({ command: positionals[0] || 'install', host: values.host,
    root: values.home || defaultRoot(), yes: values.yes });
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(JSON.stringify(result, null, 2));
    if (result.installed) {
      console.log('功能：环境登录、源端 Agent、目标云、License、容灾配置、同步、演练及授权清理。');
      console.log(result.host === 'codex'
        ? '请新建对话，输入：进入 HyperBDR 新手引导。安装不会自动启动对话或执行资源操作。'
        : '目录安装完成，尚未在宿主启用。请用宿主支持的完整插件加载器加载上述 plugin 路径。');
    }
  }
}

module.exports = { perform, main, payloadInfo, defaultRoot, inventory, installedRows, hostCommand };
