'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { perform, payloadInfo, hostCommand, textPlugins, textMarketplaces,
  normalizeHostPath } = require('../lib/installer');

function fixture(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hyperbdr-npx-test-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, 'install with spaces');
  const payload = path.join(base, 'payload');
  const source = path.resolve(__dirname, '../payload');
  fs.cpSync(source, payload, { recursive: true });
  return { base, root, payload };
}

function changed(payload) {
  const file = path.join(payload, 'plugin/README.md');
  fs.appendFileSync(file, '\nFixture release.\n');
  const indexFile = path.join(payload, 'integrity.json');
  const index = JSON.parse(fs.readFileSync(indexFile));
  index['README.md'] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(indexFile, JSON.stringify(index));
}

function host({ jsonQueries = true, pluginJson = jsonQueries, marketplaceJson = jsonQueries } = {}) {
  const calls = [];
  const installed = new Set();
  const marketplaces = new Set();
  const roots = new Map();
  let fail = '';
  const runner = (command, args, options) => {
    assert.equal(options.shell, false);
    calls.push(args);
    if (args.at(-1) === '--help') {
      const json = args[1] === 'list' ? pluginJson : args[2] === 'list' && marketplaceJson;
      return { status: 0, stdout: 'Usage: codex command [OPTIONS]\n' + (json ? '  --json\n' : '') };
    }
    const action = args.slice(0, 3).join(' ');
    if (!args.includes('list')) {
      assert.equal(args.includes('--json'), false, 'Mutations must work on CLIs without JSON flags');
    }
    if (fail && action.startsWith(fail)) return { status: 1, stdout: '' };
    if (action === 'plugin marketplace add') {
      const value = JSON.parse(fs.readFileSync(path.join(args[3], '.agents/plugins/marketplace.json')));
      marketplaces.add(value.name);
      roots.set(value.name, args[3]);
    } else if (action === 'plugin marketplace remove') marketplaces.delete(args[3]);
    else if (action === 'plugin marketplace list') {
      assert.equal(args.includes('--json'), marketplaceJson);
      return { status: 0, stdout: marketplaceJson
        ? JSON.stringify({ marketplaces: [...marketplaces].map(name => ({ name })) })
        : ([...marketplaces].map(name => `${name}  ${roots.get(name)}`).join('\r\n') ||
          'No configured plugin marketplaces.') + '\r\n' };
    }
    else if (args[1] === 'add') installed.add(args[2].split('@')[1]);
    else if (args[1] === 'remove') installed.delete(args[2].split('@')[1]);
    else if (args[1] === 'list') {
      assert.equal(args.includes('--json'), pluginJson);
      const selected = args.includes('--marketplace') ? [args[3]].filter(name => installed.has(name)) : [...installed];
      return { status: 0, stdout: pluginJson
        ? JSON.stringify({ installed: selected.map(marketplace =>
          ({ name: 'hyperbdr-workflow-plugin', marketplaceName: marketplace, installed: true, enabled: true })) })
        : (selected.map(marketplace => `Marketplace \`${marketplace}\`\r\nPath: ${path.join(roots.get(marketplace), '.agents/plugins/marketplace.json')}\r\n  hyperbdr-workflow-plugin@${marketplace} (installed, enabled)`).join('\r\n') ||
          'No marketplace plugins found.') + '\r\n' };
    }
    return { status: 0, stdout: '{}' };
  };
  return { runner, calls, installed, marketplaces, roots, fail: value => { fail = value; } };
}

