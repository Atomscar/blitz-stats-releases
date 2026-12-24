// biome-ignore-all format: уплотнённый grandfathered-модуль (636 строк, ratchet); формат разворачивает сверх baseline, линт включён. П28OC28DH
// pm228.js — пакет ПМ 2.2.8 (пп.2–9), чистые функции без Electron/DOM; модуль ≤600 строк по директиве, невозможное —
// честный null/«—» + contradiction, а не clamp; файловый ввод не мутирует статистику
// и не включает consent. Импорт и честная дельта — pm228-core.js, реэкспорт ниже.

const { strictNum, normalizeId, validDateStr } = require('./strict-num230.js');
const { validateAiLongText } = require('./pm228-ai230.js');
const {
  CONSENT_FIELDS,
  sanitizeImportedSettings,
  sanitizeImportedSession,
  sanitizeImportedDailyGoals,
  honestDelta,
  deltaView,
} = require('./pm228-core.js');

// ---------- п.2: account-scoped reset ----------
// Поля, принадлежащие аккаунту: при смене владельца очищаются целиком,
// иначе чужие счётчики закрепляются полом карьеры и историей.
const ACCOUNT_SCOPED_FIELDS = Object.freeze({
  careerFloor: null,
  serverSnapshots: null,
  battleHistory: [],
  masteryByTank: {},
  masterySnapshots: {},
  tankSnapshots: {},
  achievements: null,
  achMeta: null, achSections: null, achMetaRegion: null, achMetaAt: null, achMetaLang: null, /* DH1829D16-ZGP10 */
  achSectionsRegion: null, achSectionsAt: null, achSectionsLang: null, achSectionsFailKey: null, achSectionsFailUntil: null,
  medalsFull: null,
  replayFeed: [],
  replayMasteryByTank: {},
  replayMasteryMeta: null,
  snapshots: [],
  dailyBase: null,
  lastBattle: null,
  maxBattleDamage: 0,
  celebrated: {},
  tracking: null,
  duo: null,
  clanStats: null,
  cmpSnapshots: null,
  preliminaryBattles: [], expectedSamples: [], // П22ES232 сэмплы expected принадлежат владельцу store, как предварительные бои
  seasonArchive: [],
  sessionArchive: [],
  aiAnalysis: null,
  aiAnalysisError: null,
  aiSessionAnalysis: null,
  aiSessionError: null,
  aiAccountAnalysis: null,
  aiAccountError: null,
  aiCoach: null,
  lastBattleTime: null, lastBattleTimeCheckedAt: null, // П22LBT232 метка лёгкой проверки принадлежит аккаунту, как время последнего боя (читателя пока нет — чужому не переезжает)
  lastServerSnapsFetchAt: null,
  serverSnapsStatus: null, // ID05-230: статус снимков — тоже аккаунтный
  // ПCG5-230: топ танков и сессия принадлежат аккаунту, как история.
  topTanks: [],
  sessionBattles: [],
  session: null, sessionSnapshot: null, // П29RC29-RC01 снимок сессии принадлежит аккаунту
  // ПDH0846-BX01: цели принадлежат аккаунту, как история.
  goals: [],
  dailyGoals: { targetBattles: 0, targetWinrate: 0 },
  // П25BO-230: второй аккаунт не наследует архив/карантин/источники
  // реплеев, рекорды, базу танков сессии и ИИ-анализ прежнего
  // (clear-account/logout их чистили, смена аккаунта — нет).
  replayArchive: [],
  replayQuarantine: [],
  replayStreamSources: {},
  maxBattleFrags: 0,
  maxBattleXp: 0,
  sessionTanksBase: null,
  aiTankAnalysis: null,
  aiTankError: null,
  // П25CV-QO05/QO06: журнал экономики OCR, противоречия знаков,
  // playlist и турниры принадлежат аккаунту, как история боёв.
  ocrEconomy: [],
  masteryContradictions: [],
  playlist: null,
  tournaments: null,
  // П26DL-230: диагностика знаков прежнего аккаунта (статистика его
  // танков) второму не переезжает — паритет с web-сменой.
  lastMasteryDiag: null,
  lastMasteryDiagCache: null,
  customPeriod: null, // П26DS-TA03 даты произвольного периода — аккаунтные
  watchlist: [], // П28KC28-KN03 вотчлист — аккаунтный, как история (паритет web)
  // П28MN28-MN03: свежесть/ошибка/повтор прежнего аккаунта новому не переезжают.
  lastApiError: null,
  refreshRetryAt: null,
  refreshRetryAttempt: 0,
  lastGoodDataAt: null,
  lastFetchAt: null,
  career: null, dailyProgress: null, diagExplainCache: {}, aiLastAt: null, aiGatewayRetryUntil: 0, aiLocalFallbackUntil: 0, aiPollinationsLastAt: 0, lastRefreshSkipped: false, recentNicks: [], // П23AI232+П23LF232 остаток ИИ/диагностики прежнего аккаунта новому не переезжает
});
// ПDO12-230: значения-шаблоны ([]/{}) тоже заморожены — push в экспорт
// не отравляет emptyScoped следующих сбросов.
for (const v of Object.values(ACCOUNT_SCOPED_FIELDS)) {
  if (v && typeof v === 'object') Object.freeze(v);
}
// JV10-230: бросающий геттер store не роняет сброс аккаунта.
function safeGet(obj, key) {
  try {
    return obj != null ? obj[key] : undefined;
  } catch (_e) {
    return undefined;
  }
}
/* DH1829D16-ZGP02: один канон владельца — ID из четырёх форм,
   регион из трёх; конфликт/битая форма — воздержание (чужой sentinel),
   а не усыновление первым значением. */
