'use strict';

const { SECRET_FLAG, flagValues, readInput, commandPolicy } = require('./command-policy');
const PRIVATE_KEY = /password|secret|token|(?:access|api|private).?key|^access[_-]?id$|auth.?key|auth.?cert|cookie|ddty|activation.?code|^(?:ak|sk)$/i;
const PUBLIC_INPUT_FIELD = /^(?:cloud_type|storage_type|type|synch_node_ids?|region_id|region_name|account_name|custom_name|auth_region_id|auth_project_id|use_internal_ip_for_control|control_access_ip|upload_uefi_image|auto_upload_images|(?:boot_loader_(?:image|flavor)|(?:linux|windows)(?:_uefi)?_boot_image|zone|flavor|network|subnet|image|system_disk_type)_(?:id|name))$/;
const ACCOUNT_ALIAS = /^(?:username|display[_-]?username)$/i;
const ACCOUNT_AUTH_TYPE = /^cloud[_-]?auth[_-]?type$/i;
const ACCESS_KEY_FIELD = /^(?:access[_-]?(?:key(?:[_-]?(?:id|secret))?|id|secret)|ak|sk)$/i;
const CREDENTIAL_CONTAINER = /^(?:metadata|cloud[_-]?info|credentials|auth)$/i;
const JSON_STRING = /"(?:\\.|[^"\\])*"/g;

