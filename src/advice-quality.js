// advice-quality.js — ПИИ 2.2.8: качество ИИ-совета виджета и попапа.
// Факты сессии/танка, цель выше темпа при сильной сессии, локальные
// правила, промпт для шлюза и своих ключей, валидация цифр и слабых
// целей. Чистый модуль без Electron и сети; widget-advice.js
// реэкспортирует API, события и авто-компакт живут там.
const TILT_THRESHOLD = 3;
const ADVICE_MAX_CHARS = 140;

function num(v) {
  if (v == null || v === '') return null; // Number(null)===0 — не цифра факта
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Текущая серия одинаковых результатов в конце списка.
function currentStreak(results) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length) return { kind: null, n: 0 };
  const last = !!list[list.length - 1].win;
  let n = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    if (!!list[i].win !== last) break;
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
function targetFor(pace, baseline, strong, weak) {
  if (pace == null && baseline == null) return null;
  if (pace == null) return round50(baseline);
  if (baseline == null)
    return round50(pace * 1.05) > pace ? round50(pace * 1.05) : round50(pace) + 50;
  if (strong) {
    const t = round50(pace * 1.05);
    return t > pace ? t : round50(pace) + 50;
  }
  if (weak) return round50(Math.min(baseline, pace + Math.max(200, (baseline - pace) * 0.4)));
  return round50(Math.max(baseline, pace * 1.03));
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
  const o = input || {};
  const lb = o.lastBattle || {};
  const rows = (Array.isArray(o.sessionRows) ? o.sessionRows : []).filter(
    (r) => r?.name && num(r.battles) > 0,
  );
  const top = Array.isArray(o.topTanks) ? o.topTanks : [];
  const metaOf = typeof o.metaOf === 'function' ? o.metaOf : () => null;
  let name = typeof lb.tank === 'string' && lb.tank ? lb.tank : null;
  let tankId = lb.tankId != null ? lb.tankId : null;
  let sessionRow = null;
  if (!name && tankId == null && rows.length === 1) {
    sessionRow = rows[0];
    name = sessionRow.name;
    tankId = sessionRow.tankId != null ? sessionRow.tankId : null;
  }
  if (!name && tankId == null) return null;
  const meta = metaOf(tankId, name) || {};
  const careerTank =
    top.find(
      (t) =>
        t && ((tankId != null && String(t.tankId) === String(tankId)) || (name && t.name === name)),
    ) || null;
  if (!name) name = meta.name || careerTank?.name || null;
  if (!name) return null;
  const row = sessionRow || rows.find((r) => r.name === name) || null;
  return {
    name,
    tier: num(meta.tier) || num(careerTank?.tier) || num(row?.tier),
    type: meta.type || careerTank?.type || row?.type || null,
    avgDamage: careerTank ? num(careerTank.avgDamage) : null,
    battles: careerTank ? num(careerTank.battles) : null,
    winrate: careerTank ? num(careerTank.winrate) : null,
    sessionBattles: row ? num(row.battles) : null,
    sessionAvgDamage: row ? num(row.avgDamage) : null,
  };
}

// Факты для совета: только реальные цифры сессии/танка/карьеры.
// targetDamage — производная цель (см. targetFor), не факт боя.
function adviceFacts(input) {
  const o = input || {};
  const lb = o.lastBattle || {};
  const ses = o.session || {};
  const car = o.career || {};
  const ev = o.event || {};
  const tank = o.tank || null;
  const results = Array.isArray(o.results) ? o.results : [];
  const streak = currentStreak(results);
  const sessionBattles = num(ses.battles);
  const pace =
    num(ses.avgDamage) != null && sessionBattles > 0 ? num(ses.avgDamage) : num(lb.damage);
  const tankAvg = tank ? num(tank.avgDamage) : null;
  const careerAvg = num(car.avgDamage);
  const baseline = tankAvg != null && tankAvg > 0 ? tankAvg : careerAvg;
  const strong =
    pace != null && baseline != null && baseline > 0 && pace >= baseline * STRONG_RATIO;
  const weak =
    !strong &&
    pace != null &&
    baseline != null &&
    baseline > 0 &&
    (pace <= baseline * WEAK_RATIO ||
      (sessionBattles >= SMALL_SAMPLE_BATTLES &&
        num(ses.winrate) != null &&
        num(ses.winrate) < 40));
  return {
    event: ev.kind || 'battle',
    lastWin: lb.win === true,
    lastDamage: num(lb.damage),
    sessionBattles,
    sessionWins: num(ses.wins),
    sessionWinrate: num(ses.winrate),
    sessionAvgDamage: num(ses.avgDamage),
    sessionSurvival: num(ses.survival),
    sessionAccuracy: num(ses.accuracy),
    careerWinrate: num(car.winrate),
    careerAvgDamage: careerAvg,
    lossStreak: ev.tilt ? ev.tilt.losses : streak.kind === 'L' ? streak.n : 0,
    winStreak: streak.kind === 'W' ? streak.n : 0,
    sessionRecordDamage: ev.sessionRecord ? num(lb.damage) : null,
    prevSessionRecordDamage: ev.sessionRecord ? num(ev.prevRecord) : null,
    tankName: tank ? tank.name || null : null,
    tankTier: tank ? num(tank.tier) : null,
    tankType: tank ? tank.type || null : null,
    tankAvgDamage: tankAvg,
    tankBattles: tank ? num(tank.battles) : null,
    tankWinrate: tank ? num(tank.winrate) : null,
    pace,
    baseline,
    baselineKind: baseline == null ? null : tankAvg != null && tankAvg > 0 ? 'tank' : 'career',
    strong,
    weak,
    smallSample:
      sessionBattles != null && sessionBattles > 0 && sessionBattles < SMALL_SAMPLE_BATTLES,
    targetDamage: targetFor(pace, baseline, strong, weak),
    knownTankNames: Array.isArray(o.knownTankNames) ? o.knownTankNames.filter(Boolean) : [],
  };
}

