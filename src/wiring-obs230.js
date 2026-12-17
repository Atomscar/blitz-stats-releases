// wiring-obs230.js — 2.3.0: OBS-часть проводки wiring230 (строки
// боя сессии/алерты, состояние и жизненный цикл OBS-оверлея,
// ротация токена, применение настроек OBS/обновления), вынесена из
// wiring230.js ради ratchet ≤600. Состояние OBS живёт в этой
// фабрике; deps передаёт createWiring230: {getStore, saveStore,
// sessionStats, store, settings, setSetting, log}.

const crypto = require('node:crypto');
const ObsOverlay = require('./obs-overlay.js');
const Resilience230 = require('./resilience230.js'); // DH0944D16-ZAC03, уже в build.files
const { strictNum: num } = require('./strict-num230.js');
const { safeGet, scrubErrorText } = require('./wiring-diag230.js');
const { createObsRows230 } = require('./wiring-obs230-core.js');
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
// JI25: висящий старт не держит rotate/sync вечно: вызывающий ждёт
// ограниченно, старт продолжается в фоне и сам погасится, если
// поколение успело смениться (opt-out/ротация).
const START_WAIT_MS = 120;
const STALE_WAIT_MS = 25;
const RETRY_DELAYS_MS = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000];

function createObsWiring230(deps) {
  const d = deps || {};
  const { store, settings, setSetting } = d;
  const log = typeof d.log === 'function' ? d.log : () => {};
  const { sessionRows, alerts, cleanLastBattle, dataAgeMs } = createObsRows230({ store });
  let obs = null;
  let obsDesiredPort = null; // порт, ради которого создан obs (fallback ≠ stale)
  let obsTokenValue = null; // токен, с которым создан obs
  let obsError = null; // JI28: честная ошибка поверх status().error=null
  let obsStarting = null;
  let obsStartingGen = -1;
  let obsGen = 0; // AF08: поколение запуска; opt-out/ротация его инвалидируют
  let retryTimer = null;
  let retrySeq = 0;

  const enabledNow = () => safeGet(settings(), 'obsOverlayEnabled') === true;
  // Сравнение токенов — timingSafeEqual, не ===/!== по секрету.
  const tokenEq = (a, b) => {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) {
      return false;
    }
    try {
      return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return false;
    }
  };
  const wantPortOf = (s) => {
    const p = safeGet(s, 'obsPort');
    return Number.isInteger(p) && p > 0 && p <= 65535 ? p : 17321;
  };
  function statusOf(o) {
    try {
      const st = o && typeof o.status === 'function' ? o.status() : null;
      return isObj(st) ? st : { running: false, port: null, url: null, error: null };
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return { running: false, port: null, url: null, error: scrubErrorText(e) };
    }
  }
  function obsStatus() {
    const st = obs ? statusOf(obs) : { running: false, port: null, url: null, error: null };
    return {
      enabled: enabledNow(),
      running: st.running === true,
      port: st.port != null ? st.port : null,
      url: st.url != null ? st.url : null,
      error: st.error != null ? st.error : obsError,
    };
  }
  const sleepMs = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      if (t && typeof t.unref === 'function') t.unref();
    });
  const waitBounded = (promise, ms) =>
    Promise.race([Promise.resolve(promise).catch(() => null), sleepMs(ms).then(() => null)]);
  // JI23/JI24: stop-reject не плодит orphan'ов: повтор в фоне с
  // backoff, пока действие ещё актуально (проверяет сам action).
  function scheduleRetry(action) {
    const seq = ++retrySeq;
    let attempt = 0;
    const step = () => {
      if (seq !== retrySeq) return;
      const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
      attempt++;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (seq !== retrySeq) return;
        Promise.resolve()
          .then(action)
          .then((done) => {
            if (!done && seq === retrySeq && attempt <= RETRY_DELAYS_MS.length + 4) step();
            else if (!done) log('[obs] повторная остановка/перезапуск не удалась, сдаюсь');
          })
          .catch((e) => log('[obs] retry: ' + scrubErrorText(e)));
      }, delay);
      if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
    };
    step();
  }
  function cancelRetry() {
    retrySeq++;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  }
  async function stopObs(o) {
    try {
      await o.stop();
    } catch (e) {
      obsError = 'stop-failed: ' + scrubErrorText(e);
      log('[obs] stop failed: ' + scrubErrorText(e));
      return false;
    }
    if (statusOf(o).running === true) {
      obsError = 'stop-failed: сервер всё ещё запущен';
      return false;
    }
    return true;
  }

  // П29OW29-OW03: дешёвый владелец секундного кэша OBS (без sessionStats
  // и алертов): аккаунт+регион+ники, смена аккаунта кэш не наследует.
  function obsOwner() {
    const acc = safeGet(store(), 'account');
    const aidRaw = safeGet(acc, 'account_id');
    const aid = (() => {
      if (Number.isSafeInteger(aidRaw) && aidRaw > 0) return String(aidRaw);
      if (typeof aidRaw !== 'string') return null;
      const t = aidRaw.trim();
      if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t))
        return BigInt(t.replace(/^[+]/, '')).toString();
      if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t))
        return BigInt(t.replace(/\.0+$/, '')).toString();
      return null;
    })();
    const regRaw = safeGet(acc, 'region');
    const regTrim = typeof regRaw === 'string' ? regRaw.trim().toLowerCase().slice(0, 16) : '';
    const region = regTrim === 'com' ? 'na' : regTrim; // DH1109D16-ZBL03 com=na во владельце OBS
    if (aid && aid !== '0') return ['id:' + aid, region]; // DH1109D16-ZBL04 правка ника не делает свои алерты чужими
    const nick = safeGet(acc, 'nickname');
    const nickSettings = safeGet(settings(), 'nickname');
    return [
      typeof nick === 'string' && nick
        ? nick.slice(0, 64)
        : typeof nickSettings === 'string'
          ? nickSettings.slice(0, 64)
          : null,
      region,
    ];
  }
  function obsState() {
    const s = store();
    let ses = {};
    if (typeof d.sessionStats === 'function') {
      try {
        ses = d.sessionStats() || {};
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    // JI29/JI30: в OBS — только скаляры белого списка; объект/бросающий
    // getter nickname/startedAt не едет verbatim и не валит getState.
    const nickRaw = safeGet(safeGet(s, 'account'), 'nickname');
    const nickSettings = safeGet(settings(), 'nickname');
    const startedRaw = safeGet(safeGet(s, 'session'), 'startedAt');
    return {
      nickname:
        typeof nickRaw === 'string' && nickRaw
          ? nickRaw.slice(0, 128)
          : typeof nickSettings === 'string' && nickSettings
            ? nickSettings.slice(0, 128)
            : null,
      session: {
        battles: num(safeGet(ses, 'battles')),
        wins: num(safeGet(ses, 'wins')),
        winrate: num(safeGet(ses, 'winrate')),
        avgDamage: num(safeGet(ses, 'avgDamage')),
        startedAt:
          typeof startedRaw === 'string'
            ? startedRaw.slice(0, 64)
            : typeof startedRaw === 'number' &&
                Number.isFinite(startedRaw) &&
                startedRaw > 0 &&
                startedRaw < 8.64e15 /* DH0224D17-ZME01 кап epoch */
              ? new Date(startedRaw < 1e11 ? startedRaw * 1000 : startedRaw).toISOString() // MAXR2-V05
              : null,
      },
      lastBattle: cleanLastBattle(safeGet(s, 'lastBattle')),
      alerts: alerts(),
      // AF10: возраст данных от источника, страница помечает stale.
      updatedAt: (() => {
        const ms = dataAgeMs(s);
        return Number.isFinite(ms) && ms > 0 && ms < 8.64e15 ? new Date(ms).toISOString() : null; // DH0224D17-ZME01 sweep
      })(),
      stale: (() => {
        const ms = dataAgeMs(s);
        // AU33: updatedAt из будущего — тоже stale.
        return (
          !Number.isFinite(ms) || ms <= 0 || ms > Date.now() + 300000 || Date.now() - ms > 600000
        );
      })(),
    };
  }

  async function syncObs() {
    const s = settings();
    if (!enabledNow()) {
      obsGen += 1; // AF08: идущий старт после await сам себя погасит
      if (obs) {
        const o = obs;
        if (await stopObs(o)) {
          if (obs === o) obs = null;
          obsError = null;
          cancelRetry();
        } else {
          // JI23: orphan не теряем — повтор остановки в фоне, пока
          // выключено; re-enable отменит повтор и переиспользует сервер.
          scheduleRetry(async () => {
            if (enabledNow()) return true;
            if (obs !== o) return true;
            if (await stopObs(o)) {
              if (obs === o) obs = null;
              obsError = null;
              return true;
            }
            return false;
          });
        }
      }
      return obsStatus();
    }
    const wantPort = wantPortOf(s);
    const settingsToken = safeGet(s, 'obsToken');
    if (obs && statusOf(obs).running === true) {
      const tokenMismatch =
        ObsOverlay.isStrongToken(settingsToken) && !tokenEq(settingsToken, obsTokenValue);
      if (obsDesiredPort === wantPort && !tokenMismatch) {
        cancelRetry();
        return obsStatus();
      }
      // JI24: порт/токен сменился — перезапуск; stop-reject не теряет
      // старый сервер и не врёт running=false: повтор в фоне.
      const o = obs;
      if (await stopObs(o)) {
        if (obs === o) obs = null;
      } else {
        scheduleRetry(async () => {
          if (!enabledNow()) return true;
          if (obs !== o) return true;
          if (obsDesiredPort === wantPortOf(settings())) return true;
          if (await stopObs(o)) {
            if (obs === o) obs = null;
            obsError = null;
            await syncObs();
            return true;
          }
          return false;
        });
        return obsStatus();
      }
    } else if (obs && !obsStarting) {
      obs = null; // мёртвый объект без идущего старта не держим
    }
    if (obsStarting) {
      if (obsStartingGen === obsGen) {
        await waitBounded(obsStarting, START_WAIT_MS);
        return obsStatus();
      }
      // Старт прошлого поколения сам погасится; ждём коротко, дальше
      // стартуем заново, не вися на чужом hang (JI25).
      await waitBounded(obsStarting, STALE_WAIT_MS);
      if (obs && statusOf(obs).running === true && obsDesiredPort === wantPort) {
        return obsStatus();
      }
      if (!enabledNow()) return syncObs();
    }
    const gen = obsGen;
    obsStartingGen = gen;
    const stillWanted = () => gen === obsGen && enabledNow();
    // Токен живёт в настройках; AF09: слабый/старый перевыпускаем.
    let token = settingsToken;
    let tokenError = null;
    if (!ObsOverlay.isStrongToken(token)) {
      token = ObsOverlay.generateToken();
      // JI28: незаписанный токен — честная ошибка в статусе: после
      // рестарта URL с этим токеном умрёт, running не «чистый».
      if (setSetting('obsToken', token)) {
        if (typeof d.saveStore === 'function') {
          try {
            d.saveStore();
          } catch (e) {
            tokenError = 'token-not-saved: ' + scrubErrorText(e);
          }
        }
      } else {
        tokenError = 'token-not-saved: хранилище недоступно для записи';
        log('[obs] токен не удалось сохранить в настройки');
      }
    }
    obsError = tokenError;
    const starting = (async () => {
      let mine = ObsOverlay.createObsOverlay({
        getState: obsState,
        getOwner: obsOwner, // П29OW29-OW03
        token,
        port: wantPort,
      });
      obs = mine;
      obsDesiredPort = wantPort;
      obsTokenValue = token;
      let st;
      try {
        st = await mine.start();
      } catch (e) {
        st = { running: false, port: null, url: null, error: scrubErrorText(e) };
      }
      // AF08: opt-out во время старта не воскрешает сервер fallback'ом.
      if (!stillWanted()) {
        if (await stopObs(mine)) {
          if (obs === mine) obs = null;
        } else if (obs !== mine) {
          scheduleRetry(async () => stopObs(mine));
        }
        return obsStatus();
      }
      if (st?.running !== true) {
        log('[obs] порт ' + wantPort + ' занят (' + (st?.error || '?') + '), беру свободный');
        mine = ObsOverlay.createObsOverlay({
          getState: obsState,
          getOwner: obsOwner, // П29OW29-OW03
          token,
          port: 0,
        });
        obs = mine;
        try {
          st = await mine.start();
        } catch (e) {
          st = { running: false, port: null, url: null, error: scrubErrorText(e) };
        }
        if (!stillWanted()) {
          if (await stopObs(mine)) {
            if (obs === mine) obs = null;
          } else if (obs !== mine) {
            scheduleRetry(async () => stopObs(mine));
          }
          return obsStatus();
        }
      }
      if (st?.running === true) {
        if (!tokenError) obsError = null;
        log('[obs] оверлей на 127.0.0.1:' + st.port);
      } else {
        obsError = st?.error || 'неизвестная ошибка';
        log('[obs] оверлей не запустился: ' + obsError);
      }
      return obsStatus();
    })()
      .catch((e) => {
        obsError = scrubErrorText(e);
        log('[obs] start failed: ' + obsError);
        return obsStatus();
      })
      .finally(() => {
        if (obsStarting === starting) obsStarting = null;
      });
    obsStarting = starting;
    await waitBounded(starting, START_WAIT_MS);
    if (!obsStatus().running && obsStarting === starting) {
      // Старт ещё идёт в фоне; статус честно говорит, что не готов.
      if (!obsError) obsError = 'start-timeout';
      const st = obsStatus();
      // Фоновое завершение само обновит obsError при успехе выше;
      // здесь не затираем tokenError.
      return st;
    }
    return obsStatus();
  }
  // AF09: ротация токена — старый URL сразу перестаёт работать.
  // ПDH0339D16-UK01: preparedToken уже записан и сохранён вызывающим
  // (applySettings синхронно проверил saveStore) — второй токен и
  // второе сохранение не плодим; провал сохранения прямой ротации
  // виден в статусе (obsError), а не только в логе вызывающего.
  async function rotateToken(preparedToken) {
    obsGen += 1;
    cancelRetry();
    if (typeof preparedToken !== 'string' || !preparedToken) {
      // HA14: ротация либо реально записана, либо throw.
      if (!setSetting('obsToken', ObsOverlay.generateToken())) {
        obsError = 'token-not-saved: хранилище недоступно для записи';
        throw new Error('Не удалось сохранить новый токен OBS: хранилище недоступно для записи.');
      }
    }
    if (typeof preparedToken !== 'string' && typeof d.saveStore === 'function') {
      try {
        d.saveStore();
      } catch (e) {
        // JI22: новый токен не персистнут — старый сервер со старым
        // токеном не оставляем жить, честно бросаем после остановки.
        // UK01: причина остановки названа в статусе, error не null.
        obsError = 'token-not-saved: ' + scrubErrorText(e);
        if (obs) {
          const o = obs;
          if (await stopObs(o)) {
            if (obs === o) obs = null;
          } else {
            scheduleRetry(async () => {
              if (obs !== o) return true;
              if (await stopObs(o)) {
                if (obs === o) obs = null;
                return true;
              }
              return false;
            });
          }
        }
        throw new Error('Не удалось сохранить новый токен OBS: ' + scrubErrorText(e));
      }
    }
    if (obs) {
      const o = obs;
      if (await stopObs(o)) {
        if (obs === o) obs = null;
        obsError = null;
      } else {
        // Старый токен всё ещё жив на старом сервере: новый не
        // стартуем поверх, повтор остановки/старта в фоне.
        scheduleRetry(async () => {
          if (obs !== o) return true;
          if (await stopObs(o)) {
            if (obs === o) obs = null;
            obsError = null;
            if (enabledNow()) await syncObs();
            return true;
          }
          return false;
        });
        return obsStatus();
      }
    }
    if (obsStarting) await waitBounded(obsStarting, STALE_WAIT_MS); // JI25
    if (enabledNow()) return syncObs();
    obsError = null; // UK01: успешная ротация при выключенном OBS чистит старую ошибку
    return obsStatus();
  }

  function applySettings(s) {
    // AU31: отказ виден вызывающему ({ok:false, rejected:[...]}).
    if (!isObj(s)) return { ok: false, rejected: ['settings'] };
    const snapshot = {};
    for (const k of [
      'obsOverlayEnabled',
      'obsPort',
      'updateDeferDuringGame',
      'updateMeteredConnection',
      'obsTokenRotate',
    ])
      snapshot[k] = safeGet(s, k);
    s = snapshot;
    let rawStore = null;
    try {
      rawStore = typeof d.getStore === 'function' ? d.getStore() : null;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    if (
      !isObj(rawStore) ||
      (safeGet(rawStore, 'settings') !== undefined && !isObj(safeGet(rawStore, 'settings')))
    ) {
      return { ok: false, rejected: ['store'] };
    }
    if (!isObj(safeGet(rawStore, 'settings'))) {
      try {
        rawStore.settings = {};
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    if (!isObj(safeGet(rawStore, 'settings'))) return { ok: false, rejected: ['store'] };
    const cur = safeGet(rawStore, 'settings');
    const rejected = [];
    let portChanged = false;
    let portRestartScheduled = false;
    const setVerified = (key, value) => {
      try {
        cur[key] = value;
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      // JI27: бросающий getter cur[key] — rejected, не throw payload'а.
      if (safeGet(cur, key) !== value) {
        rejected.push(key);
        return false;
      }
      return true;
    };
    if (s.obsOverlayEnabled !== undefined && typeof s.obsOverlayEnabled !== 'boolean') {
      rejected.push('obsOverlayEnabled');
    } else if (typeof s.obsOverlayEnabled === 'boolean') {
      if (setVerified('obsOverlayEnabled', s.obsOverlayEnabled) && !s.obsOverlayEnabled)
        obsGen += 1; // AF08
    }
    if (
      s.obsPort !== undefined &&
      !(Number.isInteger(s.obsPort) && s.obsPort > 0 && s.obsPort <= 65535)
    ) {
      rejected.push('obsPort');
    } else if (
      Number.isInteger(s.obsPort) &&
      s.obsPort > 0 &&
      s.obsPort <= 65535 &&
      s.obsPort !== safeGet(cur, 'obsPort')
    ) {
      if (setVerified('obsPort', s.obsPort)) {
        obsGen += 1;
        portChanged = true;
        if (obs) {
          // JI24: перезапуск через syncObs-reconcile: stop-reject
          // оставит старый сервер честно running и повторит в фоне.
          portRestartScheduled = true;
          syncObs().catch((e) => log('[wiring] ' + scrubErrorText(e)));
        }
      }
    }
    if (s.updateDeferDuringGame !== undefined && typeof s.updateDeferDuringGame !== 'boolean') {
      rejected.push('updateDeferDuringGame');
    } else if (typeof s.updateDeferDuringGame === 'boolean') {
      setVerified('updateDeferDuringGame', s.updateDeferDuringGame);
    }
    if (s.updateMeteredConnection !== undefined && typeof s.updateMeteredConnection !== 'boolean') {
      rejected.push('updateMeteredConnection');
    } else if (typeof s.updateMeteredConnection === 'boolean') {
      setVerified('updateMeteredConnection', s.updateMeteredConnection);
    }
    // HA16: не-boolean obsTokenRotate — rejected, не тихий ok:true.
    if (s.obsTokenRotate !== undefined && typeof s.obsTokenRotate !== 'boolean') {
      rejected.push('obsTokenRotate');
    }
    if (s.obsTokenRotate === true) {
      // JI26: ротация, которую нельзя записать, — rejected сразу,
      // а не ok:true с провалом только в логе. Проверка — запись
      // нового токена тем же путём (запись того же значения на
      // frozen ложно «успешна» чтением неизменённого поля).
      // ПDH0339D16-UK01: запись в память ещё не ротация — saveStore
      // проверяется синхронно здесь же; при провале прежний токен
      // откатывается, сервер со старым URL живёт, вызывающий видит
      // rejected, а статус называет причину. Успех — тот же токен
      // уходит в rotateToken без второй генерации/сохранения.
      const prevToken = safeGet(cur, 'obsToken');
      const nextToken = ObsOverlay.generateToken();
      if (!setSetting('obsToken', nextToken)) {
        obsError = 'token-not-saved: хранилище недоступно для записи';
        rejected.push('obsTokenRotate');
      } else {
        let saveFailed = null;
        if (typeof d.saveStore === 'function') {
          try {
            d.saveStore();
          } catch (e) {
            saveFailed = e;
          }
        }
        if (saveFailed) {
          setSetting('obsToken', prevToken);
          obsError = 'token-not-saved: ' + scrubErrorText(saveFailed);
          log('[obs] ротация токена отклонена: ' + obsError);
          rejected.push('obsTokenRotate');
        } else {
          Resilience230.resetCopyRegistry230(); // DH0944D16-ZAC03 старый OBS-токен не восстанавливается в буфер
          rotateToken(nextToken).catch((e) => {
            obsError = scrubErrorText(e);
            log('[wiring] ' + scrubErrorText(e));
          });
        }
      }
    } else if (
      typeof s.obsOverlayEnabled === 'boolean' ||
      // HA15: смена порта при включённом OBS синхронизирует сервер.
      (portChanged && safeGet(cur, 'obsOverlayEnabled') === true && !portRestartScheduled)
    ) {
      syncObs().catch((e) => log('[wiring] ' + scrubErrorText(e)));
    }
    return { ok: rejected.length === 0, rejected };
  }
  return {
    sessionRows,
    alerts,
    cleanLastBattle,
    dataAgeMs,
    obsState,
    obsStatus,
    syncObs,
    rotateToken,
    applySettings,
  };
}

module.exports = { createObsWiring230 };
