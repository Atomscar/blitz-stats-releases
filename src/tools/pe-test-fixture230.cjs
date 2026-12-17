// pe-test-fixture230.cjs — фаза 38 (дедуп-B): общая тестовая
// фикстура PE с настоящим RT_VERSION ресурсом (DH1519-JD06:
// голая подстрока версии гейт не доказывает). Одна на
// build-makensis.test.cjs и phase23-frontCN.test.cjs.
'use strict';

function makePeVersionBuffer(opts) {
  const o = opts || {};
  const buf = Buffer.alloc(o.size || 4096);
  buf[0] = 0x4d;
  buf[1] = 0x5a; // MZ
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  if (o.machine) buf.writeUInt16LE(o.machine, 0x84);
  buf.writeUInt16LE(1, 0x80 + 6); // одна секция
  buf.writeUInt16LE(240, 0x80 + 20); // размер optional header PE32+
  const opt = 0x80 + 24;
  buf.writeUInt16LE(0x20b, opt);
  buf.writeUInt32LE(0x1000, opt + 112 + 16); // data directory ресурсов
  buf.writeUInt32LE(0x200, opt + 112 + 20);
  const sect = opt + 240;
  buf.writeUInt32LE(0x200, sect + 8);
  buf.writeUInt32LE(0x1000, sect + 12);
  buf.writeUInt32LE(0x200, sect + 16);
  buf.writeUInt32LE(0x400, sect + 20);
  const resDir = (off, name, target) => {
    buf.writeUInt16LE(1, off + 14);
    buf.writeUInt32LE(name, off + 16);
    buf.writeUInt32LE(target, off + 20);
  };
  resDir(0x400, 16, 0x80000018); // RT_VERSION
  resDir(0x418, 1, 0x80000030);
  resDir(0x430, 0x409, 0x48);
  const parts = [Buffer.from('VS_VERSIONINFO\0', 'utf16le')];
  let len = parts[0].length;
  for (const key of ['FileVersion', 'ProductVersion']) {
    const kb = Buffer.from(key + '\0', 'utf16le');
    parts.push(kb);
    len += kb.length;
    const pad = (4 - (len % 4)) % 4;
    if (pad) parts.push(Buffer.alloc(pad));
    len += pad;
    const vb = Buffer.from((o.version || '2.3.0.0') + '\0', 'utf16le');
    parts.push(vb);
    len += vb.length;
  }
  const versionData = Buffer.concat(parts);
  versionData.copy(buf, 0x500);
  buf.writeUInt32LE(0x1100, 0x448);
  buf.writeUInt32LE(versionData.length, 0x44c);
  return buf;
}

module.exports = { makePeVersionBuffer };
