// section-a3-core.test.cjs — 2.3.0, распил порция 19:
// section-a3.js 1028->568 одним новым модулем
// section-a3-core.js (502: строгие хелперы + п.47 полосы
// ТТХ/п.48 DPM-пикабу-пробитие/п.49 среднее по уровню +
// схемы и хелперы сторожа п.50 дословно), оба ≤600,
// второй не нужен. Известные значения (golden снят до
// распила и совпал после), реэкспорт API section-a3
// (===, порядок ключей прежний), регистрация в
// упаковке/startup/catch-baseline, grandfathered
// section-a3 убрана. Чистый CJS main, не UMD/renderer и
// не подпись/ключи — index.html и minify SENSITIVE не
// трогаются.
// Запуск: node --test tools/section-a3-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../section-a3-core.js');
const A = require('../section-a3.js');

function fakeSpecs() {
  const tanks = {};
  for (let i = 0; i < 10; i++) {
    tanks[100 + i] = [1000 + i * 100, 50, 250, 300, 200, 10 - i, 1800, 0, 1, 0, 10, 0];
  }
  tanks[999] = [500, 40, 200, 100, 100, 5, 1200, 0, 1, 0, 5, 0];
  return { tanks: tanks };
}
function fakeAverages() {
  const data = {};
  for (let i = 0; i < 10; i++) {
    data[100 + i] = {
      mu: {
        b: 100 + i * 10,
        w: 50 + i * 5,
        d: 150000 + i * 10000,
        f: 100 + i * 10,
        x: 50000 + i * 1000,
        s: 40 + i * 4,
      },
    };
  }
  return { time: '2026-12-01T00:00:00Z', data: data };
}

test('п.47 полосы: известные значения, честный null без данных', () => {
  const mid = C.distributionBands(fakeSpecs(), 104);
  assert.equal(mid.peersTotal, 10);
  const hp = mid.bands.find((b) => b.key === 'hp');
  assert.equal(hp.min, 1000);
  assert.equal(hp.max, 1900);
  assert.equal(hp.p50, 1450);
  const top = C.distributionBands(fakeSpecs(), 109);
  assert.equal(top.bands.find((b) => b.key === 'hp').markerPct, 100);
  assert.equal(C.distributionBands(fakeSpecs(), 999), null);
  assert.equal(C.distributionBands(null, 1), null);
  assert.equal(C.BAND_MIN_PEERS, 8);
});

test('п.48 пробитие/пикабу/пушка против брони: известные значения', () => {
  assert.equal(C.penChance({ penetration: 200, armor: 200 }).chancePct, 50);
  assert.equal(C.penChance({ penetration: 200, armor: 140 }).chancePct, 100);
  assert.equal(C.penChance({ penetration: 300, armor: 50, angleDeg: 75 }).chancePct, 0);
  assert.equal(C.penChance({ penetration: null, armor: 100 }), null);
  assert.equal(C.penChance({ penetration: '200', armor: 200 }), null);
  const p = C.peekaboo({ damage: 460, reload: 12.4, dpm: 2226, windowSec: 10, targetHp: 2550 });
  assert.equal(p.shotsInWindow, 1);
  assert.equal(p.burstInWindow, 460);
  const g = C.gunVsArmor(fakeSpecs(), 104, 200);
  assert.equal(g.penVsFront.chancePct, 50);
  assert.equal(g.penVsFront30.chancePct, 29);
  assert.equal(C.gunVsArmor(fakeSpecs(), 9999, 200), null);
  // Конфликт KM15 vs CY23/HX07 (группа E): абсурдный HP не даёт ни
  // Infinity, ни молча заниженные секунды, ни null без объяснения —
  // сатурация на 1e12 с явной нотой «нижняя граница» в note.
  const absurd = C.peekaboo({ damage: 300, reload: 10, targetHp: 1e308 });
  assert.ok(absurd && Number.isFinite(absurd.secondsToKill));
  assert.match(absurd.note, /нижняя граница/);
  const huge = C.peekaboo({ damage: 100, reload: 10, targetHp: 1e12, windowSec: 1e308 });
  assert.ok(Number.isFinite(huge.shotsInWindow) && huge.shotsInWindow <= 100000);
  assert.ok(huge.secondsToKill > 1e9);
  assert.match(huge.note, /Окно ограничено сутками/);
  assert.deepEqual(C.SHELL_NORM_DEG, { ap: 5, apcr: 2, heat: 0 });
  assert.equal(Object.isFrozen(C.SHELL_NORM_DEG), true);
});

