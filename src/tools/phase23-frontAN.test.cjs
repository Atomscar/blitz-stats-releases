// Фронт AN фазы 23 (2.3.0): unit ремонта CY/CZ/DA + seeded negative.
// Покрывает классы целиком, а не только proof-примеры; паритет копий
// pt228/tank-filter229 exe/web проверяется побайтно (CY08/CY09).
'use strict';
// neighbour-guard230 (фаза32 H): script-тест читает соседнее
// дерево blitz-stats-web; без соседа (зеркало/CI) — поименный skip,
// локально с соседом проверки полные.
if (require('./neighbour-test230.cjs').treeMissing('blitz-stats-web')) {
  require('./neighbour-test230.cjs')(
    'соседнее дерево blitz-stats-web: проверки файла только локально',
    { skip: 'второе дерево не найдено рядом (blitz-stats-web) — сверка только локально' },
    () => {},
  );
} else {
  const fs = require('node:fs');
  const path = require('node:path');
  const assert = require('node:assert/strict');
  const root = path.resolve(__dirname, '..');
  const web = path.resolve(__dirname, '..', '..', '..', 'blitz-stats-web');
  let pass = 0;
  function ok(name, fn) {
    fn();
    pass++;
    console.log(`PASS ${name}`);
  }

  const Pt228 = require(path.join(root, 'renderer/pt228.js'));
  const TankFilter229 = require(path.join(root, 'renderer/tank-filter229-core.js'));
  const SessionCore = require(path.join(root, 'session-core230.js'));
  const S230 = require(path.join(root, 'session230.js'));
  const A12 = require(path.join(root, 'section-a12-core.js'));
  const Popup = require(path.join(root, 'popup-card.js'));
  const Sync = require(path.join(root, 'widget-session-sync230.js'));
  const MainCore = require(path.join(root, 'main-core230.js'));

  // CY05: xp=0/нет при известных деталях не зануляет известные счётчики.
  ok('CY05 xp=0 при известном уроне сохраняет детали', () => {
    const t = Pt228.honestTotals({
      battles: 2,
      wins: 1,
      damage: 100,
      xp: 0,
      survived: 1,
      shots: 5,
      hits: 4,
    });
    assert.equal(t.detailMissing, false);
    assert.equal(t.damage, 100);
    assert.equal(t.survived, 1);
    assert.equal(t.hits, 4);
    assert.equal(Pt228.columnValue(Pt228.BY_KEY.avgXp, t), 0); // честный 0
  });
  ok('CY05 все детали отсутствуют -> detailMissing, детали null', () => {
    const t = Pt228.honestTotals({ battles: 3, wins: 1 });
    assert.equal(t.detailMissing, true);
    assert.equal(t.damage, null);
    assert.equal(t.xp, null);
  });
  ok('CY04/CY06 честный 0 и невозможные тоталы -> null', () => {
    const z = Pt228.honestTotals({ battles: 2, wins: 0, damage: 0, xp: 100 }); // деталь есть (xp>0), урон честно 0
    assert.equal(Pt228.columnValue(Pt228.BY_KEY.avgDamage, z), 0);
    const bad = Pt228.honestTotals({ battles: 2, wins: 3, shots: 1, hits: 5, damage: 10, xp: 10 });
    assert.equal(Pt228.columnValue(Pt228.BY_KEY.winrate, bad), null);
    assert.equal(Pt228.columnValue(Pt228.BY_KEY.accuracy, bad), null);
  });
  ok('CY08 фильтр мультивыбором + роль/знак (core)', () => {
    const rows = [
      { tankId: 1, name: 'A', tier: 10, nation: 'ussr', type: 'heavyTank', mastery: 4 },
      { tankId: 2, name: 'B', tier: 8, nation: 'germany', type: 'AT-SPG', mastery: 0 },
    ];
    const spec = () => null;
    const f = { tiers: [10], nations: [], types: [], roles: [], mastery: [4] };
    assert.deepEqual(
      TankFilter229.applyFilter(rows, f, spec, (r) => r.mastery).map((r) => r.tankId),
      [1],
    );
    const f2 = TankFilter229.toggleFilter(TankFilter229.emptyFilter(), 'tiers', 8);
    assert.deepEqual(
      TankFilter229.applyFilter(rows, f2, spec, (r) => r.mastery).map((r) => r.tankId),
      [2],
    );
  });
  ok('CY09 normalizeColumns: мусор/пусто -> дефолт, порядок канона', () => {
    assert.ok(Pt228.normalizeColumns([]).length > 0);
    assert.deepEqual(Pt228.normalizeColumns(['xp', 'xp', 'nope']), ['xp']);
  });
  ok('CY08/CY09 web-копии модулей побайтно равны exe', () => {
    for (const [a, b] of [
      ['renderer/pt228.js', 'pt228.js'],
      ['renderer/tank-filter229-core.js', 'tank-filter229-core.js'],
      ['renderer/tank-filter229.js', 'tank-filter229.js'],
    ])
      assert.equal(
        fs.readFileSync(path.join(web, b), 'utf8'),
        fs.readFileSync(path.join(root, a), 'utf8'),
        b,
      );
  });
  ok('CY10/№1226 collator numeric: естественный порядок имён с цифрами', () => {
    const c = new Intl.Collator('ru', { numeric: true });
    assert.ok(c.compare('Танк 2', 'Танк 10') < 0);
    assert.ok('Танк 2'.localeCompare('Танк 10', 'ru') > 0); // без numeric наоборот
  });

  // CZ06: санация store чужих типов, валидный выбор не сбрасывается.
  ok('CZ06 migrateStore чинит чужие типы', () => {
    const s = {
      settings: {
        aiProvider: 'evil',
        widgetSize: 'huge',
        refreshIntervalMs: 12345,
        apiKey: 123,
        nickname: {},
        aiModel: 42,
        discordClientId: [],
        aiKey: 'x'.repeat(5000),
        geminiKey: 7,
        analyticsKey: null,
        ollama: 'false',
        betaChannel: 1,
        confetti: 'false',
        aiEnabled: 'true',
      },
    };
    MainCore.migrateStore(s);
    assert.equal(s.settings.aiProvider, 'pollinations');
    assert.equal(s.settings.widgetSize, 'medium');
    assert.equal(s.settings.refreshIntervalMs, 1000);
    assert.equal(s.settings.apiKey, '');
    assert.equal(s.settings.nickname, '');
    assert.equal(s.settings.aiKey, '');
    assert.equal(s.settings.geminiKey, '');
    assert.equal(s.settings.ollama, false);
    assert.equal(s.settings.betaChannel, true);
    assert.equal(s.settings.confetti, false);
    assert.equal(s.settings.aiEnabled, true);
  });
  ok('CZ06 валидный выбор и дефолт confetti не сбрасываются', () => {
    const s = { settings: { aiProvider: 'deepseek', widgetSize: 'wide', refreshIntervalMs: 5000 } };
    MainCore.migrateStore(s);
    assert.equal(s.settings.aiProvider, 'deepseek');
    assert.equal(s.settings.widgetSize, 'wide');
    assert.equal(s.settings.refreshIntervalMs, 5000);
    assert.equal(s.settings.confetti, true);
  });

  // DA05: строковые счётчики суммируются числом, bool/мусор — нет.
  ok('DA05 строковые счётчики: сумма/экономика/длительность', () => {
    assert.equal(SessionCore.num('1000'), 1000);
    assert.equal(SessionCore.num(true), null);
    assert.equal(SessionCore.num('0x10'), null);
    assert.equal(SessionCore.num('мусор'), null);
    const r = S230.replaySessionSummary([
      {
        result: 'win',
        damage: '1000',
        frags: '2',
        xp: '500',
        durationSecs: '300',
        tankId: '123',
        credits: '1000',
        creditsSpent: '10',
        consumablesCost: '0',
        repairCost: '0',
        ammoCost: '0',
      },
    ]);
    assert.equal(r.fields.damage.total, 1000);
    assert.equal(r.avgDurationSecs, 300);
    assert.equal(r.economy.netCredits, 990);
  });
  ok('DA12 тренировка roomTypeId строкой исключена', () => {
    const r = S230.replaySessionSummary([{ result: 'win', damage: 100, roomTypeId: '2' }]);
    assert.equal(r.battles, 0);
    assert.equal(r.excludedTraining, 1);
  });
  ok('DA06 victory и конфликт исхода', () => {
    assert.equal(A12.battleWin({ result: 'victory' }), true);
    assert.equal(A12.battleWin({ result: 'defeat' }), false);
    assert.equal(A12.battleWin({ result: 'win', win: false }), null);
    assert.equal(A12.battleWin({ result: 'draw' }), null);
  });
  ok('DA07 исчезнувший посторонний танк не блокирует кандидата', () => {
    const r = Popup.identifyBattleTank(
      { 1: { battles: 10, mastery: 4 }, 2: { battles: 5, mastery: 0 } },
      { 1: { battles: 11, mastery: 4 } },
    );
    assert.equal(r.tankId, 1);
  });
  ok('DA08 точный дубль без tankId не двоит, разные суммируются', () => {
    const dup = Sync.rowsTotals([
      { battles: 2, wins: 1, damage: 100 },
      { battles: 2, wins: 1, damage: 100 },
    ]);
    assert.ok(dup.contradiction === true || dup.battles === 2, JSON.stringify(dup));
    const diff = Sync.rowsTotals([
      { battles: 2, wins: 1, damage: 100 },
      { battles: 1, wins: 0, damage: 50 },
    ]);
    assert.equal(diff.battles, 3);
  });
  ok('DA09 нет -0 в дельтах', () => {
    const pills = Popup.vsAveragePills(
      { damage: 1000, frags: 1, xp: 500 },
      { damage: 1000.4, frags: 1.004, xp: 500.4 },
    );
    for (const v of [pills.damage, pills.frags, pills.xp])
      assert.ok(!Object.is(v, -0), JSON.stringify(pills));
    // DH0224D17: предыдущая сессия — своя и свежая (EZ07), фикстура с владельцем/временем.
    const prev = A12.sessionVsPrevious(
      [
        {
          accountId: 1,
          archivedAt: Date.now() - 86400000,
          battles: 10,
          winrate: 50.004,
          avgDamage: 1000.004,
        },
      ],
      { accountId: 1, winrate: 50, avgDamage: 1000 },
    );
    assert.ok(!Object.is(prev.winrateDelta, -0) && !Object.is(prev.avgDamageDelta, -0));
  });
  ok('DA10 autoResetDue: epoch-секунды и ms-строка', () => {
    const now = Date.parse('2026-12-14T10:00:00');
    assert.equal(
      A12.autoResetDue(
        { sessionAutoResetHour: 5 },
        { startedAt: Math.floor(Date.parse('2026-12-14T09:00:00') / 1000) },
        now,
      ),
      false,
    );
    assert.equal(
      A12.autoResetDue(
        { sessionAutoResetHour: 5 },
        { startedAt: String(Date.parse('2026-12-13T09:00:00')) },
        now,
      ),
      true,
    );
    assert.equal(A12.autoResetDue({ sessionAutoResetHour: 5 }, { startedAt: 'мусор' }, now), false);
  });
  ok('DA11 старт позже формирования -> null', () => {
    const card = Popup.sessionCardData({
      generatedAt: '2026-12-12T10:00:00Z',
      session: { battles: 1, wins: 1, avgDamage: 100, startedAt: '2026-12-13T09:00:00Z' },
    });
    assert.equal(card.startedAt, null);
  });

  // Seeded negative: старые сломанные варианты обязаны не проходить.
  ok('seeded negative: старые предикаты ловятся', () => {
    const oldDetailMissing = (b, xp) => b > 0 && !(xp > 0);
    assert.equal(oldDetailMissing(2, 0), true); // старый занулял при xp=0
    const oldNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    assert.equal(oldNum('1000'), null); // старый терял строковый счётчик
    const oldConfetti = (v) => v !== false;
    assert.equal(oldConfetti('false'), true); // старый включал от строки
    assert.throws(() => assert.equal(oldDetailMissing(2, 0), false));
  });

  console.log(`ИТОГО PASS=${pass} FAIL=0`);
}
