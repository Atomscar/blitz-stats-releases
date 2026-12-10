// Blitz Stats — Discord Rich Presence (идея №3).
// Показывает в Discord: «Blitz Stats — в бою на ИС-7, сессия 62% WR».
// Бесплатно, без сервера. Зависимость discord-rpc НЕ входит в package.json
// специально: модуль лениво require'ит её и честно сообщает, если пакета нет.
// Регистрация Discord Application — НЕ делается кодом: её делает владелец
// один раз руками (инструкция — в DISCORD_SETUP ниже и в WIRING-файле).
// Никаких данных, кроме ника/винрейта/урона сессии, в Discord не уходит.
'use strict';

const DEFAULT_CLIENT_ID = ''; // вставить Client ID своего Discord Application

// Пошаговая инструкция для владельца (показывается и в настройках):
const DISCORD_SETUP = [
  '1. Открой https://discord.com/developers/applications и нажми «New Application».',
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
function createDiscordPresence(opts) {
  opts = opts || {};
  const log = opts.log || function () {};
  const getClientId =
    opts.getClientId ||
    function () {
      return DEFAULT_CLIENT_ID;
    };
  const getEnabled =
    opts.getEnabled ||
    function () {
      return false;
    };
  let rpcLib = opts.rpcLib || null; // для тестов можно подсунуть мок
  let rpcTried = !!opts.rpcLib;
  let client = null;
  let ready = false;
  let lastActivity = null;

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

  async function start() {
    if (!getEnabled()) return { ok: false, reason: 'disabled' };
    const clientId = String(getClientId() || '').trim();
    if (!clientId) return { ok: false, reason: 'no-client-id', setup: DISCORD_SETUP };
    const lib = loadLib();
    if (!lib)
      return {
        ok: false,
        reason: 'not-installed',
        setup: 'Установи зависимость: npm install discord-rpc (в src-build) и пересобери.',
      };
    if (client) return { ok: true, already: true };
    try {
      client = new lib.Client({ transport: 'ipc' });
      client.on('ready', function () {
        ready = true;
        log('[discord] Rich Presence готов');
        if (lastActivity) update(lastActivity);
      });
      client.on('error', function (e) {
        log('[discord] ошибка: ' + (e && e.message));
      });
      await client.login({ clientId: clientId });
      return { ok: true };
    } catch (e) {
      client = null;
      ready = false;
      return { ok: false, reason: 'login-failed', message: String((e && e.message) || e) };
    }
  }

  function update(state) {
    lastActivity = state || null;
    if (!client || !ready || !getEnabled())
      return { ok: false, reason: !client ? 'not-started' : !ready ? 'not-ready' : 'disabled' };
    try {
      client.setActivity(buildActivity(state));
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'set-failed', message: String((e && e.message) || e) };
    }
  }

  async function stop() {
    lastActivity = null;
    if (!client) return { ok: true, already: true };
    try {
      try {
        client.clearActivity();
      } catch (e) {}
      await client.destroy();
    } catch (e) {
      log('[discord] destroy: ' + (e && e.message));
    }
    client = null;
    ready = false;
    return { ok: true };
  }

  function status() {
    return {
      enabled: !!getEnabled(),
      hasClientId: !!String(getClientId() || '').trim(),
      installed: !!loadLib(),
      connected: ready,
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
};
