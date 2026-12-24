// П23VF234 (QC 04:44 CET 24 Dec 2026): форма версии диагностики
// разошлась с OTA-сравнением в обе стороны. Вердикты поименно равны.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { compareVersions } = require('../ota-decisions230.js');

test('П23VF234: диагностика и OTA-сравнение — один вердикт поименно', () => {
  const diag = fs.readFileSync(path.join(__dirname, '..', 'diag-sections-core230.js'), 'utf8');
  const m = diag.match(/const versionRe =\s*(\/\^.+?\/);/s);
  assert.ok(m, 'versionRe диагностики найден');
  const versionRe = new RegExp(m[1].slice(1, -1));
  const forms = [
    '2.3.4',
    '2.3.4-beta.1',
    '02.3.4',
    '2.3.4-beta.01',
    'v2.3.4',
    ' 2.3.4 ',
    '2.3.4-beta',
    '2.3.4-beta1',
    '2.3.4+build.5',
    '2.3.4.1',
    '2.3',
  ];
  for (const form of forms) {
    const diagOk = versionRe.test(form.trim().replace(/^v/, ''));
    const otaOk = !Number.isNaN(compareVersions(form, '2.3.4'));
    assert.equal(
      diagOk,
      otaOk,
      'форма ' + JSON.stringify(form) + ': диагностика=' + diagOk + ' OTA=' + otaOk,
    );
  }
  assert.ok(diag.includes('versionRe.test(v.trim()'), 'журнал попыток — та же форма');
});

// Полный проход класса исполнением настоящего кода: текущая/доступная
// версия и журнал попыток в диагностике, формирование/валидация/egress
// отчёта, окружение, masteryDiag, мониторинг, краш-метаданные, аналитика
// и веб-диагностика. Egress/аналитика осознанно уже строгой формы
// (только производимые токены) — это названо здесь поименно, а не молча.
const { updateSection } = require('../diag-sections-core230.js');
const { cleanVersion } = require('../update-attempts-core230.js');
const DiagCore4 = require('../diagnostics-core4.js');
const ReportGuard = require('../report-guard230.js');
const { reportPreview } = require('../report-preview.js');

const FORMS = [
  '2.3.4',
  '2.3.4-beta.1',
  '02.3.4',
  '2.3.4-beta.01',
  'v2.3.4',
  ' 2.3.4 ',
  '2.3.4-beta',
  '2.3.4-beta1',
  '2.3.4-dev.1',
  '2.3.4-beta.1.2',
  '2.3.4+build.5',
  '2.3.4.1',
  '2.3',
  '2.3.4-a..b',
];
const norm = (v) => v.trim().replace(/^v/, '');

test('П23VF234: updateSection и журнал — вердикт как OTA-сравнение', () => {
  for (const form of FORMS) {
    const otaOk = !Number.isNaN(compareVersions(form, form));
    const detail = updateSection({ version: form, channel: 'stable' }).detail;
    assert.equal(
      detail.startsWith('Версия: ' + norm(form) + ','),
      otaOk,
      'текущая ' + JSON.stringify(form) + ': ' + detail,
    );
    assert.equal(cleanVersion(form), otaOk ? norm(form) : null, 'журнал ' + form);
    const availDetail = updateSection({
      version: '0.0.1',
      channel: 'stable',
      availableVersion: form,
    }).detail;
    assert.equal(
      availDetail.includes('В канале версия ' + norm(form)) ||
        availDetail.includes('Доступна версия ' + norm(form)),
      otaOk,
      'доступная ' + JSON.stringify(form) + ': ' + availDetail,
    );
  }
});

