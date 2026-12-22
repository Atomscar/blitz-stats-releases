// celebrate-core.js — ядро конфетти-событий (распил celebrate.js 924 строки ради ratchet ≤600,
// 13 Dec 2026): константы, хелперы целей/медалей, ключи/claim, reduced-motion, залпы дословно
// из celebrate.js. UMD как родитель: в браузере грузится ПЕРЕД celebrate.js
// (root.BlitzCelebrateCore), в Node celebrate.js требует его сам и реэкспортирует прежним API.
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BlitzCelebrateCore = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // CW-D06: экспортируемые константы заморожены — мутация снаружи не меняет залпы.
  var BLITZ_CONFETTI_COLORS = Object.freeze('#ffb347 #ff7a1a #ffd700 #f5f8fc #e85d04'.split(' '));
  var CELEBRATION_KINDS = Object.freeze('win streak record master goal achievement'.split(' '));
  var MAX_CELEBRATED_KEYS = 300;
  // FM21-230: бросающий геттер — отсутствующее значение, не бросок из проверки.
  function safeCelebrateProp(obj, key) {
    try {
      return obj[key];
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return undefined;
    }
  }

  // Async save/доставка: отклонение не unhandled, сбой best-effort.
  function guardPromise(r) {
    // HQ08/HQ29: бросающий геттер then — не throw и не unhandledRejection.
    try {
      if (r && typeof r.then === 'function')
        r.then(null, (e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        });
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  }
  // HQ15: бросающий геттер индекса не абортит список, валидные остаются.
  function eachSafe(arr, fn) {
    if (!Array.isArray(arr)) return;
    var len = 0;
    try {
      len = Math.min(arr.length >>> 0, 1000000);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    for (var i = 0; i < len; i++) {
      var item;
      try {
        item = arr[i];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        continue;
      }
      try {
        fn(item); // LQ12-230: throw callback'а не абортит список
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
  }
  function safeSave(saveFn) {
    if (typeof saveFn !== 'function') return;
    try {
      guardPromise(saveFn());
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }

  // AF18: ключ события обязан существовать: null/undefined/'' раньше
  // claim'или 'win:null' и стреляли залпом без идентичности боя.
  // EF24-230: control/bidi в ключе события вырезаются — ключ в store
  // не инжектит строки/переворот в лог и UI.
  // GI19: lone surrogate вырезается из ключа и подписи.
  function dropLone(s) {
    return [...s].filter((ch) => ch.codePointAt(0) < 0xd800 || ch.codePointAt(0) > 0xdfff).join('');
  }
  function cleanKeyPart(key) {
    return dropLone(String(key).normalize('NFC'))
      .replace(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются намеренно
        /\u034f|\u17b4|\u17b5|[\u180b-\u180f]|[\ufe00-\ufe0f]|[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u061d\u115f\u1160\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb\ufffe\uffff\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/gu,
        '',
      )
      .trim();
  }
  function validEventKey(kind, key) {
    if (CELEBRATION_KINDS.indexOf(kind) < 0) return false;
    if (typeof key === 'number') return Number.isFinite(key);
    return typeof key === 'string' && cleanKeyPart(key).length > 0 && key.length <= 256;
  }
  function canonicalKeyPart(key) {
    var t = cleanKeyPart(key);
    // HQ12: '01' == 1 == '1.0' == '+7'/'7' — один бой, один ключ.
    if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      const bn = BigInt(t.replace(/^[+-]/, ''));
      return (t[0] === '-' && bn !== 0n ? '-' : '') + bn.toString(); // DH1109D16-ZBM07 0x-форма id цели — та же цель в ключе события
    }
    if (/^[+-]?\d+$/.test(t)) {
      try {
        return BigInt(t).toString();
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
    // IJ05-230: экспоненциальная форма '1e3' — тот же ключ, что 1000.
    // KS01-230: '.5'/'5.'/ '+.5' — те же числа, что 0.5/5.
    if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && Number.isFinite(Number(t)))
      // JB10-230: целое >=1e21 через BigInt — 1e21 == '1000…0', не '1e+21'.
      return Number.isInteger(Number(t)) ? BigInt(Number(t)).toString() : String(Number(t));
    // MB-D1: вложенный префикс вида 'goal:01' канонизируется как web goalCelebrationKey.
    var m = /^([a-z][a-z0-9_-]*):(.+)$/.exec(t);
    if (m) return m[1] + ':' + canonicalKeyPart(m[2]);
    return t;
  }
  function eventKey(kind, key) {
    // П28NH28DH NH04: ключ цели 'goal:<id>' при kind='goal' не удваивает
    // префикс вида: фактический claim — 'goal:<id>', а не 'goal:goal:<id>'.
    var canon = canonicalKeyPart(key);
    if (kind === 'goal' && canon.indexOf('goal:') === 0) canon = canon.slice(5); // только goal: win/streak ключи в store исторически с префиксом вида
    return kind + ':' + canon;
  }
  // П21UNM232: ключ празднования несёт владельца (ID+регион).
  // biome-ignore format: компактно (ratchet модуля)
  function ownerCelebrationKey(ownerId, region, key) { var id = cleanKeyPart(ownerId == null ? '' : ownerId); var reg = cleanKeyPart(region == null ? '' : region).toLowerCase().replace(/^com$/, 'na'); var k = cleanKeyPart(key == null ? '' : key); return /^\d+$/.test(id) && ['eu', 'na', 'asia', 'ru'].indexOf(reg) >= 0 && k ? 'acc:' + id + ':' + reg + ':' + k : ''; }
  // П22MAIN232: ключ владельца + legacy-дубль без владельца (вынос из main).
  // biome-ignore format: компактно (ratchet модуля)
  function prepareCelebrationKey(celebrated, kind, key, ownerId, region) { var ownerKey = ownerCelebrationKey(ownerId, region, key); if (!ownerKey) return { key: '', legacyDuplicate: false }; return { key: ownerKey, legacyDuplicate: !!(celebrated && typeof celebrated === 'object' && isCelebrated(celebrated, kind, key)) }; }
  // HQ14: claim-значение 'false'/'0'/'off' — не отпраздновано.
  function validClaimValue(v) {
    if (v === true) return true;
    if (typeof v === 'number') return Number.isFinite(v) && v > 0;
    if (typeof v !== 'string') return false;
    var t = v.trim().toLowerCase();
    if (['true', '1', 'yes', 'on', 'earlier'].indexOf(t) >= 0) return true;
    // IJ06-230: claim-дата — реальный календарь и не будущее (как
    // validNowIso FM19): '2026-02-31' и 2999 год — не claim.
    var m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[tT ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2}))?$/.exec(
        t,
      ); /* П26EH-UR09 зона обязательна и реальна */
    if (!m) return false;
    var y = +m[1];
    var mo = +m[2];
    var d = +m[3];
    var rt = new Date(Date.UTC(y, mo - 1, d));
    if (rt.getUTCFullYear() !== y || rt.getUTCMonth() !== mo - 1 || rt.getUTCDate() !== d)
      return false;
    if ((m[4] != null && +m[4] > 23) || (m[5] != null && +m[5] > 59)) return false;
    if (m[6] != null && +m[6] > 59) return false;
    if (m[7] && m[7] !== 'Z' && m[7] !== 'z') {
      var offC = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]);
      var minsC = +offC[1] * 60 + +offC[2];
      if (+offC[2] > 59 || minsC > (m[7][0] === '+' ? 840 : 720)) return false;
    } /* П26EH-UR09 */
    var parsed = Date.parse(t);
    return (
      Number.isFinite(parsed) &&
      parsed >= Date.UTC(2010, 0, 1) &&
      parsed <= Date.now() + 5 * 60 * 1000
    );
  }
  // DF16: в store только валидная ISO-строка; мусор в nowIso заменяется текущим временем.
  function validNowIso(v) {
    // FM19-230: несуществующая дата (31 февраля Date.parse молча
    // переносит на март) и далёкое будущее (2999 — trim сортирует
    // такой claim как новейший навсегда) заменяются текущим временем.
    if (typeof v !== 'string') return new Date().toISOString();
    var m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
        v,
      ); /* П26EH-UR09 */
    if (!m) return new Date().toISOString();
    var y = +m[1];
    var mo = +m[2];
    var d = +m[3];
    var hh = m[4] == null ? 0 : +m[4];
    var mm = m[5] == null ? 0 : +m[5];
    var ss = m[6] == null ? 0 : +m[6];
    var roundtrip = new Date(Date.UTC(y, mo - 1, d));
    if (
      roundtrip.getUTCFullYear() !== y ||
      roundtrip.getUTCMonth() !== mo - 1 ||
      roundtrip.getUTCDate() !== d ||
      hh > 23 ||
      mm > 59 ||
      ss > 59
    )
      return new Date().toISOString();
    if (m[7] && m[7] !== 'Z') {
      var offN = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]);
      var minsN = +offN[1] * 60 + +offN[2];
      if (+offN[2] > 59 || minsN > (m[7][0] === '+' ? 840 : 720)) return new Date().toISOString();
    } /* П26EH-UR09 */
    var parsed = Date.parse(v);
    // GW14-230: дата из 1970 — не claim: trim вытеснил бы её первой
    // и залп повторился бы; неправдоподобно старая заменяется текущей.
    if (
      !Number.isFinite(parsed) ||
      parsed < Date.UTC(2010, 0, 1) ||
      parsed > Date.now() + 5 * 60 * 1000
    )
      return new Date().toISOString();
    return v;
  }
  // DF18: имя/заголовок в событие — только санитизированная строка.
  function cleanLabel(v, fallback) {
    if (typeof v !== 'string') return fallback;
    // LQ10-230: голова удваивается от 4K до 129 графем (128 + запас
    // на границу): 200k emoji целиком не сегментируются.
    var headLen = Math.min(v.length, 4096);
    for (;;) {
      var stripped = dropLone(v.slice(0, headLen))
        // IJ07-230: невидимки вырезаются, не пробел; управляющие — пробел.
        .replace(
          /\u034f|\u17b4|\u17b5|[\u180b-\u180f]|[\ufe00-\ufe0f]|[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb\ufffe\uffff\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/gu,
          '',
        )
        .replace(
          // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы — пробел
          /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,
          ' ',
        )
        .trim();
      // KS11-230: графемы не режутся на границе 128; сегментер до 129.
      var parts = [];
      try {
        for (var seg of new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(stripped)) {
          parts.push(seg.segment);
          if (parts.length >= 129) break;
        }
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        parts = [...stripped].slice(0, 129);
      }
      if (parts.length >= 129 || headLen >= v.length) {
        var clean = parts.slice(0, 128).join('').trim();
        return clean || fallback;
      }
      headLen = Math.min(v.length, headLen * 2);
    }
  }

  function isCelebrated(celebrated, kind, key) {
    if (!validEventKey(kind, key) || !celebrated) return false;
    // HQ12: legacy-ключ 'win:01' в store тоже считается тем же боем.
    var keys = [eventKey(kind, key), kind + ':' + cleanKeyPart(key)];
    // JB01-230: legacy-вариант ('win:01'/'win:1.0'/'win:+1'/'win:1e0') — скан store канонически.
    try {
      var canon = canonicalKeyPart(key);
      var stripKind = (v) => (kind === 'goal' && v.indexOf('goal:') === 0 ? v.slice(5) : v); // П28NH28DH NH04 legacy 'goal:01' и 'goal:goal:01' — один claim
      keys = keys.concat(
        Object.keys(celebrated).filter(
          (k) =>
            k.indexOf(kind + ':') === 0 &&
            stripKind(canonicalKeyPart(k.slice(kind.length + 1))) === stripKind(canon),
        ),
      );
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    return keys.some((k) => {
      try {
        return Object.hasOwn(celebrated, k) && validClaimValue(safeCelebrateProp(celebrated, k));
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return false;
      }
    });
  }
  // CI01/CI03: claim переживает JSON (toJSON для массива-store); frozen — честный false.
  function writeClaim(celebrated, k, val) {
    var had = false;
    var prev;
    try {
      had = Object.hasOwn(celebrated, k);
      prev = celebrated[k];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    // KR11-230: установленный нами toJSON откатывается вместе с claim'ом
    // при неудаче — store после отказа не мутирован.
    var toJsonInstalled = false;
    var prevToJsonDesc;
    try {
      prevToJsonDesc = Object.getOwnPropertyDescriptor(celebrated, 'toJSON');
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    var fail = () => {
      try {
        if (had) celebrated[k] = prev;
        else delete celebrated[k];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      if (toJsonInstalled) {
        try {
          if (prevToJsonDesc) Object.defineProperty(celebrated, 'toJSON', prevToJsonDesc);
          else delete celebrated.toJSON;
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
      }
      return false;
    };
    try {
      celebrated[k] = val;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return fail();
    }
    if (safeCelebrateProp(celebrated, k) !== val) return fail();
    if (Array.isArray(celebrated)) {
      try {
        Object.defineProperty(celebrated, 'toJSON', {
          configurable: true,
          writable: true,
          enumerable: false,
          value: () => {
            var out = {};
            Object.keys(celebrated).forEach((key) => {
              out[key] = celebrated[key];
            });
            return out;
          },
        });
        toJsonInstalled = true;
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return fail();
      }
    }
    // HQ10: claim обязан переживать JSON store: toJSON бросает / circular /
    // toJSON теряет ключ — честный отказ без залпа, ключ откатывается.
    // JN23-230: раздутый store (>2000) не сериализуется ради проверки —
    // JSON.stringify читал все 50k getter-значений. Без toJSON в цепочке
    // прототипов plain-объект claim переживает; чужой toJSON — отказ.
    try {
      if (Object.keys(celebrated).length > 2000 && !Array.isArray(celebrated)) {
        var proto = celebrated;
        var hasToJson = false;
        while (proto) {
          if (Object.getOwnPropertyDescriptor(proto, 'toJSON')) hasToJson = true;
          proto = Object.getPrototypeOf(proto);
        }
        if (hasToJson) return fail();
      } else if (JSON.parse(JSON.stringify(celebrated))[k] !== val) return fail();
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return fail();
    }
    return true;
  }

  // Вехи не вытесняются (повторный залп за ту же цель); вытесняются частые win/record/streak.
  var MILESTONE_KINDS = { goal: true, master: true, achievement: true };
  function trimCelebrated(celebrated, protectKey) {
    // AF16: кап жёсткий и для вех (400 goal росли без предела), но
    // только что записанный ключ не вытесняем сам собой: сначала старые
    // частые, затем старые вехи, protectKey — никогда.
    // CW-D04: вытеснение по timestamp значения, не по порядку ключей:
    // импорт newest-first раньше удалял новейшие и оставлял старые.
    // Невалидная дата считается самой старой.
    var keys;
    try {
      keys = Object.keys(celebrated);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return;
    }
    // KR11-230: store-массив: индексы — данные вызывающего, не claim'ы;
    // trim их не удаляет (дыры) и в кап не считает.
    if (Array.isArray(celebrated)) {
      var arrLen = 0;
      try {
        arrLen = celebrated.length;
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      keys = keys.filter((key) => {
        var idx = Number(key);
        return !(Number.isInteger(idx) && idx >= 0 && idx < arrLen && String(idx) === key);
      });
    }
    var excess = keys.length - MAX_CELEBRATED_KEYS;
    if (excess <= 0) return;
    // JN23-230: раздутый store вытесняется по ключам без чтения значений
    // (сортировка по timestamp читала 50k getter'ов); обычный — каждое
    // значение читается один раз, не на каждое сравнение сортировки.
    if (keys.length <= 2000) {
      var stamps = Object.create(null);
      keys.forEach((key) => {
        var v = safeCelebrateProp(celebrated, key);
        var t = typeof v === 'string' ? Date.parse(v) : NaN;
        // KR09-230: валидный claim без даты (число/'true'/'earlier') —
        // возраст неизвестен, а не «самый старый»: не вытесняется первым
        // и залп не повторяется. Невалидное значение — самое старое.
        stamps[key] =
          Number.isFinite(t) && validClaimValue(v) ? t : validClaimValue(v) ? Infinity : -Infinity;
      });
      keys.sort((a, b) => stamps[a] - stamps[b]);
    }
    // HQ09: delete non-configurable/delete-trap не считается удалением —
    // excess уменьшается только по факту, идём к следующим ключам.
    var tryDelete = (key) => {
      try {
        delete celebrated[key];
        return !Object.hasOwn(celebrated, key);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return false;
      }
    };
    var i;
    for (i = 0; i < keys.length && excess > 0; i++) {
      if (keys[i] === protectKey) continue;
      if (MILESTONE_KINDS[keys[i].split(':')[0]]) continue;
      if (tryDelete(keys[i])) excess--;
    }
    for (i = 0; i < keys.length && excess > 0; i++) {
      if (keys[i] === protectKey) continue;
      var present = false;
      try {
        present = Object.hasOwn(celebrated, keys[i]);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      if (present && tryDelete(keys[i])) excess--;
    }
  }

  // Помечает событие отпразднованным: true — новое, false — уже было.
  function claimCelebration(celebrated, kind, key, nowIso) {
    if (!celebrated || typeof celebrated !== 'object' || !validEventKey(kind, key)) return false;
    var k = eventKey(kind, key);
    if (isCelebrated(celebrated, kind, key)) return false;
    if (!writeClaim(celebrated, k, validNowIso(nowIso))) return false;
    trimCelebrated(celebrated, k);
    return validClaimValue(safeCelebrateProp(celebrated, k));
  }

  // Молча пометить событие (без залпа): момент уже наступил раньше.
  function markCelebratedSilent(celebrated, kind, key, nowIso) {
    if (!celebrated || typeof celebrated !== 'object' || !validEventKey(kind, key)) return;
    var k = eventKey(kind, key);
    // GW13-230: запись не прошла (setter глотает) — trim не трогает
    // существующие claim'ы ради события, которого в store нет.
    if (!isCelebrated(celebrated, kind, key) && !writeClaim(celebrated, k, validNowIso(nowIso)))
      return;
    trimCelebrated(celebrated, k);
  }
  // П28NH28DH NH04: снять claim по канону — все legacy-варианты ключа
  // ('goal:01', 'goal:goal:01', 'goal:1') удаляются, чужие виды не трогаем.
  function unclaimCelebration(celebrated, kind, key) {
    if (!celebrated || typeof celebrated !== 'object' || !validEventKey(kind, key)) return false;
    var strip = (v) => (kind === 'goal' && v.indexOf('goal:') === 0 ? v.slice(5) : v);
    var canon = strip(canonicalKeyPart(key));
    var removed = false;
    try {
      Object.keys(celebrated).forEach((k) => {
        if (k.indexOf(kind + ':') !== 0) return;
        if (strip(canonicalKeyPart(k.slice(kind.length + 1))) !== canon) return;
        try {
          removed = delete celebrated[k] || removed;
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
      });
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    return removed;
  }
  function reducedMotionOn(matchMediaFn) {
    var hasWindow = typeof window !== 'undefined' && window && window.matchMedia;
    if (!matchMediaFn && !hasWindow) return false; // нет matchMedia (main-процесс) — не reduced
    try {
      // KR10-230: window.matchMedia вызывается на window — оторванная
      // ссылка давала Illegal invocation и конфетти не стреляло никогда.
      // GW19-230: matches:'false' строкой — не reduced-motion.
      var mq = matchMediaFn
        ? matchMediaFn('(prefers-reduced-motion: reduce)')
        : window.matchMedia('(prefers-reduced-motion: reduce)');
      return !!(mq && mq.matches === true);
    } catch (e) {
      // HQ16: геттер matches упал — fail-closed, конфетти не стреляем.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return true;
    }
  }

  // Залпы по видам событий (AF18: суммарно win+record+streak+goal за
  // один бой <= 300 частиц). Цвета добавляет вызывающий код.
  // win — компактный центральный (победа бывает часто, не перегружаем);
  // streak — большой центральный + два боковых (редкая веха 3/5/10);
  // record — большой центральный + два боковых; master — золотая «звезда»;
  // goal — боковые пушки; achievement — компактный центральный.
  function burstsFor(kind) {
    if (kind === 'win') return [{ particleCount: 50, spread: 90, origin: { y: 0.6 } }];
    if (kind === 'streak')
      return [
        { particleCount: 60, spread: 100, origin: { y: 0.6 } },
        { particleCount: 20, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 20, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'record')
      return [
        { particleCount: 60, spread: 100, origin: { y: 0.6 } },
        { particleCount: 20, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 20, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'master')
      return [
        { particleCount: 60, spread: 80, origin: { y: 0.5 }, shapes: ['star'], scalar: 1.1 },
        { particleCount: 30, spread: 120, origin: { y: 0.5 }, shapes: ['star'], scalar: 0.8 },
      ];
    if (kind === 'goal')
      return [
        { particleCount: 25, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 25, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'achievement') return [{ particleCount: 50, spread: 90, origin: { y: 0.6 } }];
    // DF15: неизвестный kind — пустой залп, а не 40 частиц по умолчанию.
    return [];
  }

  // Strict-num целей, как num в main goalCurrentValue: только конечный
  // Number. Строка '42'/'1e3' — не число, честный null (легальный UI
  // шлёт Number, импорт current отбрасывает). Синк-строки Мастера/серии
  // парсит syncNum в celebrate.js, цели его не используют.
  function strictGoalNum(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  // Канонический ключ id: 1 == '01' == '1.0', 1.5 == '1.5'.
  function canonicalIdKey(id) {
    if (typeof id === 'number' && Number.isFinite(id))
      // IJ10-230: целое вне safe-integer (1e21) — та же BigInt-форма,
      // что у его строковой записи, не 'n:1e+21'.
      return 'n:' + (Number.isInteger(id) ? BigInt(id).toString() : String(id));
    if (typeof id === 'string') {
      var t = id.trim();
      if (/^-?\d+$/.test(t)) {
        try {
          return 'n:' + BigInt(t).toString();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      // IJ05-230: '1e3' == 1000 и в каноническом id цели/медали.
      // KS01-230: '.5'/'5.' — те же числа.
      if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
        const bn = BigInt(t.replace(/^[+-]/, ''));
        return 'n:' + (t[0] === '-' && bn !== 0n ? '-' : '') + bn.toString();
      } // DH1109D16-ZBM07 hex-id цели/медали — тот же id
      if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && Number.isFinite(Number(t)))
        return (
          'n:' + (Number.isInteger(Number(t)) ? BigInt(Number(t)).toString() : String(Number(t)))
        );
      return 's:' + t;
    }
    // KS08-230: не-строка/не-число — тег типа + содержимое, а не
    // 's:[object Object]': {a:1} != {b:2}, [1,2] != '1,2'.
    if (typeof id === 'bigint') return 'n:' + id.toString();
    if (Array.isArray(id)) return 'a:' + canonicalJson(id);
    if (id && typeof id === 'object') return 'o:' + canonicalJson(id);
    return typeof id + ':' + String(id);
  }
  // GW17-230: JSON id-объекта с сортировкой ключей на всех уровнях —
  // {a,b} и {b,a} одна медаль. KS08-230: теги типов (Date/Map/Set/NaN/
  // undefined не равны {}/null) и guard цикла вместо RangeError.
  const invalidDateIdsZDT = new WeakMap(); // DH1404D16-ZDT11 невалидная дата — идентичность экземпляра, не общий NaN-ключ
  function invalidDateKeyZDT(d) {
    // Общая последовательность процесса: exe- и web-модули в одном
    // процессе не выдают один номер разным битым датам.
    if (!invalidDateIdsZDT.has(d)) {
      globalThis.__blitzInvalidDateSeqZDT = (globalThis.__blitzInvalidDateSeqZDT || 0) + 1;
      invalidDateIdsZDT.set(d, globalThis.__blitzInvalidDateSeqZDT);
    }
    return 'date:invalid#' + invalidDateIdsZDT.get(d);
  }
  function canonicalJson(v) {
    var seen = new Set();
    var enc = (x) => {
      try {
        return encInner(x); // LQ11-230: getter/Proxy — маркер, не throw
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        return '"[unreadable]"';
      }
    };
    var encInner = (x) => {
      if (x === null) return 'null';
      var t = typeof x;
      if (t === 'number')
        return Number.isNaN(x) ? 'NaN' : !Number.isFinite(x) ? String(x) : String(x); // DH1404D16-ZDT11 -0 канонически равен 0 на любой глубине, как сверху
      if (t === 'string' || t === 'boolean') return JSON.stringify(x);
      if (t !== 'object') return t + ':' + String(x);
      if (seen.has(x)) return '"[circular]"';
      if (x instanceof Date)
        return Number.isFinite(x.getTime()) ? 'date:' + x.getTime() : invalidDateKeyZDT(x); // DH1404D16-ZDT11
      seen.add(x);
      try {
        if (Array.isArray(x)) return '[' + x.map(enc).join(',') + ']';
        if (x instanceof Map)
          return (
            'map:{' +
            [...x]
              .map(([k, val]) => enc(k) + '=>' + enc(val))
              .sort()
              .join(',') +
            '}'
          );
        if (x instanceof Set) return 'set:{' + [...x].map(enc).sort().join(',') + '}';
        return (
          '{' +
          Object.keys(x)
            .sort()
            .map((k) => JSON.stringify(k) + ':' + enc(x[k]))
            .join(',') +
          '}'
        );
      } finally {
        seen.delete(x);
      }
    };
    return enc(v);
  }

  // biome-ignore format: компактно (ratchet модуля)
  return Object.freeze({
    BLITZ_CONFETTI_COLORS: BLITZ_CONFETTI_COLORS,
    CELEBRATION_KINDS: CELEBRATION_KINDS,
    MAX_CELEBRATED_KEYS: MAX_CELEBRATED_KEYS,
    safeCelebrateProp: safeCelebrateProp,
    guardPromise: guardPromise,
    eachSafe: eachSafe,
    safeSave: safeSave,
    canonicalKeyPart: canonicalKeyPart,
    ownerCelebrationKey: ownerCelebrationKey, prepareCelebrationKey: prepareCelebrationKey, // П21UNM232
    eventKey, validEventKey, validNowIso, cleanLabel,
    isCelebrated, claimCelebration, markCelebratedSilent, unclaimCelebration, reducedMotionOn, burstsFor,
    strictGoalNum, canonicalIdKey, canonicalJson,
  });
});
