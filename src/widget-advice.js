// widget-advice.js — пакет 3 топ-виджета 2.2.7 (пункты 6–8):
// ИИ-совет одной строкой, предупреждение о тильте, авто-компакт при игре.
// Чистый модуль без Electron и сети: события, локальные правила,
// валидация цифр совета шлюза и машина состояний авто-компакта.
// Сетевой вызов шлюза живёт только в main.js (тот же путь, что
// «Объясни диагноз»: AI_GATEWAY_URL + postJson, ключ только на Worker).

// Порог тильта: 3 поражения подряд. Обоснование: 1–2 поражения — обычная
// дисперсия (при винрейте ~60% серия из двух случается в ~16% пар боёв,
// предупреждать о ней — спам); серия из трёх при том же винрейте — уже
// ~6% и именно с неё игроки обычно начинают «отыгрываться» на эмоциях.
// Порог совпадает с вехой серии побед (3/5/10) в celebrate.js.
const TILT_THRESHOLD = 3;
// Совет висит 90 секунд: хватает прочитать между боями, не превращается
// в постоянный баннер. Шлюз дёргаем не чаще раза в 3 минуты (бесплатная
// квота Workers AI + антиспам); локальный совет при этом — по каждому бою.
const ADVICE_TTL_MS = 90 * 1000;
const ADVICE_GATEWAY_COOLDOWN_MS = 3 * 60 * 1000;
const ADVICE_MAX_CHARS = 140;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Результаты боёв ТЕКУЩЕЙ сессии в порядке «старые → новые»:
// [{win:boolean, damage:number|null, at}]. Источник правды —
// battleHistory (одиночные бои battles===1; туда пишут и API-детект,
// и ручная запись). sessionBattles — только fallback, когда истории нет
// (старые сохранения/сиды): ручная запись пишет в оба места, поэтому
// складывать их нельзя — серия удвоилась бы. Бои до старта сессии
// отрезаются по sessionStartedAt; агрегаты (battles>1) не считаются:
// порядок побед/поражений внутри агрегата неизвестен, выдумывать нельзя.
function sessionResults(sessionBattles, battleHistory, sessionStartedAt) {
  const startMs = sessionStartedAt ? Date.parse(sessionStartedAt) : null;
  const inSession = (at) => {
    if (startMs == null || !Number.isFinite(startMs)) return true;
    const t = at ? Date.parse(at) : null;
    return t == null || !Number.isFinite(t) || t >= startMs - 1000;
  };
  const hist = (Array.isArray(battleHistory) ? battleHistory : [])
    .filter((e) => e && e.battles === 1 && inSession(e.at))
    .map((e) => ({
      win: e.wins === 1 || e.win === true,
      damage: num(e.damage),
      at: e.at || null,
    }));
  if (hist.length) return hist;
  return (Array.isArray(sessionBattles) ? sessionBattles : [])
    .filter((e) => e && typeof e.win === 'boolean' && inSession(e.at))
    .map((e) => ({ win: e.win === true, damage: num(e.damage), at: e.at || null }));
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

function tiltState(results, threshold) {
  const t = Math.max(2, Math.floor(num(threshold) || TILT_THRESHOLD));
  const streak = currentStreak(results);
  return {
    active: streak.kind === 'L' && streak.n >= t,
    losses: streak.kind === 'L' ? streak.n : 0,
    threshold: t,
  };
}

// Событие совета по факту нового боя. Приоритет: тильт > рекорд сессии >
// обычный бой (рекорд урона в проигранном бою при серии поражений не
// должен перекрывать совет сделать паузу). Рекорд — урон последнего боя строго больше всех
// предыдущих боёв сессии и в сессии уже было минимум 2 боя до него
// (иначе «рекорд» первого боя — пустой шум). Нет одиночного боя с
// известным результатом — события нет (агрегат k>1 совет не рождает).
function adviceEvent(input) {
  const o = input || {};
  const lb = o.lastBattle || null;
  if (lb?.battles !== 1 || typeof lb.win !== 'boolean') return null;
  const results = Array.isArray(o.results) ? o.results : [];
  const tilt = tiltState(results);
  const dmg = num(lb.damage);
  let sessionRecord = false;
  let prevRecord = null;
  if (dmg != null && results.length >= 3) {
    const prev = results
      .slice(0, -1)
      .map((r) => num(r.damage))
      .filter((d) => d != null);
    if (prev.length >= 2) {
      prevRecord = Math.max.apply(null, prev);
      sessionRecord = dmg > prevRecord;
    }
  }
  const kind = tilt.active ? 'tilt' : sessionRecord ? 'record' : 'battle';
  return { kind, tilt, sessionRecord, prevRecord, battleId: lb.id != null ? lb.id : null };
}

// Факты для совета: ТОЛЬКО реальные цифры, ничего лишнего (без ника,
// аккаунта, танка, карты, фрагов — их в совете быть не должно).
// targetDamage — цель «держать урон не ниже среднего карьеры»:
// производная цифра, честно названная целью, а не фактом.
function adviceFacts(input) {
  const o = input || {};
  const lb = o.lastBattle || {};
  const ses = o.session || {};
  const car = o.career || {};
  const ev = o.event || {};
  const facts = {
    event: ev.kind || 'battle',
    lastWin: lb.win === true,
    lastDamage: num(lb.damage),
    sessionBattles: num(ses.battles),
    sessionWins: num(ses.wins),
    sessionWinrate: num(ses.winrate),
    sessionAvgDamage: num(ses.avgDamage),
    careerWinrate: num(car.winrate),
    careerAvgDamage: num(car.avgDamage),
    lossStreak: ev.tilt ? ev.tilt.losses : 0,
    sessionRecordDamage: ev.sessionRecord ? num(lb.damage) : null,
    prevSessionRecordDamage: ev.sessionRecord ? num(ev.prevRecord) : null,
    targetDamage: num(car.avgDamage),
  };
  return facts;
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

// Локальный совет по правилам — fallback, когда шлюз недоступен,
// ИИ выключен главным переключателем или ответ шлюза не прошёл
// валидацию. Одна строка, только реальные цифры из facts.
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
    return (
      'Рекорд сессии: ' +
      fmtInt(f.sessionRecordDamage) +
      ' урона' +
      prev +
      '. Так держать — цель на бой не ниже ' +
      fmtInt(f.targetDamage) +
      '.'
    );
  }
  if (
    f.lastWin &&
    f.lastDamage != null &&
    f.careerAvgDamage != null &&
    f.lastDamage >= f.careerAvgDamage
  ) {
    return (
      'Победа, ' +
      fmtInt(f.lastDamage) +
      ' урона — выше среднего карьеры ' +
      fmtInt(f.careerAvgDamage) +
      '. Держи этот темп.'
    );
  }
  if (f.lastWin) {
    return (
      'Победа. Сессия: ' +
      fmtInt(f.sessionBattles) +
      ' ' +
      plural(f.sessionBattles || 0, 'бой', 'боя', 'боёв') +
      ', винрейт ' +
      fmtPct(f.sessionWinrate) +
      '.'
    );
  }
  if (f.lastDamage != null && f.careerAvgDamage != null && f.lastDamage < f.careerAvgDamage) {
    return (
      'Поражение, ' +
      fmtInt(f.lastDamage) +
      ' урона при среднем ' +
      fmtInt(f.careerAvgDamage) +
      '. Цель на следующий бой — не ниже ' +
      fmtInt(f.targetDamage) +
      '.'
    );
  }
  return (
    'Поражение. Сессия: винрейт ' +
    fmtPct(f.sessionWinrate) +
    ', ср. урон ' +
    fmtInt(f.sessionAvgDamage) +
    ' — следующий бой спокойнее.'
  );
}

