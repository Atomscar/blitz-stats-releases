// stability-checksum.js — 2.3.0, распил порция 14: п.37 checksum
// снапшотов/store (stableStringify/checksumOf/withChecksum/
// serializeWithChecksum/verifyChecksum) вынесен дословно из
// stability.js (1218 строк при baseline 1033) ради ratchet ≤600,
// без изменения поведения. Одним новым модулем 1218 строк в оба
// ≤600 не влезали, поэтому порция 14 — два новых модуля (этот и
// stability-core.js); stability.js реэкспортирует публичный API
const { STABLE_MAX_DEPTH, canonicalJson, canonicalJsonLegacy, collectWeird } =
  require('./stability-checksum-core230.js');
// прежним (===). Общие хелперы — из stability-core.js.
const crypto = require('node:crypto');
const { safeGetStab, safeStringStab } = require('./stability-core.js');

// ---------- п.37: checksum снапшотов/store ----------
// Канонический JSON (ключи сортируются рекурсивно) + SHA-256. Проверка
// отличает «нет checksum» (старый файл, legacy) от «checksum не сошлась»
// (порча) — вызывающий решает: legacy принимать, порчу — из .bak.
// EK07-230: замыкания с одинаковым исходником различаются только
// идентичностью — стабильный в процессе id на функцию.
const FUNCTION_IDS = new WeakMap();
let functionIdSeq = 0;
const SYMBOL_IDS = new WeakMap(); /* DH0949D16-ZAJ01 слабый реестр, как функции/прототипы */
let symbolIdSeq = 0;
// HI09-230: прототип класса — часть значения: Foo{a:1} != {a:1} !=
// null-proto{a:1}; идентичность прототипа, как у функций (EK07).
const PROTO_IDS = new WeakMap();
let protoIdSeq = 0;
function stableStringify(value) {
  // 2.2.9 (ПСТАБ): не-JSON значения кодируются голыми токенами, которых
  // JSON-значение дать не может: [undefined] != [], NaN != null,
  // Infinity/-0/bigint различимы. Для обычных JSON-данных кодировка
  // байт-в-байт прежняя — checksum существующих store не ломается.
  const encode = (v, ancestors, depth) => {
    // HI11-230: патологическая глубина — честный TypeError, не RangeError
    // переполнения стека посреди сохранения store.
    if (depth > STABLE_MAX_DEPTH)
      throw new TypeError('stableStringify: слишком глубокая вложенность');
    if (v === undefined) return 'undefined';
    if (typeof v === 'number') {
      if (Number.isNaN(v)) return 'NaN';
      if (v === Infinity) return 'Infinity';
      if (v === -Infinity) return '-Infinity';
      if (Object.is(v, -0)) return '-0';
      return JSON.stringify(v);
    }
    if (typeof v === 'bigint') return String(v) + 'n';
    if (typeof v === 'function') {
      if (!FUNCTION_IDS.has(v)) FUNCTION_IDS.set(v, ++functionIdSeq);
      return 'function#' + FUNCTION_IDS.get(v) + '(' + String(v) + ')';
    }
    if (typeof v === 'symbol') {
      // DZ17: разные символы не сталкиваются в checksum. Зарегистрированный
      // символ в WeakMap ключом быть не может — его идентичность и есть ключ.
      const regKey = Symbol.keyFor(v);
      if (regKey !== undefined) return 'symbol@(' + regKey + ')';
      if (!SYMBOL_IDS.has(v)) SYMBOL_IDS.set(v, ++symbolIdSeq);
      return 'symbol#' + SYMBOL_IDS.get(v) + '(' + String(v.description || '') + ')';
    }
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (v instanceof Date) return 'Date(' + v.getTime() + ')';
    // DE14: Uint8Array/Buffer/DataView — не обычный объект {0:1,1:2}.
    if (ArrayBuffer.isView(v)) {
      const bytes =
        v instanceof DataView
          ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength)
          : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      const name = Buffer.isBuffer(v) ? 'Buffer' : v.constructor.name;
      return name + '[' + [...bytes].join(',') + ']';
    }
    if (v instanceof ArrayBuffer) {
      return 'ArrayBuffer[' + [...new Uint8Array(v)].join(',') + ']';
    }
    // AM19: RegExp не равен {}.
    // FW06-230: lastIndex — часть состояния, разные состояния не равны.
    if (v instanceof RegExp) return 'RegExp(' + v.source + '/' + v.flags + '@' + v.lastIndex + ')';
    // FD13: обёртки примитивов — не {} и не сам примитив.
    if (v instanceof Number) return 'Number(' + encode(v.valueOf(), ancestors, depth + 1) + ')';
    if (v instanceof String) return 'String(' + JSON.stringify(v.valueOf()) + ')';
    if (v instanceof Boolean) return 'Boolean(' + v.valueOf() + ')';
    // CI18: Error не равен {} и другой Error с иным сообщением.
    // EK07-230: cause кодируется рекурсивно (цикл cause — Circular).
    if (v instanceof Error) {
      if (ancestors.has(v)) return 'Circular';
      ancestors.add(v);
      try {
        let causeRaw;
        let hasCause = false;
        try {
          hasCause = 'cause' in v;
          causeRaw = hasCause ? v.cause : undefined;
        } catch {
          hasCause = true;
          causeRaw = undefined;
        }
        const cause = hasCause ? ',cause=' + encode(causeRaw, ancestors, depth + 1) : '';
        // FW06-230: собственные поля ошибки (code и т.п.) различают её.
        const extra = Object.keys(v)
          .filter((k) => k !== 'cause')
          .sort()
          .map(
            (k) => ',' + JSON.stringify(k) + '=' + encode(safeGetStab(v, k), ancestors, depth + 1),
          )
          .join('');
        // JO19-230: бросающие getter'ы name/message — не throw из
        // чистой функции, а честный placeholder в кодировке.
        const errName = safeStringStab(safeGetStab(v, 'name'), '<unreadable>');
        const errMsg = safeStringStab(safeGetStab(v, 'message'), '<unreadable>');
        return 'Error(' + errName + ':' + errMsg + cause + extra + ')';
      } finally {
        ancestors.delete(v);
      }
    }
    if (ancestors.has(v)) return 'Circular';
    // ПСЕТЬ230: Map/Set не равны {} — кодируем содержимое с типом.
    if (v instanceof Map) {
      ancestors.add(v);
      try {
        const parts = [...v.entries()]
          .map(
            ([k, val]) =>
              encode(k, ancestors, depth + 1) + '=>' + encode(val, ancestors, depth + 1),
          )
          .sort();
        return 'Map{' + parts.join(',') + '}';
      } finally {
        ancestors.delete(v);
      }
    }
    if (v instanceof Set) {
      ancestors.add(v);
      try {
        const parts = [...v.values()].map((val) => encode(val, ancestors, depth + 1)).sort();
        return 'Set{' + parts.join(',') + '}';
      } finally {
        ancestors.delete(v);
      }
    }
    ancestors.add(v);
    try {
      // HI09-230: не-enumerable и symbol-ключи — часть значения, а не
      // невидимка: {a:1}+hidden != {a:1}. Обычный JSON-объект тега не
      // получает — кодировка существующих checksum не меняется.
      const extraTag = () => {
        const parts = [];
        let names = [];
        let syms = [];
        try {
          names = Object.getOwnPropertyNames(v);
        } catch {
          names = [];
        }
        try {
          syms = Object.getOwnPropertySymbols(v);
        } catch {
          syms = [];
        }
        for (const k of names.sort()) {
          if (Array.isArray(v) && k === 'length') continue; // служебный, не данные
          let desc = null;
          try {
            desc = Object.getOwnPropertyDescriptor(v, k);
          } catch {
            desc = null;
          }
          if (desc && !desc.enumerable)
            parts.push(
              'hidden:' + JSON.stringify(k) + '=' + encode(safeGetStab(v, k), ancestors, depth + 1),
            );
        }
        for (const sym of syms) {
          const regKey = Symbol.keyFor(sym);
          if (regKey === undefined && !SYMBOL_IDS.has(sym)) SYMBOL_IDS.set(sym, ++symbolIdSeq);
          parts.push(
            (regKey !== undefined ? 'symbol@(' + regKey + ')' : 'symbol#' + SYMBOL_IDS.get(sym)) +
              '=' +
              encode(safeGetStab(v, sym), ancestors, depth + 1),
          );
        }
        return parts.length ? '<' + parts.join(',') + '>' : '';
      };
      if (Array.isArray(v)) {
        const parts = [];
        for (let i = 0; i < v.length; i += 1) {
          parts.push(i in v ? encode(safeGetStab(v, i), ancestors, depth + 1) : 'hole');
        }
        // FW06-230: лишние свойства массива (arr.evil) — часть значения.
        const extra = Object.keys(v)
          .filter((k) => !(/^(0|[1-9]\d*)$/.test(k) && Number(k) < v.length))
          .sort()
          .map((k) => JSON.stringify(k) + ':' + encode(safeGetStab(v, k), ancestors, depth + 1));
        return (
          '[' +
          parts.join(',') +
          ']' +
          (extra.length ? '{' + extra.join(',') + '}' : '') +
          extraTag()
        );
      }
      const keys = Object.keys(v).sort();
      const parts = [];
      for (const k of keys) {
        parts.push(JSON.stringify(k) + ':' + encode(safeGetStab(v, k), ancestors, depth + 1));
      }
      // HI09-230: класс/null-proto не равны plain-объекту с теми же полями.
      let protoTag = '';
      const proto = Object.getPrototypeOf(v);
      if (proto === null) protoTag = '<proto:null>';
      else if (proto !== Object.prototype) {
        if (!PROTO_IDS.has(proto)) PROTO_IDS.set(proto, ++protoIdSeq);
        const ctorName = safeStringStab(safeGetStab(safeGetStab(proto, 'constructor'), 'name'));
        protoTag = '<proto:' + ctorName + '#' + PROTO_IDS.get(proto) + '>';
      }
      return '{' + parts.join(',') + '}' + protoTag + extraTag();
    } finally {
      ancestors.delete(v);
    }
  };
  return encode(value, new Set(), 0);
}

