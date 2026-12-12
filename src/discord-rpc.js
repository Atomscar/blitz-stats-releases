// Blitz Stats — Discord Rich Presence (идея №3).
// Показывает в Discord: «Blitz Stats — в бою на ИС-7, сессия 62% WR».
// Бесплатно, без сервера. Зависимость discord-rpc в package.json есть,
// модуль лениво require'ит её и честно сообщает, если пакета нет.
// Регистрация Discord Application — НЕ делается кодом: её делает владелец
// один раз руками (инструкция — в DISCORD_SETUP ниже и в WIRING-файле).
// Никаких данных, кроме ника/винрейта/урона сессии, в Discord не уходит.
//
// 2.2.8 (пакет П0, глубокий анализ 12 Dec 2026): свой reconnect-паттерн
// вместо форка библиотеки — API тот же, новая зависимость не нужна:
// - 'disconnected' и неудачный первый login (Discord запущен позже
//   приложения) ведут в retry с backoff 5→15→30→60 с, каждый retry —
//   свежий Client (старый держит мёртвый сокет);
// - статус честный: connected=false сразу после закрытия Discord;
// - одинаковая активность дедуплицируется (broadcast шлёт update на
//   каждый рефреш — setActivity уходит только при изменении);
// - setActivity только при живом соединении, все промисы с catch:
//   ни одного unhandledRejection; отклонение = соединение мертво,
//   уходим в reconnect, а не спамим на каждый broadcast.
// Без Client ID или при выключенной функции — честное молчание, без
// таймеров и попыток подключения.

const DEFAULT_CLIENT_ID = ''; // вставить Client ID своего Discord Application
const RECONNECT_DELAYS_MS = [5000, 15000, 30000, 60000];

// Пошаговая инструкция для владельца (показывается и в настройках):
const DISCORD_SETUP = [
  '1. Открой сайт Discord для разработчиков и нажми «New Application».',
  '2. Имя — «Blitz Stats». Сохрани, скопируй Application ID (это Client ID).',
  '3. Слева «Rich Presence» → «Art Assets»: загрузи картинку-логотип (ключ: blitz_logo, до 300 ассетов бесплатно).',
  '4. Вставь Client ID в настройки Blitz Stats (поле «Discord Client ID») и включи Rich Presence.',
  '5. Discord должен быть запущен на том же ПК. Без Discord статус просто не показывается — ошибки нет.',
].join('\n');

