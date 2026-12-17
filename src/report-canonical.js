// report-canonical.js — вынесено из report-outbox.js (ratchet ≤600):
// каноническая сериализация тела отчёта и idempotency-ключ. API
// report-outbox.js не меняется (реэкспорт).
const crypto = require('node:crypto');
// Каноническая сериализация: ключи сортируются, sentAt исключается на
// верхнем уровне (тот же отчёт, пересобранный позже, — тот же ключ).
// Не-JSON значения (BigInt, функция, symbol, NaN/Infinity, цикл,
// не-plain объект) — null целиком: такой отчёт нельзя честно
// сериализовать, enqueue откажет, а не бросит и не склеит NaN с null.
// ПDO8-230: бюджет узлов/символов — разделяемый DAG {a:dag,b:dag}
// раньше сериализовался 2^depth раз (depth16 — 1,18 МБ, depth20 —
// ~19 МБ). Валидный отчёт <=64 КиБ (MAX_REPORT_BYTES diagnostics),
// бюджет с запасом выше; сверх — null внутри, enqueue честно откажет.
const MAX_CANONICAL_NODES = 10000;
const MAX_CANONICAL_CHARS = 256 * 1024;
// FN05-230: бюджет — длина ЭКРАНИРОВАННОГО JSON, а не сырой строки:
// 100k управляющих символов дают 600k в выводе (\\u0001 = 6 символов).
function escapedLength(s) {
  let n = 2; // кавычки
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22 || c === 0x5c) n += 2;
    else if (c < 0x20) n += c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : 6;
    else if (c >= 0xd800 && c <= 0xdbff) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 2;
        i += 1;
      } else n += 6;
    } else if (c >= 0xdc00 && c <= 0xdfff) n += 6;
    else n += 1;
  }
  return n;
}
function charge(budget, n) {
  budget.chars += n;
  if (budget.chars > MAX_CANONICAL_CHARS) {
    budget.exceeded = true;
    return false;
  }
  return true;
}
function canonicalInner(value, top, seen, depth, budget) {
  // ПBM27: глубокая вложенность — null, а не RangeError.
  if ((depth || 0) > 100) return null;
  budget.nodes += 1;
  if (budget.nodes > MAX_CANONICAL_NODES) {
    budget.exceeded = true;
    return null;
  }
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string' || t === 'boolean') {
    // DH1549-JO08: NFC — один текст в разных формах Unicode, один ключ.
    const norm = t === 'string' ? value.normalize('NFC') : value;
    if (t === 'string' && !charge(budget, escapedLength(norm))) return null;
    return JSON.stringify(norm);
  }
  // ПDO9-230: -0 и 0 — разные тела, idempotency их различает.
  if (t === 'number')
    return Number.isFinite(value) ? (Object.is(value, -0) ? '-0' : JSON.stringify(value)) : null;
  if (t !== 'object') return null; // undefined/bigint/function/symbol
  const stack = seen || new Set();
  if (stack.has(value)) return null; // цикл
  stack.add(value);
  try {
    // FN03/FN04-230: symbol-ключи и не-enumerable свойства молча
    // терялись — разные тела получали один ключ. Честный отказ.
    if (Object.getOwnPropertySymbols(value).length) return null;
    const ownNames = Object.getOwnPropertyNames(value); // IB08-230: один снимок ключей
    // IU04/05-230: кап до скана дескрипторов/ключей: сверх бюджета узлов
    // результат всё равно budget-exceeded (+1: sentAt вне ключа).
    if (ownNames.length > MAX_CANONICAL_NODES - budget.nodes + 1) {
      budget.exceeded = true;
      return null;
    }
    if (Array.isArray(value)) {
      // FN03-230: лишние свойства массива ([1].foo) не сериализуются.
      const names = ownNames;
      if (names.length !== value.length + 1) return null;
      // GQ12-230: не-enumerable элемент массива — как скрытое свойство
      // объекта: отказ, а не молчаливое включение/коллизия с обычным.
      if (Object.keys(value).length !== value.length) return null;
      for (const n of names) {
        if (n === 'length') continue;
        const idx = Number(n);
        if (!Number.isInteger(idx) || idx < 0 || idx >= value.length || String(idx) !== n)
          return null;
      }
      const parts = [];
      for (const v of value) {
        const c = canonicalInner(v, false, stack, (depth || 0) + 1, budget);
        if (c == null) return null;
        parts.push(c);
      }
      // IB08-230: ключи перевернулись во время сериализации — отказ,
      // а не коллизия с другим телом.
      const again = Object.getOwnPropertyNames(value);
      if (again.length !== names.length || again.some((k) => !names.includes(k))) return null;
      return '[' + parts.join(',') + ']';
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return null;
    // GF17-230: non-enumerable sentAt верхнего уровня в ключ не входит
    // и отчёт не отклоняет; прочие скрытые свойства — как раньше, null.
    const enumerable = new Set(
      ownNames.filter((k) => {
        const desc = Object.getOwnPropertyDescriptor(value, k);
        return !!desc && desc.enumerable;
      }),
    );
    const hidden = ownNames.filter((k) => !enumerable.has(k));
    if (hidden.some((k) => !(top && k === 'sentAt'))) return null;
    const rawKeys = [...enumerable].filter((k) => !(top && k === 'sentAt'));
    // DH1549-JO08: ключи тоже NFC; коллизия двух ключей после NFC — отказ.
    const keys = rawKeys.map((k) => k.normalize('NFC')).sort();
    if (new Set(keys).size !== keys.length) return null;
    const byNorm = new Map(rawKeys.map((k) => [k.normalize('NFC'), k]));
    const parts = [];
    for (const k of keys) {
      if (!charge(budget, escapedLength(k) + 2)) return null;
      const c = canonicalInner(value[byNorm.get(k)], false, stack, (depth || 0) + 1, budget);
      if (c == null) return null;
      parts.push(JSON.stringify(k) + ':' + c);
    }
    // IB08-230: Proxy ownKeys flip — снимок ключей не совпал с
    // повторным чтением: честный null вместо canonical({}).
    const again = Object.getOwnPropertyNames(value);
    if (again.length !== ownNames.length || again.some((k) => !ownNames.includes(k))) return null;
    if (Object.getOwnPropertySymbols(value).length) return null;
    return '{' + parts.join(',') + '}';
  } finally {
    stack.delete(value);
  }
}
function canonical(value) {
  // GQ13-230: экспортируемая форма всегда верхнеуровневая (sentAt вне
  // ключа); внутренние top/seen/depth вызывающий подменить не может.
  // FN06-230: бросающий getter/Proxy — null по контракту, не throw.
  try {
    const budget = { nodes: 0, chars: 0, exceeded: false };
    const out = canonicalInner(value, true, null, 0, budget);
    // FN01-230: сверх бюджета — маркер БЕЗ кавычек: каноническая форма
    // любого значения — валидный JSON, такой маркер с ней не коллидирует
    // (в отличие от прежнего '"<canonical-budget-exceeded>"').
    if (out == null && budget.exceeded) return '<canonical-budget-exceeded>';
    if (out == null || out.length > MAX_CANONICAL_CHARS) return null;
    return out;
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return null;
  }
}
function idempotencyKey(report) {
  try {
    // FN02-230: ключ — только у plain-объекта отчёта; null/0/''/[1,2]
    // раньше получали ключ пустого {} и склеивались с ним.
    if (!report || typeof report !== 'object' || Array.isArray(report)) return null;
    const proto = Object.getPrototypeOf(report);
    if (proto !== Object.prototype && proto !== null) return null;
    const body = canonicalInner(report, true, null, 0, { nodes: 0, chars: 0 });
    if (body == null) return null;
    return crypto.createHash('sha256').update(body).digest('hex');
  } catch (_e) {
    return null;
  }
}
module.exports = { canonical, idempotencyKey };
