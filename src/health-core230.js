// health-core230.js — 2.3.0: чистое ядро health230.js (строгие
// хелперы num/setOwn/has/safeGet/copyChecks/validDay/isObj/typeOf и
// п.73 дрейф схемы WG API: schemaFingerprint/wgSchemaDrift), вынесено
// из health230.js (755 строк при baseline 685) дословно ради ratchet
// ≤600 (распил порция 8), без изменения поведения. UMD как родитель:
// в браузере грузится ПЕРЕД health230.js (root.HealthCore230), в Node
// health230.js требует его сам и реэкспортирует schemaFingerprint/
// wgSchemaDrift (===), публичный API health230 прежний.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HealthCore230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function num(v) {
    // ПГ-МАТ230: строгий strictNum — []/' '/'0x5'/true не числа.
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  function setOwn(o, k, v) {
    Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  function has(o, k) {
    return Object.hasOwn(o, k);
  }
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  }
  // ПDI2-230 DI14/DI15: checks — {id: 'ok'|'warn'|'fail'} и только так.
  // Вложенный объект/число/'banana' не пишутся в историю как есть:
  // битый статус проверки — 'fail' (диагностика сломана, а не ok).
  // Копия — новый объект, значения-строки неизменяемы: мутация входа
  // после записи историю не меняет (алиаса нет).
  function copyChecks(checks) {
    const out = {};
    if (checks == null) return out;
    const rank = { ok: 0, warn: 1, fail: 2 };
    const norm = (v) => (v === 'ok' || v === 'warn' || v === 'fail' ? v : 'fail');
    const put = (k, v) => {
      const prev = has(out, k) ? out[k] : null;
      if (prev === null || rank[v] > rank[prev]) setOwn(out, k, v);
    };
    /* DH2326D16-ZKJ03 массивная форма проверок живой диагностики
       ({id,status}) и переполнение капа не теряют fail молча:
       обрезанный хвост — маркер худшего статуса (непросканированный
       остаток — fail), битая форма — fail, а не зелень. */
    if (Array.isArray(checks)) {
      let len = 0;
      try {
        len = Math.min(checks.length >>> 0, 1000000);
      } catch {
        put('__invalid__', 'fail');
        return out;
      }
      const scan = Math.min(len, 10000);
      for (let i = 0; i < scan; i++) {
        const e = safeGet(checks, i);
        if (!isObj(e)) {
          if (i < 1000) put('__invalid_' + i, 'fail');
          else put('__overflow__', 'fail');
          continue;
        }
        const id = safeGet(e, 'id');
        const st = norm(safeGet(e, 'status') != null ? safeGet(e, 'status') : safeGet(e, 'state'));
        if (i < 1000) put(typeof id === 'string' && id ? id.slice(0, 256) : '__anon_' + i, st);
        else put('__overflow__', st === 'ok' ? 'warn' : st);
      }
      if (len > scan) put('__overflow__', 'fail');
      return out;
    }
    if (!isObj(checks)) {
      put('__invalid__', 'fail');
      return out;
    }
    let keys = [];
    try {
      keys = Object.keys(checks);
    } catch {
      put('__invalid__', 'fail');
      return out;
    }
    // FW11-230: копия checks ограничена — 50000 полей в историю не едут.
    for (let i = 0; i < keys.length && i < 10000; i++) {
      const k = keys[i];
      const v = norm(safeGet(checks, k));
      if (i < 1000) put(k, v);
      else put('__overflow__', v === 'ok' ? 'warn' : v); /* DH2326D16-ZKJ03 */
    }
    if (keys.length > 10000) put('__overflow__', 'fail');
    return out;
  }
  const GETTER_THROW = Symbol('getter-throw');
  function safeGetStrict(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return GETTER_THROW;
    }
  }
  function validDay(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const p = s.split('-');
    const d = new Date(Date.UTC(2000, +p[1] - 1, +p[2]));
    d.setUTCFullYear(+p[0]);
    return (
      d.getUTCFullYear() === +p[0] && d.getUTCMonth() === +p[1] - 1 && d.getUTCDate() === +p[2]
    );
  }
  function isObj(v) {
    return v != null && typeof v === 'object' && !Array.isArray(v);
  }
  function typeOf(v) {
    if (v === null) return 'null';
    if (Array.isArray(v)) return 'array';
    return typeof v;
  }
  // ---------- п.73: дрейф схемы WG API ----------
  // baseline: {field: type}; payload: объект ответа (или его data-часть).
  // Пропавшее поле и смена типа — тревога; новое поле — только заметка
  // (WG добавляет поля без поломки), null вместо значения — заметка,
  // если baseline не null: API честно отдаёт null у пустых аккаунтов.
  function schemaFingerprint(payload) {
    if (!isObj(payload)) return null;
    const out = {};
    // ПCG6-230: рекурсивный отпечаток по путям — дрейф вложенного поля
    // (statistics.all.battles number->string) виден, не только верхний.
    // EL15/16/17-230: спускаемся и в массивы (tanks.0.battles), глубина
    // до 10 уровней, бросающий getter/Proxy — null, а не throw; общий
    // кап записей защищает от взрыва на огромных массивах/циклах.
    let entries = 0;
    let broken = false;
    let truncated = false; // GG06 обрезанный отпечаток — null, не ложная тревога дрейфа
    const walk = (obj, prefix, depth) => {
      let keys;
      try {
        keys = Object.keys(obj).sort();
      } catch {
        broken = true;
        return;
      }
      // JU29-230: дыры sparse-массива видны маркером длины (\h<len>):
      // [, ,] не коллидирует с [] и с плотным массивом, а обычный
      // плотный массив отпечаток не меняет (baseline не плывёт).
      if (Array.isArray(obj) && prefix !== null) {
        let indexKeys = 0;
        for (const k of keys) if (/^(0|[1-9]\d*)$/.test(k) && Number(k) < obj.length) indexKeys++;
        if (indexKeys < obj.length) {
          if (entries >= 5000) truncated = true;
          else {
            entries += 1;
            setOwn(out, prefix + '.\\h' + obj.length, 'undefined');
          }
        }
      }
      for (const k of keys) {
        truncated = truncated || entries >= 5000;
        if (broken || truncated) return;
        // FD01: точка/обратный слэш в самом ключе экранируются, иначе
        // плоский ключ 'a.b' маскирует дрейф вложенного a.b.
        // IO18-230: пустой ключ кодируется явно, префикс — null, а не
        // '' (иначе {'':{x}} коллидировал с top-level x).
        const escKey = k === '' ? '\\e' : k.replace(/\\/g, '\\\\').replace(/\./g, '\\.');
        const pathKey = prefix !== null ? prefix + '.' + escKey : escKey;
        const v = safeGetStrict(obj, k);
        if (v === GETTER_THROW) {
          broken = true;
          return;
        }
        entries += 1;
        setOwn(out, pathKey, typeOf(v));
        if ((isObj(v) || Array.isArray(v)) && depth < 10) walk(v, pathKey, depth + 1);
        else if (isObj(v) || Array.isArray(v)) {
          // KX08: непустой объект за глубиной 10 — обрезанный отпечаток
          // (null/неизвестно), а не тихий ok при дрейфе ниже глубины.
          try {
            if (Object.keys(v).length || (Array.isArray(v) && v.length)) truncated = true;
          } catch {
            broken = true;
          }
        }
      }
    };
    walk(payload, null, 0);
    return broken || truncated ? null : out;
  }
  const BASELINE_TYPES = new Set([
    'null',
    'array',
    'object',
    'string',
    'number',
    'boolean',
    'undefined',
    'function',
    'symbol',
    'bigint',
  ]);
  function wgSchemaDrift(baseline, payload) {
    if (!isObj(baseline) || !isObj(payload)) return null;
    // DI07/DI08: baseline валидируется (неизвестный тип — не ложная
    // тревога typeChanged, а null), бросающие getter'ы — null, не throw.
    let baselineKeys;
    let payloadKeys;
    try {
      baselineKeys = Object.keys(baseline);
      payloadKeys = Object.keys(payload);
    } catch {
      return null;
    }
    // JU30-230: огромный baseline/payload — null (неизвестно), а не
    // список missing из 50000 полей; кап как у отпечатка (5000).
    if (baselineKeys.length > 5000 || payloadKeys.length > 5000) return null;
    // DH0106D17-ZLN17: пустой baseline ничего не доказывает.
    if (!baselineKeys.length) return null;
    const baselineType = {};
    for (const k of baselineKeys) {
      const v = safeGetStrict(baseline, k);
      if (v === GETTER_THROW || !BASELINE_TYPES.has(v)) return null;
      setOwn(baselineType, k, v);
    }
    // Baseline с путями сравнивается с плоским отпечатком payload;
    // старый плоский baseline — по-старому, только верхний уровень.
    // IO19-230: плоское поле с точкой в имени ('a.b' как ключ payload)
    // — не путь: точное совпадение ключа payload важнее пути.
    if (baselineKeys.some((k) => k.includes('.'))) {
      const flat = schemaFingerprint(payload);
      if (!flat) return null;
      const missing = [];
      const typeChanged = [];
      const added = [];
      const nulled = [];
      const escapedBaseline = new Set(
        baselineKeys.map((k) => k.replace(/\\/g, '\\\\').replace(/\./g, '\\.')),
      );
      for (const k of baselineKeys) {
        let nowType;
        if (has(payload, k)) {
          const v = safeGetStrict(payload, k);
          if (v === GETTER_THROW) return null;
          nowType = typeOf(v);
          // FD01-230: плоский ключ 'a.b' и вложенный путь a.b есть
          // одновременно — коллизия имён: вложенный дрейф не должен
          // маскироваться плоским значением. Если типы расходятся,
          // решает худший (не совпадающий с baseline).
          if (has(flat, k) && flat[k] !== nowType && flat[k] !== baselineType[k]) nowType = flat[k];
        } else if (has(flat, k)) nowType = flat[k];
        else {
          missing.push(k);
          continue;
        }
        if (nowType === 'null' && baselineType[k] !== 'null') nulled.push(k);
        else if (nowType !== baselineType[k])
          typeChanged.push({ field: k, was: baselineType[k], now: nowType });
      }
      for (const k of Object.keys(flat))
        if (!has(baselineType, k) && !escapedBaseline.has(k)) added.push(k);
      const alarm =
        missing.length > 0 ||
        typeChanged.length > 0 ||
        (nulled.length > 0 &&
          nulled.length === baselineKeys.length); /* DH0106D17-ZLN17 все поля null */
      return {
        ok: !alarm,
        level: alarm ? 'alarm' : added.length || nulled.length ? 'note' : 'ok',
        missing,
        typeChanged,
        added,
        nulled,
      };
    }
    const missing = [];
    const typeChanged = [];
    const added = [];
    const nulled = [];
    for (const k of baselineKeys) {
      if (!has(payload, k)) {
        missing.push(k);
        continue;
      }
      const v = safeGetStrict(payload, k); // DI07
      if (v === GETTER_THROW) return null;
      if (v === null && baselineType[k] !== 'null') nulled.push(k);
      else if (typeOf(v) !== baselineType[k]) {
        typeChanged.push({ field: k, was: baselineType[k], now: typeOf(v) });
      }
    }
    for (const k of payloadKeys) if (!has(baselineType, k)) added.push(k);
    const alarm =
      missing.length > 0 ||
      typeChanged.length > 0 ||
      (nulled.length > 0 && nulled.length === baselineKeys.length); /* DH0106D17-ZLN17 */
    return {
      ok: !alarm,
      level: alarm ? 'alarm' : added.length || nulled.length ? 'note' : 'ok',
      missing,
      typeChanged,
      added,
      nulled,
    };
  }
  return {
    num,
    setOwn,
    has,
    safeGet,
    copyChecks,
    GETTER_THROW,
    safeGetStrict,
    validDay,
    isObj,
    typeOf,
    schemaFingerprint,
    wgSchemaDrift,
  };
});
