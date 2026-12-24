'use strict';
// Критерий пакета AJ (контроль 07:39 CET 24 Dec 2026): машинный список
// поименных P3/остатков сходится с прозой и снимком реестра, а новая P3
// без записи, запись без прозы, дубль, выдуманное закрытие, расхождение
// реестра и смешение единиц краснеют поименно мутациями ниже.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadLedger, validateLedger } = require('./p3-ledger234.cjs');

const clone = () => JSON.parse(JSON.stringify(loadLedger()));
const proseOf = (ledger) =>
  ledger.entries.map((entry) => `- ${entry.proseMarker}: проза`).join('\n');
const registryCsvOf = (ledger) => {
  const { queuePackages, proofAssertions } = ledger.units.defectRegistryRows;
  const lines = ['id,kind,severity'];
  for (let i = 1; i <= queuePackages; i += 1) {
    lines.push(`PKG-${i},queue-package,unclassified-in-source`);
  }
  for (let i = 1; i <= proofAssertions; i += 1) {
    lines.push(`PRF-${i},proof-assertion,unclassified-in-source`);
  }
  return lines.join('\n');
};

test('список поименный: семь P3 раздела 576 и учётный остаток 07:39, единицы отдельно', () => {
  const ledger = loadLedger();
  assert.equal(ledger.entries.filter((entry) => entry.severity === 'P3').length, 7);
  assert.equal(
    ledger.entries.filter((entry) => entry.severity === 'accounting-remainder').length,
    1,
  );
  assert.deepEqual(ledger.units.queuePackagesLines, {
    closed: 5432,
    open: 2428,
    total: 7860,
    exact: false,
  });
  assert.equal(ledger.units.defectRegistryRows.total, 1096);
  assert.equal(ledger.units.registry338.rows, 338);
  assert.ok(ledger.units.registry338.worksAtMost <= 299);
  assert.deepEqual(
    validateLedger(ledger, {
      proseTexts: [proseOf(ledger)],
      registryCsvText: registryCsvOf(ledger),
    }),
    [],
  );
});

test('мутация: новая P3 в прозе без записи краснеет поименно', () => {
  const ledger = clone();
  const problems = validateLedger(ledger, {
    proseTexts: [`${proseOf(ledger)}\n- Невидимое P3 нового класса (08:00 CET): текст`],
  });
  assert.ok(
    problems.some((problem) => problem.includes('нового класса')),
    problems.join('; '),
  );
});

test('мутация: запись без прозы и удалённая запись краснеют', () => {
  const ledger = clone();
  const withoutFirst = proseOf(ledger).split('\n').slice(1).join('\n');
  assert.ok(
    validateLedger(ledger, { proseTexts: [withoutFirst] }).some((problem) =>
      problem.includes(ledger.entries[0].id),
    ),
  );
  const shortened = clone();
  shortened.entries = shortened.entries.slice(1);
  assert.ok(
    validateLedger(shortened, { proseTexts: [proseOf(ledger)] }).some((problem) =>
      problem.includes('без ровно одной записи'),
    ),
  );
});

test('мутация: дубль id и выдуманное закрытие краснеют', () => {
  const duplicated = clone();
  duplicated.entries[1].id = duplicated.entries[0].id;
  assert.ok(validateLedger(duplicated).some((problem) => problem.includes('дубль')));
  const closed = clone();
  closed.entries[0].status = 'closed';
  closed.entries[0].closureEvidence = 'выдумано';
  assert.ok(
    validateLedger(closed).some((problem) => problem.includes('закрытие без доказательства')),
  );
});

test('мутация: расхождение реестра и классификация вне снимка краснеют', () => {
  const ledger = clone();
  const shortCsv = registryCsvOf(ledger).split('\n').slice(0, -1).join('\n');
  assert.ok(
    validateLedger(ledger, { registryCsvText: shortCsv }).some((problem) =>
      problem.includes('строк реестра 1095'),
    ),
  );
  const classifiedCsv = registryCsvOf(ledger).replace('unclassified-in-source', 'P3');
  assert.ok(
    validateLedger(ledger, { registryCsvText: classifiedCsv }).some((problem) =>
      problem.includes('классифицирована (P3) вне снимка'),
    ),
  );
});

test('мутация: смешение единиц счёта краснеет', () => {
  const queue = clone();
  queue.units.queuePackagesLines.total = 1096;
  assert.ok(validateLedger(queue).some((problem) => problem.includes('пакетов-строк')));
  const works = clone();
  works.units.registry338.worksAtMost = 339;
  assert.ok(validateLedger(works).some((problem) => problem.includes('единицы смешаны')));
});
