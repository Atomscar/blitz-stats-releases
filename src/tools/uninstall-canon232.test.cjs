'use strict';
/* Деинсталлятор и канонический путь (P3 контроля качества
 * 22 Dec 2026 21:39 CET): un.IsSafeInstDir канонизировал копию
 * пути в $0 (8.3 разворачивается, subst разрешается), но результат
 * обратно в $INSTDIR не писался ни разу, а un.CheckAppRunning
 * сравнивает $INSTDIR с длинным путём процесса. Запуск удаления
 * через короткое имя 8.3 или subst-диск читался как «не запущена»,
 * удаление шло поверх работающего приложения. Ремонт: секция
 * Uninstall пишет канонический путь обратно так же, как установщик
 * на странице папки и в секции Install. Seeded-структура по обоим
 * деревьям; живой Windows с коротким именем — остаток buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

function sectionBody(text, name) {
  const start = text.indexOf('Section "' + name + '"');
  assert.ok(start >= 0, 'секция ' + name + ' не найдена');
  const end = text.indexOf('SectionEnd', start);
  assert.ok(end > start, 'секция ' + name + ' без SectionEnd');
  return text.slice(start, end);
}

function checkInstaller(text, label) {
  const un = sectionBody(text, 'Uninstall');
  // Проверка папки поименно, затем запись канонического пути
  // обратно до проверки запущенного приложения.
  const checkAt = un.indexOf('Call un.IsSafeInstDir');
  const writeAt = un.indexOf('StrCpy $INSTDIR $0');
  const runningAt = un.indexOf('Call un.CheckAppRunning');
  assert.ok(checkAt >= 0, label + ': проверка папки удаления потеряна');
  assert.ok(
    writeAt > checkAt,
    label + ': деинсталлятор не пишет канонический путь обратно в папку установки',
  );
  assert.ok(
    runningAt > writeAt,
    label + ': проверка запущенного приложения идёт до записи канонического пути',
  );
  // Установщик пишет обратно в двух местах поименно: страница
  // папки и секция Install — асимметрии больше нет.
  const writes = text.split('StrCpy $INSTDIR $0').length - 1;
  assert.equal(writes, 3, label + ': записей канонического пути обратно не три');
}

test('деинсталлятор: канонический путь обратно, оба дерева', () => {
  checkInstaller(fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8'), 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2', 'installer.nsi');
  if (fs.existsSync(desktop)) checkInstaller(fs.readFileSync(desktop, 'utf8'), 'desktop');
});

test('seeded: убранная запись обратно в деинсталляторе краснеет поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const unAt = text.indexOf('Section "Uninstall"');
  const writeAt = text.indexOf('StrCpy $INSTDIR $0', unAt);
  assert.ok(writeAt > unAt, 'seeded: запись обратно в секции удаления не найдена');
  const seeded =
    text.slice(0, writeAt) + text.slice(writeAt).replace('StrCpy $INSTDIR $0', 'StrCpy $9 $0');
  assert.notEqual(seeded, text, 'seeded-мутация не применилась');
  assert.throws(
    () => checkInstaller(seeded, 'seeded'),
    /не пишет канонический путь обратно/,
    'seeded удаление без канонического пути не покраснело поименно',
  );
});