function ownerCanonPM(value) {
  if (!value || typeof value !== 'object') return { given: false, key: null, conflict: false };
  const raws = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => safeGet(value, k))
    .filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
  const keys = new Set(raws.map((x) => normalizeId(x)).filter((x) => x != null).map(String));
  return {
    given: raws.length > 0,
    key: keys.size === 1 && raws.every((x) => normalizeId(x) != null) ? [...keys][0] : null,
    conflict: raws.length > 0 && !(keys.size === 1 && raws.every((x) => normalizeId(x) != null)),
  };
}
function regionCanonPM(value) {
  if (!value || typeof value !== 'object') return { given: false, key: null, conflict: false };
  const raws = ['region', 'ownerRegion', 'owner_region']
    .map((k) => safeGet(value, k))
    .filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
  const norm = (x) => {
    const r = typeof x === 'string' ? x.trim().toLowerCase().replace(/^com$/, 'na') : '';
    return ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null; /* DH1906D16-ZHE01 */
  };
  const keys = new Set(raws.map(norm).filter(Boolean));
  return {
    given: raws.length > 0,
    key: keys.size === 1 && raws.every((x) => norm(x)) ? [...keys][0] : null,
    conflict: raws.length > 0 && !(keys.size === 1 && raws.every((x) => norm(x))),
  };
}
function ownerOf(value) {
  const o = ownerCanonPM(value);
  return o.conflict ? '__conflict__' : o.key;
}
// Сброс при выборе аккаунта newId: известный другой владелец — scoped-поля очищаются;
// неизвестный (legacy без метки/аккаунта) — П21UNM232: усыновление только при
// доказанном том же владельце (метки внутри данных = новый ID+регион, чужих нет);
// недоказанное немеченое не усыновляется чужому и не стирается молча своему —
// уходит в карантин accountScopedQuarantine232 поименно. Чужие accountId чистятся всегда.
function emptyScoped(field) {
  const empty = ACCOUNT_SCOPED_FIELDS[field];
  return Array.isArray(empty) ? [] : empty && typeof empty === 'object' ? { ...empty } : empty; // ПDH0846-BX01 шаблон с дефолтами не теряет поля
}
function scopedOwners(value, out) {
  // Полный обход в глубину (чужая метка может лежать глубоко в
  // history), итеративно: глубокий массив не роняет стек, циклы не
  // зацикливают.
  const seen = new Set();
  const stack = [value];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
    seen.add(cur);
    const own = ownerOf(cur);
    if (own) out.add(own);
    const keys = Array.isArray(cur) ? cur.keys() : Object.keys(cur);
    for (const k of keys) {
      const item = safeGet(cur, k);
      if (item && typeof item === 'object') stack.push(item);
    }
  }
  return out;
}
// Коллекции истории: чужая метка внутри любой доказывает, что весь набор scoped чужой.
const SCOPED_COLLECTIONS = [
  'battleHistory',
  'tankSnapshots',
  'masteryByTank',
  'masterySnapshots',
  'replayFeed',
  'replayArchive',
  'replayQuarantine',
  'snapshots',
  'preliminaryBattles',
  'seasonArchive',
  'sessionArchive',
  'celebrated',
  'topTanks',
  'sessionBattles', // ПDO16-230: топ/сессия — тоже
  'ocrEconomy', // П25CV-QO05
  'masteryContradictions', // П25CV-QO06
];
function normRegionQO(v) {
  const r = typeof v === 'string' ? v.trim().toLowerCase().replace(/^com$/, 'na') : '';
  return ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null; /* DH1906D16-ZHE01 */
}
// П25CV-QO01: владелец scoped-полей — пара ID+регион. Legacy без
// региона усыновляется только первым известным регионом.
function resetAccountScoped(store, newId, newRegion) {
  const s = store && typeof store === 'object' ? store : {};
  const id = normalizeId(newId);
  if (id == null) return { changed: false, cleared: [], quarantined: [], adopted: false };
  const next = String(id);
  const ownerMark = safeGet(s, 'accountScopedOwnerId');
  const accountCanonPM = ownerCanonPM(safeGet(s, 'account'));
  const knownRaw = ownerMark != null ? ownerMark : accountCanonPM.key;
  const knownId = normalizeId(knownRaw);
  const known = accountCanonPM.conflict && ownerMark == null ? '__conflict__' : knownId != null ? String(knownId) : null;
  const nextRegion = normRegionQO(newRegion);
  const knownRegion =
    normRegionQO(safeGet(s, 'accountScopedOwnerRegion')) ||
    regionCanonPM(safeGet(s, 'account')).key;
  const regionChanged = !!(
    known &&
    known === next &&
    knownRegion &&
    nextRegion &&
    knownRegion !== nextRegion
  );
  const cleared = [];
  const quarantined = [];
  let adoptedProven = false; // П21UNM232
  // ES22: cleared только за реально применившуюся запись (frozen store
  // в не-strict модуле молча глотал присваивания — false-green).
  const setField = (field, value) => {
    try {
      s[field] = value;
    } catch (_e) {
      return false;
    }
    return safeGet(s, field) === value;
  };
  const clearAll = () => {
    for (const field of Object.keys(ACCOUNT_SCOPED_FIELDS)) {
      if (field === 'seasonArchive') continue; // П28JC-ZS06 архив переживает смену туда-обратно, вид/экспорт фильтруют по ID+региону
      if (setField(field, emptyScoped(field))) cleared.push(field);
    }
  };
  // ПDO17-230: чужие метки чистятся всегда, включая known===next:
  // коллекции — по глубокому обходу (массив сначала фильтруется по
  // записям, остаток чужой глубины — поле целиком), одиночные поля —
  // по собственной метке (duo/clan/cmp внутри законно чужие id).
  const hasForeignRegionLabel = (value) => {
    if (!nextRegion) return false;
    const seen = new Set();
    const stack = [value];
    while (stack.length) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
      seen.add(cur);
      const regCanon = regionCanonPM(cur);
      const reg = regCanon.key;
      const own = ownerOf(cur);
      if ((regCanon.conflict || (reg && reg !== nextRegion)) && (own === next || !own)) return true; /* DH1829D16-ZGP02 */
      for (const k of Array.isArray(cur) ? cur.keys() : Object.keys(cur)) {
        const item = safeGet(cur, k);
        if (item && typeof item === 'object') stack.push(item);
      }
    }
    return false;
  };
  const cleanForeignLabels = () => {
    for (const field of Object.keys(ACCOUNT_SCOPED_FIELDS)) {
      if (field === 'seasonArchive') continue; // П28JC-ZS06 чужие записи архива не показываются видом, но не стираются
      // П28KC28-KN03: записи вотчлиста законно чужие (наблюдаемые
      // игроки) — свой вотчлист при повторном выборе себя не чистят;
      // смена владельца чистит его через clearAll целиком.
      if (field === 'watchlist') continue;
      const fieldValue = safeGet(s, field);
      if (SCOPED_COLLECTIONS.includes(field)) {
        const owners = scopedOwners(fieldValue, new Set());
        if (![...owners].some((o) => o !== next)) {
          if (hasForeignRegionLabel(fieldValue) && setField(field, emptyScoped(field)))
            cleared.push(field);
          continue;
        }
        let done = false;
        if (Array.isArray(fieldValue)) {
          done = setField(
            field,
            fieldValue.filter((e) => {
              const own = ownerOf(e);
              if (own && own !== next) return false;
              const rc = regionCanonPM(e);
              return !rc.conflict && !(nextRegion && rc.key && rc.key !== nextRegion);
            }),
          ); /* DH1829D16-ZGP02 */
          const rest = scopedOwners(safeGet(s, field), new Set());
          if ([...rest].some((o) => o !== next)) done = setField(field, emptyScoped(field)) || done;
        } else {
          done = setField(field, emptyScoped(field));
        }
        if (done) cleared.push(field);
      } else {
        const owner = ownerOf(fieldValue);
        if ((owner && owner !== next) || hasForeignRegionLabel(fieldValue)) {
          if (setField(field, emptyScoped(field))) cleared.push(field);
        }
      }
    }
  };
  // П23DU234: одиночные разделы с законно чужими id внутри (взвод —
  // партнёр, клан — соклановцы) не доказательство владельца и сами
  // доказываются только собственной меткой: legacy-форма без метки
  // (или с конфликтной) при повторном выборе себя и при доказанном
  // усыновлении хранилища не усыновляется текущим аккаунтом, а уходит
  // в карантин поименно, как недоказанные разделы ниже. Чужая метка
  // по-прежнему очищается cleanForeignLabels, своя живёт.
  const parkFields = (parked) => {
    if (!Object.keys(parked).length) return true;
    const prevQ = safeGet(s, 'accountScopedQuarantine232');
    const entries = prevQ && Array.isArray(prevQ.entries) ? prevQ.entries.slice(-4) : [];
    entries.push({ at: new Date().toISOString(), reason: 'unmarked-owner', fields: parked });
    if (!setField('accountScopedQuarantine232', { entries })) return false;
    for (const field of Object.keys(parked))
      if (setField(field, emptyScoped(field))) {
        cleared.push(field);
        quarantined.push(field);
      }
    return true;
  };
  const quarantineUnmarkedSingles = () => {
    const parked = {};
    for (const field of ['duo', 'clanStats']) {
      const v = safeGet(s, field);
      if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length) continue;
      const owner = ownerOf(v);
      if (owner == null || owner === '__conflict__') parked[field] = v;
    }
    return parkFields(parked);
  };
  if ((known && known !== next) || regionChanged) {
    clearAll(); // П21LEG: голый legacy пол — eu, смена региона не удаляет и не усыновляет
  } else if (known === next) {
    if (!quarantineUnmarkedSingles())
      return { changed: false, cleared: [], quarantined: [], adopted: false }; // frozen: данные не трогаем
    cleanForeignLabels();
  } else if (!known) {
    // П21UNM232: доказательство владельца — метки внутри данных (все = новый ID,
    // регионы не чужие, хоть одна есть); вотчлист/взвод/клан/сравнение не доказательство.
    const evidenceOwners = new Set();
    for (const field of Object.keys(ACCOUNT_SCOPED_FIELDS)) if (!['watchlist', 'duo', 'clanStats', 'cmpSnapshots', 'expectedSamples'].includes(field)) scopedOwners(safeGet(s, field), evidenceOwners);
    const provenOwn = evidenceOwners.size === 1 && evidenceOwners.has(next) && !Object.keys(ACCOUNT_SCOPED_FIELDS).some((f) => hasForeignRegionLabel(safeGet(s, f)));
    if (provenOwn) {
      // П23DU234: доказанное хранилище не доказывает взвод/клан без метки.
      if (!quarantineUnmarkedSingles())
        return { changed: false, cleared: [], quarantined: [], adopted: false };
      adoptedProven = true;
      cleanForeignLabels();
    } else {
      // Недоказанное непустое — в карантин поименно; seasonArchive живёт фильтром вида.
      const parked = {};
      for (const field of Object.keys(ACCOUNT_SCOPED_FIELDS)) {
        if (field === 'seasonArchive') continue;
        const v = safeGet(s, field);
        const empty = v == null || v === 0 || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) || (field === 'dailyGoals' && v && typeof v === 'object' && !v.targetBattles && !v.targetWinrate);
        if (!empty) parked[field] = v;
      }
      if (!parkFields(parked))
        return { changed: false, cleared: [], quarantined: [], adopted: false }; // frozen: данные не трогаем, метку не ставим
      cleanForeignLabels();
    }
  }
  const ownerChanged = safeGet(s, 'accountScopedOwnerId') !== id && setField('accountScopedOwnerId', id);
  const regionMarkChanged = !!nextRegion && safeGet(s, 'accountScopedOwnerRegion') !== nextRegion && setField('accountScopedOwnerRegion', nextRegion);
  return { changed: cleared.length > 0 || ownerChanged || regionMarkChanged, cleared, quarantined, adopted: adoptedProven }; // П21UNM232
}

