// Blitz Stats 2.3.0 — строгий мини-парсер pickle для battle_results.dat.
// Вынесен из replay-parser.js (ratchet: модуль не растёт, IQ-230).
// Белый список опкодов: только скаляры/байты/кортежи, никакого
// GLOBAL/REDUCE/BUILD — чужой .wotbreplay не выполняет код.

function decodeUtf8(u8) {
  // IY09-230: строгий UTF-8 — битые байты и CESU-суррогаты
  // (ED A0 80) отбрасываются, а не превращаются в U+FFFD-мусор.
  if (typeof TextDecoder !== 'undefined')
    // ignoreBOM: U+FEFF в начале ника — часть строки, не мусор.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(u8);
  throw new Error('bad-pickle: нет TextDecoder для строгого UTF-8');
}
function parsePickleTuple(buf) {
  // IY14-230: вход — только Uint8Array/Buffer; DataView/строка —
  // ясная ошибка типа, а не «нет STOP».
  if (!(buf instanceof Uint8Array)) {
    var got = buf?.constructor?.name ? buf.constructor.name : typeof buf;
    throw new TypeError('bad-pickle: тип входа должен быть Uint8Array/Buffer, получен ' + got);
  }
  // IY12-230: копия входа — мутация исходного Buffer после/во время
  // разбора не меняет уже распарсенные байты (TOCTOU).
  var d = Uint8Array.from(buf);
  var pos = 0;
  var stack = [];
  var memo = {};
  var memoCount = 0;
  var memoHint = 0; // KI01-230: монотонный старт скана MEMOIZE
  function memoSet(k, v) {
    if (!(k in memo)) {
      memoCount++;
      if (memoCount > 100000) throw new Error('bad-pickle: memo слишком большое');
    }
    memo[k] = v;
  }
  var marks = []; // стек MARK: вложенные кортежи (1,(2,3))
  // KI13-230: TUPLE1/2/3 не снимают значения ниже верхнего MARK
  // (Python: UnpicklingError), MARK — не элемент кортежа.
  function aboveMark(needN, opName) {
    var floor = marks.length ? marks[marks.length - 1] : 0;
    if (stack.length - floor < needN)
      throw new Error('bad-pickle: ' + opName + ' снимает ниже MARK');
  }
  var frameEnd = null;
  var protoVersion = 0;
  var protoDeclared = false;
  // KY05-230: минимальный протокол опкода; при объявленном PROTO
  // опкод старше протокола — битый поток (BINUNICODE8 при PROTO 0).
  var OP_MIN_PROTO = new Map([
    [0x4a, 1],
    [0x4b, 1],
    [0x4d, 1],
    [0x47, 1],
    [0x54, 1],
    [0x55, 1],
    [0x58, 1],
    [0x29, 1],
    [0x74, 1],
    [0x71, 1],
    [0x72, 1],
    [0x68, 1],
    [0x8a, 2],
    [0x8b, 2],
    [0x88, 2],
    [0x89, 2],
    [0x85, 2],
    [0x86, 2],
    [0x87, 2],
    [0x42, 3],
    [0x43, 3],
    [0x8c, 4],
    [0x8d, 4],
    [0x8e, 4],
    [0x94, 4],
    [0x95, 4],
    [0x6a, 1], // LONG_BINGET 'j'
    [0x96, 5], // BYTEARRAY8
  ]);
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
  // IY13-230: кап развёрнутого размера DAG: разделяемый через
  // BINGET под-кортеж считается при каждом использовании, размер
  // насыщается на капе — файл в 185Б не разворачивается в миллионы.
  var sizeCache = new WeakMap();
  var MAX_EXPANDED =
    2 * 1024 * 1024 +
    4096; /* DH2306D16-ZKD03 кап развёрнутого кортежа согласован с капом battle_results.dat 2 МБ */
  function expandedSize(v) {
    // JR16: байты/строка считаются по длине, DAG не разворачивается даром.
    if (v instanceof Uint8Array) return v.length;
    if (typeof v === 'string') return v.length;
    if (!Array.isArray(v)) return 1;
    var cached = sizeCache.get(v);
    if (cached != null) return cached;
    var total = 1;
    for (var i = 0; i < v.length; i++) {
      total += expandedSize(v[i]);
      if (total > MAX_EXPANDED) break;
    }
    if (total > MAX_EXPANDED) total = MAX_EXPANDED + 1;
    sizeCache.set(v, total);
    return total;
  }
  // LU13-230: сырая глубина вложенности считается и сквозь усечение:
  // глубже 50 кортеж заменяется внутренним сентинелом с глубиной, а
  // глубже 10000 (кап стека выше) поток отклоняется честно — раньше
  // 100000 TUPLE1 принимались, т.к. [null] снова был «мелким».
  var deepSet = new WeakSet();
  function pushTuple(v) {
    var rawDepth = 1;
    for (var i = 0; i < v.length; i++) {
      var child = v[i];
      var cd = Array.isArray(child)
        ? tupleDepth(child)
        : child && typeof child === 'object' && deepSet.has(child)
          ? child.d
          : 0;
      if (cd + 1 > rawDepth) rawDepth = cd + 1;
    }
    if (rawDepth > 10000) throw new Error('bad-pickle: глубина кортежей больше 10000');
    if (rawDepth > 50) {
      var sentinel = { d: rawDepth };
      deepSet.add(sentinel);
      stack.push(sentinel);
    } else if (expandedSize(v) > MAX_EXPANDED)
      throw new Error(
        'bad-pickle: развёрнутый размер кортежа больше капа battle_results.dat',
      ); /* DH2306D16-ZKD03 честный отказ капа, не молчаливый null */
    else stack.push(v);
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
    var b = Uint8Array.from(d.subarray(pos, pos + n));
    pos += n;
    return b;
  }
  function longLE(nbytes) {
    // Python LONG — знаковый, little-endian two's complement:
    // 0xFF — это -1, а не 255. Id арены положителен и идёт с
    // завершающим 0x00, поэтому знак его не трогает.
    // IL07-230: длина не решает судьбу реплея (32Б warning / 33Б reject):
    // точное значение считаем через hex до капа 4096Б, сверхдлинный
    // arena_id отсекает уже parseReplay как arena-id-too-long.
    if (nbytes > 4096) throw new Error('bad-pickle: LONG слишком длинный');
    var b = bytes(nbytes);
    if (!nbytes) return 0n;
    var hex = '';
    for (var i = nbytes - 1; i >= 0; i--) hex += b[i].toString(16).padStart(2, '0');
    var v = BigInt('0x' + hex);
    if (b[nbytes - 1] & 0x80) v -= 1n << BigInt(8 * nbytes);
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
  function asciiLine(opName, cap) {
    var out = '';
    for (;;) {
      var ch = u8();
      if (ch === 0x0a) break;
      out += String.fromCharCode(ch);
      if (out.length > cap) throw new Error('bad-pickle: ' + opName + ' слишком длинный');
    }
    return out;
  }
  function memoIndexAscii(opName) {
    var txt = asciiLine(opName, 20);
    if (!/^\d+$/.test(txt)) throw new Error('bad-pickle: ' + opName + ' индекс не число');
    var idx = Number(txt);
    if (!Number.isSafeInteger(idx))
      throw new Error('bad-pickle: ' + opName + ' индекс вне диапазона');
    return idx;
  }
  var opCount = 0;
  for (;;) {
    if (stack.length > 10000) throw new Error('bad-pickle: стек слишком глубокий');
    if (pos >= d.length) throw new Error('bad-pickle: нет STOP в battle_results.dat');
    var op = u8();
    opCount++;
    if (opCount > 1000000) throw new Error('bad-pickle: слишком много опкодов');
    if (protoDeclared && OP_MIN_PROTO.has(op) && protoVersion < OP_MIN_PROTO.get(op))
      throw new Error('bad-pickle: опкод 0x' + op.toString(16) + ' при протоколе ' + protoVersion);
    switch (op) {
      case 0x80: {
        // PROTO валиден только первым опкодом потока.
        if (opCount !== 1) throw new Error('bad-pickle: PROTO не в начале потока');
        var proto = u8();
        if (proto > 5) throw new Error('bad-pickle: protocol ' + proto);
        protoVersion = proto;
        protoDeclared = true;
        break;
      } // PROTO
      case 0x8a: {
        var ln = u8();
        stack.push(longLE(ln));
        break;
      } // LONG1
      case 0x8b: {
        var ln4 = i32le();
        if (ln4 < 0 || ln4 > 4096) throw new Error('bad-pickle: LONG4 len'); // IL07-230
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
        if (pos < d.length && d[pos] === 0x0a)
          pos++; /* DH1334D16-ZDL01 формат L<цифры>L\n — перевод строки часть опкода */
        stack.push(BigInt(s));
        break;
      }
      case 0x53: {
        /* DH1334D16-ZDL02 STRING протокола 0: repr байтовой строки Python 2, значение — байты, как BINSTRING */
        var rawS = asciiLine('STRING', 4000000);
        var quoteS = rawS.charAt(0);
        if (
          rawS.length < 2 ||
          (quoteS !== "'" && quoteS !== '"') ||
          rawS.charAt(rawS.length - 1) !== quoteS
        )
          throw new Error('bad-pickle: STRING без кавычек');
        var innerS = rawS.slice(1, -1);
        var outS = [];
        for (var iS = 0; iS < innerS.length; iS++) {
          var cS = innerS.charCodeAt(iS);
          if (cS !== 0x5c) {
            outS.push(cS & 0xff);
            continue;
          }
          var eS = innerS.charAt(++iS);
          if (eS === 'n') outS.push(0x0a);
          else if (eS === 'r') outS.push(0x0d);
          else if (eS === 't') outS.push(0x09);
          else if (eS === 'a') outS.push(0x07);
          else if (eS === 'b') outS.push(0x08);
          else if (eS === 'f') outS.push(0x0c);
          else if (eS === 'v') outS.push(0x0b);
          else if (eS === '\\' || eS === "'" || eS === '"') outS.push(eS.charCodeAt(0));
          else if (eS === 'x') {
            var hexS = innerS.slice(iS + 1, iS + 3);
            if (!/^[0-9a-fA-F]{2}$/.test(hexS))
              throw new Error('bad-pickle: STRING битый \\x escape');
            outS.push(parseInt(hexS, 16));
            iS += 2;
          } else if (eS >= '0' && eS <= '7') {
            var octS = eS;
            while (octS.length < 3 && innerS.charAt(iS + 1) >= '0' && innerS.charAt(iS + 1) <= '7')
              octS += innerS.charAt(++iS);
            outS.push(parseInt(octS, 8) & 0xff);
          } else if (eS === '') throw new Error('bad-pickle: STRING обрезанный escape');
          else {
            outS.push(0x5c);
            outS.push(eS.charCodeAt(0) & 0xff);
          }
        }
        stack.push(Uint8Array.from(outS));
        break;
      }
      case 0x30: {
        /* DH1334D16-ZDL02 POP протокола 0 — безопасная стековая операция белого списка */
        aboveMark(1, 'POP');
        stack.pop();
        break;
      }
      case 0x31: {
        /* DH1334D16-ZDL02 POP_MARK протокола 0 */
        if (!marks.length) throw new Error('bad-pickle: POP_MARK без MARK');
        stack.length = marks.pop();
        break;
      }
      case 0x32: {
        /* DH1334D16-ZDL02 DUP протокола 0 */
        aboveMark(1, 'DUP');
        stack.push(stack[stack.length - 1]);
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
        // IY10-230: протокол 0 кодирует bool как I01/I00.
        if (si === '01') {
          stack.push(true);
          break;
        }
        if (si === '00') {
          stack.push(false);
          break;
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
      case 0x46: {
        // IY11-230: FLOAT (ASCII до перевода строки)
        var sf = '';
        for (;;) {
          var cf = u8();
          if (cf === 0x0a) break;
          sf += String.fromCharCode(cf);
          if (sf.length > 64) throw new Error('bad-pickle: FLOAT слишком длинный');
        }
        // JR15: только десятичный repr Python; 0x10 и 1e999 — не факты.
        var fv =
          sf === 'inf' ? Infinity : sf === '-inf' ? -Infinity : sf === 'nan' ? NaN : Number(sf);
        if (
          !/^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(sf) &&
          sf !== 'inf' &&
          sf !== '-inf' &&
          sf !== 'nan'
        )
          throw new Error('bad-pickle: FLOAT не число');
        if (!Number.isFinite(fv) && sf !== 'inf' && sf !== '-inf' && sf !== 'nan')
          throw new Error('bad-pickle: FLOAT вне диапазона');
        stack.push(fv);
        break;
      }
      case 0x47: {
        // IY11-230: BINFLOAT — 8 байт big-endian double
        need(8);
        var view = new DataView(d.buffer, d.byteOffset + pos, 8);
        stack.push(view.getFloat64(0, false));
        pos += 8;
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
        // KI01-230: порог memoCount и занятость только растут, значит
        // наименьший свободный >= memoCount не убывает — скан от
        // прошлого индекса линеен, а не квадратичен на LONG_BINPUT-бомбе.
        var memoIdx = Math.max(memoCount, memoHint);
        while (memoIdx in memo) memoIdx++;
        memoHint = memoIdx;
        memoSet(memoIdx, stack[stack.length - 1]);
        break;
      }
      case 0x95: {
        // IY10-230: FRAME существует только с протокола 4.
        if (protoVersion < 4) throw new Error('bad-pickle: FRAME при протоколе ' + protoVersion);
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
        aboveMark(1, 'TUPLE1');
        pushTuple([stack.pop()]);
        break;
      }
      case 0x86: {
        // TUPLE2
        aboveMark(2, 'TUPLE2');
        var b2 = stack.pop(),
          a2 = stack.pop();
        pushTuple([a2, b2]);
        break;
      }
      case 0x87: {
        // TUPLE3
        aboveMark(3, 'TUPLE3');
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
      case 0x6a: {
        // LONG_BINGET 'j' — 4 байта LE (раньше здесь стоял 0x70='p'
        // PUT: memo >= 256 в реальном pickle падал запрещённым опкодом).
        var gl = u32leB();
        if (!(gl in memo)) throw new Error('bad-pickle: LONG_BINGET ' + gl);
        stack.push(memo[gl]);
        break;
      }
      case 0x70: {
        // PUT 'p' (протокол 0): ASCII-индекс memo до перевода строки.
        if (!stack.length) throw new Error('bad-pickle: PUT на пустом стеке');
        memoSet(memoIndexAscii('PUT'), stack[stack.length - 1]);
        break;
      }
      case 0x67: {
        // GET 'g' (протокол 0).
        var gi = memoIndexAscii('GET');
        if (!(gi in memo)) throw new Error('bad-pickle: GET ' + gi);
        stack.push(memo[gi]);
        break;
      }
      case 0x56: {
        // UNICODE 'V' (протокол 0): raw-unicode-escape до перевода
        // строки; обратный слеш в исходнике закодирован как \u005c.
        var rawU = asciiLine('UNICODE', 1000000);
        var decodedU = rawU.replace(
          /\\u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})|\\u([0-9a-fA-F]{4})|\\U([0-9a-fA-F]{8})/g,
          (_m, hiS, loS, u4, u8hex) => {
            /* DH2310D16-ZKG11 валидная суррогатная пара — символ вне BMP, как Python */
            var cp = hiS
              ? 0x10000 + ((parseInt(hiS, 16) - 0xd800) << 10) + (parseInt(loS, 16) - 0xdc00)
              : parseInt(u4 || u8hex, 16);
            if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))
              throw new Error('bad-pickle: UNICODE кодовая точка вне диапазона');
            return String.fromCodePoint(cp);
          },
        );
        stack.push(decodedU);
        break;
      }
      case 0x96: {
        // BYTEARRAY8 (протокол 5): как BINBYTES8, значение — байты.
        var lba = readU64len();
        stack.push(bytes(lba));
        break;
      }
      case 0x2e: {
        // STOP: хвостовых байтов и недочитанного фрейма быть не должно.
        // KI13-230: незакрытый MARK на STOP — битый поток, не значение.
        if (marks.length) throw new Error('bad-pickle: незакрытый MARK на STOP');
        if (stack.length !== 1)
          throw new Error('bad-pickle: после STOP на стеке ' + stack.length + ' значений');
        if (frameEnd != null && pos !== frameEnd)
          throw new Error('bad-pickle: FRAME длина не совпала с содержимым');
        if (pos !== d.length) throw new Error('bad-pickle: лишние байты после STOP');
        // LU13-230: сентинел усечённой глубины наружу не выходит.
        return stack[0] && typeof stack[0] === 'object' && deepSet.has(stack[0]) ? null : stack[0];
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

module.exports = { parsePickleTuple: parsePickleTuple };
