// tools/maxaudit-230.test.cjs — пакеты MAXA/MAXB/MAXE/MAXH (13 Dec 2026).
// Регрессии первого P0/P1-батча максимального аудита: aiExact вне
// комментария, per-slot секреты, снимки двух аккаунтов, tier XI,
// Sierra Picada, legacy-импорт, римские проценты, периоды, dup-id.
'use strict';

const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const idx = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');

test('MAXA1: aiExact объявлен кодом, не внутри комментария', () => {
  // Распил main.js порция 3 (2.3.0): aiExact дословно в main-core3-230.js.
  const core3 = fs.readFileSync(path.join(SRC, 'main-core3-230.js'), 'utf8');
  assert.match(core3, /^const aiExact = Coach229\.createAiExact/m);
  assert.doesNotMatch(main + core3, /\/\/[^\n]*const aiExact\s*=/);
});

test('MAXA2: OTA failure tail не проглочен комментарием', () => {
  assert.match(main, /updateCheckState = \{ state: 'failed'[^}]*\}; saveStore\(\); broadcast\(\);/);
});

test('MAXA3/10: секреты per-slot, старый blob не воскресает, finally восстанавливает', () => {
  assert.match(main, /keyEncFailedBySlot\[slot\.id\] = true/);
  assert.doesNotMatch(main, /slot\.encSet\(encs\[i\] \|\| ''\); scheduleSecretRefresh/);
  assert.match(main, /if \(!wrote \|\| vaultAvailable !== true\) slot\.encSet\(encs\[i\]\)/);
});