test('complete directory install persists both skills and shared files; repeat is idempotent', t => {
  const options = { ...fixture(t), host: 'directory' };
  const first = perform(options);
  const stat = fs.statSync(path.join(first.plugin, 'README.md'));
  assert.equal(first.verified, false);
  for (const relative of ['skills/hyperbdr-login/SKILL.md', 'skills/hyperbdr-workflow/SKILL.md',
    'scripts/cli-manager.js', 'templates/huawei-object.env.example',
    'templates/openstack-object.env.example',
    'scripts/validate-openstack-object-input.js',
    'scripts/validate-openstack-object-boot-config.js',
    'skills/hyperbdr-workflow/references/openstack-object-boot-config.md',
    'templates/huawei-object-account.env.example',
    'scripts/validate-huawei-object-account-input.js',
    'skills/hyperbdr-workflow/references/huawei-object-account-template.md',
    'templates/aliyun-object-account.env.example',
    'scripts/validate-aliyun-object-account-input.js',
    'skills/hyperbdr-workflow/references/aliyun-object-account-template.md',
    'scripts/wait-cloud-account.js',
    'skills/hyperbdr-workflow/references/long-running-tasks.md',
    'skills/hyperbdr-workflow/references/openstack-object-storage-template.md',
    '.codex-plugin/plugin.json']) {
    assert.ok(fs.statSync(path.join(first.plugin, relative)).isFile());
  }
  const second = perform(options);
  assert.equal(second.plugin, first.plugin);
  assert.equal(second.unchanged, true);
  assert.equal(fs.statSync(path.join(second.plugin, 'README.md')).mtimeMs, stat.mtimeMs);
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
});

test('Codex registers a private marketplace and requires installed/enabled evidence', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  assert.equal(first.verified, true);
  assert.equal(mock.installed.size, 1);
  const mutations = () => mock.calls.filter(args => args.at(-1) !== '--help' &&
    !args.includes('list')).length;
  const writes = mutations();
  perform({ ...options, runner: mock.runner });
  assert.equal(mutations(), writes);
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).verified, true);
});

test('Codex launch failures report sanitized process diagnostics', t => {
  const options = fixture(t);
  const error = Object.assign(new Error('sensitive local path and token must not be emitted'), { code: 'ENOENT' });
  assert.throws(() => perform({
    ...options,
    runner: () => ({ error, status: null, signal: null, stdout: '', stderr: '' }),
  }), failure => {
    assert.match(failure.message, /spawnError=ENOENT/);
    assert.match(failure.message, /exitCode=unavailable/);
    assert.match(failure.message, /timeout=no/);
    assert.doesNotMatch(failure.message, /sensitive local path|token/);
    return true;
  });
});

test('unknown, disabled and uninstalled host responses never claim loading', t => {
  const options = fixture(t);
  for (const response of [{ ok: true }, { installed: [] },
    { installed: [{ name: 'hyperbdr-workflow-plugin', installed: true, enabled: false }] },
    { plugins: [{ name: 'hyperbdr-workflow-plugin', installed: false, enabled: true }] }]) {
    const base = host();
    const runner = (command, args, settings) => args[1] === 'list' && args.at(-1) !== '--help'
      ? { status: 0, stdout: JSON.stringify(response) }
      : base.runner(command, args, settings);
    assert.throws(() => perform({ ...options, runner }), /cannot confirm|did not report/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json'))).active, null);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  }
});

test('update verifies new content before detaching prior host; old files remain usable', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  changed(options.payload);
  assert.throws(() => perform({ ...options, command: 'update', runner: mock.runner }), /Finish active/);
  const second = perform({ ...options, command: 'update', runner: mock.runner, yes: true });
  assert.notEqual(second.plugin, first.plugin);
  assert.ok(fs.statSync(path.join(first.plugin, 'README.md')).isFile());
  assert.equal(mock.installed.size, 1);
  assert.equal(mock.marketplaces.size, 1);
  const remove = mock.calls.findIndex(args => args[1] === 'remove' && args.at(-1) !== '--help');
  assert.ok(mock.calls.slice(0, remove).filter(args => args[1] === 'list').length >= 2);
});

test('failed update keeps prior active release; retry completes interrupted registration', t => {
  const options = fixture(t);
  const mock = host();
  const first = perform({ ...options, runner: mock.runner });
  changed(options.payload);
  mock.fail('plugin add');
  assert.throws(() => perform({ ...options, command: 'update', runner: mock.runner, yes: true }), /Codex command failed/);
  const state = JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json')));
  assert.equal(state.active, path.basename(path.dirname(path.dirname(first.plugin))));
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).pending, true);
  mock.fail('');
  assert.equal(perform({ ...options, command: 'update', runner: mock.runner, yes: true }).installed, true);
  assert.equal(mock.installed.size, 1);
});

