#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { configHome } = require('./init-private-input');
const { restrictWindows } = require('./windows-permissions');

const PRODUCTS = { hyperbdr: 'dr', hypermotion: 'migration' };
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function need(condition) {
  if (!condition) throw new Error('Invalid or conflicting product context');
}
function safePath(file) {
  need(path.isAbsolute(file));
  let current = path.parse(file).root;
  for (const part of file.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try { need(!fs.lstatSync(current).isSymbolicLink()); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}
function readJSON(file) {
  safePath(file);
  const stat = fs.lstatSync(file);
  need(stat.isFile() && stat.nlink === 1 && stat.size <= 1024 * 1024);
  if (process.platform === 'win32') restrictWindows(file);
  else need((stat.mode & 0o077) === 0);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function writeJSON(file, value, exclusive = false) {
  safePath(file);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  restrictWindows(path.dirname(file), { directory: true });
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      restrictWindows(temp);
      fs.writeFileSync(fd, JSON.stringify(value) + '\n');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    if (exclusive) {
      fs.linkSync(temp, file);
      fs.unlinkSync(temp);
    } else fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, { force: true }); }
}
function rootHome(env = process.env) {
  const root = env.HYPERBDR_WORKFLOW_CONTEXT_ROOT || configHome(env);
  need(path.isAbsolute(root));
  safePath(root);
  const plugin = path.resolve(__dirname, '..');
  const relative = path.relative(plugin, root);
  need(relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative));
  return root;
}
function snapshot(file, verified = true) {
  const row = readJSON(file);
  need(row.schema === 1 && UUID.test(row.id) && Object.hasOwn(PRODUCTS, row.product) &&
    PRODUCTS[row.product] === row.scene && typeof row.insecure === 'boolean' &&
    typeof row.name === 'string' && /^[^\x00-\x1f\x7f]{1,80}$/u.test(row.name));
  const { normalizeUrl } = require('./connection-settings');
  need(normalizeUrl(row.endpoint) === row.endpoint &&
    path.basename(file) === 'context.json' && path.basename(path.dirname(file)) === row.id);
  const result = { id: row.id, product: row.product, scene: row.scene,
    endpoint: row.endpoint, insecure: row.insecure,
    configHome: path.dirname(file), contextFile: file };
  if (verified) {
    const receipt = readJSON(path.join(result.configHome, 'verified.json'));
    need(receipt.schema === 1 && receipt.digest === digest(result) &&
      Number.isFinite(Date.parse(receipt.verifiedAt)));
  }
  return result;
}
function digest(value) {
  const canonical = item => Array.isArray(item) ? item.map(canonical)
    : item && typeof item === 'object'
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, canonical(item[key])])) : item;
  return crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
