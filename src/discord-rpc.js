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

function finiteNonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

function buildActivity(state) {
  // state: { nickname, tankName, session: {battles, wins, winrate, avgDamage},
  //          career: {winrate, avgDamage}, inBattle: bool, startedAt }
  // ПДИС230: строгие числа — NaN/Infinity/отрицательные и wins>battles не
  // печатаются в Discord как «NaN% WR»/«300% WR»/«-50 ср. урона».
  const s = (state && state.session) || {};
  const battlesRaw = finiteNonNeg(s.battles);
  const battles = battlesRaw == null ? 0 : Math.floor(battlesRaw);
  const winsRaw = finiteNonNeg(s.wins);
  // wins>battles — невозможные данные: WR не выдумываем (не 100% и не 300%).
  const wins = winsRaw == null || Math.floor(winsRaw) > battles ? null : Math.floor(winsRaw);
  let winrate = finiteNonNeg(s.winrate);
  if (winrate != null && winrate > 100) winrate = null;
  if (winrate == null && battles > 0 && wins != null) winrate = (100 * wins) / battles;
  const avgDamage = finiteNonNeg(s.avgDamage);
  const tank = state && state.tankName ? String(state.tankName) : null;
  // inBattle=false честно не врёт «В бою»; undefined — прежний вызов из main
  // (танк текущей сессии), текст сохраняется.
  const details = tank
    ? state.inBattle === false
      ? 'Не в бою · ' + tank
      : 'В бою на ' + tank
    : 'World of Tanks Blitz';
  const bits = [];
  if (winrate != null) bits.push('сессия ' + winrate.toFixed(0) + '% WR');
  if (avgDamage != null) bits.push(Math.round(avgDamage) + ' ср. урона');
  if (battles > 0) bits.push(battles + ' боёв');
  let startTimestamp;
  const startedAt = state && state.startedAt;
  if (typeof startedAt === 'number' && Number.isFinite(startedAt) && startedAt > 0) {
    startTimestamp = Math.floor(startedAt);
  } else if (startedAt instanceof Date && Number.isFinite(startedAt.getTime())) {
    startTimestamp = startedAt.getTime();
  } else if (typeof startedAt === 'string' && startedAt) {
    startTimestamp = Date.parse(startedAt) || undefined;
  }
  return {
    details: clampStr(details, 128),
    state: clampStr(bits.length ? bits.join(' · ') : 'Blitz Stats', 128),
    largeImageKey: 'blitz_logo',
    largeImageText: clampStr(
      state && state.nickname ? 'Игрок ' + state.nickname : 'Blitz Stats',
      128,
    ),
    smallImageKey: undefined,
    startTimestamp: startTimestamp,
    instance: false,
  };
}

// ПДИС230: Client ID — только цифры разумной длины (Discord snowflake);
// мусор с переводами строк/мегабайты в login не уходит.
function validClientId(v) {
  const id = String(v == null ? '' : v).trim();
  return /^\d{1,32}$/.test(id) ? id : '';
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
        log('[discord] ошибка: ' + (e && e.message));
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
          } catch (err) {
            /* ignore */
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