function checksumOf(value) {
  return crypto.createHash('sha256').update(stableStringify(value), 'utf8').digest('hex');
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}
function checksumV2(copy) {
  const canonical = canonicalJson(copy);
  if (canonical !== null) return 'v2:' + sha256Text(canonical);
  const weird = collectWeird(copy);
  if (weird.entries.length && !weird.unmappable) {
    const map = Buffer.from(JSON.stringify(weird.entries), 'utf8').toString('base64url');
    return 'v2:' + sha256Text(stableStringify(copy)) + ':w' + map;
  }
  return 'v2:' + sha256Text(stableStringify(copy));
}
// FW07-230: копия с сохранением собственного __proto__ как ключа
// (Object.assign ставил прототип и терял ключ из checksum/файла).
function copyOwnStab(obj) {
  const copy = {};
  for (const k of Object.keys(obj)) {
    // HI05-230: собственный toJSON-функция подменял весь JSON формы
    // файла ('hello' без _checksum); в файл функции всё равно не
    // пишутся — копия для JSON её не несёт.
    if (k === 'toJSON' && typeof safeGetStab(obj, k) === 'function') continue;
    Object.defineProperty(copy, k, {
      value: safeGetStab(obj, k),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return copy;
}
function withChecksum(obj) {
  // DE24: массив молча не превращаем в объект — возвращаем массив
  // с _checksum; примитив/null — честная ошибка.
  if (Array.isArray(obj)) {
    const arr = obj.slice();
    // HI10-230: собственные свойства массива (arr.extra) slice терял.
    let descs = {};
    try {
      descs = Object.getOwnPropertyDescriptors(obj);
    } catch {
      descs = {};
    }
    let hasExtra = false;
    for (const k of Object.keys(descs)) {
      if (k === 'length' || k === '_checksum') continue;
      if (/^(0|[1-9]\d*)$/.test(k) && Number(k) < obj.length) continue;
      hasExtra = true;
      try {
        Object.defineProperty(arr, k, descs[k]);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    // JSON-форма массива extra не видит: checksum с extra считается
    // от канонической формы, где extra различим (stableStringify).
    arr._checksum = hasExtra
      ? 'v2:' + crypto.createHash('sha256').update(stableStringify(arr), 'utf8').digest('hex')
      : checksumV2(arr);
    return arr;
  }
  if (!obj || typeof obj !== 'object') {
    throw new TypeError('withChecksum: нужен объект, не примитив');
  }
  const copy = copyOwnStab(obj);
  delete copy._checksum;
  copy._checksum = checksumV2(copy);
  return copy;
}

// ПРЕЗ-230: сериализация с checksum одним проходом JSON.stringify,
// _checksum вставляется последним ключом.
function serializeWithChecksum(obj) {
  // EK01-230: не-объект не превращаем в объект через Object.assign:
  // массив/null/строка/число/bool — как есть, остальное — ошибка.
  if (Array.isArray(obj)) {
    // EK01/JX24-230: массив остаётся массивом в JSON (не объектом-
    // обёрткой), checksum едет последним элементом-маркером;
    // verifyChecksum маркер узнаёт и проверяет остальные элементы.
    try {
      // U02-230: один компактный JSON + sha256 тела файла. Раньше
      // canonical-обход store (~8× JSON) плюс второй внутри
      // checksumV2 на каждое сохранение. Хэш точного тела verify
      // принимает кандидатом JSON-формы; canonical-инвариантность
      // к перестановке ключей остаётся у withChecksum (JX26), а
      // файл store пишет и читает само приложение.
      const itemsJson = JSON.stringify(obj);
      const checksum = 'v2:' + sha256Text(itemsJson);
      const marker = '{"_checksum":' + JSON.stringify(checksum) + '}';
      return itemsJson === '[]' ? '[' + marker + ']' : itemsJson.slice(0, -1) + ',' + marker + ']';
    } catch (e) {
      // HI11-230: глубокий массив — честный TypeError, не RangeError.
      if (e instanceof RangeError)
        throw new TypeError('serializeWithChecksum: слишком глубокая вложенность');
      throw e;
    }
  }
  if (obj === null || ['string', 'number', 'boolean'].includes(typeof obj)) {
    return JSON.stringify(obj);
  }
  if (!obj || typeof obj !== 'object')
    throw new TypeError('serializeWithChecksum: нужен объект, не примитив');
  // FW07-230: Date/Map/Set и прочие не-plain не превращаются в {}
  // с одинаковой checksum — честная каноническая форма строкой.
  const proto = Object.getPrototypeOf(obj);
  if (proto !== Object.prototype && proto !== null) return JSON.stringify(stableStringify(obj));
  const copy = copyOwnStab(obj);
  delete copy._checksum;
  // U02-230: один компактный JSON + sha256 точного тела файла
  // (см. массивный путь выше). Weird-значения (NaN/undefined/Date/
  // toJSON/скрытые) в тело всё равно попадают только JSON-формой,
  // хэш тела её и защищает; различение weird в памяти — withChecksum.
  // Stringify упал (цикл/BigInt/глубина) — прежний путь withChecksum
  // с честной ошибкой вместо RangeError (HI11).
  let json = null;
  try {
    json = JSON.stringify(copy);
  } catch {
    json = null;
  }
  if (json != null && json[0] !== '{') return json; // DE24: не-объект — как есть
  if (json == null) return JSON.stringify(withChecksum(obj));
  const checksum = 'v2:' + sha256Text(json);
  return json === '{}'
    ? '{"_checksum":"' + checksum + '"}'
    : json.slice(0, -1) + ',"_checksum":"' + checksum + '"}';
}

function clonePlainStab(v, ancestors) {
  if (!v || typeof v !== 'object') return v;
  const proto = Object.getPrototypeOf(v);
  if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) return v;
  if (ancestors.has(v)) return v;
  ancestors.add(v);
  try {
    if (Array.isArray(v)) return v.map((x) => clonePlainStab(x, ancestors));
    const out = {};
    for (const k of Object.keys(v)) {
      Object.defineProperty(out, k, {
        value: clonePlainStab(safeGetStab(v, k), ancestors),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    ancestors.delete(v);
  }
}
function verifyWeirdChecksum(copy, expected) {
  const m = expected.match(/^v2:([0-9a-f]{64}):w([A-Za-z0-9_-]+)$/);
  if (!m) return false;
  let entries;
  try {
    entries = JSON.parse(Buffer.from(m[2], 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  if (!Array.isArray(entries) || entries.length > 1000) return false;
  const restored = clonePlainStab(copy, new Set());
  const values = {
    NaN: NaN,
    Infinity: Infinity,
    '-Infinity': -Infinity,
    '-0': -0,
    undefined: undefined,
  };
  for (const entry of entries) {
    if (!Array.isArray(entry) || !Array.isArray(entry[0]) || !Object.hasOwn(values, entry[1]))
      return false;
    const path = entry[0];
    const kind = entry[1];
    if (!path.length) return false;
    let parent = restored;
    for (let i = 0; i < path.length - 1; i++) {
      parent = parent != null ? parent[path[i]] : null;
      if (!parent || typeof parent !== 'object') return false;
    }
    const key = path[path.length - 1];
    const current = parent[key];
    // Значение в файле обязано быть JSON-формой weird (или самим
    // weird при проверке в памяти), иначе это порча, не roundtrip.
    const okCurrent =
      kind === 'undefined'
        ? Array.isArray(parent)
          ? current === null || current === undefined
          : !Object.hasOwn(parent, key) || current === undefined
        : kind === '-0'
          ? current === 0
          : current === null || Object.is(current, values[kind]);
    if (!okCurrent) return false;
    Object.defineProperty(parent, key, {
      value: values[kind],
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  try {
    return sha256Text(stableStringify(restored)) === m[1];
  } catch {
    return false;
  }
}
function webChecksumZIS(obj) {
  /* DH2114D16-ZIS05 __checksum web: cyrb53 по канону web, исключён только верхний __checksum */
  let budget = 2000000;
  const ancestors = new Set();
  const enc = (v, depth, top) => {
    if (depth > STABLE_MAX_DEPTH || --budget < 0) return null;
    if (v === null) return 'null';
    const t = typeof v;
    if (t === 'number')
      return Number.isFinite(v)
        ? JSON.stringify(v)
        : '{"__nonFinite230":' + JSON.stringify(String(v)) + '}';
    if (t === 'string' || t === 'boolean') return JSON.stringify(v);
    if (t !== 'object') return 'null';
    if (ancestors.has(v)) return null;
    ancestors.add(v);
    try {
      if (Array.isArray(v)) {
        const parts = [];
        for (let i = 0; i < v.length; i++) {
          const x = safeGetStab(v, i);
          const e = enc(
            x === undefined || typeof x === 'function' || typeof x === 'symbol' ? null : x,
            depth + 1,
            false,
          );
          if (e === null) return null;
          parts.push(e);
        }
        return '[' + parts.join(',') + ']';
      }
      const parts = [];
      for (const k of Object.keys(v).sort()) {
        if (top && (k === '__checksum' || k === '_checksum'))
          continue; /* DH2114D16-ZIS05 обе суммы исключают оба поля */
        const x = safeGetStab(v, k);
        if (x === undefined || typeof x === 'function' || typeof x === 'symbol') continue;
        const e = enc(x, depth + 1, false);
        if (e === null) return null;
        parts.push(JSON.stringify(k) + ':' + e);
      }
      return '{' + parts.join(',') + '}';
    } finally {
      ancestors.delete(v);
    }
  };
  const s = enc(obj, 0, true);
  if (s === null) return null;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (
    'c53:' + (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
  );
}
function verifyChecksum(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, reason: 'not-object' };
  if (!Array.isArray(obj) && Object.hasOwn(obj, '__checksum')) {
    /* DH2114D16-ZIS05 web-сумма проверяется, обе суммы обязаны сойтись */
    let webOk = false;
    try {
      webOk = typeof obj.__checksum === 'string' && obj.__checksum === webChecksumZIS(obj);
    } catch {
      webOk = false;
    }
    if (!webOk) return { ok: false, reason: 'mismatch' };
    if (!Object.hasOwn(obj, '_checksum')) return { ok: true, reason: null };
  }
  // JX25-230: _checksum обязан быть собственным; унаследованный —
  // не поле файла, а подмена через прототип.
  let checksumRaw;
  let arrayMarker = false;
  try {
    if (!Object.hasOwn(obj, '_checksum')) {
      // EK01-230: JSON-форма массива — маркер {_checksum} последним
      // элементом (свойство массива в JSON не выживает).
      const last = Array.isArray(obj) && obj.length ? obj[obj.length - 1] : null;
      if (
        last &&
        typeof last === 'object' &&
        !Array.isArray(last) &&
        Object.keys(last).length === 1 &&
        typeof last._checksum === 'string'
      ) {
        arrayMarker = true;
        checksumRaw = last._checksum;
      } else {
        return { ok: false, reason: '_checksum' in obj ? 'mismatch' : 'legacy' };
      }
    } else checksumRaw = obj._checksum;
  } catch {
    return { ok: false, reason: 'mismatch' };
  }
  if (typeof checksumRaw !== 'string' || !checksumRaw) return { ok: false, reason: 'mismatch' };
  const expected = checksumRaw;
  let copy;
  try {
    if (Array.isArray(obj)) {
      // JX24-230: массив с _checksum проверяется как массив.
      copy = arrayMarker ? obj.slice(0, -1) : obj.slice();
      const descs = Object.getOwnPropertyDescriptors(obj);
      for (const k of Object.keys(descs)) {
        if (k === 'length' || k === '_checksum') continue;
        if (/^(0|[1-9]\d*)$/.test(k) && Number(k) < obj.length) continue;
        Object.defineProperty(copy, k, descs[k]);
      }
    } else {
      copy = copyOwnStab(obj);
      delete copy._checksum;
      if (Object.hasOwn(obj, '__checksum'))
        delete copy.__checksum; /* DH2114D16-ZIS05 web-сумма уже проверена отдельно, порядок записи не важен */
    }
  } catch {
    return { ok: false, reason: 'mismatch' };
  }
  if (!expected.startsWith('v2:')) {
    let actual = null;
    try {
      actual = checksumOf(copy);
    } catch {
      actual = null;
    }
    return actual === expected ? { ok: true, reason: null } : { ok: false, reason: 'mismatch' };
  }
  // Кандидаты: канонический/weird (новый), JSON в порядке записи
  // (старые v2-файлы и Date/Map serialize), stable (extra массива).
  const candidates = [];
  try {
    candidates.push(checksumV2(copy));
  } catch (_e) {
    /* mismatch ниже */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  if (candidates.includes(expected) || verifyWeirdChecksum(copy, expected))
    return { ok: true, reason: null };
  try {
    const json = JSON.stringify(copy);
    if (json != null) candidates.push('v2:' + sha256Text(json));
  } catch (_e) {
    /* цикл — не JSON */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  // JX24-230: обёртка serialize массива {items:[...]}.
  if (!Array.isArray(copy) && Object.keys(copy).length === 1 && Array.isArray(copy.items)) {
    try {
      candidates.push(checksumV2(copy.items.slice()));
    } catch (_e) {
      /* mismatch ниже */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  if (candidates.includes(expected)) return { ok: true, reason: null };
  // U02-230: файлы до быстрого canonicalJson — лексикографический
  // порядок целочисленных ключей ("10" перед "2") в хэше.
  try {
    const legacy = canonicalJsonLegacy(copy);
    if (legacy !== null && 'v2:' + sha256Text(legacy) === expected)
      return { ok: true, reason: null };
  } catch (_e) {
    /* битый — mismatch */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  try {
    if ('v2:' + sha256Text(stableStringify(copy)) === expected) return { ok: true, reason: null };
  } catch (_e) {
    /* битый — mismatch */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  if (!Array.isArray(obj) && Object.hasOwn(obj, '__checksum')) {
    /* DH2114D16-ZIS05 exe-сумма могла считаться поверх web-суммы */
    try {
      const copy2 = copyOwnStab(obj);
      delete copy2._checksum;
      const cands2 = [checksumV2(copy2), 'v2:' + sha256Text(JSON.stringify(copy2))];
      const leg2 = canonicalJsonLegacy(copy2);
      if (leg2 !== null) cands2.push('v2:' + sha256Text(leg2));
      if (cands2.includes(expected) || verifyWeirdChecksum(copy2, expected))
        return { ok: true, reason: null };
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  return { ok: false, reason: 'mismatch' };
}

module.exports = Object.freeze({
  stableStringify,
  checksumOf,
  withChecksum,
  serializeWithChecksum,
  verifyChecksum,
});
