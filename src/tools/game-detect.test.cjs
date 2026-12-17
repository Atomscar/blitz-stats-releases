// Blitz Stats — тесты автодетекта игры (красный дым 2.2.7, находка
// 05:46): приложение не должно принимать собственный процесс
// «Blitz Stats.exe» за игру, ошибка tasklist — не «выход из игры»,
// зависший поллинг не плодит параллельных tasklist.
// Запуск: node --test tools/game-detect.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const G = requireHere('../game-detect.js');

// Детерминизм (флаки-класс): фиксированный sleep(10) ждал первый
// поллинг из start() по времени — на нагруженном раннере поллинг
// не успевал, и seq/calls расходились с ассертами. Ждём УСЛОВИЕ
// с дедлайном: быстро на быстрой машине, честный FAIL по таймауту.
async function waitUntil(cond, label) {
  const deadline = Date.now() + 5000;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error('waitUntil timeout: ' + label);
    await new Promise((r) => setTimeout(r, 1));
  }
}

test('game-detect: собственный процесс — не игра', () => {
  for (const n of [
    'Blitz Stats.exe',
    'blitz stats.exe',
    'BlitzStats-Setup-2.2.7.exe',
    'blitz-stats.exe',
    'BlitzStats.exe',
  ]) {
    assert.strictEqual(G.looksLikeBlitz(n), false, n);
  }
});

test('game-detect: настоящая игра матчится, чужие с blitz — нет', () => {
  for (const n of [
    'wotblitz.exe',
    'WOTBLITZ.EXE',
    'wotblitz_uwp.exe',
    'world of tanks blitz.exe',
  ]) {
    assert.strictEqual(G.looksLikeBlitz(n), true, n);
  }
  for (const n of [
    'explorer.exe',
    'chrome.exe',
    'blitz.exe',
    'blitzkrieg.exe',
    'my-blitz-tool.exe',
    '',
  ]) {
    // ПИГР230: голый blitz.exe не игра
    assert.strictEqual(G.looksLikeBlitz(n), false, n);
  }
});

test('game-detect: список без игры, только приложение — нет launch', async () => {
  const ev = [];
  let calls = 0;
  const w = G.createGameWatcher({
    pollMs: 2000,
    listProcesses: async () => {
      calls++;
      return { ok: true, names: ['explorer.exe', 'Blitz Stats.exe'] };
    },
    onLaunch: (e) => ev.push('launch:' + e.processName),
    onExit: () => ev.push('exit'),
  });
  // DE-230: до start() pollOnce сессию не запускает.
  await w.pollOnce();
  w.start();
  await waitUntil(() => calls >= 1, 'первый поллинг из start()');
  w.stop();
  assert.deepStrictEqual(ev, []);
  assert.strictEqual(w.isRunning(), false);
});

test('game-detect: закрытие игры при живом своём процессе — exit', async () => {
  const seq = [
    { ok: true, names: ['Blitz Stats.exe', 'wotblitz.exe'] },
    { ok: true, names: ['Blitz Stats.exe', 'explorer.exe'] },
    { ok: true, names: ['Blitz Stats.exe', 'explorer.exe'] }, // дебаунс exit: 2 пустых поллинга
  ];
  const ev = [];
  const w = G.createGameWatcher({
    pollMs: 2000,
    listProcesses: async () => seq.shift(),
    onLaunch: (e) => ev.push('launch:' + e.processName),
    onExit: () => ev.push('exit'),
  });
  w.start(); // первый поллинг — из start()
  await waitUntil(() => ev.length >= 1, 'launch из первого поллинга');
  await w.pollOnce();
  await w.pollOnce();
  w.stop();
  assert.deepStrictEqual(ev, ['launch:wotblitz.exe', 'exit']);
});

test('game-detect: ошибка tasklist при живой игре — состояние сохраняется', async () => {
  const seq = [
    { ok: true, names: ['wotblitz.exe'] },
    { ok: false, error: 'tasklist failed' },
    { ok: true, names: ['wotblitz.exe'] },
    { ok: true, names: [] },
    { ok: true, names: [] }, // дебаунс exit: второй пустой поллинг
  ];
  const ev = [];
  const w = G.createGameWatcher({
    pollMs: 2000,
    listProcesses: async () => seq.shift(),
    onLaunch: () => ev.push('launch'),
    onExit: () => ev.push('exit'),
  });
  w.start(); // первый поллинг — из start()
  await waitUntil(() => w.isRunning(), 'игра запущена первым поллингом');
  await w.pollOnce(); // ошибка: ни exit, ни сброса
  assert.strictEqual(w.isRunning(), true);
  await w.pollOnce(); // игра всё ещё жива: повторного launch нет
  await w.pollOnce(); // настоящий выход (1-й пустой — дебаунс)
  await w.pollOnce(); // 2-й пустой — exit
  w.stop();
  assert.deepStrictEqual(ev, ['launch', 'exit']);
});

test('game-detect: параллельный поллинг не запускает второй tasklist', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const w = G.createGameWatcher({
    pollMs: 2000,
    listProcesses: async () => {
      calls++;
      await gate;
      return { ok: true, names: [] };
    },
  });
  w.start(); // первый поллинг — из start(), висит на gate
  await w.pollOnce(); // должен сразу вернуться, не дёргая listProcesses
  assert.strictEqual(calls, 1);
  release();
  // repollPending: отложенный повторный опрос после завершения первого.
  await waitUntil(() => calls >= 2, 'repollPending повторный опрос');
  assert.strictEqual(calls, 2);
  w.stop();
});
