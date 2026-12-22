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
  const stop = F.applyRolloutTelemetry(
    F.buildFlagsChannel({ rollout: { currentPct: 1, version: '2.3.3' } }),
    {
      currentPct: 1,
      newCrashClusterInstalls: 10,
      updateAttempts: 100,
      updateErrors: 0,
      hoursAtStage: 30,
      reportingInstalls: 100,
    },
  );
  assert.equal(stop.action, 'stop');
  // Остановка в 0 несёт полную привязку: версия из базового
  // документа, срок и причина авто-отката поставлены инструментом.
  assert.equal(stop.doc.rollout.version, '2.3.3');
  assert.ok(stop.doc.rollout.expiresAt);
  assert.ok(stop.doc.rollout.reason);
  assert.deepEqual(F.validateFlagsChannel(stop.doc), []);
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

/* P2 QC 22 Dec 2026 19:50 CET: договор flags.json один на
 * инструмент, валидатор и клиент. Seeded-мутации обязаны краснеть. */
const NOW232 = Date.parse('2026-12-22T19:50:00Z');

test('P2 19:50: собранная остановка сохраняет привязку и не гейтит чужую версию', () => {
  const doc = F.buildFlagsChannel({
    rollout: {
      currentPct: 0,
      version: '2.3.2',
      expiresAt: '2027-01-21T00:00:00Z',
      reason: 'rollout 2.3.2 остановлен владельцем',
    },
  });
  assert.equal(doc.rollout.version, '2.3.2');
  assert.equal(doc.rollout.expiresAt, '2027-01-21T00:00:00Z');
  assert.equal(doc.rollout.reason, 'rollout 2.3.2 остановлен владельцем');
  assert.deepEqual(F.validateFlagsChannel(doc), []);
  assert.equal(Automation.rolloutDecisionForTarget(doc.rollout, '2.3.2', NOW232).action, 'stop');
  assert.equal(Automation.rolloutDecisionForTarget(doc.rollout, '2.3.3', NOW232), null);
  // Seeded: потеря любого поля привязки — красная у валидатора, а
  // потеря version ещё и гейтит чужую версию у клиента (исходный баг).
  for (const k of ['version', 'expiresAt', 'reason']) {
    const seeded = JSON.parse(JSON.stringify(doc));
    delete seeded.rollout[k];
    assert.ok(
      F.validateFlagsChannel(seeded).some((p) => p.includes('rollout.' + k)),
      'валидатор не назвал потерю ' + k,
    );
  }
  const unbound = JSON.parse(JSON.stringify(doc));
  delete unbound.rollout.version;
  delete unbound.rollout.expiresAt;
  assert.equal(
    Automation.rolloutDecisionForTarget(unbound.rollout, '2.3.3', NOW232).action,
    'stop',
    'seeded без привязки обязан гейтить чужую версию — иначе детектор слеп',
  );
});

test('P2 19:50: битая привязка и неизвестные поля — ошибка сборки поименно', () => {
  const stop = { currentPct: 0, version: '2.3.2', expiresAt: '2027-01-21T00:00:00Z', reason: 'x' };
  assert.throws(() => F.buildFlagsChannel({ rollout: { ...stop, version: '2.3' } }), /version/);
  assert.throws(
    () => F.buildFlagsChannel({ rollout: { ...stop, expiresAt: '2027-02-30T00:00:00Z' } }),
    /expiresAt/,
  );
  assert.throws(() => F.buildFlagsChannel({ rollout: { ...stop, reason: '  ' } }), /reason/);
  assert.throws(() => F.buildFlagsChannel({ rollout: { currentPct: 0 } }), /без привязки/);
  assert.throws(
    () => F.buildFlagsChannel({ rollout: { currentPct: 100, versoin: '2.3.3' } }),
    /неизвестное поле rollout.*versoin/,
  );
  assert.throws(() => F.buildFlagsChannel({ rollout: {}, extra: 1 }), /неизвестное поле документа/);
  // Авто-откат в 0 без версии нигде не собирается молча.
  assert.throws(
    () =>
      F.applyRolloutTelemetry(F.buildFlagsChannel({}), {
        currentPct: 1,
        newCrashClusterInstalls: 10,
        updateAttempts: 100,
        updateErrors: 0,
        hoursAtStage: 30,
        reportingInstalls: 100,
      }),
    /без привязки: нет rollout\.version/,
  );
});

test('P2 19:50: живая старая форма красная поименно, форма открытия 2.3.3 зелёная', () => {
  // Форма живого канала 2.3.2 на момент находки: flags пуст, счётчиков нет.
  const liveOld = {
    version: 1,
    flags: {},
    rollout: {
      currentPct: 100,
      version: '2.3.2',
      reason: 'канал 2.3.2 открыт по приказу владельца',
    },
  };
  const problems = F.validateFlagsChannel(liveOld);
  assert.equal(problems.length, 10, problems.join('; '));
  for (const name of [
    'deltaUpdate',
    'crashDumpUpload',
    'popupModel3d',
    'widgetShape',
    'aiAdvice',
  ]) {
    assert.ok(
      problems.some((p) => p.includes(name)),
      name,
    );
  }
  for (const k of [
    'newCrashClusterInstalls',
    'updateAttempts',
    'updateErrors',
    'reportingInstalls',
    'hoursAtStage',
  ]) {
    assert.ok(
      problems.some((p) => p.includes('rollout.' + k)),
      k,
    );
  }
  // Каноническая форма открытия: реестр с умолчаниями клиента,
  // счётчики, currentPct/version/reason.
  const open233 = F.buildFlagsChannel({
    rollout: {
      currentPct: 100,
      version: '2.3.3',
      reason:
        'канал 2.3.3 открыт по приказу владельца 22 Dec 2026, пропуск гейта репутации только для 2.3.3',
    },
  });
  assert.deepEqual(F.validateFlagsChannel(open233), []);
  assert.equal(open233.flags.deltaUpdate.enabled, true);
  assert.equal(open233.flags.crashDumpUpload.enabled, false);
  assert.equal(open233.flags.popupModel3d.enabled, true);
  assert.equal(open233.flags.widgetShape.enabled, false);
  assert.equal(open233.flags.aiAdvice.enabled, true);
  assert.equal(
    Automation.rolloutDecisionForTarget(open233.rollout, '2.3.3', NOW232).action,
    'done',
  );
  assert.equal(Automation.rolloutDecisionForTarget(open233.rollout, '2.3.4', NOW232), null);
});
