// update-attempts230.test.cjs — журнал попытки обновления 2.3.0:
// partial/full/errors через закрытие приложения и NSIS marker.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const U = require('../update-attempts230.js');
const Ota = require('../ota-max230.js');
const Diag = require('../diag-sections230.js');
const Live = require('../live-diag230.js');

function fresh(extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-update-attempt-'));
  let now = 1700000000000; // реальная эпоха: журнал режет до-2014 как битые часы
  const journal = U.createJournal(
    Object.assign(
      {
        filePath: path.join(dir, 'update-attempts.json'),
        now: () => now,
        idFactory: () => 'attempt-12345678',
      },
      extra || {},
    ),
  );
  return {
    dir,
    journal,
    setNow: (v) => {
      now = v;
    },
  };
}
function marker(attempt, phase, exitCode) {
  return { schemaVersion: 1, attemptId: attempt.attemptId, toVersion: '2.3.0', phase, exitCode };
}

test('fresh defaults: попыток нет, флаги не выдуманы', () => {
  const { journal } = fresh();
  const state = journal.diagnosticsState({ version: '2.3.0', channel: 'stable' });
  assert.equal(state.lastAttempt, null);
  assert.equal(state.signatureOk, null);
  assert.equal(state.deltaAvailable, null);
  assert.equal(journal.viewModel(), null);
});

test('delta progress и fallback full сохраняются с байтами и причиной', () => {
  const { journal, setNow } = fresh();
  const a = journal.start({
    fromVersion: '2.2.9',
    toVersion: '2.3.0',
    mode: 'delta',
    installerSize: 1000,
    sha512: 'A'.repeat(88),
  });
  setNow(1700000001000);
  journal.record(a.attemptId, {
    phase: 'downloading',
    bytesDownloaded: 250,
    bytesTotal: 500,
    percent: 50,
    downloadAttempt: 1,
    signatureOk: true,
    deltaAvailable: true,
    resumeAvailable: false,
    fallbackFull: true,
  });
  assert.equal(journal.lastAttempt().percent, 50);
  assert.ok(journal.lastAttempt().sha512Fingerprint);
  assert.equal(journal.lastAttempt().sha512, undefined);
  journal.record(a.attemptId, {
    phase: 'downloading',
    mode: 'full',
    fallbackReason: 'нет кэша',
    deltaAvailable: false,
  });
  assert.equal(journal.lastAttempt().mode, 'full');
  assert.match(journal.lastAttempt().fallbackReason, /кэша/);
});

test('sha mismatch, EACCES и приложение не закрылось дают repair action', () => {
  for (const code of ['sha512-mismatch', 'eacces-antivirus', 'app-not-closed']) {
    const { journal } = fresh();
    const a = journal.start({ fromVersion: '2.2.9', toVersion: '2.3.0', mode: 'full' });
    journal.record(a.attemptId, { phase: 'failed', errorCode: code, errorMessage: code });
    assert.equal(journal.lastAttempt().outcome, 'failed');
    assert.ok(journal.lastAttempt().repairAction);
    assert.ok(journal.lastAttempt().repairText);
  }
});

test('классификация первого запуска: completed, partial, cancelled, unknown', () => {
  const cases = [
    // DH1144D16-ZBX01/ZCN01: completed требует доказанной подписи и
    // явного manifestMissing=false, неизвестное — не ноль.
    [
      '2.3.0',
      'completed',
      {
        ok: true,
        badCount: 0,
        missingCount: 0,
        extraCount: 0,
        issueCount: 0,
        manifestMissing: false,
      },
      'completed',
      'full',
    ],
    ['2.3.0', 'completed', { ok: false, badCount: 2, missingCount: 1 }, 'partial', 'partial'],
    ['2.2.9', 'cancelled', { ok: true, badCount: 0 }, 'cancelled', 'not-installed'],
    ['2.2.9', null, null, 'unknown', 'unknown'],
  ];
  for (const [currentVersion, phase, integrity, outcome, kind] of cases) {
    const { journal } = fresh();
    const a = journal.start({ fromVersion: '2.2.9', toVersion: '2.3.0', mode: 'full' });
    journal.record(a.attemptId, {
      phase: 'installer-launched',
      launchMethod: 'spawn',
      signatureOk: true,
    });
    const verdict = journal.classifyFirstLaunch(a.attemptId, {
      currentVersion,
      marker: phase ? marker(a, phase, phase === 'completed' ? 0 : 2) : null,
      integrity,
    });
    assert.equal(verdict.outcome, outcome);
    assert.equal(verdict.installKind, kind);
    assert.equal(verdict.percent, null);
  }
});

test('битый журнал, откат часов, дубли и капы не ломают состояние', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-update-corrupt-'));
  const filePath = path.join(dir, 'update-attempts.json');
  fs.writeFileSync(filePath, '{broken');
  const corrupt = U.createJournal({
    filePath,
    now: () => 1000,
    idFactory: () => 'attempt-corrupt1',
  });
  assert.equal(corrupt.lastAttempt(), null);
  assert.ok(corrupt.loadError());
  corrupt.start({ fromVersion: '2.2.9', toVersion: '2.3.0' });
  assert.equal(corrupt.lastAttempt().attemptId, 'attempt-corrupt1');

  const { journal, setNow } = fresh({ maxHistory: 3, maxEvents: 5 });
  const a = journal.start({ fromVersion: '2.2.9', toVersion: '2.3.0' });
  setNow(1700000005000);
  journal.record(a.attemptId, { phase: 'downloading', percent: 10, eventKey: 'p10' });
  setNow(1700000000100); // откат часов внутри эпохи
  journal.record(a.attemptId, { phase: 'downloading', percent: 10, eventKey: 'p10' });
  journal.record(a.attemptId, { phase: 'verifying', eventKey: 'verify' });
  assert.equal(journal.lastAttempt().events.filter((e) => e.eventKey === 'p10').length, 1);
  assert.equal(journal.lastAttempt().clockRollbackDetected, true);
  assert.ok(journal.lastAttempt().durationMs >= 0);
});

