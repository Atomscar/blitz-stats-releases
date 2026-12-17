// replay-tree-mutator230.cjs — ПФАЗЗ6-230 (2.3.0): structure-aware
// мутатор дерева реплея. Мутирует не случайные байты, а структуру:
// записи ZIP (имена/размеры/метод/CRC/EOCD), дерево meta.json
// (типы/глубина/ключи), опкоды и длины pickle battle_results.dat.
// Оракул: parseReplay либо честно бросает Error, либо возвращает
// запись с конечными числами; зависание/взрыв памяти/pollution —
// провал. Плюс complexity/image fuzz OCR-ядра в тесте.
'use strict';
const zlib = require('node:zlib');
const Oracles = require('./fuzz-oracles230.cjs');

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = new Int32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[i] = c;
    }
    crc32.table = table;
  }
  let crc = -1;
  for (const b of buf) crc = (crc >>> 8) ^ table[(crc ^ b) & 0xff];
  return (crc ^ -1) >>> 0;
}

// ZIP store/deflate из дерева записей [{name, data, method}].
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const method = entry.method == null ? 0 : entry.method;
    const stored = method === 8 ? zlib.deflateRawSync(entry.data) : entry.data;
    const crc = entry.crcOverride == null ? crc32(entry.data) : entry.crcOverride;
    const declared = entry.sizeOverride == null ? entry.data.length : entry.sizeOverride;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(declared, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, stored);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(declared, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + stored.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

// Pickle protocol 2: (arena_id:int, results:bytes) кортеж.
function buildPickle(arenaId, payload) {
  const head = Buffer.from([0x80, 0x02]);
  const intPart = Buffer.concat([
    Buffer.from([0x4a]),
    (() => {
      const b = Buffer.alloc(4);
      b.writeInt32LE(arenaId, 0);
      return b;
    })(),
  ]);
  const bytesHead = Buffer.alloc(5);
  bytesHead[0] = 0x42; // BINBYTES (py2 str)
  bytesHead.writeUInt32LE(payload.length, 1);
  return Buffer.concat([head, intPart, bytesHead, payload, Buffer.from([0x85, 0x2e])]);
}

function seedTree() {
  return [
    {
      name: 'meta.json',
      data: Buffer.from(
        JSON.stringify({ playerName: 'KoJlu6pu', mapId: 1, battleDuration: 300 }),
        'utf8',
      ),
    },
    { name: 'battle_results.dat', data: buildPickle(12345, Buffer.from([8, 1, 16, 2])) },
    { name: 'data.wotreplay', data: Buffer.from([1, 2, 3, 4]) },
  ];
}

// Структурные мутации дерева: каждая возвращает новое дерево.
function mutateTree(entries, rng, dictionary) {
  const tree = entries.map((e) => ({ ...e, data: Buffer.from(e.data) }));
  const op = Math.floor(rng() * 8);
  const pick = tree[Math.floor(rng() * tree.length)];
  if (op === 0) pick.name = dictionary[Math.floor(rng() * dictionary.length)];
  else if (op === 1) pick.sizeOverride = Math.floor(rng() * 0xffffffff);
  else if (op === 2) pick.crcOverride = Math.floor(rng() * 0xffffffff);
  else if (op === 3) pick.method = [0, 8, 9, 99][Math.floor(rng() * 4)];
  else if (op === 4) pick.data = Oracles.mutateBytes(pick.data, rng, dictionary);
  else if (op === 5) tree.push({ name: pick.name, data: Buffer.from(pick.data) });
  else if (op === 6 && tree.length > 1) tree.splice(Math.floor(rng() * tree.length), 1);
  else {
    // Глубокое/отравленное дерево meta.json.
    const meta = tree.find((e) => e.name === 'meta.json');
    if (meta) {
      let deep = { __proto__: { polluted: 1 }, playerName: 42, mapId: 'x'.repeat(5000) };
      for (let i = 0; i < 60; i++) deep = { a: deep };
      meta.data = Buffer.from(JSON.stringify(deep), 'utf8');
    }
  }
  return tree;
}

module.exports = { buildZip, buildPickle, seedTree, mutateTree, crc32 };
