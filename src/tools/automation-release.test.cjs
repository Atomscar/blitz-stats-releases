// automation-release.test.cjs — 2.3.0, распил порция 11:
// automation.js 823->572 (baseline 805 не поднят), §4–6 (канареечный
// rollout, kill-switch флаги, безопасный режим) + safeProp/deepFreeze
// вынесены дословно в automation-release.js (287) ради ratchet ≤600.
// Известные значения (golden снят до распила и совпал после),
// реэкспорт API automation.js (===), регистрация в упаковке/startup/
// catch-baseline, grandfathered automation убрана.
// Запуск: node --test tools/automation-release.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const R = require('../automation-release.js');
const A = require('../automation.js');

const READY = {
  hoursAtStage: 25,
  reportingInstalls: 80,
  newCrashClusterInstalls: 0,
  updateAttempts: 100,
  updateErrors: 1,
};

test('распил: константы rollout и флагов — известные значения', () => {
  assert.deepEqual(R.ROLLOUT_STAGES, [1, 10, 50, 100]);
  assert.equal(R.ROLLOUT_MIN_HOURS, 24);
  assert.equal(R.ROLLOUT_MIN_INSTALLS, 50);
  assert.equal(R.ROLLOUT_CRASH_CLUSTER_STOP, 10);
  assert.equal(R.ROLLOUT_UPDATE_ERROR_RATE_STOP, 0.05);
  assert.equal(R.ROLLOUT_UPDATE_MIN_ATTEMPTS, 20);
  assert.deepEqual(
    R.FEATURE_FLAG_REGISTRY.map((f) => [f.name, f.defaultOn]),
    [
      ['deltaUpdate', true],
      ['crashDumpUpload', false],
      ['popupModel3d', true],
      ['widgetShape', false],
      ['aiAdvice', true],
    ],
  );
  // LA20-230: дельта тоже молчит в safe mode (битый установщик из кэша
  // не повторяется после краш-лупа) — список шире исходного распила.
  assert.deepEqual(R.SAFE_MODE_DISABLED_FLAGS, [
    'deltaUpdate',
    'crashDumpUpload',
    'popupModel3d',
    'aiAdvice',
    'widgetShape',
  ]);
  assert.equal(Object.isFrozen(R), true);
  assert.equal(Object.isFrozen(R.FEATURE_FLAG_REGISTRY), true);
  assert.equal(Object.isFrozen(R.FEATURE_FLAG_REGISTRY[0]), true);
  assert.equal(Object.isFrozen(R.ROLLOUT_STAGES), true);
});

test('распил: rolloutDecision — известные значения ступеней/hold/stop', () => {
  assert.deepEqual(R.rolloutDecision({ currentPct: 1, ...READY }), {
    action: 'advance',
    currentPct: 1,
    nextPct: 10,
    reasons: [],
  });
  assert.deepEqual(R.rolloutDecision({ currentPct: 10, ...READY }), {
    action: 'advance',
    currentPct: 10,
    nextPct: 50,
    reasons: [],
  });
  assert.deepEqual(R.rolloutDecision({ currentPct: 50, ...READY }), {
    action: 'advance',
    currentPct: 50,
    nextPct: 100,
    reasons: [],
  });
  assert.deepEqual(R.rolloutDecision({ currentPct: 100, ...READY }), {
    action: 'done',
    currentPct: 100,
    nextPct: 100,
    reasons: [],
  });
  assert.deepEqual(R.rolloutDecision({ currentPct: 0, ...READY }), {
    action: 'stop', // CD-HB01
    currentPct: 0,
    nextPct: 0,
    reasons: ['rollout остановлен (0%): автоматический подъём запрещён, включение вручную'],
  });
  assert.equal(R.rolloutDecision({ currentPct: 5, ...READY }).action, 'hold');
  assert.equal(R.rolloutDecision({ currentPct: 10 }).action, 'hold');
  assert.equal(R.rolloutDecision(null).action, 'hold');
  const stop = R.rolloutDecision({ currentPct: 10, ...READY, newCrashClusterInstalls: 10 });
  assert.equal(stop.action, 'stop');
  assert.equal(stop.nextPct, 1);
  const stopFirst = R.rolloutDecision({ currentPct: 1, ...READY, newCrashClusterInstalls: 25 });
  assert.equal(stopFirst.action, 'stop');
  assert.equal(stopFirst.nextPct, 0);
  assert.equal(R.rolloutDecision({ currentPct: 50, ...READY, updateErrors: 6 }).action, 'stop');
  assert.equal(
    R.rolloutDecision({ currentPct: 10, ...READY, reportingInstalls: 50.5 }).action,
    'hold',
  );
});

