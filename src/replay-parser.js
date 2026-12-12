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
    if (MAPS[mapId]) return MAPS[mapId];
    if (metaMapName) return prettifyName(metaMapName);
    return 'Карта #' + mapId;
  }
  function prettifyName(s) {
    if (!s) return s;
    return String(s).replace(/_/g, ' ').trim();
  }
  // playerVehicleName вида "A140_ASTRON_REX_105" -> "ASTRON REX 105".
  function prettifyVehicleName(s) {
    if (!s) return null;
    var t = String(s)
      .replace(/^[A-Za-z]+\d+_/, '')
      .replace(/_/g, ' ')
      .trim();
    return t || String(s);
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

  async function inflateRaw(data) {
    if (typeof DecompressionStream !== 'undefined') {
      var ds = new DecompressionStream('deflate-raw');
      var out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
      return new Uint8Array(out);
    }
    // Node < 18 fallback (в Node 18+ есть DecompressionStream).
    if (typeof require === 'function') {
      var zlib = require('zlib');
      return new Uint8Array(zlib.inflateRawSync(Buffer.from(data)));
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
      var dataStart = localOff + 30 + lhNameLen + lhExtraLen;
      if (dataStart + compSize > d.length)
        throw new Error('bad-zip: данные файла вне архива: ' + name);
      var raw = d.subarray(dataStart, dataStart + compSize);
      var data;
      if (method === 0) data = raw.slice();
      else if (method === 8) data = await inflateRaw(raw);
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
          // FRAME: 8-байтовая длина фрейма, пропускаем
          readU64len();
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
          stack.push([stack.pop()]);
          break;
        }
        case 0x86: {
          // TUPLE2
          if (stack.length < 2) throw new Error('bad-pickle: пустой стек TUPLE2');
          var b2 = stack.pop(),
            a2 = stack.pop();
          stack.push([a2, b2]);
          break;
        }
        case 0x87: {
          // TUPLE3
          if (stack.length < 3) throw new Error('bad-pickle: пустой стек TUPLE3');
          var c3 = stack.pop(),
            b3 = stack.pop(),
            a3 = stack.pop();
          stack.push([a3, b3, c3]);
          break;
        }
        case 0x74: {
          // TUPLE (от верхнего MARK; вложенные MARK не теряются)
          if (!marks.length) throw new Error('bad-pickle: TUPLE без MARK');
          var markAt = marks.pop();
          if (markAt > stack.length) throw new Error('bad-pickle: MARK вне стека');
          stack.push(stack.splice(markAt));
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
          // STOP
          if (stack.length !== 1)
            throw new Error('bad-pickle: после STOP на стеке ' + stack.length + ' значений');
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
      var len = Number(r.value);
      if (r.pos + len > d.length) throw new Error('bad-protobuf: обрезан LEN');
      return r.pos + len;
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
        var len = Number(lr.value);
        if (pos + len > d.length) throw new Error('bad-protobuf: обрезан LEN');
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
  function asNum(v) {
    return typeof v === 'bigint' || typeof v === 'number' ? Number(v) : undefined;
  }
  function asId(v) {
    // account_id точнее 2^53 не округляем молча (коллизия join):
    // безопасный диапазон — числом, дальше — точной строкой.
    if (typeof v !== 'bigint' && typeof v !== 'number') return undefined;
    var b = BigInt(v);
    return b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : String(b);
  }
  function asStr(v) {
    return v instanceof Uint8Array ? decodeUtf8(v) : undefined;
  }
  function asF32(v) {
    if (!(v instanceof Uint8Array) || v.length < 4) return undefined;
    return new DataView(v.buffer, v.byteOffset, 4).getFloat32(0, true);
  }
  function asI32(v) {
    // int32 в protobuf кодируется как varint (знак — 10-байтная форма).
    if (typeof v !== 'bigint' && typeof v !== 'number') return undefined;
    var n = BigInt(v);
    if (n >= 1n << 63n) n -= 1n << 64n;
    return Number(BigInt.asIntN(32, n));
  }

  function decodeBattleResults(pb) {
    var m = decodeMessage(pb);
    var br = {
      modeMapId: asNum(first(m, 1)),
      timestampSecs: asNum(first(m, 2)),
      winnerTeam: asNum(first(m, 3)),
      roomType: asNum(first(m, 9)),
      freeXp: asNum(first(m, 137)) || 0,
      author: null,
      players: [],
      playerResults: [],
    };
    var am = first(m, 8);
    if (am) {
      var a = decodeMessage(am);
      br.author = {
        hitpointsLeft: asI32(first(a, 1)),
        totalCredits: asNum(first(a, 2)) || 0,
        totalXp: asNum(first(a, 3)) || 0,
        nShots: asNum(first(a, 4)) || 0,
        nHits: asNum(first(a, 5)) || 0,
        nSplashes: asNum(first(a, 6)) || 0,
        nPenetrations: asNum(first(a, 7)) || 0,
        damageDealt: asNum(first(a, 8)) || 0,
        accountId: asId(first(a, 101)),
        team: asNum(first(a, 102)),
      };
    }
    (m[201] || []).forEach((raw) => {
      var p = decodeMessage(raw);
      var infoRaw = first(p, 2);
      var info = infoRaw ? decodeMessage(infoRaw) : {};
      br.players.push({
        accountId: asId(first(p, 1)),
        nickname: asStr(first(info, 1)) || 'Игрок #' + asId(first(p, 1)),
        platoonId: asNum(first(info, 2)),
        team: asNum(first(info, 3)),
        clanTag: asStr(first(info, 5)),
        rank: asNum(first(info, 9)),
      });
    });
    (m[301] || []).forEach((raw) => {
      var pr = decodeMessage(raw);
      var infoRaw = first(pr, 2);
      var info = infoRaw ? decodeMessage(infoRaw) : {};
      var mm = asF32(first(info, 107));
      br.playerResults.push({
        resultId: asNum(first(pr, 1)),
        credits: asNum(first(info, 2)) || 0,
        baseXp: first(info, 3) == null ? null : asNum(first(info, 3)),
        nShots: asNum(first(info, 4)) || 0,
        nHitsDealt: asNum(first(info, 5)) || 0,
        nPenetrationsDealt: asNum(first(info, 7)) || 0,
        damageDealt: asNum(first(info, 8)) || 0,
        damageAssisted1: asNum(first(info, 9)) || 0,
        damageAssisted2: asNum(first(info, 10)) || 0,
        nHitsReceived: asNum(first(info, 12)) || 0,
        nNonPenReceived: asNum(first(info, 13)) || 0,
        nPenReceived: asNum(first(info, 15)) || 0,
        nEnemiesDamaged: asNum(first(info, 17)) || 0,
        nEnemiesDestroyed: asNum(first(info, 18)) || 0,
        victoryPointsEarned: asNum(first(info, 32)) || 0,
        victoryPointsSeized: asNum(first(info, 33)) || 0,
        accountId: asId(first(info, 101)),
        tankId: asNum(first(info, 103)),
        mmRating: mm,
        displayRating:
          mm === undefined || mm === null || !Number.isFinite(mm)
            ? null
            : Math.round(3000 + mm * 10),
        damageBlocked: asNum(first(info, 117)) || 0,
      });
    });
    return br;
  }

  // ---------- сборка записи ленты ----------
  function buildEntry(br, meta, fileName, arenaId) {
    if (!br.author) throw new Error('bad-results: в реплее нет данных автора боя');
    var mapId = br.modeMapId !== undefined ? br.modeMapId & 0xffff : meta ? meta.mapId : 0;
    var modeByte = br.modeMapId !== undefined ? (br.modeMapId >> 16) & 0xff : 0;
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
    var byAccount = {};
    br.playerResults.forEach((r) => {
      byAccount[r.accountId] = r;
    });
    var players = br.players.map((p) => {
      var r = byAccount[p.accountId] || {};
      return {
        accountId: p.accountId,
        nickname: p.nickname,
        clanTag: p.clanTag || null,
        team: p.team,
        platoonId: p.platoonId || null,
        tankId: r.tankId || null,
        damage: r.damageDealt || 0,
        frags: r.nEnemiesDestroyed || 0,
        xp: r.baseXp != null ? r.baseXp : null,
        credits: r.credits || 0,
        shots: r.nShots || 0,
        hits: r.nHitsDealt || 0,
        blocked: r.damageBlocked || 0,
        assisted: (r.damageAssisted1 || 0) + (r.damageAssisted2 || 0),
        rating: r.displayRating === undefined ? null : r.displayRating,
      };
    });
    var me = null;
    players.forEach((p) => {
      if (p.accountId === br.author.accountId) me = p;
    });
    var authorStats = me || {
      tankId: meta ? meta.tankId : null,
      damage: br.author.damageDealt,
      frags: 0,
      xp: 0,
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
      id: String(meta && meta.arenaUniqueId ? meta.arenaUniqueId : arenaId != null ? arenaId : ''),
      ts: saneTs(br.timestampSecs) || saneTs(meta && meta.battleStartTime) || null,
      result: result,
      roomType: ROOM_TYPES[br.roomType] || 'Тип ' + br.roomType,
      roomTypeId: br.roomType,
      mode: mode,
      mapId: mapId,
      map: mapName(mapId, meta ? meta.mapName : null),
      durationSecs: meta ? meta.battleDuration : null,
      playerName: meta ? meta.playerName : me ? me.nickname : null,
      accountId: br.author.accountId,
      tankId: authorStats.tankId || (meta ? meta.tankId : null),
      tankName: meta ? prettifyVehicleName(meta.playerVehicleName) : null,
      vehicleCode: meta ? meta.playerVehicleName : null,
      gameVersion: meta ? meta.version : null,
      damage: br.author.damageDealt,
      frags: authorStats.frags || 0,
      xp: br.author.totalXp,
      baseXp: authorStats.xp != null ? authorStats.xp : null,
      credits: br.author.totalCredits,
      freeXp: br.freeXp,
      shots: br.author.nShots,
      hits: br.author.nHits,
      penetrations: br.author.nPenetrations,
      blocked: me ? me.blocked : 0,
      assisted: me ? me.assisted : 0,
      // Попадания не могут превышать выстрелы: точность <= 100%.
      accuracy: br.author.nShots
        ? Math.min(100, Math.round((br.author.nHits / br.author.nShots) * 1000) / 10)
        : 0,
      survived: br.author.hitpointsLeft !== undefined ? br.author.hitpointsLeft > 0 : null,
      hitpointsLeft: br.author.hitpointsLeft,
      players: players,
      teamScore: {
        1: players.filter((p) => p.team === 1).reduce((s, p) => s + p.damage, 0),
        2: players.filter((p) => p.team === 2).reduce((s, p) => s + p.damage, 0),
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
        meta = JSON.parse(decodeUtf8(files.get('meta.json')));
      } catch (e) {
        meta = null; /* meta необязательна: бой соберётся из результатов */
      }
    }
    var dat = files.get('battle_results.dat');
    var tuple = parsePickleTuple(dat);
    if (!Array.isArray(tuple) || tuple.length !== 2) {
      throw new Error('bad-pickle: battle_results.dat — не кортеж (arena_id, protobuf)');
    }
    var arenaId = tuple[0];
    var pb = tuple[1];
    if (!(pb instanceof Uint8Array))
      throw new Error('bad-pickle: второй элемент кортежа — не байты');
    var br = decodeBattleResults(pb);
    if (meta) meta.arenaUniqueId = meta.arenaUniqueId || String(arenaId);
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
