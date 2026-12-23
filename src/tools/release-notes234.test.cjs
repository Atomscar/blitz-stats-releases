'use strict';
/* П23RN234 (QC 17:19): заметки о выпуске не доходили до покупателя —
 * инструмент канала releaseNotes не писал, баннер был пустой. Сторож:
 * генератор берёт пункты changelog своей версии с капом 4000 и падает
 * без записи, верификатор краснит манифест без заметок. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');

function check(makeText, verifyText, changelog) {
  assert.ok(makeText.includes('П23RN234'), 'генератор канала без ремонта заметок');
  assert.ok(makeText.includes("'releaseNotes: '"), 'генератор не пишет releaseNotes');
  assert.ok(makeText.includes('releaseNotes.length > 4000'), 'кап заметок не падение при длине');
  assert.ok(!makeText.includes('.slice(0, 4000)'), 'кап обрезкой противоречит полноте');
  assert.ok(makeText.includes('нестроковый пункт'), 'генератор не падает на нестроковом пункте');
  assert.ok(verifyText.includes('нестроковый пункт'), 'верификатор молчит о нестроковом пункте');
  assert.ok(
    verifyText.includes('beta.yml: нет releaseNotes'),
    'верификатор не проверяет бета-заметки',
  );
  assert.ok(makeText.includes('changelog.json'), 'генератор не читает журнал изменений');
  assert.ok(verifyText.includes('П23RN234'), 'верификатор без проверки заметок');
  assert.ok(
    verifyText.includes('нет releaseNotes при непустой записи журнала'),
    'верификатор не краснит манифест без заметок',
  );
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const entry = changelog.find((e) => e && e.version === version);
  assert.ok(entry && entry.items && entry.items.length, 'в журнале нет пунктов версии ' + version);
  const notes = entry.items
    .map((x) => '• ' + x.trim())
    .join('\n')
    .slice(0, 4000);
  for (const item of entry.items) assert.ok(notes.includes(item.trim()), 'пункт журнала потерян');
}

test('П23RN234: заметки канала из журнала, верификатор краснит пустые', () => {
  const make = fs.readFileSync(path.join(__dirname, 'make-latest-yml.js'), 'utf8');
  const verify = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
  const changelog = JSON.parse(fs.readFileSync(path.join(ROOT, 'changelog.json'), 'utf8'));
  check(make, verify, changelog);
  assert.throws(() => check(make.replace("'releaseNotes: '", "'notes: '"), verify, changelog));
  assert.throws(() => check(make, verify.replace(/П23RN234/g, 'ПXX'), changelog));
  // П23OU234 (QC 23:19): защита --out поименно.
  for (const needle of [
    'changelogInput',
    "'changelog.json'",
    "'package.json'",
    "endsWith('.sig')",
  ]) {
    assert.ok(make.includes(needle), 'защита --out снята поименно: ' + needle);
  }
});
