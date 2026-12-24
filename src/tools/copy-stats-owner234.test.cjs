// П23CS234 (QC 02:24 CET 24 Dec 2026): копирование статистики экрана
// требует владельца карьеры парой ID+регион.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('copyPageStatsText проверяет владельца карьеры (П23CS234)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'section-p6-main.js'), 'utf8');
  const seg = src.slice(
    src.indexOf('function copyPageStatsText'),
    src.indexOf('async function writeClipboardText'),
  );
  for (const needle of [
    'П23CS234',
    'careerId234 !== accId234',
    'canonRegion234(st?.career?.region)',
    "return '';",
  ])
    assert.ok(seg.includes(needle), 'нет: ' + needle);
});