function fmtInt(v) {
  return v == null ? '—' : String(Math.round(v));
}
function fmtPct(v) {
  return v == null ? '—' : String(Math.round(v * 100) / 100).replace('.', ',') + '%';
}
function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function tankLabel(f) {
  if (!f.tankName) return '';
  const roman = tierRoman(f.tankTier);
  return ' на ' + f.tankName + (roman ? ' (' + roman + ')' : '');
}
function sampleNote(f) {
  return f.smallSample ? ' Выборка мала, выводы осторожные.' : '';
}

// Локальный совет по правилам — fallback, когда шлюз недоступен,
// ИИ выключен главным переключателем или ответ не прошёл валидацию.
// Одна строка ≤140 символов, только реальные цифры из facts.
function localAdvice(facts) {
  const f = facts || {};
  if (f.event === 'tilt' && f.lossStreak >= TILT_THRESHOLD) {
    return (
      f.lossStreak +
      ' ' +
      plural(f.lossStreak, 'поражение', 'поражения', 'поражений') +
      ' подряд — пауза на 5 минут, потом следующий бой на свежую голову.'
    );
  }
  if (f.event === 'record' && f.sessionRecordDamage != null) {
    const prev =
      f.prevSessionRecordDamage != null ? ' (было ' + fmtInt(f.prevSessionRecordDamage) + ')' : '';
    const goal =
      f.targetDamage != null ? ' Цель держать темп: не ниже ' + fmtInt(f.targetDamage) + '.' : '';
    return ('Рекорд сессии: ' + fmtInt(f.sessionRecordDamage) + ' урона' + prev + '.' + goal).slice(
      0,
      ADVICE_MAX_CHARS,
    );
  }
  // Сильная сессия: признать результат, цель — выше темпа, не среднее карьеры.
  if (f.strong && f.pace != null) {
    const head = (f.smallSample ? 'Сильный старт' : 'Сильная сессия') + tankLabel(f);
    const stats = f.sessionBattles
      ? ': ' +
        fmtInt(f.sessionBattles) +
        ' ' +
        plural(f.sessionBattles, 'бой', 'боя', 'боёв') +
        (f.sessionWinrate != null ? ', винрейт ' + fmtPct(f.sessionWinrate) : '') +
        ', ср. урон ' +
        fmtInt(f.pace)
      : ': урон ' + fmtInt(f.pace);
    const goal = f.targetDamage != null ? ' Цель — ' + fmtInt(f.targetDamage) + '.' : '';
    return (head + stats + '.' + (f.smallSample ? ' Выборка мала.' : '') + goal).slice(
      0,
      ADVICE_MAX_CHARS,
    );
  }
  // Слабая сессия: честно, без оскорблений, конкретное действие по цифрам.
  if (f.weak && f.pace != null) {
    let action;
    if (f.sessionSurvival != null && f.sessionSurvival < 35) {
      action = 'не выезжай первым (выживаемость ' + fmtPct(f.sessionSurvival) + ')';
    } else if (f.sessionAccuracy != null && f.sessionAccuracy < 65) {
      action = 'целься дольше, не стреляй на ходу (точность ' + fmtPct(f.sessionAccuracy) + ')';
    } else {
      action = typeTactic(f.tankType);
    }
    const base =
      f.baseline != null
        ? ', ' +
          (f.baselineKind === 'tank' ? 'среднее на танке ' : 'среднее карьеры ') +
          fmtInt(f.baseline)
        : '';
    const goal = f.targetDamage != null ? ' Цель — ' + fmtInt(f.targetDamage) + '.' : '';
    return (
      'Сессия проседает' +
      tankLabel(f) +
      ': ср. урон ' +
      fmtInt(f.pace) +
      base +
      '. ' +
      action.charAt(0).toUpperCase() +
      action.slice(1) +
      '.' +
      goal
    ).slice(0, ADVICE_MAX_CHARS);
  }
  if (!f.sessionBattles) {
    if (f.targetDamage != null) {
      return (
        'Сессии пока нет. Цель на первый бой — не ниже ' +
        fmtInt(f.targetDamage) +
        ' урона' +
        tankLabel(f) +
        ': ' +
        typeTactic(f.tankType) +
        '.'
      );
    }
    return 'Сессии пока нет — сыграй бой, и совет будет по твоим цифрам.';
  }
  if (f.lastWin) {
    const goal = f.targetDamage != null ? ' Цель — не ниже ' + fmtInt(f.targetDamage) + '.' : '';
    return (
      'Победа' +
      tankLabel(f) +
      '. Сессия: ' +
      fmtInt(f.sessionBattles) +
      ' ' +
      plural(f.sessionBattles || 0, 'бой', 'боя', 'боёв') +
      ', винрейт ' +
      fmtPct(f.sessionWinrate) +
      ', ср. урон ' +
      fmtInt(f.sessionAvgDamage) +
      '.' +
      sampleNote(f) +
      goal
    ).slice(0, ADVICE_MAX_CHARS);
  }
  const goal =
    f.targetDamage != null
      ? ' Цель на следующий бой — не ниже ' + fmtInt(f.targetDamage) + '.'
      : '';
  return (
    'Поражение' +
    tankLabel(f) +
    '. Сессия: винрейт ' +
    fmtPct(f.sessionWinrate) +
    ', ср. урон ' +
    fmtInt(f.sessionAvgDamage) +
    '. Следующий бой: ' +
    typeTactic(f.tankType) +
    '.' +
    goal
  ).slice(0, ADVICE_MAX_CHARS);
}

