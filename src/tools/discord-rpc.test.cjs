// Blitz Stats — тесты Discord Rich Presence (2.2.8, пакет П0).
// Запуск: node --test tools/discord-rpc.test.cjs
// Мок discord-rpc: свежий Client на каждую попытку, события
// ready/disconnected, setActivity с подсчётом и управляемыми отказами.
// Первая фаза — свежие дефолты: выключено, Client ID нет — честное
// молчание без таймеров (переключатели перед проверкой не включаем).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const DiscordRPC = requireHere('../discord-rpc.js');

function fakeTimers() {
  const timers = [];
  return {
    timers: timers,
    setTimeoutFn(fn, ms) {
      const t = { fn: fn, ms: ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimeoutFn(t) {
      if (t) t.cleared = true;
    },
    async fireNext() {
      const t = timers.find((x) => !x.cleared && !x.fired);
      assert.ok(t, 'нет запланированного reconnect-таймера');
      t.fired = true;
      t.fn();
      // connect() асинхронный: дать промисам завершиться.
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      return t;
    },
    pending() {
      return timers.filter((x) => !x.cleared && !x.fired);
    },
  };
}

// state.discordUp — «Discord запущен»; state.setActivityFails — отказ IPC.
function mockLib(state) {
  const clients = [];
  class Client {
    constructor() {
      this.handlers = {};
      this.setActivityCalls = [];
      clients.push(this);
    }
    on(event, fn) {
      this.handlers[event] = fn;
    }
    emit(event, arg) {
      if (this.handlers[event]) this.handlers[event](arg);
    }
    async login() {
      if (!state.discordUp) throw new Error('Could not connect');
      this.emit('ready');
      return {};
    }
    setActivity(activity) {
      this.setActivityCalls.push(activity);
      if (state.setActivityFails) return Promise.reject(new Error('connection closed'));
      return Promise.resolve();
    }
    clearActivity() {
      return Promise.resolve();
    }
    async destroy() {
      this.destroyed = true;
    }
  }
  return { Client: Client, clients: clients };
}

function makePresence(state, timers, extra) {
  const lib = mockLib(state);
  const presence = DiscordRPC.createDiscordPresence(
    Object.assign(
      {
        rpcLib: lib,
        getEnabled: () => state.enabled,
        getClientId: () => state.clientId,
        setTimeoutFn: timers.setTimeoutFn,
        clearTimeoutFn: timers.clearTimeoutFn,
        reconnectDelaysMs: [5000, 15000, 30000, 60000],
      },
      extra || {},
    ),
  );
  return { presence: presence, lib: lib };
}

const ACT = {
  nickname: 'Player',
  tankName: 'ИС-7',
  session: { battles: 10, wins: 6, winrate: 60, avgDamage: 2000 },
};

test('свежие дефолты: выключено и без Client ID — молчание, таймеров нет', async () => {
  const timers = fakeTimers();
  const state = { enabled: false, clientId: '', discordUp: true };
  const { presence, lib } = makePresence(state, timers);
  assert.deepEqual(await presence.start(), { ok: false, reason: 'disabled' });
  state.enabled = true;
  const r = await presence.start();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-client-id');
  assert.equal(lib.clients.length, 0, 'клиент не создавался');
  assert.equal(timers.pending().length, 0, 'reconnect не запланирован');
  assert.equal(presence.status().connected, false);
  assert.equal(presence.update(ACT).ok, false);
});

test('закрытие Discord: статус false, нет реджектов, reconnect запланирован', async () => {
  const timers = fakeTimers();
  const state = { enabled: true, clientId: '12345678901234567', discordUp: true };
  const { presence, lib } = makePresence(state, timers);
  const rejections = [];
  const onRejection = (e) => rejections.push(e);
  process.on('unhandledRejection', onRejection);
  try {
    assert.equal((await presence.start()).ok, true);
    assert.equal(presence.status().connected, true);
    assert.equal(presence.update(ACT).ok, true);
    lib.clients[0].emit('disconnected');
    assert.equal(presence.status().connected, false, 'статус не врёт после закрытия');
    assert.equal(presence.status().reconnecting, true);
    // Broadcast после закрытия: честный отказ, setActivity не дёргается.
    assert.equal(presence.update(ACT).ok, false);
    assert.equal(lib.clients[0].setActivityCalls.length, 1);
    assert.equal(timers.pending().length, 1);
    assert.equal(timers.pending()[0].ms, 5000, 'первый backoff 5 с');
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(rejections, [], 'ни одного unhandledRejection');
  } finally {
    process.removeListener('unhandledRejection', onRejection);
    await presence.stop();
  }
});

test('дедуп: повторный broadcast той же активности — один setActivity', async () => {
  const timers = fakeTimers();
  const state = { enabled: true, clientId: '12345678901234567', discordUp: true };
  const { presence, lib } = makePresence(state, timers);
  await presence.start();
  for (let i = 0; i < 5; i++) presence.update(ACT);
  assert.equal(lib.clients[0].setActivityCalls.length, 1, '5 одинаковых update = 1 setActivity');
  const changed = Object.assign({}, ACT, {
    session: { battles: 11, wins: 7, winrate: 63.6, avgDamage: 2100 },
  });
  presence.update(changed);
  // AF01: пока первый setActivity в полёте, изменившаяся активность
  // стоит в очереди и уходит после ответа, а не вторым висящим запросом.
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(lib.clients[0].setActivityCalls.length, 2, 'изменилась — отправилась');
  await presence.stop();
});

test('reconnect после возврата Discord: свежий клиент, активность переотправлена', async () => {
  const timers = fakeTimers();
  const state = { enabled: true, clientId: '12345678901234567', discordUp: true };
  const { presence, lib } = makePresence(state, timers);
  await presence.start();
  presence.update(ACT);
  state.discordUp = false;
  lib.clients[0].emit('disconnected');
  await timers.fireNext(); // попытка при закрытом Discord — login падает
  assert.equal(presence.status().connected, false);
  assert.equal(timers.pending().length, 1, 'следующий retry запланирован');
  assert.equal(timers.pending()[0].ms, 15000, 'backoff вырос до 15 с');
  state.discordUp = true; // Discord вернулся
  await timers.fireNext();
  assert.equal(presence.status().connected, true);
  assert.ok(lib.clients.length >= 3, 'каждая попытка — свежий Client');
  const last = lib.clients[lib.clients.length - 1];
  assert.equal(last.setActivityCalls.length, 1, 'последняя активность переотправлена');
  await presence.stop();
});

test('Discord запущен позже приложения: первый login падает, retry подключает', async () => {
  const timers = fakeTimers();
  const state = { enabled: true, clientId: '12345678901234567', discordUp: false };
  const { presence } = makePresence(state, timers);
  const r = await presence.start();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'login-failed');
  assert.equal(presence.status().connected, false);
  assert.equal(presence.status().reconnecting, true);
  const again = await presence.start();
  assert.equal(again.reconnecting, true, 'повторный start не сбрасывает backoff');
  presence.update(ACT); // активность запомнена до подключения
  state.discordUp = true;
  await timers.fireNext();
  assert.equal(presence.status().connected, true);
  await presence.stop();
});

test('отклонённый setActivity: без unhandledRejection, статус честный, reconnect', async () => {
  const timers = fakeTimers();
  const state = {
    enabled: true,
    clientId: '12345678901234567',
    discordUp: true,
    setActivityFails: true,
  };
  const { presence, lib } = makePresence(state, timers);
  const rejections = [];
  const onRejection = (e) => rejections.push(e);
  process.on('unhandledRejection', onRejection);
  try {
    await presence.start();
    presence.update(ACT);
    presence.update(ACT); // дедуп: второй вызов не шлёт повторно
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(rejections, [], 'ни одного unhandledRejection');
    assert.equal(lib.clients[0].setActivityCalls.length, 1, 'нет спама на каждый broadcast');
    assert.equal(presence.status().connected, false, 'мёртвое соединение не числится живым');
    assert.equal(timers.pending().length, 1, 'reconnect запланирован');
  } finally {
    process.removeListener('unhandledRejection', onRejection);
    await presence.stop();
  }
});

test('stop() отменяет reconnect и честно отключает', async () => {
  const timers = fakeTimers();
  const state = { enabled: true, clientId: '12345678901234567', discordUp: false };
  const { presence, lib } = makePresence(state, timers);
  await presence.start();
  assert.equal(timers.pending().length, 1);
  await presence.stop();
  assert.equal(timers.pending().length, 0, 'таймер отменён');
  assert.equal(presence.status().connected, false);
  assert.equal(presence.status().reconnecting, false);
  assert.equal(lib.clients.length, 1, 'новых попыток после stop нет');
});
