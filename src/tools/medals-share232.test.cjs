// Детектор П22MED232: доля и полнота коллекции медалей — только из
// модели со стражем полноты; обрезка/нераспознанные/виды вне
// энциклопедии не печатаются как 100% и «все получены».
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function loadUi() {
  const p = path.join(__dirname, '..', 'renderer', 'section-p6-ui.js');
  delete require.cache[require.resolve(p)];
  return require(p).SectionP6Ui;
}
const rows = [
  { id: 'a', name: 'А', owned: true, count: 1 },
  { id: 'b', name: 'Б', owned: true, count: 2 },
];
const base = { available: true, total: 2, owned: 2, rows, allRows: rows, nextGoal: null };

test('П22MED232 обрезанная коллекция: доля «—», без «все получены», примечание целиком', () => {
  const html = loadUi().medalsHtml(
    {},
    {
      ...base,
      pct: null,
      complete: false,
      truncated: true,
      unknownOwned: 0,
      note: 'Список медалей обрезан: показано из первых 10 000 строк входа из 10 002 — коллекция неполна. ',
    },
  );
  assert.match(html, /2 \/ 2 \(—\)/);
  assert.doesNotMatch(html, /100%/);
  assert.doesNotMatch(html, /Все медали из списка получены/);
  assert.match(html, /Список медалей обрезан/);
});

test('П22MED232 нераспознанные записи и виды вне энциклопедии: доля «—», примечание видно', () => {
  const ui = loadUi();
  const bad = ui.medalsHtml(
    {},
    {
      ...base,
      pct: null,
      complete: false,
      truncated: false,
      unknownOwned: 0,
      note: 'Часть записей полученных медалей не распознана: 3 — коллекция неполна. ',
    },
  );
  assert.match(bad, /\(—\)/);
  assert.doesNotMatch(bad, /Все медали из списка получены/);
  assert.match(bad, /не распознана: 3/);
  const unk = ui.medalsHtml(
    {},
    {
      ...base,
      pct: null,
      complete: false,
      unknownOwned: 1,
      note: 'Получено видов вне списка энциклопедии: 1 — список неполон, доля не ровно 100%.',
    },
  );
  assert.match(unk, /\(—\)/);
  assert.match(unk, /вне списка энциклопедии: 1/);
});

test('П22MED232 полная коллекция: честные 100% и «все получены» из модели', () => {
  const html = loadUi().medalsHtml(
    {},
    {
      ...base,
      pct: 100,
      complete: true,
      truncated: false,
      unknownOwned: 0,
      note: '',
    },
  );
  assert.match(html, /2 \/ 2 \(100%\)/);
  assert.match(html, /Все медали из списка получены/);
});

test('П22MED232 доля берётся из модели, не пересчитывается по счётчикам', () => {
  const html = loadUi().medalsHtml(
    {},
    {
      ...base,
      owned: 1,
      pct: 49.9,
      complete: true,
      unknownOwned: 0,
      note: '',
      rows: [rows[0], { ...rows[1], owned: false, count: 0 }],
      allRows: [rows[0], { ...rows[1], owned: false, count: 0 }],
      nextGoal: { row: { name: 'Б' }, kind: 'next-in-list' },
    },
  );
  assert.match(html, /1 \/ 2 \(49,9%\)/);
});

test('П22MED232 противоречивая модель complete=false при pct=100 не печатает 100%', () => {
  const html = loadUi().medalsHtml(
    {},
    {
      ...base,
      pct: 100,
      complete: false,
      truncated: true,
      unknownOwned: 0,
      note: 'Список медалей обрезан — коллекция неполна. ',
    },
  );
  assert.match(html, /\(—\)/);
  assert.doesNotMatch(html, /Все медали из списка получены/);
});

test('П22MED232 seeded: страж полноты и доля модели на месте в исходнике', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'section-p6-ui.js'), 'utf8');
  assert.match(src, /П22MED232/);
  assert.match(src, /m\.complete === false/);
  assert.match(src, /m\.truncated === true/);
});
