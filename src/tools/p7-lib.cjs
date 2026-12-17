// p7-lib.cjs — пакет П7 (2.3.0): чистые помощники тестовых пунктов
// 79,81,83,84,87,89,91,94,98,99,100,101,116,117,118,119 аудита 186.
// Только tools/: прод-код не трогается, новых зависимостей нет.
// Всё детерминировано (seed), секреты в журнал/отчёты не попадают.
'use strict';
const crypto = require('node:crypto');

// --- детерминированный RNG (mulberry32) для фикстур/фаззинга ---
function seededRng(seed) {
  return require('./p7-fixtures.cjs').seededRng(seed);
}
function randInt(rng, min, max) {
  return require('./p7-fixtures.cjs').randInt(rng, min, max);
}

// --- п.87: кольцевой журнал действий (воспроизведение в один клик) ---
// Чистая структура: фиксированная ёмкость, старые записи вытесняются,
// секреты скрабятся до записи, snapshot пригоден для приложения к репорту.
const SECRET_RE = /(application_id|access_token|api[_-]?key|password|token|secret)=([^\s&"']+)/gi;
const KEY_RE = /\bBS-[A-Z0-9]{4}(?:-[A-Z0-9]{4}){3,}\b/g;
function scrub(text) {
  return String(text == null ? '' : text)
    .replace(SECRET_RE, '$1=[скрыто]')
    .replace(KEY_RE, 'BS-[скрыто]')
    .slice(0, 500);
}
function createRingJournal(capacity) {
  const cap = Math.max(1, Math.min(10000, Math.floor(capacity) || 200));
  const buf = [];
  let seq = 0;
  return {
    capacity: cap,
    push(action, detail, atMs) {
      seq += 1;
      const entry = {
        seq,
        at: Number.isFinite(atMs) ? atMs : Date.now(),
        action: scrub(action).slice(0, 80),
        detail: scrub(detail),
      };
      buf.push(entry);
      while (buf.length > cap) buf.shift();
      return entry;
    },
    entries() {
      return buf.slice();
    },
    snapshot() {
      return { capacity: cap, totalSeen: seq, entries: buf.slice() };
    },
    clear() {
      buf.length = 0;
    },
  };
}

// --- п.84: инварианты с мягким падением ---
// Невозможное значение не роняет приложение: собирается список нарушений
// для диагностики, вызывающий показывает «—» вместо цифры.
function checkStatsInvariants(s) {
  const bad = [];
  if (!s || typeof s !== 'object') return ['stats: не объект'];
  const num = (k) => (Number.isFinite(s[k]) ? s[k] : null);
  const battles = num('battles');
  const wins = num('wins');
  if (battles !== null && battles < 0) bad.push('battles<0');
  if (wins !== null && wins < 0) bad.push('wins<0');
  if (battles !== null && wins !== null && wins > battles) bad.push('wins>battles');
  for (const k of ['damage_dealt', 'frags', 'shots', 'hits', 'survived_battles']) {
    const v = num(k);
    if (v !== null && v < 0) bad.push(k + '<0');
  }
  const shots = num('shots');
  const hits = num('hits');
  if (shots !== null && hits !== null && hits > shots) bad.push('hits>shots');
  const survived = num('survived_battles');
  if (battles !== null && survived !== null && survived > battles) {
    bad.push('survived>battles');
  }
  for (const k of Object.keys(s)) {
    if (typeof s[k] === 'number' && !Number.isFinite(s[k])) bad.push(k + ': не конечное');
  }
  return bad;
}
function softAssert(cond, label, sink) {
  if (!cond && Array.isArray(sink)) sink.push(String(label));
  return !!cond;
}

// --- п.94: генератор крайних аккаунтов (корпус фикстур) ---
function extremeAccount(kind, seed) {
  return require('./p7-fixtures.cjs').extremeAccount(kind, seed);
}
const EXTREME_KINDS = require('./p7-fixtures.cjs').EXTREME_KINDS;

// --- п.83/117: дифференциальные сверки ---
// compareRecords(a,b,fields,tolerance): расхождения по полям, не throw.
function compareRecords(a, b, fields, tolerance) {
  const tol = Number.isFinite(tolerance) ? tolerance : 0;
  const diffs = [];
  for (const f of fields) {
    const va = a ? a[f] : undefined;
    const vb = b ? b[f] : undefined;
    const bothNum = Number.isFinite(va) && Number.isFinite(vb);
    const same = bothNum ? Math.abs(va - vb) <= tol : va === vb;
    if (!same) diffs.push({ field: f, a: va == null ? null : va, b: vb == null ? null : vb });
  }
  return diffs;
}
// Дельта между снапшотами против полной пересборки из списка боёв.
function deltaVsFull(before, battles) {
  const full = Object.assign({}, before);
  for (const b of battles) {
    full.battles += 1;
    if (b.win) full.wins += 1;
    full.damage_dealt += b.damage || 0;
  }
  const delta = {
    battles: battles.length,
    wins: battles.filter((b) => b.win).length,
    damage_dealt: battles.reduce((s, b) => s + (b.damage || 0), 0),
  };
  const viaDelta = {
    battles: before.battles + delta.battles,
    wins: before.wins + delta.wins,
    damage_dealt: before.damage_dealt + delta.damage_dealt,
  };
  return compareRecords(full, viaDelta, ['battles', 'wins', 'damage_dealt']);
}

// --- п.89: приоритизация тестов по диффу (модуль -> тесты, риск) ---
function prioritizeTests(changedFiles, allTests) {
  // Реализация живёт в p7-prioritize.cjs (CLI), здесь только делегат.
  return require('./p7-prioritize.cjs').prioritizeTests(changedFiles, allTests);
}

// --- п.91: пороги покрытия (вердикт по распарсенному отчёту node) ---
function coverageVerdict(measured, thresholds) {
  return require('./p7-coverage.cjs').coverageVerdict(measured, thresholds);
}
function parseCoverage(text) {
  return require('./p7-coverage.cjs').parseCoverage(text);
}

// --- п.98/118: perf/soak бюджеты ---
const PERF_BUDGETS = {
  deltaComputeMs: 2000, // пересчёт дельт на 40k-фикстуре
  soakBattles: 8 * 60 * 4, // 8 часов, бой каждые ~15 мин в 4 потоках данных
  soakMs: 10000,
  heapGrowthBytes: 64 * 1024 * 1024, // плато памяти, не утечка
};
function perfVerdict(samples, budgets) {
  const rows = [];
  let ok = true;
  for (const [k, max] of Object.entries(budgets || {})) {
    const got = samples ? samples[k] : undefined;
    const pass = Number.isFinite(got) && got <= max;
    if (!pass) ok = false;
    rows.push({ name: k, max, got: Number.isFinite(got) ? got : null, pass });
  }
  return { ok, rows };
}

// --- п.100: скан артефакта (секреты/запрещённые файлы) ---
const SECRET_PATTERNS = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['aws-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['license-key-literal', /\bBS-[A-Z0-9]{4}(?:-[A-Z0-9]{4}){3}\b/],
  ['wg-key-in-url', /application_id=[0-9a-f]{32}\b/i],
];
const FORBIDDEN_FILE = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|pfx)|id_rsa.*)$/i;
function scanText(name, text) {
  const hits = [];
  if (FORBIDDEN_FILE.test(name)) hits.push({ file: name, kind: 'forbidden-file' });
  // П25BN-NT06: placeholder-формат ключа (BS-XXXX-…/BS-0000-…) — пример
  // формата в placeholder/комментарии, не настоящий ключ: вырезается
  // до скана, настоящий ключ рядом по-прежнему находка.
  const scanBody = String(text).replace(
    /\bBS-(?:XXXX-){3,}XXXX\b|\bBS-(?:0000-){3,}0000\b/g,
    'BS-[пример-формата]',
  );
  for (const [kind, re] of SECRET_PATTERNS) {
    if (re.test(scanBody)) hits.push({ file: name, kind });
  }
  return hits;
}

