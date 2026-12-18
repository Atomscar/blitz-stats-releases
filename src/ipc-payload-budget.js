// ipc-payload-budget.js — вынесено из ipc-validate.js (ratchet \u2264600, IG-230):
// бюджет вложенного IPC-payload (узлы/символы/глубина/ключи) и подпись
// msgLabel для сообщений валидатора. API ipc-validate.js не меняется.
const { hasForbiddenChar } = require('./settings-validate.js');
// ПEN1/2-230: подпись в сообщении — не сырой ввод: режется до 80
// кодовых точек, control/bidi/newline -> пробел (log injection, 100k ключ).
function msgLabel(v) {
  // JB05/LQ03-230: null-proto/бросающий/stateful toString — один
  // snapshot String(v): повторный вызов мог бросить после первого.
  let text;
  try {
    text = String(v);
  } catch (_e) {
    return '';
  }
  // IG06-230: резать ДО spread — 2M-строка не аллоцирует массив
  // code-point'ов; ASCII-подпись возвращается без посимвольного скана.
  const head = text.slice(0, 80);
  if (/^[\x20-\x7e]*$/.test(head)) return head.trimEnd();
  const map = (ch) => (hasForbiddenChar(ch) || /\s/.test(ch) ? ' ' : ch);
  return [...text.slice(0, 160)].slice(0, 80).map(map).join('').trimEnd();
}
const MAX_ARRAY = 5000;
const MAX_OBJECT_KEYS = 200;
const MAX_DEPTH = 8;
const MAX_NODES = 10000; // бюджет узлов вложенного payload
const MAX_PAYLOAD_CHARS = 128 * 1024; // суммарно строки+ключи внутри объекта/массива

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// JZ01-230: JS не даёт bounded-перечисления own-ключей: полный
// getOwnPropertyNames/Symbols по словарю из 200k non-enumerable/
// Symbol-свойств аллоцирует весь список (~1 с) до любого капа.
// Flood виден по времени нативного скана enumerable-ключей
// (легитимный payload ≤200 полей/≤5000 индексов — <0,5 мс, словарь
// на 200k — >10 мс): скан медленнее порога = flood, отказ без
// полного перечисления. Малый объект перечисляется как раньше,
// скрытое свойство по-прежнему ловится (FW02).
// LQ01-230: порог 4 мс пропускал словарь 50k Symbol-свойств (скан
// for-in ~2 мс), и полное перечисление символов платило ~40 мс.
// Легитимный скан (≤200 полей / ≤5000 индексов) — сотые мс, поэтому
// порог 0,5 мс; медленный первый скан подтверждается повторным:
// пауза GC на легитимном payload второй скан не тормозит, словарь
// flood'а тормозит оба. Отказ — до полного перечисления.
const ENUM_SCAN_BUDGET_MS = 0.5;
function enumScanFlooded(scan, budgetMs) {
  const budget = typeof budgetMs === 'number' && budgetMs > 0 ? budgetMs : ENUM_SCAN_BUDGET_MS;
  const t0 = performance.now();
  scan();
  if (performance.now() - t0 <= budget) return false;
  const t1 = performance.now();
  scan();
  return performance.now() - t1 > budget;
}
// ПDO5-230: собственные свойства массива вне индексов (arr.evil=…)
// structuredClone сохраняет, а бюджет по индексам их не видел —
// мегабайт и __proto__-ключи обходили анти-DoS. Неиндексное свойство
// массива в JSON-контракте IPC — отказ целиком.
// Ф51-A (buyer #40): в relaxed push-контракте main->renderer
// поименно допустимы только скалярные метаданные пагинации на
// массиве: total (safe integer >= 0) и truncated (boolean),
// собственные enumerable data-свойства. Производитель теперь
// кладёт их соседними полями (archiveTotal/archiveTruncated),
// но легитимный total на массиве больше не убивает весь state
// и первый рендер. Invoke-путь и всё прочее (evil/__proto__/
// constructor/функции/огромные значения/акцессоры) — отказ.
function arrayExtraPropError(v, maxArray, relaxedMeta) {
  // JB05-230: не-массив — честная ошибка, не throw на null.length.
  if (!Array.isArray(v)) return 'ожидался массив в payload';
  const cap = typeof maxArray === 'number' && maxArray > 0 ? maxArray : MAX_ARRAY;
  if (v.length > cap) return 'массив длиннее ' + cap;
  // JZ01/LQ01: нативный скан словаря, результат не нужен. A15: бюджет
  // масштабируется длиной — легитимный массив на пороге 5000 под
  // параллельной нагрузкой gates не должен считаться flood'ом.
  if (enumScanFlooded(() => Object.keys(v), Math.max(ENUM_SCAN_BUDGET_MS, v.length / 1000)))
    return 'лишнее свойство массива в payload';
  // FW02-230: Symbol-свойства массива бюджет тоже не видел.
  if (Object.getOwnPropertySymbols(v).length) return 'лишнее свойство массива в payload';
  for (const k of Object.getOwnPropertyNames(v)) {
    if (k === 'length') continue;
    if (/^(0|[1-9]\d*)$/.test(k) && +k < v.length) continue;
    if (relaxedMeta && (k === 'total' || k === 'truncated')) {
      const desc = Object.getOwnPropertyDescriptor(v, k);
      const val = desc && !desc.get && !desc.set ? desc.value : undefined;
      const okMeta =
        desc &&
        desc.enumerable === true &&
        (k === 'total' ? Number.isSafeInteger(val) && val >= 0 : typeof val === 'boolean');
      if (okMeta) continue;
    }
    return 'лишнее свойство массива в payload: ' + msgLabel(k);
  }
  return null;
}
// Итеративный обход с жёстким бюджетом: считает узлы, суммарную длину
// строк и ключей, глубину, длину массивов и число полей — на ВСЁМ
// payload, без срезов «первые 100/200». Бюджет исчерпан — ранний отказ,
// поэтому ветвящаяся структура не превращается в DoS main-процесса, а
// цикл упирается в глубину/бюджет, а не в бесконечный обход.
const MAX_KEY_CHARS = 512; // IG10-230: per-key cap, не только суммарный бюджет
const FORBIDDEN_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  // IG09-230: акцессорные ключи прототипа — та же семья, что __proto__.
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);
// opts.strictJson (save-settings): IG11-230 — sparse-дыры и undefined-
// поля не проходят (JSON их молча превращает в null/drop, обработчик
// видел бы не то, что прислали); opts.rejectDotKeys: IG09 — dot-path
// ключ настройки не должен адресовать вложенное поле store.
// LQ02-230: контракт валидатора — строка ошибки, не throw: бросающий
// getter поля/Proxy ownKeys/opts.strictJson деградируют в отказ payload.
function payloadBudgetError(root, opts) {
  try {
    return payloadBudgetErrorInner(root, opts);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return 'несериализуемое значение в payload';
  }
}
function payloadBudgetErrorInner(root, opts) {
  const strictJson = !!opts?.strictJson;
  // П26DR-SP01: push-state main->renderer — свой контракт, не бюджет
  // invoke-аргументов: потолки под реальный размер ветерана, неконечные
  // числа и запрещённые символы/ключи внутри state broadcast не убивают
  // (main генерирует payload сам; invoke-путь остаётся строгим).
  const lim = {
    nodes: opts?.maxNodes || MAX_NODES,
    chars: opts?.maxChars || MAX_PAYLOAD_CHARS,
    depth: opts?.maxDepth || MAX_DEPTH,
    keys: opts?.maxKeys || MAX_OBJECT_KEYS,
    array: opts?.maxArray || MAX_ARRAY,
  };
  const relaxed = !!opts?.relaxed;
  // JB03-230: strictJson undefined-root — не JSON-значение.
  if (strictJson && root === undefined) return 'undefined в payload';
  const rejectDotKeys = !!opts?.rejectDotKeys;
  let nodes = 0;
  let chars = 0;
  const stack = [[root, 0]];
  while (stack.length) {
    const [v, depth] = stack.pop();
    nodes += 1;
    if (nodes > lim.nodes) return 'слишком большой объект (бюджет узлов)';
    if (depth > lim.depth) return 'слишком глубокий объект';
    if (typeof v === 'string') {
      chars += v.length;
      if (chars > lim.chars) return 'слишком большой объект (бюджет размера)';
      if (!relaxed && v.includes('\0')) return 'строка содержит NUL';
      // FU3-230: вложенная строка — те же запреты, что top-level
      // (bidi/zero-width/control), кроме \r\n\t многострочного текста.
      if (!relaxed && hasForbiddenChar(v.replace(/[\r\n\t]/g, ' ')))
        return 'строка содержит недопустимые символы';
      continue;
    }
    // ПAP-230: вложенные NaN/Infinity бюджет не проходят — обработчик
    // получил бы нечисло там, где ждёт цифру настройки/цели.
    if (!relaxed && typeof v === 'number' && !Number.isFinite(v))
      return 'неконечное число в payload';
    if (Array.isArray(v)) {
      if (v.length > lim.array) return 'массив длиннее ' + lim.array;
      const extra = arrayExtraPropError(v, lim.array, relaxed); // Ф51-A
      if (extra) return extra;
      for (let i = v.length - 1; i >= 0; i--) {
        if (strictJson && !(i in v)) return 'sparse-массив в payload';
        // DH1426D16-ZEB04: accessor-элемент массива — тот же отказ.
        const descA = Object.getOwnPropertyDescriptor(v, i);
        if (descA && (descA.get || descA.set)) return 'несериализуемое значение в payload';
        const item = v[i]; // JB04-230: элемент читается один раз
        if (strictJson && item === undefined) return 'undefined в payload';
        stack.push([item, depth + 1]);
      }
      continue;
    }
    if (isObj(v)) {
      // ПAP-230: payload — JSON-контракт; Uint8Array/Map/Set/Date и
      // прочие не-plain объекты обходили бюджет размера целиком.
      const proto = Object.getPrototypeOf(v);
      // DH1426D16-ZEB03: relaxed push-бюджет тоже не пропускает
      // не-plain значения (Map/ArrayBuffer/Date/Set): их размер
      // бюджет узлов/символов не считает, invoke-путь их отклоняет.
      if (proto !== Object.prototype && proto !== null) return 'несериализуемое значение в payload';
      // FW02-230: non-enumerable/Symbol свойства прятали мегабайт от
      // бюджета (Object.keys их не видит) — JSON-контракт их не несёт.
      // IV04-230: кап полей до скана: for-in с ранним выходом, а не
      // Object.keys по 100k ключей целиком.
      const keys = [];
      let tooMany = false;
      const flooded = enumScanFlooded(
        () => {
          keys.length = 0;
          for (const k in v) {
            if (!Object.hasOwn(v, k)) continue;
            keys.push(k);
            if (keys.length > lim.keys) {
              tooMany = true;
              return;
            }
          }
        },
        Math.max(ENUM_SCAN_BUDGET_MS, lim.keys / 1000),
      );
      if (tooMany) return 'слишком много полей объекта';
      // JZ01/LQ01-230: долгий скан при ≤200 enumerable = словарь
      // скрытых свойств; полное перечисление ниже — отказ до него.
      if (flooded) return 'слишком много полей объекта';
      if (Object.getOwnPropertySymbols(v).length) return 'несериализуемое значение в payload';
      if (Object.getOwnPropertyNames(v).length !== keys.length)
        return 'несериализуемое значение в payload';
      // ПИПК2-230: __proto__/constructor/prototype в payload — отказ,
      // а не тихий проход к обработчику (prototype pollution на стыках).
      for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        if (!relaxed && FORBIDDEN_KEYS.has(k)) return 'запрещённый ключ в payload: ' + k;
        if (k.length > MAX_KEY_CHARS) return 'слишком длинный ключ в payload';
        // JB02/FU3-230: ключ с NUL/newline/bidi — log/store injection.
        if (!relaxed && hasForbiddenChar(k)) return 'недопустимый ключ в payload: ' + msgLabel(k);
        if (rejectDotKeys && k.includes('.')) return 'dot-path ключ в payload: ' + msgLabel(k);
        chars += k.length;
        if (chars > lim.chars) return 'слишком большой объект (бюджет размера)';
        // DH1426D16-ZEB04: accessor-поле меняется между валидацией и
        // обработчиком — JSON-контракт IPC его не несёт, отказ целиком.
        const desc = Object.getOwnPropertyDescriptor(v, k);
        if (desc && (desc.get || desc.set)) return 'несериализуемое значение в payload';
        const item = v[k]; // JB04-230: getter читается один раз (snapshot)
        if (strictJson && item === undefined) return 'undefined-поле в payload: ' + msgLabel(k);
        stack.push([item, depth + 1]);
      }
    }
    // числа/boolean/null/undefined — лист; BigInt/функции через IPC не
    // сериализуются, но если пришли напрямую — это битый payload.
    if (typeof v === 'bigint' || typeof v === 'function' || typeof v === 'symbol') {
      return 'несериализуемое значение в payload';
    }
  }
  return null;
}

// JZ01-230: прогрев скана на загрузке — первый легитимный payload
// не платит JIT-компиляцией внутри замеряемого окна порога.
payloadBudgetError({ a: [1, { b: 'x' }] });
// IG12-230: exports заморожен, как у ipc-specs/ipc-validate.
module.exports = Object.freeze({
  msgLabel,
  isObj,
  arrayExtraPropError,
  payloadBudgetError,
  MAX_ARRAY,
  MAX_NODES,
  MAX_PAYLOAD_CHARS,
});
