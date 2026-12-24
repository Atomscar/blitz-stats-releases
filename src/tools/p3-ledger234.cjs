'use strict';
// Пакет AJ, контроль качества 07:39 CET 24 Dec 2026: поименные P3 жили
// только в прозе журнала (раздел 576) и лога контроля, машинного списка
// не было, тяжесть 1096 строк реестра дефектов не классифицирована ни в
// одной строке. Этот сторож держит машинный список p3-ledger234.json
// против прозы и реестра: новая строка «Невидимое/Видимое P3» в прозе
// без записи, запись без прозы, дубль, выдуманное закрытие, расхождение
// снимка реестра и смешение единиц счёта краснеют поименно. Классификацию
// 1096 строк сторож не выдумывает: она по записи 07:39 — при следующем
// пересчёте после заморозки и дедупа, а снимок здесь только сверяется.
// Проза и реестр живут вне дерева приложения, поэтому пути передаются
// явно: node tools/p3-ledger234.cjs --prose=<журнал> --prose=<лог QC>
// --registry=<defect-ledger.csv>
const fs = require('node:fs');
const path = require('node:path');

const LEDGER_PATH = path.join(__dirname, 'p3-ledger234.json');
const P3_PROSE_LINE = /^- (?:Невидимое|Видимое) P3 /;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body.map((cells) =>
    Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ''])),
  );
}

function validateLedger(ledger, options = {}) {
  const problems = [];
  const bad = (message) => problems.push(message);
  if (ledger?.schema !== 1) bad('schema списка P3 не равна 1');
  const units = ledger?.units || {};
  const queue = units.queuePackagesLines || {};
  if (queue.closed + queue.open !== queue.total || queue.exact !== false) {
    bad(
      `очередь пакетов-строк не сходится: ${queue.closed}+${queue.open} != ${queue.total} или exact не false`,
    );
  }
  const registry = units.defectRegistryRows || {};
  if (registry.queuePackages + registry.proofAssertions !== registry.total) {
    bad(
      `строки реестра дефектов не сходятся: ${registry.queuePackages}+${registry.proofAssertions} != ${registry.total}`,
    );
  }
  if (
    !Number.isInteger(registry.severityUnclassifiedInSource) ||
    registry.severityUnclassifiedInSource < 0 ||
    registry.severityUnclassifiedInSource > registry.total
  ) {
    bad('число неклассифицированных по тяжести строк реестра вне диапазона');
  }
  const registry338 = units.registry338 || {};
  if (!(registry338.worksAtMost <= registry338.rows)) {
    bad('работ реестра 338 больше, чем строк: единицы смешаны');
  }
  const entries = Array.isArray(ledger?.entries) ? ledger.entries : [];
  if (!entries.length) bad('машинный список P3 пуст');
  const seenIds = new Set();
  const seenMarkers = new Set();
  for (const entry of entries) {
    if (!entry.id || seenIds.has(entry.id)) bad(`дубль или пустой id записи P3: ${entry.id}`);
    seenIds.add(entry.id);
    if (!entry.proseMarker || seenMarkers.has(entry.proseMarker)) {
      bad(`дубль или пустой маркер прозы записи ${entry.id}`);
    }
    seenMarkers.add(entry.proseMarker);
    if (!['P3', 'accounting-remainder'].includes(entry.severity)) {
      bad(`запись ${entry.id}: тяжесть ${entry.severity} не из списка P3/остатков`);
    }
    if (entry.status !== 'open-in-prose-0739' || entry.closureEvidence !== null) {
      bad(`запись ${entry.id}: закрытие без доказательства в прозе 07:39 не допускается`);
    }
    if (!entry.title || !entry.source?.timeCet || !entry.source?.qcEntryCet) {
      bad(`запись ${entry.id}: нет поименного названия или источника`);
    }
  }
  if (options.proseTexts) {
    const prose = options.proseTexts.join('\n');
    for (const entry of entries) {
      if (!prose.includes(entry.proseMarker)) {
        bad(`запись ${entry.id} отсутствует в прозе: ${entry.proseMarker}`);
      }
    }
    for (const line of prose.split('\n')) {
      if (!P3_PROSE_LINE.test(line)) continue;
      const matches = entries.filter((entry) => line.includes(entry.proseMarker));
      if (matches.length !== 1) {
        bad(`строка P3 в прозе без ровно одной записи списка: ${line.slice(0, 120)}`);
      }
    }
  }
  if (options.registryCsvText !== undefined) {
    const rows = parseCsv(options.registryCsvText);
    const kinds = {};
    const ids = new Set();
    let unclassified = 0;
    for (const row of rows) {
      kinds[row.kind] = (kinds[row.kind] || 0) + 1;
      if (ids.has(row.id)) bad(`дубль id в реестре дефектов: ${row.id}`);
      ids.add(row.id);
      if (row.severity === 'unclassified-in-source') unclassified += 1;
      else bad(`строка реестра ${row.id} классифицирована (${row.severity}) вне снимка списка`);
    }
    if (rows.length !== registry.total) {
      bad(`строк реестра ${rows.length}, в снимке списка ${registry.total}`);
    }
    if ((kinds['queue-package'] || 0) !== registry.queuePackages) {
      bad(
        `пакетов очереди в реестре ${kinds['queue-package'] || 0}, в снимке ${registry.queuePackages}`,
      );
    }
    if ((kinds['proof-assertion'] || 0) !== registry.proofAssertions) {
      bad(
        `proof-утверждений в реестре ${kinds['proof-assertion'] || 0}, в снимке ${registry.proofAssertions}`,
      );
    }
    if (unclassified !== registry.severityUnclassifiedInSource) {
      bad(
        `неклассифицированных строк ${unclassified}, в снимке ${registry.severityUnclassifiedInSource}`,
      );
    }
  }
  return problems;
}

function loadLedger() {
  return JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));
}

if (require.main === module) {
  const prosePaths = [];
  let registryPath = null;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--prose=')) prosePaths.push(arg.slice('--prose='.length));
    else if (arg.startsWith('--registry=')) registryPath = arg.slice('--registry='.length);
    else {
      console.error(`неизвестный аргумент: ${arg}`);
      process.exit(2);
    }
  }
  const options = {};
  if (prosePaths.length) {
    options.proseTexts = prosePaths.map((file) => fs.readFileSync(file, 'utf8'));
  }
  if (registryPath) options.registryCsvText = fs.readFileSync(registryPath, 'utf8');
  const problems = validateLedger(loadLedger(), options);
  if (problems.length) {
    for (const problem of problems) console.error(`КРАСНОЕ: ${problem}`);
    process.exit(1);
  }
  console.log(
    `список P3 зелёный: записей ${loadLedger().entries.length}, проза ${prosePaths.length} файл(ов), реестр ${registryPath ? 'сверен' : 'не передан'}`,
  );
}

module.exports = { LEDGER_PATH, loadLedger, parseCsv, validateLedger };
