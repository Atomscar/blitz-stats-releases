// obs-alerts.test.cjs — 2.3.0, распил порция 5: чистая часть
// OBS-оверлея (алерты рекордов/серий) вынесена из obs-overlay.js
// (681->466) в obs-alerts.js ради ratchet ≤600. Известные значения
// (golden снят до распила), реэкспорт API obs-overlay и регистрация
// модуля в упаковке.
// Запуск: node --test tools/obs-alerts.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const A = require('../obs-alerts.js');
const O = require('../obs-overlay.js');

test('распил: streamAlerts — рекорд урона/фрагов и серия, известные значения', () => {
  const rows = [
    { id: 'a', win: true, damage: 1000, frags: 1, tankName: 'IS-7', at: '2026-12-13T10:00:00Z' },
    { id: 'b', win: true, damage: 1200, frags: 2, tankName: 'IS-7', at: '2026-12-13T10:10:00Z' },
    { id: 'c', win: true, damage: 2500, frags: 5, tankName: 'E 75', at: '2026-12-13T10:20:00Z' },
  ];
  const alerts = A.streamAlerts(rows, { careerAvgDamage: 1000, sessionKey: 's1' });
  assert.deepEqual(
    alerts.map((x) => [x.type, x.priority, x.value]),
    [
      ['record', 90, 2500],
      ['record', 85, 5],
      ['winstreak', 70, 3],
    ],
  );
  // Ф31: sessionKey хэшируется sha256/16 (DH2310D16-ZKF03), середина длинного ключа не теряется.
  assert.equal(alerts[0].key, 'record-damage@e8bc163c82eee187:d9c3e837:2500');
  assert.equal(alerts[2].title, 'Серия побед: 3 подряд!');
  assert.deepEqual(A.streamAlerts([], {}), []);
  assert.deepEqual(A.streamAlerts(null, null), []);
});

test('распил: веха 10 боёв, конфликт win/result, дедуп по id, ничья рвёт серию', () => {
  const milestone = A.streamAlerts(
    Array.from({ length: 10 }, (_, i) => ({
      id: 'm' + i,
      win: i < 7,
      damage: 100,
      frags: 0,
      at: i + 1,
    })),
    {},
  );
  assert.deepEqual(
    milestone.map((x) => [x.type, x.value, x.text]),
    [['milestone', 10, 'Винрейт 70%']],
  );
  // win:'false' при result:'win' — конфликт: бой неизвестен, не рекорд.
  assert.deepEqual(
    A.streamAlerts([{ id: 'x', win: 'false', result: 'win', damage: 9999, frags: 9, at: 1 }], {}),
    [],
  );
  // Копия боя по id — один бой; ничья между победами рвёт серию.
  assert.deepEqual(
    A.streamAlerts(
      [
        { id: 'd', win: true, damage: 100, frags: 0, at: 1 },
        { id: 'd', win: true, damage: 100, frags: 0, at: 2 },
        { id: 'e', result: 'draw', damage: 100, frags: 0, at: 3 },
        { id: 'f', win: true, damage: 100, frags: 0, at: 4 },
        { id: 'g', win: true, damage: 100, frags: 0, at: 5 },
      ],
      {},
    ),
    [],
  );
});

test('распил: resultConflict/battleIdKey/freshAlerts — известные значения', () => {
  assert.deepEqual(
    [
      A.resultConflict(true, 'loss'),
      A.resultConflict(true, 'win'),
      A.resultConflict('false', 'win'),
      A.resultConflict(null, 'win'),
      A.resultConflict(true, 'draw'),
    ],
    [true, false, true, false, true],
  );
  assert.deepEqual(
    [
      A.battleIdKey(' x '),
      A.battleIdKey(42),
      A.battleIdKey({}),
      A.battleIdKey(''),
      A.battleIdKey(NaN),
    ],
    ['x', '42', null, null, null], // JB09-230: battleIdKey trim,
  );
  assert.deepEqual(A.freshAlerts([{ key: 'k1' }, { key: 'k1' }, { key: 'k2' }], ['k2']), [
    { key: 'k1' },
  ]);
  assert.deepEqual(A.freshAlerts([{ key: 'a' }, { key: 'b' }], new Set(['a'])), [{ key: 'b' }]);
  assert.deepEqual(A.freshAlerts([{ key: 'a' }], 'a'), []);
  assert.deepEqual(A.freshAlerts(null, null), []);
});

test('распил: API obs-overlay прежний, реэкспорт — те же функции', () => {
  assert.equal(O.streamAlerts, A.streamAlerts);
  assert.equal(O.freshAlerts, A.freshAlerts);
  assert.deepEqual(Object.keys(O).sort(), [
    'CARD_H',
    'CARD_W',
    'battleCardData',
    'createObsOverlay',
    'freshAlerts',
    'generateToken',
    'hostAllowed',
    'isStrongToken',
    'pickBattleCardBattle', // фаза31: экспорт используется продуктом, список ключей обновлён
    'renderBattleCardSvg',
    'renderObsHtml',
    'sanitizeObsState',
    'streamAlerts',
    'strictNum',
    'tokenOk',
  ]);
  assert.deepEqual([O.CARD_W, O.CARD_H], [1200, 630]);
});

test('распил: оба модуля ≤600, новый в build.files и asar-ordering', () => {
  const lines = (name) => fs.readFileSync(path.join(SRC, name), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('obs-overlay.js') <= capFor('obs-overlay.js', 600),
    'obs-overlay ' + lines('obs-overlay.js'),
  );
  assert.ok(
    lines('obs-alerts.js') <= capFor('obs-alerts.js', 600),
    'obs-alerts ' + lines('obs-alerts.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('obs-alerts.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('obs-alerts.js'), 'нет в asar-ordering');
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'obs-alerts.js'"), 'нет в ASAR_ORDERING startup230');
  const baseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.grandfathered['obs-overlay.js'] === undefined ||
      baseline.grandfathered['obs-overlay.js'] > 600,
    'grandfathered только для >600: obs-overlay.js',
  ); // фаза32
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['obs-alerts.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
});

test('группа A 2.3.0: JB11b ключ 0 живёт, объект-ключ отклоняется', () => {
  assert.equal(A.freshAlerts([{ key: 0 }], []).length, 1);
  assert.equal(A.freshAlerts([{ key: { a: 1 } }], []).length, 0);
  assert.equal(A.freshAlerts([{ key: 1 }, { key: '1' }], []).length, 1);
});
