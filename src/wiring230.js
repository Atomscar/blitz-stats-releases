// wiring230.js — 2.3.0: проводка готовых модулей session230/coach230/
// health230/session-state + пакетов П4/П8 в main одним сервисом, чтобы
// main.js не рос (ratchet): payload для рендерера, диагностика,
// OBS-оверлей (старт/стоп по настройке), автомат состояний сессии,
// история здоровья по дням, план обновления вокруг игры.
// deps: {getStore, saveStore, sessionStats, gameRunning,
//   freeDiskBytes, outboxSummary, outboxReports, log}

const Session230 = require('./session230.js');
const TankFilter229 = require('./renderer/tank-filter229.js'); // RI02-0026: ownAccountFeed, модуль уже в renderer/** build.files
const Coach230 = require('./coach230.js');
const Stats230 = require('./stats230.js'); // ПАН1/ПКОН2: эпохи урона, индекс боя
const Resilience230 = require('./resilience230.js'); // ПРОДУКТ A: MAD+EWMA аномалии урона
const PpOcr230 = require('./ppocr230.js'); // ПО1: честное состояние моделей PP-OCR
const SessionState = require('./session-state.js');
const ObsOverlay = require('./obs-overlay.js');
const ReportOutbox = require('./report-outbox.js');
const UpdatePlan = require('./update-plan.js');
const Automation = require('./automation.js'); // ПJ-АПД230: rolloutDecision гейтит авто-скачивание
const AtomicWrite = require('./atomic-write.js'); // П23S-BE01: карточка — атомарно; уже в build.files
const { isWholePng } = require('./png-whole230.js'); /* П25CI-PF03: целый PNG, не сигнатура */

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
const { strictNum: num, strictCount } = require('./strict-num230.js');
const {
  sanitizeFilePart,
  diagAiStoreStateOf,
  rolloutStateFromFlagsRaw,
  safeGet,
  trySet,
  timeMs,
  scrubErrorText,
  exportWriteErrorMessage,
  ensureExtTarget, // ПDH0144D16-TD01
  createGateHeal230,
} = require('./wiring-diag230.js');
const { createObsWiring230 } = require('./wiring-obs230.js');
const { createWiringHealth230 } = require('./wiring230-core.js');

