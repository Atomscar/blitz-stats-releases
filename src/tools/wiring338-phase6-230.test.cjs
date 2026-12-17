// Фаза 6 фронт C (338): локальный proof классового остатка 39
// другими пробами, чем фазы 3–5 (ядро WG, объединённая сессия,
// автодетект танка, поиск/сравнение/watchlist/взвод, карточка,
// онлайн-ИИ и шлюз), без Windows/ПК, buyer-audit и живых
// WG/ИИ/сервера/сайта. Известные значения на синтетических
// фикстурах, невозможное — null/false/честный отказ, а не
// выдуманная цифра. Секреты и лицензии не трогаются. Параметры
// целиком этим гейтом в 100% не переводятся: остаток —
// упакованный exe, ПК владельца и живые данные.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('338 ядро WG: официальные поля, батчи, бюджет и честный отказ при auth', () => {
  const wg = require('../wg-accuracy.js');
  const fields = wg.accountInfoFields({});
  for (const field of [
    'statistics.all.battles',
    'statistics.all.hits',
    'statistics.all.shots',
    'statistics.rating.battles',
    'statistics.clan.battles',
    'last_battle_time',
  ]) {
    assert.ok(fields.includes(field), field);
  }
  assert.equal(fields.includes('private'), false, 'private без токена не запрашивается');
  assert.equal(wg.accountInfoFields({ hasToken: true }).includes('private'), true);
  assert.deepEqual(wg.chunkIds([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  const budget = wg.requestBudget({ intervalMs: 5000, requestsPerCycle: 2 });
  assert.deepEqual([budget.perSec, budget.withinLimit], [0.4, true]);
  assert.equal(wg.wgErrorKind({ error: { code: 407, message: 'INVALID_APPLICATION_ID' } }), 'auth');
  assert.deepEqual(wg.retryPlan('auth', 1), { retry: false, delayMs: null });
  assert.deepEqual(wg.retryPlan('network', 1), { retry: true, delayMs: 1000 });
  assert.equal(wg.retryPlan('network', 99).retry, false, 'ретраи не бесконечны');
});

test('338 ядро: всего боёв по частям, невозможные победы не факт', () => {
  const floor = require('../career-floor-core.js');
  const counters = floor.careerCounters({
    regularBattles: 100,
    ratedBattles: 20,
    tournamentBattles: 5,
    wins: 60,
    ratedWins: 11,
  });
  assert.deepEqual(
    [counters.regularBattles, counters.ratedBattles, counters.tournamentBattles],
    [100, 20, 5],
    'обычные/рейтинговые/турнирные не склеиваются в одну цифру',
  );
  assert.equal(floor.careerCounters({ regularBattles: 100, wins: 101 }).wins, null);
  assert.equal(
    floor.careerCounters({ regularBattles: 20000000 }),
    null,
    'бои выше lifetime-капа — фрагмент без фактов, не цифра',
  );
  assert.equal(floor.careerCounters(null), null);
});

test('338 ядро/сессия: средний урон/фраги/ассист/блок и объединённая сессия без дублей', () => {
  const session = require('../session230.js');
  const summary = session.replaySessionSummary([
    { win: true, damage: 2000, frags: 2, assisted: 500, blocked: 300, arenaId: 42 },
    { win: false, damage: 1000, frags: 1, assisted: 100, blocked: 100, arenaId: 43 },
    { win: true, damage: 2000, arenaId: 42 },
    { roomTypeId: 2, win: true, damage: 9999, arenaId: 44 },
  ]);
  assert.deepEqual([summary.battles, summary.duplicates, summary.excludedTraining], [2, 1, 1]);
  assert.equal(summary.winrate, 50);
  assert.deepEqual(
    [
      summary.fields.damage.avg,
      summary.fields.frags.avg,
      summary.fields.assisted.avg,
      summary.fields.blocked.avg,
    ],
    [1500, 1.5, 300, 200],
  );
  assert.equal(summary.fields.xp.avg, null, 'нет данных — null, не ноль');
  const cross = session.apiVsReplay(
    { battles: 2, wins: 1, damage: 3000 },
    { battles: 2, wins: 1, damage: 3000 },
  );
  assert.deepEqual([cross.ok, cross.contradictions], [true, []]);
});

test('338 ядро: точность/выживаемость/опыт и сравнение двух игроков', () => {
  const p6 = require('../renderer/section-p6-core.js');
  const me = {
    regularBattles: 1000,
    wins: 600,
    damageDealt: 1800000,
    survived: 400,
    shots: 10000,
    hits: 8000,
    xp: 700000,
    wn8: 2000,
  };
  const opp = {
    regularBattles: 500,
    wins: 250,
    damageDealt: 750000,
    survived: 150,
    shots: 5000,
    hits: 3500,
    xp: 300000,
  };
  const model = p6.compareModel(me, opp, 'Me', 'Opp');
  assert.deepEqual(
    [model.me.winrate, model.me.avgDamage, model.me.accuracy, model.me.survival, model.me.avgXp],
    [60, 1800, 80, 40, 700],
  );
  const winrate = model.rows.find((row) => row.key === 'winrate');
  assert.deepEqual([winrate.delta, winrate.winner], [10, 'me']);
  const wn8 = model.rows.find((row) => row.key === 'wn8');
  assert.deepEqual([wn8.opp, wn8.delta, wn8.winner], [null, null, null]);
  const bad = p6.compareModel({ regularBattles: 10, wins: 11 }, {}, 'X', 'Y');
  assert.deepEqual([bad.me.wins, bad.me.winrate], [null, null]);
});

test('338 ядро: поиск по нику, watchlist и взвод — честные отказы', () => {
  const aggregates = require('../product-aggregates230.js');
  // IJ09-230: разделители ника сохраняются, края срезаются.
  assert.equal(aggregates.playerSlug('  KoJlu6pu_B_qpoKyce_ '), 'kojlu6pu_b_qpokyce');
  assert.notEqual(aggregates.playerSlug('a_b'), aggregates.playerSlug('ab'));
  assert.equal(aggregates.translitNormalize('Привет'), 'privet');
  assert.equal(aggregates.playerSlug(''), null);
  const core4 = require('../renderer/p1-features-core4.js');
  assert.equal(core4.watchlistValidate([{ account_id: 1, nickname: 'A', region: 'eu' }]).ok, true);
  assert.equal(
    core4.watchlistValidate([
      { account_id: 1, nickname: 'A', region: 'eu' },
      { account_id: 1, nickname: 'B', region: 'eu' },
    ]).ok,
    false,
    'дубль account_id отклоняется',
  );
  const eleven = Array.from({ length: 11 }, (_, i) => ({
    account_id: i + 1,
    nickname: `N${i}`,
    region: 'eu',
  }));
  assert.equal(core4.watchlistValidate(eleven).ok, false, 'watchlist максимум 10');
  const sorted = core4.watchlistSort([
    { account_id: 2, nickname: 'B', region: 'eu', winrate: 50, apiKey: 'synthetic' },
    { account_id: 1, nickname: 'A', region: 'eu', winrate: 60 },
  ]);
  assert.deepEqual(
    sorted.map((entry) => entry.nickname),
    ['A', 'B'],
  );
  assert.equal('apiKey' in sorted[1], false, 'чужие поля в watchlist не едут');
  const code = 'aB3xK9mQ7zR2wT5y'; // П29PQ29-PQ03: код не низкой энтропии
  assert.equal(
    aggregates.parsePairingPayload(`https://blitz-stats.pages.dev/companion?pair=${code}`).ok,
    true,
  );
  assert.equal(
    aggregates.parsePairingPayload(`https://evil.example/companion?pair=${code}`).ok,
    false,
  );
  assert.equal(
    aggregates.parsePairingPayload(`https://blitz-stats.pages.dev/pair?pair=${code}`).ok,
    false,
    'чужой путь pairing отклоняется',
  );
  assert.equal(
    aggregates.parsePairingPayload(`http://blitz-stats.pages.dev/companion?pair=${code}`).ok,
    false,
  );
  assert.equal(
    aggregates.parsePairingPayload(`https://user:pass@blitz-stats.pages.dev/companion?pair=${code}`)
      .ok,
    false,
    'креды в ссылке взвода отклоняются',
  );
});

test('338 сессия: автодетект танка и таблица по танкам', () => {
  const wg = require('../wg-accuracy.js');
  const prev = {
    1: { battles: 10, lastBattleTime: 100 },
    2: { battles: 5, lastBattleTime: 90 },
  };
  const detected = wg.identifyBattleTankByTime(prev, {
    1: { battles: 11, lastBattleTime: 200 },
    2: { battles: 5, lastBattleTime: 90 },
  });
  assert.deepEqual(
    [detected.tankId, detected.reason, detected.timeConfirmed],
    [1, 'single-battle', true],
  );
  assert.equal(
    wg.identifyBattleTankByTime(prev, {
      1: { battles: 11, lastBattleTime: 200 },
      2: { battles: 6, lastBattleTime: 210 },
    }).reason,
    'ambiguous',
  );
  assert.equal(wg.identifyBattleTankByTime(prev, prev).reason, 'no-change');
  assert.equal(wg.identifyBattleTankByTime(null, {}).tankId, null);
  const session = require('../session230.js');
  const byTank = session.replaySessionSummary([
    { win: true, damage: 2000, tankId: 1 },
    { win: false, damage: 1000, tankId: 1 },
    { win: true, damage: 3000, tankId: 2 },
  ]).byTank;
  assert.deepEqual(byTank, [
    { tankId: 1, battles: 2, wins: 1, known: 2, winrate: 50 },
    { tankId: 2, battles: 1, wins: 1, known: 1, winrate: 100 },
  ]);
});

test('338 сессия: карточка PNG/SVG — данные, размер и экранирование', () => {
  const card = require('../popup-card-core.js');
  assert.deepEqual([card.CARD_W, card.CARD_H], [1200, 630]);
  const data = card.sessionCardData({
    session: { battles: 10, wins: 6, avgDamage: 2000 },
    nickname: 'Me',
  });
  assert.deepEqual([data.empty, data.battles, data.winrate, data.avgDamage], [false, 10, 60, 2000]);
  assert.equal(card.sessionCardData({}).empty, true);
  const best = card.bestSessionTank([
    { name: 'A', battles: 5, wins: 4, avgDamage: 2500 },
    { name: 'B', battles: 5, wins: 2, avgDamage: 1000 },
  ]);
  assert.deepEqual([best.name, best.winrate], ['A', 80]);
  const svg = card.renderSessionCardSvg({
    session: { battles: 10, wins: 6, avgDamage: 2000 },
    nickname: '<script>',
  });
  assert.ok(svg.startsWith('<svg'));
  assert.equal(svg.includes('<script>'), false, 'ник в карточке экранируется');
});

test('338 ИИ: онлайн-цепочка и шлюз, локальный разбор последний', () => {
  const ai = require('../ai-max-core230.js');
  assert.deepEqual(
    [...ai.CHAIN_ORDER],
    ['ollama', 'gemini', 'deepseek', 'openrouter', 'pollinations', 'gateway', 'local'] /* ZLR12 */, // П25CR-QE03 фактический порядок ai-max-core230
  );
  assert.equal(ai.META.gateway.source, 'online');
  assert.ok(ai.META.gateway.label.includes('без ключа'));
  assert.equal(ai.META.local.source, 'local');
  assert.equal(
    ai.failureSummary([
      { id: 'gemini', status: 'fail', reason: 'quota' },
      { id: 'local', status: 'ok' },
    ]),
    'Gemini: quota',
  );
  assert.equal(ai.stripMarkdown('**жир** и `код`'), 'жир и код');
});

test('338 проводка: модули фазы 6 в упаковке, IPC watchlist согласован', () => {
  for (const file of [
    'wg-accuracy.js',
    'career-floor-core.js',
    'session230.js',
    'popup-card-core.js',
    'ai-max-core230.js',
  ]) {
    assert.ok(pkg.build.files.includes(file), file);
  }
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'renderer-ядра упаковываются');
  const registry = fs.readFileSync(path.join(__dirname, 'ipc-registry.json'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  const specs = fs.readFileSync(path.join(root, 'ipc-specs.js'), 'utf8');
  for (const channel of ['fetch-watchlist-stats', 'save-watchlist']) {
    assert.ok(registry.includes(`"${channel}"`), `реестр: ${channel}`);
    assert.ok(preload.includes(channel), `preload: ${channel}`);
    assert.ok(specs.includes(`'${channel}'`), `спецификация: ${channel}`);
  }
});