function clampStr(s, n) {
  s = String(s == null ? '' : s);
  // ПЛОК1-230: обрезка по кодовым точкам (lone surrogate в Discord).
  const points = [...s];
  return points.length > n ? points.slice(0, n).join('') : s;
}
// AF05: bidi/zero-width/control/newline в нике/танке не уходят в Discord
// (подделка ника, ломание presence), как cleanText в OBS.
function cleanDiscordText(s) {
  return String(s == null ? '' : s)
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ud800-\udfff]/g, '')
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function pluralRu(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function finiteNonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

function buildActivity(state) {
  // state: { nickname, tankName, session: {battles, wins, winrate, avgDamage},
  //          career: {winrate, avgDamage}, inBattle: bool, startedAt }
  // ПДИС230: строгие числа — NaN/Infinity/отрицательные и wins>battles не
  // печатаются в Discord как «NaN% WR»/«300% WR»/«-50 ср. урона».
  const s = (state && state.session) || {};
  // AF04: абсурдные числа сессии (battles=1e15, avgDamage=1e15) — не
  // факты для Discord; счётчики только целые и в разумных пределах.
  const countCap = (v, cap) => {
    const n = finiteNonNeg(v);
    return n == null || !Number.isInteger(n) || n > cap ? null : n;
  };
  const battles = countCap(s.battles, 100000);
  const winsRaw = countCap(s.wins, 100000);
  // wins>battles — невозможные данные: WR не выдумываем (не 100% и не 300%).
  const wins = winsRaw == null || (battles != null && winsRaw > battles) ? null : winsRaw;
  let winrate = finiteNonNeg(s.winrate);
  if (winrate != null && winrate > 100) winrate = null;
  // AF04: счётчики главнее присланного процента (0/10 + winrate=100
  // раньше печатало «100% WR»).
  if (battles != null && battles > 0 && wins != null) winrate = (100 * wins) / battles;
  else if (battles === 0) winrate = null;
  const avgRaw = finiteNonNeg(s.avgDamage);
  const avgDamage = avgRaw == null || avgRaw > 30000 ? null : avgRaw;
  const tank = state && state.tankName ? cleanDiscordText(state.tankName) || null : null;
  // inBattle=false честно не врёт «В бою»; undefined — прежний вызов из main
  // (танк текущей сессии), текст сохраняется.
  const details = tank
    ? state.inBattle === false
      ? 'Не в бою · ' + tank
      : 'В бою на ' + tank
    : 'World of Tanks Blitz';
  const bits = [];
  if (winrate != null) {
    // ПЛОК1-230: 99,6% — не «100% WR»: вблизи сотни показываем десятые.
    const wrText =
      winrate < 100 && Math.round(winrate) >= 100
        ? winrate.toFixed(1).replace('.', ',')
        : winrate.toFixed(0);
    bits.push('сессия ' + wrText + '% WR');
  }
  if (avgDamage != null)
    bits.push(
      String(Math.round(avgDamage)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + ' ср. урона',
    );
  if (battles != null && battles > 0)
    bits.push(battles + ' ' + pluralRu(battles, 'бой', 'боя', 'боёв'));
  let startTimestamp;
  const startedAt = state && state.startedAt;
  if (typeof startedAt === 'number' && Number.isFinite(startedAt) && startedAt > 0) {
    startTimestamp = Math.floor(startedAt);
  } else if (startedAt instanceof Date && Number.isFinite(startedAt.getTime())) {
    startTimestamp = startedAt.getTime();
  } else if (typeof startedAt === 'string' && startedAt) {
    startTimestamp = Date.parse(startedAt) || undefined;
  }
  // AF03: startTimestamp вне int32-секунд (2040+) библиотека бросает
  // RangeError на каждый broadcast; будущее/абсурд клампим к «сейчас».
  if (startTimestamp != null) {
    startTimestamp = Math.max(0, Math.min(startTimestamp, Date.now(), 2147483647000));
  }
  const nickname = state && state.nickname ? cleanDiscordText(state.nickname) : '';
  return {
    details: clampStr(details, 128),
    state: clampStr(bits.length ? bits.join(' · ') : 'Blitz Stats', 128),
    largeImageKey: 'blitz_logo',
    largeImageText: clampStr(nickname ? 'Игрок ' + nickname : 'Blitz Stats', 128),
    smallImageKey: undefined,
    startTimestamp: startTimestamp,
    instance: false,
  };
}

// ПДИС230: Client ID — только цифры разумной длины (Discord snowflake);
// мусор с переводами строк/мегабайты в login не уходит.
function validClientId(v) {
  const id = String(v == null ? '' : v).trim();
  // AF06: Discord snowflake — 17-20 цифр; '1'/'12345' раньше давали
  // вечный retry login каждые 60 с.
  return /^\d{17,20}$/.test(id) ? id : '';
}

// Фабрика: rpc — необязательный модуль discord-rpc (передаётся снаружи для тестов).
// opts.setTimeoutFn/clearTimeoutFn/reconnectDelaysMs — для тестов backoff.
function createDiscordPresence(opts) {
  opts = opts || {};
  const log = opts.log || (() => {});
  const getClientId = opts.getClientId || (() => DEFAULT_CLIENT_ID);
  const getEnabled = opts.getEnabled || (() => false);
  const setTimeoutFn = opts.setTimeoutFn || setTimeout;
  const clearTimeoutFn = opts.clearTimeoutFn || clearTimeout;
  const delays =
    Array.isArray(opts.reconnectDelaysMs) && opts.reconnectDelaysMs.length
      ? opts.reconnectDelaysMs
      : RECONNECT_DELAYS_MS;
  // ПДИС230: зависший login (Discord не отвечает) не вешает start() вечно:
  // таймаут -> login-failed + retry. По умолчанию 10 с; в тестах с крошечными
  // reconnectDelaysMs масштабируется от первой задержки.
  const loginTimeoutMs =
    typeof opts.loginTimeoutMs === 'number' &&
    Number.isFinite(opts.loginTimeoutMs) &&
    opts.loginTimeoutMs > 0
      ? opts.loginTimeoutMs
      : Math.min(10000, Math.max(10, delays[0] * 5));
  let rpcLib = opts.rpcLib || null; // для тестов можно подсунуть мок
  let rpcTried = !!opts.rpcLib;
  let client = null;
  let ready = false;
  let connecting = false;
  let wantConnected = false; // start() вызван, функция включена, Client ID есть
  let retryTimer = null;
  let retryAttempt = 0;
  let generation = 0; // события старых клиентов игнорируются
  let lastActivity = null;
  let lastSentJson = null;
  let activityInFlight = false; // AF01: не больше одного висящего setActivity
  let activityTimer = null;
  let queuedActivity = null;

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
        clearTimeoutFn(retryTimer);
      } catch (_e) {
        log('[discord] ' + ((_e && _e.message) || _e));
      }
      retryTimer = null;
    }
  }

  function scheduleRetry() {
    if (!wantConnected || retryTimer != null) return;
    const delay = delays[Math.min(retryAttempt, delays.length - 1)];
    retryAttempt += 1;
    retryTimer = setTimeoutFn(() => {
      retryTimer = null;
      connect().catch(() => {});
    }, delay);
    // Таймер reconnect не должен держать процесс при выходе.
    if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
  }

  function destroyClient(c) {
    if (!c) return;
    try {
      const d = c.destroy && c.destroy();
      if (d && typeof d.catch === 'function') d.catch(() => {});
    } catch (_err) {
      log('[discord] ' + ((_err && _err.message) || _err));
    }
  }
  function dropClient(c) {
    if (client === c) client = null;
    ready = false;
    connecting = false;
    lastSentJson = null;
    activityInFlight = false;
    queuedActivity = null;
    if (activityTimer != null) {
      try {
        clearTimeoutFn(activityTimer);
      } catch (_e) {
        log('[discord] ' + ((_e && _e.message) || _e));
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
    log('[discord] ошибка: ' + (e && e.message));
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
      const timer = setTimeoutFn(() => {
        if (settled) return;
        settled = true;
        reject(new Error('login timeout'));
      }, loginTimeoutMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
      let p;
      try {
        p = c.login({ clientId: clientId });
      } catch (e) {
        settled = true;
        clearTimeoutFn(timer);
        reject(e);
        return;
      }
      Promise.resolve(p).then(
        () => {
          if (settled) return;
          settled = true;
          clearTimeoutFn(timer);
          resolve();
        },
        (e) => {
          if (settled) return;
          settled = true;
          clearTimeoutFn(timer);
          reject(e);
        },
      );
    });
  }

  async function connect() {
    if (!wantConnected || client || connecting) return { ok: true, already: true };
    const clientId = validClientId(getClientId());
    if (!getEnabled() || !clientId) {
      wantConnected = false;
      return {
        ok: false,
        reason: getEnabled()
          ? String(getClientId() || '').trim()
            ? 'bad-client-id'
            : 'no-client-id'
          : 'disabled',
      };
    }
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
      return { ok: true };
    } catch (e) {
      // Discord ещё не запущен / закрыт / login завис: честный статус + retry.
      if (gen === generation) {
        dropClient(c);
        if (c) {
          try {
            const d = c.destroy && c.destroy();
            if (d && typeof d.catch === 'function') d.catch(() => {});
          } catch (_err) {
            log('[discord] ' + ((_err && _err.message) || _err));
          }
        }
        scheduleRetry();
      }
      return { ok: false, reason: 'login-failed', message: String((e && e.message) || e) };
    }
  }

  async function start() {
    if (!getEnabled()) {
      wantConnected = false;
      cancelRetry();
      return { ok: false, reason: 'disabled' };
    }
    const clientId = validClientId(getClientId());
    if (!clientId) {
      wantConnected = false;
      cancelRetry();
      return {
        ok: false,
        reason: String(getClientId() || '').trim() ? 'bad-client-id' : 'no-client-id',
        setup: DISCORD_SETUP,
      };
    }
    if (!loadLib()) {
      wantConnected = false;
      return {
        ok: false,
        reason: 'not-installed',
        setup: 'Установи зависимость: npm install discord-rpc (в src-build) и пересобери.',
      };
    }
    wantConnected = true;
    if (client && (ready || connecting)) return { ok: true, already: true };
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
    // До start activity не запоминаем (устареет к ready); во время
    // connecting/reconnect запоминаем — уйдёт на ready свежей.
    if (wantConnected) lastActivity = state || null;
    if (!client || !ready || !getEnabled()) {
      return { ok: false, reason: !client ? 'not-started' : !ready ? 'not-ready' : 'disabled' };
    }
    const activity = buildActivity(state);
    const json = JSON.stringify(activity);
    if (json === lastSentJson) return { ok: true, deduped: true };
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
      if (activityTimer != null) {
        try {
          clearTimeoutFn(activityTimer);
        } catch (_e) {
          log('[discord] ' + ((_e && _e.message) || _e));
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
    activityTimer = setTimeoutFn(() => {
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
          log('[discord] setActivity: ' + (e && e.message));
          if (gen === generation && client === c) {
            dropClient(c);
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
          clearTimeoutFn(activityTimer);
        } catch (_err) {
          log('[discord] ' + ((_err && _err.message) || _err));
        }
        activityTimer = null;
      }
      activityInFlight = false;
      queuedActivity = null;
      return { ok: false, reason: 'set-failed', message: String((e && e.message) || e) };
    }
  }

  async function stop() {
    wantConnected = false;
    cancelRetry();
    retryAttempt = 0;
    generation += 1;
    lastActivity = null;
    lastSentJson = null;
    const c = client;
    client = null;
    ready = false;
    connecting = false;
    activityInFlight = false;
    queuedActivity = null;
    if (activityTimer != null) {
      try {
        clearTimeoutFn(activityTimer);
      } catch (_e) {
        log('[discord] ' + ((_e && _e.message) || _e));
      }
      activityTimer = null;
    }
    if (!c) return { ok: true, already: true };
    try {
      // ПДИС230: дожидаемся clearActivity перед destroy (иначе presence
      // может остаться висеть), но с границей — зависший Discord не вешает stop.
      const bounded = (p) =>
        Promise.race([
          Promise.resolve(p).catch(() => {}),
          new Promise((r) => {
            const t = setTimeoutFn(r, 2000);
            if (t && typeof t.unref === 'function') t.unref();
          }),
        ]);
      if (c.clearActivity) await bounded(c.clearActivity());
      await bounded(c.destroy());
    } catch (e) {
      log('[discord] destroy: ' + (e && e.message));
    }
    return { ok: true };
  }

  function status() {
    return {
      enabled: !!getEnabled(),
      hasClientId: !!validClientId(getClientId()),
      installed: !!loadLib(),
      connected: !!(ready && client),
      reconnecting: !!(wantConnected && !ready),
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
  RECONNECT_DELAYS_MS: RECONNECT_DELAYS_MS,
};
