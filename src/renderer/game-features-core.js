// biome-ignore-all format: уплотнено (лимит строк модуля)
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.GameFeaturesCore = factory(root);
})(typeof self !== 'undefined' ? self : this, (root) => {
  var isArr = Array.isArray;
  var isInt = Number.isInteger;
  var isSafeInt = Number.isSafeInteger;
  var oKeys = Object.keys;
  // JC3-230: percentileForTanks зовёт hasOwn — алиас обязателен,
  // иначе процентиль мёртв целиком.
  // ПLS31-230: fallback для движков без Object.hasOwn (Safari <15.4).
  var hasOwn = (o, k) => Object.hasOwn(o, k);
  var mRound = Math.round;
  var mMax = Math.max;
  var mMin = Math.min;
  var jStr = JSON.stringify;
  var jParse = JSON.parse;
  var str = String;
  var num = Number;
  var nowMs = Date.now;
  var fin = Number.isFinite;
  var arrFrom = Array.from;
  /* П26EH-UR03: строгий момент боя классом — epoch-секунды/миллисекунды
     числом и строкой, ISO только с зоной и реальным календарём;
     словесная дата и наивное время момента не дают. */
  var dateMs = (v) => {
    if (typeof v === 'number') return fin(v) ? (v > 0 && v < 1e11 ? v * 1000 : v) : NaN;
    if (typeof v !== 'string') return NaN;
    var s = v.trim();
    if (/^\d+(?:\.\d+)?$/.test(s)) {
      var n = Number(s);
      return fin(n) ? (n > 0 && n < 1e11 ? n * 1000 : n) : NaN;
    }
    var m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
        s,
      );
    if (!m) return NaN;
    var chk = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
    chk.setUTCFullYear(+m[1]);
    if (
      chk.getUTCFullYear() !== +m[1] ||
      chk.getUTCMonth() !== +m[2] - 1 ||
      chk.getUTCDate() !== +m[3]
    )
      return NaN;
    if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) return NaN;
    if (m[4] == null) {
      const locD = new Date(2000, +m[2] - 1, +m[3]);
      locD.setFullYear(+m[1]);
      return locD.getTime();
    } /* DH1126D16-ZBR09 date-only — локальная полночь */
    if (m[7] && m[7] !== 'Z') {
      var off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]);
      var mins = +off[1] * 60 + +off[2];
      if (+off[2] > 59 || mins > (m[7][0] === '+' ? 840 : 720)) return NaN;
    }
    return Date.parse(s);
  };
  var noon = (d) => new Date(d + 'T12:00:00Z');
  var intIn = (v, lo, hi) => isInt(v) && v >= lo && v <= hi;
  var MIN_BATTLE_MS = Date.UTC(2014, 0, 1);
  var RESULTS = Object.freeze(['win', 'loss', 'draw']); // KY18-230
  var seenOnce = (set, key) => {
    if (set.has(key)) return true;
    set.add(key);
    return false;
  };
  // ---------- Честные отказы: где данных нет ----------
  var NP = ' не публикуется';
  var NO_REPLAYS = ' Реплеев пока не импортировано.';
  var ONLY_REPLAYS = 'Только бои из импортированных реплеев';
  var TANK_HASH = 'Танк #';
  var NO_DATA = {
    // WG API не отдаёт разбивку по картам/режимам ни в account/info,
    // ни в tanks/stats. Единственный источник — реплеи пользователя.
    mapsModesWg:
      'Статистика по картам и режимам' +
      NP +
      ' — только общие итоги за всё время. Разбивка ниже считается только из ваших реплеев (.wotbreplay), если вы их импортировали.',
    // WG API не отдаёт сплит взвод/соло нигде. Реплеи — да (platoonId).
    platoonWg:
      'Разбивка «взвод / соло»' +
      NP +
      '. Взводные бои видны только в реплеях: там есть состав взвода каждого боя.',
    // Кредитного коэффициента нет ни в tanks.pb BlitzKit, ни в
    // encyclopedia/vehicles, ни в encyclopedia/vehicleprofile (проверено
    // в P1 и в GPI wg-vehicle-profile.js: в ответах такого поля нет).
    // Выдумывать его нельзя — в сравнении ставится «—».
    creditCoefficient:
      'Кредитный коэффициент танка' + NP + '. В сравнении вместо него — цена покупки и точный ДПМ.',
    // Перцентиль — только приближение: BlitzKit публикует mu и sigma,
    // но не само распределение. Нормальное приближение честно подписано.
    percentileApprox:
      'Процентиль — приблизительная оценка: публикуется среднее и разброс средних за бой между игроками, но не само распределение. Оценка — нормальным приближением; точный процентиль без распределения невозможен.',
  };
  // UP-H2-230: Update 2.0 (6 Jan 2027) — реестр дня выхода. Имена XI и
  // карта Sierra Picada известны из официальных новостей WG (Dec 2026);
  // id танков/карты, averages и marks-пороги до выхода НЕ существуют —
  // WN8/marks для XI честно «—», пока не накопятся средние, без
  // экстраполяции tier X. Encyclopedia API подтянет танки сам.
  var UPDATE_2_0 = Object.freeze({
    releaseDate: '2027-01-06',
    maxTier: 11,
    tierXiTanks: Object.freeze(
      'AS-XX 40 t|Ho-Ri 4|Taschenratte|Hirschkäfer|XM69 Hacker|KR-1|BZ-79|Black Rock|Object 432U'.split(
        '|',
      ),
    ),
    newMaps: Object.freeze(['Sierra Picada']),
  });
  Object.freeze(NO_DATA); // HN23-230: внешняя мутация не подменяет тексты/XSS
  function isNum(v) {
    return typeof v === 'number' && fin(v);
  }
  // HN08-230: строковый bool из импорта — по значению, не по истинности.
  function boolLike(v) {
    // KY17-230: как colorblindOn — 'TRUE'/' true ' из хранилища.
    if (typeof v === 'string') v = v.trim().toLowerCase();
    return [true, 1, 'true', '1'].includes(v);
  }
  function canonId(v) {
    /* DH1146D16-ZCA07 канон id классом: +49/49.0/0x31/4.9e1 — тот же
       танк/аккаунт, как трекер знаков ZBM02/ZBM03. */
    if (isSafeInt(v) && v > 0) return v;
    if (!isStr(v)) return null;
    var t = v.trim();
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      var bn = BigInt(t.replace(/^[+]/, ''));
      return bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : null;
    }
    if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
      var bn2 = BigInt(t.replace(/\.0+$/, ''));
      return bn2 > 0n && bn2 <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn2) : null;
    }
    if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
      var n = num(t);
      return isSafeInt(n) && n > 0 ? n : null;
    }
    return null;
  }
  function pluralRu(n, one, few, many) {
    // П23J-AZ: дробное — «1,5 боя», отрицательное по модулю, bool/мусор — many.
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    if (!Number.isInteger(n)) return few;
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  function fmtDateRuXB(d) {
    var p = String(d || '').split('-');
    return p.length === 3 && p[0].length === 4 ? p[2] + '.' + p[1] + '.' + p[0] : String(d || '—');
  }
  function round(v, d) {
    // Фаза 19: не-число/не-число точности — null, не коэрция и не TypeError.
    if (!isNum(v) || (d != null && !isNum(d))) return null;
    var dd = Math.max(-15, Math.min(15, Math.trunc(d == null ? 2 : d)));
    // П29SS29-SS01/SS03: десятичный half-up от нуля по строковой записи, как p1.
    var m = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(Math.abs(v)));
    if (!m) return v;
    var digits = (m[1] + (m[2] || '')).replace(/^0+(?=\d)/, ''),
      exp = (m[3] ? Number(m[3]) : 0) - (m[2] || '').length + dd,
      units;
    if (exp > 15) return v;
    if (exp >= 0) units = digits + '0'.repeat(exp);
    else {
      var cut = digits.length + exp;
      units = cut <= 0 ? (cut === 0 && digits[0] >= '5' ? '1' : '0') : digits.slice(0, cut);
      if (cut > 0 && digits[cut] >= '5') units = String(BigInt(units) + 1n);
    }
    var r = Number(units) / 10 ** dd;
    return r === 0 ? 0 : v < 0 ? -r : r;
  }
  function numIn(v, lo, hi) {
    return isNum(v) && v >= lo && v <= hi ? v : null;
  }
  var dmgOk = (v) => numIn(v, 0, 2e4) != null;
  var normResult = (r) => {
    var v = r && isStr(r.result) ? r.result.trim().toLowerCase() : null;
    return [
      'win',
      'wins',
      'won',
      'victory',
      'победа',
      'победы',
      'побед',
      'победил',
      'выиграл' /* DH0026D17-ZKY02 */,
      'перемога',
      'перемоги',
      'перемог',
      'виграв',
    ].includes(v)
      ? 'win'
      : [
            'loss',
            'losses',
            'defeat',
            'lost',
            'lose',
            /* DH1726D16-ZFT02 */ 'поражение',
            'поражения',
            'поражений',
            'проиграл',
            'поразка',
            'поразки',
            'поразок',
            'програв',
          ].includes(v)
        ? 'loss'
        : [
              'draw',
              'draws',
              'drawn',
              'ничья' /* DH0026D17-ZKY02 */,
              'ничьи',
              'ничей',
              'нічия',
              'нічиї',
            ].includes(v)
          ? 'draw'
          : null;
  }; /* DH1126D16-ZBR05 словарь исхода одним sweep exe+web */
  var dmgVal = (v) => {
    var n =
      typeof v === 'number'
        ? v
        : isStr(v) && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim().replace(',', '.'))
          ? Number(v.trim().replace(',', '.'))
          : null;
    return n != null && isSafeInt(n) && n >= 0 && n <= 5e4 ? n : null;
  }; // П27GR-XO12
  var isStr = (v) => typeof v === 'string';
  var tierOrNull = (t) => (intIn(t, 1, 11) ? t : null); // UP-H1-230: XI
  var ymd = (d) => d.toISOString().slice(0, 10);
  var ymdLocal = (d) =>
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0'); // П25DG-RN01: локальная дата игрового дня, не UTC
  // U05-230: валидация дня арифметикой календаря (без Date на дату).
  var isValidDay = (d) => {
    if (!isStr(d) || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    var p = [d.slice(0, 4), d.slice(5, 7), d.slice(8, 10)].map(Number);
    var leap = p[0] % 4 === 0 && (p[0] % 100 !== 0 || p[0] % 400 === 0);
    var dim = p[1] === 2 && leap ? 29 : +'312831303130313130313031'.substr(p[1] * 2 - 2, 2);
    return p[1] >= 1 && p[1] <= 12 && p[2] >= 1 && p[2] <= dim;
  };
  var arrOrEmpty = (v) => (isArr(v) ? v : []);
  var isObj = (v) => !!v && typeof v === 'object' && !isArr(v);
  function addBattle(x, r) {
    x.battles++;
    var res = normResult(r); // П27GR-XO05
    if (res) x.knownBattles++;
    if (res === 'win') x.wins++;
    var dv = dmgVal(r.damage);
    if (dv != null) {
      x.damage += dv;
      x.damageBattles++;
    } // П27GR-XO12
  }
  var newBucket = () => ({ battles: 0, wins: 0, knownBattles: 0, damage: 0, damageBattles: 0 });
  // ПDHW6-230: имена из реплеев/импорта — не разметка: режем <>&"' и
  // управляющие/bidi символы, ограничиваем длину (потребитель с innerHTML).
  function cleanReplayName(v) {
    // LO10-230: не-строка (Symbol/объект) — «—», не String(v); режем
    // также backtick/${} (шаблонная инъекция), U+2028/U+2029 и
    // tag-символы U+E0000–U+E007F.
    if (!isStr(v)) return '—';
    var s = v
      .replace(/[`$]/g, '')
      .replace(/[\u2028\u2029]/g, '')
      .replace(/[\u{E0000}-\u{E007F}]/gu, '')
      .replace(
        // biome-ignore lint/suspicious/noMisleadingCharacterClass: форматные символы режутся намеренно
        /(?:[\u00ad\u034f\u061c\u061d\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]|[\ufe00-\ufe0f])/g,
        '',
      )
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы режутся намеренно
      .replace(/[<>&"'\u0000-\u001f\u007f]/g, '')
      // JC4-230: одинокие суррогаты входа и срез на границе пары — не
      // отдаём битую строку потребителю (innerHTML/JSON).
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
      .trim()
      .slice(0, 128)
      .replace(/[\ud800-\udbff]$/, '');
    return s || '—';
  }
  // FE12: '049' и 49 — один танк во всех дедупах модуля.
  function normTankId(v) {
    var id = canonId(v);
    if (id != null) return id;
    if (isStr(v) && /^\d+$/.test(v.trim())) return null;
    return v == null ? null : str(v);
  }
  function pct2(wins, battles) {
    // Невозможное (wins>battles, мусор) — null «—», как в приложении,
    // не 120% и не clamp.
    if (!isNum(wins) || !isNum(battles) || battles <= 0 || wins < 0 || wins > battles) return null;
    var pct =
      Number.isInteger(wins) && Number.isInteger(battles)
        ? Number((20000n * BigInt(wins) + BigInt(battles)) / (2n * BigInt(battles))) / 100
        : round((100 * wins) / battles, 2); // П29SS29-SS01 точные сотые
    // IJ04-230 (остаток FP04/GR08): поражение не округляется в ровно
    // 100, победа — в ровно 0.
    if (wins < battles && pct >= 100) return 99.99;
    if (wins > 0 && pct <= 0) return 0.01;
    return pct;
  }
  // ПРЕНД-C10: normalCdf/percentile — ОДНА копия, в p1-features.js.
  // Здесь только делегаты: Node — require соседнего модуля, браузер —
  // window.P1Features (лениво, порядок загрузки не важен). Без p1 —
  // честное null, а не вторая копия формулы.
  var p1Cache = null;
  function p1() {
    if (p1Cache) return p1Cache;
    if (root?.P1Features) p1Cache = root.P1Features;
    else if (typeof require === 'function') {
      try {
        p1Cache = require('./p1-features.js');
      } catch (_e) {
        p1Cache = null;
      }
    }
    return p1Cache;
  }
  function p1Fn(name) {
    // biome-ignore format: компактно (лимит строк)
    return (...args) => { var m = p1(); return m?.[name] ? m[name].apply(null, args) : null; };
  }
  var normalCdf = p1Fn('normalCdf');
  var percentileApprox = p1Fn('percentileApprox');
  // averagesByTank: { id: { expDmg, expWr, sigmaDmg, sigmaWr } } — адаптер
  // строит это из averages.pb (exe) или из TANK_AVERAGES (web, P1).
  // playerTanks: { id: { battles, wins, damage } }.
  function percentileForTanks(playerTanks, averagesByTank) {
    var rows = [];
    if (!averagesByTank || !playerTanks)
      return {
        available: false,
        rows: rows,
        note: 'Нет эталонных значений — процентиль не считается.',
      };
    // JC3-230: канонический ID с обеих сторон ('049' == 49), дубль
    // канонического ID — одна строка, не две.
    var avgById = new Map();
    var avgConflict = new Set(); // П25CK-PK05: конфликт дублей эталона исключает строку (класс FK08)
    oKeys(averagesByTank).forEach((k) => {
      var cid = canonId(k);
      if (cid == null) return;
      if (!avgById.has(cid)) avgById.set(cid, averagesByTank[k]);
      else if (jStr(avgById.get(cid)) !== jStr(averagesByTank[k])) avgConflict.add(cid);
    });
    // Конфликт дублей игрока по каноническому id — карантин строки,
    // как конфликт дублей эталона: свежая запись не угадывается.
    var playerById = new Map();
    var playerConflict = new Set();
    oKeys(playerTanks).forEach((k) => {
      var cidP = canonId(k);
      if (cidP == null) return;
      if (!playerById.has(cidP)) playerById.set(cidP, playerTanks[k]);
      else if (jStr(playerById.get(cidP)) !== jStr(playerTanks[k])) playerConflict.add(cidP);
    });
    var seenPct = new Set();
    for (var id in playerTanks) {
      if (!hasOwn(playerTanks, id)) continue;
      // AV31: tankId — только положительное целое, эталон — только
      // физически возможный (expDmg>0, expWr 0..100, sigma>0).
      var cid2 = canonId(id);
      if (cid2 == null) continue;
      var t = playerTanks[id] || {};
      var b = t.battles;
      // LO08-230: бои/победы/урон — целые счётчики; wins=5.5 не факт.
      if (!intIn(b, 10, 1e6)) continue;
      if (avgConflict.has(cid2) || playerConflict.has(cid2)) continue;
      var a = avgById.get(cid2);
      if (!isObj(a)) continue;
      // Полы эталона как в WN8: средний урон от 100, средний винрейт
      // 20..80%, разброс винрейта от 0,5 п.п. — невозможный эталон
      // не даёт процентиль 99 обычному танку.
      var expDmgOk = numIn(a.expDmg, 100, 2e4) != null && numIn(a.sigmaDmg, 1, 2e4) != null;
      var expWrOk =
        numIn(a.expWr, 20, 80) != null &&
        numIn(a.sigmaWr, 0.5, 50) !=
          null; /* DH1926D16-ZHL08 физический кап sigma винрейта 50 п.п. */
      if (!expDmgOk && !expWrOk) continue;
      // AS-230: нет побед/урона — неизвестно, а не выдуманный
      // 0-й процентиль; невозможное (wins>battles, урон<0) — тоже.
      var avgDmg = intIn(t.damage, 0, Math.max(2e4 * b, 5e4)) ? t.damage / b : null; // ПDH0409D16-UU09 пол капа 50000, как TO01
      var wr = intIn(t.wins, 0, b) ? pct2(t.wins, b) : null;
      var wrExactVZ = intIn(t.wins, 0, b)
        ? (100 * t.wins) / b
        : null; /* ПDH0544D16-VZ04 точный винрейт в процентиль, pct2 только показ */
      var pDmg =
        avgDmg == null || !expDmgOk ? null : percentileApprox(avgDmg, a.expDmg, a.sigmaDmg, b);
      var pWr =
        wrExactVZ == null || !expWrOk
          ? null
          : percentileApprox(wrExactVZ, a.expWr, a.sigmaWr, b); /* ПDH0544D16-VZ04 */
      if ((!pDmg && !pWr) || seenOnce(seenPct, cid2)) continue;
      rows.push({
        tankId: cid2,
        battles: b,
        winrate: wr,
        avgDamage: avgDmg == null ? null : mRound(avgDmg),
        expDamage: expDmgOk ? a.expDmg : null,
        expWinrate: expWrOk ? a.expWr : null,
        percentileDamage: pDmg ? pDmg.percentile : null,
        zDamage: pDmg ? pDmg.z : null,
        percentileWinrate: pWr ? pWr.percentile : null,
        zWinrate: pWr ? pWr.z : null,
        estimated: a.estimated === true, // П28LO28 LU02
        _zExactVZ: Math.max(
          pDmg && expDmgOk ? (avgDmg - a.expDmg) / a.sigmaDmg : -Infinity,
          pWr && expWrOk ? (wrExactVZ - a.expWr) / a.sigmaWr : -Infinity,
        ) /* ПDH0544D16-VZ04 точный z внутри целого процентиля */,
      });
    }
    // ПLS16-230: сортировка по лучшему из процентилей, не только damage.
    var pctScore = (r) =>
      mMax(
        r.percentileDamage == null ? -1 : r.percentileDamage,
        r.percentileWinrate == null ? -1 : r.percentileWinrate,
      );
    rows.sort(
      (x, y) =>
        pctScore(y) - pctScore(x) ||
        y._zExactVZ - x._zExactVZ ||
        y.battles - x.battles ||
        ((x, y) => {
          const s = (v) => {
            const t =
              typeof v === 'bigint'
                ? v.toString()
                : typeof v === 'number' && Number.isInteger(v)
                  ? BigInt(v).toString()
                  : typeof v === 'string'
                    ? v.trim()
                    : '';
            return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
          };
          const sx = s(x),
            sy = s(y);
          return sx === sy
            ? 0
            : !sx
              ? 1
              : !sy
                ? -1
                : sx.length !== sy.length
                  ? sx.length - sy.length
                  : sx < sy
                    ? -1
                    : 1;
        })(x.tankId, y.tankId),
    );
    rows.forEach((r) => {
      delete r._zExactVZ;
    }); /* П30UM05 + ПDH0544D16-VZ04 точный z раньше боёв */
    return { available: rows.length > 0, rows, note: NO_DATA.percentileApprox };
  }
  // ---------- П.1: динамика винрейта по танкам (импульс) ----------
  // snapshots: { 'YYYY-MM-DD': { tankId: { b, w, d } } } — суточные итоги
  // tanks/stats. КАЧЕСТВО: нужен снимок на/перед целевой датой И свежий
  // снимок; один снимок = нет динамики (нельзя выдумать «начало»).
  // Порог: дельта >= minBattles (по умолч. 5). ПРЕЗ-230 (U05): без кэша-сигнатуры — она
  // сканировала все 700×400 записей на каждый getState (~117 мс),
  // дороже самого расчёта: collectState обратным сканом останавливается
  // на полном дне / когда все танки собраны (окна 7/30 дн.). Правка
  // снимка на месте видна сразу (AS26), устареть нечему.
  function computeTankMomentum(snapshots, opts) {
    opts = opts || {};
    // AV29: days — число или список целых окон 1..3650 без дублей;
    // мусор не роняет join/shift. minBattles — положительное целое.
    var rawDays = isArr(opts.days) ? opts.days : opts.days != null ? [opts.days] : [7, 30];
    var daysList = [];
    rawDays.forEach((d) => {
      if (intIn(d, 1, 3650) && !daysList.includes(d)) daysList.push(d);
    });
    if (!daysList.length) daysList = [7, 30];
    var minBattles = intIn(opts.minBattles, 1, 1e5) ? opts.minBattles : 5;
    var out = { available: false, windows: {}, note: '' };
    var fmtDaysZLV0144 = (n) => Number(n).toLocaleString('ru-RU'); // ПDH0144D17-ZLV03 возраст/span/окно с группировкой тысяч
    // AS-230: мусорные ключи дат не роняют расчёт. ПРЕЗ-230: валидация
    // арифметикой календаря, без new Date+toISOString на каждую дату.
    /* П26EH-UR01: граница приёма — игровой день пользователя, как
       возраст ниже; завтрашний снимок в динамику не входит и
       отрицательный возраст не публикуется. */
    var __gd = new Date(nowMs());
    if (__gd.getHours() < 5) __gd.setDate(__gd.getDate() - 1);
    var maxDate = ymdLocal(__gd);
    var dates = oKeys(snapshots || {})
      .filter((d) => d <= maxDate && isValidDay(d))
      .sort();
    var noWindow = (baseDate, latestDate, note, spanDays) => {
      var w = { available: false, rows: [], baseDate, latestDate, note };
      if (spanDays != null) w.spanDays = spanDays;
      return w;
    };
    if (dates.length < 2) {
      daysList.forEach((days) => {
        out.windows[days] = noWindow(null, dates[0] || null, 'Нет двух снимков не из будущего.');
      });
      out.note =
        'Нужно минимум два суточных снимка танков — динамика начнёт копиться со дня установки. Снимков пока: ' +
        fmtDaysZLV0144(dates.length) +
        '.';
      return out;
    }
    var latestDate = dates[dates.length - 1];
    function snapOnOrBefore(target) {
      var best = null;
      for (var i = 0; i < dates.length; i++) {
        if (dates[i] <= target) best = dates[i];
        else break;
      }
      return best;
    }
    function shift(dateStr, days) {
      var d = noon(dateStr);
      d.setUTCDate(d.getUTCDate() - days);
      return ymd(d);
    }
    // ПСКАЛ1/5-230: снимки — delta, состояние carry-forward собирается
    // ОБРАТНЫМ сбором от целевой даты: последний вход каждого танка;
    // полный день (все собранные id на месте) останавливает скан.
    var baseDateByDays = {};
    daysList.forEach((days) => {
      baseDateByDays[days] = snapOnOrBefore(shift(latestDate, days));
    });
    function collectState(target, onlyIds, floorExclusive) {
      // AV30/GB19-230: Map (__proto__ цел), '049' и '49' — один танк.
      var state = new Map();
      var need = onlyIds ? onlyIds.size : 0;
      // U05-230: один обратный проход без массивов пар (было ~45-52 мс на 400x700); собранный танк пропускается по сырому ключу.
      for (var i = dates.length - 1; i >= 0; i--) {
        if (dates[i] > target) continue;
        if (floorExclusive && dates[i] <= floorExclusive) break;
        var dayObj = snapshots[dates[i]];
        if (!dayObj || typeof dayObj !== 'object') continue;
        var ids = oKeys(dayObj);
        for (var j = 0; j < ids.length; j++) {
          var rawId = ids[j];
          if (state.has(rawId)) continue;
          // ПLS18-230: id вне safe-int не сливаются в один танк 'null'.
          var nid = normTankId(rawId);
          if (nid == null) continue;
          var id = str(nid);
          if (state.has(id) || (onlyIds && !onlyIds.has(id))) continue;
          state.set(id, dayObj[rawId]);
        }
        // KY14-230: раннего стопа нет (carry-forward из ранних дней).
        if (onlyIds && state.size >= need) break;
      }
      return state;
    }
    // U05-230: танк с входом не позже базы окна имеет db=0 и строки не даёт; latest — только после ранней валидной базы (~31 день вместо 400).
    var latestFloor = null;
    for (var di = 0; di < daysList.length; di++) {
      var bd = baseDateByDays[daysList[di]];
      if (
        bd &&
        bd !== latestDate &&
        mRound((noon(latestDate) - noon(bd)) / 864e5) <= daysList[di] * 1.5
      )
        if (!latestFloor || bd < latestFloor) latestFloor = bd;
    }
    var latest = latestFloor ? collectState(latestDate, null, latestFloor) : new Map();
    var stateByDate = {};
    function stateOnOrBefore(target) {
      if (!stateByDate[target]) stateByDate[target] = collectState(target, new Set(latest.keys()));
      return stateByDate[target];
    }
    daysList.forEach((days) => {
      var baseDate = baseDateByDays[days];
      // ПРЕНД-C7: фактический span окна. База старше окна×1.5 — это не
      // «7 дн», а другая динамика: честный отказ с фактическим span.
      var spanDays = baseDate ? mRound((noon(latestDate) - noon(baseDate)) / 864e5) : null;
      if (baseDate && baseDate !== latestDate && spanDays > days * 1.5) {
        // П28KQ28-KV02: span база..latest — не возраст базы. Подпись
        // называет span как span, а возраст базы считает от игрового
        // дня (maxDate), иначе двухлетняя база зовётся «20 дн. назад».
        const baseAgeDays = mRound((noon(maxDate) - noon(baseDate)) / 864e5);
        out.windows[days] = noWindow(
          baseDate,
          latestDate,
          'Ближайший снимок для окна ' +
            fmtDaysZLV0144(days) +
            ' дн. — от ' +
            fmtDateRuXB(baseDate) +
            ' (фактически за ' +
            fmtDaysZLV0144(spanDays) +
            ' дн. до последнего снимка от ' +
            fmtDateRuXB(latestDate) +
            (baseAgeDays > spanDays
              ? '; база — ' + fmtDaysZLV0144(baseAgeDays) + ' дн. назад'
              : '') +
            '): называть это динамикой за ' +
            fmtDaysZLV0144(days) +
            ' дн. нельзя.',
          spanDays,
        );
        return;
      }
      if (!baseDate || baseDate === latestDate) {
        out.windows[days] = noWindow(
          baseDate,
          latestDate,
          'Нет снимка на ' +
            fmtDaysZLV0144(days) +
            ' дн. назад — динамика за этот период появится, когда снимкам исполнится ' +
            fmtDaysZLV0144(days) +
            ' дней.',
        );
        return;
      }
      var base = stateOnOrBefore(baseDate);
      var rows = [];
      var rejectedUU = false; // ПDH0409D16-UU09 дельта была, но снимок бит — подпись не врёт про бои
      latest.forEach((curRaw, id) => {
        var cur = isObj(curRaw) ? curRaw : {};
        var prevRaw = base.get(id);
        if (!isObj(prevRaw)) return; // COREB01-230: нет базы — lifetime не период
        var prev = prevRaw;
        // FE11: счётчики снимков целые — 10.5 боя не динамика.
        if (![cur.b, prev.b, cur.w, prev.w, cur.d, prev.d].every((v) => isInt(v))) return;
        if (cur.b < 0 || prev.b < 0) return;
        var db = (cur.b || 0) - (prev.b || 0);
        if (db < minBattles) return; // мало боёв за период — шум, не показываем
        if (cur.w < 0 || prev.w < 0 || cur.d < 0 || prev.d < 0) return;
        // ПDHW2-230: невозможная дельта (побед больше, чем боёв периода,
        // или откат счётчиков) — строка отбрасывается, не clamp до 100%.
        if (cur.w > cur.b || prev.w > prev.b) {
          rejectedUU = true;
          return;
        } // ПDH0409D16-UU09
        var dw = cur.w - prev.w;
        var dd = cur.d - prev.d;
        if (dw < 0 || dw > db || dd < 0) {
          rejectedUU = true;
          return;
        } // ПDH0409D16-UU09
        // ПCU-230: суммарный урон выше физического капа — битый снимок.
        if (dd > Math.max(2e4 * db, 5e4)) {
          rejectedUU = true;
          return;
        } // ПDH0409D16-UU09 пол 50000, как TO01
        if (prev.b > 0 && prev.d > Math.max(2e4 * prev.b, 5e4)) {
          rejectedUU = true;
          return;
        }
        if (cur.b > 0 && cur.d > Math.max(2e4 * cur.b, 5e4)) {
          rejectedUU = true;
          return;
        }
        var wrNow = pct2(cur.w || 0, cur.b || 0),
          wrBefore = pct2(prev.w || 0, prev.b || 0);
        var wrDeltaExactVZ =
          cur.b > 0 && prev.b > 0
            ? (100 * cur.w) / cur.b - (100 * prev.w) / prev.b
            : null; /* ПDH0544D16-VZ05 точная дельта долей для сортировки */
        rows.push({
          tankId: /^\d+$/.test(id) ? num(id) : id,
          battles: db,
          wins: dw,
          winrate: pct2(dw, db),
          avgDamage: mRound(dd / db),
          winrateDelta: wrNow != null && wrBefore != null ? round(wrNow - wrBefore, 2) : null,
          _deltaExactVZ: wrDeltaExactVZ /* ПDH0544D16-VZ05 */,
          avgDamageDelta:
            (prev.b || 0) > 0 ? mRound(dd / db - (prev.d || 0) / (prev.b || 0)) : null,
        });
      });
      var deltaOr = (r) =>
        r._deltaExactVZ == null
          ? -999
          : r._deltaExactVZ; /* ПDH0544D16-VZ05 сортировка по точной дельте, округление только показ */
      // ПDH0206D16-TO05: ничья дельты — бои периода, затем tankId (не день снимка).
      rows.sort(
        (a, b) =>
          deltaOr(b) - deltaOr(a) ||
          b.battles - a.battles ||
          ((x, y) => {
            const s = (v) => {
              const t =
                typeof v === 'bigint'
                  ? v.toString()
                  : typeof v === 'number' && Number.isInteger(v)
                    ? BigInt(v).toString()
                    : typeof v === 'string'
                      ? v.trim()
                      : '';
              return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
            };
            const sx = s(x),
              sy = s(y);
            return sx === sy
              ? 0
              : !sx
                ? 1
                : !sy
                  ? -1
                  : sx.length !== sy.length
                    ? sx.length - sy.length
                    : sx < sy
                      ? -1
                      : 1;
          })(a.tankId, b.tankId),
      );
      rows.forEach((r) => {
        delete r._deltaExactVZ;
      }); /* ПDH0544D16-VZ05 */
      // HN16-230: кап строк окна — 20k танков не раздувают payload getState.
      var totalRows = rows.length;
      if (rows.length > 1e3) rows = rows.slice(0, 1e3);
      // DH-D2: снимок старше окна — история на latestDate, не текущая динамика.
      var __nowD = new Date(nowMs());
      if (__nowD.getHours() < 5) __nowD.setDate(__nowD.getDate() - 1); // AH8: игровой день 05:00
      var ageDays = Math.round((noon(ymdLocal(__nowD)) - noon(latestDate)) / 864e5);
      var stale = ageDays > days;
      // biome-ignore format: уплотнено (лимит ядра ≤550 строк)
      out.windows[days] = { available: rows.length > 0, stale, ageDays, rows, baseDate, latestDate, spanDays, totalRows, truncated: totalRows > rows.length,
        note: stale ? 'Снимки устарели: последний от ' + fmtDateRuXB(latestDate) + ' (' + fmtDaysZLV0144(ageDays) + ' дн. назад) — динамика показана на эту дату, а не текущая.'
          : rows.length ? (spanDays !== days ? 'Фактически за ' + fmtDaysZLV0144(spanDays) + ' дн. (снимок от ' + fmtDateRuXB(baseDate) + ').' : '')
          : rejectedUU ? 'За ' + fmtDaysZLV0144(days) + ' дн. динамика не показана: снимки танков противоречивы или биты.' : 'За ' + fmtDaysZLV0144(days) + ' дн. ни один танк не набрал ' + fmtDaysZLV0144(minBattles) + ' ' + pluralRu(minBattles, 'бой', 'боя', 'боёв') + '.' }; // FP05-230
      if (rows.length) out.available = true;
    });
    return out;
  }
  // ---------- П.3: карты и режимы — только из реплеев ----------
  // replays: записи ленты replay-feed { map, mode, result, damage }.
  // КАЧЕСТВО: винрейт показываем только при >= 3 боёв в группе; при 1–2
  // боях — только число боёв (винрейт 0/50/100% на 1 бое — враньё).
  // biome-ignore format: уплотнено (лимит ядра ≤550 строк)
  function groupStats(list, keyFn) {
    var g = new Map(); // ПРЕНД-C7: '__proto__'/'constructor' не ломают группировку
    arrOrEmpty(list).forEach((r) => {
      if (!isObj(r)) return;
      var display = cleanReplayName(keyFn(r));
      // CA03/CA04-230: регистр и ё/е — одна группа (показ — первая форма);
      // заглушки неизвестной карты/режима и не-строки («—») — не группа.
      var k = display.normalize('NFC').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' '); // ПDH1939D16-ZHO03 разложенная форма имени — та же группа, что composed
      if (['—', '-', 'unknown', 'неизвестная карта', 'неизвестный режим', 'неизвестно', 'null', 'undefined', 'n/a'].includes(k)) return;
      if (!g.has(k)) g.set(k, Object.assign({ name: display }, newBucket()));
      else { var grpVZ = g.get(k); var curYoVZ = /[ёЁ]/.test(grpVZ.name); var newYoVZ = /[ёЁ]/.test(display); if ((newYoVZ && !curYoVZ) || (newYoVZ === curYoVZ && display < grpVZ.name)) grpVZ.name = display; } /* ПDH0544D16-VZ08 детерминированный представитель имени группы ё/е и регистра */
      addBattle(g.get(k), r);
    });
    var rows = arrFrom(g.values()).map(({ name, battles, wins, knownBattles, damage, damageBattles }) => ({
      name, battles, wins, winrate: knownBattles >= 3 ? pct2(wins, knownBattles) : null,
      avgDamage: damageBattles ? mRound(damage / damageBattles) : null, damageBattles,
    }));
    rows.sort((a, b) => b.battles - a.battles || a.name.localeCompare(b.name, 'ru', { numeric: true }));
    return rows.slice(0, 1000); // ПLS19-230: кап групп payload'а
  }
  // biome-ignore format: уплотнено (лимит ядра ≤550 строк)
  var isBadRowRV = /* П29RV29-RV01/RV02/RV06 неизвестная комната/аномальный/будущий бой — не обычный бой карт/режимов */ (r) => { var n = (k) => { var v = r[k]; return typeof v === 'number' && Number.isFinite(v) ? v : isStr(v) && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()) ? Number(v.trim()) : null; }; var roomId = n('roomTypeId'); if (((r.roomTypeId != null && r.roomTypeId !== '' && roomId == null) || (roomId != null && ![0, 1, 2, 4, 5, 7, 8, 22, 23, 24, 25, 26, 54].includes(roomId)) || (isStr(r.roomType) && /^Тип \d+$/.test(r.roomType.trim())))) return true; /* ПDH0126D16-TB04 */ var t = n('ts') != null ? n('ts') : n('at'); if (t == null && isStr(r.date)) { var dm = Date.parse(r.date); t = Number.isFinite(dm) ? dm : null; } if (t != null && (t < 100000000000 ? t * 1000 : t) > Date.now() + 3600000) return true; var caps = { damage: 50000, blocked: 50000, assisted: 50000, xp: 100000, baseXp: 100000, freeXp: 100000, credits: 10000000, creditsSpent: 10000000, consumablesCost: 10000000, repairCost: 10000000, ammoCost: 10000000, shots: 10000, hits: 10000, penetrations: 10000, hitpointsLeft: 10000, hitpointsMax: 10000, frags: 14 }; for (var k of Object.keys(caps)) { if (r[k] == null) continue; var v = n(k); if (v == null || !Number.isInteger(v) || v > caps[k] || (k === 'credits' ? v < -caps[k] : v < 0)) return true; } var sh = n('shots'); var hi = n('hits'); var pe = n('penetrations'); if ((sh != null && hi != null && hi > sh) || (hi != null && pe != null && pe > hi) || (sh != null && pe != null && pe > sh)) return true; if (r.accuracy != null && (typeof r.accuracy !== 'number' || !Number.isFinite(r.accuracy) || r.accuracy < 0 || r.accuracy > 100)) return true; if (r.survived != null && typeof r.survived !== 'boolean') return true; var hp = n('hitpointsLeft'); var hm = n('hitpointsMax'); if ((r.survived === true && hp === 0) || (r.survived === false && hp != null && hp > 0) || (hp != null && hm != null && hp > hm) || (hm != null && hm <= 0)) return true; /* ПDH0126D16-TB08 */ if (r.durationSecs != null) { var dv = n('durationSecs'); if (dv == null || !Number.isInteger(dv) || dv < 1 || dv > 3600) return true; } if (n('xp') != null && n('baseXp') != null && n('xp') < n('baseXp')) return true; for (var e of [['mastery', 0, 4], ['masteryDegree', 1, 4], ['spotted', 0, 14]]) { if (r[e[0]] == null || r[e[0]] === '') continue; var mv = n(e[0]); if (mv == null || !Number.isInteger(mv) || mv < e[1] || mv > e[2]) return true; } return r.win != null && typeof r.win !== 'boolean'; };
  function computeMapModeStats(replays, accountId, region) {
    // AV32: null/строки не бои. П21REG: второй рубеж — пара номер+регион
    // (тот же номер чужого региона и без номера с чужим регионом режутся);
    // без номера и без региона — legacy свои, как ownAccountFeed.
    var ownId = accountId && typeof accountId === 'object' ? accountId.accountId ?? accountId.account_id : accountId;
    var ownRegionRaw = region ?? (accountId && typeof accountId === 'object' ? accountId.region : null);
    var canonReg = (v) => { var t = isStr(v) ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(t) ? t : null; };
    var ownRegion = canonReg(ownRegionRaw); var ownRegionBad = ownRegionRaw != null && !(isStr(ownRegionRaw) && ownRegionRaw.trim() === '') && ownRegion == null;
    var rowOwnerOk = (r) => { if (ownRegionBad) return false; var ids = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map((k) => r[k]).filter((v) => v != null && v !== ''); var regs = ['region', 'ownerRegion', 'owner_region'].map((k) => r[k]).filter((v) => v != null && !(isStr(v) && v.trim() === '')); var rc = regs.map(canonReg); if (rc.some((c) => c == null) || new Set(rc).size > 1) return false; if (rc.length && ownRegion && rc[0] !== ownRegion) return false; if (ownId == null || ownId === '' || !ids.length) return true; var co = canonId(ownId); return co != null && ids.every((v) => canonId(v) === co); };
    var seenBattle = new Set();
    // П26DX-230 (TK05): конфликтный дубль arenaId исключается целиком.
    var conflictArena = new Set();
    var sigArena = new Map();
    var arenaKeyYB = (r) => {
      var reg = isStr(r.region) ? r.region.trim().toLowerCase() : '';
      if (reg === 'com') reg = 'na';
      return (
        canonId(r.arenaId) +
        '|' +
        (canonId(r.accountId) ?? '') +
        '|' +
        (['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */
          .includes(reg)
          ? reg
          : '')
      );
    }; // ПDH0759D16-YB06 тройка arena+account+регион
    arrOrEmpty(replays)
      .filter(isObj)
      .forEach((r) => {
        var c = canonId(r.arenaId) == null ? null : arenaKeyYB(r);
        if (c == null) return;
        var sg = { res: normResult(r) };
        for (var f of [
          'damage',
          'xp',
          'frags',
          'credits',
          'shots',
          'hits',
          'penetrations',
          'assisted',
          'blocked',
          'durationSecs',
          'baseXp',
          'freeXp',
        ]) {
          var fv = r[f];
          sg[f] =
            typeof fv === 'number' && Number.isFinite(fv)
              ? fv
              : isStr(fv) && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(fv.trim())
                ? Number(fv.trim().replace(',', '.'))
                : null; /* DH0026D17-ZKY01 */
        }
        sg.tank = canonId(r.tankId);
        sg.acc = canonId(r.accountId);
        sg.surv = typeof r.survived === 'boolean' ? r.survived : null;
        var prevSg = sigArena.get(c); // П27GR-XO01/XO05 + П29RV29-RV03 конфликт по любому известному факту
        if (
          prevSg &&
          ((prevSg.res && sg.res && prevSg.res !== sg.res) ||
            [
              'damage',
              'xp',
              'frags',
              'credits',
              'shots',
              'hits',
              'penetrations',
              'assisted',
              'blocked',
              'durationSecs',
              'baseXp',
              'freeXp',
              'tank',
              'acc',
              'surv',
            ].some((f) => prevSg[f] != null && sg[f] != null && prevSg[f] !== sg[f]))
        )
          conflictArena.add(c);
        else if (!prevSg) sigArena.set(c, sg);
        else {
          for (var f2 of Object.keys(sg)) if (prevSg[f2] == null) prevSg[f2] = sg[f2];
        }
      });
    var list = arrOrEmpty(replays)
      .filter(isObj)
      .filter((r) => {
        var c = canonId(r.arenaId) == null ? null : arenaKeyYB(r);
        return c == null || !conflictArena.has(c);
      }) // ПDH0759D16-YB06
      .filter(rowOwnerOk) // П21REG пара номер+регион, '0123'==123
      // CA01-230: тренировка — не бой статистики карт, как isTraining.
      .filter(
        (r) =>
          num(r.roomTypeId) !== 2 &&
          !/(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(
            isStr(r.roomType) ? r.roomType : '',
          ) &&
          !/(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(
            isStr(r.mode) ? r.mode : '',
          ),
      )
      .filter((r) => !isBadRowRV(r)) /* П29RV29-RV01/RV02/RV06 */
      // GD14/CA02-230: копия боя — один бой; проекция main несёт arenaId/at/ts,
      // законные бои различимы, без идентичности точный кортеж — копия в ленте.
      .filter((r) => {
        var arenaCanon = canonId(r.arenaId); // LO06-230: '01' == 1
        var arenaOk =
          arenaCanon != null ||
          (isStr(r.arenaId) && r.arenaId.trim() !== '' && r.arenaId.trim() !== '0');
        var key = arenaOk
          ? 'a:' +
            (arenaCanon != null
              ? arenaKeyYB(r)
              : str(r.arenaId).trim() + '|' + (canonId(r.accountId) ?? '')) // ПDH0759D16-YB06
          : r.at != null || r.ts != null
            ? 't:' +
              JSON.stringify([
                r.at != null ? r.at : r.ts,
                r.map,
                r.mode,
                normResult(r),
                dmgVal(r.damage),
              ])
            : 'x:' +
              JSON.stringify([
                r.map,
                r.mode,
                normResult(r),
                dmgVal(r.damage),
                r.tankId,
                r.tankName,
                r.date,
                canonId(r.accountId) ?? r.accountId,
                r.roomTypeId,
              ]); // П27GR-XO05/XO12
        return !seenOnce(seenBattle, key); // KY15-230: JSON-ключ без коллизий
      });
    if (!list.length)
      return {
        available: false,
        maps: [],
        modes: [],
        battles: 0,
        note: NO_DATA.mapsModesWg + NO_REPLAYS,
      };
    var maps = groupStats(list, (r) => r.map);
    var modes = groupStats(list, (r) => r.mode);
    return {
      available: true,
      battles: list.length,
      maps: maps,
      modes: modes,
      truncated: maps.length >= 1000 || modes.length >= 1000,
      note: ONLY_REPLAYS + ' (' + list.length + '). Винрейт — от 3 боёв на карте/в режиме.',
    };
  }
  // biome-ignore format: экспорт уплотнён (лимит ≤550).
  return {
    isArr, isSafeInt, oKeys, mRound, mMax, mMin, jStr, jParse, str, num, nowMs, fin, arrFrom,
    dateMs, noon, intIn, MIN_BATTLE_MS, RESULTS, seenOnce, NO_REPLAYS, ONLY_REPLAYS, TANK_HASH, normResult, dmgVal,
    NO_DATA, UPDATE_2_0, isNum, boolLike, canonId, pluralRu, round, numIn, dmgOk, isStr,
    tierOrNull, ymd, ymdLocal, isValidDay, /* DH0859D16-ZP03 sweep */ arrOrEmpty, isObj, addBattle, newBucket, cleanReplayName,
    normTankId, pct2, normalCdf, percentileApprox, percentileForTanks, computeTankMomentum,
    computeMapModeStats,
  };
});
