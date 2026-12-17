// defect-ledger230.cjs — ПSKILL8-230 (2.3.0): DRE/PCE с окном 30/90
// дней, escape rate ниже 5% (useful-finds №829). DRE считается только
// по ЗАКРЫТОМУ окну после релиза: пока окно не истекло, цифра
// предварительная и гейт не зелёный. Каждый escape обязан иметь
// причину и новую bramku (gate), иначе гейт красный. Дедуп по id:
// брутто-числа без дедупа — не DRE.
//
// Реестр: tools/defect-ledger.json {schema, releases:[{version,
// releasedAt}], defects:[{id, version, phase:'pre'|'escaped',
// foundAt, cause?, gate?}]}. Реальных дефектов сюда не выдумываем:
// реестр пополняется при учёте, пустой реестр = DRE неизвестна.
//
// CLI:
//   node tools/defect-ledger230.cjs report [--ledger f] [--now ISO]
//   node tools/defect-ledger230.cjs gate --version X.Y.Z --window 30|90
//   node tools/defect-ledger230.cjs --escaped --version X.Y.Z
//   node tools/defect-ledger230.cjs add --id ID --version V --phase pre|escaped
//        [--found-at ISO] [--cause "..."] [--gate "..."]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ESCAPE_LIMIT = 0.05; // строго ниже 5%
const WINDOWS = [30, 90];
const DAY_MS = 24 * 60 * 60 * 1000;

function emptyLedger() {
  return { schema: 1, releases: [], defects: [] };
}

// ПLT10-230: строгая ISO-дата с календарной проверкой ('garbage' и
// 2026-02-31 — не даты), whitespace cause/gate = отсутствие.
function isIsoDate(v) {
  if (typeof v !== 'string') return false;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      v.trim(),
    );
  if (!m) return false;
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (dt.getUTCFullYear() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3])
    return false;
  if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 60))) return false;
  return Number.isFinite(Date.parse(v));
}
const nonBlank = (v) => typeof v === 'string' && v.trim().length > 0;

function validateLedger(ledger) {
  const problems = [];
  if (!ledger || typeof ledger !== 'object') return ['реестр не объект'];
  if (ledger.schema !== 1) problems.push('schema должна быть 1');
  if (!Array.isArray(ledger.releases)) problems.push('releases не массив');
  if (!Array.isArray(ledger.defects)) problems.push('defects не массив');
  const ids = new Set();
  for (const d of Array.isArray(ledger.defects) ? ledger.defects : []) {
    if (!d || !d.id || !d.version) problems.push('дефект без id/version: ' + JSON.stringify(d));
    else if (ids.has(d.id)) problems.push('дубль id дефекта: ' + d.id);
    else ids.add(d.id);
    if (d && d.phase !== 'pre' && d.phase !== 'escaped') {
      problems.push('дефект ' + (d && d.id) + ': phase должна быть pre|escaped');
    }
    if (d && d.cls && !DEFECT_CLASSES.includes(d.cls)) {
      problems.push('дефект ' + d.id + ': cls вне таксономии ПLEARN1: ' + d.cls);
    }
    if (d && d.foundAt != null && !isIsoDate(d.foundAt)) {
      problems.push('дефект ' + d.id + ': foundAt не ISO-дата: ' + JSON.stringify(d.foundAt));
    }
    if (d && d.phase === 'escaped') {
      if (!nonBlank(d.cause)) problems.push('escape ' + d.id + ' без причины (cause)');
      if (!nonBlank(d.gate)) problems.push('escape ' + d.id + ' без новой bramki (gate)');
    }
  }
  const relVersions = new Set();
  for (const r of Array.isArray(ledger.releases) ? ledger.releases : []) {
    if (!r || !r.version || !isIsoDate(r.releasedAt)) {
      problems.push('релиз без version/releasedAt: ' + JSON.stringify(r));
    } else if (relVersions.has(r.version)) {
      // ПLT10-230: дубль версии релиза — две даты одного окна.
      problems.push('дубль версии релиза: ' + r.version);
    } else relVersions.add(r.version);
  }
  return problems;
}

