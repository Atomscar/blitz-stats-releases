// widget-advice.js — пакет 3 топ-виджета 2.2.7 (пункты 6–8):
// ИИ-совет одной строкой, предупреждение о тильте, авто-компакт при игре.
// Чистый модуль без Electron и сети: события и машина состояний
// авто-компакта; факты/цель/промпт/валидация — advice-quality.js.
// Сетевой вызов шлюза живёт только в main.js (тот же путь, что
// «Объясни диагноз»: AI_GATEWAY_URL + postJson, ключ только на Worker).

// Порог тильта: 3 поражения подряд. Обоснование: 1–2 поражения — обычная
// дисперсия (при винрейте ~60% серия из двух случается в ~16% пар боёв,
// предупреждать о ней — спам); серия из трёх при том же винрейте — уже
// ~6% и именно с неё игроки обычно начинают «отыгрываться» на эмоциях.
// Порог совпадает с вехой серии побед (3/5/10) в celebrate.js.
const Quality = require('./advice-quality.js');
const TILT_THRESHOLD = Quality.TILT_THRESHOLD;
const ADVICE_MAX_CHARS = Quality.ADVICE_MAX_CHARS;
const num = Quality.num;
const currentStreak = Quality.currentStreak;
const ADVICE_TTL_MS = 90 * 1000;
const ADVICE_GATEWAY_COOLDOWN_MS = 3 * 60 * 1000;
const WIDGET_SIZES = ['compact', 'medium', 'wide']; // как widget-layout SIZE_FACTOR
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
function sortByAt(list) {
  // Chronological order is the streak order; array order from storage
  // is not trusted. Entries without a parseable time keep the previous
  // entry's key (stable), leading ones take the first known time.
  const keyed = list.map((e, i) => {
    const t = e && e.at ? Date.parse(e.at) : NaN;
    return { e, i, t: Number.isFinite(t) ? t : null };
  });
  let carry = null;
  for (const k of keyed) {
    if (k.t != null) carry = k.t;
    else k.t = carry;
  }
  const first = keyed.find((k) => k.t != null);
  for (const k of keyed) if (k.t == null) k.t = first ? first.t : 0;
  return keyed.sort((a, b) => a.t - b.t || a.i - b.i).map((k) => k.e);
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
    // ПГ-СОВ230: без валидной метки времени бой не считаем текущим.
    return t != null && Number.isFinite(t) && t >= startMs - 1000;
  };
  // ПВИД229: исход известен только явно — wins 1/0 или win boolean.
  // Бой без результата (ничья/неизвестно) и wins=2 при battles=1 не
  // становятся поражением: тильт по выдуманным поражениям запрещён.
  // Урон отрицательный — битые данные, null, не цифра рекорда.
  const dmgOrNull = (v) => {
    const d = num(v);
    return d != null && d >= 0 ? d : null;
  };
  const hist = (Array.isArray(battleHistory) ? battleHistory : [])
    .filter(
      (e) =>
        e && typeof e === 'object' && safeGet(e, 'battles') === 1 && inSession(safeGet(e, 'at')),
    )
    .map((e) => {
      const wins = safeGet(e, 'wins');
      const winRaw = safeGet(e, 'win');
      const win =
        wins === 1 ? true : wins === 0 ? false : typeof winRaw === 'boolean' ? winRaw : null;
      // Неизвестный/ничейный результат остаётся маркером win:null —
      // он рвёт серию, а не выбрасывается (иначе L,draw,L,L = тильт).
      const id = safeGet(e, 'id');
      return {
        win: win,
        damage: dmgOrNull(safeGet(e, 'damage')),
        at: safeGet(e, 'at') || null,
        id: id != null ? id : null,
      };
    });
  if (hist.length) return sortByAt(hist);
  return sortByAt(
    (Array.isArray(sessionBattles) ? sessionBattles : [])
      .filter((e) => e && typeof e === 'object' && inSession(safeGet(e, 'at')))
      .map((e) => {
        const winRaw = safeGet(e, 'win');
        const id = safeGet(e, 'id');
        return {
          win: typeof winRaw === 'boolean' ? winRaw : null,
          damage: dmgOrNull(safeGet(e, 'damage')),
          at: safeGet(e, 'at') || null,
          id: id != null ? id : null,
        };
      }),
  );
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
  const lbRaw = safeGet(input, 'lastBattle');
  if (!lbRaw || typeof lbRaw !== 'object') return null;
  const lb = {
    battles: safeGet(lbRaw, 'battles'),
    win: safeGet(lbRaw, 'win'),
    damage: safeGet(lbRaw, 'damage'),
    id: safeGet(lbRaw, 'id'),
  };
  if (lb.battles !== 1 || typeof lb.win !== 'boolean') return null;
  const resultsRaw = safeGet(input, 'results');
  const results = Array.isArray(resultsRaw) ? resultsRaw : [];
  const tilt = tiltState(results);
  const dmgRaw = num(lb.damage);
  const dmg = dmgRaw != null && dmgRaw >= 0 ? dmgRaw : null; // ПВИД229: рекорд не на отрицательном уроне
  let sessionRecord = false;
  let prevRecord = null;
  const last = results.length ? results[results.length - 1] : null;
  const lastWin = last && typeof last === 'object' ? safeGet(last, 'win') : undefined;
  const lastId = last && typeof last === 'object' ? safeGet(last, 'id') : undefined;
  const lastDmg = last && typeof last === 'object' ? safeGet(last, 'damage') : undefined;
  // Both ids present and different: a different battle, however equal
  // win/damage look. Damage-only matching is only for id-less results.
  const member =
    !!last &&
    typeof last === 'object' &&
    lastWin === lb.win &&
    (lb.id != null && lastId != null
      ? String(lastId) === String(lb.id)
      : dmg != null && num(lastDmg) === dmg);
  if (member && dmg != null && results.length >= 3) {
    const prev = results
      .slice(0, -1)
      .map((r) => num(r && typeof r === 'object' ? safeGet(r, 'damage') : null))
      .filter((d) => d != null && d >= 0);
    if (prev.length >= 2) {
      prevRecord = Math.max.apply(null, prev);
      sessionRecord = dmg > prevRecord;
    }
  }
  const kind = tilt.active ? 'tilt' : sessionRecord ? 'record' : 'battle';
  return { kind, tilt, sessionRecord, prevRecord, battleId: lb.id != null ? lb.id : null };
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
  if (o.enabled !== false && WIDGET_SIZES.includes(o.userSize) && o.userSize !== 'compact') {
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
  if (state.gameRunning && WIDGET_SIZES.includes(userSize) && userSize !== 'compact') {
    state.override = false;
    state.active = true;
    state.prevSize = userSize;
  }
  return state;
}
function effectiveWidgetSize(state, userSize) {
  if (state?.active && !state.override) return 'compact';
  // ПВИД229: мусорный размер не проходит насквозь в раскладку окна.
  return WIDGET_SIZES.includes(userSize) ? userSize : 'medium';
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
  cleanTankName: Quality.cleanTankName,
  adviceFacts: Quality.adviceFacts,
  localAdvice: Quality.localAdvice,
  advicePrompt: Quality.advicePrompt,
  advicePromptText: Quality.advicePromptText,
  adviceRuleText: Quality.adviceRuleText,
  resolveTankContext: Quality.resolveTankContext,
  targetFor: Quality.targetFor,
  allowedNumbers: Quality.allowedNumbers,
  extractNumbers: Quality.extractNumbers,
  validateAdvice: Quality.validateAdvice,
  createAutoCompact,
  autoCompactOnLaunch,
  autoCompactOnExit,
  autoCompactManualSize,
  autoCompactSetEnabled,
  effectiveWidgetSize,
};
