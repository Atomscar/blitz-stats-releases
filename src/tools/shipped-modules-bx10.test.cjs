'use strict';
// BX10: каждый поставляемый top-level модуль имеет ссылку в тестах и
// реально загружается; проверяем экспорты и базовое поведение.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

test('BX10 delta-cache-io: sha512 и URL-гейт', () => {
  const m = require('../delta-cache-io.js');
  const h = m.sha512Buffer(Buffer.from('abc'));
  assert.equal(h, crypto.createHash('sha512').update('abc').digest('base64'));
  assert.equal(m.isSha512(h), true);
  assert.equal(m.isSha512('мусор'), false);
  assert.equal(m.isCacheDownloadUrl('https://github.com/x/y'), true);
  assert.equal(m.isCacheDownloadUrl('http://github.com/x/y'), false);
});

test('BX10 delta-opts: validateDeltaOpts отклоняет мусор', () => {
  const m = require('../delta-opts.js');
  assert.equal(typeof m.validateDeltaOpts, 'function');
  assert.equal(typeof m.ensureRegularPartFile, 'function');
  assert.throws(() => m.validateDeltaOpts(null));
});

test('BX10 delta-latest-yml: createLatestYml', () => {
  const m = require('../delta-latest-yml.js');
  assert.equal(typeof m.createLatestYml, 'function');
});

test('BX10 widget-profiles: createWidgetProfiles', () => {
  const m = require('../widget-profiles.js');
  assert.equal(typeof m.createWidgetProfiles, 'function');
});

test('BX10 ipc-specs: IPC_SPECS и лимит строки', () => {
  const m = require('../ipc-specs.js');
  assert.ok(m.IPC_SPECS && typeof m.IPC_SPECS === 'object');
  assert.ok(Number.isFinite(m.MAX_BIG_STRING) && m.MAX_BIG_STRING > 0);
});

test('BX10 report-canonical: canonical стабилен, idempotencyKey детерминирован', () => {
  const m = require('../report-canonical.js');
  assert.equal(m.canonical({ b: 1, a: 2 }), m.canonical({ a: 2, b: 1 }));
  assert.equal(m.idempotencyKey({ a: 1 }), m.idempotencyKey({ a: 1 }));
  assert.notEqual(m.idempotencyKey({ a: 1 }), m.idempotencyKey({ a: 2 }));
});

test('BX10 report-preview: экспорты', () => {
  const m = require('../report-preview.js');
  assert.equal(typeof m.reportPreview, 'function');
  assert.equal(typeof m.reportQualityStats, 'function');
});

test('BX10 wg-accuracy-maintenance: классификация ошибок', () => {
  const m = require('../wg-accuracy-maintenance.js');
  assert.equal(typeof m.wgErrorKind, 'function');
  assert.equal(typeof m.isMaintenanceSignal, 'function');
  assert.equal(typeof m.retryPlan, 'function');
});

test('BX10 wg-accuracy-vehicle: parseVehicleProfile', () => {
  const m = require('../wg-accuracy-vehicle.js');
  assert.equal(typeof m.vehicleProfileFields, 'function');
  assert.equal(typeof m.parseVehicleProfile, 'function');
});

test('BX10 wg-accuracy-ids: canonicalTankMap/isoDatePrefixValid/achievementId', () => {
  const m = require('../wg-accuracy-ids.js');
  assert.deepEqual(m.canonicalTankMap({ 1: 'a', abc: 'b', '01': 'c', 0: 'd' }), { 1: 'a' });
  assert.deepEqual(m.canonicalTankMap(null), {});
  assert.equal(m.isoDatePrefixValid('2026-02-28'), true);
  assert.equal(m.isoDatePrefixValid('2026-02-31'), false);
  assert.equal(m.isoDatePrefixValid('2026-12-13T25:00:00'), false);
  assert.equal(m.isoDatePrefixValid('not-a-date'), true);
  assert.equal(m.achievementId('01'), 1);
  assert.equal(m.achievementId('medal_warrior'), 'medal_warrior');
  assert.equal(m.achievementId(''), null);
  assert.equal(m.achievementId(-5), null);
});
