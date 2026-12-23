// Детектор QC 22 Dec 2026 22:44 CET: заявки Microsoft по 2.3.3 поданы,
// их ID, даты, SHA-256 и ожидание результата записаны в документах
// дерева поименно; пустые поля ID при заявленном Pending — красный.
// Запуск: node --test tools/wdsi-submission-record232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const SETUP_ID = '1d414b18-2a8b-45e1-ae12-61561cf0ba38';
const PORTABLE_ID = 'bc769b43-faec-4a40-b929-867444c0a7de';
const SETUP_SHA = '1d3a6997a9639170126254052b66eaf599b1e634b69da5804903fd8b6bb0c1d4';
const PORTABLE_SHA = '52dbe06cfa57f96ad4fcf6d0d7d3b95c93b3874a1e25137d9a32651a0ab56ed3';
// Контроль 09:34 CET 23 Dec 2026: чеклист требует хэши всех трёх файлов,
// гейт репутации запрашивает хэш Repair поименно, а запись исполнения
// несла только Setup и Portable — evidence задним числом по записи не
// собрать. Repair в Microsoft не отправляется, но размер и хэш в записи
// обязательны поименно.
const REPAIR_SHA = 'db524d17d270883bbb7d5bf6a718ce55018ccafd290f9316d9768c02458025f9';
const REPAIR_SIZE = '175585194';

const read = (p) => fs.readFileSync(p, 'utf8');

function checkRecord(wdsi, checklist, readme) {
  for (const [name, id, sha, when] of [
    ['Setup', SETUP_ID, SETUP_SHA, '21:06:29'],
    ['Portable', PORTABLE_ID, PORTABLE_SHA, '21:09:56'],
  ]) {
    assert.ok(wdsi.includes(id), `WDSI-чеклист не называет ID заявки ${name} 2.3.3`);
    assert.ok(wdsi.includes(sha), `WDSI-чеклист не называет SHA-256 ${name} 2.3.3`);
    assert.ok(wdsi.includes(when), `WDSI-чеклист не называет время подачи ${name}`);
    assert.ok(checklist.includes(id), `чеклист релиза не называет ID заявки ${name} 2.3.3`);
    assert.ok(readme.includes(id), `README не называет ID заявки ${name} 2.3.3`);
  }
  assert.ok(
    wdsi.includes('BlitzStats-Repair-2.3.3.zip'),
    'WDSI-чеклист не называет файл Repair 2.3.3',
  );
  assert.ok(wdsi.includes(REPAIR_SHA), 'WDSI-чеклист не называет SHA-256 Repair 2.3.3');
  assert.ok(wdsi.includes(REPAIR_SIZE), 'WDSI-чеклист не называет размер Repair 2.3.3');
  assert.ok(!checklist.includes('`__________`'), 'чеклист релиза: пустые поля ID при Pending');
  assert.ok(wdsi.includes('Pending'), 'WDSI-чеклист не называет ожидание результата');
  assert.ok(wdsi.includes('Malware'), 'WDSI-чеклист не называет текущее определение Malware');
  // П23WD234 (QC 23:04): привязка по абзацам файлов, не наличие где угодно.
  for (const [name, id, sha, size] of [
    ['Setup', SETUP_ID, SETUP_SHA, '132967355'],
    ['Portable', PORTABLE_ID, PORTABLE_SHA, '132766067'],
  ]) {
    const start = wdsi.indexOf('- ' + name + ' `');
    assert.ok(start >= 0, `абзац ${name} в WDSI-чеклисте поименно`);
    const para = wdsi.slice(
      start,
      wdsi.indexOf('\n- ', start + 1) > 0 ? wdsi.indexOf('\n- ', start + 1) : undefined,
    );
    for (const [what, val] of [
      ['ID', id],
      ['SHA-256', sha],
      ['размер', size],
      ['Pending', 'Pending'],
      ['Malware', 'Malware'],
    ]) {
      assert.ok(para.includes(val), `абзац ${name} не называет ${what} поименно`);
    }
    const other = name === 'Setup' ? PORTABLE_ID : SETUP_ID;
    assert.ok(!para.includes(other), `абзац ${name} несёт чужой ID поименно`);
  }
  assert.ok(!wdsi.includes('ещё не поданы'), 'WDSI-чеклист врёт, что заявки ещё не поданы');
}

test('заявки Microsoft 2.3.3 записаны поименно в документах дерева', () => {
  checkRecord(
    read(path.join(SRC, 'docs', 'wdsi-checklist-230.md')),
    read(path.join(ROOT, 'RELEASE-CHECKLIST.md')),
    read(path.join(ROOT, 'README.md')),
  );
});

test('seeded: пустое поле ID и потерянный ID краснеют поименно', () => {
  const wdsi = read(path.join(SRC, 'docs', 'wdsi-checklist-230.md'));
  const checklist = read(path.join(ROOT, 'RELEASE-CHECKLIST.md'));
  const readme = read(path.join(ROOT, 'README.md'));
  assert.throws(
    () => checkRecord(wdsi, checklist.replace(SETUP_ID, '__________'), readme),
    /чеклист релиза не называет ID заявки Setup|пустые поля ID/,
  );
  assert.throws(
    () => checkRecord(wdsi.replace(PORTABLE_ID, ''), checklist, readme),
    /WDSI-чеклист не называет ID заявки Portable/,
  );
  assert.throws(
    () => checkRecord(wdsi.replace(REPAIR_SHA, ''), checklist, readme),
    /WDSI-чеклист не называет SHA-256 Repair/,
  );
  assert.throws(
    () => checkRecord(wdsi.replace(REPAIR_SIZE, ''), checklist, readme),
    /WDSI-чеклист не называет размер Repair/,
  );
  assert.throws(
    () =>
      checkRecord(
        wdsi.replace(SETUP_ID, 'SWAP').replace(PORTABLE_ID, SETUP_ID).replace('SWAP', PORTABLE_ID),
        checklist,
        readme,
      ),
    /абзац Setup/,
  );
});
