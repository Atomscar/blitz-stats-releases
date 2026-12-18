// fuzz-oracles230.cjs — ПФАЗЗ1-230 (2.3.0): семантические оракулы
// фаззинга поверх краш-оракула. Jazzer.js OSS архивирован (спайк:
// tools/jazzer-target230.cjs + docs/fuzz230.md, пин @jazzer.js/core
// 2.1.0), поэтому семантика проверяется своими оракулами на любом
// движке (fast-check/mutator/Jazzer): NaN/Inf в результате, утечка
// секрета в вывод/ошибку, выход пути за корень, prototype pollution,
// неограниченный размер/глубина результата. Оракул возвращает список
// нарушений (пустой = чисто), секреты в нарушения НЕ попадают.
'use strict';

const SECRET_PATTERNS = [
  /[A-Za-z0-9_-]{32,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, // JWT-подобное
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:sk|ghp|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{16,}/,
  /\b[0-9a-f]{64}\b/i, // сырой SHA-256/HWID-хеш целиком
];

function scrubText(text) {
  let out = String(text == null ? '' : text);
  for (const re of SECRET_PATTERNS) out = out.replace(new RegExp(re.source, 'g'), '[scrubbed]');
  return out;
}

// Обход результата с капами: глубина/узлы ограничены, циклы не вешают.
function walk(value, visit, depth, seen, budget) {
  if (budget.nodes-- <= 0) return 'budget';
  visit(value, depth);
  if (value === null || typeof value !== 'object') return null;
  if (depth > 32) return 'depth';
  if (seen.has(value)) return null;
  seen.add(value);
  const items = Array.isArray(value) ? value : Object.values(value);
  for (const item of items) {
    const err = walk(item, visit, depth + 1, seen, budget);
    if (err) return err;
  }
  return null;
}

function oracleFiniteNumbers(value) {
  const bad = [];
  const err = walk(
    value,
    (v) => {
      if (typeof v === 'number' && !Number.isFinite(v)) bad.push('non-finite-number');
    },
    0,
    new Set(),
    { nodes: 100000 },
  );
  if (err) bad.push('result-' + err + '-exceeded');
  return bad;
}

function oracleNoSecretLeak(value, knownSecrets) {
  const bad = [];
  let text = '';
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value) || '';
  } catch (e) {
    text = String(value);
    void e;
  }
  for (const secret of knownSecrets || []) {
    if (secret && text.includes(secret)) bad.push('known-secret-in-output');
  }
  for (const re of SECRET_PATTERNS) {
    if (re.test(text)) bad.push('secret-pattern-in-output');
  }
  return bad;
}

function oraclePathInsideRoot(candidate, root) {
  const path = require('node:path');
  if (typeof candidate !== 'string' || candidate.includes('\0')) return ['path-not-string'];
  const resolved = path.resolve(root, candidate);
  const rootResolved = path.resolve(root);
  if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) {
    return ['path-escapes-root'];
  }
  return [];
}

function snapshotPrototype() {
  return Object.getOwnPropertyNames(Object.prototype).sort().join(',');
}

function oraclePrototypeClean(before) {
  const bad = [];
  if (snapshotPrototype() !== before) bad.push('prototype-polluted');
  if ({}.polluted !== undefined) bad.push('prototype-polluted-marker');
  return bad;
}

// Полный набор для одного вызова цели: результат + текст ошибки.
function checkAll(result, errorText, opts) {
  const o = opts || {};
  let bad = [];
  bad = bad.concat(oracleFiniteNumbers(result));
  bad = bad.concat(oracleNoSecretLeak(result, o.knownSecrets));
  if (errorText) bad = bad.concat(oracleNoSecretLeak(String(errorText), o.knownSecrets));
  if (o.prototypeBefore) bad = bad.concat(oraclePrototypeClean(o.prototypeBefore));
  return [...new Set(bad)];
}

// Детерминированный мутатор байтов/строк (seed фиксируется вызывающим):
// переворот бита, обрезка, дублирование куска, вставка словарного токена.
function seededRng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mutateBytes(input, rng, dictionary) {
  const buf = Buffer.from(input);
  if (buf.length === 0) return Buffer.from([Math.floor(rng() * 256)]);
  const op = Math.floor(rng() * 5);
  if (op === 0) {
    const i = Math.floor(rng() * buf.length);
    buf[i] ^= 1 << Math.floor(rng() * 8);
    return buf;
  }
  if (op === 1) return buf.subarray(0, Math.max(1, Math.floor(rng() * buf.length)));
  if (op === 2) {
    const i = Math.floor(rng() * buf.length);
    const token = Buffer.from(dictionary[Math.floor(rng() * dictionary.length)], 'utf8');
    return Buffer.concat([buf.subarray(0, i), token, buf.subarray(i)]);
  }
  if (op === 3) {
    const i = Math.floor(rng() * buf.length);
    const j = Math.min(buf.length, i + 1 + Math.floor(rng() * 32));
    return Buffer.concat([buf, buf.subarray(i, j)]);
  }
  const i = Math.floor(rng() * buf.length);
  buf[i] = Math.floor(rng() * 256);
  return buf;
}

module.exports = {
  SECRET_PATTERNS,
  scrubText,
  oracleFiniteNumbers,
  oracleNoSecretLeak,
  oraclePathInsideRoot,
  snapshotPrototype,
  oraclePrototypeClean,
  checkAll,
  seededRng,
  mutateBytes,
};