test('uninstall requires confirmation, detaches only owned host entries and preserves payload/config', t => {
  const options = fixture(t);
  const mock = host();
  const config = path.join(options.base, 'private-input.env');
  fs.writeFileSync(config, 'DO_NOT_TOUCH=');
  const first = perform({ ...options, runner: mock.runner });
  assert.throws(() => perform({ ...options, command: 'uninstall', runner: mock.runner }), /--yes/);
  mock.installed.add('unrelated');
  const removed = perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true });
  assert.equal(removed.installed, false);
  assert.deepEqual([...mock.installed], ['unrelated']);
  assert.ok(fs.existsSync(first.plugin));
  assert.equal(fs.readFileSync(config, 'utf8'), 'DO_NOT_TOUCH=');
  assert.equal(perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }).installed, false);
});

test('uninstall resumes after marketplace detach failure', t => {
  const options = fixture(t);
  const mock = host();
  perform({ ...options, runner: mock.runner });
  mock.fail('plugin marketplace remove');
  assert.throws(() => perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }), /failed/);
  assert.equal(mock.installed.size, 0);
  mock.fail('');
  assert.equal(perform({ ...options, command: 'uninstall', runner: mock.runner, yes: true }).installed, false);
});

for (const [pluginJson, marketplaceJson] of [[true, true], [false, false], [false, true], [true, false]]) {
  test(`independent query modes pluginJSON=${pluginJson} marketplaceJSON=${marketplaceJson} preserve lifecycle and idempotency`, t => {
    const options = fixture(t);
    const mock = host({ pluginJson, marketplaceJson });
    const runner = mock.runner;
    const first = perform({ ...options, runner });
    assert.equal(first.verified, true);
    const mutations = () => mock.calls.filter(args => args.at(-1) !== '--help' && !args.includes('list')).length;
    const writes = mutations();
    assert.equal(perform({ ...options, runner }).unchanged, true);
    assert.equal(mutations(), writes);
    assert.equal(perform({ ...options, runner, command: 'doctor' }).verified, true);
    changed(options.payload);
    assert.throws(() => perform({ ...options, runner, command: 'update' }), /Finish active/);
    assert.equal(perform({ ...options, runner, command: 'update', yes: true }).verified, true);
    assert.equal(mock.installed.size, 1);
    assert.equal(mock.marketplaces.size, 1);
    assert.equal(perform({ ...options, runner, command: 'uninstall', yes: true }).installed, false);
    assert.equal(mock.installed.size, 0);
    assert.equal(mock.marketplaces.size, 0);
  });
}

test('BOM state and JSON-less queries verify without rewriting doctor input', t => {
  const options = fixture(t);
  const mock = host({ jsonQueries: false });
  perform({ ...options, runner: mock.runner });
  const file = path.join(options.root, 'installation.json');
  const content = '\uFEFF' + fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, content, 'utf8');
  assert.equal(perform({ ...options, command: 'doctor', runner: mock.runner }).verified, true);
  assert.equal(fs.readFileSync(file, 'utf8'), content);
  assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
});

