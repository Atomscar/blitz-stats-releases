// pextai230.test.cjs — unit ПEXTAI1/2/5-230.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./pextai230.cjs');
const { goNoGo } = require('./p7-go-no-go.cjs');

test('ПEXTAI1: P0 install/OTA/секреты первыми, косметика последней', () => {
  const { order, invalid } = P.prioritizePackages([
    { id: 'cosm', severity: 'P3', category: 'cosmetics' },
    { id: 'ota-fix', severity: 'P0', category: 'ota', red: true },
    { id: 'lic', severity: 'P1', category: 'license' },
    { id: 'num', severity: 'P1', category: 'numbers' },
    { id: 'ui', severity: 'P2', category: 'ui' },
    { severity: 'P0' },
  ]);
  assert.equal(order[0].id, 'ota-fix');
  assert.deepEqual(
    order
      .slice(1, 3)
      .map((o) => o.id)
      .sort(),
    ['lic', 'num'],
  );
  assert.equal(order[order.length - 1].id, 'cosm');
  assert.equal(invalid.length, 1);
});

test('ПEXTAI1: категория из названия, красный фронт выше зелёного той же тяжести', () => {
  const { order } = P.prioritizePackages([
    { id: 'a', title: 'виджет', severity: 'P2', category: 'widget' },
    { id: 'b', title: 'утечка token в лог', severity: 'P2', red: true },
  ]);
  assert.equal(order[0].id, 'b');
  assert.equal(order[0].category, 'secrets');
});

test('ПEXTAI2: без доказательства ПК go/no-go красный', () => {
  const step = P.ownerPcStep(null, { version: '2.3.0' });
  assert.equal(step.status, 'SKIP');
  assert.equal(step.required, true);
  assert.equal(goNoGo([{ name: 'unit', status: 'OK', required: true }, step]).verdict, 'NO-GO');
});

test('ПEXTAI2: свежее доказательство этой версии зелёное; чужая/будущее/критичные — нет', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  const good = { at: '2026-12-13T10:00:00Z', version: '2.3.0', pass: true, openCritical: 0 };
  assert.equal(P.ownerPcStep(good, { version: '2.3.0' }, now).status, 'OK');
  assert.equal(
    P.ownerPcStep({ ...good, version: '2.2.9' }, { version: '2.3.0' }, now).status,
    'SKIP',
  );
  assert.equal(
    P.ownerPcStep({ ...good, at: '2026-12-14T10:00:00Z' }, { version: '2.3.0' }, now).status,
    'FAIL',
  );
  assert.equal(
    P.ownerPcStep({ ...good, openCritical: 2 }, { version: '2.3.0' }, now).status,
    'FAIL',
  );
  assert.equal(
    P.buyerAuditStep({ ...good, openCritical: 'x' }, { version: '2.3.0' }, now).status,
    'FAIL',
  );
});

test('ПEXTAI5: пропуск кольца и нет данных запрещены, канал последним', () => {
  const okMetrics = { samples: 100, errorRate: 0.001, crashRate: 0, openCritical: 0 };
  const skip = P.promotionPlan({
    currentRing: 'ring0-owner',
    targetRing: 'full',
    metrics: okMetrics,
    attestationVerified: true,
    ownerPcOk: true,
  });
  assert.equal(skip.allowed, false);
  const noData = P.promotionGate({
    currentRing: 'ring0-owner',
    targetRing: 'staging',
    metrics: { samples: 3, errorRate: 0, crashRate: 0, openCritical: 0 },
    attestationVerified: true,
    ownerPcOk: true,
  });
  assert.equal(noData.allowed, false);
  const plan = P.promotionPlan({
    currentRing: 'ring0-owner',
    targetRing: 'staging',
    metrics: okMetrics,
    attestationVerified: true,
    ownerPcOk: true,
  });
  assert.equal(plan.allowed, true);
  assert.equal(plan.steps[plan.steps.length - 1], 'switch-channel-last');
  assert.equal(
    P.promotionGate({
      currentRing: 'ring0-owner',
      targetRing: 'staging',
      metrics: okMetrics,
      attestationVerified: false,
      ownerPcOk: true,
    }).allowed,
    false,
  );
});

test('ПEXTAI5: стоп-критерий -> откат синтетикой, откат вверх запрещён', () => {
  const r = P.stopAndRollback(
    { metrics: { samples: 100, errorRate: 0.5, crashRate: 0, openCritical: 0 } },
    '2.3.0',
    '2.2.9',
  );
  assert.equal(r.action, 'rollback');
  assert.equal(r.rollback.allowed, true);
  assert.equal(r.rollback.toVersion, '2.2.9');
  assert.match(r.rollback.steps[2], /last$/);
  assert.equal(P.rollbackPlan('2.3.0', '2.3.0').allowed, false);
  assert.equal(P.rollbackPlan('2.3.0', '2.4.0').allowed, false);
  assert.equal(
    P.stopAndRollback(
      { metrics: { samples: 100, errorRate: 0, crashRate: 0, openCritical: 0 } },
      '2.3.0',
      '2.2.9',
    ).action,
    'none',
  );
});
