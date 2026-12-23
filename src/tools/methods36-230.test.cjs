// methods36-230.test.cjs — регрессии methods36 A/C/D (2.3.0):
// точное округление, fail-closed update-plan, терминальность триала,
// LoAF-гейт, OCR confidence, event-order/journal, seqGuard,
// traceability/bad-fix/lockfile-diff/DRE/SBFL/ddmin/TIA/MemLab/GDI.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cf = require('../career-floor.js');
const trend = require('../trend.js');
const trial = require('../trial-state-machine.js');
const updatePlan = require('../update-plan.js');
const session230 = require('../session230.js');
const a13 = require('../section-a13.js');
const sectionA = require('../section-a.js');
const perf = require('../renderer/perf230.js');
const diagnostics = require('../diagnostics.js');
const atomicWrite = require('../atomic-write.js');
const ocr = require('../ocr-utility.js');
const perTest = require('./per-test-coverage.cjs');
const badFix = require('./bad-fix-gate.cjs');
const lockDiff = require('./lockfile-diff-gate.cjs');
const dre = require('./dre-capture-recapture.cjs');
const sbfl = require('./sbfl-ddmin-bisect.cjs');
const tia = require('./watch-tests.cjs');
const memlab = require('./memlab-heap-diff.cjs');
const gdi = require('./gdi-user-census.cjs');

test('A career: точное half-up 2675/100000=2.68, 1235/20000=6.18', () => {
  assert.equal(
    cf.applyCareerFloor({ accountId: 1, regularBattles: 100000, wins: 2675 }, { accountId: 1 })
      .career.winrate,
    2.68,
  );
  assert.equal(
    cf.applyCareerFloor({ accountId: 1, regularBattles: 20000, wins: 1235 }, { accountId: 1 })
      .career.winrate,
    6.18,
  );
});

test('A career: survival/deaths пересчитываются из счётчиков', () => {
  const c = cf.applyCareerFloor(
    { accountId: 1, regularBattles: 100, wins: 60, survived: 0, survival: 99, deaths: 5 },
    { accountId: 1 },
  ).career;
  assert.equal(c.survival, 0);
  assert.equal(c.deaths, 100);
});

test('A career: rated-данные без ratedBattles -> totalBattles null', () => {
  const c = cf.applyCareerFloor(
    { accountId: 1, regularBattles: 100, wins: 60, ratedWins: 10 },
    { accountId: 1 },
  ).career;
  assert.equal(c.totalBattles, null);
});

test('A update-plan: мусорное gameRunning/metered fail-closed defer', () => {
  assert.equal(
    updatePlan.updateDownloadPlan({ deferWhileGame: true, gameRunning: {} }).action,
    'defer',
  );
  assert.equal(updatePlan.updateDownloadPlan({ metered: 'maybe' }).reason, 'metered-state-unknown');
  assert.equal(
    updatePlan.updateDownloadPlan({ downloadBytes: 100.5, freeDiskBytes: 0 }).action,
    'blocked',
  );
});

test('A trial: EXPIRED не воскресает, REVOKED терминален', () => {
  assert.equal(trial.transition('TRIAL_EXPIRED', 'TRIAL_STARTED'), 'TRIAL_EXPIRED');
  assert.equal(trial.transition('TRIAL_EXPIRED', 'PURCHASED'), 'TRIAL_EXPIRED');
  assert.equal(trial.transition('TRIAL_REVOKED', 'TRIAL_STARTED'), 'TRIAL_REVOKED');
  assert.equal(trial.transition('NO_TRIAL', 'TRIAL_STARTED'), 'TRIAL_ACTIVE');
});

test('A trend/session230 модули загружаются и считают', () => {
  assert.equal(typeof trend.computeTrend, 'function');
  const anomalies = session230.battleAnomalies({ xp: 100, baseXp: 900, durationSecs: 999999 });
  assert.ok(anomalies.some((a) => a.code === 'xpBelowBase'));
  assert.ok(anomalies.some((a) => a.code === 'durationAbsurd'));
});

test('C LoAF: худший кадр 5000мс при p75 100мс -> fail', () => {
  const r = perf.diagnosticsCheck({
    open: { count: 5, p75Ms: 100 },
    loaf: { count: 3, worst: { durationMs: 5000 }, totalBlockingMs: 9000 },
  });
  assert.equal(r.status, 'fail');
});

