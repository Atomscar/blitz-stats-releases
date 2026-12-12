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
  return s.length > n ? s.slice(0, n) : s;
}

function buildActivity(state) {
  // state: { nickname, tankName, session: {battles, wins, winrate, avgDamage},
  //          career: {winrate, avgDamage}, inBattle: bool, startedAt }
  const s = (state && state.session) || {};
  const battles = Number(s.battles) || 0;
  const winrate =
    typeof s.winrate === 'number'
      ? s.winrate
      : battles > 0
        ? (100 * (Number(s.wins) || 0)) / battles
        : null;
  const avgDamage = typeof s.avgDamage === 'number' ? s.avgDamage : null;
  const tank = state && state.tankName ? String(state.tankName) : null;
  const details = tank ? 'В бою на ' + tank : 'World of Tanks Blitz';
  const bits = [];
  if (winrate != null) bits.push('сессия ' + winrate.toFixed(0) + '% WR');
  if (avgDamage != null) bits.push(Math.round(avgDamage) + ' ср. урона');
  if (battles > 0) bits.push(battles + ' боёв');
  return {
    details: clampStr(details, 128),
    state: clampStr(bits.length ? bits.join(' · ') : 'Blitz Stats', 128),
    largeImageKey: 'blitz_logo',
    largeImageText: clampStr(
      state && state.nickname ? 'Игрок ' + state.nickname : 'Blitz Stats',
      128,
    ),
    smallImageKey: undefined,
    startTimestamp: state && state.startedAt ? Date.parse(state.startedAt) || undefined : undefined,
    instance: false,
  };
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

  function loadLib() {
    if (rpcLib || rpcTried) return rpcLib;
    rpcTried = true;
    try {
      rpcLib = require('discord-rpc');
    } catch (e) {
      rpcLib = null;
      log('[discord] discord-rpc не установлен: npm install discord-rpc');
    }
    return rpcLib;
  }

  function cancelRetry() {
    if (retryTimer != null) {
      try {
        clearTimeoutFn(retryTimer);
      } catch (e) {
        /* ignore */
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

  function dropClient(c) {
    if (client === c) client = null;
    ready = false;
    connecting = false;
    lastSentJson = null;
  }

  function onDisconnected(c, gen) {
    if (gen !== generation || client !== c) return;
    log('[discord] соединение закрыто, переподключение запланировано');
    dropClient(c);
    scheduleRetry();
  }

  async function connect() {
    if (!wantConnected || client || connecting) return { ok: true, already: true };
    if (!getEnabled() || !String(getClientId() || '').trim()) {
      wantConnected = false;
      return { ok: false, reason: getEnabled() ? 'no-client-id' : 'disabled' };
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
        log('[discord] ошибка: ' + (e && e.message));
      });
      await c.login({ clientId: String(getClientId() || '').trim() });
      if (gen === generation && client === c) connecting = false;
      return { ok: true };
    } catch (e) {
      // Discord ещё не запущен / закрыт: честный статус + retry с backoff.
      if (gen === generation) {
        dropClient(c);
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
    const clientId = String(getClientId() || '').trim();
    if (!clientId) {
      wantConnected = false;
      cancelRetry();
      return { ok: false, reason: 'no-client-id', setup: DISCORD_SETUP };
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
    return connect();
  }

  function update(state) {
    lastActivity = state || null;
    if (!client || !ready || !getEnabled()) {
      return { ok: false, reason: !client ? 'not-started' : !ready ? 'not-ready' : 'disabled' };
    }
    const activity = buildActivity(state);
    const json = JSON.stringify(activity);
    if (json === lastSentJson) return { ok: true, deduped: true };
    lastSentJson = json;
    const c = client;
    const gen = generation;
    try {
      const p = c.setActivity(activity);
      if (p && typeof p.catch === 'function') {
        p.catch((e) => {
          // Discord закрылся раньше события disconnected: соединение
          // мертво — честный статус и reconnect, без спама отклонений.
          log('[discord] setActivity: ' + (e && e.message));
          if (gen === generation && client === c) {
            dropClient(c);
            try {
              const d = c.destroy && c.destroy();
              if (d && typeof d.catch === 'function') d.catch(() => {});
            } catch (err) {
              /* ignore */
            }
            scheduleRetry();
          }
        });
      }
      return { ok: true };
    } catch (e) {
      lastSentJson = null;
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
    if (!c) return { ok: true, already: true };
    try {
      try {
        const cleared = c.clearActivity && c.clearActivity();
        if (cleared && typeof cleared.catch === 'function') cleared.catch(() => {});
      } catch (e) {
        /* ignore */
      }
      await c.destroy();
    } catch (e) {
      log('[discord] destroy: ' + (e && e.message));
    }
    return { ok: true };
  }

  function status() {
    return {
      enabled: !!getEnabled(),
      hasClientId: !!String(getClientId() || '').trim(),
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
  RECONNECT_DELAYS_MS: RECONNECT_DELAYS_MS,
};
