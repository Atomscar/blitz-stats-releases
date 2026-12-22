// main-split-wave103.test.cjs — распил main.js волна 103 (2.3.0):
// FALLBACK_TANKS -> fallback-tanks230.js (golden строки каталога),
// OTA-чистые (updateInfoToState/состояние операции/withTimeout)
// -> main-core4-230.js. Поведение и имена в main прежние.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { capFor, byteCapFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const Core4 = require('../main-core4-230.js');
const { FALLBACK_TANKS } = require('../fallback-tanks230.js');

test('волна 103: каталог танков дословно, 742 записи, регистрация в упаковке', () => {
  assert.equal(FALLBACK_TANKS.length, 742);
  // DH0224D17: семантика премиумности, а не только golden.
  assert.ok(FALLBACK_TANKS.every((t) => typeof t[5] === 'boolean'));
  assert.equal(FALLBACK_TANKS.filter((t) => t[5] === true).length, 91);
  const src = fs.readFileSync(path.join(ROOT, 'fallback-tanks230.js'), 'utf8');
  const line = src.split('\n').find((l) => l.startsWith('const FALLBACK_TANKS = '));
  assert.equal(
    crypto.createHash('sha256').update(line).digest('hex'),
    '4b4b734c1fb38ddb602066ebf4d1072b07370a54e6b1f29bde9d32b62f13f860', // DH0224D17: golden переснят после сверки семантики — isPremium boolean у всех 742, премиумных 91 (tankType=1 таблицы ТТХ), коллекционные 346 премиумом не считаются (437=91+346 соседнего счёта)
    'строка каталога изменилась при распиле',
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('fallback-tanks230.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('fallback-tanks230.js'), 'нет в asar-ordering');
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(main.includes("require('./fallback-tanks230.js')"));
  assert.ok(!main.includes('const FALLBACK_TANKS = [['), 'каталог остался в main');
  assert.ok(Buffer.byteLength(src) <= 40000 && src.split('\n').length - 1 <= 600);
});

test('волна 103: updateInfoToState — канал+sha512 ок, относительный URL честная ошибка', () => {
  const logs = [];
  const deps = { logUpdater: (m) => logs.push(m), isPortable: () => false };
  const sha = 'A'.repeat(86) + '==';
  const url =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe';
  const ok = Core4.updateInfoToState(
    { version: '2.3.0', files: [{ url, sha512: sha, size: 10, blockMapSize: 3 }] },
    deps,
  );
  assert.equal(ok.downloadUrl, url);
  assert.equal(ok.urlError, null);
  assert.equal(ok.sha512, sha);
  // DH2144-S07/S01: чужой хост и отсутствие sha512 — честная ошибка, не баннер.
  const foreign = Core4.updateInfoToState(
    { version: '2.3.0', files: [{ url: 'https://example.com/Setup.exe', sha512: sha }] },
    deps,
  );
  assert.equal(foreign.downloadUrl, null);
  assert.ok(/вне GitHub-канала/.test(foreign.urlError));
  const noSha = Core4.updateInfoToState({ version: '2.3.0', files: [{ url }] }, deps);
  assert.ok(/нет sha512/.test(noSha.urlError));
  const bad = Core4.updateInfoToState({ version: '2.3.0', files: [{ url: 'Setup.exe' }] }, deps);
  assert.equal(bad.downloadUrl, null);
  assert.ok(/Относительный/.test(bad.urlError));
  assert.ok(logs.some((m) => m.includes('URL REJECTED')));
  const empty = Core4.updateInfoToState({ version: '2.3.0', files: [] }, deps);
  assert.ok(/нет URL/.test(empty.urlError));
});

test('волна 103: состояние OTA-операции и withTimeout', async () => {
  const seq = Core4.beginOtaOp('check', null);
  assert.equal(Core4.otaOpState.kind, 'check');
  assert.equal(Core4.otaEventIsCurrent('check'), true);
  assert.equal(Core4.otaEventIsCurrent('download'), false);
  Core4.endOtaOp(seq + 999); // чужая generation не сбрасывает
  assert.equal(Core4.otaOpState.active, seq);
  Core4.endOtaOp(seq);
  assert.equal(Core4.otaOpState.active, 0);
  assert.equal(Core4.otaOpState.kind, null);
  assert.equal(await Core4.withTimeout(Promise.resolve(7), 1000, 'тест', seq), 7);
  await assert.rejects(Core4.withTimeout(new Promise(() => {}), 20, 'тест', seq), /таймаут/);
});

test('волна 103: main cap из baseline, core4 в лимитах, IPC не изменился', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main вырос сверх cap волны 103');
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.equal(ratchet.grandfathered['main.js'], capFor('main.js')); // фаза32: cap из baseline
  const core4 = fs.readFileSync(path.join(ROOT, 'main-core4-230.js'), 'utf8');
  assert.ok(core4.split('\n').length - 1 <= capFor('main-core4-230.js', 600), 'core4 сверх cap'); // фаза32
  assert.ok(Buffer.byteLength(core4) <= byteCapFor('main-core4-230.js'), 'core4 сверх byteCap'); // фаза32
  assert.equal((main.match(/ipcMain\.handle/g) || []).length, 137); // фаза32: 135 именных каналов, все в IPC_SPECS и через общую валидацию, +2 обёртка/bind // +find-in-page фронт L, +delete-replay-entry/+delete-battle-history-entry параллельный фронт, +cancel-import-replays фронт S П23S-BD09 (реестр IPC синхронен)
});