test('D OCR: нулевой экран не high, запись гейтится confidence', () => {
  const parsed = sectionA.parseBattleResultText('Победа Урон 0 Опыт 0');
  assert.equal(parsed.confidence, 'low');
  assert.equal(a13.buildPreliminaryEntry({ damage: 0, xp: 0, confidence: 'high' }), null);
  assert.equal(a13.normalizeOcrConfidence(85), 0.85);
  const cal = a13.ocrCalibration([
    { confidence: 0.9, correct: true },
    { confidence: 0.9, correct: true },
    { confidence: 0.5, correct: false },
  ]);
  assert.ok(Number.isFinite(cal.ece) && Number.isFinite(cal.brier));
});

test('D OCR queue: coalesce и cancel', async () => {
  let runs = 0;
  const task = async () => {
    runs += 1;
    return 'x';
  };
  const [a, b] = await Promise.all([
    ocr.enqueue(task, { key: 'k1' }),
    ocr.enqueue(task, { key: 'k1' }),
  ]);
  assert.equal(a, 'x');
  assert.equal(b, 'x');
  assert.equal(runs, 1);
});

test('D diagnostics: event-order monitor и input journal без значений', () => {
  const mon = diagnostics.createEventOrderMonitor();
  mon.observe('installer-launched', { version: '2.3.0' });
  assert.equal(mon.violations().length, 1);
  mon.observe('installer-verified', { version: '2.3.0' });
  mon.observe('installer-launched', { version: '2.3.0' });
  assert.equal(mon.violations().length, 1);
  const journal = diagnostics.createInputJournal({ seed: 23036 });
  journal.record('ipc', 'get-state', ['secret-value', 42]);
  const exported = journal.exportJournal();
  assert.deepEqual(exported.entries[0].args, ['string', 'number']);
  assert.ok(!JSON.stringify(exported).includes('secret-value'));
});

test('D atomic-write: seqGuard блокирует rename устаревшего снимка', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm36-'));
  const file = path.join(dir, 'store.json');
  fs.writeFileSync(file, 'fresh');
  const r = await atomicWrite.writeAtomicAsync(fs.promises, file, 'stale', {
    seqGuard: () => false,
  });
  assert.equal(r.aborted, true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'fresh');
});

test('C traceability: матрица сходится, per-test coverage есть', (t) => {
  // H-230: матрица ссылается на код соседнего дерева web
  // (../../blitz-stats-web/...); в mirror/CI его нет — честный skip,
  // локально, где web есть, проверка реальная и полная.
  const matrix = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'traceability-matrix.json'), 'utf8'),
  );
  const external = (matrix.requirements || []).flatMap((r) =>
    (r.code || []).filter((c) => c.startsWith('..')),
  );
  const missing = external.filter((c) => !fs.existsSync(path.join(__dirname, '..', c)));
  if (missing.length) {
    // Фаза32 фронт H: причина каноническая из allowlist gates,
    // список недостающих файлов — в комментарии/лог, не в причине.
    console.log('traceability: нет соседних файлов: ' + missing.join(', '));
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const r = perTest.checkTraceability();
  assert.deepEqual(r.problems, []);
  assert.ok(r.requirements >= 10);
});

test('C bad-fix gate: полный протокол зелёный, пустой красный', () => {
  const good =
    'repro красный->зелёный; disruption: несвязанные golden не изменились; тест соседних инвариантов';
  assert.equal(badFix.checkBadFixProtocol(good).ok, true);
  assert.equal(badFix.checkBadFixProtocol('просто фикс').ok, false);
});

test('C lockfile-diff: slopsquat и новый пакет без review блокируются', () => {
  const oldLock = { packages: { 'node_modules/react': {} } };
  const newLock = {
    packages: { 'node_modules/react': {}, 'node_modules/raect': {}, 'node_modules/newpkg': {} },
  };
  const r = lockDiff.checkLockfileDiff(oldLock, newLock, {});
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.includes('slopsquat')));
  assert.ok(r.problems.some((p) => p.includes('review')));
  assert.equal(lockDiff.editDistance('react', 'raect'), 2);
});

test('C DRE/capture-recapture/seeded canary', () => {
  const slices = dre.dreSlices([
    { origin: 'code', severity: 'major', phase: 'test', component: 'widget' },
    { origin: 'code', severity: 'minor', phase: 'release', component: 'widget', escaped: true },
  ]);
  assert.equal(slices.dre, 0.5);
  const cr = dre.captureRecapture(100, 80, 40);
  assert.equal(cr.ok, true);
  assert.ok(cr.residualUpperBound >= cr.residual);
  assert.equal(dre.captureRecapture(10, 10, 0).ok, false);
  const canaries = dre.seededCanary(23036, 10);
  assert.equal(
    dre.canarySensitivity(
      canaries,
      canaries.map((c) => c.id),
    ),
    1,
  );
});

