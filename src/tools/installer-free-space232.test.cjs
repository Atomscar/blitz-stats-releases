'use strict';
/* Двойной счёт требуемого свободного места (P2 контроля качества
 * 23 Dec 2026 02:10 CET): File /r дистрибутива уже даёт секции
 * установщика размер распакованной копии (~362351 КБ), а AddSize
 * тем же числом прибавлялся поверх — страница папки требовала
 * ~724702 КБ свободного места и держала «Далее» неактивной,
 * хотя нужна одна промежуточная копия: прежняя папка уже на
 * диске и переименовывается без копирования. Ремонт: AddSize —
 * только небольшой запас поверх File-копии в установщике и
 * переносной сборке поименно, подпись страницы папки называет
 * нехватку свободного места на трёх языках, резерв приложения
 * перед скачиванием равен той же распакованной копии поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

function addSizeKb(text, label) {
  const m = /^\s*AddSize\s+(\d+)/m.exec(text);
  assert.ok(m, label + ': AddSize не найден');
  return Number(m[1]);
}

function checkTree(root, label) {
  const installer = fs.readFileSync(path.join(root, 'installer.nsi'), 'utf8');
  const portable = fs.readFileSync(path.join(root, 'portable.nsi'), 'utf8');
  // Распакованная копия названа один раз: порог переносной сборки.
  const threshold = /\$0 < (\d+)/.exec(portable);
  assert.ok(threshold, label + ': порог свободного места portable не найден');
  const unpackedKb = Number(threshold[1]);
  for (const [text, name] of [
    [installer, 'installer.nsi'],
    [portable, 'portable.nsi'],
  ]) {
    assert.ok(
      /File \/r[^\n]*dist\\win-unpacked/.test(text),
      label + ' ' + name + ': File /r дистрибутива не найден',
    );
    const margin = addSizeKb(text, label + ' ' + name);
    assert.ok(
      margin <= unpackedKb * 0.05,
      label +
        ' ' +
        name +
        ': AddSize ' +
        margin +
        ' КБ поверх File-копии ' +
        unpackedKb +
        ' КБ — требуемое место посчитано дважды',
    );
    assert.ok(
      unpackedKb + margin <= unpackedKb * 1.05,
      label + ' ' + name + ': сумма File-копии и AddSize больше одной копии с запасом',
    );
  }
  // Подпись страницы папки называет нехватку места на трёх языках.
  for (const [lang, needle] of [
    ['RUSSIAN', 'свободного места'],
    ['ENGLISH', 'free space'],
    ['UKRAINIAN', 'вільного місця'],
  ]) {
    const line = installer
      .split(/\r?\n/)
      .find((l) => l.includes('LangString MsgDirTop') && l.includes(lang));
    assert.ok(line, label + ': MsgDirTop ' + lang + ' не найдена');
    assert.ok(
      line.toLowerCase().includes(needle),
      label + ': MsgDirTop ' + lang + ' не называет нехватку свободного места',
    );
    assert.ok(line.includes('363'), label + ': MsgDirTop ' + lang + ' не называет объём ~363 МБ');
  }
  // П23FS234 (QC 23:29): тихая проверка места до копирования поименно.
  assert.ok(
    installer.includes('$' + '{DriveSpace} "$INSTDIR" "/D=F /S=K" $0'),
    label + ': нет DriveSpace проверки места установщика',
  );
  assert.ok(installer.includes('$0 < 363375'), label + ': порог места установщика не назван');
  for (const lang of ['RUSSIAN', 'ENGLISH', 'UKRAINIAN']) {
    assert.ok(
      installer.includes('LangString MsgNoSpace ${LANG_' + lang + '}'),
      label + ': MsgNoSpace ' + lang + ' нет',
    );
  }
  return unpackedKb;
}

test('свободное место: одна копия поименно в установщике, portable и приложении', () => {
  const unpackedKb = checkTree(ROOT, 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2');
  if (fs.existsSync(path.join(desktop, 'installer.nsi'))) checkTree(desktop, 'desktop');
  const plan = require('../update-plan.js');
  assert.equal(
    plan.UNPACKED_RESERVE_BYTES,
    unpackedKb * 1024,
    'резерв приложения не равен распакованной копии установщика',
  );
  const download = 132967355;
  const verdict = plan.updateDownloadPlan({
    downloadBytes: download,
    freeDiskBytes: download + unpackedKb * 1024,
  });
  assert.equal(verdict.neededBytes, download + unpackedKb * 1024);
  assert.equal(verdict.action, 'download');
});

test('seeded: AddSize второй копией и подпись без места краснеют поименно', () => {
  const installer = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = installer.replace(/^\s*AddSize\s+\d+/m, '  AddSize 362351');
  assert.notEqual(seeded, installer, 'seeded-мутация AddSize не применилась');
  const margin = addSizeKb(seeded, 'seeded');
  assert.ok(margin > 362351 * 0.05, 'seeded AddSize второй копией не покраснел поименно');
  const noSpace = installer.replace(/свободного места/g, 'места');
  assert.notEqual(noSpace, installer, 'seeded-мутация подписи не применилась');
  const line = noSpace
    .split(/\r?\n/)
    .find((l) => l.includes('LangString MsgDirTop') && l.includes('RUSSIAN'));
  assert.ok(!line.includes('свободного места'), 'seeded подпись без места не покраснела поименно');
});
