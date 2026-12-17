// Фаза 5 фронт C (338): локальный proof классового остатка 39 и
// проводки 10 другими пробами, чем фазы 3–4, без Windows/ПК,
// buyer-audit и живых WG/ИИ/сервера/сайта. Известные значения на
// синтетических фикстурах, невозможное — null/false/честный отказ,
// а не выдуманная цифра. Секреты и лицензии не трогаются (скраб —
// только синтетическая строка). Параметры целиком этим гейтом в
// 100% не переводятся: остаток — упакованный exe, ПК и живые данные.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const repoRoot = path.join(root, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('338 ядро/сессия: периоды 7/30/90 по факту периода, архив и карты', () => {
  const period = require('../period-tanks230.js');
  const snaps = {
    '2026-12-06': { 1: { b: 100, w: 50, d: 100000 } },
    '2026-11-13': { 1: { b: 80, w: 40, d: 80000 } },
  };
  const current = [{ tankId: 1, name: 'A', battles: 130, wins: 68, damageTotal: 160000 }];
  const [p7, p30, p90] = period.perTankPeriods(snaps, current, [7, 30, 90], '2026-12-13');
  assert.deepEqual([p7.rows[0].battles, p7.rows[0].winrate, p7.rows[0].avgDamage], [30, 60, 2000]);
  assert.deepEqual(
    [p30.rows[0].battles, p30.rows[0].winrate, p30.rows[0].avgDamage],
    [50, 56, 1600],
  );
  assert.equal(p90.shortHistory, true, '90 дней при истории 30 — честно короткая история');
  const stats = require('../stats230.js');
  const archive = stats.sessionArchiveSummary([
    { battles: 20, wins: 14, at: '2026-12-12' },
    { battles: 10, wins: 4 },
  ]);
  assert.deepEqual(
    [archive.sessions, archive.battles, archive.winrate, archive.best.winrate],
    [2, 30, 60, 70],
  );
  assert.equal(stats.sessionArchiveSummary([]).winrate, null);
  const maps = stats.mapsModesBreakdown([
    { map: 'Химки', mode: 'Случайный', win: true, damage: 2000 },
    { map: 'Химки', mode: 'Случайный', win: false, damage: 1000 },
    { map: 'Химки', mode: 'Случайный', win: true, damage: 1500 }, // CA05-230: винрейт от 3 боёв
    { map: '', mode: null, win: true, damage: 1000 }, // валидная строка без карты — unknown, не карантин RV01
  ]);
  assert.deepEqual(maps.maps.groups, [
    // П25CR-QE03: knownOutcomes/damageKnown — покрытие исходов/урона группы.
    {
      name: 'Химки',
      battles: 3,
      winrate: 66.67,
      knownOutcomes: 3,
      damageKnown: 3,
      avgDamage: 1500,
    },
  ]);
  assert.equal(maps.maps.unknown, 1, 'неизвестная карта не выдумывается');
});