// Промпт для всех источников совета (шлюз и свои ключи): сессия,
// танк и уровень, серия, сравнение с базой и запрет цели ниже темпа
// при сильной сессии. Ответ всё равно валидируется локально.
function advicePrompt(facts) {
  const f = facts || {};
  const lines = [
    'Событие: ' +
      (f.event === 'tilt'
        ? 'серия поражений'
        : f.event === 'record'
          ? 'рекорд урона сессии'
          : 'бой завершён'),
    'Последний бой: ' +
      (f.lastWin ? 'победа' : 'поражение') +
      (f.lastDamage != null ? ', урон ' + fmtInt(f.lastDamage) : ''),
  ];
  if (f.tankName) {
    lines.push(
      'Танк: ' +
        f.tankName +
        (f.tankTier != null ? ', уровень ' + fmtInt(f.tankTier) : '') +
        (f.tankType ? ', класс ' + f.tankType : '') +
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
    lines.push(
      'Сессия: боёв ' +
        fmtInt(f.sessionBattles) +
        ', побед ' +
        fmtInt(f.sessionWins) +
        ', винрейт ' +
        fmtPct(f.sessionWinrate) +
        ', средний урон ' +
        fmtInt(f.sessionAvgDamage) +
        (f.sessionSurvival != null ? ', выживаемость ' + fmtPct(f.sessionSurvival) : '') +
        (f.sessionAccuracy != null ? ', точность ' + fmtPct(f.sessionAccuracy) : ''),
    );
  } else {
    lines.push('Сессии пока нет.');
  }
  lines.push(
    'Карьера: винрейт ' + fmtPct(f.careerWinrate) + ', средний урон ' + fmtInt(f.careerAvgDamage),
  );
  if (f.winStreak >= 2) lines.push('Побед подряд: ' + f.winStreak);
  if (f.lossStreak) lines.push('Поражений подряд: ' + f.lossStreak);
  if (f.strong)
    lines.push(
      'Оценка: СИЛЬНАЯ сессия — темп ' +
        fmtInt(f.pace) +
        ' выше базы ' +
        fmtInt(f.baseline) +
        '. Признай результат; цель ниже темпа ' +
        fmtInt(f.pace) +
        ' ЗАПРЕЩЕНА, среднее карьеры целью не предлагай.',
    );
  if (f.weak)
    lines.push(
      'Оценка: слабая сессия — темп ' +
        fmtInt(f.pace) +
        ' ниже базы ' +
        fmtInt(f.baseline) +
        '. Честно и без оскорблений, одно конкретное действие по цифрам (выживаемость, позиция или темп).',
    );
  if (f.smallSample)
    lines.push(
      'Выборка мала (' +
        fmtInt(f.sessionBattles) +
        ' боёв) — честно оговори это, не делай вид, что данных много.',
    );
  if (f.sessionRecordDamage != null) {
    lines.push(
      'Рекорд урона сессии: ' +
        fmtInt(f.sessionRecordDamage) +
        (f.prevSessionRecordDamage != null
          ? ', предыдущий рекорд сессии: ' + fmtInt(f.prevSessionRecordDamage)
          : ''),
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
  const f = facts || {};
  const bits = [];
  if (f.tankName)
    bits.push('танк ' + f.tankName + (f.tankTier != null ? ' уровня ' + fmtInt(f.tankTier) : ''));
  if (f.strong)
    bits.push(
      'сессия сильная (темп ' +
        fmtInt(f.pace) +
        ' выше базы ' +
        fmtInt(f.baseline) +
        '): признай результат, цель ниже темпа запрещена',
    );
  if (f.weak)
    bits.push(
      'сессия слабая (темп ' +
        fmtInt(f.pace) +
        ' ниже базы ' +
        fmtInt(f.baseline) +
        '): честно, без оскорблений, конкретное действие',
    );
  if (f.smallSample)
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

// Числа из текста совета: «2 500» → 2500, «61,95%» → 61.95, «+0,02» → 0.02.
function extractNumbers(text) {
  const s = String(text || '');
  const out = [];
  const re = /[+-]?\d{1,3}(?:[ \u00a0]\d{3})+(?:[.,]\d+)?|[+-]?\d+(?:[.,]\d+)?/g;
  let m = re.exec(s);
  while (m !== null) {
    const v = parseFloat(m[0].replace(/[ \u00a0]/g, '').replace(',', '.'));
    if (Number.isFinite(v)) out.push(Math.abs(v));
    m = re.exec(s);
  }
  return out;
}

// Валидация совета шлюза. Не сошлось — совет НЕ показывается,
// вызывающий берёт localAdvice. scrubText — та же чистка секретов,
// что в самопроверке (Diagnostics.scrubText через main).
function validateAdvice(rawText, facts, scrubText) {
  let text = String(rawText || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (typeof scrubText === 'function') text = scrubText(text).replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: 'empty' };
  if (text.length > ADVICE_MAX_CHARS) return { ok: false, reason: 'too-long' };
  if (/[*#`]/.test(text)) return { ok: false, reason: 'markdown' };
  if (/выводов нет/i.test(text)) return { ok: false, reason: 'no-conclusions-filler' };
  if (/https?:\/\//i.test(text)) return { ok: false, reason: 'url' };
  // Фраг/карта/противник в фактах отсутствуют — любое упоминание выдумка.
  if (/фраг/i.test(text)) return { ok: false, reason: 'invented-frags' };
  if (/карт[аеуыой]/i.test(text)) return { ok: false, reason: 'invented-map' };
  if (/противник|враг/i.test(text)) return { ok: false, reason: 'invented-enemy' };
  if (/играй лучше|старайся лучше|просто старайся/i.test(text))
    return { ok: false, reason: 'generic-filler' };
  if (!/\d/.test(text)) return { ok: false, reason: 'no-numbers' };
  // Цель ниже текущего темпа при сильной сессии — тот самый слабый
  // совет из жалобы («не менее 1538» при темпе 2821): отклоняем,
  // вызывающий показывает локальный совет с целью выше темпа.
  const f = facts || {};
  if (f.strong && f.pace != null) {
    const goalRe =
      /(?:не менее|не ниже|цель[^0-9]{0,24}|нанести[^0-9]{0,24})(\d{1,3}(?:[ \u00a0]\d{3})+|\d+)/gi;
    let gm = goalRe.exec(text);
    while (gm !== null) {
      const goal = parseFloat(gm[1].replace(/[ \u00a0]/g, ''));
      if (Number.isFinite(goal) && goal < f.pace)
        return { ok: false, reason: 'target-below-pace:' + goal };
      gm = goalRe.exec(text);
    }
  }
  for (const name of Array.isArray(f.knownTankNames) ? f.knownTankNames : []) {
    if (name !== f.tankName && text.indexOf(name) !== -1)
      return { ok: false, reason: 'invented-tank:' + name };
  }
  // Латинское имя танка, которого нет в фактах, — выдумка.
  const latin = text.match(/[A-Za-z][A-Za-z0-9-]*/g) || [];
  for (const w of latin) {
    if (/^[IVX]+$/.test(w)) continue; // римский уровень
    if (!f.tankName || f.tankName.indexOf(w) === -1)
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