test('Windows 0.132.0 supplied text distinguishes built-in snapshots from configured markets', () => {
  const root = 'C:\\Users\\Fixture User\\AppData\\Local\\hyperbdr-workflow\\releases\\0.1.0-56c5c6a15fcfa52e6660';
  const marketplace = 'hyperbdr-c005b3dcd7-0-1-0-56c5c6a15fcfa52e6660';
  const output = [
    'Marketplace `openai-primary-runtime`',
    'Path: C:\\Users\\Fixture User\\.cache\\codex-runtimes\\codex-primary-runtime\\plugins\\openai-primary-runtime\\.agents\\plugins\\marketplace.json',
    '  documents@openai-primary-runtime (installed, enabled)',
    '  pdf@openai-primary-runtime (installed, enabled)',
    'Marketplace `openai-curated`',
    'Path: C:\\Users\\Fixture User\\.codex\\.tmp\\plugins\\.agents\\plugins\\marketplace.json',
    '  linear@openai-curated (not installed)',
    '  github@openai-curated (not installed)',
    `Marketplace \`${marketplace}\``,
    `Path: ${root}\\.agents\\plugins\\marketplace.json`,
    `  hyperbdr-workflow-plugin@${marketplace} (installed, enabled)`,
  ].join('\r\n') + '\r\n';
  const plugins = textPlugins(output);
  assert.equal(plugins.length, 5);
  assert.equal(plugins[2].installed, false);
  assert.equal(plugins[2].enabled, false);
  assert.equal(plugins.at(-1).enabled, true);
  assert.equal(plugins.at(-1).marketplaceName, marketplace);
  const markets = textMarketplaces(`${marketplace}  \\\\?\\${root}\r\nopenai-primary-runtime  \\\\?\\C:\\Users\\Fixture User\\.cache\\runtime\r\n`);
  assert.equal(markets.length, 2);
  assert.equal(markets.some(item => item.name === 'openai-curated'), false);
  assert.equal(normalizeHostPath(markets[0].localRoot), normalizeHostPath(root));
  assert.equal(normalizeHostPath('\\\\?\\UNC\\server\\Share\\Folder\\'),
    normalizeHostPath('\\\\server\\share\\folder'));
  assert.notEqual(normalizeHostPath('/Case/Sensitive'), normalizeHostPath('/case/sensitive'));
  assert.deepEqual(textPlugins('\x1b[32m' + output + '\x1b[0m'), plugins);
});

test('text parsers reject ambiguous, incomplete, duplicate and unknown output without echoing it', () => {
  const header = 'Marketplace `example`\nPath: C:\\Users\\Fixture\\.agents\\plugins\\marketplace.json\n';
  const row = '  hyperbdr-workflow-plugin@example (installed, enabled)';
  for (const output of [
    '', 'private-fixture-output', '{}', row, 'Marketplace `example`', header + '  unexpected',
    header + row + '\n' + row, header + row + '\n' + header,
    header + row.replace('@example', '@foreign'),
    header + row.replace('installed, enabled', 'installed'),
    header + row.replace('installed, enabled', 'not installed, enabled'),
    header.replace('C:\\Users\\Fixture', 'relative') + row,
    header.replace('C:\\Users\\Fixture', '\\relative') + row,
    header + 'Path: C:\\another\n' + row,
    header + row + '\x1b[2J', 'No marketplace plugins found.\n' + header,
  ]) {
    assert.throws(() => textPlugins(output), error =>
      /Unrecognized Codex plugin list/.test(error.message) && !error.message.includes('private-fixture'));
  }
  for (const output of ['', '{}', 'example relative', 'example  relative',
    'example  C:\\one\nexample  C:\\two', 'No plugin marketplaces in scope.\nexample  C:\\one']) {
    assert.throws(() => textMarketplaces(output), /Unrecognized Codex marketplace list/);
  }
  assert.deepEqual(textPlugins('No marketplace plugins found.\r\n'), []);
  assert.deepEqual(textMarketplaces('No plugin marketplaces in scope.\r\n'), []);
  assert.deepEqual(textMarketplaces('No configured plugin marketplaces.\r\n'), []);
  assert.deepEqual(textMarketplaces('example\t/tmp/market with spaces\n'),
    [{ name: 'example', localRoot: '/tmp/market with spaces' }]);
  assert.equal(textPlugins(header + row.replace('enabled', 'disabled'))[0].enabled, false);
});

for (const kind of ['plugin', 'marketplace']) {
  test(`unknown ${kind} text fails preflight before journaling or registration`, t => {
    const options = fixture(t);
    const mock = host({ jsonQueries: false });
    const runner = (command, args, settings) => {
      const query = kind === 'plugin' ? args[1] === 'list' : args[2] === 'list';
      return query && args.at(-1) !== '--help'
        ? { status: 0, stdout: 'private-fixture-output' }
        : mock.runner(command, args, settings);
    };
    assert.throws(() => perform({ ...options, runner }), error =>
      /cannot confirm host state/.test(error.message) && !error.message.includes('private-fixture'));
    assert.equal(mock.calls.some(args => args.at(-1) !== '--help' && !args.includes('list')), false);
    assert.equal(fs.existsSync(path.join(options.root, 'installation.json')), false);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  });
}

