// Blitz Stats 2.2.9: реплеи максимум — чистый модуль без DOM.
// Поток data.wotreplay (фрейминг доказан на корпусе 113 файлов):
// заголовок до '\n', далее пакеты u32 длина + u32 тип + f32 время +
// payload. Используем только доказанное: тип 17 старт, тип 10 позиции
// (entity, x/y/z на смещениях 12/16/20), тип 7 свойство 3 = ХП,
// тип 5 длинные пакеты создания машины содержат ник (05 <len> ник).
// Враги видны только в засвете — тепловая карта честно подписана
// «наблюдаемые позиции». Выстрелы по пакетам не выдумываем: хитлог —
// из итогов боя (выстрелы/попадания/пробития), таймлайн — старт,
// падения ХП и смерти. Всё остальное — агрегаты ленты реплеев.
// Распил 2.3.0: лента/агрегаты/карты/тильт —
// replay-analytics229-core.js, поток боя и карточка —
// replay-analytics229-stream.js (грузятся перед этим файлом в
// браузере, в Node подключаются require ниже), здесь кэш аналитики
// (сигнатура ленты, клон результата), analytics и прежний публичный
// API (реэкспорт ===, порядок ключей прежний).
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(
      require('./replay-analytics229-core.js'),
      require('./replay-analytics229-stream.js'),
    );
  else
    root.ReplayAnalytics229 = factory(root.ReplayAnalytics229Core, root.ReplayAnalytics229Stream);
})(typeof self !== 'undefined' ? self : this, (Core, Stream) => {
  const {
    TYPE_LABELS,
    tsOf,
    normNow, // П28LY28-MB04
    sorted,
    aggregate,
    searchHistory,
    groupStats,
    mapsModesClasses,
    periodVsCareer,
    sessionArchive,
    sessionArchivePage, // Ф51-A
    styleTilt,
    isTraining,
    isUnknownRoom,
    isAnomalousRV,
  } = Core;
  const { parseStream, battleCard } = Stream;
  // ПСКАЛ3-230: аналитика ленты кэшируется по идентичности ленты +
  // сигнатуре (длина/суммы/крайние бои) и опциям: getState считает её
  // каждый broadcast, лента меняется только при импорте. now
  // округляется до минуты (периоды/тильт не зависят от секунд).
  const analyticsCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  // U06-230: хэши строк сигнатуры живут между getState (ники/карты/
  // даты повторяются), кап со сбросом вместо роста без предела.
  const analyticsStrHashCache = new Map();
  function feedSig(feed) {
    // ПBB-230: сигнатура по полям, которые аналитика реально читает.
    // Раньше мутация result win->loss / map A->B при тех же damage/ts
    // попадала в кэш и отдавала устаревшие цифры. Два независимых
    // 32-битных хэша по всем читаемым полям каждой строки.
    // ПРЕЗ-230 (U06): микс напрямую по значениям, без массива+join+
    // String на каждую строку и каждого игрока (9000 join на ленту
    // 600×14 стоили дороже самой аналитики). Чувствительность к тем
    // же полям сохранена; тип значения тоже различается.
    const g = (o, k) => {
      try {
        return o == null ? undefined : o[k];
      } catch {
        return undefined;
      }
    }; /* DH1126D16-ZBR02 бросающий геттер теряет поле, не аналитику */
    let h1 = 2166136261;
    let h2 = 5381;
    const mixCode = (c) => {
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2, 33) ^ c;
    };
    const strHashCache = analyticsStrHashCache;
    const f64 = new DataView(new ArrayBuffer(8)); // HZ16 точные биты float64
    const mixNumExact = (v) => {
      // U06-230: целое |v|<2^53 — пара low/high различает значения
      // точно, без DataView на каждое из ~13 числовых полей строки;
      // float/NaN/Infinity/-0 — прежние точные биты float64.
      if (Number.isInteger(v) && !Object.is(v, -0) && Math.abs(v) < 9007199254740992) {
        h1 = Math.imul(h1 ^ (v | 0) ^ 0x9e3779b9, 16777619);
        h2 = Math.imul(h2, 33) ^ (v | 0);
        const hi = Math.floor(v / 4294967296) | 0;
        h1 = Math.imul(h1 ^ hi, 16777619);
        h2 = Math.imul(h2, 33) ^ hi;
        return;
      }
      f64.setFloat64(0, v);
      h1 = Math.imul(h1 ^ f64.getUint32(0) ^ 0x9e3779b9, 16777619);
      h2 = Math.imul(h2, 33) ^ f64.getUint32(0);
      h1 = Math.imul(h1 ^ f64.getUint32(4), 16777619);
      h2 = Math.imul(h2, 33) ^ f64.getUint32(4);
    };
    // HD-230 (U06): mixCode инлайн в mixVal — те же хэши, без вложенных
    // вызовов на каждое из ~45 тыс. полей ленты.
    const mixVal = (v) => {
      if (v == null) {
        h1 = Math.imul(h1 ^ 0, 16777619);
        h2 = Math.imul(h2, 33) ^ 0;
        return;
      }
      // GU24-230: тип значения в сигнатуре: survived true != 'true'.
      if (typeof v === 'boolean') {
        const c = v ? 21 : 22;
        h1 = Math.imul(h1 ^ c, 16777619);
        h2 = Math.imul(h2, 33) ^ c;
        return;
      }
      if (typeof v === 'number') {
        mixNumExact(v);
        return;
      }
      h1 = Math.imul(h1 ^ 24, 16777619);
      h2 = Math.imul(h2, 33) ^ 24;
      const str =
        typeof v === 'string'
          ? v
          : (() => {
              try {
                return String(v);
              } catch {
                return '\0obj';
              }
            })(); /* DH1126D16-ZBR02 */
      // ПU6-230: повторяющиеся строки ленты (ники игроков, карты,
      // режимы) хэшируются один раз на сигнатуру.
      let sh = strHashCache.get(str);
      if (sh === undefined) {
        sh = 2 ^ str.length;
        for (let i = 0; i < str.length; i += 2)
          sh = Math.imul(sh ^ (str.charCodeAt(i) | ((str.charCodeAt(i + 1) || 0) << 16)), 16777619);
        if (strHashCache.size >= 8192) strHashCache.clear();
        strHashCache.set(str, sh);
      }
      h1 = Math.imul(h1 ^ sh, 16777619);
      h2 = Math.imul(h2, 33) ^ sh;
      h1 = Math.imul(h1 ^ 3, 16777619);
      h2 = Math.imul(h2, 33) ^ 3;
    };
    // U06-230: числовые поля строки — одним chain-миксом вместо 13
    // mixVal; не-число в любом поле — прежний путь с тегами типа.
    const numOrNull = (v) => v == null || typeof v === 'number';
    let feedLen = 0;
    try {
      feedLen = feed.length;
    } catch {
      feedLen = 0;
    } /* DH1126D16-ZBR02 */
    for (let fi = 0; fi < feedLen; fi++) {
      const r = g(feed, fi);
      if (!r || typeof r !== 'object') {
        mixCode(4);
        continue;
      }
      if (
        numOrNull(g(r, 'arenaId')) &&
        numOrNull(g(r, 'ts')) &&
        numOrNull(g(r, 'tankId')) &&
        numOrNull(g(r, 'damage')) &&
        numOrNull(g(r, 'frags')) &&
        numOrNull(g(r, 'xp')) &&
        numOrNull(g(r, 'credits')) &&
        numOrNull(g(r, 'shots')) &&
        numOrNull(g(r, 'hits')) &&
        numOrNull(g(r, 'penetrations')) &&
        numOrNull(g(r, 'durationSecs')) &&
        numOrNull(g(r, 'assisted')) &&
        numOrNull(g(r, 'blocked'))
      ) {
        if (g(r, 'arenaId') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'arenaId'));
        if (g(r, 'ts') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'ts'));
        if (g(r, 'tankId') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'tankId'));
        if (g(r, 'damage') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'damage'));
        if (g(r, 'frags') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'frags'));
        if (g(r, 'xp') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'xp'));
        if (g(r, 'credits') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'credits'));
        if (g(r, 'shots') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'shots'));
        if (g(r, 'hits') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'hits'));
        if (g(r, 'penetrations') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'penetrations'));
        if (g(r, 'durationSecs') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'durationSecs'));
        if (g(r, 'assisted') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'assisted'));
        if (g(r, 'blocked') == null) mixCode(0x51ab51ab);
        else mixNumExact(g(r, 'blocked'));
        mixVal(g(r, 'date'));
        mixVal(g(r, 'result'));
        mixVal(g(r, 'map'));
        mixVal(g(r, 'mode'));
        mixVal(g(r, 'roomType'));
        mixVal(g(r, 'tankName'));
        mixVal(g(r, 'tankType'));
        mixVal(g(r, 'survived'));
      } else {
        mixVal(g(r, 'arenaId'));
        mixVal(g(r, 'ts'));
        mixVal(g(r, 'date'));
        mixVal(g(r, 'result'));
        mixVal(g(r, 'map'));
        mixVal(g(r, 'mode'));
        mixVal(g(r, 'roomType'));
        mixVal(g(r, 'tankId'));
        mixVal(g(r, 'tankName'));
        mixVal(g(r, 'tankType'));
        mixVal(g(r, 'damage'));
        mixVal(g(r, 'frags'));
        mixVal(g(r, 'xp'));
        mixVal(g(r, 'credits'));
        mixVal(g(r, 'shots'));
        mixVal(g(r, 'hits'));
        mixVal(g(r, 'penetrations'));
        mixVal(g(r, 'survived'));
        mixVal(g(r, 'durationSecs'));
        mixVal(g(r, 'assisted'));
        mixVal(g(r, 'blocked'));
      }
      // Статус потока — часть подписи: pending->unavailable без stream
      // иначе не пробивал кэш и история показывала устаревший статус.
      mixVal(g(r, 'streamStatus') || null);
      mixVal(g(r, 'foreign') === true); // DH1029-EW09
      mixVal(g(r, 'accountId') == null ? null : g(r, 'accountId')); // П29RV29-RV05 дедуп конфликта читает accountId
      mixVal(g(r, 'region') == null ? null : g(r, 'region')); // П29RV29-RV05
      mixVal(g(r, 'roomTypeId') == null ? null : g(r, 'roomTypeId')); // DH1029-EW08
      for (const af of [
        'mastery',
        'masteryDegree',
        'baseXp',
        'freeXp',
        'accuracy',
        'win',
        'spotted',
        'hitpointsLeft',
        'hitpointsMax',
        'creditsSpent',
        'consumablesCost',
        'repairCost',
        'ammoCost',
      ])
        mixVal(g(r, af) ?? null); /* DH1126D16-ZBR01 поля карантина аномальности в сигнатуре */
      mixVal(g(r, 'streamUnavailableReason') || null);
      mixVal(g(r, 'streamPending') === true);
      mixVal(
        Array.isArray(g(g(r, 'stream'), 'timeline')) ? g(g(r, 'stream'), 'timeline').length : null,
      );
      mixVal(g(g(g(r, 'stream'), 'heatmap'), 'points') ?? null);
      // CP23: содержимое потока, не только длины. П27GR-XO04: все поля,
      // которые читает карточка (damage/hp/команда, heatmap целиком,
      // флаги обрезки), иначе кэш отдаёт старые цифры.
      mixVal(g(g(r, 'stream'), 'note') || null);
      mixVal(g(g(r, 'stream'), 'truncated') === true);
      mixVal(g(g(r, 'stream'), 'corrupt') === true);
      mixVal(g(g(r, 'stream'), 'timelineTotal') ?? null);
      mixVal(g(g(r, 'stream'), 'timelineTruncated') === true);
      mixVal(g(g(g(r, 'stream'), 'heatmap'), 'size') ?? null);
      mixVal(g(g(g(r, 'stream'), 'heatmap'), 'bound') ?? null);
      mixVal(g(g(g(r, 'stream'), 'heatmap'), 'pointsTotal') ?? null);
      mixVal(g(g(g(r, 'stream'), 'heatmap'), 'truncated') === true);
      const gridsZBR = g(g(g(r, 'stream'), 'heatmap'), 'grids');
      if (gridsZBR && typeof gridsZBR === 'object')
        for (const gk of (() => {
          try {
            return Object.keys(gridsZBR).sort();
          } catch {
            return [];
          }
        })()) {
          mixVal(gk);
          const gridVal = g(gridsZBR, gk);
          if (Array.isArray(gridVal))
            for (const gv of gridVal) {
              if (typeof gv === 'number') mixNumExact(gv);
              else mixVal(gv);
            }
          else mixVal(gridVal ?? null);
        }
      if (Array.isArray(g(g(r, 'stream'), 'timeline'))) {
        for (const e of g(g(r, 'stream'), 'timeline')) {
          mixVal(g(e, 't'));
          mixVal(g(e, 'kind'));
          mixVal(g(e, 'label'));
          mixVal(g(e, 'nick'));
          mixVal(g(e, 'damage') ?? null);
          mixVal(g(e, 'hpFrom') ?? null);
          mixVal(g(e, 'hpTo') ?? null);
          mixVal(g(e, 'entity') ?? null);
          mixVal(g(e, 'team') ?? null);
          mixVal(g(e, 'mine') === true);
        }
      }
      if (Array.isArray(g(r, 'players'))) {
        mixCode(5);
        for (const pl of g(r, 'players')) {
          mixVal(g(pl, 'nickname') || g(pl, 'name'));
          // U06-230: числовые team/damage/frags (GU24) — одним точным
          // миксом; не-числа идут прежним путём с тегом типа.
          if (
            pl &&
            typeof g(pl, 'team') === 'number' &&
            typeof g(pl, 'damage') === 'number' &&
            typeof g(pl, 'frags') === 'number'
          ) {
            mixNumExact(g(pl, 'team'));
            mixNumExact(g(pl, 'damage'));
            mixNumExact(g(pl, 'frags'));
          } /* DH1126D16-ZBR10 точная подпись игрока без коллизий суммы */ else {
            mixVal(g(pl, 'team'));
            mixVal(g(pl, 'damage'));
            mixVal(g(pl, 'frags'));
          }
          // П27GR-XO04: остальные поля игрока, которые читает карточка.
          mixVal(g(pl, 'clanTag') || null);
          for (const pf of [
            'assisted',
            'blocked',
            'shots',
            'hits',
            'penetrations',
            'xp',
            'credits',
          ]) {
            const pv = g(pl, pf);
            if (typeof pv === 'number') mixNumExact(pv);
            else mixVal(pv ?? null);
          }
        }
      }
      mixCode(6);
    }
    return feedLen + '|' + (h1 >>> 0) + '|' + (h2 >>> 0);
  }
  const cloneFallback = { cloneFallback: true };
  const sgClone = (o, k) => {
    try {
      return o[k];
    } catch {
      return undefined;
    }
  }; /* DH1126D16-ZBR02 клон теряет бросающее поле, не аналитику */
  function cloneFast(v, depth) {
    // U06-230: strict-клон через slice/Object.assign (история 50×14
    // игроков: ~0,2 мс против ~1,4 у clonePlain с Map, замер 13 Dec
    // 2026). Цикл/глубина/не-plain/функция/symbol-ключи — sentinel,
    // наверху structuredClone с прежней семантикой.
    if (!v || typeof v !== 'object') {
      if (typeof v === 'function' || typeof v === 'symbol') throw cloneFallback;
      return v;
    }
    if (depth > 64 || Object.getOwnPropertySymbols(v).length) throw cloneFallback;
    if (Array.isArray(v)) {
      const o = [];
      for (let i = 0; i < v.length; i++) {
        if (!(i in v)) throw cloneFallback; // дыры — structuredClone
        const vi = sgClone(v, i);
        o[i] = vi && typeof vi === 'object' ? cloneFast(vi, depth + 1) : vi;
        if (typeof vi === 'function' || typeof vi === 'symbol') throw cloneFallback;
      }
      // Ф51-A: лишние свойства массива НЕ копируются (раньше
      // archive.total/truncated уезжали в state и IPC-валидатор
      // резал весь push); метаданные — только соседними полями.
      return o;
    }
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) throw cloneFallback;
    if (Object.hasOwn(v, '__proto__')) throw cloneFallback;
    const o = {};
    for (const k in v) {
      const vk = sgClone(v, k);
      if (vk !== undefined) o[k] = vk;
    }
    for (const k in o) {
      if (o[k] && typeof o[k] === 'object') o[k] = cloneFast(o[k], depth + 1);
      else if (typeof o[k] === 'function' || typeof o[k] === 'symbol') throw cloneFallback;
    }
    return o;
  }
  function clonePlain(v, map, strict) {
    if (strict) return cloneFast(v, 0);
    if (!v || typeof v !== 'object') return v;
    if (map.has(v)) return map.get(v);
    const isArr = Array.isArray(v);
    const proto = isArr ? null : Object.getPrototypeOf(v);
    if (strict && !isArr && proto !== Object.prototype && proto !== null) throw cloneFallback;
    const o = isArr ? [] : {};
    map.set(v, o);
    let keysClone = [];
    try {
      keysClone = Object.keys(v);
    } catch {
      keysClone = [];
    }
    for (const k of keysClone) {
      if (strict && k === '__proto__') throw cloneFallback;
      // Ф51-A: у массива клонируются только индексы, не метаданные.
      if (isArr && !(/^(0|[1-9]\d*)$/.test(k) && Number(k) < v.length)) continue;
      const vk = sgClone(v, k);
      if (vk !== undefined) {
        // Фаза31: собственный __proto__ — defineProperty, как web-клон:
        // обычное присваивание ставит прототип и ключ теряется
        // (structuredClone выше его тоже не сохраняет).
        if (k === '__proto__')
          Object.defineProperty(o, k, {
            value: clonePlain(vk, map, strict),
            enumerable: true,
            writable: true,
            configurable: true,
          });
        else o[k] = clonePlain(vk, map, strict);
      }
    }
    if (strict && isArr && o.length !== v.length) throw cloneFallback;
    return o;
  }
  // Ф51-A: structuredClone сохраняет лишние свойства массивов —
  // срезать их и в fallback-пути, иначе state снова не пройдёт IPC.
  function stripArrayExtras(rootV) {
    const seen = new WeakSet();
    const stack = [rootV];
    while (stack.length) {
      const v = stack.pop();
      if (!v || typeof v !== 'object' || seen.has(v)) continue;
      seen.add(v);
      if (Array.isArray(v)) {
        for (const k of Object.getOwnPropertyNames(v)) {
          if (k === 'length') continue;
          if (/^(0|[1-9]\d*)$/.test(k) && +k < v.length) continue;
          try {
            delete v[k];
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        }
        for (const item of v) stack.push(item);
      } else {
        for (const k of Object.keys(v)) stack.push(v[k]);
      }
    }
    return rootV;
  }
  function cloneResult(v) {
    try {
      return clonePlain(v, new Map(), true); // HD-230: Map быстрее WeakMap на дереве результата
    } catch (e) {
      if (e !== cloneFallback && globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(e);
    }
    if (typeof structuredClone === 'function') {
      try {
        return stripArrayExtras(structuredClone(v)); // Ф51-A
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    return clonePlain(v, new Map(), false);
  }
  function analytics(feed, opts) {
    const o = opts || {};
    let cacheKey = null;
    if (analyticsCache && Array.isArray(feed) && feed.length) {
      cacheKey =
        feedSig(feed) +
        '|' +
        (o.query || '') +
        '|' +
        (o.career
          ? [
              o.career.regularBattles,
              o.career.wins,
              o.career.damageDealt,
              // ПBB-230: periodVsCareer читает именно winrate/avgDamage.
              o.career.winrate,
              o.career.avgDamage,
            ].join(',')
          : '') +
        '|' +
        (o.typeByTank
          ? Object.entries(o.typeByTank)
              .map((e) => String(e[0]) + '=' + String(e[1]))
              .sort()
              .join(',')
          : '') +
        '|' +
        (o.now != null ? normNow(o.now) : Math.floor(normNow(o.now) / 60000)); // П28LY28-MB04 + П29RV29-RV05 явный now — точный ключ, минутный бакет отдавал устаревший excludedFuture
      const hit = analyticsCache.get(feed);
      // ПCX2-230: потребитель мутирует результат — кэш не отравляется,
      // наружу всегда копия.
      if (hit && hit.key === cacheKey) return cloneResult(hit.result);
    }
    const rows = sorted(feed, true);
    const archivePage = sessionArchivePage(rows); // Ф51-A
    const archiveRows = archivePage.rows;
    // П27GR-XO13: итоги/карты/периоды/стиль — только свои прошлые бои;
    // чужие и будущие отдельными счётчиками, история/архив прежние.
    const nowA = normNow(o.now); // П28LY28-MB04
    const ownPast = rows.filter((r) => r.foreign !== true && tsOf(r) <= nowA + 300000);
    const result = {
      total: rows.length,
      excludedForeign: rows.filter((r) => r.foreign === true).length,
      excludedFuture: rows.filter((r) => tsOf(r) > nowA + 300000).length,
      summary: aggregate(ownPast, true),
      history: searchHistory(rows, o.query || '', { limit: 50 }),
      mapsModesClasses: mapsModesClasses(ownPast, o.typeByTank),
      periods: periodVsCareer(ownPast, o.career, o.now),
      archive: archiveRows,
      // ПDH0519-AY02: total/truncated отдельными полями — свойства массива
      // теряются при клоне/IPC, счётчик обрезки в UI был недостижим.
      archiveTotal: archivePage.total,
      archiveTruncated: archivePage.truncated === true,
      styleTilt: styleTilt(ownPast, o.now), // П27GR-XO13
      latestCard: (() => {
        const nowMs = normNow(o.now); // П28LY28-MB04
        const past = rows.filter((r) => tsOf(r) <= nowMs + 300000); // CP15
        // DH1029-EW08/EW09: последний бой — не тренировка и не чужой реплей.
        const latest = past.find(
          (r) =>
            !isTraining?.(r) && !isUnknownRoom?.(r) && !isAnomalousRV?.(r) && r.foreign !== true,
        ); // П29RV29-RV01/RV02
        return latest ? battleCard(latest, rows) : null;
      })(),
    };
    if (cacheKey) analyticsCache.set(feed, { key: cacheKey, result: result });
    return cloneResult(result);
  }
  return Object.freeze({
    aggregate,
    searchHistory,
    groupStats,
    mapsModesClasses,
    periodVsCareer,
    sessionArchive,
    sessionArchivePage, // Ф51-A
    styleTilt,
    parseStream,
    battleCard,
    analytics,
    TYPE_LABELS: Object.assign({}, TYPE_LABELS), // CP22 копия
  });
});