// --- п.101: go/no-go агрегатор ---
// FAIL -> NO-GO; SKIP обязательного шага -> NO-GO (не проверено != зелёно);
// SKIP необязательного -> GO с честной пометкой.
function goNoGo(steps) {
  return require('./p7-go-no-go.cjs').goNoGo(steps);
}

// --- п.116: фаззинг store/IPC входами ---
function fuzzInputs(count, seed) {
  const rng = seededRng(seed || 7);
  const atoms = [
    null,
    undefined,
    0,
    -1,
    1e308,
    NaN,
    Infinity,
    '',
    'x'.repeat(5000),
    '{}',
    '{"battles":"много"}',
    '[]',
    '[1,2',
    '{"__proto__":{"polluted":1}}',
    { battles: -5, wins: 999 },
    { battles: '10' },
    [],
    [null, {}],
    { nested: { deep: { deep: { deep: 1 } } } },
    true,
    3.14,
    '2026-13-45',
  ];
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = atoms[randInt(rng, 0, atoms.length - 1)];
    if (rng() < 0.4) {
      out.push({ channel: 'fuzz-' + randInt(rng, 0, 9999), payload: a });
    } else if (rng() < 0.5) {
      out.push(JSON.stringify({ store: a, v: randInt(rng, -2, 99) }));
    } else {
      out.push(a);
    }
  }
  return out;
}
// Безопасный разбор store: никогда не throw, прототип не загрязняется.
function parseStoreSafe(raw) {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false };
    const clean = {};
    for (const k of Object.keys(obj)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      clean[k] = obj[k];
    }
    return { ok: true, store: clean };
  } catch (_e) {
    return { ok: false };
  }
}
function validateIpcPayload(payload, registry) {
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'not-object' };
  const known = new Set();
  for (const list of Object.values(registry || {})) {
    for (const c of list) known.add(c);
  }
  if (typeof payload.channel !== 'string' || !known.has(payload.channel)) {
    return { ok: false, reason: 'unknown-channel' };
  }
  let size = 0;
  try {
    size = JSON.stringify(payload.payload == null ? null : payload.payload).length;
  } catch (_e) {
    return { ok: false, reason: 'unserializable' };
  }
  if (size > 1024 * 1024) return { ok: false, reason: 'too-large' };
  return { ok: true };
}
function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

module.exports = {
  seededRng,
  randInt,
  scrub,
  createRingJournal,
  checkStatsInvariants,
  softAssert,
  extremeAccount,
  EXTREME_KINDS,
  compareRecords,
  deltaVsFull,
  prioritizeTests,
  coverageVerdict,
  parseCoverage,
  PERF_BUDGETS,
  perfVerdict,
  SECRET_PATTERNS,
  scanText,
  goNoGo,
  fuzzInputs,
  parseStoreSafe,
  validateIpcPayload,
  sha256,
};