// Метрика окна: дефекты версии, найденные не позже releasedAt+window.
// Escape, найденный после окна, в это окно не входит (входит в 90).
function windowMetric(ledger, version, windowDays, nowMs) {
  if (!WINDOWS.includes(windowDays)) throw new Error('окно только 30 или 90 дней');
  const rel = (ledger.releases || []).find((r) => r.version === version);
  if (!rel) return { ok: false, reason: 'релиз ' + version + ' не в реестре' };
  const releasedAt = Date.parse(rel.releasedAt);
  const closesAt = releasedAt + windowDays * DAY_MS;
  const now = typeof nowMs === 'number' ? nowMs : Date.now();
  const seen = new Set();
  let pre = 0;
  let escaped = 0;
  for (const d of ledger.defects || []) {
    if (!d || d.version !== version || seen.has(d.id)) continue;
    seen.add(d.id);
    const foundAt = Date.parse(d.foundAt || rel.releasedAt);
    // ПLT10-230: pre, найденный после релиза, не разбавляет escape
    // rate; escape до релиза — не escape этого окна.
    if (d.phase === 'escaped' && (foundAt > closesAt || foundAt < releasedAt)) continue;
    if (d.phase === 'pre' && foundAt > releasedAt) continue;
    if (d.phase === 'escaped') escaped += 1;
    else if (d.phase === 'pre') pre += 1;
  }
  const total = pre + escaped;
  const escapeRate = total ? escaped / total : null;
  return {
    ok: true,
    version,
    windowDays,
    releasedAt: rel.releasedAt,
    closesAt: new Date(closesAt).toISOString(),
    windowClosed: now >= closesAt,
    pre,
    escaped,
    total,
    dre: total ? pre / total : null,
    pce: total ? pre / total : null,
    escapeRate,
  };
}

// Гейт: зелёный только при закрытом окне, валидном реестре и
// escapeRate строго ниже 5%. Пустой total = неизвестно, не PASS.
function gateVerdict(ledger, version, windowDays, nowMs) {
  const problems = validateLedger(ledger);
  const m = windowMetric(ledger, version, windowDays, nowMs);
  if (!m.ok) problems.push(m.reason);
  else {
    if (!m.windowClosed) {
      problems.push(
        'окно ' +
          windowDays +
          ' дн. для ' +
          version +
          ' не закрыто (закрывается ' +
          m.closesAt +
          '), DRE предварительная',
      );
    }
    if (!m.total) problems.push('в окне нет дефектов: DRE неизвестна, не PASS');
    else if (m.escapeRate >= ESCAPE_LIMIT) {
      problems.push(
        'escape rate ' +
          (m.escapeRate * 100).toFixed(2) +
          '% не ниже 5% (' +
          m.escaped +
          '/' +
          m.total +
          ')',
      );
    }
  }
  return { ok: problems.length === 0, problems, metric: m.ok ? m : null };
}

function escapedList(ledger, version) {
  return (ledger.defects || []).filter(
    (d) => d && d.phase === 'escaped' && (!version || d.version === version),
  );
}

function loadLedger(file) {
  if (!fs.existsSync(file)) return emptyLedger();
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
}

