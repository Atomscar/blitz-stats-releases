// session-core230.js — 2.3.0: строгие хелперы и п.110 карантин боёв из session230.js. UMD, грузится перед session230.js.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SessionCore230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function num(v) {
    // DA05-230: числовая строка счётчика — то же число, что признаёт карантин JT-230; bool/мусор — null.
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (
      typeof v !== 'string' ||
      !/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(v.trim()) ||
      /^[+-]?0*[1-9]\d*\.000$/.test(v.trim())
    )
      /* DH2146D16-ZJG06 десятичная запятая счётчика/знака */ // П28MC28-MF01 тысячная точка «10.000» неоднозначна: карантин, не 10
      return null;
    const n = Number(v.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  function count(v) {
    const n = num(v);
    return n != null && Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  // methods36-A D4: винрейт — точное half-up BigInt по счётчикам.
  function pctExact(wins, known) {
    if (!Number.isSafeInteger(wins) || !Number.isSafeInteger(known) || known <= 0) return null;
    if (wins < 0 || wins > known) return null; // LL08-230: не 150/-5%
    // biome-ignore format: компактно (лимит модуля 600 строк)
    const n = 10000n * BigInt(wins), d = BigInt(known), q = n / d;
    const v = Number((n % d) * 2n >= d ? q + 1n : q) / 100; // DH1349-HU02: неполный числитель не округляется в ровно 100/0 (класс FP04)
    return wins < known && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v;
  }
  function round(v, d) {
    if (v == null || !Number.isFinite(v)) return null;
    const dd = Math.max(-15, Math.min(15, Math.trunc(d || 0)));
    // П25DG-RO11 + П29SS29-SS03: десятичная половина от нуля по записи, не float.
    const mSS = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(Math.abs(v)));
    if (!mSS) return null;
    const digSS = (mSS[1] + (mSS[2] || '')).replace(/^0+(?=\d)/, '');
    const expSS = (mSS[3] ? Number(mSS[3]) : 0) - (mSS[2] || '').length + dd;
    if (expSS > 15) return v;
    let unitsSS;
    if (expSS >= 0) unitsSS = digSS + '0'.repeat(expSS);
    else {
      const cutSS = digSS.length + expSS;
      unitsSS = cutSS <= 0 ? (cutSS === 0 && digSS[0] >= '5' ? '1' : '0') : digSS.slice(0, cutSS);
      if (cutSS > 0 && digSS[cutSS] >= '5') unitsSS = String(BigInt(unitsSS) + 1n);
    }
    const r = Number(unitsSS) / 10 ** dd;
    return r === 0 ? 0 : v < 0 ? -r : r; // CM05 -0 -> 0
  }
  // DH1506D16-ZEM02/ZEM03: канон медали и танка в карантине дублей —
  // та же группа/транслитерация, что отпечаток OCR (KX02) и детект
  // танка (KX13): «Воин»=«Warrior», «ИС-7»=«IS-7», «Об. 704»=«Obj. 704».
  // biome-ignore format: компактные таблицы канона
  const MEDAL_GROUP_ZEM = { воин: 'warrior', воина: 'warrior', воїн: 'warrior', warrior: 'warrior', warriors: 'warrior', снайпер: 'sniper', снайпера: 'sniper', sniper: 'sniper', 'стальная стена': 'steel-wall', 'стальной стены': 'steel-wall', 'стальную стену': 'steel-wall', 'стальной стеной': 'steel-wall', 'сталева стіна': 'steel-wall', 'steel wall': 'steel-wall', 'основной калибр': 'high-caliber', 'основного калибра': 'high-caliber', 'основному калибру': 'high-caliber', 'основным калибром': 'high-caliber', 'основний калібр': 'high-caliber', 'high caliber': 'high-caliber', мастер: 'mastery', майстер: 'mastery', mastery: 'mastery', поддержка: 'support', поддержки: 'support', поддержку: 'support', підтримка: 'support', support: 'support', 'танкист-снайпер': 'tank-sniper', 'танкиста-снайпера': 'tank-sniper', 'танкіст-снайпер': 'tank-sniper', 'tank sniper': 'tank-sniper' };
  const canonMedalZEM = (m) => {
    const k = String(m == null ? '' : m)
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ');
    return MEDAL_GROUP_ZEM[k] || k;
  };
  // biome-ignore format: компактная таблица транслитерации
  const TANK_TRANSLIT_ZEM = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' };
  const canonTankZEM = (v) =>
    v
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/[а-яёіїєґ]/g, (ch) => (ch in TANK_TRANSLIT_ZEM ? TANK_TRANSLIT_ZEM[ch] : ch))
      .replace(/[\s\-._()]+/g, '')
      .replace(/^obekt(?=\d)/, 'object')
      .replace(/^ob(?=\d)/, 'obj');
  function indexedRowsEach(rows, fn) {
    // ПET1-230 (ET03): массив — не бой. HY11: бросающий getter — пропуск. KJ-230 (KJ03/KJ04): индекс; скан капится 100000. ППЕРФ230: итератор без
    // массива {r,index} на каждый бой.
    if (Array.isArray(rows)) {
      // JT-230: бросающий getter length — идём по индексам до дыры.
      let len = null;
      try {
        len = rows.length;
      } catch {
        len = null;
      }
      const cap =
        typeof len === 'number' && Number.isFinite(len) && len >= 0
          ? Math.min(len, 100000)
          : 100000;
      for (let i = 0; i < cap; i++) {
        const r = safeGet(rows, i);
        if (r === undefined && len == null) break;
        if (r && typeof r === 'object' && !Array.isArray(r)) fn(r, i);
      }
    }
  }
  function rowsOf(rows) {
    const out = [];
    indexedRowsEach(rows, (r) => out.push(r));
    return out;
  }
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  }
  function normId(v) {
    // HY03+P11: 0/'0.0'/1.5/-5 — не идентичность, '__proto__' — строка-id; 1e21 числом, '1e21' и точная строка — один бой (без float/safe).
    if (v == null || v === '') return null;
    if (typeof v === 'bigint') return v > 0n ? v.toString() : null;
    if (typeof v !== 'number' && typeof v !== 'string') return null;
    if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? BigInt(v).toString() : null;
    const t = v.trim();
    if (!t || /^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null; // П28NR28DH-NR03 placeholder-метка — не идентичность, как 0 (JN26)
    // JT-230/JK13: '0x10' === 16, '5.' === 5/'5.0'.
    if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      // LL07-230: 0b/0o как hex
      const n = BigInt(t.replace(/^[+-]/, ''));
      return t[0] !== '-' && n > 0n ? n.toString() : null;
    }
    if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; /* П28MC28-MF01 id «10.000» не 10 */
    const m = /^([+-]?\d+)(?:\.0*)?$/.exec(t);
    if (m) return BigInt(m[1]) > 0n ? BigInt(m[1]).toString() : null;
    // ID15-230: экспонента канонизируется точно строками, не Number.
    const e = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
    if (e) {
      const fr = e[3] != null ? e[3] : e[4] || '';
      const d = ((e[2] || '') + fr).replace(/^0+/, '');
      const sh = Number(e[5]) - fr.length;
      if (!d || e[1] === '-' || sh > 10000) return null;
      if (sh >= 0) return d + '0'.repeat(sh);
      const cut = d.length + sh;
      return cut > 0 && /^0*$/.test(d.slice(cut)) ? d.slice(0, cut) : null;
    }
    if (/^[+-]?(\d+\.\d+|\.\d+)$/.test(t)) return null;
    return t;
  }
  // ПET1-230 (ET01): один словарь исхода для summary/byTank/карантина: win/victory, loss/defeat, draw, win:boolean; противоречие — null.
  function outcomeFromResult(resRaw) {
    const res = typeof resRaw === 'string' ? resRaw.trim().toLowerCase() : resRaw;
    return [
      'win',
      'wins',
      'won',
      'victory',
      'победа',
      'победы',
      'побед',
      'победил',
      'выиграл',
      'перемога',
      'перемоги',
      'перемог',
      'виграв',
    ].includes(res)
      ? 'win'
      : [
            'loss',
            'losses',
            'defeat',
            'lost',
            'lose',
            'поражение',
            'поражения',
            'поражений',
            'проиграл',
            'поразка',
            'поразки',
            'поразок',
            'програв',
          ].includes(res)
        ? 'loss'
        : ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(res)
          ? 'draw'
          : null; /* ПDH2346D16-ZKQ02/ZKQ03 словарь исхода целиком ru/uk */
  }
  function outcomeOf(row) {
    const byResult = outcomeFromResult(safeGet(row, 'result'));
    const w = safeGet(row, 'win');
    const byFlag = w === true ? 'win' : w === false ? 'loss' : null;
    // Ничья с win:false согласована: result точнее булева флага.
    if (byResult === 'draw' && w === false) return 'draw';
    if (byResult && byFlag && byResult !== byFlag) return null;
    return byResult || byFlag;
  }
  // ---------- п.110: карантин аномальных боёв ---------- Только доказуемо невозможное, без эвристик «подозрительно много».
  const REASONS = {
    negative: 'отрицательное значение счётчика',
    hitsGtShots: 'попаданий больше, чем выстрелов',
    pensGtHits: 'пробитий больше, чем попаданий',
    pensGtShots: 'пробитий больше, чем выстрелов',
    accuracyGt100: 'точность выше 100%',
    accuracyMismatch: 'точность не сходится с попаданиями/выстрелами',
    absurdValue: 'невозможное значение счётчика боя',
    accuracyNegative: 'точность ниже 0%',
    survivedHp0: 'выжил, но прочность 0',
    deadHpPos: 'погиб, но прочность больше 0',
    futureTs: 'дата боя в будущем',
    xpBelowBase: 'итоговый опыт меньше базового',
    durationAbsurd: 'невозможная длительность боя',
    pastTs: 'дата боя до выхода Blitz (или ts в секундах вместо мс)',
    dupConflict: 'дубль arenaId с другим результатом',
    fragsGt14: 'фрагов больше 14 (больше двух команд 7×7)',
    fractional: 'дробный счётчик боя',
    dupConflictFields: 'дубль arenaId с другими цифрами боя',
    nonFinite: 'неконечное значение счётчика боя (NaN/Infinity)',
    invalidDate: 'несуществующая календарная дата боя',
    hpAboveMax: 'прочность больше максимальной',
    invalidId: 'невозможный идентификатор боя/танка',
    invalidSurvived: 'survived не boolean (string-bool не факт)',
    invalidAccuracy: 'accuracy не число (строка не факт)',
    invalidCounterType: 'счётчик боя не число (bool/строка-мусор не факт)',
    invalidWin: 'win не boolean (string-bool не факт)',
    resultWinConflict: 'result противоречит win',
    invalidMastery: 'знак классности вне 0–4 или дробный',
    invalidSpotted: 'обнаружено танков вне 0–14 или дробно',
    hpMaxNonPositive: 'максимальная прочность не положительна', // ПDH0246D16-TV05
    xpZeroWithDamage: 'опыт 0 при уроне или фрагах',
    outcomeCounters:
      'счётчики исхода противоречат результату боя' /* DH2026D16-ZIH04 */ /* ПDH2009D16-ZIA04 русская причина карантина */,
  };
  // ППЕРФ230: константы проверок — на уровне модуля, не на каждый бой.
  const NON_NEG_ALL =
    'damage frags xp baseXp freeXp shots hits penetrations blocked assisted hitpointsLeft hitpointsMax credits creditsSpent consumablesCost repairCost ammoCost capture capturePoints droppedCapture dropped_capture_points damageReceived losses draws battleTime winSurvived battles wins' /* DH2026D16-ZIH04 battles/wins валидируются как счётчики */
      .split(/* DH1749D16-ZGB08 каждое поле факта cmpFields валидируется в карантине */ ' ');
  const CAPS = {
    damage: 50000,
    blocked: 50000,
    assisted: 50000,
    xp: 100000,
    baseXp: 100000,
    freeXp: 100000,
    credits: 10000000,
    creditsSpent: 10000000,
    consumablesCost: 10000000,
    repairCost: 10000000,
    ammoCost: 10000000,
    shots: 10000,
    hits: 10000,
    penetrations: 10000,
    hitpointsLeft: 10000,
    hitpointsMax: 10000,
    capture: 100 /* DH1144D16-ZBY04 физические капы захвата/обороны/полученного урона */,
    capturePoints: 100,
    droppedCapture: 100,
    dropped_capture_points: 100,
    damageReceived: 20000,
    losses: 1 /* DH1749D16-ZGB08 один бой — не 99 ничьих/поражений */,
    draws: 1,
    battleTime: 3600,
    winSurvived: 1,
  };
  const CAP_KEYS = Object.keys(CAPS);
  const ID_KEYS = [
    'tankId',
    'tank_id',
    'arenaId',
    'arena_id',
    'recordId',
    'id',
  ]; /* DH1749D16-ZGB08 tank_id валидируется как tankId */
  const DATE_FIELDS = [
    ['ts', false],
    ['at', true],
    ['date', true],
  ];
  const BLITZ_EPOCH_MS = Date.UTC(2014, 0, 1);
  function battleAnomalies(row, nowMs) {
    const r = row && typeof row === 'object' ? row : {};
    const out = [];
    // HY15: каждое поле читается один раз — мутирующий getter не подменяет значение между проверками.
    const cache = Object.create(null);
    const get = (k) => {
      if (!(k in cache)) cache[k] = safeGet(r, k);
      return cache[k];
    };
    // JT-230: числовая строка счётчика ('100') канонизируется, как tankId строкой; bool/мусорная строка — аномалия типа, не ноль.
    const parsedCache = Object.create(null);
    const getNum = (k) => {
      if (!(k in parsedCache)) {
        const raw = get(k);
        let v = num(raw);
        if (
          v == null &&
          typeof raw === 'string' &&
          /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(raw.trim()) &&
          !/^[+-]?0*[1-9]\d*\.000$/.test(raw.trim()) // П28MC28-MF01
        )
          v = Number(raw.trim());
        if (
          v == null &&
          typeof raw === 'bigint' &&
          raw <= 9007199254740991n &&
          raw >= -9007199254740991n
        )
          v = Number(raw);
        parsedCache[k] = Number.isFinite(v) ? v : null;
      }
      return parsedCache[k];
    };
    for (const k of NON_NEG_ALL) {
      const rawV = get(k);
      // ПET1-230 (ET18): NaN/Infinity в счётчике — аномалия, не «неизвестно». ППЕРФ230: число — без повторного getNum/кэша, значение то же.
      let v;
      if (typeof rawV === 'number') {
        v = Number.isFinite(rawV) ? rawV : null;
        if (v == null) out.push({ code: 'nonFinite', field: k });
      } else {
        v = getNum(k);
        if (rawV != null && v == null) out.push({ code: 'invalidCounterType', field: k });
      }
      if (v != null && v < 0 && k !== 'credits') out.push({ code: 'negative', field: k, value: v });
      if (v != null && !Number.isInteger(v)) out.push({ code: 'fractional', field: k, value: v });
    }
    const shots = count(getNum('shots'));
    const hits = count(getNum('hits'));
    const pens = count(getNum('penetrations'));
    if (shots != null && hits != null && hits > shots) out.push({ code: 'hitsGtShots' });
    if (hits != null && pens != null && pens > hits) out.push({ code: 'pensGtHits' });
    // ID16-230: пробития без попаданий, но выше выстрелов — тоже невозможно.
    if (shots != null && pens != null && pens > shots) out.push({ code: 'pensGtShots' });
    const accRaw = get('accuracy');
    // HY23: accuracy строкой — не факт, даже если сходится цифрами.
    if (accRaw != null && typeof accRaw !== 'number')
      out.push({ code: 'invalidAccuracy', field: 'accuracy' });
    if (typeof accRaw === 'number' && !Number.isFinite(accRaw))
      out.push({ code: 'nonFinite', field: 'accuracy' });
    const acc = num(accRaw);
    if (acc != null && acc > 100) out.push({ code: 'accuracyGt100', value: acc });
    if (acc != null && acc < 0) out.push({ code: 'accuracyNegative', value: acc });
    // DI18: accuracy обязана сходиться с hits/shots (допуск 1 п.п. на округление показа); 10/10 при accuracy=10% — битые данные. FU06: shots=0 — точность не определена (0/0), не 0%:
    // поле accuracy при нуле выстрелов не противоречие. ID22-230: точность >0 при нуле выстрелов невозможна (0/0 — не 100%).
    if (acc != null && acc > 0 && shots === 0) out.push({ code: 'accuracyMismatch', value: acc });
    if (acc != null && shots != null && shots > 0 && hits != null) {
      const expected = (hits / shots) * 100;
      if (Math.abs(acc - expected) > 1)
        out.push({ code: 'accuracyMismatch', value: acc, expected: expected });
    }
    // DI19: физические капы одного боя с большим запасом (как coach230 MAX_DAMAGE=50000): 1e15 — не рекорд, а мусор.
    for (const k of CAP_KEYS) {
      const rawC = get(k);
      const v = typeof rawC === 'number' && Number.isFinite(rawC) ? rawC : getNum(k);
      // FC11: отрицательные credits вне |cap| — тоже невозможное.
      if (v != null && (v > CAPS[k] || (k === 'credits' && v < -CAPS[k])))
        out.push({ code: 'absurdValue', field: k, value: v });
    }
    const hp = getNum('hitpointsLeft');
    const survived = get('survived');
    // HY22: survived 'true' — string-bool, не факт выживания.
    if (survived != null && typeof survived !== 'boolean')
      out.push({ code: 'invalidSurvived', field: 'survived' });
    if (survived === true && hp === 0) out.push({ code: 'survivedHp0' });
    if (survived === false && hp != null && hp > 0) out.push({ code: 'deadHpPos' });
    const hpMax = getNum('hitpointsMax'); // GG10 hp>max невозможен
    if (hpMax != null && hpMax <= 0) out.push({ code: 'hpMaxNonPositive', hitpointsMax: hpMax }); // ПDH0126D16-TB08 прочность 0 невозможна
    if (hp != null && hpMax != null && hp > hpMax)
      out.push({ code: 'hpAboveMax', value: hp, hitpointsMax: hpMax });
    // GG11/GG12 + HY19: id — положительный целый; строковые цифры '-5'/'1.5' так же невозможны ('0' — placeholder, не аномалия).
    for (const k of ID_KEYS) {
      const v = get(k);
      // ID14-230: boolean/object/array id — невозможный. ID21-230: unsafe integer (2^53) — бой в карантин, а не
      // тихий дроп из byTank.
      const badType =
        v != null &&
        v !== '' &&
        typeof v !== 'number' &&
        typeof v !== 'string' &&
        typeof v !== 'bigint';
      // HY-P11: arenaId/id — точная строковая идентичность, >safe не аномалия (1e21 === его строка); tankId — числовой byTank, ID21.
      const bad =
        badType ||
        (typeof v === 'number' &&
          v !== 0 &&
          !(
            v > 0 &&
            (k === 'tankId' || k === 'tank_id' ? Number.isSafeInteger(v) : Number.isInteger(v))
          )) ||
        (typeof v === 'bigint' &&
          (v <= 0n || ((k === 'tankId' || k === 'tank_id') && v > 9007199254740991n))) ||
        ((k === 'tankId' || k === 'tank_id') &&
          typeof v === 'string' &&
          v.trim() !== '' &&
          (/^\d+$/.test(v.trim())
            ? BigInt(v.trim()) > 9007199254740991n
            : !/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()) ||
              (Number(v.trim()) !== 0 &&
                !(Number.isSafeInteger(Number(v.trim())) && Number(v.trim()) > 0)))) ||
        (k !== 'tankId' &&
          k !== 'tank_id' /* DH1749D16-ZGB08 */ &&
          typeof v === 'string' &&
          /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()) &&
          normId(v) == null &&
          Number(v.trim()) !== 0);
      if (bad)
        out.push({
          code: 'invalidId',
          field: k,
          value: typeof v === 'bigint' ? String(v) : badType ? typeof v : v,
        });
    }
    const frags = count(getNum('frags'));
    if (frags != null && frags > 14) out.push({ code: 'fragsGt14', value: frags });
    // Знак 0–4 / обнаруженные 0–14: mastery=99, spotted=-3 — карантин.
    for (const [k, cap, code] of [
      ['mastery', 4, 'invalidMastery'],
      ['masteryDegree', 4, 'invalidMastery'], // DH1814-MQ02: степень 1-4, 99/0 — карантин
      ['spotted', 14, 'invalidSpotted'],
    ]) {
      const rawV2 = get(k);
      if (rawV2 == null || rawV2 === '') continue;
      const vv = getNum(k);
      if (vv == null || !Number.isInteger(vv) || vv < (k === 'masteryDegree' ? 1 : 0) || vv > cap)
        out.push({ code, field: k, value: vv });
    }
    // methods36-D M21d: итог опыта не ниже базового; длительность боя не абсурдна (кап meta в replay-parser — 3600 с).
    const xp = count(getNum('xp'));
    const baseXp = count(getNum('baseXp'));
    if (xp != null && baseXp != null && xp < baseXp)
      out.push({ code: 'xpBelowBase', value: xp, baseXp: baseXp });
    const dmgZHR = count(
      getNum('damage'),
    ); /* DH1946D16-ZHR07 опыт 0 при уроне/фрагах — аномалия, как OCR-парсер */
    if (xp === 0 && ((dmgZHR != null && dmgZHR > 0) || (frags != null && frags > 0)))
      out.push({ code: 'xpZeroWithDamage', value: xp });
    const durationRaw = get('durationSecs');
    const durationSecs = getNum('durationSecs');
    // JT-230: Infinity/bool длительности — аномалия, не «неизвестно».
    if (durationRaw != null && durationSecs == null)
      out.push({
        code: typeof durationRaw === 'number' ? 'nonFinite' : 'invalidCounterType',
        field: 'durationSecs',
      });
    if (
      durationSecs != null &&
      (durationSecs < 1 || durationSecs > 3600 || !Number.isInteger(durationSecs))
    )
      // П28JZ-KK05 дробная длительность — fractional
      out.push({
        code: Number.isInteger(durationSecs) ? 'durationAbsurd' : 'fractional',
        field: 'durationSecs',
        value: durationSecs,
      });
    const winRaw = get('win');
    if (winRaw != null && typeof winRaw !== 'boolean')
      out.push({ code: 'invalidWin', field: 'win' });
    // KJ-230 (KJ01): result и win не спорят — иначе карантин.
    const byResult = outcomeFromResult(get('result'));
    if (
      byResult &&
      typeof winRaw === 'boolean' &&
      byResult !== (winRaw ? 'win' : 'loss') &&
      !(byResult === 'draw' && winRaw === false) // ничья+win:false согласованы
    )
      out.push({ code: 'resultWinConflict', field: 'result' });
    {
      /* DH2026D16-ZIH04 счётчики исхода сверяются с battles/result/win/survived */
      const bCnt = count(getNum('battles'));
      const wCnt = count(getNum('wins'));
      const lCnt = count(getNum('losses'));
      const dCnt = count(getNum('draws'));
      const wsCnt = count(getNum('winSurvived'));
      const outcome =
        byResult === 'draw' && winRaw === false
          ? 'draw'
          : byResult && typeof winRaw === 'boolean' && byResult !== (winRaw ? 'win' : 'loss')
            ? null
            : byResult || (winRaw === true ? 'win' : winRaw === false ? 'loss' : null);
      let outcomeBad = false;
      if (bCnt != null) {
        if ([wCnt, lCnt, dCnt].some((c) => c != null && c > bCnt)) outcomeBad = true;
        if ((wCnt || 0) + (lCnt || 0) + (dCnt || 0) > bCnt) outcomeBad = true;
        if (bCnt === 0 && outcome) outcomeBad = true;
      }
      if ((bCnt == null || bCnt === 1) && outcome) {
        if (outcome === 'win' && ((lCnt || 0) > 0 || (dCnt || 0) > 0 || wCnt === 0))
          outcomeBad = true;
        if (outcome === 'loss' && ((wCnt || 0) > 0 || (dCnt || 0) > 0 || lCnt === 0))
          outcomeBad = true;
        if (outcome === 'draw' && ((wCnt || 0) > 0 || (lCnt || 0) > 0 || dCnt === 0))
          outcomeBad = true;
      }
      if (
        wsCnt != null &&
        wsCnt > 0 &&
        (survived === false ||
          outcome === 'loss' ||
          outcome === 'draw' ||
          wCnt === 0 ||
          (wCnt != null && wsCnt > wCnt))
      )
        outcomeBad = true;
      if (outcomeBad) out.push({ code: 'outcomeCounters' });
    }
    // GG14 + ID17/ID18-230: отравленный nowMs (0 или 1e15) не отключает карантин будущего и не карантинит текущий бой: вне sane-диапазона берутся настоящие часы.
    // biome-ignore format: компактно, лимит модуля
    const nowRawIn = num(nowMs);
    const nowRaw =
      nowRawIn != null && nowRawIn >= 1e9 && nowRawIn < 1e11 ? nowRawIn * 1000 : nowRawIn; // П29QS29: nowMs в секундах
    const realNow = Date.now(); // ППЕРФ230: одни часы на бой, не два вызова
    const now =
      // JT-230: nowMs отравлен и снизу (1) — fallback на настоящие часы.
      nowRaw != null && nowRaw >= BLITZ_EPOCH_MS && nowRaw <= realNow + 366 * 864e5
        ? nowRaw
        : realNow;
    // HY06/07/08: ts/at/date одной строгой логикой — epoch числом или строкой цифр, Date, строгий ISO с реальным календарём. Не-ISO строка ('31 Feb 2026') — invalidDate, не rollover
    // Date.parse. Секунды нормализуются только для at/date; ts в секундах — pastTs.
    for (const [k, normSec] of DATE_FIELDS) {
      const raw = get(k);
      if (raw == null || raw === '') continue;
      let t = null;
      let graceMs = 3600000;
      if (typeof raw === 'number' && Number.isFinite(raw)) t = raw;
      else if (typeof raw === 'bigint' && raw <= 9007199254740991n && raw >= -9007199254740991n)
        t = Number(raw); // LL09-230: ts BigInt/десятичная строка как счётчики
      else if (raw && typeof raw === 'object' && typeof safeGet(raw, 'getTime') === 'function') {
        try {
          t = raw.getTime();
        } catch {
          t = null;
        }
      } else if (typeof raw === 'string' && /^\d+(?:\.0*)?$/.test(raw.trim()))
        t = Number(raw.trim());
      else if (typeof raw === 'string') {
        const str = raw.trim();
        const dm =
          /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
            str,
          );
        const probe = dm ? new Date(Date.UTC(2000, +dm[2] - 1, +dm[3])) : null;
        if (probe) probe.setUTCFullYear(+dm[1]);
        const calOk =
          probe &&
          probe.getUTCFullYear() === +dm[1] &&
          probe.getUTCMonth() === +dm[2] - 1 &&
          probe.getUTCDate() === +dm[3];
        const timeOk =
          dm &&
          (dm[4] == null || (+dm[4] <= 23 && +dm[5] <= 59 && (dm[6] == null || +dm[6] <= 59)));
        const off = dm?.[7] && dm[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(dm[7]) : null;
        const offOk = // П28KY28-LB05 время без зоны — invalidDate, не пояс процесса
          (!dm || dm[4] == null || !!dm[7]) &&
          (!off || (+off[2] <= 59 && +off[1] * 60 + +off[2] <= (dm[7][0] === '+' ? 840 : 720)));
        if (!dm || !calOk || !timeOk || !offOk) {
          out.push({ code: 'invalidDate', field: k, value: str });
          continue;
        }
        if (dm[4] == null) {
          // П25BX-NZ03: дата без времени сравнивается с локальным
          // календарным днём пользователя, не льгота в сутки целиком:
          // завтрашняя дата — будущее, сегодняшняя — нет.
          const nd = new Date(now);
          const todayStr =
            String(nd.getFullYear()).padStart(4, '0') +
            '-' +
            String(nd.getMonth() + 1).padStart(2, '0') +
            '-' +
            String(nd.getDate()).padStart(2, '0');
          if (str > todayStr) {
            out.push({ code: 'futureTs', field: k, value: Date.parse(str) });
            continue;
          }
          graceMs = 86400000; // внутри того же дня зона не делает бой будущим
        }
        t = Date.parse(str);
      }
      if (!Number.isFinite(t)) {
        out.push({ code: 'invalidDate', field: k });
        continue;
      }
      if (normSec && t > 0 && t < 100000000000) t *= 1000;
      if (t > now + graceMs) out.push({ code: 'futureTs', field: k, value: t });
      else if (t < BLITZ_EPOCH_MS) out.push({ code: 'pastTs', field: k, value: t });
    }
    return out.map((a) =>
      Object.assign({ reason: Object.hasOwn(REASONS, a.code) ? REASONS[a.code] : a.code }, a),
    ); /* DH2326D16-ZKK01 */
  }
  // Дубли arenaId: одинаковый результат — дедуп, разный — карантин.
  function quarantineBattles(rows, opts) {
    const nowMs = opts && safeGet(opts, 'nowMs');
    const clean = [], quarantined = [], seen = new Map(); // biome-ignore format: компактно (лимит модуля 600 строк)
    const seenIndex = new Map(),
      conflicted = new Set(); // DH1719-LQ01: индекс первой копии; спорный id — карантин целиком
    /* DH2146D16-ZJG13: seen/conflicted индексируются по id боя —
       совместимые ключи ищутся только среди копий того же id, а не
       полным сканом всех ключей на каждую строку (было O(n^2)). */
    const seenById = new Map(),
      conflictedById = new Map();
    const idOfKey = (k) => String(k).split('|')[0];
    const indexAdd = (map, k) => {
      const idk = idOfKey(k);
      let s = map.get(idk);
      if (!s) {
        s = new Set();
        map.set(idk, s);
      }
      s.add(k);
    };
    const indexDel = (map, k) => {
      const s = map.get(idOfKey(k));
      if (s) {
        s.delete(k);
        if (!s.size) map.delete(idOfKey(k));
      }
    };
    const seenSet = (k, v) => {
      seen.set(k, v);
      indexAdd(seenById, k);
    };
    const seenDelete = (k) => {
      seen.delete(k);
      indexDel(seenById, k);
    };
    const conflictAdd = (k) => {
      conflicted.add(k);
      indexAdd(conflictedById, k);
    };
    const cleanPos = new Map(); /* DH2146D16-ZJG13 позиция в clean без indexOf-скана */
    const cleanRemove = (row) => {
      const i = cleanPos.get(row);
      if (i != null && clean[i] === row) {
        clean[i] = null;
        cleanPos.delete(row);
      }
    };
    const cleanReplace = (row, next) => {
      const i = cleanPos.get(row);
      if (i != null && clean[i] === row) {
        clean[i] = next;
        cleanPos.delete(row);
        cleanPos.set(next, i);
        return true;
      }
      return false;
    };
    // П26DX-230 (TK01/TK07): legacy без аккаунта/региона откладывается до
    // известных копий (не мостит чужие аккаунты), дубли спорного id помнятся
    // поименно — при конфликте уходят в карантин, учёт не зависит от порядка.
    const dupRows = new Map(),
      pendingLegacy = [],
      cleanIndex = new Map(),
      seenExactNY = new Map();
    let duplicates = 0; // П28NY28-NY06
    /* DH2146D16-ZJG13: поля сравнения/канон/конфликт — один раз на
       карантин, не пересоздаются на каждую строку. */
    // CM07 полный конфликт дубля; LL10-230: spotted тоже поле боя.
    const cmpFields = (
      'result damage frags xp credits shots hits penetrations blocked assisted ' +
      'tankId tank_id survived ts baseXp freeXp map mode durationSecs hitpointsLeft hitpointsMax ' +
      'creditsSpent repairCost consumablesCost ammoCost win accuracy at date arenaId arena_id recordId id ' +
      'mastery masteryDegree tankName spotted accountId account_id ownerAccountId owner_account_id region ownerRegion owner_region roomTypeId roomType capture droppedCapture capturePoints dropped_capture_points damageReceived losses draws battleTime winSurvived medals battles wins'
    ) /* DH2026D16-ZIH04 */ /* ПDH0806D16-ZB07 winSurvived — поле боя в карантине дублей */ /* ПDH0246D16-TV09 захват/оборона и остальные счётчики боя в карантине дублей */ /* П28JZ-KK01 */ /* DH1504-IY06 */ // П26DM-230 SF0146-SF04
      .split(' ');
    // ПJK-230 (JK04-JK06): канонические формы боя — не конфликт.
    // biome-ignore format: компактно (лимит модуля 600 строк)
    const canon = (k, v) => {
        if (['tankId', 'tank_id', 'arenaId', 'arena_id', 'recordId', 'id', 'accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].includes(k)) return normId(v); /* DH1429D16-ZEE04 формы id в сравнении дублей */
        if (k === 'tankName' && typeof v === 'string') return canonTankZEM(v); /* DH1634-KO04 + DH1506D16-ZEM03 транслитерация в карантине */
        if ((k === 'map' || k === 'mode' || k === 'roomType') && typeof v === 'string') return v.trim().toLowerCase(); // LL10+KO04
        if (typeof v === 'bigint' && v <= 9007199254740991n && v >= -9007199254740991n)
          return Number(v);
        if (k === 'region' || k === 'ownerRegion' || k === 'owner_region') { const rg = typeof v === 'string' ? v.trim().toLowerCase() : ''; return rg === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */.includes(rg) ? rg : null; } /* П26EF-UK02 + П28OS28-OS04 неизвестная метка — legacy, не конфликт с чистой копией */
        if (k === 'medals') return Array.isArray(v) ? [...new Set(v.map(canonMedalZEM).filter(Boolean))].sort().join('|') : v == null ? null : canonMedalZEM(v); /* DH1144D16-ZBY03 + DH1506D16-ZEM02 каноническая группа медали */
        if (k === 'result' && typeof v === 'string') {
          const t = v.trim().toLowerCase();
          return t === '' ? null : ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(t) ? 'win' : ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(t) ? 'loss' : ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(t) ? 'draw' : t /* ПDH2346D16-ZKQ02 */; /* DH2326D16-ZKL04 */
        }
        if (k !== 'ts' && k !== 'at' && k !== 'date' && typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) // П26DJ-RY01 время строкой — в ветку ts/at/date (секунды→мс)
          return Number(v.trim());
        if (k === 'ts' || k === 'at' || k === 'date') {
          let t = null;
          if (typeof v === 'number' && Number.isFinite(v)) t = v;
          else if (typeof v === 'string' && /^\d+$/.test(v.trim())) t = Number(v.trim());
          else if (v && typeof v === 'object' && typeof safeGet(v, 'getTime') === 'function') {
            try {
              t = v.getTime();
            } catch {
              t = null;
            }
          } else if (typeof v === 'string') {
            // QC 16:52: канон дублей тем же строгим календарём, что валидатор выше: 31 Feb не равен 3 Mar.
            const s = v.trim(), m = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2})?)?$/.exec(s), pr = m ? new Date(Date.UTC(2000, +m[2] - 1, +m[3])) : null;
            if (pr) pr.setUTCFullYear(+m[1]);
            t = m && pr.getUTCFullYear() === +m[1] && pr.getUTCMonth() === +m[2] - 1 && pr.getUTCDate() === +m[3] && (m[4] == null || (+m[4] <= 23 && +m[5] <= 59 && (m[6] == null || +m[6] <= 59) && !!m[7])) && (!m[7] || m[7] === 'Z' || m[7] === 'z' || (+m[7].slice(-2) <= 59 && +m[7].slice(1, 3) * 60 + +m[7].slice(-2) <= (m[7][0] === '+' ? 840 : 720))) ? Date.parse(s.replace(/[Tt ](?=\d{2}:)/, 'T').replace(/z$/, 'Z')) : null;
          }
          if (t != null && k !== 'ts' && t > 0 && t < 100000000000) t *= 1000;
          return t == null ? v : t;
        }
        return v;
      };
    // DI17: спор исхода — конфликт, не дедуп. KJ-230 (KJ01): спор половинок ловит ревалидация слияния — карантин
    // целиком, не дедуп.
    const trainOf = (r) =>
      num(safeGet(r, 'roomTypeId')) === 2 ||
      /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(
        String(safeGet(r, 'roomType') || ''),
      ) ||
      /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(
        String(safeGet(r, 'mode') || ''),
      );
    const exactDupNY = (row, index) => {
      /* DH2246D16-ZKA01 индекс строки — параметром, не свободной переменной */ const tOf = (x) => {
        for (const k of ['ts', 'at', 'date']) {
          const raw = safeGet(x, k);
          if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) continue;
          const v = canon(k, raw);
          if (typeof v === 'number' && Number.isFinite(v) && v > 0)
            return v < 100000000000 ? v * 1000 : v;
        }
        return null;
      };
      const t = tOf(row);
      if (t == null) return false;
      const fp = (x) =>
        cmpFields
          .filter(
            (k) =>
              ![
                'ts',
                'at',
                'date',
                'accountId',
                'account_id',
                'ownerAccountId',
                'owner_account_id',
                'region',
                'ownerRegion',
                'owner_region',
                'arenaId',
                'arena_id',
                'recordId',
                'id',
                'result',
                'win',
              ].includes(k),
          )
          .map((k) => {
            const v = canon(k, safeGet(x, k));
            return v == null ? '' : typeof v + ':' + String(v);
          })
          .join('|') +
        '|outcome:' +
        (outcomeOf(x) || ''); /* DH2026D16-ZIH05 исход каноном: result win = win true */
      const keyNY = t + '|' + fp(row);
      let listNY = seenExactNY.get(keyNY);
      if (!listNY) {
        listNY = [];
        seenExactNY.set(keyNY, listNY);
      }
      const acctNY = (x) => {
        const set = new Set(
          ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
            .map((k) => normId(safeGet(x, k)))
            .filter(Boolean),
        );
        return set.size > 1 ? 'conflict' : [...set][0] || null;
      }; /* DH1429D16-ZEE06 */
      const regNY = (x) => {
        const set = new Set(
          ['region', 'ownerRegion', 'owner_region']
            .map((k) => {
              const v = safeGet(x, k);
              const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
              return t === 'com'
                ? 'na'
                : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */
                      .includes(t)
                  ? t
                  : '';
            })
            .filter(Boolean),
        );
        return set.size > 1 ? 'conflict' : [...set][0] || '';
      };
      const prevNY = listNY.find(
        (e) =>
          !(acctNY(e.row) && acctNY(row) && acctNY(e.row) !== acctNY(row)) &&
          !(regNY(e.row) && regNY(row) && regNY(e.row) !== regNY(row)),
      );
      if (!prevNY) {
        listNY.push({ row, index });
        return false;
      }
      duplicates++;
      if ((!acctNY(prevNY.row) && acctNY(row)) || (!regNY(prevNY.row) && regNY(row))) {
        cleanReplace(prevNY.row, row); /* DH2146D16-ZJG13 */
        cleanIndex.set(row, prevNY.index);
        prevNY.row = row;
      }
      return true;
    }; // П28NY28-NY06 точный дубль без id: та же метка и поля каноном — один бой; иначе разные, чужой владелец не мостится; trainOf — П28JZ-KK01
    const conflictOf = (firstRow, row) =>
      trainOf(firstRow) !== trainOf(row) ||
      cmpFields.some((k) => {
        const a = safeGet(firstRow, k);
        const b = safeGet(row, k);
        // JT-230: пустая строка — отсутствующее поле, не конфликт.
        if (a == null || b == null || a === '' || b === '') return false;
        if (
          (k === 'region' || k === 'ownerRegion' || k === 'owner_region') &&
          (canon(k, a) == null || canon(k, b) == null)
        )
          return false;
        return canon(k, a) !== canon(k, b); // П28OS28-OS04
      });
    // П25BZ-OD02: legacy-копия без accountId матчится со всеми
    // известными аккаунтами arenaId: совпадение хотя бы с одним —
    // дедуп, конфликт со всеми — карантин; порядок не решает.
    const processRow = (r, index, deferLegacy) => {
      const idSetZFD = new Set(
        ['arenaId', 'arena_id', 'recordId', 'id'].map((k) => normId(safeGet(r, k))).filter(Boolean),
      );
      const idConflictZFD = idSetZFD.size > 1;
      const id = idConflictZFD ? 'conflict' : [...idSetZFD][0] || null;
      // Идентичность боя и владельца — все формы одним каноном; legacy
      // без владельца матчится с любой известной, конфликт форм — спор.
      const acctSetZFD = new Set(
        ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
          .map((k) => normId(safeGet(r, k)))
          .filter(Boolean),
      );
      const acct = acctSetZFD.size > 1 ? 'conflict' : [...acctSetZFD][0] || null;
      const regSetZFD = new Set(
        ['region', 'ownerRegion', 'owner_region']
          .map((k) => {
            const v = safeGet(r, k);
            const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
            return t === 'com'
              ? 'na'
              : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */
                    .includes(t)
                ? t
                : '';
          })
          .filter(Boolean),
      );
      const regQ = regSetZFD.size > 1 ? 'conflict' : [...regSetZFD][0] || '';
      const key = id ? id + '|' + (acct || '') + '|' + regQ : null;
      const keyCompat = (k) => {
        const parts = String(k).split('|');
        return (
          parts[0] === id &&
          (!acct || !parts[1] || parts[1] === acct) &&
          (!regQ || !parts[2] || parts[2] === regQ)
        );
      };
      // Anomalous rows never claim the arenaId: a clean re-import after a broken first copy must survive.
      // CG28-230: мусорный arenaId/id — нет идентичности (normId null, дедупа нет), а не потеря боя.
      const reasons = battleAnomalies(r, nowMs).filter(
        (x) =>
          !(x.code === 'invalidId' && ['arenaId', 'arena_id', 'recordId', 'id'].includes(x.field)),
      );
      if (idConflictZFD)
        reasons.push({ code: 'dupConflictFields', reason: REASONS.dupConflictFields });
      if (reasons.length) {
        quarantined.push({ index, arenaId: id, row: r, reasons });
        return;
      }
      if (deferLegacy && id && (!acct || !regQ)) {
        pendingLegacy.push([r, index]);
        return;
      }
      const legacyRowEF = !acct || !regQ; /* П26EF-UK04 + П28NP28-NP01 */
      if (
        key &&
        !legacyRowEF &&
        (conflicted.has(key) ||
          [...(conflictedById.get(id) || [])].some(keyCompat)) /* DH2146D16-ZJG13 */ // П26DM-230 SF0146-SF04
      ) {
        quarantined.push({
          index,
          arenaId: id,
          row: r,
          reasons: [{ code: 'dupConflictFields', reason: REASONS.dupConflictFields }],
        });
        return;
      } // DH1719-LQ01 + MQ01
      let dupKey = null;
      let dupConflict = null;
      if (id && seen.has(key)) dupKey = key;
      else if (id) {
        // П26DM-230 SF0146-SF04: legacy без аккаунта/региона матчится с
        // совместимой известной копией; известный чужой регион — другой бой.
        for (const k of [...(seenById.get(id) || [])].filter(keyCompat)) /* DH2146D16-ZJG13 */ {
          const c = conflictOf(seen.get(k), r);
          if (!c) {
            dupKey = k;
            dupConflict = false;
            break;
          }
          if (dupKey == null) {
            dupKey = k;
            dupConflict = true;
          }
        }
      }
      if (legacyRowEF && key && !dupKey && [...(conflictedById.get(id) || [])].some(keyCompat)) {
        /* DH2146D16-ZJG13 */ quarantined.push({
          index,
          arenaId: id,
          row: r,
          reasons: [{ code: 'dupConflictFields', reason: REASONS.dupConflictFields }],
        });
        return;
      }
      if (dupKey) {
        const first = seen.get(dupKey);
        const conflict = dupConflict != null ? dupConflict : conflictOf(first, r);
        if (conflict) {
          // DH1719-LQ01: конфликтный дубль — в карантин ОБЕ копии, первая не побеждает молча.
          conflictAdd(dupKey);
          conflictAdd(key);
          cleanRemove(first); /* DH2146D16-ZJG13 */
          quarantined.push({
            index: seenIndex.get(dupKey),
            arenaId: id,
            row: first,
            reasons: [{ code: 'dupConflictFields', reason: REASONS.dupConflictFields }],
          });
          seenDelete(dupKey); /* DH2146D16-ZJG13 */
          seenIndex.delete(dupKey);
          for (const d of dupRows.get(dupKey) || []) {
            duplicates--;
            quarantined.push({
              index: d.index,
              arenaId: id,
              row: d.row,
              reasons: [{ code: 'dupConflictFields', reason: REASONS.dupConflictFields }],
            });
          }
          dupRows.delete(dupKey);
          const resultConflict =
            safeGet(first, 'result') !== safeGet(r, 'result') &&
            safeGet(first, 'result') != null &&
            safeGet(r, 'result') != null;
          quarantined.push({
            index,
            arenaId: id,
            row: r,
            reasons: [
              {
                code: resultConflict ? 'dupConflict' : 'dupConflictFields',
                reason: resultConflict ? REASONS.dupConflict : REASONS.dupConflictFields,
              },
            ],
          });
        } else {
          duplicates++;
          if (!dupRows.has(dupKey)) dupRows.set(dupKey, []);
          dupRows.get(dupKey).push({ index, row: r });
          // FC10: богатый дубль добирает поля первой записи (копия). HY24: defineProperty — '__proto__':null не
          // сносит прототип слитой строки.
          const merged = {};
          const put = (k, v) =>
            Object.defineProperty(merged, k, {
              value: v,
              enumerable: true,
              writable: true,
              configurable: true,
            });
          let firstKeys = [];
          try {
            firstKeys = Object.keys(first);
          } catch {
            firstKeys = [];
          }
          for (const k of firstKeys) put(k, safeGet(first, k));
          let changed = false;
          let keys = [];
          try {
            keys = Object.keys(r);
          } catch {
            keys = [];
          }
          for (const k of keys) {
            const mv = safeGet(merged, k);
            const rv = safeGet(r, k);
            if ((mv == null || mv === '') && rv != null && rv !== '') {
              put(k, rv);
              changed = true;
            }
          }
          if (changed) {
            // ПJK-230 (JK01-JK03): слияние двух чистых половинок может дать невозможный бой (shots=10+hits=20, survived+hp=0, xp<baseXp) — слитая запись ревалидируется целиком, а не
            // едет в чистую ленту без проверки.
            const mergedReasons = battleAnomalies(merged, nowMs).filter(
              (x) =>
                !(
                  x.code === 'invalidId' &&
                  ['arenaId', 'arena_id', 'recordId', 'id'].includes(x.field)
                ),
            );
            if (mergedReasons.length) {
              cleanRemove(first); /* DH2146D16-ZJG13 */
              // П28JH-ZR01/ZR02: аномальное слияние — карантин поименно всех
              // копий, ключ спорный: учёт=вход, порядок итог не меняет.
              conflictAdd(dupKey);
              conflictAdd(key);
              const qAnom = (index, row) =>
                quarantined.push({ index, arenaId: id, row, reasons: mergedReasons });
              qAnom(seenIndex.get(dupKey), first);
              seenDelete(dupKey); /* DH2146D16-ZJG13 */
              seenIndex.delete(dupKey);
              const dupsAnom = dupRows.get(dupKey) || [];
              duplicates -= dupsAnom.length;
              for (const d of dupsAnom) qAnom(d.index, d.row);
              dupRows.delete(dupKey);
            } else {
              cleanReplace(first, merged); /* DH2146D16-ZJG13 */
              cleanIndex.set(merged, seenIndex.get(dupKey));
              // П26DX-230: обогащённая идентичность — новый ключ seen.
              const mAcctSet = new Set(
                ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
                  .map((k) => normId(safeGet(merged, k)))
                  .filter(Boolean),
              );
              const mAcct = mAcctSet.size > 1 ? 'conflict' : [...mAcctSet][0] || null;
              const mRegSet = new Set(
                ['region', 'ownerRegion', 'owner_region']
                  .map((k) => {
                    const v = safeGet(merged, k);
                    const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
                    return t === 'com'
                      ? 'na'
                      : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */
                            .includes(t)
                        ? t
                        : '';
                  })
                  .filter(Boolean),
              );
              const mReg = mRegSet.size > 1 ? 'conflict' : [...mRegSet][0] || '';
              const newKey = id + '|' + (mAcct || '') + '|' + mReg;
              if (newKey !== dupKey && !seen.has(newKey)) {
                seenDelete(dupKey); /* DH2146D16-ZJG13 */
                seenSet(newKey, merged);
                seenIndex.set(newKey, seenIndex.get(dupKey));
                seenIndex.delete(dupKey);
                if (dupRows.has(dupKey)) {
                  dupRows.set(newKey, dupRows.get(dupKey));
                  dupRows.delete(dupKey);
                }
              } else seenSet(dupKey, merged);
            }
          }
        }
        return;
      }
      if (key) {
        seenSet(key, r);
        seenIndex.set(key, index);
      } // DH1719-LQ01 + MQ01
      if (!id && exactDupNY(r, index)) return; /* DH2246D16-ZKA01 */ // П28NY28-NY06
      cleanIndex.set(r, index);
      cleanPos.set(r, clean.length);
      clean.push(r); /* DH2146D16-ZJG13 */
    };
    indexedRowsEach(rows, (r, index) => processRow(r, index, true));
    for (const [r, index] of pendingLegacy) processRow(r, index, false);
    for (let i = clean.length - 1; i >= 0; i--)
      if (clean[i] == null) clean.splice(i, 1); /* DH2146D16-ZJG13 надгробия конфликтов */
    clean.sort((a, b) => (cleanIndex.get(a) ?? 0) - (cleanIndex.get(b) ?? 0));
    quarantined.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return { clean, quarantined, duplicates };
  }
  return Object.freeze({
    num,
    count,
    pctExact,
    round,
    rowsOf,
    safeGet,
    normId,
    outcomeOf,
    REASONS: Object.assign({}, REASONS), // CM20 копия, как в session230
    battleAnomalies,
    quarantineBattles,
  });
});