test('text mode refuses disabled state, mismatched roots and foreign snapshot paths without writes', t => {
  const options = fixture(t);
  const mock = host({ jsonQueries: false });
  perform({ ...options, runner: mock.runner });
  const stateFile = path.join(options.root, 'installation.json');
  const original = fs.readFileSync(stateFile, 'utf8');
  const marketplace = [...mock.marketplaces][0];
  const writes = () => mock.calls.filter(args => args.at(-1) !== '--help' && !args.includes('list')).length;
  const count = writes();
  const disabled = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    return args[1] === 'list' && args.at(-1) !== '--help'
      ? { ...result, stdout: result.stdout.replace('(installed, enabled)', '(installed, disabled)') }
      : result;
  };
  for (const command of ['install', 'doctor']) {
    assert.throws(() => perform({ ...options, command, runner: disabled }), /did not report/);
  }
  const actualRoot = mock.roots.get(marketplace);
  mock.roots.set(marketplace, path.join(options.base, 'foreign'));
  for (const command of ['install', 'doctor', 'uninstall']) {
    assert.throws(() => perform({ ...options, command, runner: mock.runner, yes: true }), /marketplace path does not match/);
  }
  assert.equal(fs.readFileSync(stateFile, 'utf8'), original);
  mock.roots.set(marketplace, actualRoot);
  const wrongSnapshot = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    return args[1] === 'list' && args.at(-1) !== '--help'
      ? { ...result, stdout: result.stdout.replace(`Path: ${actualRoot}`, `Path: ${options.base}`) }
      : result;
  };
  assert.throws(() => perform({ ...options, command: 'doctor', runner: wrongSnapshot }), /snapshot path does not match/);
  assert.equal(writes(), count);
});

test('text mode reconciles interrupted host add without repeating mutation', t => {
  const options = fixture(t);
  const mock = host({ jsonQueries: false });
  let interrupt = true;
  const runner = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    if (interrupt && args[1] === 'add' && args.at(-1) !== '--help') {
      interrupt = false;
      return { status: 1, stdout: '' };
    }
    return result;
  };
  assert.throws(() => perform({ ...options, runner }), /Codex command failed/);
  const writes = () => mock.calls.filter(args => args.at(-1) !== '--help' && !args.includes('list')).length;
  const count = writes();
  assert.equal(perform({ ...options, runner }).verified, true);
  assert.equal(writes(), count);
});

