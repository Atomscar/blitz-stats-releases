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
  function planMigration(store, targetVersion, migrations) {
    if (!isObj(store)) return { ok: false, reason: 'store не объект', store: null };
    const from = num(store.schemaVersion) || 0;
    const target = num(targetVersion);
    if (target == null || target < from) {
      return { ok: false, reason: 'целевая версия не задана или ниже текущей', store };
    }
    if (from === target) return { ok: true, migrated: false, store, steps: [] };
    const steps = (Array.isArray(migrations) ? migrations : [])
      .filter(
        (m) =>
          m &&
          num(m.from) >= from &&
          num(m.to) <= target &&
          num(m.to) > num(m.from) &&
          typeof m.apply === 'function',
      )
      .sort((a, b) => a.from - b.from);
    let current = store;
    let version = from;
    const done = [];
    for (const step of steps) {
      if (num(step.from) !== version) {
        return {
          ok: false,
          migrated: false,
          store,
          reason: 'нет миграции с версии ' + version,
          steps: done,
        };
      }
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
      if (!isObj(next)) {
        return {
          ok: false,
          migrated: false,
          store,
          steps: done,
          reason: 'миграция ' + step.from + '->' + step.to + ' вернула не объект',
        };
      }
      next.schemaVersion = num(step.to);
      current = next;
      version = num(step.to);
      done.push(step.from + '->' + step.to);
    }
    if (version !== target) {
      return {
        ok: false,
        migrated: false,
        store,
        steps: done,
        reason: 'цепочка миграций не довела до версии ' + target,
      };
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
  function healthHistoryAppend(history, snapshot, capDays) {
    const list = (Array.isArray(history) ? history : []).filter(
      (h) => h && validDay(h.day) && has(STATUSES, h.status),
    );
    if (!snapshot || !validDay(snapshot.day) || !has(STATUSES, snapshot.status)) {
      return list;
    }
    const capRaw = num(capDays);
    const cap = capRaw != null && Number.isInteger(capRaw) && capRaw > 0 ? capRaw : 90;
    const byDay = new Map(list.map((h) => [h.day, h]));
    byDay.set(snapshot.day, {
      day: snapshot.day,
      status: snapshot.status,
      checks: isObj(snapshot.checks) ? snapshot.checks : {},
    });
    return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-cap);
  }
  function healthTrend(history) {
    const byDay = new Map();
    for (const h of Array.isArray(history) ? history : []) {
      if (h && validDay(h.day) && has(STATUSES, h.status)) byDay.set(h.day, h);
    }
    const list = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    if (!list.length) return null;
    const counts = { ok: 0, warn: 0, fail: 0 };
    for (const h of list) counts[h.status]++;
    let streakOk = 0;
    for (let i = list.length - 1; i >= 0 && list[i].status === 'ok'; i--) streakOk++;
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
  function unknownTagStats(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const byTag = new Map();
    const byVersion = {};
    let withUnknown = 0;
    let totalTags = 0;
    for (const r of list) {
      if (!r || !Array.isArray(r.unknownTags) || !r.unknownTags.length) continue;
      withUnknown++;
      const ver = typeof r.gameVersion === 'string' && r.gameVersion ? r.gameVersion : 'unknown';
      setOwn(byVersion, ver, (has(byVersion, ver) ? byVersion[ver] : 0) + 1);
      for (const tag of r.unknownTags) {
        const key = String(tag);
        byTag.set(key, (byTag.get(key) || 0) + 1);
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
