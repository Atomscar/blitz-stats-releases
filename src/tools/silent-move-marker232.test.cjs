'use strict';
/* Маркер результата и непринятая папка (P3 контроля качества
 * 22 Dec 2026 23:10 CET): страж тихого переезда писал маркер
 * результата повышенным установщиком в зарегистрированную прежнюю
 * папку именно когда страж её не принял, а первая запись папки
 * делается до структурной проверки — кандидат мог быть junction,
 * папкой профиля или системной папкой. Функция записи проверки
 * доверия и reparse не делала. Ремонт: маркер пишется только в
 * папку, прошедшую ту же проверку доверия, что перезапуск прежней
 * копии (IsTrustedPrevDir: структура/reparse, exe+маркер, ACL по
 * кусту), каноническим путём; непринятая папка маркер не получает,
 * отказ поименно в лог, честный отказ тихого переезда сохраняется.
 * Seeded-структура по обоим деревьям; живой Windows с
 * junction-кандидатом из HKCU — остаток buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

function functionBody(text, name) {
  const start = text.indexOf('Function ' + name + '\n');
  assert.ok(start >= 0, 'функция ' + name + ' не найдена');
  const end = text.indexOf('FunctionEnd', start);
  assert.ok(end > start, 'функция ' + name + ' без FunctionEnd');
  return text.slice(start, end);
}

function checkInstaller(text, label) {
  const guard = functionBody(text, 'GuardSilentMove');
  // Проверка доверия по кусту зарегистрированной папки — до записи
  // маркера, маркер только при доверенной папке каноническим путём.
  const sourceAt = guard.indexOf('StrCpy $TrustedPrevSource $PrevRegisteredSource');
  const trustAt = guard.indexOf('Call IsTrustedPrevDir');
  const trustedAt = guard.indexOf('$' + '{If} $PrevTrusted == 1');
  const markerAt = guard.indexOf('Call WriteUpdateAttemptMarkerTo');
  assert.ok(sourceAt >= 0, label + ': куст зарегистрированной папки не передан проверке доверия');
  assert.ok(trustAt > sourceAt, label + ': маркер пишется без проверки доверия папки');
  assert.ok(trustedAt > trustAt, label + ': запись маркера не ограждена доверенной папкой');
  assert.ok(markerAt > trustedAt, label + ': маркер пишется до проверки доверия');
  assert.ok(
    guard.includes('StrCpy $R7 $0'),
    label + ': маркер пишется не каноническим путём проверенной папки',
  );
  assert.ok(
    !guard.includes('StrCpy $R7 $PrevRegisteredDir'),
    label + ': маркер пишется в сырую непринятую папку',
  );
  // Непринятая папка: маркер не пишется, отказ поименно в лог.
  assert.ok(
    guard.includes('fv_silent_move_marker_skipped'),
    label + ': пропуск маркера в непринятую папку не назван в логе',
  );
  // Честный отказ тихого переезда сохранён поименно.
  assert.ok(guard.includes('MsgSilentMoveRefused'), label + ': сообщение отказа потеряно');
  assert.ok(guard.includes('fv_silent_move_refused'), label + ': лог отказа потерян');
  assert.ok(guard.includes('SetErrorLevel 2'), label + ': код отказа потерян');
  // Проверка доверия сама несёт структуру/reparse и ACL по кусту.
  const trusted = functionBody(text, 'IsTrustedPrevDir');
  assert.ok(
    trusted.includes('Call IsSafeInstDirStructural'),
    label + ': проверка доверия без структурной проверки и reparse',
  );
  assert.ok(trusted.includes('Call IsSafeInstDir'), label + ': проверка доверия без ACL-проверки');
}

test('страж тихого переезда: маркер только в доверенную папку, оба дерева', () => {
  checkInstaller(fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8'), 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2', 'installer.nsi');
  if (fs.existsSync(desktop)) checkInstaller(fs.readFileSync(desktop, 'utf8'), 'desktop');
});

test('seeded: убранная проверка доверия перед маркером краснеет поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const guardAt = text.indexOf('Function GuardSilentMove\n');
  const trustAt = text.indexOf('Call IsTrustedPrevDir', guardAt);
  assert.ok(trustAt > guardAt, 'seeded: проверка доверия в страже не найдена');
  const seeded =
    text.slice(0, trustAt) +
    text.slice(trustAt).replace('Call IsTrustedPrevDir', 'Call IsSafeInstDirStructural');
  assert.notEqual(seeded, text, 'seeded-мутация не применилась');
  assert.throws(
    () => checkInstaller(seeded, 'seeded'),
    /без проверки доверия/,
    'seeded маркер без проверки доверия не покраснел поименно',
  );
});

test('seeded: сырая непринятая папка адресатом маркера краснеет поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const guardAt = text.indexOf('Function GuardSilentMove\n');
  const addrAt = text.indexOf('StrCpy $R7 $0', guardAt);
  assert.ok(addrAt > guardAt, 'seeded: канонический адресат маркера не найден');
  const seeded =
    text.slice(0, addrAt) +
    text.slice(addrAt).replace('StrCpy $R7 $0', 'StrCpy $R7 $PrevRegisteredDir');
  assert.notEqual(seeded, text, 'seeded-мутация не применилась');
  assert.throws(
    () => checkInstaller(seeded, 'seeded'),
    /не каноническим путём|сырую непринятую/,
    'seeded сырой адресат маркера не покраснел поименно',
  );
});
