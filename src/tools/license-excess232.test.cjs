// license-excess232.test.cjs — П22LIC232: избыток файлов лицензии
// сверх капа подтверждения не теряется молча: откладывается на
// следующий запуск до полного разбора, сверх капа отложенных
// называется числом в сообщении (контроль качества 22 Dec 2026
// 21:35 CET: из 30 файлов при работающем приложении 10 терялись,
// на первом запуске из тысячи сохранялось не больше 240).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const i18n = fs.readFileSync(path.join(__dirname, '..', 'section-a-i18n230.js'), 'utf8');

test('П22LIC232 подтверждение откладывает избыток, не отбрасывает', () => {
  assert.match(main, /П22LIC232/);
  const seq = main.match(/async function importLicensePathsSequential[\s\S]*?\n\}/);
  assert.ok(seq, 'функция подтверждения на месте');
  assert.match(seq[0], /slice\(20\)/, 'избыток сверх 20 назван');
  assert.match(seq[0], /deferPendingFileImports\(\[\], excess\)/, 'избыток отложен');
  assert.match(seq[0], /notifyLicenseExcess/, 'избыток назван пользователю числом');
});

test('П22LIC232 отложенные держат тысячу каждого вида поименно', () => {
  const defer = main.match(/function deferPendingFileImports[\s\S]*?\n\}/);
  assert.ok(defer, 'функция откладывания на месте');
  assert.match(defer[0], /kind === 'replay'\)\.length < 1000/, 'реплеи до 1000');
  assert.match(defer[0], /kind === 'license'\)\.length < 1000/, 'лицензии до 1000');
  assert.match(defer[0], /droppedLicense/, 'не влезшие лицензии посчитаны');
  assert.match(defer[0], /return out;/, 'результат откладывания возвращается');
});

test('П22LIC232 избыток очереди до ready тоже откладывается', () => {
  const calls = main.match(/; queuePendingLicensePaths\(licensePaths\);/g) || [];
  assert.equal(calls.length, 0, 'голых вызовов без избытка не осталось');
  assert.match(
    main,
    /deferPendingFileImports\(queuePendingReplayPaths\(replayPaths\), queuePendingLicensePaths\(licensePaths\)\)/,
  );
});

test('П22LIC232 сообщение об избытке есть на трёх языках', () => {
  const hits = i18n.match(/'notify\.licenseExcess':/g) || [];
  assert.equal(hits.length, 3);
  assert.match(i18n, /notify\.licenseExcess'[^}]*\{deferred\}[^}]*\{dropped\}/);
});
