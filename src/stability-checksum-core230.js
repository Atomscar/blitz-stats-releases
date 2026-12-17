// stability-checksum-core230.js — 2.3.0 headroom-распил:
// canonicalJson/collectWeird и STABLE_MAX_DEPTH вынесены дословно
// из stability-checksum.js (599 строк) ради запаса ≤560, без
// изменения поведения; родитель импортирует прежними именами.
const { safeGetStab } = require('./stability-core.js');

const STABLE_MAX_DEPTH = 1000;

// KS15-230: скрытые данные (non-enumerable/Symbol/array-extra/toJSON-
// функция/геттер) checksum не видит — такой объект не канонизируется
// (null/unmappable), а не равен тому же без скрытой части.
function hasHiddenData(v, knownKeys) {
  try {
    if (Object.getOwnPropertySymbols(v).length) return true;
    const keys = knownKeys || Object.keys(v);
    // U02-230: число имён против enumerable-ключей ловит
    // non-enumerable без дескриптора на каждое имя; дескрипторы
    // нужны только enumerable-ключам (геттер/toJSON/array-extra).
    if (Object.getOwnPropertyNames(v).length !== keys.length + (Array.isArray(v) ? 1 : 0))
      return true;
    for (const k of keys) {
      const desc = Object.getOwnPropertyDescriptor(v, k);
      if (!desc || !('value' in desc)) return true;
      if (k === 'toJSON' && typeof desc.value === 'function') return true;
      if (Array.isArray(v)) {
        const idx = Number(k);
        if (!Number.isInteger(idx) || idx < 0 || idx >= v.length || String(idx) !== k) return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

// Возвращает копию объекта с _checksum (исходный не трогает).
// JX23/JX26-230: v2 — хэш канонического JSON (ключи сортируются,
// порядок после roundtrip не важен; старые v2 verify принимает
// вторым кандидатом). Weird-примитивы (NaN/Infinity/-0/undefined)
// кодируются путями в суффикс _checksum (:w<base64url>): NaN !=
// null, а целый файл после JSON roundtrip проверяется.
// U02-230: прежняя ручная канонизация (лексикографический порядок
// ключей, включая целочисленные: "10" перед "2"). Остаётся только
// кандидатом verifyChecksum для файлов, записанных до быстрого
// canonicalJson ниже; новые записи её не используют.
function canonicalJsonLegacy(root) {
  const ancestors = new Set();
  // KX12-230: бюджет узлов/байтов — DAG не кодируется экспоненциально.
  let budget = 200000;
  const enc = (v, depth) => {
    if (depth > STABLE_MAX_DEPTH || --budget < 0) return null;
    if (v === null) return 'null';
    const t = typeof v;
    if (t === 'string') {
      budget -= v.length;
      return budget < 0 ? null : JSON.stringify(v);
    }
    if (t === 'boolean') return JSON.stringify(v);
    if (t === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? JSON.stringify(v) : null;
    if (t !== 'object') return null;
    if (ancestors.has(v)) return null;
    const proto = Object.getPrototypeOf(v);
    if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) return null;
    if (hasHiddenData(v)) return null; // KS15-230
    ancestors.add(v);
    try {
      if (Array.isArray(v)) {
        const parts = [];
        for (let i = 0; i < v.length; i++) {
          const e = i in v ? enc(safeGetStab(v, i), depth + 1) : null;
          if (e === null) return null;
          parts.push(e);
        }
        return '[' + parts.join(',') + ']';
      }
      const parts = [];
      for (const k of Object.keys(v).sort()) {
        const e = enc(safeGetStab(v, k), depth + 1);
        if (e === null) return null;
        parts.push(JSON.stringify(k) + ':' + e);
      }
      return '{' + parts.join(',') + '}';
    } finally {
      ancestors.delete(v);
    }
  };
  try {
    return enc(root, 0);
  } catch {
    return null;
  }
}
// U02-230: быстрый canonicalJson на нативном JSON.stringify с
// replacer-ом, сортирующим ключи: ручной обход стоил ~8× JSON на
// store 0,47 МБ, а serializeWithChecksum делал его дважды плюс сам
// JSON. Семантика null та же (KS15 скрытые данные, weird-примитивы,
// цикл, глубина, бюджет KX12); единственное отличие порядка —
// целочисленные ключи идут численно и первыми, как их эмитит
// JSON.stringify ("2" перед "10"), а не лексикографически.
// verifyChecksum принимает legacy-порядок отдельным кандидатом, а
// тело файла теперь сам canonical — старый verify сходится по
// кандидату хэша JSON-формы файла.
const CANONICAL_ABORT = { canonicalAbort: true };
function canonicalJson(root) {
  let budget = 200000;
  const depths = new WeakMap();
  try {
    const out = JSON.stringify(root, function (k, v) {
      if (--budget < 0) throw CANONICAL_ABORT;
      const depth =
        this && typeof this === 'object' ? (depths.get(this) || 0) + (k === '' ? 0 : 1) : 0;
      if (depth > STABLE_MAX_DEPTH) throw CANONICAL_ABORT;
      // toJSON/Date/обёртки: stringify подменил значение до replacer —
      // оригинал в holder (this) не равен v. Родитель уже проверен
      // hasHiddenData (геттеров нет), чтение this[k] безопасно.
      if (this && typeof this === 'object' && this[k] !== v) throw CANONICAL_ABORT;
      if (
        v === undefined ||
        typeof v === 'function' ||
        typeof v === 'symbol' ||
        typeof v === 'bigint'
      )
        throw CANONICAL_ABORT;
      if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0))) throw CANONICAL_ABORT;
      if (typeof v === 'string') {
        budget -= v.length;
        if (budget < 0) throw CANONICAL_ABORT;
        return v;
      }
      if (v && typeof v === 'object') {
        const isArr = Array.isArray(v);
        if (!isArr) {
          const proto = Object.getPrototypeOf(v);
          if (proto !== Object.prototype && proto !== null) throw CANONICAL_ABORT;
        }
        const keys = Object.keys(v);
        if (hasHiddenData(v, keys)) throw CANONICAL_ABORT; // KS15-230
        if (isArr) {
          if (keys.length !== v.length) throw CANONICAL_ABORT; // дыры/extra
          depths.set(v, depth);
          return v;
        }
        let sorted = true;
        for (let i = 1; i < keys.length; i++) {
          if (keys[i - 1] > keys[i]) {
            sorted = false;
            break;
          }
        }
        if (sorted) {
          depths.set(v, depth);
          return v;
        }
        keys.sort();
        // Null-proto: присваивание '__proto__' в обычный объект
        // ставит прототип и теряет собственный ключ из canonical.
        const copy = Object.create(null);
        for (const key of keys) copy[key] = v[key];
        depths.set(copy, depth);
        return copy;
      }
      return v;
    });
    return out === undefined ? null : out;
  } catch {
    return null;
  }
}
function collectWeird(root) {
  const entries = [];
  let unmappable = false;
  const ancestors = new Set();
  const walk = (v, path) => {
    if (entries.length > 1000) {
      unmappable = true;
      return;
    }
    if (v === undefined) {
      entries.push([path, 'undefined']);
      return;
    }
    const t = typeof v;
    if (t === 'number') {
      if (Number.isNaN(v)) entries.push([path, 'NaN']);
      else if (v === Infinity) entries.push([path, 'Infinity']);
      else if (v === -Infinity) entries.push([path, '-Infinity']);
      else if (Object.is(v, -0)) entries.push([path, '-0']);
      return;
    }
    if (t === 'bigint' || t === 'function' || t === 'symbol') {
      unmappable = true;
      return;
    }
    if (!v || t !== 'object') return;
    const proto = Object.getPrototypeOf(v);
    if ((!Array.isArray(v) && proto !== Object.prototype && proto !== null) || ancestors.has(v)) {
      unmappable = true;
      return;
    }
    if (hasHiddenData(v)) unmappable = true; // KS15-230
    ancestors.add(v);
    try {
      if (Array.isArray(v)) {
        for (let i = 0; i < v.length; i++)
          walk(i in v ? safeGetStab(v, i) : undefined, path.concat(i));
      } else {
        for (const k of Object.keys(v)) {
          walk(safeGetStab(v, k), path.concat(k));
        }
      }
    } catch {
      unmappable = true;
    } finally {
      ancestors.delete(v);
    }
  };
  walk(root, []);
  return { entries, unmappable };
}

module.exports = { STABLE_MAX_DEPTH, canonicalJson, canonicalJsonLegacy, collectWeird };
