// advice-quality.js — ПИИ 2.2.8: качество ИИ-совета виджета и попапа.
// Факты сессии/танка, цель выше темпа при сильной сессии, локальные
// правила, промпт для шлюза и своих ключей, валидация цифр и слабых
// целей. Чистый модуль без Electron и сети; widget-advice.js
// реэкспортирует API, события и авто-компакт живут там.
const TILT_THRESHOLD = 3;
const ADVICE_MAX_CHARS = 140;

function num(v) {
  // ПГ-МАТ230 strictNum: строка/[]/true — не цифра факта, только число.
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Счётчик: целое неотрицательное (бои/победы), иначе null.
function countNum(v) {
  const n = num(v);
  return n != null && Number.isInteger(n) && n >= 0 ? n : null;
}
// Процент факта: только 0–100, невозможное — null, не цифра совета.
function pctNum(v) {
  const n = num(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
}
// Урон факта: неотрицательный; отрицательный — битые данные.
function dmgNum(v) {
  const n = num(v);
  return n != null && n >= 0 ? n : null;
}
// Имя танка одной строкой: переводы строк/управляющие символы из
// имени не должны ломать промпт (инъекция через название) и совет.
function cleanTankName(v) {
  if (typeof v !== 'string') return null;
  let stripped = '';
  for (const ch of v) {
    const code = ch.charCodeAt(0);
    stripped += code < 32 || code === 127 ? ' ' : ch;
  }
  const s = stripped.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, 80) : null;
}
const TANK_TYPES = ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG', 'SPG'];
function cleanTankType(v) {
  return TANK_TYPES.includes(v) ? v : null;
}
// Исход боя: true/1/'1'/'true' — победа; false/0/'0'/'false' —
// поражение; всё остальное — неизвестно (null), не угадываем.
function winValue(v) {
  if (v === true || v === 1 || v === '1' || v === 'true') return true;
  if (v === false || v === 0 || v === '0' || v === 'false') return false;
  return null;
}

// Текущая серия одинаковых результатов в конце списка. Битые записи
// (null, win:'false') серию не рождают и не продлевают молча.
function currentStreak(results) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length) return { kind: null, n: 0 };
  const lastEntry = list[list.length - 1];
  const last = lastEntry && typeof lastEntry === 'object' ? winValue(lastEntry.win) : null;
  if (last == null) return { kind: null, n: 0 };
  let n = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (!e || typeof e !== 'object' || winValue(e.win) !== last) break;
    n++;
  }
  return { kind: last ? 'W' : 'L', n };
}

// ПИИ 2.2.8: совет опирается на сессию и танк, а не на среднее
// карьеры. Жалоба 12 Dec 08:45: сессия 2 боя / ср. урон 2821 /
// винрейт 100% на Charlemagne VIII, а совет дал цель «не менее 1538»
// (среднее карьеры) — цель ниже текущего темпа при сильной сессии
// запрещена и в локальных правилах, и в промпте, и в валидаторе.
const SMALL_SAMPLE_BATTLES = 5; // меньше — честная оговорка выборки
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
  const pace = dmgNum(paceIn);
  const baseRaw = num(baselineIn);
  const baseline = baseRaw != null && baseRaw > 0 ? baseRaw : null;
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
  if (target < pace) target = Math.ceil(pace / 50) * 50;
  return target;
}

