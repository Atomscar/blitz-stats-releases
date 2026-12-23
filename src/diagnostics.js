// diagnostics.js — самодиагностика + автоотчёты Blitz Stats. Чистый модуль без Electron (deps инжектом, тесты tools/diagnostics.test.cjs);
// в main — таймеры/IPC/очередь. В отчёт никогда: сырые ключи WG/ИИ/ лицензии, серийники/HWID, email, имена пользователей в путях, токены.
// Распил порция 1 (13 Dec 2026): чистка секретов/отпечаток/статусы/ вердикты — diagnostics-core2.js (дословно), API прежний, реэкспорт ===.
// Распил порция 2 (13 Dec 2026): дедуп/гейт/супрессор/очередь — diagnostics-core3.js (дословно), API прежний, реэкспорт ===. Распил порция
// 3 (13 Dec 2026): отчёты validate/build + CHECK_DEFS — diagnostics-core4.js, конвейер/монитор/журнал — diagnostics-core5.js (дословно),
// API прежний, реэкспорт ===. Распил порция 4 (13 Dec 2026): проверки wg-api…ui + checkKey — diagnostics-core6.js (дословно), API прежний,
// реэкспорт ===.

const ContentTracing230 = require('./content-tracing230.js'); // ПRUN8-230: contentTracing план/валидация/scrub
const HealthChecks = require('./health-checks230.js'); // 2.3.0 пакет 1: каталог/расписание/backoff/дедуп
const ReportGuard = require('./report-guard230.js'); // 2.3.0 пакет 2: allowlist/ack/кнопки/окружение
const DiagSections = require('./diag-sections230.js'); // 2.3.0 интеграция: секции подсистем
const LiveDiag = require('./live-diag230.js'); // 2.3.0 живая диагностика: пульс/покрытие/история/объяснение
const Sac230 = require('./sac230.js'); // ПSKILL1-230: Smart App Control детект
const WinEnv230 = require('./win-env230.js'); // MAXC1/3–11-230: политики Windows
const TierXi230 = require('./tier-xi230.js'); // UP-H2/ADD-H3-230: XI честное «—»
const AiMax230 = require('./ai-max230.js'); // ИИ-МАКС230: сводка шлюза (лимиты/breaker/последний провайдер)
const DiagCore2 = require('./diagnostics-core2.js'); // распил порция 1: scrub/отпечаток/статусы/вердикты
const {
  CHECK_STATUSES,
  scrubText,
  scrubObject,
  sha256Hex,
  normalizeErrorMessage,
  topStackFrame,
  errorFingerprint,
  worstStatus,
  isValidStatus,
  fetchFailReason,
  gatewayVerdict,
} = DiagCore2;
const DiagCore3 = require('./diagnostics-core3.js'); // распил порция 2: дедуп/гейт/супрессор/очередь
const {
  MAX_QUEUE,
  MAX_REPORT_BYTES,
  ERROR_DEDUP_WINDOW_MS,
  ERROR_REPORT_MAX_PER_HOUR,
  ERROR_LOG_REPEAT_MS,
  FLUSH_BACKOFF_BASE_MS,
  FLUSH_BACKOFF_MAX_MS,
  ErrorReportDeduper,
  ReportFlushGate,
  LogRepeatSuppressor,
  ReportQueue,
} = DiagCore3;
const DiagCore4 = require('./diagnostics-core4.js'); // распил порция 3: отчёты + CHECK_DEFS
const {
  ERROR_REPORT_URL_PLACEHOLDER,
  MAX_MASTERY_DIAG_BYTES,
  CHECK_DEFS,
  validateReport,
  buildReport,
} = DiagCore4;
const DiagCore5 = require('./diagnostics-core5.js'); // распил порция 3: конвейер/монитор/журнал
const { createErrorReportPipeline, createEventOrderMonitor, createInputJournal, seedRng } =
  DiagCore5;
const DiagCore6 = require('./diagnostics-core6.js'); // распил порция 4: проверки wg-api…ui
const { runChecksWgToUi } = DiagCore6;
const DiagCore7 = require('./diagnostics-core7.js'); // ФB-2б: layout-проверка

