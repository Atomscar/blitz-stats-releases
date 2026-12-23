'use strict';
/* П23WN234 (QC 18:24): подпись даты эталонов WN8 показывала дату
 * сборки комплекта (12.12.2026) вместо даты источника BlitzKit
 * (31.07.2026). Сторож: генератор pb берёт sourceTime, комплектный
 * pb несёт именно её. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');

test('П23WN234: дата эталонов — дата источника, не сборки', () => {
  const gen = fs.readFileSync(path.join(__dirname, 'build-averages-pb.cjs'), 'utf8');
  assert.ok(gen.includes('doc.sourceTime'), 'генератор pb не берёт sourceTime');
  const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'blitzkit-averages.json'), 'utf8'));
  assert.ok(doc.sourceTime, 'в базе нет sourceTime');
  const sourceSec = Math.floor(new Date(doc.sourceTime).getTime() / 1000);
  const pb = fs.readFileSync(path.join(ROOT, 'assets', 'offline', 'data', 'averages.pb'));
  // поле 3 varint в хвосте: tag 0x18 + varint секунд
  let found = null;
  for (let i = pb.length - 8; i < pb.length; i++) {
    if (pb[i] !== 0x18) continue;
    let v = 0n;
    let shift = 0n;
    for (let j = i + 1; j < pb.length; j++) {
      v |= BigInt(pb[j] & 0x7f) << shift;
      shift += 7n;
      if (!(pb[j] & 0x80)) break;
    }
    found = Number(v);
  }
  assert.equal(found, sourceSec, 'pb несёт не дату источника');
});
