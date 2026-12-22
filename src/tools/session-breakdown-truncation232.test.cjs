// session-breakdown-truncation232.test.cjs — QC 22 Dec 2026 13:44 CET:
// карточка «Статистика сессии подробно» молча резала разбивку карт и
// режимов до 30 групп без подписи «показано из всего», а флаг усечения
// входа больше 10000 строк и итог записей производителя не читала.
// Запуск: node --test tools/session-breakdown-truncation232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const VIEW = path.join(__dirname, '..', 'renderer', 'stats230-view.js');
const { stats230Html } = require(VIEW);

const groups = (prefix, n) =>
  Array.from({ length: n }, (_, i) => ({
    name: prefix + (i + 1),
    battles: 35 - i,
    winrate: 50,
    knownOutcomes: 35 - i,
    damageKnown: 35 - i,
    avgDamage: 1000,
  }));
const card = (mm) => stats230Html({ mapsModes: mm });

test('232 карты: 35 групп — 30 строк и подпись показано из всего', () => {
  const h = card({ maps: { groups: groups('Карта', 35) }, modes: { groups: [] } });
  assert.ok(h.includes('Карта30:'), 'тридцатая группа показана');
  assert.ok(!h.includes('Карта31:'), 'тридцать первая не показана');
  assert.match(h, /показано 30 из 35 групп/);
  assert.match(h, /остальные 5 групп не показаны/);
});

test('232 режимы: тот же кап назван поименно', () => {
  const h = card({ maps: { groups: [] }, modes: { groups: groups('Режим', 33) } });
  assert.match(h, /Режимы сессии<\/b> \(показано 30 из 33 групп, остальные 3 группы не показаны\)/);
});

test('232 ровно 30 групп — подписи усечения нет', () => {
  const h = card({ maps: { groups: groups('Карта', 30) }, modes: { groups: [] } });
  assert.ok(!h.includes('показано'), 'ложного усечения нет');
});

test('232 флаг усечения входа и итог записей названы', () => {
  const h = card({
    maps: { groups: groups('Карта', 2), total: 12345, truncated: true },
    modes: { groups: [], total: 12345, truncated: true },
    total: 12345,
    truncated: true,
  });
  assert.match(h, /посчитана по 10.000 записям из 12.345/);
  assert.match(h, /вход усечён/);
});

test('232 без усечения входа фразы нет', () => {
  const h = card({
    maps: { groups: groups('Карта', 2), total: 40, truncated: false },
    modes: { groups: [], total: 40, truncated: false },
    total: 40,
    truncated: false,
  });
  assert.ok(!h.includes('вход усечён'));
});

test('232 seeded: снятие подписей краснеет поименно', () => {
  const src = fs.readFileSync(VIEW, 'utf8');
  const load = (s) => {
    const m = new Module(VIEW + '.seeded');
    m.filename = VIEW;
    m.paths = Module._nodeModulePaths(path.dirname(VIEW));
    m._compile(s, VIEW);
    return m.exports.stats230Html;
  };
  const mm = {
    maps: { groups: groups('Карта', 35), total: 12345, truncated: true },
    modes: { groups: [] },
    total: 12345,
    truncated: true,
  };
  const noCapNote = load(src.replace("' (показано '", "' ('"));
  assert.ok(!/показано 30 из 35/.test(noCapNote({ mapsModes: mm })), 'seeded кап');
  const noTruncNote = load(src.replace('вход усечён', ''));
  assert.ok(!noTruncNote({ mapsModes: mm }).includes('вход усечён'), 'seeded вход');
});