const TIER_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
function tierRoman(tier) {
  const t = Math.floor(num(tier) || 0);
  return t >= 1 && t <= 10 ? TIER_ROMAN[t] : null;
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
function resolveTankContext(input) {
  const o = input && typeof input === 'object' ? input : {};
  const lb = o.lastBattle && typeof o.lastBattle === 'object' ? o.lastBattle : {};
  const rows = (Array.isArray(o.sessionRows) ? o.sessionRows : []).filter(
    (r) => r && cleanTankName(r.name) && countNum(r.battles) > 0,
  );
  const top = Array.isArray(o.topTanks) ? o.topTanks : [];
  const metaOf = typeof o.metaOf === 'function' ? o.metaOf : () => null;
  let name = cleanTankName(lb.tank);
  let tankId = lb.tankId != null ? lb.tankId : null;
  let sessionRow = null;
  if (!name && tankId == null && rows.length === 1) {
    sessionRow = rows[0];
    name = cleanTankName(sessionRow.name);
    tankId = sessionRow.tankId != null ? sessionRow.tankId : null;
  }
  if (!name && tankId == null) return null;
  let meta = {};
  try {
    const m = metaOf(tankId, name);
    if (m && typeof m === 'object') meta = m;
  } catch {
    meta = {}; // битый metaOf совет не роняет
  }
  const careerTank =
    top.find(
      (t) =>
        t &&
        ((tankId != null && String(t.tankId) === String(tankId)) ||
          (name && cleanTankName(t.name) === name)),
    ) || null;
  if (!name) name = cleanTankName(meta.name) || cleanTankName(careerTank?.name);
  if (!name) return null;
  const row = sessionRow || rows.find((r) => cleanTankName(r.name) === name) || null;
  const tierOf = (v) => {
    const t = countNum(v);
    return t != null && t >= 1 && t <= 10 ? t : null;
  };
  const avg = careerTank ? dmgNum(careerTank.avgDamage) : null;
  return {
    name,
    tier: tierOf(meta.tier) || tierOf(careerTank?.tier) || tierOf(row?.tier),
    type: cleanTankType(meta.type) || cleanTankType(careerTank?.type) || cleanTankType(row?.type),
    // Отрицательное/нулевое среднее — не база: null, а не цифра.
    avgDamage: avg != null && avg > 0 ? avg : null,
    battles: careerTank ? countNum(careerTank.battles) : null,
    winrate: careerTank ? pctNum(careerTank.winrate) : null,
    sessionBattles: row ? countNum(row.battles) : null,
    sessionAvgDamage: row ? dmgNum(row.avgDamage) : null,
  };
}

// Факты для совета: только реальные цифры сессии/танка/карьеры.
// Невозможное (винрейт 200%, отрицательный урон, побед больше боёв,
// дробные бои) санитизируется здесь, а не попадает в совет/промпт.
// targetDamage — производная цель (см. targetFor), не факт боя.
function adviceFacts(input) {
  const o = input && typeof input === 'object' ? input : {};
  const lb = o.lastBattle && typeof o.lastBattle === 'object' ? o.lastBattle : {};
  const ses = o.session && typeof o.session === 'object' ? o.session : {};
  const car = o.career && typeof o.career === 'object' ? o.career : {};
  const ev = o.event && typeof o.event === 'object' ? o.event : {};
  const tank = o.tank && typeof o.tank === 'object' ? o.tank : null;
  const results = Array.isArray(o.results) ? o.results : [];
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
    if (
      sessionWinrate == null ||
      Math.abs(sessionWinrate - (100 * sessionWins) / sessionBattles) > 1
    )
      sessionWinrate = +((100 * sessionWins) / sessionBattles).toFixed(2);
  } else if (!sessionBattles) {
    sessionWinrate = null; // без боёв винрейта сессии нет
    if (sessionBattles === 0 && sessionWins != null && sessionWins !== 0) sessionWins = null;
  }
  const sessionAvgDamage = sessionBattles ? dmgNum(ses.avgDamage) : null;
  const lastDamage = dmgNum(lb.damage);
  // Темп: средний урон сессии, если есть; иначе урон последнего боя —
  // но тогда paceKind честно говорит, что это НЕ среднее.
  let pace = null;
  let paceKind = null;
  if (sessionAvgDamage != null && sessionBattles > 0) {
    pace = sessionAvgDamage;
    paceKind = 'sessionAvg';
  } else if (lastDamage != null) {
    pace = lastDamage;
    paceKind = 'lastBattle';
  }
  const tankAvgRaw = tank ? dmgNum(tank.avgDamage) : null;
  const tankAvg = tankAvgRaw != null && tankAvgRaw > 0 ? tankAvgRaw : null;
  const careerAvgRaw = dmgNum(car.avgDamage);
  const careerAvg = careerAvgRaw != null && careerAvgRaw > 0 ? careerAvgRaw : null;
  const baseline = tankAvg != null ? tankAvg : careerAvg;
  const strong = pace != null && baseline != null && pace >= baseline * STRONG_RATIO;
  const weak =
    !strong &&
    pace != null &&
    baseline != null &&
    (pace <= baseline * WEAK_RATIO ||
      (sessionBattles >= SMALL_SAMPLE_BATTLES && sessionWinrate != null && sessionWinrate < 40));
  const tiltLosses = ev.tilt && typeof ev.tilt === 'object' ? countNum(ev.tilt.losses) : null;
  // Рекорд: предыдущий не ниже текущего — противоречие, рекорда нет.
  let sessionRecordDamage = null;
  let prevSessionRecordDamage = null;
  if (ev.sessionRecord && lastDamage != null) {
    const prev = dmgNum(ev.prevRecord);
    if (prev == null || prev < lastDamage) {
      sessionRecordDamage = lastDamage;
      prevSessionRecordDamage = prev;
    }
  }
  const tankTierRaw = tank ? countNum(tank.tier) : null;
  return {
    event: ev.kind === 'tilt' || ev.kind === 'record' ? ev.kind : 'battle',
    lastWin: winValue(lb.win),
    lastDamage,
    sessionBattles,
    sessionWins,
    sessionWinrate,
    sessionAvgDamage,
    sessionSurvival: pctNum(ses.survival),
    sessionAccuracy: pctNum(ses.accuracy),
    careerWinrate: pctNum(car.winrate),
    careerAvgDamage: careerAvg,
    lossStreak: tiltLosses != null ? tiltLosses : streak.kind === 'L' ? streak.n : 0,
    winStreak: streak.kind === 'W' ? streak.n : 0,
    sessionRecordDamage,
    prevSessionRecordDamage,
    tankName: tank ? cleanTankName(tank.name) : null,
    tankTier: tankTierRaw != null && tankTierRaw >= 1 && tankTierRaw <= 10 ? tankTierRaw : null,
    tankType: tank ? cleanTankType(tank.type) : null,
    tankAvgDamage: tankAvg,
    tankBattles: tank ? countNum(tank.battles) : null,
    tankWinrate: tank ? pctNum(tank.winrate) : null,
    pace,
    paceKind,
    baseline,
    baselineKind: baseline == null ? null : tankAvg != null ? 'tank' : 'career',
    strong,
    weak,
    smallSample:
      sessionBattles != null && sessionBattles > 0 && sessionBattles < SMALL_SAMPLE_BATTLES,
    targetDamage: targetFor(pace, baseline, strong, weak),
    knownTankNames: Array.isArray(o.knownTankNames)
      ? o.knownTankNames.map(cleanTankName).filter(Boolean)
      : [],
  };
}
function fmtInt(v) {
  const n = num(v);
  return n == null ? '—' : String(Math.round(n));
}
function fmtPct(v) {
  const n = num(v);
  return n == null ? '—' : String(Math.round(n * 100) / 100).replace('.', ',') + '%';
}
function plural(n, one, few, many) {
  const a = Math.abs(Math.round(num(n) || 0)) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function tankLabel(f) {
  const name = cleanTankName(f.tankName);
  if (!name) return '';
  const roman = tierRoman(f.tankTier);
  return ' на ' + name + (roman ? ' (' + roman + ')' : '');
}
// Совет ≤140 в каждой ветке. Длинное имя танка не должно съедать
// цель: сначала пробуем с танком, потом без него, потом режем
// основную часть, сохраняя предложение с целью целиком.
function fitAdvice(mainWithTank, mainWithoutTank, goal) {
  const g = goal || '';
  if ((mainWithTank + g).length <= ADVICE_MAX_CHARS) return mainWithTank + g;
  if (mainWithoutTank && (mainWithoutTank + g).length <= ADVICE_MAX_CHARS)
    return mainWithoutTank + g;
  const main = mainWithoutTank || mainWithTank;
  const budget = ADVICE_MAX_CHARS - g.length;
  if (budget < 20) return (main + g).slice(0, ADVICE_MAX_CHARS - 1).trimEnd() + '…';
  return main.slice(0, budget - 1).trimEnd() + '…' + g;
}
function sampleNote(f) {
  return f.smallSample ? ' Выборка мала, выводы осторожные.' : '';
}

// Локальный совет по правилам — fallback, когда шлюз недоступен,
// ИИ выключен главным переключателем или ответ не прошёл валидацию.
// Одна строка ≤140 символов, только реальные цифры из facts.
function localAdvice(facts) {
  const f = facts && typeof facts === 'object' ? facts : {};
  const lossStreak = countNum(f.lossStreak);
  if (f.event === 'tilt' && lossStreak != null && lossStreak >= TILT_THRESHOLD) {
    return fitAdvice(
      lossStreak +
        ' ' +
        plural(lossStreak, 'поражение', 'поражения', 'поражений') +
        ' подряд — пауза на 5 минут, потом следующий бой на свежую голову.',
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
    return fitAdvice('Рекорд сессии: ' + fmtInt(record) + ' урона' + prev + '.', null, goal);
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
          (f.baselineKind === 'tank' ? 'среднее на танке ' : 'среднее карьеры ') +
          fmtInt(f.baseline)
        : '';
    const tail =
      ': ' +
      paceLabel +
      fmtInt(pace) +
      base +
      (f.sessionWinrate != null ? ', винрейт ' + fmtPct(f.sessionWinrate) : '') +
      '. ' +
      action.charAt(0).toUpperCase() +
      action.slice(1) +
      '.';
    const goal = f.targetDamage != null ? ' Цель — ' + fmtInt(f.targetDamage) + '.' : '';
    return fitAdvice('Сессия проседает' + tankLabel(f) + tail, 'Сессия проседает' + tail, goal);
  }
  if (!f.sessionBattles) {
    if (f.targetDamage != null) {
      const goalText =
        'Сессии пока нет. Цель на первый бой — не ниже ' + fmtInt(f.targetDamage) + ' урона';
      const tactic = typeTactic(cleanTankType(f.tankType));
      return fitAdvice(
        goalText + tankLabel(f) + ': ' + tactic + '.',
        goalText + ': ' + tactic + '.',
        '',
      );
    }
    return 'Сессии пока нет — сыграй бой, и совет будет по твоим цифрам.';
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
    '. Сессия: ' + sessionStats + '. Следующий бой: ' + typeTactic(cleanTankType(f.tankType)) + '.';
  const head = f.lastWin === false ? 'Поражение' : 'Бой завершён';
  return fitAdvice(head + tankLabel(f) + tail, head + tail, goal);
}
// Промпт для всех источников совета (шлюз и свои ключи): сессия,
// танк и уровень, серия, сравнение с базой и запрет цели ниже темпа
// при сильной сессии. Ответ всё равно валидируется локально.
// Имя танка санитизируется и здесь (факты могли собрать вручную):
// перевод строки в имени не должен становиться инструкцией промпта.
// Отсутствующие цифры не печатаются как «—»-факты.
function advicePrompt(facts) {
  const f = facts && typeof facts === 'object' ? facts : {};
  const tankName = cleanTankName(f.tankName);
  const tankType = cleanTankType(f.tankType);
  const lines = [
    'Событие: ' +
      (f.event === 'tilt'
        ? 'серия поражений'
        : f.event === 'record'
          ? 'рекорд урона сессии'
          : 'бой завершён'),
    'Последний бой: ' +
      (f.lastWin === true ? 'победа' : f.lastWin === false ? 'поражение' : 'результат неизвестен') +
      (f.lastDamage != null ? ', урон ' + fmtInt(f.lastDamage) : ''),
  ];
  if (tankName) {
    lines.push(
      'Танк: ' +
        tankName +
        (f.tankTier != null ? ', уровень ' + fmtInt(f.tankTier) : '') +
        (tankType ? ', класс ' + tankType : '') +
        (f.tankAvgDamage != null
          ? ', средний урон на танке ' +
            fmtInt(f.tankAvgDamage) +
            (f.tankBattles != null ? ' за ' + fmtInt(f.tankBattles) + ' боёв' : '')
          : ', среднего урона на танке нет'),
    );
  } else {
    lines.push('Танк боя неизвестен — не называй никакой танк.');
  }
  if (f.sessionBattles) {
    const parts = ['боёв ' + fmtInt(f.sessionBattles)];
    if (f.sessionWins != null) parts.push('побед ' + fmtInt(f.sessionWins));
    if (f.sessionWinrate != null) parts.push('винрейт ' + fmtPct(f.sessionWinrate));
    if (f.sessionAvgDamage != null) parts.push('средний урон ' + fmtInt(f.sessionAvgDamage));
    if (f.sessionSurvival != null) parts.push('выживаемость ' + fmtPct(f.sessionSurvival));
    if (f.sessionAccuracy != null) parts.push('точность ' + fmtPct(f.sessionAccuracy));
    lines.push('Сессия: ' + parts.join(', '));
  } else {
    lines.push('Сессии пока нет.');
  }
  const careerParts = [];
  if (f.careerWinrate != null) careerParts.push('винрейт ' + fmtPct(f.careerWinrate));
  if (f.careerAvgDamage != null) careerParts.push('средний урон ' + fmtInt(f.careerAvgDamage));
  if (careerParts.length) lines.push('Карьера: ' + careerParts.join(', '));
  const winStreak = countNum(f.winStreak);
  const lossStreak = countNum(f.lossStreak);
  if (winStreak != null && winStreak >= 2) lines.push('Побед подряд: ' + winStreak);
  if (lossStreak) lines.push('Поражений подряд: ' + lossStreak);
  if (f.strong && f.pace != null)
    lines.push(
      'Оценка: СИЛЬНАЯ сессия — темп ' +
        fmtInt(f.pace) +
        (f.baseline != null ? ' выше базы ' + fmtInt(f.baseline) : '') +
        '. Признай результат; цель ниже темпа ' +
        fmtInt(f.pace) +
        ' ЗАПРЕЩЕНА, среднее карьеры целью не предлагай.',
    );
  if (f.weak && f.pace != null)
    lines.push(
      'Оценка: слабая сессия — темп ' +
        fmtInt(f.pace) +
        (f.baseline != null
          ? (f.pace < f.baseline ? ' ниже базы ' : ', база ') + fmtInt(f.baseline)
          : '') +
        '. Честно и без оскорблений, одно конкретное действие по цифрам (выживаемость, позиция или темп).',
    );
  if (f.smallSample && f.sessionBattles)
    lines.push(
      'Выборка мала (' +
        fmtInt(f.sessionBattles) +
        ' боёв) — честно оговори это, не делай вид, что данных много.',
    );
  const record = dmgNum(f.sessionRecordDamage);
  const prevRecord = dmgNum(f.prevSessionRecordDamage);
  if (record != null && (prevRecord == null || prevRecord < record)) {
    lines.push(
      'Рекорд урона сессии: ' +
        fmtInt(record) +
        (prevRecord != null ? ', предыдущий рекорд сессии: ' + fmtInt(prevRecord) : ''),
    );
  }
  if (f.targetDamage != null)
    lines.push(
      'Цель по урону на следующий бой: ' +
        fmtInt(f.targetDamage) +
        ' (если даёшь цель цифрой — только эту).',
    );
  return [
    {
      role: 'system',
      content:
        'Ты — тренер по World of Tanks Blitz. Дай ОДИН короткий совет одной строкой ' +
        '(до 120 символов) по-русски, простым текстом без markdown и звёздочек. ' +
        'Опирайся на сессию и танк из данных, используй только цифры из данных и называй их точно. ' +
        'Запрещено: выдумывать танки, карты, фраги и противников; общие фразы без цифр; ' +
        'фраза «выводов нет»; оскорбления. Совет — конкретное действие на следующий бой ' +
        'или паузу при серии поражений; сильную сессию признай, при малой выборке оговори её.',
    },
    {
      role: 'user',
      content: 'Данные:\n' + lines.join('\n') + '\nОтветь только текстом совета, одной строкой.',
    },
  ];
}
// Тот же промпт одной строкой — для цепочки своих ключей (Gemini/
// DeepSeek/Pollinations/Ollama в длинном разборе): правила цели и
// темпа общие, а не только у шлюза виджета.
function advicePromptText(facts) {
  return advicePrompt(facts)
    .map((m) => m.content)
    .join('\n');
}
// Компактное правило для длинного разбора цепочки ключей: та же цель
// и тот же запрет слабой цели, что у совета одной строкой.
function adviceRuleText(facts) {
  const f = facts && typeof facts === 'object' ? facts : {};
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
  if (f.smallSample && f.sessionBattles)
    bits.push('выборка мала (' + fmtInt(f.sessionBattles) + ' боёв) — оговори это');
  if (f.targetDamage != null)
    bits.push('цель по урону на следующий бой: ' + fmtInt(f.targetDamage));
  return bits.length ? 'Правило совета: ' + bits.join('; ') + '.' : '';
}
// Разрешённые числа: все факты + их округления (целое, 1 и 2 знака) +
// малые целые 1..10 для рекомендаций вида «следующие 3 боя» / «пауза
// 5 минут» (это не факты о боях, а совет; фраги/карты режутся отдельно).
function allowedNumbers(facts) {
  const f = facts || {};
  const out = new Set();
  const add = (v) => {
    const n = num(v);
    if (n == null) return;
    out.add(Math.round(n * 100) / 100);
    out.add(Math.round(n * 10) / 10);
    out.add(Math.round(n));
  };
  [
    f.lastDamage,
    f.sessionBattles,
    f.sessionWins,
    f.sessionWinrate,
    f.sessionAvgDamage,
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
    f.sessionSurvival,
    f.sessionAccuracy,
    f.winStreak,
  ].forEach(add);
  for (let i = 1; i <= 10; i++) out.add(i);
  return out;
}

// Числа из текста совета: «2 500» → 2500, «2.500» → 2500 (тысячный
// разделитель), «61,95%» → 61.95, «+0,02» → 0.02.
function extractNumbers(text) {
  const s = String(text || '');
  const out = [];
  const re = /[+-]?\d{1,3}(?:[ \u00a0.]\d{3})+(?:,\d+)?|[+-]?\d+(?:[.,]\d+)?/g;
  let m = re.exec(s);
  while (m !== null) {
    const tok = m[0];
    const v = /^\d{1,3}(?:[ \u00a0.]\d{3})+/.test(tok.replace(/^[+-]/, ''))
      ? parseFloat(tok.replace(/[ \u00a0.]/g, '').replace(',', '.'))
      : parseFloat(tok.replace(/[ \u00a0]/g, '').replace(',', '.'));
    if (Number.isFinite(v)) out.push(Math.abs(v));
    m = re.exec(s);
  }
  return out;
}
function parseGoalToken(tok) {
  const t = String(tok || '');
  if (/^\d{1,3}(?:[ \u00a0.]\d{3})+/.test(t))
    return parseFloat(t.replace(/[ \u00a0.]/g, '').replace(',', '.'));
  return parseFloat(t.replace(/[ \u00a0]/g, '').replace(',', '.'));
}

// Числа словами («пять тысяч урона») валидатор цифрами не видит —
// такая цель/цифра не из фактов, отклоняем.
const NUMBER_WORDS =
  'ноль|один|одна|одно|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|' +
  'одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|' +
  'семнадцать|восемнадцать|девятнадцать|двадцать|тридцать|сорок|пятьдесят|' +
  'шестьдесят|семьдесят|восемьдесят|девяносто|сто|двести|триста|четыреста|' +
  'пятьсот|шестьсот|семьсот|восемьсот|девятьсот|тысяча|тысячи|тысяч|тысячу|миллион';

// Валидация совета шлюза. Не сошлось — совет НЕ показывается,
// вызывающий берёт localAdvice. scrubText — та же чистка секретов,
// что в самопроверке (Diagnostics.scrubText через main).
function validateAdvice(rawText, facts, scrubText) {
  let text = String(rawText || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (typeof scrubText === 'function') {
    try {
      const scrubbed = scrubText(text);
      text = String(scrubbed == null ? '' : scrubbed)
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      // Чистка секретов упала — совет не показываем вовсе, а не
      // пропускаем непроверенный текст и не роняем вызывающего.
      return { ok: false, reason: 'scrub-failed' };
    }
  }
  if (!text) return { ok: false, reason: 'empty' };
  if (text.length > ADVICE_MAX_CHARS) return { ok: false, reason: 'too-long' };
  if (/[*#`_]/.test(text)) return { ok: false, reason: 'markdown' };
  if (/выводов нет/i.test(text)) return { ok: false, reason: 'no-conclusions-filler' };
  if (/https?:\/\//i.test(text)) return { ok: false, reason: 'url' };
  // Фраг/карта/противник в фактах отсутствуют — любое упоминание выдумка.
  if (/фраг/i.test(text)) return { ok: false, reason: 'invented-frags' };
  if (/карт[аеуыой]/i.test(text)) return { ok: false, reason: 'invented-map' };
  if (/противник|враг/i.test(text)) return { ok: false, reason: 'invented-enemy' };
  if (/играй лучше|старайся лучше|просто старайся/i.test(text))
    return { ok: false, reason: 'generic-filler' };
  if (!/\d/.test(text)) return { ok: false, reason: 'no-numbers' };
  const f = facts && typeof facts === 'object' ? facts : {};
  // Прогноз-дельта («винрейт вырастет на 10% за бой», «+0,02%») в
  // фактах отсутствует — выдумка, даже если число малое и «разрешено».
  if (
    /(выраст|увелич|подним|прибав|добав|упад|сниз|просяд)[а-яё]*\s+(?:на\s+)?[+-]?\d/i.test(text) ||
    /[+-]\s*\d+(?:[.,]\d+)?\s*%/.test(text) ||
    /(?:следующ[а-яё]*\s+бой|в\s+следующ[а-яё]*\s+бою)[^.!?]{0,30}(?:точно|гарантированно|обязательно|выиграешь|выиграет|победишь|проиграешь|проиграет)/i.test(
      text,
    ) ||
    /(?:точно|гарантированно|обязательно|непременно)\s+(?:\S+\s+){0,2}?(?:выиграешь|выиграет|победишь|проиграешь|проиграет)/i.test(
      text,
    ) ||
    /(?:винрейт|процент\s+побед)[^.!?]{0,30}(?:дойд[её]т|станет|будет|вырастет|поднимется|упад[её]т|снизится)/i.test(
      text,
    ) ||
    /(?:дойд[её]т|станет|будет)\s+(?:до\s+)?\d+(?:[.,]\d+)?\s*%/i.test(text)
  )
    return { ok: false, reason: 'invented-forecast' };
  // Малые целые разрешены как рекомендация («пауза 5 минут»), но не
  // как факт о серии/боях: «10 поражений подряд» при lossStreak=0 —
  // выдумка, хотя 10 входит в малые целые.
  const claimRe =
    /(\d+)\s+(поражен[а-яё]*|проигрыш[а-яё]*|побед[а-яё]*|выигрыш[а-яё]*|бо[еёя]в?|боя)(\s+подряд)?/gi;
  let cm = claimRe.exec(text);
  while (cm !== null) {
    const n = parseInt(cm[1], 10);
    const word = cm[2].toLowerCase();
    const streakClaim = !!cm[3];
    let fact = null;
    if (/^(поражен|проигрыш)/.test(word)) {
      fact = streakClaim
        ? countNum(f.lossStreak)
        : f.sessionBattles != null && f.sessionWins != null
          ? f.sessionBattles - f.sessionWins
          : countNum(f.lossStreak);
    } else if (/^(побед|выигрыш)/.test(word)) {
      fact = streakClaim ? countNum(f.winStreak) : countNum(f.sessionWins);
    } else if (!streakClaim) {
      fact = countNum(f.sessionBattles);
      if (fact != null && n === countNum(f.tankBattles)) fact = n;
    }
    const before = text.slice(Math.max(0, cm.index - 16), cm.index).toLowerCase();
    const recommendation = /следующ[а-яё]*\s+$/.test(before) && !streakClaim;
    if (!recommendation && (fact == null || n !== fact))
      return { ok: false, reason: 'invented-claim:' + cm[0] };
    cm = claimRe.exec(text);
  }
  // Цель цифрами словами рядом с уроном/целью — не из фактов.
  const wordGoalRe = new RegExp(
    '(?:цель|сделай|нанеси|нанести|держи|минимум|не менее|не ниже)[^0-9]{0,20}(?:' +
      NUMBER_WORDS +
      ')(?![а-яё])|(?<![а-яё])(?:' +
      NUMBER_WORDS +
      ')(?![а-яё])[^0-9]{0,20}(?:урона|тысяч)',
    'i',
  );
  if (wordGoalRe.test(text)) return { ok: false, reason: 'word-number-goal' };
  // Проценты — только из процентных фактов (винрейт/выживаемость/
  // точность): «10%» малым целым в разрешённые не протащить.
  const pctFacts = [
    f.sessionWinrate,
    f.careerWinrate,
    f.tankWinrate,
    f.sessionSurvival,
    f.sessionAccuracy,
  ]
    .map(num)
    .filter((v) => v != null);
  const pctRe = /(\d+(?:[.,]\d+)?)\s*%/g;
  let pm = pctRe.exec(text);
  while (pm !== null) {
    const v = parseFloat(pm[1].replace(',', '.'));
    const okPct = pctFacts.some(
      (a) =>
        Math.abs(Math.round(a * 100) / 100 - v) < 0.005 ||
        Math.abs(Math.round(a * 10) / 10 - v) < 0.005 ||
        Math.abs(Math.round(a) - v) < 0.005,
    );
    if (!okPct) return { ok: false, reason: 'invented-percent:' + v };
    pm = pctRe.exec(text);
  }
  // Цель ниже текущего темпа сессии — слабый совет из жалобы
  // («не менее 1538» при темпе 2821) и его обходы («держи 1538»,
  // «минимум 1538», «не опускайся ниже 1538», «цель 1.538»):
  // отклоняем, вызывающий показывает локальный совет с целью выше
  // темпа. Применяется при сильной сессии и всегда, когда темп —
  // средний урон сессии (слабая по винрейту с высоким темпом тоже).
  const pace = dmgNum(f.pace);
  const paceIsAvg =
    f.paceKind === 'sessionAvg' ||
    (f.paceKind == null &&
      f.sessionAvgDamage != null &&
      pace != null &&
      Math.abs(f.sessionAvgDamage - pace) < 0.01);
  if (pace != null && (f.strong || paceIsAvg)) {
    const goalToken = '(\\d{1,3}(?:[ \\u00a0.]\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?)';
    const goalRe = new RegExp(
      '(?:не менее|не ниже|не опускайся|опускайся ниже|не падай|минимум|минимально|цель|держи|нанести|нанеси|сделай|хотя бы|нужно|надо|давай|стремись|план|порог|ниже|ориентир|достаточно|довольно|хватит|норма|сойдёт|сойдет|устроит|метка|планка)[^0-9%]{0,24}' +
        goalToken,
      'gi',
    );
    let gm = goalRe.exec(text);
    while (gm !== null) {
      const after = text.slice(gm.index + gm[0].length, gm.index + gm[0].length + 2);
      if (!/^\s*%/.test(after)) {
        const goal = parseGoalToken(gm[1]);
        if (Number.isFinite(goal) && goal < pace)
          return { ok: false, reason: 'target-below-pace:' + goal };
      }
      gm = goalRe.exec(text);
    }
    // Обратная формулировка только вплотную: «1538 — цель»,
    // «1538 урона минимум». Свободный зазор ловил бы чужую цифру
    // («среднем 1841 — держи темп, цель не ниже 2650»).
    const reverseRe = new RegExp(
      goalToken +
        '\\s*(?:урона\\s*)?(?:[—–:-]\\s*)?(?:цель|минимум|порог|хватит|достаточно|ориентир|норма|планка)(?![а-яё])',
      'gi',
    );
    let rm = reverseRe.exec(text);
    while (rm !== null) {
      const goal = parseGoalToken(rm[1]);
      if (Number.isFinite(goal) && goal < pace)
        return { ok: false, reason: 'target-below-pace:' + goal };
      rm = reverseRe.exec(text);
    }
  }
  const ownTank = cleanTankName(f.tankName);
  const ownLower = ownTank ? ownTank.toLowerCase() : null;
  const textLower = text.toLowerCase();
  for (const rawName of Array.isArray(f.knownTankNames) ? f.knownTankNames : []) {
    const name = cleanTankName(rawName);
    if (!name) continue;
    if (ownLower && name.toLowerCase() === ownLower) continue;
    if (textLower.indexOf(name.toLowerCase()) !== -1)
      return { ok: false, reason: 'invented-tank:' + name };
  }
  // Латинское имя танка, которого нет в фактах, — выдумка. Свой танк
  // в любом регистре («charlemagne») — не выдумка.
  const latin = text.match(/[A-Za-z][A-Za-z0-9-]*/g) || [];
  for (const w of latin) {
    if (/^[IVX]+$/i.test(w)) continue; // римский уровень
    if (!ownLower || ownLower.indexOf(w.toLowerCase()) === -1)
      return { ok: false, reason: 'invented-tank:' + w };
  }
  const allowed = allowedNumbers(facts);
  const numbers = extractNumbers(text);
  for (const n of numbers) {
    let ok = false;
    allowed.forEach((a) => {
      if (Math.abs(a - n) < 0.005) ok = true;
    });
    if (!ok) return { ok: false, reason: 'invented-number:' + n };
  }
  return { ok: true, text };
}
module.exports = {
  TILT_THRESHOLD,
  ADVICE_MAX_CHARS,
  num,
  currentStreak,
  targetFor,
  resolveTankContext,
  adviceFacts,
  localAdvice,
  advicePrompt,
  advicePromptText,
  adviceRuleText,
  allowedNumbers,
  extractNumbers,
  validateAdvice,
};
