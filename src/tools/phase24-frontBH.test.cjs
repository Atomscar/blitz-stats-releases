// Фаза 24, фронт BH (DH1829 MW/MX/MY): unit на известных значениях.
// Свежие входы с дефолтами, без переключателей перед проверкой.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const Autostart = require(path.join(SRC, 'autostart.js'));
const SectionA4 = require(path.join(SRC, 'section-a4.js'));
const M = require(path.join(SRC, 'main-core2-230.js'));
const P = require(path.join(SRC, 'renderer/p1-features.js'));
const Pweb = test.requireNeighbour(path.join(WEB, 'p1-features.js'));
const W = require(path.join(SRC, 'renderer/desktop-wave103.js'));
const Wweb = test.requireNeighbour(path.join(WEB, 'product-wave103.js'));

test('MW02 failed снимает дедуп и зовёт onFailed', () => {
  const shown = [];
  class N {
    static isSupported() {
      return true;
    }
    constructor() {
      this.handlers = {};
    }
    on(ev, fn) {
      this.handlers[ev] = fn;
    }
    show() {
      shown.push(this);
    }
    close() {}
  }
  let failedCalls = 0;
  const notify = SectionA4.createNotifier({ Notification: N, onClick: () => {} });
  const first = notify(
    {
      title: 'Обновление',
      eventId: 'update:1',
      onFailed: () => {
        failedCalls++;
      },
    },
    'settings',
  );
  assert.ok(first);
  assert.strictEqual(notify({ title: 'Обновление', eventId: 'update:1' }, 'settings'), null);
  first.handlers.failed(new Error('нет доставки'));
  assert.strictEqual(failedCalls, 1);
  assert.ok(notify({ title: 'Обновление', eventId: 'update:1' }, 'settings'));
  assert.strictEqual(shown.length, 2);
});

test('MW03 план чистит активный дубль при деактивированной текущей записи', () => {
  const exe = 'C:\\Apps\\Blitz Stats.exe';
  const old = 'D:\\Old\\Blitz Stats.exe';
  const plan = Autostart.planReconcile({
    desired: true,
    exePath: exe,
    recordedPath: exe,
    os: {
      openAtLogin: true,
      executableWillLaunchAtLogin: false,
      launchItems: [
        { name: 'Blitz Stats', path: exe, enabled: false, args: ['--hidden'] },
        { name: 'Blitz Stats', path: old, enabled: true, args: ['--hidden'] },
      ],
    },
  });
  assert.strictEqual(plan.action, 'write-off');
  assert.strictEqual(plan.state, 'disabled-in-windows');
  assert.deepStrictEqual(plan.cleanupPaths, [old]);
  const clean = Autostart.planReconcile({
    desired: true,
    exePath: exe,
    recordedPath: exe,
    os: {
      openAtLogin: true,
      executableWillLaunchAtLogin: false,
      launchItems: [{ name: 'Blitz Stats', path: exe, enabled: false, args: ['--hidden'] }],
    },
  });
  assert.strictEqual(clean.action, 'none');
});

test('MY01 домен цели: бои целое до 1e6, урон до 20000', () => {
  assert.strictEqual(M.goalCurrentValue({ metric: 'battles' }, { totalBattles: 39071 }), 39071);
  assert.strictEqual(M.goalCurrentValue({ metric: 'battles' }, { totalBattles: 10.5 }), null);
  assert.strictEqual(M.goalCurrentValue({ metric: 'battles' }, { totalBattles: 1e12 }), null);
  assert.strictEqual(M.goalCurrentValue({ metric: 'avgDamage' }, { avgDamage: 1841 }), 1841);
  assert.strictEqual(M.goalCurrentValue({ metric: 'avgDamage' }, { avgDamage: 99999 }), null);
  assert.strictEqual(M.goalCurrentValue({ metric: 'winrate' }, { winrate: 61.95 }), 61.95);
});

test('MY02/MY03 круг экспорт-импорт и заголовок цели', () => {
  const exp = P.buildExportBundle({
    account: { account_id: 1, nickname: 'A', region: 'eu' },
    career: { battles: 100 },
    goals: [{ id: 'g1', title: 'Цель', metric: 'Winrate', target: 60 }],
  });
  assert.strictEqual(exp.goals[0].metric, 'winrate');
  assert.strictEqual(P.validateImportBundle(exp).ok, true);
  assert.strictEqual(Pweb.validateImportBundle(exp).ok, true);
  const g = M.normalizeGoal({ id: 'g1', metric: 'winrate', target: 60, title: '\u202eabc' });
  assert.strictEqual(g.title, 'abc');
  assert.strictEqual(
    M.normalizeGoal({ id: 'g1', metric: 'winrate', target: 60, title: '\u202e' }),
    null,
  );
});