test('scrub и report detail без личных данных, схема приёмника не расширена', () => {
  const { journal } = fresh();
  const a = journal.start({ fromVersion: '2.2.9', toVersion: '2.3.0', nickname: 'SecretNick' });
  journal.record(a.attemptId, {
    phase: 'failed',
    errorCode: 'eacces-antivirus',
    errorMessage: 'fail C:\\Users\\Secret\\file api_key=SYNTHSECRET',
  });
  const payloadText = JSON.stringify(journal.reportAttempt());
  assert.ok(!/SecretNick|SYNTHSECRET|C:\\\\Users/.test(payloadText));
  const section = Diag.updateSection({
    version: '2.3.0',
    channel: 'stable',
    signatureOk: true,
    deltaAvailable: true,
    resumeAvailable: true,
    fallbackFull: true,
    lastAttempt: journal.diagnosticsState({ version: '2.2.9' }).lastAttempt,
  });
  assert.ok(section.detail.indexOf('Последняя попытка обновления') < 120);
  const report = Live.allowlistReport(
    {
      kind: 'work',
      app: 'blitz-stats',
      version: '2.3.0',
      platform: 'win32',
      arch: 'x64',
      installId: 'a'.repeat(64),
      sentAt: new Date().toISOString(),
      diagnostics: [
        {
          id: 'update-channel',
          title: 'Канал обновлений',
          status: section.status,
          detail: section.detail,
          checkedAt: new Date().toISOString(),
        },
      ],
      counters: { battlesSeen: 1, refreshes: 1, errors: 0, uptimeSec: 1 },
    },
    (t) => t,
  );
  assert.match(report.diagnostics[0].detail, /Последняя попытка обновления/);
  assert.equal('updateAttempt' in report, false);
});

test('installerLaunchArgs: attemptId только валидированный, без пути', () => {
  assert.deepEqual(Ota.installerLaunchArgs(), ['--updated', '--force-run']);
  assert.deepEqual(Ota.installerLaunchArgs('attempt-12345678'), [
    '--updated',
    '--force-run',
    '--blitz-update-attempt=attempt-12345678',
  ]);
  assert.deepEqual(Ota.installerLaunchArgs('../../evil'), ['--updated', '--force-run']);
  assert.equal(U.markerFileName('../../evil'), null);
  assert.equal(
    U.parseInstallerMarker(
      {
        schemaVersion: 1,
        attemptId: 'attempt-12345678',
        toVersion: '2.3.0',
        phase: 'completed',
        exitCode: 0,
      },
      { attemptId: 'attempt-12345678', toVersion: '2.3.0' },
    ).phase,
    'completed',
  );
});

test('проводка main, NSIS, UI и упаковки на месте', () => {
  const src = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(src, 'main.js'), 'utf8');
  const pkg = fs.readFileSync(path.join(src, 'package.json'), 'utf8');
  const ordering = fs.readFileSync(path.join(src, 'asar-ordering.txt'), 'utf8');
  const nsi = fs.readFileSync(path.join(src, '..', 'installer.nsi'), 'utf8');
  const diagUi = fs.readFileSync(path.join(src, 'renderer', 'diag-license230.js'), 'utf8');
  assert.match(main, /update-attempts230\.js/);
  assert.match(main, /updateAttempt: updateJournal\(\)\.viewModel\(\)/);
  assert.ok(!main.includes('signatureOk: null, deltaAvailable: null'));
  assert.ok(
    pkg.includes('"update-attempts230.js"') && pkg.includes('"update-attempts-core230.js"'),
  );
  assert.ok(
    ordering.includes('update-attempts230.js') && ordering.includes('update-attempts-core230.js'),
  );
  assert.match(nsi, /--blitz-update-attempt=/);
  assert.match(nsi, /\.onInstSuccess/);
  assert.match(nsi, /\.onInstFailed/);
  // MUI занимает .onUserAbort: свой Function .onUserAbort = конфликт
  // компиляции; маркер отмены пишется в MUI_CUSTOMFUNCTION_ABORT.
  assert.ok(!nsi.includes('Function .onUserAbort'));
  assert.match(nsi, /MUI_CUSTOMFUNCTION_ABORT onUserAbort/);
  assert.ok(nsi.indexOf('MUI_CUSTOMFUNCTION_ABORT') < nsi.indexOf('MUI_LANGUAGE'));
  assert.match(nsi, /Function onUserAbort[\s\S]*?"cancelled"[\s\S]*?WriteUpdateAttemptMarker/);
  assert.match(diagUi, /Журнал попытки обновления/);
  assert.match(diagUi, /max-height:calc\(220px \/ var\(--ui-zoom,1\)\);overflow-y:auto/); // зум-корректный потолок
});
