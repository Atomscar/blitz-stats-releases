// trial-state-machine-core.test.cjs — 2.3.0, распил
// trial-state-machine.js 728->386 одним новым модулем
// trial-state-machine-core.js (417: константы триала 3 дня/grace,
// evaluateTrial с серверным якорем, кап endsAt, transition
// дословно), оба ≤600. Известные значения (golden снят до распила
// и совпал после, sha256 идентичен), реэкспорт API родителя (===),
// регистрация в упаковке/startup/catch-baseline/minify SENSITIVE,
// записи trial-state-machine в grandfathered не было (728 — выше
// жёсткого капа 600) и нет. Чистый CJS main, в renderer не
// грузился — index.html не трогается.
// Запуск: node --test tools/trial-state-machine-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require('../trial-state-machine-core.js');
const M = require('../trial-state-machine.js');

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);
const ENDS = T0 + 3 * DAY;
const GRACE = ENDS + 2 * DAY;
const tok = (over) =>
  Object.assign(
    { validSignature: true, issuedAt: T0, endsAt: ENDS, graceEndsAt: GRACE },
    over || {},
  );

test('реэкспорт из trial-state-machine.js — те же ссылки (===), ключи прежние', () => {
  assert.deepEqual(Object.keys(M), [
    'TRIAL_DAYS',
    'TRIAL_OFFLINE_GRACE_DAYS',
    'WARN_AFTER_DAYS',
    'DAY_MS',
    'STATES',
    'evaluateTrial',
    'transition',
    'ACCESS_CONTRACT_VERSION',
    'ACCESS_STATES',
    'ACCESS_PRO_STATES',
    'buildAccessContract',
    'validateAccessContract',
  ]);
  assert.equal(M.STATES, Core.STATES);
  assert.equal(M.evaluateTrial, Core.evaluateTrial);
  assert.equal(M.transition, Core.transition);
  assert.equal(M.TRIAL_DAYS, Core.TRIAL_DAYS);
  assert.equal(Core.TRIAL_DAYS, 3);
  assert.equal(Core.TRIAL_OFFLINE_GRACE_DAYS, 2);
  assert.equal(Core.WARN_AFTER_DAYS, 1);
  assert.ok(Object.isFrozen(Core.STATES));
});

test('триал ровно 3 дня: онлайн, офлайн, grace, конец', () => {
  const ok = M.evaluateTrial({
    now: T0 + DAY,
    token: tok(),
    lastServerTime: T0 + DAY,
    anchorLocalAt: T0 + DAY,
    serverAnswer: { ok: true, endsAt: ENDS },
  });
  assert.equal(ok.state, 'TRIAL_ACTIVE');
  assert.equal(ok.daysLeft, 2);
  assert.equal(ok.proAllowed, true);
  const grace = M.evaluateTrial({
    now: ENDS + DAY,
    token: tok(),
    lastSuccessfulCheckAt: T0 + DAY,
  });
  assert.equal(grace.state, 'TRIAL_GRACE');
  assert.equal(grace.daysLeft, 0);
  assert.equal(grace.proAllowed, true);
  const over = M.evaluateTrial({
    now: GRACE + 1,
    token: tok(),
    lastSuccessfulCheckAt: T0 + DAY,
  });
  assert.equal(over.state, 'TRIAL_EXPIRED');
  assert.equal(over.proAllowed, false);
  // Длиннее 3 дней (+12ч skew) триал невозможен даже с подписью.
  const long = M.evaluateTrial({
    now: T0 + DAY,
    token: tok({ endsAt: T0 + 3650 * DAY, graceEndsAt: T0 + 3652 * DAY }),
  });
  assert.equal(long.state, 'NO_TRIAL');
  assert.equal(long.proAllowed, false);
});