test('MY04/MY05 вотчлист: счётчики и регион', () => {
  const rows = P.watchlistSort([
    { account_id: 1, nickname: 'A', region: 'EU', battles: 10, wins: 20, winrate: 50 },
    { account_id: 1, nickname: 'A', region: 'eu', battles: 10, wins: 5, winrate: 50 },
    { account_id: 2, nickname: 'B', region: 'eu', battles: 1e12, wins: 1, winrate: 50 },
  ]);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows.find((r) => r.account_id === 1).region, 'eu');
  assert.strictEqual(rows.find((r) => r.account_id === 1).wins, 5); // Ф31: валидная строка побеждает битую
  assert.strictEqual(rows.find((r) => r.account_id === 2).battles, null);
});

test('MY08/MY09/MY10 средние клана', () => {
  assert.strictEqual(
    P.clanAverages([
      { account_id: '99999999999999999999', nickname: 'A', battles: 100, wins: 50 },
      { account_id: '99999999999999999998', nickname: 'B', battles: 100, wins: 60 },
    ]).members,
    2,
  );
  assert.strictEqual(
    P.clanAverages([{ account_id: 1, nickname: 'A', battles: 100, wins: 50, damage: 100000.5 }])
      .avgDamage,
    null,
  );
  assert.strictEqual(
    P.clanAverages([
      { account_id: 1, nickname: 'A', battles: 20000, wins: 19999, damage: 20000000 },
    ]).avgWinrate,
    99.99,
  );
  assert.strictEqual(
    P.clanAverages([{ account_id: 1, nickname: 'A', battles: 100, wins: 100, damage: 200000 }])
      .avgWinrate,
    100,
  );
});

test('MY11/MY12/MY14/MY15 дашборд и карточка клана, exe и web', () => {
  for (const Mod of [W, Wweb]) {
    const cands = Array.from({ length: 50 }, (_, i) => ({
      nickname: 'C' + i,
      battles: 100,
      winrate: 40,
      avgDamage: 500,
    }));
    cands.push({ nickname: 'Best', battles: 10000, winrate: 70, avgDamage: 2500 });
    assert.ok(
      Mod.clanDashboardModel({ tag: 'T', careers: [] }, cands).candidates.some(
        (c) => c.nickname === 'Best',
      ),
    );
    assert.strictEqual(
      Mod.clanCandidateLight({ battles: 5000, winrate: 55, avgDamage: '10' }).light,
      'gray',
    );
    assert.strictEqual(
      Mod.clanCandidateLight({ battles: 5000, winrate: 55, avgDamage: 1800 }).light,
      'green',
    );
    const zero = Mod.clanDashboardModel(
      { tag: 'T', careers: [{ nickname: 'Zero', battles: 0, winrate: 100, avgDamage: 5000 }] },
      [],
    ).members[0];
    assert.strictEqual(zero.avgDamage, null);
    assert.strictEqual(zero.light, 'gray');
    const card = Mod.clanCardModel({ tag: '\u202e' + 'T'.repeat(100), name: 'N'.repeat(500) });
    assert.ok(card.tag.length <= 32 && card.name.length <= 128 && !card.tag.includes('\u202e')); // Ф31: кап тега 32
  }
});

test('MX контрасты светлых вариантов не ниже норм', () => {
  const lum = (hex) => {
    const c = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const contrast = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  assert.ok(contrast('#ffffff', '#c2410c') >= 4.5); // кнопка светлой premium
  assert.ok(contrast('#ffffff', '#1d4ed8') >= 4.5);
  assert.ok(contrast('#ffffff', '#166534') >= 4.5);
  assert.ok(contrast('#ffffff', '#b91c1c') >= 4.5);
  assert.ok(contrast('#9a3412', '#ffffff') >= 3); // кольцо фокуса попапа
  assert.ok(contrast('#9a3412', '#eef1f5') >= 3); // иконка запасного танка
});