test('п.49 среднее по уровню: известные значения, дата честная', () => {
  const one = C.tankAverage(fakeAverages(), 104);
  assert.equal(one.battles, 140);
  assert.equal(one.winrate, 50);
  assert.equal(one.avgFrags, 1);
  const tier = C.tierAverage(fakeSpecs(), fakeAverages(), 104);
  assert.equal(tier.tier, 10);
  assert.equal(tier.tanks, 10);
  assert.equal(tier.tank.avgDamage, 1357);
  assert.equal(tier.level.avgDamage, 1345);
  assert.equal(tier.sourceDate, '2026-12-01');
  assert.equal(C.tankAverage(null, 104), null);
  assert.equal(C.tierAverage(fakeSpecs(), null, 104), null);
});

test('п.50 схемы/хелперы ядра + проверка в родителе', () => {
  assert.equal(C.getPath({ a: { b: 7 } }, 'a.b'), 7);
  assert.equal(C.getPath({ a: null }, 'a.b'), undefined);
  assert.equal(C.typeOk(1, 'number'), true);
  assert.equal(C.typeOk([], 'object'), false);
  assert.equal(C.fnv1a(''), '811c9dc5');
  assert.deepEqual(Object.keys(C.WG_FIELD_SCHEMAS), [
    'account/info',
    'tanks/stats',
    'encyclopedia/vehicles',
    'encyclopedia/info',
  ]);
  const acc = {
    nickname: 'N',
    statistics: {
      all: {
        battles: 10,
        wins: 5,
        damage_dealt: 1000,
        survived_battles: 4,
        xp: 100,
        shots: 10,
        hits: 8,
        frags: 3,
      },
      rating: { battles: 2, wins: 1 },
    },
    updated_at: 1,
    last_battle_time: 2,
  };
  assert.equal(
    A.checkWgPayload('account/info', { status: 'ok', data: { 42: acc } }, 42).status,
    'ok',
  );
  assert.equal(A.checkWgPayload('nope', { status: 'ok', data: {} }, 1), null);
  assert.equal(A.wgFieldCheckSummary([]), null);
});

test('реэкспорт API section-a3 === ядру, порядок ключей прежний, геттеры — копии', () => {
  for (const k of [
    'BAND_MIN_PEERS',
    'distributionBands',
    'SHELL_NORM_DEG',
    'effectiveArmor',
    'penChance',
    'peekaboo',
    'gunVsArmor',
    'tankAverage',
    'tierAverage',
  ]) {
    assert.equal(A[k], C[k], k);
  }
  assert.deepEqual(Object.keys(A), [
    'BAND_MIN_PEERS',
    'distributionBands',
    'SHELL_NORM_DEG',
    'effectiveArmor',
    'penChance',
    'peekaboo',
    'gunVsArmor',
    'tankAverage',
    'tierAverage',
    'checkWgPayload',
    'wgFieldCheckSummary',
    'ANALYTICS_EVENTS',
    'ANALYTICS_QUEUE_MAX',
    'ANALYTICS_TTL_MS',
    'ANALYTICS_DEFAULT_HOST',
    'sanitizeAnalyticsProps',
    'createAnalyticsClient',
    'BAND_FIELDS',
    'WG_FIELD_SCHEMAS',
  ]);
  const bf = A.BAND_FIELDS;
  bf[0].label = 'X';
  assert.notEqual(A.BAND_FIELDS[0].label, 'X');
  const ws = A.WG_FIELD_SCHEMAS;
  ws['account/info'].critical.length = 0;
  assert.ok(A.WG_FIELD_SCHEMAS['account/info'].critical.length > 0);
});

test('регистрация: build.files/asar/startup/catch, grandfathered убрана, оба ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('section-a3-core.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a3-core.js') < pkg.build.files.indexOf('section-a3.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a3-core.js'), true);
  assert.ok(ordering.indexOf('section-a3-core.js') < ordering.indexOf('section-a3.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a3-core.js'"), true);
  assert.ok(startup.indexOf("'section-a3-core.js'") < startup.indexOf("'section-a3.js'"));
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a3-core.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a3-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('section-a3.js' in ratchet.grandfathered) || ratchet.grandfathered['section-a3.js'] > 600,
    'grandfathered только для >600: section-a3.js',
  ); // фаза32: cap в baseline
  for (const f of ['section-a3.js', 'section-a3-core.js']) {
    const text = fs.readFileSync(path.join(SRC, f), 'utf8');
    const lines = text.split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines + ' строк');
  }
});