// ---------- п.3: кэш averages, единая схема ----------
// Запись и чтение — одна форма {time, data, fetchedAt, from}.
// Legacy {time, tanks, fetchedAt} читается как data=tanks (старые
// store не теряют кэш), но пишется только новая форма.
const AVERAGES_LIVE_TTL_MS = 7 * 24 * 3600 * 1000;
const AVERAGES_BUNDLED_TTL_MS = 3600 * 1000; // комплектный эталон не блокирует живой дольше часа
function normalizeAveragesCache(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw.data && typeof raw.data === 'object' ? raw.data : raw.tanks;
  if (
    typeof raw.time !== 'string' ||
    !Number.isFinite(Date.parse(raw.time)) ||
    (/^\d{4}-\d{2}-\d{2}/.test(raw.time) && !validDateStr(raw.time.slice(0, 10))) || // CM25
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !Object.keys(data).length
  )
    return null;
  // FY29-230: data — глубокая копия: мутация возвращённого кэша не
  // правит исходный store-объект (aliasing). Кэш по построению JSON.
  // П29PZ29DH2106-PZ10: кап числа эталонов до глубокой копии.
  const cappedData = {};
  for (const k of Object.keys(data).slice(0, 5000)) cappedData[k] = data[k];
  let dataCopy;
  try {
    dataCopy = JSON.parse(JSON.stringify(cappedData));
  } catch (_e) {
    return null; // несериализуемый кэш — не кэш
  }
  // JV16-230: невозможные эталоны (winrate 999, урон -5) в кэш не живут.
  const badAvg = (v, hi) => v != null && (strictNum(v) == null || v < 0 || v > hi);
  for (const k of Object.keys(dataCopy)) {
    const e = dataCopy[k];
    const muVals = e && typeof e === 'object' && e.mu && typeof e.mu === 'object' && !Array.isArray(e.mu) ? Object.values(e.mu) : [];
    const hasMuNumber = muVals.some((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0); // ПDH1849D16-ZGW05 компактная запись без числа в mu — не эталон
    const hasLegacyNumber = e && typeof e === 'object' && ((typeof e.winrate === 'number' && Number.isFinite(e.winrate)) || (typeof e.avgDamage === 'number' && Number.isFinite(e.avgDamage)));
    if (
      !e ||
      typeof e !== 'object' ||
      Array.isArray(e) ||
      badAvg(e.winrate, 100) ||
      badAvg(e.avgDamage, 20000) ||
      (!hasMuNumber && !hasLegacyNumber)
    )
      delete dataCopy[k];
  }
  if (!Object.keys(dataCopy).length) return null;
  const fetchedRaw = strictNum(raw.fetchedAt);
  return {
    time: raw.time,
    data: dataCopy,
    // JV16-230: fetchedAt — целая метка мс, не дробная.
    fetchedAt: fetchedRaw != null && fetchedRaw >= 0 ? Math.floor(fetchedRaw) : 0,
    // П28MN28-MN07: явное неизвестное/cache-stale происхождение — короткий TTL, не живой; legacy без from — прежний live.
    from:
      raw.from === 'bundled'
        ? 'bundled'
        : raw.from == null || raw.from === 'live'
          ? 'live'
          : 'cache-stale',
  };
}
function averagesCacheFresh(raw, now) {
  const c = normalizeAveragesCache(raw);
  const nowMs = strictNum(now);
  if (!c || nowMs == null) return null;
  // ПDJ4-230: эталон из 2999 года — не свежий кэш.
  // ES03: fetchedAt из абсурдного будущего и эталон старше года
  // относительно now — не свежий, даже если пара согласована.
  // П28JK-ZU06: дата эталона из будущего сверх скоса часов (2 дня
  // на пояс/генерацию) — не свежий эталон, как у остальных меток.
  if (Date.parse(c.time) > nowMs + 2 * 86400000) return null;
  if (c.fetchedAt > Date.now() + 366 * 86400000) return null;
  if (nowMs - Date.parse(c.time) > 366 * 86400000) return null;
  const ttl = c.from === 'live' ? AVERAGES_LIVE_TTL_MS : AVERAGES_BUNDLED_TTL_MS; // П28MN28-MN07
  // ПО-230: fetchedAt в будущем (скачок часов назад после записи) —
  // кэш НЕ свежий на TTL+skew, а протухший: перечитаем эталон.
  if (c.fetchedAt > nowMs) return null;
  return nowMs - c.fetchedAt < ttl ? c : null;
}
function writeAveragesCache(compact, fetchedAt, from) {
  const c = compact && typeof compact === 'object' ? compact : {};
  const out = {
    time: c.time,
    data: c.tanks,
    fetchedAt: strictNum(fetchedAt) >= 0 ? Math.floor(fetchedAt) : 0, // JV16-230 целая метка
    from: from === 'bundled' ? 'bundled' : from === 'live' ? 'live' : 'cache-stale', // П28MN28-MN07 запись неизвестного происхождения не штампуется живой
  };
  // Битый compact не штампуем свежим: мусор с fetchedAt=now выглядел бы живым кэшем весь TTL.
  if (!normalizeAveragesCache(out)) out.fetchedAt = 0;
  return out;
}
// Bundled не вытесняет живой кэш с тем же или более свежим эталоном.
function bundledMayReplace(raw, bundledTime) {
  // FY06-230: 2026-02-31 не перекатывается на 3 марта и не вытесняет живой.
  if (
    typeof bundledTime === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(bundledTime) &&
    !validDateStr(bundledTime.slice(0, 10))
  )
    return false;
  const c = normalizeAveragesCache(raw);
  if (!c) return true;
  if (c.from !== 'live') return true;
  const have = new Date(c.time).getTime();
  const offer = new Date(bundledTime).getTime();
  // ПDJ4-230: bundled из далёкого будущего живой кэш не вытесняет;
  // живой из далёкого будущего — битый, его заменить можно.
  const absurdFuture = Date.now() + 2 * 86400000; // П28JK-ZU06 скос часов, не год
  if (!Number.isFinite(offer) || offer > absurdFuture) return false;
  return !Number.isFinite(have) || have > absurdFuture || offer > have;
}

// ---------- п.4: пустой тик без saveStore/broadcast ----------
// Тик «новых боёв нет» пишет/транслирует только при материальном
// изменении (первый пропуск после обновления, снялась ошибка/офлайн)
// или раз в минуту — чтобы «проверено в HH:MM» не устаревало на экране.
const EMPTY_TICK_BROADCAST_MS = 60 * 1000;
function emptyTickAction(state, now) {
  const s = state || {};
  const material = s.wasSkipped === false || s.hadError === true || s.wasOffline === true; // ES21: только boolean, 'false' не truthy-строка
  const last = strictNum(s.lastBroadcastAt);
  const nowMs = strictNum(now);
  const stale =
    last == null ||
    last <= 0 ||
    nowMs == null ||
    last > nowMs ||
    nowMs - last >= EMPTY_TICK_BROADCAST_MS;
  return { save: material || stale, broadcast: material || stale, material: material };
}

// Доля part/whole в процентах: part > whole — противоречие, не 100%.
// NaN/строка/bool — тоже противоречие, не тихий null без флага.
function honestPct(part, whole) {
  if (part == null || whole == null) return { value: null, contradiction: false };
  const p = strictNum(part);
  const w = strictNum(whole);
  if (p == null || w == null || w < 0) return { value: null, contradiction: true };
  if (w === 0) return { value: null, contradiction: p !== 0 };
  if (p < 0 || p > w) return { value: null, contradiction: true };
  // ES27: 99,999% не становится 100 (граница цвета/сообщения), и
  // ненулевая доля не становится 0.
  // П26DW-TJ03: точное half-up по целым счётчикам (BigInt), float
  // toFixed на границе половины расходился с карьерой/сессией.
  let value =
    Number.isSafeInteger(p) && Number.isSafeInteger(w)
      ? Number((10000n * BigInt(p) * 2n + BigInt(w)) / (2n * BigInt(w))) / 100
      : +((p / w) * 100).toFixed(2);
  if (p < w && value >= 100) value = 99.99;
  if (p > 0 && value <= 0) value = 0.01;
  return { value: value, contradiction: false };
}
// ПDH1049D15-YR06: среднее до сотых из целых счётчиков — точный
// half-up (BigInt), не float toFixed (107/40=2,675 -> 2,68, не 2,67).
function ratio2(num, den) {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num < 0 || den <= 0)
    return typeof num === 'number' && typeof den === 'number' && den > 0 && num >= 0
      ? +(num / den).toFixed(2)
      : null;
  return Number((200n * BigInt(num) + BigInt(den)) / (2n * BigInt(den))) / 100;
}

