// Детектор QC 22 Dec 2026 22:53 CET: три работы реестра 338 стоят в
// обоих разделах и считались дважды, доказательства системных строк
// были шаблонными. Документ пересечений помечает пары поименно,
// показывает строк и работ отдельно, доказательства поименные.
// Остаток QC 00:19 CET: в дереве приложения ссылки из AGENTS.md
// не было и детектор её потерю не проверял; ссылка поименно,
// потеря ссылки краснеет тем же каноном, что в дереве сайта.
// Запуск: node --test tools/registry-overlaps232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DOC = path.join(__dirname, '..', 'docs', 'registry-338-overlaps-232.md');
const AGENTS = path.join(__dirname, '..', '..', 'AGENTS.md');
const read = () => fs.readFileSync(DOC, 'utf8');

function checkLink(agents) {
  assert.ok(
    agents.includes('docs/registry-338-overlaps-232.md'),
    'ссылка на документ пересечений из AGENTS.md потеряна',
  );
  assert.ok(
    agents.includes('tools/registry-overlaps232.test.cjs'),
    'ссылка на детектор пересечений из AGENTS.md потеряна',
  );
}

const PAIRS = [
  ['Возобновляемая докачка, зеркало канала', 'п. 105', 'ETag/If-Range'],
  ['Что нового из подписанного changelog', 'п. 106', 'changelog.json'],
  ['Авто-откат при краш-лупе', 'п. 36', 'automation.js'],
];

function checkDoc(doc) {
  for (const [systemic, item, evidence] of PAIRS) {
    assert.ok(doc.includes(systemic), `пара не названа поименно: ${systemic}`);
    assert.ok(doc.includes(item), `пара не называет пункт списка: ${item}`);
    assert.ok(doc.includes(evidence), `доказательство не поименное для пары: ${systemic}`);
  }
  assert.ok(doc.includes('п. 48'), 'внутренний дубль п. 36 с п. 48 не назван');
  assert.ok(doc.includes('одна работа'), 'пары не помечены как одна работа');
  assert.ok(
    doc.includes('| Строки реестра | 52 | 239 | 0 | 47 | 338 |'),
    'строк реестра не 338 поименно',
  );
  assert.ok(
    doc.includes('| Работы, не более | 52 | 235 | 0 | 47 | 334 |'),
    'работ не более 334 поименно: итог считает одну работу дважды',
  );
  assert.ok(
    !doc.includes('Дельта/rollout/kill-switch в коде есть; авто-откат и докачку доказать'),
    'шаблонное доказательство системных строк вернулось',
  );
}

test('пересечения реестра 338 помечены, строк и работ отдельно', () => {
  checkDoc(read());
  checkLink(fs.readFileSync(AGENTS, 'utf8'));
});

test('seeded: непомеченная пара, двойной счёт и шаблон краснеют поименно', () => {
  const doc = read();
  assert.throws(
    () => checkDoc(doc.replace('п. 105', 'п. ___')),
    /пара не называет пункт списка: п\. 105/,
  );
  assert.throws(() => checkDoc(doc.replace('| 334 |', '| 338 |')), /работ не более 334/);
  assert.throws(
    () => checkDoc(doc.replace('ETag/If-Range', 'доказать на Windows')),
    /доказательство не поименное/,
  );
  const agents = fs.readFileSync(AGENTS, 'utf8');
  assert.throws(
    () => checkLink(agents.replace('docs/registry-338-overlaps-232.md', 'docs/___')),
    /ссылка на документ пересечений из AGENTS\.md потеряна/,
  );
  assert.throws(
    () => checkLink(agents.replace('tools/registry-overlaps232.test.cjs', 'tools/___')),
    /ссылка на детектор пересечений из AGENTS\.md потеряна/,
  );
});
