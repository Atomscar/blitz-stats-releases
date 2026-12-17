// png-whole230.js — П25CI-PF03: единый целый PNG для всех карточек
// и экспортов exe. Обход чанков: сигнатура, IHDR первым, хотя бы
// один IDAT, IEND последним ровно в конце, CRC каждого чанка верен.
// Обрезанный рендер с верной сигнатурой целым не считается.
// ПDH0326D16-UH04: IHDR проверяется по существу (длина 13, размеры
// 1..16384 и не более 64 Мпикс, допустимые глубина/тип цвета,
// сжатие/фильтр/чересстрочность), IDAT обязан распаковываться ровно
// в пиксели заявленного размера с допустимыми байтами фильтра строк.
// PNG 0x0, 100000x100000 или с мусорным IDAT целым не считается:
// экспорт не сохраняет неоткрываемый файл с ответом «успех».
'use strict';
const zlib = require('node:zlib');
const PNG_CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function pngCrc32(buf, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i += 1) c = PNG_CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// Каналы по типу цвета и допустимые глубины битов (спецификация PNG).
const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const PNG_DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
// Ожидаемый размер распакованных данных: каждая строка — байт фильтра
// плюс пиксели строки; чересстрочный Adam7 считается по семи проходам.
function pngRawSize(width, height, bitDepth, colorType, interlace) {
  const bitsPerPixel = PNG_CHANNELS[colorType] * bitDepth;
  const passSize = (w, h) => (w <= 0 || h <= 0 ? 0 : h * (1 + Math.ceil((w * bitsPerPixel) / 8)));
  if (!interlace) return passSize(width, height);
  const passes = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
  ];
  let total = 0;
  for (const [x0, y0, dx, dy] of passes) {
    total += passSize(Math.ceil((width - x0) / dx), Math.ceil((height - y0) / dy));
  }
  return total;
}
function isWholePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 45) return false;
  if (buf.toString('hex', 0, 8) !== '89504e470d0a1a0a') return false;
  let off = 8;
  let first = true;
  let ihdr = null;
  let seenPlte = false;
  let plteEntries = 0;
  let seenTrns = false;
  let idatEnded = false;
  const idatParts = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || off + 12 + len > buf.length) return false;
    if (first && type !== 'IHDR') return false;
    if (pngCrc32(buf, off + 4, off + 8 + len) !== buf.readUInt32BE(off + 8 + len)) return false;
    const dataOff = off + 8;
    if (type === 'IHDR') {
      if (!first || len !== 13) return false;
      const width = buf.readUInt32BE(dataOff);
      const height = buf.readUInt32BE(dataOff + 4);
      const bitDepth = buf[dataOff + 8];
      const colorType = buf[dataOff + 9];
      if (width < 1 || width > 16384 || height < 1 || height > 16384) return false;
      if (width * height > 64 * 1024 * 1024) return false;
      if (!PNG_DEPTHS[colorType]?.includes(bitDepth)) return false;
      if (buf[dataOff + 10] !== 0 || buf[dataOff + 11] !== 0) return false;
      if (buf[dataOff + 12] !== 0 && buf[dataOff + 12] !== 1) return false;
      ihdr = { width, height, bitDepth, colorType, interlace: buf[dataOff + 12] };
    } else if (type === 'PLTE') {
      // ПDH0109D17-ZLP10: PLTE один, до IDAT, не для типов 0/4, число
      // цветов не больше 2^глубины палитрового типа.
      if (seenPlte || seenTrns || idatParts.length || len % 3 !== 0 || len === 0 || len > 768)
        return false;
      if (ihdr.colorType === 0 || ihdr.colorType === 4) return false;
      if (ihdr.colorType === 3 && len / 3 > 2 ** ihdr.bitDepth) return false;
      seenPlte = true;
      plteEntries = len / 3;
    } else if (type === 'tRNS') {
      // ПDH0109D17-ZLP10: tRNS один, до IDAT и после PLTE; запрещён
      // при альфа-типах 4/6, длина по типу цвета (0:2, 2:6, 3:<=PLTE).
      if (seenTrns || idatParts.length) return false;
      if (ihdr.colorType === 4 || ihdr.colorType === 6) return false;
      if (ihdr.colorType === 0 && len !== 2) return false;
      if (ihdr.colorType === 2 && len !== 6) return false;
      if (ihdr.colorType === 3 && (!seenPlte || len === 0 || len > plteEntries)) return false;
      seenTrns = true;
    } else if (type === 'IDAT') {
      if (ihdr.colorType === 3 && !seenPlte) return false;
      if (idatEnded) return false; // IDAT-чанки обязаны идти подряд
      idatParts.push(buf.subarray(dataOff, dataOff + len));
    } else if (type === 'IEND') {
      if (len !== 0 || off + 12 + len !== buf.length || !idatParts.length) return false;
      const expected = pngRawSize(
        ihdr.width,
        ihdr.height,
        ihdr.bitDepth,
        ihdr.colorType,
        ihdr.interlace,
      );
      let raw;
      try {
        raw = zlib.inflateSync(Buffer.concat(idatParts), { maxOutputLength: expected + 1 });
      } catch (_e) {
        return false;
      }
      if (raw.length !== expected) return false;
      // Байт фильтра каждой строки — только 0..4.
      const bitsPerPixel = PNG_CHANNELS[ihdr.colorType] * ihdr.bitDepth;
      const rowBytes = (w) => 1 + Math.ceil((w * bitsPerPixel) / 8);
      let pos = 0;
      const checkRows = (w, h) => {
        if (w <= 0 || h <= 0) return true;
        const step = rowBytes(w);
        for (let y = 0; y < h; y += 1) {
          if (raw[pos + y * step] > 4) return false;
          // ПDH0109D17-ZLP10: индекс палитры каждого пикселя обязан
          // существовать в PLTE (глубины 1/2/4 — упакованные индексы).
          if (ihdr.colorType === 3) {
            const rowOff = pos + y * step + 1;
            if (ihdr.bitDepth === 8) {
              for (let x = 0; x < w; x += 1) if (raw[rowOff + x] >= plteEntries) return false;
            } else {
              const perByte = 8 / ihdr.bitDepth;
              const mask = 2 ** ihdr.bitDepth - 1;
              for (let x = 0; x < w; x += 1) {
                const byte = raw[rowOff + Math.floor(x / perByte)];
                const shift = 8 - ihdr.bitDepth * ((x % perByte) + 1);
                if (((byte >> shift) & mask) >= plteEntries) return false;
              }
            }
          }
        }
        pos += h * step;
        return true;
      };
      if (!ihdr.interlace) return checkRows(ihdr.width, ihdr.height);
      const passes = [
        [0, 0, 8, 8],
        [4, 0, 8, 8],
        [0, 4, 4, 8],
        [2, 0, 4, 4],
        [0, 2, 2, 4],
        [1, 0, 2, 2],
        [0, 1, 1, 2],
      ];
      for (const [x0, y0, dx, dy] of passes) {
        if (!checkRows(Math.ceil((ihdr.width - x0) / dx), Math.ceil((ihdr.height - y0) / dy))) {
          return false;
        }
      }
      return true;
    }
    // ПDH0109D17-ZLP10: неизвестный критичный чанк (заглавная первая
    // буква вне IHDR/PLTE/IDAT/IEND) — не целый PNG по спецификации.
    if (/^[A-Z]/.test(type) && !['IHDR', 'PLTE', 'IDAT', 'IEND'].includes(type)) return false;
    if (type !== 'IDAT' && idatParts.length) idatEnded = true;
    first = false;
    off += 12 + len;
  }
  return false;
}
module.exports = { isWholePng };
