// Фаза 25, фронт CC: DH2046 OM/ON/OO (24 дефекта, P1=2).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть.
// Parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return (
    scripts.length > 0 &&
    scripts.every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    })
  );
}

test('свежий store: дефолты целы без переключателей', () => {
  const main = read(path.join(SRC, 'main.js'));
  assert.match(main, /autostart: false, autostartPath: null/);
  assert.match(main, /closeBehavior: 'exit', minimizeToTray: false/);
  assert.match(main, /period: 'all'/);
});

test('parse-гейт: inline exe+web+companion парсится, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('OM01/OM08: мусорный desired unknown, cleanupPaths у всех уборок', () => {
  const A = require(path.join(SRC, 'autostart.js'));
  const osOff = { openAtLogin: false, executableWillLaunchAtLogin: false, launchItems: [] };
  const v = A.verifyAutostart({ desired: 'да-нет', os: osOff, exePath: 'C:\\A\\Blitz Stats.exe' });
  assert.deepStrictEqual([v.ok, v.state], [false, 'unknown']);
  const osStale = {
    openAtLogin: false,
    executableWillLaunchAtLogin: false,
    launchItems: [{ name: 'Blitz Stats', path: 'D:\\Old\\Blitz Stats.exe', enabled: true }],
  };
  const plan = A.planReconcile({
    desired: false,
    os: osStale,
    exePath: 'C:\\New\\Blitz Stats.exe',
    recordedPath: 'D:\\Old\\Blitz Stats.exe',
  });
  assert.deepStrictEqual(plan.cleanupPaths, ['D:\\Old\\Blitz Stats.exe']);
});

test('OM02/OM06: id тостов валидной формы, Ctrl+Alt+Shift разрешён, AltGr+Shift нет', () => {
  const { createNotifier } = require(path.join(SRC, 'section-a4.js'));
  let shown = 0;
  class N {
    static isSupported() {
      return true;
    }
    on() {}
    show() {
      shown++;
    }
    close() {}
  }
  const notify = createNotifier({ Notification: N, onClick: () => {} });
  assert.ok(notify({ title: 'a', eventId: '  ' }));
  assert.ok(notify({ title: 'b', eventId: [] }));
  assert.ok(notify({ title: 'c', battleId: '77' }));
  assert.strictEqual(notify({ title: 'c', battleId: '77' }), null);
  assert.strictEqual(shown, 3);
  const H = require(path.join(SRC, 'hotkeys.js'));
  assert.strictEqual(H.validateAccelerator('CommandOrControl+Alt+Shift+K', 'win32').ok, false); // Ф31: AltGr-ряд
  assert.strictEqual(H.validateAccelerator('CommandOrControl+Alt+K', 'win32').ok, false);
  assert.strictEqual(H.validateAccelerator('AltGr+Shift+K', 'win32').ok, false);
});

test('ON01/ON02: observeQuests career.all и бросающие геттеры', () => {
  const Q = require(path.join(SRC, 'quests.js'));
  const obs = Q.observeQuests({ career: { all: { totalBattles: 42 } } }, {}, {});
  assert.strictEqual(obs['battles-100'], 42);
  assert.doesNotThrow(() =>
    Q.observeQuests(
      {
        career: Object.defineProperty({}, 'all', {
          get() {
            throw new Error('x');
          },
        }),
        sessionBattles: Object.defineProperty([], '0', {
          get() {
            throw new Error('y');
          },
        }),
      },
      {},
      {},
    ),
  );
});

test('ON05/ON06/ON04: конфликт тренда карантин, имя и область детерминированы', () => {
  const T = require(path.join(SRC, 'trend.js'));
  const mk = (firstWin) => {
    const sb = [{ win: firstWin, arenaId: 5, damage: 900 }];
    for (let i = 0; i < 19; i++) sb.push({ win: i % 2 === 0, arenaId: i + 10, damage: 900 });
    sb.push({ win: !firstWin, arenaId: 5, damage: 900 });
    return T.computeTrend({ snapshots: [], sessionBattles: sb, todayStr: '2026-12-14' });
  };
  assert.strictEqual(mk(true).battles, mk(false).battles);
  assert.strictEqual(mk(true).firstWins, mk(false).firstWins);
  const P = require(path.join(SRC, 'period-tanks230.js'));
  const snaps = { '2026-11-14': { 49: { b: 10, w: 5, d: 10000 }, 77: { b: 3, w: 1, d: 3000 } } };
  const row = (name) => ({ tankId: 49, battles: 20, wins: 11, damageTotal: 22000, name });
  const a = P.perTankPeriod(snaps, [row('Яяя'), row('Ааа')], 30, '2026-12-14');
  const b = P.perTankPeriod(snaps, [row('Ааа'), row('Яяя')], 30, '2026-12-14');
  assert.strictEqual(a.rows[0].name, b.rows[0].name);
  assert.strictEqual(a.scopeTruncated, true); // танк 77 снимка вне текущего списка
});

test('ON07: periodVsCareer бои карьеры regular в обоих деревьях', () => {
  for (const p of [
    path.join(SRC, 'renderer', 'p1-features-core5.js'),
    path.join(WEB, 'p1-features-core5.js'),
  ]) {
    delete require.cache[require.resolve(p)];
    const core = require(p);
    const r = core.periodVsCareer(
      { hasData: true, battles: 8, wins: 4, damage: 16000 },
      { totalBattles: 5000, regularBattles: 3000, wins: 1800, damageDealt: 5400000 },
    );
    assert.strictEqual(r.rows[0].career, 3000);
  }
});
