// advice-quality.js — качество ИИ-совета: факты, локальный совет, реэкспорт API (распил 15).
// biome-ignore format: компактно (лимит строк модуля)
const { safeGet, pick, num, countNum, pctNum, winrateFeasible, dmgNum, cleanTankName, cleanTankType, winValue, currentStreak, SMALL_SAMPLE_BATTLES, FACT_KEYS, coherentFacts } = require('./advice-facts230.js');
// biome-ignore format: компактно (лимит строк модуля)
const { TILT_THRESHOLD, ADVICE_MAX_CHARS, STRONG_RATIO, WEAK_RATIO, targetFor, resolveTankContext, typeTactic, fmtInt, fmtPct, plural, tankLabel, fitAdvice, sampleNote, allowedNumbers, extractNumbers } = require('./advice-core230.js');
// biome-ignore format: компактно (лимит строк модуля)
const { advicePrompt, advicePromptText, adviceRuleText, validateAdvice } = require('./advice-guard230.js');
// Факты для совета: только реальные цифры сессии/танка/карьеры.
// Невозможное (винрейт 200%, отрицательный урон, побед больше боёв,
// дробные бои) санитизируется здесь, а не попадает в совет/промпт.
// targetDamage — производная цель (см. targetFor), не факт боя.
// П26EJ-UW02: винрейт из счётчиков сотыми с краевым стражем
// (класс FP04/GR08): поражение не даёт ровно 100, победа — ровно 0.
function sessionWinrateEdge(wins, battles) {
  if (!(battles > 0) || wins == null || wins < 0 || wins > battles) return null;
  const v =
    Number.isInteger(wins) && Number.isInteger(battles)
      ? Number((20000n * BigInt(wins) + BigInt(battles)) / (2n * BigInt(battles))) / 100
      : +((100 * wins) / battles).toFixed(2); // П29SS29-SS01 точные сотые
  return wins < battles && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v;
}
function adviceFacts(input) {
  const o = pick(input, [
    'lastBattle',
    'session',
    'career',
    'event',
    'tank',
    'results',
    'knownTankNames',
    'lang',
  ]);
  const lb = pick(o.lastBattle, ['win', 'damage', 'result', 'wins']);
  const ses = pick(o.session, [
    'battles',
    'wins',
    'losses',
    'draws',
    'winrate',
    'avgDamage',
    'damage',
    'survival',
    'accuracy',
  ]);
  const car = pick(o.career, ['winrate', 'avgDamage', 'regularBattles', 'battles', 'totalBattles']); // DH1639-KT02
  const evRaw = pick(o.event, ['kind', 'tilt', 'sessionRecord', 'prevRecord']);
  const ev = {
    kind: evRaw.kind,
    tilt: pick(evRaw.tilt, ['losses']),
    sessionRecord: evRaw.sessionRecord,
    prevRecord: evRaw.prevRecord,
  };
  const tank =
    o.tank && typeof o.tank === 'object'
      ? pick(o.tank, [
          'name',
          'tier',
          'type',
          'avgDamage',
          'battles',
          'winrate',
          'sessionBattles',
          'sessionAvgDamage',
        ]) // П28JV-KG14
      : null;
  const results = (() => {
    try {
      return Array.isArray(o.results) ? o.results.slice(0, 100000) : [];
    } catch {
      return [];
    }
  })(); /* ZLR07 бросающий length */
  const streak = currentStreak(results);
  const sessionBattles = countNum(ses.battles);
  let sessionWins = countNum(ses.wins);
  const winsImpossible =
    sessionWins != null && sessionBattles != null && sessionWins > sessionBattles;
  if (winsImpossible) sessionWins = null;
  let sessionWinrate = winsImpossible ? null : pctNum(ses.winrate);
  if (sessionBattles != null && sessionBattles > 0 && sessionWins != null) {
    // Победы/бои — первичные счётчики; винрейт из них честен всегда,
    // а переданный мог быть невозможным (200%).
    // П25BU-NU09: счётчики первичны без допуска — переданный винрейт
    // в пределах пункта от счётчиков в промпт не уходит.
    sessionWinrate = sessionWinrateEdge(sessionWins, sessionBattles); // П26EJ-UW02
  } else if (!sessionBattles) {
    sessionWinrate = null; // без боёв винрейта сессии нет
  }
  // П27GQ-XN01: заявленный винрейт сессии без счётчиков побед сверяется с боями (99% при 3 боях невозможен).
  if (
    sessionBattles > 0 &&
    sessionWins == null &&
    sessionWinrate != null &&
    !winrateFeasible(sessionWinrate, sessionBattles)
  )
    sessionWinrate = null;
  if (!sessionBattles) {
    if (sessionBattles === 0 && sessionWins != null && sessionWins !== 0) sessionWins = null;
  }
  let sessionAvgDamage = sessionBattles ? dmgNum(ses.avgDamage) : null;
  // П25CH-OZ05: явная сумма и среднее противоречат — пара в
  // карантин: сумма не выдумывается из среднего вопреки входной,
  // темп/сильная сессия из спорного среднего не строятся.
  const explicitSessionTotal = countNum(ses.damage);
  const sessionTotalContradiction =
    explicitSessionTotal != null &&
    sessionAvgDamage != null &&
    sessionBattles > 0 &&
    Math.abs(explicitSessionTotal - sessionAvgDamage * sessionBattles) > sessionBattles;
  if (sessionTotalContradiction) sessionAvgDamage = null;
  // FC14: поражения известны только явно (losses) или из когерентной
  // тройки battles/wins/draws; battles-wins включает ничьи — не факт.
  let sessionLosses = countNum(ses.losses);
  let sessionDraws = countNum(ses.draws);
  let lossesImpossibleZGR = false;
  let drawsImpossibleZGR = false; /* DH1839D16-ZGR06 карантин счётчиков не выводится остатком */
  // FU20: draws/losses больше боёв или сумма больше боёв (даже без
  // wins) — невозможные счётчики в карантин, не факт совета.
  if (sessionBattles != null) {
    if (sessionDraws != null && sessionDraws > sessionBattles) {
      sessionDraws = null;
      drawsImpossibleZGR = true;
    } /* DH1839D16-ZGR06 */
    if (sessionLosses != null && sessionLosses > sessionBattles) {
      sessionLosses = null;
      lossesImpossibleZGR = true;
    } /* DH1839D16-ZGR06 */
    if (drawsImpossibleZGR) sessionLosses = null;
    if (lossesImpossibleZGR) sessionDraws = null; /* DH1839D16-ZGR06 пара исходов в карантин */
    if (
      sessionLosses != null &&
      sessionDraws != null &&
      sessionLosses + sessionDraws > sessionBattles
    ) {
      sessionLosses = null;
      sessionDraws = null;
    }
  }
  // П25CH-OZ05: победы+поражения больше боёв — врёт пара счётчиков,
  // а не только поражения: винрейт из спорных побед не печатается.
  if (
    sessionBattles != null &&
    sessionWins != null &&
    sessionLosses != null &&
    sessionWins + sessionLosses > sessionBattles
  ) {
    sessionWins = null;
    sessionLosses = null;
    sessionWinrate = null;
  }
  if (sessionBattles != null && sessionWins != null) {
    if (
      sessionLosses != null &&
      sessionDraws != null &&
      sessionWins + sessionLosses + sessionDraws !== sessionBattles
    ) {
      sessionLosses = null;
      sessionDraws = null;
    } else if (sessionLosses == null && !lossesImpossibleZGR && sessionDraws != null) {
      /* DH1839D16-ZGR06 */
      const rest = sessionBattles - sessionWins - sessionDraws;
      sessionLosses = rest >= 0 ? rest : null;
      if (sessionLosses == null) sessionDraws = null;
    } else if (sessionDraws == null && !drawsImpossibleZGR && sessionLosses != null) {
      /* DH1839D16-ZGR06 */
      const rest = sessionBattles - sessionWins - sessionLosses;
      sessionDraws = rest >= 0 ? rest : null;
      if (sessionDraws == null) sessionLosses = null;
    }
  } else if (sessionBattles != null && sessionLosses != null && sessionLosses > sessionBattles) {
    sessionLosses = null;
  }
  // П24BK-NF05: победы из когерентной тройки бои-поражения-ничьи.
  if (
    sessionWins == null &&
    !winsImpossible &&
    sessionBattles != null &&
    sessionLosses != null &&
    sessionDraws != null &&
    sessionLosses + sessionDraws <= sessionBattles
  ) {
    sessionWins = sessionBattles - sessionLosses - sessionDraws;
    if (sessionBattles > 0) sessionWinrate = sessionWinrateEdge(sessionWins, sessionBattles); // П25BU-NU09 + П26EJ-UW02
  }
  let lastDamage = dmgNum(lb.damage);
  const lastSumCapZFM = sessionTotalContradiction
    ? null
    : explicitSessionTotal != null && sessionBattles > 0
      ? explicitSessionTotal
      : sessionAvgDamage != null && sessionBattles > 0
        ? sessionAvgDamage * sessionBattles + Math.max(1, sessionBattles / 2)
        : null;
  if (lastDamage != null && lastSumCapZFM != null && lastDamage > lastSumCapZFM)
    lastDamage = null; /* DH1706D16-ZFM01 часть больше целого — карантин в самих фактах */
  // Темп: средний урон сессии, если есть; иначе урон последнего боя —
  // но тогда paceKind честно говорит, что это НЕ среднее.
  let pace = null;
  let paceKind = null;
  if (sessionAvgDamage != null && sessionBattles > 0) {
    pace = sessionAvgDamage;
    paceKind = 'sessionAvg';
  } else if (lastDamage != null && sessionBattles !== 0) {
    // П27GQ-XN02: при 0 боёв сессии темп/цель от прошлого боя не строятся (после смены аккаунта бой чужой).
    pace = lastDamage;
    paceKind = 'lastBattle';
  }
  const tankAvgRaw = tank ? dmgNum(tank.avgDamage) : null;
  // EL03-230: среднее при 0 боёв на танке — не факт и не baseline.
  const tankBattlesKnown = tank ? countNum(tank.battles) : null;
  const tankAvg =
    tankAvgRaw != null && tankAvgRaw > 0 && tankBattlesKnown !== 0 ? tankAvgRaw : null;
  // П25CH-OZ05: карьера меньше сессии/танка — противоречие:
  // карьерные бои/винрейт/среднее и baseline из них не факты.
  const careerBattlesRaw =
    countNum(car.regularBattles) ?? countNum(car.battles) ?? countNum(car.totalBattles);
  const careerContradiction =
    careerBattlesRaw != null &&
    ((sessionBattles != null && careerBattlesRaw < sessionBattles) ||
      (tankBattlesKnown != null && careerBattlesRaw < tankBattlesKnown));
  const careerBattles = careerContradiction ? null : careerBattlesRaw;
  const careerAvgRaw = dmgNum(car.avgDamage);
  const careerAvg =
    !careerContradiction && careerBattles !== 0 && careerAvgRaw != null && careerAvgRaw > 0
      ? careerAvgRaw
      : null; // П28JV-KG06
  // IK03/04-230: среднее танка по малой/неизвестной выборке не
  // перекрывает карьеру как baseline (1 бой 500 делал сессию
  // «сильной»); само среднее остаётся фактом с числом боёв.
  const tankBaseline =
    tankAvg != null && tankBattlesKnown != null && tankBattlesKnown >= 10 ? tankAvg : null;
  const baseline = tankBaseline != null ? tankBaseline : careerAvg;
  const paceStrong = pace != null && baseline != null && pace >= baseline * STRONG_RATIO;
  const paceWeak = pace != null && baseline != null && pace <= baseline * WEAK_RATIO;
  const enoughSample = sessionBattles != null && sessionBattles >= SMALL_SAMPLE_BATTLES;
  // Label must not contradict winrate on a real sample: 0% wins is not a
  // "strong session" however high damage is, 100% wins is not "weak".
  // KH17-230: без боёв сессии сильной сессии нет.
  const strong =
    paceStrong &&
    sessionBattles > 0 &&
    !(
      sessionWinrate != null &&
      (sessionWinrate === 0 || (enoughSample && sessionWinrate < 40))
    ); /* DH1706D16-ZFM09 крайний 0% малой выборки — не сильная сессия */
  const weak =
    !paceStrong &&
    pace != null &&
    baseline != null &&
    (paceWeak || (enoughSample && sessionWinrate != null && sessionWinrate < 40)) &&
    !(
      sessionWinrate != null &&
      (sessionWinrate === 100 || (enoughSample && sessionWinrate >= 60))
    ); /* DH1706D16-ZFM09 крайний 100% малой выборки — не проседание */
  const tiltLosses = ev.tilt && typeof ev.tilt === 'object' ? countNum(ev.tilt.losses) : null;
  // Рекорд: предыдущий не ниже текущего — противоречие, рекорда нет.
  let sessionRecordDamage = null;
  let prevSessionRecordDamage = null;
  if (ev.sessionRecord === true && lastDamage != null) {
    // KH16-230
    const prev = dmgNum(ev.prevRecord);
    if (prev == null || prev < lastDamage) {
      sessionRecordDamage = lastDamage;
      prevSessionRecordDamage = prev;
    }
  }
  const tankTierRaw = tank ? countNum(tank.tier) : null;
  // EL04-230: серия не противоречит счётчикам сессии: поражений
  // подряд не больше не-побед, побед подряд не больше побед.
  const lossCap =
    sessionBattles != null && sessionWins != null
      ? sessionBattles - sessionWins
      : sessionBattles != null
        ? sessionBattles
        : Number.MAX_SAFE_INTEGER;
  const winCap =
    sessionWins != null
      ? sessionWins
      : sessionBattles != null
        ? sessionBattles
        : Number.MAX_SAFE_INTEGER;
  // biome-ignore format: компактно (лимит строк модуля)
  const tankSessN = tank && countNum(tank.sessionBattles) > 0 && (sessionBattles == null || countNum(tank.sessionBattles) <= sessionBattles) && (tankBattlesKnown == null || countNum(tank.sessionBattles) <= tankBattlesKnown) ? countNum(tank.sessionBattles) : null; // П28JV-KG14
  // biome-ignore format: компактно (лимит строк модуля)
  const targetDamage = sessionBattles === 0 ? targetFor(null, tankBaseline != null ? tankBaseline : careerBattles !== 0 ? careerAvg : null, false, false) : targetFor(pace, baseline, paceStrong, paceWeak || weak); // П28JV-KG06
  return {
    lang: (() => {
      const l = typeof o.lang === 'string' ? o.lang.trim().toLowerCase().split(/[-_]/)[0] : '';
      return l === 'ua' ? 'uk' : ['ru', 'en', 'uk'].includes(l) ? l : 'ru';
    })(), // DH2249-AK10 ПDH0144D17-ZLV02
    event: ev.kind === 'tilt' || ev.kind === 'record' ? ev.kind : 'battle',
    // JA07-230: конфликт win/result/wins — исход неизвестен (карантин,
    // как widget IK19), а не «победа» по одному полю.
    lastWin: (() => {
      const w = winValue(lb.win);
      const r = typeof lb.result === 'string' ? lb.result.trim().toLowerCase() : null;
      const res = [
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
      ].includes(r) /* DH0026D17-ZKY02 словарь исхода ядра */
        ? true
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
            ].includes(r) /* DH0026D17-ZKY02 */
          ? false
          : null; /* DH2326D16-ZKL04 */
      const wins = countNum(lb.wins);
      const winsWin = wins === 1 ? true : wins === 0 ? false : null;
      const known = [w, res, winsWin].filter((v) => v != null);
      if (
        ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(r) ||
        !known.length /* DH0026D17-ZKY02 */ ||
        !known.every((v) => v === known[0])
      )
        return null;
      return known[0];
    })(),
    lastDamage,
    sessionBattles,
    sessionWins,
    sessionLosses,
    sessionDraws,
    sessionWinrate,
    sessionAvgDamage,
    // DH1639-KT02: сумма — явная, если согласована со средним, иначе среднее×бои.
    sessionDamageTotal: (() => {
      const total = countNum(ses.damage);
      if (sessionTotalContradiction) return null; // П25CH-OZ05 пара сумма/среднее в карантине целиком
      if (!sessionBattles) return null;
      if (
        total != null &&
        (sessionAvgDamage == null ||
          Math.abs(total - sessionAvgDamage * sessionBattles) <= sessionBattles)
      )
        return total;
      return explicitSessionTotal != null
        ? null
        : sessionAvgDamage != null
          ? Math.round(sessionAvgDamage * sessionBattles)
          : null; // П25CH-OZ05 явная сумма не заменяется выдуманной
    })(),
    careerBattles,
    sessionSurvival:
      sessionBattles && winrateFeasible(pctNum(ses.survival), sessionBattles)
        ? pctNum(ses.survival)
        : null /* DH1706D16-ZFM02 достижимость процента по боям, как coherentFacts */,
    sessionAccuracy: sessionBattles ? pctNum(ses.accuracy) : null,
    careerWinrate:
      careerContradiction || !winrateFeasible(pctNum(car.winrate), careerBattles)
        ? null
        : pctNum(car.winrate), // П25CH-OZ05
    careerAvgDamage: careerAvg,
    // DQ-F23-230: серия не длиннее сессии (results прошлой сессии
    // не дают «10 поражений» при 2 боях).
    lossStreak: Math.min(
      results.some(
        (e) =>
          winValue(e) != null ||
          (e &&
            typeof e === 'object' &&
            (winValue(safeGet(e, 'win')) != null ||
              [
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
                'draw',
                'draws',
                'drawn',
                'ничья',
                'ничьи',
                'ничей',
                'нічия',
                'нічиї',
              ] /* DH0026D17-ZKY02 */
                .includes(
                  typeof safeGet(e, 'result') === 'string'
                    ? safeGet(e, 'result').trim().toLowerCase()
                    : '',
                ))),
      )
        ? streak.kind === 'L'
          ? streak.n
          : 0
        : tiltLosses != null
          ? tiltLosses
          : 0,
      lossCap,
    ),
    winStreak: Math.min(streak.kind === 'W' ? streak.n : 0, winCap),
    sessionRecordDamage,
    prevSessionRecordDamage,
    tankName: tank ? cleanTankName(tank.name) : null,
    tankTier: tankTierRaw != null && tankTierRaw >= 1 && tankTierRaw <= 11 ? tankTierRaw : null, // LIVE230: XI
    tankType: tank ? cleanTankType(tank.type) : null,
    tankAvgDamage: tankAvg,
    tankBattles: tank ? countNum(tank.battles) : null,
    tankSessionBattles: tankSessN,
    tankSessionAvgDamage:
      tankSessN != null &&
      !(
        dmgNum(tank.sessionAvgDamage) != null &&
        ((sessionAvgDamage != null &&
          sessionBattles > 0 &&
          dmgNum(tank.sessionAvgDamage) * tankSessN >
            sessionAvgDamage * sessionBattles + (tankSessN + sessionBattles) / 2) ||
          (tankAvg != null &&
            tankBattlesKnown > 0 &&
            dmgNum(tank.sessionAvgDamage) * tankSessN >
              tankAvg * tankBattlesKnown + (tankSessN + tankBattlesKnown) / 2) ||
          (tankSessN === sessionBattles &&
            sessionAvgDamage != null &&
            Math.abs(
              dmgNum(tank.sessionAvgDamage) * tankSessN - sessionAvgDamage * sessionBattles,
            ) >
              (tankSessN + sessionBattles) / 2) ||
          (tankSessN === sessionBattles &&
            explicitSessionTotal != null &&
            !sessionTotalContradiction &&
            Math.abs(dmgNum(tank.sessionAvgDamage) * tankSessN - explicitSessionTotal) >
              tankSessN / 2) ||
          (tankSessN === tankBattlesKnown &&
            tankAvg != null &&
            Math.abs(dmgNum(tank.sessionAvgDamage) * tankSessN - tankAvg * tankBattlesKnown) >
              (tankSessN + tankBattlesKnown) / 2))
      )
        ? dmgNum(tank.sessionAvgDamage)
        : null /* DH1706D16-ZFM03 полное покрытие боёв — средние обязаны совпадать */,
    // FC16: винрейт танка при 0 боёв — не факт (остаток EL03).
    tankWinrate:
      tank && tankBattlesKnown !== 0 && winrateFeasible(pctNum(tank.winrate), tankBattlesKnown)
        ? pctNum(tank.winrate)
        : null, // П25CH-OZ05
    pace,
    paceKind,
    baseline,
    baselineKind: baseline == null ? null : tankBaseline != null ? 'tank' : 'career',
    strong,
    weak,
    // IK02-230: темп одного боя при неизвестном числе боёв — малая
    // выборка, а не «сильная сессия» без оговорки.
    smallSample:
      sessionBattles === 0 ||
      (sessionBattles != null && sessionBattles > 0 && sessionBattles < SMALL_SAMPLE_BATTLES) ||
      paceKind === 'lastBattle', // П28JV-KG05
    targetDamage,
    // DQ-F24-230: кап списка имён до чистки (100k имён не едут в
    // facts/validate целиком).
    // EL05-230: фильтр до капа (1000 null не вытесняют настоящее имя),
    // скан ограничен, собираем не больше 1000 валидных.
    // KH18-230: дедуп имён без учёта регистра, как coherentFacts.
    knownTankNames: Array.isArray(o.knownTankNames)
      ? [
          ...new Map(
            o.knownTankNames
              .slice(0, 100000)
              .map(cleanTankName)
              .filter(Boolean)
              .map((n) => [n.toLowerCase(), n]),
          ).values(),
        ].slice(0, 1000)
      : [],
  };
}

