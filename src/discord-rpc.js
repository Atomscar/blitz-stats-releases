// Blitz Stats — Discord Rich Presence (идея №3).
// Никаких данных, кроме ника/винрейта/урона сессии, в Discord не уходит.

const DEFAULT_CLIENT_ID = ''; // вставить Client ID своего Discord Application

const { DISCORD_SETUP, safeMsg, buildActivity, validClientId, discordTiming, RECONNECT_DELAYS_MS } =
  require('./discord-activity.js');

// Фабрика: rpc — необязательный модуль discord-rpc (передаётся снаружи для тестов).
function createDiscordPresence(opts) {
  opts = opts && typeof opts === 'object' ? opts : {};
  // HP02-230: бросающий геттер opts — отсутствующая опция.
  const opt = (k) => {
    try {
      return opts[k];
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return undefined;
    }
  };
  // DE-230: бросающий log не ломает ready/watchdog/activity.
  const rawLog = typeof opt('log') === 'function' ? opt('log') : () => {};
  const log = (msg) => {
    try {
      rawLog(msg);
    } catch (_e) {
      /* лог best-effort */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  };
  const getClientId =
    typeof opt('getClientId') === 'function' ? opt('getClientId') : () => DEFAULT_CLIENT_ID;
  const getEnabled = typeof opt('getEnabled') === 'function' ? opt('getEnabled') : () => false;
  // GI02: бросающий getEnabled/getClientId — «выключено/нет ID» везде.
  const safeCall = (fn, fb) => {
    try {
      return fn();
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return fb;
    }
  };
  // HP01-230: только строго true — 'false'/{} из синка не fail-open.
  const safeEnabled = () => safeCall(getEnabled, false) === true;
  const safeClientIdRaw = () => safeCall(getClientId, '');
  const setTimeoutFn = typeof opt('setTimeoutFn') === 'function' ? opt('setTimeoutFn') : setTimeout;
  const clearTimeoutFn =
    typeof opt('clearTimeoutFn') === 'function' ? opt('clearTimeoutFn') : clearTimeout;
  // FN20/FN22-230: бросающий таймер не ломает login-failed/stop/retry.
  const safeSetTimeout = (cb, ms, fallbackMs) => {
    try {
      return setTimeoutFn(cb, ms);
    } catch (_e) {
      // JP14-230: сломанный инжектированный таймер — настоящий, иначе
      // login/watchdog виснут вечно без дедлайна.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      try {
        return setTimeout(cb, fallbackMs == null ? ms : fallbackMs);
      } catch (_e2) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
        return null;
      }
    }
  };
  const safeClearTimeout = (t) => {
    try {
      clearTimeoutFn(t);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    try {
      clearTimeout(t);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  };
  const { delays, loginTimeoutMs } = discordTiming(opt);
  let rpcLib = opt('rpcLib') || null; // для тестов можно подсунуть мок
  let rpcTried = !!rpcLib;
  let client = null;
  let ready = false;
  let connecting = false;
  let wantConnected = false; // start() вызван, функция включена, Client ID есть
  let retryTimer = null;
  let retryAttempt = 0;
  let generation = 0; // события старых клиентов игнорируются
  let lastActivity = null;
  let activeClientId = ''; // GI01: ID живого/подключающегося клиента
  let lastSentJson = null;
  let activityInFlight = false; // AF01: не больше одного висящего setActivity
  let activityTimer = null;
  let queuedActivity = null;
  let rejectedJson = null; // П28MJ28-MJ06
  let readyTimer = null; // ПBO1-230: watchdog ready после login

  function loadLib() {
    if (rpcLib || rpcTried) return rpcLib;
    rpcTried = true;
    try {
      rpcLib = require('discord-rpc');
    } catch (_e) {
      rpcLib = null;
      log('[discord] discord-rpc не установлен: npm install discord-rpc');
    }
    return rpcLib;
  }

  function cancelRetry() {
    if (retryTimer != null) {
      try {
        safeClearTimeout(retryTimer);
      } catch (_e) {
        log('[discord] ' + safeMsg(_e));
      }
      retryTimer = null;
    }
  }

  function scheduleRetry() {
    if (!wantConnected || retryTimer != null) return;
    const delay = delays[Math.min(retryAttempt, delays.length - 1)];
    retryAttempt += 1;
    retryTimer = safeSetTimeout(() => {
      retryTimer = null;
      connect().catch((e) => {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      });
    }, delay);
    // Таймер reconnect не должен держать процесс при выходе.
    if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
  }

  function destroyClient(c) {
    if (!c) return;
    try {
      const d = c.destroy?.();
      if (d && typeof d.catch === 'function')
        d.catch((e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        });
    } catch (_err) {
      log('[discord] ' + safeMsg(_err));
    }
  }
  function dropClient(c) {
    if (readyTimer != null) {
      try {
        safeClearTimeout(readyTimer);
      } catch (_e) {
        log('[discord] ' + safeMsg(_e));
      }
      readyTimer = null;
    }
    if (client === c) client = null;
    ready = false;
    connecting = false;
    lastSentJson = null;
    activityInFlight = false;
    queuedActivity = null;
    if (activityTimer != null) {
      try {
        safeClearTimeout(activityTimer);
      } catch (_e) {
        log('[discord] ' + safeMsg(_e));
      }
      activityTimer = null;
    }
  }

  function onDisconnected(c, gen) {
    if (gen !== generation || client !== c) return;
    log('[discord] соединение закрыто, переподключение запланировано');
    dropClient(c);
    destroyClient(c); // AF07: полуоткрытый сокет/слушатели не оставляем
    scheduleRetry();
  }
  function onClientError(c, gen, e) {
    log('[discord] ошибка: ' + safeMsg(e));
    if (gen !== generation || client !== c) return;
    // AF02: 'error' без 'disconnected' (сломанный pipe) — соединение
    // мертво: честный статус и reconnect, а не вечный connected=true.
    dropClient(c);
    destroyClient(c);
    scheduleRetry();
  }

  function loginWithTimeout(c, clientId) {
    return new Promise((resolve, reject) => {
      let settled = false;
      // JP14-230: watchdog недоступен (таймер бросает) — login не
      // ждёт полный loginTimeout вслепую, честный быстрый отказ.
      const timer = safeSetTimeout(
        () => {
          if (settled) return;
          settled = true;
          reject(new Error('login timeout'));
        },
        loginTimeoutMs,
        100,
      );
      if (timer && typeof timer.unref === 'function') timer.unref();
      let p;
      try {
        p = c.login({ clientId: clientId });
      } catch (e) {
        settled = true;
        safeClearTimeout(timer);
        reject(e);
        return;
      }
      Promise.resolve(p).then(
        () => {
          if (settled) return;
          settled = true;
          safeClearTimeout(timer);
          resolve();
        },
        (e) => {
          if (settled) return;
          settled = true;
          safeClearTimeout(timer);
          reject(e);
        },
      );
    });
  }

  async function connect() {
    if (!wantConnected || client || connecting) return { ok: true, already: true };
    const rawId = safeClientIdRaw();
    const clientId = validClientId(rawId);
    if (!safeEnabled() || !clientId) {
      wantConnected = false;
      return {
        ok: false,
        reason: safeEnabled()
          ? typeof rawId === 'string' && rawId.trim()
            ? 'bad-client-id'
            : 'no-client-id'
          : 'disabled',
      };
    }
    activeClientId = clientId;
    const lib = loadLib();
    if (!lib) {
      wantConnected = false;
      return { ok: false, reason: 'not-installed' };
    }
    const gen = ++generation;
    connecting = true;
    let c = null;
    try {
      c = new lib.Client({ transport: 'ipc' });
      client = c;
      c.on('ready', () => {
        if (gen !== generation || client !== c) return;
        ready = true;
        connecting = false;
        retryAttempt = 0;
        lastSentJson = null;
        log('[discord] Rich Presence готов');
        if (lastActivity) update(lastActivity);
      });
      c.on('disconnected', () => {
        onDisconnected(c, gen);
      });
      c.on('error', (e) => {
        onClientError(c, gen, e);
      });
      await loginWithTimeout(c, clientId);
      // ПДИС230: disconnected во время login — resolve после него не врёт ok.
      if (gen !== generation || client !== c) {
        return { ok: false, reason: 'disconnected' };
      }
      connecting = false;
      if (!ready) {
        // ПBO1-230: login resolve без ready — не вечный reconnecting без
        // таймера: watchdog drop+retry, а повторный start не 'already'.
        readyTimer = safeSetTimeout(() => {
          readyTimer = null;
          if (gen !== generation || client !== c || ready) return;
          log('[discord] ready не пришёл после login, переподключение');
          dropClient(c);
          destroyClient(c);
          scheduleRetry();
        }, loginTimeoutMs);
        if (readyTimer && typeof readyTimer.unref === 'function') readyTimer.unref();
        return { ok: false, reason: 'not-ready' };
      }
      return { ok: true };
    } catch (e) {
      // Discord ещё не запущен / закрыт / login завис: честный статус + retry.
      if (gen === generation) {
        dropClient(c);
        if (c) {
          try {
            const d = c.destroy?.();
            if (d && typeof d.catch === 'function')
              d.catch((e) => {
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
              });
          } catch (_err) {
            log('[discord] ' + safeMsg(_err));
          }
        }
        scheduleRetry();
      }
      return { ok: false, reason: 'login-failed', message: safeMsg(e) };
    }
  }

  async function start() {
    // DE-230: start() — reconcile: выключено/битый ID/нет пакета при
    // живом клиенте гасит presence, а не оставляет его висеть.
    if (!safeEnabled()) {
      await stop();
      return { ok: false, reason: 'disabled' };
    }
    const rawId = safeClientIdRaw();
    const clientId = validClientId(rawId);
    if (!clientId) {
      await stop();
      return {
        ok: false,
        reason: typeof rawId === 'string' && rawId.trim() ? 'bad-client-id' : 'no-client-id',
        setup: DISCORD_SETUP,
      };
    }
    if (!loadLib()) {
      await stop();
      return {
        ok: false,
        reason: 'not-installed',
        setup: 'Установи зависимость: npm install discord-rpc (в src-build) и пересобери.',
      };
    }
    wantConnected = true;
    // GI01: Client ID сменился — сносим старый клиент, подключаемся новым.
    if (activeClientId && activeClientId !== clientId && (client || retryTimer != null)) {
      cancelRetry();
      retryAttempt = 0;
      if (client) {
        const stale = client;
        generation += 1;
        dropClient(stale);
        destroyClient(stale);
      }
      activeClientId = clientId;
      lastActivity = lastSentJson = rejectedJson = null; // П29OW29-OW01: новый Client ID — прежнее отклонение не действует
      return connect();
    }
    if (client && (ready || connecting)) return { ok: true, already: true };
    // JP13-230: клиент не-ready ждёт watchdog (loginTimeout), а не
    // пересоздаётся на каждый start() в обход backoff. Watchdog нет
    // (таймер мёртв) — тогда сносим и идём через retry/backoff.
    if (client) {
      if (readyTimer != null)
        return { ok: false, reason: 'not-ready', already: true, reconnecting: true };
      const stale = client;
      dropClient(stale);
      destroyClient(stale);
      scheduleRetry();
      return { ok: false, reason: 'not-ready', reconnecting: true };
    }
    // Backoff уже идёт: повторный start() (сохранение настроек) не
    // сбрасывает таймер и не долбит Discord вне расписания.
    if (retryTimer != null) return { ok: true, already: true, reconnecting: true };
    cancelRetry();
    retryAttempt = 0;
    // ПДИС230: activity, записанная до start (устаревшая сессия), не
    // воскресает на ready; свежая придёт следующим update/broadcast.
    lastActivity = null;
    lastSentJson = null;
    return connect();
  }

  function update(state) {
    // FN23-230: снимок на момент update — мутация объекта вызывающим
    // до settle не меняет ни очередь, ни lastActivity.
    if (state && typeof state === 'object') {
      try {
        state = structuredClone(state);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        try {
          state = JSON.parse(JSON.stringify(state));
        } catch (_e2) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
        }
      }
    }
    // EX01-230 (остаток DE): update — тоже reconcile, как start():
    // выключение/смена Client ID любым путём (импорт/синк/миграция, не
    // только обработчик настроек) гасит висящий presence, а не
    // оставляет его в Discord при выключенной функции.
    if (!safeEnabled()) {
      if (client || wantConnected || retryTimer != null)
        stop().catch((e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        });
      return { ok: false, reason: 'disabled' };
    }
    const clientIdNow = validClientId(safeClientIdRaw());
    if ((client || retryTimer != null) && activeClientId && clientIdNow !== activeClientId) {
      // Client ID сменился/стал битым при живом клиенте — start()
      // сносит старый и подключается новым (или честно отказывает).
      start().catch((e) => {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      });
      if (wantConnected) lastActivity = state || null;
      if (!client || !ready) return { ok: false, reason: 'reconnecting' };
    }
    // П29OW29-OW01: broadcast того же отклонённого json не сбрасывает rejectedJson и не воскрешает lastActivity (круг reconnect вопреки MJ06); изменённое состояние — как раньше. До start не запоминаем, во время connecting/reconnect запоминаем.
    const rejectedSame = !!rejectedJson && JSON.stringify(buildActivity(state)) === rejectedJson;
    if (wantConnected) lastActivity = rejectedSame ? null : state || null;
    if (!rejectedSame) rejectedJson = null;
    if (rejectedSame && client && ready) return { ok: false, reason: 'set-failed', deduped: true }; // Фаза31-ZLM02: то же отклонённое не уходит и по broadcast после reconnect (круг drop/reconnect); изменённое выше сбросило rejectedJson
    if (!client || !ready) {
      return { ok: false, reason: !client ? 'not-started' : 'not-ready' };
    }
    const activity = buildActivity(state);
    const json = JSON.stringify(activity);
    if (json === lastSentJson) {
      // П28KM28-KR04: откат к уже отправленной активности отменяет
      // устаревшую очередь, иначе settle отправит её поверх.
      queuedActivity = null;
      return { ok: true, deduped: true };
    }
    // AF01: предыдущий setActivity ещё не ответил — не плодим висящие
    // запросы, последнюю активность отправим после ответа/watchdog.
    if (activityInFlight) {
      queuedActivity = state;
      return { ok: true, queued: true };
    }
    lastSentJson = json;
    const c = client;
    const gen = generation;
    activityInFlight = true;
    const settleActivity = () => {
      // ПBO1-230: settle мёртвого клиента не трогает watchdog/очередь нового.
      if (gen !== generation || client !== c) return;
      if (activityTimer != null) {
        try {
          safeClearTimeout(activityTimer);
        } catch (_e) {
          log('[discord] ' + safeMsg(_e));
        }
        activityTimer = null;
      }
      activityInFlight = false;
      if (queuedActivity && gen === generation && client === c && ready) {
        const next = queuedActivity;
        queuedActivity = null;
        update(next);
      } else {
        queuedActivity = null;
      }
    };
    // AF01 watchdog: зависший Discord (setActivity без ответа) —
    // соединение мертво, reconnect свежим клиентом.
    activityTimer = safeSetTimeout(() => {
      activityTimer = null;
      if (gen !== generation || client !== c) return;
      log('[discord] setActivity timeout, переподключение');
      dropClient(c);
      destroyClient(c);
      scheduleRetry();
    }, loginTimeoutMs);
    if (activityTimer && typeof activityTimer.unref === 'function') activityTimer.unref();
    try {
      const p = c.setActivity(activity);
      if (p && typeof p.then === 'function') {
        p.then(settleActivity, (e) => {
          log('[discord] setActivity: ' + safeMsg(e));
          if (gen === generation && client === c) {
            // П28MJ28-MJ06: отклонённую не пересылаем по кругу; очередь цела.
            rejectedJson = json;
            const queued = queuedActivity;
            if (lastActivity && JSON.stringify(buildActivity(lastActivity)) === json)
              lastActivity = null;
            dropClient(c);
            if (queued && JSON.stringify(buildActivity(queued)) !== json) lastActivity = queued;
            destroyClient(c);
            scheduleRetry();
          }
        });
      } else {
        settleActivity();
      }
      return { ok: true };
    } catch (e) {
      // AF03: синхронный бросок библиотеки не повторяем на каждый
      // broadcast с той же активностью: lastSentJson уже записан,
      // повтор того же json дедуплицируется, другой — попробуем.
      if (activityTimer != null) {
        try {
          safeClearTimeout(activityTimer);
        } catch (_err) {
          log('[discord] ' + safeMsg(_err));
        }
        activityTimer = null;
      }
      activityInFlight = false;
      queuedActivity = null;
      rejectedJson = json; // П28MJ28-MJ06: та же защита от пересылки по кругу
      if (lastActivity && JSON.stringify(buildActivity(lastActivity)) === json) lastActivity = null;
      return { ok: false, reason: 'set-failed', message: safeMsg(e) };
    }
  }

  async function stop() {
    wantConnected = false;
    cancelRetry();
    retryAttempt = 0;
    generation += 1;
    const stopGen = generation; // HP03-230: start во время stop
    lastActivity = rejectedJson = null; // П28MJ28-MJ06
    activeClientId = '';
    lastSentJson = null;
    const c = client;
    client = null;
    ready = false;
    connecting = false;
    activityInFlight = false;
    queuedActivity = null;
    // DE-230: ready-watchdog тоже снимаем, не только retry/activity.
    if (readyTimer != null) {
      try {
        safeClearTimeout(readyTimer);
      } catch (_e) {
        log('[discord] ' + safeMsg(_e));
      }
      readyTimer = null;
    }
    if (activityTimer != null) {
      try {
        safeClearTimeout(activityTimer);
      } catch (_e) {
        log('[discord] ' + safeMsg(_e));
      }
      activityTimer = null;
    }
    if (!c)
      return generation !== stopGen || wantConnected
        ? { ok: true, superseded: true }
        : { ok: true, already: true };
    try {
      // ПДИС230: дожидаемся clearActivity перед destroy (иначе presence
      // может остаться висеть), но с границей — зависший Discord не вешает stop. П28MP28-MP05: таймер предела снимается при быстром завершении.
      const bounded = (fn) => {
        let t = null;
        const limit = new Promise((r) => {
          t = safeSetTimeout(r, 2000);
          if (!t) r();
          if (t && typeof t.unref === 'function') t.unref();
        });
        const work = Promise.resolve()
          .then(fn)
          .catch((e) => globalThis.__blitzNoteSwallowed?.(e));
        return Promise.race([work, limit]).finally(() => safeClearTimeout(t));
      };
      // ПBO1-230: синхронный throw clearActivity не пропускает destroy.
      await bounded(() => c.clearActivity?.()); // JP12-230 getter внутри
      await bounded(() => c.destroy());
    } catch (e) {
      log('[discord] destroy: ' + safeMsg(e));
    }
    // HP03-230: start успел подключиться, пока stop ждал clear —
    // честно superseded, а не ok при connected=true.
    return generation !== stopGen || wantConnected ? { ok: true, superseded: true } : { ok: true };
  }

  function status() {
    // EF03-230: бросающие getEnabled/getClientId не роняют status()
    // (диагностика/настройки зовут его на каждый рендер).
    return {
      enabled: safeEnabled(),
      hasClientId: !!validClientId(safeCall(getClientId, '')),
      installed: !!safeCall(loadLib, null),
      connected: !!(ready && client),
      reconnecting: !!(wantConnected && !ready),
      setFailed: !!rejectedJson, // П28MJ28-MJ06
    };
  }

  return {
    start: start,
    update: update,
    stop: stop,
    status: status,
    buildActivity: buildActivity,
    DISCORD_SETUP: DISCORD_SETUP,
  };
}

module.exports = {
  createDiscordPresence: createDiscordPresence,
  buildActivity: buildActivity,
  DISCORD_SETUP: DISCORD_SETUP,
  DEFAULT_CLIENT_ID: DEFAULT_CLIENT_ID,
  validClientId: validClientId,
  RECONNECT_DELAYS_MS: RECONNECT_DELAYS_MS.slice(), // MAXR2-W03: наружу копия, внутри заморожено
};
