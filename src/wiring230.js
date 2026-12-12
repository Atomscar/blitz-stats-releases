// wiring230.js — 2.3.0: проводка готовых модулей session230/coach230/
// health230/session-state + пакетов П4/П8 в main одним сервисом, чтобы
// main.js не рос (ratchet): payload для рендерера, диагностика,
// OBS-оверлей (старт/стоп по настройке), автомат состояний сессии,
// история здоровья по дням, план обновления вокруг игры.
// deps: {getStore, saveStore, sessionStats, gameRunning,
//   freeDiskBytes, outboxSummary, outboxReports, log}

const Session230 = require('./session230.js');
const Coach230 = require('./coach230.js');
const Health230 = require('./health230.js');
const SessionState = require('./session-state.js');
const ObsOverlay = require('./obs-overlay.js');
const ReportOutbox = require('./report-outbox.js');
const UpdatePlan = require('./update-plan.js');
const Automation = require('./automation.js'); // ПJ-АПД230: rolloutDecision гейтит авто-скачивание

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
const { strictNum: num, strictCount } = require('./strict-num230.js');
const {
  sanitizeFilePart,
  diagAiStoreStateOf,
  rolloutStateFromFlagsRaw,
} = require('./wiring-diag230.js');

function createWiring230(deps) {
  const d = deps || {};
  const log = typeof d.log === 'function' ? d.log : () => {};
  let automaton = SessionState.createSessionState(Date.now());
  let obs = null;
  let obsStarting = null;
  let obsStartingGen = -1;
  let obsGen = 0; // AF08: поколение запуска; opt-out/ротация его инвалидируют
  let cardIpcRegistered = false; // AU27: повторная регистрация — no-op

  function store() {
    return d.getStore() || {};
  }
  function settings() {
    return store().settings || {};
  }
  function sessionRows() {
    const s = store();
    // Бои сессии для тренера/алертов: sessionBattles ({win,damage,tank,at});
    // если их нет, а реплеи есть — реплеи текущей сессии по времени старта.
    const started = s.session && s.session.startedAt ? Date.parse(s.session.startedAt) : null;
    const hasStart = started != null && Number.isFinite(started);
    // AU24: бои до старта текущей сессии (устаревший sessionBattles
    // после сброса/перезапуска) — не тренерская сессия. Строка без
    // времени не доказана устаревшей и остаётся.
    const rows = (Array.isArray(s.sessionBattles) ? s.sessionBattles.filter(isObj) : []).filter(
      (r) => {
        if (!hasStart) return true;
        const at = r.at != null ? Date.parse(r.at) : num(r.ts);
        return at == null || !Number.isFinite(at) || at >= started;
      },
    );
    if (rows.length) return rows;
    // ПJ-СЕС230: нет сессии — нет тренерской «сессии» из старых реплеев.
    if (started == null || !Number.isFinite(started)) return [];
    const feed = Array.isArray(s.replayFeed) ? s.replayFeed.filter(isObj) : [];
    return feed
      .filter((r) => num(r.ts) != null && num(r.ts) >= started)
      .slice()
      .reverse();
  }
  function alerts() {
    const s = store();
    const career = s.career || {};
    return ObsOverlay.streamAlerts(sessionRows(), {
      careerAvgDamage: num(career.avgDamage),
      // AF11: идентичность сессии/аккаунта в ключах алертов.
      sessionKey:
        ((s.account && (s.account.account_id || s.account.nickname)) || '') +
        '|' +
        ((s.session && s.session.startedAt) || ''),
    });
  }
  function obsState() {
    const s = store();
    const ses = typeof d.sessionStats === 'function' ? d.sessionStats() || {} : {};
    return {
      nickname: (s.account && s.account.nickname) || settings().nickname || null,
      session: {
        battles: num(ses.battles),
        wins: num(ses.wins),
        winrate: num(ses.winrate),
        avgDamage: num(ses.avgDamage),
        startedAt: s.session && s.session.startedAt ? s.session.startedAt : null,
      },
      lastBattle: s.lastBattle || null,
      alerts: alerts(),
      // AF10: возраст данных от источника, страница помечает stale.
      updatedAt: (() => {
        const raw = s.lastGoodDataAt || s.lastFetchAt || (s.career && s.career.updatedAt) || null;
        const ms = typeof raw === 'number' ? raw : raw ? Date.parse(raw) : NaN;
        return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
      })(),
      stale: (() => {
        const raw = s.lastGoodDataAt || s.lastFetchAt || (s.career && s.career.updatedAt) || null;
        const ms = typeof raw === 'number' ? raw : raw ? Date.parse(raw) : NaN;
        // AU33: updatedAt из будущего (скачок часов) — тоже stale,
        // а не «свежие данные навсегда».
        return (
          !Number.isFinite(ms) || ms <= 0 || ms > Date.now() + 300000 || Date.now() - ms > 600000
        );
      })(),
    };
  }
  function obsStatus() {
    const st = obs ? obs.status() : { running: false, port: null, url: null, error: null };
    return Object.assign({ enabled: settings().obsOverlayEnabled === true }, st);
  }
  async function syncObs() {
    const s = settings();
    if (s.obsOverlayEnabled !== true) {
      obsGen += 1; // AF08: идущий старт после await сам себя погасит
      if (obs) {
        const o = obs;
        obs = null;
        await o.stop();
      }
      return obsStatus();
    }
    if (obs && obs.status().running) return obsStatus();
    if (obsStarting) {
      // Старт прошлого поколения сам погасится — после него стартуем заново.
      if (obsStartingGen !== obsGen) return obsStarting.then(() => syncObs());
      return obsStarting;
    }
    const gen = obsGen;
    obsStartingGen = gen;
    const stillWanted = () => gen === obsGen && settings().obsOverlayEnabled === true;
    obsStarting = (async () => {
      // Токен живёт в настройках (в экспорт настроек не попадает:
      // stripSecrets режет *token*), порт по умолчанию фиксированный —
      // URL в OBS не меняется между запусками; занят — свободный порт.
      // AF09: слабый/старый токен перевыпускаем, а не живём с ним вечно.
      if (!ObsOverlay.isStrongToken(s.obsToken)) {
        s.obsToken = ObsOverlay.generateToken();
        if (typeof d.saveStore === 'function') d.saveStore();
      }
      const wantPort =
        Number.isInteger(s.obsPort) && s.obsPort > 0 && s.obsPort <= 65535 ? s.obsPort : 17321;
      let mine = ObsOverlay.createObsOverlay({
        getState: obsState,
        token: s.obsToken,
        port: wantPort,
      });
      obs = mine;
      let st = await mine.start();
      // AF08: opt-out во время старта (в т.ч. на занятом порте) не
      // воскрешает сервер fallback'ом на свободном порту.
      if (!stillWanted()) {
        if (obs === mine) obs = null;
        await mine.stop();
        return obsStatus();
      }
      if (!st.running) {
        log('[obs] порт ' + wantPort + ' занят (' + (st.error || '?') + '), беру свободный');
        mine = ObsOverlay.createObsOverlay({ getState: obsState, token: s.obsToken, port: 0 });
        obs = mine;
        st = await mine.start();
        if (!stillWanted()) {
          if (obs === mine) obs = null;
          await mine.stop();
          return obsStatus();
        }
      }
      if (st.running) log('[obs] оверлей на 127.0.0.1:' + st.port);
      else log('[obs] оверлей не запустился: ' + (st.error || 'неизвестная ошибка'));
      return obsStatus();
    })().finally(() => {
      obsStarting = null;
    });
    return obsStarting;
  }
  // AF09: ротация токена — старый URL сразу перестаёт работать.
  async function rotateToken() {
    const s = settings();
    obsGen += 1;
    s.obsToken = ObsOverlay.generateToken();
    if (typeof d.saveStore === 'function') d.saveStore();
    if (obs) {
      const o = obs;
      obs = null;
      await o.stop();
    }
    if (obsStarting)
      await obsStarting.catch((e) => {
        log('[wiring] ' + ((e && e.message) || e));
      });
    if (s.obsOverlayEnabled === true) return syncObs();
    return obsStatus();
  }

  function applySettings(s) {
    // AU31: отказ виден вызывающему ({ok:false, rejected:[...]}),
    // а не молча проглатывается.
    if (!isObj(s)) return { ok: false, rejected: ['settings'] };
    const cur = settings();
    const rejected = [];
    // AU23: ротация токена не отбрасывает остальные настройки того
    // же payload — сначала применяем всё, ротируем в конце.
    if (s.obsOverlayEnabled !== undefined && typeof s.obsOverlayEnabled !== 'boolean') {
      rejected.push('obsOverlayEnabled');
    } else if (typeof s.obsOverlayEnabled === 'boolean') {
      cur.obsOverlayEnabled = s.obsOverlayEnabled;
      if (!s.obsOverlayEnabled) obsGen += 1; // AF08
    }
    // ПJ-ЗДОР230: рендерер шлёт весь объект настроек — OBS перезапускаем
    // только при реальной смене порта, не на каждое сохранение.
    if (
      s.obsPort !== undefined &&
      !(Number.isInteger(s.obsPort) && s.obsPort > 0 && s.obsPort <= 65535)
    ) {
      rejected.push('obsPort');
    } else if (
      Number.isInteger(s.obsPort) &&
      s.obsPort > 0 &&
      s.obsPort <= 65535 &&
      s.obsPort !== cur.obsPort
    ) {
      cur.obsPort = s.obsPort;
      obsGen += 1;
      if (obs) {
        const o = obs;
        obs = null;
        o.stop()
          .then(() => syncObs())
          .catch((e) => {
            log('[wiring] ' + ((e && e.message) || e));
          });
      }
    }
    if (s.updateDeferDuringGame !== undefined && typeof s.updateDeferDuringGame !== 'boolean') {
      rejected.push('updateDeferDuringGame');
    } else if (typeof s.updateDeferDuringGame === 'boolean') {
      cur.updateDeferDuringGame = s.updateDeferDuringGame;
    }
    if (s.updateMeteredConnection !== undefined && typeof s.updateMeteredConnection !== 'boolean') {
      rejected.push('updateMeteredConnection');
    } else if (typeof s.updateMeteredConnection === 'boolean') {
      cur.updateMeteredConnection = s.updateMeteredConnection;
    }
    if (s.obsTokenRotate === true) {
      rotateToken().catch((e) => {
        log('[wiring] ' + ((e && e.message) || e));
      });
    } else if (typeof s.obsOverlayEnabled === 'boolean') {
      syncObs().catch((e) => {
        log('[wiring] ' + ((e && e.message) || e));
      });
    }
    return { ok: rejected.length === 0, rejected };
  }
  function observe(screenName, confidence, atMs) {
    automaton = SessionState.stepSession(automaton, {
      screen: screenName,
      confidence: num(confidence),
      at: num(atMs) == null ? Date.now() : num(atMs),
    });
    return automaton;
  }
  function healthView(diagChecks) {
    const s = store();
    const checks = Array.isArray(diagChecks) ? diagChecks : [];
    const byId = Object.create(null);
    const rank = { ok: 0, warn: 1, fail: 2 };
    for (const c of checks) {
      // AU30: дубль id — побеждает худший статус, поздний ok не
      // маскирует ранний fail.
      if (c && typeof c.id === 'string' && Object.hasOwn(rank, c.status)) {
        if (byId[c.id] === undefined || rank[c.status] > rank[byId[c.id]]) byId[c.id] = c.status;
      }
    }
    const heal = Health230.selfHealNext({
      cacheBroken: byId.cache === 'fail',
      aiDead: byId.ai === 'fail',
      widgetDead: byId.widget === 'fail',
      channelDead: byId['update-channel'] === 'fail',
      storeBroken: byId.store === 'fail',
      attempts: isObj(s.selfHealAttempts) ? s.selfHealAttempts : {},
    });
    return {
      storeShape: Health230.validateStoreShape(s, {
        version: num(s.schemaVersion) || 1,
        required: { settings: 'object', schemaVersion: 'number' },
      }),
      unknownTags: Health230.unknownTagStats(Array.isArray(s.replayFeed) ? s.replayFeed : []),
      historyTrend: Health230.healthTrend(
        Array.isArray(s.healthHistory230) ? s.healthHistory230 : [],
      ),
      selfHeal: heal,
      wgSchemaBaseline: Health230.schemaFingerprint(isObj(s.career) ? s.career : {}),
    };
  }
  // После прогона диагностики: дневной снапшот здоровья (п.77) в store.
  function noteDiagnostics(result) {
    if (!result || !Array.isArray(result.checks)) return false;
    const s = store();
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
    for (const c of result.checks) {
      if (c && typeof c.id === 'string' && c.id && Object.hasOwn(rank, c.status)) {
        if (checks[c.id] === undefined || rank[c.status] > rank[checks[c.id]]) {
          checks[c.id] = c.status;
        }
        if (worst == null || rank[c.status] > rank[worst]) worst = c.status;
      }
    }
    // ПJ-ЗДОР230: пустой/unknown прогон не пишется в историю как warn.
    if (worst == null) return false;
    const before = JSON.stringify(s.healthHistory230 || []);
    s.healthHistory230 = Health230.healthHistoryAppend(s.healthHistory230, {
      day,
      status: worst,
      checks,
    });
    if (JSON.stringify(s.healthHistory230) !== before) {
      if (typeof d.saveStore === 'function') d.saveStore();
      return true;
    }
    return false;
  }
  function updatePlan(manual) {
    const s = store();
    const upd = isObj(s.updateAvailable) ? s.updateAvailable : {};
    // ПJ-АПД230: состояние канарейки из канала (store.rolloutState,
    // пишет main из flags.json) — stop/hold гейтят скачивание.
    const rollout = isObj(s.rolloutState) ? Automation.rolloutDecision(s.rolloutState) : null;
    return UpdatePlan.updateDownloadPlan({
      rolloutAction: rollout ? rollout.action : null,
      manual: manual === true,
      gameRunning: typeof d.gameRunning === 'function' ? !!d.gameRunning() : false,
      deferDuringGame: settings().updateDeferDuringGame !== false,
      metered: settings().updateMeteredConnection === true,
      allowMetered: false,
      freeDiskBytes: typeof d.freeDiskBytes === 'function' ? d.freeDiskBytes() : null,
      downloadBytes: num(upd.size),
    });
  }
  function payload(diagChecks) {
    const s = store();
    const feed = Array.isArray(s.replayFeed) ? s.replayFeed : [];
    const career = isObj(s.career) ? s.career : {};
    const rows = sessionRows();
    const goals = isObj(s.dailyGoals)
      ? { battles: num(s.dailyGoals.targetBattles), winrate: num(s.dailyGoals.targetWinrate) }
      : {};
    return {
      replaySummary: Session230.replaySessionSummary(feed),
      apiVsReplay: (() => {
        // ПГ-ВИР230: только дельта сессии (карьера минус база сессии)
        // против реплеев той же сессии. Нет базы — неизвестно, не lifetime.
        const ses = isObj(s.session) ? s.session : {};
        const delta = (cur, base) => {
          const c = strictCount(cur);
          const b = strictCount(base);
          return c != null && b != null && c >= b ? c - b : null;
        };
        const started = ses.startedAt ? Date.parse(ses.startedAt) : null;
        const scopedFeed =
          started != null && Number.isFinite(started)
            ? feed.filter((r) => isObj(r) && num(r.ts) != null && num(r.ts) >= started)
            : [];
        return Session230.apiVsReplay(
          {
            battles: delta(career.regularBattles, ses.baseBattles),
            wins: delta(career.wins, ses.baseWins),
            damage: delta(career.damageDealt, ses.baseDamage),
            xp: delta(career.xp, ses.baseXp),
            masteryByTank: isObj(s.masteryByTank) ? s.masteryByTank : null,
          },
          scopedFeed,
          { replayMastery: isObj(s.replayMasteryByTank) ? s.replayMasteryByTank : null },
        );
      })(),
      coachPlan: Coach230.sessionPlan(rows, goals, { nowMs: Date.now() }),
      battleClusters: Coach230.clusterBattles(rows, num(career.avgDamage)),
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
  function diagExtra(diagChecks) {
    const reports = typeof d.outboxReports === 'function' ? d.outboxReports() : [];
    const last = Array.isArray(reports) && reports.length ? reports[reports.length - 1] : null;
    const obsSt = obsStatus();
    return {
      health230: healthView(diagChecks),
      sessionState: automaton.state,
      obs: { enabled: obsSt.enabled, running: obsSt.running, port: obsSt.port, error: obsSt.error },
      outbox: typeof d.outboxSummary === 'function' ? d.outboxSummary() : null,
      reportPreview: last ? ReportOutbox.reportPreview(last) : null,
      reportQuality: ReportOutbox.reportQualityStats(reports),
      updatePlan: updatePlan(false),
    };
  }

  // Карточки PNG (сессия/аккаунт/бой п.49): общий copy/save путь,
  // вынесен из main (ratchet). deps карточек передаёт main при вызове:
  // {ipcMain, dialog, clipboard, ClipboardItem, fs, getMainWin,
  //  BrowserWindow, renderSvgImage, sessionCardData, renderSessionCardImage,
  //  accountCardData, renderAccountCardSvg, testSavePath}
  function registerCardIpc(c) {
    // AU27: ipcMain.handle на тот же канал второй раз бросает —
    // повторный вызов идемпотентен, обработчики остаются первые.
    if (cardIpcRegistered) return false;
    async function deliver(opts, data, render, fileBase, emptyMsg, emptyReason) {
      const mode = opts && opts.mode === 'save' ? 'save' : 'copy';
      if (!data || data.empty)
        return { ok: false, reason: emptyReason || 'empty', message: emptyMsg };
      try {
        const img = await render(data);
        const size = img.getSize();
        if (mode === 'save') {
          let filePath = null;
          const testPath = typeof c.testSavePath === 'function' ? c.testSavePath(opts) : null;
          if (testPath) filePath = testPath;
          else {
            const win = c.BrowserWindow.getFocusedWindow() || c.getMainWin();
            const openDialog = () =>
              c.dialog.showSaveDialog(win, {
                title: 'Сохранить карточку',
                defaultPath: fileBase + '.png',
                filters: [{ name: 'PNG', extensions: ['png'] }],
              });
            const r =
              typeof c.dialogGuard === 'function'
                ? await c.dialogGuard(openDialog)
                : await openDialog();
            if (r.canceled || !r.filePath) return { ok: false, reason: 'cancelled' };
            filePath = r.filePath;
          }
          const buf = img.toPNG();
          c.fs.writeFileSync(filePath, buf);
          return {
            ok: true,
            mode,
            path: filePath,
            bytes: buf.length,
            width: size.width,
            height: size.height,
          };
        }
        if (typeof c.clipboard.writeImage === 'function') c.clipboard.writeImage(img);
        else {
          await c.clipboard.write([
            new c.ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) }),
          ]);
        }
        return { ok: true, mode, width: size.width, height: size.height };
      } catch (err) {
        return {
          ok: false,
          reason: 'render-failed',
          message: 'Не удалось сделать карточку: ' + (err && err.message ? err.message : 'ошибка'),
        };
      }
    }
    c.ipcMain.handle('session-card-png', async (e, opts) => {
      const data = c.sessionCardData();
      return deliver(
        opts,
        data,
        (dd) => c.renderSessionCardImage(dd),
        'blitz-stats-session-' + sanitizeFilePart(data && data.nickname, 'session'),
        'В сессии пока нет боёв — карточка появится после первого боя.',
        'empty-session',
      );
    });
    c.ipcMain.handle('account-card-png', async (e, opts) =>
      deliver(
        opts,
        c.accountCardData(),
        (dd) => c.renderSvgImage(c.renderAccountCardSvg(dd), 800, 450),
        'blitz-stats-card',
        'Пока нет статистики для карточки.',
      ),
    );
    // п.49: карточка последнего боя из реплея (или последнего боя API,
    // если реплеев нет — цифры только те, что реально известны).
    c.ipcMain.handle('battle-card-png', async (e, opts) => {
      const s = store();
      const feed = Array.isArray(s.replayFeed) ? s.replayFeed : [];
      const battle = feed.length ? feed[0] : s.lastBattle;
      const data = ObsOverlay.battleCardData(battle, {
        nickname: (s.account && s.account.nickname) || settings().nickname || '',
      });
      return deliver(
        opts,
        data,
        (dd) =>
          c.renderSvgImage(
            ObsOverlay.renderBattleCardSvg(dd),
            ObsOverlay.CARD_W,
            ObsOverlay.CARD_H,
          ),
        'blitz-stats-battle',
        'Боя пока нет — карточка появится после первого боя или импорта реплея.',
      );
    });
    cardIpcRegistered = true;
    return true;
  }
  // ПJ-АПД230: авто-путь обновления потребляет updatePlan(false):
  // defer (игра/лимит/rollout) откладывает уведомление и скачивание.
  function autoUpdateGate(upd, manual) {
    const s = store();
    // AU25: отложенное состояние персистится сразу, а не живёт только
    // в памяти до следующего случайного saveStore.
    const persist = () => {
      if (typeof d.saveStore === 'function') d.saveStore();
    };
    if (manual) {
      s.updateDeferred = null;
      persist();
      return { deferred: false };
    }
    const plan = updatePlan(false);
    if (plan.action !== 'download') {
      s.updateDeferred = {
        version: upd && upd.version,
        reason: plan.reason,
        message: plan.message,
        at: new Date().toISOString(),
      };
      log('[update] auto deferred: ' + plan.reason + ' version=' + (upd && upd.version));
      persist();
      return { deferred: true, reason: plan.reason, message: plan.message };
    }
    s.updateDeferred = null;
    persist();
    return { deferred: false };
  }
  // Игра закрыта: отложенное обновление отпускается, если план разрешает.
  function releaseDeferredUpdate() {
    const s = store();
    if (!s.updateDeferred || !s.updateAvailable) return null;
    // AU26: отпускается только та версия, что была отложена; новая
    // доступная версия проходит свой гейт, а не чужой.
    if (
      s.updateDeferred.version == null ||
      String(s.updateDeferred.version) !== String(s.updateAvailable.version)
    ) {
      return null;
    }
    if (updatePlan(false).action !== 'download') return null;
    s.updateDeferred = null;
    s.lastUpdateCheckMessage = 'Найдена версия ' + s.updateAvailable.version + '!';
    if (typeof d.saveStore === 'function') d.saveStore();
    return s.updateAvailable;
  }
  // Исполнители лестницы: шаг не только считается, но и выполняется.
  // Main может переопределить любой шаг через deps.selfHealActions
  // (widget-recreate/store-restore-backup живут в main: окна и файлы);
  // остальные выполняются здесь над store.
  function executeSelfHeal(action) {
    const s = store();
    const custom = isObj(d.selfHealActions) ? d.selfHealActions[action] : null;
    if (typeof custom === 'function') return custom();
    if (action === 'rebuild-cache') {
      s.averagesCache = null;
      s.diagExplainCache = {};
      s.featureFlagsCache = null;
      s.lastMasteryDiagCache = null;
      return true;
    }
    if (action === 'ai-local-fallback') {
      // Сетевой ИИ мёртв: на 30 минут только локальный разбор, потом
      // диагностика снова проверит сеть (aiNetworkEnabled в main).
      s.aiLocalFallbackUntil = Date.now() + 30 * 60 * 1000;
      return true;
    }
    if (action === 'channel-retry-later') {
      s.updateRetryAfter = Date.now() + 60 * 60 * 1000;
      return true;
    }
    // widget-recreate / store-restore-backup без main-исполнителя не
    // выдумываем: честный false в selfHealLast, лестница идёт дальше.
    return false;
  }
  // ПJ-ЗДОР230: попытки лестницы продвигаются по прогону диагностики,
  // give-up достижим; здоровье сбрасывает счётчики. Возвращает attempts.
  function recordSelfHeal(checks) {
    const s = store();
    const heal = healthView(checks).selfHeal;
    if (!isObj(s.selfHealAttempts)) s.selfHealAttempts = {};
    if (heal.action === 'none') s.selfHealAttempts = {};
    else if (heal.action !== 'give-up') {
      const cur = s.selfHealAttempts[heal.action];
      s.selfHealAttempts[heal.action] = (typeof cur === 'number' ? cur : 0) + 1;
      let ok = false;
      let error = null;
      try {
        ok = executeSelfHeal(heal.action) !== false;
      } catch (e) {
        error = String((e && e.message) || e);
      }
      // Исполнитель мог восстановить store из бэкапа и затереть
      // счётчики — пишем результат в актуальный store заново.
      const after = store();
      if (!isObj(after.selfHealAttempts)) after.selfHealAttempts = s.selfHealAttempts;
      after.selfHealLast = { action: heal.action, at: new Date().toISOString(), ok, error };
      log(
        '[self-heal] ' +
          heal.action +
          ' attempt ' +
          after.selfHealAttempts[heal.action] +
          ' ok=' +
          ok +
          (error ? ' error=' + error : ''),
      );
      if (typeof d.saveStore === 'function') d.saveStore();
      return after.selfHealAttempts;
    }
    if (heal.action === 'give-up') {
      // AU29: лестница исчерпана — selfHealLast честно give-up, а не
      // устаревший ok от давней попытки.
      s.selfHealLast = {
        action: 'give-up',
        at: new Date().toISOString(),
        ok: false,
        error: heal.label || 'лестница исчерпана — нужна диагностика',
      };
    }
    if (typeof d.saveStore === 'function') d.saveStore();
    return s.selfHealAttempts;
  }
  function diagAiStoreState(aiEnabled) {
    return diagAiStoreStateOf(store(), aiEnabled);
  }
  return {
    autoUpdateGate,
    releaseDeferredUpdate,
    recordSelfHeal,
    diagAiStoreState,
    payload,
    registerCardIpc,
    diagExtra,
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
        nickname: (store().account && store().account.nickname) || settings().nickname || '',
      }),
  };
}

module.exports = { createWiring230, rolloutStateFromFlagsRaw };