for (const status of [0, 1]) {
  test(`advertised JSON failure status=${status} is never retried using text`, t => {
    const options = fixture(t);
    const mock = host();
    const calls = [];
    const runner = (command, args, settings) => {
      calls.push(args);
      if (args[1] === 'list' && args.at(-1) !== '--help') {
        return { status, stdout: 'private-fixture-output' };
      }
      return mock.runner(command, args, settings);
    };
    assert.throws(() => perform({ ...options, runner }), error =>
      /Unrecognized Codex|Codex command failed/.test(error.message) &&
      !error.message.includes('private-fixture'));
    assert.ok(calls.filter(args => args.includes('list') && args.at(-1) !== '--help')
      .every(args => args.at(-1) === '--json'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json'))).active, null);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  });
}

test('failed help is not retried as a mutation and does not expose child output', t => {
  const options = fixture(t);
  const calls = [];
  const runner = (_command, args) => {
    calls.push(args);
    return { status: 1, stdout: 'sensitive-output', stderr: 'sensitive-error' };
  };
  assert.throws(() => perform({ ...options, runner }), error =>
    /Codex command failed/.test(error.message) && !/sensitive/.test(error.message));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].at(-1), '--help');
});

test('a completed but interrupted host add is reconciled without repeating writes', t => {
  const options = fixture(t);
  const mock = host();
  let interrupt = true;
  const runner = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    if (interrupt && args[1] === 'add' && args.at(-1) !== '--help') {
      interrupt = false;
      return { status: 1, stdout: '' };
    }
    return result;
  };
  assert.throws(() => perform({ ...options, runner }), /Codex command failed/);
  const file = path.join(options.root, 'installation.json');
  assert.equal(JSON.parse(fs.readFileSync(file)).active, null);
  const writes = mock.calls.filter(args => !args.includes('list') && args.at(-1) !== '--help').length;
  assert.equal(perform({ ...options, runner }).verified, true);
  assert.equal(mock.calls.filter(args => !args.includes('list') && args.at(-1) !== '--help').length, writes);
});

test('a disabled manually registered plugin is not enabled or accepted silently', t => {
  const options = fixture(t);
  const mock = host();
  mock.fail('plugin add');
  assert.throws(() => perform({ ...options, runner: mock.runner }), /failed/);
  mock.fail('');
  const state = JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json')));
  const marketplace = state.releases[0].marketplace;
  const runner = (command, args, settings) => {
    if (args[1] === 'list' && args.at(-1) !== '--help') {
      return { status: 0, stdout: JSON.stringify({ installed: [{
        name: 'hyperbdr-workflow-plugin', marketplaceName: marketplace, installed: true, enabled: false,
      }] }) };
    }
    return mock.runner(command, args, settings);
  };
  const writes = mock.calls.filter(args => args[1] === 'add' && args.at(-1) !== '--help').length;
  assert.throws(() => perform({ ...options, runner }), /did not report/);
  assert.equal(mock.calls.filter(args => args[1] === 'add' && args.at(-1) !== '--help').length, writes);
  assert.equal(JSON.parse(fs.readFileSync(path.join(options.root, 'installation.json'))).active, null);
});

test('a missing or foreign marketplace and unknown enabled state cannot prove installation', t => {
  const options = fixture(t);
  for (const row of [
    { name: 'hyperbdr-workflow-plugin', installed: true, enabled: true },
    { name: 'hyperbdr-workflow-plugin', marketplaceName: 'foreign', installed: true, enabled: true },
  ]) {
    const mock = host();
    const runner = (command, args, settings) => args[1] === 'list' && args.at(-1) !== '--help'
      ? { status: 0, stdout: JSON.stringify({ installed: [row] }) }
      : mock.runner(command, args, settings);
    assert.throws(() => perform({ ...options, runner }), /did not report/);
  }
  const mock = host();
  const runner = (command, args, settings) => {
    const result = mock.runner(command, args, settings);
    if (args[1] === 'list' && args.at(-1) !== '--help') {
      const response = JSON.parse(result.stdout);
      response.installed.forEach(row => { delete row.enabled; });
      return { ...result, stdout: JSON.stringify(response) };
    }
    return result;
  };
  assert.throws(() => perform({ ...options, runner }), /did not report/);
});

test('corrupt package or installed content fails closed without overwriting', t => {
  const options = { ...fixture(t), host: 'directory' };
  const first = perform(options);
  const installedFile = path.join(first.plugin, 'README.md');
  fs.appendFileSync(installedFile, 'local change');
  assert.throws(() => perform(options), /modified/);
  assert.throws(() => perform({ ...options, command: 'doctor' }), /integrity/);
  fs.appendFileSync(path.join(options.payload, 'plugin/README.md'), 'unindexed change');
  assert.throws(() => payloadInfo(options.payload), /integrity/);
});

test('busy locks and corrupt state are retained rather than silently repaired', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const lock = path.join(options.root, 'install.lock');
  fs.writeFileSync(lock, 'owned by another installer');
  assert.throws(() => perform(options), /holds install.lock/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'owned by another installer');
  fs.unlinkSync(lock);
  const state = path.join(options.root, 'installation.json');
  fs.writeFileSync(state, '{"schema":9}');
  assert.throws(() => perform(options), /Invalid installer state/);
  assert.equal(fs.readFileSync(state, 'utf8'), '{"schema":9}');
});

test('UTF-8 BOM state is read without rewriting doctor input; saves omit the BOM', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const file = path.join(options.root, 'installation.json');
  const original = fs.readFileSync(file, 'utf8');
  const bomState = '\uFEFF' + original;
  fs.writeFileSync(file, bomState, 'utf8');
  assert.equal(perform({ ...options, command: 'doctor' }).integrityVerified, true);
  assert.equal(fs.readFileSync(file, 'utf8'), bomState);
  assert.equal(perform(options).unchanged, true);
  assert.equal(fs.readFileSync(file, 'utf8').startsWith('\uFEFF'), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), JSON.parse(original));
});

