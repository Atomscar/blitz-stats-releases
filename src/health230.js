// health230.js — 2.3.0 пакет П6: п.73 дрейф схемы WG API как тревога, п.74 валидация store/миграций с откатом, п.76 лестница
// самовосстановления, п.77 история здоровья по дням, п.78 счётчик неизвестных тегов реплея. Чистые функции, UMD; побочные эффекты (запись
// store, пересоздание кэша) выполняет вызывающий код по плану. Чистое ядро (хелперы и п.73 дрейф схемы WG API) — health-core230.js: в
// браузере грузится перед этим файлом, в Node подключается require ниже.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./health-core230.js'));
  else root.Health230 = factory(root.HealthCore230);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const {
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
  } = Core;
  // ---------- п.74: валидация store и миграции с откатом ----------
  // schema: {version, required: {key: type}}; миграции: [{from, to, apply}] apply(store) возвращает новый store или бросает. Любой сбой
  // шага — исходный store целиком (откат), плюс бэкап-дескриптор для записи вызывающим кодом ДО применения. Одноразовость — по версии
  // схемы: store уже на целевой версии не мигрирует повторно. JU01-230: Symbol/бросающий toString в версии/типе — ошибка, не throw.
  const safeLabel = (v) => {
    try {
      return String(v);
    } catch {
      return typeof v;
    }
  };
  function validateStoreShape(store, schema) {
    if (!isObj(store)) return { ok: false, errors: ['store не объект'] };
    if (!isObj(schema)) return { ok: false, errors: ['схема не задана'] }; // GG09 null-схема не ok
    const errors = [];
    // EL17-230: бросающие getter'ы store/schema — ok:false, не throw.
    const schemaVersion = schema ? safeGetStrict(schema, 'version') : undefined;
    const storeVersion = safeGetStrict(store, 'schemaVersion');
    if (schemaVersion === GETTER_THROW || storeVersion === GETTER_THROW)
      return { ok: false, errors: ['версия схемы не читается'] };
    // ПCG6-230: версия схемы store обязана совпадать с ожидаемой.
    if (schema && schemaVersion != null && storeVersion !== schemaVersion) {
      errors.push(
        'версия схемы: ожидалась ' + safeLabel(schemaVersion) + ', есть ' + safeLabel(storeVersion),
      );
    }
    // GG09: версия store — целое >=0, даже если схема версию не называет.
    if (storeVersion != null && !(Number.isInteger(storeVersion) && storeVersion >= 0))
      errors.push('версия схемы store не целое неотрицательное число: ' + safeLabel(storeVersion));
    const reqRaw = schema ? safeGetStrict(schema, 'required') : undefined;
    if (reqRaw === GETTER_THROW) return { ok: false, errors: ['схема не читается'] };
    // IO20-230: явно заданный, но битый/пустой required — не ok: повреждённая схема не даёт ложную зелень валидации.
    let hasRequired = false;
    try {
      hasRequired = has(schema, 'required');
    } catch {
      return { ok: false, errors: ['схема не читается'] };
    }
    if (hasRequired && (!isObj(reqRaw) || Object.keys(reqRaw).length === 0))
      return { ok: false, errors: ['схема required повреждена'] };
    // DH0106D17-ZLN18: схема без required и без version ничего не проверяет.
    if (!hasRequired && schemaVersion == null)
      return { ok: false, errors: ['схема без required и version — валидация не доказана'] };
    const req = isObj(reqRaw) ? reqRaw : {};
    let reqKeys;
    try {
      reqKeys = Object.keys(req);
    } catch {
      return { ok: false, errors: ['схема не читается'] };
    }
    for (const k of reqKeys) {
      // FW11-230: список ошибок ограничен, хвост честно свёрнут.
      if (errors.length >= 999) {
        errors.push('…и ещё ошибок схемы (список обрезан)');
        break;
      }
      const want = safeGetStrict(req, k);
      let present;
      try {
        present = has(store, k);
      } catch {
        present = false;
      }
      if (want === GETTER_THROW) errors.push('поле ' + k + ': схема не читается');
      else if (!present) errors.push('нет поля ' + k);
      else {
        const v = safeGetStrict(store, k);
        if (v === GETTER_THROW) errors.push('поле ' + k + ': не читается');
        else if (typeOf(v) !== want) {
          // ПJ-МИГР230: null не проходит за object/number
          errors.push('поле ' + k + ': ожидался ' + safeLabel(want) + ', есть ' + typeOf(v));
        }
      }
    }
    return { ok: errors.length === 0, errors };
  }
  // JU02-230: снимок JSON-значения за ОДИН проход: каждое свойство читается ровно один раз и сразу кладётся в копию. Flip-getter (1 при
  // проверке, undefined при копировании) не даёт ok с молча потерянным полем. Не-JSON (undefined/function/symbol/bigint/
  // NaN/Infinity/цикл/дыра/extra/symbol-ключ/non-enumerable/чужая прототипная цепочка/глубина>100) — отказ с путём, не тихая потеря.
  function jsonSnapshot(v, seen, path, depth) {
    if ((depth || 0) > 100) return { ok: false, path: path + ' (слишком глубокая вложенность)' };
    if (v === null || typeof v === 'string' || typeof v === 'boolean')
      return { ok: true, value: v };
    if (typeof v === 'number')
      return Number.isFinite(v) ? { ok: true, value: v } : { ok: false, path };
    if (!v || typeof v !== 'object') return { ok: false, path };
    if (seen.has(v)) return { ok: false, path: path + ' (цикл)' };
    let keys;
    try {
      if (
        !Array.isArray(v) &&
        Object.getPrototypeOf(v) !== Object.prototype &&
        Object.getPrototypeOf(v) !== null
      )
        return { ok: false, path };
      if (Object.getOwnPropertySymbols(v).length)
        return { ok: false, path: path + ' (symbol-ключ)' };
      keys = Object.keys(v);
      if (Object.getOwnPropertyNames(v).length !== keys.length + (Array.isArray(v) ? 1 : 0))
        return { ok: false, path: path + ' (non-enumerable свойство)' };
    } catch {
      return { ok: false, path };
    }
    const isArr = Array.isArray(v);
    const len = isArr ? v.length : 0;
    if (isArr) {
      let indexKeys = 0;
      for (const k of keys) {
        if (/^(0|[1-9]\d*)$/.test(k) && Number(k) < len) indexKeys++;
        else return { ok: false, path: path + '.' + k };
      }
      if (indexKeys !== len) return { ok: false, path: path + ' (дыра в массиве)' };
    }
    seen.add(v);
    const out = isArr ? new Array(len) : {};
    for (const k of keys) {
      let child;
      try {
        child = v[k];
      } catch {
        seen.delete(v);
        return { ok: false, path: path + '.' + k };
      }
      const snap = jsonSnapshot(child, seen, path + '.' + k, (depth || 0) + 1);
      if (!snap.ok) {
        seen.delete(v);
        return snap;
      }
      setOwn(out, k, snap.value);
    }
    seen.delete(v);
    return { ok: true, value: out };
  }
  // IO23-230: текст ошибки миграции в reason — без секретов и путей.
  function scrubMigrationError(msg) {
    let text;
    try {
      text = String(msg == null ? '' : msg);
    } catch {
      text = '';
    }
    return (
      text
        .replace(
          /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
          '$1=[скрыто]',
        ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
        .replace(
          /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
          '[скрыто: ключ]',
        ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
        .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
        // JU06-230: Basic/Bearer, authToken/clientSecret/cookie/sessionId и голый лицензионный ключ — та же чистка, что Bearer/token.
        .replace(/\b(?:Basic|Bearer)\s+\S+/gi, '[скрыто]')
        // IO23-230: «key <значение>» пробелом — та же утечка, что key=<значение>; значение похоже на токен (есть цифра или длина >=8),
        // обычная фраза «key is missing» не режется.
        .replace(
          /\b(key|token|secret|password|passwd)\s+(?=[A-Za-z0-9._-]*\d)[A-Za-z0-9._-]{4,}/gi,
          '$1 [скрыто]',
        )
        .replace(/\bBS-[A-Z0-9]{4}(?:-[A-Z0-9]{4})+\b/gi, '[скрыто]')
        // DH2249-AL08: голый ключ XXXX-XXXX-XXXX-XXXX, как в screenshot/diagnostics.
        .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi, '[скрыто]')
        .replace(
          /(["']?\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\bis\b))[a-z0-9_-]{0,64}?(?:token|secret|password|passwd|cookie|session|bearer|jwt|auth|credential|private[_-]?key|api[_-]?key|application[_-]?id|account[_-]?id|licen[cs]e(?:[_-]?key)?|key)[a-z0-9_-]{0,64}["']?\s*(?:[:=]|\bis\b)\s*["']?)[^\s"',;&}]+/gi,
          '$1[скрыто]',
        )
        .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[скрыто]')
        .replace(/\b[0-9a-f]{32,}\b/gi, '[скрыто]')
        .replace(/[A-Za-z]:[\\/][^\s'"]+/g, '<path>')
        .replace(/\\{2}[^\s'"]+/g, '<path>')
        .replace(/(^|[\s'"])\/(?:home|Users|root)\/[^\s'"]+/g, '$1<path>')
        .slice(0, 500)
    );
  }
  function planMigration(store, targetVersion, migrations) {
    if (!isObj(store)) return { ok: false, reason: 'store не объект', store: null };
    const rawFrom = safeGet(store, 'schemaVersion');
    const from = rawFrom == null ? 0 : num(rawFrom);
    const target = num(targetVersion);
    if (
      from == null ||
      !Number.isInteger(from) ||
      from < 0 ||
      target == null ||
      !Number.isInteger(target) ||
      target < from
    ) {
      return { ok: false, reason: 'версия схемы должна быть целым неотрицательным числом', store };
    }
    if (from === target) {
      // DH0106D17-ZLN51: та же версия не пропускает не-JSON store.
      const snapSame = jsonSnapshot(store, new Set(), 'store');
      if (!snapSame.ok)
        return {
          ok: false,
          migrated: false,
          store,
          steps: [],
          reason: 'store содержит не-JSON значение: ' + snapSame.path,
        };
      return { ok: true, migrated: false, store, steps: [] };
    }
    // JSON clone/backup would silently drop undefined/function/symbol values and turn NaN/Infinity into null: refuse instead of losing
    // data.
    const storeSnap = jsonSnapshot(store, new Set(), 'store');
    if (!storeSnap.ok) {
      return {
        ok: false,
        migrated: false,
        store,
        steps: [],
        reason: 'store содержит не-JSON значение: ' + storeSnap.path,
      };
    }
    const steps = (Array.isArray(migrations) ? migrations : [])
      .filter((m) => {
        if (!m || typeof m !== 'object') return false;
        const mf = num(safeGet(m, 'from'));
        const mt = num(safeGet(m, 'to'));
        return (
          mf != null &&
          mt != null &&
          Number.isInteger(mf) &&
          Number.isInteger(mt) &&
          mf >= from &&
          mt <= target &&
          mt > mf &&
          typeof safeGet(m, 'apply') === 'function'
        );
      })
      .map((m) => ({
        from: num(safeGet(m, 'from')),
        to: num(safeGet(m, 'to')),
        apply: safeGet(m, 'apply'),
      }));
    // Path search (BFS, fewest steps): a direct step and a chain covering the same span may coexist; either complete path is a valid plan,
    // applying both is not.
    const queue = [[from, []]];
    const visited = new Set([from]);
    let path = null;
    while (queue.length && !path) {
      const [version, acc] = queue.shift();
      for (const step of steps) {
        if (step.from !== version) continue;
        const nextAcc = acc.concat([step]);
        if (step.to === target) {
          path = nextAcc;
          break;
        }
        if (!visited.has(step.to)) {
          visited.add(step.to);
          queue.push([step.to, nextAcc]);
        }
      }
    }
    if (!path) {
      return {
        ok: false,
        migrated: false,
        store,
        steps: [],
        reason: 'нет цепочки миграций с версии ' + from + ' до ' + target,
      };
    }
    let current = store;
    const done = [];
    for (const step of path) {
      let next;
      try {
        next = step.apply(JSON.parse(JSON.stringify(current)));
      } catch (e) {
        return {
          ok: false,
          migrated: false,
          store,
          steps: done,
          reason:
            'миграция ' +
            step.from +
            '->' +
            step.to +
            ' упала: ' +
            scrubMigrationError(e?.message || e),
        };
      }
      const nextSnap = isObj(next) ? jsonSnapshot(next, new Set(), 'store') : { ok: false };
      // DH0106D17-ZLN51: шаг, вернувший пустой объект при непустом
      // исходном, потерял данные — не ok.
      if (
        nextSnap.ok &&
        Object.keys(nextSnap.value).length === 0 &&
        Object.keys(current).some((k) => k !== 'schemaVersion')
      ) {
        return {
          ok: false,
          migrated: false,
          store,
          steps: done,
          reason: 'миграция ' + step.from + '->' + step.to + ' вернула пустой store',
        };
      }
      if (!nextSnap.ok) {
        return {
          ok: false,
          migrated: false,
          store,
          steps: done,
          reason: 'миграция ' + step.from + '->' + step.to + ' вернула не JSON-объект',
        };
      }
      // CI07/JU02-230: штамп версии на снимке-копии (frozen apply и flip-getter не страшны); DI10: setOwn в снимке сохраняет собственный
      // __proto__ ключом, а не прототипом.
      const stamped = nextSnap.value;
      setOwn(stamped, 'schemaVersion', step.to);
      next = stamped;
      if (next.schemaVersion !== step.to) {
        return {
          ok: false,
          migrated: false,
          store,
          steps: done,
          reason: 'миграция ' + step.from + '->' + step.to + ' не записала версию схемы',
        };
      }
      current = next;
      done.push(step.from + '->' + step.to);
    }
    return {
      ok: true,
      migrated: true,
      store: current,
      steps: done,
      backup: { schemaVersion: from, json: JSON.stringify(storeSnap.value) },
    };
  }
  // ---------- п.76: лестница самовосстановления ----------
  // state: {cacheBroken, channelDead, widgetDead, aiDead, storeBroken, attempts: {action: n}}. Возвращает следующий шаг по лестнице от
  // мягкого к жёсткому; исчерпанные попытки (maxAttempts) шаг пропускают, всё исчерпано — честный 'give-up' с записью в диагностику, не
  // цикл.
  const LADDER = [
    { when: 'cacheBroken', action: 'rebuild-cache', label: 'пересоздать кэш' },
    { when: 'aiDead', action: 'ai-local-fallback', label: 'ИИ: локальный анализ' },
    { when: 'widgetDead', action: 'widget-recreate', label: 'пересоздать виджет' },
    { when: 'channelDead', action: 'channel-retry-later', label: 'канал обновлений: повтор позже' },
    { when: 'storeBroken', action: 'store-restore-backup', label: 'восстановить store из бэкапа' },
  ];
  function selfHealNext(state, maxAttempts) {
    // CD-HB12: не-объект/не-boolean флаги — нечитаемое состояние, не «всё здорово».
    if (!isObj(state))
      return {
        action: 'give-up',
        label: 'состояние самовосстановления не читается — нужна диагностика',
        record: { at: null, action: 'give-up', pending: [] },
      };
    const s = state;
    const capRaw = num(maxAttempts);
    const cap = capRaw != null && Number.isInteger(capRaw) && capRaw > 0 ? capRaw : 3;
    // EL17-230: бросающий getter состояния — честный give-up, не throw и не «всё здорово» по нечитаемому состоянию.
    const attemptsRaw = safeGetStrict(s, 'attempts');
    const pending = [];
    let unreadable = attemptsRaw === GETTER_THROW;
    for (const step of LADDER) {
      const v = safeGetStrict(s, step.when);
      if (v === GETTER_THROW) unreadable = true;
      else if (v === true) pending.push(step);
      else if (v != null && typeof v !== 'boolean') unreadable = true; // CD-HB12
    }
    if (unreadable)
      return {
        action: 'give-up',
        label: 'состояние самовосстановления не читается — нужна диагностика',
        record: { at: null, action: 'give-up', pending: pending.map((p) => p.action) },
      };
    const attempts = isObj(attemptsRaw) ? attemptsRaw : {};
    // DH0106D17-ZLN46: ни одного явного флага — состояние не доказано.
    const anyFlag230 = LADDER.some((step) => typeof safeGetStrict(s, step.when) === 'boolean');
    if (!pending.length && !anyFlag230)
      return {
        action: 'give-up',
        label: 'состояние самовосстановления не передано — нужна диагностика',
        record: { at: null, action: 'give-up', pending: [] },
      };
    if (!pending.length) return { action: 'none', label: 'всё здорово', record: null };
    for (const step of pending) {
      const triedVal = safeGetStrict(attempts, step.action);
      if (triedVal === GETTER_THROW)
        return {
          action: 'give-up',
          label: 'состояние самовосстановления не читается — нужна диагностика',
          record: { at: null, action: 'give-up', pending: pending.map((p) => p.action) },
        };
      // IO24-230: Infinity попыток — исчерпано (give-up), не сброс в 0. JU03-230: '99' из импорта/синка — то же исчерпание, не сброс в 0.
      const triedRaw =
        triedVal === Infinity || triedVal === 'Infinity'
          ? Infinity
          : typeof triedVal === 'string' &&
              /^\s*\+?\d+(?:[.,]\d+)?\s*$/.test(
                triedVal,
              ) /* DH2334D16-ZKM03 строковая дробь '2.9' — те же попытки, floor ниже */
            ? Number(triedVal.trim().replace(',', '.'))
            : num(triedVal);
      const tried = triedRaw != null && triedRaw > 0 ? Math.floor(triedRaw) : 0; // GG07 2.9 не сброс в 0
      if (tried < cap) {
        return {
          action: step.action,
          label: step.label,
          attempt: tried + 1,
          record: { at: null, action: step.action, attempt: tried + 1 },
        };
      }
    }
    return {
      action: 'give-up',
      label: 'лестница исчерпана — нужна диагностика',
      record: { at: null, action: 'give-up', pending: pending.map((p) => p.action) },
    };
  }
  // ---------- п.77: история здоровья по дням ----------
  // snapshot: {day: 'YYYY-MM-DD', status: 'ok'|'warn'|'fail', checks: {id: status}} Один снапшот на день (последний за день побеждает), кап
  // по умолчанию 90.
  const STATUSES = { ok: 0, warn: 1, fail: 2 };
  function maxHealthDay() {
    // ПЧАС3-230: день из будущего (скачок часов) не становится lastDay навсегда; допуск +1 день на зону/игровой день.
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return (
      String(d.getFullYear()).padStart(4, '0') +
      '-' +
      String(d.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getDate()).padStart(2, '0')
    );
  }
  // DH2249-AM10: скан истории ограничен до чтения полей — только хвост.
  function healthTail(history) {
    if (!Array.isArray(history)) return [];
    let len = 0;
    try {
      len = Math.min(history.length >>> 0, 1000000);
    } catch {
      return [];
    }
    const out = [];
    for (let i = Math.max(0, len - 1000); i < len; i++) {
      try {
        out.push(history[i]);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(e); /* бросающий элемент — пропуск */
      }
    }
    return out;
  }
  // DH1304D16-ZDD08 статус не лучше худшей проверки снапшота
  function effectiveHealthStatus(status, checks) {
    let worst = status;
    const copied = copyChecks(checks);
    // DH0106D17-ZLN19: ok без единой проверки — не доказано (warn),
    // серию здоровья не продлевает.
    if (worst === 'ok' && Object.keys(copied).length === 0) worst = 'warn';
    for (const k of Object.keys(copied))
      if (STATUSES[copied[k]] > STATUSES[worst]) worst = copied[k];
    return worst;
  }
  function healthHistoryAppend(history, snapshot, capDays) {
    const maxDay = maxHealthDay();
    const cr = num(capDays);
    const cap = cr != null && Number.isInteger(cr) && cr > 0 ? Math.min(cr, 366) : 90; // GG08
    // JU05-230: кап ДО чтения checks: сначала день/статус и дедуп, checks копируются только у уцелевших после cap записей — 5000 записей
    // истории не читают 5000 checks ради двух дней.
    const byDay = new Map();
    for (const h of healthTail(history)) {
      if (!h || typeof h !== 'object') continue;
      const day = safeGet(h, 'day');
      const statusRaw = safeGet(h, 'status');
      const status = has(STATUSES, statusRaw)
        ? effectiveHealthStatus(statusRaw, safeGet(h, 'checks'))
        : statusRaw;
      if (validDay(day) && day <= maxDay && has(STATUSES, status))
        byDay.set(day, { day, status, src: h });
    }
    const snapDay = snapshot && typeof snapshot === 'object' ? safeGet(snapshot, 'day') : null;
    const snapStatusRaw =
      snapshot && typeof snapshot === 'object' ? safeGet(snapshot, 'status') : null;
    const snapStatus = has(STATUSES, snapStatusRaw)
      ? effectiveHealthStatus(snapStatusRaw, safeGet(snapshot, 'checks'))
      : snapStatusRaw;
    // CI08: отброшенный снапшот не отменяет cap/dedupe истории.
    if (validDay(snapDay) && snapDay <= maxDay && has(STATUSES, snapStatus))
      byDay.set(snapDay, { day: snapDay, status: snapStatus, src: snapshot });
    return [...byDay.values()]
      .sort((a, b) => (a.day < b.day ? -1 : 1))
      .slice(-cap)
      .map((h) => ({ day: h.day, status: h.status, checks: copyChecks(safeGet(h.src, 'checks')) }));
  }
  function healthTrend(history) {
    const byDay = new Map();
    // П26DQ-SU08: допуск записи +1 день на зону (maxHealthDay) не делает
    // завтрашний день прожитым: серия, lastDay и счётчики — не дальше
    // сегодняшнего дня. Хранение в append допуск сохраняет.
    const today = new Date();
    const maxDay =
      String(today.getFullYear()).padStart(4, '0') +
      '-' +
      String(today.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(today.getDate()).padStart(2, '0');
    for (const h of healthTail(history)) {
      if (!h || typeof h !== 'object') continue;
      const day = safeGet(h, 'day');
      const statusRaw = safeGet(h, 'status');
      const status = has(STATUSES, statusRaw)
        ? effectiveHealthStatus(statusRaw, safeGet(h, 'checks'))
        : statusRaw;
      if (validDay(day) && day <= maxDay && has(STATUSES, status)) byDay.set(day, { day, status });
    }
    const list = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    if (!list.length) return null;
    const counts = { ok: 0, warn: 0, fail: 0 };
    for (const h of list) counts[h.status]++;
    // IO22-230: серия «текущая» только если последняя запись свежая (допуск 2 дня: приложение могли не открывать вчера); серия многолетней
    // давности — не текущая.
    const grace = new Date();
    grace.setDate(grace.getDate() - 2);
    const graceDay =
      String(grace.getFullYear()).padStart(4, '0') +
      '-' +
      String(grace.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(grace.getDate()).padStart(2, '0');
    const streakFresh = list[list.length - 1].day >= graceDay;
    // ПЧАС3-230: streak — только подряд идущие календарные дни, а не число ok-записей (дыра в 8 дней серию обрывает).
    let streakOk = 0;
    let expectDay = null;
    for (let i = list.length - 1; streakFresh && i >= 0 && list[i].status === 'ok'; i--) {
      if (expectDay !== null && list[i].day !== expectDay) break;
      streakOk++;
      const p = list[i].day.split('-');
      const prev = new Date(0);
      prev.setUTCHours(12, 0, 0, 0);
      prev.setUTCFullYear(+p[0], +p[1] - 1, +p[2] - 1);
      expectDay =
        String(prev.getUTCFullYear()).padStart(4, '0') +
        '-' +
        String(prev.getUTCMonth() + 1).padStart(2, '0') +
        '-' +
        String(prev.getUTCDate()).padStart(2, '0');
    }
    return {
      days: list.length,
      counts,
      streakOkDays: streakOk,
      lastDay: list[list.length - 1].day,
      lastStatus: list[list.length - 1].status,
    };
  }
  // ---------- п.78: счётчик неизвестных тегов реплея ----------
  // rows: бои/парсинги с unknownTags: [tag,...] и gameVersion. Парсер пока теги не эмитит — счётчик готов к wiring и честно показывает
  // 0/пустоту, а не выдумывает дрейф. ПРЕЗ-230 (AI22 vs unit п.78): тег реплея — ЧИСЛОВОЙ protobuf field number (battle_results: теги
  // 1,2,3,…,137,150,181… по корпусу реплеев), поэтому 123 — реальный ID тега, а не мусор. Мусор — null/undefined/объекты/дроби и числа вне
  // диапазона protobuf field number 1..2^29-1 (0 и отрицательные невозможны). Строковые теги тоже принимаем (именованные теги будущего
  // парсера).
  function unknownTagStats(rows) {
    // JU05-230: скан капится до чтения unknownTags (5000 строк); replays/rate честно считаются по просканированным.
    const list = (Array.isArray(rows) ? rows : []).filter((r) => isObj(r)).slice(0, 5000);
    const byTag = new Map();
    const byVersion = {};
    let withUnknown = 0;
    let totalTags = 0;
    let invalidRows230 = 0; /* DH0106D17-ZLN50 */
    // DI13: тег/версия в диагностику — без управляющих символов и с капом длины (100k-строка и \n в логе — не данные, а инъекция).
    const cleanLabel = (s) => {
      /* DH1304D16-ZDD09 тег/версия — не сырой секрет и не email */
      const scrubbed = s
        .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто: email]')
        .replace(
          /(?<![A-Za-z0-9_-])([«»“”„"'`{\[(]?(?:api[-_]?key|access[-_]?token|refresh[-_]?token|private[-_]?key|token|secret|password|passwd|credential|auth|cookie|session|jwt|bearer|pin|otp|2fa|dsn|connection[-_]?string|recovery|md5|sha(?:1|224|256|384|512))[»“”"'`}\])]?)(\s*(?:→|->|=>|\\|[:=])\s*)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
          '$1$2[скрыто]',
        )
        .replace(
          /\b(Bearer|Basic|Digest)(?:\s*[:=]\s*|\s+|[._-])(?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{4,}/gi,
          '$1 [скрыто]',
        )
        /* DH2334D16-ZKM01 голый секрет без подписи в теге — как в scrub: групповой ключ, UUID, путь с пользователем, длинный токен; числовой тег protobuf и именованный тег целы */
        .replace(/\b(?:BS[-_ ]?)?[A-Z0-9]{4}(?:[-_. ][A-Z0-9]{4}){3,4}\b/gi, '[скрыто]')
        .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[скрыто]')
        .replace(/(?:[A-Za-z]:\\[^\s]*|\\\\[^\s]+|\/(?:home|Users)\/[^\s]*)/g, '[скрыто]')
        .replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}\b/g, '[скрыто]');
      // EL19-230: bidi/форматные (Cf) и одиночные суррогаты — тоже вон.
      const full = scrubbed
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
        .trim();
      // IO21-230: длинный тег не коллидирует при обрезке — хэш хвоста различает теги, отличающиеся после 128-го символа.
      if (full.length > 128) {
        let h = 0x811c9dc5;
        for (let i = 0; i < full.length; i++) {
          h ^= full.charCodeAt(i);
          h = Math.imul(h, 0x01000193) >>> 0;
        }
        return full.slice(0, 110) + '#' + h.toString(16).padStart(8, '0');
      }
      const last = full.charCodeAt(full.length - 1);
      return last >= 0xd800 && last <= 0xdbff ? full.slice(0, -1) : full;
    };
    for (const r of list) {
      const tagsRaw = safeGet(r, 'unknownTags');
      if (!Array.isArray(tagsRaw)) {
        if (tagsRaw !== undefined) invalidRows230 += 1; /* DH0106D17-ZLN50 */
        continue;
      }
      // DI12: один тег в одном реплее считается один раз. JU04-230: '0123'/'123'/123 — один числовой тег protobuf; строковый '0' — тот же
      // невозможный field number, что и 0.
      const canonTag = (t) => {
        if (typeof t === 'number')
          return Number.isInteger(t) && t >= 1 && t <= 536870911 ? String(t) : null;
        if (typeof t !== 'string') return null;
        const cleaned = cleanLabel(t);
        if (/^\d+$/.test(cleaned)) {
          const stripped = cleaned.replace(/^0+/, '');
          if (!stripped) return null;
          if (stripped.length <= 9 && Number(stripped) <= 536870911) return stripped;
        }
        return cleaned || null;
      };
      const tags = [...new Set(tagsRaw.slice(0, 10000).map(canonTag).filter(Boolean))];
      if (!tags.length) continue;
      withUnknown++;
      const gv = safeGet(r, 'gameVersion');
      const gvClean = typeof gv === 'string' ? cleanLabel(gv) : '';
      const ver = gvClean || 'unknown';
      setOwn(byVersion, ver, (has(byVersion, ver) ? byVersion[ver] : 0) + 1);
      for (const tag of tags) {
        byTag.set(tag, (byTag.get(tag) || 0) + 1);
        totalTags++;
      }
    }
    return {
      replays: list.length,
      withUnknown,
      invalid: invalidRows230,
      rate: invalidRows230
        ? null
        : list.length
          ? Math.round((withUnknown / list.length) * 1000) / 1000
          : null /* DH0106D17-ZLN50 */,
      totalTags,
      top: [...byTag.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort(
          (a, b) =>
            b.count - a.count ||
            String(a.tag).localeCompare(String(b.tag), 'ru', { numeric: true }),
        ) // П29QN29-QN03 равный count — по тегу
        .slice(0, 20),
      byVersion,
    };
  }
  return {
    schemaFingerprint,
    wgSchemaDrift,
    validateStoreShape,
    planMigration,
    selfHealNext,
    // EL18-230: наружу — копия лестницы, внутренняя не мутируется.
    LADDER: LADDER.map((step) => ({ ...step })),
    healthHistoryAppend,
    healthTrend,
    unknownTagStats,
  };
});
