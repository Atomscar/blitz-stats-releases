// Blitz Stats — фронт A расширенного поиска дефектов 2.3.0 (desktop,
// buyer audit, свежий store): расхождения UI ↔ main в опциях и
// валидации. Период 60 дней/год был разрешён main и считался в
// динамике, но недостижим из UI и падал в карьерные итоги;
// однодневный свой период отклонял renderer при разрешённом main;
// процентная цель >100 сохранялась без валидации; пустой час
// автосброса превращался в полночь; инверсия порогов цветов молча
// заменялась дефолтом при показанных пользователю значениях.
// Запуск: node --test tools/front-a-desktop230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core2 = requireHere('../main-core2-230.js');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');

test('период: UI предлагает все значения, которые принимает main', () => {
  const allow = main.match(/set-period'[^[]*\[([^\]]+)\]/)[1];
  const values = [...allow.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(values.includes('days60') && values.includes('year'));
  for (const v of values) {
    assert.ok(html.includes(`['${v}',`), `в UI нет опции периода ${v}`);
  }
});

test('период: 60 дней и год показывают динамику, а не карьеру', () => {
  assert.match(html, /S\.period==='days60'/);
  assert.match(html, /dyn\.days60/);
  assert.match(html, /dyn\.year/);
});

test('свой период: один день законен в renderer, как в main', () => {
  assert.ok(!/from>=to/.test(html), 'renderer отклоняет from===to');
  assert.match(main, /from > to/);
});

test('normalizeGoal: невозможные цели отклоняются', () => {
  assert.equal(Core2.normalizeGoal({ id: 'g', metric: 'winrate', target: 150, title: 'x' }), null);
  assert.equal(
    Core2.normalizeGoal({ id: 'g', metric: 'survival', target: 100.1, title: 'x' }),
    null,
  );
  assert.equal(Core2.normalizeGoal({ id: 'g', metric: 'battles', target: 2.5, title: 'x' }), null);
  assert.equal(
    Core2.normalizeGoal({ id: 'g', metric: 'avgDamage', target: 1e21, title: 'x' }),
    null,
  );
  assert.equal(Core2.normalizeGoal({ id: 'g', metric: 'hack', target: 10, title: 'x' }), null);
  assert.equal(Core2.normalizeGoal({ id: 'g', metric: 'winrate', target: '62', title: 'x' }), null);
  assert.equal(Core2.normalizeGoal(null), null);
});

test('normalizeGoal: честные цели принимаются как есть', () => {
  assert.deepEqual(
    Core2.normalizeGoal({ id: 'g1', metric: 'winrate', target: 62, title: 'Винрейт 62%' }),
    { id: 'g1', metric: 'winrate', target: 62, title: 'Винрейт 62%' },
  );
  assert.ok(Core2.normalizeGoal({ id: 'g2', metric: 'battles', target: 500, title: 'Бои 500' }));
  assert.ok(
    Core2.normalizeGoal({ id: 'g3', metric: 'avgDamage', target: 2200, title: 'Урон 2200' }),
  );
  assert.ok(
    Core2.normalizeGoal({ id: 'g4', metric: 'accuracy', target: 100, title: 'Точность 100%' }),
  );
});

test('save-goal в main валидирует через normalizeGoal', () => {
  assert.match(main, /const g = normalizeGoal\(g0\); if \(!g\) return false;/);
});

test('час автосброса: пустое поле не превращается в полночь', () => {
  assert.ok(!/sessionAutoResetHour:Number\(t\.value\)/.test(html));
  assert.match(html, /Час автосброса — целое число от 0 до 23/);
});

test('пороги цветов: инверсия отклоняется с откатом и объяснением', () => {
  assert.match(html, /Пороги должны строго убывать/);
});
