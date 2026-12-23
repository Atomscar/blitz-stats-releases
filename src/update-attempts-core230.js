// update-attempts-core230.js — чистые формы журнала попыток обновления: нормализация, marker NSIS, классификация подписей, UI/report view. Процент NSIS не выдумывается: после installer-launched percent=null,
// итог доказывается marker + версия + integrity.
const crypto = require('node:crypto');
const { sanitizeReason } = require('./ota-max230.js');
const { hasDuplicateJsonKeys } = require('./delta-blockmap-core230.js'); // П23BO-FV02, уже в build.files
// biome-ignore format: компактно (лимит строк модуля)
const PHASES = Object.freeze([ 'checking', 'downloading', 'verifying', 'installer-launched', 'app-quit', 'installer-result', 'first-launch', 'integrity', 'completed', 'failed', 'cancelled', 'partial', 'unknown', ]); // DH0206D17-ZLY07 константы журнала заморожены
const MODES = Object.freeze(['delta', 'full', 'manual', 'portable']);
const OUTCOMES = Object.freeze([
  'in-progress',
  'completed',
  'failed',
  'cancelled',
  'partial',
  'unknown',
]);
// biome-ignore format: компактно (лимит строк модуля)
const MARKER_PHASES = Object.freeze([ 'installer-started', 'staging-ready', 'swapped', 'completed', 'failed', 'cancelled', ]);
// biome-ignore format: компактно (лимит строк модуля)
const PHASE_LABELS = Object.freeze({ checking: 'Проверка канала', downloading: 'Скачивание', verifying: 'Проверка установщика', 'installer-launched': 'Установщик запущен', 'app-quit': 'Приложение закрывается', 'installer-result': 'Результат установщика', 'first-launch': 'Первый запуск', integrity: 'Проверка целостности файлов', completed: 'Установка завершена полностью', failed: 'Установка не завершилась', cancelled: 'Установка отменена', partial: 'Установка встала частично', unknown: 'Итог установки не доказан', });
// biome-ignore format: компактно (лимит строк модуля)
const OUTCOME_LABELS = Object.freeze({ 'in-progress': 'идёт', completed: 'полная успешная', failed: 'ошибка', cancelled: 'отменена', partial: 'частичная', unknown: 'не доказано', });
function safeGet(obj, key) {
  try {
    return obj && typeof obj === 'object' ? obj[key] : undefined;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
function cleanVersion(value) {
  const text = typeof value === 'string' ? value.trim().replace(/^v(?=\d)/, '') : ''; // ПDH1646D16-ZFG01 v-префикс журнала как у канала
  // П23BO-FV04: строгий semver канала; ведущий ноль — не версия.
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.test(
    text,
  )
    ? text
    : null;
}
function cleanAttemptId(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(text) ? text : null;
}
function cleanToken(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}
function cleanBool(value) {
  return value === true ? true : value === false ? false : null;
}
function cleanCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}
// DH1009-EM05: метка времени валидна только в диапазоне Date —
// MAX_SAFE_INTEGER в журнале не роняет publicAttempt RangeError'ом.
function cleanTimestamp(value) {
  const n = cleanCount(value);
  return n != null && n <= 8640000000000000 ? n : null;
}
function cleanPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value >= 100 ? 100 : Math.max(0, Math.floor(value));
}
function cleanText(value) {
  if (value == null) return '';
  return sanitizeReason(String(value));
}
function cleanCode(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(text) ? text : null;
}
function sha512Fingerprint(value) {
  if (typeof value !== 'string' || value.length < 16) return null;
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 16);
}
function repairFor(outcome, errorCode) {
  const code = String(errorCode || '').toLowerCase();
  if (outcome === 'completed') return { action: 'none', text: 'Действий не требуется.' };
  // П23UJ232: понижение — не частичная установка: код блокировки старше
  // советов partial/cancelled, восстановление файлов не предлагается.
  if (code.includes('downgrade-blocked')) {
    return {
      action: 'none',
      text: 'Понижение версии обновлением не ставится; действий не требуется.',
    }; // ПDH1646D16-ZFG03
  }
  if (outcome === 'partial') {
    return {
      action: 'repair-integrity',
      text: 'Запустите восстановление файлов в диагностике; если не поможет — поставьте установщик поверх.',
    };
  }
  if (outcome === 'cancelled') {
    return { action: 'retry-update', text: 'Нажмите «Обновить» ещё раз, когда будете готовы.' };
  }
  if (outcome === 'unknown') {
    return {
      action: 'check-journal',
      text: 'Откройте журнал обновлений и повторите проверку; успех не считается доказанным.',
    };
  }
  if (code.includes('sha512') || code.includes('size-mismatch')) {
    return { action: 'redownload', text: 'Скачайте обновление заново: файл не прошёл проверку.' };
  }
  if (code.includes('eacces') || code.includes('antivirus') || code.includes('launch')) {
    return {
      action: 'retry-install',
      text: 'Повторите установку; если антивирус блокирует установщик — скачайте его вручную с сайта.',
    };
  }
  if (code.includes('app-not-closed')) {
    return {
      action: 'close-app',
      text: 'Закройте приложение через трей, чтобы уже запущенный установщик продолжил работу.',
    };
  }
  if (outcome === 'failed') {
    return {
      action: 'retry-or-manual',
      text: 'Повторите обновление или поставьте установщик вручную поверх.',
    };
  }
  return { action: 'wait', text: 'Дождитесь завершения текущего этапа.' };
}
function normalizeIntegrity(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // П25CW-QS05: extra-only — отдельная правда, не «повреждена или отсутствует»: счётчик, имена с капом, прочие проблемы.
  const extraRaw = safeGet(value, 'extraNames');
  // biome-ignore format: компактно (лимит строк модуля)
  return { ok: cleanBool(safeGet(value, 'ok')), badCount: cleanCount(safeGet(value, 'badCount')), missingCount: cleanCount(safeGet(value, 'missingCount')), extraCount: cleanCount(safeGet(value, 'extraCount')), extraNames: Array.isArray(extraRaw) ? extraRaw.filter((x) => typeof x === 'string').slice(0, 5).map((x) => cleanText(x).slice(0, 120)).filter(Boolean) : [], issueCount: cleanCount(safeGet(value, 'issueCount')), versionMismatch: cleanVersion(safeGet(value, 'versionMismatch')), manifestMissing: cleanBool(safeGet(value, 'manifestMissing')) };
}
// П25CW-QS05: доказанный extra-only — ok упал только из-за лишних файлов: свои целы, подпись/свежесть без проблем.
// biome-ignore format: компактно (лимит строк модуля)
function integrityExtraOnly(i) { return !!(i && i.ok === false && (i.extraCount || 0) > 0 && i.issueCount === 0 && i.badCount === 0 && i.missingCount === 0 && i.manifestMissing === false && !i.versionMismatch /* ПDH1226D16-ZCN01 extra-only доказан только явным manifestMissing=false */); } // П27FF-VX03: extra-only доказан только явными нулями счётчиков
function normalizeEvent(raw, phaseIn) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // П29OR29-OR05: фаза, уже прочитанная для проверки, не перечитывается.
  const phase = phaseIn !== undefined ? phaseIn : cleanToken(safeGet(raw, 'phase'), PHASES, null);
  const at = cleanTimestamp(safeGet(raw, 'at'));
  if (!phase || at == null) return null;
  // DH1406-IB10: процент события согласован с байтами, не наоборот.
  let evBytesDownloaded = cleanCount(safeGet(raw, 'bytesDownloaded'));
  const evBytesTotal = cleanCount(safeGet(raw, 'bytesTotal'));
  let evPercent = cleanPercent(safeGet(raw, 'percent'));
  if (evBytesDownloaded != null && evBytesTotal != null && evBytesDownloaded > evBytesTotal) {
    evBytesDownloaded = null;
    evPercent = null;
  } else if (evBytesDownloaded != null && evBytesTotal > 0) {
    evPercent = cleanPercent((100 * evBytesDownloaded) / evBytesTotal); // DH1459-IX06: 999/1000 — не 100%
  } else if (evBytesTotal === 0) evPercent = null; // П28LW28-LZ04: событие 0/0 без процента, как попытка (RH02)
  // П24AZ-MA05: процент только у downloading/verifying, не выдумывается.
  if (phase !== 'downloading' && phase !== 'verifying') evPercent = null;
  return {
    at,
    phase,
    eventKey: cleanCode(safeGet(raw, 'eventKey')),
    detail: cleanText(safeGet(raw, 'detail')),
    percent: evPercent,
    bytesDownloaded: evBytesDownloaded,
    bytesTotal: evBytesTotal,
    downloadAttempt: cleanCount(safeGet(raw, 'downloadAttempt')),
    errorCode: cleanCode(safeGet(raw, 'errorCode')),
  };
}
function normalizeAttempt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const attemptId = cleanAttemptId(safeGet(raw, 'attemptId'));
  const startedAt = cleanTimestamp(safeGet(raw, 'startedAt'));
  if (!attemptId || startedAt == null) return null;
  let outcome = cleanToken(safeGet(raw, 'outcome'), OUTCOMES, 'unknown');
  let errorCode = cleanCode(safeGet(raw, 'errorCode')); // ПDH1646D16-ZFG03 код понижения ниже
  const integrity = normalizeIntegrity(safeGet(raw, 'integrity'));
  let phase = cleanToken(safeGet(raw, 'phase'), PHASES, 'unknown');
  // П23BO-FV05: completed при плохой целостности/фазе — partial.
  const integrityBad =
    integrity &&
    !integrityExtraOnly(integrity) && // П25CW-QS05
    (integrity.ok === false ||
      (integrity.badCount || 0) > 0 ||
      (integrity.missingCount || 0) > 0 ||
      (integrity.issueCount || 0) > 0 || // П27FF-VX02: проблемы подписи/манифеста при любом ok — не completed
      integrity.manifestMissing === true ||
      !!integrity.versionMismatch);
  // HG01/HG02-230: согласованность остальных полей completed; поля
  // читаются один раз (KPR5-UA-230).
  const installKindRaw = cleanToken(
    safeGet(raw, 'installKind'),
    ['unknown', 'full', 'partial', 'not-installed'],
    null,
  );
  const installerPhaseRaw = cleanToken(safeGet(raw, 'installerPhase'), MARKER_PHASES, null);
  const installerExitRaw = safeGet(raw, 'installerExitCode');
  const installerExitCode = Number.isSafeInteger(installerExitRaw) ? installerExitRaw : null;
  const signatureOkRaw = cleanBool(safeGet(raw, 'signatureOk')); // DH1406-IB03 читаем один раз
  // DH1624-KK04: шкала событий и направление версий — та же согласованность:
  // completed при failed/cancelled в events или toVersion не выше fromVersion
  // не «полная успешная».
  // П29OR29-OR05: events читаются один раз и нормализуются сразу —
  // проверка согласованности и результат видят один снимок, flip-getter
  // (events/toVersion/fromVersion) не подставляет непроверенное.
  const eventsPreRaw = safeGet(raw, 'events');
  let eventBad = false;
  const seenEvents = new Set();
  /* DH0026D17-ZKZ06 кап шкалы 500 до тяжёлой нормализации: первое
     событие и последние 499; eventBad ищется дешёвым предсканом по
     всем сырым событиям, противоречие completed не теряется. */
  const rawEventsZKZ = Array.isArray(eventsPreRaw) ? eventsPreRaw : [];
  for (let i = 0; i < rawEventsZKZ.length; i++) {
    const e = safeGet(rawEventsZKZ, i);
    const ph =
      e && typeof e === 'object' && !Array.isArray(e)
        ? cleanToken(safeGet(e, 'phase'), PHASES, null)
        : null;
    if (ph === 'failed' || ph === 'cancelled' || ph === 'partial') eventBad = true;
  }
  const retainedZKZ =
    rawEventsZKZ.length > 500 ? [rawEventsZKZ[0], ...rawEventsZKZ.slice(-499)] : [...rawEventsZKZ];
  const eventsAllZKZ = retainedZKZ
    .map((e) => {
      const ph =
        e && typeof e === 'object' && !Array.isArray(e)
          ? cleanToken(safeGet(e, 'phase'), PHASES, null)
          : null;
      if (ph === 'failed' || ph === 'cancelled' || ph === 'partial') eventBad = true; // ПDH1226D16-ZCN02 partial в шкале противоречит completed
      return normalizeEvent(e, ph);
    })
    .filter(Boolean)
    // П23BO-FV06: шкала сортируется по at и дедуплицируется.
    .sort((a, b) => a.at - b.at || (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
    .filter((e) => {
      const key = JSON.stringify(e);
      if (seenEvents.has(key)) return false;
      seenEvents.add(key);
      return true;
    });
  const events =
    eventsAllZKZ.length > 500
      ? [eventsAllZKZ[0], ...eventsAllZKZ.slice(-499)] /* DH0026D17-ZKZ06 */
      : eventsAllZKZ;
  const fromV = cleanVersion(safeGet(raw, 'fromVersion'));
  const toV = cleanVersion(safeGet(raw, 'toVersion'));
  // П24AT-LH02: build-метаданные (+build) отрезаются до ядра и
  // prerelease: 2.3.0+build — ядро 2.3.0, а не NaN в третьей части.
  const verCore = (v) => (v ? v.split('+')[0] : v);
  // П26DQ-SS04: компоненты ядра — строки цифр, сравнение точное
  // (длина, затем лексикографически), как prerelease RH03: Number
  // терял направление на компонентах из двадцати цифр.
  const verParts = (v) =>
    v
      ? verCore(v)
          .split('-')[0]
          .split('.')
          .map((n) => (/^\d+$/.test(n) ? n.replace(/^0+(?=\d)/, '') : n))
      : null;
  const corePartCmp = (a, b) => {
    const na = /^\d+$/.test(a) ? a : null;
    const nb = /^\d+$/.test(b) ? b : null;
    if (na != null && nb != null && na !== nb)
      return na.length !== nb.length ? (na.length < nb.length ? -1 : 1) : na < nb ? -1 : 1;
    if (na != null && nb == null) return 1;
    if (na == null && nb != null) return -1;
    return a === b ? 0 : a < b ? -1 : 1;
  };
  const fp = verParts(fromV);
  const tp = verParts(toV);
  // DH1639-KS01: равное ядро — semver: stable новее prerelease, beta.2 новее
  // beta.1 (как compareVersions ota-max230), честный апгрейд не partial.
  const preOf = (v) => {
    const core = verCore(v);
    return core?.includes('-') ? core.slice(core.indexOf('-') + 1).split('.') : null;
  };
  const preCmp = (a, b) => {
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] == null) return -1;
      if (b[i] == null) return 1;
      const na = /^\d+$/.test(a[i]) ? a[i].replace(/^0+(?=\d)/, '') : null;
      const nb = /^\d+$/.test(b[i]) ? b[i].replace(/^0+(?=\d)/, '') : null;
      // П25DC-RH03: числовой prerelease сравнивается точно (длина, затем
      // лексикографически), как compareVersions: Number терял точность
      // на больших id и журнал путал направление версий.
      if (na != null && nb != null && na !== nb)
        return na.length !== nb.length ? (na.length < nb.length ? -1 : 1) : na < nb ? -1 : 1;
      if (na != null && nb == null) return -1;
      if (na == null && nb != null) return 1;
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return 0;
  };
  const coreCmp =
    fp && tp
      ? corePartCmp(tp[0], fp[0]) || corePartCmp(tp[1], fp[1]) || corePartCmp(tp[2], fp[2])
      : null; // П26DQ-SS04
  // П24AT-LH01: partial — только строгое понижение. Ремонтная
  // переустановка той же версии (from=to, marker completed, целостность
  // цела) — честный completed, а не «частичная установка».
  const versionNotHigher =
    fp && tp && (coreCmp < 0 || (coreCmp === 0 && preCmp(preOf(toV), preOf(fromV)) < 0));
  if (outcome === 'completed') {
    if (
      eventBad ||
      versionNotHigher ||
      integrityBad ||
      ['failed', 'partial', 'cancelled'].includes(phase) ||
      installKindRaw === 'partial' ||
      installerPhaseRaw === 'failed' ||
      installerPhaseRaw === 'cancelled' ||
      // DH1406-IB03: плохая подпись, код ошибки и промежуточная фаза
      // установщика не уживаются с completed.
      signatureOkRaw === false ||
      errorCode ||
      (installerPhaseRaw != null && installerPhaseRaw !== 'completed') ||
      (installerExitCode != null && installerExitCode !== 0)
    )
      outcome = 'partial';
    else if (installKindRaw === 'not-installed') outcome = 'failed';
    else if (installKindRaw === 'unknown' || phase !== 'completed') outcome = 'unknown';
    // П24BM-NM03: полная успешная — только маркер установщика completed,
    // целевая версия и целая целостность вместе; без любого — не доказан.
    // biome-ignore format: П28NL28-NL03 компактно, длинный модуль не растёт
    else if (
      installerPhaseRaw !== 'completed' || !toV || !fromV || signatureOkRaw !== true || installerExitCode !== 0 || /* DH1144D16-ZBX01/02/03: направление, подпись и exitCode=0 — доказательства, не отсутствие опровержения */
      !integrity ||
      (integrity.ok !== true && !integrityExtraOnly(integrity)) || // П25CW-QS05
      integrity.badCount !== 0 || // П27FF-VX03: неизвестный счётчик — не ноль
      integrity.missingCount !== 0 ||
      (integrity.issueCount || 0) > 0 || // П27FF-VX02
      integrity.manifestMissing !== false || // ПDH1226D16-ZCN01 отсутствие манифеста опровергнуто явным false, не молчанием
      integrity.versionMismatch
    )
      outcome = 'unknown';
  }
  // П24AZ-MA04: тот же проход согласованности для всех outcome:
  // failed/cancelled/in-progress не уживаются с phase=completed и
  // installKind=full — журнал не говорит «ошибка» и «установка полная»
  // одновременно. Фаза приводится к исходу, full остаётся только у
  // честного completed.
  let installKind = installKindRaw;
  // ПDH0246D16-TX07: полная матрица фаза/итог (completed выше понижен честно).
  if (
    ['failed', 'cancelled', 'partial'].includes(phase) &&
    ['in-progress', 'unknown'].includes(outcome)
  )
    outcome = phase;
  if (outcome !== 'completed') {
    if (['completed', 'failed', 'cancelled', 'partial'].includes(outcome) && phase !== outcome)
      phase = outcome;
    else if (phase === 'completed') phase = 'unknown';
    if (installKind === 'full') installKind = outcome === 'partial' ? 'partial' : 'unknown';
  }
  let downgradeBlocked = false;
  if (versionNotHigher && outcome === 'in-progress') {
    outcome = 'failed'; // ПDH1646D16-ZFG03 понижение не живёт обычной попыткой
    phase = 'failed';
    installKind = 'not-installed';
    if (!errorCode) errorCode = 'downgrade-blocked';
    downgradeBlocked = true;
  }
  // П23UJ232: завершённое понижение (completed понижен до partial выше,
  // прямой partial/failed/cancelled) без иных противоречий получает тот
  // же код блокировки, а не совет восстановления файлов; битая
  // целостность и события-ошибки совет восстановления не прячут.
  if (
    versionNotHigher &&
    ['partial', 'failed', 'cancelled'].includes(outcome) &&
    !errorCode &&
    !integrityBad &&
    !eventBad
  ) {
    errorCode = 'downgrade-blocked';
    downgradeBlocked = true;
  }
  let repair = repairFor(outcome, errorCode); // events — снимок выше (П29OR29-OR05)
  // П23BO-FV06: байты/процент согласованы: скачано больше всего —
  // невозможный факт, процент и скачанное не выдумываем (null).
  let bytesDownloaded = cleanCount(safeGet(raw, 'bytesDownloaded'));
  const bytesTotal = cleanCount(safeGet(raw, 'bytesTotal'));
  let percent = cleanPercent(safeGet(raw, 'percent'));
  if (bytesDownloaded != null && bytesTotal != null && bytesDownloaded > bytesTotal) {
    bytesDownloaded = null;
    percent = null;
  } else if (bytesDownloaded != null && bytesTotal > 0) {
    // DH1406-IB10: 100% при 1/1000 байт и 0% при полном — пересчёт.
    percent = cleanPercent((100 * bytesDownloaded) / bytesTotal); // DH1459-IX06
  } else if (bytesTotal === 0) {
    percent = null; // П25DC-RH02: 0 из 0 — не 100%, процент не выдумываем
  }
  if (phase !== 'downloading' && phase !== 'verifying') percent = null; // П24AZ-MA05
  const updatedAt = cleanTimestamp(safeGet(raw, 'updatedAt')) ?? startedAt;
  const finishedAtRaw = cleanTimestamp(safeGet(raw, 'finishedAt'));
  // П27FF-VX10/П23UJ232: finishedAt у нетерминального исхода — не факт
  // финиша: сбрасывается, но сам по себе не скачок часов — противоречива
  // только метка, часы не прыгали.
  const terminalOutcome = ['completed', 'partial', 'failed', 'cancelled'].includes(outcome);
  let finishedAt = terminalOutcome ? finishedAtRaw : null;
  if (downgradeBlocked && finishedAt == null) finishedAt = updatedAt; // ПDH1646D16-ZFG03
  // П23CC-GZ04: будущие и обратные метки — аномалия часов, а не факт:
  // попытка из 2999 с финишем 2019 не печатается «полной успешной» без
  // пометки. Допуск на расхождение часов при записи/чтении — 5 минут.
  const clockLimit = Date.now() + 5 * 60 * 1000;
  const clockAnomaly =
    startedAt > clockLimit ||
    updatedAt > clockLimit ||
    (finishedAt != null && finishedAt > clockLimit) ||
    updatedAt < startedAt ||
    (finishedAt != null && (finishedAt < startedAt || finishedAt < updatedAt)) ||
    events.some((e) => e.at > clockLimit || e.at < startedAt || e.at > updatedAt); // П27FF-VX10
  // Противоречивая шкала не доказывает терминальный итог: попытка из
  // будущего и события вне окна — unknown с флагом аномалии, а не факт
  // неудачной или успешной установки в диагностике.
  if (clockAnomaly && terminalOutcome) {
    outcome = 'unknown';
    phase = 'unknown';
    installKind = 'unknown';
    repair = repairFor(outcome, errorCode);
    finishedAt = null;
  }
  // KPR5-UA-230: поля читаются один раз — flip-getter не подставляет
  // непроверенное значение после валидации (тот же класс, что GQ02/IY07).
  const sha512FpRaw = safeGet(raw, 'sha512Fingerprint');
  return {
    attemptId,
    fromVersion: fromV, // П29OR29-OR05: проверенный снимок, не перечитывание
    toVersion: toV,
    // П28LW28-LZ03: мусорный/отсутствующий mode/channel — честно
    // неизвестны (null), а не выдуманные full/stable, как phase/outcome.
    channel: cleanToken(safeGet(raw, 'channel'), ['stable', 'beta', 'latest'], null),
    mode: cleanToken(safeGet(raw, 'mode'), MODES, null),
    phase,
    outcome,
    installKind:
      outcome === 'partial' && (integrityBad || installKind === 'full')
        ? 'partial'
        : installKind ||
          (outcome === 'completed' ? 'full' : outcome === 'partial' ? 'partial' : 'unknown'),
    startedAt,
    updatedAt,
    finishedAt,
    durationMs: Math.max(0, updatedAt - startedAt),
    downloadAttempt: cleanCount(safeGet(raw, 'downloadAttempt')) || 0,
    bytesDownloaded,
    bytesTotal,
    percent,
    fallbackReason: cleanText(safeGet(raw, 'fallbackReason')),
    installerSize: cleanCount(safeGet(raw, 'installerSize')),
    sha512Fingerprint:
      typeof sha512FpRaw === 'string' && /^[0-9a-f]{16}$/.test(sha512FpRaw) ? sha512FpRaw : null,
    launchMethod: cleanToken(
      safeGet(raw, 'launchMethod'),
      ['spawn', 'powershell', 'openPath', 'manual', 'browser'],
      null,
    ),
    errorCode,
    errorMessage:
      cleanText(safeGet(raw, 'errorMessage')) ||
      (downgradeBlocked
        ? 'Понижение версии не ставится как обновление: целевая версия ниже текущей.'
        : ''), // ПDH1646D16-ZFG03
    repairAction: repair.action,
    repairText: repair.text,
    signatureOk: signatureOkRaw,
    deltaAvailable: cleanBool(safeGet(raw, 'deltaAvailable')),
    resumeAvailable: cleanBool(safeGet(raw, 'resumeAvailable')),
    fallbackFull: cleanBool(safeGet(raw, 'fallbackFull')),
    installerPhase: installerPhaseRaw,
    installerExitCode,
    integrity,
    clockRollbackDetected: clockAnomaly || safeGet(raw, 'clockRollbackDetected') === true,
    events,
  };
}
function clone(value) {
  return value == null ? null : JSON.parse(JSON.stringify(value));
}
function markerFileName(attemptId) {
  const id = cleanAttemptId(attemptId);
  return id ? '.blitz-update-result-' + id + '.json' : null;
}
function parseInstallerMarker(raw, expected) {
  let value = raw;
  if (typeof raw === 'string') {
    // П27HL-YI15: UTF-8 BOM (редактор/синхронизация) снимается, как
    // при чтении журнала: честный completed не уходит в unknown.
    raw = raw.replace(/^\uFEFF/, '');
    // П23BO-FV02 (остаток AC8/CT02): дубль ключа в marker — отказ,
    // а не last-wins «completed» поверх «failed».
    if (hasDuplicateJsonKeys(raw)) return null;
    try {
      value = JSON.parse(raw);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const exitCodeRaw = safeGet(value, 'exitCode'); // KPR5-UA-230: одно чтение
  const marker = {
    schemaVersion: safeGet(value, 'schemaVersion') === 1 ? 1 : null,
    attemptId: cleanAttemptId(safeGet(value, 'attemptId')),
    toVersion: cleanVersion(safeGet(value, 'toVersion')),
    phase: cleanToken(safeGet(value, 'phase'), MARKER_PHASES, null),
    exitCode: Number.isSafeInteger(exitCodeRaw) ? exitCodeRaw : null,
  };
  if (!marker.schemaVersion || !marker.attemptId || !marker.toVersion || !marker.phase) return null;
  if (exitCodeRaw != null && !Number.isSafeInteger(exitCodeRaw))
    return null; /* DH1144D16-ZBX01: exitCode строкой/дробный — не доказательство */
  // П31ZLK03: expected-функция с полями — тот же носитель, что объект
  // (ZJZ02); раньше молча превращалась в пустой expected (fail-open).
  const want =
    expected && (typeof expected === 'object' || typeof expected === 'function') ? expected : {};
  const wantThrowZKZ = Symbol('want-throw');
  const wantGetZKZ = (k) => {
    try {
      return want[k];
    } catch {
      return wantThrowZKZ;
    }
  }; /* DH0026D17-ZKZ05 бросающий геттер expected — отказ, не throw и не пропуск проверки */
  const wantAttemptId = wantGetZKZ('attemptId');
  const wantToVersion = wantGetZKZ('toVersion');
  if (wantAttemptId === wantThrowZKZ || wantToVersion === wantThrowZKZ) return null;
  // П31ZLK04: expected нормализуется как поля маркера (v-префикс и
  // пробелы срезаются clean*); невалидный непустой expected — отказ.
  if (wantAttemptId && marker.attemptId !== cleanAttemptId(wantAttemptId)) return null;
  if (wantToVersion && marker.toVersion !== cleanVersion(wantToVersion)) return null;
  return marker;
}
function publicAttempt(attempt, report) {
  const a = normalizeAttempt(attempt);
  if (!a) return null;
  const out = {
    fromVersion: a.fromVersion,
    toVersion: a.toVersion,
    channel: a.channel,
    mode: a.mode,
    phase: a.phase,
    outcome: a.outcome,
    installKind: a.installKind,
    startedAt: new Date(a.startedAt).toISOString(),
    updatedAt: new Date(a.updatedAt).toISOString(),
    finishedAt: a.finishedAt == null ? null : new Date(a.finishedAt).toISOString(),
    durationMs: a.durationMs,
    downloadAttempt: a.downloadAttempt,
    bytesDownloaded: a.bytesDownloaded,
    bytesTotal: a.bytesTotal,
    percent: a.percent,
    fallbackReason: a.fallbackReason,
    installerSize: a.installerSize,
    sha512Fingerprint: a.sha512Fingerprint,
    launchMethod: a.launchMethod,
    errorCode: a.errorCode,
    errorMessage: a.errorMessage,
    repairAction: a.repairAction,
    repairText: a.repairText,
    signatureOk: a.signatureOk,
    deltaAvailable: a.deltaAvailable,
    resumeAvailable: a.resumeAvailable,
    fallbackFull: a.fallbackFull,
    installerPhase: a.installerPhase,
    installerExitCode: a.installerExitCode,
    integrity: a.integrity,
    clockRollbackDetected: a.clockRollbackDetected,
    events: a.events.map((event) => ({
      at: new Date(event.at).toISOString(),
      phase: event.phase,
      detail: event.detail,
      percent: event.percent,
      bytesDownloaded: event.bytesDownloaded,
      bytesTotal: event.bytesTotal,
      downloadAttempt: event.downloadAttempt,
      errorCode: event.errorCode,
    })),
  };
  if (!report) out.attemptId = a.attemptId;
  return out;
}
function summaryText(attempt) {
  const a = normalizeAttempt(attempt);
  if (!a) return 'Попыток обновления ещё не было.';
  // П23BO-FV07: подписи режимов по-русски, как в viewModel —
  // сырое manual/portable в текст журнала/отчёта не попадает.
  const mode =
    a.mode === 'delta'
      ? 'частичная загрузка (delta)'
      : a.mode === 'full'
        ? 'полная загрузка'
        : a.mode === 'portable'
          ? 'портативная версия: ручная установка'
          : a.mode === 'manual'
            ? 'ручная установка'
            : 'режим загрузки не указан'; // П28LW28-LZ03
  const versions = (a.fromVersion || '—') + ' → ' + (a.toVersion || '—');
  const progress =
    a.phase === 'downloading' && a.percent != null ? ', скачано ' + a.percent + '%' : '';
  const reason = a.errorMessage
    ? ' Причина: ' + a.errorMessage + (/[.!?…]$/.test(a.errorMessage) ? '' : '.')
    : ''; // П28LW28-LZ10 без двойной точки
  // П23CC-GZ04: аномалия меток названа в тексте, даты не выдаются за факт.
  const clockNote = a.clockRollbackDetected
    ? ' Метки времени противоречивы (скачок или откат часов) — даты журнала недостоверны.'
    : '';
  return (
    'Попытка обновления ' +
    versions +
    ': ' +
    mode +
    ', этап «' +
    PHASE_LABELS[a.phase] +
    '», итог: ' +
    OUTCOME_LABELS[a.outcome] +
    progress +
    '.' +
    reason +
    clockNote +
    ' ' +
    a.repairText
  );
}
function viewModel(attempt) {
  const a = normalizeAttempt(attempt);
  if (!a) return null;
  return {
    attemptId: a.attemptId,
    title: 'Журнал попытки обновления',
    summary: summaryText(a),
    modeLabel:
      a.mode === 'delta'
        ? 'Частичная загрузка (delta)'
        : a.mode === 'full'
          ? 'Полная загрузка'
          : a.mode === 'portable'
            ? 'Портативная версия: ручная установка'
            : a.mode === 'manual'
              ? 'Ручная установка'
              : 'Режим загрузки не указан', // П28LW28-LZ03
    outcomeLabel: OUTCOME_LABELS[a.outcome],
    installKindLabel:
      a.installKind === 'full'
        ? 'полная'
        : a.installKind === 'partial'
          ? 'частичная'
          : a.installKind === 'not-installed'
            ? 'не установлена'
            : 'не доказано',
    percent: a.phase === 'downloading' || a.phase === 'verifying' ? a.percent : null,
    installerPercent: null,
    installerPercentText:
      'Процент работы установщика не измеряется — итог проверяется после запуска.',
    repairText: a.repairText,
    timeline: a.events.map((event) => ({
      at: new Date(event.at).toISOString(),
      phase: event.phase,
      label: PHASE_LABELS[event.phase],
      detail: event.detail,
      percent: event.phase === 'downloading' || event.phase === 'verifying' ? event.percent : null, // П25CS-QG05
      bytesDownloaded: event.bytesDownloaded,
      bytesTotal: event.bytesTotal,
      downloadAttempt: event.downloadAttempt,
      errorCode: event.errorCode,
    })),
  };
}
module.exports = Object.freeze({
  PHASES,
  MODES,
  OUTCOMES,
  MARKER_PHASES,
  PHASE_LABELS,
  safeGet,
  cleanVersion,
  cleanAttemptId,
  cleanToken,
  cleanBool,
  cleanCount,
  cleanPercent,
  cleanText,
  cleanCode,
  sha512Fingerprint,
  repairFor,
  normalizeIntegrity,
  integrityExtraOnly, // П25CW-QS05
  normalizeAttempt,
  clone,
  markerFileName,
  parseInstallerMarker,
  publicAttempt,
  summaryText,
  viewModel,
}); // DH0206D17-ZLY07
