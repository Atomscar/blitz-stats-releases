// П23CN234 (QC 04:51 CET 24 Dec 2026): несогласованный знаменатель
// понижал остановку канарейки до hold, ручное скачивание проходило.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { rolloutDecision } = require('../automation-release.js');

const base = {
  currentPct: 100,
  hoursAtStage: 100,
  reportingInstalls: 100,
  newCrashClusterInstalls: 0,
  updateAttempts: 100,
  updateErrors: 0,
};

test('П23CN234: порог остановки сильнее битого знаменателя поименно', () => {
  assert.equal(rolloutDecision(base).action, 'done', 'здоровое состояние — done');
  for (const installs of [0, 5]) {
    const d = rolloutDecision({
      ...base,
      reportingInstalls: installs,
      newCrashClusterInstalls: 10,
    });
    assert.equal(d.action, 'stop', 'краш-кластер 10 при ' + installs + ' установках — stop');
    assert.ok(
      d.reasons.some((r) => r.includes('краш-кластер на 10')),
      'причина порога названа',
    );
    assert.ok(
      d.reasons.some((r) => r.includes('несогласованы')),
      'причина знаменателя названа',
    );
  }
  const err = rolloutDecision({ ...base, updateAttempts: 20, updateErrors: 30 });
  assert.equal(err.action, 'stop', 'ошибки 30/20 — stop');
  const hold = rolloutDecision({ ...base, reportingInstalls: 0, newCrashClusterInstalls: 3 });
  assert.equal(hold.action, 'hold', 'без порога несогласованность — hold, как раньше');
});