async function runDiagnostics(deps) {
  const d = deps || {};
  const rawNow = typeof d.now === 'function' ? d.now : () => new Date();
  const now = () => {
    try {
      const t = rawNow();
      const dt = t instanceof Date ? t : new Date(t);
      return Number.isNaN(dt.getTime()) ? new Date() : dt;
    } catch (_e) {
      return new Date();
    }
  };
  const ranAt = now().toISOString();
  const checks = [];
  const accountKeyHash = sha256Hex(d.accountKey || d.accountId + ':' + d.accountRegion); // П23SNAP234
  // 2.3.0 пакет 1: честный state (ok/warn/fail/unknown) + конкретное действие при проблеме — для экрана (пакет 2). status — legacy провода:
  // skip === unknown; buildReport action/state срезает, строгая схема приёмника не меняется.
  const push = (id, status, detail, action, checkedAt, reused) => {
    const def = CHECK_DEFS.find((x) => x.id === id) || { title: id };
    const wire = isValidStatus(status) ? status : 'fail';
    const state = HealthChecks.stateOf(wire);
    checks.push({
      id: scrubText(
        String(id == null ? '' : id),
      ) /* DH2334D16-ZKM05 sweep: id центрально чистится, как detail/action; lookup title/action — по исходному id выше */,
      title: def.title,
      status: wire,
      state,
      // П29QY29-QY07: detail/action чистятся центрально в push, а не
      // по местам вызова: сырая ошибка зависимости не уезжает наружу.
      detail: scrubText(String(detail || '')).replace(
        /\b(?=[A-Za-z0-9_-]{10,}\b)[A-Za-z0-9_-]*?(?:secret|password|passwd|credential)[A-Za-z0-9_-]*\b/gi,
        '[скрыто]',
      ),
      action:
        state === 'ok' ? '' : scrubText(HealthChecks.actionForCheck(id, state, detail, action)), // П23WG234
      checkedAt: checkedAt || ranAt,
      ...(reused ? { reused: true } : {}),
      ...(id === 'snapshots' ? { accountKeyHash } : {}),
    });
  };
  // Расписание (пакет 1): deps.schedule = {dueIds, previousChecks} от main по health-checks230.dueChecks. Не-due проверка не запускается
  // заново (сеть/тяжёлая не спамят), а честно переиспользует прошлый результат с его checkedAt и флагом reused.
  const schedule = d.schedule && typeof d.schedule === 'object' ? d.schedule : null;
  const dueIds = schedule && Array.isArray(schedule.dueIds) ? new Set(schedule.dueIds) : null;
  const prevById = {};
  if (schedule && Array.isArray(schedule.previousChecks)) {
    // JH10-230: дубль previousChecks — худший статус, поздний ok не прикрывает fail.
    const rank = { ok: 0, skip: 1, warn: 2, fail: 3 };
    for (const c of schedule.previousChecks.slice(0, 1000)) {
      if (!c || typeof c.id !== 'string') continue;
      const prev = prevById[c.id];
      const curRank = Object.hasOwn(rank, c.status) ? rank[c.status] : 3;
      const prevRank = prev && Object.hasOwn(rank, prev.status) ? rank[prev.status] : 3;
      if (!prev || curRank > prevRank) prevById[c.id] = c;
    }
  }
  const reusedCheck = (id) => {
    if (!dueIds || dueIds.has(id) || !prevById[id]) return false;
    const p = prevById[id];
    // JH09-230: reused только свежий (в пределах интервала каталога с запасом): ok из 2020 при dueIds=[] не зелёный, проверка идёт заново.
    const at = typeof p.checkedAt === 'string' ? Date.parse(p.checkedAt) : NaN;
    const catalog = HealthChecks.CHECK_CATALOG;
    const interval =
      catalog && Object.hasOwn(catalog, id) && catalog[id].intervalMs
        ? catalog[id].intervalMs
        : 3600000;
    const age = now().getTime() - at;
    if (!Number.isFinite(at) || age < -5 * 60000 || age > interval * 2 + 5 * 60000) return false;
    if (id === 'snapshots' && p.accountKeyHash !== accountKeyHash) return false; // П23SNAP234 та же пара id+регион
    push(id, p.status, p.detail, p.action, p.checkedAt, true);
    return true;
  };
  const fetchTextRaw =
    typeof d.fetchText === 'function'
      ? d.fetchText
      : async () => ({ ok: false, status: 0, text: '' });
  // ПМ п.8: per-check timeout + общий дедлайн — зависшая проверка не держит диагностику (и runInFlight в main) вечно.
  const deadlineAt = Date.now() + (d.deadlineMs || 180000);
  const timed = (promise, ms, label) => {
    const left = deadlineAt - Date.now();
    if (left <= 0) return Promise.reject(new Error('общий дедлайн диагностики исчерпан'));
    let t = null;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        t = setTimeout(() => reject(new Error(label + ': таймаут проверки')), Math.min(ms, left));
      }),
    ]).finally(() => clearTimeout(t));
  };
  const fetchText = (url, ms) => timed(fetchTextRaw(url, ms), (ms || 8000) + 2000, 'сеть');
  // DH2249-AM03: синхронные/тяжёлые dep под бюджетом (live-diag230).
  const { runSyncDep, runHeavySyncDep } = LiveDiag.createSyncDepRunner(deadlineAt);
  await runChecksWgToUi({ d, now, push, reusedCheck, fetchText, timed, runSyncDep });

  await DiagCore7.runLayoutCheck(d, push, timed); // ФB-2б: блок 10 в diagnostics-core7.js

  // 11. Правильность цифр: детерминированные правила self-check.js.
  try {
    if (typeof d.dataValidation !== 'function') {
      push('data', 'skip', 'Проверка цифр недоступна.');
    } else {
      const depRes = await runHeavySyncDep(d.dataValidation, 'цифры');
      if (depRes.timedOut) {
        push(
          'data',
          'warn',
          'Проверка цифр превысила бюджет ' + depRes.elapsedMs + ' мс — цифры не подтверждены.',
        );
        throw Object.assign(new Error('sync-dep-timeout'), { __diagHandled: true });
      }
      const data = depRes.value;
      if (data?.hasData !== true) {
        // ПBM21: без явного hasData цифры не проверены — не ok.
        push('data', 'skip', 'Аккаунт не выбран — цифр для проверки пока нет.');
      } else if (data.ok === false) {
        push('data', 'fail', 'Проверка цифр сообщила о нарушениях.');
      } else if (!Array.isArray(data.violations)) {
        push('data', 'warn', 'Проверка цифр вернула неожиданный формат — цифры не подтверждены.');
      } else if (data.violations.length) {
        push(
          'data',
          'fail',
          'Невозможных значений: ' +
            data.violations.length +
            '. ' +
            data.violations
              .slice(0, 4)
              .map((v) => v.message)
              .join('; ') +
            '. Такие цифры скрыты, а не показаны как верные.',
        );
      } else if (data.ok !== true) {
        // DH2249-AM01: зелень только при явном ok:true от проверки цифр.
        push(
          'data',
          'warn',
          'Проверка цифр не подтвердила результат явно — цифры не подтверждены.',
        );
      } else {
        push('data', 'ok', 'Винрейты, счётчики и производные значения сходятся между экранами.');
      }
    }
  } catch (e) {
    if (!e?.__diagHandled)
      push('data', 'fail', 'Проверка не выполнилась: ' + (e?.message ? e.message : 'ошибка'));
  }

  // 12. Аномалии: медиана/MAD по снимкам, без ИИ.
  try {
    if (typeof d.anomalyDetection !== 'function') {
      push('anomalies', 'skip', 'Поиск аномалий недоступен.');
    } else {
      const depResA = await runHeavySyncDep(d.anomalyDetection, 'аномалии');
      if (depResA.timedOut) {
        push(
          'anomalies',
          'warn',
          'Поиск аномалий превысил бюджет ' + depResA.elapsedMs + ' мс — данные не подтверждены.',
        );
        throw Object.assign(new Error('sync-dep-timeout'), { __diagHandled: true });
      }
      const result = depResA.value;
      const anomalies = result && Array.isArray(result.anomalies) ? result.anomalies : [];
      if (
        result &&
        (result.ok === false ||
          (result.anomalies != null && !Array.isArray(result.anomalies)) ||
          (result.points != null && (!Number.isFinite(result.points) || result.points < 0)))
      ) {
        // GM15: ok:false / битые типы — не skip и не ok.
        push(
          'anomalies',
          'warn',
          'Поиск аномалий вернул неожиданный результат — данные не подтверждены.',
        );
      } else if (!result || (!anomalies.length && (result.points || 0) < 10)) {
        push(
          'anomalies',
          'skip',
          'Недостаточно снимков для поиска аномалий — история ещё копится.',
        );
      } else if (anomalies.length) {
        push(
          'anomalies',
          'warn',
          anomalies
            .slice(0, 3)
            .map((a) => a.message)
            .join('; ') + '.',
        );
      } else if (result.ok !== true) {
        // DH2249-AM02: зелень только при явном ok:true поиска аномалий.
        push(
          'anomalies',
          'warn',
          'Поиск аномалий не подтвердил результат явно — данные не подтверждены.',
        );
      } else {
        push('anomalies', 'ok', 'Аномалий в снимках за последние 28 дней не найдено.');
      }
    }
  } catch (e) {
    if (!e?.__diagHandled)
      push('anomalies', 'fail', 'Проверка не выполнилась: ' + (e?.message ? e.message : 'ошибка'));
  }

  // 13. Сторож полей WG API (2.2.8 п.50): main проверяет каждый живой ответ account/info и tanks/stats через section-a3.checkWgPayload и
  // отдаёт сюда сводку; пропажа критичного поля = fail, необязательного = warn, сигнатура стабильна для дедупа отчётов.
  try {
    if (typeof d.wgFieldWatch !== 'function') {
      push('wg-fields', 'skip', 'Сторож полей игрового API недоступен.');
    } else {
      const summary = (await runSyncDep(() => d.wgFieldWatch(), 'поля API')).value;
      if (!summary || typeof summary !== 'object') {
        push('wg-fields', 'skip', 'Ответов игрового API ещё не было — проверять нечего.');
      } else {
        // ПК-230: чужая форма сводки — честный warn, не TypeError текстом.
        let st = ['ok', 'warn', 'fail', 'skip'].includes(summary.status) ? summary.status : 'warn';
        // DH0106D17-ZLN34: пустой detail при ok — сводка повреждена, warn.
        if (st === 'ok' && !(typeof summary.detail === 'string' && summary.detail.trim()))
          st = 'warn';
        const detail =
          typeof summary.detail === 'string' && summary.detail
            ? summary.detail.slice(0, 600).replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */
            : 'Сводка полей игрового API повреждена — проверить не удалось.';
        push(
          'wg-fields',
          st,
          detail +
            (typeof summary.signature === 'string' && summary.signature
              ? ' [' +
                summary.signature
                  .slice(0, 200)
                  .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */ +
                ']'
              : ''),
        );
      }
    }
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    push(
      'wg-fields',
      'fail',
      'Проверка полей игрового API не выполнилась — повторите диагностику.',
    );
  }

  // 14. ИИ: выключен — skip (локальный разбор работает); последняя ошибка внешнего ИИ — warn, не fail: лестница ai-local-fallback нужна,
  // когда ИИ мёртв целиком (deps.aiState решает по факту).
  let aiWireStatus = 'skip';
  try {
    if (typeof d.aiState !== 'function') {
      push('ai', 'skip', 'Состояние ИИ неизвестно.');
    } else {
      const r = (await runSyncDep(() => d.aiState(), 'ИИ')).value;
      if (!r || typeof r !== 'object') push('ai', 'skip', 'Состояние ИИ неизвестно.');
      else {
        aiWireStatus = r.status;
        push('ai', r.status, DiagCore7.cleanDetail(r.detail || '', 800)); // DH1406-IB07
      }
    }
  } catch (e) {
    aiWireStatus = 'fail';
    push('ai', 'fail', 'Проверка не выполнилась: ' + (e?.message ? e.message : 'ошибка'));
  }

  // 14б. ИИ-шлюз (2.3.0 пакет 1): живой probe GET /health того же origin, что /ai/advise. Зелёный — только 204 или 200 {ok:true};
  // 404/5xx/таймаут — fail, 200 без подтверждения — warn. ИИ выключен (ai=skip) — шлюз не дёргаем, честный unknown.
  try {
    if (reusedCheck('ai-gateway')) {
      // расписание/backoff: шлюз не дёргаем заново
    } else if (aiWireStatus === 'skip') {
      push('ai-gateway', 'skip', 'Внешний ИИ выключен — шлюз не проверялся.');
    } else if (!d.aiGatewayUrl) {
      push('ai-gateway', 'skip', 'Адрес ИИ-шлюза не настроен.');
    } else {
      let healthUrl = '';
      try {
        healthUrl = new URL(String(d.aiGatewayUrl)).origin + '/health';
      } catch (_e) {
        healthUrl = '';
      }
      if (!/^https?:\/\//i.test(healthUrl)) {
        push('ai-gateway', 'skip', 'Адрес ИИ-шлюза не разбирается — здоровье неизвестно.');
      } else {
        const r = await fetchText(healthUrl, 8000);
        const v = gatewayVerdict(r);
        // ИИ-МАКС230: живой /health + /ai/status одним вердиктом: лимиты, breaker, последний успешный провайдер и конкретное действие.
        let statusJson = null;
        let statusFetchFailed = false; /* DH0106D17-ZLN35 */
        try {
          const sr = await fetchText(new URL(String(d.aiGatewayUrl)).origin + '/ai/status', 8000);
          if (!sr || (sr.status !== 200 && sr.status !== 503)) statusFetchFailed = true;
          // П25CH-OZ04: тело статуса читается и при 503 — причина
          // (исчерпание бюджета) видна сводке, а не теряется.
          if (sr && (sr.status === 200 || sr.status === 503) && sr.text)
            statusJson = JSON.parse(String(sr.text).replace(/^\uFEFF/, ''));
        } catch (_e) {
          statusJson = null;
          statusFetchFailed = true; /* DH0106D17-ZLN35 */
        }
        if (!statusJson && v.status === 'ok' && statusFetchFailed) {
          push(
            'ai-gateway',
            'warn',
            v.detail + ' Статус ИИ-шлюза (/ai/status) не получен — здоровье доказано не полностью.',
          );
        } else if (statusJson || v.status !== 'ok') {
          const summary = AiMax230.gatewayDiagSummary(statusJson, v.status === 'ok');
          push(
            'ai-gateway',
            // П25CH-OZ04: исчерпание дневного бюджета — warn
            // (деградация до конца суток), не авария шлюза.
            statusJson && statusJson.reason === 'neurons_exhausted'
              ? 'warn'
              : v.status === 'fail'
                ? 'fail'
                : summary.status,
            v.status === 'ok' ? summary.detail : v.detail + ' ' + summary.detail,
            summary.action,
          );
        } else {
          push('ai-gateway', v.status, v.detail);
        }
      }
    }
  } catch (e) {
    push('ai-gateway', 'fail', 'Проверка не выполнилась: ' + (e?.message ? e.message : 'ошибка'));
  }

  // 14в. Реплеи и OCR (2.3.0 пакет 1). deps.replayOcrState() -> {replayWatch, replayDirOk, ocrEnabled, ocrAlive}; ocrAlive=null — OCR ещё
  // не запускался (не доказано, не ok). Всё выключено — unknown.
  try {
    const s =
      typeof d.replayOcrState === 'function'
        ? (await runSyncDep(() => d.replayOcrState(), 'реплеи/OCR')).value
        : null;
    if (!s || typeof s !== 'object') {
      push('replay-ocr', 'skip', 'Состояние реплеев и OCR неизвестно.');
    } else if (s.replayWatch !== true && s.ocrEnabled !== true) {
      push('replay-ocr', 'skip', 'Вотчер реплеев и OCR выключены.');
    } else if (s.replayWatch === true && s.replayDirOk !== true) {
      push('replay-ocr', 'warn', 'Папка реплеев недоступна — бои из реплеев не подхватываются.');
    } else if (s.ocrEnabled === true && s.ocrAlive === false) {
      push('replay-ocr', 'warn', 'OCR результатов не отвечает — попап по скриншоту не сработает.');
    } else if (s.ocrEnabled === true && s.ocrAlive !== true) {
      push(
        'replay-ocr',
        'warn',
        'OCR включён, но ещё не запускался — работоспособность не доказана.',
      );
    } else {
      push('replay-ocr', 'ok', 'Реплеи и OCR в порядке.');
    }
  } catch (e) {
    push('replay-ocr', 'fail', 'Проверка не выполнилась: ' + (e?.message ? e.message : 'ошибка'));
  }

  // 15. Store: форма файла настроек/данных (settings — объект, схема — целое число). Битый store — fail: лестница store-restore-backup.
  try {
    if (typeof d.storeState !== 'function') {
      push('store', 'skip', 'Состояние файла данных неизвестно.');
    } else {
      const r = (await runSyncDep(() => d.storeState(), 'store')).value;
      if (!r || typeof r !== 'object') push('store', 'skip', 'Состояние файла данных неизвестно.');
      else push('store', r.status, DiagCore7.cleanDetail(r.detail || '', 800)); // DH1406-IB07
    }
  } catch (e) {
    push('store', 'fail', 'Проверка не выполнилась: ' + (e?.message ? e.message : 'ошибка'));
  }

  // 16. ПSKILL1-230 Smart App Control: deps.sacState инъекция для тестов, по умолчанию sac230 читает реестр сам (main не трогаем). Не
  // прочиталось = skip/unknown, никогда ok.
  try {
    if (reusedCheck('smart-app-control')) {
      // расписание: свежий результат переиспользован
    } else {
      const v =
        typeof d.sacState === 'function'
          ? await timed(Promise.resolve(d.sacState()), 8000, 'Smart App Control')
          : await Sac230.readSacState();
      if (!v || typeof v !== 'object') {
        push('smart-app-control', 'skip', 'Состояние Smart App Control неизвестно.');
      } else {
        push('smart-app-control', v.status, v.detail || '', v.action || '');
      }
    }
  } catch (e) {
    push(
      'smart-app-control',
      'skip',
      'Проверка Smart App Control не выполнилась: ' + (e?.message ? e.message : 'ошибка'),
    );
  }

  // 17. P1 внешнего ревью (A-G6): память процессов приложения. deps.memoryState() -> вердикт external-p1-230.memoryVerdict (main отдаёт
  // app.getAppMetrics + историю тренда). Нет dep или метрик — skip/unknown, никогда ok. Замер возвращается вызывающему (memorySample) для
  // истории тренда; reused замер не плодит.
  let memorySample = null;
  try {
    if (reusedCheck('memory')) {
      // расписание: свежий результат переиспользован
    } else if (typeof d.memoryState !== 'function') {
      push('memory', 'skip', 'Память процессов недоступна — состояние неизвестно.');
    } else {
      const v = (await runSyncDep(() => d.memoryState(), 'память')).value;
      if (!v || typeof v !== 'object') {
        push('memory', 'skip', 'Память процессов недоступна — состояние неизвестно.');
      } else {
        push('memory', v.status, v.detail || '', v.action || '');
        if (v.sample && typeof v.sample === 'object') memorySample = v.sample;
      }
    }
  } catch (e) {
    push(
      'memory',
      'skip',
      'Проверка памяти не выполнилась: ' + (e?.message ? e.message : 'ошибка'),
    );
  }

  // Интеграция 2.3.0: секции подсистем, статус только ухудшается. JH08-230: каждая секция отдельно — throw одной не губит остальные.
  const sectionDefs = [
    ['replay-ocr', d.screenshotState, (s) => DiagSections.screenshotSection(s)],
    ['integrity', d.integrityState, (s) => DiagSections.integritySection(s)],
    ['licence', d.licenseState, (s) => DiagSections.licenceSection(s)],
    ['data', d.dataQualityState, (s) => DiagSections.dataSection(s, now().getTime())],
    ['update-channel', d.updateState, (s) => DiagSections.updateSection(s)],
    ['internet', d.reportState, (s) => DiagSections.reportSection(s)],
  ];
  const sections = {};
  for (const [id, depFn, sectionFn] of sectionDefs) {
    try {
      // Отсутствующий dep — не повод пропускать секцию: sectionFn(undefined) честно даёт «состояние не передано — не доказано» (status
      // null), и JH07 ниже не оставляет базовый ok. Пропуск давал ложную зелень.
      sections[id] = sectionFn(
        typeof depFn === 'function' ? (await runSyncDep(() => depFn(), id)).value : undefined,
      );
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      sections[id] = {
        status: 'warn',
        detail: 'Секция подсистемы не выполнилась — работоспособность не доказана.',
        action: '',
      };
    }
  }
  for (const c of checks) {
    if (!sections[c.id]) continue;
    // JH09-230: свежая секция применяется и к reused-проверке.
    if (sections[c.id].status == null) {
      // JH07-230: секция без статуса, но с «не доказано», ok не оставляет; нейтральная секция (триал лицензии) базовый вердикт не ухудшает.
      const detail = [c.detail, sections[c.id].detail].filter(Boolean).join(' ');
      if (c.status === 'ok' && /не доказан/i.test(String(sections[c.id].detail || ''))) {
        c.status = 'warn';
        c.state = HealthChecks.stateOf('warn');
        c.action = sections[c.id].action || HealthChecks.actionFor(c.id, 'warn');
      }
      c.detail = detail;
      continue;
    }
    const m = DiagSections.mergeVerdict(c, sections[c.id]);
    c.status = m.status;
    c.state = HealthChecks.stateOf(m.status);
    c.detail = m.detail;
    c.action = c.state === 'ok' ? '' : m.action || HealthChecks.actionFor(c.id, c.state);
  }
  // MAXC5/ПRUN8: прокси трёх путей и contentTracing в существующие проверки, без новых id; dep нет — detail не трогаем.
  try {
    WinEnv230.applyNetDiagSections(
      checks,
      typeof d.proxyState === 'function'
        ? (await runSyncDep(() => d.proxyState(), 'прокси')).value
        : null,
      typeof d.tracingState === 'function'
        ? (await runSyncDep(() => d.tracingState(), 'tracing')).value
        : null,
      ContentTracing230.tracingSection,
      HealthChecks.stateOf,
    );
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  // B15-230: подпись Win10/Win11 без блока; dep инъекция для тестов,
  // по умолчанию — реальная платформа/сборка этого процесса.
  try {
    const osState =
      typeof d.osState === 'function'
        ? (await runSyncDep(() => d.osState(), 'версия Windows')).value
        : { platform: process.platform, release: require('node:os').release() };
    WinEnv230.applyOsDiagSection(checks, osState);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  return { ranAt, checks, worst: worstStatus(checks), memorySample };
}

module.exports = {
  ERROR_REPORT_URL_PLACEHOLDER,
  MAX_QUEUE,
  MAX_REPORT_BYTES,
  MAX_MASTERY_DIAG_BYTES,
  ERROR_DEDUP_WINDOW_MS,
  ERROR_REPORT_MAX_PER_HOUR,
  ERROR_LOG_REPEAT_MS,
  FLUSH_BACKOFF_BASE_MS,
  FLUSH_BACKOFF_MAX_MS,
  CHECK_DEFS,
  CHECK_STATUSES,
  scrubText,
  scrubObject,
  sha256Hex,
  normalizeErrorMessage,
  topStackFrame,
  errorFingerprint,
  fetchFailReason,
  gatewayVerdict,
  HealthChecks,
  LiveDiag,
  worstStatus,
  runDiagnostics,
  createEventOrderMonitor,
  createInputJournal,
  seedRng,
  buildReport,
  validateReport,
  ReportQueue,
  ErrorReportDeduper,
  ReportFlushGate,
  LogRepeatSuppressor,
  createErrorReportPipeline,
  receiverAckVerdict: ReportGuard.receiverAckVerdict,
  masteryDiagProblems: ReportGuard.masteryDiagProblems /* DH1814D16-ZGI07 */,
  uiCheckVerdict: ReportGuard.uiCheckVerdict,
  WinEnv230,
  TierXi230,
  ContentTracing230,
};
