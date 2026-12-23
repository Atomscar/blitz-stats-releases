'use strict';
/* П23RB234 (QC 18:49): ремонтный архив привязан к подписанному
 * манифесту целостности поименно — набор записей и SHA-256 каждой
 * записи равны манифесту (без resources/app.asar, его в zip нет).
 * Чужой архив той же версии и архив с недостающей записью красные. */
const crypto = require('node:crypto');
const fs = require('node:fs');
const zlib = require('node:zlib');

function repairBindingProblems(entryShaByName, manifest) {
  const problems = [];
  const files = manifest && manifest.files;
  if (!files || typeof files !== 'object') return ['манифест целостности без files'];
  const expected = new Map(Object.entries(files).filter(([name]) => name !== 'resources/app.asar'));
  for (const [name, meta] of expected) {
    const got = entryShaByName.get(name);
    if (!got) problems.push('в ремонтном архиве нет записи манифеста: ' + name);
    else if (got !== String(meta.sha256 || '').toLowerCase())
      problems.push('SHA-256 записи ремонтного архива не равен манифесту: ' + name);
  }
  for (const name of entryShaByName.keys()) {
    if (!expected.has(name))
      problems.push('лишняя запись ремонтного архива вне манифеста: ' + name);
  }
  return problems;
}

async function repairEntryShas(zipPath) {
  const ZipCore = require('../integrity-core4.js');
  const buf = fs.readFileSync(zipPath);
  const tailLen = Math.min(buf.length, 4 * 1024 * 1024);
  const eocd = ZipCore.parseZipCentralDirectory(
    buf.subarray(buf.length - tailLen),
    buf.length - tailLen,
  );
  const entries = ZipCore.parseZipEntries(
    buf.subarray(eocd.cdOffset, eocd.cdOffset + eocd.cdSize),
    eocd.count,
  );
  const shas = new Map();
  for (const entry of entries.values()) {
    const nameLen = buf.readUInt16LE(entry.localOffset + 26);
    const extraLen = buf.readUInt16LE(entry.localOffset + 28);
    const dataStart = entry.localOffset + 30 + nameLen + extraLen;
    const compressed = buf.subarray(dataStart, dataStart + entry.compressed);
    const data = entry.method === 8 ? zlib.inflateRawSync(compressed) : compressed;
    if (data.length !== entry.uncompressed)
      throw new Error('размер записи не сходится: ' + entry.name);
    if (ZipCore.crc32(data, 0) !== entry.crc)
      throw new Error('CRC записи не сходится: ' + entry.name);
    shas.set(entry.name, crypto.createHash('sha256').update(data).digest('hex'));
  }
  return shas;
}

async function main(argv) {
  const zipPath = argv[0];
  const manifestPath = argv[1];
  if (!zipPath || !manifestPath) {
    console.error('usage: repair-binding234.cjs <Repair.zip> <integrity-manifest.json>');
    return 2;
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const problems = repairBindingProblems(await repairEntryShas(zipPath), manifest);
  if (problems.length) {
    for (const p of problems) console.error('FAIL: ' + p);
    return 1;
  }
  console.log('OK: ремонтный архив привязан к манифесту целостности поименно');
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error('FAIL: ' + e.message);
      process.exit(1);
    },
  );
}

module.exports = { repairBindingProblems, repairEntryShas };
