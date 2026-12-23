'use strict';
/* Сообщение о нехватке места не называет виновный том (P3 контроля
 * качества 23 Dec 2026 02:54 CET): свободное место — минимум по
 * нескольким томам, а сообщение называло только числа. Установка
 * на E: при минимуме на системном C: выглядела ложной блокировкой.
 * Ремонт: план принимает тома поименно, минимум определяет диск в
 * сообщении ручного и автоматического пути, главный процесс отдаёт
 * тома с назначением папки поименно. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const plan = require('../update-plan.js');
const MB = 1048576;
const DOWNLOAD = 132967355;

function volumes() {
  return [
    { label: 'E:\\ (папка программы)', bytes: 50 * 1024 * MB },
    { label: 'C:\\ (временная папка)', bytes: 450 * MB },
  ];
}

test('нехватка места называет диск с минимумом поименно, ручной и авто путь', () => {
  for (const manual of [true, false]) {
    const verdict = plan.updateDownloadPlan({
      manual,
      downloadBytes: DOWNLOAD,
      freeDiskVolumes: volumes(),
    });
    assert.equal(verdict.action, 'blocked', 'manual=' + manual);
    assert.equal(verdict.freeDiskBytes, 450 * MB, 'минимум не по C:');
    assert.ok(
      verdict.message.includes('C:\\'),
      'сообщение не называет диск с минимумом C:\\: ' + verdict.message,
    );
    assert.ok(
      verdict.message.includes('временная папка'),
      'сообщение не называет назначение папки минимума: ' + verdict.message,
    );
    assert.ok(!verdict.message.includes('E:\\'), 'назван диск установки вместо минимума');
  }
  // Остальные сообщения плана с числами тома — тот же канон поименно:
  // ноль свободного места и неизвестный размер при малом запасе.
  const zero = plan.updateDownloadPlan({
    downloadBytes: DOWNLOAD,
    freeDiskVolumes: [
      { label: 'E:\\ (папка программы)', bytes: 9 * 1024 * MB },
      { label: 'C:\\ (кэш обновлений)', bytes: 0 },
    ],
  });
  assert.ok(zero.message.includes('C:\\'), 'ноль места без диска: ' + zero.message);
  const reserve = plan.updateDownloadPlan({
    downloadBytes: null,
    freeDiskVolumes: volumes().map((v) =>
      v.label.startsWith('C:') ? { label: v.label, bytes: 200 * MB } : v,
    ),
  });
  assert.equal(reserve.action, 'blocked');
  assert.ok(reserve.message.includes('C:\\'), 'запас без диска: ' + reserve.message);
  // Места хватает на всех томах — скачивание разрешено, диск не выдуман.
  const ok = plan.updateDownloadPlan({
    downloadBytes: DOWNLOAD,
    freeDiskVolumes: volumes().map((v) => ({ label: v.label, bytes: 9 * 1024 * MB })),
  });
  assert.equal(ok.action, 'download');
  // Скалярный вход прежних вызывающих не ломается.
  const scalar = plan.updateDownloadPlan({ downloadBytes: DOWNLOAD, freeDiskBytes: 450 * MB });
  assert.equal(scalar.action, 'blocked');
  assert.ok(scalar.message.includes('450'), 'скалярный вход потерял числа');
});

test('проводка: главный процесс отдаёт тома, wiring передаёт их в план поименно', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const wiring = fs.readFileSync(path.join(root, 'wiring230.js'), 'utf8');
  assert.ok(main.includes('freeDiskVolumes'), 'main.js не отдаёт тома поименно');
  for (const purpose of ['папка данных', 'временная папка', 'папка программы', 'кэш обновлений']) {
    assert.ok(main.includes(purpose), 'main.js не называет назначение тома: ' + purpose);
  }
  assert.ok(wiring.includes('freeDiskVolumes'), 'wiring230.js не передаёт тома в план');
});

test('seeded: сообщение без названного диска краснеет поименно', () => {
  const verdict = plan.updateDownloadPlan({
    manual: true,
    downloadBytes: DOWNLOAD,
    freeDiskVolumes: volumes(),
  });
  const seeded = verdict.message.replace(/C:\\ \(временная папка\) ?/, '');
  assert.notEqual(seeded, verdict.message, 'seeded-мутация диска не применилась');
  assert.ok(!seeded.includes('C:\\'), 'seeded сообщение без диска не покраснело поименно');
});
