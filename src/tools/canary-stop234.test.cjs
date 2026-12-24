// П23CN234 (QC 04:51 CET 24 Dec 2026): несогласованный знаменатель
// понижал остановку канарейки до hold, ручное скачивание проходило.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { rolloutDecision } = require('../automation-release.js');
const { updateDownloadPlan } = require('../update-plan.js');
const FlagsChannel = require('./flags-channel230.cjs');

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

test('П23CN234: все пути понижения — ручной план, ступень, инструмент флагов', () => {
  const manualPlan = (d) =>
    updateDownloadPlan({
      manual: true,
      rolloutAction: d.action,
      downloadBytes: 1000,
      freeDiskBytes: 1e12,
    }).action;
  // Мутации QC целиком: stop решения = blocked ручного скачивания.
  for (const mut of [
    { reportingInstalls: 0, newCrashClusterInstalls: 10 },
    { reportingInstalls: 5, newCrashClusterInstalls: 10 },
    { updateAttempts: 20, updateErrors: 30 },
    // Остальные пары «порог + битый знаменатель/данные» поименно.
    { currentPct: 50, reportingInstalls: undefined, newCrashClusterInstalls: 10 },
    { reportingInstalls: 50.5, newCrashClusterInstalls: 10 },
    { hoursAtStage: 'мусор', newCrashClusterInstalls: 10 },
    { reportingInstalls: 5, updateAttempts: 100, updateErrors: 6 },
    { updateAttempts: undefined, updateErrors: undefined, newCrashClusterInstalls: 10 },
  ]) {
    const d = rolloutDecision({ ...base, ...mut });
    assert.equal(d.action, 'stop', JSON.stringify(mut));
    assert.equal(
      manualPlan(d),
      'blocked',
      'ручное скачивание заблокировано: ' + JSON.stringify(mut),
    );
  }
  // Неизвестная ступень порог не понижает: stop в 0 с обеими причинами.
  for (const pct of [999, 5, 'мусор', undefined]) {
    const d = rolloutDecision({ ...base, currentPct: pct, newCrashClusterInstalls: 10 });
    assert.equal(d.action, 'stop', 'ступень ' + String(pct));
    assert.equal(d.nextPct, 0);
    assert.ok(d.reasons.some((r) => r.includes('краш-кластер на 10')));
    assert.ok(d.reasons.some((r) => r.includes('неизвестный процент')));
    assert.equal(manualPlan(d), 'blocked');
  }
  // Без порога прежнее поведение цело: мусорный краш и малая выборка
  // ошибок порогом не являются, здоровое состояние — done/download.
  assert.equal(
    rolloutDecision({ ...base, reportingInstalls: 0, newCrashClusterInstalls: 'много' }).action,
    'hold',
  );
  assert.equal(
    rolloutDecision({ ...base, currentPct: 50, updateAttempts: 19, updateErrors: 19 }).action,
    'hold',
  );
  assert.equal(manualPlan(rolloutDecision(base)), 'download');
  // Инструмент флагов: битая ступень телеметрии stop не понижает,
  // откат от ступени канала 50 -> 10, сырые фичи убиты, документ валиден.
  const applied = FlagsChannel.applyRolloutTelemetry(
    FlagsChannel.buildFlagsChannel({ rollout: { currentPct: 50, version: '2.3.4' } }),
    {
      currentPct: 999,
      newCrashClusterInstalls: 10,
      updateAttempts: 100,
      updateErrors: 0,
      hoursAtStage: 30,
      reportingInstalls: 0,
    },
  );
  assert.equal(applied.action, 'stop');
  assert.equal(applied.stagingPercentage, 10);
  assert.equal(applied.doc.rollout.currentPct, 10);
  assert.deepEqual(FlagsChannel.validateFlagsChannel(applied.doc), []);
  // Клиент по собранному документу снова видит stop, не hold.
  assert.equal(rolloutDecision(applied.doc.rollout).action, 'stop');
});
