// p1-features-core.js — 2.3.0, распил порция 1 web p1-features.js по образцу exe-ядра: алиасы, parseJsonBom, константы, хелперы, averages.pb, averages/expected, WN8+wn8ForTank (core2 реэкспортирует wn8ForTank как desktop). UMD: грузится ПЕРЕД p1-features.js (root.P1FeaturesCore); публичный API и порядок ключей прежние, реэкспорт ===.
var __pow = Math.pow;
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.P1FeaturesCore = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  var isArr = Array.isArray;
  var isInt = Number.isInteger;
  var isSafeInt = Number.isSafeInteger;
  var oKeys = Object.keys;
  var mRound = Math.round;
  var mMin = Math.min;
  var mMax = Math.max;
  var mAbs = Math.abs;
  function hasDuplicateJsonKeys(text) {
    var stack = [];
    var i = 0;
    var n = text.length;
    while (i < n) {
      var ch = text[i];
      if (ch === '"') {
        var j = i + 1;
        while (j < n) {
          if (text[j] === '\\') j += 2;
          else if (text[j] === '"') break;
          else j++;
        }
        var k = j + 1;
        while (k < n && /\s/.test(text[k])) k++;
        var top = stack[stack.length - 1];
        if (top && top.obj && text[k] === ':') {
          var key;
          try {
            key = JSON.parse(text.slice(i, j + 1));
          } catch (_e) {
            key = text.slice(i, j + 1);
          }
          if (top.keys[key]) return true;
          top.keys[key] = true;
        }
        i = j + 1;
      } else if (ch === '{') {
        stack.push({ obj: true, keys: /* @__PURE__ */ Object.create(null) });
        i++;
      } else if (ch === '[') {
        stack.push({ obj: false });
        i++;
      } else if (ch === '}' || ch === ']') {
        stack.pop();
        i++;
      } else i++;
    }
    return false;
  }
  function parseJsonBom(text, reviver) {
    // ПLS2-230: не-строка — не JSON (123/[123] не коэрсятся в число).
    if (typeof text !== 'string') return null;
    var t = text.replace(/^[\s\ufeff]+/, '').replace(/[\s\ufeff]+$/, ''); // П26EB-230 TW02: BOM/пробелы по краям — не битый JSON
    if (t.indexOf('\0') !== -1) {
      // ПDH0054D16-SO05 (остаток DY10): UTF-16LE/BE с BOM (PowerShell),
      // прочитанный как utf8, — тот же паттерн, что normalizeImportText
      // импорта настроек: NUL через символ на одной чётности снимается
      // целиком; одиночный NUL внутри строки по-прежнему отказ ниже.
      var nulOddSO = 0,
        nulEvenSO = 0;
      for (var niSO = 0; niSO < t.length; niSO++)
        if (t.charCodeAt(niSO) === 0) {
          if (niSO % 2) nulOddSO++;
          else nulEvenSO++;
        }
      var nulAllSO = nulOddSO + nulEvenSO;
      var strippedSO = t.replace(/\0/g, '').replace(/^[\s\ufeff]+/, '');
      if (
        nulAllSO >= 2 &&
        Math.max(nulOddSO, nulEvenSO) / nulAllSO >= 0.9 &&
        nulAllSO / t.length >= 0.2 &&
        (nulAllSO >= 8 || /^\s*[{[]/.test(strippedSO))
      )
        t = strippedSO;
      else {
        // ПLS1/KY02-230: литеральный NUL в строке — битый JSON, отказ (не мутация 'x\0y'->'xy'); NUL вне строк — разделители UTF-16LE импорта, снимаются.
        var out = '';
        var inStr = false;
        for (var i = 0; i < t.length; i++) {
          var ch = t[i];
          if (inStr && ch === '\\') {
            out += ch + (t[i + 1] || '');
            i++;
          } else if (ch === '"') {
            inStr = !inStr;
            out += ch;
          } else if (ch === '\0') {
            // KY02-230: литеральный NUL в строке — битый JSON, отказ, не склеивание.
            if (inStr) throw new SyntaxError('literal NUL in JSON string');
          } else out += ch;
        }
        t = out.replace(/^[\s\ufeff]+/, '').replace(/[\s\ufeff]+$/, '');
      }
    }
    if (hasDuplicateJsonKeys(t)) throw new SyntaxError('duplicate JSON keys');
    try {
      return JSON.parse(t, reviver);
    } catch (e) {
      // ППЕРФ230: битый JSON — честный SyntaxError вызывающему, не тихий null.
      throw e instanceof SyntaxError ? e : new SyntaxError('invalid JSON');
    }
  }
  var WN8_SOURCE = 'Эталонные значения (средние по серверу)';
  var WN8_SOURCE_URL = 'https://blitz-stats.pages.dev/assets/averages.pb';
  var WOTNEWS_REJECTED =
    'Таблица wot-news 2026-12-08 — это PC-версия игры, а не Blitz: в ней САУ, Швеция, Чехия, Польша, Италия. Считать по ней WN8 для Blitz — выдумка, поэтому она не используется. WN8 считается только по эталонным значениям (742 танка Blitz: 655 эталонных значений сторонней базы от 2026-07-31 + 87 оценок-медиан).';
  var LESTA_NOTE =
    'Регион RU пока не поддерживается: официальный API работает только для EU/NA/ASIA, а для RU нет публичного доступа. Выбор региона RU недоступен — это честное ограничение, а не баг.';
  var SLOGAN = 'Твоя статистика — рядом с игрой, с разбором после каждого боя';
  var CREDIT_NOTE =
    'Кредитный коэффициент танка нигде не публикуется. Прибыльность считается только из ваших реплеев (кредиты за бой) — без реплеев честное «нет данных».';
  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }
  // П24M-1275: категория CLDR через Intl.PluralRules (класс IR04/IV08); NaN/мусор отсекаются ДО select, дробное — other -> few, знак — модуль.
  var pluralRulesRu = null;
  function pluralRu(n, one, few, many) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    try {
      if (!pluralRulesRu) pluralRulesRu = new Intl.PluralRules('ru');
      var cat = pluralRulesRu.select(Math.abs(n));
      return cat === 'one' ? one : cat === 'many' ? many : few;
    } catch {
      return many;
    }
  }
  function round(v, d) {
    // ПLS7-230: крайние d не дают NaN, не-число — null, не коэрсия.
    if (!isNum(v)) return null;
    var dd = d == null ? 2 : d;
    if (!isNum(dd)) return null;
    dd = mMax(-15, mMin(15, Math.trunc(dd)));
    // П29SS29-SS01/SS03: десятичный half-up от нуля по строковой записи:
    // 1,025 -> 1,03 и -2,5 -> -3, float-умножение половину тянуло вниз/к нулю.
    var m = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(Math.abs(v)));
    if (!m) return v;
    var digits = (m[1] + (m[2] || '')).replace(/^0+(?=\d)/, '');
    var exp = (m[3] ? Number(m[3]) : 0) - (m[2] || '').length + dd;
    if (exp > 15) return v;
    var units;
    if (exp >= 0) units = digits + '0'.repeat(exp);
    else {
      var cut = digits.length + exp;
      units = cut <= 0 ? (cut === 0 && digits[0] >= '5' ? '1' : '0') : digits.slice(0, cut);
      if (cut > 0 && digits[cut] >= '5') units = String(BigInt(units) + 1n);
    }
    var r = Number(units) / __pow(10, dd);
    return r === 0 ? 0 : v < 0 ? -r : r;
  }
  function pct2(wins, battles) {
    if (!isNum(wins) || !isNum(battles) || battles <= 0 || wins < 0 || wins > battles) return null;
    var v =
      Number.isInteger(wins) && Number.isInteger(battles)
        ? Number((20000n * BigInt(wins) + BigInt(battles)) / (2n * BigInt(battles))) / 100
        : round((100 * wins) / battles, 2); // П24BH-MY10 + П29SS29-SS01 точные сотые из счётчиков
    return wins < battles && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v;
  }
  // П28KX28 класс KD07/FP04: готовый винрейт возможен при целых победах
  // с точностью своей записи (иначе null, как readyWrJS); печать процента
  // не округляет через край (99,999 не «100%», 0,001 не «0%»), запятая.
  function readyWr230(v, battles) {
    if (pctOrNull(v) == null || !isInt(battles) || battles <= 0 || battles > 1e6) return null;
    var w = mMin(battles, mMax(0, mRound((v * battles) / 100)));
    var decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(v));
    var dec = decM230
      ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0))
      : 10; /* DH1926D16-ZHL02 экспонента в точности записи */
    return mAbs(v - (100 * w) / battles) <= 0.5 * __pow(10, -dec) + 1e-9 || v === pct2(w, battles)
      ? v
      : null;
  }
  function pctTxt230(v) {
    var r = round(v, 2);
    if (r == null || v < 0 || v > 100) return '—'; // П28NV28-NV21 процент вне 0–100 не печатается фактом
    if (v > 0 && r <= 0) return '<0,01%'; // П28NV28-NV21 малый ненулевой честно, не ровно 0,01
    if (v < 100 && r >= 100) r = 99.99;
    return String(r.toFixed(2)).replace('.', ',') + '%';
  }
  function clamp(v, lo, hi) {
    return !isNum(v) || !isNum(lo) || !isNum(hi) ? null : mMax(lo, mMin(hi, v));
  }
  function escHtml(v) {
    // П25CM-PR08 bidi и KY05-230 backtick — инъекции вырезаны.
    return String(v == null ? '' : v)
      .replace(
        /(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay; DH0029D17-ZLB05 центральные esc-копии тем же набором */,
        '',
      )
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : '')) // ПDH2354D15-RZ02
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;');
  }
  function numOr0(v) {
    return isNum(v) ? v : 0;
  }
  function numIn(v, lo, hi) {
    return isNum(v) && v >= lo && v <= hi ? v : null;
  }
  function pctOrNull(v) {
    return numIn(v, 0, 100);
  }
  function isValidDateStr(d) {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    var dt = /* @__PURE__ */ new Date(d + 'T12:00:00Z');
    return isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === d;
  }
  function isPastDateStr(d) {
    if (!isValidDateStr(d)) return false;
    var n = new Date(Date.now());
    n.setDate(n.getDate() + 1);
    var lim =
      n.getFullYear() +
      '-' +
      String(n.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(n.getDate()).padStart(2, '0');
    return d <= lim;
  } // ПDH0314D16-UE02 предел — локальное завтра календарно, не UTC-дата завтра
  function own(obj, key) {
    return obj != null && Object.hasOwn(obj, key) ? obj[key] : void 0;
  }
  function normalCdf(z) {
    if (typeof z !== 'number' || !isFinite(z)) return null;
    var t = 1 / (1 + 0.2316419 * mAbs(z));
    var d = 0.3989423 * Math.exp((-z * z) / 2);
    var p =
      d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    if (z > 0) p = 1 - p;
    return p;
  }
  function pbVarint(buf, i) {
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var r = 0, s = 0;
    while (i < buf.length) {
      var b = buf[i];
      i++;
      r += (b & 127) * __pow(2, s);
      if (!(b & 128)) return [r, i];
      s += 7;
      if (s > 56) throw new Error('averages.pb: слишком длинный varint');
    }
    throw new Error('averages.pb: оборванный varint');
  }
  function pbFields(buf) {
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var out = [], i = 0;
    var dv =
      buf instanceof DataView ? buf : new DataView(buf.buffer, buf.byteOffset || 0, buf.byteLength);
    while (i < buf.length) {
      var tv = pbVarint(buf, i);
      i = tv[1];
      // biome-ignore format: компактный список (лимит 550 строк ядра)
      var tag = tv[0], fn = Math.floor(tag / 8), wt = tag % 8;
      if (wt === 0) {
        var v = pbVarint(buf, i);
        i = v[1];
        out.push([fn, wt, v[0]]);
      } else if (wt === 5) {
        if (i + 4 > buf.length) throw new Error('averages.pb: оборванный float32');
        out.push([fn, wt, dv.getFloat32(i, true)]);
        i += 4;
      } else if (wt === 1) {
        if (i + 8 > buf.length) throw new Error('averages.pb: оборванный float64');
        out.push([fn, wt, dv.getFloat64(i, true)]);
        i += 8;
      } else if (wt === 2) {
        var l = pbVarint(buf, i);
        i = l[1];
        if (l[0] < 0 || i + l[0] > buf.length)
          throw new Error('averages.pb: оборванное поле переменной длины');
        out.push([fn, wt, buf.slice ? buf.slice(i, i + l[0]) : buf.subarray(i, i + l[0])]);
        i += l[0];
      } else throw new Error('averages.pb: неизвестный wire type ' + wt);
    }
    return out;
  }
  function pbGet(fields, fn, dflt) {
    for (var i = 0; i < fields.length; i++) if (fields[i][0] === fn) return fields[i][2];
    return dflt;
  }
  function pbGetAll(fields, fn) {
    var r = [];
    for (var i = 0; i < fields.length; i++) if (fields[i][0] === fn) r.push(fields[i][2]);
    return r;
  }
  var AVG_STAT_NAMES = {
    1: 'battles',
    2: 'capture_points',
    3: 'damage_dealt',
    4: 'damage_received',
    5: 'dropped_capture_points',
    6: 'frags',
    7: 'frags8p',
    8: 'hits',
    9: 'losses',
    10: 'max_frags',
    11: 'max_xp',
    12: 'shots',
    13: 'spotted',
    14: 'survived_battles',
    15: 'win_and_survived',
    16: 'wins',
    17: 'xp',
    18: 'battle_life_time',
  };
  function decodeAvgAllStats(buf) {
    var o = {};
    var fs = pbFields(buf);
    for (var i = 0; i < fs.length; i++) {
      var n = AVG_STAT_NAMES[fs[i][0]];
      // ПLS4-230: поле bytes в числовом слоте — не число в потребителе.
      if (n && isNum(fs[i][2])) o[n] = fs[i][2];
    }
    return o;
  }
  function decodeAveragesPb(bytes) {
    // ПLS3-230: DataView/ArrayBuffer читаются; массив — только байты 0..255 (не modulo 256).
    var buf;
    if (bytes instanceof Uint8Array) buf = bytes;
    else if (typeof ArrayBuffer !== 'undefined' && bytes instanceof ArrayBuffer)
      buf = new Uint8Array(bytes);
    else if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(bytes))
      buf = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    else if (isArr(bytes) && bytes.every((b) => isInt(b) && b >= 0 && b <= 255))
      buf = new Uint8Array(bytes);
    else return { time: null, tanks: {}, error: 'averages.pb: ожидаются байты' };
    try {
      // DH0109D17-ZLO07 оборванный/битый pb — объект ошибки, не бросок
      var top = pbFields(buf);
      var timeField = null;
      for (var ti = 0; ti < top.length; ti++) if (top[ti][0] === 3) timeField = top[ti];
      var timeRaw = timeField && timeField[1] === 0 ? timeField[2] : null;
      // biome-ignore format: компактное ядро (лимит 550 строк)
      var timeMsPb = timeRaw == null || !isFinite(timeRaw) || timeRaw < 0 ? null : timeRaw > 1e12 ? timeRaw : timeRaw * 1e3;
      var time =
        timeMsPb != null && timeMsPb >= Date.UTC(2014, 0, 1) && timeMsPb <= Date.now() + 86400000
          ? timeMsPb
          : null; // П28LO28 LU07
      var tanks = {},
        avgConflictPb = new Set(); // П28LO28 LU07: конфликт дублей — танк исключается
      var entries = pbGetAll(top, 1);
      for (var e = 0; e < entries.length; e++) {
        if (!(entries[e] instanceof Uint8Array)) continue;
        var kv = pbFields(entries[e]);
        var key = pbGet(kv, 1, null);
        var val = pbGet(kv, 2, null);
        if (!isSafeInt(key) || key <= 0 || !(val instanceof Uint8Array)) continue;
        var ef = pbFields(val);
        var muBuf = pbGet(ef, 1, null),
          sgBuf = pbGet(ef, 2, null),
          smBuf = pbGet(ef, 4, null);
        var samples = smBuf instanceof Uint8Array ? pbFields(smBuf) : [];
        var samplesRaw = smBuf instanceof Uint8Array ? pbGet(samples, 7, null) : null;
        var candPb = {
          mu: muBuf instanceof Uint8Array ? decodeAvgAllStats(muBuf) : {},
          sigma: sgBuf instanceof Uint8Array ? decodeAvgAllStats(sgBuf) : {},
          // ПLS4-230: samplesTotal bytes-поля — null, не Uint8Array.
          samplesTotal: isNum(samplesRaw) && samplesRaw >= 0 ? samplesRaw : smBuf ? null : 0,
          // ПCA1-230: поле 5 — estimated; upstream .pb поля не имеет -> false.
          estimated: pbGet(ef, 5, 0) === 1,
        };
        var muPb = candPb.mu,
          sgPb = candPb.sigma; // П28LO28 LU04/LU07: неполный/невозможный эталон не факт
        // П29PX06: единый валидатор эталона pb и JSON — те же физические капы (xp/survived/hits<=shots/frags/spotted/dropped), невозможный танк пропускается в обоих путях.
        if (!(muPb.battles > 0) || muPb.battles > 1e9 || !isNum(muPb.damage_dealt) || !isNum(muPb.wins) || muPb.damage_dealt < 0 || muPb.wins < 0 || muPb.wins > muPb.battles || muPb.damage_dealt / muPb.battles > 2e4 || (isNum(muPb.spotted) && (muPb.spotted < 0 || muPb.spotted / muPb.battles > 7)) || (isNum(muPb.frags) && (muPb.frags < 0 || muPb.frags / muPb.battles > 7)) || (isNum(muPb.dropped_capture_points) && (muPb.dropped_capture_points < 0 || muPb.dropped_capture_points / muPb.battles > 20)) || (isNum(muPb.survived_battles) && (muPb.survived_battles < 0 || muPb.survived_battles > muPb.battles)) || (isNum(muPb.xp) && (muPb.xp < 0 || muPb.xp / muPb.battles > 2e4)) || (isNum(muPb.hits) && isNum(muPb.shots) && (muPb.hits < 0 || muPb.shots < 0 || muPb.hits > muPb.shots)) || (isNum(sgPb.wins) && (sgPb.wins < 0 || sgPb.wins > 0.5)) || (isNum(sgPb.damage_dealt) && (sgPb.damage_dealt < 0 || sgPb.damage_dealt > 2e4))) continue; // biome-ignore format: компактно (лимит ядра)
        var keyPb = String(key);
        if (avgConflictPb.has(keyPb)) continue; // П28LO28 LU07
        if (tanks[keyPb] && JSON.stringify(tanks[keyPb]) !== JSON.stringify(candPb)) { delete tanks[keyPb]; avgConflictPb.add(keyPb); continue; } // biome-ignore format: компактное ядро
        tanks[keyPb] = candPb;
      }
      return { time: time, tanks: tanks };
    } catch {
      return { time: null, tanks: {}, error: 'averages.pb: битый файл эталонов' };
    } // DH0109D17-ZLO07
  }
  function averagesFromJson(doc) {
    if (!doc || !doc.data || typeof doc.data !== 'object' || isArr(doc.data))
      return { ok: false, time: null, tanks: {}, error: 'нет данных averages' };
    var tanks = /* @__PURE__ */ Object.create(null),
      avgConflictJson = new Set(); // П28LO28 LU03
    var numOrNull = (v) => (isNum(v) && v >= 0 ? v : null);
    let acceptedAvg = 0; // П29PZ29DH2106-PZ10 кап числа эталонов
    let truncatedAvg = 0;
    var totalAvgInput = oKeys(doc.data).length;
    oKeys(doc.data).forEach((id) => {
      var canonId = /^\d+$/.test(id.trim()) ? Number(id.trim()) : NaN; // П28LO28 LU03: '049' — танк 49, мусор отброшен
      if (!isSafeInt(canonId) || canonId <= 0 || avgConflictJson.has(canonId)) return;
      var e = doc.data[id] && typeof doc.data[id] === 'object' ? doc.data[id] : {};
      // biome-ignore format: компактный список (лимит 550 строк ядра)
      var m = e.mu && typeof e.mu === 'object' ? e.mu : {},
          g = e.sg && typeof e.sg === 'object' ? e.sg : {};
      // HN27-230: невозможный эталон — не факт, танк пропускается; пустой итог
      // ниже = ok:false. П28KP28-KU01: mu.b дробный агрегат (735/742), не счётчик.
      if (!isNum(m.b) || m.b <= 0 || m.b > 1e9 || !isNum(m.d) || !isNum(m.w)) return; // П28LO28 LU04
      if (isNum(m.d) && (m.d < 0 || m.d / m.b > 2e4)) return;
      if (isNum(m.w) && (m.w < 0 || m.w > m.b)) return;
      // DH0909-DG03: frags/spotted эталона — максимум 7 врагов на бой
      // в Blitz; dropped — кап 20/бой, survived не выше боёв, hits не
      // выше shots, xp — кап 2e4/бой. Невозможный эталон не даёт WN8.
      if (isNum(m.s) && (m.s < 0 || m.s / m.b > 7)) return;
      if (isNum(m.f) && (m.f < 0 || m.f / m.b > 7)) return;
      if (isNum(m.c) && (m.c < 0 || m.c / m.b > 20)) return;
      if (isNum(m.v) && (m.v < 0 || m.v > m.b)) return;
      if (isNum(m.x) && (m.x < 0 || m.x / m.b > 2e4)) return;
      if (isNum(m.h) && isNum(m.t) && (m.h < 0 || m.t < 0 || m.h > m.t)) return;
      if ((isNum(g.d) && (g.d < 0 || g.d > 2e4)) || (isNum(g.w) && (g.w < 0 || g.w > 0.5))) return; // П28LO28 LU04
      var candJson = {
        mu: {
          battles: numOrNull(m.b),
          damage_dealt: numOrNull(m.d),
          wins: numOrNull(m.w),
          spotted: numOrNull(m.s),
          frags: numOrNull(m.f),
          dropped_capture_points: numOrNull(m.c),
          xp: numOrNull(m.x),
          survived_battles: numOrNull(m.v),
          hits: numOrNull(m.h),
          shots: numOrNull(m.t),
        },
        sigma: { damage_dealt: numOrNull(g.d), wins: numOrNull(g.w) },
        samplesTotal: null,
        estimated: e.estimated === true,
      };
      var keyJson = String(canonId);
      if (tanks[keyJson] && JSON.stringify(tanks[keyJson]) !== JSON.stringify(candJson)) { delete tanks[keyJson]; avgConflictJson.add(canonId); return; } // biome-ignore format: компактное ядро
      if (!tanks[keyJson] && acceptedAvg >= 5000) {
        truncatedAvg++;
        return;
      }
      if (!tanks[keyJson]) acceptedAvg++;
      tanks[keyJson] = candJson;
    });
    // AV12-230 (зеркало desktop): невозможное время — null, эталоны не выбрасываем.
    var timeMs =
      typeof doc.time === 'string' || typeof doc.time === 'number'
        ? new Date(doc.time).getTime()
        : NaN;
    if (!oKeys(tanks).length)
      return { ok: false, time: null, tanks: {}, error: 'нет валидных эталонов averages' };
    return {
      ok: true,
      time:
        isFinite(timeMs) && timeMs >= Date.UTC(2014, 0, 1) && timeMs <= Date.now() + 86400000
          ? timeMs
          : null,
      // KY01-230: source — только строка, объект в UI не едет.
      source:
        typeof doc.source === 'string' && doc.source.trim()
          ? doc.source.replace(/[<>&"'\p{Cc}\p{Cf}]/gu, '').slice(0, 200)
          : WN8_SOURCE,
      tanks: tanks,
      // Кап приёма назван честно: сколько валидных эталонов отброшено.
      truncated: truncatedAvg > 0,
      truncatedCount: truncatedAvg,
      total: totalAvgInput,
      accepted: acceptedAvg,
    };
  }
  function expectedPerBattle(mu) {
    if (!mu || typeof mu !== 'object') return null;
    // П28KP28-KU02: бои эталона дробные (KU01); абсурдные средние — null по полю.
    var empty = {
      damage: null,
      winrate: null,
      frags: null,
      spotted: null,
      dropped: null,
      xp: null,
      survived: null,
      accuracy: null,
    };
    if (!isNum(mu.battles) || mu.battles < 1 || mu.battles > 1e9) return empty;
    var b = mu.battles;
    function per(v, cap) {
      if (!isNum(v) || v < 0) return null;
      var r = v / b;
      return r <= cap ? r : null;
    }
    function perPct(v) {
      return isNum(v) && v >= 0 && v <= b ? (100 * v) / b : null;
    }
    var dmgPer = per(mu.damage_dealt, 2e4);
    var wrPer = perPct(mu.wins); /* DH1814D16-ZGH01 полы эталона */
    return {
      damage: dmgPer != null && dmgPer >= 100 ? dmgPer : null /* DH1814D16-ZGH01 */,
      winrate: wrPer != null && wrPer >= 20 && wrPer <= 80 ? wrPer : null /* DH1814D16-ZGH01 */,
      frags: (function (x) {
        return x != null && x >= 0.05 ? x : null;
      })(per(mu.frags, 7)) /* DH1926D16-ZHL01 полы эталона всех полей WN8 */,
      spotted: (function (x) {
        return x != null && x >= 0.05 ? x : null;
      })(per(mu.spotted, 7)) /* DH1926D16-ZHL01 */,
      dropped: (function (x) {
        return x != null && x >= 0.01 ? x : null;
      })(per(mu.dropped_capture_points, 20)) /* DH1926D16-ZHL01 */,
      xp: (function (x) {
        return x != null && x > 0 ? x : null;
      })(per(mu.xp, 2e4)) /* DH1926D16-ZHL01 средний опыт 0 — не факт */,
      survived: perPct(mu.survived_battles),
      accuracy:
        isNum(mu.shots) && mu.shots > 0 && isNum(mu.hits) && mu.hits >= 0 && mu.hits <= mu.shots
          ? (100 * mu.hits) / mu.shots
          : null,
    };
  }
  var WN8_SCALE = [
    [2900, 'Супер-единорог'],
    [2450, 'Единорог'],
    [2e3, 'Отлично'],
    [1600, 'Очень хорошо'],
    [1200, 'Хорошо'],
    [900, 'Выше среднего'],
    [650, 'Средне'],
    [450, 'Ниже среднего'],
    [300, 'Плохо'],
    [0, 'Очень плохо'],
  ];
  function wn8Label(v) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > 2e4) return null; // П28KX28-LA08: ярлык не шире капа WN8
    for (var i = 0; i < WN8_SCALE.length; i++) if (v >= WN8_SCALE[i][0]) return WN8_SCALE[i][1];
    return 'Очень плохо';
  }
  function calculateWN8(expected, average) {
    if (!expected || !average) return null;
    var fields = ['battles', 'damage_dealt', 'spotted', 'frags', 'dropped_capture_points', 'wins'];
    for (var fi = 0; fi < fields.length; fi++) {
      if (!isNum(expected[fields[fi]]) || !isNum(average[fields[fi]])) return null;
    }
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var b = average.battles, eb = expected.battles;
    if (!(b > 0) || !(eb > 0)) return null;
    if (
      expected.wins < 0 ||
      expected.wins > eb ||
      average.wins < 0 ||
      average.wins > b ||
      expected.damage_dealt < 0 ||
      average.damage_dealt < 0 ||
      expected.spotted < 0 ||
      average.spotted < 0 ||
      expected.frags < 0 ||
      average.frags < 0 ||
      expected.dropped_capture_points < 0 ||
      average.dropped_capture_points < 0
    )
      return null;
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var avgDmg = average.damage_dealt / b, avgSpot = average.spotted / b,
        avgFrag = average.frags / b, avgDef = average.dropped_capture_points / b,
        avgWinRate = average.wins / b;
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var expDmg = expected.damage_dealt / eb, expSpot = expected.spotted / eb,
        expFrag = expected.frags / eb, expDef = expected.dropped_capture_points / eb,
        expWinRate = expected.wins / eb;
    // biome-ignore format: ПDH1049D15-YR08 полы expected как exe wn8FromAverages (LJ03): невозможный эталон — null
    if (expDmg < 100 || expSpot < 0.05 || expFrag < 0.05 || expDef < 0.01 || expWinRate < 0.2 || expWinRate > 0.8) return null; /* DH1814D16-ZGH01 */
    if (![avgDmg, avgSpot, avgFrag, avgDef, avgWinRate].every(isNum)) return null;
    // DH0909-DG02/DG03: frags/spotted — максимум 7 врагов на бой в Blitz (игрок и expected); droppedCapture — кап 20.
    if (avgDmg > 2e4 || avgSpot > 7 || avgFrag > 7 || avgDef > 20) return null;
    if (expDmg > 2e4 || expSpot > 7 || expFrag > 7 || expDef > 20) return null;
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var rDAMAGE = avgDmg / expDmg, rSPOT = avgSpot / expSpot, rFRAG = avgFrag / expFrag,
        rDEF = avgDef / expDef, rWIN = avgWinRate / expWinRate;
    var rWINc = mMax(0, (rWIN - 0.71) / (1 - 0.71));
    var rDAMAGEc = mMax(0, (rDAMAGE - 0.22) / (1 - 0.22));
    var rFRAGc = mMax(0, mMin(rDAMAGEc + 0.2, (rFRAG - 0.12) / (1 - 0.12)));
    var rSPOTc = mMax(0, mMin(rDAMAGEc + 0.1, (rSPOT - 0.38) / (1 - 0.38)));
    var rDEFc = mMax(0, mMin(rDAMAGEc + 0.1, (rDEF - 0.1) / (1 - 0.1)));
    var wn8 =
      980 * rDAMAGEc +
      210 * rDAMAGEc * rFRAGc +
      155 * rFRAGc * rSPOTc +
      75 * rDEFc * rFRAGc +
      145 * mMin(1.8, rWINc);
    return isNum(wn8) && wn8 >= 0 && wn8 <= 2e4 ? wn8 : null;
  }
  function wn8ForTank(tank, avg) {
    if (!avg || !avg.mu) return { wn8: null, reason: 'нет ожидаемых значений для этого танка' };
    if (!(avg.mu.battles > 0))
      return { wn8: null, reason: 'нет ожидаемых значений для этого танка' };
    if (tank == null || !(tank.battles > 0)) return { wn8: null, reason: 'нет боёв на танке' };
    // ПLS6-230: счётчики танка целые и неотрицательные; дробные бои/ победы и отрицательный урон — нет данных танка, не «эталоны».
    if (
      !isSafeInt(tank.battles) ||
      tank.battles > 1e6 ||
      !isSafeInt(tank.wins) ||
      tank.wins < 0 ||
      tank.wins > tank.battles ||
      !isSafeInt(tank.damage) ||
      tank.damage < 0 ||
      tank.damage / tank.battles > 2e4 ||
      !isSafeInt(tank.frags) ||
      tank.frags < 0 ||
      !isSafeInt(tank.spotted) ||
      tank.spotted < 0 ||
      !isSafeInt(tank.droppedCapture) ||
      tank.droppedCapture < 0 ||
      tank.frags > (tank.battles > 0 ? Math.max(7 * tank.battles, 14) : 0) || // DH0109D17-ZLO03
      tank.spotted > 7 * tank.battles ||
      tank.droppedCapture > 20 * tank.battles
    )
      return {
        wn8: null,
        reason: 'нет полных данных танка — WN8 не считается, цифра не выдумывается',
      };
    if (!isNum(tank.spotted))
      return {
        wn8: null,
        reason: 'нет данных о засветах — WN8 не считается, цифра не выдумывается',
      };
    if (!isNum(tank.damage))
      return { wn8: null, reason: 'нет данных об уроне танка — WN8 не считается' };
    if (
      !isNum(tank.frags) ||
      tank.frags < 0 ||
      !isNum(tank.droppedCapture) ||
      tank.droppedCapture < 0 ||
      !isNum(tank.wins) ||
      tank.wins < 0 ||
      tank.wins > tank.battles
    )
      return {
        wn8: null,
        reason: 'нет полных данных танка — WN8 не считается, цифра не выдумывается',
      };
    // biome-ignore format: ПDH1049D15-YR01 WN8 по танку от 10 боёв, как общий (XK01/TJ02)
    if (tank.battles < 10) return { wn8: null, label: null, reason: 'мало боёв (' + tank.battles + ' из 10) — WN8 не считается' };
    var v = calculateWN8(avg.mu, {
      damage_dealt: tank.damage,
      battles: tank.battles,
      spotted: tank.spotted,
      frags: tank.frags,
      dropped_capture_points: tank.droppedCapture,
      wins: tank.wins,
    });
    if (v == null) return { wn8: null, reason: 'неполные эталонные значения для этого танка' };
    // DH0909-DG04: ярлык от округлённой цифры, которую видит игрок.
    var wn8Rounded = mRound(v);
    return {
      wn8: wn8Rounded,
      label: wn8Label(wn8Rounded),
      estimated: avg.estimated === true,
      note: avg.estimated === true ? 'Эталон оценочный — WN8 приблизительный.' : null,
    }; // П28LO28 LU02
  }
  // biome-ignore format: компактные экспорты (лимит 550 строк ядра)
  return {
    isArr: isArr, isInt: isInt, isSafeInt: isSafeInt, oKeys: oKeys, mRound: mRound, mMin: mMin,
    mMax: mMax, mAbs: mAbs, parseJsonBom: parseJsonBom, WN8_SOURCE: WN8_SOURCE,
    WN8_SOURCE_URL: WN8_SOURCE_URL, WOTNEWS_REJECTED: WOTNEWS_REJECTED, LESTA_NOTE: LESTA_NOTE,
    SLOGAN: SLOGAN, CREDIT_NOTE: CREDIT_NOTE, isNum: isNum, pluralRu: pluralRu, round: round,
    pct2: pct2, readyWr230: readyWr230, pctTxt230: pctTxt230, clamp: clamp, escHtml: escHtml, numOr0: numOr0, numIn: numIn,
    pctOrNull: pctOrNull, isValidDateStr: isValidDateStr, isPastDateStr: isPastDateStr, own: own,
    normalCdf: normalCdf, decodeAveragesPb: decodeAveragesPb, averagesFromJson: averagesFromJson,
    expectedPerBattle: expectedPerBattle, wn8Label: wn8Label, calculateWN8: calculateWN8,
    wn8ForTank: wn8ForTank,
  };
});