// Промпт шлюзу: те же правила контента, что в задании пакета, плюс
// явный список разрешённых цифр. Ответ всё равно валидируется локально.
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
    'Сессия: боёв ' +
      fmtInt(f.sessionBattles) +
      ', побед ' +
      fmtInt(f.sessionWins) +
      ', винрейт ' +
      fmtPct(f.sessionWinrate) +
      ', средний урон ' +
      fmtInt(f.sessionAvgDamage),
    'Карьера: винрейт ' + fmtPct(f.careerWinrate) + ', средний урон ' + fmtInt(f.careerAvgDamage),
  ];
  if (f.lossStreak) lines.push('Поражений подряд: ' + f.lossStreak);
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
    lines.push('Цель по урону на бой (средний урон карьеры): ' + fmtInt(f.targetDamage));
  return [
    {
      role: 'system',
      content:
        'Ты — тренер по World of Tanks Blitz. Дай ОДИН короткий совет одной строкой ' +
        '(до 120 символов) по-русски, простым текстом без markdown и звёздочек. ' +
        'Используй только цифры из данных ниже, называй их точно как даны. ' +
        'Запрещено: выдумывать танки, карты, фраги и противников; общие фразы без цифр; ' +
        'фраза «выводов нет». Совет — конкретное действие на следующий бой или паузу при серии поражений.',
    },
    {
      role: 'user',
      content: 'Данные:\n' + lines.join('\n') + '\nОтветь только текстом совета, одной строкой.',
    },
  ];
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

