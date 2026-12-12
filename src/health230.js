// health230.js — 2.3.0 пакет П6: п.73 дрейф схемы WG API как тревога,
// п.74 валидация store/миграций с откатом, п.76 лестница
// самовосстановления, п.77 история здоровья по дням, п.78 счётчик
// неизвестных тегов реплея. Чистые функции, UMD; побочные эффекты
// (запись store, пересоздание кэша) выполняет вызывающий код по плану.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Health230 = factory();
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
  function copyChecks(checks) {
    const out = {};
    if (!isObj(checks)) return out;
    let keys = [];
    try {
      keys = Object.keys(checks);
    } catch {
      return out;
    }
    for (const k of keys) setOwn(out, k, safeGet(checks, k));
    return out;
  }
  function validDay(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const p = s.split('-');
    const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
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
    for (const k of Object.keys(payload).sort()) setOwn(out, k, typeOf(payload[k]));
    return out;
  }
  function wgSchemaDrift(baseline, payload) {
    if (!isObj(baseline) || !isObj(payload)) return null;
    const missing = [];
    const typeChanged = [];
    const added = [];
    const nulled = [];
    for (const k of Object.keys(baseline)) {
      if (!has(payload, k)) missing.push(k);
      else if (payload[k] === null && baseline[k] !== 'null') nulled.push(k);
      else if (typeOf(payload[k]) !== baseline[k]) {
        typeChanged.push({ field: k, was: baseline[k], now: typeOf(payload[k]) });
      }
    }
    for (const k of Object.keys(payload)) if (!has(baseline, k)) added.push(k);
    const alarm = missing.length > 0 || typeChanged.length > 0;
    return {
      ok: !alarm,
      level: alarm ? 'alarm' : added.length || nulled.length ? 'note' : 'ok',
      missing,
      typeChanged,
      added,
      nulled,
    };
  }

  // ---------- п.74: валидация store и миграции с откатом ----------
  // schema: {version, required: {key: type}}; миграции: [{from, to, apply}]
  // apply(store) возвращает новый store или бросает. Любой сбой шага —
  // исходный store целиком (откат), плюс бэкап-дескриптор для записи
  // вызывающим кодом ДО применения. Одноразовость — по версии схемы:
  // store уже на целевой версии не мигрирует повторно.
  function validateStoreShape(store, schema) {
    if (!isObj(store)) return { ok: false, errors: ['store не объект'] };
    const errors = [];
    const req = schema && isObj(schema.required) ? schema.required : {};
    for (const k of Object.keys(req)) {
      if (!has(store, k)) errors.push('нет поля ' + k);
      else if (typeOf(store[k]) !== req[k]) {
        // ПJ-МИГР230: null не проходит за object/number
        errors.push('поле ' + k + ': ожидался ' + req[k] + ', есть ' + typeOf(store[k]));
      }
    }
    return { ok: errors.length === 0, errors };
  }
  function nonJsonPath(v, seen, path) {
    if (v === undefined) return path;
    const t = typeof v;
    if (t === 'function' || t === 'symbol' || t === 'bigint') return path;
    if (t === 'number' && !Number.isFinite(v)) return path;
    if (v && t === 'object') {
      if (seen.has(v)) return path + ' (цикл)';
      if (
        !Array.isArray(v) &&
        Object.getPrototypeOf(v) !== Object.prototype &&
        Object.getPrototypeOf(v) !== null
      )
        return path;
      seen.add(v);
      let keys = [];
      try {
        keys = Object.keys(v);
      } catch {
        return path;
      }
      for (const k of keys) {
        let child;
        try {
          child = v[k];
        } catch {
          return path + '.' + k;
        }
        const bad = nonJsonPath(child, seen, path + '.' + k);
        if (bad) return bad;
      }
      seen.delete(v);
    }
    return null;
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
    if (from === target) return { ok: true, migrated: false, store, steps: [] };
    // JSON clone/backup would silently drop undefined/function/symbol
    // values and turn NaN/Infinity into null: refuse instead of losing data.
    const badPath = nonJsonPath(store, new Set(), 'store');
    if (badPath) {
      return {
        ok: false,
        migrated: false,
        store,
        steps: [],
        reason: 'store содержит не-JSON значение: ' + badPath,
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
    // Path search (BFS, fewest steps): a direct step and a chain covering
    // the same span may coexist; either complete path is a valid plan,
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
            'миграция ' + step.from + '->' + step.to + ' упала: ' + String((e && e.message) || e),
        };
      }
      if (!isObj(next) || nonJsonPath(next, new Set(), 'store')) {
        return {
          ok: false,
          migrated: false,
          store,
          steps: done,
          reason: 'миграция ' + step.from + '->' + step.to + ' вернула не JSON-объект',
        };
      }
      next.schemaVersion = step.to;
      current = next;
      done.push(step.from + '->' + step.to);
    }
    return {
      ok: true,
      migrated: true,
      store: current,
      steps: done,
      backup: { schemaVersion: from, json: JSON.stringify(store) },
    };
  }

  // ---------- п.76: лестница самовосстановления ----------
  // state: {cacheBroken, channelDead, widgetDead, aiDead, storeBroken,
  // attempts: {action: n}}. Возвращает следующий шаг по лестнице от
  // мягкого к жёсткому; исчерпанные попытки (maxAttempts) шаг пропускают,
  // всё исчерпано — честный 'give-up' с записью в диагностику, не цикл.
  const LADDER = [
    { when: 'cacheBroken', action: 'rebuild-cache', label: 'пересоздать кэш' },
    { when: 'aiDead', action: 'ai-local-fallback', label: 'ИИ: локальный анализ' },
    { when: 'widgetDead', action: 'widget-recreate', label: 'пересоздать виджет' },
    { when: 'channelDead', action: 'channel-retry-later', label: 'канал обновлений: повтор позже' },
    { when: 'storeBroken', action: 'store-restore-backup', label: 'восстановить store из бэкапа' },
  ];
  function selfHealNext(state, maxAttempts) {
    const s = isObj(state) ? state : {};
    const capRaw = num(maxAttempts);
    const cap = capRaw != null && Number.isInteger(capRaw) && capRaw > 0 ? capRaw : 3;
    const attempts = isObj(s.attempts) ? s.attempts : {};
    const pending = LADDER.filter((step) => s[step.when] === true);
    if (!pending.length) return { action: 'none', label: 'всё здорово', record: null };
    for (const step of pending) {
      const triedRaw = num(attempts[step.action]);
      const tried = triedRaw != null && Number.isInteger(triedRaw) && triedRaw > 0 ? triedRaw : 0;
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
  // snapshot: {day: 'YYYY-MM-DD', status: 'ok'|'warn'|'fail', checks: {id: status}}
  // Один снапшот на день (последний за день побеждает), кап по умолчанию 90.
  const STATUSES = { ok: 0, warn: 1, fail: 2 };
  function maxHealthDay() {
    // ПЧАС3-230: день из будущего (скачок часов) не становится
    // lastDay навсегда; допуск +1 день на зону/игровой день.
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
  function healthHistoryAppend(history, snapshot, capDays) {
    const maxDay = maxHealthDay();
    const list = (Array.isArray(history) ? history : [])
      .filter(
        (h) =>
          h &&
          typeof h === 'object' &&
          validDay(safeGet(h, 'day')) &&
          safeGet(h, 'day') <= maxDay &&
          has(STATUSES, safeGet(h, 'status')),
      )
      .map((h) => ({
        day: safeGet(h, 'day'),
        status: safeGet(h, 'status'),
        checks: copyChecks(safeGet(h, 'checks')),
      }));
    const snapDay = snapshot && typeof snapshot === 'object' ? safeGet(snapshot, 'day') : null;
    const snapStatus =
      snapshot && typeof snapshot === 'object' ? safeGet(snapshot, 'status') : null;
    if (!validDay(snapDay) || snapDay > maxDay || !has(STATUSES, snapStatus)) {
      return list;
    }
    const capRaw = num(capDays);
    const cap = capRaw != null && Number.isInteger(capRaw) && capRaw > 0 ? capRaw : 90;
    const byDay = new Map(list.map((h) => [h.day, h]));
    byDay.set(snapDay, {
      day: snapDay,
      status: snapStatus,
      checks: copyChecks(safeGet(snapshot, 'checks')),
    });
    return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-cap);
  }
  function healthTrend(history) {
    const byDay = new Map();
    const maxDay = maxHealthDay();
    for (const h of Array.isArray(history) ? history : []) {
      if (!h || typeof h !== 'object') continue;
      const day = safeGet(h, 'day');
      const status = safeGet(h, 'status');
      if (validDay(day) && day <= maxDay && has(STATUSES, status)) byDay.set(day, { day, status });
    }
    const list = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    if (!list.length) return null;
    const counts = { ok: 0, warn: 0, fail: 0 };
    for (const h of list) counts[h.status]++;
    // ПЧАС3-230: streak — только подряд идущие календарные дни,
    // а не число ok-записей (дыра в 8 дней серию обрывает).
    let streakOk = 0;
    let expectDay = null;
    for (let i = list.length - 1; i >= 0 && list[i].status === 'ok'; i--) {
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
  // rows: бои/парсинги с unknownTags: [tag,...] и gameVersion.
  // Парсер пока теги не эмитит — счётчик готов к wiring и честно
  // показывает 0/пустоту, а не выдумывает дрейф.
  // ПРЕЗ-230 (AI22 vs unit п.78): тег реплея — ЧИСЛОВОЙ protobuf
  // field number (battle_results: теги 1,2,3,…,137,150,181… по
  // корпусу реплеев), поэтому 123 — реальный ID тега, а не мусор.
  // Мусор — null/undefined/объекты/дроби и числа вне диапазона
  // protobuf field number 1..2^29-1 (0 и отрицательные невозможны).
  // Строковые теги тоже принимаем (именованные теги будущего парсера).
  function unknownTagStats(rows) {
    const list = (Array.isArray(rows) ? rows : []).filter((r) => isObj(r));
    const byTag = new Map();
    const byVersion = {};
    let withUnknown = 0;
    let totalTags = 0;
    for (const r of list) {
      const tagsRaw = safeGet(r, 'unknownTags');
      if (!Array.isArray(tagsRaw)) continue;
      const tags = tagsRaw
        .map((t) =>
          typeof t === 'number' && Number.isInteger(t) && t >= 1 && t <= 536870911 ? String(t) : t,
        )
        .filter((t) => typeof t === 'string' && t.length > 0);
      if (!tags.length) continue;
      withUnknown++;
      const gv = safeGet(r, 'gameVersion');
      const ver = typeof gv === 'string' && gv ? gv : 'unknown';
      setOwn(byVersion, ver, (has(byVersion, ver) ? byVersion[ver] : 0) + 1);
      for (const tag of tags) {
        byTag.set(tag, (byTag.get(tag) || 0) + 1);
        totalTags++;
      }
    }
    return {
      replays: list.length,
      withUnknown,
      rate: list.length ? Math.round((withUnknown / list.length) * 1000) / 1000 : null,
      totalTags,
      top: [...byTag.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count)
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
    LADDER,
    healthHistoryAppend,
    healthTrend,
    unknownTagStats,
  };
});
