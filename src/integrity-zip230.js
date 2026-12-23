// integrity-zip230.js — распил integrity-core4.js под baseline 2.3.4
// (заморозка 23 Dec 2026): parseZipCentralDirectory/parseZipEntries
// дословно из integrity-core4.js, API родителя прежний (реэкспорт ===).
const Core2 = require('./integrity-core2.js');
const { isSafeRelPath, foldRelPath } = Core2;
function parseZipCentralDirectory(buf, baseOffset) {
  // buf — хвост архива или весь архив; baseOffset — файловое смещение buf[0] (0 для целого архива). Кандидат EOCD принимается, только если сходится вся геометрия: комментарий ровно до конца буфера,
  // central directory заканчивается ровно там, где начинается EOCD, а заявленное число записей помещается в размер каталога. Иначе фальшивый EOCD, дописанный в хвост/комментарий, уводил бы разбор.
  const base = Number.isInteger(baseOffset) && baseOffset > 0 ? baseOffset : 0;
  // Проход 1 — строгий (комментарий ровно до конца буфера: настоящий хвост файла). Проход 2 — только геометрия: после настоящего EOCD дописан мусор/фальшивый EOCD, настоящий всё равно находится, а
  // фальшивый геометрией не сходится и не выбирается ни в одном.
  for (const strictComment of [true, false]) {
    for (let i = buf.length - 22; i >= 0; i--) {
      if (buf.readUInt32LE(i) !== 0x06054b50) continue;
      const commentLen = buf.readUInt16LE(i + 20);
      if (strictComment && i + 22 + commentLen !== buf.length) continue;
      const count = buf.readUInt16LE(i + 10);
      const countDisk = buf.readUInt16LE(i + 8);
      const cdSize = buf.readUInt32LE(i + 12);
      const cdOffset = buf.readUInt32LE(i + 16);
      if (countDisk !== count) continue;
      // KA24-230: ZIP64-сентинелы и многотомность EOCD не поддерживаются.
      if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) continue;
      if (buf.readUInt16LE(i + 4) !== 0 || buf.readUInt16LE(i + 6) !== 0) continue;
      if (cdOffset + cdSize !== base + i) continue;
      if (count === 0 ? cdSize !== 0 : cdSize < count * 46) continue;
      return { count, cdSize, cdOffset, eocdAt: i };
    }
  }
  throw new Error('repair-zip: не найден конец архива (EOCD)');
}
function parseZipEntries(cdBuf, expectedCount) {
  const entries = new Map();
  if (!cdBuf || typeof cdBuf.length !== 'number' || typeof cdBuf.readUInt32LE !== 'function')
    return entries;
  const seenFold = new Set();
  let p = 0;
  while (p + 46 <= cdBuf.length && cdBuf.readUInt32LE(p) === 0x02014b50) {
    const flags = cdBuf.readUInt16LE(p + 8);
    const method = cdBuf.readUInt16LE(p + 10);
    const crc = cdBuf.readUInt32LE(p + 16);
    const compressed = cdBuf.readUInt32LE(p + 20);
    const uncompressed = cdBuf.readUInt32LE(p + 24);
    const nameLen = cdBuf.readUInt16LE(p + 28);
    const extraLen = cdBuf.readUInt16LE(p + 30);
    const commentLen = cdBuf.readUInt16LE(p + 32);
    const localOffset = cdBuf.readUInt32LE(p + 42);
    const diskStart = cdBuf.readUInt16LE(p + 34);
    if (p + 46 + nameLen + extraLen + commentLen > cdBuf.length) {
      throw new Error('repair-zip: запись каталога выходит за его пределы');
    }
    const name = cdBuf.toString('utf8', p + 46, p + 46 + nameLen);
    // KA24-230: ZIP64-сентинелы (0xffffffff) и disk-number — отказ: наш путь такие архивы не читает, размеры не выдумываем.
    if (
      compressed === 0xffffffff ||
      uncompressed === 0xffffffff ||
      localOffset === 0xffffffff ||
      diskStart !== 0
    ) {
      throw new Error('repair-zip: ZIP64/мультидиск не поддерживается: ' + name);
    }
    // ZIP64 extra field (0x0001) — тот же отказ.
    let x = p + 46 + nameLen; // DH1404D16-ZDV01 проверка после цикла читает x в той же области
    for (; x + 4 <= p + 46 + nameLen + extraLen; ) {
      const fieldId = cdBuf.readUInt16LE(x);
      const fieldSize = cdBuf.readUInt16LE(x + 2);
      if (fieldId === 0x0001) throw new Error('repair-zip: ZIP64 extra: ' + name);
      // KL13-230: malformed extra — отказ, не молчаливая акцептация.
      if (x + 4 + fieldSize > p + 46 + nameLen + extraLen)
        throw new Error('repair-zip: битое extra-поле записи ' + name);
      x += 4 + fieldSize;
    }
    if (extraLen && x !== p + 46 + nameLen + extraLen)
      throw new Error('repair-zip: битое extra-поле записи ' + name);
    // ПРЕМОНТ230: traversal в имени и неподдерживаемый метод сжатия — отказ на разборе каталога, а не при записи файла.
    if (!isSafeRelPath(name)) throw new Error('repair-zip: небезопасное имя записи ' + name);
    // HI17-230: зашифрованная запись (бит 0/6) не распаковывается нашим путём — отказ на разборе, а не мусор вместо файла.
    if (flags & 0x41) throw new Error('repair-zip: зашифрованная запись ' + name);
    if (method !== 0 && method !== 8) {
      throw new Error('repair-zip: неподдерживаемый метод сжатия ' + method + ' записи ' + name);
    }
    if (seenFold.has(foldRelPath(name)))
      throw new Error('repair-zip: дублирующаяся запись ' + name);
    seenFold.add(foldRelPath(name));
    entries.set(name, { name, method, crc, compressed, uncompressed, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  // HI17-230: мусор/обрубок после каталога — каталог не тот, что заявлен.
  if (p !== cdBuf.length) {
    throw new Error('repair-zip: лишние байты после каталога архива');
  }
  if (expectedCount != null && entries.size !== expectedCount) {
    throw new Error(
      'repair-zip: каталог архива неполон (' + entries.size + ' из ' + expectedCount + ')',
    );
  }
  return entries;
}
module.exports = { parseZipCentralDirectory, parseZipEntries };