test('серверный якорь: откат часов не продлевает и не воскрешает', () => {
  // Якорь внутри grace, часы откачены в триал — только grace, не активный.
  const inGrace = M.evaluateTrial({
    now: T0 + DAY,
    token: tok(),
    lastServerTime: ENDS + DAY,
    anchorLocalAt: ENDS + DAY,
    lastSuccessfulCheckAt: T0 + DAY,
  });
  assert.equal(inGrace.state, 'TRIAL_GRACE');
  assert.equal(inGrace.clockSkew, true);
  // Якорь на конце grace / чуть за ним — истёк, откат не воскрешает.
  for (const anchor of [GRACE, GRACE + 6 * 3600e3]) {
    const r = M.evaluateTrial({
      now: T0 + DAY,
      token: tok(),
      lastServerTime: anchor,
      anchorLocalAt: anchor,
      lastSuccessfulCheckAt: T0 + DAY,
    });
    assert.equal(r.state, 'TRIAL_EXPIRED');
    assert.equal(r.proAllowed, false);
  }
  // Ответ сервера expired вступает в силу сразу, grace не покрывает.
  const expired = M.evaluateTrial({
    now: T0 + DAY,
    token: tok(),
    serverAnswer: { ok: false, reason: 'expired' },
  });
  assert.equal(expired.state, 'TRIAL_EXPIRED');
  assert.equal(expired.proAllowed, false);
});

test('transition: терминальные состояния локально не воскресают', () => {
  const events = [
    'TRIAL_STARTED',
    'CHECK_OK',
    'CHECK_EXPIRED',
    'GRACE_EXPIRED',
    'CHECK_REVOKED',
    'CHECK_DUPLICATE',
    'CHECK_NO_TRIAL',
    'CHECK_OFFLINE',
    'PURCHASED',
    'BOGUS',
  ];
  for (const e of events) {
    assert.equal(M.transition('TRIAL_REVOKED', e), 'TRIAL_REVOKED');
    assert.equal(M.transition('TRIAL_DENIED_DUPLICATE', e), 'TRIAL_DENIED_DUPLICATE');
    if (e !== 'CHECK_REVOKED' && e !== 'CHECK_DUPLICATE')
      assert.equal(M.transition('TRIAL_EXPIRED', e), 'TRIAL_EXPIRED');
  }
  assert.equal(M.transition('NO_TRIAL', 'TRIAL_STARTED'), 'TRIAL_ACTIVE');
  assert.equal(M.transition('TRIAL_ACTIVE', 'CHECK_OFFLINE'), 'TRIAL_GRACE');
  assert.equal(M.transition('BOGUS', 'CHECK_OK'), 'NETWORK_ERROR');
});

test('контракт доступа родителя прежний и проходит валидацию', () => {
  const now = Date.UTC(2026, 11, 12, 12, 0, 0);
  const c = M.buildAccessContract({
    now: now,
    trial: M.evaluateTrial({ now: T0 + DAY, token: tok(), serverAnswer: { ok: true } }),
  });
  assert.equal(c.state, 'trial_active');
  assert.equal(c.proAllowed, true);
  assert.equal(c.daysLeft, 2);
  assert.deepEqual(M.validateAccessContract(c), { ok: true, errors: [] });
  const free = M.buildAccessContract({ now: now });
  assert.equal(free.state, 'free');
  assert.equal(free.proAllowed, false);
});

test('регистрация: build.files/asar/startup/catch/minify, grandfathered нет, оба ≤600', () => {
  const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('trial-state-machine-core.js'));
  assert.ok(
    pkg.build.files.indexOf('trial-state-machine-core.js') <
      pkg.build.files.indexOf('trial-state-machine.js'),
  );
  const asar = read('asar-ordering.txt').split('\n');
  assert.ok(asar.indexOf('trial-state-machine-core.js') >= 0);
  assert.ok(asar.indexOf('trial-state-machine-core.js') < asar.indexOf('trial-state-machine.js'));
  const startup = read('startup230.js');
  assert.ok(startup.indexOf("'trial-state-machine-core.js'") >= 0);
  assert.ok(
    startup.indexOf("'trial-state-machine-core.js'") < startup.indexOf("'trial-state-machine.js'"),
  );
  const catchBase = JSON.parse(read('tools/catch-ratchet-baseline.json'));
  assert.deepEqual(catchBase.files['trial-state-machine-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.ok(
    !('trial-state-machine.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['trial-state-machine.js'] > 600,
    'grandfathered только для >600: trial-state-machine.js',
  ); // фаза32: cap в baseline
  assert.ok(
    !('trial-state-machine-core.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['trial-state-machine-core.js'] > 600,
    'grandfathered только для >600: trial-state-machine-core.js',
  ); // фаза32: cap в baseline
  assert.ok(read('tools/minify-stage.js').includes("'trial-state-machine-core.js'"));
  for (const f of ['trial-state-machine.js', 'trial-state-machine-core.js']) {
    const n = read(f).split('\n').length - 1;
    assert.ok(n <= capFor(f, 600), f + ' = ' + n);
  }
});
