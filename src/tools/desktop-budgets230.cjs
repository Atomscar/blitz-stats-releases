'use strict';
/*
 * desktop-budgets230.cjs — ПRUN5-230: десктопные performance budgets
 * гейтом: старт p95, private bytes, CPU idle polling, IPC p99, OCR,
 * дельта размера установщика + size-limit веба. Дополняет реестр
 * perf-budgets230.js (медианы систем), здесь — хвосты распределения
 * и ресурсы процесса, которых там нет.
 *
 * Честность: бюджеты Windows — цели (старт: медиана 3000 мс из
 * tools/budgets.json win32, p95 = x1.5), а не замеры. Вердикт зелёный
 * только по реальным пробам с достаточной выборкой: p95 требует
 * >=20 проб, p99 >=100 (nearest-rank), мусор/нехватка = красный.
 * Локальные прокси-замеры (Node, Linux) помечаются proxy и за
 * Windows/Electron не выдаются.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const DESKTOP_BUDGETS = Object.freeze([
  {
    id: 'desktop.startupP95',
    metric: 'холодный старт до первого окна, p95 (Windows, упакованный exe)',
    unit: 'ms',
    percentile: 95,
    budget: 4500,
    source: 'цель: медиана win32 3000 мс (tools/budgets.json) x1.5; подтвердить на ПК',
    where: 'windows',
  },
  {
    id: 'desktop.privateBytes',
    metric: 'private bytes суммарно main+renderer+widget в покое (Windows)',
    unit: 'bytes',
    percentile: 95,
    budget: 700 * 1024 * 1024,
    source: 'цель-потолок для Electron с виджетом; подтвердить замером на ПК',
    where: 'windows',
  },
  {
    id: 'desktop.idleCpu',
    metric: 'CPU idle polling: % одного ядра за 60 с покоя (heartbeat/таймеры)',
    unit: 'percent',
    percentile: 95,
    budget: 1,
    source: 'цель: фон не должен греть ПК покупателя; подтвердить на ПК',
    where: 'windows',
  },
  {
    id: 'desktop.ipcP99',
    metric: 'IPC round-trip renderer<->main типового payload, p99',
    unit: 'ms',
    percentile: 99,
    budget: 50,
    source: 'цель: ниже порога заметного лага интерфейса; подтвердить на ПК',
    where: 'windows',
  },
  {
    id: 'desktop.ocrTotal',
    metric: 'скриншот+OCR до записи сессии (как shot.total в perf-budgets230)',
    unit: 'ms',
    percentile: 95,
    budget: 25000,
    source: 'тот же бюджет, что shot.total; замер OCR-пакета на Windows',
    where: 'windows',
  },
  {
    id: 'desktop.sizeDeltaPct',
    metric: 'рост размера установщика к предыдущему релизу, %',
    unit: 'percent',
    percentile: null,
    budget: 5,
    source: 'цель: рост выше 5% — разбор, что приехало; пара релизов в CI',
    where: 'ci',
  },
]);

function minSamplesFor(percentile) {
  if (percentile == null) return 1;
  // nearest-rank: p95 осмыслен с 20 проб, p99 — со 100.
  return Math.ceil(100 / (100 - percentile));
}

// Nearest-rank перцентиль; мусор в пробах не прячется, а считается.
function percentile(samples, p) {
  const list = Array.isArray(samples) ? samples : [];
  const nums = [];
  let invalid = 0;
  for (const v of list) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) nums.push(v);
    else invalid++;
  }
  if (!nums.length || !(p > 0 && p <= 100)) {
    return { value: null, samples: list.length, invalid };
  }
  nums.sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * nums.length));
  return { value: nums[rank - 1], samples: list.length, invalid };
}

function budgetVerdict(samples, budget) {
  const b = budget && typeof budget === 'object' ? budget : null;
  if (!b) return { id: null, ok: false, problems: ['нет бюджета'] };
  const problems = [];
  const need = minSamplesFor(b.percentile);
  const got = Array.isArray(samples) ? samples.length : 0;
  if (got < need) {
    problems.push('проб ' + got + ' < ' + need + ' для p' + b.percentile + ' — хвост не доказан');
  }
  const stat = b.percentile == null ? percentile(samples, 100) : percentile(samples, b.percentile);
  if (stat.invalid > 0) problems.push('мусорных проб: ' + stat.invalid);
  if (stat.value == null) problems.push('нет валидных проб');
  else if (stat.value > b.budget) {
    problems.push(
      'p' +
        (b.percentile || 100) +
        '=' +
        stat.value +
        ' ' +
        b.unit +
        ' выше бюджета ' +
        b.budget +
        ' ' +
        b.unit,
    );
  }
  return {
    id: b.id,
    ok: problems.length === 0,
    value: stat.value,
    budget: b.budget,
    unit: b.unit,
    percentile: b.percentile,
    samples: got,
    problems,
  };
}

function sizeDelta(prevBytes, currBytes, budgetPct) {
  const problems = [];
  for (const [label, v] of [
    ['prevBytes', prevBytes],
    ['currBytes', currBytes],
  ]) {
    if (!Number.isSafeInteger(v) || v <= 0) problems.push(label + ' не положительный размер');
  }
  if (problems.length) return { ok: false, problems, deltaBytes: null, deltaPct: null };
  const deltaBytes = currBytes - prevBytes;
  const deltaPct = Math.round((deltaBytes / prevBytes) * 10000) / 100;
  const limit = Number.isFinite(budgetPct) && budgetPct >= 0 ? budgetPct : 5;
  if (deltaPct > limit) {
    problems.push('рост ' + deltaPct + '% выше бюджета ' + limit + '%');
  }
  return { ok: problems.length === 0, problems, deltaBytes, deltaPct, budgetPct: limit };
}

// size-limit веба: конфиг .size-limit.json, лимиты "320 KB" / "6.5 KB".
// Семантика самого size-limit: KB = 1000 байт, размер — brotli
// (проверено живым прогоном: "5.47 kB brotlied"), не сырые байты.
function parseLimit(text) {
  const m = /^([\d.]+)\s*(B|KB|MB)$/i.exec(String(text || '').trim());
  if (!m) return null;
  const mult = { B: 1, KB: 1000, MB: 1000 * 1000 }[m[2].toUpperCase()];
  const bytes = Number(m[1]) * mult;
  return Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes) : null;
}

function checkSizeLimit(webRoot) {
  const problems = [];
  let config;
  try {
    config = JSON.parse(fs.readFileSync(path.join(webRoot, '.size-limit.json'), 'utf8'));
  } catch (e) {
    return { ok: false, problems: ['.size-limit.json не прочитать: ' + e.message], entries: [] };
  }
  if (!Array.isArray(config) || !config.length) {
    return { ok: false, problems: ['.size-limit.json пуст/не массив'], entries: [] };
  }
  const entries = [];
  for (const row of config) {
    const limit = parseLimit(row?.limit);
    const rel = row?.path;
    if (!limit || typeof rel !== 'string' || !rel) {
      problems.push('битая запись size-limit: ' + JSON.stringify(row));
      continue;
    }
    let size = null;
    try {
      const raw = fs.readFileSync(path.join(webRoot, rel));
      size = zlib.brotliCompressSync(raw, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
      }).length;
    } catch (e) {
      problems.push(rel + ': файла нет/не сжать (' + (e.code || e.message) + ')');
    }
    if (size != null && size > limit) {
      problems.push(rel + ': brotli ' + size + ' байт выше лимита ' + limit);
    }
    entries.push({ path: rel, size, limit });
  }
  return { ok: problems.length === 0, problems, entries };
}

function byId(id) {
  return DESKTOP_BUDGETS.find((b) => b.id === id) || null;
}

function validateDesktopBudgets() {
  const problems = [];
  const ids = new Set();
  for (const b of DESKTOP_BUDGETS) {
    if (ids.has(b.id)) problems.push('дубль id: ' + b.id);
    ids.add(b.id);
    if (!(b.budget > 0)) problems.push('неположительный бюджет: ' + b.id);
    if (!b.source || !b.metric) problems.push('нет метрики/источника: ' + b.id);
    if (b.percentile != null && ![50, 90, 95, 99].includes(b.percentile)) {
      problems.push('странный перцентиль: ' + b.id);
    }
  }
  for (const id of [
    'desktop.startupP95',
    'desktop.privateBytes',
    'desktop.idleCpu',
    'desktop.ipcP99',
    'desktop.ocrTotal',
    'desktop.sizeDeltaPct',
  ]) {
    if (!ids.has(id)) problems.push('нет обязательного бюджета: ' + id);
  }
  return { ok: problems.length === 0, problems };
}

if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'budgets') {
    console.log(JSON.stringify(DESKTOP_BUDGETS, null, 2));
  } else if (cmd === 'size-limit' && process.argv[3]) {
    const verdict = checkSizeLimit(process.argv[3]);
    console.log(
      JSON.stringify(
        { ok: verdict.ok, problems: verdict.problems, entries: verdict.entries.length },
        null,
        2,
      ),
    );
    process.exit(verdict.ok ? 0 : 1);
  } else if (cmd === 'size-delta' && process.argv[3] && process.argv[4]) {
    const verdict = sizeDelta(Number(process.argv[3]), Number(process.argv[4]));
    console.log(JSON.stringify(verdict, null, 2));
    process.exit(verdict.ok ? 0 : 1);
  } else {
    console.error(
      'usage: node tools/desktop-budgets230.cjs budgets|size-limit <webRoot>|size-delta <prev> <curr>',
    );
    process.exit(2);
  }
}

module.exports = {
  DESKTOP_BUDGETS,
  minSamplesFor,
  percentile,
  budgetVerdict,
  sizeDelta,
  parseLimit,
  checkSizeLimit,
  byId,
  validateDesktopBudgets,
};