function selectedContext(env = process.env) {
  let pin = env.HYPERBDR_WORKFLOW_CONTEXT;
  if (env.HYPERBDR_WORKFLOW_SESSION) {
    const state = readJSON(env.HYPERBDR_WORKFLOW_SESSION);
    need(state.schema === 1);
    if (!state.executionContext) {
      // Legacy receipts must not be silently rebound to the current default.
      need(!pin);
      return null;
    }
    need(!pin || pin === state.executionContext.contextFile);
    pin = state.executionContext.contextFile;
    const result = snapshot(pin);
    need(digest(result) === digest(state.executionContext));
    return result;
  }
  if (pin) return snapshot(pin);
  const pointer = path.join(rootHome(env), 'active-context.json');
  let active;
  try { active = readJSON(pointer); } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  need(active.schema === 1 && UUID.test(active.id));
  return snapshot(path.join(rootHome(env), 'contexts', active.id, 'context.json'));
}
function prepareContext(input, env = process.env) {
  need(input && Object.keys(input).every(key =>
    ['name', 'product', 'url', 'insecure', 'apiKey', 'username', 'password', 'credentialsFrom'].includes(key)));
  input = { ...input };
  const product = typeof input.product === 'string' ? input.product.toLowerCase() : '';
  need(Object.hasOwn(PRODUCTS, product) && typeof input.name === 'string' &&
    /^[^\x00-\x1f\x7f]{1,80}$/u.test(input.name));
  const { normalizeUrl, readConnection } = require('./connection-settings');
  const endpoint = normalizeUrl(input.url);
  if (input.credentialsFrom) {
    need(!input.apiKey && !input.username && !input.password && typeof input.credentialsFrom === 'string');
    const original = input.credentialsFrom === 'installer' ? null : snapshot(input.credentialsFrom);
    const source = readConnection(original
      ? { ...env, HYPERBDR_WORKFLOW_CONFIG_HOME: original.configHome } : env);
    need(source && source.host === endpoint);
    if (source.apiKey) input.apiKey = source.apiKey;
    else {
      need(original);
      const auth = readJSON(path.join(original.configHome, 'credentials.json'));
      input.username = auth.username;
      input.password = auth.password;
    }
    if (input.insecure === undefined) input.insecure = source.insecure;
  }
  const passwordAuth = typeof input.username === 'string' && input.username.trim() &&
    typeof input.password === 'string' && input.password.length > 0;
  need(input.apiKey ? !input.username && !input.password : passwordAuth);
  need(input.insecure === undefined || typeof input.insecure === 'boolean');
  need(!input.apiKey || (typeof input.apiKey === 'string' && /^sl_agent_[0-9a-f]{64}$/.test(input.apiKey)));
  return { ...input, product, url: endpoint, insecure: input.insecure ?? true };
}
function createContext(input, env = process.env, supersedes = null) {
  input = prepareContext(input, env);
  const { product, url: endpoint } = input;
  const passwordAuth = Boolean(input.username);
  const { writeConnection } = require('./connection-settings');
  const id = crypto.randomUUID();
  const home = path.join(rootHome(env), 'contexts', id);
  safePath(home);
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  restrictWindows(home, { directory: true });
  try {
    writeConnection({ url: endpoint, apiKey: input.apiKey, insecure: input.insecure ?? true,
      env: { ...env, HYPERBDR_WORKFLOW_CONFIG_HOME: home } });
    if (passwordAuth) writeJSON(path.join(home, 'credentials.json'),
      { username: input.username, password: input.password }, true);
    writeJSON(path.join(home, 'context.json'), { schema: 1, id, name: input.name,
      product, scene: PRODUCTS[product], endpoint, insecure: input.insecure,
      createdAt: new Date().toISOString(), ...(supersedes ? { supersedes } : {}) }, true);
    return { ...snapshot(path.join(home, 'context.json'), false), connectionVerified: false };
  } catch (error) {
    fs.rmSync(home, { recursive: true, force: true });
    throw error;
  }
}
function saveContext(input, env = process.env) {
  const named = input?.name !== undefined && input.name !== '';
  const prepared = prepareContext({ ...input, name: named ? input.name : 'pending' }, env);
  const root = rootHome(env);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const lock = path.join(root, 'save-context.lock');
  safePath(lock);
  const fd = fs.openSync(lock, 'wx', 0o600);
  try {
    const rows = listContexts(env);
    const sameScope = row => row.product === prepared.product &&
      row.endpoint === prepared.url && (!named || row.name === prepared.name);
    const matches = rows.filter(row => (!named || row.latest) && sameScope(row) && row.insecure === prepared.insecure &&
      digest(authInput(row.contextFile)) === digest({
        apiKey: prepared.apiKey || '', username: prepared.username || '', password: prepared.password || '',
      }));
    if (matches.length) {
      const match = matches.find(row => row.latest) || matches[0];
      return { ...match, reused: true };
    }
    let name = prepared.name;
    if (!named) {
      const base = `${prepared.product}@${new URL(prepared.url).host}`.slice(0, 72);
      name = base;
      let suffix = 2;
      while (rows.some(row => row.name === name)) name = `${base}-${suffix++}`;
    }
    const previous = rows.filter(row => row.name === name && row.product === prepared.product && row.latest);
    need(previous.length <= 1);
    const created = createContext({ ...prepared, name, credentialsFrom: undefined }, env, previous[0]?.id);
    return { ...created, name, reused: false };
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}
function authInput(file) {
  const home = path.dirname(file);
  const preset = require('./connection-settings').readConnection({
    HYPERBDR_WORKFLOW_CONFIG_HOME: home });
  need(preset);
  if (preset.apiKey) return { apiKey: preset.apiKey, username: '', password: '' };
  const auth = readJSON(path.join(home, 'credentials.json'));
  return { apiKey: '', username: auth.username, password: auth.password };
}
function findContext(selector, env = process.env, product) {
  need(typeof selector === 'string' && selector.length > 0);
  if (path.isAbsolute(selector)) {
    const ctx = snapshot(selector, false);
    need(path.dirname(ctx.configHome) === path.join(rootHome(env), 'contexts'));
    need(!product || ctx.product === product);
    return ctx;
  }
  const rows = listContexts(env).filter(row => (!product || row.product === product) &&
    (row.id === selector || (row.name === selector && row.latest)));
  need(rows.length === 1);
  return rows[0];
}
function contextEnvironment(args, env = process.env, candidate = null) {
  const ctx = candidate || selectedContext(env);
  if (!ctx) return { ...env };
  const row = readJSON(ctx.contextFile);
  const route = require('./command-policy').commandPolicy(args).route;
  const cloudCredentials = ['cloud-account', 'cloud-resource', 'production-site', 'oss'].includes(route.split(' ')[0]);
  for (let index = 0; index < args.length; index++) {
    const [flag, inline] = args[index].split(/=(.*)/s);
    if (['--host', '--scene'].includes(flag)) {
      const value = inline === undefined ? args[index + 1] : inline;
      need(value === (flag === '--host' ? ctx.endpoint : ctx.scene));
    }
    need(!(cloudCredentials ? [] : ['--username', '--password']).includes(flag));
    need(!['--api-key', '--clear-api-key', '--insecure',
      '--debug', '--show-secret'].includes(flag));
  }
  const positionals = [];
  for (let index = 0; index < args.length; index++) {
    if (['--host', '--scene', '--lang', '--output', '-o', '--timezone'].includes(args[index])) {
      index++;
    } else if (!args[index].startsWith('-')) positionals.push(args[index]);
  }
  need(!(positionals[0] === 'config' && positionals[1] === 'set' && !args.includes('--help')));
  if (ctx.product === 'hypermotion') {
    need(!(positionals[0] === 'host' && ['boot', 'clean'].includes(positionals[1]) && !args.includes('--help')));
  }
  const credentials = {};
  const preset = require('./connection-settings').readConnection({
    ...env, HYPERBDR_WORKFLOW_CONFIG_HOME: ctx.configHome });
  need(preset && preset.host === ctx.endpoint && preset.insecure === row.insecure);
  if (preset.apiKey) credentials.HYPERBDR_API_KEY = preset.apiKey;
  else {
    const auth = readJSON(path.join(ctx.configHome, 'credentials.json'));
    need(typeof auth.username === 'string' && typeof auth.password === 'string' &&
      auth.username && auth.password);
    credentials.HYPERBDR_USERNAME = auth.username;
    credentials.HYPERBDR_PASSWORD = auth.password;
  }
  return { ...env, HYPERBDR_HOST: ctx.endpoint, HYPERBDR_SCENE: ctx.scene,
    HYPERBDR_API_KEY: '', HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '',
    HYPERBDR_DEBUG: 'false', HYPERBDR_INSECURE: String(row.insecure), ...credentials,
    HYPERBDR_WORKFLOW_CONTEXT_ROOT: rootHome(env),
    HYPERBDR_WORKFLOW_CONTEXT: ctx.contextFile, HYPERBDR_WORKFLOW_CONFIG_HOME: ctx.configHome,
    XDG_CONFIG_HOME: ctx.configHome, XDG_CACHE_HOME: path.join(ctx.configHome, 'cache'),
    ...(process.platform === 'darwin' ? { HOME: path.join(ctx.configHome, 'cli-home') } : {}),
    ...(process.platform === 'win32' ? { APPDATA: ctx.configHome,
      LOCALAPPDATA: path.join(ctx.configHome, 'cache') } : {}) };
}
function activateContext(file, cli, env = process.env, run = spawnSync) {
  need(path.isAbsolute(cli));
  const ctx = snapshot(file, false);
  need(path.dirname(ctx.configHome) === path.join(rootHome(env), 'contexts'));
  const childEnv = contextEnvironment([], env, ctx);
  const invoke = (args, secrets = true) => {
    const effective = secrets ? childEnv : { ...childEnv,
      HYPERBDR_API_KEY: '', HYPERBDR_USERNAME: '', HYPERBDR_PASSWORD: '' };
    const result = run(cli, args, { env: effective, encoding: 'utf8', timeout: 30000,
      maxBuffer: 1024 * 1024, shell: false, windowsHide: true });
    need(!result.error && result.status === 0);
    return result.stdout;
  };
  const help = invoke(['config', 'set', '--help'], false);
  need(/--scene(?:[\s=]|$)/.test(help));
  if (childEnv.HYPERBDR_API_KEY) need(/--api-key(?:[\s=]|$)/.test(help));
  const config = JSON.parse(invoke(['config', 'get', '-o', 'json']));
  need(config.host === ctx.endpoint && config.scene === ctx.scene &&
    config.insecure === (childEnv.HYPERBDR_INSECURE === 'true') && !config.debug);
  // Keep raw credential-check and inventory responses out of summaries.
  const checked = JSON.parse(invoke(['config', 'check', '--output', 'json']));
  need(checked.status === 'ok');
  const inventory = JSON.parse(invoke(['host', 'list', '--page', '1', '--page-size', '1', '-o', 'json']));
  need(inventory !== null && typeof inventory === 'object');
  const emptyError = inventory.error !== null && typeof inventory.error === 'object' &&
    !Array.isArray(inventory.error) && Object.keys(inventory.error).length === 0;
  need((!inventory.error || emptyError) &&
    inventory.success !== false &&
    (inventory.status === undefined || ['ok', 'success'].includes(inventory.status)) &&
    (inventory.code === undefined || ['00000000', '0', '200'].includes(String(inventory.code))));
  need(Array.isArray(inventory) || ['ok', 'success'].includes(inventory.status) ||
    inventory.code !== undefined || Array.isArray(inventory.hosts) || Array.isArray(inventory.data?.hosts));
  const root = rootHome(env);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const lock = path.join(root, 'active-context.lock');
  safePath(lock);
  const fd = fs.openSync(lock, 'wx', 0o600);
  try {
    writeJSON(path.join(ctx.configHome, 'verified.json'),
      { schema: 1, digest: digest(ctx), verifiedAt: new Date().toISOString() });
    // Only this atomic pointer changes after every read-only verification passed.
    writeJSON(path.join(root, 'active-context.json'), { schema: 1, id: ctx.id });
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
  return { ...ctx, connectionVerified: true };
}
function listContexts(env = process.env) {
  const home = rootHome(env);
  const root = path.join(home, 'contexts');
  safePath(root);
  if (!fs.existsSync(root)) return [];
  let activeId;
  try { activeId = readJSON(path.join(home, 'active-context.json')).id; } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const rows = fs.readdirSync(root).filter(id => UUID.test(id)).map(id => {
    const file = path.join(root, id, 'context.json');
    const ctx = snapshot(file, false);
    let verified = false;
    try { snapshot(file); verified = true; } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const metadata = readJSON(file);
    return { ...ctx, name: metadata.name, connectionVerified: verified,
      active: id === activeId,
      verifiedAt: verified ? readJSON(path.join(ctx.configHome, 'verified.json')).verifiedAt : null,
      supersedes: metadata.supersedes || null };
  });
  const superseded = new Set(rows.map(row => row.supersedes).filter(Boolean));
  return rows.map(row => ({ ...row, latest: !superseded.has(row.id) }));
}
async function main() {
  try {
    const [command, file, ...extra] = process.argv.slice(2);
    need(extra.length === 0);
    let result;
    if (command === 'init') {
      const target = file || path.join(rootHome(), 'context-input.json');
      if (fs.existsSync(target)) readJSON(target);
      else writeJSON(target, { name: '', product: '', url: '', insecure: true,
        apiKey: '', username: '', password: '', credentialsFrom: '' }, true);
      result = { file: target };
    } else if (command === 'create') result = createContext(readJSON(file));
    else if (command === 'save') result = saveContext(readJSON(file));
    else if (command === 'resolve' && !file) result = selectedContext();
    else if (command === 'list' && !file) result = listContexts();
    else if (command === 'switch') {
      const cli = process.env.HYPERBDR_WORKFLOW_CLI ||
        await require('./cli-manager').createManager().ensure();
      result = activateContext(findContext(file).contextFile, cli);
    } else throw new Error('Unknown context operation');
    console.log(JSON.stringify(result));
  } catch {
    console.error('Product context operation refused; check private inputs, scene support and read-only authentication. Previous active context was not replaced on verification failure.');
    process.exitCode = 1;
  }
}
if (require.main === module) main();
module.exports = { createContext, selectedContext, activateContext, contextEnvironment,
  snapshot, listContexts, readJSON, writeJSON, digest, prepareContext, saveContext, findContext };