class OutputObject {
  constructor(entries) { this.entries = entries; }
}
function parseOutputJSON(text) {
  const keys = [];
  // Give each property a unique temporary name so JSON.parse retains duplicate
  // credential/alias fields for discovery, including overwritten occurrences.
  const renamed = text.replace(JSON_STRING, (token, offset) => {
    if (!/^\s*:/.test(text.slice(offset + token.length))) return token;
    keys.push(JSON.parse(token));
    return JSON.stringify(String(keys.length - 1));
  });
  return JSON.parse(renamed, (key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? new OutputObject(Object.entries(item).map(([index, child]) => [keys[index], child]))
      : item);
}
function accessKeyAccount(item, depth = 0) {
  if (depth > 64) return false;
  if (typeof item === 'string') {
    try { return accessKeyAccount(parseOutputJSON(item), depth + 1); } catch { return false; }
  }
  return item instanceof OutputObject && item.entries.some(([key, child]) =>
    ACCESS_KEY_FIELD.test(key) && typeof child === 'string' && child.length > 0 ||
    ACCOUNT_AUTH_TYPE.test(key) && typeof child === 'string' && child.trim().toLowerCase() === 'aksk' ||
    CREDENTIAL_CONTAINER.test(key) && accessKeyAccount(child, depth + 1));
}
function outputSecrets(text) {
  const values = new Set();
  const add = value => { if (typeof value === 'string' && value.length) values.add(value); };
  const discover = (item, account = false, privateField = false, depth = 0) => {
    if (depth > 64) { if (typeof item === 'string') add(item); return; }
    if (typeof item === 'string') {
      if (privateField) add(item);
      inspect(item, account, depth + 1);
    } else if (Array.isArray(item)) {
      item.forEach(child => discover(child, account, privateField, depth + 1));
    } else if (item instanceof OutputObject) {
      const explicitAuth = item.entries.some(([key]) => ACCOUNT_AUTH_TYPE.test(key));
      const scoped = accessKeyAccount(item) || account && !explicitAuth;
      for (const [key, child] of item.entries) {
        discover(child, scoped, privateField || PRIVATE_KEY.test(key) ||
          ACCESS_KEY_FIELD.test(key) || scoped && ACCOUNT_ALIAS.test(key), depth + 1);
      }
    }
  };
  const inspect = (input, account = false, depth = 0) => {
    if (depth > 64) { add(input); return; }
    try { discover(parseOutputJSON(input), account, false, depth + 1); return; } catch {}
    const pairs = /("(?:\\.|[^"\\])*"|[A-Za-z_][\w-]*)\s*[:=]\s*("(?:\\.|[^"\\])*"|'[^']*'|[^\s,;}\]]+)/g;
    const decode = token => {
      if (token.startsWith('"')) { try { return JSON.parse(token); } catch {} }
      return token.startsWith("'") ? token.slice(1, -1) : token;
    };
    for (const line of input.split(/\r?\n/)) {
      const fields = [...line.matchAll(pairs)].map(match => [decode(match[1]), decode(match[2])]);
      const scoped = !/[{[]/.test(line) && fields.some(([key, child]) =>
        ACCESS_KEY_FIELD.test(key) && child.length > 0 ||
        ACCOUNT_AUTH_TYPE.test(key) && child.trim().toLowerCase() === 'aksk');
      for (const [key, child] of fields) {
        if (PRIVATE_KEY.test(key) || ACCESS_KEY_FIELD.test(key) ||
            (account || scoped) && ACCOUNT_ALIAS.test(key)) add(child);
      }
    }
    const stack = [];
    for (const match of input.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]]/g)) {
      const token = match[0];
      if (token.startsWith('"')) {
        if (!stack.length) {
          try { inspect(JSON.parse(token), account, depth + 1); } catch {}
        }
      } else if (token === '{' || token === '[') {
        stack.push({ token, start: match.index });
      } else {
        const start = stack.pop();
        if (!start || (start.token === '{' ? token !== '}' : token !== ']')) {
          stack.length = 0;
          continue;
        }
        try {
          discover(parseOutputJSON(input.slice(start.start, match.index + 1)), account, false, depth + 1);
        } catch {}
      }
    }
  };
  inspect(text);
  return [...values];
}
function secretValues(args, env) {
  const values = [env.HYPERBDR_API_KEY, env.HYPERBDR_PASSWORD, env.SOURCELENS_API_KEY];
  for (let i = 0; i < args.length; i++) {
    const index = args[i].indexOf('=');
    if (SECRET_FLAG.test(index < 0 ? args[i] : args[i].slice(0, index))) {
      values.push(index < 0 ? args[++i] : args[i].slice(index + 1));
    }
  }
  let opaqueBody = false;
  try { opaqueBody = ['account.create', 'site.create'].includes(commandPolicy(args).capability); } catch {}
  const collect = (item, depth = 0, publicField = false) => {
    if (depth > 64) throw new Error('Private input nesting is too deep');
    if (typeof item === 'string') {
      // Public control strings such as "0" must not corrupt every returned UUID
      // or success code. Unknown fields and serialized objects remain private.
      if (opaqueBody && !publicField) values.push(item);
      let nested;
      try { nested = JSON.parse(item); } catch {}
      if (nested && typeof nested === 'object') collect(nested, depth + 1);
    }
    else if (Array.isArray(item)) item.forEach(child => collect(child, depth + 1, publicField));
    else if (item && typeof item === 'object') for (const [key, child] of Object.entries(item)) {
      if (PRIVATE_KEY.test(key) && typeof child === 'string') values.push(child);
      collect(child, depth + 1, PUBLIC_INPUT_FIELD.test(key));
    }
  };
  for (const flag of ['--file', '--ddty-file']) {
    for (const file of flagValues(args, flag)) {
      try {
        const text = readInput(file).toString('utf8');
        if (flag === '--ddty-file') values.push(text.trim());
        else collect(JSON.parse(text));
      } catch {
        if (opaqueBody) throw new Error('Cannot collect private request redaction values');
        // Redaction remains useful for read commands that do not consume a file.
      }
    }
  }
  return values.filter(value => typeof value === 'string' && value.length > 0)
    .sort((a, b) => b.length - a.length);
}
function redactOutput(value, secrets = []) {
  const variants = [...new Set([...secrets, ...outputSecrets(value)]
    .filter(secret => typeof secret === 'string' && secret.length).flatMap(secret => {
    const values = [secret];
    for (let depth = 0; depth < 3; depth++) values.push(JSON.stringify(values.at(-1)).slice(1, -1));
    return values;
  }))].sort((a, b) => b.length - a.length);
  const cleanText = input => {
    let text = input;
    for (const secret of variants) text = text.split(secret).join('<private>');
    return text.replace(/\bsl_agent_[A-Za-z0-9_-]{20,}\b/g, '<private>')
      .replace(/Bearer\s+[^\s"']+/gi, 'Bearer <private>')
      .replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1<private>@')
      .replace(/([?&](?:x-amz-[^=&\s]+|x-obs-[^=&\s]+|signature|token|credential|key)=)[^&\s"']*/gi, '$1<private>')
      .replace(/((?:"|')?(?:[\w-]*(?:password|secret|token)|access[_-]?(?:key[_-]?)?id|(?:api|private)[_-]?key|auth[_-]?(?:key|cert)|ddty|\bak|\bsk)(?:"|')?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;}\]]+)/gi, '$1"<private>"');
  };
  const cleanString = (input, depth = 0) => {
    if (depth > 64) return '<private>';
    try {
      const decoded = JSON.parse(input);
      if (decoded && typeof decoded === 'object') {
        return cleanText(JSON.stringify(visit(decoded, depth + 1)));
      }
      if (typeof decoded === 'string') {
        return cleanText(JSON.stringify(cleanString(decoded, depth + 1)));
      }
    } catch {}
    return cleanText(input.replace(JSON_STRING, token => {
      try {
        const decoded = JSON.parse(token);
        const cleaned = cleanString(decoded, depth + 1);
        return cleaned === decoded ? token : JSON.stringify(cleaned);
      } catch { return token; }
    }));
  };
  const visit = (item, depth = 0) => {
    if (depth > 64) return '<private>';
    if (typeof item === 'string') return cleanString(item, depth + 1);
    if (Array.isArray(item)) return item.map(child => visit(child, depth + 1));
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item)
      .map(([key, child]) => [cleanString(key, depth + 1), PRIVATE_KEY.test(key) && typeof child !== 'boolean'
        ? '<private>' : visit(child, depth + 1)]));
    return item;
  };
  try { return JSON.stringify(visit(JSON.parse(value))) + '\n'; } catch { return cleanString(value); }
}
module.exports = { secretValues, redactOutput };