// Локальный совет по правилам — fallback, когда шлюз недоступен,
// ИИ выключен главным переключателем или ответ не прошёл валидацию.
// Одна строка ≤140 символов, только реальные цифры из facts.
function localAdvice(facts) {
  const f = coherentFacts(pick(facts, FACT_KEYS));
  // DH2249-AK10: локальный совет на языке интерфейса (en/uk).
  if (f.lang === 'en' || f.lang === 'uk') {
    const en = f.lang === 'en'; // П29QJ29-QJ07 числа ниже — fmtInt/fmtPct с f.lang
    const ls = countNum(f.lossStreak);
    if (f.event === 'tilt' && ls != null && ls >= TILT_THRESHOLD)
      return fitAdvice(
        ls +
          (en
            ? ' losses in a row — take a 5-minute break, then play fresh.' +
              (f.smallSample ? ' Small sample.' : '')
            : ' поразок поспіль — пауза на 5 хвилин, потім грай зі свіжою головою.' +
              (f.smallSample ? ' Вибірка мала.' : '')),
        null,
        '',
      );
    const rec = dmgNum(f.sessionRecordDamage);
    if (f.event === 'record' && rec != null)
      return fitAdvice(
        (en ? 'Session record: ' : 'Рекорд сесії: ') +
          fmtInt(rec, f.lang) +
          (en ? ' damage.' : ' шкоди.') +
          (f.smallSample ? (en ? ' Small sample.' : ' Вибірка мала.') : ''),
        null,
        f.targetDamage != null
          ? (en ? ' Keep the pace: at least ' : ' Тримай темп: не нижче ') +
              fmtInt(f.targetDamage, f.lang) +
              '.'
          : '',
      );
    // biome-ignore format: компактно (лимит строк модуля, П28NS28DH)
    if (!f.sessionBattles) {
      if (f.targetDamage != null)
        return f.sessionBattles !== 0 && (f.lastWin != null || f.lastDamage != null) /* П28NS28DH-NS04 бой уже был — не первый */
          ? (en ? 'Battle finished' + (f.lastWin === true ? ': victory' : f.lastWin === false ? ': defeat' : '') + (f.lastDamage != null ? ', damage ' + fmtInt(f.lastDamage, f.lang) : '') + '. Next-battle goal — at least ' + fmtInt(f.targetDamage, f.lang) + ' damage.' : 'Бій завершено' + (f.lastWin === true ? ': перемога' : f.lastWin === false ? ': поразка' : '') + (f.lastDamage != null ? ', шкода ' + fmtInt(f.lastDamage, f.lang) : '') + '. Ціль на наступний бій — не нижче ' + fmtInt(f.targetDamage, f.lang) + ' шкоди.')
          : en
            ? 'No session yet. First-battle goal — at least ' + fmtInt(f.targetDamage, f.lang) + ' damage.'
            : 'Сесії ще немає. Ціль на перший бій — не нижче ' + fmtInt(f.targetDamage, f.lang) + ' шкоди.'; // П28JV-KG12
      return en
        ? 'No session yet — play the next 1 battle and advice will use your numbers.' /* П29RB29-RB06 */
        : 'Сесії ще немає — зіграй наступний 1 бій, і порада буде за твоїми цифрами.' /* П29RB29-RB06 */;
    }
    const stats =
      fmtInt(f.sessionBattles, f.lang) +
      // П23CG-HC08: форма числа боёв en/uk, как plural в ru-ветке.
      (en
        ? f.sessionBattles === 1
          ? ' battle'
          : ' battles'
        : ' ' + plural(f.sessionBattles, 'бій', 'бої', 'боїв')) +
      (f.sessionWinrate != null
        ? (en ? ', winrate ' : ', вінрейт ') + fmtPct(f.sessionWinrate, f.lang)
        : '') +
      (f.sessionAvgDamage != null
        ? (en ? ', avg damage ' : ', сер. шкода ') + fmtInt(f.sessionAvgDamage, f.lang)
        : '');
    const head = f.strong
      ? en
        ? f.smallSample
          ? 'Strong start'
          : 'Strong session'
        : f.smallSample
          ? 'Сильний старт'
          : 'Сильна сесія'
      : f.weak
        ? en
          ? 'Session is dipping'
          : 'Сесія просідає'
        : f.lastWin === true
          ? en
            ? 'Victory'
            : 'Перемога'
          : f.lastWin === false
            ? en
              ? 'Defeat'
              : 'Поразка'
            : en
              ? 'Battle finished'
              : 'Бій завершено';
    const goal =
      f.targetDamage != null
        ? (en ? ' Goal — at least ' : ' Ціль — не нижче ') + fmtInt(f.targetDamage, f.lang) + '.'
        : '';
    return fitAdvice(
      head + ': ' + stats + '.' + (f.smallSample ? (en ? ' Small sample.' : ' Вибірка мала.') : ''),
      null,
      goal,
    ); // П23CG-HC08
  }
  const lossStreak = countNum(f.lossStreak);
  if (f.event === 'tilt' && lossStreak != null && lossStreak >= TILT_THRESHOLD) {
    return fitAdvice(
      lossStreak +
        ' ' +
        plural(lossStreak, 'поражение', 'поражения', 'поражений') +
        ' подряд — пауза на 5 минут, потом следующий бой на свежую голову.' +
        (f.smallSample ? ' Выборка мала.' : ''),
      null,
      '',
    );
  }
  const record = dmgNum(f.sessionRecordDamage);
  const prevRecord = dmgNum(f.prevSessionRecordDamage);
  // Предыдущий «рекорд» не ниже текущего — противоречие: рекордом
  // это не называем, идём в обычную ветку по сессии.
  if (f.event === 'record' && record != null && (prevRecord == null || prevRecord < record)) {
    const prev = prevRecord != null ? ' (было ' + fmtInt(prevRecord) + ')' : '';
    const goal =
      f.targetDamage != null ? ' Цель держать темп: не ниже ' + fmtInt(f.targetDamage) + '.' : '';
    return fitAdvice(
      'Рекорд сессии: ' +
        fmtInt(record) +
        ' урона' +
        prev +
        '.' +
        (f.smallSample ? ' Выборка мала.' : ''),
      null,
      goal,
    );
  }
  const pace = dmgNum(f.pace);
  // Темп из урона последнего боя средним не называем.
  const paceLabel = f.paceKind === 'lastBattle' ? 'урон последнего боя ' : 'ср. урон ';
  // Сильная сессия: признать результат, цель — выше темпа, не среднее карьеры.
  if (f.strong && pace != null) {
    const stats = f.sessionBattles
      ? ': ' +
        fmtInt(f.sessionBattles) +
        ' ' +
        plural(f.sessionBattles, 'бой', 'боя', 'боёв') +
        (f.sessionWinrate != null ? ', винрейт ' + fmtPct(f.sessionWinrate) : '') +
        ', ' +
        paceLabel +
        fmtInt(pace)
      : ': ' + paceLabel + fmtInt(pace);
    const tail = stats + '.' + (f.smallSample ? ' Выборка мала.' : '');
    const headBase = f.smallSample ? 'Сильный старт' : 'Сильная сессия';
    const goal = f.targetDamage != null ? ' Цель — ' + fmtInt(f.targetDamage) + '.' : '';
    return fitAdvice(headBase + tankLabel(f) + tail, headBase + tail, goal);
  }
  // Слабая сессия: честно, без оскорблений, конкретное действие по цифрам.
  if (f.weak && pace != null) {
    let action;
    if (f.sessionSurvival != null && f.sessionSurvival < 35) {
      action = 'не выезжай первым (выживаемость ' + fmtPct(f.sessionSurvival) + ')';
    } else if (f.sessionAccuracy != null && f.sessionAccuracy < 65) {
      action = 'целься дольше, не стреляй на ходу (точность ' + fmtPct(f.sessionAccuracy) + ')';
    } else {
      action = typeTactic(cleanTankType(f.tankType));
    }
    const base =
      f.baseline != null
        ? ', ' +
          (f.baselineKind === 'tank' ? 'среднее танка ' : 'среднее карьеры ') +
          fmtInt(f.baseline)
        : '';
    const tail =
      ': ' +
      paceLabel +
      fmtInt(pace) +
      base +
      (f.sessionWinrate != null ? ', винрейт ' + fmtPct(f.sessionWinrate) : '') +
      '. ' +
      (f.smallSample ? 'Выборка мала. ' : '') + // IK01-230
      action.charAt(0).toUpperCase() +
      action.slice(1) +
      '.';
    const goal = f.targetDamage != null ? ' Цель — ' + fmtInt(f.targetDamage) + '.' : '';
    return fitAdvice('Сессия проседает' + tankLabel(f) + tail, 'Сессия проседает' + tail, goal);
  }
  // biome-ignore format: компактно (лимит строк модуля, П28NS28DH)
  if (!f.sessionBattles) {
    if (f.targetDamage != null) {
      const goalText = /* П28NS28DH-NS04 */
        f.sessionBattles !== 0 && (f.lastWin != null || f.lastDamage != null)
          ? 'Бой завершён' + (f.lastWin === true ? ': победа' : f.lastWin === false ? ': поражение' : '') + (f.lastDamage != null ? ', урон ' + fmtInt(f.lastDamage) : '') + '. Цель на следующий бой — не ниже ' + fmtInt(f.targetDamage) + ' урона'
          : 'Сессии пока нет. Цель на первый бой — не ниже ' + fmtInt(f.targetDamage) + ' урона';
      const tactic = typeTactic(cleanTankType(f.tankType));
      return fitAdvice(
        goalText + tankLabel(f) + ': ' + tactic + '.',
        goalText + ': ' + tactic + '.',
        '',
      );
    }
    return f.sessionBattles !== 0 && (f.lastWin != null || f.lastDamage != null) ? 'Бой завершён' + (f.lastWin === true ? ': победа' : f.lastWin === false ? ': поражение' : '') + (f.lastDamage != null ? ', урон ' + fmtInt(f.lastDamage) : '') + '. Следующий бой — по твоим цифрам.' : 'Сессии пока нет — сыграй следующий бой, и совет будет по твоим цифрам.' /* П29RB29-RB06 */; /* П28NS28DH-NS04 */
  }
  const sessionStats =
    fmtInt(f.sessionBattles) +
    ' ' +
    plural(f.sessionBattles || 0, 'бой', 'боя', 'боёв') +
    (f.sessionWinrate != null ? ', винрейт ' + fmtPct(f.sessionWinrate) : '') +
    (f.sessionAvgDamage != null ? ', ср. урон ' + fmtInt(f.sessionAvgDamage) : '');
  if (f.lastWin === true) {
    const goal = f.targetDamage != null ? ' Цель — не ниже ' + fmtInt(f.targetDamage) + '.' : '';
    const tail = '. Сессия: ' + sessionStats + '.' + sampleNote(f);
    return fitAdvice('Победа' + tankLabel(f) + tail, 'Победа' + tail, goal);
  }
  const goal =
    f.targetDamage != null
      ? ' Цель на следующий бой — не ниже ' + fmtInt(f.targetDamage) + '.'
      : '';
  const tail =
    '. Сессия: ' +
    sessionStats +
    '.' +
    sampleNote(f) +
    ' Следующий бой: ' +
    typeTactic(cleanTankType(f.tankType)) +
    '.';
  const head = f.lastWin === false ? 'Поражение' : 'Бой завершён';
  return fitAdvice(head + tankLabel(f) + tail, head + tail, goal);
}
module.exports = Object.freeze({
  TILT_THRESHOLD,
  ADVICE_MAX_CHARS,
  num,
  currentStreak,
  targetFor,
  resolveTankContext,
  adviceFacts,
  localAdvice,
  cleanTankName,
  advicePrompt,
  advicePromptText,
  adviceRuleText,
  allowedNumbers,
  extractNumbers,
  validateAdvice,
});
