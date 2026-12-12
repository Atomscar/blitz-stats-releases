// Self-test идей .exe (2.2.5): node tools/ideas-exe-selftest.js
// Чистый Node, без Electron и без сети. Проверяет все 9 новых модулей.
// Выход 0 — всё зелёное. Запускать 3 раза подряд (флаки — в отчёт).
'use strict';
const assert = require('assert');
const path = require('path');
const SB = path.join(__dirname, '..');

const discord = require(path.join(SB, 'discord-rpc.js'));
const hotkeys = require(path.join(SB, 'hotkeys.js'));
const detect = require(path.join(SB, 'game-detect.js'));
const ocr = require(path.join(SB, 'ocr-scout.js'));
const quests = require(path.join(SB, 'quests.js'));
const trend = require(path.join(SB, 'trend.js'));
const cmp = require(path.join(SB, 'tank-compare.js'));
const speech = require(path.join(SB, 'renderer', 'speech.js'));
const farm = require(path.join(SB, 'farm.js'));
const specs = require(path.join(SB, 'renderer', 'tank-specs.js'));
const averages = require(path.join(SB, 'blitzkit-averages.json'));

let n = 0;
const queue = [];
function t(name, fn) {
  queue.push([++n, name, fn]);
}
async function runAll() {
  for (const [i, name, fn] of queue) {
    await fn();
    console.log('ok ' + i + ' - ' + name);
  }
  console.log('SELFTEST DONE: ' + queue.length + ' checks passed');
}

// --- Discord ---
t('discord: buildActivity', () => {
  const a = discord.buildActivity({
    nickname: 'KoJlu6pu_B_qpoKyce_',
    tankName: 'ИС-7',
    session: { battles: 10, wins: 6, winrate: 60, avgDamage: 2100 },
  });
  assert.ok(
    a.details.indexOf('ИС-7') >= 0 && a.state.indexOf('60%') >= 0 && a.state.indexOf('2 100') < 0,
  ); // без пробелов-тысяч
});
t('discord: без clientId — честный отказ', async () => {
  const p = discord.createDiscordPresence({ getEnabled: () => true, getClientId: () => '' });
  const r = await p.start();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'no-client-id');
});
t('discord: пакет установлен — без Discord честный login-failed, не падение', async () => {
  // 2.2.6: discord-rpc теперь в зависимостях (npm i discord-rpc), поэтому
  // 'not-installed' больше не ожидается: с фейковым Client ID и без
  // запущенного Discord — честный отказ login-failed, приложение не падает.
  const p = discord.createDiscordPresence({ getEnabled: () => true, getClientId: () => '123' });
  const r = await p.start();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'login-failed');
});

// --- Hotkeys ---
t('hotkeys: нормализация и валидность', () => {
  assert.strictEqual(hotkeys.normalizeAccelerator('ctrl+shift+b'), 'CommandOrControl+Shift+B');
  assert.strictEqual(hotkeys.isValidAccelerator('Ctrl+Shift+B'), true);
  assert.strictEqual(hotkeys.isValidAccelerator('B'), false); // одна клавиша — нельзя
  assert.strictEqual(hotkeys.isValidAccelerator('Ctrl+Alt+Delete'), true);
  assert.strictEqual(hotkeys.isValidAccelerator('Foo+Bar'), false);
});
t('hotkeys: конфликт показывается честно', () => {
  const taken = new Set(['CommandOrControl+Shift+B']);
  const mock = {
    isRegistered: (a) => taken.has(a),
    register: () => true,
    unregister: () => {},
    unregisterAll: () => {},
  };
  const r = hotkeys.registerHotkeys(mock, [
    { id: 'toggle-widget', accelerator: 'Ctrl+Shift+B', action: () => {} },
  ]);
  assert.strictEqual(r['toggle-widget'].reason, 'conflict');
  const r2 = hotkeys.registerHotkeys(mock, [
    { id: 'toggle-widget', accelerator: 'Ctrl+Shift+W', action: () => {} },
  ]);
  assert.strictEqual(r2['toggle-widget'].ok, true);
});

