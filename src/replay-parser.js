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
  // Справочники неизменяемы: потребитель не должен отравлять парсер
  // глобально (экспортируются копии, см. return внизу).
  Object.freeze(MAPS);
  Object.freeze(ROOM_TYPES);
  Object.freeze(TEAM_NAMES);

  // Санитизация строк из реплея (ник/клан/имя файла): управляющие и
  // bidi-символы вырезаются (log/UI injection), обрезка — по кодовым
  // точкам, чтобы не разрезать суррогатную пару.
  function cleanStr(s, max) {
    if (typeof s !== 'string') return null;
    var t = s.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, '').trim();
    if (!t) return null;
    var cps = Array.from(t);
    return cps.length > max ? cps.slice(0, max).join('') : t;
  }

  function mapName(mapId, metaMapName) {
    if (mapId != null && MAPS[mapId]) return MAPS[mapId];
    if (metaMapName) return prettifyName(metaMapName);
    return mapId != null ? 'Карта #' + mapId : null;
  }
  function prettifyName(s) {
    // AU17: bidi/control вырезаются и здесь, не только в cleanStr-пути.
    var clean = cleanStr(s, 128);
    if (!clean) return null;
    return clean.replace(/_/g, ' ').trim() || null;
  }
  // playerVehicleName вида "A140_ASTRON_REX_105" -> "ASTRON REX 105".
  function prettifyVehicleName(s) {
    var clean = cleanStr(s, 128);
    if (!clean) return null;
    var t = clean
      .replace(/^[A-Za-z]+\d+_/, '')
      .replace(/_/g, ' ')
      .trim();
    return t || null;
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
        var inflated = zlib.inflateRawSync(Buffer.from(data), {
          maxOutputLength: limit + 1,
          info: true,
        });
        // AU14: мусор после конца deflate-потока внутри compSize —
        // подмена, а не валидный файл: потреблено должно быть всё.
        if (inflated.engine && inflated.engine.bytesWritten !== data.length) {
          throw new Error('bad-zip: лишние байты после deflate-потока');
        }
        return new Uint8Array(inflated.buffer);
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
          } catch (_e) {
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
  // opts.only (массив/Set имён): распаковывать и CRC-проверять только эти
  // записи; остальные лишь валидируются по заголовкам. Ненужный
  // data.wotreplay на 100 МБ не должен стоить секунду CPU и RAM, а битый
  // deflate в посторонней записи — убивать импорт battle_results.dat.
  async function readZip(buf, opts) {
    // AU15: only строкой — одно имя, а не Set её символов.
    var only =
      opts && opts.only != null
        ? new Set(typeof opts.only === 'string' ? [opts.only] : opts.only)
        : null;
    var d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (d.length < 22 || d[0] !== 0x50 || d[1] !== 0x4b) {
      throw new Error('not-a-replay: файл не является ZIP-архивом (.wotbreplay — это ZIP)');
    }
    // Ищем End Of Central Directory (сигнатура 0x06054b50), сканируя с конца.
    // Кандидат валиден, только если комментарий ровно доводит до EOF
    // (мусор после EOCD — отказ) и cdOffset+cdSize ровно упирается в сам
    // EOCD (сигнатура внутри комментария и врущий cdSize не побеждают).
    var eocd = -1;
    var sawCandidate = false;
    for (var i = d.length - 22; i >= 0 && i >= d.length - 22 - 65557; i--) {
      if (d[i] === 0x50 && d[i + 1] === 0x4b && d[i + 2] === 0x05 && d[i + 3] === 0x06) {
        if (i + 22 + u16le(d, i + 20) !== d.length) continue; // не конец файла
        sawCandidate = true;
        if (u16le(d, i + 4) !== 0 || u16le(d, i + 6) !== 0) continue; // multi-disk
        if (u16le(d, i + 8) !== u16le(d, i + 10)) continue;
        if (u32le(d, i + 16) + u32le(d, i + 12) !== i) continue; // CD не сходится
        eocd = i;
        break;
      }
    }
    if (eocd < 0)
      throw new Error(
        sawCandidate
          ? 'bad-zip: EOCD не сходится с central directory (cdSize/cdOffset врут)'
          : 'bad-zip: не найден End Of Central Directory в конце файла (мусор после EOCD?)',
      );
    var total = u16le(d, eocd + 10);
    var cdOffset = u32le(d, eocd + 16);
    if (total > ZIP_MAX_ENTRIES)
      throw new Error('bad-zip: слишком много файлов в архиве (' + total + ')');
    if (cdOffset > d.length) throw new Error('bad-zip: central directory вне файла');
    var files = new Map();
    var seenNames = new Set();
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
      // Зашифрованная запись (флаг 0x0001) с открытым текстом — подмена:
      // настоящий шифрованный реплей мы читать не умеем, такой — тем более.
      if (u16le(d, p + 8) & 0x0001)
        throw new Error('bad-zip: зашифрованная запись не поддерживается: ' + name);
      // Дубли имён не «побеждают молча»: второй battle_results.dat —
      // подмена результата боя, такой архив отклоняется целиком.
      if (seenNames.has(name)) throw new Error('bad-zip: дублирующийся файл в архиве: ' + name);
      seenNames.add(name);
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
      if (lhFlags & 0x0001)
        throw new Error('bad-zip: зашифрованная запись не поддерживается: ' + name);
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
      if (dataStart + compSize > cdOffset)
        throw new Error('bad-zip: данные файла перекрывают central directory: ' + name);
      // Посторонние записи не распаковываем: заголовки уже проверены,
      // а inflate+CRC ненужного data.wotreplay — чистая трата и риск.
      if (only && !only.has(name)) {
        p += 46 + nameLen + extraLen + commentLen;
        continue;
      }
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
    if (p !== eocd) throw new Error('bad-zip: central directory не заканчивается у EOCD');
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
    var memoCount = 0;
    function memoSet(k, v) {
      if (!(k in memo)) {
        memoCount++;
        if (memoCount > 100000) throw new Error('bad-pickle: memo слишком большое');
      }
      memo[k] = v;
    }
    var marks = []; // стек MARK: вложенные кортежи (1,(2,3))
    var frameEnd = null;
    // Глубина кортежа с мемоизацией по идентичности: разделяемые через
    // BINGET под-кортежи (x=(x,x), x=(x,x)…) без visited-set дают
    // экспоненциальный обход 2^глубина на файле в ~170 байт.
    var depthCache = new WeakMap();
    function tupleDepth(v, visiting) {
      if (!Array.isArray(v)) return 0;
      var cached = depthCache.get(v);
      if (cached != null) return cached;
      visiting = visiting || new Set();
      if (visiting.has(v)) return 51; // цикл — глубже капа
      visiting.add(v);
      var max = 1;
      for (var i = 0; i < v.length; i++) {
        if (Array.isArray(v[i])) {
          var sub = tupleDepth(v[i], visiting) + 1;
          if (sub > max) max = sub;
          if (max > 50) break;
        }
      }
      visiting.delete(v);
      depthCache.set(v, max);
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

    var opCount = 0;
    for (;;) {
      if (stack.length > 10000) throw new Error('bad-pickle: стек слишком глубокий');
      if (pos >= d.length) throw new Error('bad-pickle: нет STOP в battle_results.dat');
      var op = u8();
      opCount++;
      if (opCount > 1000000) throw new Error('bad-pickle: слишком много опкодов');
      switch (op) {
        case 0x80: {
          // PROTO валиден только первым опкодом потока.
          if (opCount !== 1) throw new Error('bad-pickle: PROTO не в начале потока');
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
          // AU12: за пределами safe integer — точный BigInt, не
          // округлённый double (1e20 вместо исходного числа).
          var intVal = BigInt(si);
          stack.push(
            intVal >= -9007199254740991n && intVal <= 9007199254740991n ? Number(intVal) : intVal,
          );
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
          // MEMOIZE: запомнить вершину стека под следующим СВОБОДНЫМ
          // номером (AU11: явный LONG_BINPUT мог занять memoCount —
          // перезапись чужой записи ломает последующие BINGET).
          if (!stack.length) throw new Error('bad-pickle: MEMOIZE на пустом стеке');
          var memoIdx = memoCount;
          while (memoIdx in memo) memoIdx++;
          memoSet(memoIdx, stack[stack.length - 1]);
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
          if (marks.length >= 1024) throw new Error('bad-pickle: слишком много MARK');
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
          memoSet(u8(), stack[stack.length - 1]);
          break;
        } // BINPUT
        case 0x72: {
          if (!stack.length) throw new Error('bad-pickle: LONG_BINPUT на пустом стеке');
          var lb = u32leB();
          memoSet(lb, stack[stack.length - 1]);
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
  // Декодирует сообщение в плоский объект {tag: [значения]}.
  // varint -> BigInt, LEN -> Uint8Array, fixed32 -> Uint8Array(4), fixed64 -> Uint8Array(8).
  function decodeMessage(d, maxFields) {
    // Wire-тип не совпал со схемой (вместо LEN пришёл varint и т.п.) —
    // не падаем сырой ошибкой, а честно считаем сообщение пустым.
    if (!(d instanceof Uint8Array)) return {};
    var out = {};
    var pos = 0;
    var fieldCount = 0;
    // AU13: кап полей по уровню сообщения. Верхний BattleResults —
    // до 64 игроков + 64 результатов + скаляры; подсообщение игрока/
    // результата — десятки полей. 60 000 неизвестных varint в каждом
    // из 32 игроков — флуд на секунду CPU, а не бой.
    var cap = typeof maxFields === 'number' && maxFields > 0 ? maxFields : 4096;
    while (pos < d.length) {
      if (++fieldCount > cap) throw new Error('bad-protobuf: слишком много полей в сообщении');
      var kr = readVarint(d, pos);
      pos = kr.pos;
      // Тег разбираем на BigInt: Number+>>3 — это ToInt32, тег 2^32+66
      // алиасился в поле 8 (author), а валидное поле 2^28 отклонялось.
      var wire = Number(kr.value & 7n);
      var fieldBig = kr.value >> 3n;
      if (fieldBig <= 0n || fieldBig > 536870911n)
        throw new Error('bad-protobuf: недопустимый номер поля ' + String(fieldBig));
      var field = Number(fieldBig);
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
  function asId(v) {
    // account_id точнее 2^53 не округляем молча (коллизия join):
    // безопасный диапазон — числом, дальше — точной строкой.
    var b = asSigned(v);
    if (b == null || b <= 0n) return null;
    return b <= 9007199254740991n ? Number(b) : String(b);
  }
  function asStr(v) {
    if (!(v instanceof Uint8Array)) return null;
    return cleanStr(decodeUtf8(v), 128);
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

  // Реалистичные капы одного боя: урон 1e8 / HP 100000 — не факт боя,
  // а мусор/подмена; такое значение становится null + аномалия.
  var CAP_DAMAGE = 100000;
  var CAP_CREDITS = 10000000;
  var CAP_XP = 1000000;
  var CAP_SHOTS = 10000;
  var CAP_HP = 10000;
  var MAX_PLAYERS = 64;

  function decodeBattleResults(pb) {
    var anomalies = [];
    var capped = (v, cap, label) => {
      var n = asIntRange(v, 0, cap);
      if (n == null && v != null) {
        var raw = asSigned(v);
        if (raw != null && raw > BigInt(cap)) anomalies.push('counter-over-cap:' + label);
      }
      return n;
    };
    var m = decodeMessage(pb);
    var br = {
      modeMapId: asIntRange(first(m, 1), 0, 4294967295),
      timestampSecs: asIntRange(first(m, 2), 0, 4102444800),
      winnerTeam: asIntRange(first(m, 3), 0, 2),
      roomType: asIntRange(first(m, 9), 0, 1000),
      freeXp: capped(first(m, 137), CAP_XP, 'freeXp'),
      author: null,
      players: [],
      playerResults: [],
      anomalies: anomalies,
    };
    var am = first(m, 8);
    if (am instanceof Uint8Array) {
      var a;
      try {
        a = decodeMessage(am, 1024);
      } catch (_e) {
        anomalies.push('author-unreadable');
        a = null;
      }
      if (a) {
        var hp = asI32(first(a, 1));
        if (hp != null && hp > CAP_HP) anomalies.push('counter-over-cap:hitpointsLeft');
        br.author = {
          hitpointsLeft: hp != null && hp >= 0 && hp <= CAP_HP ? hp : null,
          totalCredits: capped(first(a, 2), CAP_CREDITS, 'credits'),
          totalXp: capped(first(a, 3), CAP_XP, 'xp'),
          nShots: capped(first(a, 4), CAP_SHOTS, 'shots'),
          nHits: capped(first(a, 5), CAP_SHOTS, 'hits'),
          nSplashes: capped(first(a, 6), CAP_SHOTS, 'splashes'),
          nPenetrations: capped(first(a, 7), CAP_SHOTS, 'penetrations'),
          damageDealt: capped(first(a, 8), CAP_DAMAGE, 'damage'),
          accountId: asId(first(a, 101)),
          team: asIntRange(first(a, 102), 1, 2),
        };
      }
    }
    var rawPlayers = (m[201] || []).filter((raw) => {
      // Неверный wire-type (varint вместо LEN) — не игрок-призрак.
      if (raw instanceof Uint8Array) return true;
      anomalies.push('player-wrong-wire-type');
      return false;
    });
    if (rawPlayers.length > MAX_PLAYERS) anomalies.push('players-truncated');
    rawPlayers.slice(0, MAX_PLAYERS).forEach((raw) => {
      var p;
      var info = {};
      try {
        p = decodeMessage(raw, 1024);
        var infoRaw = first(p, 2);
        if (infoRaw instanceof Uint8Array) info = decodeMessage(infoRaw, 1024);
      } catch (_e) {
        // AU13: флуд/мусор в одном игроке не роняет весь бой и не
        // стоит секунду CPU — игрок пропускается с аномалией.
        anomalies.push('player-unreadable');
        return;
      }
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
    var rawResults = (m[301] || []).filter((raw) => {
      if (raw instanceof Uint8Array) return true;
      anomalies.push('result-wrong-wire-type');
      return false;
    });
    if (rawResults.length > MAX_PLAYERS) anomalies.push('results-truncated');
    rawResults.slice(0, MAX_PLAYERS).forEach((raw) => {
      var pr;
      var info = {};
      try {
        pr = decodeMessage(raw, 1024);
        var infoRaw = first(pr, 2);
        if (infoRaw instanceof Uint8Array) info = decodeMessage(infoRaw, 1024);
      } catch (_e) {
        anomalies.push('result-unreadable');
        return;
      }
      var mmRaw = asF32(first(info, 107));
      // mmRating вне правдоподобного диапазона (рейтинг 3000+mm*10
      // уходил в -7000) — неизвестно, а не отрицательный рейтинг.
      var mm = mmRaw != null && mmRaw >= -300 && mmRaw <= 1000 ? mmRaw : null;
      if (mmRaw != null && mm == null) anomalies.push('mm-rating-out-of-range');
      br.playerResults.push({
        resultId: asCount(first(pr, 1)),
        credits: capped(first(info, 2), CAP_CREDITS, 'result-credits'),
        baseXp: capped(first(info, 3), CAP_XP, 'result-xp'),
        nShots: capped(first(info, 4), CAP_SHOTS, 'result-shots'),
        nHitsDealt: capped(first(info, 5), CAP_SHOTS, 'result-hits'),
        nPenetrationsDealt: capped(first(info, 7), CAP_SHOTS, 'result-penetrations'),
        damageDealt: capped(first(info, 8), CAP_DAMAGE, 'result-damage'),
        damageAssisted1: capped(first(info, 9), CAP_DAMAGE, 'assisted1'),
        damageAssisted2: capped(first(info, 10), CAP_DAMAGE, 'assisted2'),
        nHitsReceived: capped(first(info, 12), CAP_SHOTS, 'hits-received'),
        nNonPenReceived: capped(first(info, 13), CAP_SHOTS, 'nonpen-received'),
        nPenReceived: capped(first(info, 15), CAP_SHOTS, 'pen-received'),
        nEnemiesDamaged: capped(first(info, 17), 1000, 'enemies-damaged'),
        nEnemiesDestroyed: capped(first(info, 18), 1000, 'frags'),
        victoryPointsEarned: asCount(first(info, 32)),
        victoryPointsSeized: asCount(first(info, 33)),
        accountId: asId(first(info, 101)),
        tankId: asIntRange(first(info, 103), 1, 100000000),
        mmRating: mm,
        displayRating: mm == null ? null : Math.round(3000 + mm * 10),
        damageBlocked: capped(first(info, 117), CAP_DAMAGE, 'blocked'),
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
    var str = (v, max) => cleanStr(v, max || 128);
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
    var anomalies = (br.anomalies || []).slice();
    // modeMapId: младшие 16 бит — карта, следующий байт — режим.
    // map=0 — «карты нет», а не «Карта #0»: берём meta; мусор в
    // старшем байте не должен перекрывать карту из meta.
    var mapLow = br.modeMapId != null ? br.modeMapId & 0xffff : null;
    if (br.modeMapId != null && br.modeMapId >>> 24 !== 0) anomalies.push('mode-map-high-byte');
    var metaMapId = meta && meta.mapId ? meta.mapId : null;
    var mapId = mapLow ? mapLow : metaMapId;
    var modeByte = br.modeMapId != null ? (br.modeMapId >> 16) & 0xff : 0;
    var mode =
      modeByte === 1 ? 'Превосходство' : modeByte === 0 ? 'Встречный бой' : 'Режим ' + modeByte;
    // Победа/поражение — только при валидных командах 1/2; явный
    // winnerTeam=0 — ничья. Отсутствующий победитель/команда автора —
    // unknown, а не выдуманная ничья в статистике сессии.
    var result = 'unknown';
    if (
      (br.winnerTeam === 1 || br.winnerTeam === 2) &&
      (br.author.team === 1 || br.author.team === 2)
    ) {
      result = br.winnerTeam === br.author.team ? 'win' : 'loss';
    } else if (br.winnerTeam === 0) {
      result = 'draw';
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
      // AU20: дубль результата — аномалия записи, а не молчаливая
      // потеря join (игрок останется без цифр, и это видно).
      anomalies.push('duplicate-player-result');
      byAccount.delete(key);
    });
    // Дедуп игроков по accountId: дубль в своей команде удваивал
    // teamScore, один аккаунт в обеих командах считался в обеих.
    var seenPlayers = new Map();
    var uniquePlayers = [];
    br.players.forEach((p) => {
      if (p.accountId == null) {
        uniquePlayers.push(p);
        return;
      }
      var key = String(p.accountId);
      var prev = seenPlayers.get(key);
      if (prev) {
        anomalies.push(prev.team !== p.team ? 'player-on-both-teams' : 'duplicate-player');
        return;
      }
      seenPlayers.set(key, p);
      uniquePlayers.push(p);
    });
    var players = uniquePlayers.map((p) => {
      var r = p.accountId != null ? byAccount.get(String(p.accountId)) : null;
      return {
        accountId: p.accountId,
        nickname: p.nickname,
        clanTag: p.clanTag || null,
        team: p.team,
        platoonId: p.platoonId != null ? p.platoonId : null,
        // AU19: декодированные rank/очки победы не теряются на join.
        rank: p.rank != null ? p.rank : null,
        victoryPointsEarned: r ? r.victoryPointsEarned : null,
        victoryPointsSeized: r ? r.victoryPointsSeized : null,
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

    // Кросс-инварианты author <-> собственный playerResult и экономики:
    // противоречие не прячется, а помечается аномалией записи.
    if (
      me &&
      me.damage != null &&
      br.author.damageDealt != null &&
      me.damage !== br.author.damageDealt
    )
      anomalies.push('author-damage-mismatch');
    // AU22: команда автора против команды его же player-записи —
    // противоречие помечается, результат боя по author.team честен.
    if (me && br.author.team != null && me.team != null && br.author.team !== me.team)
      anomalies.push('author-team-mismatch');
    if (
      me &&
      me.credits != null &&
      br.author.totalCredits != null &&
      br.author.totalCredits < me.credits
    )
      anomalies.push('credits-total-below-base');
    if (me && me.xp != null && br.author.totalXp != null && br.author.totalXp < me.xp)
      anomalies.push('xp-total-below-base');
    if (br.freeXp != null && br.author.totalXp != null && br.freeXp > br.author.totalXp)
      anomalies.push('free-xp-above-total-xp');
    var penetrations = br.author.nPenetrations;
    if (penetrations != null && br.author.nHits != null && penetrations > br.author.nHits) {
      anomalies.push('penetrations-above-hits');
      penetrations = null;
    }
    var authorTeam = br.author.team != null ? br.author.team : me ? me.team : null;
    var enemyCount =
      authorTeam != null
        ? players.filter((p) => p.team != null && p.team !== authorTeam).length
        : 0;
    if (enemyCount > 0 && authorStats.frags != null && authorStats.frags > enemyCount)
      anomalies.push('frags-above-enemy-count');
    // Meta не побеждает pickle: id дедупа и личность — из результатов;
    // расхождение meta помечается, а не подменяет бой.
    if (
      meta &&
      meta.arenaUniqueId &&
      arenaId != null &&
      String(meta.arenaUniqueId) !== String(arenaId)
    )
      anomalies.push('meta-arena-id-mismatch');
    if (meta && meta.playerName && me && meta.playerName !== me.nickname)
      anomalies.push('meta-player-name-mismatch');
    if (
      meta &&
      meta.tankId != null &&
      authorStats.tankId != null &&
      meta.tankId !== authorStats.tankId
    )
      anomalies.push('meta-tank-id-mismatch');
    var entryId =
      arenaId != null ? String(arenaId) : meta && meta.arenaUniqueId ? meta.arenaUniqueId : '';
    var entryPlayerName = me ? me.nickname : meta ? meta.playerName : null;
    var safeFileName = null;
    if (typeof fileName === 'string' && fileName) {
      var base = fileName.split(/[\\/]/).pop();
      safeFileName = cleanStr(base, 255);
    }

    // Время боя: доверяем только правдоподобному (Blitz с 2014 г.,
    // не дальше 5 минут в будущее — иначе бой из «завтра» ломает
    // порядок сессии); meta battleStartTime бывает в мс — нормализуем.
    var saneTs = (v) => {
      var n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return null;
      var ms = n > 1e11 ? n : n * 1000;
      return ms >= Date.UTC(2014, 0, 1) && ms <= Date.now() + 300000 ? ms : null;
    };
    var entry = {
      // Id дедупа — arena id из pickle, даже без meta.json.
      id: entryId,
      ts: saneTs(br.timestampSecs) || saneTs(meta && meta.battleStartTime) || null,
      result: result,
      roomType: br.roomType != null ? ROOM_TYPES[br.roomType] || 'Тип ' + br.roomType : null,
      roomTypeId: br.roomType,
      mode: mode,
      mapId: mapId,
      map: mapName(mapId, meta ? meta.mapName : null),
      durationSecs: meta ? meta.battleDuration : null,
      playerName: entryPlayerName,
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
      // AU19: сплеши автора и очки победы из результата — в запись.
      splashes: br.author.nSplashes,
      victoryPointsEarned: me ? me.victoryPointsEarned : null,
      victoryPointsSeized: me ? me.victoryPointsSeized : null,
      penetrations: penetrations,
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
      // AU21: список игроков/результатов обрезан капом — командный
      // урон неизвестен, частичная сумма не выдаётся за факт.
      teamScore:
        anomalies.indexOf('players-truncated') !== -1 ||
        anomalies.indexOf('results-truncated') !== -1
          ? { 1: null, 2: null }
          : {
              1: teamDamage(players, 1),
              2: teamDamage(players, 2),
            },
      fileName: safeFileName,
      parsedAt: Date.now(),
      parser: 'blitz-replay-js/1.0',
    };
    if (anomalies.length) entry.anomalies = anomalies;
    return entry;
  }

  // ---------- главная точка входа ----------
  async function parseReplay(input, fileName, streamParser) {
    var buf;
    if (input instanceof ArrayBuffer) buf = new Uint8Array(input);
    else if (input instanceof Uint8Array) buf = input;
    else if (input && typeof input.arrayBuffer === 'function')
      buf = new Uint8Array(await input.arrayBuffer());
    else throw new Error('parseReplay: нужен ArrayBuffer, Uint8Array или File/Blob');
    // Распаковываем только нужное: data.wotreplay без streamParser не
    // трогаем вовсе (100 МБ inflate+CRC ради ничего), meta читаем
    // отдельно — её битый deflate/JSON не убивает импорт боя, но и не
    // молчит: предупреждение попадает в запись.
    var warnings = [];
    var files = await readZip(buf, { only: ['battle_results.dat'] });
    if (!files.has('battle_results.dat')) {
      throw new Error(
        'bad-replay: в архиве нет battle_results.dat — это не реплей Blitz или файл повреждён',
      );
    }
    var meta = null;
    try {
      var metaFiles = await readZip(buf, { only: ['meta.json'] });
      if (metaFiles.has('meta.json')) {
        // AU18: настоящая meta — килобайты; мегабайты не парсим молча.
        if (metaFiles.get('meta.json').length > 1024 * 1024) {
          warnings.push('meta-too-large');
        } else {
          meta = sanitizeMeta(JSON.parse(decodeUtf8(metaFiles.get('meta.json'))));
          if (!meta) warnings.push('meta-invalid');
        }
      }
    } catch (_e) {
      meta = null;
      warnings.push('meta-unreadable');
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
    if (streamParser) {
      try {
        var streamFiles = await readZip(buf, { only: ['data.wotreplay'] });
        if (streamFiles.has('data.wotreplay')) {
          // AU16: парсер потока получает копии игроков (мутация не
          // отравляет запись), а результат капается по размеру —
          // мегабайтный/циклический stream в запись не попадает.
          var streamResult = streamParser(
            streamFiles.get('data.wotreplay'),
            entry.players.map((p) => Object.assign({}, p)),
            entry.playerName,
          );
          var streamJson = streamResult == null ? '' : JSON.stringify(streamResult);
          if (streamJson && streamJson.length > 65536) {
            entry.stream = null;
            warnings.push('stream-too-large');
          } else {
            entry.stream = streamResult;
          }
        }
      } catch (_e) {
        // Сбой потока не роняет импорт, но и не молчит: без предупреждения
        // исчезновение знаков классности из потока неотличимо от их отсутствия.
        entry.stream = null;
        warnings.push('stream-parse-failed');
      }
    }
    if (warnings.length) entry.warnings = warnings;
    return entry; // 2.2.9: таймлайн/тепловая карта из потока, сбой потока не роняет импорт
  }

  // Утилита для страницы: короткая подпись результата.
  function resultRu(r) {
    return r === 'win'
      ? 'Победа'
      : r === 'loss'
        ? 'Поражение'
        : r === 'draw'
          ? 'Ничья'
          : 'Неизвестно';
  }

  return {
    parseReplay: parseReplay,
    parsePickleTuple: parsePickleTuple,
    decodeBattleResults: decodeBattleResults,
    readZip: readZip,
    resultRu: resultRu,
    // Копии: мутация экспорта потребителем не отравляет парсер.
    MAPS: Object.assign({}, MAPS),
    ROOM_TYPES: Object.assign({}, ROOM_TYPES),
    prettifyVehicleName: prettifyVehicleName,
  };
});