test('П23VF234: сравнение доступной с текущей — знак как compareVersions', () => {
  const pairs = [
    ['2.3.4', '2.3.4-beta.1'],
    ['2.3.4-beta', '2.3.4-beta.1'],
    ['2.3.4-beta1', '2.3.4-beta.1'],
    ['2.3.4-dev.1', '2.3.4-beta.1'],
    ['2.3.4+build', '2.3.4'],
    ['2.3.4-beta.1+build', '2.3.4-beta.1'],
    ['2.3.4-beta.10000000000000000002', '2.3.4-beta.10000000000000000001'],
    ['2.3.4-1', '2.3.4-alpha'],
    ['2.3.5', '2.3.4'],
    ['2.3.3', '2.3.4'],
  ];
  for (const [avail, cur] of pairs) {
    const sign = Math.sign(compareVersions(avail, cur));
    const detail = updateSection({
      version: cur,
      channel: 'stable',
      availableVersion: avail,
      lastCheckAt: new Date().toISOString(),
    }).detail;
    const want =
      sign > 0
        ? 'Доступна версия ' + avail + '.'
        : sign === 0
          ? 'В канале та же версия ' + avail
          : 'В канале версия ' + avail + ' — старше текущей';
    assert.ok(detail.includes(want), avail + ' vs ' + cur + ': ' + detail);
  }
  const done = updateSection({
    version: '2.3.4',
    channel: 'stable',
    lastAttempt: {
      fromVersion: 'v2.3.3',
      toVersion: ' 2.3.4+build ',
      mode: 'full',
      phase: 'completed',
      outcome: 'completed',
      installKind: 'nsis',
      startedAt: Date.now(),
    },
  }).detail;
  assert.ok(done.includes('2.3.3→2.3.4+build'), done);
  assert.ok(!done.includes('актуальность по журналу не доказана'), done);
});

function reportBase(version) {
  return {
    kind: 'error',
    app: 'blitz-stats',
    version,
    platform: 'win32',
    arch: 'x64',
    installId: '0'.repeat(64),
    sentAt: new Date().toISOString(),
    diagnostics: [
      {
        id: 'env',
        title: 'Окружение',
        status: 'ok',
        detail: 'x',
        checkedAt: new Date().toISOString(),
      },
    ],
    counters: { battlesSeen: 0, refreshes: 0, errors: 1, uptimeSec: 1 },
    error: { name: 'Error', message: 'x', stack: '' },
    logTail: [],
  };
}

test('П23VF234: отчёт приложения — формирование строго, egress осознанно уже', () => {
  for (const form of FORMS) {
    const otaOk = !Number.isNaN(compareVersions(form, form));
    const built = DiagCore4.buildReport({
      kind: 'error',
      version: form,
      platform: 'win32',
      diagnostics: [],
      counters: {},
      error: { name: 'Error', message: 'x', stack: '' },
    });
    assert.equal(built.ok, true, 'buildReport ' + form);
    assert.equal(built.report.version, otaOk ? norm(form) : '0.0.0', 'buildReport ' + form);
    const canonical = norm(form);
    const problems = DiagCore4.validateReport(reportBase(canonical));
    assert.equal(
      !problems.includes('version'),
      otaOk && canonical.length <= 32,
      'validateReport ' + form + ': ' + problems.join(','),
    );
    assert.equal(
      !reportPreview(reportBase(canonical)).missing.includes('version'),
      otaOk && canonical.length <= 32,
      'reportPreview ' + form,
    );
  }
  const long = '2.3.4-beta.1234567890123456789012';
  assert.ok(long.length > 32);
  assert.equal(
    DiagCore4.buildReport({
      kind: 'error',
      version: long,
      platform: 'win32',
      diagnostics: [],
      counters: {},
      error: { name: 'Error', message: 'x', stack: '' },
    }).report.version,
    '0.0.0',
  );
  const egress = [
    ['2.3.4', '2.3.4'],
    ['v2.3.4-beta.1', '2.3.4-beta.1'],
    [' 2.3.4-beta ', '2.3.4-beta'],
    ['2.3.4+build.5', '2.3.4+build.5'],
    ['02.3.4', '0.0.0'],
    ['2.3.4-beta.01', '0.0.0'],
    ['2.3.4-beta1', '0.0.0'],
    ['2.3.4-dev.1', '0.0.0'],
    ['2.3.4+nick', '0.0.0'],
    [long, '0.0.0'],
  ];
  for (const [form, want] of egress) {
    const out = ReportGuard.allowlistReport(
      reportBase(form),
      (t) => t,
      (c) => c,
    );
    assert.equal(out.version, want, 'allowlistReport ' + form);
  }
  assert.ok(
    ReportGuard.envCheckDetail({ commit: 'abc1234', electron: '02.3.4', screen: 'main' }).includes(
      'Electron: неизвестна',
    ),
  );
  const env = ReportGuard.envCheckDetail({
    commit: 'abc1234',
    electron: '28.2.0-beta.1',
    screen: 'main',
  });
  assert.ok(env.includes('Electron: 28.2.0-beta.1'), env);
  assert.equal(ReportGuard.isEnvDetail(env), true);
  assert.deepEqual(
    ReportGuard.sanitizeMasteryDiag({ ver: ' v2.1.10.27 ' }, (t) => t),
    {
      ver: '2.1.10.27',
    },
  );
  assert.equal(
    ReportGuard.sanitizeMasteryDiag({ ver: '02.3.4' }, (t) => t),
    null,
  );
  assert.equal(
    ReportGuard.sanitizeMasteryDiag({ ver: 'свободный текст' }, (t) => t),
    null,
  );
  assert.ok(ReportGuard.masteryDiagProblems({ ver: '02.3.4' }).includes('masteryDiag.ver'));
  assert.deepEqual(ReportGuard.masteryDiagProblems({ ver: '2.1.10.27' }), []);
});

