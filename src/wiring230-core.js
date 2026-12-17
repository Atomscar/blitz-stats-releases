// wiring230-core.js — 2.3.0, headroom-распил
// wiring230.js (593): чистый блок здоровья (healthView/
// noteDiagnostics + KNOWN_CHECK_IDS) вынесен дословно в
// фабрику ядра; родитель получает те же функции (=== в его
// API, порядок ключей прежний), остальная проводка — в нём.
const Health230 = require('./health230.js');
const { safeGet, trySet, scrubErrorText } = require('./wiring-diag230.js');
const KNOWN_CHECK_IDS = new Set(
  'wg-api internet snapshots cache update-channel licence offline-assets integrity widget ui layout data anomalies wg-fields ai store'.split(
    ' ',
  ),
); // GM17
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function createWiringHealth230(deps) {
  // ПLR11-230: битые/отсутствующие deps — честные заглушки, не throw
  // и не ложный успех записи.
  const storeFn = safeGet(deps, 'store');
  const rawStoreFn = safeGet(deps, 'rawStore');
  const logFn = safeGet(deps, 'log');
  const store = typeof storeFn === 'function' ? storeFn : () => ({});
  const rawStore = typeof rawStoreFn === 'function' ? rawStoreFn : () => null;
  const log = typeof logFn === 'function' ? logFn : () => {};
  const dRaw = safeGet(deps, 'deps');
  const d = isObj(dRaw) ? dRaw : {}; // живой d родителя: d.saveStore как раньше
  const checksLen = (arr) => {
    try {
      const n = arr.length;
      return Number.isSafeInteger(n) && n >= 0 ? n : 0;
    } catch {
      return -1; // бросающий length — truncated, не «всё здорово»
    }
  };
  function healthView(diagChecks) {
    const s = store();
    const checks = Array.isArray(diagChecks) ? diagChecks : [];
    const byId = Object.create(null);
    const rank = { ok: 0, warn: 1, fail: 2 };
    let unknownStatus = false;
    // ПLR10-230: хвост за капом 1000 не молчит: fail на позиции 1001
    // раньше давал selfHeal 'none' («всё здорово»).
    const totalChecks = checksLen(checks);
    const truncatedChecks = totalChecks < 0 || totalChecks > 1000;
    if (truncatedChecks) unknownStatus = true;
    // KW13/KW14-230: индекс+safeGet и кап скана до петли (getter элемента
    // не роняет healthView, 200k checks не сканируются целиком).
    for (let i = 0; i < Math.min(Math.max(totalChecks, 0), 1000); i++) {
      const c = safeGet(checks, i);
      const id = safeGet(c, 'id');
      const status = safeGet(c, 'status');
      // AU30: дубль id — побеждает худший статус, поздний ok не
      // маскирует ранний fail.
      if (typeof id === 'string' && KNOWN_CHECK_IDS.has(id) && Object.hasOwn(rank, status)) {
        if (byId[id] === undefined || rank[status] > rank[byId[id]]) byId[id] = status;
      } else if (
        // GM16/HA17/JI03: неизвестный статус/id (в т.ч. не-строка)
        // с warn/fail — не «всё здорово».
        (KNOWN_CHECK_IDS.has(id) && status !== 'skip') ||
        (!KNOWN_CHECK_IDS.has(id) && (status === 'fail' || status === 'warn'))
      ) {
        unknownStatus = true;
      }
    }
    const healRaw = Health230.selfHealNext({
      cacheBroken: byId.cache === 'fail',
      aiDead: byId.ai === 'fail',
      widgetDead: byId.widget === 'fail',
      channelDead: byId['update-channel'] === 'fail',
      storeBroken: byId.store === 'fail',
      attempts: isObj(safeGet(s, 'selfHealAttempts')) ? safeGet(s, 'selfHealAttempts') : {},
    });
    const heal =
      unknownStatus && healRaw.action === 'none'
        ? {
            action: 'give-up',
            label: 'статус проверки неизвестен — нужна диагностика',
            record: { at: null, action: 'give-up', pending: [] },
          }
        : healRaw;
    return {
      storeShape: Health230.validateStoreShape(s, {
        // FD06: версия не сверяется сама с собой: правдоподобна только
        // целая 1..10 (как diagAiStoreStateOf), 2.5/999 — повреждение.
        version:
          Number.isInteger(safeGet(s, 'schemaVersion')) &&
          safeGet(s, 'schemaVersion') >= 1 &&
          safeGet(s, 'schemaVersion') <= 10
            ? safeGet(s, 'schemaVersion')
            : 1,
        required: { settings: 'object', schemaVersion: 'number' },
      }),
      unknownTags: Health230.unknownTagStats(
        Array.isArray(safeGet(s, 'replayFeed')) ? safeGet(s, 'replayFeed') : [],
      ),
      historyTrend: Health230.healthTrend(
        Array.isArray(safeGet(s, 'healthHistory230')) ? safeGet(s, 'healthHistory230') : [],
      ),
      selfHeal: heal,
      truncated: truncatedChecks,
      wgSchemaBaseline: Health230.schemaFingerprint(
        isObj(safeGet(s, 'career')) ? safeGet(s, 'career') : {},
      ),
    };
  }
  // После прогона диагностики: дневной снапшот здоровья (п.77) в store.
  function noteDiagnostics(result) {
    // JI18: бросающие getter'ы result/checks/id — битая проверка, не throw.
    const resultChecks = safeGet(result, 'checks');
    if (!Array.isArray(resultChecks)) return false;
    const s = rawStore();
    if (!s) return false; // EO03: история не пишется во временный {}
    const now = new Date();
    // ПЧАС4-230: игровой день 05:00, как везде, не календарный.
    now.setHours(now.getHours() - 5);
    const day =
      String(now.getFullYear()).padStart(4, '0') +
      '-' +
      String(now.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(now.getDate()).padStart(2, '0');
    const checks = Object.create(null);
    const rank = { ok: 0, warn: 1, fail: 2 };
    // AU32: worst считается из самих проверок; заявленный worst=fail
    // при всех ok не пишет ложный fail в историю.
    let worst = null;
    // ПLR10-230: обрезанный хвост — история не пишется как 'ok'.
    const totalResultChecks = checksLen(resultChecks);
    const truncatedResult = totalResultChecks < 0 || totalResultChecks > 1000;
    for (let i = 0; i < Math.min(Math.max(totalResultChecks, 0), 1000); i++) {
      // KW14-230
      const c = safeGet(resultChecks, i);
      const id = safeGet(c, 'id');
      const status = safeGet(c, 'status');
      if (KNOWN_CHECK_IDS.has(id) && Object.hasOwn(rank, status)) {
        // GM17
        if (checks[id] === undefined || rank[status] > rank[checks[id]]) {
          checks[id] = status;
        }
        if (worst == null || rank[status] > rank[worst]) worst = status;
      }
    }
    if (truncatedResult && (worst == null || worst === 'ok')) worst = 'warn';
    // ПJ-ЗДОР230: пустой/unknown прогон не пишется в историю как warn.
    if (worst == null) return false;
    // JI17: циклическая/битая история — сравнение без JSON.stringify
    // сырого store (circular бросал); append сам фильтрует мусор.
    const prevHistory = safeGet(s, 'healthHistory230');
    const nextHistory = Health230.healthHistoryAppend(prevHistory, {
      day,
      status: worst,
      checks,
    });
    const before = JSON.stringify(
      Health230.healthHistoryAppend(prevHistory, { day: '0000-00-00', status: 'ok', checks: {} }),
    );
    // DI35: frozen store — запись потеряна, возвращаем false.
    if (!trySet(s, 'healthHistory230', nextHistory)) return false;
    if (JSON.stringify(nextHistory) !== before) {
      // ПLR11-230: нет saveStore — запись не утверждена, честный false,
      // а не true без записи на диск; log может отсутствовать.
      const saveStore = safeGet(d, 'saveStore');
      if (typeof saveStore !== 'function') return false;
      try {
        saveStore();
      } catch (e) {
        log('[wiring] save failed: ' + scrubErrorText(e));
        return false;
      }
      return true;
    }
    return false;
  }
  return { healthView, noteDiagnostics };
}

module.exports = { createWiringHealth230 };