test('распил: safeModePlan и хелперы — известные значения', () => {
  assert.deepEqual(R.safeModePlan({}), { active: false, actions: [], userText: '' });
  assert.deepEqual(R.safeModePlan({ unstableBoots: 1 }), {
    active: false,
    actions: [],
    userText: '',
  });
  const crash = R.safeModePlan({ unstableBoots: 3 });
  assert.equal(crash.active, true);
  assert.deepEqual(crash.disabledFlags, [
    'deltaUpdate',
    'crashDumpUpload',
    'popupModel3d',
    'aiAdvice',
    'widgetShape',
  ]);
  assert.match(crash.userText, /^Приложение несколько раз падало при запуске/);
  const manual = R.safeModePlan({ autoSafeMode: ' TRUE ' });
  assert.equal(manual.active, true);
  assert.match(manual.userText, /^Включён безопасный режим: /);
  assert.equal(R.safeModePlan({ unstableBoots: '3' }).active, false);
  assert.equal(R.safeModePlan({ unstableBoots: 3.5 }).active, false);
  const evil = {};
  Object.defineProperty(evil, 'unstableBoots', {
    get() {
      throw new Error('g');
    },
  });
  assert.equal(R.safeModePlan(evil).active, false);
  assert.equal(R.safeProp({ a: 7 }, 'a'), 7);
  assert.equal(R.safeProp(evil, 'unstableBoots'), undefined);
  const nested = { a: { b: 1 } };
  assert.equal(R.deepFreeze(nested), nested);
  assert.equal(Object.isFrozen(nested), true);
  assert.equal(Object.isFrozen(nested.a), true);
});

test('распил: API automation прежний, реэкспорт ===, хелперы не в API', () => {
  assert.deepEqual(Object.keys(A), [
    'SIGNATURE_SCREENS',
    'normalizeScreen',
    'errorSignature',
    'signatureSuffix',
    'INCIDENT_CLASSES',
    'INCIDENT_TEXT',
    'classifyIncident',
    'CHECK_CLASS',
    'CLASS_SEVERITY',
    'triageDiagnostics',
    'ROLLOUT_STAGES',
    'ROLLOUT_MIN_HOURS',
    'ROLLOUT_MIN_INSTALLS',
    'ROLLOUT_CRASH_CLUSTER_STOP',
    'ROLLOUT_UPDATE_ERROR_RATE_STOP',
    'ROLLOUT_UPDATE_MIN_ATTEMPTS',
    'rolloutDecision',
    'rolloutDecisionForTarget',
    'ROLLOUT_STATE_TTL_MS',
    'FEATURE_FLAG_REGISTRY',
    'SAFE_MODE_DISABLED_FLAGS',
    'safeModePlan',
    'RECOVERY_TEXT',
    'recoveryNotice',
    'dataStatusText',
    'KNOWN_INCIDENTS',
  ]);
  for (const k of [
    'ROLLOUT_STAGES',
    'ROLLOUT_MIN_HOURS',
    'ROLLOUT_MIN_INSTALLS',
    'ROLLOUT_CRASH_CLUSTER_STOP',
    'ROLLOUT_UPDATE_ERROR_RATE_STOP',
    'ROLLOUT_UPDATE_MIN_ATTEMPTS',
    'rolloutDecision',
    'rolloutDecisionForTarget',
    'ROLLOUT_STATE_TTL_MS',
    'FEATURE_FLAG_REGISTRY',
    'SAFE_MODE_DISABLED_FLAGS',
    'safeModePlan',
  ]) {
    assert.equal(A[k], R[k], k);
  }
  assert.equal('safeProp' in A, false);
  assert.equal('deepFreeze' in A, false);
  assert.equal(Object.isFrozen(A), true);
});

test('распил: регистрация в упаковке и ratchet ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('automation-release.js'), true);
  assert.ok(
    pkg.build.files.indexOf('automation-release.js') < pkg.build.files.indexOf('automation.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('automation-release.js'), true);
  assert.ok(ordering.indexOf('automation-release.js') < ordering.indexOf('automation.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'automation-release.js'"), true);
  assert.ok(startup.indexOf("'automation-release.js'") < startup.indexOf("'automation.js'"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['automation-release.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('automation.js' in ratchet.grandfathered) || ratchet.grandfathered['automation.js'] > 600,
    'grandfathered только для >600: automation.js',
  ); // фаза32: cap в baseline
  for (const f of ['automation.js', 'automation-release.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines);
  }
});
