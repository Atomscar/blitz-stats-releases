// Blitz Stats — тесты integrity-core3.js (распил порция 2 integrity.js
// 2518->1996): применение ремонта вынесено дословно, API родителя
// прежний (40 ключей, порядок), реэкспорты — те же ссылки.
// Запуск: node --test tools/integrity-core3.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../integrity-core3.js');
const Integrity = requireHere('../integrity.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-integrity-core3-test-'));
}

test('реэкспорт из integrity.js — те же ссылки (===), API прежний (40 ключей)', () => {
  assert.equal(Object.keys(Integrity).length, 40);
  assert.equal(Integrity.isLockedClassPath, Core.isLockedClassPath);
  assert.equal(Integrity.applyRepair, Core.applyRepair);
  assert.equal(Integrity.recoverRepairJournal, Core.recoverRepairJournal);
  assert.deepEqual(Object.keys(Core).sort(), [
    'applyRepair',
    'isLockedClassPath',
    'recoverRepairJournal',
    'rollbackJournalFiles',
    'writeJournal',
  ]);
});

test('isLockedClassPath: exe/dll заблокированы, остальные — нет', () => {
  assert.equal(Core.isLockedClassPath('Blitz Stats.exe'), true);
  assert.equal(Core.isLockedClassPath('ffmpeg.DLL'), true);
  assert.equal(Core.isLockedClassPath('locales/ru.pak'), false);
  assert.equal(Core.isLockedClassPath('resources/app.asar/main.js'), false);
});

test('журнал оборванной транзакции откатывает файл из бэкапа', () => {
  const root = tmpdir();
  const to = path.join(root, 'a.txt');
  const backup = to + '.blitz-repair-bak';
  fs.writeFileSync(to, 'half-applied');
  fs.writeFileSync(backup, 'original');
  const journalPath = path.join(root, 'repair-journal.json');
  fs.writeFileSync(
    journalPath,
    JSON.stringify({ state: 'applying', files: [{ rel: 'a.txt', to, backup, existed: true }] }),
  );
  const r = Core.recoverRepairJournal(journalPath, { appDir: root });
  assert.equal(r.recovered, true);
  assert.equal(fs.readFileSync(to, 'utf8'), 'original');
  assert.equal(JSON.parse(fs.readFileSync(journalPath, 'utf8')).state, 'rolled-back');
});

test('applyRepair: целый файл пропускается, битый заменяется из staging', async () => {
  const root = tmpdir();
  const appDir = path.join(root, 'app');
  const stagingDir = path.join(root, 'staging');
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, 'good.txt'), 'good!');
  fs.writeFileSync(path.join(stagingDir, 'good.txt'), 'good!');
  fs.writeFileSync(path.join(appDir, 'bad.txt'), 'XXXXX');
  fs.writeFileSync(path.join(stagingDir, 'bad.txt'), 'fixed');
  const manifest = {
    version: '2.3.0',
    files: {
      'good.txt': { size: 5, sha256: Integrity.sha256Buffer(Buffer.from('good!')) },
      'bad.txt': { size: 5, sha256: Integrity.sha256Buffer(Buffer.from('fixed')) },
    },
  };
  const r = await Core.applyRepair({
    appDir,
    stagingDir,
    manifest,
    paths: ['good.txt', 'bad.txt'],
  });
  assert.deepEqual(r.skipped, ['good.txt']);
  assert.deepEqual(r.applied, ['bad.txt']);
  assert.deepEqual(r.staged, []);
  assert.equal(fs.readFileSync(path.join(appDir, 'bad.txt'), 'utf8'), 'fixed');
});
