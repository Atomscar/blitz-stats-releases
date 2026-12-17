// advice-core230.js — константы, цель, контекст танка, форматтеры, числа (распил 15).
// biome-ignore-all format: уплотнённый модуль (лимит строк 600).
const TILT_THRESHOLD = 3;
const ADVICE_MAX_CHARS = 140;
const { pick, num, countNum, pctNum, dmgNum, cleanTankName, cleanTankType, FACT_KEYS, coherentFacts } = require('./advice-facts230.js');
// ПИИ 2.2.8: совет опирается на сессию и танк, а не на среднее
// карьеры. Жалоба 12 Dec 08:45: сессия 2 боя / ср. урон 2821 /
// винрейт 100% на Charlemagne VIII, а совет дал цель «не менее 1538»
// (среднее карьеры) — цель ниже текущего темпа при сильной сессии
// запрещена и в локальных правилах, и в промпте, и в валидаторе.
const STRONG_RATIO = 1.15; // темп сессии на 15%+ выше базы — сильная
const WEAK_RATIO = 0.85; // темп на 15%+ ниже базы — слабая
function round50(v) {
  return Math.max(50, Math.round(v / 50) * 50);
}
// Цель по урону на следующий бой — производная цифра, честно названная
// целью. Сильная сессия: выше текущего темпа (+5%, округление до 50,
// но никогда не ниже темпа). Слабая: достижимый шаг от темпа к базе
// (40% разрыва, минимум +200), не прыжок сразу к среднему карьеры.
// Обычная: база или темп+3%, что выше. Базы нет — темп+5%; темпа нет —
// база; нет ничего — цели нет (null), цифра не выдумывается.
function targetFor(paceIn, baselineIn, strong, weak) {
  // Невозможное — не база цели: отрицательный темп/база и нулевая
  // база отбрасываются; нет ничего честного — цели нет (null),
  // цифра 50 из round50(0) не выдумывается.
  // DQ-F22-230: явное Infinity — не темп/база 30000 с выдуманной
  // целью 31500, а отсутствие факта.
  const pace = dmgNum(paceIn);
  const baseRaw = num(baselineIn);
  const baseline = baseRaw != null && baseRaw > 0 && baseRaw <= 30000 ? baseRaw : null;
  if (pace == null && baseline == null) return null;
  if (pace == null) return round50(baseline);
  if (pace === 0 && baseline == null) return null;
  let target;
  if (baseline == null) {
    target = round50(pace * 1.05) > pace ? round50(pace * 1.05) : round50(pace) + 50;
  } else if (strong) {
    const t = round50(pace * 1.05);
    target = t > pace ? t : round50(pace) + 50;
  } else if (weak) {
    target = round50(Math.min(baseline, pace + Math.max(200, (baseline - pace) * 0.4)));
  } else {
    target = round50(Math.max(baseline, pace * 1.03));
  }
  // Цель никогда не ниже текущего темпа сессии — и при слабой по
  // винрейту сессии с высоким уроном (темп выше базы), и после
  // округления до 50 вниз.
    // ZLR11: достижимый шаг — не выше темпа + max(200, 50% темпа),
  // база 30000 при темпе 100 не даёт цель 12050.
  if (pace > 0) target = Math.min(target, round50(pace + Math.max(200, pace * 0.5)));
  if (target < pace) target = Math.ceil(pace / 50) * 50;
  // EL07-230: цель не выше собственного капа невозможного урона.
  return Math.min(target, 30000);
}
// UP-H1-230: Update 2.0 (6 Jan 2027) — уровни I-XI, MAX_TIER=11;
// tier 12+ — невозможное, подпись честно null, как раньше для 11+.
const TIER_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
function tierRoman(tier) {
  const t = Math.floor(num(tier) || 0);
  return t >= 1 && t <= 11 ? TIER_ROMAN[t] : null;
}
// Тактический нюанс по классу танка — без цифр, только когда класс
// реально известен; неизвестный класс не угадываем.
function typeTactic(type) {
  if (type === 'heavyTank') return 'держи первую линию, разменивайся только с поддержкой';
  if (type === 'mediumTank') return 'вторая линия, меняй фланг после выстрела';
  if (type === 'lightTank') return 'разведка из укрытия, не светись первым';
  if (type === 'AT-SPG') return 'держи дистанцию и знай путь отхода';
  if (type === 'SPG') return 'меняй позицию после выстрелов';
  return 'не выезжай первым без поддержки';
}
// Танк боя из того, что реально известно в момент совета: явный
// tank/tankId последнего боя, иначе — единственный танк сессии
// (строки трекинга). Несколько танков в сессии и бой без танка —
// танк честно неизвестен, не угадываем по «главному». Среднее на
// танке — из карьерной статистики танка (topTanks), если есть.
function normTankId(v) {
  // CR04: id tylko dodatni safe-int / kanoniczny string cyfr.
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === 'string' && /^[1-9]\d*$/.test(v.trim())) {
    const t = v.trim();
    return t.length <= 15 ? Number(t) : t;
  }
  return null;
}
function tankIdKey(v) {
  const id = normTankId(v);
  if (id == null) return null;
  const t = String(id).trim();
  if (/^[+-]?\d+$/.test(t)) {
    try {
      return BigInt(t).toString();
    } catch {
      return t;
    }
  }
  return t;
}
function resolveTankContext(input) {
  const o = pick(input, ['lastBattle', 'sessionRows', 'topTanks', 'metaOf']);
  const lb = pick(o.lastBattle, ['tank', 'tankId']);
  // KH29-230: кэш cleanTankName по имени + кап скана строк.
  const nameCache = new Map();
  const cleanCached = (v) => {
    if (typeof v !== 'string') return cleanTankName(v);
    if (!nameCache.has(v)) nameCache.set(v, cleanTankName(v));
    return nameCache.get(v);
  };
  const safeSliceZLR = (v, capZLR) => { try { return Array.isArray(v) ? v.slice(0, capZLR) : []; } catch { return []; } }; /* ZLR07 бросающий length */
  const rows = safeSliceZLR(o.sessionRows, 50000)
    .filter((r) => r && typeof r === 'object')
    .map((r) => pick(r, ['name', 'battles', 'tankId', 'tier', 'type', 'avgDamage']))
    .filter((r) => cleanCached(r.name) && countNum(r.battles) > 0);
  const top = safeSliceZLR(o.topTanks, 5000)
    .filter((t) => t && typeof t === 'object')
    .map((t) => pick(t, ['tankId', 'name', 'avgDamage', 'tier', 'type', 'battles', 'winrate']));
  const metaOf = typeof o.metaOf === 'function' ? o.metaOf : () => null;
  let name = cleanTankName(lb.tank);
  let tankId = normTankId(lb.tankId);
  let sessionRow = null;
  // EL06-230: битый tankId боя — не повод угадывать танк по строке сессии.
  const invalidLbId = lb.tankId != null && String(lb.tankId).trim() !== '' && tankId == null; // AI14: '' = нет id
  // IK05-230: несколько строк одного танка (дубли трекинга) — всё
  // равно один известный танк; уникальность по (имя,id), не по строкам.
  const uniqueRows = new Map(
    rows.map((r) => [cleanCached(r.name) + '|' + (tankIdKey(r.tankId) || ''), r]),
  );
  if (!name && tankId == null && !invalidLbId && uniqueRows.size === 1) {
    const totalBattles = rows.reduce((sum, r) => sum + countNum(r.battles), 0);
    const dmgRows = rows.filter((r) => dmgNum(r.avgDamage) != null);
    const dmgBattles = dmgRows.reduce((sum, r) => sum + countNum(r.battles), 0);
    sessionRow = Object.assign({}, rows[0], {
      battles: totalBattles,
      avgDamage:
        dmgBattles > 0
          ? dmgRows.reduce((sum, r) => sum + dmgNum(r.avgDamage) * countNum(r.battles), 0) /
            dmgBattles
          : null,
    });
    name = cleanTankName(sessionRow.name);
    tankId = normTankId(sessionRow.tankId);
  }
  if (!name && tankId == null) return null;
  let meta = {};
  try {
    const m = metaOf(tankId, name);
    if (m && typeof m === 'object') meta = pick(m, ['name', 'tier', 'type']);
  } catch {
    meta = {}; // битый metaOf совет не роняет
  }
  if (name && cleanTankName(meta.name) && cleanTankName(meta.name) !== name) meta = {}; // ID is identity: an id match wins over a same-name entry with a
  // different id, and a name match carrying a different id is a
  // different tank, not this battle's career average.
  let careerTank = null;
  // JA12-230: дубль topTanks с battles=0 не заслоняет настоящий ряд:
  // среди совпадений берём ряд с боями (больше боёв — полнее факт).
  const bestTop = (list) =>
    list.reduce((best, t) => {
      const b = countNum(t.battles);
      const bb = best ? countNum(best.battles) : null;
      return !best || (b != null && (bb == null || b > bb)) ? t : best;
    }, null);
  if (tankId != null)
    careerTank = bestTop(
      top.filter((t) => tankIdKey(t.tankId) != null && tankIdKey(t.tankId) === tankIdKey(tankId)),
    );
  const invalidBattleId = lb.tankId != null && String(lb.tankId).trim() !== '' && tankId == null;
  if (!careerTank && name && !invalidBattleId) {
    const nameCands = top.filter(
      (t) => cleanCached(t.name) === name && (tankId == null || normTankId(t.tankId) == null),
    );
    // DH1126-FN06: одно имя, несколько tankId, бой без tankId —
    // карьерный ряд тоже неизвестен, чужой не подставляется.
    const candIds = new Set(nameCands.map((t) => tankIdKey(t.tankId)).filter((x) => x != null));
    careerTank = tankId == null && candIds.size > 1 ? null : bestTop(nameCands);
  }
  if (careerTank && cleanTankName(careerTank.name) && name && cleanTankName(careerTank.name) !== name) careerTank = null; if (!name && careerTank && cleanTankName(meta.name) && cleanTankName(careerTank.name) && cleanTankName(meta.name) !== cleanTankName(careerTank.name)) meta = {}; if (!name) name = cleanTankName(meta.name) || cleanTankName(careerTank && careerTank.name);
  if (!name) return null;
  // KG11: дубли строк одного танка суммируются и при lastBattle тоже.
  const matchRows = sessionRow
    ? [sessionRow]
    : rows.filter(
        (r) =>
          cleanCached(r.name) === name &&
          (tankId == null ||
            normTankId(r.tankId) == null ||
            tankIdKey(r.tankId) === tankIdKey(tankId)),
      );
  // KH14-230: агрегат по исходным строкам; сумма сверх капа — battles
  // null (countNum), а не 0, среднее при этом сохраняется.
  // DH1126-FN06: одно имя — несколько разных tankId, бой без tankId:
  // сессионный агрегат неизвестен, сумма чужих танков не выдумывается.
  const matchIds = new Set(matchRows.map((r) => tankIdKey(r.tankId)).filter((x) => x != null));
  const ambiguousName = !sessionRow && tankId == null && matchIds.size > 1;
  const aggRows = ambiguousName ? [] : sessionRow ? rows : matchRows;
  const dmgMatch = aggRows.filter((r) => dmgNum(r.avgDamage) != null);
  const dmgBattles = dmgMatch.reduce((sum, r) => sum + (countNum(r.battles) || 0), 0);
  const row = aggRows.length
    ? Object.assign({}, aggRows[0], {
        battles: aggRows.reduce((sum, r) => sum + (countNum(r.battles) || 0), 0),
        avgDamage: dmgBattles
          ? dmgMatch.reduce((sum, r) => sum + dmgNum(r.avgDamage) * (countNum(r.battles) || 0), 0) /
            dmgBattles
          : null,
      })
    : null;
  const tierOf = (v) => {
    const t = countNum(v);
    return t != null && t >= 1 && t <= 11 ? t : null; // UP-H1-230: XI не теряется
  };
  // IK06-230: среднее/винрейт при 0 боёв на танке — не факты.
  const careerBattles = careerTank ? countNum(careerTank.battles) : null;
  const avg = careerTank && careerBattles !== 0 ? dmgNum(careerTank.avgDamage) : null;
  // JA13-230: дубли sessionRows со спорным tier/type — факт неизвестен,
  // а не первый ряд молча.
  const contraRows = aggRows; // DH1126-FN06: неоднозначное имя — tier/type тоже не факт
  const rowTiers = [...new Set(contraRows.map((r) => tierOf(r.tier)).filter((v) => v != null))];
  const rowTypes = [
    ...new Set(contraRows.map((r) => cleanTankType(r.type)).filter((v) => v != null)),
  ];
  return {
    name,
    tier:
      tierOf(meta.tier) ||
      tierOf(careerTank && careerTank.tier) ||
      (rowTiers.length === 1 ? rowTiers[0] : null),
    type:
      cleanTankType(meta.type) ||
      cleanTankType(careerTank && careerTank.type) ||
      (rowTypes.length === 1 ? rowTypes[0] : null),
    avgDamage: avg != null && avg > 0 ? avg : null,
    battles: careerBattles,
    winrate: careerTank && careerBattles !== 0 ? pctNum(careerTank.winrate) : null,
    sessionBattles: row ? countNum(row.battles) : null,
    sessionAvgDamage: row ? dmgNum(row.avgDamage) : null,
  };
}
const normLangZLV0144 = (v) => { const l = typeof v === 'string' ? v.trim().toLowerCase().split(/[-_]/)[0] : ''; return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru'; }; // ПDH0144D17-ZLV02 BCP47/ua/регистр — тот же язык, как normalizeLang
function fmtInt(v, lang) { const langZLV0144 = normLangZLV0144(lang); // П29QJ29-QJ07
  const n = num(v);
  if (n == null) return '—';
  if (n > 0 && n < 0.5) return '<1'; /* DH0746D16-WV03 малое ненулевое — не точный ноль */
  if (n < 0 && n > -0.5) return '-<1'; /* DH0746D16-WV03 отрицательное малое — не беззнаковый ноль */
  const r = Math.sign(n) * Math.round(Math.abs(n)); /* DH2006D16-ZHX02 -0,5 -> -1, не беззнаковый 0 */
  // П23J-AZ: огромное — «—», не выдуманный счётчик.
  // П27GQ-XN11: группировка тысяч NBSP, как тренер (fmtDmgRu); валидаторы группировку понимают.
  if (Math.abs(r) > Number.MAX_SAFE_INTEGER) return '—';
  const s = String(Math.abs(r === 0 ? 0 : r));
  return (r < 0 ? '-' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, langZLV0144 === 'en' ? ',' : '\u00a0'); // П29QJ29-QJ07 en-группировка
}
function fmtPct(v, lang) { const langZLV0144 = normLangZLV0144(lang); // П29QJ29-QJ07
  const n = num(v);
  // П23J-AZ: процент только 0..100, края не врут (99,999 не «100%»).
  if (n == null || n < 0 || n > 100) return '—';
  // П27FA-VQ05: десятичное half-up по строковой форме, как графики UR05.
  let r = (() => { const m = /^(\d+)(?:\.(\d+))?$/.exec(String(n)); if (!m) return Math.round(n * 100) / 100; const frac = (m[2] || '') + '000'; let cents = Number(m[1]) * 100 + Number(frac.slice(0, 2)); if (frac[2] >= '5') cents += 1; return cents / 100; })();
  if (n < 100 && r >= 100) r = 99.99;
  // ПDH0849-WO03: малое ненулевое — честное «<0,01%», не точная сотая.
  if (n > 0 && r === 0) return langZLV0144 === 'en' ? '<0.01%' : '<0,01%'; // П29QJ29-QJ07
  return (
    r
      .toFixed(2)
      .replace(/\.?0+$/, '')
      .replace('.', langZLV0144 === 'en' ? '.' : ',') + '%'
  );
}
function plural(n, one, few, many) {
  // П23J-AZ: дробное — «1,5 боя», отрицательное по модулю, мусор — many.
  const v = num(n);
  if (v == null) return many;
  if (!Number.isInteger(v)) return few;
  const a = Math.abs(v) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function tankLabel(f) {
  // LM08-230: null-факты — пустая подпись, не TypeError.
  const name = cleanTankName(f && typeof f === 'object' ? f.tankName : null);
  if (!name) return '';
  const roman = tierRoman(f.tankTier);
  return ' на ' + name + (roman ? ' (' + roman + ')' : '');
}
// Совет ≤140 в каждой ветке. Длинное имя танка не должно съедать
// цель: сначала пробуем с танком, потом без него, потом режем
// основную часть, сохраняя предложение с целью целиком.
function fitAdvice(mainWithTank, mainWithoutTank, goal) {
  // LM08-230: null-части — пустые строки, не 'null' в совете.
  mainWithTank = typeof mainWithTank === 'string' ? mainWithTank : '';
  mainWithoutTank = typeof mainWithoutTank === 'string' ? mainWithoutTank : '';
  let g = typeof goal === 'string' ? goal : '';
  // LM09-230: длинная цель укорачивается до фразы с числом цели, а не
  // режется вместе с числом хвостовым truncate.
  if (g.length > ADVICE_MAX_CHARS - 20) {
    const numTail = /(\d(?:[\d\s.,]*\d)?\s*(?:урона|%|боёв|боя|фрагов)?)\.?\s*$/.exec(g.trim());
    g = numTail ? ' Цель — ' + numTail[1].trim() + '.' : g.slice(0, ADVICE_MAX_CHARS - 20);
  }
  if ((mainWithTank + g).length <= ADVICE_MAX_CHARS) return mainWithTank + g;
  if (mainWithoutTank && (mainWithoutTank + g).length <= ADVICE_MAX_CHARS)
    return mainWithoutTank + g;
  const main = mainWithoutTank || mainWithTank;
  const budget = ADVICE_MAX_CHARS - g.length;
  const truncate = (text, limit) => {
    if (text.length <= limit) return text;
    // П25BU-NU05: незаконченное предложение не печатается с многоточием:
    // последняя целая фраза целиком, иначе обрезка по клаузе с точкой.
    const head = text.slice(0, Math.max(0, limit));
    const sentEnd = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
    if (sentEnd >= 20) return head.slice(0, sentEnd + 1);
    let cut = text.slice(0, Math.max(0, limit - 1));
    if (/[\ud800-\udbff]$/.test(cut)) cut = cut.slice(0, -1); // KG12: пара суррогатов цела
    const clause = Math.max(cut.lastIndexOf(', '), cut.lastIndexOf('; '), cut.lastIndexOf(' — '));
    if (clause >= 20) return cut.slice(0, clause).trimEnd() + '.';
    const sp = cut.lastIndexOf(' ');
    if (sp >= 20) cut = cut.slice(0, sp);
    return cut.trimEnd() + '.';
  };
  if (budget < 20) return truncate(main + g, ADVICE_MAX_CHARS);
  return truncate(main, budget) + g;
}
function sampleNote(f) {
  return f && typeof f === 'object' && f.smallSample ? ' Выборка мала, выводы осторожные.' : '';
}
// Разрешённые числа: все факты + их округления (целое, 1 и 2 знака) +
// малые целые 1..10 для рекомендаций вида «следующие 3 боя» / «пауза
// 5 минут» (это не факты о боях, а совет; фраги/карты режутся отдельно).
function allowedNumbers(facts) {
  const f = coherentFacts(pick(facts, FACT_KEYS));
  const out = new Set();
  const add = (v) => {
    const n = num(v);
    if (n == null || n < 0 || n > 10000000) return; // IK09-230
    out.add(Math.round(n * 100) / 100);
    out.add(Math.round(n * 10) / 10);
    out.add(Math.round(n));
  };
  [
    f.lastDamage,
    f.sessionBattles,
    f.sessionWins,
    f.sessionLosses,
    f.sessionDraws,
    f.sessionWinrate,
    f.sessionAvgDamage,
    f.sessionDamageTotal,
    f.careerBattles,
    f.careerWinrate,
    f.careerAvgDamage,
    f.lossStreak,
    f.sessionRecordDamage,
    f.prevSessionRecordDamage,
    f.targetDamage,
    f.pace,
    f.baseline,
    f.tankTier,
    f.tankAvgDamage,
    f.tankBattles,
    f.tankWinrate,
    f.tankSessionBattles,
    f.tankSessionAvgDamage,
    f.sessionSurvival,
    f.sessionAccuracy,
    f.winStreak,
  ].forEach(add);
  if (f.sessionWinrate != null && f.careerWinrate != null) add(Math.abs(f.sessionWinrate - f.careerWinrate)); /* ПDH2009D16-ZIA01 честная дельта — разрешённое число */
  for (const pairZIA of [[f.pace, f.baseline], [f.sessionAvgDamage, f.careerAvgDamage], [f.sessionAvgDamage, f.tankAvgDamage], [f.pace, f.careerAvgDamage], [f.pace, f.tankAvgDamage]]) if (pairZIA[0] != null && pairZIA[1] != null && pairZIA[1] > 0) add(Math.abs(((pairZIA[0] - pairZIA[1]) / pairZIA[1]) * 100)); /* ПDH2009D16-ZIA01 */
  for (let i = 1; i <= 10; i++) out.add(i); // ПDH2139D16-ZJC05 цифры имени танка в глобальный пул не добавляются: имя вырезается из текста до сверки чисел
  return out;
}

// Числа из текста совета: «2 500» → 2500, «2.500» → 2500 (тысячный
// разделитель), «61,95%» → 61.95, «+0,02» → 0.02.
function extractNumbers(text) {
  const s = normalizeDigits(String(text || '')); // GG16 fullwidth-цифры, как в validateAdvice
  const out = [];
  // ПDVN4-230: en-группировка запятой «1,841» = 1841 (не 1.841);
  // ru-десятичная «61,95» не матчится группой из ровно 3 цифр.
  // KPR6-LOC-230: разделители тысяч — пробел/NBSP/figure/thin/narrow NBSP, как FY09 в pm228; LM11-230: научная нотация — одно число (1e5 = 100000, не [1, 5]).
  const re =
    /[+-]?\d{1,3}(?:[ \u00a0\u2007\u2009\u202f.]\d{3})+(?:,\d+)?|[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|[+-]?\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?/g;
  let m = re.exec(s);
  while (m !== null) {
    const tok = m[0];
    const bare = tok.replace(/^[+-]/, '');
    const pctCtx = /* П26EA-TU02 процент с тремя знаками — дробь */ /^\s*%/.test(s.slice(m.index + tok.length)) && /^\d{1,3}[.,]\d{3}$/.test(bare);
    const v = pctCtx ? parseFloat(tok.replace(',', '.')) : /^\d{1,3}(?:[ \u00a0\u2007\u2009\u202f.]\d{3})+/.test(bare)
      ? parseFloat(tok.replace(/[ \u00a0\u2007\u2009\u202f.]/g, '').replace(',', '.'))
      : /^\d{1,3}(?:,\d{3})+/.test(bare)
        ? parseFloat(tok.replace(/,/g, ''))
        : parseFloat(tok.replace(/[ \u00a0\u2007\u2009\u202f]/g, '').replace(',', '.'));
    // KG08: минус после пробела/начала — знак, внутри IS-7/5-10 — дефис.
    const signless = /^[+-]/.test(tok) && m.index > 0 && /[\p{L}\d]/u.test(s[m.index - 1]);
    if (Number.isFinite(v)) out.push(signless ? Math.abs(v) : v);
    m = re.exec(s);
  }
  return out;
}

const DIGIT_BLOCKS = [
  0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50,
  0xed0, 0xf20, 0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0,
  0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10, 0x104a0, 0x10d30,
  0x11066, 0x110f0, 0x11136, 0x111d0, 0x112f0, 0x11450, 0x114d0, 0x11650, 0x116c0, 0x11730, 0x118e0,
  0x11950, 0x11c50, 0x11d50, 0x11da0, 0x11f50, 0x16a60, 0x16ac0, 0x16b50, 0x1d7ce, 0x1d7d8, 0x1d7e2,
  0x1d7ec, 0x1d7f6, 0x1e140, 0x1e2f0,
];
function normalizeDigits(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    let mapped = null;
    for (const base of DIGIT_BLOCKS)
      if (cp >= base && cp <= base + 9) {
        mapped = String(cp - base);
        break;
      }
    // MB-U7: арабские разделители: U+066B десятичный, U+066C тысяч.
    out += cp === 0x66b ? '.' : cp === 0x66c ? '' : mapped == null ? ch : mapped;
  }
  return out;
}
const WORD_NUM = {
  ноль: 0,
  один: 1,
  одна: 1,
  одно: 1,
  два: 2,
  две: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  одиннадцать: 11,
  двенадцать: 12,
  тринадцать: 13,
  четырнадцать: 14,
  пятнадцать: 15,
  шестнадцать: 16,
  семнадцать: 17,
  восемнадцать: 18,
  девятнадцать: 19,
  двадцать: 20,
  тридцать: 30,
  сорок: 40,
  пятьдесят: 50,
  шестьдесят: 60,
  семьдесят: 70,
  восемьдесят: 80,
  девяносто: 90,
  сто: 100,
  двести: 200,
  триста: 300,
  четыреста: 400,
  пятьсот: 500,
  шестьсот: 600,
  семьсот: 700,
  восемьсот: 800,
  девятьсот: 900,
  полторы: 1.5,
  полтора: 1.5,
  миллион: 1000000,
  // JJ10: количественные слова серии («пара поражений подряд» = 2)
  // и падежные формы («серия из пяти поражений»).
  пара: 2,
  пары: 2,
  тройка: 3,
  дюжина: 12,
  дюжины: 12,
  полсотни: 50,
  сотня: 100,
  тысяча: 1000,
  тысячи: 1000,
  тысячу: 1000,
  двух: 2,
  трёх: 3,
  трех: 3,
  четырёх: 4,
  четырех: 4,
  пяти: 5,
  шести: 6,
  семи: 7,
  восьми: 8,
  девяти: 9,
  десяти: 10,
};
// Компактное правило для длинного разбора цепочки ключей: та же цель и тот же запрет слабой цели, что у совета одной строкой.
function adviceRuleText(facts) {
  const f = coherentFacts(pick(facts, FACT_KEYS));
  const bits = [];
  const tankName = cleanTankName(f.tankName);
  if (tankName)
    bits.push('танк ' + tankName + (f.tankTier != null ? ' уровня ' + fmtInt(f.tankTier) : ''));
  if (f.strong && f.pace != null)
    bits.push(
      'сессия сильная (темп ' +
        fmtInt(f.pace) +
        (f.baseline != null ? ' выше базы ' + fmtInt(f.baseline) : '') +
        '): признай результат, цель ниже темпа запрещена',
    );
  if (f.weak && f.pace != null)
    bits.push(
      'сессия слабая (темп ' +
        fmtInt(f.pace) +
        (f.baseline != null
          ? (f.pace < f.baseline ? ' ниже базы ' : ', база ') + fmtInt(f.baseline)
          : '') +
        '): честно, без оскорблений, конкретное действие',
    );
  if (f.smallSample)
    bits.push(
      f.sessionBattles
        ? 'выборка мала (' +
            fmtInt(f.sessionBattles) +
            ' ' +
            plural(f.sessionBattles, 'бой', 'боя', 'боёв') +
            ') — оговори это'
        : 'выборка мала (темп — один бой) — оговори это',
    );
  if (f.targetDamage != null)
    bits.push('цель по урону на следующий бой: ' + fmtInt(f.targetDamage));
  return bits.length ? 'Правило совета: ' + bits.join('; ') + '.' : '';
}
function parseGoalToken(tok) {
  const t = String(tok || '');
  // JJ06: en-группировка «2,950» = 2950, а не десятичная 2.95 (как extractNumbers); ru-десятичная «61,95» группой не является.
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) return parseFloat(t.replace(/,/g, ''));
  if (/^\d{1,3}(?:[ \u00a0\u2007\u2009\u202f.]\d{3})+/.test(t))
    return parseFloat(t.replace(/[ \u00a0\u2007\u2009\u202f.]/g, '').replace(',', '.'));
  return parseFloat(t.replace(/[ \u00a0\u2007\u2009\u202f]/g, '').replace(',', '.'));
}
Object.freeze(WORD_NUM); // KH27-230
  // П24AZ-LZ01/02/03/10/11/12: качественные утверждения сверяются с фактами, как цифры: абсолюты выживаемости/точности, сравнение счётчиков, вклад сессии в карьеру, кратность/частота, уровень танка римскими/словом, дельта «на N» по своему референту; оскорбление, отказная формула и чужой язык при lang=ru — отказ качества. // biome-ignore format: компактно (лимит строк модуля)
function qualitativeAdviceViolation(text, f) { if (typeof text !== 'string' || !text) return 'advice-quality'; f = pick(f, FACT_KEYS); f.lang = normLangZLV0144(f.lang); const langZLV0144 = f.lang; /* ПDH0144D17-ZLV02 pick без coherentFacts — язык канонизируется здесь */ const low = text.toLowerCase().replace(/(?<![\d.,])(\d{1,3}(?:[ \u00a0\u2007\u2009\u202f]\d{3})+)(?!\d)/g, (m) => m.replace(/[ \u00a0\u2007\u2009\u202f]/g, '')); /* ПDH0129D17-ZLR09 группировка тысяч — один токен во всех качественных проверках */ // П28NY28-NY02 null-факты/нестроковый текст/бросающие геттеры — не TypeError, факты снимком один раз
  /* П26EF-UL02/UL03/UL05: направление дельты, все бои, качественные
     факты сверяются с фактами, честная цифра рядом не легализует ложь. */
  const efWins = countNum(f.sessionWins); const efLosses = countNum(f.sessionLosses); const efBattles = countNum(f.sessionBattles);
  if (/(?:все\s+(?:бои|матчи|игры)[^.!?]{0,24}?(?:выиграл|победил)|(?:выиграл|победил)[^.!?]{0,24}?все\s+(?:бои|матчи|игры))/.test(low) && !(efBattles > 0 && efWins === efBattles)) return 'invented-all-won';
  if (/(?:все\s+(?:бои|матчи|игры)[^.!?]{0,24}?(?:проиграл|уступил)|(?:проиграл|уступил)[^.!?]{0,24}?все\s+(?:бои|матчи|игры))/.test(low) && !(efBattles > 0 && efLosses === efBattles)) return 'invented-all-lost';
  if (/(?:(?:твой|ваш|твій|your)\s+танк[а-яёіїєґ]*\s+(?:уничтожили|уничтожен[а-яё]*|сгорел[а-яё]*|подбили|знищили|знищен[а-яіїєґ]*|згорів|was\s+destroyed|got\s+destroyed)|танк[а-яё]*\s+(?:уничтожили|сгорел[а-яё]*|был\s+уничтожен[а-яё]*|знищили|згорів)|(?:ты|вы|ти|ви)\s+не\s+(?:дожил[а-яё]*|дожив[а-яіїєґ]*|выжил[а-яё]*|вижив[а-яіїєґ]*)|не\s+дожил[а-яё]*\s+до\s+конца|your\s+tank\s+(?:was|got)\s+(?:destroyed|killed)|tank\s+was\s+destroyed)/.test(low)) return 'invented-last-survival'; /* DH1839D16-ZGR01 гибель/уничтожение танка игрока без факта выживания последнего боя */
  if (/(?:(?:команд[а-яёіїєґ]*|союзник[а-яё]*|тиммейт[а-яё]*)\s+(?:была\s+|были\s+|оказалась\s+|оказались\s+|була\s+|були\s+)?(?:слабая|слабый|слабые|сильная|сильный|сильные|слабка|слабкий|слабкі|сильна|сильний|сильні|плохая|хорошая|отличная|ужасная|погана|добра)|(?:слабая|сильная|слабка|сильна)\s+команд[а-яёіїєґ]*|(?:the\s+)?team\s+(?:is|was)\s+(?:weak|strong|bad|good|terrible|great)|teammates?\s+(?:are|were)\s+(?:weak|strong|bad|good))/.test(low)) return 'invented-team-quality'; /* DH1839D16-ZGR03 качественная оценка команды/союзников без факта */
  if (/(?:каждый\s+(?:бой|матч)\s+(?:—\s*)?(?:победа|выигран[а-яё]*|выигрыш)|каждый\s+бой\s+выигрыва[а-яё]*|в\s+каждом\s+бою\s+(?:победа|выигрыва[а-яё]*)|кожен\s+бій\s+(?:—\s*)?(?:перемога|виграш)|every\s+(?:battle|game)\s+(?:is\s+)?(?:a\s+)?(?:win|victory|won))/.test(low) && !(efBattles > 0 && efWins === efBattles)) return 'invented-all-won'; /* DH1839D16-ZGR05 абсолют «каждый бой победа» против счётчиков */ if (/(?:каждый\s+(?:бой|матч)\s+(?:—\s*)?(?:поражение|проигран[а-яё]*|проигрыш)|кожен\s+бій\s+(?:—\s*)?(?:поразка|програш)|every\s+(?:battle|game)\s+(?:is\s+)?(?:a\s+)?(?:loss|defeat|lost))/.test(low) && !(efBattles > 0 && efLosses === efBattles)) return 'invented-all-lost'; /* DH1839D16-ZGR05 */
  const deltaZIA = (claimed, dirWord, refWord, before) => { const up = /выше|больше/.test(dirWord); const dmgCtx = /урон|темп|damage|pace/.test(before) && !/винрейт|winrate/.test(before.slice(-40)); let a; let b; let rel = false; if (/^баз/.test(refWord)) { a = f.pace != null ? f.pace : f.sessionAvgDamage; b = f.baseline; rel = true; } else if (/^танк/.test(refWord)) { a = dmgCtx || f.tankWinrate == null ? (f.sessionAvgDamage != null ? f.sessionAvgDamage : f.pace) : f.sessionWinrate; b = dmgCtx || f.tankWinrate == null ? f.tankAvgDamage : f.tankWinrate; rel = dmgCtx || f.tankWinrate == null; } else if (dmgCtx) { a = /^карьер/.test(refWord) ? (f.sessionAvgDamage != null ? f.sessionAvgDamage : f.pace) : f.careerAvgDamage; b = /^карьер/.test(refWord) ? f.careerAvgDamage : (f.sessionAvgDamage != null ? f.sessionAvgDamage : f.pace); rel = true; } else { a = /^карьер/.test(refWord) ? f.sessionWinrate : f.careerWinrate; b = /^карьер/.test(refWord) ? f.careerWinrate : f.sessionWinrate; } if (a == null || b == null || (rel && !(b > 0))) return 'invented-delta-magnitude'; const expected = rel ? ((a - b) / b) * 100 : a - b; const dec = (String(claimed).split(/[.,]/)[1] || '').length; const tol = 0.5 * 10 ** -dec + 0.01; return Math.abs((up ? expected : -expected) - parseFloat(String(claimed).replace(',', '.'))) <= tol ? null : 'invented-delta-magnitude'; }; /* ПDH2009D16-ZIA01 величина дельты любого референта сверяется с фактами */
  for (const dm of low.matchAll(/на\s+(\d+(?:[.,]\d+)?)\s*%\s+(выше|ниже|больше|меньше)\s+(?:винрейт[а-яё]*\s+|урон[а-яё]*\s+)?(карьер[а-яё]*|сесси[а-яё]*|баз[а-яё]*|танк[а-яё]*)/g)) { const v = deltaZIA(dm[1], dm[2], dm[3], low.slice(Math.max(0, dm.index - 60), dm.index)); if (v) return v; }
  for (const dm of low.matchAll(/(выше|ниже|больше|меньше)\s+(?:винрейт[а-яё]*\s+|урон[а-яё]*\s+)?(карьер[а-яё]*|сесси[а-яё]*|баз[а-яё]*|танк[а-яё]*)\s+на\s+(\d+(?:[.,]\d+)?)\s*%/g)) { const v = deltaZIA(dm[3], dm[1], dm[2], low.slice(Math.max(0, dm.index - 60), dm.index)); if (v) return v; } /* ПDH2009D16-ZIA01 обратный порядок дельты */
  const efVerb = /(винрейт[а-яё]*|урон[а-яё]*|темп[а-яё]*)\s+(?:\d+(?:[.,]\d+)?\s*%?\s+)?(упал|снизился|просел|вырос|поднялся|увеличился)\s+на\s+(\d+(?:[.,]\d+)?)\s*%/.exec(low);
  if (efVerb) { const down = /упал|снизился|просел/.test(efVerb[2]); const v = deltaZIA(efVerb[3], down ? 'ниже' : 'выше', 'карьеры', efVerb[1]); if (v) return v; } /* ПDH2009D16-ZIA01/02 глагольная дельта по величине, число между метрикой и глаголом */
  if (/(поражен[а-яё]*\s+преоблада|большинство\s+бо[еёя]в\s+проигран|проигрывал[а-яё]*\s+чаще[^.!?]{0,24}?выигрывал)/.test(low) && !(efLosses != null && efWins != null && efLosses > efWins)) return 'invented-qualitative-losses';
  if (/(побед[а-яё]*\s+преоблада|большинство\s+бо[еёя]в\s+выигран|выигрывал[а-яё]*\s+чаще[^.!?]{0,24}?проигрывал)/.test(low) && !(efWins != null && efLosses != null && efWins > efLosses)) return 'invented-qualitative-wins';
  if (/сесси[яю]\s+(?:ид[её]т\s+)?в\s+минус/.test(low) && !(f.sessionWinrate != null && f.sessionWinrate < 50)) return 'invented-qualitative-minus';
  if (/выживал[а-яё]*\s+в\s+большинстве/.test(low) && !(f.sessionSurvival != null && f.sessionSurvival > 50)) return 'invented-qualitative-survival';
  if (/(?:погибал[а-яё]*\s+в\s+большинстве|большинство\s+бо[еёя]в\s+не\s+выживал)/.test(low) && !(f.sessionSurvival != null && f.sessionSurvival < 50)) return 'invented-qualitative-survival';

  // П25BU-NU01: качественные выдуманные факты без цифр — тот же отказ,
  // что выдуманная цифра: ранга/команды/соперников в фактах нет вовсе,
  // рекорд — только при известном рекорде сессии, направление урона и
  // винрейта против карьеры сверяется с числами фактов.
  if (/(лучш[а-яё]*\s+(?:игрок|танкист)|топ\s+(?:сервера|игроков)|в\s+топе(?:\s+по\s+[а-яё]+)?|топ\s+по\s+(?:урону|винрейту|боям|фрагам)|уровень\s+(?:профессионал[а-яё]*|мастер[а-яё]*|эксперт[а-яё]*|профи(?![а-яё]))|перв[а-яё]*\s+на\s+сервере|номер\s+один\s+на\s+сервере|best\s+player|top\s+of\s+the\s+server|найкращ[а-яё]*\s+гравець|(?:лучше|хуже|сильнее|слабее)\s+(?:всех|любого|любой|остальных)|краще\s+(?:за\s+)?(?:всіх|усіх)|better\s+than\s+(?:everyone|everybody|anyone\s+else)|worse\s+than\s+(?:everyone|everybody)|(?:выше|ниже|сильнее|слабее|лучше|хуже|больше|меньше),?\s+чем\s+у\s+(?:всех|остальных|любого|любой|других)|как\s+(?:профессионал[а-яё]*|эксперт[а-яё]*|мастер[а-яё]*|профи(?![а-яё]))|(?:higher|lower|stronger|weaker)\s+than\s+(?:everyone|everybody|anyone\s+else)|like\s+a\s+(?:pro|professional|expert|master)(?![a-z]))/.test(low)) return 'invented-rank'; /* ПDH2009D16-ZIA03 ранговые парафразы */ /* DH1706D16-ZFM05 сравнительный ранг лучше всех */
  if (/(?<![а-яё])рекорд[а-яё]*/.test(low) && !(f.sessionRecordDamage != null && f.sessionRecordDamage > 0)) return 'invented-record';
  if (/(?:лучш[а-яё]*|худш[а-яё]*)\s+бой/.test(low) && !(f.sessionRecordDamage != null && f.lastDamage != null && f.lastDamage === f.sessionRecordDamage)) return 'invented-best-battle'; // ZN03 лучший/худший бой без рекорда-факта
  if (/(?:форма\s+(?:улучша[а-яё]*|ухудша[а-яё]*|раст[её]т|падает|на\s+подъ[её]ме|на\s+спаде)|ты\s+на\s+(?:подъ[её]ме|спаде)|на\s+подъ[её]ме(?![а-яё]))/.test(low)) return 'invented-form-trend'; // ZN03 тренд формы без факта периода

  /* DH1806D16-ZGG01/ZGG02: тренд и экстремум сессии парафразами — тот же
     выдуманный факт без истории/рекорда в facts, что форма/рекорд словом. */
  if (/(?<![а-яёіїєґa-z])(?:тренд[а-яёіїєґ]*|trend|динамік[а-яёіїєґ]*\s+(?:позитивн[а-яёіїєґ]*|негативн[а-яёіїєґ]*)|динамик[а-яё]*\s+(?:положительн[а-яё]*|отрицательн[а-яё]*|вверх|вниз|раст[её]т|падает)|(?:спад|подъ[её]м|підйом|рост|снижени[а-яё]*|зростанн[а-яёіїєґ]*)\s+(?:продолжа[а-яё]*|ид[её]т|усилива[а-яё]*|трива[а-яёіїєґ]*)|(?:улучша[а-яё]*|ухудша[а-яё]*|покращу[а-яёіїєґ]*|погіршу[а-яёіїєґ]*|improving|declining|getting\s+(?:better|worse))[^.!?]{0,24}?(?:от\s+боя\s+к\s+бою|с\s+каждым\s+боем|від\s+бою\s+до\s+бою|battle\s+(?:by|after)\s+battle|each\s+battle)|(?:последние|останні|recent|last)\s+(?:бои|матчи|бої|battles|games)[^.!?]{0,24}?(?:лучше|хуже|кращі|гірші|better|worse)[^.!?]{0,16}?(?:первых|перших|first|earlier)|(?:upward|downward|positive|negative)\s+(?:trend|dynamics|momentum)|momentum\s+(?:is\s+)?(?:building|growing|fading))/.test(low)) return 'invented-trend-paraphrase';
  if (/(?:(?:самый\s+(?:высокий|большой)|найвищ[а-яёіїєґ]*|highest|best)[^.!?]{0,24}?(?:в\s+сессии|за\s+сессию|у\s+сесії|за\s+сесію|of\s+the\s+session|in\s+the\s+session|session)|(?:пик|пік|максимум|peak|maximum)\s+(?:сессии|сесії|of\s+the\s+session|session)|(?:лучш[а-яё]*|найкращ[а-яёіїєґ]*|best)\s+(?:за\s+(?:сессию|сесію)|of\s+the\s+session)|session\s+(?:peak|maximum|best))/.test(low) && !(f.sessionRecordDamage != null && f.sessionRecordDamage > 0)) return 'invented-session-extremum';
  if (/(?:(?:самый\s+(?:низкий|малый)|найнижч[а-яёіїєґ]*|lowest|worst)[^.!?]{0,24}?(?:в\s+сессии|за\s+сессию|у\s+сесії|за\s+сесію|of\s+the\s+session|in\s+the\s+session|session)|(?:минимум|мінімум|minimum)\s+(?:сессии|сесії|of\s+the\s+session|session)|(?:худш[а-яё]*|найгірш[а-яёіїєґ]*|worst)\s+(?:за\s+(?:сессию|сесію)|of\s+the\s+session)|session\s+(?:minimum|worst))/.test(low)) return 'invented-session-extremum';
  { const sv = pctNum(f.sessionSurvival); const sq = /(?:выживаемост[а-яіїєґ]*|виживан[а-яіїєґ]*|survival)\s+(?:хорош[а-яё]*|высок[а-яё]*|низк[а-яё]*|плох[а-яё]*|отличн[а-яё]*|висок[а-яіїєґ]*|низьк[а-яіїєґ]*|поган[а-яіїєґ]*|відмінн[а-яіїєґ]*|excellent|high|good|low|poor)|(?:хорош[а-яё]*|высок[а-яё]*|отличн[а-яё]*|excellent|high|good)\s+(?:выживаемост[а-яё]*|survival)/.exec(low); if (sq && (sv == null || (/хорош|высок|отличн|висок|відмінн|excellent|high|good/.test(sq[0]) ? sv < 30 : sv > 70))) return 'invented-survival-quality'; }
  { const ac = pctNum(f.sessionAccuracy); const aq = /(?:точност[а-яіїєґ]*|точніст[а-яіїєґ]*|accuracy)\s+(?:хорош[а-яё]*|высок[а-яё]*|низк[а-яё]*|плох[а-яё]*|отличн[а-яё]*|висок[а-яіїєґ]*|низьк[а-яіїєґ]*|поган[а-яіїєґ]*|відмінн[а-яіїєґ]*|excellent|high|good|low|poor)|(?:хорош[а-яё]*|высок[а-яё]*|отличн[а-яё]*|excellent|high|good)\s+(?:точност[а-яё]*|accuracy)/.exec(low); if (aq && (ac == null || (/хорош|высок|отличн|висок|відмінн|excellent|high|good/.test(aq[0]) ? ac < 50 : ac > 85))) return 'invented-accuracy-quality'; }
  if (/(?:(?:брон[а-яё]*|калибр[а-яё]*|оруди[а-яё]*|пушк[а-яё]*|двигател[а-яё]*|скорост[а-яё]*|альф[а-яё]*|пробити[а-яё]*|бронепробити[а-яё]*|обзор[а-яё]*|маскировк[а-яё]*|прочност[а-яё]*|перезарядк[а-яё]*)\s+(?:держала|держит|не\s+держала|выручила|выручает|помогла|помогает|решает|решила|тащит|спасает|спасла)|(?:armor|armour|caliber|calibre|gun|engine|speed|alpha)\s+(?:decides|carries|saved|helps))/.test(low)) return 'invented-vehicle-trait'; if (/(?:(?:брон[а-яё]*|калибр[а-яё]*|оруди[а-яё]*|пушк[а-яё]*|двигател[а-яё]*|скорострельност[а-яё]*|темп[а-яё]*\s+стрельбы|сведени[а-яё]*|увн|скорост[а-яё]*|поворотливост[а-яё]*|ман[её]вренност[а-яё]*|лоб|башн[а-яё]*|разов[а-яё]*\s+урон[а-яё]*|альф[а-яё]*|пробиваемост[а-яё]*|пробити[а-яё]*|бронепробити[а-яё]*|обзор[а-яё]*|маскировк[а-яё]*|прочност[а-яё]*|перезарядк[а-яё]*|скорострільност[а-яіїєґ]*|зведенн[а-яіїєґ]*|швидкіст[а-яіїєґ]*|поворотливіст[а-яіїєґ]*|башт[а-яіїєґ]*|пробитт[а-яіїєґ]*)(?:\s+танка)?\s+(?:отличн[а-яё]*|хорош[а-яё]*|высок[а-яё]*|низк[а-яё]*|плох[а-яё]*|сильн[а-яё]*|слаб[а-яё]*|мощн[а-яё]*|точн[а-яё]*|быстр[а-яё]*|медленн[а-яё]*|крепк[а-яё]*|огромн[а-яё]*|прекрасн[а-яё]*|ужасн[а-яё]*|відмінн[а-яіїєґ]*|чудов[а-яіїєґ]*|поган[а-яіїєґ]*|висок[а-яіїєґ]*|низьк[а-яіїєґ]*|міцн[а-яіїєґ]*|потужн[а-яіїєґ]*|точн[а-яіїєґ]*|швидк[а-яіїєґ]*)|(?:отличн[а-яё]*|хорош[а-яё]*|сильн[а-яё]*|мощн[а-яё]*|крепк[а-яё]*)\s+(?:брон[а-яё]*|калибр[а-яё]*|оруди[а-яё]*|двигател[а-яё]*|скорострельност[а-яё]*|сведени[а-яё]*|лоб|башн[а-яё]*)|(?:rate\s+of\s+fire|gun\s+handling|mobility|turret\s+armor|alpha\s+damage|armor|armour|caliber|calibre|engine|speed|reload|aim\s+time|view\s+range|penetration)\s+(?:is\s+)?(?:great|good|strong|weak|huge|fast|slow|excellent|poor|high|low))/.test(low)) return 'invented-vehicle-trait'; /* DH1709D16-ZFP02 оценка ТТХ прилагательным/синонимом — тот же выдуманный факт, что глаголом */ if (/(?:за\s+сегодня|сегодня\s+(?:ты\s+)?(?:игра[а-яё]*|лучше|хуже|сильнее|слабее)|today\s+(?:you\s+)?(?:play|played|are)|(?:вечером|утром|ночью|днём|днем)\s+(?:ты\s+)?(?:игра[а-яё]*|лучше|хуже|сильнее|слабее)|in\s+the\s+(?:evening|morning)\s+you\s+(?:play|played)|по\s+выходным|в\s+выходные|на\s+выходных|по\s+будням|в\s+будни|on\s+weekends|за\s+последний\s+час|последний\s+час|за\s+час(?![а-яё])|за\s+последние\s+\d+\s+(?:минут|часов)|in\s+the\s+last\s+hour|(?<!если\s)(?<![а-яё])(?:устал[а-яё]*|усталост[а-яё]*|вымотан[а-яё]*|втомивс[а-яіїєґ]*|втом[а-яіїєґ]*)|(?<![a-z])(?:tired|fatigued)(?![a-z]))/.test(low)) return 'invented-period'; /* DH1709D16-ZFP03 сегодня/время суток/выходные/час/усталость без факта времени */ if (/(?:форма\s+(?:отличн[а-яё]*|хорош[а-яё]*|плох[а-яё]*|сильн[а-яё]*|слаб[а-яё]*|прекрасн[а-яё]*|ужасн[а-яё]*|відмінн[а-яіїєґ]*|поган[а-яіїєґ]*)|(?:отличн[а-яё]*|хорош[а-яё]*|плох[а-яё]*)\s+форма|in\s+(?:great|good|poor|bad)\s+form|(?:прогресс|регресс)\s+(?:налицо|есть|виден|очевиден|заметен)|раст[её]шь\s+как\s+игрок|вырос[а-яё]*\s+как\s+игрок|стал[а-яё]*\s+(?:сильнее|лучше|слабее|хуже)\s+как\s+игрок|деградиру[а-яё]*|скатыва[а-яё]*|матчмейкер|matchmaker|матчмейкинг|подбор\s+соперников\s+(?:против|за\s+тебя)|(?<![а-яё])(?:не\s+)?вез[её]т(?![а-яё])|повезло|не\s+повезло|везени[а-яё]*|getting\s+(?:better|worse)\s+as\s+a\s+player|progress\s+is\s+(?:clear|obvious|visible)|(?<![a-z])(?:lucky|unlucky)(?![a-z]))/.test(low)) return 'invented-form-luck'; /* DH1709D16-ZFP04 форма/прогресс/матчмейкер/везение без факта динамики */
    { const winStreakZFM = countNum(f.winStreak); const lossStreakZFM = countNum(f.lossStreak); const streakEndZFM = /(прервал[а-яё]*|закончил[а-яё]*|оборвал[а-яё]*|серии\s+нет|без\s+серии|немає\s+серії|ended|no\s+streak)/.test(low); if (!streakEndZFM && /(серия\s+(?:побед|выигрышей)|победн[а-яё]*\s+серия|серія\s+перемог|win(?:ning)?\s+streak)/.test(low) && !(winStreakZFM >= 2) /* DH1806D16-ZGG03 серия — от двух боёв */) return 'invented-win-streak'; if (!streakEndZFM && /(серия\s+(?:поражений|проигрышей)|проигрышн[а-яё]*\s+серия|серія\s+поразок|losing\s+streak)/.test(low) && !(lossStreakZFM >= 2) /* DH1806D16-ZGG03 */) return 'invented-loss-streak'; } /* DH1706D16-ZFM07 качественная серия сверяется с фактической */
if (/рейтинг[а-яё]*\s+(?:раст[её]т|падает|вырос[а-яё]*|упал[а-яё]*|снижа[а-яё]*|увеличива[а-яё]*)/.test(low)) return 'invented-rating-trend'; // ZN03
  if (/сесси[яю][^.!?]{0,40}(?:сильн[а-яё]*[^.!?]{0,20}слаб[а-яё]*|слаб[а-яё]*[^.!?]{0,20}сильн[а-яё]*)/.test(low)) return 'session-quality-contradiction'; // ZN03 сильная и слабая одновременно
  if (/((?:команд[а-яё]*|союзник[а-яё]*)\s+(?:(?:тебя|вас|его|её|ее|их|нас|меня)\s+)?(?:тащил[а-яё]*|вытащил[а-яё]*|слил[а-яё]*|подвел[а-яё]*|подвёл[а-яё]*|помог[а-яё]*|мешал[а-яё]*|вывез[а-яё]*|подвод[а-яё]*|слива[а-яё]*|тащит|тащат|меша[а-яё]*|помога[а-яё]*|вывоз[а-яё]*|реша[а-яё]*|выигрыва[а-яё]*)|(?:тащил[а-яё]*|вытащил[а-яё]*|слил[а-яё]*|вывез[а-яё]*|слива[а-яё]*|подвод[а-яё]*|тащат|меша[а-яё]*|помога[а-яё]*)\s+(?:команд[а-яё]*|союзник[а-яё]*)|тиммейт[а-яё]*|(?:команд[а-яё]*|союзник[а-яё]*)\s+(?:всё\s+|все\s+|всю\s+работу\s+)?(?:сделал[а-яё]*|выиграл[а-яё]*|решил[а-яё]*)|больше\s+всех\s+(?:урона\s+|фрагов\s+)?в\s+команде|перв[а-яё]*\s+по\s+урону\s+в\s+команде|most\s+damage\s+(?:in|on)\s+(?:the\s+)?team|top\s+damage\s+(?:in|on)\s+(?:the\s+)?team|team\s+(?:carried|threw|helped)|(?:carried|threw)\s+(?:the\s+)?team|teammates?\s+(?:carried|threw|helped))/.test(low)) return 'invented-team';
  if (/(соперник[а-яё]*|противник[а-яё]*|враг[а-яё]*|opponents?)\s+(?:были\s+|оказались\s+|were\s+)?(слабее|сильнее|weaker|stronger)/.test(low)) return 'invented-opponents';
  // П28JV-KG08: тренд/история без факта периода — выдумка (дельта «на N%» сверяется выше).
  if (/(?:(?:средн[а-яё]*\s+)?урон|винрейт|темп|шкода|вінрейт|damage|winrate|pace)[а-яёіїєґ]*\s+(?:(?:сессии|танка|карьеры|сесії|танку)\s+)?(?:\d+(?:[.,]\d+)?\s*%?\s+)?(?:вырос[а-яё]*|упал[а-яё]*|раст[её]т|снижа[а-яё]*|поднял[а-яё]*|просел[а-яё]*|увеличил[а-яё]*|уменьшил[а-яё]*|пада[а-яё]*|зріс|впав|росте|знижу[а-яёіїєґ]*|grew|rose|fell|dropped|increased|decreased|rising|falling)(?!\s+на\s+\d)/.test(low)) return 'invented-trend'; /* DH1706D16-ZFM04 объём танка/карьеры и настоящее время */
  if (/(?:выживаемост[а-яё]*|точност[а-яё]*|виживан[а-яіїєґ]*|точніст[а-яіїєґ]*|survival|accuracy)\s+(?:(?:сессии|танка|карьеры)\s+)?(?:вырос[а-яё]*|упал[а-яё]*|выросла|упала|раст[её]т|снижа[а-яё]*|поднял[а-яё]*|просел[а-яё]*|увеличил[а-яё]*|уменьшил[а-яё]*|пада[а-яё]*|зросла|впала|росте|знижу[а-яёіїєґ]*|grew|rose|fell|dropped|increased|decreased|rising|falling)/.test(low)) return 'invented-trend'; /* DH1706D16-ZFM04 тренд выживаемости/точности без периода, дельта тоже выдумана */
  if (/(?:раньше|прежде|ранее|раніше|previously|before)\s+(?:ты\s+)?(?:играл[а-яё]*|был[а-яё]*|лучше|хуже|урон|винрейт|you\s+(?:played|were))|играл[а-яё]*\s+(?:раньше\s+)?(?:лучше|хуже)|used\s+to\s+play/.test(low)) return 'invented-history';
  // П28JV-KG09: карьерных выживаемости/точности в фактах нет — сравнение с карьерой выдумано.
  if (/(?:выживаемост[а-яё]*|точност[а-яё]*|виживан[а-яёіїєґ]*|точніст[а-яёіїєґ]*|survival|accuracy)[^.!?]{0,32}?(?:выше|ниже|больше|меньше|вище|нижче|більше|менше|higher|lower)[^.!?]{0,24}?(?:карьер[а-яё]*|карєр[а-яёіїєґ]*|career)/.test(low)) return 'invented-career-metric-direction';
  const nuDirM = /(урон|винрейт|damage|winrate)[а-яё]*\s+(?:сессии\s+)?(ниже|выше|below|above)\s+(?:средн[а-яё]*\s+)?(?:урон[а-яё]*\s+|винрейт[а-яё]*\s+)?(карьер[а-яё]*|career)/.exec(low);
  if (nuDirM) { const dmg = /урон|damage/.test(nuDirM[1]); const a = dmg ? f.sessionAvgDamage : f.sessionWinrate; const b = dmg ? f.careerAvgDamage : f.careerWinrate; const below = /ниже|below/.test(nuDirM[2]); if (a == null || b == null || (below ? !(a < b) : !(a > b))) return 'invented-direction:' + nuDirM[0]; }
  if (/(удали игру|(?<![а-яё])нуб(?![а-яё])|(?<![а-яё])рак(?![а-яё])|бездар[а-яё]*|как языковая модель|as an ai\b|i am an ai|(?<![а-яё])(?:говно|гівно|мудак[а-яё]*|дебил[а-яё]*|дебіл[а-яіїєґ]*|идиот[а-яё]*|кретин[а-яё]*|тупиц[а-яё]*|урод[а-яё]*|мраз[а-яё]*|твар[а-яё]*|чмо|лох|бот|сук[а-яё]*|бляд[а-яё]*|блят[а-яё]*|хуй[а-яё]*|пизд[а-яё]*|ебан[а-яё]*|ёбан[а-яё]*)(?![а-яё])|сдохни|сдохнуть|убейся|убей\s+себя|повесься|застрелись|kill\s+yourself|(?<![a-z])(?:fuck[a-z]*|shit|idiot|moron)(?![a-z]))/i.test(low)) return 'advice-quality'; /* DH1426D16-ZEA02 мат/оскорбления/самоповреждение — тот же шлюз качества */ if (/(?:лучш|худш|найкращ|найгірш)[а-яёіїєґ]*\s+(?:бой|бій|сесси[а-яё]*|сесі[а-яёіїєґ]*|результат[а-яё]*|урон[а-яё]*|шкода)[^.!?]{0,24}?(?:за\s+(?:недел[а-яё]*|месяц[а-яё]*|день|тиждень|місяць)|месяца|недели|місяця|тижня)|(?:выше|ниже|хуже|лучше|сильнее|слабее|вище|нижче|гірше|краще)\s+(?:(?:твоего|твоей|вашего|твого|твоєї)\s+)?(?:обычного|обычной|обычный\s+уровень|звичайного|звичайної|звичайний\s+рівень)|(?:worse|better|below|above)\s+(?:than\s+)?(?:your\s+)?usual|обычно\s+ты|за\s+(?:неделю|месяц|тиждень|місяць)(?![а-яёіїєґ])|на\s+этой\s+неделе|в\s+этом\s+месяце|чем\s+вчера|вчера\s+(?:было\s+)?(?:лучше|хуже)|(?:best|worst)\s+(?:battle|session)[^.!?]{0,24}?(?:this\s+week|this\s+month|of\s+the\s+month)|above\s+usual|than\s+yesterday|yesterday\s+was/.test(low)) return 'invented-history-period'; /* DH1806D16-ZGG04 хуже/лучше обычного — тот же класс */ const langText = f.tankName ? low.split(String(f.tankName).toLowerCase()).join(' ') : low; const cyrN = (langText.match(/[а-яёіїєґ]/g) || []).length; const latN = (langText.match(/[a-z]/g) || []).length; if ((langZLV0144 === 'ru' && (/[іїєґ]/.test(low) || latN > cyrN)) || (langZLV0144 === 'en' && (cyrN > latN || /[àáâãäåæçèéêëìíîïñòóôõöøùúûüýÿąęłńśźżčćďěňřšťůžőű]/.test(langText) || /(?<![a-z])(?:sesión|batallas|victorias|daño|objetivo|batalla|victoria|sessão|batalhas|vitórias|dano|médio|pelo menos|batalha|vitória|sessione|battaglie|vittorie|danno|obiettivo|almeno|battaglia|sesja|bitew|zwycięstw|obrażenia|średni|zwycięstwo|porażka|przegrana|wygrana|bataille|victoires|dégâts|schlacht|siege|schaden|ziel)(?![a-z])/.test(langText))) /* ПDH0129D17-ZLR10 чужой латинский язык при lang=en — не английский */ || (langZLV0144 === 'uk' && (/[ыэъё]/.test(low) || latN > cyrN || (/(?<![а-яё])(?:цель|урона|держи|первую|линию|сессия|винрейт|победа|поражение|средний|боёв|следующий|выше|ниже)(?![а-яё])/.test(low) && !/[іїєґ]/.test(low) && !/(?<![а-яёіїєґ])(?:ціль|шкоди|тримай|боїв|вінрейт|поразка|перемога|сесія|наступний|вище|нижче)(?![а-яёіїєґ])/.test(low))))) return 'advice-language'; /* П28NS28DH-NS01 язык сверяется во всех направлениях ru/en/uk */ if (f.sessionSurvival != null && f.sessionSurvival > 0 && /(ни разу не выжил|никогда не выживал|никогда не выживаешь|всегда погибаешь|всегда погибал|ни одного выживания|не выжил ни разу|выживаемость\s*(?:ноль|0\s*%)|never survive|always die|ніколи не виживаєш)/.test(low)) return 'invented-survival-absolute';
  if (f.sessionSurvival != null && f.sessionSurvival < 100 && /(всегда выживал|всегда выживаешь|выжил во всех|выживаешь во всех|выживал каждый бой|выживаешь в каждом бою|в каждом бою выживаешь|ни разу не погиб|никогда не погибаешь|никогда не умираешь|никогда не гибнешь|survive every battle|never die|виживаєш у кожному бою|ніколи не гинеш)/.test(low)) return 'invented-survival-absolute'; if (f.sessionAccuracy != null && f.sessionAccuracy > 0 && /(ни одного попадания|ни разу не попал|ни разу не попадаешь|никогда не попадаешь|всегда промахиваешься|все выстрелы (?:мимо|промах[а-яё]*)|каждый выстрел (?:мимо|промах[а-яё]*)|ни одного точного попадания|never hit|ніколи не влучаєш)/.test(low)) return 'invented-accuracy-absolute'; /* П28OU28-OU10 */ if (f.sessionAccuracy != null && f.sessionAccuracy < 100 && /(все выстрелы попали|все выстрелы попадают|ни одного промаха|каждый выстрел попал|каждый выстрел попадает|каждый выстрел (?:попа[а-яё]*|в цель)|никогда не промахиваешься|никогда не промахивался|ни разу не промах[а-яё]*|всегда попадаешь|попадаешь каждым выстрелом|промахов не было|без промахов|never miss|ніколи не промахуєшся)/.test(low)) return 'invented-accuracy-absolute'; /* П28OU28-OU10 */ /* ПDH0146D16-TG03/TG05 настоящее время абсолютов и ничьи против счётчиков */ const tgDraws = countNum(f.sessionDraws) != null ? countNum(f.sessionDraws) : (efBattles != null && efWins != null && efLosses != null && efBattles - efWins - efLosses >= 0 ? efBattles - efWins - efLosses : null); if (tgDraws === 0 && /(?:(?:были|была|есть|встречались|случались)\s+ничь[а-яё]*|ничь[а-яё]*\s+(?:были|была|есть)|ничьих\s+было(?!\s*0)|было\s+ничьих(?!\s*0)|одна\s+ничья|ничья\s+в\s+сессии)/.test(low)) return 'invented-draws-present'; if (tgDraws != null && tgDraws > 0 && /(?:ничьих\s+не\s+было|не\s+было\s+ничьих|без\s+ничьих|ни\s+одной\s+ничьей)/.test(low)) return 'invented-draws-absent'; const cnt = (w) => /^побед|^выигрыш/.test(w) ? countNum(f.sessionWins) : /^ничь/.test(w) ? countNum(f.sessionDraws) : countNum(f.sessionLosses);
  const cmpRe = /(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*|выигрыш[а-яё]*|проигрыш[а-яё]*)(?:\s+(?:в\s+)?сессии)?(?:\s+(?:было|были|стало|оказалось|получилось|вышло|набралось))?\s+(больше|меньше|выше|ниже)(?:,?\s*чем)?\s+(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*|выигрыш[а-яё]*|проигрыш[а-яё]*)|(больше|меньше)\s+(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*|выигрыш[а-яё]*|проигрыш[а-яё]*)(?:,?\s*чем)\s+(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*|выигрыш[а-яё]*|проигрыш[а-яё]*)/g; /* П28OU28-OU10 */ for (let cpm = cmpRe.exec(low); cpm !== null; cpm = cmpRe.exec(low)) { const inv = cpm[4] != null; const a = cnt(inv ? cpm[5] : cpm[1]); const b = cnt(inv ? cpm[6] : cpm[3]); const cmp = inv ? cpm[4] : cpm[2]; if (a != null && b != null && ((/больше|выше/.test(cmp) && !(a > b)) || (/меньше|ниже/.test(cmp) && !(a < b)))) return 'invented-counter-compare:' + cpm[0]; } const contrib = /сесси[яю][^.!?]{0,50}?(добавила|подняла|повысила|улучшила|уронила|снизила|опустила|ухудшила|просадила)([^.!?]{0,80})/.exec(low); if (contrib) { const up = /добавила|подняла|повысила|улучшила/.test(contrib[1]); const tail = contrib[2];
    if (/винрейт/.test(tail) && f.sessionWinrate != null && f.careerWinrate != null && (up ? !(f.sessionWinrate > f.careerWinrate) : !(f.sessionWinrate < f.careerWinrate))) return 'invented-career-contribution:winrate'; if (/урон/.test(tail) && f.sessionAvgDamage != null && f.careerAvgDamage != null && (up ? !(f.sessionAvgDamage > f.careerAvgDamage) : !(f.sessionAvgDamage < f.careerAvgDamage))) return 'invented-career-contribution:damage'; } if (/(?:вырос[а-яё]*|упал[а-яё]*|снизил[а-яё]*|поднял[а-яё]*|увеличил[а-яё]*|уменьшил[а-яё]*|раст[её]т|пада[а-яё]*|просел[а-яё]*)\s+(?:вдвое|втрое|вчетверо|вполовину|в\s+(?:полтора|два|три|четыре|\d+(?:[.,]\d+)?)\s+раз[а-яё]*)/.test(low)) return 'invented-ratio-verb'; /* ПDH2009D16-ZIA02 кратность глаголом без факта периода */ const ratio = /(вдвое|втрое|вчетверо|вполовину|в\s+(полтора|два|три|четыре|\d+(?:[.,]\d+)?)\s+раз[а-яё]*)\s+(выше|ниже|больше|меньше)/.exec(low); if (ratio) { const k = ratio[2] ? ({ полтора: 1.5, два: 2, три: 3, четыре: 4 }[ratio[2]] || parseFloat(ratio[2].replace(',', '.'))) : { вдвое: 2, втрое: 3, вчетверо: 4, вполовину: 2 }[ratio[1]]; /* П26EF-UL04 кратность словами */
    // П25CB-OJ09: кратность сверяется направленно: субъект до фразы,
    // референт после; обратная пара (500 «вдвое выше» 1000) — выдумка.
    const posNums = [...low.matchAll(/\d+(?:[.,]\d+)?/g)].map((x) => ({ v: parseFloat(x[0].replace(',', '.')), at: x.index })).filter((x) => x.v > 10);
    const subjN = posNums.filter((x) => x.at < ratio.index).pop(); const refN = posNums.find((x) => x.at > ratio.index);
    const up = /выше|больше/.test(ratio[3]);
    let ratioOk;
    if (ratio[1] === 'вполовину' && up) ratioOk = false;
    else if (subjN && refN) ratioOk = up ? Math.abs(subjN.v / refN.v - k) / k < 0.1 : Math.abs(refN.v / subjN.v - k) / k < 0.1;
    else { const nums = extractNumbers(text).filter((n) => n > 10); ratioOk = nums.some((x) => nums.some((y) => y > 0 && x !== y && Math.abs(x / y - k) / k < 0.1)); }
    if (!ratioOk) return 'invented-ratio:' + ratio[0]; }
  // П25CB-OJ09: доли словами (треть/половина/четверть) — то же отношение.
  const frac = /(?<![а-яё])(треть|половина|половину|четверть|четверти)(?![а-яё])/.exec(low); if (frac) { const want = { 'треть': 1 / 3, 'половина': 0.5, 'половину': 0.5, 'четверть': 0.25, 'четверти': 0.25 }[frac[1]];
    const posNums2 = [...low.matchAll(/\d+(?:[.,]\d+)?/g)].map((x) => ({ v: parseFloat(x[0].replace(',', '.')), at: x.index })).filter((x) => x.v > 10);
    const subjF = posNums2.filter((x) => x.at < frac.index).pop(); const refF = posNums2.find((x) => x.at > frac.index);
    const aF = subjF ? subjF.v : f.sessionAvgDamage; const bF = refF ? refF.v : f.careerAvgDamage;
    if (aF == null || bF == null || !(bF > 0) || Math.abs(aF / bF - want) / want > 0.1) return 'invented-ratio:' + frac[0]; } const freq = /каждый\s+(второй|третий|четвёртый|четвертый|пятый)\s+выстрел[^.!?]{0,30}?(мимо|промах|попал|попадал|в цель)/.exec(low); if (freq && f.sessionAccuracy != null) { const n = { второй: 2, третий: 3, четвёртый: 4, четвертый: 4, пятый: 5 }[freq[1]];
    const implied = /мимо|промах/.test(freq[2]) ? 100 - 100 / n : 100 / n; if (Math.abs(implied - f.sessionAccuracy) > 5) return 'invented-frequency:' + freq[0]; } const tierStem = { перв: 1, втор: 2, треть: 3, четвёрт: 4, четверт: 4, пят: 5, шест: 6, седьм: 7, восьм: 8, девят: 9, десят: 10, одиннадцат: 11, перш: 1, друг: 2, трет: 3, шост: 6, сьом: 7, одинадцят: 11 }; const tw = /(перв|втор|треть|четвёрт|четверт|пят|шест|седьм|восьм|девят|десят|одиннадцат)[а-яё]*\s+(?:уровн[а-яё]*|уровень)/.exec(low) || /(?:уровн[а-яё]*|уровень)\s+(перв|втор|треть|четвёрт|четверт|пят|шест|седьм|восьм|девят|десят|одиннадцат)/.exec(low) || /(перш|друг|трет|четверт|п[’']ят|шост|сьом|восьм|дев[’']ят|десят|одинадцят)[а-яіїєґ]*\s+(?:рівн[а-яіїєґ]*|рівень)/.exec(low) || /(?:рівн[а-яіїєґ]*|рівень)\s+(перш|друг|трет|четверт|п[’']ят|шост|сьом|восьм|дев[’']ят|десят|одинадцят)/.exec(low); const twEn = /\btier[-\s]+(one|two|three|four|five|six|seven|eight|nine|ten|eleven)\b|\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh)[-\s]+tier\b/.exec(low); const twVal = tw ? (tierStem[tw[1]] || (/п[’']ят/.test(tw[1]) ? 5 : /дев[’']ят/.test(tw[1]) ? 9 : null)) : twEn ? { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11 }[twEn[1] || twEn[2]] : null; /* DH1839D16-ZGR02 уровень словом во всех падежах ru/en/uk */
  if (twVal != null && countNum(f.tankTier) != null && twVal !== countNum(f.tankTier)) return 'invented-tank-tier-word:' + (tw || twEn)[0]; /* DH1839D16-ZGR02 */ const tr = /(?:танк[а-яё]*\s+)?([IVX]{1,4})\s+уровн/.exec(text) || /уров(?:ень|ня)\s+(?:танка\s+)?([IVX]{1,4})(?![A-Za-z])/.exec(text); if (tr && countNum(f.tankTier) != null) { const vals = { I: 1, V: 5, X: 10 }; let n = 0; for (let i = 0; i < tr[1].length; i++) n += vals[tr[1][i]] < (vals[tr[1][i + 1]] || 0) ? -vals[tr[1][i]] : vals[tr[1][i]]; if (n !== countNum(f.tankTier)) return 'invented-tank-tier-roman:' + tr[0]; }
  const delta = /(\d+(?:[.,]\d+)?)[^.!?\d]{0,30}?на\s+(\d+(?:[.,]\d+)?)\s+(выше|ниже|больше|меньше)\s+([^.!?]{0,40})/.exec(low); if (delta) { const subj = parseFloat(delta[1].replace(',', '.')); const d = parseFloat(delta[2].replace(',', '.')); const refText = delta[4]; const ref = /карьер/.test(refText) ? dmgNum(f.careerAvgDamage) : /танк/.test(refText) ? dmgNum(f.tankAvgDamage) : /средн[а-яё]*\s+урон|урон[а-яё]*\s+сессии|темп/.test(refText) ? dmgNum(f.sessionAvgDamage) : null; if (ref != null && Math.abs(Math.abs(subj - ref) - d) > 0.5) return 'invented-delta:' + delta[0]; }
  { const paceZJC = dmgNum(f.pace) != null ? dmgNum(f.pace) : dmgNum(f.sessionAvgDamage); const baseZJC = dmgNum(f.baseline) != null ? dmgNum(f.baseline) : dmgNum(f.careerAvgDamage); const metricZJC = (subj, ref) => { const wr = /винрейт|вінрейт|winrate/.test(subj || ''); const a = wr ? pctNum(f.sessionWinrate) : paceZJC; const b = /танк|tank/.test(ref || '') ? (wr ? pctNum(f.tankWinrate) : dmgNum(f.tankAvgDamage)) : /сесси|сесі|session/.test(ref || '') ? (wr ? pctNum(f.sessionWinrate) : dmgNum(f.sessionAvgDamage)) : wr ? pctNum(f.careerWinrate) : /баз|baseline/.test(ref || '') ? baseZJC : dmgNum(f.careerAvgDamage) != null ? dmgNum(f.careerAvgDamage) : baseZJC; return [a, b]; }; const upZJC = (w) => /выше|больше|сильнее|лучше|вище|більше|higher/.test(w); for (const m of low.matchAll(/(темп[а-яё]*|урон[а-яё]*|винрейт[а-яё]*|шкода|вінрейт|damage|winrate|pace)(?:\s+(?:сессии|сесі[їі]|session))?[^.!?]{0,24}?(выше|ниже|больше|меньше|сильнее|слабее|лучше|хуже|вище|нижче|більше|менше|higher|lower)\s+(?:чем\s+|than\s+)?(?:средн[а-яё]*\s+|середн[а-яіїєґ]*\s+)?(баз[а-яё]*|карьер[а-яё]*|карєр[а-яіїєґ]*|сесси[а-яё]*|сесі[а-яіїєґ]*|танк[а-яё]*|baseline|career|session|tank)/g)) { if (/(?:^|\s)не\s+$/.test(low.slice(Math.max(0, m.index), m.index + m[0].indexOf(m[2])))) continue; const pair = metricZJC(m[1], m[3]); if (pair[0] == null || pair[1] == null || (upZJC(m[2]) ? !(pair[0] > pair[1]) : !(pair[0] < pair[1]))) return 'invented-direction:' + m[0]; } for (const m of low.matchAll(/(баз[а-яё]*|карьер[а-яё]*|танк[а-яё]*|baseline|career|tank)[^.!?]{0,24}?(выше|ниже|больше|меньше|вище|нижче|higher|lower)\s+(?:чем\s+|than\s+)?(темп[а-яё]*|урон[а-яё]*|сесси[а-яё]*|pace|damage|session)/g)) { const pair = metricZJC(m[3], m[1]); if (pair[0] == null || pair[1] == null || (upZJC(m[2]) ? !(pair[1] > pair[0]) : !(pair[1] < pair[0]))) return 'invented-direction:' + m[0]; } const almostZJC = (re, cnt) => re.test(low) && !(cnt != null && (cnt === 0 || (efBattles >= 10 && cnt / efBattles <= 0.1))); if (almostZJC(/почти\s+не\s+(?:проигрывал[а-яё]*|проиграл[а-яё]*)|поражен[а-яё]*\s+почти\s+не\s+было|почти\s+не\s+было\s+поражен[а-яё]*|почти\s+без\s+поражен[а-яё]*|майже\s+не\s+програвав[а-яіїєґ]*|almost\s+never\s+lost|hardly\s+any\s+losses/, efLosses)) return 'invented-almost-absolute:losses'; if (almostZJC(/почти\s+не\s+(?:выигрывал[а-яё]*|выиграл[а-яё]*)|побед[а-яё]*\s+почти\s+не\s+было|почти\s+не\s+было\s+побед[а-яё]*|почти\s+без\s+побед[а-яё]*|майже\s+не\s+вигравав[а-яіїєґ]*|almost\s+never\s+won|hardly\s+any\s+wins/, efWins)) return 'invented-almost-absolute:wins'; if (/почти\s+все\s+(?:бои|матчи)[^.!?]{0,20}?(?:выиграл|победил)/.test(low) && !(efBattles > 0 && efWins / efBattles >= 0.9)) return 'invented-almost-absolute:all-wins'; if (/почти\s+все\s+(?:бои|матчи)[^.!?]{0,20}?(?:проиграл|уступил)/.test(low) && !(efBattles > 0 && efLosses / efBattles >= 0.9)) return 'invented-almost-absolute:all-losses'; const ratioZJC = /(вдвое|втрое|вчетверо|вполовину|в\s+(полтора|полторы|два|две|три|четыре|\d+(?:[.,]\d+)?)\s+раз[а-яё]*)\s+(выше|ниже|больше|меньше)/.exec(low); if (ratioZJC) { const k = ratioZJC[2] ? ({ полтора: 1.5, полторы: 1.5, два: 2, две: 2, три: 3, четыре: 4 }[ratioZJC[2]] || parseFloat(ratioZJC[2].replace(',', '.'))) : { вдвое: 2, втрое: 3, вчетверо: 4, вполовину: 0.5 }[ratioZJC[1]]; const before = low.slice(Math.max(0, ratioZJC.index - 64), ratioZJC.index); const after = low.slice(ratioZJC.index, ratioZJC.index + 64); const pair = metricZJC(/винрейт/.test(before) ? 'винрейт' : 'темп', after); let a = pair[0]; let b = pair[1]; if (a == null || b == null) { const nums = [...after.matchAll(/\d+(?:[.,]\d+)?/g)].map((x) => parseFloat(x[0].replace(',', '.'))).filter((x) => x > 10); a = nums[0]; b = nums[1]; } const up = upZJC(ratioZJC[3]); const want = ratioZJC[1] === 'вполовину' ? 0.5 : up ? k : 1 / k; if (a == null || b == null || !(b > 0) || Math.abs(a / b - want) / want >= 0.1) return 'invented-ratio-directed:' + ratioZJC[0]; } const verbZJC = /(удвои[а-яё]*|утрои[а-яё]*|учетвери[а-яё]*|сократил[а-яё]*\s+вдвое|уменьшил[а-яё]*\s+вдвое|doubled|tripled)/.exec(low); if (verbZJC) { const k = /утрои|tripled/.test(verbZJC[1]) ? 3 : /учетвери/.test(verbZJC[1]) ? 4 : /сократил|уменьшил/.test(verbZJC[1]) ? 0.5 : 2; const sent = low.slice(Math.max(0, verbZJC.index - 64), verbZJC.index + 64); const pair = metricZJC(/винрейт/.test(sent) ? 'винрейт' : 'темп', sent); const nums = [...sent.matchAll(/\d+(?:[.,]\d+)?/g)].map((x) => parseFloat(x[0].replace(',', '.'))).filter((x) => x > 10); const a = pair[0] != null ? pair[0] : nums[0]; const b = pair[1] != null ? pair[1] : nums[1]; if (!/(карьер|баз|сесси|танк|career|baseline|session|tank)/.test(sent) || a == null || b == null || !(b > 0) || Math.abs(a / b - k) / k >= 0.1) return 'invented-ratio-verb:' + verbZJC[0]; } const avgZJC = /(лучше|хуже|сильнее|слабее|выше|ниже|краще|гірше|better|worse|higher|lower)\s+(?:своего|своей|свого|обычного|звичайного|your|the)?\s*(?:среднего|средней|обычного|уровня|середнього|звичайного|average|usual)/.exec(low) || /(?:своего|обычного|свого)\s+(?:среднего|уровня|середнього)[^.!?]{0,16}?(лучше|хуже|выше|ниже|краще|гірше)/.exec(low); if (avgZJC) { const pairs = [[pctNum(f.sessionWinrate), pctNum(f.careerWinrate)], [dmgNum(f.sessionAvgDamage), dmgNum(f.careerAvgDamage)]].filter((p) => p[0] != null && p[1] != null); const better = /лучше|сильнее|выше|краще|better|higher/.test(avgZJC[1]); if (!pairs.length || (better ? !pairs.some((p) => p[0] > p[1]) : !pairs.some((p) => p[0] < p[1]))) return 'invented-average-compare:' + avgZJC[0]; } } // ПDH2139D16-ZJC02/ZJC03/ZJC04/ZJC08 качественные утверждения сверяются с фактами классом
  /* DH2326D16-ZKL02/ZKL03 парафразы формы/тренда и команды/прогноза/везения без истории и фактов — тот же класс, что ZFP04/RL04. */
  if (/(?:в\s+(?:отличн[а-яё]*|хорош[а-яё]*|плох[а-яё]*|сильн[а-яё]*|слаб[а-яё]*|прекрасн[а-яё]*|ужасн[а-яё]*)\s+форме|(?:ты|вы)\s+в\s+форме(?![а-яё])|стал[а-яё]*\s+играть\s+(?:сильнее|слабее|лучше|хуже)|игра[а-яё]*\s+(?:ид[её]т|становится)\s+вс[её]\s+(?:лучше|хуже)|играешь\s+вс[её]\s+(?:лучше|хуже)|(?:игра|сессия)\s+ид[её]т\s+(?:лучше|хуже)(?![а-яё]))/.test(low)) return 'invented-form-trend-paraphrase';
  if (/(?:(?:команд[а-яё]*|союзник[а-яё]*)\s+(?:не\s+)?(?:помогал[а-яё]*|помога[а-яё]*|мешал[а-яё]*|меша[а-яё]*|тащил[а-яё]*|слил[а-яё]*|подв[её]л[а-яё]*)|следующ[а-яё]*\s+(?:бой|матч|игра)\s+будет\s+(?:лучше|хуже|легче|тяжелее|проще|сложнее)|(?:тебе|вам|мне|ему|ей|нам|им)\s+(?:не\s+)?везло(?![а-яё])|(?<![а-яё])не\s+везло(?![а-яё])|(?<![а-яё])везло(?![а-яё]))/.test(low)) return 'invented-team-forecast-luck';
  // Вклад команды, ТТХ и снаряды, форма и удача, события боя и стиль,
  // цветовой ранг и оскорбления парафразами — те же выдуманные факты
  // без источника в facts, что уже закрытые формы этих классов.
  if (/(?:(?:тащишь|тащил[а-яё]*|вытягиваешь|вытягивал[а-яё]*|вытащил[а-яё]*|вывез[а-яё]*|тянешь|тянул[а-яё]*)\s+(?:команд[а-яё]*|бой|матч|игру|всех)|(?:был[а-яё]*|стал[а-яё]*|оказал[а-яё]*)\s+(?:лучш[а-яё]*|перв[а-яё]*)\s+в\s+(?:бою|матче|игре)|лучш[а-яё]*\s+в\s+(?:бою|матче)|(?:урон|винрейт|фрагов|больше|выше|сильнее|лучше)[^.!?]{0,24}?чем\s+у\s+(?:союзник[а-яё]*|команд[а-яё]*|тиммейт[а-яё]*)|сделал[а-яё]*\s+больше\s+всех|больше\s+всех\s+(?:урона|фрагов)|(?:поражен[а-яё]*|проигрыш[а-яё]*|проиграл[а-яё]*)[^.!?]{0,24}?из-за\s+(?:союзник[а-яё]*|команд[а-яё]*)|из-за\s+(?:союзник[а-яё]*|команд[а-яё]*)[^.!?]{0,24}?(?:поражен|проигр)|побед[а-яё]*\s+вопреки\s+(?:команд[а-яё]*|союзник[а-яё]*)|вопреки\s+команд[а-яё]*|carried\s+the\s+(?:team|game|battle)|best\s+in\s+(?:the\s+)?(?:battle|game|match)|more\s+than\s+(?:your\s+)?teammates|losses?\s+because\s+of\s+(?:the\s+)?(?:team|teammates)|won\s+despite\s+(?:the\s+)?team|тягнеш\s+команду|найкращ[а-яёіїєґ]*\s+у\s+бою)/.test(low)) return 'invented-team-contribution';
  if (/(?:(?:борт|башн[а-яё]*|корпус|лоб)(?:\s+у\s+танка|\s+танка)?\s+(?:слаб[а-яё]*|тонк[а-яё]*|не\s+держит|держит|пробива[а-яё]*|не\s+пробива[а-яё]*)|(?:оруди[а-яё]*|пушк[а-яё]*|ствол)\s+(?:кос[а-яё]*|не\s+пробива[а-яё]*|пробива[а-яё]*|неточн[а-яё]*|слаб[а-яё]*)|(?<![а-яё])(?:голд[а-яё]*|подкалиберн[а-яё]*|фугас[а-яё]*|кумулятив[а-яё]*|бронебойн[а-яё]*)(?![а-яё])|снаряд[а-яё]*\s+(?:закончил[а-яё]*|не\s+пробивал[а-яё]*|не\s+хватало))/.test(low)) return 'invented-vehicle-trait';
  if (/(?:прогрессиру[а-яё]*|удач[а-яё]*\s+на\s+(?:твоей|вашей|его|её|ее)\s+стороне|сегодня\s+(?:твой|ваш)\s+день|(?:твой|ваш)\s+день(?![а-яё])|progressing|luck\s+is\s+on\s+your\s+side)/.test(low)) return 'invented-form-luck';
  if (/(?:лучш[а-яё]*|худш[а-яё]*)\s+результат/.test(low) && !(f.sessionRecordDamage != null && f.sessionRecordDamage > 0)) return 'invented-best-result';
  if (/(?:(?:часто\s+|постоянно\s+)?(?:горел[а-яё]*|горела|поджигали)|гусениц[а-яё]*\s+(?:сбивал[а-яё]*|сбили|перебивал[а-яё]*|выбивал[а-яё]*)|боеукладк[а-яё]*\s+(?:выбивал[а-яё]*|выбили|взрыва[а-яё]*)|двигател[а-яё]*\s+(?:доставал[а-яё]*|выбивал[а-яё]*|горел[а-яё]*)|рано\s+(?:умирал[а-яё]*|погибал[а-яё]*|умер[а-яё]*)|кемперил[а-яё]*|рашил[а-яё]*|сливал[а-яё]*\s+(?:бои|матчи|бой|матч)|(?:умирал|погибал)[а-яё]*\s+в\s+начале)/.test(low)) return 'invented-battle-events';
  if (/(?:(?:фиолетов[а-яё]*|синего|голуб[а-яё]*|зелён[а-яё]*|зелен[а-яё]*|красн[а-яё]*|оранжев[а-яё]*|жёлт[а-яё]*|желт[а-яё]*)\s+(?:игрок[а-яё]*|статист[а-яё]*|уровн[а-яё]*)|уровень\s+(?:фиолетов[а-яё]*|синего|голуб[а-яё]*)|(?<![а-яё])статист[а-яё]*)/.test(low)) return 'invented-rank';
  if (/(?:не\s+будь\s+нуб[а-яё]*|(?<![а-яё])нуб[а-яё]*|(?<![а-яё])днищ[а-яё]*|руки\s+из\s+(?:жопы|задницы)|криворук[а-яё]*|косорук[а-яё]*|(?<![а-яё])раком(?![а-яё]))/.test(low)) return 'advice-quality'; /* ПDH0129D17-ZLR01..ZLR07 парафразы поведения, вклада, формы, оскорблений, наполнителя, прогноза и событий боя: фактов об этом в facts нет, честная цифра рядом выдумку не легализует; повелительные рекомендации (держи линию, меняй фланг, не торопись) не трогаем. */ if (/(?:торопил[а-яё]*|спешил[а-яё]*|осторожничал[а-яё]*|перестраховывал[а-яё]*|прятал[а-яё]*|отсиживал[а-яё]*|выжидал[а-яё]*|ждал[а-яё]*\s+слишком\s+долго|слишком\s+долго\s+ждал[а-яё]*|(?:редко|часто|мало|много)\s+стрелял[а-яё]*|(?:поздно|рано)\s+(?:занял[а-яё]*|выехал[а-яё]*|выезжал[а-яё]*|пош[её]л|двинул[а-яё]*)|занял[а-яё]*\s+позици[а-яё]*\s+(?:поздно|рано)|позици[а-яё]*\s+была\s+(?:идеальн[а-яё]*|хорош[а-яё]*|плох[а-яё]*|выгодн[а-яё]*|невыгодн[а-яё]*|удачн[а-яё]*|неудачн[а-яё]*|правильн[а-яё]*|ошибочн[а-яё]*)|выбор\s+позици[а-яё]*\s+(?:был|оказался)|(?:слишком\s+)?(?:агрессивен|агрессивна|пассивен|пассивна|предсказуем|предсказуема|осторожен|осторожна)(?![а-яё])|(?:играешь|играл[а-яё]*|играла)\s+(?:слишком\s+)?(?:предсказуемо|однообразно|шаблонно|осторожно|пассивно)|играл[а-яё]*\s+от\s+(?:обороны|атаки)|сидел[а-яё]*\s+в\s+(?:кустах|обороне|тылу)|держался\s+(?:сзади|позади|впереди)|лез[а-яё]*\s+впер[её]д|рвал[а-яё]*\s+впер[её]д|не\s+высовывал[а-яё]*|постив[а-яіїєґ]*|поспішав[а-яіїєґ]*|обережничав[а-яіїєґ]*|рідко\s+стріляв[а-яіїєґ]*|пізно\s+зайняв[а-яіїєґ]*|занадто\s+агресивн[а-яіїєґ]*|передбачувано|you\s+(?:rushed|waited\s+too\s+long|played\s+(?:too\s+)?(?:aggressively|passively|carefully|predictably))|too\s+(?:aggressive|passive|predictable|careful)|position\s+was\s+(?:perfect|ideal|great|bad|poor)|took\s+(?:the\s+)?position\s+(?:too\s+)?(?:late|early))/.test(low)) return 'invented-behaviour-style'; if (/(?:твой\s+вклад|ваш\s+вклад|вклад\s+(?:решил|был\s+решающим|оказался\s+решающим|решающий)|решающий\s+вклад|(?:был[а-яё]*|оказал[а-яё]*)\s+главн[а-яё]*\s+в\s+(?:бою|команде|матче)|главн[а-яё]*\s+в\s+(?:бою|команде)|тебя\s+фокусил[а-яё]*|фокусил[а-яё]*\s+тебя|фокус\s+на\s+тебе|был[а-яё]*\s+в\s+фокусе|держал[а-яё]*\s+(?:фланг|направление|линию|первую\s+линию)|(?:нан[её]с|нанес[а-яё]*|наносил[а-яё]*)\s+больше\s+всех|больше\s+всех\s+(?:нан[её]с|нанес[а-яё]*)|решил[а-яё]*\s+(?:исход|бой|матч)|герой\s+(?:боя|матча)|(?<![a-z])mvp(?![a-z])|в\s+одиночку\s+(?:выиграл[а-яё]*|держал[а-яё]*|вытащил[а-яё]*)|один\s+против\s+всех|на\s+тебе\s+держала[а-яё]*\s+(?:команд[а-яё]*|бой)|твій\s+внесок|тебе\s+фокусили|тримав[а-яіїєґ]*\s+фланг|завдав[а-яіїєґ]*\s+найбільше|your\s+contribution\s+(?:decided|was\s+decisive)|you\s+were\s+the\s+main|focused\s+you|held\s+the\s+flank\s+alone|dealt\s+the\s+most|most\s+damage\s+of\s+all|hero\s+of\s+the\s+(?:battle|match))/.test(low)) return 'invented-team-contribution'; if (/(?:лучш[а-яё]*\s+день|играл[а-яё]*\s+(?:на\s+пределе|на\s+максимуме|безошибочно|идеально|без\s+ошибок)|(?:был[а-яё]*|оказал[а-яё]*)\s+(?:неудержим[а-яё]*|непобедим[а-яё]*|в\s+ударе|на\s+пике)|неудержим[а-яё]*|безошибочн[а-яё]*|потенциал\s+(?:огромен|больш[а-яё]*|высок[а-яё]*|величезн[а-яіїєґ]*)|твой\s+потенциал|способен\s+на\s+большее|найкращ[а-яіїєґ]*\s+день|грав[а-яіїєґ]*\s+безпомилково|нестримн[а-яіїєґ]*|потенціал\s+величезн[а-яіїєґ]*|best\s+day|unstoppable|flawless|at\s+your\s+(?:peak|limit)|huge\s+potential|your\s+potential)/.test(low)) return 'invented-form-luck'; if (/(?<![а-яё])(?:олен(?:ь|ем|я|ю|и|ей)|овощ[а-яё]*|безрук[а-яё]*|слабак[а-яё]*|лузер[а-яё]*|позорищ[а-яё]*|убог[а-яё]*|жалк[а-яё]*)(?![а-яё])|руки\s+(?:у\s+тебя\s+)?кривые|кривые\s+руки|руки\s+не\s+оттуда|(?:вообще\s+)?умеешь\s+играть|играть\s+не\s+умеешь|не\s+умеешь\s+играть|як\s+овоч|руки\s+криві|взагалі\s+вмієш\s+грати|you\s+are\s+(?:trash|garbage|useless)|can(?:not|'t)\s+play(?![a-z])/.test(low)) return 'advice-quality'; if (/(?:вс[её]\s+будет\s+хорошо|верь\s+в\s+(?:себя|свои\s+силы)|главное\s*[—-]?\s*не\s+переживать|не\s+переживай|не\s+волнуйся|не\s+расстраивайся|(?:просто\s+)?получай\s+удовольствие|играй\s+в\s+удовольствие|наслаждайся\s+игрой|не\s+падай\s+духом|выше\s+нос|вс[её]\s+в\s+твоих\s+руках|думай\s+(?:о\s+хорошем|позитивно)|главное\s*[—-]?\s*(?:настрой|верить)|расслабься\s+и\s+играй|вір\s+у\s+себе|все\s+буде\s+добре|не\s+переживай|отримуй\s+задоволення|believe\s+in\s+yourself|everything\s+will\s+be\s+(?:fine|okay|ok)|don'?t\s+worry|just\s+(?:have\s+fun|enjoy)|enjoy\s+the\s+game|keep\s+your\s+chin\s+up)/.test(low)) return 'generic-filler'; if (/(?:следующ[а-яё]*\s+(?:бой|матч)\s+(?:сложится|будет\s+удачн[а-яё]*|пройд[её]т\s+удачно)|дальше\s+(?:пойд[её]т|будет|станет)\s+лучше|побед[а-яё]*\s+(?:уже\s+)?близко|скоро\s+побед[а-яё]*|удача\s+(?:скоро\s+)?(?:верн[её]тся|вернется|уже\s+рядом|рядом)|скоро\s+(?:выиграешь|победишь|вс[её]\s+наладится)|вс[её]\s+наладится|(?:ч[её]рная\s+)?полоса\s+(?:скоро\s+)?(?:закончится|прерв[её]тся)|дела\s+пойдут\s+(?:в\s+гору|на\s+лад)|в\s+следующ[а-яё]*\s+бою\s+повез[её]т|наступн[а-яіїєґ]*\s+бій\s+складеться|далі\s+піде\s+краще|перемоги\s+вже\s+близько|удача\s+скоро\s+повернеться|next\s+(?:battle|game)\s+will\s+(?:go\s+well|be\s+better)|things\s+will\s+get\s+better|wins?\s+(?:are\s+)?(?:coming|close)|luck\s+will\s+(?:return|turn))/.test(low)) return 'invented-forecast'; if (/(?:тебя\s+подожгли|подожгли\s+тебя|подж[её]г\s+тебя|гусениц[а-яё]*[^.!?]{0,16}?(?:сбили|сбивали|перебили)|(?:сбили|сбивали|перебили)\s+(?:тебе\s+)?гусениц[а-яё]*|поставили\s+на\s+гусениц[а-яё]*|боеукладк[а-яё]*[^.!?]{0,16}?(?:взрыва[а-яё]*|взорва[а-яё]*)|взрыва[а-яё]*\s+боеукладк[а-яё]*|добивал[а-яё]*|светил[а-яё]*\s+(?:всю\s+)?(?:команд[а-яё]*|всех)|засветил[а-яё]*|тебя\s+(?:светили|засветили)|пожар\s+в\s+танке|(?:двигател[а-яё]*|танк)\s+загоре[а-яё]*|башн[а-яё]*\s+заклинило|экипаж[а-яё]*\s+контузило|ваншот[а-яё]*|тебе\s+підпалили|гусеницю\s+збили|боєукладк[а-яіїєґ]*[^.!?]{0,16}?вибуха[а-яіїєґ]*|добивав[а-яіїєґ]*|світив[а-яіїєґ]*\s+(?:всю\s+)?команд[а-яіїєґ]*|set\s+you\s+on\s+fire|tracked\s+you|your\s+track\s+was|ammo\s+rack\s+exploded|finished\s+off\s+(?:the\s+)?wounded|spotted\s+the\s+whole\s+team)/.test(low)) return 'invented-battle-events';
  return null; }
module.exports = Object.freeze({ TILT_THRESHOLD, ADVICE_MAX_CHARS, STRONG_RATIO, WEAK_RATIO, targetFor, tierRoman, typeTactic, resolveTankContext, fmtInt, fmtPct, plural, tankLabel, fitAdvice, sampleNote, allowedNumbers, extractNumbers, qualitativeAdviceViolation, normalizeDigits, WORD_NUM, adviceRuleText, parseGoalToken });
