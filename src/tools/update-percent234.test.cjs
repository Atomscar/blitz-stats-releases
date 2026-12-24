// update-percent234.test.cjs — П23UP234 (QC 22:09): ненулевой процент
// обновления не печатается нулём, фаза сборки — от своих байтов.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clampProgressPercent } = require('../ota-decisions230.js');

test('П23UP234: краевой ноль и процент фазы сборки', () => {
  assert.equal(clampProgressPercent(0), 0);
  assert.equal(clampProgressPercent(0.4), 1);
  assert.equal(clampProgressPercent(0.9), 1);
  assert.equal(clampProgressPercent(99.6), 99);
  assert.equal(clampProgressPercent(100), 100);
  assert.equal(clampProgressPercent(null), null);
  const delta = fs.readFileSync(path.join(__dirname, '..', 'delta-update.js'), 'utf8');
  assert.ok(
    delta.includes("phase === 'copy' && plan.copyBytes > 0"),
    'процент сборки от скопированных',
  );
  assert.ok(delta.includes('copiedBytes / plan.copyBytes'), 'величина подписи фазы');
  assert.ok(delta.includes('received > 0 ? 1 : 0'), 'ненулевая загрузка минимум 1');
});

test('П23DL234: журнал и диагностика не называют процент копирования скачанным', () => {
  // QC 03:39: процент фазы копирования (99 при нуле скачанных байтов)
  // писался в журнал рядом со скачанными байтами, диагностика называла
  // его «скачано». Настоящий путь main: recorder -> journal.
  const UA = require('../update-attempts230.js');
  let t = 1700000000000;
  const journal = UA.createJournal({ now: () => (t += 1000) });
  const recorder = UA.createRecorder({ journal, currentVersion: '2.3.3' });
  recorder.record(
    {
      phase: 'downloading',
      mode: 'delta',
      toVersion: '2.3.4',
      percent: 99,
      bytesDownloaded: 0,
      bytesTotal: 10000,
      detail: 'Частичная загрузка (delta): установщик собирается из кэша.',
    },
    true,
  );
  assert.equal(journal.lastAttempt().percent, 0, 'копирование — не скачанное');
  recorder.record({
    phase: 'downloading',
    mode: 'delta',
    toVersion: '2.3.4',
    percent: 99,
    bytesDownloaded: 1000,
    bytesTotal: 10000,
    detail: 'Частичная загрузка (delta) идёт.',
  });
  assert.equal(journal.lastAttempt().percent, 10, 'журнал считает процент от байтов');
  assert.ok(
    journal.diagnosticsState().lastMessage.includes('скачано 10%'),
    'диагностика называет скачанным только долю байтов',
  );
});