test('338 сессия: цели/квесты/рекорды и графики эволюции — известные значения', () => {
  const quests = require('../quests.js');
  const evaluated = quests.evaluateQuests({ career: { totalBattles: 150, wins: 90 } }, {});
  const first = evaluated.find((q) => q.id === 'battles-100');
  assert.deepEqual([first.progress, first.done], [150, true]);
  assert.equal(evaluated.find((q) => q.id === 'battles-1000').done, false);
  assert.equal(quests.winStreak([{ win: true }, { win: true }, { win: false }, { win: true }]), 2);
  const impossible = quests.evaluateQuests({ career: { totalBattles: 10, wins: 99999 } }, {});
  assert.equal(impossible.find((q) => q.id === 'battles-100').done, false);
  const analytics = require('../analytics229.js');
  const trend = analytics.mannKendallTheilSen([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([trend.slope, trend.direction, trend.n], [1, 'up', 8]);
  const hex = analytics.hexbinCounts(
    [
      { x: 1, y: 1 },
      { x: 1.1, y: 1.1 },
      { x: 5, y: 5 },
    ],
    1,
  );
  assert.equal(
    hex.reduce((sum, cell) => sum + cell.count, 0),
    3,
  );
});

test('338 ИИ: тренер по событиям сессии — перерыв, кластеры боёв', () => {
  const coach = require('../coach230.js');
  const plan = coach.sessionPlan(
    [
      { win: false, damage: 800 },
      { win: false, damage: 700 },
      { win: false, damage: 900 },
    ],
    { battles: 10 },
  );
  assert.deepEqual([plan.lossStreak, plan.action, plan.avgDamage], [3, 'break', 800]);
  assert.equal(plan.goals[0].left, 7);
  const clusters = coach.clusterBattles(
    [
      { damage: 3000, result: 'win', frags: 3 },
      { damage: 500, assisted: 900 },
      { damage: 400, result: 'loss' },
    ],
    1800,
  );
  assert.equal(
    clusters.reduce((sum, cluster) => sum + cluster.battles, 0),
    3,
  );
  assert.equal(clusters.find((cluster) => cluster.type === 'carry').winrate, 100);
  assert.equal(
    clusters.find((cluster) => cluster.type === 'support').winrate,
    null,
    'исход неизвестен — null, не 0%',
  );
});

test('338 game-detect: свой процесс не игра, tasklist парсится честно', () => {
  const game = require('../game-detect.js');
  assert.deepEqual(
    game.parseTasklistCsv(
      '"wotblitz.exe","123","Console","1","100 K"\r\n"explorer.exe","1","Console","1","10 K"',
    ),
    ['wotblitz.exe', 'explorer.exe'],
  );
  assert.deepEqual(game.detectFromList(['explorer.exe', 'Blitz Stats.exe']), {
    running: false,
    processName: null,
  });
  assert.deepEqual(game.detectFromList(['explorer.exe', 'WOTBLITZ.EXE']), {
    running: true,
    processName: 'wotblitz.exe',
  });
  assert.equal(game.looksLikeBlitz('blitzkrieg.exe'), false);
  assert.equal(game.looksLikeBlitz(''), false);
});

test('338 диагностика: каталог самопроверок, сроки и кластеризация ошибок', () => {
  const health = require('../health-checks230.js');
  for (const id of ['wg-api', 'cache', 'update-channel', 'integrity', 'ai-gateway', 'store']) {
    assert.ok(health.CHECK_IDS.includes(id), id);
  }
  assert.equal(health.isNetworkCheck('wg-api'), true);
  assert.equal(health.isNetworkCheck('cache'), false);
  assert.equal(health.networkBackoffMs(99), 3600000, 'backoff ограничен капом');
  assert.ok(health.dueChecks({}, 1000000).includes('wg-api'));
  assert.ok(!health.dueChecks({ 'wg-api': 1000000 }, 1000000).includes('wg-api'));
  assert.equal(
    health.checkState({ state: 'ok', status: 'fail' }),
    'fail',
    'худший статус не маскируется',
  );
  const monitoring = require('../ai-monitoring-core230.js');
  assert.equal(
    monitoring.eventSignature(new Error('boom 123 at 10:00')),
    monitoring.eventSignature(new Error('boom 999 at 23:59')),
    'одна ошибка с разными числами — один кластер',
  );
  assert.notEqual(
    monitoring.eventSignature(new Error('boom 123')),
    monitoring.eventSignature(new Error('crash 123')),
  );
  assert.equal(monitoring.severityOf('integrity'), 'critical');
  assert.ok(
    !monitoring.scrubSecretsText('token=synthetic-test-value-123456').includes('synthetic'),
  );
});

test('338 безопасность: Semgrep/SBOM/attestations/gitleaks закреплены в CI', () => {
  const workflow = (name) =>
    fs.readFileSync(path.join(repoRoot, '.github', 'workflows', name), 'utf8');
  const security = workflow('security.yml');
  assert.ok(/gitleaks\/gitleaks-action@[0-9a-f]{40}/.test(security), 'gitleaks закреплён по SHA');
  assert.ok(security.includes('GITLEAKS_CONFIG: .gitleaks.toml'));
  assert.ok(fs.existsSync(path.join(repoRoot, '.gitleaks.toml')));
  const semgrep = workflow('semgrep.yml');
  assert.ok(semgrep.includes('.semgrep/blitz.yml'));
  assert.ok(semgrep.includes('semgrep-gate.cjs'));
  assert.ok(fs.existsSync(path.join(repoRoot, '.semgrep', 'blitz.yml')));
  const gate = workflow('av-release-gate.yml');
  assert.ok(/anchore\/sbom-action@[0-9a-f]{40}/.test(gate), 'SBOM закреплён по SHA');
  assert.ok(/actions\/attest-sbom@[0-9a-f]{40}/.test(gate), 'attest-sbom закреплён по SHA');
  assert.ok(gate.includes('gh attestation verify'));
  assert.ok(gate.includes('sbom230.cjs verify'));
});

test('338 безопасность: integrity, ASAR fuse readback и безопасные пути', () => {
  const integrity = require('../integrity.js');
  assert.equal(
    integrity.sha256Buffer(Buffer.from('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.equal(integrity.isSafeRelPath('renderer/index.html'), true);
  assert.equal(integrity.isSafeRelPath('../evil.js'), false);
  assert.equal(integrity.isSafeRelPath('a.txt:ads'), false);
  const aggregates = require('../product-aggregates230.js');
  assert.equal(aggregates.fuseReadbackVerdict({ runAsNode: false }, { runAsNode: false }).ok, true);
  const mismatch = aggregates.fuseReadbackVerdict(
    { runAsNode: false, enableCookieEncryption: true },
    { runAsNode: false, enableCookieEncryption: false },
  );
  assert.deepEqual([mismatch.ok, mismatch.mismatches], [false, ['enableCookieEncryption']]);
  assert.ok(pkg.build.asar?.ordering, 'ASAR ordering задан');
  assert.ok(fs.existsSync(path.join(root, pkg.build.asar.ordering)));
});

test('338 сайт/ядро: sitemap canonical, сравнение до 8, светофор клана', () => {
  const aggregates = require('../product-aggregates230.js');
  assert.deepEqual(
    aggregates.sitemapCanonicalFilter(
      [
        'https://blitz-stats.pages.dev/',
        'https://blitz-stats.pages.dev/tanks/',
        'https://blitz-stats.pages.dev/tanks',
        'https://blitz-stats.pages.dev/x.html',
        'https://evil.example/',
      ],
      'https://blitz-stats.pages.dev',
    ),
    ['https://blitz-stats.pages.dev/', 'https://blitz-stats.pages.dev/tanks'],
  );
  const selection = aggregates.compareSelection([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual([selection.ids.length, selection.truncated], [8, true]);
  assert.equal(
    aggregates.clanCandidateLight({ battles: 9000, winrate: 60, avgDamage: 1800 }).light,
    'green',
  );
  assert.equal(
    aggregates.clanCandidateLight({}).light,
    'gray',
    'нет данных — серый, не выдуманный',
  );
});

test('338 проводка: свежий store дефолты и упаковка модулей фазы 5', () => {
  const fresh = main.slice(main.indexOf('let store ='), main.indexOf('let store =') + 6000);
  for (const pattern of [
    /aiEnabled: false/,
    /discordEnabled: false/,
    /analyticsOptIn: false/,
    /crashDumpConsent: false/,
    /autostart: false/,
    /replayWatch: false/,
    /betaChannel: false/,
    /soundTheme: 'off'/,
    /watchlist: \[\]/,
    /sessionArchive: \[\]/,
    /period: 'all'/,
  ]) {
    assert.ok(pattern.test(fresh), String(pattern));
  }
  for (const file of [
    'period-tanks230.js',
    'stats230.js',
    'quests.js',
    'coach230.js',
    'game-detect.js',
    'health-checks230.js',
    'ai-monitoring-core230.js',
    'integrity.js',
    'analytics229.js',
  ]) {
    assert.ok(pkg.build.files.includes(file), file);
  }
  const scripts = [...indexHtml.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((m) => m[1]);
  assert.ok(scripts.length > 0);
  for (const script of scripts) {
    assert.ok(!/^https?:\/\//.test(script), `внешний скрипт в renderer: ${script}`);
    assert.ok(fs.existsSync(path.join(root, 'renderer', script)), script);
  }
});