function main() {
  const argv = process.argv.slice(2);
  const file = argValue(argv, '--ledger') || path.join(__dirname, 'defect-ledger.json');
  const nowArg = argValue(argv, '--now');
  const nowMs = nowArg ? Date.parse(nowArg) : Date.now();
  // ПLT10-230: report/gate по отсутствующему реестру — ошибка, не
  // пустой зелёный отчёт (add реестр создаёт, ему можно).
  if (argv[0] !== 'add' && !fs.existsSync(file)) {
    throw new Error('реестр дефектов не найден: ' + file);
  }
  const ledger = loadLedger(file);

  if (argv.includes('--escaped')) {
    const list = escapedList(ledger, argValue(argv, '--version'));
    console.log(JSON.stringify(list, null, 2));
    return;
  }
  if (argv[0] === 'add') {
    const defect = {
      id: argValue(argv, '--id'),
      version: argValue(argv, '--version'),
      phase: argValue(argv, '--phase'),
      foundAt: argValue(argv, '--found-at') || new Date(nowMs).toISOString(),
    };
    const cause = argValue(argv, '--cause');
    const gate = argValue(argv, '--gate');
    if (cause) defect.cause = cause;
    if (gate) defect.gate = gate;
    ledger.defects.push(defect);
    const problems = validateLedger(ledger);
    if (problems.length) {
      console.error('[DRE] реестр не записан: ' + problems.join('; '));
      process.exitCode = 1;
      return;
    }
    fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + '\n');
    console.log('[DRE] добавлен ' + defect.id + ' (' + defect.phase + ', ' + defect.version + ')');
    return;
  }
  if (argv[0] === 'gate') {
    const version = argValue(argv, '--version');
    const windowDays = Number(argValue(argv, '--window') || 30);
    if (!version) throw new Error('gate требует --version');
    const v = gateVerdict(ledger, version, windowDays, nowMs);
    console.log(JSON.stringify(v, null, 2));
    if (!v.ok) process.exitCode = 1;
    return;
  }
  // report по умолчанию: все релизы × оба окна.
  const problems = validateLedger(ledger);
  const rows = [];
  for (const r of ledger.releases || []) {
    for (const w of WINDOWS) rows.push(windowMetric(ledger, r.version, w, nowMs));
  }
  console.log(JSON.stringify({ problems, rows, escaped: escapedList(ledger) }, null, 2));
  if (problems.length) process.exitCode = 1;
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error('[DRE] FAIL: ' + err.message);
    process.exitCode = 1;
  }
}

// ПLEARN1-230: fingerprint дефекта — hash(модуль, функция, класс,
// нормализованный вход без чисел/ID/строк). Перепрогон фронта даёт
// тот же набор fingerprint: дубли не увеличивают счёт дефектов и
// нельзя «найти» тот же дефект второй раз для красивой цифры.
const DEFECT_CLASSES = [
  'defect',
  'duplicate-of',
  'proof-bug',
  'spec-gap',
  'env',
  'known-class-new-location',
];
function normalizeDefectInput(input) {
  return String(input || '')
    .replace(/"[^"]*"|'[^']*'/g, 'STR')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, 'UUID')
    .replace(/\d+/g, 'N')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
function defectFingerprint(d) {
  const o = d || {};
  const key = [o.module || '', o.fn || '', o.cls || 'defect', normalizeDefectInput(o.input)].join(
    '|',
  );
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
}

// ПLEARN2-230: метрики из ledger, ручных цифр в отчётах нет.
// uniqueDefects — по fingerprint среди cls=defect/known-class-new-
// location; rejection = duplicate-of+proof-bug+spec-gap+env от всех
// записей; reopen/bad-fix — доля от уникальных дефектов. Пустой
// реестр = null («не измерено»), не 0.
function ledgerMetrics(ledger) {
  const defects = ledger && Array.isArray(ledger.defects) ? ledger.defects : [];
  if (!defects.length) {
    return {
      records: 0,
      uniqueDefects: 0,
      rejectionRatio: null,
      reopenRate: null,
      badFixRate: null,
      note: 'не измерено: реестр пуст',
    };
  }
  const unique = new Map();
  let rejected = 0;
  for (const d of defects) {
    const cls = d.cls || 'defect';
    if (cls === 'defect' || cls === 'known-class-new-location') {
      const fp = d.fingerprint || defectFingerprint(d);
      if (!unique.has(fp)) unique.set(fp, d);
    } else {
      rejected += 1;
    }
  }
  const uniq = Array.from(unique.values());
  const rate = (n) => (uniq.length ? Math.round((n / uniq.length) * 10000) / 10000 : null);
  return {
    records: defects.length,
    uniqueDefects: uniq.length,
    rejectionRatio: Math.round((rejected / defects.length) * 10000) / 10000,
    reopenRate: rate(uniq.filter((d) => d.reopened).length),
    badFixRate: rate(uniq.filter((d) => d.badFix).length),
  };
}

module.exports = {
  ESCAPE_LIMIT,
  WINDOWS,
  DEFECT_CLASSES,
  normalizeDefectInput,
  defectFingerprint,
  ledgerMetrics,
  emptyLedger,
  validateLedger,
  windowMetric,
  gateVerdict,
  escapedList,
  loadLedger,
};
