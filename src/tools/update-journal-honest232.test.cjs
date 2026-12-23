'use strict';
// П23UJ232: журнал попыток честно классифицирует понижение и метки
// финиша поименно (контроль качества 05:53 CET 23 Dec 2026).
// Завершённое понижение не получает совет восстановления файлов,
// устаревшая метка финиша идущей попытки — не скачок часов.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../update-attempts-core230.js');

const now = Date.now();
function attempt(over) {
  return {
    attemptId: 'attempt-123456',
    startedAt: now - 60000,
    updatedAt: now - 30000,
    fromVersion: '2.3.3',
    toVersion: '2.3.2',
    phase: 'completed',
    outcome: 'completed',
    installKind: 'full',
    installerPhase: 'completed',
    installerExitCode: 0,
    signatureOk: true,
    finishedAt: now - 30000,
    integrity: {
      ok: true,
      badCount: 0,
      missingCount: 0,
      extraCount: 0,
      issueCount: 0,
      manifestMissing: false,
    },
    ...over,
  };
}

test('П23UJ232 завершённое понижение: код блокировки и совет «действий не требуется»', () => {
  const a = C.normalizeAttempt(attempt({}));
  assert.equal(a.outcome, 'partial');
  assert.equal(a.errorCode, 'downgrade-blocked');
  assert.equal(a.repairAction, 'none');
  assert.match(a.repairText, /Понижение версии обновлением не ставится; действий не требуется/);
  assert.match(a.errorMessage, /Понижение версии не ставится/);
});

test('П23UJ232 понижение прямым partial/failed/cancelled без противоречий — тот же совет', () => {
  for (const outcome of ['partial', 'failed', 'cancelled']) {
    const a = C.normalizeAttempt(attempt({ outcome, phase: outcome }));
    assert.equal(a.errorCode, 'downgrade-blocked', outcome);
    assert.equal(a.repairAction, 'none', outcome);
  }
});

test('П23UJ232 понижение с битой целостностью: совет восстановления не прячется', () => {
  const a = C.normalizeAttempt(
    attempt({
      integrity: {
        ok: false,
        badCount: 2,
        missingCount: 0,
        extraCount: 0,
        issueCount: 0,
        manifestMissing: false,
      },
    }),
  );
  assert.equal(a.outcome, 'partial');
  assert.equal(a.repairAction, 'repair-integrity');
});

test('П23UJ232 идущая попытка с устаревшей меткой финиша: не скачок часов', () => {
  const raw = attempt({
    fromVersion: '2.3.2',
    toVersion: '2.3.3',
    phase: 'downloading',
    outcome: 'in-progress',
    installKind: 'unknown',
    installerPhase: null,
    finishedAt: now - 90000,
  });
  const a = C.normalizeAttempt(raw);
  assert.equal(a.outcome, 'in-progress');
  assert.equal(a.finishedAt, null);
  assert.equal(a.clockRollbackDetected, false);
  assert.ok(!/скачок или откат часов/.test(C.summaryText(raw)));
});

test('П23UJ232 настоящая аномалия часов по-прежнему помечается', () => {
  const a = C.normalizeAttempt(
    attempt({
      fromVersion: '2.3.2',
      toVersion: '2.3.3',
      startedAt: now + 3600000,
      updatedAt: now + 3600000,
      finishedAt: now + 3600000,
    }),
  );
  assert.equal(a.clockRollbackDetected, true);
  assert.equal(a.outcome, 'unknown');
});