test('П23VF234: мониторинг, краш-метаданные и аналитика — та же форма', () => {
  const monitor = require('../ai-monitoring230.js').createMonitor({});
  assert.equal(
    monitor.payload({ version: ' v2.3.4-beta.1 ', checks: [], incidents: [] }).version,
    '2.3.4-beta.1',
  );
  assert.equal(
    monitor.payload({ version: '02.3.4', checks: [], incidents: [] }).version,
    'unknown',
  );
  assert.deepEqual(
    monitor.observeError(new Error('x'), { version: '02.3.4', screen: 'main' }).cluster.versions,
    [],
  );
  assert.deepEqual(
    monitor.observeError(new Error('y'), { version: 'v2.3.4-dev.1', screen: 'main' }).cluster
      .versions,
    ['2.3.4-dev.1'],
  );
  const Stability = require('../stability.js');
  const crash = (version) =>
    Stability.crashReportMeta({ version, platform: 'win32', arch: 'x64', reason: 'r', size: 1 })
      .version;
  assert.equal(crash(' v2.3.4-beta.1 '), '2.3.4-beta.1');
  assert.equal(crash('02.3.4'), '');
  assert.equal(crash('2.3.4\nC:\\Users\\name'), '2.3.4');
  const Analytics = require('../section-a3-analytics-core.js');
  assert.equal(Analytics.cleanAppVersion(' v2.3.4-dev.1 '), '2.3.4-dev.1');
  assert.equal(Analytics.cleanAppVersion('02.3.4'), '');
  assert.equal(Analytics.cleanAppVersion('2.3.4-beta.01'), '');
  assert.deepEqual(Analytics.sanitizeAnalyticsProps({ from: 'v2.3.4-beta.1' }), {
    from: '2.3.4-beta.1',
  });
  assert.deepEqual(Analytics.sanitizeAnalyticsProps({ from: '2.3.4-beta1' }), {});
});

test('П23VF234: веб-диагностика — та же форма и egress', async (t) => {
  const webDir = [
    path.join(__dirname, '..', '..', '..', 'blitz-stats-web'),
    path.join(__dirname, '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'diagnostics-web.js')));
  if (!webDir) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const Web = require(path.join(webDir, 'diagnostics-web.js'));
  const webReport = (version) =>
    Web.buildReport({
      kind: 'error',
      version,
      diagnostics: [],
      counters: {},
      error: { name: 'Error', message: 'x', stack: '' },
    }).version;
  assert.equal(webReport('v2.3.4-beta.1'), '2.3.4-beta.1');
  assert.equal(webReport(' 2.3.4+build.5 '), '2.3.4+build.5');
  assert.equal(webReport('02.3.4'), '0.0.0');
  assert.equal(webReport('2.3.4-beta1'), '0.0.0');
  assert.deepEqual(Web.scrubMasteryDiag({ ver: ' v2.1.10.27 ' }, []), { ver: '2.1.10.27' });
  assert.equal(Web.scrubMasteryDiag({ ver: '02.3.4' }, []), null);
  const urls = [];
  const fetchFn = async (u) => {
    urls.push(u);
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/javascript' },
      text: async () => 'function x(){} ' + 'x'.repeat(300),
    };
  };
  const okAssets = await Web.checkAssets(fetchFn, { version: ' v2.3.4-beta.1 ' });
  assert.equal(okAssets.status, 'ok');
  assert.ok(urls[0].endsWith('?v=2.3.4-beta.1'), urls[0]);
  urls.length = 0;
  const badAssets = await Web.checkAssets(fetchFn, { version: '02.3.4' });
  assert.equal(badAssets.status, 'warn');
  assert.equal(urls.length, 0);
});
