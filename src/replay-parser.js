/* Blitz Stats — парсер реплеев World of Tanks Blitz (.wotbreplay).
 *
 * Чистый JavaScript, ноль зависимостей, работает в браузере и в Node.
 * Файл реплея никуда не отправляется: всё парсится локально.
 *
 * Формат (по опубликованной документации eigenein/wotbreplay-parser,
 * MIT, https://github.com/eigenein/wotbreplay-parser):
 *   .wotbreplay — это ZIP-архив (deflate) с тремя файлами:
 *     meta.json          — JSON: playerName, mapId/mapName, battleDuration,
 *                          vehicleCompDescriptor (tank_id), playerVehicleName…
 *     battle_results.dat — Python Pickle, кортеж из 2 элементов:
 *                          (arena_unique_id: int, protobuf: bytes)
 *     data.wotreplay     — поток пакетов боя (для ленты НЕ нужен, игнорируется)
 *   Внутри protobuf — BattleResults: победитель, время, автор боя,
 *   игроки (ник, клан, команда, взвод) и результаты каждого
 *   (урон, фраги, опыт, кредиты, выстрелы, блокированный урон…).
 *
 * ВАЖНО про безопасность pickle: pickle в общем случае — исполняемый
 * формат. Здесь реализован строгий мини-парсер с белым списком опкодов:
 * поддерживаются только скаляры/байты/кортежи, никаких GLOBAL/REDUCE/
 * BUILD и т.п. Чужой .wotbreplay-файл не может выполнить код.
 *
 * Ограничения v1 (см. README.md):
 * - Карта имён карт — только те id, что задокументированы в парсере
 *   (до id 71, версия игры ~10.1, 2023 г.). Новые карты берутся из
 *   meta.mapName. Имена танков соперников — только tank_id, пока нет
 *   ключа WG для encyclopedia/vehicles (имена резолвит страница ленты).
 * - Поле mm_rating → отображаемый рейтинг = 3000 + mm_rating * 10.
 * - data.wotreplay (пакеты, таймлайн боя) не парсится.
 */
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BlitzReplayParser = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // ---------- справочники (из опубликованной модели парсера) ----------
  var MAPS = {
    2: 'Desert Sands',
    3: 'Middleburg',
    4: 'Copperfield',
    5: 'Alpenstadt',
    6: 'Mines',
    7: 'Dead Rail',
    8: 'Fort Despair',
    9: 'Himmelsdorf',
    10: 'Black Goldville',
    11: 'Oasis Palms',
    12: 'Ghost Factory',
    14: 'Molendijk',
    15: 'Port Bay',
    19: 'Winter Malinovka',
    20: 'Castilla',
    21: 'Canal',
    23: 'Vineyards',
    25: 'Yamato Harbor',
    27: 'Canyon',
    30: 'Mayan Ruins',
    31: 'Dynasty Pearl',
    35: 'Naval Frontier',
    38: 'Falls Creek',
    40: 'New Bay',
    42: 'Normandy',
    71: 'Wasteland',
  };
  var ROOM_TYPES = {
    0: 'Любой',
    1: 'Обычный бой',
    2: 'Тренировочная комната',
    4: 'Турнир',
    5: 'Быстрый турнир',
    7: 'Рейтинговый бой',
    8: 'Безумные игры',
    22: 'Реалистичный бой',
    23: 'Восстание',
    24: 'Гравитация',
    25: 'Стычка',
    26: 'Огненные игры',
  };
  var TEAM_NAMES = { 1: 'Команда 1', 2: 'Команда 2' };

  function mapName(mapId, metaMapName) {
    if (mapId != null && MAPS[mapId]) return MAPS[mapId];
    if (metaMapName) return prettifyName(metaMapName);
    return mapId != null ? 'Карта #' + mapId : null;
  }
  function prettifyName(s) {
    if (typeof s !== 'string' || !s.trim()) return null;
    return s.replace(/_/g, ' ').trim() || null;
  }
  // playerVehicleName вида "A140_ASTRON_REX_105" -> "ASTRON REX 105".
  function prettifyVehicleName(s) {
    if (typeof s !== 'string' || !s.trim()) return null;
    var t = s
      .replace(/^[A-Za-z]+\d+_/, '')
      .replace(/_/g, ' ')
      .trim();
    return t || s;
  }

  // ---------- CRC32 (нужен для проверки ZIP) ----------
  var CRC_TABLE = (() => {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    var c = 0xffffffff;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // ---------- ZIP: чтение (stored + deflate) ----------
  function u16le(d, o) {
    return d[o] | (d[o + 1] << 8);
  }
  function u32le(d, o) {
    return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
  }
  function decodeUtf8(u8) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8);
    var s = '',
      i;
    for (i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return s;
  }

  async function inflateRaw(data, cap) {
    // ПГ-РЕП230: распаковка ограничена заявленным размером ДО выделения
    // памяти под результат (zip-bomb с врущим заголовком).
    var limit = typeof cap === 'number' && cap >= 0 ? cap : ZIP_MAX_ENTRY_BYTES;
    if (typeof require === 'function' && typeof Buffer !== 'undefined') {
      var zlib = require('zlib');
      try {
        return new Uint8Array(
          zlib.inflateRawSync(Buffer.from(data), { maxOutputLength: limit + 1 }),
        );
      } catch (e) {
        if (
          e &&
          (e.code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|too large/i.test(e.message))
        ) {
          throw new Error(
            'bad-zip: inflate cap/limit превышен (заявленный размер меньше фактического)',
          );
        }
        throw e;
      }
    }
    if (typeof DecompressionStream !== 'undefined') {
      var ds = new DecompressionStream('deflate-raw');
      var stream = new Blob([data]).stream().pipeThrough(ds);
      var reader = stream.getReader();
      var chunks = [];
      var totalLen = 0;
      for (;;) {
        var part = await reader.read();
        if (part.done) break;
        totalLen += part.value.length;
        if (totalLen > limit) {
          try {
            await reader.cancel();
          } catch (e) {
            /* cap уже сработал */
          }
          throw new Error(
            'bad-zip: inflate cap/limit превышен (заявленный размер меньше фактического)',
          );
        }
        chunks.push(part.value);
      }
      var out = new Uint8Array(totalLen);
      var off = 0;
      chunks.forEach((c) => {
        out.set(c, off);
        off += c.length;
      });
      return out;
    }
    throw new Error('inflate недоступен: нужен браузер с DecompressionStream');
  }

  // Лимиты ZIP (zip-bomb guard, 2.2.9 ПРЕПЛ): настоящий реплей — 3
  // файла и единицы МБ; всё сильно больше — не реплей, а атака/мусор.
  var ZIP_MAX_ENTRIES = 64;
  var ZIP_MAX_ENTRY_BYTES = 128 * 1024 * 1024;
  var ZIP_MAX_TOTAL_BYTES = 256 * 1024 * 1024;

  // Возвращает Map: имя файла -> Uint8Array (сжатые данные распаковываются).
  async function readZip(buf) {
    var d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (d.length < 22 || d[0] !== 0x50 || d[1] !== 0x4b) {
      throw new Error('not-a-replay: файл не является ZIP-архивом (.wotbreplay — это ZIP)');
    }
    // Ищем End Of Central Directory (сигнатура 0x06054b50), сканируя с конца.
    var eocd = -1;
    for (var i = d.length - 22; i >= 0 && i >= d.length - 22 - 65557; i--) {
      if (d[i] === 0x50 && d[i + 1] === 0x4b && d[i + 2] === 0x05 && d[i + 3] === 0x06) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new Error('bad-zip: не найден End Of Central Directory');
    var total = u16le(d, eocd + 10);
    var cdOffset = u32le(d, eocd + 16);
    if (total > ZIP_MAX_ENTRIES)
      throw new Error('bad-zip: слишком много файлов в архиве (' + total + ')');
    if (cdOffset > d.length) throw new Error('bad-zip: central directory вне файла');
    var files = new Map();
    var totalBytes = 0;
    var p = cdOffset;
    for (var n = 0; n < total; n++) {
      if (p + 46 > d.length || u32le(d, p) !== 0x02014b50)
        throw new Error('bad-zip: повреждена central directory');
      var method = u16le(d, p + 10);
      var crc = u32le(d, p + 16);
      var compSize = u32le(d, p + 20);
      var uncompSize = u32le(d, p + 24);
      var nameLen = u16le(d, p + 28);
      var extraLen = u16le(d, p + 30);
      var commentLen = u16le(d, p + 32);
      var localOff = u32le(d, p + 42);
      if (p + 46 + nameLen + extraLen + commentLen > d.length)
        throw new Error('bad-zip: повреждена central directory');
      var name = decodeUtf8(d.subarray(p + 46, p + 46 + nameLen));
      // Дубли имён не «побеждают молча»: второй battle_results.dat —
      // подмена результата боя, такой архив отклоняется целиком.
      if (files.has(name)) throw new Error('bad-zip: дублирующийся файл в архиве: ' + name);
      if (uncompSize > ZIP_MAX_ENTRY_BYTES || compSize > ZIP_MAX_ENTRY_BYTES)
        throw new Error('bad-zip: файл слишком большой: ' + name);
      totalBytes += uncompSize;
      if (totalBytes > ZIP_MAX_TOTAL_BYTES)
        throw new Error('bad-zip: суммарный размер архива слишком большой');
      // Local file header.
      if (localOff + 30 > d.length || u32le(d, localOff) !== 0x04034b50)
        throw new Error('bad-zip: поврежден local header: ' + name);
      var lhNameLen = u16le(d, localOff + 26);
      var lhExtraLen = u16le(d, localOff + 28);
      if (localOff + 30 + lhNameLen + lhExtraLen > d.length)
        throw new Error('bad-zip: поврежден local header: ' + name);
      var localName = decodeUtf8(d.subarray(localOff + 30, localOff + 30 + lhNameLen));
      if (localName !== name) throw new Error('bad-zip: local/central имя не совпало: ' + name);
      var lhMethod = u16le(d, localOff + 8);
      if (lhMethod !== method) throw new Error('bad-zip: local/central метод не совпал: ' + name);
      var lhFlags = u16le(d, localOff + 6);
      if (!(lhFlags & 0x08)) {
        if (
          u32le(d, localOff + 14) !== crc ||
          u32le(d, localOff + 18) !== compSize ||
          u32le(d, localOff + 22) !== uncompSize
        )
          throw new Error('bad-zip: local/central заголовки не совпали: ' + name);
      }
      var dataStart = localOff + 30 + lhNameLen + lhExtraLen;
      if (dataStart + compSize > d.length)
        throw new Error('bad-zip: данные файла вне архива: ' + name);
      var raw = d.subarray(dataStart, dataStart + compSize);
      var data;
      if (method === 0) data = raw.slice();
      else if (method === 8) data = await inflateRaw(raw, uncompSize);
      else throw new Error('unsupported-zip-method: метод сжатия ' + method + ' в файле ' + name);
      // Заявленный размер обязан совпасть с фактическим: заголовок,
      // врущий про размер, — признак zip-бомбы/подмены.
      if (data.length !== uncompSize)
        throw new Error('bad-zip: размер файла не совпал с заголовком: ' + name);
      if (crc32(data) !== crc) throw new Error('bad-zip: CRC не совпал: ' + name);
      files.set(name, data);
      p += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  // ---------- Pickle: строгий мини-парсер (белый список опкодов) ----------
  // Поддерживается ровно то, что нужно для battle_results.dat:
  // PROTO, LONG1/LONG4/LONG, BININT1/BININT2/BININT, INT,
  // BINSTRING/SHORT_BINSTRING, BINBYTES/SHORT_BINBYTES,
  // BINUNICODE/SHORT_BINUNICODE, NONE, NEWFALSE/NEWTRUE,
  // TUPLE/TUPLE1/TUPLE2/TUPLE3, MARK, BINPUT/BINGET/LONG_BINPUT/LONG_BINGET,
  // STOP. Всё остальное (GLOBAL, REDUCE, BUILD, INST…) — ошибка.
  function parsePickleTuple(buf) {
    var d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var pos = 0;
    var stack = [];
    var memo = {};
    var marks = []; // стек MARK: вложенные кортежи (1,(2,3))
    var frameEnd = null;
    function tupleDepth(v) {
      if (!Array.isArray(v)) return 0;
      var work = [[v, 1]];
      var max = 0;
      while (work.length) {
        var cur = work.pop();
        if (cur[1] > max) max = cur[1];
        if (max > 50) return max;
        for (var i = 0; i < cur[0].length; i++) {
          if (Array.isArray(cur[0][i])) work.push([cur[0][i], cur[1] + 1]);
        }
      }
      return max;
    }
    function pushTuple(v) {
      // Кап вложенности: глубже 50 — усекаем в null, стек/рекурсия
      // потребителей не растут до тысяч на враждебном файле.
      stack.push(tupleDepth(v) > 50 ? null : v);
    }

    function need(n) {
      if (pos + n > d.length) throw new Error('bad-pickle: обрезанный файл battle_results.dat');
    }
    function u8() {
      need(1);
      return d[pos++];
    }
    function i32le() {
      need(4);
      var v = d[pos] | (d[pos + 1] << 8) | (d[pos + 2] << 16) | (d[pos + 3] << 24);
      pos += 4;
      return v;
    }
    function u32leB() {
      return i32le() >>> 0;
    }
    function bytes(n) {
      need(n);
      var b = d.slice(pos, pos + n);
      pos += n;
      return b;
    }
    function longLE(nbytes) {
      // Python LONG — знаковый, little-endian two's complement:
      // 0xFF — это -1, а не 255. Id арены положителен и идёт с
      // завершающим 0x00, поэтому знак его не трогает.
      if (nbytes > 32) throw new Error('bad-pickle: LONG слишком длинный');
      var b = bytes(nbytes),
        v = 0n;
      for (var i = nbytes - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i]);
      if (nbytes > 0 && b[nbytes - 1] & 0x80) v -= 1n << BigInt(8 * nbytes);
      return v;
    }
    function readU64len() {
      need(8);
      var v = 0n;
      for (var i = 7; i >= 0; i--) v = (v << 8n) | BigInt(d[pos + i]);
      pos += 8;
      if (v > 0x7fffffffn) throw new Error('bad-pickle: слишком большая длина');
      return Number(v);
    }

    for (;;) {
      if (stack.length > 10000) throw new Error('bad-pickle: стек слишком глубокий');
      if (pos >= d.length) throw new Error('bad-pickle: нет STOP в battle_results.dat');
      var op = u8();
      switch (op) {
        case 0x80: {
          var proto = u8();
          if (proto > 5) throw new Error('bad-pickle: protocol ' + proto);
          break;
        } // PROTO
        case 0x8a: {
          var ln = u8();
          stack.push(longLE(ln));
          break;
        } // LONG1
        case 0x8b: {
          var ln4 = i32le();
          if (ln4 < 0 || ln4 > 16) throw new Error('bad-pickle: LONG4 len');
          stack.push(longLE(ln4));
          break;
        } // LONG4
        case 0x4c: {
          // LONG (десятичный ASCII до 'L')
          var s = '';
          for (;;) {
            var ch = u8();
            if (ch === 0x4c) break;
            s += String.fromCharCode(ch);
            if (s.length > 40) throw new Error('bad-pickle: LONG слишком длинный');
          }
          if (!/^-?\d+$/.test(s)) throw new Error('bad-pickle: LONG не число');
          stack.push(BigInt(s));
          break;
        }
        case 0x4b:
          stack.push(u8());
          break; // BININT1
        case 0x4d: {
          need(2);
          stack.push(d[pos] | (d[pos + 1] << 8));
          pos += 2;
          break;
        } // BININT2
        case 0x4a:
          stack.push(i32le());
          break; // BININT
        case 0x49: {
          // INT (ASCII)
          var si = '';
          for (;;) {
            var c2 = u8();
            if (c2 === 0x0a) break;
            si += String.fromCharCode(c2);
            if (si.length > 20) throw new Error('bad-pickle: INT слишком длинный');
          }
          if (!/^-?\d+$/.test(si)) throw new Error('bad-pickle: INT не число');
          stack.push(parseInt(si, 10));
          break;
        }
        case 0x54: {
          var l = i32le();
          if (l < 0) throw new Error('bad-pickle: BINSTRING len');
          stack.push(bytes(l));
          break;
        } // BINSTRING
        case 0x55: {
          var l2 = u8();
          stack.push(bytes(l2));
          break;
        } // SHORT_BINSTRING
        case 0x42: {
          var l3 = i32le();
          if (l3 < 0) throw new Error('bad-pickle: BINBYTES len');
          stack.push(bytes(l3));
          break;
        } // BINBYTES
        case 0x43: {
          var l4 = u8();
          stack.push(bytes(l4));
          break;
        } // SHORT_BINBYTES
        case 0x8e: {
          // BINBYTES8: 8-байтовая длина
          var l8r = readU64len();
          stack.push(bytes(l8r));
          break;
        }
        case 0x58: {
          var lu = i32le();
          if (lu < 0) throw new Error('bad-pickle: BINUNICODE len');
          stack.push(decodeUtf8(bytes(lu)));
          break;
        } // BINUNICODE
        case 0x8c: {
          var lu2 = u8();
          stack.push(decodeUtf8(bytes(lu2)));
          break;
        } // SHORT_BINUNICODE
        case 0x8d: {
          // BINUNICODE8: 8-байтовая длина
          var lu8 = readU64len();
          stack.push(decodeUtf8(bytes(lu8)));
          break;
        }
        case 0x29:
          stack.push([]);
          break; // EMPTY_TUPLE
        case 0x94: {
          // MEMOIZE: запомнить вершину стека под следующим номером
          if (!stack.length) throw new Error('bad-pickle: MEMOIZE на пустом стеке');
          var idx = 0;
          for (var k in memo) idx++;
          memo[idx] = stack[stack.length - 1];
          break;
        }
        case 0x95: {
          // FRAME: длина обязана совпасть с оставшимися байтами фрейма;
          // предыдущий фрейм к этому моменту должен быть исчерпан точно.
          if (frameEnd != null && pos - 1 !== frameEnd)
            throw new Error('bad-pickle: FRAME длина не совпала с содержимым');
          var frameLen = readU64len();
          if (frameLen > d.length - pos) throw new Error('bad-pickle: FRAME длина больше файла');
          frameEnd = pos + frameLen;
          break;
        }
        case 0x4e:
          stack.push(null);
          break; // NONE
        case 0x89:
          stack.push(false);
          break; // NEWFALSE
        case 0x88:
          stack.push(true);
          break; // NEWTRUE
        case 0x28:
          marks.push(stack.length);
          break; // MARK
        case 0x85: {
          // TUPLE1
          if (!stack.length) throw new Error('bad-pickle: пустой стек TUPLE1');
          pushTuple([stack.pop()]);
          break;
        }
        case 0x86: {
          // TUPLE2
          if (stack.length < 2) throw new Error('bad-pickle: пустой стек TUPLE2');
          var b2 = stack.pop(),
            a2 = stack.pop();
          pushTuple([a2, b2]);
          break;
        }
        case 0x87: {
          // TUPLE3
          if (stack.length < 3) throw new Error('bad-pickle: пустой стек TUPLE3');
          var c3 = stack.pop(),
            b3 = stack.pop(),
            a3 = stack.pop();
          pushTuple([a3, b3, c3]);
          break;
        }
        case 0x74: {
          // TUPLE (от верхнего MARK; вложенные MARK не теряются)
          if (!marks.length) throw new Error('bad-pickle: TUPLE без MARK');
          var markAt = marks.pop();
          if (markAt > stack.length) throw new Error('bad-pickle: MARK вне стека');
          pushTuple(stack.splice(markAt));
          break;
        }
        case 0x71: {
          if (!stack.length) throw new Error('bad-pickle: BINPUT на пустом стеке');
          memo[u8()] = stack[stack.length - 1];
          break;
        } // BINPUT
        case 0x72: {
          if (!stack.length) throw new Error('bad-pickle: LONG_BINPUT на пустом стеке');
          var lb = u32leB();
          memo[lb] = stack[stack.length - 1];
          break;
        } // LONG_BINPUT (4 байта LE)
        case 0x68: {
          var g = u8();
          if (!(g in memo)) throw new Error('bad-pickle: BINGET ' + g);
          stack.push(memo[g]);
          break;
        } // BINGET
        case 0x70: {
          // LONG_BINGET — 4 байта LE
          var gl = u32leB();
          if (!(gl in memo)) throw new Error('bad-pickle: LONG_BINGET ' + gl);
          stack.push(memo[gl]);
          break;
        }
        case 0x2e: {
          // STOP: хвостовых байтов и недочитанного фрейма быть не должно.
          if (stack.length !== 1)
            throw new Error('bad-pickle: после STOP на стеке ' + stack.length + ' значений');
          if (frameEnd != null && pos !== frameEnd)
            throw new Error('bad-pickle: FRAME длина не совпала с содержимым');
          if (pos !== d.length) throw new Error('bad-pickle: лишние байты после STOP');
          return stack[0];
        }
        default:
          throw new Error(
            'bad-pickle: запрещённый/неизвестный опкод 0x' +
              op.toString(16) +
              ' — такой battle_results.dat не поддерживается (возможно, другой протокол pickle)',
          );
      }
    }
  }

  // ---------- Protobuf: универсальный декодер по схеме BattleResults ----------
  function readVarint(d, pos) {
    var v = 0n,
      shift = 0n;
    for (var i = 0; i < 10; i++) {
      if (pos >= d.length) throw new Error('bad-protobuf: обрезанный varint');
      var b = d[pos++];
      if (i === 9 && (b & 0x7e) !== 0) throw new Error('bad-protobuf: varint переполняет 64 бита');
      v |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) return { value: v, pos: pos };
      shift += 7n;
    }
    throw new Error('bad-protobuf: слишком длинный varint');
  }
  function skipField(d, pos, wire) {
    if (wire === 0) return readVarint(d, pos).pos;
    if (wire === 1) {
      if (pos + 8 > d.length) throw new Error('bad-protobuf: обрезан fixed64');
      return pos + 8;
    }
    if (wire === 5) {
      if (pos + 4 > d.length) throw new Error('bad-protobuf: обрезан fixed32');
      return pos + 4;
    }
    if (wire === 2) {
      var r = readVarint(d, pos);
      if (r.value > BigInt(d.length - r.pos)) throw new Error('bad-protobuf: обрезан LEN');
      return r.pos + Number(r.value);
    }
    throw new Error('bad-protobuf: неизвестный wire type ' + wire);
  }
  // Декодирует сообщение в плоский объект {tag: [значения]}.
  // varint -> BigInt, LEN -> Uint8Array, fixed32 -> Uint8Array(4), fixed64 -> Uint8Array(8).
  function decodeMessage(d) {
    // Wire-тип не совпал со схемой (вместо LEN пришёл varint и т.п.) —
    // не падаем сырой ошибкой, а честно считаем сообщение пустым.
    if (!(d instanceof Uint8Array)) return {};
    var out = {};
    var pos = 0;
    while (pos < d.length) {
      var kr = readVarint(d, pos);
      pos = kr.pos;
      var key = Number(kr.value);
      var field = key >> 3,
        wire = key & 7;
      if (field <= 0 || field > 536870911)
        throw new Error('bad-protobuf: недопустимый номер поля ' + field);
      var val;
      if (wire === 0) {
        var vr = readVarint(d, pos);
        val = vr.value;
        pos = vr.pos;
      } else if (wire === 2) {
        var lr = readVarint(d, pos);
        pos = lr.pos;
        if (lr.value > BigInt(d.length - pos)) throw new Error('bad-protobuf: обрезан LEN');
        var len = Number(lr.value);
        val = d.slice(pos, pos + len);
        pos += len;
      } else if (wire === 5) {
        if (pos + 4 > d.length) throw new Error('bad-protobuf: обрезан fixed32');
        val = d.slice(pos, pos + 4);
        pos += 4;
      } else if (wire === 1) {
        if (pos + 8 > d.length) throw new Error('bad-protobuf: обрезан fixed64');
        val = d.slice(pos, pos + 8);
        pos += 8;
      } else throw new Error('bad-protobuf: неизвестный wire type ' + wire);
      (out[field] = out[field] || []).push(val);
    }
    return out;
  }
  function first(msg, tag) {
    // Сингулярное поле: семантика protobuf — побеждает последнее
    // значение, а не первое (дубль winnerTeam не воскрешает старое).
    var arr = msg[tag];
    return arr && arr.length ? arr[arr.length - 1] : undefined;
  }
  function asSigned(v) {
    if (typeof v !== 'bigint' && typeof v !== 'number') return null;
    if (typeof v === 'number' && !Number.isInteger(v)) return null;
    var n = BigInt.asIntN(64, BigInt(v));
    return n;
  }
  function asIntRange(v, min, max) {
    var n = asSigned(v);
    if (n == null || n < BigInt(min) || n > BigInt(max)) return null;
    return Number(n);
  }
  // Счётчик боя: знаковый int64, отрицательное/абсурдное/отсутствующее
  // — null (неизвестно), не 0 и не 1.8e19 из беззнаковой трактовки -1.
  function asCount(v) {
    return asIntRange(v, 0, 100000000);
  }
  function asNum(v) {
    return asIntRange(v, -100000000, 100000000);
  }
  function asId(v) {
    // account_id точнее 2^53 не округляем молча (коллизия join):
    // безопасный диапазон — числом, дальше — точной строкой.
    var b = asSigned(v);
    if (b == null || b <= 0n) return null;
    return b <= 9007199254740991n ? Number(b) : String(b);
  }
  function asStr(v) {
    if (!(v instanceof Uint8Array)) return null;
    var s = decodeUtf8(v).trim();
    return s ? s.slice(0, 128) : null;
  }
  function asF32(v) {
    if (!(v instanceof Uint8Array) || v.length < 4) return null;
    var f = new DataView(v.buffer, v.byteOffset, 4).getFloat32(0, true);
    return Number.isFinite(f) && Math.abs(f) <= 10000 ? f : null;
  }
  function asI32(v) {
    var n = asSigned(v);
    if (n == null) return null;
    return Number(BigInt.asIntN(32, n));
  }

  function decodeBattleResults(pb) {
    var m = decodeMessage(pb);
    var br = {
      modeMapId: asIntRange(first(m, 1), 0, 4294967295),
      timestampSecs: asIntRange(first(m, 2), 0, 4102444800),
      winnerTeam: asIntRange(first(m, 3), 0, 2),
      roomType: asIntRange(first(m, 9), 0, 1000),
      freeXp: asCount(first(m, 137)),
      author: null,
      players: [],
      playerResults: [],
    };
    var am = first(m, 8);
    if (am instanceof Uint8Array) {
      var a = decodeMessage(am);
      var hp = asI32(first(a, 1));
      br.author = {
        hitpointsLeft: hp != null && hp >= 0 && hp <= 100000 ? hp : null,
        totalCredits: asCount(first(a, 2)),
        totalXp: asCount(first(a, 3)),
        nShots: asCount(first(a, 4)),
        nHits: asCount(first(a, 5)),
        nSplashes: asCount(first(a, 6)),
        nPenetrations: asCount(first(a, 7)),
        damageDealt: asCount(first(a, 8)),
        accountId: asId(first(a, 101)),
        team: asIntRange(first(a, 102), 1, 2),
      };
    }
    (m[201] || []).forEach((raw) => {
      var p = decodeMessage(raw);
      var infoRaw = first(p, 2);
      var info = infoRaw instanceof Uint8Array ? decodeMessage(infoRaw) : {};
      var accountId = asId(first(p, 1));
      br.players.push({
        accountId: accountId,
        nickname: asStr(first(info, 1)) || (accountId != null ? 'Игрок #' + accountId : 'Игрок'),
        platoonId: asCount(first(info, 2)),
        team: asIntRange(first(info, 3), 1, 2),
        clanTag: asStr(first(info, 5)),
        rank: asIntRange(first(info, 9), 0, 100),
      });
    });
    (m[301] || []).forEach((raw) => {
      var pr = decodeMessage(raw);
      var infoRaw = first(pr, 2);
      var info = infoRaw instanceof Uint8Array ? decodeMessage(infoRaw) : {};
      var mm = asF32(first(info, 107));
      br.playerResults.push({
        resultId: asCount(first(pr, 1)),
        credits: asCount(first(info, 2)),
        baseXp: asCount(first(info, 3)),
        nShots: asCount(first(info, 4)),
        nHitsDealt: asCount(first(info, 5)),
        nPenetrationsDealt: asCount(first(info, 7)),
        damageDealt: asCount(first(info, 8)),
        damageAssisted1: asCount(first(info, 9)),
        damageAssisted2: asCount(first(info, 10)),
        nHitsReceived: asCount(first(info, 12)),
        nNonPenReceived: asCount(first(info, 13)),
        nPenReceived: asCount(first(info, 15)),
        nEnemiesDamaged: asCount(first(info, 17)),
        nEnemiesDestroyed: asCount(first(info, 18)),
        victoryPointsEarned: asCount(first(info, 32)),
        victoryPointsSeized: asCount(first(info, 33)),
        accountId: asId(first(info, 101)),
        tankId: asIntRange(first(info, 103), 1, 100000000),
        mmRating: mm,
        displayRating: mm == null ? null : Math.round(3000 + mm * 10),
        damageBlocked: asCount(first(info, 117)),
      });
    });
    return br;
  }

  function teamDamage(players, team) {
    var rows = players.filter((p) => p.team === team);
    if (!rows.length || rows.some((p) => p.damage == null)) return null;
    return rows.reduce((sum, p) => sum + p.damage, 0);
  }
  function sanitizeMeta(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var str = (v, max) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, max || 128) : null;
    var intIn = (v, min, max) =>
      typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;
    var arena = raw.arenaUniqueId;
    var arenaId =
      typeof arena === 'string' && /^[1-9]\d{0,18}$/.test(arena)
        ? arena
        : intIn(arena, 1, 9007199254740991) != null
          ? String(arena)
          : null;
    return {
      playerName: str(raw.playerName, 64),
      mapId: intIn(raw.mapId, 0, 100000),
      mapName: str(raw.mapName, 128),
      battleDuration: intIn(raw.battleDuration, 1, 3600),
      battleStartTime:
        typeof raw.battleStartTime === 'number' && Number.isFinite(raw.battleStartTime)
          ? raw.battleStartTime
          : null,
      playerVehicleName: str(raw.playerVehicleName, 128),
      version: str(raw.version, 64),
      tankId: intIn(raw.tankId, 1, 100000000),
      arenaUniqueId: arenaId,
    };
  }

  // ---------- сборка записи ленты ----------
  function buildEntry(br, meta, fileName, arenaId) {
    if (!br.author) throw new Error('bad-results: в реплее нет данных автора боя');
    var mapId = br.modeMapId != null ? br.modeMapId & 0xffff : meta ? meta.mapId : null;
    var modeByte = br.modeMapId != null ? (br.modeMapId >> 16) & 0xff : 0;
    var mode =
      modeByte === 1 ? 'Превосходство' : modeByte === 0 ? 'Встречный бой' : 'Режим ' + modeByte;
    // Победа/поражение — только при валидных командах 1/2.
    // winnerTeam 0 (ничья) или мусор (99) — ничья, а не поражение.
    var result = 'draw';
    if (
      (br.winnerTeam === 1 || br.winnerTeam === 2) &&
      (br.author.team === 1 || br.author.team === 2)
    ) {
      result = br.winnerTeam === br.author.team ? 'win' : 'loss';
    }

    // Соединяем игроков и их результаты ПО account_id (порядки массивов
    // players и player_results в реплее НЕ совпадают — это важно).
    // Join только по валидному accountId; дубли результата/игрока —
    // неоднозначность, а не «последний победил» и не join по undefined.
    var byAccount = new Map();
    var dupResults = new Set();
    br.playerResults.forEach((r) => {
      if (r.accountId == null) return;
      var key = String(r.accountId);
      if (byAccount.has(key)) dupResults.add(key);
      else byAccount.set(key, r);
    });
    dupResults.forEach((key) => {
      byAccount.delete(key);
    });
    var players = br.players.map((p) => {
      var r = p.accountId != null ? byAccount.get(String(p.accountId)) : null;
      return {
        accountId: p.accountId,
        nickname: p.nickname,
        clanTag: p.clanTag || null,
        team: p.team,
        platoonId: p.platoonId != null ? p.platoonId : null,
        tankId: r ? r.tankId : null,
        damage: r ? r.damageDealt : null,
        frags: r ? r.nEnemiesDestroyed : null,
        xp: r ? r.baseXp : null,
        credits: r ? r.credits : null,
        shots: r ? r.nShots : null,
        hits: r ? r.nHitsDealt : null,
        blocked: r ? r.damageBlocked : null,
        assisted:
          r && r.damageAssisted1 != null && r.damageAssisted2 != null
            ? r.damageAssisted1 + r.damageAssisted2
            : null,
        rating: r ? r.displayRating : null,
      };
    });
    var meMatches =
      br.author.accountId != null
        ? players.filter((p) => String(p.accountId) === String(br.author.accountId))
        : [];
    var me = meMatches.length === 1 ? meMatches[0] : null;
    var authorStats = me || {
      tankId: meta ? meta.tankId : null,
      damage: br.author.damageDealt,
      frags: 0,
      xp: null,
      shots: br.author.nShots,
      hits: br.author.nHits,
    };

    // Время боя: доверяем только правдоподобному (Blitz с 2014 г.,
    // не дальше суток в будущее); мусор/2100 год — не дата боя.
    var saneTs = (secs) => {
      var ms = Number(secs) * 1000;
      return Number.isFinite(ms) && ms >= Date.UTC(2014, 0, 1) && ms <= Date.now() + 86400000
        ? ms
        : null;
    };
    return {
      // Id дедупа — arena id из pickle, даже без meta.json.
      id: meta && meta.arenaUniqueId ? meta.arenaUniqueId : arenaId != null ? String(arenaId) : '',
      ts: saneTs(br.timestampSecs) || saneTs(meta && meta.battleStartTime) || null,
      result: result,
      roomType: br.roomType != null ? ROOM_TYPES[br.roomType] || 'Тип ' + br.roomType : null,
      roomTypeId: br.roomType,
      mode: mode,
      mapId: mapId,
      map: mapName(mapId, meta ? meta.mapName : null),
      durationSecs: meta ? meta.battleDuration : null,
      playerName: meta ? meta.playerName || (me ? me.nickname : '') : me ? me.nickname : null,
      accountId: br.author.accountId,
      tankId: authorStats.tankId != null ? authorStats.tankId : meta ? meta.tankId : null,
      tankName: meta ? prettifyVehicleName(meta.playerVehicleName) : null,
      vehicleCode: meta ? meta.playerVehicleName : null,
      gameVersion: meta ? meta.version : null,
      damage: br.author.damageDealt,
      frags: authorStats.frags,
      xp: br.author.totalXp,
      baseXp: authorStats.xp != null ? authorStats.xp : null,
      credits: br.author.totalCredits,
      freeXp: br.freeXp,
      shots: br.author.nShots,
      hits: br.author.nHits,
      penetrations: br.author.nPenetrations,
      blocked: me ? me.blocked : 0,
      assisted: me ? me.assisted : 0,
      // Точность только при известных выстрелах/попаданиях и
      // попаданиях <= выстрелов; противоречие — null, не clamp 100/0.
      accuracy:
        br.author.nShots != null &&
        br.author.nShots > 0 &&
        br.author.nHits != null &&
        br.author.nHits <= br.author.nShots
          ? Math.round((br.author.nHits / br.author.nShots) * 1000) / 10
          : null,
      survived: br.author.hitpointsLeft != null ? br.author.hitpointsLeft > 0 : null,
      hitpointsLeft: br.author.hitpointsLeft,
      players: players,
      teamScore: {
        1: teamDamage(players, 1),
        2: teamDamage(players, 2),
      },
      fileName: fileName || null,
      parsedAt: Date.now(),
      parser: 'blitz-replay-js/1.0',
    };
  }

  // ---------- главная точка входа ----------
  async function parseReplay(input, fileName, streamParser) {
    var buf;
    if (input instanceof ArrayBuffer) buf = new Uint8Array(input);
    else if (input instanceof Uint8Array) buf = input;
    else if (input && typeof input.arrayBuffer === 'function')
      buf = new Uint8Array(await input.arrayBuffer());
    else throw new Error('parseReplay: нужен ArrayBuffer, Uint8Array или File/Blob');
    var files = await readZip(buf);
    if (!files.has('battle_results.dat')) {
      throw new Error(
        'bad-replay: в архиве нет battle_results.dat — это не реплей Blitz или файл повреждён',
      );
    }
    var meta = null;
    if (files.has('meta.json')) {
      try {
        meta = sanitizeMeta(JSON.parse(decodeUtf8(files.get('meta.json'))));
      } catch (e) {
        meta = null; /* meta необязательна: бой соберётся из результатов */
      }
    }
    var dat = files.get('battle_results.dat');
    var tuple = parsePickleTuple(dat);
    if (!Array.isArray(tuple) || tuple.length !== 2) {
      throw new Error('bad-pickle: battle_results.dat — не кортеж (arena_id, protobuf)');
    }
    var arenaRaw = tuple[0];
    var arenaId =
      typeof arenaRaw === 'bigint' && arenaRaw > 0n
        ? String(arenaRaw)
        : typeof arenaRaw === 'number' && Number.isSafeInteger(arenaRaw) && arenaRaw > 0
          ? String(arenaRaw)
          : typeof arenaRaw === 'string' && /^[1-9]\d{0,18}$/.test(arenaRaw)
            ? arenaRaw
            : null;
    if (arenaId == null) throw new Error('bad-pickle: arena_id не положительный id');
    var pb = tuple[1];
    if (!(pb instanceof Uint8Array))
      throw new Error('bad-pickle: второй элемент кортежа — не байты');
    var br = decodeBattleResults(pb);
    if (meta && !meta.arenaUniqueId) meta.arenaUniqueId = arenaId;
    var entry = buildEntry(br, meta, fileName, arenaId);
    if (streamParser && files.has('data.wotreplay')) {
      try {
        entry.stream = streamParser(files.get('data.wotreplay'), entry.players, entry.playerName);
      } catch (e) {
        entry.stream = null;
      }
    }
    return entry; // 2.2.9: таймлайн/тепловая карта из потока, сбой потока не роняет импорт
  }

  // Утилита для страницы: короткая подпись результата.
  function resultRu(r) {
    return r === 'win' ? 'Победа' : r === 'loss' ? 'Поражение' : 'Ничья';
  }

  return {
    parseReplay: parseReplay,
    parsePickleTuple: parsePickleTuple,
    decodeBattleResults: decodeBattleResults,
    readZip: readZip,
    resultRu: resultRu,
    MAPS: MAPS,
    ROOM_TYPES: ROOM_TYPES,
    prettifyVehicleName: prettifyVehicleName,
  };
});