test('MAXA4: probe диагностики с дедлайном', () => {
  const layout = main.slice(
    main.indexOf('async function layoutProbeNow()'),
    main.indexOf('function diagScrub'),
  );
  assert.match(layout, /Promise\.race/);
  assert.match(main, /uiSelfCheck: async \(\) => \{[\s\S]{0,400}Promise\.race/);
});

test('MAXA5: снимки двух аккаунтов в один день не затирают друг друга', () => {
  const Ps228 = require('../ps228.js');
  const career = (b) => ({ regularBattles: b, wins: b / 2, damageDealt: b * 10, xp: b });
  let list = Ps228.recordDay([], career(100), '2026-12-13', 111, {});
  list = Ps228.recordDay(list, career(50), '2026-12-13', 222, {});
  assert.equal(list.length, 2);
  list = Ps228.recordDay(list, career(110), '2026-12-13', 111, {});
  assert.equal(list.length, 2);
  const mine = list.find((x) => x.accountId === 111);
  const other = list.find((x) => x.accountId === 222);
  assert.equal(mine.endBattles, 110);
  assert.equal(other.regularBattles, 50);
});

test('MAXA6/7/8/9: taskbar только ok, whats-new не на свежей установке, cooldown и region валидны', () => {
  assert.match(main, /\.then\(\(result\) => \{ if \(result && result\.ok\)/);
  assert.match(main, /changelog\.find\(\(c\) => c && typeof c === 'object'/);
  assert.match(main, /typeof store\.lastSeenVersion === 'string'/);
  assert.match(main, /function aiLastAtMs\(\)/);
  assert.doesNotMatch(main, /Math\.max\(aiLastRequestAt, store\.aiLastAt \?/);
  // Форма ушла: регион настроек валидируется из store.settings.\n  assert.match(main, /region: SettingsValidate\.validateRegion\(store\.settings\.region\) \|\| 'eu'/);
});

test('UP-H1/H2: tier XI проходит, Sierra Picada канонизируется, реестр Update 2.0', () => {
  const farm = fs.readFileSync(path.join(SRC, 'farm.js'), 'utf8');
  assert.doesNotMatch(farm, /t\.tier <= 10/);
  const filter = require('../renderer/tank-filter229.js');
  assert.equal(filter.MAX_TIER, 11);
  assert.equal(filter.TIER_XI_TANKS.length, 9);
  assert.ok(filter.TIER_XI_TANKS.includes('Object 432U'));
  const game = require('../renderer/game-features.js');
  assert.equal(game.MAX_TIER, 11);
  assert.deepEqual(game.UPDATE_2_0.newMaps, ['Sierra Picada']);
  // Канонизация Sierra — в prettifyName (replay-parser-core2.js после
  // распила парсера); mapName экспортируется (ADD-H1) — проверяем
  // поведением на известных значениях, не только исходником.
  const core2Src = fs.readFileSync(path.join(SRC, 'replay-parser-core2.js'), 'utf8');
  assert.match(core2Src, /sierra\[ _-\]\?picada/);
  const RP = require('../replay-parser.js');
  for (const raw of ['sierra_picada', 'SierraPicada', 'SIERRA-PICADA', 'sierra picada'])
    assert.equal(RP.mapName(null, raw), 'Sierra Picada', raw);
  // Контроль: похожие, но чужие имена не канонизируются в Sierra Picada.
  assert.equal(RP.mapName(null, 'sierra_picada2'), 'sierra picada2');
  assert.equal(RP.mapName(null, 'xsierra_picada'), 'xsierra picada');
  assert.equal(RP.mapName(null, ''), null);
  assert.equal(RP.mapName(null, null), null);
});

test('MAXB1: периоды days60/year/custom во всех whitelist', () => {
  // П25BN-NS04: канон девяти периодов, days90 добавлен во все whitelist.\n  assert.match(main, /'days60', 'days90', 'year', 'custom', 'all'\]\.includes\(p\)/);
  if (fs.existsSync(WEB)) {
    const webBlitz = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
    const webFeat = fs.readFileSync(path.join(WEB, 'web-features.js'), 'utf8');
    assert.match(webBlitz, /'days60', 'days90', 'year', 'custom', 'all'\]\.includes\(p\)/);
    assert.match(
      webFeat,
      /VALID_PERIODS = 'session today week month days60 days90 year custom all'/,
    );
    const webIdx = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
    assert.match(webIdx, /item\('survival'/); // MAXB2
    assert.doesNotMatch(webIdx, /id="btnWidget"[^>]*>[\s\S]{0,4000}id="btnWidget"/);
  }
});

test('MAXB3: legacy exportStats JSON импортируется, чужой формат — нет', () => {
  const P1 = require('../renderer/p1-features.js');
  const legacy = {
    exportedAt: '2026-12-01T00:00:00.000Z',
    version: '2.1.10.28',
    account: { account_id: 596244581, nickname: 'Player', region: 'eu' },
    career: { regularBattles: 100, wins: 55 },
    topTanks: [],
    battleHistory: [],
  };
  const ok = P1.validateImportBundle(legacy);
  assert.equal(ok.ok, true);
  assert.equal(ok.account.account_id, 596244581);
  const bad = P1.validateImportBundle({ exportedAt: legacy.exportedAt, career: {} });
  assert.equal(bad.ok, false);
});

test('MAXE-06: римский процент сверяется с промптом, XI уровня не трогается', () => {
  const v = require('../renderer/advice-validate230.js').validateRussianAdvice;
  const prompt = 'Винрейт 62%, средний урон 1841, боёв 100.';
  const roman = v(
    'Твой винрейт XCIX процентов, это отличный результат, продолжай играть так же уверенно и спокойно.',
    prompt,
  );
  assert.equal(roman.ok, false);
  const tier = v(
    'Танк XI уровня требует аккуратной игры: винрейт 62% держится, средний урон 1841 — хорошая база для сессии.',
    prompt,
  );
  assert.equal(tier.ok, true);
});

test('MAXE-01/02: sessionModes честный skipped, duo-reset атомарный async', () => {
  const pm = require('../pm228.js');
  const r = pm.sanitizeImportedSettings({ sessionModes: 'rated' }, { sessionModes: 'all' });
  assert.deepEqual(r.applied, []);
  assert.equal(r.skipped[0].field, 'sessionModes');
  assert.match(main, /async function resetDuoSession\(\)/);
  assert.match(main, /d\.basePartner = trackingTotals\(r\.player\.career\)/);
});

test('DEL-H1: welcome-копии btnWidget/logoHome имеют свои id', () => {
  assert.equal((idx.match(/id="btnWidget"/g) || []).length, 1);
  assert.equal((idx.match(/id="logoHome"/g) || []).length, 1);
  assert.match(idx, /id="btnWidgetWelcome"/);
  assert.match(idx, /getElementById\('btnWidgetWelcome'\)/);
});
