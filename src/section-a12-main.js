// Blitz Stats 2.2.8, П7 А12: тонкая проводка в main (watcher папки
// реплеев, автосброс сессии с архивом, состояние для UI).
// Логика цифр — в section-a12.js; здесь только владелец watcher'а
// и доступ к store через deps. main.js не растёт.

const A12 = require('./section-a12.js');

function normalizeFeed(feed) {
  return (Array.isArray(feed) ? feed : []).map((r) => {
    const o = r && typeof r === 'object' ? r : {};
    return {
      ...o,
      id: o.id || o.arenaId || null,
      ts: o.ts || (o.date ? new Date(o.date).getTime() : null),
      players: (Array.isArray(o.players) ? o.players : []).map((p) => ({
        ...p,
        nickname: p.nickname || p.name || null,
      })),
    };
  });
}

function createA12(deps) {
  const d = deps || {};
  const log = typeof d.log === 'function' ? d.log : () => {};
  const watcher = A12.createReplayWatcher({
    fs: d.fs,
    log,
    onFiles: async (names) => {
      // ПМ 07:46: read/parse-fail — в retry вотчера, не молча
      const store = d.getStore();
      const cfg = A12.normalizeA12Settings(store.settings);
      if (!cfg.replayWatch || !cfg.replayDir) return { failed: [] };
      const buffers = [];
      const failed = [];
      for (const name of names) {
        try {
          buffers.push({ name, buffer: d.fs.readFileSync(d.path.join(cfg.replayDir, name)) });
        } catch (e) {
          log('[replay-watch] read failed ' + name + ': ' + (e && e.message));
          failed.push(name);
        }
      }
      if (buffers.length && typeof d.importReplays === 'function') {
        try {
          const r = await d.importReplays(buffers);
          if (r && Array.isArray(r.failedNames)) failed.push(...r.failedNames);
          if (r && (r.added || r.failed))
            log(
              '[replay-watch] импорт: +' +
                (r.added || 0) +
                ', пропущено дублей ' +
                (r.skipped || 0) +
                ', не разобрано ' +
                (r.failed || 0),
            );
        } catch (e) {
          log('[replay-watch] import: ' + (e && e.message));
          failed.push(...buffers.map((b) => b.name));
        }
      }
      return { failed };
    },
  });

  function syncWatcher() {
    const store = d.getStore();
    const cfg = A12.normalizeA12Settings(store.settings);
    if (!cfg.replayWatch) return watcher.stop();
    return watcher.start(cfg.replayDir);
  }

  // п.142: автосброс в настраиваемый час (дефолт 06:00). Архив боёв
  // пишется отдельно от счётчика; официальный счёт не трогаем —
  // новая сессия стартует от текущей карьеры через deps.resetSession.
  function maybeAutoReset(nowMs) {
    const store = d.getStore();
    if (!store.session || !store.career) return false;
    if (!A12.autoResetDue(store.settings, store.session, nowMs)) return false;
    const summary = typeof d.sessionStats === 'function' ? d.sessionStats() : null;
    const arch = A12.archiveSession(store.sessionArchive, summary, store.sessionBattles, nowMs);
    if (arch.archived) store.sessionArchive = arch.archive;
    if (typeof d.resetSession === 'function') d.resetSession();
    d.saveStore();
    log('[a12] автосброс сессии по часу, архив: ' + (arch.archived ? 'да' : 'пустая сессия'));
    return true;
  }

  function applySettings(s) {
    if (!s || typeof s !== 'object') return;
    const store = d.getStore();
    const before = A12.normalizeA12Settings(store.settings);
    const merged = { ...before };
    for (const key of Object.keys(A12.A12_DEFAULTS)) {
      if (s[key] !== undefined) merged[key] = s[key];
    }
    const cfg = A12.normalizeA12Settings(merged);
    Object.assign(store.settings, cfg);
    if (s.popupPreset !== undefined) {
      const preset = A12.popupPresetById(cfg.popupPreset);
      store.settings.popupTemplate = preset.template;
      store.settings.popupDurationSec = preset.durationSec;
      store.settings.battlePopups = preset.template !== 'off';
    }
    if (cfg.replayWatch !== before.replayWatch || cfg.replayDir !== before.replayDir) syncWatcher();
  }

  function state(coreStats) {
    const store = d.getStore();
    const core = coreStats || {};
    const feed = normalizeFeed(store.replayFeed);
    const last = feed.length ? feed.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0))[0] : null;
    const me =
      last && Array.isArray(last.players)
        ? last.players.find((p) => String(p.accountId) === String(last.accountId))
        : null;
    const sessionTankRows =
      core.tracking && Array.isArray(core.tracking.rows) ? core.tracking.rows : [];
    const forecastTank = (Array.isArray(store.topTanks) && store.topTanks[0]) || null;
    return A12.a12State({
      settings: store.settings,
      watcherStatus: watcher.status(),
      replayFeed: feed,
      session: typeof d.sessionStats === 'function' ? d.sessionStats() : null,
      sessionBattles: store.sessionBattles,
      sessionStartedAt: store.session ? new Date(store.session.startedAt).getTime() : null,
      sessionArchive: store.sessionArchive,
      sessionTankRows,
      careerTankRows: store.topTanks,
      forecastTank,
      clan: { replayClanTag: me ? me.clanTag : null },
      apiById: {},
    });
  }

  return { syncWatcher, stopWatcher: () => watcher.stop(), maybeAutoReset, applySettings, state };
}

module.exports = { createA12, normalizeFeed };
