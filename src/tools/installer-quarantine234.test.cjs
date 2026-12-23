'use strict';
/* П23QE234 (QC 20:29): карантин исполняемых расширений при возврате
 * файлов пользователя неполон — типы по ассоциации Windows вне списка
 * возвращались в ужесточённую папку. Сторож: реестр поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const REGISTRY = [
  'dll',
  'exe',
  'ps1',
  'bat',
  'cmd',
  'com',
  'scr',
  'msi',
  'vbs',
  'js',
  'hta',
  'lnk',
  'reg',
  'cpl',
  'ocx',
  'jse',
  'vbe',
  'wsf',
  'wsh',
  'msc',
  'msp',
  'jar',
  'sys',
  'drv',
  'xll',
  'wll',
  'pif',
  'scf',
  'inf',
  'wsc',
  'sct',
  'url',
];

test('П23QE234: карантин installer.nsi держит каждый тип реестра поименно', () => {
  const nsi = fs.readFileSync(path.join(__dirname, '..', '..', 'installer.nsi'), 'utf8');
  for (const ext of REGISTRY) {
    assert.ok(
      nsi.includes(`StrCmp $8 ".${ext}" move_extras_quarantine`),
      `расширение .${ext} вне карантина`,
    );
  }
  assert.ok(nsi.includes('StrCmp $6 ".node" move_extras_quarantine'), '.node вне карантина');
  assert.ok(nsi.includes('StrCmp $6 ".psm1" move_extras_quarantine'), '.psm1 вне карантина');
});
