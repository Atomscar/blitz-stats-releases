// replay-parser-core2.js — 2.3.0, распил порция 1 replay-parser.js (1353 строки, факт выше baseline 1336) ради ratchet: справочники
// карт/режимов, очистка строк, CRC32/ZIP, pickle-glue, protobuf- примитивы и капы, teamDamage/sanitizeMeta/resultRu вынесены
// дословно, без изменения поведения. UMD как родитель: в браузере
// грузится ПЕРЕД replay-parser.js (root.BlitzReplayParserCore2),
// в Node replay-parser.js требует его сам; публичный API и порядок
// ключей родителя прежние, реэкспорт теми же ссылками (===).
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BlitzReplayParserCore2 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // ---------- справочники (из опубликованной модели парсера) ----------
  // Таблицы spec-строками 'id|имя;...' (ratchet: модуль не растёт).
  var table = (spec) => Object.fromEntries(spec.split(';').map((e) => e.split('|')));
  var MAPS = table(
    '2|Desert Sands;3|Middleburg;4|Copperfield;5|Alpenstadt;6|Mines;7|Dead Rail;8|Fort Despair;' +
      '9|Himmelsdorf;10|Black Goldville;11|Oasis Palms;12|Ghost Factory;14|Molendijk;15|Port Bay;' +
      '19|Winter Malinovka;20|Castilla;21|Canal;23|Vineyards;25|Yamato Harbor;27|Canyon;30|Mayan Ruins;' +
      '31|Dynasty Pearl;35|Naval Frontier;38|Falls Creek;40|New Bay;42|Normandy;71|Wasteland',
  );
  var ROOM_TYPES = table(
    '0|Любой;1|Обычный бой;2|Тренировочная комната;4|Турнир;5|Быстрый турнир;7|Рейтинговый бой;' +
      '8|Безумные игры;22|Реалистичный бой;23|Восстание;24|Гравитация;25|Стычка;26|Огненные игры;' +
      '54|Уравнитель',
  );
  var TEAM_NAMES = { 1: 'Команда 1', 2: 'Команда 2' };
  // Справочники неизменяемы: потребитель не должен отравлять парсер
  // глобально (экспортируются копии, см. return внизу).
  [MAPS, ROOM_TYPES, TEAM_NAMES].forEach(Object.freeze);
  // Санитизация строк из реплея (ник/клан/имя файла): управляющие и
  // bidi-символы вырезаются (log/UI injection), обрезка — по кодовым
  // точкам, чтобы не разрезать суррогатную пару.
  function cleanStr(s, max) {
    // KI06-230: без max — кап 1024, а не безлимит; битый max
    // (NaN/отрицательный/не-целый) — null, не «без капа»/slice(-1).
    if (max === undefined) max = 1024;
    if (!Number.isInteger(max) || max < 0) return null;
    if (typeof s !== 'string') return null;
    var t = s
      .replace(
        /(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!missing|unknown|none|null|empty|invalid|expired|скрыто)([^\r\n;]+)/gi,
        '$1$2[скрыто]',
      ) /* DH2306D16-ZKD02 секрет из meta/имени файла не едет в запись; DH2306D16-ZKD01 подписи wg/ssh/seed */
      .replace(
        /(?<![\p{L}\d_-])((?:wg|wargaming|ssh|api|access|refresh|private|secret|license|licence|activation)[-_ ]?key|apiKey|wgKey|sshKey|accessToken|refreshToken|token|secret|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|hwid|пароль|токен|секрет|ключ)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+(?:is|это)\s+|\s+)(?!(?:missing|unknown|none|null|empty|invalid|expired|required|hidden|скрыто|не|нет)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
        '$1$2[скрыто]',
      ) /* DH2306D16-ZKD02 */
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) /* DH2306D16-ZKD02 групповой ключ в имени */
      .replace(/[\p{Cc}\p{Cf}\uFFFD]/gu, '') // П29PY01 replacement-символ не имя
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
      .trim(); // CP03 Cf spoofing; IQ21-230 одинокие суррогаты вырезаются
    if (!t) return null;
    // KI12-230: Array.from по всей строке не нужен: при длине > 2*max
    // первые max кодовых точек целиком лежат в первых 2*max единицах.
    if (t.length <= max) return t;
    var cps = Array.from(t.length > max * 2 ? t.slice(0, max * 2) : t);
    return cps.slice(0, max).join('') || null;
  }
  function mapName(mapId, metaMapName) {
    // KI09-230: NaN/отрицательный/дробный id — не «Карта #NaN», а null
    // (имя из meta при этом всё ещё честный fallback).
    var validId = Number.isInteger(mapId) && mapId > 0 && mapId <= 100000; // C-230: карта 0 — нет карты
    if (validId && Object.hasOwn(MAPS, mapId)) return MAPS[mapId]; // JR10
    if (metaMapName) return prettifyName(metaMapName);
    return validId ? 'Карта #' + mapId : null;
  }
  function prettifyName(s) {
    // AU17: bidi/control вырезаются и здесь, не только в cleanStr-пути.
    var clean = cleanStr(s, 128);
    if (!clean) return null;
    var pretty = clean.replace(/_/g, ' ').trim();
    // UP-H2-230: Sierra Picada (Update 2.0) — id карты до выхода неизвестен,
    // имя из meta реплея канонизируется, а не показывается raw/unknown.
    if (/^sierra[ _-]?picada$/i.test(pretty)) return 'Sierra Picada';
    return pretty || null;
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
  var nativeCrc32 = null;
  try {
    // ПРЕП-СКОРОСТЬ230: native zlib.crc32 (Node>=20.15/Electron) в
    // разы быстрее JS-цикла по мегабайтам data.wotreplay.
    if (typeof require === 'function') nativeCrc32 = require('zlib').crc32 || null;
  } catch (_e) {
    nativeCrc32 = null;
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  function crc32(u8) {
    if (nativeCrc32) return nativeCrc32(u8) >>> 0;
    var c = 0xffffffff;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  // ---------- ZIP: чтение (stored + deflate) ----------
  var u16le = (d, o) => d[o] | (d[o + 1] << 8);
  var u32le = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
  function decodeUtf8(u8) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(u8);
    var s = '',
      i;
    for (i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return s;
  }
  function decodeZipName(u8) {
    // IQ08-230: битый UTF-8 в имени записи — отказ, не replacement-имя.
    if (typeof TextDecoder !== 'undefined') {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(u8);
      } catch (_e) {
        throw new Error('bad-zip: имя файла в архиве не UTF-8');
      }
    }
    return decodeUtf8(u8);
  }
  async function inflateRaw(data, cap) {
    // ПГ-РЕП230: распаковка ограничена заявленным размером ДО выделения
    // памяти под результат (zip-bomb с врущим заголовком).
    var limit = typeof cap === 'number' && cap >= 0 ? cap : ZIP_MAX_ENTRY_BYTES;
    if (typeof require === 'function' && typeof Buffer !== 'undefined') {
      var zlib = require('zlib');
      // ПРЕП-СКОРОСТЬ230: sync inflateRaw измеренно быстрее async
      // под CPU-квотой (A/B на корпусе: async в ~2,5 раза медленнее,
      // threadpool голодает); параллелизм даёт пул импорта на
      // чтении файлов, а не распаковка.
      try {
        var inflated = zlib.inflateRawSync(
          Buffer.from(data.buffer, data.byteOffset, data.byteLength),
          // СКОРОСТЬ-РЕП230: chunkSize 64K — A/B на корпусе −10% CPU inflate.
          { maxOutputLength: limit + 1, info: true, chunkSize: 65536 },
        );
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
            reader.cancel().catch((_e) => {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            });
          } catch (_e) {
            /* cap уже сработал */ if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_e);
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
  var [ZIP_MAX_ENTRIES, ZIP_MAX_ENTRY_BYTES, ZIP_MAX_TOTAL_BYTES] = [
    64,
    128 * 1024 ** 2,
    256 * 1024 ** 2,
  ];
  // Возвращает Map: имя файла -> Uint8Array (сжатые данные распаковываются).
  // opts.only (массив/Set имён): распаковывать и CRC-проверять только эти
  // записи; остальные лишь валидируются по заголовкам. Ненужный
  // data.wotreplay на 100 МБ не должен стоить секунду CPU и RAM, а битый
  // deflate в посторонней записи — убивать импорт battle_results.dat.
  async function readZip(buf, opts) {
    // AU15: only строкой — одно имя, а не Set её символов.
    // DM30-230: only числом/объектом — bad-zip, не сырой TypeError.
    if (
      opts &&
      opts.only != null &&
      typeof opts.only !== 'string' &&
      !Array.isArray(opts.only) &&
      !(opts.only instanceof Set)
    ) {
      throw new Error('bad-zip: opts.only должен быть строкой, массивом или Set имён');
    }
    // DH1504-IY08: чтение по тому же canonName, что и дедуп дублей:
    // одиночная BATTLE_RESULTS.DAT / ./battle_results.dat — тот же файл.
    // П28MU28-MU06: '..' сохраняется сегментом, хвостовой слеш — маркер
    // каталога: ../battle_results.dat и battle_results.dat/ не файл боя.
    var canonZipName = (name) => {
      var raw = String(name).replace(/\\/g, '/');
      var canon = raw
        .split('/')
        .filter((seg) => seg && seg !== '.')
        .map((seg) => (seg === '..' ? seg : seg.replace(/[. ]+$/, '').toLowerCase()))
        .join('/');
      return /\/$/.test(raw) && canon ? canon + '/' : canon;
    };
    var only =
      opts && opts.only != null
        ? new Set((typeof opts.only === 'string' ? [opts.only] : [...opts.only]).map(canonZipName))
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
    var zip64Total = null;
    var zip64CdOffset = null;
    var cdEnd = null; /* DH2310D16-ZKG13 контейнерный ZIP64 */
    var u64leZKG = (o) => {
      var v = 0n;
      for (var b = 7; b >= 0; b--) v = (v << 8n) | BigInt(d[o + b]);
      return v > 9007199254740991n ? Infinity : Number(v);
    }; /* DH2310D16-ZKG13 */
    for (var i = d.length - 22; i >= 0 && i >= d.length - 22 - 65557; i--) {
      if (d[i] === 0x50 && d[i + 1] === 0x4b && d[i + 2] === 0x05 && d[i + 3] === 0x06) {
        if (i + 22 + u16le(d, i + 20) !== d.length) continue; // не конец файла
        sawCandidate = true;
        if (u16le(d, i + 4) !== 0 || u16le(d, i + 6) !== 0) continue; // multi-disk
        if (u16le(d, i + 8) !== u16le(d, i + 10)) continue;
        if (
          u16le(d, i + 8) === 0xffff ||
          u32le(d, i + 12) === 0xffffffff ||
          u32le(d, i + 16) === 0xffffffff
        ) {
          /* DH2310D16-ZKG13 насыщенные поля — настоящий ZIP64 record+locator */
          var loc = i - 20;
          if (loc < 0 || u32le(d, loc) !== 0x07064b50) continue;
          var recOff = u64leZKG(loc + 8);
          if (!(recOff >= 0) || recOff + 56 > loc || u32le(d, recOff) !== 0x06064b50) continue;
          if (recOff + 12 + u64leZKG(recOff + 4) !== loc) continue;
          var zTotal = u64leZKG(recOff + 32);
          var zCdSize = u64leZKG(recOff + 40);
          var zCdOff = u64leZKG(recOff + 48);
          if (zCdOff + zCdSize !== recOff) continue;
          zip64Total = zTotal;
          zip64CdOffset = zCdOff;
          cdEnd = recOff;
          eocd = i;
          break;
        }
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
    var total = zip64Total != null ? zip64Total : u16le(d, eocd + 10); /* DH2310D16-ZKG13 */
    var cdOffset =
      zip64CdOffset != null ? zip64CdOffset : u32le(d, eocd + 16); /* DH2310D16-ZKG13 */
    if (cdEnd == null) cdEnd = eocd; /* DH2310D16-ZKG13 */
    if (total > ZIP_MAX_ENTRIES)
      throw new Error('bad-zip: слишком много файлов в архиве (' + total + ')');
    if (cdOffset > d.length) throw new Error('bad-zip: central directory вне файла');
    var files = new Map();
    var seenNames = new Set();
    var seenWanted = new Set(); // DH1549-JN07 дубль wanted — подмена
    var wantedDirs = new Map();
    var totalBytes = 0; // П29PY03 wanted — одна папка // biome-ignore format: компактно (лимит модуля)
    var intervals = []; // FR14-230: локальные записи обязаны плитками крыть [0, cdOffset)
    // П29PY05: ZIP64 extra 0x0001 — реальные размеры/offset вместо 0xFFFFFFFF.
    var zip64Vals = (off, len) => {
      // biome-ignore format: компактно (лимит модуля)
      var q = off;
      var end = off + len;
      while (q + 4 <= end) {
        var tag = u16le(d, q);
        var sz = u16le(d, q + 2);
        q += 4;
        if (q + sz > end) return null;
        if (tag === 1) {
          var vals = [];
          for (var r = q; r + 8 <= q + sz; r += 8) {
            var v = 0n;
            for (var b = 7; b >= 0; b--) v = (v << 8n) | BigInt(d[r + b]);
            vals.push(v > 9007199254740991n ? Infinity : Number(v));
          }
          return vals;
        }
        q += sz;
      }
      return null;
    };
    var p = cdOffset;
    for (var n = 0; n < total; n++) {
      if (p + 46 > d.length || u32le(d, p) !== 0x02014b50)
        throw new Error('bad-zip: повреждена central directory');
      var method = u16le(d, p + 10);
      var crc = u32le(d, p + 16); // biome-ignore format: компактно (лимит модуля)
      var compSize = u32le(d, p + 20);
      var uncompSize = u32le(d, p + 24); // biome-ignore format: компактно (лимит модуля)
      var nameLen = u16le(d, p + 28);
      var extraLen = u16le(d, p + 30); // biome-ignore format: компактно (лимит модуля)
      var commentLen = u16le(d, p + 32);
      var localOff = u32le(d, p + 42); // biome-ignore format: компактно (лимит модуля)
      if (p + 46 + nameLen + extraLen + commentLen > d.length)
        throw new Error('bad-zip: повреждена central directory');
      var isZip64 = compSize === 0xffffffff || uncompSize === 0xffffffff || localOff === 0xffffffff;
      if (isZip64) {
        var zvals = zip64Vals(p + 46 + nameLen, extraLen) || [];
        var zi = 0;
        if (uncompSize === 0xffffffff) uncompSize = zvals[zi++];
        if (compSize === 0xffffffff) compSize = zvals[zi++];
        if (localOff === 0xffffffff) localOff = zvals[zi++];
        if (uncompSize == null || compSize == null || localOff == null)
          throw new Error('bad-zip: ZIP64 extra не содержит размеры записи');
      }
      // П29PY02: битое UTF-8 имя посторонней записи импорт не убивает; wanted — отказ IQ08.
      var nameBad = false;
      var name;
      try {
        name = decodeZipName(d.subarray(p + 46, p + 46 + nameLen));
      } catch (_e) {
        nameBad = true;
        name = decodeUtf8(d.subarray(p + 46, p + 46 + nameLen));
      }
      const canonName = canonZipName(name); // AE: регистр/./ — тот же файл
      var segs = canonName.split('/');
      var baseName = segs[segs.length - 1];
      // П29PY04: wanted на любой глубине при единственности basename.
      var wantedName = only && baseName && !canonName.endsWith('/') && !segs.includes('..') && only.has(baseName) ? baseName : null; // biome-ignore format: компактно (лимит модуля)
      var foreign = !!only && !wantedName;
      if (nameBad && !foreign) throw new Error('bad-zip: имя файла в архиве не UTF-8');
      if (!name && !foreign) throw new Error('bad-zip: пустое имя файла в архиве'); // IQ07-230
      // IQ06-230: имя в ошибках санитизируется (LF/ESC log injection).
      var safeName = name // JR34: секрет в имени не уходит в текст ошибки
        .replace(
          /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
          '$1=[скрыто]',
        ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
        .replace(
          /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
          '[скрыто: ключ]',
        ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
        .replace(/[\p{Cc}\p{Cf}]/gu, '?')
        .replace(
          /(\b(?!(?:author|token(?:[_-]|\s+)count|hotkey)["']?\s*(?:[:=]|\bis\b))[a-z][\w-]*(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth|hwid|session|cookie|bearer|jwt)[\w-]*|\b(?:token|secret|password|passwd|pwd|hwid|session|cookie|bearer|jwt|key))(["']?\s*(?:[:=]|\bis\b|\s)\s*["']?)[^\s"',;&}]+/gi,
          '$1$2[скрыто]',
        )
        .slice(0, 128);
      var centralFlags = u16le(d, p + 8);
      // П29PY02: шифрование/размер/дубли фатальны только wanted (без only — всем).
      if (!foreign && centralFlags & 0x0041)
        throw new Error('bad-zip: зашифрованная запись не поддерживается: ' + safeName);
      if (!foreign) {
        if (seenNames.has(canonName))
          throw new Error('bad-zip: дублирующийся файл в архиве: ' + safeName);
        seenNames.add(canonName);
      }
      if (wantedName) {
        if (seenWanted.has(wantedName))
          throw new Error('bad-zip: дублирующийся файл в архиве: ' + safeName);
        seenWanted.add(wantedName);
        wantedDirs.set(wantedName, segs.slice(0, -1).join('/'));
      }
      if (!foreign) {
        if (uncompSize > ZIP_MAX_ENTRY_BYTES || compSize > ZIP_MAX_ENTRY_BYTES)
          throw new Error('bad-zip: файл слишком большой: ' + safeName);
        totalBytes += uncompSize;
        if (totalBytes > ZIP_MAX_TOTAL_BYTES)
          throw new Error('bad-zip: суммарный размер архива слишком большой');
      }
      // Local file header: структура проверяется у всех (плитка intervals).
      if (localOff + 30 > d.length || u32le(d, localOff) !== 0x04034b50)
        throw new Error('bad-zip: поврежден local header: ' + safeName);
      var lhNameLen = u16le(d, localOff + 26);
      var lhExtraLen = u16le(d, localOff + 28);
      if (localOff + 30 + lhNameLen + lhExtraLen > d.length)
        throw new Error('bad-zip: поврежден local header: ' + safeName);
      var lhMethod = u16le(d, localOff + 8);
      var lhFlags = u16le(d, localOff + 6);
      if (!foreign) {
        var localName = decodeZipName(d.subarray(localOff + 30, localOff + 30 + lhNameLen));
        if (localName !== name)
          throw new Error('bad-zip: local/central имя не совпало: ' + safeName);
        if (lhMethod !== method)
          throw new Error('bad-zip: local/central метод не совпал: ' + safeName);
        // IQ05-230: local/central флаги шифрования и data-descriptor обязаны совпадать.
        if ((centralFlags ^ lhFlags) & 0x0049)
          throw new Error('bad-zip: local/central флаги не совпали: ' + safeName);
        if (lhFlags & 0x0041)
          throw new Error('bad-zip: зашифрованная запись не поддерживается: ' + safeName);
        if (!(lhFlags & 0x08)) {
          var lhComp = u32le(d, localOff + 18);
          var lhUncomp = u32le(d, localOff + 22);
          if (lhComp === 0xffffffff || lhUncomp === 0xffffffff) {
            var lz = zip64Vals(localOff + 30 + lhNameLen, lhExtraLen) || [];
            var li = 0;
            if (lhUncomp === 0xffffffff) lhUncomp = lz[li++];
            if (lhComp === 0xffffffff) lhComp = lz[li++];
          }
          if (u32le(d, localOff + 14) !== crc || lhComp !== compSize || lhUncomp !== uncompSize)
            throw new Error('bad-zip: local/central заголовки не совпали: ' + safeName);
        }
      }
      var dataStart = localOff + 30 + lhNameLen + lhExtraLen;
      if (dataStart + compSize > d.length)
        throw new Error('bad-zip: данные файла вне архива: ' + safeName);
      if (localOff >= cdOffset || dataStart + compSize > cdOffset)
        throw new Error('bad-zip: данные файла перекрывают central directory: ' + safeName);
      // CP04: data descriptor (bit 3) сверяется с central directory у wanted.
      var entryEnd = dataStart + compSize;
      if (lhFlags & 0x08) {
        var descOff = dataStart + compSize;
        if (descOff + 4 <= d.length && u32le(d, descOff) === 0x08074b50) descOff += 4;
        var descLen = isZip64 ? 20 : 12;
        if (descOff + descLen > d.length || descOff + descLen > cdOffset)
          throw new Error('bad-zip: data descriptor вне архива: ' + safeName);
        if (!foreign) {
          var rd64 = (o) => {
            var v = 0n;
            for (var b = 7; b >= 0; b--) v = (v << 8n) | BigInt(d[o + b]);
            return v > 9007199254740991n ? Infinity : Number(v);
          };
          var descOk =
            u32le(d, descOff) === crc &&
            (isZip64
              ? rd64(descOff + 4) === compSize && rd64(descOff + 12) === uncompSize
              : u32le(d, descOff + 4) === compSize && u32le(d, descOff + 8) === uncompSize);
          if (!descOk)
            throw new Error('bad-zip: data descriptor не совпал с central directory: ' + safeName);
        }
        entryEnd = descOff + descLen;
      }
      intervals.push([localOff, entryEnd]);
      if (foreign) {
        p += 46 + nameLen + extraLen + commentLen;
        continue;
      }
      // IQ09-11-230: per-entry cap проверяется по заголовку ДО inflate.
      var entryCap = opts && opts.caps ? opts.caps[wantedName || canonName] : null;
      if (
        entryCap != null &&
        !(typeof entryCap === 'number' && Number.isFinite(entryCap) && entryCap >= 0)
      )
        throw new Error('bad-zip: cap файла не число: ' + safeName);
      if (entryCap != null && uncompSize > entryCap)
        throw new Error('bad-zip: файл too large, cap превышен: ' + safeName);
      var raw = d.subarray(dataStart, dataStart + compSize);
      var data;
      if (method === 0) data = raw.slice();
      else if (method === 8) data = await inflateRaw(raw, uncompSize);
      else
        throw new Error('unsupported-zip-method: метод сжатия ' + method + ' в файле ' + safeName);
      if (data.length !== uncompSize)
        throw new Error('bad-zip: размер файла не совпал с заголовком: ' + safeName);
      if (crc32(data) !== crc) throw new Error('bad-zip: CRC не совпал: ' + safeName);
      files.set(wantedName || canonName, data); // DH1549-JN07
      p += 46 + nameLen + extraLen + commentLen;
    }
    if (p !== cdEnd)
      throw new Error(
        'bad-zip: central directory не заканчивается у EOCD',
      ); /* DH2310D16-ZKG13 CD заканчивается у ZIP64 record */
    // П29PY03: wanted из чужой папки не подмешиваются: папка battle_results.dat — своя.
    if (wantedDirs.size > 1) {
      var anchorDir = wantedDirs.has('battle_results.dat') ? wantedDirs.get('battle_results.dat') : wantedDirs.values().next().value; // biome-ignore format: компактно (лимит модуля)
      var droppedForeign = [];
      for (const [wName, wDir] of wantedDirs)
        if (wDir !== anchorDir) {
          files.delete(wName);
          droppedForeign.push(wName);
        }
      if (droppedForeign.length) files.droppedForeign = droppedForeign; // DH0949D16-ZAI04 отброшенное названо потребителю, не молча
    }
    // FR14-230: скрытая дыра мусора между данными записи и CD (или
    // перекрытие записей) — не настоящий реплей, а контейнер с тайником.
    intervals.sort((a, b) => a[0] - b[0]);
    var covered = 0;
    for (var iv = 0; iv < intervals.length; iv++) {
      if (intervals[iv][0] !== covered)
        throw new Error('bad-zip: разрыв/перекрытие локальных записей перед central directory');
      covered = intervals[iv][1];
    }
    if (covered !== cdOffset)
      throw new Error('bad-zip: разрыв между данными записей и central directory');
    return files;
  }
  // Pickle-парсер вынесен в replay-pickle230.js (IQ-230, ratchet).
  var parsePickleTuple =
    typeof require === 'function'
      ? require('./replay-pickle230.js').parsePickleTuple
      : () => {
          throw new Error('bad-pickle: pickle-модуль не подключён');
        };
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
    // KI07-230: Infinity/NaN/мусор кап не отключают — дефолт 4096;
    // конечный кап зажат сверху 65536.
    var cap = Number.isInteger(maxFields) && maxFields > 0 ? Math.min(maxFields, 65536) : 4096;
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
        // ПРЕП-СКОРОСТЬ230: view вместо копии каждого LEN-поля.
        val = d.subarray(pos, pos + len);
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
      // FR07/FR08-230: wire-type сохраняется на значении: LEN из 4 байт
      // и fixed64 не должны притворяться fixed32 (mmRating).
      if (val instanceof Uint8Array) val.wireType = wire;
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
    if (!(v instanceof Uint8Array) || v.wireType !== 2) return null;
    return cleanStr(decodeUtf8(v), 128);
  }
  function asF32(v) {
    if (!(v instanceof Uint8Array) || v.wireType !== 5 || v.length !== 4) return null;
    var f = new DataView(v.buffer, v.byteOffset, 4).getFloat32(0, true);
    return Number.isFinite(f) && Math.abs(f) <= 10000 ? f : null;
  }
  // Реалистичные капы одного боя: урон 1e8 / HP 100000 — не факт боя,
  // а мусор/подмена; такое значение становится null + аномалия.
  var [CAP_DAMAGE, CAP_CREDITS, CAP_XP, CAP_SHOTS, CAP_HP, MAX_PLAYERS] = [
    100000, 10000000, 1000000, 10000, 10000, 64,
  ];
  function teamDamage(players, team) {
    // KI08-230: NaN/строка/отрицательный/абсурдный урон — null
    // (неизвестно), не NaN/'05'/-5 как факт боя.
    if (!Array.isArray(players)) return null;
    var rows = players.filter((p) => p && p.team === team);
    var bad = (d) => typeof d !== 'number' || !Number.isFinite(d) || d < 0 || d > CAP_DAMAGE;
    if (!rows.length || rows.some((p) => bad(p.damage))) return null;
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
      // ПDIFFB4-230: в реальном meta.json battleDuration — float
      // (113/113 корпуса); целое требование давало всегда null.
      // Fallback-значение: floor в том же диапазоне 1..3600.
      battleDuration:
        typeof raw.battleDuration === 'number' &&
        Number.isFinite(raw.battleDuration) &&
        raw.battleDuration >= 1 &&
        raw.battleDuration <= 3600
          ? Math.floor(raw.battleDuration)
          : null,
      // KI05-230: время боя — только правдоподобный диапазон
      // 2014..2100 в секундах или миллисекундах, не -1e15/1e308.
      battleStartTime:
        typeof raw.battleStartTime === 'number' &&
        ((raw.battleStartTime >= 1388534400 && raw.battleStartTime <= 4102444800) ||
          (raw.battleStartTime >= 1388534400000 && raw.battleStartTime <= 4102444800000))
          ? raw.battleStartTime
          : null,
      playerVehicleName: str(raw.playerVehicleName, 128),
      version:
        typeof raw.version === 'string' &&
        /^\d{1,3}\.\d{1,3}(\.\d{1,4}){0,2}$/.test(raw.version.trim())
          ? raw.version.trim()
          : null, // П24BL-NK07 форма версии, мусор — честный null
      tankId: intIn(raw.tankId, 1, 100000000),
      arenaUniqueId: arenaId,
    };
  }
  // Утилита для страницы: короткая подпись результата.
  function resultRu(r) {
    var labels = { win: 'Победа', loss: 'Поражение', draw: 'Ничья' };
    return Object.hasOwn(labels, r) ? labels[r] : 'Неизвестно'; // IQ03-230
  }
  var api = { MAPS, ROOM_TYPES, cleanStr, mapName, prettifyVehicleName, decodeUtf8 };
  Object.assign(api, { readZip, parsePickleTuple, readVarint, decodeMessage, first, asSigned });
  Object.assign(api, { asIntRange, asCount, asId, asStr, asF32, CAP_DAMAGE, CAP_CREDITS });
  Object.assign(api, { CAP_XP, CAP_SHOTS, CAP_HP, MAX_PLAYERS, teamDamage, sanitizeMeta });
  Object.assign(api, { resultRu });
  return api;
});