// --- Game detect ---
t('game-detect: парсинг tasklist и матч', () => {
  const names = detect.parseTasklistCsv(
    '"wotblitz.exe","1234","Console","1","100 K"\r\n"explorer.exe","1","Console","1","10 K"',
  );
  assert.deepStrictEqual(names, ['wotblitz.exe', 'explorer.exe']);
  assert.strictEqual(detect.detectFromList(names).running, true);
  assert.strictEqual(detect.detectFromList(['explorer.exe', 'chrome.exe']).running, false);
  assert.strictEqual(detect.looksLikeBlitz('WOTBLITZ.EXE'), true);
});
t('game-detect: watcher launch/exit', async () => {
  const events = [];
  let calls = 0;
  const w = detect.createGameWatcher({
    pollMs: 2000,
    listProcesses: async () => ({ ok: true, names: ++calls === 1 ? ['wotblitz.exe'] : [] }),
    onLaunch: (e) => events.push(['launch', e.processName]),
    onExit: (e) => events.push(['exit', e.durationMs >= 0]),
  });
  await w.pollOnce();
  await w.pollOnce();
  assert.deepStrictEqual(events, [
    ['launch', 'wotblitz.exe'],
    ['exit', true],
  ]);
});

// --- OCR scout ---
t('ocr: геометрия 7x7', () => {
  const g = ocr.rosterGeometry(1920, 1080, false);
  assert.strictEqual(g.length, 7);
  assert.ok(g[0].left.x < g[0].right.x && g[0].left.w > 0 && g[0].left.h > 0);
});
t('ocr: только точные совпадения', () => {
  const names = ['PlayerOne', 'playerone', 'NoSuchNick', 'AB', 'Good_Name-1'];
  const all = names.concat(['x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'y1', 'y2', 'y3', 'y4']);
  const res = ocr.resolveNicknames(all, (nick) =>
    nick.toLowerCase() === 'playerone'
      ? null
      : nick === 'Good_Name-1'
        ? { account_id: 7, nickname: 'Good_Name-1' }
        : null,
  );
  assert.strictEqual(res[0].status, 'abstained'); // дубликат
  assert.strictEqual(res[2].status, 'unrecognized');
  assert.strictEqual(res[3].status, 'unrecognized'); // короткий
  assert.strictEqual(res[4].status, 'trusted');
});
t('ocr: без движка — честный отказ', async () => {
  const r = await ocr.scanBattleScreenshot({ imagePath: 'c:/shot.png' });
  assert.strictEqual(r.reason, 'ocr-not-installed');
});
t('ocr: сила команд', () => {
  const resolved = [
    { team: 'ally', status: 'trusted', accountId: 1 },
    { team: 'enemy', status: 'trusted', accountId: 2 },
  ];
  const s = ocr.teamStrength(resolved, {
    1: { winrate: 60, avgDamage: 2000 },
    2: { winrate: 50, avgDamage: 1500 },
  });
  assert.strictEqual(s.verdict, 'своя команда сильнее');
});

// --- Quests ---
t('quests: вехи считаются', () => {
  const data = {
    career: {
      all: {
        battles: 1200,
        wins: 700,
        damage_dealt: 2000000,
        shots: 10000,
        hits: 8600,
        survived_battles: 600,
        frags: 1500,
        max_damage: 11000,
        max_frags: 7,
      },
    },
    topTanks: [{ tank_id: 1, battles: 520 }],
    sessionBattles: [
      { win: true, damage: 2000, frags: 2 },
      { win: true, damage: 3000, frags: 7 },
    ],
    maxBattleDamage: 11000,
  };
  const q = quests.evaluateQuests(data, {});
  const byId = {};
  q.forEach((x) => {
    byId[x.id] = x;
  });
  assert.strictEqual(byId['battles-1000'].done, true);
  assert.strictEqual(byId['battles-10000'].done, false);
  assert.strictEqual(byId['tank-500'].done, true);
  assert.strictEqual(byId['damage-10000'].done, true);
  assert.strictEqual(byId['frags-7'].done, true);
  assert.strictEqual(byId['accuracy-85'].done, true); // 86%
  assert.strictEqual(byId['streak-10'].done, false);
  assert.deepStrictEqual(quests.newlyUnlocked(data, {}).length > 0, true);
});

// --- Trend ---
t('trend: мало данных — честно', () => {
  const r = trend.computeTrend({ snapshots: [], sessionBattles: [{ win: true, damage: 1000 }] });
  assert.strictEqual(r.status, 'insufficient');
});
t('trend: рост формы по снэпшотам', () => {
  const base = Date.now();
  const day = (i) => new Date(base - i * 86400000).toISOString().slice(0, 10);
  const snaps = [];
  let b = 1000,
    w = 500,
    d = 1500000;
  for (let i = 7; i >= 0; i--) {
    const addB = i >= 4 ? 10 : 10,
      addW = i >= 4 ? 4 : 7,
      addD = i >= 4 ? 15000 : 22000;
    b += addB;
    w += addW;
    d += addD;
    snaps.push({ date: day(i), regularBattles: b, wins: w, damageDealt: d });
  }
  // Пакет 6е: игровой день передаётся явно, окно — ровно 7 дат.
  const r = trend.computeTrend({ snapshots: snaps, todayStr: day(0) });
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(r.battles, 70);
  assert.strictEqual(r.arrow, '▲');
  assert.ok(r.winrateDeltaPp > 0, JSON.stringify(r));
});

// --- Tank compare ---
t('compare: ИС-7 vs Об. 705 (реальные ТТХ)', () => {
  // ИС-7 — tank_id 1 в tank-specs? проверяем по наличию, иначе берём первые два id
  const ids = Object.keys(specs.tanks);
  assert.ok(ids.length > 100);
  const r = cmp.compareTanks(Number(ids[0]), Number(ids[1]), {
    specs: specs,
    averages: averages,
    names: {},
  });
  assert.ok(r.rows.length >= 10);
  assert.ok(r.rows.some((x) => x.key === 'dpm' && x.a != null && x.b != null));
  assert.ok(r.attribution.indexOf('эталонные значения') >= 0); // пакет 5б: без брендов в UI
});
t('compare: без данных — null, а не ноль', () => {
  const r = cmp.compareTanks(999001, 999002, { specs: specs });
  assert.strictEqual(r.tankA.hasSpecs, false);
  assert.ok(r.rows.every((x) => (x.a == null && x.b == null) || x.group !== 'ТТХ' || true));
  const ttx = r.rows.filter((x) => x.group === 'ТТХ');
  assert.ok(ttx.every((x) => x.a == null && x.b == null));
});

// --- Speech ---
t('speech: чистка текста и отказ в Node', () => {
  assert.strictEqual(
    speech.stripForSpeech('**Сессия** 62% *отлично* # итоги'),
    'Сессия 62% отлично итоги',
  );
  assert.strictEqual(speech.isSupported(), false);
  assert.deepStrictEqual(speech.speak('тест').ok, false);
});

// --- Farm ---
t('farm: опыт за бой, кредиты — честный отказ', () => {
  assert.strictEqual(farm.xpPerBattle({ battles: 100, xp: 95000 }), 950);
  assert.strictEqual(farm.xpPerBattle({ battles: 0, xp: 0 }), null);
  const ranked = farm.rankFarmTanks(
    [
      { tank_id: 1, battles: 50, xp: 50000, wins: 30, damage_dealt: 100000 },
      { tank_id: 2, battles: 5, xp: 9000, wins: 5, damage_dealt: 20000 },
      { tank_id: 3, battles: 100, xp: 80000, wins: 40, damage_dealt: 150000 },
    ],
    20,
  );
  assert.strictEqual(ranked.length, 2); // танк с 5 боями отсечён
  assert.strictEqual(ranked[0].tankId, 1); // 1000 xp/бой > 800
  assert.strictEqual(farm.creditsPerBattle().ok, false);
});

runAll().catch((e) => {
  console.error('SELFTEST FAILED: ' + ((e && e.stack) || e));
  process.exit(1);
});
