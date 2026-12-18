// Blitz Stats — P1-фичи (поток 5), общий модуль для сайта и .exe.
// biome-ignore-all format: уплотнённый родитель p1 (лимит 590 строк); только переносы, код прежний.
// UMD: браузер (window.P1Features) + Node (module.exports). Без зависимостей, без сети, без DOM (HTML-строители возвращают строки). Только
// честные вычисления из данных, которые уже есть в приложении: если данных нет — функция возвращает {available:false, note} или null, и
// никогда не подставляет выдуманные цифры. ES5-вариант для сайта, синхронизирован 13.12.2026 (2.3.0, фронт GD/GE) транспайлом из
// app-версии: esbuild src-build/renderer/p1-features.js --target=es5 --charset=utf8 + Object.hasOwn заменён на
// Object.prototype.hasOwnProperty.call. Правки вносить в app-версию и перетранспайливать, не править здесь вручную (комментарии esbuild
// срезает — они живут в app-версии). Источники данных и формула WN8 — см. шапку app-версии. Распил 2.3.0 порция 1:
// алиасы/parseJsonBom/константы/хелперы/ averages/WN8/wn8ForTank — p1-features-core.js (грузится перед этим файлом в браузере, в Node —
// require ниже), API прежний. Порция 2: wn8Overall/percentileApprox/rankBar/averagePlayerRow/ evolutionFromSnapshots/evolutionSvg —
// p1-features-core2.js (после core, перед этим файлом), API прежний. Порция 3: clanAverages/clanCompare/радар/coachPlan/
// cleanTankNameForPrompt — p1-features-core3.js (после core2, перед этим файлом). Порция 4:
// coachPrompt/Tankopedia/milestones/mastery/watchlist/ playlist + aiAnswerLangWeb (прелюдия) — p1-features-core4.js (после core3, перед
// этим файлом), API прежний. Порция 5: consistency/performance/period/economy/streamer + bundle secrets/medals — p1-features-core5.js
// (после core4, перед этим файлом), API прежний. Порция 6 (финальная): validateImportBundle — p1-features-core6.js (после core5, перед этим
// файлом), API прежний; meta/mixer/quiz остаются здесь.
(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(
      require('./p1-features-core.js'),
      require('./p1-features-core2.js'),
      require('./p1-features-core3.js'),
      require('./p1-features-core4.js'),
      require('./p1-features-core5.js'),
      require('./p1-features-core6.js'),
    );
  else
    root.P1Features = factory(
      root.P1FeaturesCore,
      root.P1FeaturesCore2,
      root.P1FeaturesCore3,
      root.P1FeaturesCore4,
      root.P1FeaturesCore5,
      root.P1FeaturesCore6,
    );
})(typeof self !== 'undefined' ? self : this, function (Core, Core2, Core3, Core4, Core5, Core6) {
  var isArr = Core.isArr, isInt = Core.isInt, oKeys = Core.oKeys, mMin = Core.mMin, mMax = Core.mMax, mAbs = Core.mAbs, parseJsonBom = Core.parseJsonBom,
    WN8_SOURCE = Core.WN8_SOURCE, WN8_SOURCE_URL = Core.WN8_SOURCE_URL, WOTNEWS_REJECTED = Core.WOTNEWS_REJECTED, LESTA_NOTE = Core.LESTA_NOTE, SLOGAN = Core.SLOGAN,
    CREDIT_NOTE = Core.CREDIT_NOTE, isNum = Core.isNum, numIn = Core.numIn, own = Core.own, normalCdf = Core.normalCdf, decodeAveragesPb = Core.decodeAveragesPb,
    averagesFromJson = Core.averagesFromJson, expectedPerBattle = Core.expectedPerBattle, wn8Label = Core.wn8Label, calculateWN8 = Core.calculateWN8, wn8ForTank = Core.wn8ForTank;
  var wn8Overall = Core2.wn8Overall, percentileApprox = Core2.percentileApprox, rankBar = Core2.rankBar, averagePlayerRow = Core2.averagePlayerRow,
    evolutionFromSnapshots = Core2.evolutionFromSnapshots, evolutionSvg = Core2.evolutionSvg;
  var clanAverages = Core3.clanAverages, clanCompare = Core3.clanCompare, RADAR_AXES = Core3.RADAR_AXES, radarPoints = Core3.radarPoints, radarSvg = Core3.radarSvg,
    coachPlan = Core3.coachPlan, cleanTankNameForPrompt = Core3.cleanTankNameForPrompt;
  var coachPrompt = Core4.coachPrompt, tankSpec = Core4.tankSpec, compareSpecs = Core4.compareSpecs, equipmentAdvice = Core4.equipmentAdvice, peekabooInfo = Core4.peekabooInfo,
    milestones = Core4.milestones, masteryProgress = Core4.masteryProgress, grindAdvice = Core4.grindAdvice, watchlistSort = Core4.watchlistSort,
    watchlistValidate = Core4.watchlistValidate, dailyPlaylist = Core4.dailyPlaylist;
  var consistency = Core5.consistency, performanceScore = Core5.performanceScore, periodVsCareer = Core5.periodVsCareer, economyFromReplays = Core5.economyFromReplays,
    isBundleSecretKey = Core5.isBundleSecretKey, cleanBundleString = Core5.cleanBundleString, medalsCollection = Core5.medalsCollection, streamerEmbedUrl = Core5.streamerEmbedUrl,
    OBS_INSTRUCTIONS = Core5.OBS_INSTRUCTIONS;
  /* П26EH-UR02: строгий момент боя — epoch-секунды/миллисекунды числом
     и строкой, ISO только с зоной и реальным календарём. */
  function strictBattleMs(v) {
    if (typeof v === 'number') return isFinite(v) ? (v > 0 && v < 1e11 ? v * 1000 : v) : NaN;
    if (typeof v !== 'string') return NaN;
    var s = v.trim();
    if (/^\d+(?:\.\d+)?$/.test(s)) { var n = Number(s); return isFinite(n) ? (n > 0 && n < 1e11 ? n * 1000 : n) : NaN; }
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(s);
    if (!m) return NaN;
    var chk = new Date(Date.UTC(2000, +m[2] - 1, +m[3])); chk.setUTCFullYear(+m[1]);
    if (chk.getUTCFullYear() !== +m[1] || chk.getUTCMonth() !== +m[2] - 1 || chk.getUTCDate() !== +m[3]) return NaN;
    if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) return NaN;
    if (m[7] && m[7] !== 'Z') { var off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]); var mins = +off[1] * 60 + +off[2]; if (+off[2] > 59 || mins > (m[7][0] === '+' ? 840 : 720)) return NaN; }
    return Date.parse(s);
  }
  function stripBundleSecretsInner(value, depth, maxArray, state) {
    // HN25-230: глубина/лимит только валидные — undefined не даёт NaN-рекурсию.
    var d = Number.isInteger(depth) && depth >= 0 ? depth : 0;
    if (d > 200) return null; // DH2304-AO13: глубина как у настроек, не молча null на 33
    var limit = Number.isInteger(maxArray) && maxArray >= 0 ? Math.min(maxArray, 50000) : 50000; // MAXR2-T5
    depth = d;
    if (typeof value === 'string') {
      var trimmed = value.trim();
      if (
        (trimmed[0] === '{' && trimmed[trimmed.length - 1] === '}') ||
        (trimmed[0] === '[' && trimmed[trimmed.length - 1] === ']')
      ) {
        try {
          var parsed = parseJsonBom(trimmed);
          if (parsed && typeof parsed === 'object') {
            // DH2304-AO12: JSON-строка без секретов — дословно.
            var hasSecret = false;
            var stack = [parsed];
            while (stack.length && !hasSecret) {
              var cur = stack.pop();
              if (cur && typeof cur === 'object') {
                oKeys(cur).forEach(function (kk) {
                  if (isBundleSecretKey(kk, cur[kk])) hasSecret = true;
                  stack.push(cur[kk]);
                });
              }
            }
            if (!hasSecret) return cleanBundleString(value);
            // Секрет есть: большие целые — плейсхолдерами от округления.
            var bigNums = [];
            var guarded = trimmed.replace(/-?\d{16,}/g, function (m) {
              bigNums.push(m);
              return '"__blitzBig' + (bigNums.length - 1) + '__"';
            });
            var outJson = JSON.stringify(
              stripBundleSecretsInner(parseJsonBom(guarded), depth + 1, limit, state),
            );
            return outJson.replace(/"__blitzBig(\d+)__"/g, function (_m, i) {
              return bigNums[Number(i)] || '0';
            });
          }
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return cleanBundleString(value);
    }
    if (typeof value === 'bigint') return value >= BigInt('-9007199254740991') && value <= BigInt('9007199254740991')
        ? Number(value)
        : String(value);
    if (value instanceof Date) return isFinite(value.getTime()) ? value.toISOString() : null;
    if (typeof value === 'function' || typeof value === 'symbol' || value === void 0) return null;
    if (value && typeof value === 'object') {
      var st =
        state && state.memo instanceof Map && state.active instanceof Set
          ? state
          : { memo: /* @__PURE__ */ new Map(), active: /* @__PURE__ */ new Set() };
      if (st.active.has(value)) return null;
      if (st.memo.has(value)) return st.memo.get(value);
      st.active.add(value);
      var out;
      if (typeof Map !== 'undefined' && value instanceof Map) {
        out = {};
        value.forEach(function (v, k) {
          var key = String(k);
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
          if (isBundleSecretKey(key, v)) return;
          out[key] = stripBundleSecretsInner(v, depth + 1, limit, st);
        });
      } else if (typeof Set !== 'undefined' && value instanceof Set) {
        out = Array.from(value)
          .slice(0, limit)
          .map(function (v) {
            return stripBundleSecretsInner(v, depth + 1, limit, st);
          });
      } else if (isArr(value)) {
        out = value.slice(0, limit).map(function (v) {
          return stripBundleSecretsInner(v, depth + 1, limit, st);
        });
      } else {
        out = {};
        oKeys(value).forEach(function (k) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
          if (isBundleSecretKey(k, value[k])) return;
          var v;
          try {
            v = value[k]; // HN24-230: бросающий getter поля пропускается
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            return;
          }
          if (isBundleSecretKey(k, v)) return;
          out[k] = stripBundleSecretsInner(v, depth + 1, limit, st);
        });
      }
      st.active.delete(value);
      st.memo.set(value, out);
      return out;
    }
    return value;
  }
  // HN25-230: публичный stripBundleSecrets(value) — depth/maxArray/state снаружи не принимаются (чужой memo не подменяет результат).
  function stripBundleSecrets(value) {
    try {
      return stripBundleSecretsInner(value, 0, 50000, null); // MAXR2-T5
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return null;
    }
  }
/* П28OG28DH-OG01/OG04: кап без одинокого суррогата и дословная чистка живых секретов пакета. */ function capStrOG(v, cap) { if (typeof v !== 'string' || v.length <= cap) return v; var s = v.slice(0, cap); var c = s.charCodeAt(s.length - 1); return c >= 0xd800 && c <= 0xdbff ? s.slice(0, -1) : s; } function collectLiveOG(input) { var out = []; var seenVal = {}; var seenObj = typeof WeakSet !== 'undefined' ? new WeakSet() : null; var keyCache = {}; var budget = 500000; var walk = function (v, key, depth) { if (budget-- <= 0 || depth > 64 /* DH0746D16-WX09 глубокий секрет пакета собирается, бюджет уже есть */ || v == null) return; if (typeof v === 'string') { if (key && v.length >= 4 && !/^(true|false|null|none|undefined)$/i.test(v)) { var verdict = keyCache[key]; /* ПDH0929D16-ZY09 короткий живой секрет секретного поля вырезается дословно, порог 8 его пропускал */ if (verdict === undefined) { verdict = isBundleSecretKey(key, v) && !/^(recentnicknames|recentnicks)$/.test(String(key).toLowerCase().replace(/[^a-z0-9]/g, '')); /* DH1519D16-ZEO03 ники недавних не секреты для дословного скраба */ keyCache[key] = verdict; } if (verdict && !seenVal[v]) { seenVal[v] = 1; out.push(v); } } return; } if (typeof v !== 'object') return; if (seenObj) { if (seenObj.has(v)) return; seenObj.add(v); } if (isArr(v)) { for (var i = 0; i < v.length; i++) walk(v[i], key, depth + 1); } else { oKeys(v).forEach(function (k) { try { walk(v[k], k, depth + 1); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); } }); } }; walk(input, '', 0); return out.sort(function (a, b) { return b.length - a.length; }); } function scrubExactOG(value, secrets, depth) { if (!secrets.length || depth > 200) return value; if (typeof value === 'string') { var out = value; var expandedZMC = []; secrets.forEach(function (sec) { expandedZMC.push(sec); var encodedFormsZMC = (sec) => { try { if (typeof sec !== 'string' || sec.length < 4 || sec.length > 4096) return []; const bytes = new TextEncoder().encode(sec); let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); }); const b64 = btoa(bin); const url = b64.replace(/\+/g, '-').replace(/\//g, '_'); const dbl = btoa(b64); const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''); return [...new Set([b64, b64.replace(/=+$/, ''), url, url.replace(/=+$/, ''), dbl, dbl.replace(/=+$/, ''), hex, encodeURIComponent(sec)])].filter((f) => f && f !== sec && f.length >= 8); } catch (_e) { return []; } }; /* DH0204D17-ZMC05 обратимые кодировки живого секрета */ encodedFormsZMC(String(sec)).forEach(function (f) { expandedZMC.push(f); }); }); expandedZMC.sort(function (a, b) { return String(b).length - String(a).length; }); expandedZMC.forEach(function (sec) { if (/^[0-9a-f]{8,}$/.test(String(sec))) { out = out.replace(new RegExp(String(sec), 'gi'), '[redacted]'); return; } /* DH0204D17-ZMC05 hex/base64 живого секрета */ try { out = out.replace(new RegExp(String(sec).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[redacted]'); var core230 = String(sec).replace(/[^A-Za-z0-9]/g, ''); if (core230.length >= 8) out = out.replace(new RegExp('(?<![A-Za-z0-9])' + core230.split('').join('[\\s\\-_]*') + '(?![A-Za-z0-9])', 'gi'), '[redacted]'); } catch (_e) { if (out.indexOf(sec) >= 0) out = out.split(sec).join('[redacted]'); } }); /* DH1814D16-ZGI06 */ return out; } if (isArr(value)) return value.map(function (x) { return scrubExactOG(x, secrets, depth + 1); }); if (value && typeof value === 'object') { var outObj = {}; oKeys(value).forEach(function (k) { Object.defineProperty(outObj, scrubExactOG(k, secrets, depth + 1), { value: scrubExactOG(value[k], secrets, depth + 1), enumerable: true, writable: true, configurable: true }); }); return outObj; } return value; } function truncateLongStrings(v, depth) {
    // DH2304-AO4: длинная строка настроек режется, а не отклоняет пакет.
    if (typeof v === 'string') return capStrOG(v, 16000); /* П28OG28DH-OG04 */
    if (!v || typeof v !== 'object') return v; if (depth > 200) return null; /* П26EE-UG08: глубокая вложенность не проносит длинную строку мимо скана */
    if (isArr(v)) return v.map(function (x) {
        return truncateLongStrings(x, depth + 1);
      });
    var out = {};
    oKeys(v).forEach(function (k) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
      out[k] = truncateLongStrings(v[k], depth + 1);
    });
    return out;
  }
  // П27FT-WI02 (остаток ПDH0359TW-TW05): канонический ключ идентичности
  // аккаунта — safe integer >0 или цифровая строка с ведущими нулями;
  // прочие типы ([123], {}, true, дробь) идентичностью не являются.
  function canonAccountId230(v) {
    if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return v;
    if (typeof v === 'string' && /^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(v.trim())) {
      var bn = BigInt(v.trim().replace(/^[+]/, '').replace(/\.0+$/, ''));
      if (bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(bn); // DH1109D16-ZBM02 формы id аккаунта — тот же владелец
    }
    if (typeof v === 'string' && /^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()) && v.replace(/\D/g, '').length <= 15) {
      var n = Number(v.trim());
      if (Number.isSafeInteger(n) && n > 0) return n;
    }
    return null;
  }
  // П29QF29: полнота переноса — предпочтения и локальные данные вне settings
  // (колонки техники, база дня, muted/recentN, celebrated, рекорды за бой)
  // едут тем же белым списком в файле настроек и в пакете exe+web.
  var QF_COLS = 'mastery battles wins losses winrate avgDamage damage avgDamageReceived damageRatio accuracy survival winSurvival avgXp xp fragsPerBattle frags deaths kdRatio spottedPerBattle spotted shotsPerBattle capturePerBattle droppedPerBattle avgBattleTime'.split(' ');
  function cleanVehiclesColumnsQF(v) { if (!isArr(v)) return null; var seen = {}, out = []; v.slice(0, 64).forEach(function (k) { if (typeof k === 'string' && QF_COLS.indexOf(k) !== -1 && !seen[k]) { seen[k] = 1; out.push(k); } }); return out.length ? out : null; }
  function cleanDailyBaseQF(v) { if (!v || typeof v !== 'object' || isArr(v)) return null; var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v.date === 'string' ? v.date : ''); if (!m) return null; var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); if (dt.getUTCFullYear() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3] || v.date < '2014-01-01' || dt.getTime() > Date.now() + 864e5) return null; /* П30VH01 база дня не до эпохи Blitz, как валидатор */ if (!isInt(v.battles) || v.battles < 0 || v.battles > 1e6) return null; var out = { date: v.date, battles: v.battles }; var aid = canonAccountId230(v.accountId != null ? v.accountId : v.account_id); if (aid != null) out.accountId = aid; var reg = typeof v.region === 'string' ? v.region.trim().toLowerCase().replace(/^com$/, 'na') : null; if (reg && ['eu', 'na', 'asia', 'ru'].indexOf(reg) !== -1) out.region = reg; ['wins', 'damage', 'survived', 'hits', 'shots', 'xp', 'frags'].forEach(function (k) { if (v[k] === null) out[k] = null; else if (isInt(v[k]) && v[k] >= 0 && v[k] <= (k === 'wins' || k === 'survived' ? v.battles : k === 'frags' ? 7 * v.battles : k === 'xp' ? 1e4 * v.battles : 5e4 * Math.max(1, v.battles))) out[k] = v[k]; }); if (v.provisional === true) out.provisional = true; return out; }
  function cleanCelebratedQF(v) { if (!v || typeof v !== 'object' || isArr(v)) return null; var entries = []; var seq = 0; oKeys(v).forEach(function (k) { if (!k || k.length >= 120 || k === '__proto__' || k === 'constructor' || k === 'prototype') return; var raw = v[k]; var ms = typeof raw === 'string' && raw.length > 64 ? NaN : strictBattleMs(raw); if (isFinite(ms) && ms > Date.UTC(2000, 0, 1) && ms <= Date.now() + 864e5) { entries.push([k, new Date(ms).toISOString(), ms, seq++]); if (entries.length > 5000) { entries.sort(function (a, b) { return a[2] - b[2] || a[3] - b[3]; }); entries = entries.slice(-300); } } }); entries.sort(function (a, b) { return a[2] - b[2] || a[3] - b[3]; }); var out = {}; entries.slice(-300).forEach(function (e) { out[e[0]] = e[1]; }); return out; }
  function cleanRecordQF(v, cap) { return isInt(v) && v >= 0 && v <= cap ? v : null; }
  function exportedAtOkQF(v) { if (v == null || v === '') return true; if (typeof v !== 'string') return false; var s = v.trim(); var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(s); if (!m) return false; var d = new Date(Date.UTC(2000, +m[2] - 1, +m[3])); d.setUTCFullYear(+m[1]); if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) || (m[7] && m[7] !== 'Z' && (+m[7].slice(-2) > 59 || +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720)))) return false; var ms = Date.parse(s.replace(' ', 'T')); return isFinite(ms) && ms >= Date.UTC(2000, 0, 1) && ms <= Date.now() + 864e5; }
  function cleanExportWarningZT(w) {
    var raw = String(w).replace(/[\uE000\uE001]/g, '');
    var m = /^(settingsBackup\.(?:sessionBattles|session)|sessionBattles|sessionTanksBase|session):/.exec(raw);
    if (!m) return stripBundleSecretsInner(raw, 0, 5e4);
    var rest = stripBundleSecretsInner(raw.slice(m[0].length), 0, 5e4);
    return m[1] + ':' + (typeof rest === 'string' ? rest : '');
  } /* DH0906D16-ZT04 собственный session-префикс не секрет, остаток чистится как раньше */
  function cleanSettingsBackup(doc) {
    if (!doc || typeof doc !== 'object' || isArr(doc)) return null;
    if (doc.kind !== 'blitz-stats-settings-backup' || doc.version !== 1) return null;
    if (!doc.settings || typeof doc.settings !== 'object' || isArr(doc.settings)) return null;
    if (!exportedAtOkQF(doc.exportedAt) || (Object.prototype.hasOwnProperty.call(doc, 'exportedAt') && (typeof doc.exportedAt !== 'string' || !doc.exportedAt.trim()))) return null; /* ПDH2009D16-ZIB06 пустая дата settingsBackup — как верх пакета */
    if (Object.prototype.hasOwnProperty.call(doc, 'appVersion') && doc.appVersion != null && typeof doc.appVersion !== 'string') return null; /* ПDH2009D16-ZIB06 appVersion не-строка — как верх пакета */
    // DH1114-FL03: отсутствие поля != пустое/null. Отсутствующий раздел
    // в результат не попадает (потребитель локальное не стирает), явный
    // null/[] сохраняется как очистка, битый тип — пропуск поля.
    var out = {
      kind: doc.kind,
      version: 1,
      // П24BG-MT01: привязка аккаунта переживает пакет; П24BG-MT03: капы коллекций.
      account: doc.account && typeof doc.account === 'object' && !isArr(doc.account) ? { account_id: doc.account.account_id != null ? (canonAccountId230(doc.account.account_id) != null ? canonAccountId230(doc.account.account_id) : doc.account.account_id) : null, nickname: typeof doc.account.nickname === 'string' && doc.account.nickname.trim() !== '[скрыто]' && doc.account.nickname.trim() !== '[redacted]' ? Array.from(doc.account.nickname.normalize('NFC').slice(0, 128)).slice(0, 64).join('') : null /* ПDH1546D16-ZEY02 */ /* ПDH1224D16-ZCM02 плейсхолдер редактора секретов — не ник */ /* П28NO28-NO04 кап ника по кодовым точкам */, region: typeof doc.account.region === 'string' ? doc.account.region.slice(0, 16) : null } : null,
      appVersion: typeof doc.appVersion === 'string' ? capStrOG(doc.appVersion, 32) : '',
      exportedAt: typeof doc.exportedAt === 'string' ? capStrOG(doc.exportedAt, 40) : '',
      settings: truncateLongStrings(doc.settings, 0),
    };
    var has = function (k) { return Object.prototype.hasOwnProperty.call(doc, k); };
    if (!out.exportedAt) delete out.exportedAt; if (!out.appVersion) delete out.appVersion; /* ПDH2009D16-ZIB06 пустые метаданные не эмитируются, повторная чистка не отклоняет свой результат */
    var plainOrNull = function (k) {
      if (!has(k)) return;
      if (doc[k] === null || (doc[k] && typeof doc[k] === 'object' && !isArr(doc[k]))) out[k] = doc[k];
    };
    plainOrNull('session');
    plainOrNull('dailyGoals'); if (out.dailyGoals && typeof out.dailyGoals === 'object' && (out.dailyGoals.targetBattles !== undefined || out.dailyGoals.targetWinrate !== undefined)) out.dailyGoals = { targetBattles: (function (v) { var n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v; return typeof n === 'number' && isFinite(n) && n >= 0 ? Math.min(100000, Math.floor(n)) : v; })(out.dailyGoals.targetBattles === undefined ? 0 : out.dailyGoals.targetBattles), targetWinrate: (function (v) { var n = typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : v; return typeof n === 'number' && isFinite(n) ? Math.max(0, Math.min(100, n)) : v; })(out.dailyGoals.targetWinrate === undefined ? 0 : out.dailyGoals.targetWinrate) }; /* DH2114D16-ZIS08 dailyGoals строковые счётчики и кламп капов одним каноном */ /* П29RO29-RO06 одна половина — вторая 0 */ if (Array.isArray(doc.exportWarnings)) out.exportWarnings = doc.exportWarnings.filter(function (w) { return typeof w === 'string' && w.trim(); }).slice(0, 50).map(function (w) { return cleanExportWarningZT(w.slice(0, 512)); }); /* DH0906D16-ZT04 */ /* П29RO29-RO03 */
    plainOrNull('widgetLayout');
    // П29QF29: новые разделы — только валидные формы, отсутствие != очистка.
    if (has('vehiclesColumns') && doc.vehiclesColumns !== null) { var vcQF = cleanVehiclesColumnsQF(doc.vehiclesColumns); if (vcQF) out.vehiclesColumns = vcQF; else if (isArr(doc.vehiclesColumns) && doc.vehiclesColumns.length === 0) out.vehiclesColumns = null; } /* ПDH2009D16-ZIB01/02 null QF = отсутствует, локальное сохраняется */
    if (has('dailyBase') && doc.dailyBase !== null) out.dailyBase = cleanDailyBaseQF(doc.dailyBase); /* ПDH2009D16-ZIB01 */
    if (has('muted') && typeof doc.muted === 'boolean') out.muted = doc.muted;
    if (has('recentN') && [50, 100, 500, 1000].indexOf(doc.recentN) !== -1) out.recentN = doc.recentN;
    if (has('celebrated') && doc.celebrated !== null) { var celQF = cleanCelebratedQF(doc.celebrated); if (celQF) out.celebrated = celQF; } /* ПDH2009D16-ZIB02 */
    [['maxBattleDamage', 50000], ['maxBattleFrags', 15], ['maxBattleXp', 30000]].forEach(function (pair) { if (has(pair[0]) && doc[pair[0]] !== null) { var rvQF = cleanRecordQF(doc[pair[0]], pair[1]); if (rvQF != null) out[pair[0]] = rvQF; } }); /* ПDH2009D16-ZIB01/02 */
    if (has('period')) out.period = doc.period; var cpZIS = doc.customPeriod; var dayOkZIS = function (d) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof d === 'string' ? d : ''); if (!m) return false; var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3]; }; var gdZIS = (function () { var n = new Date(); n.setHours(n.getHours() - 5); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })(); var cpValidZIS = cpZIS && typeof cpZIS === 'object' && !isArr(cpZIS) && dayOkZIS(cpZIS.from) && dayOkZIS(cpZIS.to) && cpZIS.from <= cpZIS.to && cpZIS.to <= gdZIS; /* DH2114D16-ZIS01 инверсия/битые даты в data не живут */
    if (has('customPeriod') && cpZIS !== null && !cpValidZIS) { if (!Array.isArray(out.exportWarnings)) out.exportWarnings = []; out.exportWarnings.push('customPeriod: битые или будущие даты периода не экспортированы'); if (out.period === 'custom') { delete out.period; out.exportWarnings.push('period: custom без валидных дат опущен'); } } /* DH2114D16-ZIS01 отсутствие вместо очистки, локальное сохраняется */
    else if (out.period === 'custom' && cpZIS === null) { delete out.period; if (!Array.isArray(out.exportWarnings)) out.exportWarnings = []; out.exportWarnings.push('period: custom без дат опущен'); }
    if (has('periodMigrated221')) out.periodMigrated221 = !(doc.periodMigrated221==null||doc.periodMigrated221===false||doc.periodMigrated221===0||doc.periodMigrated221===0n||(typeof doc.periodMigrated221==='string'&&['','false','0','no','n','off','нет','не','выкл','выключено', 'disabled'].includes(doc.periodMigrated221.trim().toLowerCase()))); /* П28NT28-NT01 П27FT-WI03 П25BN-NS08 П25CF-OW04 */
    if (has('customPeriod') && (cpZIS === null || cpValidZIS)) out.customPeriod = cpZIS === null ? null : { from: cpZIS.from, to: cpZIS.to }; if (has('mode')) out.mode = doc.mode; /* DH2114D16-ZIS01 */
    // П25DB-RE04: цели/вотчлист настроек — тот же канон валидатора
    // пакета (метрика, цель, регион), иначе собственный экспорт не встанет.
    var goalsBeforeImp = isArr(doc.goals) ? doc.goals.length : 0;
    if (isArr(doc.goals)) doc = Object.assign({}, doc, { goals: doc.goals.filter(function (g) { if (!g || typeof g !== 'object' || isArr(g)) return false; var m = typeof g.metric === 'string' ? ({ avgdamage: 'avgDamage', winrate: 'winrate', survival: 'survival', accuracy: 'accuracy', battles: 'battles' })[g.metric.trim().toLowerCase()] : null; if (g.metric != null && !m) return false; var cap = m === 'battles' ? 1e6 : m === 'avgDamage' ? 2e4 : m ? 100 : 1e6; return typeof g.id === 'string' && /^[A-Za-z0-9._-]+$/.test(g.id.trim()) && g.id.length <= 64 && typeof g.target === 'number' && isFinite(g.target) && g.target > 0 && g.target <= cap && (m !== 'battles' || isInt(g.target)); }) });
    if (isArr(doc.goals)) { var byGoalImp = {}; var goalOrderImp = []; doc.goals.forEach(function (g) { var gidImp = String(g.id).trim(); var canonGoalImp = function (v) { if (Array.isArray(v)) return '[' + v.map(canonGoalImp).join(',') + ']'; if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonGoalImp(v[k]); }).join(',') + '}'; return JSON.stringify(v); }; if (!Object.prototype.hasOwnProperty.call(byGoalImp, gidImp)) { byGoalImp[gidImp] = g; goalOrderImp.push(gidImp); } else if (canonGoalImp(g) < canonGoalImp(byGoalImp[gidImp])) byGoalImp[gidImp] = g; }); doc = Object.assign({}, doc, { goals: goalOrderImp.map(function (id) { return byGoalImp[id]; }) }); if (doc.goals.length < goalsBeforeImp) { if (!Array.isArray(out.exportWarnings)) out.exportWarnings = []; out.exportWarnings.push('settingsBackup.goals: отброшено невалидных/дублирующихся целей ' + (goalsBeforeImp - doc.goals.length) + ', оставлена одна детерминированная копия каждого id'); } }
    if (isArr(doc.watchlist)) doc = Object.assign({}, doc, { watchlist: doc.watchlist.filter(function (w) { var rgQF = w && typeof w.region === 'string' ? w.region.trim().toLowerCase().replace(/^com$/, 'na') : w?.region; return w && typeof w === 'object' && !isArr(w) && (w.region == null || ['eu', 'na', 'asia'].indexOf(rgQF) !== -1); }).map(function (w) { var rgQF2 = typeof w.region === 'string' ? w.region.trim().toLowerCase().replace(/^com$/, 'na') : w.region; var nickQF2 = typeof w.nickname === 'string' ? w.nickname.normalize('NFC') : w.nickname; return rgQF2 !== w.region || nickQF2 !== w.nickname ? Object.assign({}, w, { region: rgQF2, nickname: nickQF2 }) : w; /* ПDH1546D16-ZEY02 ник каноном NFC */ }) }); // П29QF29-QF06 регион вотчлиста канонизируется как верхний раздел, ложной обрезки нет
    if (isArr(doc.watchlist)) { var seenWIdZY = {}; var seenWNameZY = {}; var droppedWImp = 0; doc = Object.assign({}, doc, { watchlist: doc.watchlist.filter(function (w) { var regZY = typeof w.region === 'string' ? w.region.trim().toLowerCase().replace(/^com$/, 'na') : ''; var widZY = w.account_id != null ? w.account_id : w.accountId; var canonWidZY = canonAccountId230(widZY); var idZY = widZY != null ? regZY + ':' + (canonWidZY != null ? canonWidZY : widZY) : null; /* DH1129D16-ZBU05 043 и 43 — один вотчлист */ var nameZY = typeof w.nickname === 'string' && w.nickname.trim() ? regZY + ':' + w.nickname.trim().normalize('NFC').toLowerCase() : null; /* ПDH1546D16-ZEY02 NFC/NFD — один игрок и в settingsBackup */ if ((idZY && seenWIdZY[idZY]) || (nameZY && seenWNameZY[nameZY])) { droppedWImp += 1; return false; } if (idZY) seenWIdZY[idZY] = 1; if (nameZY) seenWNameZY[nameZY] = 1; return true; }) }); } if (typeof droppedWImp !== 'undefined' && droppedWImp) { if (!Array.isArray(out.exportWarnings)) out.exportWarnings = []; out.exportWarnings.push('settingsBackup.watchlist: дублей отброшено ' + droppedWImp + ', оставлена одна запись каждого игрока'); } /* ПDH0929D16-ZY02 sweep дедупа watchlist в settingsBackup пакета */
    ['sessionBattles', 'goals', 'watchlist'].forEach(function (k) {
      if (has(k) && isArr(doc[k])) out[k] = k === 'sessionBattles' ? doc[k].slice() : k === 'goals' ? doc[k].slice(0, 50).map(function (g) { return g && typeof g === 'object' && !isArr(g) && typeof g.id === 'string' ? Object.assign({}, g, { id: g.id.trim() }) : g; }) /* П30VH03 id цели каноном trim */ : doc[k].slice(0, 10); // П24BG-MT03 + П25DC-RI03: кап боёв — после сортировки/дедупа ниже
    });
    // DH2219-PU12: бои сессии нормализованы (целый урон, порядок по дате).
    // П25DC-RI03: дедуп по recordId (новейший) и кап 5000 после сортировки —
    // собственный пакет с дублем импортируется обратно, перестановка
    // новейший бой не теряет.
    if (isArr(out.sessionBattles)) { var seenSb = /* @__PURE__ */ new Set(); out.sessionBattles = out.sessionBattles.map(function (b) { if (!b || typeof b !== 'object' || isArr(b)) return b; var c = Object.assign({}, b); if (typeof c.damage === 'number' && isFinite(c.damage)) c.damage = Math.min(1e5, Math.max(0, Math.round(c.damage))); /* П26EE-UG04: канон валидатора поименно */ if (typeof c.tank === 'string') c.tank = capStrOG(c.tank, 64); else if (c.tank != null) delete c.tank; if (typeof c.recordId === 'string') c.recordId = capStrOG(c.recordId, 64); else if (c.recordId != null) delete c.recordId; var rawResPN = typeof c.result === 'string' ? c.result.trim().toLowerCase() : ''; var byResPN = ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(rawResPN) /* DH0026D17-ZKY02 словарь исхода ядра */ ? 'win' : ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(rawResPN) /* DH0026D17-ZKY02 */ ? 'loss' : rawResPN === 'draw' ? 'draw' : null; var byFlagPN = c.win === true ? 'win' : c.win === false ? 'loss' : null; c.result = byResPN && byFlagPN && byResPN !== byFlagPN && !(byResPN === 'draw' && c.win === false) ? null : byResPN || byFlagPN; c.win = c.result === 'win' ? true : c.result === 'loss' ? false : null; /* П29PN29-PN01 исход result+win одной формой, ничья цела */ var sbAtMs = c.at != null ? strictBattleMs(c.at) : NaN; if (c.at != null && (!isFinite(sbAtMs) || sbAtMs < Date.UTC(2014, 0, 1) || sbAtMs > Date.now() + 864e5)) delete c.at; else if (c.at != null) c.at = new Date(sbAtMs).toISOString(); /* П26EH-UR02 формы времени канонизируются в ISO того же момента */ if (c.frags != null && !(isInt(c.frags) && c.frags >= 0 && c.frags <= 7)) c.frags = isInt(c.frags) ? Math.min(7, Math.max(0, c.frags)) : null; if (c.xp != null && !(isInt(c.xp) && c.xp >= 0 && c.xp <= 2e4)) c.xp = isInt(c.xp) ? Math.min(2e4, Math.max(0, c.xp)) : null; if (c.credits != null && !(isInt(c.credits) && c.credits >= 0 && c.credits <= 5e5)) c.credits = isInt(c.credits) ? Math.min(5e5, Math.max(0, c.credits)) : null; if (c.tankId != null && !(isInt(c.tankId) && c.tankId > 0)) delete c.tankId; return c; }).map(function (b) { var tm = b ? strictBattleMs(b.at) : NaN; return { b: b, atMs: isFinite(tm) ? tm : Infinity, key: JSON.stringify(b) }; }).sort(function (x, y) { return x.atMs - y.atMs || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0); }).map(function (e) { return e.b; }) /* П26EH-UR02 сортировка по моменту; П28LT28-LW07 равный момент решает канон строки */.reverse().filter(function (b) { if (!b || typeof b !== 'object') return true; var canonSbLT = function (v) { return typeof v === 'string' && /^\d+$/.test(v.trim()) ? v.trim().replace(/^0+(?=\d)/, '') : String(v); }; var bksLT = [b.recordId ? 'r' + canonSbLT(b.recordId) : null, b.arenaId != null && b.arenaId !== '' ? 'a' + canonSbLT(b.arenaId) : null, b.id != null && b.id !== '' ? 'i' + canonSbLT(b.id) : null].filter(Boolean); if (!bksLT.length) { var canonSbExactLT = function (v) { if (Array.isArray(v)) return '[' + v.map(canonSbExactLT).join(',') + ']'; if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonSbExactLT(v[k]); }).join(',') + '}'; return JSON.stringify(v); }; try { bksLT = ['j' + canonSbExactLT(b)]; } catch (_e) { bksLT = []; } } /* ПDH1546D16-ZEY03 точный дубль боя без id — один бой */ if (bksLT.some(function (k) { return seenSb.has(k); })) return false; bksLT.forEach(function (k) { seenSb.add(k); }); return true; }) /* П28LT28-LW04 дубль по arenaId/id — один бой */.reverse().slice(-5000); }
    // П28KC28-KN05: зеркало questsUnlocked и карта questsByAccount
    // без владельца в документе не едут (паритет exe
    // buildSettingsBackup): без аккаунта — пусто, чужая метка
    // legacy-владельца зеркало не оправдывает.
    if (out.settings && typeof out.settings === 'object' && !isArr(out.settings)) {
      // П29PN29-PN05: тема канонизируется белым списком импорта на
      // экспорте и валидации: легаси dark/light — emblem, без skipped.
      if ('theme' in out.settings) { var themeCanonPN = typeof out.settings.theme === 'string' ? out.settings.theme.trim().toLowerCase() : ''; out.settings.theme = 'battle metal sunset classic emblem dawn_battle winter_battle desert_battle night_city_ruins hangar forest_fog night_explosions coast_battle thunderstorm mountain_sunset city_day autumn_forest swamp_fog steppe industrial river_bridge snow_mountains airfield castle_ruins aurora'.split(' ').indexOf(themeCanonPN) !== -1 ? themeCanonPN : 'emblem'; }
      ['crashDumpConsent', 'aiEnabled', 'accountId', 'onboardingStarted', 'keyStorage', 'diagInstallId'].forEach(function (k) { delete out.settings[k]; }); /* П29RO29-RO04/RO05 служебные/consent не едут */ var sbAccKC28 = out.account && canonAccountId230(out.account.account_id);
      var sbRegKC28 =
        out.account && typeof out.account.region === 'string'
          ? out.account.region.trim().toLowerCase().replace(/^com$/, 'na')
          : '';
      var claimedKC28 =
        typeof out.settings.questsLegacyClaimedBy === 'string'
          ? /^\s*([+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|[+]?\d+(?:\.(?:0|00|0{4,}))?)\s*(?::\s*(eu|na|asia|com)\s*)?$/i.exec(out.settings.questsLegacyClaimedBy) // DH1109D16-ZBM04 владелец legacy в экспорте каноничен
          : null;
      var claimedOwnKC28 =
        claimedKC28 &&
        sbAccKC28 != null &&
        canonAccountId230(claimedKC28[1]) === sbAccKC28 &&
        ((claimedKC28[2] || 'eu').toLowerCase().replace(/^com$/, 'na') === sbRegKC28 || !sbRegKC28);
      if (sbAccKC28 == null || (claimedKC28 && !claimedOwnKC28)) out.settings.questsUnlocked = {};
      if (sbAccKC28 == null || (out.settings.questsLegacyClaimedBy != null && !claimedOwnKC28))
        delete out.settings.questsLegacyClaimedBy;
      if (out.settings.questsByAccount && typeof out.settings.questsByAccount === 'object') {
        var keptQKC28 = {}; var droppedQZFN = 0;
        oKeys(out.settings.questsByAccount).forEach(function (k) {
          var kmKC28 = /^([+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|[+]?\d+(?:\.(?:0|00|0{4,}))?)(?::([a-z]+))?$/.exec(k); // DH1109D16-ZBM04 ключ записи квестов каноничен
          if (
            sbAccKC28 != null &&
            kmKC28 &&
            canonAccountId230(kmKC28[1]) === sbAccKC28 &&
            (kmKC28[2] ? kmKC28[2].replace(/^com$/, 'na') === sbRegKC28 : sbRegKC28 === 'eu') /* DH1109D16-ZBM03 com=na в ключе квестов */ /* П28KC28-KN01 голая запись — eu */
          )
            keptQKC28[kmKC28[2] ? sbAccKC28 + ':' + sbRegKC28 : String(sbAccKC28)] =
              out.settings.questsByAccount[k];
          else droppedQZFN += 1;
        });
        if (droppedQZFN) { if (!Array.isArray(out.exportWarnings)) out.exportWarnings = []; out.exportWarnings.push('questsByAccount: отброшено записей не своего аккаунта ' + droppedQZFN); } /* DH1706D16-ZFN06 */
        out.settings.questsByAccount = keptQKC28;
      }
    }
    if (out.settings && typeof out.settings.nickname === 'string' && (out.settings.nickname.trim() === '[скрыто]' || out.settings.nickname.trim() === '[redacted]')) delete out.settings.nickname; /* ПDH1224D16-ZCM02 плейсхолдер не едет как ник, локальный сохранится */ if (isArr(out.watchlist)) out.watchlist = out.watchlist.filter(function (w) { return !(w && typeof w.nickname === 'string' && (w.nickname.trim() === '[скрыто]' || w.nickname.trim() === '[redacted]')); }); /* ПDH1224D16-ZCM02 sweep watchlist */ var strippedZT = stripBundleSecretsInner(out, 0); if (strippedZT && Array.isArray(out.exportWarnings)) strippedZT.exportWarnings = out.exportWarnings; return strippedZT; /* DH0906D16-ZT04 предупреждения уже очищены helper-ом, повторная чистка префикс не искажает */
  }
  function buildExportBundle(input) {
    var rawInputOP = input || {}; var liveSecretsOG = collectLiveOG(rawInputOP); var droppedOP = []; var snapOP = function (v, seen, depth, path) { if (!v || typeof v !== 'object') return v; if (depth > 100) { droppedOP.push(path || 'input'); return null; } if (seen.has(v)) return seen.get(v); if (!isArr(v) && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) return v; var out = isArr(v) ? [] : {}; seen.set(v, out); try { oKeys(v).forEach(function (k) { try { Object.defineProperty(out, k, { value: snapOP(v[k], seen, depth + 1, path ? path + '.' + k : k), enumerable: true, writable: true, configurable: true }); } catch (_e) { droppedOP.push(path ? path + '.' + k : k); if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); } }); } catch (_e2) { droppedOP.push(path || 'input'); if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2); } return out; }; input = snapOP(rawInputOP, new WeakMap(), 0, ''); if (!input || typeof input !== 'object' || isArr(input)) input = {}; /* П28OP28-OP03 снимок входа: бросающий геттер любого уровня пропускает поле с предупреждением, не роняет экспорт; живые секреты собраны из исходного входа */
    var history = isArr(input.battleHistory) ? input.battleHistory.slice() : []; // DH1429-IN05 + П25DC-RI02: кап после хронологии/дедупа ниже, не срез хвоста по позиции
    // DH2304-AO2: экспорт режется/дедупится до капов импорта — собственный пакет обязан импортироваться обратно (roundtrip).
    // П28LB28-LH03: конфликтный дубль решает не порядок строк, а новейшая
    // метка времени, при равной/отсутствующей — детерминированная каноническая
    // копия; конфликт назван предупреждением во всех коллекциях dedupCap.
    // biome-ignore format: компактно (лимит строк модуля)
    var canonIdLB = function (v) { if (typeof v === 'string' && /^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(v.trim())) return BigInt(v.trim().replace(/^[+]/, '').replace(/\.0+$/, '')).toString(); return typeof v === 'number' && isFinite(v) ? String(v) : v; }; // DH1109D16-ZBM02/ZBM03/ZBM07 формы id в экспорте — одна идентичность
    // biome-ignore format: компактно (лимит строк модуля)
    var canonKeyLB = function (v) { if (isArr(v)) return '[' + v.map(canonKeyLB).join(',') + ']'; if (v && typeof v === 'object') return '{' + oKeys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonKeyLB(v[k]); }).join(',') + '}'; return JSON.stringify(v); };
    // biome-ignore format: компактно (лимит строк модуля)
    var rowCanonLB = function (r) { var c = {}; oKeys(r).forEach(function (k) { c[k] = ['arenaId', 'id', 'recordId', 'accountId', 'account_id', 'tankId', 'tank_id'].indexOf(k) !== -1 ? canonIdLB(r[k]) : r[k]; }); try { return canonKeyLB(c); } catch (_e) { return ''; } };
    // biome-ignore format: компактно (лимит строк модуля)
    var rowTsLB = function (r) { var best = null; ['at', 'startedAt', 'endedAt', 'date', 'updatedAt'].forEach(function (k) { var ms = r[k] != null ? new Date(r[k]).getTime() : NaN; if (isFinite(ms) && (best == null || ms > best)) best = ms; }); if (typeof r.ts === 'number' && isFinite(r.ts)) { var tms = r.ts < 1e12 ? r.ts * 1000 : r.ts; if (best == null || tms > best) best = tms; } return best; };
    var dedupCap = function (list, cap, keyFn, keepLast, label) {
      var entries = []; var byKey = /* @__PURE__ */ new Map();
      (isArr(list) ? list : []).forEach(function (row, idx) {
        if (!row || typeof row !== 'object') return;
        var k = keyFn ? keyFn(row) : null;
        if (k == null || !byKey.has(k)) { var en = { row: row, pos: idx }; entries.push(en); if (k != null) byKey.set(k, en); return; }
        var cur = byKey.get(k);
        if (rowCanonLB(cur.row) !== rowCanonLB(row)) warnings.push('конфликт дублей ' + (label || 'коллекции') + ': оставлена новейшая, при равной дате детерминированная копия, остальные отброшены');
        var tsNew = rowTsLB(row); var tsCur = rowTsLB(cur.row);
        // biome-ignore format: компактно (лимит строк модуля)
        if ((tsNew != null && (tsCur == null || tsNew > tsCur)) || (tsNew === tsCur && rowCanonLB(row) < rowCanonLB(cur.row))) cur.row = row;
        if (keepLast) cur.pos = idx;
      });
      entries.sort(function (a, b) { return a.pos - b.pos; });
      var out = entries.map(function (en) { return en.row; });
      return keepLast ? out.slice(-cap) : out.slice(0, cap);
    };
    var warnings = droppedOP.length ? ['экспорт: недоступные для чтения поля опущены: ' + droppedOP.slice(0, 8).join(', ')] : []; // П28OP28-OP03
    // DH2219-PU02: содержание коллекций чистится до валидатора импорта, отброшенное названо. biome-ignore format: компактно (лимит 600 строк модуля)
    var ownerIdNum = canonAccountId230(input.account?.account_id); var canonRegionNS = function (v) { var r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].indexOf(r) !== -1 ? r : null; }; var ownerRegionNS = canonRegionNS(input.account?.region); var alienOwnerNS = function (r) { if (!r || typeof r !== 'object' || isArr(r)) return false; var rids = [r.accountId, r.account_id, r.ownerAccountId, r.owner_account_id].filter(function (v) { return v != null && v !== ''; }); if (rids.some(function (v) { return ownerIdNum == null || canonAccountId230(v) !== ownerIdNum; })) return true; return [r.region, r.ownerRegion, r.owner_region].some(function (v) { return v != null && String(v).trim() !== '' && (!canonRegionNS(v) || (ownerRegionNS != null && canonRegionNS(v) !== ownerRegionNS)); }); }; // П28MR28-MR04 + П28NS28-NS01/NS02 владелец экспорта — пара ID+регион: чужая/битая метка знака, раздела и строки отбрасывается с предупреждением, legacy без меток живёт
    var intOk = function (v, lo, hi) { return v == null || (isInt(v) && v >= lo && v <= hi); }; var pctOk = function (v) { return v == null || (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100); };
    // П26DT-SX06: лента/архивы чистятся до канона валидатора целиком:
    // result-енум, кредиты, строки map/mode/tank/name, даты at/startedAt/
    // endedAt, players, winrate-согласованность, капы frags/xp ленты.
    var atOk = function (v) { if (v == null) return true; var ms = strictBattleMs(v); return isFinite(ms) && ms >= Date.UTC(2014, 0, 1) && ms <= Date.now() + 864e5; }; /* П26EH-UR02 класс: архивные даты тем же строгим парсером */
    var archiveRowOk = function (r, field) { if (!r || typeof r !== 'object' || isArr(r)) return false; if (alienOwnerNS(r)) return false; /* П28NS28-NS02 архивы тем же стражем пары ID+регион */ if (!['battles','wins','winrate','avgDamage','damage','frags','xp','tankId','tank_id','result','credits','at','startedAt','endedAt','archivedAt','map','mode','tank','name','players','arenaId','recordId','date','season','rating','league','place','survived','shots','hits','spotted','capture','droppedCapture','battleTime'].some(function (k) { return r[k] != null; })) return false; /* DH2229D16-ZJT01 строка архива без единого известного поля — мусор, не архив */ if (!intOk(r.battles, 0, 1e6) || !intOk(r.wins, 0, 1e6)) return false; if (r.wins != null && r.battles != null && r.wins > r.battles) return false; if (!pctOk(r.winrate)) return false; if (r.battles === 0 && typeof r.winrate === 'number' && r.winrate > 0) return false; if (r.winrate != null && r.wins != null && r.battles > 0 && Math.abs(r.winrate - (100 * r.wins) / r.battles) > 0.1) return false; if (r.avgDamage != null && !(typeof r.avgDamage === 'number' && isFinite(r.avgDamage) && r.avgDamage >= 0 && r.avgDamage <= (r.battles > 0 ? Math.max(2e4, 5e4 / r.battles) : r.battles === 0 ? 0 : 5e4))) return false; /* П28OC28DH-OC03 динамический кап среднего */ if (r.damage != null && !(typeof r.damage === 'number' && isFinite(r.damage) && r.damage >= 0 && r.damage <= (r.battles > 0 ? Math.max(2e4 * r.battles, 5e4) : r.battles === 0 ? 0 : 2e4))) return false; if (!intOk(r.frags, 0, field === 'replayFeed' ? 14 : r.battles == null ? 14 : r.battles > 0 ? Math.max(7 * r.battles, 14) : 0) /* DH0109D17-ZLO03 */ || !intOk(r.xp, 0, field === 'replayFeed' ? 2e4 : 2e4 * (r.battles || 1))) return false; if (r.tankId != null && !(isInt(Number(r.tankId)) && Number(r.tankId) > 0)) return false; if (r.result != null && ['win', 'loss', 'draw'].indexOf(r.result) === -1) return false; if (r.credits != null && !(typeof r.credits === 'number' && isFinite(r.credits) && r.credits >= 0 && r.credits <= 1e7)) return false; if (!atOk(r.at) || !atOk(r.startedAt) || !atOk(r.endedAt)) return false; var strF = ['map', 'mode', 'tank', 'name']; for (var sfi = 0; sfi < strF.length; sfi++) { var sfv = r[strF[sfi]]; if (sfv != null && (typeof sfv !== 'string' || sfv.length > 128)) return false; } if (r.players != null && (!isArr(r.players) || r.players.length > 100)) return false; return true; };
    var cleanArchive = function (list, field) { if (!isArr(list)) return list; var kept = list.filter(function (r) { return archiveRowOk(r, field); }); if (kept.length < list.length) warnings.push(field + ': отброшено невалидных/чужих строк ' + (list.length - kept.length)); return kept; };
    var trimRowStrings = function (list, cap, field) { if (!isArr(list)) return list; var trimmed = false; var out = list.map(function (r) { if (!r || typeof r !== 'object' || isArr(r)) return r; var c = null; oKeys(r).forEach(function (k) { if (typeof r[k] === 'string' && r[k].length > cap) { if (!c) c = Object.assign({}, r); c[k] = capStrOG(r[k], cap); trimmed = true; /* П28OG28DH-OG04 */ } }); return c || r; }); if (trimmed) warnings.push(field + ': длинные строки обрезаны до ' + cap + ' символов'); return out; };
    // DH1429-IN05: алиасы id ('01'/1, 'EU'/'eu') канонизируются до дедупа.
    var canonNumId = function (v) { if (typeof v === 'string' && /^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(v.trim())) { var bn = BigInt(v.trim().replace(/^[+]/, '').replace(/\.0+$/, '')); return bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : v; } return v; }; // DH1109D16-ZBM02/ZBM03 формы числового id в экспорте — один id
    var canonRows = function (list, fn) { return (isArr(list) ? list : []).map(function (r) { return r && typeof r === 'object' ? fn(Object.assign({}, r)) : r; }); };
    var unknownTankDict = false; // П24BG-MT08
    var topTanks = dedupCap(canonRows(input.topTanks, function (r) {
      if (r.tankId != null) r.tankId = canonNumId(r.tankId); if (r.id != null) r.id = canonNumId(r.id); if (r.tank_id != null) r.tank_id = canonNumId(r.tank_id); /* ПDH0544D16-VX01 алиас tank_id каноном до дедупа, как валидатор */ if (typeof r.name === 'string' && r.name.length > 128) r.name = capStrOG(r.name, 128); // П24AX-LT06: имя танка до капа импорта
      if (r.nation != null && ['ussr','germany','usa','france','uk','china','japan','czech','sweden','poland','italy','european','other'].indexOf(r.nation) === -1) { delete r.nation; unknownTankDict = true; }
      if (r.type != null && ['heavyTank','mediumTank','AT-SPG','lightTank','SPG'].indexOf(r.type) === -1) { delete r.type; unknownTankDict = true; }
      return r;
    }), 1000, function (r) { var id = r.tankId != null ? r.tankId : r.id != null ? r.id : r.tank_id; return id == null ? null : 't' + canonIdLB(id); }, false, 'topTanks'); /* ПDH0544D16-VX01 дедуп topTanks по всем алиасам id */
    // П28LB28-LH04: числа обрезки topTanks называет warnCap ниже (до X из Y).
    if (unknownTankDict) warnings.push('topTanks: неизвестные нация/тип танка опущены, чтобы пакет импортировался обратно'); // П24BG-MT08
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются/запрещены намеренно (санитайзер)
    var goals = dedupCap(canonRows(isArr(input.goals) ? input.goals : input.settingsBackup && isArr(input.settingsBackup.goals) ? input.settingsBackup.goals : input.goals, function (r) { if (r.id != null) r.id = String(r.id).trim(); /* П30VH03 id цели trim, как валидатор */ if (typeof r.title === 'string') r.title = r.title.replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').trim(); if (typeof r.title !== 'string' || !r.title.trim()) r.title = 'Цель'; if (r.title.length > 120) r.title = Array.from(r.title.slice(0, 240)).slice(0, 120).join(''); /* П28NO28-NO04 заголовок по кодовым точкам, как exe */ if (typeof r.metric === 'string') r.metric = ({ avgdamage: 'avgDamage', winrate: 'winrate', survival: 'survival', accuracy: 'accuracy', battles: 'battles' })[r.metric.trim().toLowerCase()] || r.metric; if (r.metric === 'avgDamage' && typeof r.target === 'number' && r.target > 2e4) { r.target = 2e4; warnings.push('цель avgDamage обрезана до капа 20000'); } if (r.metric === 'battles' && typeof r.target === 'number') r.target = Math.round(r.target); return r; }), // П24AX-LT06/LT09 + П24BH-MY02/MY03: метрика и заголовок канонизируются, собственный экспорт импортируется обратно
      50, function (r) { return r.id == null ? null : 'g' + canonIdLB(r.id); }, false, 'goals');
    var watchlist = dedupCap(canonRows(isArr(input.watchlist) ? input.watchlist : input.settingsBackup && isArr(input.settingsBackup.watchlist) ? input.settingsBackup.watchlist : input.watchlist, function (r) {
      if (r.account_id != null) r.account_id = canonNumId(r.account_id);
      if (r.accountId != null) r.accountId = canonNumId(r.accountId);
      if (typeof r.region === 'string') r.region = r.region.trim().toLowerCase().replace(/^com$/, 'na'); if (typeof r.nickname === 'string') r.nickname = r.nickname.normalize('NFC'); return r; /* ПDH1546D16-ZEY02 */
    }), 10, function (r) { var id = r.account_id != null ? r.account_id : r.accountId; return id == null ? null : (r.region || '') + ':' + id; }, false, 'watchlist');
    watchlist = dedupCap(watchlist, 10, function (r) { return typeof r.nickname === 'string' && r.nickname.trim() ? (r.region || '') + ':' + r.nickname.trim().normalize('NFC').toLowerCase() : null; }, false, 'watchlist'); /* ПDH1546D16-ZEY02 NFC/NFD одного ника в экспорте — одна запись */
    // П28LB28-LH04: кап/дедуп goals и watchlist называет warnCap ниже числами, не «алиасами».
    var exactKey = function (r) { try { return 'j' + canonKeyLB(r); } catch (_e) { return null; } };
    // П28LB28-LH01: arenaId — идентичность боя ленты/архива реплеев,
    // алиас '001'/1 один бой; чужие строки ленты отброшены до дедупа.
    // biome-ignore format: компактно (лимит строк модуля)
    var arenaKeyLB = function (r) { var v = r?.arenaId; if (typeof v === 'number' && isFinite(v) && v > 0) return 'a' + String(v); if (typeof v === 'string' && v.trim() !== '' && v.trim() !== '0') return 'a' + canonIdLB(v); return null; };
    var dedupIdentityVX = function (list, cap, keepLast, label) { var out = dedupCap(list, cap, arenaKeyLB, keepLast, label); out = dedupCap(out, cap, function (r) { return r && r.id != null && r.id !== '' ? 'i' + canonIdLB(r.id) : null; }, keepLast, label); out = dedupCap(out, cap, function (r) { return r && r.recordId != null && r.recordId !== '' ? 'r' + canonIdLB(r.recordId) : null; }, keepLast, label); return dedupCap(out, cap, exactKey, keepLast, label); }; /* ПDH0544D16-VX02 дедуп экспорта по всем ключам идентичности arenaId/id/recordId, как валидатор и battleHistory */
    var aliasScoreVX = function (v) { if (typeof v === 'number' && isFinite(v)) return v; if (v && typeof v === 'object' && !isArr(v)) { var best = -Infinity; ['b', 'battles', 'w', 'wins', 'd', 'damage', 'm'].forEach(function (k) { if (typeof v[k] === 'number' && isFinite(v[k]) && v[k] > best) best = v[k]; }); return best; } return -Infinity; };
    var aliasPutVX = function (out, key, val, label) { if (!Object.prototype.hasOwnProperty.call(out, key)) { out[key] = val; return; } if (canonKeyLB(out[key]) === canonKeyLB(val)) return; warnings.push(label + ': конфликт алиас-ключей танка ' + key + ', оставлена большая запись, меньшая отброшена'); var sa = aliasScoreVX(out[key]); var sb = aliasScoreVX(val); if (sb > sa || (sb === sa && canonKeyLB(val) < canonKeyLB(out[key]))) out[key] = val; }; /* ПDH0544D16-VX05 коллизия алиас-ключей не молчит и не зависит от порядка ключей */
    var canonBaseTanksVX = function (map, label) { var out = {}; Object.entries(map).forEach(function (en) { if (alienOwnerNS(en[1])) return; aliasPutVX(out, String(canonNumId(en[0])), en[1], label); }); var keys = oKeys(out); if (keys.length > 1000) { warnings.push(label + ': база танков обрезана до 1000 из ' + keys.length); var capped = {}; keys.slice(0, 1000).forEach(function (k) { capped[k] = out[k]; }); return capped; } return out; }; /* ПDH0544D16-VX06 ключи баз канонизируются и сливаются, сирот-алиасов нет */
    var replayFeed = dedupIdentityVX(cleanArchive(input.replayFeed, 'replayFeed'), 5000, true, 'replayFeed'); /* ПDH0544D16-VX02 */
    var canonMapKeys = function (map) { // DH1429-IN05 ключи карт каноничны
      if (!map || typeof map !== 'object' || isArr(map)) return map;
      var out = {};
      oKeys(map).forEach(function (d) { var day = map[d];
        if (!day || typeof day !== 'object' || isArr(day)) { out[d] = day; return; }
        var nd = {}; oKeys(day).forEach(function (k) { aliasPutVX(nd, String(canonNumId(k)), day[k], 'tankSnapshots'); }); out[d] = nd; }); /* ПDH0544D16-VX05 */
      return out; };
    var canonMastery = function (map) {
      if (!map || typeof map !== 'object' || isArr(map)) return {};
      // DH2219-PU02: знак 99/мусорный ключ отбрасывается с предупреждением.
      var out = {}; var droppedM = 0; oKeys(map).forEach(function (k) { var id = canonNumId(k); var v = map[k]; var raw = v && typeof v === 'object' && !isArr(v) ? v.m : v; if (v && typeof v === 'object' && !isArr(v) && alienOwnerNS(v)) { droppedM += 1; return; } if (!(isInt(id) && id > 0) || !(isInt(raw) && raw >= 0 && raw <= 4)) { droppedM += 1; return; } /* П28NS28-NS01 чужой знак канонизацией не присваивается текущему */ if (v && typeof v === 'object' && !isArr(v)) { var mv = { m: raw }; /* П26EE-UG05: at только валидная дата, source только строка */ var mvAtMs = v.at != null ? strictBattleMs(v.at) : NaN; /* П30VH02 дата знака тем же строгим календарём */ if (v.at != null && isFinite(mvAtMs) && mvAtMs >= Date.UTC(2014, 0, 1) && mvAtMs <= Date.now() + 864e5) mv.at = v.at; else if (v.at != null) droppedM += 0, warnings.push('masteryByTank: битая дата знака опущена, чтобы пакет импортировался обратно'); if (typeof v.source === 'string') mv.source = v.source.slice(0, 64); if (oKeys(v).length > oKeys(mv).length) droppedM += 0; aliasPutVX(out, String(id), mv, 'masteryByTank'); } else aliasPutVX(out, String(id), v, 'masteryByTank'); }); /* ПDH0544D16-VX05 знак не понижается порядком ключей */ // П25DB-RE05: лишние поля знака не ломают круг
      if (droppedM) warnings.push('masteryByTank: отброшено невалидных знаков ' + droppedM); return out; };
    // DH1734-LV03: старые снимки {дата:{id:{m,at}}} в экспорте
    // нормализуются в числа — собственный пакет импортируется обратно.
    var canonMasterySnaps = function (map) {
      if (!map || typeof map !== 'object' || isArr(map)) return map;
      var out = {};
      oKeys(map).forEach(function (d) {
        var day = map[d];
        if (!day || typeof day !== 'object' || isArr(day)) { out[d] = day; return; }
        var nd = {};
        oKeys(day).forEach(function (k) {
          var v = day[k];
          var raw = v && typeof v === 'object' && !isArr(v) ? v.m : v;
          var n = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
          aliasPutVX(nd, String(canonNumId(k)), v && typeof v === 'object' && !isArr(v) && alienOwnerNS(v) ? null : isInt(n) && n >= 0 && n <= 4 ? n : v, 'masterySnapshots'); /* ПDH0544D16-VX05 */ // П28NS28-NS01 чужой снимок знака — не голое число текущего
        });
        out[d] = nd;
      });
      return out;
    };
    history = trimRowStrings(history, 128, 'battleHistory'); // DH2219-PU02: tank и прочие строки до капа валидатора
    // П25DC-RI02: один бой не двоится по id/recordId (не только точным
    // дублем строки); хронология до капа — перестановка новейшие не теряет.
    history = history.slice().sort(function (a, b) { var ta = a && a.at != null ? new Date(a.at).getTime() : NaN; var tb = b && b.at != null ? new Date(b.at).getTime() : NaN; return (isFinite(ta) ? ta : 0) - (isFinite(tb) ? tb : 0); });
    history = dedupCap(history, 5e4, function (r) { return r && r.id != null && r.id !== '' ? 'i' + canonIdLB(r.id) : null; }, true, 'battleHistory');
    history = dedupCap(history, 5e4, function (r) { return r?.recordId ? 'r' + canonIdLB(r.recordId) : null; }, true, 'battleHistory');
    history = dedupCap(history, 5e4, arenaKeyLB, true, 'battleHistory'); // П28LB28-LH01 класс: arenaId и в истории
    history = dedupCap(history, 5e4, exactKey, true, 'battleHistory'); // DH1429-IN05
    // П28LB28-LH04: числа обрезки battleHistory называет warnCap ниже.
    // DH1114-FL04: карты снимков капится до 5000 новейших дат — кап
    // валидатора импорта; собственный экспорт импортируется обратно.
    var capSnapMap = function (map, field) {
      if (!map || typeof map !== 'object' || isArr(map)) return {};
      var maxDate = (function () { var n = new Date(); n.setDate(n.getDate() + (n.getHours() < 5 ? 0 : 1)); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })(); // ПDH0054D16-SP02 карты снимков: игровой день +1 локально, не UTC-завтра
      var dates = oKeys(map).sort().filter(function (d) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
        if (!m || d < '2014-01-01' || d > maxDate) return false;
        var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3];
      });
      var total = oKeys(map).length;
      if (dates.length === total && dates.length <= 5000) return map;
      warnings.push(field + ' обрезан до ' + Math.min(dates.length, 5000).toLocaleString('ru-RU') + ' новейших валидных дат (было ' + total.toLocaleString('ru-RU') + ')'); /* DH2349D16-ZKR04 */
      var capped = {};
      dates.slice(-5000).forEach(function (d) { capped[d] = map[d]; });
      return capped;
    };
    // П25DB-RE03/RE04/RE05: экспорт приводится к канону валидатора
    // импорта поименно с предупреждениями, а не молча даёт файл,
    // который собственный импорт отклонит; чужая идентичность
    // называется предупреждением и отклоняется валидатором.
    var truncDeep = function (v, cap, depth) { if (typeof v === 'string') return capStrOG(v, cap); /* П28OG28DH-OG04 */ if (!v || typeof v !== 'object') return v; if (depth > 200) return null; /* П26EE-UG08 */ if (isArr(v)) return v.map(function (x) { return truncDeep(x, cap, depth + 1); }); var o = {}; oKeys(v).forEach(function (k) { if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') o[k] = truncDeep(v[k], cap, depth + 1); }); return o; };
    var alienId = alienOwnerNS; // П28NS28-NS02 все разделы/строки экспорта сверяют пару ID+регион, не только ID
    // П28MR28-MR04 (остаток RE04/JW06): чужие разделы/строки чистятся
    // до владельца поименно, собственный пакет импортируется обратно.
    if (alienId(input.career)) warnings.push('career: карьера чужого аккаунта отброшена');
    var careerClean = null;
    if (input.career && typeof input.career === 'object' && !isArr(input.career) && !alienId(input.career) && oKeys(input.career).length) {
      var cc = truncDeep(input.career, 4096, 0); oKeys(cc).forEach(function (k) { if (/^(rating|league|place|ratingValue|leagueName|placeInLeague|place_in_league|leaguePlace|league_place|rankPlace|rank_place|rank|position|positionLabel|positionInLeague|position_in_league|leagueRank|leaguePosition|rankInLeague|ratingPosition|ratingRank|placeLabel|rankLabel)$/i.test(k)) delete cc[k]; }); // П28JN-ZX09: выдуманный рейтинг/лига/место в экспорт не едут
      ['ratingView', 'clanStats'].forEach(function (vk) { var vv = cc[vk]; if (vv && typeof vv === 'object') oKeys(vv).forEach(function (k) { if (/^(place|placeLabel|placeInLeague|place_in_league|leaguePlace|league_place|leaguePosition|leagueRank|rank|rankLabel|rankPlace|rank_place|rankInLeague|position|positionLabel|positionInLeague|position_in_league|ratingPosition|ratingRank|clanPlace|clanRank|clanPosition|placeInClan|rankInClan|positionInClan|leagueName|league_name)$/i.test(k)) delete vv[k]; }); }); /* DH1906D16-ZHE02 вложенное место не экспортируется */
      var cb = cc.battles != null ? cc.battles : cc.regularBattles != null ? cc.regularBattles : cc.totalBattles; /* ПDH0544D16-VX03 карьера судится тем же careerBattles, что валидатор */
      var careerBad = ['battles', 'wins', 'losses', 'regularBattles', 'totalBattles', 'ratedBattles', 'ratedWins', 'tournamentBattles', 'frags', 'xp', 'damageDealt'].some(function (k) { return !intOk(cc[k], 0, 1e11); }) ||
        !pctOk(cc.winrate) || !pctOk(cc.ratedWinrate) || !pctOk(cc.hitRate) || !pctOk(cc.survival) || !pctOk(cc.accuracy) ||
        (cb != null && cc.wins != null && cc.wins > cb) || (cb != null && cc.losses != null && cc.losses > cb) ||
        (cb != null && cc.wins != null && cc.losses != null && cc.wins + cc.losses > cb) ||
        (cc.ratedWins != null && cc.ratedBattles != null && cc.ratedWins > cc.ratedBattles) ||
        (cc.battles != null && cc.battles > 1e6) || (cc.totalBattles != null && cc.totalBattles > 1e6) ||
        (cc.avgDamage != null && !(typeof cc.avgDamage === 'number' && isFinite(cc.avgDamage) && cc.avgDamage >= 0 && cc.avgDamage <= (cb > 0 ? Math.max(2e4, 5e4 / cb) : cb === 0 ? 0 : 5e4))) || /* П28OC28DH-OC03 */
        (cc.winrate != null && cc.wins != null && cb > 0 && Math.abs(cc.winrate - (100 * cc.wins) / cb) > 0.1) ||
        (cb === 0 && typeof cc.winrate === 'number' && cc.winrate > 0) ||
        // П26DT-SX07: остальные капы/согласованность валидатора карьеры.
        (cc.wn8 != null && !(typeof cc.wn8 === 'number' && isFinite(cc.wn8) && cc.wn8 >= 0 && cc.wn8 <= 1e4)) ||
        (cc.avgXp != null && !(typeof cc.avgXp === 'number' && isFinite(cc.avgXp) && cc.avgXp >= 0 && cc.avgXp <= 1e4)) ||
        (cc.ratedAvgDamage != null && !(typeof cc.ratedAvgDamage === 'number' && isFinite(cc.ratedAvgDamage) && cc.ratedAvgDamage >= 0 && cc.ratedAvgDamage <= (cc.ratedBattles > 0 ? Math.max(2e4, 5e4 / cc.ratedBattles) : cc.ratedBattles === 0 ? 0 : 5e4))) ||
        (cc.regularBattles != null && cc.totalBattles != null && cc.regularBattles > cc.totalBattles) ||
        (cc.ratedBattles != null && cc.totalBattles != null && cc.ratedBattles > cc.totalBattles) ||
        (cc.tournamentBattles != null && cc.totalBattles != null && cc.tournamentBattles > cc.totalBattles) ||
        (cc.regularBattles != null && cc.regularBattles > 1e6) || (cc.ratedBattles != null && cc.ratedBattles > 1e6) || (cc.tournamentBattles != null && cc.tournamentBattles > 1e6) ||
        (cc.ratedBattles === 0 && typeof cc.ratedWinrate === 'number' && cc.ratedWinrate > 0) ||
        (cc.ratedWinrate != null && cc.ratedWins != null && cc.ratedBattles > 0 && Math.abs(cc.ratedWinrate - (100 * cc.ratedWins) / cc.ratedBattles) > 0.1) ||
        (cb != null && cc.frags != null && cc.frags > 14 * cb) /* DH1746D16-ZFZ01 */ ||
        (cb != null && cc.xp != null && cc.xp > 1e4 * cb) /* DH1746D16-ZFZ04 */ ||
        (cb != null && cc.damageDealt != null && cc.damageDealt > (cb > 0 ? Math.max(2e4 * cb, 5e4) : cb === 0 ? 0 : 2e4));
      if (careerBad) warnings.push('career: несогласованная карьера опущена, чтобы пакет импортировался обратно');
      else careerClean = cc;
    }
    var goalsBefore = goals.length;
    goals = goals.filter(function (g) { if (alienId(g)) return false; var metric = typeof g.metric === 'string' ? ({ avgdamage: 'avgDamage', winrate: 'winrate', survival: 'survival', accuracy: 'accuracy', battles: 'battles' })[g.metric.trim().toLowerCase()] : null; if (g.metric != null && !metric) return false; var cap = metric === 'battles' ? 1e6 : metric === 'avgDamage' ? 2e4 : metric ? 100 : 1e6; return typeof g.id === 'string' && /^[A-Za-z0-9._-]+$/.test(g.id) && g.id.length <= 64 && typeof g.target === 'number' && isFinite(g.target) && g.target > 0 && g.target <= cap && (metric !== 'battles' || isInt(g.target)); });
    if (goals.length < goalsBefore) warnings.push('goals: отброшено невалидных/чужих целей ' + (goalsBefore - goals.length));
    goals = trimRowStrings(goals, 512, 'goals');
    var watchBefore = watchlist.length; var seenWatchName = {};
    watchlist = watchlist.filter(function (w) { if (typeof w.region === 'string' && w.region === 'com') w.region = 'na'; if (w.region != null && ['eu', 'na', 'asia'].indexOf(w.region) === -1) return false; if (typeof w.nickname === 'string' && w.nickname.length > 64) w.nickname = Array.from(w.nickname.slice(0, 128)).slice(0, 64).join(''); /* П28NO28-NO04 */ var wid = w.account_id != null ? w.account_id : w.accountId; if (wid != null && !(isInt(wid) && wid > 0)) return false; if (wid == null && w.nickname == null) return false; if (!pctOk(w.winrate) || !intOk(w.battles, 0, 1e6) || !intOk(w.wins, 0, 1e6) || (w.wins != null && w.battles != null && w.wins > w.battles)) return false; var nk = (w.region || '') + ':' + String(w.nickname || '').trim().toLowerCase(); if (w.nickname && seenWatchName[nk]) return false; if (w.nickname) seenWatchName[nk] = 1; return true; });
    watchlist = trimRowStrings(watchlist, 512, 'watchlist'); // П26DT-SX07 длинное лишнее поле не ломает обратный импорт (кап строки 2048)
    watchlist = watchlist.filter(function (w) { try { return JSON.stringify(w).length <= 2048; } catch (_e) { return false; } });
    if (watchlist.length < watchBefore) warnings.push('watchlist: отброшено невалидных строк ' + (watchBefore - watchlist.length));
    var histBefore = history.length;
    history = history.filter(function (h) { if (!h || typeof h !== 'object' || isArr(h) || !['tankId','tank_id','tank','damage','win','result','at','date','recordId','arenaId','xp','frags','credits','map','mode','battles','wins','spotted','shots','hits','survived','capture','droppedCapture','battleTime'].some(function (k) { return h[k] != null; })) return false; /* DH2229D16-ZJT02 пустая строка истории названа предупреждением ниже */ if (alienId(h)) return false; var ms = h.at != null ? strictBattleMs(h.at) : null; /* П30VH02 некалендарная дата истории не сдвигается экспортом */ if (h.at != null && (!isFinite(ms) || ms < Date.UTC(2014, 0, 1) || ms > Date.now() + 864e5)) return false; if (h.win != null && typeof h.win !== 'boolean') return false; if (h.tankId != null && !(isInt(h.tankId) && h.tankId > 0)) return false; if (!intOk(h.xp, 0, 2e4) || !intOk(h.battles, 0, 1e5) || !intOk(h.wins, 0, 1e5) || (h.wins != null && h.battles != null && h.wins > h.battles)) return false; if (h.damage != null && !(typeof h.damage === 'number' && isFinite(h.damage) && h.damage >= 0 && h.damage <= (h.battles > 0 ? Math.max(2e4 * h.battles, 5e4) : h.battles === 0 ? 0 : 2e4))) return false; if (!intOk(h.frags, 0, h.battles == null ? 14 : h.battles > 0 ? Math.max(7 * h.battles, 14) : 0)) return false; /* DH0109D17-ZLO03 */ return true; });
    if (history.length < histBefore) warnings.push('battleHistory: отброшено невалидных/будущих/чужих боёв ' + (histBefore - history.length));
    var topBefore = topTanks.length; var aliasFixed = false;
    topTanks = topTanks.filter(function (t) { if (alienId(t)) return false; var tid0 = t.tankId != null ? t.tankId : t.id != null ? t.id : t.tank_id; if (!(isInt(Number(tid0)) && Number(tid0) > 0)) return false; /* П26DT-SX07 анонимный топ */ if (t.tankId != null && t.id != null && Number(t.tankId) !== Number(t.id)) { delete t.id; aliasFixed = true; } if (t.tank_id != null && ((t.tankId != null && Number(t.tank_id) !== Number(t.tankId)) || (t.id != null && Number(t.tank_id) !== Number(t.id)))) { delete t.tank_id; aliasFixed = true; } if (!intOk(t.battles, 0, 1e6) || !intOk(t.wins, 0, 1e6) || (t.wins != null && t.battles != null && t.wins > t.battles) || !pctOk(t.winrate) || (t.battles === 0 && typeof t.winrate === 'number' && t.winrate > 0) || (t.winrate != null && t.wins != null && t.battles > 0 && Math.abs(t.winrate - (100 * t.wins) / t.battles) > 0.1)) return false; if (t.avgDamage != null && !(typeof t.avgDamage === 'number' && isFinite(t.avgDamage) && t.avgDamage >= 0 && t.avgDamage <= (t.battles > 0 ? Math.max(2e4, 5e4 / t.battles) : t.battles === 0 ? 0 : 5e4))) return false; if (!intOk(t.mastery, 0, 4) || !intOk(t.tier, 1, 11)) return false; return true; });
    if (aliasFixed) warnings.push('topTanks: конфликт алиасов tankId/id разрешён в пользу tankId');
    if (topTanks.length < topBefore) warnings.push('topTanks: отброшено невалидных/чужих строк ' + (topBefore - topTanks.length));
    topTanks = trimRowStrings(topTanks, 256, 'topTanks');
    var dailyGoalsClean = null;
    var dailyGoalsSrc = input.dailyGoals && typeof input.dailyGoals === 'object' && !isArr(input.dailyGoals) ? input.dailyGoals : input.settingsBackup?.dailyGoals && typeof input.settingsBackup.dailyGoals === 'object' && !isArr(input.settingsBackup.dailyGoals) ? input.settingsBackup.dailyGoals : null;
    if (dailyGoalsSrc && alienId(dailyGoalsSrc)) warnings.push('dailyGoals: цели дня чужого аккаунта отброшены'); else if (dailyGoalsSrc && oKeys(dailyGoalsSrc).length) { dailyGoalsClean = {}; var dgBZIS = typeof dailyGoalsSrc.targetBattles === 'string' && /^\d+$/.test(dailyGoalsSrc.targetBattles.trim()) ? Number(dailyGoalsSrc.targetBattles.trim()) : dailyGoalsSrc.targetBattles; var dgWZIS = typeof dailyGoalsSrc.targetWinrate === 'string' && /^\d+(?:\.\d+)?$/.test(dailyGoalsSrc.targetWinrate.trim()) ? Number(dailyGoalsSrc.targetWinrate.trim()) : dailyGoalsSrc.targetWinrate; if (isInt(dgBZIS) && dgBZIS >= 0) dailyGoalsClean.targetBattles = Math.min(100000, dgBZIS); else if (dailyGoalsSrc.targetBattles != null) warnings.push('dailyGoals.targetBattles: невалидное значение опущено'); if (typeof dgWZIS === 'number' && isFinite(dgWZIS) && dgWZIS >= 0) dailyGoalsClean.targetWinrate = Math.min(100, dgWZIS); else if (dailyGoalsSrc.targetWinrate != null) warnings.push('dailyGoals.targetWinrate: невалидное значение опущено'); /* DH2114D16-ZIS08 */ if (oKeys(dailyGoalsSrc).length > oKeys(dailyGoalsClean).length) warnings.push('dailyGoals: лишние/невалидные поля опущены, чтобы пакет импортировался обратно'); if (!oKeys(dailyGoalsClean).length) dailyGoalsClean = null; else { if (dailyGoalsClean.targetBattles === undefined) dailyGoalsClean.targetBattles = 0; if (dailyGoalsClean.targetWinrate === undefined) dailyGoalsClean.targetWinrate = 0; } } // П26DT-SX07 + П29RO29-RO06 значения целей дня до канона валидатора
    var playlistClean = null;
    if (input.playlist && alienId(input.playlist)) warnings.push('playlist: плейлист чужого аккаунта отброшен'); else if (input.playlist && typeof input.playlist === 'object' && !isArr(input.playlist)) { playlistClean = {}; if (typeof input.playlist.available === 'boolean') playlistClean.available = input.playlist.available; else if (input.playlist.available != null) warnings.push('playlist.available: небулево значение опущено'); if (typeof input.playlist.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.playlist.date) && input.playlist.date >= '2014-01-01' && input.playlist.date <= (() => { var n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })() /* DH0859D16-ZP03: граница — локальный календарный день, как SP01; UTC-завтра пропускало +2 игровых дня */ && isFinite(Date.parse(input.playlist.date)) && new Date(input.playlist.date + 'T00:00:00Z').toISOString().slice(0, 10) === input.playlist.date) playlistClean.date = input.playlist.date; /* П30VH04 окно снимков и на экспорте */ else if (input.playlist.date != null) warnings.push('playlist.date: невалидная дата опущена'); /* П26DT-SX07 */ if (typeof input.playlist.note === 'string') playlistClean.note = capStrOG(input.playlist.note, 512); else if (input.playlist.note != null) warnings.push('playlist.note: нестроковая заметка опущена'); playlistClean.picks = dedupCap(canonRows(isArr(input.playlist.picks) ? input.playlist.picks.filter(function (r) { return !alienId(r); }) : input.playlist.picks, function (r) { /* П28NS28-NS01 чужой пик метку владельца молча не теряет */ if (r.tankId == null && r.tank_id != null) r.tankId = r.tank_id; if (r.tankId == null && r.id != null) r.tankId = r.id; if (r.tankId != null) r.tankId = canonNumId(r.tankId); var pk = {}; /* ПDH0544D16-VX01 sweep: пик плейлиста по алиасам tank_id/id не теряется */ if (r.tankId !== undefined) pk.tankId = r.tankId; if (typeof r.name === 'string') pk.name = capStrOG(r.name, 128); if (typeof r.reason === 'string') pk.reason = capStrOG(r.reason, 512); if (typeof r.played === 'boolean') pk.played = r.played; return pk; }), 10, function (r) { return r.tankId == null ? null : 't' + r.tankId; }, false, 'playlist.picks').filter(function (r) { return isInt(r.tankId) && r.tankId > 0; }); }
    // П26DT-SX05: содержание карт снимков чистится до канона валидатора
    // (wins<=battles, avgDamage, w<=b, знак 0-4, чужая идентичность) с
    // предупреждением, а не впервые ломается при обратном импорте.
    var snapRowOk = function (snap) { if (!snap || typeof snap !== 'object' || isArr(snap)) return false; if (alienId(snap)) return false; if (!intOk(snap.battles, 0, 1e6) || !intOk(snap.wins, 0, 1e6)) return false; if (snap.wins != null && snap.battles != null && snap.wins > snap.battles) return false; if (!pctOk(snap.winrate)) return false; if (snap.winrate != null && snap.wins != null && snap.battles > 0 && Math.abs(snap.winrate - (100 * snap.wins) / snap.battles) > 0.1) return false; if (snap.battles === 0 && typeof snap.winrate === 'number' && snap.winrate > 0) return false; if (snap.avgDamage != null && !(typeof snap.avgDamage === 'number' && isFinite(snap.avgDamage) && snap.avgDamage >= 0 && snap.avgDamage <= (snap.battles > 0 ? Math.max(2e4, 5e4 / snap.battles) : snap.battles === 0 ? 0 : 5e4))) return false; if (snap.damage != null && !(isInt(snap.damage) && snap.damage >= 0 && (snap.battles == null || snap.damage <= (snap.battles > 0 ? Math.max(2e4 * snap.battles, 5e4) : snap.battles === 0 ? 0 : 2e4)))) return false; var sInts = ['xp', 'frags', 'survived', 'shots', 'hits']; for (var sii = 0; sii < sInts.length; sii++) if (!intOk(snap[sInts[sii]], 0, 1e11)) return false; if (snap.survived != null && snap.battles != null && snap.survived > snap.battles) return false; if (snap.hits != null && snap.shots != null && snap.hits > snap.shots) return false; if (snap.battles != null && snap.frags != null && snap.frags > 14 * snap.battles /* DH1746D16-ZFZ01 */) return false; if (snap.xp != null && snap.xp > 1e4 * (snap.battles || 0) /* DH1746D16-ZFZ04 */) return false; if (snap.shots != null && snap.shots > 1000 * (snap.battles || 0)) return false; if (snap.hits != null && snap.battles != null && snap.hits > 1000 * (snap.battles || 0)) return false; if (snap.secondaryRaw != null) { if (!snap.secondaryRaw || typeof snap.secondaryRaw !== 'object' || isArr(snap.secondaryRaw)) return false; var srCaps = { survived: snap.battles || 0, frags: 14 * (snap.battles || 0), xp: 1e4 * (snap.battles || 0) /* DH1746D16-ZFZ01/ZFZ04 */, shots: 1000 * (snap.battles || 0), hits: 1000 * (snap.battles || 0) }; for (var srk in srCaps) if (snap.secondaryRaw[srk] != null && !intOk(snap.secondaryRaw[srk], 0, srCaps[srk])) return false; if (oKeys(snap.secondaryRaw).some(function (k) { return !(k in srCaps); })) return false; } return true; }; /* П28LB28-LH06 */
    var cleanSnapshots = function (map) { var capped = capSnapMap(map, 'snapshots'); var out = {}; var dropped = 0; oKeys(capped).forEach(function (d) { if (snapRowOk(capped[d])) out[d] = capped[d]; else dropped += 1; }); if (dropped) warnings.push('snapshots: отброшено невалидных/чужих дней ' + dropped); return out; };
    var cleanTankSnapshots = function (map) { var capped = capSnapMap(canonMapKeys(map), 'tankSnapshots'); var out = {}; var dropped = 0; oKeys(capped).forEach(function (d) { var day = capped[d]; if (!day || typeof day !== 'object' || isArr(day)) { dropped += 1; return; } var nd = {}; oKeys(day).forEach(function (id) { var row = day[id]; if (/^(0|[1-9]\d*)$/.test(id) && Number(id) > 0 && row && typeof row === 'object' && !isArr(row) && !alienId(row) && intOk(row.b, 0, 1e6) /* П28NS28-NS02 */ && intOk(row.w, 0, 1e6) && !(row.w != null && row.b != null && row.w > row.b) && (row.d == null || (isInt(row.d) && row.d >= 0 && (row.b == null || row.d <= 2e4 * row.b) && row.d <= 2e4 * 1e6))) nd[id] = row; else dropped += 1; }); out[d] = nd; }); if (dropped) warnings.push('tankSnapshots: отброшено невалидных строк ' + dropped); return out; };
    var cleanMasterySnapshots = function (map) { var capped = capSnapMap(canonMasterySnaps(map), 'masterySnapshots'); var out = {}; var dropped = 0; oKeys(capped).forEach(function (d) { var day = capped[d]; if (!day || typeof day !== 'object' || isArr(day)) { dropped += 1; return; } var nd = {}; oKeys(day).forEach(function (id) { var v = day[id]; var mvZJN = typeof v === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : v; if (/^(0|[1-9]\d*)$/.test(id) && Number(id) > 0 && isInt(mvZJN) && mvZJN >= 0 && mvZJN <= 4) nd[id] = mvZJN; /* DH2209D16-ZJN02 */ else dropped += 1; }); out[d] = nd; }); if (dropped) warnings.push('masterySnapshots: отброшено невалидных знаков ' + dropped); return out; };
    // П28MR28-MR04: чужие tracking/sessionTanksBase/settingsBackup не едут.
    var trackingCleanMR = input.tracking && typeof input.tracking === 'object' && !isArr(input.tracking) && !alienId(input.tracking) ? Object.assign({}, input.tracking, { baseTanks: input.tracking.baseTanks && typeof input.tracking.baseTanks === 'object' && !isArr(input.tracking.baseTanks) ? canonBaseTanksVX(input.tracking.baseTanks, 'tracking.baseTanks') /* П28NS28-NS02 + ПDH0544D16-VX06 */ : input.tracking.baseTanks, tanks: input.tracking.tanks && typeof input.tracking.tanks === 'object' && !isArr(input.tracking.tanks) ? canonBaseTanksVX(input.tracking.tanks, 'tracking.tanks') : input.tracking.tanks, meta: input.tracking.meta && typeof input.tracking.meta === 'object' && !isArr(input.tracking.meta) ? canonBaseTanksVX(input.tracking.meta, 'tracking.meta') : input.tracking.meta }) : null;
    if (trackingCleanMR && trackingCleanMR.rows != null) { var rowsBeforeImp = isArr(trackingCleanMR.rows) ? trackingCleanMR.rows.length : 1; var seenRowExp = /* @__PURE__ */ new Set(); trackingCleanMR.rows = (isArr(trackingCleanMR.rows) ? trackingCleanMR.rows : []).filter(function (r) { if (!r || typeof r !== 'object' || isArr(r) || alienId(r)) return false; var tidExp = typeof r.tankId === 'string' && /^\d{1,16}$/.test(r.tankId.trim()) ? Number(r.tankId.trim()) : r.tankId; if (!(isInt(tidExp) && tidExp > 0) || seenRowExp.has(tidExp)) return false; if (!isInt(r.battles) || r.battles < 0 || r.battles > 1e6 || !isInt(r.wins) || r.wins < 0 || r.wins > r.battles) return false; if (r.damage != null && (!isInt(r.damage) || r.damage < 0 || r.damage > 5e4 * r.battles)) return false; seenRowExp.add(tidExp); return true; }).slice(0, 5000); if (trackingCleanMR.rows.length < rowsBeforeImp) warnings.push('tracking.rows: отброшено битых/чужих/дублирующихся строк ' + (rowsBeforeImp - trackingCleanMR.rows.length)); if (trackingCleanMR.rows.length) warnings.push('tracking.rows: строки трекинга не восстанавливаются при импорте (восстанавливается база), строк в файле ' + trackingCleanMR.rows.length); }
    if (input.tracking && alienId(input.tracking)) warnings.push('tracking: трекинг чужого аккаунта отброшен');
    var sessionBaseCleanMR = input.sessionTanksBase && typeof input.sessionTanksBase === 'object' && !isArr(input.sessionTanksBase) && !alienId(input.sessionTanksBase) ? Object.assign({}, input.sessionTanksBase, { tanks: input.sessionTanksBase.tanks && typeof input.sessionTanksBase.tanks === 'object' && !isArr(input.sessionTanksBase.tanks) ? canonBaseTanksVX(input.sessionTanksBase.tanks, 'sessionTanksBase.tanks') /* П28NS28-NS02 + ПDH0544D16-VX06 */ : input.sessionTanksBase.tanks }) : null;
    if (input.sessionTanksBase && alienId(input.sessionTanksBase)) warnings.push('sessionTanksBase: база танков сессии чужого аккаунта отброшена');
    if (sessionBaseCleanMR && !atOk(sessionBaseCleanMR.startedAt)) { sessionBaseCleanMR = null; warnings.push('sessionTanksBase: некалендарный startedAt базы отброшен, чтобы пакет импортировался обратно'); } // П30XK05 реэкспорт не несёт 30 февраля
    if (trackingCleanMR && !atOk(trackingCleanMR.startedAt)) { trackingCleanMR = null; warnings.push('tracking: некалендарный startedAt трекинга отброшен, чтобы пакет импортировался обратно'); } // П30XK05 sweep производителя
    if (trackingCleanMR && !['startedAt','baseTanks','tanks','rows','total','baseline','base','hasBattles','updatedAt','fieldsV','fieldsV2','columns','accountId','region','nickname'].some(function (k) { return trackingCleanMR[k] != null; })) { trackingCleanMR = null; warnings.push('tracking: раздел без единого известного поля отброшен'); } /* DH2229D16-ZJT08 */ if (sessionBaseCleanMR && !['startedAt','tanks','battles','wins','damage','accountId','region'].some(function (k) { return sessionBaseCleanMR[k] != null; })) { sessionBaseCleanMR = null; warnings.push('sessionTanksBase: раздел без единого известного поля отброшен'); } /* DH2229D16-ZJT08 */
    var sbInputMR = input.settingsBackup;
    var sbRegMR = sbInputMR?.account && typeof sbInputMR.account.region === 'string' ? sbInputMR.account.region.trim().toLowerCase().replace(/^com$/, 'na') : '';
    var ownerRegMR = input.account && typeof input.account.region === 'string' ? input.account.region.trim().toLowerCase().replace(/^com$/, 'na') : '';
    var sbAlienMR = !!(sbInputMR && typeof sbInputMR === 'object' && !isArr(sbInputMR) && sbInputMR.account && typeof sbInputMR.account === 'object' && ((sbInputMR.account.account_id != null && canonAccountId230(sbInputMR.account.account_id) !== ownerIdNum) || (sbRegMR && ownerRegMR && sbRegMR !== ownerRegMR)));
    if (sbAlienMR) warnings.push('settingsBackup: файл настроек чужого аккаунта отброшен');
    // П28MR28-MR04: чистка settingsBackup — только на экспорте;
    // cleanSettingsBackup общий с валидатором (MG01 отклоняет файл).
    var settingsBackupCleanMR = sbAlienMR ? null : cleanSettingsBackup(input.settingsBackup);
    if (settingsBackupCleanMR && isArr(input.settingsBackup?.sessionBattles)) { var futureSbZBU = input.settingsBackup.sessionBattles.filter(function (b) { var msZBU = b && b.at != null ? strictBattleMs(b.at) : NaN; return isFinite(msZBU) && msZBU > Date.now() + 864e5; }).length; if (futureSbZBU) warnings.push('settingsBackup.sessionBattles: боёв с будущей датой ' + futureSbZBU + ' — дата таких боёв не восстановится при импорте'); } /* DH1129D16-ZBU06 */
    if (settingsBackupCleanMR && isArr(settingsBackupCleanMR.sessionBattles) && settingsBackupCleanMR.sessionBattles.length > 100) { warnings.push('settingsBackup.sessionBattles обрезан до 100 из ' + settingsBackupCleanMR.sessionBattles.length.toLocaleString('ru-RU')); /* DH2349D16-ZKR04 */ settingsBackupCleanMR.sessionBattles = settingsBackupCleanMR.sessionBattles.slice(-100); } /* DH1129D16-ZBU09 канон store 100, как exe */
    if (settingsBackupCleanMR) { ['sessionBattles', 'goals'].forEach(function (k) { if (isArr(settingsBackupCleanMR[k])) { var beforeMR = settingsBackupCleanMR[k].length; settingsBackupCleanMR[k] = settingsBackupCleanMR[k].filter(function (r) { return !alienId(r); }); if (settingsBackupCleanMR[k].length < beforeMR) warnings.push('settingsBackup.' + k + ': отброшено строк чужого аккаунта ' + (beforeMR - settingsBackupCleanMR[k].length)); } });
      ['session', 'dailyGoals'].forEach(function (k) { if (alienId(settingsBackupCleanMR[k])) { settingsBackupCleanMR[k] = null; warnings.push('settingsBackup.' + k + ': раздел чужого аккаунта отброшен'); } }); }
    // П29QF29: верхний раздел пакета — те же поля, что settingsBackup
    // (вход производителя или уже очищенный файл настроек); аккаунтные
    // разделы без владельца/чужие не едут, предпочтения едут всегда.
    var qfSrc = function (k) { return input[k] !== undefined ? input[k] : settingsBackupCleanMR ? settingsBackupCleanMR[k] : undefined; };
    var qfAccOk = ownerIdNum != null;
    var qfDailyBase = qfAccOk && !alienId(qfSrc('dailyBase')) ? cleanDailyBaseQF(qfSrc('dailyBase')) : null;
    if (qfSrc('dailyBase') && !qfDailyBase) warnings.push('dailyBase: база дня чужого аккаунта или битая отброшена');
    var qfFields = {
      vehiclesColumns: cleanVehiclesColumnsQF(qfSrc('vehiclesColumns')),
      dailyBase: qfDailyBase,
      muted: typeof qfSrc('muted') === 'boolean' ? qfSrc('muted') : null,
      recentN: [50, 100, 500, 1000].indexOf(qfSrc('recentN')) !== -1 ? qfSrc('recentN') : null,
      celebrated: qfAccOk ? cleanCelebratedQF(qfSrc('celebrated')) : null,
      maxBattleDamage: qfAccOk ? cleanRecordQF(qfSrc('maxBattleDamage'), 50000) : null,
      maxBattleFrags: qfAccOk ? cleanRecordQF(qfSrc('maxBattleFrags'), 15) : null,
      maxBattleXp: qfAccOk ? cleanRecordQF(qfSrc('maxBattleXp'), 30000) : null,
    };
    if (settingsBackupCleanMR) { Object.keys(qfFields).forEach(function (k) { if (qfFields[k] != null) settingsBackupCleanMR[k] = qfFields[k]; else if (k === 'dailyBase' || k === 'celebrated' || k.indexOf('maxBattle') === 0) delete settingsBackupCleanMR[k]; }); }
    var qfWarnZIB = function (k, bad, msg) { if (bad) warnings.push(k + ': ' + msg); }; /* ПDH2009D16-ZIB03/04 экспорт называет каждую потерю QF/разделов */
    var celSrcZIB = qfSrc('celebrated'); qfWarnZIB('celebrated', celSrcZIB != null && (!qfAccOk || !qfFields.celebrated || (typeof celSrcZIB === 'object' && !isArr(celSrcZIB) && oKeys(celSrcZIB).length > oKeys(qfFields.celebrated || {}).length)), 'отброшено битых/будущих/чужих записей ' + (celSrcZIB && typeof celSrcZIB === 'object' && !isArr(celSrcZIB) ? Math.max(1, oKeys(celSrcZIB).length - oKeys(qfFields.celebrated || {}).length) : 1));
    var vcSrcZIB = qfSrc('vehiclesColumns'); qfWarnZIB('vehiclesColumns', vcSrcZIB != null && (!isArr(vcSrcZIB) || vcSrcZIB.length > (qfFields.vehiclesColumns || []).length), 'отброшено неизвестных/лишних колонок ' + (isArr(vcSrcZIB) ? Math.max(1, vcSrcZIB.length - (qfFields.vehiclesColumns || []).length) : 1));
    qfWarnZIB('muted', qfSrc('muted') != null && typeof qfSrc('muted') !== 'boolean', 'небулево значение не экспортировано');
    qfWarnZIB('recentN', qfSrc('recentN') != null && [50, 100, 500, 1000].indexOf(qfSrc('recentN')) === -1, 'неизвестное значение не экспортировано');
    [['maxBattleDamage', 50000], ['maxBattleFrags', 15], ['maxBattleXp', 30000]].forEach(function (pair) { qfWarnZIB(pair[0], qfSrc(pair[0]) != null && qfFields[pair[0]] == null, 'битый/чужой рекорд не экспортирован'); });
    qfWarnZIB('playlist', input.playlist != null && !playlistClean && !alienId(input.playlist), 'битый раздел плейлиста не экспортирован');
    qfWarnZIB('achievements', input.achievements != null && (typeof input.achievements !== 'object' || isArr(input.achievements) || (input.achievements.list !== undefined && !isArr(input.achievements.list)) || oKeys(input.achievements).some(function (k) { return ['list', 'accountId', 'region', 'total', 'kinds', 'fetchedAt', 'error'].indexOf(k) === -1; })), 'битые/лишние поля достижений не экспортированы');
    qfWarnZIB('dailyProgress', input.dailyProgress != null && (typeof input.dailyProgress !== 'object' || isArr(input.dailyProgress) || !('battles' in input.dailyProgress)), 'битый прогресс дня не экспортирован (пересчитывается из карьеры)');
    var bundle = stripBundleSecretsInner(
      {
        format: 'blitz-stats-export',
        formatVersion: 1,
        exportedAt: /* @__PURE__ */ new Date().toISOString(),
        appVersion: typeof input.appVersion === 'string' ? capStrOG(input.appVersion, 32) : null,
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы в нике вырезаются намеренно (санитайзер пакета)
        account: (function () { /* П26EE-UG06: идентичность канонизируется до валидатора, невалидное названо */ if (!input.account) return null; var aid = canonNumId(input.account.account_id); var nick = typeof input.account.nickname === 'string' ? Array.from(input.account.nickname.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 128)).slice(0, 64).join('') : input.account.nickname; /* П28NO28-NO04 кап по кодовым точкам */ var reg = typeof input.account.region === 'string' ? input.account.region.trim().toLowerCase().replace(/^com$/, 'na') : input.account.region; if (reg != null && ['eu', 'na', 'asia', 'ru'].indexOf(reg) === -1) { warnings.push('account.region: неизвестный регион ' + String(reg).slice(0, 16) + ' опущен, чтобы пакет импортировался обратно'); reg = null; } if (typeof nick === 'string' && /^(?:[\s\ufeff\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069]|[\ufe00-\ufe0f]|\u{E0001}|[\u{E0020}-\u{E007F}]|[\u{E0100}-\u{E01EF}])*[=+\-@|%]/u.test(nick)) warnings.push('account.nickname: ник начинается как формула — импорт такого пакета будет отклонён, проверьте ник'); /* П28OP28-OP01 канон идентичности предупреждает о формульном нике, как валидатор MAXR2-T7 */ if (!(isInt(aid) && aid > 0)) { warnings.push('account: нет валидного account_id — аккаунт в пакет не включён, проверьте аккаунт'); return null; } if (typeof nick !== 'string' || !nick.trim()) { warnings.push('account.nickname: ник отсутствует — пакет импортируется без ника, аккаунт назван id и регионом'); nick = null; } else nick = nick.normalize('NFC'); return { account_id: aid, nickname: nick, region: reg }; /* ПDH1546D16-ZEY01 собственный экспорт импортируется обратно */ })(),
        career: careerClean, // П24AX-LT11 + П25DB-RE04/RE05
        topTanks: topTanks,
        battleHistory: history,
        snapshots: cleanSnapshots(input.snapshots),
        tankSnapshots: cleanTankSnapshots(input.tankSnapshots),
        masterySnapshots: cleanMasterySnapshots(input.masterySnapshots),
        goals: goals,
        dailyGoals: dailyGoalsClean, // П24AX-LT11 + П25DB-RE05
        watchlist: watchlist,
        playlist: playlistClean, // DH1429-IN05 + П25DB-RE05: белый список полей и капы валидатора
        replayFeed: cleanArchive(replayFeed, 'replayFeed'), // DH2219-PU02
        // DH2304-AO6: архивы профиля едут в пакете, а не теряются молча.
        sessionArchive: dedupIdentityVX(cleanArchive(input.sessionArchive, 'sessionArchive'), 500, true, 'sessionArchive') /* ПDH0544D16-VX02 */, // DH1429-IN05 + DH2219-PU02
        masteryByTank: canonMastery(input.masteryByTank), // DH1429-IN05
        achievements: (function () { // DH2219-PU02: чужие достижения и невалидные строки не едут в пакет
          var ach = input.achievements; if (!ach || typeof ach !== 'object' || isArr(ach)) return null; if (alienId(ach)) { warnings.push('achievements: достижения чужого аккаунта отброшены'); return null; }
          var list = isArr(ach.list) ? ach.list : []; var keptList = list.filter(function (it) { return it && typeof it === 'object' && !isArr(it) && !alienId(it) && intOk(it.count, 0, 1e6) /* П28NS28-NS02 чужая строка наград */ && intOk(it.maxSeries, 0, 1e6) && intOk(it.order, 0, 1e4) && (it.id == null || (typeof it.id === 'string' && it.id.length <= 128)) && (it.name == null || (typeof it.name === 'string' && it.name.length <= 256)) && (it.section == null || (typeof it.section === 'string' && it.section.length <= 64)); });
          if (keptList.length < list.length) warnings.push('achievements.list: отброшено невалидных строк ' + (list.length - keptList.length));
          var outAch = {}; ['accountId', 'region', 'total', 'kinds', 'fetchedAt'].forEach(function (k) { if (ach[k] !== undefined) outAch[k] = ach[k]; }); if (outAch.fetchedAt !== undefined) { var faMsVH = typeof outAch.fetchedAt === 'number' && isFinite(outAch.fetchedAt) ? (outAch.fetchedAt > 0 && outAch.fetchedAt < 1e11 ? outAch.fetchedAt * 1000 : outAch.fetchedAt) : NaN; if (isFinite(faMsVH) && faMsVH >= Date.UTC(2014, 0, 1) && faMsVH <= Date.now() + 864e5) outAch.fetchedAt = faMsVH; else { delete outAch.fetchedAt; warnings.push('achievements.fetchedAt: битая/до-2014 метка опущена, чтобы пакет импортировался обратно'); } } /* П30VH05 epoch-канон и на экспорте */ if (outAch.region !== undefined) outAch.region = canonRegionNS(outAch.region); if (outAch.total !== undefined && !(isInt(outAch.total) && outAch.total >= 0 && outAch.total <= 1e7)) { delete outAch.total; warnings.push('achievements.total: значение вне капа валидатора опущено, чтобы пакет импортировался обратно'); } if (outAch.kinds !== undefined && !(isInt(outAch.kinds) && outAch.kinds >= 0 && outAch.kinds <= 1e4)) { delete outAch.kinds; warnings.push('achievements.kinds: значение вне капа валидатора опущено, чтобы пакет импортировался обратно'); } /* ПDH0544D16-VX04 total/kinds каноном валидатора */ /* П28NS28-NS02 регион достижений в пакете сохраняется каноном, импорт его проверит */ if (ach.sections !== undefined) { /* П30UL06 кап раздела sections: ключи/форма/размер как валидатор, отброшенное названо */ var secInUL = ach.sections && typeof ach.sections === 'object' && !isArr(ach.sections) ? ach.sections : null; if (!secInUL) { if (ach.sections !== null) warnings.push('achievements.sections: битый раздел опущен'); outAch.sections = {}; } else { var secKeysUL = oKeys(secInUL); var secKeptUL = secKeysUL.filter(function (k) { var v = secInUL[k]; return k && k.length <= 64 && k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && ((typeof v === 'string' && v.length <= 256) || (v && typeof v === 'object' && !isArr(v) && (v.name == null || (typeof v.name === 'string' && v.name.length <= 256)) && (v.order == null || (typeof v.order === 'number' && isFinite(v.order) && v.order >= 0 && v.order <= 10000)))); }).sort(function (a, b) { var oa = secInUL[a] && typeof secInUL[a].order === 'number' ? secInUL[a].order : 999; var ob = secInUL[b] && typeof secInUL[b].order === 'number' ? secInUL[b].order : 999; return oa - ob || (a < b ? -1 : a > b ? 1 : 0); }).slice(0, 64); outAch.sections = {}; secKeptUL.forEach(function (k) { var v = secInUL[k]; outAch.sections[k] = typeof v === 'string' ? { name: v, order: 999 } : { name: typeof v.name === 'string' ? v.name : k, order: typeof v.order === 'number' ? v.order : 999 }; }); if (secKeptUL.length < secKeysUL.length) warnings.push('achievements.sections: отброшено разделов ' + (secKeysUL.length - secKeptUL.length) + ' (битые/кап 64)'); } } outAch.list = dedupIdentityVX(keptList, 1000, false, 'achievements.list'); /* ПDH0544D16-VX02 тот же класс в списке наград */ // П25DI-RU01: список достижений едет в пакете (был внутри комментария); П25DB-RE05 секции режутся до капа скана
          if (typeof ach.error === 'string') outAch.error = capStrOG(ach.error, 4096); else if (ach.error !== undefined && ach.error !== null) warnings.push('achievements.error: нестроковая ошибка опущена'); return outAch;
        })(),
        replayArchive: dedupIdentityVX(cleanArchive(input.replayArchive, 'replayArchive'), 5000, true, 'replayArchive') /* ПDH0544D16-VX02 */, // DH1429-IN05 + DH2219-PU02
        seasonArchive: dedupIdentityVX(cleanArchive(input.seasonArchive, 'seasonArchive'), 500, true, 'seasonArchive') /* ПDH0544D16-VX02 */, // DH1429-IN05 + DH2219-PU02
        // П25BN-NS06: tracking в store-форме импорта, база танков ≤1000.
        tracking: trackingCleanMR,
        // П25CD-OQ10: база танков сессии в пакете (танки ≤1000, как tracking).
        sessionTanksBase: sessionBaseCleanMR,
        vehiclesColumns: qfFields.vehiclesColumns, dailyBase: qfFields.dailyBase, muted: qfFields.muted, recentN: qfFields.recentN, celebrated: qfFields.celebrated, maxBattleDamage: qfFields.maxBattleDamage, maxBattleFrags: qfFields.maxBattleFrags, maxBattleXp: qfFields.maxBattleXp, // П29QF29
        settingsBackup: settingsBackupCleanMR,
      },
      0,
      5e4,
    );
    /* П26EE-UG07: размер строки целиком и раздела — до капов импорта
       (arrayLimits/section size валидатора), длинные строки — до скана
       16384; отброшенное названо, собственный пакет импортируется. */
    var rowCapsEE = { topTanks: 4096, battleHistory: 4096, goals: 2048, watchlist: 2048, replayFeed: 16384, sessionArchive: 16384, replayArchive: 16384, seasonArchive: 4096 };
    oKeys(rowCapsEE).forEach(function (f) { if (!isArr(bundle[f])) return; var beforeEE = bundle[f].length; bundle[f] = bundle[f].filter(function (r) { try { return JSON.stringify(r).length <= rowCapsEE[f]; } catch (_e) { return false; } }); if (bundle[f].length < beforeEE) warnings.push(f + ': отброшено строк сверх капа размера импорта ' + (beforeEE - bundle[f].length)); });
    ['career', 'playlist', 'dailyGoals'].forEach(function (f) { var capEE = f === 'dailyGoals' ? 5e3 : 5e4; try { if (bundle[f] && JSON.stringify(bundle[f]).length > capEE) { bundle[f] = truncDeep(bundle[f], 1024, 0); if (JSON.stringify(bundle[f]).length > capEE) { bundle[f] = null; warnings.push(f + ': раздел сверх капа размера импорта опущен целиком'); } else warnings.push(f + ': длинные строки раздела обрезаны до капа размера импорта'); } } catch (_e) { bundle[f] = null; warnings.push(f + ': раздел не сериализуется и опущен'); } });
    ['snapshots', 'tankSnapshots', 'masterySnapshots', 'achievements', 'tracking', 'sessionTanksBase', 'masteryByTank'].forEach(function (f) { if (bundle[f] && typeof bundle[f] === 'object') bundle[f] = truncDeep(bundle[f], 4096, 0); });
    // DH2219-PU03: ни одна обрезка/дедуп коллекции не молчит.
    var warnCap = function (field, before, after) { if (typeof before !== 'number' || typeof after !== 'number' || before <= after) return; var namedZBU = 0; warnings.forEach(function (w) { var mZBU = new RegExp('^' + field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ': отброшено [^0-9]*([0-9]+)').exec(w); if (mZBU) namedZBU += Number(mZBU[1]); var m2ZBU = new RegExp('^' + field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' обрезан до ([0-9][0-9\\s\\u00a0\\u202f]*) из ([0-9][0-9\\s\\u00a0\\u202f]*)').exec(w); if (m2ZBU) namedZBU += Number(m2ZBU[2].replace(/[^0-9]/g, '')) - Number(m2ZBU[1].replace(/[^0-9]/g, '')); /* DH2349D16-ZKR04 парсер понимает группировку */ }); var capDropZBU = before - after - namedZBU; if (capDropZBU > 0) warnings.push(field + ' обрезан/дедуплицирован до ' + after.toLocaleString('ru-RU') + ' из ' + (after + capDropZBU).toLocaleString('ru-RU')); /* DH2349D16-ZKR04 */ }; /* DH1129D16-ZBU04 уже названный отброс чужих/невалидных не называется обрезкой второй раз */
    var lenOf = function (v) { return isArr(v) ? v.length : null; }; var keysOf = function (v) { return v && typeof v === 'object' && !isArr(v) ? oKeys(v).length : null; };
    warnCap('goals', lenOf(isArr(input.goals) ? input.goals : input.settingsBackup?.goals), lenOf(bundle.goals)); warnCap('watchlist', lenOf(isArr(input.watchlist) ? input.watchlist : input.settingsBackup?.watchlist), lenOf(bundle.watchlist)); warnCap('topTanks', lenOf(input.topTanks), lenOf(bundle.topTanks)); warnCap('battleHistory', lenOf(input.battleHistory), lenOf(bundle.battleHistory)); warnCap('replayFeed', lenOf(input.replayFeed), lenOf(bundle.replayFeed)); warnCap('sessionArchive', lenOf(input.sessionArchive), lenOf(bundle.sessionArchive)); warnCap('seasonArchive', lenOf(input.seasonArchive), lenOf(bundle.seasonArchive)); warnCap('replayArchive', lenOf(input.replayArchive), lenOf(bundle.replayArchive)); warnCap('achievements.list', lenOf(input.achievements?.list), lenOf(bundle.achievements?.list)); warnCap('playlist.picks', lenOf(input.playlist?.picks), lenOf(bundle.playlist?.picks)); warnCap('tracking.baseTanks', keysOf(input.tracking?.baseTanks), keysOf(bundle.tracking?.baseTanks)); warnCap('sessionTanksBase.tanks', keysOf(input.sessionTanksBase?.tanks), keysOf(bundle.sessionTanksBase?.tanks)); if (input.settingsBackup && bundle.settingsBackup) { warnCap('settingsBackup.sessionBattles', lenOf(input.settingsBackup.sessionBattles), lenOf(bundle.settingsBackup.sessionBattles)); warnCap('settingsBackup.goals', lenOf(input.settingsBackup.goals), lenOf(bundle.settingsBackup.goals)); warnCap('settingsBackup.watchlist', lenOf(input.settingsBackup.watchlist), lenOf(bundle.settingsBackup.watchlist)); }
    // DH2304-AO3 + DH0844-CJ06: пакет влезает в кап импорта 32 МБ, какая бы коллекция ни раздулась.
    var sizeOf = function () {
      try { var json = JSON.stringify(bundle, null, 2); return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length; } catch (_e) { return 0; }
    };
    if (sizeOf() > 31 * 1024 * 1024) {
      var trimRow = function (row) {
        if (!row || typeof row !== 'object') return row;
        var out = {};
        oKeys(row).forEach(function (k) { var v = row[k]; out[k] = typeof v === 'string' && v.length > 256 ? capStrOG(v, 256) : v; });
        return out;
      };
      var heavyFields = ['battleHistory', 'replayFeed', 'replayArchive', 'sessionArchive', 'seasonArchive', 'topTanks', 'goals', 'watchlist'];
      heavyFields.forEach(function (f) { if (isArr(bundle[f])) bundle[f] = bundle[f].map(trimRow); });
      // П24BG-MT03: бои сессии внутри settingsBackup — та же тяжёлая коллекция.
      if (bundle.settingsBackup && isArr(bundle.settingsBackup.sessionBattles)) bundle.settingsBackup.sessionBattles = bundle.settingsBackup.sessionBattles.map(trimRow);
      // ПDH0129D17-ZLS05: обрезка до 256 — по всему пакету глубиной, включая
      // settingsBackup.settings/session/widgetLayout и вложенные объекты:
      // предупреждение ниже описывает обрезку, которая реально была, а
      // собственный пакет с раздутыми настройками влезает в кап импорта.
      bundle = truncDeep(bundle, 256, 0);
      warnings.push('длинные строки пакета обрезаны до 256 символов ради лимита 32 МБ');
      var guard = 0;
      while (sizeOf() > 31 * 1024 * 1024 && guard++ < 64) {
        var biggest = null;
        heavyFields.forEach(function (f) { if (isArr(bundle[f]) && bundle[f].length > 1 && (!biggest || bundle[f].length > bundle[biggest].length)) biggest = f; });
        var sbBattles = bundle.settingsBackup && isArr(bundle.settingsBackup.sessionBattles) ? bundle.settingsBackup.sessionBattles : null; // П24BG-MT03
        if (sbBattles && sbBattles.length > 1 && (!biggest || sbBattles.length > bundle[biggest].length)) { bundle.settingsBackup.sessionBattles = sbBattles.slice(Math.ceil(sbBattles.length / 2)); warnings.push('старейшие записи settingsBackup.sessionBattles отброшены ради лимита импорта 32 МБ'); continue; }
        if (!biggest) break;
        var keep = Math.ceil(bundle[biggest].length / 2); // топ/цели/вотчлист значимы с начала, история/архивы — с конца
        bundle[biggest] = biggest === 'topTanks' || biggest === 'goals' || biggest === 'watchlist' ? bundle[biggest].slice(0, keep) : bundle[biggest].slice(bundle[biggest].length - keep);
        warnings.push('старейшие записи ' + biggest + ' отброшены ради лимита импорта 32 МБ');
      }
      var snapFields = ['snapshots', 'tankSnapshots', 'masterySnapshots']; guard = 0;
      while (sizeOf() > 31 * 1024 * 1024 && guard++ < 64) {
        var trimmedSnap = false;
        snapFields.forEach(function (f) {
          var dates = bundle[f] && typeof bundle[f] === 'object' ? oKeys(bundle[f]).sort() : [];
          if (dates.length > 1) { dates.slice(0, Math.ceil(dates.length / 2)).forEach(function (d) { delete bundle[f][d]; }); trimmedSnap = true; }
        });
        if (!trimmedSnap) break;
        warnings.push('старейшие снимки отброшены ради лимита импорта 32 МБ');
      }
      // ПDH0129D17-ZLS05: если и после 256 пакет велик (много ключей/записей),
      // строки ужимаются дальше, затем отбрасываются крупнейшие записи карт
      // и половины длиннейших массивов — с честным предупреждением, а не
      // неимпортируемый собственный экспорт молча.
      [64, 16].forEach(function (capZLS) { if (sizeOf() > 31 * 1024 * 1024) { bundle = truncDeep(bundle, capZLS, 0); warnings.push('длинные строки пакета дополнительно обрезаны до ' + capZLS + ' символов ради лимита 32 МБ'); } });
      guard = 0;
      while (sizeOf() > 31 * 1024 * 1024 && guard++ < 64) {
        var mapsZLS = [];
        if (bundle.settingsBackup && typeof bundle.settingsBackup === 'object') ['settings', 'session', 'widgetLayout', 'dailyGoals', 'celebrated'].forEach(function (f) { var m = bundle.settingsBackup[f]; if (m && typeof m === 'object' && !isArr(m) && oKeys(m).length > 1) mapsZLS.push([m, 'settingsBackup.' + f]); });
        ['snapshots', 'tankSnapshots', 'masterySnapshots', 'tracking', 'sessionTanksBase', 'masteryByTank', 'achievements', 'playlist', 'dailyGoals'].forEach(function (f) { var m = bundle[f]; if (m && typeof m === 'object' && !isArr(m) && oKeys(m).length > 1) mapsZLS.push([m, f]); });
        var arraysZLS = [];
        oKeys(bundle).forEach(function (f) { if (isArr(bundle[f]) && bundle[f].length > 1) arraysZLS.push([bundle, f, f]); });
        if (bundle.settingsBackup && typeof bundle.settingsBackup === 'object') oKeys(bundle.settingsBackup).forEach(function (f) { if (isArr(bundle.settingsBackup[f]) && bundle.settingsBackup[f].length > 1) arraysZLS.push([bundle.settingsBackup, f, 'settingsBackup.' + f]); });
        var bestMapZLS = null;
        mapsZLS.forEach(function (pair) { if (!bestMapZLS || oKeys(pair[0]).length > oKeys(bestMapZLS[0]).length) bestMapZLS = pair; });
        var bestArrZLS = null;
        arraysZLS.forEach(function (tri) { if (!bestArrZLS || tri[0][tri[1]].length > bestArrZLS[0][bestArrZLS[1]].length) bestArrZLS = tri; });
        if (bestMapZLS && (!bestArrZLS || oKeys(bestMapZLS[0]).length >= bestArrZLS[0][bestArrZLS[1]].length)) {
          var keysZLS = oKeys(bestMapZLS[0]).map(function (k) { var sz = k.length; try { sz += JSON.stringify(bestMapZLS[0][k]).length; } catch (_e) { sz += 0; } return [k, sz]; }).sort(function (a, b) { return b[1] - a[1]; });
          var dropZLS = Math.max(1, Math.ceil(keysZLS.length / 4));
          for (var diZLS = 0; diZLS < dropZLS; diZLS++) delete bestMapZLS[0][keysZLS[diZLS][0]];
          warnings.push(bestMapZLS[1] + ': крупнейшие записи отброшены ради лимита импорта 32 МБ');
          continue;
        }
        if (!bestArrZLS) break;
        var arrZLS = bestArrZLS[0][bestArrZLS[1]];
        bestArrZLS[0][bestArrZLS[1]] = arrZLS.slice(Math.ceil(arrZLS.length / 2));
        warnings.push('старейшие записи ' + bestArrZLS[2] + ' отброшены ради лимита импорта 32 МБ');
      }
      if (sizeOf() > 32 * 1024 * 1024) warnings.push('пакет всё равно больше 32 МБ: импорт такого файла будет отклонён');
    }
    // П26DT-SX02: дубли разделов собственного пакета идентичны верху
    // (канон), иначе валидатор честно отклонит расхождение.
    if (bundle.settingsBackup) {
      ['goals', 'watchlist', 'dailyGoals', 'vehiclesColumns', 'dailyBase', 'muted', 'recentN', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp'].forEach(function (k) { // П29QF29
        if (k in bundle.settingsBackup && JSON.stringify(bundle.settingsBackup[k]) !== JSON.stringify(bundle[k])) {
          bundle.settingsBackup[k] = bundle[k];
          warnings.push('settingsBackup.' + k + ': синхронизирован с верхним разделом пакета');
        }
      });
    }
    /* П26ED-UD04: одинаковые предупреждения ужимания — один раз на раздел, не по числу проходов. */
    if (bundle.settingsBackup && Array.isArray(bundle.settingsBackup.exportWarnings)) warnings.push.apply(warnings, bundle.settingsBackup.exportWarnings); /* П29RO29-RO03 */ if (warnings.length) bundle.exportWarnings = [...new Set(warnings)];
    return scrubExactOG(bundle, liveSecretsOG, 0); /* П28OG28DH-OG01 верхний раздел пакета — та же дословная чистка, что файл настроек */
  }
  // validateImportBundle — в p1-features-core6.js дословно; сюда передаются stripBundleSecrets/cleanSettingsBackup родителя, логика
  // вырезания секретов не дублируется (как exe core6).
  var validateImportBundleCore6 = Core6.validateImportBundle;
  var validateImportBundle = function (doc) {
    return validateImportBundleCore6(doc, stripBundleSecretsInner, cleanSettingsBackup);
  };
  function metaReport(specs, names) {
    // HN07-230: версия — только безопасный токен, не разметка в note/version.
    // ПDH0949-YB09: версия не выдумывается — нет версии, честно null
    // и подпись без цифры; дата таблицы показывается, если есть.
    var versionText =
      specs &&
      (typeof specs.version === 'string' || typeof specs.version === 'number') &&
      /^[\w.-]{1,32}$/.test(String(specs.version).trim())
        ? String(specs.version).trim()
        : null;
    var generatedAt =
      specs && typeof specs.generatedAt === 'string' && Core.isValidDateStr(specs.generatedAt.trim().substring(0, 10))
        ? specs.generatedAt.trim().substring(0, 10) // П28NV28-NV17 календарная дата, 2026-02-31/2026-99-99 не факт
        : null;
    var noteText =
      'Топ по ДПМ внутри уровня (5–11) из базовых ТТХ файлов игры' +
      (versionText ? ' ' + versionText : ' (версия таблицы не указана)') +
      (generatedAt ? ', таблица от ' + generatedAt.slice(8, 10) + '.' + generatedAt.slice(5, 7) + '.' + generatedAt.slice(0, 4) : '') + // П30XM03 дата таблицы русским форматом, не сырым ISO
      ' — без бонусов экипажа и оборудования. Это ориентир меты, а не рейтинг игроков.';
    if (!specs?.tanks) return { available: false, tiers: [], note: 'нет таблицы ТТХ', summary: 'нет таблицы ТТХ' };
    if (!specs.tanks || typeof specs.tanks !== 'object' || isArr(specs.tanks)) return { available: false, tiers: [], note: 'нет таблицы ТТХ', summary: 'нет таблицы ТТХ' };
    var byTier = {};
    oKeys(specs.tanks).forEach(function (id) {
      var r = specs.tanks[id];
      if (!isArr(r) || r.length < 12) return;
      var tier = r[10];
      if (!isInt(tier) || tier < 5 || tier > 11) return; // UP-H1-230: мета включает XI
      // ПDH0949-YB10: ДПМ=0 — нет данных, не топ меты.
      if (numIn(r[6], 10, 10000) == null) return; /* DH1814D16-ZGH05 */
      var canonIdMR = /^\d+$/.test(String(id).trim()) ? String(Number(String(id).trim())) : String(id); var nameValsMR = names && typeof names === 'object' ? oKeys(names).filter(function (k) { return /^\d+$/.test(String(k).trim()) && String(Number(String(k).trim())) === canonIdMR; }).map(function (k) { return own(names, k); }).filter(function (v) { return v !== undefined; }) : []; var nm = nameValsMR.length && nameValsMR.every(function (v) { return v === nameValsMR[0]; }) ? nameValsMR[0] : null; /* DH1814D16-ZGH04 */
      if (!nm || typeof nm !== 'string') return;
      byTier[tier] = byTier[tier] || []; byTier[tier].push({
        id: canonIdMR, /* DH1814D16-ZGH04 */
        name: typeof cleanTankNameForPrompt === 'function' ? cleanTankNameForPrompt(nm) : 'Танк',
        dpm: r[6],
      });
    });
    var tiers = oKeys(byTier)
      .map(function (t) {
        return Number(t);
      })
      .sort(function (a, b) {
        return b - a;
      })
      .map(function (tier) {
        // ПDH0949-YB10: дедуп по id, не по имени (одноимённые разные
        // танки не сливаются); ничьи ДПМ — детерминированный тай-брейк.
        var seenIds = /* @__PURE__ */ new Set();
        var topRows = byTier[tier]
          .slice()
          .sort(function (a, b) {
            return (
              b.dpm - a.dpm ||
              String(a.name).localeCompare(String(b.name), 'ru', { numeric: true }) || // П29SX29-SX08 sweep
              String(a.id).localeCompare(String(b.id), 'ru', { numeric: true })
            );
          })
          .filter(function (x) {
            if (seenIds.has(x.id)) return false;
            seenIds.add(x.id);
            return true;
          })
          .slice(0, 3);
        return {
          tier: tier,
          tanks: topRows.map(function (x) { return x.name; }),
          top: topRows,
          considered: byTier[tier].length,
        };
      })
      .filter(function (t) {
        return t.tanks.length > 0;
      });
    return { available: tiers.length > 0, tiers: tiers, version: versionText, generatedAt: generatedAt, note: noteText, summary: noteText, };
  }
  function rngIndex(r, len) {
    // HN31-230: бросающий rng — детерминированный 0, не падение quiz/mixer.
    var v;
    try {
      v = r();
    } catch (_e) {
      v = 0;
    }
    if (!isNum(v)) v = 0;
    return mMin(len - 1, mMax(0, Math.floor(v * len)));
  }
  // DH0514-AU9/AU2/AU6/AU8: tankId — только положительное число/числовая
  // строка (мусор не танк, дубли миксера шанс не двоят); вопрос — с
  // подсказкой из реальных данных ответа и локализацией ru/en/uk;
  // прошлый ответ не повторяется подряд при наличии альтернативы.
  function validTankId(v) { return (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) || (typeof v === 'string' && /^\d+$/.test(v.trim()) && Number.isSafeInteger(Number(v.trim())) && Number(v.trim()) > 0); } /* ПDH2346D16-ZKQ06 id танка — только положительное целое */
  function tankIdKey(v) { return String(Number(String(v).trim())); }
  function mixerPick(tankIds, rng) {
    var seenMix = /* @__PURE__ */ new Set();
    var list = (isArr(tankIds) ? tankIds : []).filter(function (id) {
      var key = id && typeof id === 'object' ? (validTankId(id.tankId) ? tankIdKey(id.tankId) : null) : validTankId(id) ? tankIdKey(id) : null;
      if (!key || seenMix.has(key)) return false;
      seenMix.add(key); return true;
    });
    if (!list.length) return null;
    var r = typeof rng === 'function' ? rng : Math.random;
    return list[rngIndex(r, list.length)];
  }
  function quizRound(tanks, rng, opts) {
    var qLang = (() => { var l = opts && typeof opts.lang === 'string' ? opts.lang.trim().toLowerCase().split(/[-_]/)[0] : ''; return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru'; })(); // ПDH0144D17-ZLV02
    var qTxt = {
      ru: { need: 'Нужно минимум 3 танка для викторины.', guess: 'Угадай танк', tier: 'уровня', opts: 'Варианты', dmg: 'ср. урон', wr: 'винрейт', battles: ['бой', 'боя', 'боёв'], types: { heavyTank: 'тяжёлый танк', mediumTank: 'средний танк', lightTank: 'лёгкий танк', 'AT-SPG': 'ПТ-САУ', SPG: 'САУ' } },
      en: { need: 'At least 3 tanks are needed for the quiz.', guess: 'Guess the tank', tier: 'of tier' /* П29QX29-QX06 */, opts: 'Options', dmg: 'avg damage', wr: 'winrate', battles: ['battle', 'battles', 'battles'], types: { heavyTank: 'heavy tank', mediumTank: 'medium tank', lightTank: 'light tank', 'AT-SPG': 'tank destroyer', SPG: 'SPG' } },
      uk: { need: 'Для вікторини потрібно щонайменше 3 танки.', guess: 'Вгадай танк', tier: 'рівня', opts: 'Варіанти', dmg: 'сер. шкода', wr: 'вінрейт', battles: ['бій', 'бої', 'боїв'], types: { heavyTank: 'важкий танк', mediumTank: 'середній танк', lightTank: 'легкий танк', 'AT-SPG': 'ПТ-САУ', SPG: 'САУ' } },
    }[qLang];
    var seenQuizIds = /* @__PURE__ */ new Set();
    var list = (isArr(tanks) ? tanks : []).filter(function (t) {
      if (!t || !validTankId(t.tankId) || typeof t.name !== 'string' || !t.name.trim()) return false;
      var quizKey = tankIdKey(t.tankId); // HN31-230: '049' и 49 — один вариант
      if (seenQuizIds.has(quizKey)) return false;
      seenQuizIds.add(quizKey); return true;
    }).map(function (t) {
      return { tankId: t.tankId, name: t.name.trim(), tier: isInt(t.tier) && t.tier >= 1 && t.tier <= 11 ? t.tier : null, // UP-H1-230: XI
        type: typeof t.type === 'string' ? t.type : null, damage: isNum(t.damage) && t.damage > 0 && t.damage <= 20000 ? t.damage : null, // П25CZ-RB03 кап среднего урона
        winrate: isNum(t.winrate) && t.winrate >= 0 && t.winrate <= 100 ? t.winrate : null, battles: isInt(t.battles) && t.battles > 0 && t.battles <= 1000000 ? t.battles : null }; // П25CZ-RB03 кап боёв танка
    });
    if (list.length < 3) return { available: false, note: qTxt.need }; // MAXE-03a-230
    var r = typeof rng === 'function' ? rng : Math.random;
    var answerPool = opts && validTankId(opts.excludeId) && list.length > 3 ? list.filter(function (t) { return tankIdKey(t.tankId) !== tankIdKey(opts.excludeId); }) : list;
    // B17-230: подсказка не должна подходить двум вариантам сразу
    // (одинаковые уровень/тип/урон/винрейт/бои = чистая угадайка).
    // Ответ перебирается от случайного старта; дистракторы с той же
    // сигнатурой подсказки не берутся. Нет однозначного раунда —
    // честно available:false, а не неиграбельный вопрос.
    var clueSig = function (t) { return [t.tier, qTxt.types[t.type] ? t.type : null, t.damage, t.winrate == null ? null : Math.round(t.winrate * 10) / 10, t.battles].join('|'); }; /* ПDH2346D16-ZKQ05 названный в вопросе уровень — часть подсказки: одинаковые варианты раунд не дают */
    var startAt = rngIndex(r, answerPool.length);
    var answer = null, pool = null;
    for (var ai = 0; ai < answerPool.length && !answer; ai++) {
      var cand = answerPool[(startAt + ai) % answerPool.length];
      var near = list.filter(function (t) { return t.tankId !== cand.tankId && clueSig(t) !== clueSig(cand) && mAbs((t.tier || 0) - (cand.tier || 0)) <= 1; });
      var all = list.filter(function (t) { return t.tankId !== cand.tankId && clueSig(t) !== clueSig(cand); });
      var candPool = near.length >= 3 ? near : all;
      if (candPool.length >= 2) { answer = cand; pool = candPool; }
    }
    if (!answer) return { available: false, note: qTxt.need };
    var options = [answer];
    while (options.length < mMin(4, list.length) && pool.length) options.push(pool.splice(rngIndex(r, pool.length), 1)[0]); // MAXE-03a-230
    for (var i = options.length - 1; i > 0; i--) { var j = rngIndex(r, i + 1); var tmp = options[i]; options[i] = options[j]; options[j] = tmp; }
    var nameCounts = {};
    options.forEach(function (t) { var k = String(t.name).trim().toLowerCase(); nameCounts[k] = (nameCounts[k] || 0) + 1; });
    var optionRows = options.map(function (t) { return { tankId: t.tankId, name: nameCounts[String(t.name).trim().toLowerCase()] > 1 ? t.name + ' (ID ' + t.tankId + ')' : t.name, tier: t.tier }; });
    var clueParts = [];
    if (answer.type && qTxt.types[answer.type]) clueParts.push(qTxt.types[answer.type]);
    // FP01-230: числа подсказки — по локали языка викторины: разделитель
    // процента, группировка тысяч и склонение боёв (en не получает «61,9%»
    // и «1 battles», ru/uk — «1 боёв/боїв»).
    var qLocale = qLang === 'en' ? 'en-US' : qLang === 'uk' ? 'uk-UA' : 'ru-RU';
    var qGroup = function (v) { return v.toLocaleString(qLocale); };
    var qBattlesWord = function (n) {
      if (qLang === 'en') return n === 1 ? qTxt.battles[0] : qTxt.battles[2];
      var a = Math.abs(n) % 100, b = a % 10;
      if (a > 10 && a < 20) return qTxt.battles[2];
      if (b > 1 && b < 5) return qTxt.battles[1];
      if (b === 1) return qTxt.battles[0];
      return qTxt.battles[2];
    };
    if (answer.damage != null) clueParts.push(qTxt.dmg + ' ' + (answer.damage < 0.5 ? '<1' : qGroup(Math.round(answer.damage))));
    if (answer.winrate != null) { var wrSep = qLang === 'en' ? '.' : ','; var wrTxt; if (answer.winrate > 0 && answer.winrate < 0.05) wrTxt = '<0' + wrSep + '1'; else { var wrS = String(Number(answer.winrate.toFixed(10))); var wrM = /^(\d+)(?:\.(\d+))?$/.exec(wrS); var wrT = wrM ? Number(wrM[1]) * 10 + Number(((wrM[2] || '') + '00')[0]) + (((wrM[2] || '') + '00')[1] >= '5' ? 1 : 0) : Math.round(answer.winrate * 10); if (answer.winrate < 100 && wrT > 999) wrT = 999; wrTxt = Math.floor(wrT / 10) + (wrT % 10 ? wrSep + (wrT % 10) : ''); } clueParts.push(qTxt.wr + ' ' + wrTxt + '%'); } // П25CZ-RB03 край процента
    if (answer.battles != null) clueParts.push(qGroup(answer.battles) + ' ' + qBattlesWord(answer.battles));
    var clue = clueParts.join(', ');
    return { available: true, clue: clue,
      question: qTxt.guess + (answer.tier ? ' ' + qTxt.tier + ' ' + answer.tier : '') + (clue ? ': ' + clue : '') + '. ' + qTxt.opts + ': ' + optionRows.map(function (o) { return o.name; }).join(', ') + '.',
      answerId: answer.tankId, answerName: answer.name, options: optionRows };
  }
  return {
    WN8_SOURCE: WN8_SOURCE,
    WN8_SOURCE_URL: WN8_SOURCE_URL,
    WOTNEWS_REJECTED: WOTNEWS_REJECTED,
    LESTA_NOTE: LESTA_NOTE,
    SLOGAN: SLOGAN,
    CREDIT_NOTE: CREDIT_NOTE,
    OBS_INSTRUCTIONS: OBS_INSTRUCTIONS,
    normalCdf: normalCdf,
    decodeAveragesPb: decodeAveragesPb,
    averagesFromJson: averagesFromJson,
    expectedPerBattle: expectedPerBattle,
    calculateWN8: calculateWN8,
    wn8Label: wn8Label,
    wn8ForTank: wn8ForTank,
    wn8Overall: wn8Overall,
    percentileApprox: percentileApprox,
    rankBar: rankBar,
    averagePlayerRow: averagePlayerRow,
    evolutionFromSnapshots: evolutionFromSnapshots,
    evolutionSvg: evolutionSvg,
    clanAverages: clanAverages,
    clanCompare: clanCompare,
    RADAR_AXES: RADAR_AXES,
    radarPoints: radarPoints,
    radarSvg: radarSvg,
    coachPlan: coachPlan,
    coachPrompt: coachPrompt,
    tankSpec: tankSpec,
    compareSpecs: compareSpecs,
    equipmentAdvice: equipmentAdvice,
    peekabooInfo: peekabooInfo,
    milestones: milestones,
    masteryProgress: masteryProgress,
    grindAdvice: grindAdvice,
    watchlistSort: watchlistSort,
    watchlistValidate: watchlistValidate,
    dailyPlaylist: dailyPlaylist,
    consistency: consistency,
    performanceScore: performanceScore,
    periodVsCareer: periodVsCareer,
    economyFromReplays: economyFromReplays,
    streamerEmbedUrl: streamerEmbedUrl,
    buildExportBundle: buildExportBundle,
    stripBundleSecrets: stripBundleSecrets,
    scrubExactLiveSecrets: function (value, liveSecretSource) { return scrubExactOG(value, collectLiveOG(liveSecretSource), 0); }, /* ПDH0929D16-ZY03 дословная чистка живых секретов для экспортов вне пакета */
    parseJsonBom: parseJsonBom,
    validateImportBundle: validateImportBundle,
    metaReport: metaReport,
    medalsCollection: medalsCollection,
    mixerPick: mixerPick,
    quizRound: quizRound,
  };
});
