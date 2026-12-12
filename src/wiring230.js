// wiring230.js — 2.3.0: проводка готовых модулей session230/coach230/
// health230/session-state + пакетов П4/П8 в main одним сервисом, чтобы
// main.js не рос (ratchet): payload для рендерера, диагностика,
// OBS-оверлей (старт/стоп по настройке), автомат состояний сессии,
// история здоровья по дням, план обновления вокруг игры.
// deps: {getStore, saveStore, sessionStats, gameRunning,
//   freeDiskBytes, outboxSummary, outboxReports, log}
'use strict';

const Session230 = require('./session230.js');
const Coach230 = require('./coach230.js');
const Health230 = require('./health230.js');
const SessionState = require('./session-state.js');
const ObsOverlay = require('./obs-overlay.js');
const ReportOutbox = require('./report-outbox.js');
const UpdatePlan = require('./update-plan.js');

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function num(v) {
  const n = Number(v);
  return v != null && v !== '' && typeof v !== 'boolean' && Number.isFinite(n) ? n : null;
}

function createWiring230(deps) {
  const d = deps || {};
  const log = typeof d.log === 'function' ? d.log : () => {};
  let automaton = SessionState.createSessionState(Date.now());
  let obs = null;
  let obsStarting = null;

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
    const rows = Array.isArray(s.sessionBattles) ? s.sessionBattles.filter(isObj) : [];
    if (rows.length) return rows;
    const started = s.session && s.session.startedAt ? Date.parse(s.session.startedAt) : null;
    const feed = Array.isArray(s.replayFeed) ? s.replayFeed.filter(isObj) : [];
    return feed
      .filter((r) => started == null || num(r.ts) == null || num(r.ts) >= started)
      .slice()
      .reverse();
  }
  function alerts() {
    const career = store().career || {};
    return ObsOverlay.streamAlerts(sessionRows(), {
      careerAvgDamage: num(career.avgDamage),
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
    };
  }
  function obsStatus() {
    const st = obs ? obs.status() : { running: false, port: null, url: null, error: null };
    return Object.assign({ enabled: settings().obsOverlayEnabled === true }, st);
  }
  async function syncObs() {
    const s = settings();
    if (s.obsOverlayEnabled !== true) {
      if (obs) {
        const o = obs;
        obs = null;
        await o.stop();
      }
      return obsStatus();
    }
    if (obs && obs.status().running) return obsStatus();
    if (obsStarting) return obsStarting;
    obsStarting = (async () => {
      // Токен живёт в настройках (в экспорт настроек не попадает:
      // stripSecrets режет *token*), порт по умолчанию фиксированный —
      // URL в OBS не меняется между запусками; занят — свободный порт.
      if (typeof s.obsToken !== 'string' || s.obsToken.length < 16) {
        s.obsToken = ObsOverlay.generateToken();
        if (typeof d.saveStore === 'function') d.saveStore();
      }
      const wantPort =
        Number.isInteger(s.obsPort) && s.obsPort > 0 && s.obsPort <= 65535 ? s.obsPort : 17321;
      obs = ObsOverlay.createObsOverlay({ getState: obsState, token: s.obsToken, port: wantPort });
      let st = await obs.start();
      if (!st.running) {
        log('[obs] порт ' + wantPort + ' занят (' + (st.error || '?') + '), беру свободный');
        obs = ObsOverlay.createObsOverlay({ getState: obsState, token: s.obsToken, port: 0 });
        st = await obs.start();
      }
      if (st.running) log('[obs] оверлей на 127.0.0.1:' + st.port);
      else log('[obs] оверлей не запустился: ' + (st.error || 'неизвестная ошибка'));
      return obsStatus();
    })().finally(() => {
      obsStarting = null;
    });
    return obsStarting;
  }
  function applySettings(s) {
    if (!isObj(s)) return;
    const cur = settings();
    if (typeof s.obsOverlayEnabled === 'boolean') cur.obsOverlayEnabled = s.obsOverlayEnabled;
    if (Number.isInteger(s.obsPort) && s.obsPort > 0 && s.obsPort <= 65535) {
      cur.obsPort = s.obsPort;
      if (obs) {
        const o = obs;
        obs = null;
        o.stop()
          .then(() => syncObs())
          .catch(() => {});
      }
    }
    if (typeof s.updateDeferDuringGame === 'boolean') {
      cur.updateDeferDuringGame = s.updateDeferDuringGame;
    }
    if (typeof s.updateMeteredConnection === 'boolean') {
      cur.updateMeteredConnection = s.updateMeteredConnection;
    }
    if (typeof s.obsOverlayEnabled === 'boolean') syncObs().catch(() => {});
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
    const byId = {};
    for (const c of checks) if (c && c.id) byId[c.id] = c.status;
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
    const day = new Date().toISOString().slice(0, 10);
    const checks = {};
    for (const c of result.checks) if (c && c.id) checks[c.id] = c.status;
    const before = JSON.stringify(s.healthHistory230 || []);
    s.healthHistory230 = Health230.healthHistoryAppend(s.healthHistory230, {
      day,
      status: ['ok', 'warn', 'fail'].includes(result.worst) ? result.worst : 'warn',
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
    return UpdatePlan.updateDownloadPlan({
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
      apiVsReplay: Session230.apiVsReplay(
        {
          battles: num(career.regularBattles),
          wins: num(career.wins),
          damage: num(career.damageDealt),
          xp: num(career.xp),
          masteryByTank: isObj(s.masteryByTank) ? s.masteryByTank : null,
        },
        feed,
        { replayMastery: isObj(s.replayMasteryByTank) ? s.replayMasteryByTank : null },
      ),
      coachPlan: Coach230.sessionPlan(rows, goals, {}),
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
            const r = await c.dialog.showSaveDialog(win, {
              title: 'Сохранить карточку',
              defaultPath: fileBase + '.png',
              filters: [{ name: 'PNG', extensions: ['png'] }],
            });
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
        'blitz-stats-session-' + ((data && data.nickname) || 'session'),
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
  }
  return {
    payload,
    registerCardIpc,
    diagExtra,
    applySettings,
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

module.exports = { createWiring230 };
