// Фаза 25, фронт BQ: безопасные детекторы процесса своим кодом, без зависимостей.
// Покрывает находки №1490 (fingerprint-дедуп), №1499 (дифференциальный
// пересчёт), №1500 (квалификация гейта по хэшу), proof-формат seeded
// positive/negative дважды (раунд DA1906), parse-гейт vm.Script (№1270)
// и языковой гейт отчётов (русский; польский только цитаты/идентификаторы).
// Код не выполняется: vm.Script только компилирует. Наружу ничего не уходит.
'use strict';
const vm = require('node:vm');
const crypto = require('node:crypto');

// --- Parse-гейт: inline-скрипты HTML и JS-исходники, только компиляция ---
function extractInlineScripts(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let m = re.exec(html);
  while (m !== null) {
    const attrs = m[1] || '';
    const type = (attrs.match(/type\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    const isJs =
      type === '' ||
      /^(?:text|application)\/(?:java|ecma)script$/i.test(type) ||
      type.toLowerCase() === 'module';
    if (isJs && !/\bsrc\s*=/i.test(attrs) && m[2].trim() !== '') {
      const lineOffset = html.slice(0, m.index).split('\n').length - 1;
      out.push({ code: m[2], lineOffset, module: type.toLowerCase() === 'module' });
    }
    m = re.exec(html);
  }
  return out;
}

function parseGateCode(code, filename) {
  try {
    // Только компиляция, не выполнение: ловит синтаксис, не логику.
    new vm.Script(String(code), { filename: filename || 'inline.js' });
    return { ok: true, filename: filename || 'inline.js' };
  } catch (e) {
    return { ok: false, filename: filename || 'inline.js', error: String(e && e.message) };
  }
}

function parseGateHtml(html, filename) {
  const scripts = extractInlineScripts(String(html));
  const failures = [];
  scripts.forEach((s, i) => {
    // Модульный синтаксис обычным Script не компилируется: честно помечаем,
    // а не ослабляем гейт молча и не красим чужой валидный модуль.
    if (s.module) {
      failures.push({ index: i, error: 'module-скрипт: нужен отдельный парсер, не vm.Script' });
      return;
    }
    try {
      new vm.Script(s.code, { filename: filename || 'index.html', lineOffset: s.lineOffset });
    } catch (e) {
      failures.push({ index: i, lineOffset: s.lineOffset, error: String(e && e.message) });
    }
  });
  return { ok: failures.length === 0, scripts: scripts.length, failures };
}

// --- Языковой гейт: польская проза в отчёте красная, цитаты/код/URL — нет ---
const POLISH_CHARS = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/;
const POLISH_WORDS =
  /\b(?:nie|jest|oraz|tylko|przez|przy|dla|jak|tak|ale|czy|już|też|bardzo|raport|naprawiono|sprawdzono|błąd|błędy|pakiet|pakiety|otwarte|zamknięte|zielone|czerwone|wynik|wyniki|uwaga|zmiana|zmiany|należy|można|trzeba|wszystkie|każdy|żaden)\b/i;

function languageGate(text) {
  const failures = [];
  String(text)
    .split('\n')
    .forEach((raw, i) => {
      let line = raw.replace(/`[^`]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ');
      // Дословная цитата в кавычках-ёлочках разрешена стоящим правилом.
      line = line.replace(/«[^»]*»/g, ' ');
      if (POLISH_CHARS.test(line) || POLISH_WORDS.test(line)) {
        failures.push({ line: i + 1, text: raw.trim().slice(0, 160) });
      }
    });
  return { ok: failures.length === 0, failures };
}

// --- Дедуп учёта №1490: fingerprint перестановки слов и регистра ---
function fingerprint(text) {
  const tokens = String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort();
  return crypto.createHash('sha256').update(tokens.join(' ')).digest('hex').slice(0, 16);
}

function dedupAccounting(lines) {
  const seen = new Map();
  const duplicates = [];
  lines.forEach((line, i) => {
    const key = fingerprint(line);
    if (seen.has(key)) duplicates.push({ first: seen.get(key), again: i, key });
    else seen.set(key, i);
  });
  return { ok: duplicates.length === 0, unique: seen.size, duplicates };
}

// --- Дифференциальный пересчёт №1499: два независимых парсера очереди ---
function recountQueue(text) {
  const lines = String(text).split('\n');
  let closedA = 0;
  let openA = 0;
  for (const l of lines) {
    if (/^- \[x\] /.test(l)) closedA += 1;
    else if (/^- \[ \] /.test(l)) openA += 1;
  }
  let closedB = 0;
  let openB = 0;
  for (const l of lines) {
    const parts = l.split('] ');
    if (l.startsWith('- [') && parts.length > 1) {
      if (l[3] === 'x') closedB += 1;
      else if (l[3] === ' ') openB += 1;
    }
  }
  const agree = closedA === closedB && openA === openB;
  return { ok: agree, closed: closedA, open: openA, closedB, openB };
}

// --- Proof-формат: seeded positive и negative, каждый дважды ---
function proofFormat(record) {
  const r = record || {};
  const problems = [];
  const runs = Array.isArray(r.positiveRuns) ? r.positiveRuns : [];
  if (runs.length !== 2) problems.push('positive: нужно ровно 2 прогона');
  runs.forEach((run, i) => {
    if (!run || run.exit !== 0) problems.push(`positive[${i}]: exit не 0`);
    if (!run || !(run.pass > 0) || run.fail !== 0)
      problems.push(`positive[${i}]: не PASS>0 FAIL=0`);
    if (!run || run.stderr !== '') problems.push(`positive[${i}]: stderr не пуст`);
  });
  if (runs.length === 2 && runs[0].output !== runs[1].output) {
    problems.push('positive: diff выводов не пуст');
  }
  const neg = Array.isArray(r.negativeRuns) ? r.negativeRuns : [];
  if (neg.length !== 2) problems.push('negative: нужно ровно 2 seeded прогона');
  neg.forEach((run, i) => {
    if (!run || run.exit === 0) problems.push(`negative[${i}]: seeded обязан быть красным`);
    if (!run || !(run.fail > 0)) problems.push(`negative[${i}]: seeded без FAIL`);
  });
  if (neg.length === 2 && neg[0].output !== neg[1].output) {
    problems.push('negative: diff выводов не пуст');
  }
  return { ok: problems.length === 0, problems };
}

// --- Квалификация гейта №1500: изменился код гейта — квалификация истекла ---
function gateHash(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

function qualificationValid(qualification, currentCode) {
  if (!qualification || typeof qualification.hash !== 'string') return false;
  return qualification.hash === gateHash(currentCode);
}

module.exports = {
  extractInlineScripts,
  parseGateCode,
  parseGateHtml,
  languageGate,
  fingerprint,
  dedupAccounting,
  recountQueue,
  proofFormat,
  gateHash,
  qualificationValid,
};