// ---------- Авто-компакт при игре (пункт 8) ----------
// Чистая машина состояний. Размер пользователя в настройках НЕ трогаем:
// компакт — runtime-эффективный размер, пока игра запущена.
// Ручная смена размера во время игры (manualSize) ставит override до
// следующего запуска игры: авто-компакт больше не перебивает, а при
// выходе из игры размер не «восстанавливается» поверх ручного выбора.
function createAutoCompact() {
  return { gameRunning: false, active: false, override: false, prevSize: null };
}
function autoCompactOnLaunch(state, opts) {
  const o = opts || {};
  state.gameRunning = true;
  state.override = false;
  state.active = false;
  state.prevSize = null;
  if (o.enabled !== false && o.userSize && o.userSize !== 'compact') {
    state.active = true;
    state.prevSize = o.userSize;
  }
  return state;
}
function autoCompactOnExit(state) {
  state.gameRunning = false;
  state.active = false;
  state.override = false;
  state.prevSize = null;
  return state;
}
// Пользователь сам сменил размер. Во время игры при включённом
// авто-компакте — уважаем до следующего запуска игры.
function autoCompactManualSize(state, opts) {
  const o = opts || {};
  if (state.gameRunning && o.enabled !== false) {
    state.override = true;
    state.active = false;
  }
  return state;
}
// Переключатель авто-компакта: выключили во время игры — сразу вернуть
// обычный размер; включили во время игры — применить компакт сейчас
// (это явное действие пользователя, override снимается).
function autoCompactSetEnabled(state, enabled, userSize) {
  if (!enabled) {
    state.active = false;
    return state;
  }
  if (state.gameRunning && userSize && userSize !== 'compact') {
    state.override = false;
    state.active = true;
    state.prevSize = userSize;
  }
  return state;
}
function effectiveWidgetSize(state, userSize) {
  if (state?.active && !state.override) return 'compact';
  return userSize || 'medium';
}

module.exports = {
  TILT_THRESHOLD,
  ADVICE_TTL_MS,
  ADVICE_GATEWAY_COOLDOWN_MS,
  ADVICE_MAX_CHARS,
  sessionResults,
  currentStreak,
  tiltState,
  adviceEvent,
  adviceFacts,
  localAdvice,
  advicePrompt,
  allowedNumbers,
  extractNumbers,
  validateAdvice,
  createAutoCompact,
  autoCompactOnLaunch,
  autoCompactOnExit,
  autoCompactManualSize,
  autoCompactSetEnabled,
  effectiveWidgetSize,
};
