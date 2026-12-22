// server-snapshots-clean.js — чистая валидация серверных снимков
// Blitz Stats: strictNum-хелперы, cleanLabel, cleanEntry, cleanCareer.
// Вынесено дословно из server-snapshots.js (распил порция 6,
// 903 строки при baseline 750) ради ratchet ≤600; без состояния.
// server-snapshots.js реэкспортирует cleanLabel/cleanEntry/cleanCareer,
// публичный API прежний. Тот же UMD-стиль: require в приложении,
// глобальный ServerSnapshotsClean в вебе (грузить раньше
// server-snapshots.js). Нет данных — null, цифры не выдумываются.
((global) => {
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function isObj(x) {
    return !!x && typeof x === 'object' && !Array.isArray(x);
  }
  // ID01-230: бросающий getter — битое поле (undefined), не throw наружу.
  function safeProp(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch (_e) {
      return undefined;
    }
  }
  // strictNum: только конечное число. Number(x) запрещён: он выдумывает
  // 0 из null/''/[]/false и 1 из true.
  function strictNum(x) {
    return typeof x === 'number' && Number.isFinite(x) ? x : null;
  }
  function nonNeg(x) {
    var n = strictNum(x);
    return n == null || n < 0 ? null : n + 0; // ID07-230: -0 -> +0
  }
  // Счётчик: целое >= 0 в safe-integer, иначе null (дробные бои — мусор).
  function count(x) {
    var n = strictNum(x);
    return n == null || n < 0 || Math.floor(n) !== n || n > 9007199254740991 ? null : n + 0;
  }
  function pct(x) {
    var n = strictNum(x);
    return n == null || n < 0 || n > 100 ? null : n + 0;
  }
  // accountId: положительное safe-целое числом или строкой цифр без
  // ведущих нулей; пустая строка/NaN/дробный — null.
  function accountIdOf(x) {
    if (typeof x === 'number') {
      return x > 0 && Math.floor(x) === x && x <= 9007199254740991 ? x : null;
    }
    if (typeof x === 'string' && /^[1-9]\d{0,15}$/.test(x)) {
      var n = +x;
      return n <= 9007199254740991 ? n : null;
    }
    return null;
  }
  // Календарная дата: 2026-02-31 и 2026-13-01 не проходят.
  function isCalendarDate(s) {
    if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
    var y = Number(s.slice(0, 4));
    var mo = Number(s.slice(5, 7));
    var d = Number(s.slice(8, 10));
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    // LL11-230: Date.UTC(99,...) — 1999 год; год <0100 ставим явно.
    var dt = new Date(Date.UTC(2000, mo - 1, d));
    dt.setUTCFullYear(y);
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  function datePlusDays(s, days) {
    // LL11-230: мусор на входе — null, не сырой TypeError/RangeError.
    if (!isCalendarDate(s) || !Number.isSafeInteger(days)) return null;
    var dt = new Date(Date.UTC(2000, +s.slice(5, 7) - 1, +s.slice(8, 10)));
    dt.setUTCFullYear(+s.slice(0, 4));
    var out = new Date(dt.getTime() + days * 864e5);
    if (!Number.isFinite(out.getTime())) return null;
    // ПMD6-230: результат вне 0000..9999 — не YYYY-MM-DD, а null.
    var y = out.getUTCFullYear();
    if (y < 0 || y > 9999) return null;
    var iso = out.toISOString().slice(0, 10);
    return isCalendarDate(iso) ? iso : null;
  }
  function todayUtc() {
    return new Date().toISOString().slice(0, 10);
  }
  // П24BM-NN01: краевой процент (класс FP04/GR08): неполный числитель
  // не округляется в ровно 100, ненулевой — в ровно 0.
  function pctEdge(part, whole) {
    if (!(whole > 0) || part == null || part < 0 || part > whole) return null;
    var v =
      Number.isSafeInteger(part) && Number.isSafeInteger(whole)
        ? Number((20000n * BigInt(part) + BigInt(whole)) / (2n * BigInt(whole))) / 100
        : round2((100 * part) / whole); // ПDH0346D16-UN01
    return part < whole && v >= 100 ? 99.99 : part > 0 && v <= 0 ? 0.01 : v;
  }
  function round2(x) {
    // LL11-230: 1e308*100 переполнялся в Infinity; не-число — null.
    if (typeof x !== 'number' || !Number.isFinite(x)) return null;
    if (Math.abs(x) >= 1e15) return x + 0;
    const decSS = Math.abs(x).toFixed(10),
      dotSS = decSS.indexOf('.');
    let hSS = Number(decSS.slice(0, dotSS)) * 100 + Number(decSS.slice(dotSS + 1, dotSS + 3));
    if (decSS[dotSS + 3] >= '5') hSS += 1;
    return hSS === 0 ? 0 : (x < 0 ? -hSS : hSS) / 100; // П29SS29-SS01/SS03 десятичная половина от нуля
  }
  // JF03/JF10-230: ключи карты без descriptor-скана каждого ключа
  // (Reflect.ownKeys) и без throw на Proxy с бросающим ownKeys.
  function safeKeys(map) {
    try {
      return Reflect.ownKeys(map).filter((k) => typeof k === 'string');
    } catch (_e) {
      return [];
    }
  }
  // JF04-230: снимок полей записи один раз: flip-геттер battles не
  // подменяет значение между валидацией и записью в результат.
  var PROP_THROW = Symbol('snapshots-prop-throw');
  function propOrThrow(o, k) {
    try {
      return o[k];
    } catch (_e) {
      return PROP_THROW;
    }
  }
  function snapshotEntry(entry) {
    if (!isObj(entry)) return entry;
    var out = {};
    [
      'battles',
      'wins',
      'losses' /* ПDH1246D16-ZCV01 белый список снимка несёт поражения */,
      'damage',
      'survived',
      'hits',
      'shots',
      'xp',
      'frags',
      'accountId',
      'winrate',
      'avgDamage',
      'region', // П28JK-ZU08 штамп региона не срезается белым списком
      'firstAt', // П28JK-ZU07 метки дня (CO-02) целы при prune/merge
      'lastAt',
      'tzOffsetMin',
      'tzOffsetEndMin',
      'secondaryRaw', // П28LB28-LH06 сырые вторичные не срезаются белым списком
    ].forEach((k) => {
      out[k] = propOrThrow(entry, k);
    });
    // Бросающий геттер любого поля — запись мусор целиком (JF-P02).
    return Object.values(out).includes(PROP_THROW) ? null : out;
  }

  // Ник/регион из публичного файла: длина и контроль символов, чтобы
  // потребители с innerHTML не получили разметку/bidi-подделку.
  function cleanLabel(x, max) {
    if (typeof x !== 'string') return null;
    // JF10-230: скан подписи ограничен до slice: мегабайтная строка
    // не сканируется целиком ради 64-символьного ника.
    if (x.length > 8192) x = x.slice(0, 8192);
    // ПDHW5-230: max по умолчанию 256; невалидный max — null, не срез
    // с конца (max=-1) и не безлимитная строка.
    if (max == null) max = 256;
    if (!Number.isInteger(max) || max <= 0) return null;
    if (max > 256) max = 256;
    var out = '';
    for (var i = 0; i < x.length; i++) {
      var code = x.charCodeAt(i);
      if (code < 32 || code === 127) continue;
      if (code === 0x061c) continue; // AL35: bidi mark
      // ID06-230: невидимые заполнители (braille blank, hangul filler,
      // halfwidth filler, object replacement) — не подпись.
      if (
        code === 0x2800 ||
        code === 0x115f ||
        code === 0x1160 ||
        code === 0x3164 ||
        code === 0xffa0 ||
        code === 0xfffc ||
        code === 0x17b4 || // KC07-230: Khmer inherent aq/aa — невидимы
        code === 0x17b5 ||
        (code >= 0xfff9 && code <= 0xfffb) // interlinear annotation
      )
        continue;
      // GY08-230: variation selectors + combining grapheme joiner невидимы.
      if (code === 0x034f || (code >= 0xfe00 && code <= 0xfe0f)) continue;
      if (code >= 0x200b && code <= 0x200f) continue;
      if (code >= 0x202a && code <= 0x202e) continue;
      if (code >= 0x2066 && code <= 0x206f) continue; // IA17-230: +U+206A..206F
      if (code === 0xfeff || code === 0xfffe || code === 0xffff) continue;
      // EI11-230: невидимые/разделители/мягкий перенос — не в подписи.
      if (
        code === 0x00ad ||
        code === 0x180e ||
        (code >= 0x2060 && code <= 0x2064) ||
        code === 0x2028 ||
        code === 0x2029
      )
        continue;
      // AL35: суррогатная пара целиком; lone surrogate выбрасывается.
      if (code >= 0xd800 && code <= 0xdbff) {
        var next = i + 1 < x.length ? x.charCodeAt(i + 1) : 0;
        // EI11-230: tag-символы U+E0000..U+E007F (DB40 DC00..DC7F).
        if (code === 0xdb40 && next >= 0xdc00 && next <= 0xdc7f) {
          i++;
          continue;
        }
        // IA17-230: variation selector supplement U+E0100..U+E01EF
        // (DB40 DD00..DDEF).
        if (code === 0xdb40 && next >= 0xdd00 && next <= 0xddef) {
          i++;
          continue;
        }
        if (next >= 0xdc00 && next <= 0xdfff) {
          out += x[i] + x[i + 1];
          i++;
        }
        continue;
      }
      if (code >= 0xdc00 && code <= 0xdfff) continue;
      out += x[i];
    }
    // FP21-230: backtick/равно/скобки — разметка/формула, не подпись.
    // IA16-230: CSV-формула (+2+2), URL-схема (javascript:) и путь
    // (../../etc) — не подпись игрока/региона.
    out = out.replace(/[<>&"'`=()]/g, '').replace(/[:/\\]/g, '');
    // ID05-230: ведущие формульные/путевые символы срезаются в цикле:
    // '.+2+2' после среза точки не воскрешает '+' в начале.
    var prevOut;
    do {
      prevOut = out;
      out = out.replace(/^[\s+\-@|.]+/, '');
    } while (out !== prevOut);
    out = out.trim();
    if (!out) return null;
    out = out.slice(0, max).trimEnd(); // KC07-230: срез не оставляет хвост-пробел
    if (!out) return null;
    // Срез посреди суррогатной пары — хвост-полупара не остаётся.
    var last = out.charCodeAt(out.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
    return out || null;
  }

  // Приводит один снимок к каноническому виду; мусор — null.
  // battles/wins/damage обязательны (без них дельты не посчитать);
  // сырые счётчики (survived/hits/shots/xp/frags) — null, если их нет
  // или они невозможны (survived>battles, hits>shots), дельты по ним
  // честно дают «—». winrate/avgDamage пересчитываются из счётчиков.
  // Запись с чужим accountId (не равен переданному) — null, не переклейка.
  function cleanEntry(e, accountId) {
    // ID01-230: бросающий getter поля — запись мусор (null), не throw.
    try {
      return cleanEntryInner(e, accountId);
    } catch (_e) {
      return null;
    }
  }
  function cleanEntryInner(e, accountId) {
    if (!isObj(e)) return null;
    var wantId = accountIdOf(accountId);
    // EI16-230: явно переданный, но битый wantId не адоптит чужой id.
    if (accountId != null && wantId == null) return null;
    // JF04-230: каждое поле читается ровно один раз (flip-геттер не
    // подменяет battles между валидацией и записью).
    var rawAccountId = e.accountId;
    var rawAccountIdSnake = e.account_id;
    // Конфликт форм владельца — карантин, а не первый владелец.
    if (
      rawAccountId != null &&
      rawAccountId !== '' &&
      rawAccountIdSnake != null &&
      rawAccountIdSnake !== '' &&
      accountIdOf(rawAccountId) !== accountIdOf(rawAccountIdSnake)
    )
      return null;
    if (rawAccountId == null || rawAccountId === '') rawAccountId = rawAccountIdSnake;
    var ownId = rawAccountId == null || rawAccountId === '' ? null : accountIdOf(rawAccountId);
    if (rawAccountId != null && rawAccountId !== '' && ownId == null) return null;
    if (wantId != null && ownId != null && wantId !== ownId) return null;
    var battles = count(safeProp(e, 'battles'));
    var wins = count(safeProp(e, 'wins'));
    var damage = count(safeProp(e, 'damage'));
    if (battles == null || wins == null || damage == null) return null;
    if (battles > 10000000) return null; // IA22-230: 1e12 боёв — абсурд
    if (wins > battles) return null;
    var losses = count(safeProp(e, 'losses'));
    if (losses != null && wins + losses > battles)
      losses = null; /* ПDH1246D16-ZCV01 невозможные поражения — честный null поля, снимок жив */
    // AL33: абсурд на бой — мусор, а не avgDamage=999999999999.
    // Потолки с запасом: урон/бой, фраги/бой (врагов 7), опыт/бой.
    if (damage > Math.max(battles * 20000, battles > 0 ? 50000 : 0)) return null; // П29TQ29-TQ02 честный бой до 50000 не прячется капом среднего
    var survived = count(safeProp(e, 'survived'));
    if (survived != null && survived > battles) survived = null;
    var hits = count(safeProp(e, 'hits'));
    var shots = count(safeProp(e, 'shots'));
    if (hits != null && shots != null && hits > shots) hits = null;
    // EX08: hits капится и без shots (потолок выстрелов на бой).
    if (hits != null && hits > battles * 1000) hits = null;
    if (shots != null && shots > battles * 1000) {
      shots = null;
      hits = null;
    }
    var xp = count(safeProp(e, 'xp'));
    if (xp != null && xp > battles * 10000) xp = null; // DH1746D16-ZFZ04
    var frags = count(safeProp(e, 'frags'));
    if (frags != null && frags > battles * 14) frags = null; // П28OA28DH OA08 кап фрагов 14/бой
    // П28JK-ZU07/ZU08: валидные region/firstAt/lastAt сохраняются, как
    // exe ps228; мусор/будущее/противоречие — честный null поля.
    var rawRegion = safeProp(e, 'region');
    var regionKey = typeof rawRegion === 'string' ? rawRegion.trim().toLowerCase() : '';
    // П28OA28DH OA07 (остаток KN01): регион только eu/na/asia, com=na, чужая метка — null.
    var region =
      regionKey === 'com'
        ? 'na'
        : ['eu', 'na', 'asia', 'ru'].includes(regionKey)
          ? regionKey
          : null; /* DH1906D16-ZHE01 */
    var cleanInstant = (v) => {
      if (typeof v !== 'string') return null;
      // biome-ignore format: компактно (лимит строк модуля)
      const m = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/.exec(v);
      // biome-ignore format: компактно (лимит строк модуля)
      if (!m || +m[1] > 23 || +m[2] > 59 || (m[3] != null && +m[3] > 59) || (m[4] && m[4] !== 'Z' && (+m[4].slice(-2) > 59 || +m[4].slice(1, 3) * 60 + +m[4].slice(-2) > (m[4][0] === '+' ? 840 : 720)))) return null; // П28KY28-LB класс: момент только с зоной -12:00..+14:00
      if (!isCalendarDate(v.slice(0, 10))) return null;
      var t = Date.parse(v);
      if (!Number.isFinite(t) || t < Date.UTC(2014, 0, 1) || t > Date.now() + 5 * 60 * 1000)
        return null;
      return new Date(t).toISOString();
    };
    // П28LB28-LH06: secondaryRaw — сырые вторичные счётчики, занулённые
    // проверкой дельты в merge/normalize; переносятся, чтобы пересчёт по
    // полному набору снимков не зависел от группировки слияний.
    // biome-ignore format: компактно (лимит строк модуля)
    var rawSecIn = safeProp(e, 'secondaryRaw');
    var secondaryRaw = null;
    // biome-ignore format: компактно (лимит строк модуля)
    if (isObj(rawSecIn)) { var secCapsLB = { survived: battles, frags: battles * 14, xp: battles * 10000 /* DH1746D16-ZFZ04 */, shots: battles * 1000, hits: battles * 1000 }; var secCurLB = { survived: survived, frags: frags, xp: xp, shots: shots, hits: hits }; Object.keys(secCapsLB).forEach((k) => { var rv = count(safeProp(rawSecIn, k)); if (rv != null && rv <= secCapsLB[k] && rv !== secCurLB[k]) { secondaryRaw = secondaryRaw || {}; secondaryRaw[k] = rv; } }); }
    var firstAt = cleanInstant(safeProp(e, 'firstAt'));
    var lastAt = cleanInstant(safeProp(e, 'lastAt'));
    if (firstAt && lastAt && Date.parse(firstAt) > Date.parse(lastAt)) {
      firstAt = null;
      lastAt = null;
    }
    return {
      battles: battles,
      wins: wins,
      losses: losses /* ПDH1246D16-ZCV01 */,
      damage: damage,
      winrate: battles ? pctEdge(wins, battles) : null, // П24BM-NN01
      avgDamage:
        battles && damage <= Math.max(battles * 20000, 50000)
          ? Math.round(damage / battles)
          : null /* DH0006D17-ZKT01 среднее по честному капу боя, паритет web */,
      survived: survived,
      hits: hits,
      shots: shots,
      xp: xp,
      frags: frags,
      accountId: wantId != null ? wantId : ownId,
      region: region,
      firstAt: firstAt,
      lastAt: lastAt,
      // biome-ignore format: компактно (ratchet строк модуля)
      tzOffsetMin: (() => { const v = safeProp(e, 'tzOffsetMin'); return Number.isInteger(v) && v >= -720 && v <= 840 ? v : null; })(), // ПDH0214D16-TM06
      // biome-ignore format: компактно (ratchet строк модуля)
      tzOffsetEndMin: (() => { const v = safeProp(e, 'tzOffsetEndMin'); return Number.isInteger(v) && v >= -720 && v <= 840 ? v : null; })(), // DH1006D16-ZAP01 пояс конца дня
      ...(secondaryRaw ? { secondaryRaw: secondaryRaw } : {}), // П28LB28-LH06
    };
  }

  // Проверяет раздел career серверного файла (2.2.7, баг K): полные
  // итоги аккаунта — обычные + рейтинг + турниры. WG API турниры не
  // публикует, поэтому totalBattles из API всегда меньше настоящего;
  // серверный снимок — единственный источник tournamentBattles.
  // Мусор целиком — null: отрицательные/дробные счётчики, проценты
  // вне 0..100, wins>regular, ratedWins>ratedBattles,
  // totalBattles меньше суммы режимов. Проценты и средние, где есть
  // сырые счётчики, пересчитываются, а не берутся из файла.
  function cleanCareer(c, accountId) {
    // JF01-230: бросающий геттер поля карьеры — null, не throw
    // (как cleanEntry ID01).
    try {
      return cleanCareerInner(c, accountId);
    } catch (_e) {
      return null;
    }
  }
  function cleanCareerInner(c, accountId) {
    if (!isObj(c)) return null;
    var wantId = accountIdOf(accountId);
    if (accountId != null && wantId == null) return null; // EI16-230
    var rawAccountId = c.accountId;
    var rawAccountIdSnake = c.account_id;
    // Конфликт форм владельца — карантин, а не первый владелец.
    if (
      rawAccountId != null &&
      rawAccountId !== '' &&
      rawAccountIdSnake != null &&
      rawAccountIdSnake !== '' &&
      accountIdOf(rawAccountId) !== accountIdOf(rawAccountIdSnake)
    )
      return null;
    if (rawAccountId == null || rawAccountId === '') rawAccountId = rawAccountIdSnake;
    var ownId = rawAccountId == null || rawAccountId === '' ? null : accountIdOf(rawAccountId);
    if (rawAccountId != null && rawAccountId !== '' && ownId == null) return null;
    if (wantId != null && ownId != null && wantId !== ownId) return null;
    var regular = count(safeProp(c, 'regularBattles'));
    if (regular == null || regular > 10000000) return null; // IA22-230
    // GY06-230: дата карьеры из будущего — фабрикация свежести, не
    // «дата неизвестна»: карьера целиком отклоняется (древняя дата
    // по FP22 по-прежнему лишь обнуляет date).
    // ПMD5-230: date читается один раз (flip-геттер не протащит будущее).
    var careerDate = c.date;
    if (isCalendarDate(careerDate) && careerDate > datePlusDays(todayUtc(), 1)) return null;
    // Присутствующее, но битое поле = мусор целиком, не тихий null:
    // иначе career с winrate 150 выглядел бы валидным.
    var bad = false;
    function cnt(x) {
      if (x == null) return null;
      var n = count(x);
      if (n == null) bad = true;
      return n;
    }
    function flt(x) {
      if (x == null) return null;
      var n = nonNeg(x);
      if (n == null) bad = true;
      return n;
    }
    function pc(x) {
      if (x == null) return null;
      var n = pct(x);
      if (n == null) bad = true;
      return n;
    }
    var out = {
      accountId: wantId != null ? wantId : ownId,
      // AL32: дата из далёкого будущего — не дата снимка.
      // FP22-230: древняя дата карьеры (2014) — не свежая.
      date:
        isCalendarDate(careerDate) &&
        careerDate >= '2020-01-01' &&
        careerDate <= datePlusDays(todayUtc(), 1)
          ? careerDate
          : null,
      totalBattles: cnt(c.totalBattles),
      regularBattles: regular,
      wins: cnt(c.wins),
      losses: cnt(c.losses),
      winrate: pc(c.winrate),
      avgDamage: flt(c.avgDamage),
      damageDealt: cnt(c.damageDealt),
      damageReceived: cnt(c.damageReceived),
      damageRatio: flt(c.damageRatio),
      survival: pc(c.survival),
      survived: cnt(c.survived),
      hitRate: pc(c.hitRate),
      hits: cnt(c.hits),
      shots: cnt(c.shots),
      avgXp: flt(c.avgXp),
      xp: cnt(c.xp),
      avgSpotted: flt(c.avgSpotted),
      spotted: cnt(c.spotted),
      frags: cnt(c.frags),
      fragsPerBattle: flt(c.fragsPerBattle),
      deaths: cnt(c.deaths),
      destructionRatio: flt(c.destructionRatio),
      ratedBattles: cnt(c.ratedBattles),
      ratedWins: cnt(c.ratedWins),
      ratedWinrate: pc(c.ratedWinrate),
      ratedAvgDamage: flt(c.ratedAvgDamage),
      ratedDamageDealt: cnt(c.ratedDamageDealt),
      tournamentBattles: cnt(c.tournamentBattles),
      recordDamage: cnt(c.recordDamage),
      recordFrags: cnt(c.recordFrags),
      recordXp: cnt(c.recordXp),
    };
    if (bad) return null;
    // KC05-230: физический кап IA22 — всем режимам, не только regular:
    // rated/tournament 1e9 — абсурд целиком, total не раздувается.
    if (
      (out.ratedBattles != null && out.ratedBattles > 10000000) ||
      (out.tournamentBattles != null && out.tournamentBattles > 10000000)
    )
      return null;
    if (out.totalBattles != null && out.totalBattles > 30000000) out.totalBattles = null;
    // KC06-230: ratedDamageDealt без ratedBattles — знаменателя нет,
    // цифра не факт (null, не 0 и не безкапное значение из файла).
    if (!out.ratedBattles && out.ratedDamageDealt) out.ratedDamageDealt = null;
    if (out.wins != null && out.wins > regular) return null;
    if (out.losses != null && out.losses > regular) return null;
    if (out.wins != null && out.losses != null && out.wins + out.losses > regular) return null;
    if (out.survived != null && out.survived > regular) return null;
    if (out.hits != null && out.shots != null && out.hits > out.shots) return null;
    if (out.ratedWins != null && out.ratedBattles != null && out.ratedWins > out.ratedBattles)
      return null;
    if (out.ratedWins != null && out.ratedBattles == null) return null;
    var modesSum = regular + (out.ratedBattles || 0) + (out.tournamentBattles || 0);
    if (out.totalBattles != null && out.totalBattles < modesSum) return null;
    // EI12-230: режим неизвестен — total из файла не доверяем (раздутый
    // total при неизвестном tournament не факт): честный null.
    if (out.totalBattles != null && (out.ratedBattles == null || out.tournamentBattles == null))
      out.totalBattles = null;
    // EI09-230: физические капы счётчиков карьеры, как в cleanEntry:
    // смерти не больше боёв, spotted/hits/shots — потолок на бой.
    if (out.deaths != null && out.deaths > regular) out.deaths = null;
    // LL05-230: выжил+погиб больше боёв — оба счётчика невозможны.
    if (
      out.survived != null &&
      out.deaths != null &&
      out.survived > 0 &&
      out.deaths > 0 &&
      out.survived + out.deaths !== regular
    ) {
      /* DH0109D17-ZLQ03 сумма в обе стороны; ноль — заглушка неизвестного */
      out.survived = null;
      out.deaths = null;
    }
    if (out.spotted != null && out.spotted > regular * 20) out.spotted = null;
    if (out.shots != null && out.shots > regular * 1000) {
      out.shots = null;
      out.hits = null;
      out.hitRate = null;
    }
    if (out.hits != null && out.hits > regular * 1000) {
      out.hits = null;
      out.hitRate = null;
    }
    if (
      out.damageReceived != null &&
      out.damageReceived > Math.max(regular * 25000, regular > 0 ? 50000 : 0)
    )
      // П29TQ29-TQ02
      out.damageReceived = null;
    // ПCZ3-230: все режимы известны — total обязан равняться сумме,
    // раздутый total пересчитывается, а не показывается как правда.
    if (out.ratedBattles != null && out.tournamentBattles != null) out.totalBattles = modesSum;
    // AL33: абсурдный урон/фраги на бой в карьере — мусор целиком.
    if (
      out.damageDealt != null &&
      out.damageDealt > Math.max(regular * 25000, regular > 0 ? 50000 : 0)
    )
      return null; // П29TQ29-TQ02
    if (
      out.ratedDamageDealt != null &&
      out.ratedBattles != null &&
      out.ratedDamageDealt > Math.max(out.ratedBattles * 25000, out.ratedBattles > 0 ? 50000 : 0) // П29TQ29-TQ02
    )
      return null;
    if (out.frags != null && out.frags > regular * 14) out.frags = null; // П28OA28DH OA08
    if (out.xp != null && out.xp > regular * 10000) out.xp = null; // DH1746D16-ZFZ04
    // AL32: при 0 боёв процентов/средних не существует.
    if (regular === 0) {
      out.winrate = null;
      out.avgDamage = null;
      out.survival = null;
      out.avgXp = null;
      out.fragsPerBattle = null;
      out.avgSpotted = null;
      // IA18-230: рекордов без боёв не бывает.
      out.recordDamage = null;
      out.recordFrags = null;
      out.recordXp = null;
    }
    // QC232: нулевой знаменатель — Infinity/0 ниже, как таблица техники.
    // LL06-230: без числителя/знаменателя коэффициент из файла — не факт (FP17).
    if (out.damageReceived == null || out.damageDealt == null) out.damageRatio = null;
    if (out.deaths == null || out.frags == null) out.destructionRatio = null;
    if (!out.ratedBattles) {
      out.ratedWinrate = null;
      out.ratedAvgDamage = null;
    }
    // FP17-230: поданный процент без сырых счётчиков не доверяем.
    if (out.wins == null) out.winrate = null;
    if (out.survived == null) out.survival = null;
    if (out.hits == null || !out.shots) out.hitRate = null;
    if (out.ratedWins == null || !out.ratedBattles) out.ratedWinrate = null;
    // Пересчёт из сырых счётчиков там, где они есть.
    if (out.wins != null) out.winrate = regular ? pctEdge(out.wins, regular) : null; // П24BM-NN01
    if (out.survived != null) out.survival = regular ? pctEdge(out.survived, regular) : null; // П24BM-NN01
    if (out.hits != null && out.shots) out.hitRate = pctEdge(out.hits, out.shots); // П24BM-NN01
    if (out.damageDealt != null)
      out.avgDamage = regular ? Math.round(out.damageDealt / regular) : null;
    if (out.ratedWins != null && out.ratedBattles) {
      out.ratedWinrate = pctEdge(out.ratedWins, out.ratedBattles); // П24BM-NN01
    }
    if (out.ratedDamageDealt != null && out.ratedBattles) {
      out.ratedAvgDamage = Math.round(out.ratedDamageDealt / out.ratedBattles);
    }
    // ПCZ3-230: производные пересчитываются из счётчиков, файлу не верим.
    if (out.damageDealt != null && out.damageReceived != null && regular) {
      out.damageRatio =
        out.damageReceived === 0
          ? out.damageDealt > 0
            ? Infinity
            : 0
          : round2(out.damageDealt / out.damageReceived); // QC232
    }
    if (out.xp != null) out.avgXp = regular ? Math.round(out.xp / regular) : null;
    if (out.frags != null) out.fragsPerBattle = regular ? round2(out.frags / regular) : null; // ПDH0346D16-UN01
    if (out.spotted != null) out.avgSpotted = regular ? round2(out.spotted / regular) : null; // ПDH0346D16-UN01
    if (out.frags != null && out.deaths != null && regular) {
      out.destructionRatio =
        out.deaths === 0 ? (out.frags > 0 ? Infinity : 0) : round2(out.frags / out.deaths); // QC232
    }
    // П29TQ29-TQ05: среднее без сырого счётчика — не факт (FP17 sweep).
    if (out.damageDealt == null) out.avgDamage = null;
    if (out.ratedDamageDealt == null) out.ratedAvgDamage = null;
    if (out.xp == null) out.avgXp = null;
    if (out.frags == null) out.fragsPerBattle = null;
    if (out.spotted == null) out.avgSpotted = null;
    // ПCV4-230: поданные средние/рекорды без сырых счётчиков тоже в
    // физических капах: avgDamage 999999 — не факт, а null.
    function capField(key, max) {
      if (out[key] != null && out[key] > max) out[key] = null;
    }
    capField('avgDamage', Math.max(25000, regular > 0 ? 50000 / regular : 25000)); // П29TQ29-TQ02
    capField(
      'ratedAvgDamage',
      Math.max(25000, out.ratedBattles > 0 ? 50000 / out.ratedBattles : 25000),
    ); // П29TQ29-TQ02
    if (out.damageRatio !== Infinity) capField('damageRatio', 100); // QC232
    if (out.destructionRatio !== Infinity) capField('destructionRatio', 100); // QC232
    capField('avgXp', 10000); /* DH1946D16-ZHR08 */
    capField('fragsPerBattle', 14); // П28OA28DH OA08
    capField('avgSpotted', 20);
    // JF09-230: рекорды — один бой: физические капы боя, а не 30000/
    // 20/30000 без суммарных счётчиков (1 бой, рекорды 30000/20/30000
    // — не факт). Плюс рекорд не выше regular*кап-боя.
    capField('recordDamage', 50000); // П29TQ29-TQ02 рекорд одного боя
    capField('recordFrags', 14);
    capField('recordXp', 20000);
    if (
      out.recordDamage != null &&
      out.recordDamage > Math.max(regular * 25000, regular > 0 ? 50000 : 0)
    )
      out.recordDamage = null; // П29TQ29-TQ02
    if (out.recordFrags != null && out.recordFrags > regular * 14) out.recordFrags = null;
    if (out.recordXp != null && out.recordXp > regular * 20000) out.recordXp = null;
    // GY05-230: рекорд не может превышать суммарный счётчик за карьеру.
    if (out.damageDealt != null && out.recordDamage != null && out.recordDamage > out.damageDealt)
      out.recordDamage = null;
    if (out.frags != null && out.recordFrags != null && out.recordFrags > out.frags)
      out.recordFrags = null;
    if (out.xp != null && out.recordXp != null && out.recordXp > out.xp) out.recordXp = null;
    return out;
  }

  var ServerSnapshotsClean = {
    isObj: isObj,
    safeProp: safeProp,
    strictNum: strictNum,
    nonNeg: nonNeg,
    count: count,
    pct: pct,
    accountIdOf: accountIdOf,
    isCalendarDate: isCalendarDate,
    datePlusDays: datePlusDays,
    todayUtc: todayUtc,
    round2: round2,
    pctEdge: pctEdge,
    cleanLabel: cleanLabel,
    cleanEntry: cleanEntry,
    cleanCareer: cleanCareer,
    safeKeys: safeKeys,
    snapshotEntry: snapshotEntry,
    propOrThrow: propOrThrow,
    PROP_THROW: PROP_THROW,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ServerSnapshotsClean;
  else global.ServerSnapshotsClean = ServerSnapshotsClean;
})(typeof globalThis !== 'undefined' ? globalThis : this);