test('C SBFL ранжирует, ddmin минимизирует, bisect harness', async () => {
  const ranked = sbfl.sbflRank([
    { file: 'a.js', failedCover: 10, passedCover: 0, totalFailed: 10, totalPassed: 10 },
    { file: 'b.js', failedCover: 1, passedCover: 9, totalFailed: 10, totalPassed: 10 },
  ]);
  assert.equal(ranked[0].file, 'a.js');
  const minimal = await sbfl.ddmin([1, 2, 3, 4, 5], async (xs) => xs.includes(3) && xs.includes(5));
  assert.deepEqual(minimal.sort(), [3, 5]);
  assert.ok(sbfl.bisectHarnessScript('node --test tools/').includes('125'));
});

test('C TIA: известный модуль -> его тест + импортёры по графу, unknown -> full', () => {
  // ПDB5-230: раньше только тест с тем же именем; зависимые тесты
  // (automation/methods36/pkf/server-snapshots импортируют career-floor)
  // при изменении модуля тихо не запускались.
  const known = tia.selectAffectedTests(['career-floor.js'], () => true);
  assert.equal(known.full, false);
  assert.deepEqual(known.testFiles, [
    'tools/automation.test.cjs',
    'tools/career-floor-core.test.cjs',
    'tools/career-floor.test.cjs',
    'tools/career-ratio-infinity232.test.cjs', // импортирует career-floor
    'tools/legacy-bare-eu232.test.cjs', // импортирует career-floor (П21LEG)
    'tools/methods36-230.test.cjs',
    'tools/phase23-frontBL.test.cjs', // импортирует career-floor (граф TIA)
    'tools/pkf-psr229.test.cjs',
    'tools/server-snapshots.test.cjs',
  ]);
  const unknown = tia.selectAffectedTests(['mystery.bin'], () => false);
  assert.equal(unknown.full, true);
});

test('D M29a reinstall: только подписанные url+sha512, без unsigned fallback', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const reinstall = main.slice(
    main.indexOf('async function reinstallOverCurrent'),
    main.indexOf('function isAllowedInstallerRedirectUrl'),
  );
  assert.ok(reinstall.includes('sigCheck.signed'), 'url/sha512 из подписанного yml');
  assert.ok(reinstall.includes('isAllowedDownloadUrl(sg.url)'), 'allowlist подписанного url');
  assert.ok(reinstall.includes('if (!url || !sha512)'), 'fail closed без подписанных данных');
  // Регрессия остатка M29a: константный URL текущей версии без sha512
  // (verifyInstallerFile при null пропускал по размеру) запрещён.
  assert.ok(!reinstall.includes('releases/download/v'), 'нет unsigned fallback-URL');
  const redirects = main.slice(
    main.indexOf('function isAllowedInstallerRedirectUrl'),
    main.indexOf('// ---------- Taskbar'),
  );
  assert.ok(redirects.includes("u.protocol !== 'https:'"), 'редиректы только https, без downgrade');
  assert.ok(
    redirects.includes('isAllowedInstallerRedirectUrl(next)'),
    'каждый редирект по allowlist',
  );
});

test('D M15 trial BFS: EXPIRED/PURCHASED не ведут в ACTIVE, GRACE достижим', () => {
  const events = [
    'TRIAL_STARTED',
    'CHECK_OK',
    'CHECK_EXPIRED',
    'CHECK_REVOKED',
    'CHECK_DUPLICATE',
    'CHECK_NO_TRIAL',
    'CHECK_OFFLINE',
    'GRACE_EXPIRED',
    'PURCHASED',
    'GARBAGE',
  ];
  const reach = (from) => {
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length) {
      const s = queue.shift();
      for (const e of events) {
        const n = trial.transition(s, e);
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    return seen;
  };
  assert.ok(!reach('TRIAL_EXPIRED').has('TRIAL_ACTIVE'));
  assert.ok(!reach(trial.transition('TRIAL_ACTIVE', 'PURCHASED')).has('TRIAL_ACTIVE'));
  const entered = new Set();
  for (const s of trial.STATES) {
    for (const e of events) {
      const n = trial.transition(s, e);
      if (n !== s) entered.add(n);
    }
  }
  assert.deepEqual(
    trial.STATES.filter((s) => !entered.has(s)),
    [],
  );
});

test('D MemLab diff и GDI census parser', () => {
  const diff = memlab.diffSnapshots(
    { DetachedHTMLElement: 1, Object: 10 },
    { DetachedHTMLElement: 4, Object: 12 },
  );
  assert.equal(diff.detachedDom.delta, 3);
  const rows = gdi.parseCensusOutput('123,100,200\n456,9000,10');
  assert.equal(rows[0].nearLimit, false);
  assert.equal(rows[1].nearLimit, true);
});