test('BOM cannot bypass corrupt-state or schema checks, expose contents or reset state', t => {
  const options = { ...fixture(t), host: 'directory' };
  perform(options);
  const file = path.join(options.root, 'installation.json');
  for (const content of [
    '\uFEFF{"schema":9}',
    '\uFEFF{"private-fixture":',
    '\uFEFF\uFEFF{}',
    '\uFFFE{}',
  ]) {
    fs.writeFileSync(file, content, 'utf8');
    assert.throws(() => perform(options), error => {
      assert.match(error.message, /Invalid installer (?:JSON file|state)/);
      assert.doesNotMatch(error.message, /private-fixture/);
      return true;
    });
    assert.equal(fs.readFileSync(file, 'utf8'), content);
    assert.equal(fs.existsSync(path.join(options.root, 'install.lock')), false);
  }
});

test('reject relative roots, host changes and state path traversal', t => {
  const options = { ...fixture(t), host: 'directory' };
  assert.throws(() => perform({ ...options, root: './local' }), /absolute/);
  perform(options);
  assert.throws(() => perform({ ...options, host: 'codex' }), /separate installation/);
  const file = path.join(options.root, 'installation.json');
  const state = JSON.parse(fs.readFileSync(file));
  state.releases[0].id = '../../outside';
  fs.writeFileSync(file, JSON.stringify(state));
  assert.throws(() => perform(options), /Invalid release/);
});

test('symlinks are rejected without altering the target', { skip: process.platform === 'win32' }, t => {
  const options = { ...fixture(t), host: 'directory' };
  const outside = path.join(options.base, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, options.root);
  assert.throws(() => perform(options), /symlink/);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('Windows launch resolves the native exe or known npm JS entry without cmd.exe', t => {
  const { base } = fixture(t);
  const entry = path.join(base, 'node_modules/@openai/codex/bin/codex.js');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, '// test fixture');
  const js = hostCommand('win32', { PATH: base });
  assert.equal(js.executable, process.execPath);
  assert.deepEqual(js.prefix, [entry]);
  fs.writeFileSync(path.join(base, 'codex.exe'), '');
  assert.equal(hostCommand('win32', { PATH: base }).executable, path.join(base, 'codex.exe'));
  assert.throws(() => hostCommand('win32', { PATH: path.join(base, 'missing') }), /Cannot find/);
});

for (const legacy of [false, true]) {
  test(`real Codex install, repeat, update and uninstall in isolated home; legacyCLI=${legacy}`,
  { skip: legacy ? !process.env.HYPERBDR_TEST_CODEX_LEGACY : process.env.HYPERBDR_TEST_CODEX !== '1' }, t => {
    const options = fixture(t);
    const home = path.join(options.base, 'user');
    const codexHome = path.join(options.base, 'codex');
    fs.mkdirSync(home);
    fs.mkdirSync(codexHome);
    const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: codexHome };
    // Use production's Windows-safe native-exe / known npm-JS-entry resolver.
    const command = legacy
      ? { executable: process.env.HYPERBDR_TEST_CODEX_LEGACY, prefix: [] }
      : hostCommand(process.platform, env);
    const runner = (_executable, args, settings) => {
      const result = spawnSync(command.executable, [...command.prefix, ...args], { ...settings, env });
      result.launcherKind = command.executable.toLowerCase() === process.execPath.toLowerCase()
        ? 'node-js' : 'native-exe';
      return result;
    };
    const first = perform({ ...options, runner });
    assert.equal(first.verified, true);
    assert.equal(perform({ ...options, runner }).unchanged, true);
    changed(options.payload);
    const second = perform({ ...options, command: 'update', runner, yes: true });
    assert.notEqual(second.plugin, first.plugin);
    assert.equal(perform({ ...options, command: 'doctor', runner }).verified, true);
    assert.equal(perform({ ...options, command: 'uninstall', runner, yes: true }).installed, false);
    assert.equal(perform({ ...options, command: 'uninstall', runner, yes: true }).installed, false);
    assert.ok(fs.existsSync(first.plugin));
  });
}
