'use strict';
/* flags-channel230.test.cjs — С14: flags.json из реестра, канарейка,
 * авто-откат. Известные значения, парсер приложения как оракул.
 * Запуск: node --test tools/flags-channel230.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const F = require('./flags-channel230.cjs');
const Automation = require('../automation-release.js');
const Stability = require('../stability.js');

test('С14: базовый flags.json = реестр, парсер приложения принимает', () => {
  const doc = F.buildFlagsChannel({});
  assert.equal(doc.version, 1);
  assert.equal(doc.rollout.currentPct, 1);
  for (const f of Automation.FEATURE_FLAG_REGISTRY) {
    assert.equal(doc.flags[f.name].enabled, f.defaultOn, f.name);
    assert.equal(
      Stability.evaluateFlag(Stability.parseFeatureFlags(JSON.stringify(doc)), f.name, 'seed'),
      f.defaultOn,
      f.name,
    );
  }
  assert.deepEqual(F.validateFlagsChannel(doc), []);
});

test('С14: чужой флаг и битый rollout — ошибка, не мёртвый канал', () => {
  assert.throws(() => F.buildFlagsChannel({ flags: { nope: true } }), /вне реестра/);
  assert.throws(
    () => F.buildFlagsChannel({ flags: { deltaUpdate: { enabled: true, rollout: 101 } } }),
    /вне 0\.\.100/,
  );
});

test('С14: нет телеметрии = hold, документ не растёт (ПА2 №243)', () => {
  const r = F.applyRolloutTelemetry(F.buildFlagsChannel({}), {});
  assert.equal(r.action, 'hold');
  assert.equal(r.stagingPercentage, 1);
  assert.ok(r.reasons.length > 0);
});

test('С14: здоровая ступень = advance 1->10, счётчики ступени сброшены', () => {
  const r = F.applyRolloutTelemetry(F.buildFlagsChannel({}), {
    currentPct: 1,
    newCrashClusterInstalls: 0,
    updateAttempts: 100,
    updateErrors: 1,
    hoursAtStage: 48,
    reportingInstalls: 200,
  });
  assert.equal(r.action, 'advance');
  assert.equal(r.stagingPercentage, 10);
  assert.equal(r.doc.rollout.currentPct, 10);
  assert.equal(r.doc.rollout.hoursAtStage, 0);
  assert.equal(r.doc.flags.deltaUpdate.enabled, true);
});

test('С14: краш-кластер = авто-откат 50->10 и kill сырых фич', () => {
  const base = F.buildFlagsChannel({ rollout: { currentPct: 50 } });
  const r = F.applyRolloutTelemetry(base, {
    currentPct: 50,
    newCrashClusterInstalls: 25,
    updateAttempts: 200,
    updateErrors: 2,
    hoursAtStage: 30,
    reportingInstalls: 300,
  });
  assert.equal(r.action, 'stop');
  assert.equal(r.stagingPercentage, 10);
  for (const name of F.ROLLBACK_KILLED_FLAGS) {
    assert.equal(r.doc.flags[name].enabled, false, name);
  }
  // Входной документ не мутирован, результат читается парсером приложения.
  assert.equal(base.flags.deltaUpdate.enabled, true);
  assert.deepEqual(F.validateFlagsChannel(r.doc), []);
});

test('С14: stop на первой ступени = 0, сам не воскресает', () => {
  const stop = F.applyRolloutTelemetry(F.buildFlagsChannel({}), {
    currentPct: 1,
    newCrashClusterInstalls: 10,
    updateAttempts: 100,
    updateErrors: 0,
    hoursAtStage: 30,
    reportingInstalls: 100,
  });
  assert.equal(stop.action, 'stop');
  assert.equal(stop.stagingPercentage, 0);
  const again = F.applyRolloutTelemetry(stop.doc, {
    currentPct: 0,
    newCrashClusterInstalls: 0,
    updateAttempts: 1000,
    updateErrors: 0,
    hoursAtStage: 100,
    reportingInstalls: 1000,
  });
  assert.equal(again.action, 'stop'); // CD-HB01: 0% — stop, не hold
  assert.equal(again.stagingPercentage, 0);
});

test('С14: CLI пишет локальный файл и честно published=false', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flags230-'));
  const out = path.join(dir, 'flags.json');
  const stdout = execFileSync(
    process.execPath,
    [path.join(__dirname, 'flags-channel230.cjs'), '--out', out],
    {
      encoding: 'utf8',
    },
  );
  const summary = JSON.parse(stdout);
  assert.equal(summary.published, false);
  assert.equal(summary.action, 'base');
  assert.deepEqual(F.validateFlagsChannel(JSON.parse(fs.readFileSync(out, 'utf8'))), []);
  fs.rmSync(dir, { recursive: true, force: true });
});