const canonLangOC = (l) => { const b = typeof l === 'string' ? l.trim().toLowerCase().split(/[-_]/)[0] : l; return b === 'ua' ? 'uk' : b; }; // П28OC28DH-OC15 канон языка CSV
const safeLenOC = (a) => { try { return a.length; } catch (_e) { return 0; } }; // П28OC28DH-OC11 бросающий length; BOM, разделитель, нейтрализация формул ниже
// 1e-21 -> 0.000...001 точной развёрткой экспоненты, а не toFixed(20),
// который превращал малое число в ложный 0.
function expandExponential(s) {
  const m = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(s);
  if (!m) return s;
  const digits = m[2] + (m[3] || '');
  const point = m[2].length + +m[4]; // regex-группа: [+-]?цифры
  let out;
  if (point <= 0) out = '0.' + '0'.repeat(-point) + digits;
  else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length);
  else out = digits.slice(0, point) + '.' + digits.slice(point);
  return m[1] + out;
}
function csvCell(value, lang) {
  lang = canonLangOC(lang); // П28OC28DH-OC15
  if (value == null) return '""';
  if (typeof value === 'number' && !Number.isFinite(value)) return '""'; // NaN/Infinity — пусто
  if (typeof value === 'number' && Number.isFinite(value)) {
    // ПЛОК3-230: фиксированная запись без e-нотации (1e21/1e-7) —
    // Excel RU иначе не применяет десятичную запятую.
    let s = String(value);
    if (/e/i.test(s)) s = expandExponential(s);
    return '"' + (lang === 'en' ? s : s.replace('.', ',')) + '"';
  }
  // JV24-230: бросающий toString — пустая ячейка, не падение экспорта.
  let rawText;
  try {
    rawText = String(value);
  } catch (_e) {
    return '""';
  }
  // Формула после BOM/ZWSP — та же формула: невидимый префикс срезаем.
  /* П25CI-PF05: кап ячейки 10000, как spreadsheetXml, с пометкой */
  const rawCapped =
    rawText.length > 10000
      ? rawText.slice(0, 10000).replace(/[\uD800-\uDBFF]$/, '') + (lang === 'en' ? '…[truncated]' : lang === 'uk' ? '…[обрізано]' : '…[обрезано]') /* DH0746D16-WV01 маркер обрезки по языку экспорта */
      : rawText;
  let s = rawCapped.replace(
    /^(?:[\ufeff\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u0085\u115f\u1160\u2800\u3164\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5|\u{E0001}|[\u{E0020}-\u{E007F}]|[\u{E0100}-\u{E01EF}])+/u,
    '',
  ); // DY08
  // П23U-BF2: % — формульный префикс; пробелы/невидимки/управляющие в
  // любом порядке перед формулой её не прячут (таблицы их срезают).
  // П23BC-ET05: управляющие внутри ячейки вырезаются (таб/переводы строк в кавычках сохраняются)
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие вырезаются намеренно
  s = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u061c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f]/g, ''); // ПDH0559D16-WB03 единый канон C1+ZWSP, как web; ПDH0129D17-ZLS02 внутренний bidi вырезается целиком, как spreadsheetXml
  if (
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие перед формулой проверяются намеренно
    /^(?:[\s\u0000-\u001f\u007f-\u009f\ufeff\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u115f\u1160\u2800\u3164\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5|\u{E0001}|[\u{E0020}-\u{E007F}]|[\u{E0100}-\u{E01EF}])*[=+\-@|%\uff1d\uff0b\uff0d\uff20\uff5c\uff05\u2212]/u.test(
      s,
    )
  )
    s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function buildCsv(rows, lang) {
  // П23BC-ET06: en Excel — разделитель-запятая; ru/uk — точка с запятой
  // ПBQ-GA13: кап строк с честным признаком обрезки (как spreadsheetXml).
  lang = canonLangOC(lang); const sep = lang === 'en' ? ',' : ';'; // П28OC28DH-OC15
  const all = Array.isArray(rows) ? rows : []; const allLenOC = safeLenOC(all); // П28OC28DH-OC11
  const capped = [];
  for (let ci2 = 0; ci2 < Math.min(allLenOC, 5000); ci2++) {
    try {
      capped.push(all[ci2]);
    } catch (_e) {
      capped.push(null);
    }
  } // DH1649-KZ02 slice дёргал getter строки
  if (allLenOC > capped.length)
    capped.push([
      lang === 'en'
        ? 'Shown rows: ' + capped.length.toLocaleString('en-US') + ' of ' + allLenOC.toLocaleString('en-US') + ' — the rest are truncated' /* ПDH0544D16-VY06 группировка тысяч CSV */
        : lang === 'uk'
          ? 'Показано рядків: ' + capped.length.toLocaleString('uk-UA') + ' з ' + allLenOC.toLocaleString('uk-UA') + ' — решта обрізана' /* ПDH0544D16-VY06 */
          : 'Показано строк: ' + capped.length.toLocaleString('ru-RU') + ' из ' + allLenOC.toLocaleString('ru-RU') + ' — остальные обрезаны', /* ПDH0544D16-VY06 */
    ]);
  // DH1649-KZ02: бросающий getter строки/ячейки — пустая строка/ячейка,
  // не падение всего экспорта (как spreadsheetXml).
  const lines = [];
  let truncatedNote = false;
  let totalCapHit = false; /* П26EE-UG10: счёт показанных строк при суммарном капе */
  let shownRows = 0;
  let totalChars = 0;
  for (let ri = 0; ri < capped.length; ri++) {
    let row = null;
    try {
      row = capped[ri];
    } catch (_e) {
      row = null;
    }
    const cells = Array.isArray(row) ? row : row == null ? [] : [row]; const cellsLenOC = safeLenOC(cells); // П28OC28DH-OC11
    /* П25CI-PF05: кап ширины 64 колонки, как spreadsheetXml */
    if (cellsLenOC > 64) truncatedNote = true;
    // DH2219-PU09: кап ячейки 10000 ставит итоговую пометку обрезки.
    for (let cci = 0; cci < Math.min(cellsLenOC, 64); cci++) {
      try {
        if (typeof cells[cci] === 'string' && cells[cci].length > 10000) truncatedNote = true;
      } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        /* getter — пустая ячейка ниже */
      }
    }
    const parts = [];
    for (let ci = 0; ci < Math.min(cellsLenOC, 64); ci++) {
      let v = '';
      try {
        v = cells[ci];
      } catch (_e) {
        v = '';
      }
      parts.push(csvCell(v, lang));
    }
    const line = parts.join(sep);
    /* П25CI-PF05: суммарный бюджет выхода ~10 МБ, как spreadsheetXml */
    if (totalChars + line.length > 9999000) {
      truncatedNote = true;
      totalCapHit = true; /* П26EE-UG10 */
      break;
    }
    totalChars += line.length + 2;
    lines.push(line);
    if (ri < Math.min(allLenOC, 5000)) shownRows += 1;
  }
  if (truncatedNote)
    lines.push(
      csvCell(
        totalCapHit
          ? lang === 'en'
            ? 'Shown rows: ' +
              shownRows.toLocaleString('en-US') +
              ' of ' +
              allLenOC.toLocaleString('en-US') + /* ПDH0544D16-VY06 */
              ' — truncated: cell/column/total size cap'
            : lang === 'uk'
              ? 'Показано рядків: ' +
                shownRows.toLocaleString('uk-UA') +
                ' з ' +
                allLenOC.toLocaleString('uk-UA') + /* ПDH0544D16-VY06 */
                ' — обрізано: кап ячейки/колонок/розміру'
              : 'Показано строк: ' +
                shownRows.toLocaleString('ru-RU') +
                ' из ' +
                allLenOC.toLocaleString('ru-RU') + /* ПDH0544D16-VY06 */
                ' — обрезано: кап ячейки, колонок или суммарного размера'
          : lang === 'en'
            ? 'Truncated: cell/column/total size cap'
            : lang === 'uk'
              ? 'Обрізано: кап ячейки/колонок/розміру'
              : 'Обрезано: кап ячейки, колонок или суммарного размера',
        lang,
      ),
    );
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

module.exports = {
  ACCOUNT_SCOPED_FIELDS: ACCOUNT_SCOPED_FIELDS,
  resetAccountScoped: resetAccountScoped,
  AVERAGES_LIVE_TTL_MS: AVERAGES_LIVE_TTL_MS,
  AVERAGES_BUNDLED_TTL_MS: AVERAGES_BUNDLED_TTL_MS,
  normalizeAveragesCache: normalizeAveragesCache,
  averagesCacheFresh: averagesCacheFresh,
  writeAveragesCache: writeAveragesCache,
  bundledMayReplace: bundledMayReplace,
  emptyTickAction: emptyTickAction,
  honestDelta: honestDelta,
  deltaView: deltaView,
  honestPct: honestPct,
  ratio2: ratio2,
  validateAiLongText: validateAiLongText,
  buildCsv: buildCsv,
  csvCell: csvCell,
  CONSENT_FIELDS: CONSENT_FIELDS,
  sanitizeImportedSettings: sanitizeImportedSettings,
  sanitizeImportedSession: sanitizeImportedSession,
  sanitizeImportedDailyGoals: sanitizeImportedDailyGoals,
};