function createWiring230(deps) {
  const d = deps || {};
  const log = typeof d.log === 'function' ? d.log : () => {};
  let automaton = SessionState.createSessionState(Date.now());
  let cardIpcRegistered = false; // AU27: повторная регистрация — no-op
  const cardIpcChannels = new Set(); // ПCG7-230: частичная регистрация повторяема
  let cardIpcFailureSurfaced = false;
  let cardDeps = null; // HA13: retry обновляет deps уже зарегистрированных handler'ов

  function store() {
    // CW-D34: без getStore — честный пустой store, а не throw в payload.
    if (typeof d.getStore !== 'function') return {};
    let s = null;
    try {
      s = d.getStore();
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return {};
    }
    return isObj(s) ? s : {};
  }
  function settings() {
    const s = safeGet(store(), 'settings');
    return isObj(s) ? s : {};
  }
  // EO02-EO04: сырой store без подмены null/мусора временным {} —
  // запись в такой объект теряется, а отчёт врёт «ok/сохранено».
  function rawStore() {
    if (typeof d.getStore !== 'function') return null;
    let s = null;
    try {
      s = d.getStore();
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return null;
    }
    return isObj(s) ? s : null;
  }
  // HA14: frozen settings — замена объекта настроек копией; иначе false.
  function setSetting(key, value) {
    const raw = rawStore();
    if (!raw) return false;
    const cur = safeGet(raw, 'settings');
    if (isObj(cur) && trySet(cur, key, value)) return true;
    let copy;
    try {
      copy = Object.assign({}, isObj(cur) ? cur : {}, { [key]: value });
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return false;
    }
    return trySet(raw, 'settings', copy) && safeGet(copy, key) === value;
  }
  // OBS/настройки — wiring-obs230.js (распил порция 10); функции
  // возвращаются наружу без обёрток, состояние OBS — в той фабрике.
  const { sessionRows, alerts, obsStatus, syncObs, rotateToken, applySettings } =
    createObsWiring230({
      getStore: d.getStore,
      saveStore: d.saveStore,
      sessionStats: d.sessionStats,
      store,
      settings,
      setSetting,
      log,
    });
  function observe(screenName, confidence, atMs) {
    // CW-D32: отсутствие timestamp не фабрикуется Date.now() — автомат
    // честно игнорирует наблюдение без времени (no-timestamp).
    automaton = SessionState.stepSession(automaton, {
      screen: screenName,
      confidence: num(confidence),
      at: num(atMs),
    });
    return automaton;
  }
  // Здоровье/история — wiring230-core.js (headroom-распил);
  // функции возвращаются наружу без обёрток.
  const { healthView, noteDiagnostics } = createWiringHealth230({
    store,
    rawStore,
    log,
    deps: d,
  });
  function updatePlan(manual) {
    const s = store();
    const upd = isObj(safeGet(s, 'updateAvailable')) ? safeGet(s, 'updateAvailable') : {};
    // ПJ-АПД230: состояние канарейки из канала (store.rolloutState,
    // пишет main из flags.json) — stop/hold гейтят скачивание.
    let rollout = null;
    try {
      rollout = isObj(safeGet(s, 'rolloutState'))
        ? Automation.rolloutDecisionForTarget(safeGet(s, 'rolloutState'), safeGet(upd, 'version'))
        : null;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    // JI13/JI14: бросающие deps — неизвестность, а не throw payload'а:
    // игра не доказана запущенной, свободное место неизвестно (null).
    const dep = (fn, fallback) => {
      if (typeof fn !== 'function') return fallback;
      try {
        return fn();
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return fallback;
      }
    };
    const fd230 = dep(d.freeDiskBytes, null); // П23DV232 один снимок томов
    return UpdatePlan.updateDownloadPlan({
      rolloutAction: rollout ? safeGet(rollout, 'action') : null,
      manual: manual === true,
      gameRunning: (() => {
        const gr = dep(d.gameRunning, 'unknown');
        return gr === undefined ? 'unknown' : gr;
      })(), // ПDH1306D16-ZDC07 сбой чтения игры — неизвестность для плана, не «игры нет»
      deferDuringGame: safeGet(settings(), 'updateDeferDuringGame') !== false,
      metered: safeGet(settings(), 'updateMeteredConnection') === true,
      allowMetered: false,
      freeDiskBytes: fd230 && typeof fd230 === 'object' ? fd230.bytes : fd230,
      freeDiskVolumes: fd230 && typeof fd230 === 'object' ? fd230.freeDiskVolumes : null,
      downloadBytes: num(safeGet(upd, 'size')),
    });
  }
  let payloadMemoPpOcr230 =
    null; /* DH1026D16-ZAU03 probe моделей — TTL-кэш, не синхронный FS на каждый broadcast */
  function ppOcrProbeMemo230() {
    const now230 = Date.now();
    if (payloadMemoPpOcr230 && now230 - payloadMemoPpOcr230.at < 30000)
      return payloadMemoPpOcr230.value;
    const value = PpOcr230.probe();
    payloadMemoPpOcr230 = { at: now230, value };
    return value;
  }
  function payload(diagChecks) {
    const s = store();
    const feed = Array.isArray(safeGet(s, 'replayFeed')) ? safeGet(s, 'replayFeed') : [];
    // RI02-0026: сводка и сверка — только свой аккаунт и своя сессия,
    // как остальные потребители ленты (CA08-230/П23AB-BT04).
    const accountId = isObj(safeGet(s, 'account'))
      ? safeGet(safeGet(s, 'account'), 'account_id')
      : null;
    const ownFeed = TankFilter229.ownAccountFeed(
      feed,
      accountId,
      isObj(safeGet(s, 'account')) ? safeGet(safeGet(s, 'account'), 'region') : null,
    ); // П21REG пара
    const sessionStartedMs = timeMs(
      safeGet(isObj(safeGet(s, 'session')) ? safeGet(s, 'session') : {}, 'startedAt'),
    );
    const career = isObj(safeGet(s, 'career')) ? safeGet(s, 'career') : {};
    const rows = sessionRows();
    const dailyGoals = safeGet(s, 'dailyGoals');
    const goals = isObj(dailyGoals)
      ? {
          battles: num(safeGet(dailyGoals, 'targetBattles')),
          winrate: num(safeGet(dailyGoals, 'targetWinrate')),
        }
      : {};
    return {
      // ПDH0846-BY09: расходы боя пробрасываются из ленты как есть (null = неизвестно, не 0).
      replaySummary: Session230.replaySessionSummary(
        ownFeed.map((r) =>
          r && typeof r === 'object'
            ? Object.assign({}, r, {
                creditsSpent: safeGet(r, 'creditsSpent') ?? null,
                repairCost: safeGet(r, 'repairCost') ?? null,
                ammoCost: safeGet(r, 'ammoCost') ?? null,
                consumablesCost: safeGet(r, 'consumablesCost') ?? null,
              })
            : r,
        ),
        {
          accountId,
          region: isObj(safeGet(s, 'account')) ? safeGet(safeGet(s, 'account'), 'region') : null,
          sinceMs: sessionStartedMs,
        }, // П26EK-UZ03 пара ID+регион
      ),
      apiVsReplay: (() => {
        // ПГ-ВИР230: только дельта сессии (карьера минус база сессии)
        // против реплеев той же сессии. Нет базы — неизвестно, не lifetime.
        const ses = isObj(safeGet(s, 'session')) ? safeGet(s, 'session') : {};
        const delta = (cur, base) => {
          const c = strictCount(cur);
          const b = strictCount(base);
          return c != null && b != null && c >= b ? c - b : null;
        };
        const started = timeMs(safeGet(ses, 'startedAt'));
        const scopedFeed =
          started != null
            ? ownFeed /* DH1026D16-ZAU03 своя лента уже отфильтрована выше, второй проход не нужен */
                .filter((r) => {
                  if (!isObj(r)) return false;
                  const ms =
                    timeMs(safeGet(r, 'ts')) ??
                    timeMs(safeGet(r, 'at')) ??
                    timeMs(safeGet(r, 'date')); // ПDH0759D16-YB08 один канон ts/at/date, как сводка SE01
                  return ms != null && ms >= started;
                })
                .map((r) => {
                  const ms =
                    timeMs(safeGet(r, 'ts')) ??
                    timeMs(safeGet(r, 'at')) ??
                    timeMs(safeGet(r, 'date')); // ПDH0759D16-YB08
                  // Копия с ts в мс: summary карантинит секунды как pastTs,
                  // а store не мутируем.
                  return ms != null && ms !== safeGet(r, 'ts')
                    ? Object.assign({}, r, { ts: ms })
                    : r;
                })
            : [];
        return Session230.apiVsReplay(
          {
            battles: delta(safeGet(career, 'regularBattles'), safeGet(ses, 'baseBattles')),
            wins: delta(safeGet(career, 'wins'), safeGet(ses, 'baseWins')),
            damage: delta(safeGet(career, 'damageDealt'), safeGet(ses, 'baseDamage')),
            xp: delta(safeGet(career, 'xp'), safeGet(ses, 'baseXp')),
            masteryByTank: isObj(safeGet(s, 'masteryByTank')) ? safeGet(s, 'masteryByTank') : null,
          },
          scopedFeed,
          {
            accountId,
            replayMastery: isObj(safeGet(s, 'replayMasteryByTank'))
              ? safeGet(s, 'replayMasteryByTank')
              : null,
          },
        );
      })(),
      coachPlan: Coach230.sessionPlan(rows, goals, { nowMs: Date.now() }),
      battleClusters: Coach230.clusterBattles(rows, num(safeGet(career, 'avgDamage'))),
      stats230: {
        damageEras: Stats230.peltEras(rows.map((r) => safeGet(r, 'damage'))),
        lastBattleIndex: rows.length
          ? Stats230.battleIndex(rows[rows.length - 1], num(safeGet(career, 'avgDamage')))
          : { ok: false, index: null, note: 'Боёв сессии ещё нет.' },
        mapsModes: Stats230.mapsModesBreakdown(rows),
        // ПРОДУКТ A: поля считались/существовали, но в UI не попадали.
        damageDescribe: Stats230.describeStats(rows.map((r) => safeGet(r, 'damage'))),
        damageAnomalies: Resilience230.madEwmaAnomalies(rows.map((r) => safeGet(r, 'damage'))),
        tournaments: Stats230.tournamentSummary(
          isObj(safeGet(s, 'tournaments')) &&
            Array.isArray(safeGet(safeGet(s, 'tournaments'), 'teams'))
            ? safeGet(safeGet(s, 'tournaments'), 'teams')
            : [],
        ),
        ppOcr: ppOcrProbeMemo230() /* DH1026D16-ZAU03 */,
      },
      alerts: alerts(),
      health: healthView(diagChecks),
      sessionState: {
        state: automaton.state,
        since: automaton.since,
        battleStartedAt: automaton.battleStartedAt,
        transitions: (automaton.transitions || []).slice(-10),
      },
      obs: obsStatus(),
      updatePlan: updatePlan(false),
    };
  }
  // Диагностика: без URL/токена OBS и без тел отчётов — только сводки,
  // предпросмотр последнего отчёта очереди и метрики качества (п.114).
  function sessionStateOnly() {
    return automaton.state;
  } // П26EL-VD02 presence без сборки diagExtra
  function diagExtra(diagChecks) {
    // JI15: бросающие outbox-deps — пустая сводка, не throw диагностики.
    const dep = (fn, fallback) => {
      if (typeof fn !== 'function') return fallback;
      try {
        return fn();
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return fallback;
      }
    };
    const reportsRaw = dep(d.outboxReports, []);
    const reports = Array.isArray(reportsRaw) ? reportsRaw : [];
    const last = reports.length ? safeGet(reports, reports.length - 1) : null;
    const obsSt = obsStatus();
    return {
      health230: healthView(diagChecks),
      sessionState: automaton.state,
      obs: { enabled: obsSt.enabled, running: obsSt.running, port: obsSt.port, error: obsSt.error },
      outbox: dep(d.outboxSummary, null),
      reportPreview: last ? dep(() => ReportOutbox.reportPreview(last), null) : null,
      reportQuality: dep(() => ReportOutbox.reportQualityStats(reports), null),
      updatePlan: updatePlan(false),
    };
  }

  // Карточки PNG (сессия/аккаунт/бой п.49): общий copy/save путь,
  // вынесен из main (ratchet). deps карточек передаёт main при вызове:
  // {ipcMain, dialog, clipboard, ClipboardItem, fs, getMainWin,
  //  BrowserWindow, renderSvgImage, sessionCardData, renderSessionCardImage,
  //  accountCardData, renderAccountCardSvg, testSavePath}
  function registerCardIpc(c) {
    // AU27: повторная регистрация идемпотентна; HA13: deps обновляются
    // (mutable holder), handler'ы не живут на старых deps.
    if (isObj(c)) cardDeps = c;
    if (cardIpcRegistered) return false;
    // П25CX-QW01: один in-flight рендер карточки — повторные клики не
    // плодят параллельные скрытые окна и не гоняются за буфером:
    // запросы идут очередью в порядке нажатия.
    function deliver(opts, data, render, fileBase, emptyMsg, emptyReason) {
      /* DH1026D16-ZAT02 очередь карточек ограничена и устаревает: кап
         глубины, дедлайн ожидания и снимок владельца на постановке;
         deliverInner перед рендером/буфером сверяет владельца, чтобы
         карточка прежнего аккаунта не перезаписала буфер позже. */
      const CARD_QUEUE_MAX230 = 4;
      const CARD_QUEUE_DEADLINE_MS230 = 120000;
      const depth230 = globalThis.__blitzCardQueueDepth230 || 0;
      if (depth230 >= CARD_QUEUE_MAX230)
        return Promise.resolve({
          ok: false,
          reason: 'card-queue-full',
          message: 'Уже выполняется несколько карточек — дождитесь их и повторите.',
        });
      const acc230 = safeGet(store(), 'account');
      const queued230 = {
        at: Date.now(),
        deadlineMs: CARD_QUEUE_DEADLINE_MS230,
        accountId: safeGet(acc230, 'account_id') ?? safeGet(acc230, 'accountId') ?? null,
        region:
          typeof safeGet(acc230, 'region') === 'string'
            ? safeGet(acc230, 'region').trim().toLowerCase().replace(/^com$/, 'na')
            : null,
      };
      const run = () =>
        deliverInner(opts, data, render, fileBase, emptyMsg, emptyReason, queued230);
      const cardQueue = globalThis.__blitzCardQueue230 || Promise.resolve(); // ПDH0629D16-WI10 общая очередь с p6-карточками
      globalThis.__blitzCardQueueDepth230 = depth230 + 1;
      const p = cardQueue.then(run, run);
      globalThis.__blitzCardQueue230 = p.then(
        () => {
          globalThis.__blitzCardQueueDepth230 = Math.max(
            0,
            (globalThis.__blitzCardQueueDepth230 || 1) - 1,
          );
        },
        () => {
          globalThis.__blitzCardQueueDepth230 = Math.max(
            0,
            (globalThis.__blitzCardQueueDepth230 || 1) - 1,
          );
        },
      );
      return p;
    }
    async function deliverInner(opts, data, render, fileBase, emptyMsg, emptyReason, queued230) {
      let mode = 'copy';
      try {
        // HA12: opts.mode/data.empty getter'ы — {ok:false}, не reject IPC.
        mode = safeGet(opts, 'mode') === 'save' ? 'save' : 'copy';
        const staleCard230 = () => {
          if (queued230 && Date.now() - queued230.at > queued230.deadlineMs)
            return {
              ok: false,
              reason: 'stale-card-queue',
              message: 'Карточка ждала слишком долго и устарела — нажмите ещё раз.',
            }; /* DH1026D16-ZAT02 дедлайн очереди */
          if (queued230 && queued230.accountId != null) {
            const curAcc230 = safeGet(store(), 'account');
            const curId230 =
              safeGet(curAcc230, 'account_id') ?? safeGet(curAcc230, 'accountId') ?? null;
            const curRegion230 =
              typeof safeGet(curAcc230, 'region') === 'string'
                ? safeGet(curAcc230, 'region').trim().toLowerCase().replace(/^com$/, 'na')
                : null;
            if (
              String(curId230) !== String(queued230.accountId) ||
              curRegion230 !== queued230.region
            )
              return {
                ok: false,
                reason: 'stale-account',
                message: 'Аккаунт сменился, пока карточка ждала очереди, — нажмите ещё раз.',
              }; /* DH1026D16-ZAT02 владелец сверяется перед записью */
          }
          return null;
        };
        const staleAtStart230 = staleCard230();
        if (staleAtStart230) return staleAtStart230;
        if (!data || safeGet(data, 'empty'))
          return { ok: false, reason: emptyReason || 'empty', message: emptyMsg };
        const img = await render(data);
        // ПAJ-CR07: пустой захват/битый PNG — честный отказ до записи
        // в буфер или файл, не ok:true с пустой картинкой.
        let imgEmpty = !img;
        try {
          if (img && typeof img.isEmpty === 'function' && img.isEmpty()) imgEmpty = true;
        } catch {
          imgEmpty = true;
        }
        const pngBuf = !imgEmpty && typeof img.toPNG === 'function' ? img.toPNG() : null;
        if (imgEmpty || !isWholePng(pngBuf))
          /* П25CI-PF03 */
          return {
            ok: false,
            reason: 'render-empty',
            message: 'Не удалось сделать карточку: пустая картинка.',
          };
        // JI31/JI32: размер — только метаданные ответа; null/throw
        // getSize не отменяет уже сделанные copy/save и не даёт
        // ok:false после побочного эффекта.
        let size = null;
        try {
          size = typeof safeGet(img, 'getSize') === 'function' ? img.getSize() : null;
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
        const width = num(safeGet(size, 'width'));
        const height = num(safeGet(size, 'height'));
        const staleBeforeWrite230 = staleCard230();
        if (staleBeforeWrite230 && staleBeforeWrite230.reason === 'stale-account')
          return staleBeforeWrite230; /* DH1026D16-ZAT02 владелец ещё раз перед буфером/файлом */
        if (mode === 'save') {
          let filePath = null;
          const testPath =
            typeof cardDeps.testSavePath === 'function' ? cardDeps.testSavePath(opts) : null;
          if (testPath) filePath = testPath;
          else {
            const win =
              cardDeps.getMainWin(); /* DH1026D16-ZAT06 родитель — главное окно-инициатор, не текущий фокус после очереди */
            const openDialog = () =>
              cardDeps.dialog.showSaveDialog(win, {
                title: 'Сохранить карточку',
                defaultPath: fileBase + '.png',
                filters: [{ name: 'PNG', extensions: ['png'] }],
              });
            const r =
              typeof cardDeps.dialogGuard === 'function'
                ? await cardDeps.dialogGuard(openDialog)
                : await openDialog();
            if (r.canceled || !r.filePath)
              return r.reason === 'dialog-in-flight'
                ? {
                    ok: false,
                    reason: 'dialog-in-flight',
                    message: 'Диалог уже открыт — завершите его и повторите.',
                  } // ПBQ-GA06
                : { ok: false, reason: 'cancelled' };
            {
              const __etTD = ensureExtTarget(r.filePath, 'png', (p) => cardDeps.fs.existsSync(p));
              if (__etTD.needsConfirm)
                return { ok: false, reason: 'overwrite-not-confirmed', message: __etTD.message };
              filePath = __etTD.path;
            } // ПDH0144D16-TD01
          }
          if (
            typeof cardDeps.isOwnAppFilePath === 'function' &&
            cardDeps.isOwnAppFilePath(filePath)
          )
            return {
              ok: false,
              reason: 'own-app-file',
              message:
                'Выбранный файл — служебный файл Blitz Stats (живые данные приложения). Экспорт туда запрещён: выберите другое имя или папку.',
            }; /* DH1054D16-ZBK06 */
          const buf = pngBuf; // ПAJ-CR07: уже проверенный PNG
          AtomicWrite.writeAtomicSync(cardDeps.fs, filePath, buf); // П23S-BE01
          return {
            ok: true,
            mode,
            path: filePath,
            bytes: buf.length,
            width,
            height,
          };
        }
        if (typeof cardDeps.clipboard.writeImage === 'function')
          await Resilience230.writeClipboard230(cardDeps.clipboard, 'image', img); // DH0944D16-ZAC01
        else {
          await Resilience230.writeClipboard230(cardDeps.clipboard, 'write', [
            new cardDeps.ClipboardItem({
              'image/png': new Blob([pngBuf], { type: 'image/png' }),
            }),
          ]);
        }
        return { ok: true, mode, width, height };
      } catch (err) {
        return {
          ok: false,
          reason: 'render-failed',
          message: err?.code
            ? exportWriteErrorMessage(err)
            : 'Не удалось сделать карточку: ' + scrubErrorText(err), // П26EM-VF09
        };
      }
    }
    const cardFileBase = (kind, data) => {
      // ПDH0804D16-YE05 имя карточки ник+регион+id
      const acc = safeGet(store(), 'account');
      const nick =
        safeGet(data, 'nickname') || safeGet(acc, 'nickname') || safeGet(settings(), 'nickname');
      const regionRaw = String(
        safeGet(data, 'region') || safeGet(acc, 'region') || safeGet(settings(), 'region') || '',
      )
        .trim()
        .toLowerCase()
        .replace(/^com$/, 'na');
      const region = ['eu', 'na', 'asia', 'ru'].includes(regionRaw) ? regionRaw : 'no-region';
      const idRaw = safeGet(acc, 'account_id') ?? safeGet(acc, 'accountId') ?? safeGet(acc, 'id');
      const id =
        (typeof idRaw === 'number' && Number.isSafeInteger(idRaw) && idRaw > 0) ||
        (typeof idRaw === 'string' && /^\d+$/.test(idRaw.trim()))
          ? String(idRaw)
              .trim()
              .replace(/^0+(?=\d)/, '')
          : 'no-id';
      let base =
        'blitz-stats-' + kind + '-' + sanitizeFilePart(nick, kind) + '-' + region + '-' + id;
      if (kind === 'battle') {
        const at = safeGet(data, 'battleAt') || safeGet(data, 'generatedAt');
        const d = typeof at === 'string' ? new Date(at) : null;
        if (d && !Number.isNaN(d.getTime())) base += '-' + d.toISOString().slice(0, 10);
      } else {
        /* DH1119D16-ZBO02 дата формирования в имени карточек сессии и аккаунта, как остальные экспорты */
        const at = safeGet(data, 'generatedAt');
        const d = typeof at === 'string' ? new Date(at) : null;
        base +=
          '-' +
          (d && !Number.isNaN(d.getTime()) ? d : new Date())
            .toISOString()
            .slice(0, 10); /* DH1119D16-ZBO02 */
      }
      return base;
    };
    // ПCG7-230: каждый канал отдельно: сбой одного не делает регистрацию
    // необратимой, повтор дорегистрирует недостающие и не трогает готовые.
    const failures = [];
    const hadRegistered = cardIpcChannels.size > 0;
    const registerChannel = (name, handler) => {
      if (cardIpcChannels.has(name)) return;
      try {
        c.ipcMain.handle(name, handler);
        cardIpcChannels.add(name);
      } catch (e) {
        failures.push(e);
        log('[card-ipc] ' + name + ': ' + scrubErrorText(e));
      }
    };
    // Ф38-A дедуп: EO22 провайдер данных бросает — {ok:false}, не reject IPC.
    const cardDataOrFail = (get) => {
      try {
        return { ok: true, data: get() };
      } catch (err) {
        return {
          ok: false,
          result: {
            ok: false,
            reason: 'card-data-failed',
            message: err?.code
              ? exportWriteErrorMessage(err)
              : 'Не удалось сделать карточку: ' + scrubErrorText(err), // П26EM-VF09
          },
        };
      }
    };
    registerChannel('session-card-png', async (_e, opts) => {
      const got = cardDataOrFail(() => cardDeps.sessionCardData());
      if (!got.ok) return got.result;
      const data = got.data;
      return deliver(
        opts,
        data,
        (dd) => cardDeps.renderSessionCardImage(dd),
        cardFileBase('session', data), // ПDH0804D16-YE05
        'В сессии пока нет боёв — карточка появится после первого боя.',
        'empty-session',
      );
    });
    registerChannel('account-card-png', async (_e, opts) => {
      const got = cardDataOrFail(() => cardDeps.accountCardData());
      if (!got.ok) return got.result;
      const data = got.data;
      return deliver(
        opts,
        data,
        (dd) => cardDeps.renderSvgImage(cardDeps.renderAccountCardSvg(dd), 800, 450),
        cardFileBase('card', data), // ПDH0804D16-YE05
        'Пока нет статистики для карточки.',
      );
    });
    // п.49: карточка последнего боя из реплея (или последнего боя API,
    // если реплеев нет — цифры только те, что реально известны).
    registerChannel('battle-card-png', async (_e, opts) => {
      const s = store();
      const feed = Array.isArray(safeGet(s, 'replayFeed')) ? safeGet(s, 'replayFeed') : [];
      // ПDH1119D15-ZC03: первый бой своего аккаунта (id+регион).
      const accId = safeGet(safeGet(s, 'account'), 'account_id');
      const accRegion = safeGet(safeGet(s, 'account'), 'region');
      const picked = ObsOverlay.pickBattleCardBattle(
        feed,
        accId,
        accRegion,
        safeGet(s, 'lastBattle'),
      );
      const battle = picked.battle;
      let data;
      try {
        data = ObsOverlay.battleCardData(battle, {
          generatedAt: new Date().toISOString(), // ПDH0629D16-WI05
          ownerVerified: picked.ownerVerified,
          accountId: accId,
          region: accRegion,
          nickname:
            (typeof safeGet(safeGet(s, 'account'), 'nickname') === 'string'
              ? safeGet(safeGet(s, 'account'), 'nickname')
              : '') ||
            (typeof safeGet(settings(), 'nickname') === 'string'
              ? safeGet(settings(), 'nickname')
              : ''),
        });
      } catch (err) {
        return {
          ok: false,
          reason: 'card-data-failed',
          message: err?.code
            ? exportWriteErrorMessage(err)
            : 'Не удалось сделать карточку: ' + scrubErrorText(err), // П26EM-VF09
        };
      }
      return deliver(
        opts,
        data,
        (dd) =>
          cardDeps.renderSvgImage(
            ObsOverlay.renderBattleCardSvg(dd),
            ObsOverlay.CARD_W,
            ObsOverlay.CARD_H,
          ),
        cardFileBase('battle', data), // ПDH0804D16-YE05
        'Боя пока нет — карточка появится после первого боя или импорта реплея.',
      );
    });
    if (cardIpcChannels.size >= 3) {
      cardIpcRegistered = true;
      return true;
    }
    // Первый сбой всплывает честно; повторный вызов завершает доступное
    // без повторного throw по уже известному сбою.
    if (failures.length && !hadRegistered && !cardIpcFailureSurfaced) {
      cardIpcFailureSurfaced = true;
      throw failures[0];
    }
    return cardIpcChannels.size > 0;
  }
  const { autoUpdateGate, releaseDeferredUpdate, recordSelfHeal } = createGateHeal230({
    rawStore,
    saveStore: d.saveStore,
    log,
    healthView,
    updatePlan,
    selfHealActions: d.selfHealActions,
  });
  function diagAiStoreState(aiEnabled) {
    // EO02: null/мусор store — skip из diagAiStoreStateOf, а не ok
    // по подменённому пустому объекту.
    return diagAiStoreStateOf(rawStore(), aiEnabled);
  }
  return {
    autoUpdateGate,
    releaseDeferredUpdate,
    recordSelfHeal,
    diagAiStoreState,
    payload,
    registerCardIpc,
    diagExtra,
    sessionStateOnly,
    applySettings,
    rotateToken,
    syncObs,
    obsStatus,
    observe,
    noteDiagnostics,
    updatePlan,
    alerts,
    battleCard: (battle) =>
      ObsOverlay.battleCardData(battle, {
        generatedAt: new Date().toISOString(), // ПDH0629D16-WI05
        // ПDH1119D15-ZC03: владелец текущего аккаунта для сверки боя.
        accountId:
          safeGet(safeGet(store(), 'account'), 'account_id') ??
          safeGet(safeGet(store(), 'account'), 'accountId'),
        region: safeGet(safeGet(store(), 'account'), 'region'),
        nickname:
          (typeof safeGet(safeGet(store(), 'account'), 'nickname') === 'string'
            ? safeGet(safeGet(store(), 'account'), 'nickname')
            : '') ||
          (typeof safeGet(settings(), 'nickname') === 'string'
            ? safeGet(settings(), 'nickname')
            : ''),
      }),
  };
}

module.exports = { createWiring230, rolloutStateFromFlagsRaw };
