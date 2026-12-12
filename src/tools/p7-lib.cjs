// p7-lib.cjs — пакет П7 (2.3.0): чистые помощники тестовых пунктов
// 79,81,83,84,87,89,91,94,98,99,100,101,116,117,118,119 аудита 186.
// Только tools/: прод-код не трогается, новых зависимостей нет.
// Всё детерминировано (seed), секреты в журнал/отчёты не попадают.
'use strict';
const crypto = require('node:crypto');

// --- детерминированный RNG (mulberry32) для фикстур/фаззинга ---
function seededRng(seed) {
  let a = seed >>> 0 || 1;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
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
  const rng = seededRng(seed || 42);
  const mkTank = (i, battles) => {
    const wins = battles ? Math.floor(battles * (0.35 + rng() * 0.4)) : 0;
    return {
      tank_id: 1000 + i * 17,
      mark_of_mastery: battles > 300 ? 4 : battles > 50 ? randInt(rng, 0, 3) : 0,
      all: {
        battles,
        wins,
        losses: Math.max(0, battles - wins - Math.floor(battles * 0.01)),
        damage_dealt: battles * randInt(rng, 400, 3200),
        frags: Math.floor(battles * (0.3 + rng())),
        survived_battles: Math.floor(battles * rng() * 0.7),
        shots: battles * randInt(rng, 5, 15),
        hits: 0,
      },
    };
  };
  const finish = (tanks) => {
    for (const t of tanks) t.all.hits = Math.floor(t.all.shots * 0.8);
    const all = { battles: 0, wins: 0, losses: 0, damage_dealt: 0, frags: 0 };
    for (const t of tanks) {
      for (const k of Object.keys(all)) all[k] += t.all[k] || 0;
    }
    return { kind, statistics: { all }, tanks };
  };
  if (kind === 'zero') return finish([]);
  if (kind === 'one-battle') return finish([mkTank(0, 1)]);
  if (kind === 'veteran-40k') {
    return finish(Array.from({ length: 120 }, (_, i) => mkTank(i, randInt(rng, 50, 700))));
  }
  if (kind === 'all-tanks-724') {
    return finish(Array.from({ length: 724 }, (_, i) => mkTank(i, randInt(rng, 0, 60))));
  }
  if (kind === 'one-tank-40k') return finish([mkTank(0, 40000)]);
  throw new Error('extremeAccount: неизвестный вид ' + kind);
}
const EXTREME_KINDS = ['zero', 'one-battle', 'veteran-40k', 'all-tanks-724', 'one-tank-40k'];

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
const MODULE_TESTS = [
  [/^main\.js$/, ['buyer-audit229', 'ratchet', 'integrity'], 100],
  [/^(server-license-v2|hwid-license|trial-)/, ['license-sim', 'p7-license-time'], 95],
  [/^net-fetch\.js$/, ['net-fetch', 'p7-chaos'], 90],
  [/^replay-parser\.js$/, ['p7-property', 'replay-analytics229'], 90],
  [/^(trend|analytics229)\.js$/, ['trend', 'analytics229', 'p7-property'], 80],
  [/^stability\.js$/, ['stability', 'p7-property'], 80],
  [/^settings-validate\.js$/, ['settings-validate', 'p7-fuzz'], 70],
  [/^diagnostics\.js$/, ['diagnostics', 'p7-journal-invariants'], 70],
  [/^renderer\//, ['buyer-audit229', 'widget-layout'], 60],
  [/^tools\//, ['p7-release'], 50],
];
function prioritizeTests(changedFiles, allTests) {
  const score = new Map();
  for (const file of changedFiles || []) {
    const base = String(file)
      .replace(/\\/g, '/')
      .replace(/^src\//, '');
    let matched = false;
    for (const [re, tests, risk] of MODULE_TESTS) {
      if (re.test(base)) {
        matched = true;
        for (const t of tests) score.set(t, Math.max(score.get(t) || 0, risk));
      }
    }
    // Изменённый тест запускается первым среди равных.
    const m = base.match(/tools\/(.+)\.test\.cjs$/);
    if (m) score.set(m[1], Math.max(score.get(m[1]) || 0, 85));
    if (!matched && /\.js$/.test(base)) {
      for (const t of allTests || []) score.set(t, Math.max(score.get(t) || 0, 10));
    }
  }
  return [...score.entries()]
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .map(([name, risk]) => ({ name, risk }));
}

// --- п.91: пороги покрытия (вердикт по распарсенному отчёту node) ---
function coverageVerdict(measured, thresholds) {
  const rows = [];
  let ok = true;
  for (const [file, min] of Object.entries(thresholds || {})) {
    const got = measured ? measured[file] : undefined;
    const pass = Number.isFinite(got) && got >= min;
    if (!pass) ok = false;
    rows.push({ file, min, got: Number.isFinite(got) ? got : null, pass });
  }
  return { ok, rows };
}
function parseCoverage(text) {
  const out = {};
  for (const line of String(text).split('\n')) {
    const m = line.match(/([\w./-]+\.js)\s*\|\s*([\d.]+)\s*\|/);
    if (m) out[m[1].split('/').pop()] = Number(m[2]);
  }
  return out;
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
  for (const [kind, re] of SECRET_PATTERNS) {
    if (re.test(String(text))) hits.push({ file: name, kind });
  }
  return hits;
}

// --- п.101: go/no-go агрегатор ---
// FAIL -> NO-GO; SKIP обязательного шага -> NO-GO (не проверено != зелёно);
// SKIP необязательного -> GO с честной пометкой.
function goNoGo(steps) {
  const failed = [];
  const skippedRequired = [];
  const skippedOptional = [];
  for (const s of steps || []) {
    if (s.status === 'FAIL') failed.push(s.name);
    else if (s.status === 'SKIP' && s.required !== false) skippedRequired.push(s.name);
    else if (s.status === 'SKIP') skippedOptional.push(s.name);
  }
  const go = failed.length === 0 && skippedRequired.length === 0;
  return { verdict: go ? 'GO' : 'NO-GO', failed, skippedRequired, skippedOptional };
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
