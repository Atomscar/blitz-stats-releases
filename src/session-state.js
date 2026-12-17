// Blitz Stats 2.3.0 (П10, п.176) — чистое ядро без Electron/IO:
// автомат состояний сессии с гистерезисом. Редакция скриншота
// (п.159) и политика ротации скриншотов (п.162) —
// session-state-screenshot.js (распил порция 9): общие строгие
// хелперы подключаются оттуда, публичный API скриншотов
// реэкспортируется ниже (===), API этого модуля прежний.
const Screenshot = require('./session-state-screenshot.js');
const { num, countOrZero, isObj, safeGet } = Screenshot;
// ---------- п.176: автомат состояний сессии ----------
// Состояния: hangar (ангар) / loading (загрузка) / countdown / battle
// (бой) / dead (смерть) / results (результаты) / unknown.
// Гистерезис: новое состояние подтверждается N подряд наблюдений
// (по умолчанию 2) либо одним наблюдением с уверенностью >= 0.9;
// слабый сигнал (< 0.5) и устаревшие наблюдения игнорируются — экран
// не дёргается от одного шумного кадра OCR.
const SESSION_STATES = Object.freeze([
  'hangar',
  'loading',
  'countdown',
  'battle',
  'dead',
  'results',
  'unknown',
]);
// Разрешённые переходы; из unknown — в любое. Неразрешённый прыжок
// (например hangar -> dead) не запрещён навсегда, но требует на 2
// подтверждения больше: реальный экран мог быть пропущен опросом.
const SESSION_EDGES = Object.freeze({
  hangar: Object.freeze(['loading', 'countdown', 'battle', 'results']), // ПJ-СЕС230: loading/countdown транзиентны, опрос мог их пропустить
  loading: Object.freeze(['countdown', 'battle', 'hangar']),
  countdown: Object.freeze(['battle', 'hangar']),
  battle: Object.freeze(['dead', 'results', 'hangar']),
  dead: Object.freeze(['results', 'hangar', 'battle']),
  results: Object.freeze([
    'hangar',
    'loading',
    'countdown',
    'battle',
  ]) /* П25CS-QH01: опрос мог пропустить ангар/загрузку между боями */,
  unknown: SESSION_STATES,
});
const SESSION_CONFIRMATIONS = 2;
const SESSION_INSTANT_CONFIDENCE = 0.9;
const SESSION_MIN_CONFIDENCE = 0.5;
const SESSION_UNKNOWN_CONFIRMATIONS = 3;
const SESSION_TRANSITIONS_CAP = 50;
// ПAZ230 (AZ03): наблюдение дальше +5 мин от настенных часов — битое
// (сбой часов/OCR): принятое, оно ставило lastAt в будущее и все
// реальные наблюдения дальше отбрасывались как stale навсегда.
const SESSION_FUTURE_WINDOW_MS = 5 * 60 * 1000;
// П25BZ-OD06: серия кандидата старше разрыва опроса не доказывает
// старт боя в прошлом: разрыв между наблюдениями больше порога
// сбрасывает время начала серии на свежее наблюдение.
const SESSION_CANDIDATE_GAP_MS = 2 * 60 * 1000;
function createSessionState(nowMs) {
  // DQ-F14-230: since в том же sane-диапазоне, что stepSession:
  // -1e12/1e20 — не время состояния.
  const t = num(nowMs);
  return {
    state: 'unknown',
    since: t != null && t >= 0 && t <= Date.now() + SESSION_FUTURE_WINDOW_MS ? t + 0 : null, // GG05 -0->+0
    candidate: null,
    candidateCount: 0,
    candidateSince: null, // П24BK-NF08 первое наблюдение кандидата
    unknownCount: 0,
    lastAt: null,
    battleStartedAt: null,
    battleEndedAt: null,
    lastBattleDurationMs: null,
    transitions: [],
  };
}
function requiredConfirmations(from, to, confidence) {
  const edges = SESSION_EDGES[from] || [];
  // ПСЕС230: нелегальный прыжок сначала платит +2 подтверждения —
  // высокая уверенность первого кадра его не обходит.
  if (!edges.includes(to)) return SESSION_CONFIRMATIONS + 2;
  if (confidence >= SESSION_INSTANT_CONFIDENCE) return 1;
  return SESSION_CONFIRMATIONS;
}
// observation: { screen, confidence, at } — screen из SESSION_STATES
// (кроме unknown: нераспознанный кадр — screen null/'unknown').
// Возвращает НОВОЕ состояние; вход не мутируется.
function stepSession(prev, observation) {
  const prevState = isObj(prev) ? safeGet(prev, 'state') : undefined;
  const s =
    isObj(prev) && SESSION_STATES.includes(prevState)
      ? {
          state: prevState,
          since: safeGet(prev, 'since'),
          candidate: safeGet(prev, 'candidate'),
          candidateCount: safeGet(prev, 'candidateCount'),
          candidateSince: safeGet(prev, 'candidateSince'),
          unknownCount: safeGet(prev, 'unknownCount'),
          lastAt: safeGet(prev, 'lastAt'),
          battleStartedAt: safeGet(prev, 'battleStartedAt'),
          battleEndedAt: safeGet(prev, 'battleEndedAt'),
          lastBattleDurationMs: safeGet(prev, 'lastBattleDurationMs'),
          transitions: safeGet(prev, 'transitions'),
        }
      : createSessionState();
  const o = isObj(observation)
    ? {
        screen: safeGet(observation, 'screen'),
        confidence: safeGet(observation, 'confidence'),
        at: safeGet(observation, 'at'),
      }
    : {};
  const atRaw = num(o.at);
  const at = atRaw == null ? null : atRaw + 0; // JT-230: -0 -> +0
  const futureLimit = Date.now() + SESSION_FUTURE_WINDOW_MS;
  // Время из далёкого будущего в prev (отравленный store) — не факт:
  // иначе автомат навсегда в stale. Честный null, не выдуманное время.
  const saneTime = (v) => {
    const n = num(v);
    // CW-D26: отрицательное/до-эпохальное время — не факт: battleStartedAt
    // -1e12 давал длительность боя в триллион мс.
    return n != null && n >= 0 && n <= futureLimit ? n + 0 : null;
  };
  // ПAZ230 (AZ05): base — белый список полей автомата, а не spread
  // prev: произвольные поля битого/старого store (в т.ч. секреты) не
  // протекают в новое состояние, которое wiring персистит.
  // DQ-F15-230: battleEndedAt раньше старта боя — противоречие:
  // ended/duration прошлого боя не висят на текущем.
  const startedSane = saneTime(s.battleStartedAt);
  const endedSane = saneTime(s.battleEndedAt);
  // KJ-230 (KJ07): идущий бой (battle/dead) конца/длительности прошлого
  // боя не несёт — они появятся только на переходе из боя.
  const battleOngoingPrev = s.state === 'battle' || s.state === 'dead';
  const endedCoherent =
    !battleOngoingPrev && endedSane != null && (startedSane == null || endedSane >= startedSane)
      ? endedSane
      : null;
  const [sn, la, c0] = [saneTime(s.since), saneTime(s.lastAt), s.candidate];
  const sc = sn != null && la != null && sn > la ? null : sn; // GG03 since>lastAt — null
  const cand = SESSION_STATES.includes(c0) && c0 !== s.state && c0 !== 'unknown' ? c0 : null;
  // GG01/GG02: счётчик когерентен только при кадре после since (lastAt>since);
  // отравленный count=3/2 при since==lastAt — коррупция в 0, легитимная серия кредит хранит.
  // KJ-230 (KJ05): since=null вне unknown — серия не доказана, кредит 0:
  // отравленный candidateCount не обходит +2 нелегального прыжка.
  const cc = la != null && (sn != null ? la > sn : s.state === 'unknown');
  const base = {
    state: s.state,
    since: sc,
    candidate: cand,
    // Битый store не воскрешает счётчики строкой/NaN.
    candidateCount:
      cand != null && cc ? countOrZero(s.candidateCount, SESSION_CONFIRMATIONS + 1) : 0,
    candidateSince:
      cand != null &&
      cc &&
      saneTime(s.candidateSince) != null &&
      (la == null || saneTime(s.candidateSince) <= la)
        ? saneTime(s.candidateSince)
        : null,
    unknownCount: cc ? countOrZero(s.unknownCount, SESSION_UNKNOWN_CONFIRMATIONS - 1) : 0,
    lastAt: la,
    // JT-230: вне battle/dead старт боя — stale, не висит в hangar;
    // длительность при известных старте/конце пересчитывается из них,
    // а не верит противоречивому сохранённому значению.
    battleStartedAt: s.state === 'battle' || s.state === 'dead' ? startedSane : null,
    battleEndedAt: endedCoherent,
    lastBattleDurationMs: battleOngoingPrev
      ? null
      : startedSane != null && endedCoherent != null
        ? endedCoherent - startedSane <= 86400000
          ? endedCoherent - startedSane + 0
          : null
        : endedCoherent != null || startedSane == null
          ? num(s.lastBattleDurationMs) != null &&
            s.lastBattleDurationMs >= 0 &&
            s.lastBattleDurationMs <= 86400000
            ? s.lastBattleDurationMs + 0 // ID13-230: -0 -> +0
            : null
          : null,
    transitions: (() => {
      // ПJK-230 (JK19): cap применяется ДО обработки — скан с конца
      // до SESSION_TRANSITIONS_CAP валидных записей, каждое поле
      // читается один раз. Раньше map по всем 200 записям (getter
      // 'from' — 400 вызовов) и только потом slice(-50).
      const out = [];
      const raw = s.transitions;
      if (Array.isArray(raw)) {
        // KJ-230 (KJ08): скан капится 1000 записями с конца — все
        // невалидные не читаются целиком; бросающий length — пусто.
        let rawLen = 0;
        try {
          rawLen = raw.length;
        } catch {
          rawLen = 0;
        }
        const floor = Math.max(0, rawLen - 1000);
        for (let i = rawLen - 1; i >= floor && out.length < SESSION_TRANSITIONS_CAP; i--) {
          const t = safeGet(raw, i);
          if (!isObj(t)) continue;
          const fromRaw = safeGet(t, 'from');
          const toRaw = safeGet(t, 'to');
          const reasonRaw = safeGet(t, 'reason');
          const rec = {
            from: SESSION_STATES.includes(fromRaw) ? fromRaw : 'unknown',
            to: SESSION_STATES.includes(toRaw) ? toRaw : 'unknown',
            at: saneTime(safeGet(t, 'at')),
            // CW-D25: reason — только известные значения автомата;
            // произвольная строка из store (в т.ч. секрет) в
            // персистентное состояние не едет.
            reason: ['confirmed', 'screen-lost'].includes(reasonRaw) ? reasonRaw : 'unknown',
          };
          if (rec.from !== rec.to) out.push(rec); // GG04 self-transition — отравленная запись
        }
        out.reverse();
      }
      return out;
    })(),
  };
  // ПAZ230 (AZ04): без конечного at наблюдение не засчитывается:
  // дубль одного кадра (повтор IPC/ретрай) иначе давал 2 подтверждения
  // гистерезиса и переход с since:null.
  if (at == null) {
    return Object.assign(base, { ignored: 'no-timestamp' });
  }
  // ПAZ230 (AZ03): будущее наблюдение игнорируем целиком, lastAt не
  // отравляем.
  if (at > futureLimit) {
    return Object.assign(base, { ignored: 'future-observation' });
  }
  // FC12: отрицательное at — не время боя (нижняя граница saneTime).
  if (at < 0) {
    return Object.assign(base, { ignored: 'past-observation' });
  }
  if (base.lastAt != null && at <= base.lastAt) {
    return Object.assign(base, { ignored: 'stale-observation' });
  }
  const prevLastAt = base.lastAt; // П25BZ-OD06
  // DH0206D17-ZLX01: since=null (ядовитый store/страж срезал время) не
  // зависает навсегда: отравленный кредит выше уже сброшен (KJ05), а
  // принятое наблюдение якорит since на предыдущее известное время —
  // серия, начатая этим автоматом, дальше кредитуется как обычная.
  if (base.since == null && prevLastAt != null && prevLastAt < at) base.since = prevLastAt;
  base.lastAt = at;
  // KJ-230 (KJ06): since позже наблюдения (lastAt на входе null) —
  // противоречие, честный null, не since>lastAt в результате.
  if (base.since != null && base.since > at) base.since = null;
  const screen = SESSION_STATES.includes(o.screen) ? o.screen : 'unknown';
  const confRawTB = num(o.confidence);
  const confidence =
    confRawTB == null || confRawTB < 0
      ? 0
      : confRawTB <= 1
        ? confRawTB
        : confRawTB <= 100
          ? confRawTB / 100
          : 0; // ПDH0126D16-TB03 вне шкал 0..1/0..100 — слабое наблюдение, не кламп в мгновенное
  if (screen === 'unknown' || confidence < SESSION_MIN_CONFIDENCE) {
    // ПJ-СЕС230: явный unknown с высокой уверенностью (выход из игры —
    // main шлёт одно событие 0.95) переводит автомат сразу; слабые
    // кадры по-прежнему требуют SESSION_UNKNOWN_CONFIRMATIONS подряд.
    // JT-230: instant screen-lost — только явный 'unknown'; мусорный
    // screen ('Battle') с высокой уверенностью бой не закрывает.
    if (
      o.screen === 'unknown' &&
      confidence >= SESSION_INSTANT_CONFIDENCE &&
      s.state !== 'unknown'
    ) {
      return commitTransition(base, 'unknown', at, 'screen-lost');
    }
    base.unknownCount =
      prevLastAt != null && at - prevLastAt > SESSION_CANDIDATE_GAP_MS ? 1 : base.unknownCount + 1; // П28OS28-OS01 разрыв сбрасывает серию целиком
    base.candidate = null;
    base.candidateCount = 0;
    base.candidateSince = null;
    if (base.unknownCount >= SESSION_UNKNOWN_CONFIRMATIONS && s.state !== 'unknown') {
      return commitTransition(base, 'unknown', at, 'screen-lost');
    }
    return Object.assign(base, { ignored: 'weak-observation' });
  }
  base.unknownCount = 0;
  if (screen === s.state) {
    base.candidate = null;
    base.candidateCount = 0;
    base.candidateSince = null;
    return base;
  }
  const count =
    base.candidate === screen &&
    base.candidateSince != null &&
    !(prevLastAt != null && at - prevLastAt > SESSION_CANDIDATE_GAP_MS)
      ? base.candidateCount + 1
      : 1; // П28OS28-OS01
  base.candidate = screen;
  base.candidateCount = count;
  // П24BK-NF08: кандидат несёт время первого наблюдения серии.
  if (
    count === 1 ||
    base.candidateSince == null ||
    base.candidateSince > at ||
    (prevLastAt != null && at - prevLastAt > SESSION_CANDIDATE_GAP_MS)
  )
    base.candidateSince = at;
  if (count >= requiredConfirmations(s.state, screen, confidence)) {
    return commitTransition(base, screen, at, 'confirmed');
  }
  return base;
}
function commitTransition(base, to, at, reason) {
  const from = base.state;
  const firstAt =
    base.candidateSince != null &&
    base.candidateSince <= at &&
    at - base.candidateSince <= SESSION_CANDIDATE_GAP_MS
      ? base.candidateSince
      : at; // П25BZ-OD06
  base.state = to;
  base.since = at;
  base.candidate = null;
  base.candidateCount = 0;
  base.candidateSince = null;
  base.unknownCount = 0;
  // ПET5-230 (ET12): dead->battle без старта — старт сейчас, не null весь бой.
  if (
    (to === 'battle' || to === 'dead') &&
    (from !== 'dead' || base.battleStartedAt == null) &&
    base.battleStartedAt == null
  )
    base.battleStartedAt = firstAt; // П24BK-NF08 старт по первому наблюдению
  // П23CG-HD03: вход в бой/смерть — конец и длительность прошлого боя не висят на идущем бое.
  if (to === 'battle' || to === 'dead') {
    base.battleEndedAt = null;
    base.lastBattleDurationMs = null;
  }
  // ПAZ230 (AZ07): на results бой окончен — старт прошлого боя не
  // висит «растущей длительностью» на экране результатов; длительность
  // сохраняется отдельным полем. На dead старт сохраняем: бой ещё идёт
  // (режим с возрождением вернётся в battle тем же боем), на countdown
  // прошлый бой точно окончен, новый поставит свой старт.
  // ID12-230: бой закрывается (ended/duration) только если он шёл
  // (from battle/dead); устаревший battleStartedAt в hangar при переходе
  // в loading не изобретает длительность несуществующего боя — просто
  // сбрасывается как stale.
  const battleOngoing = from === 'battle' || from === 'dead';
  if (
    to === 'results' ||
    to === 'countdown' ||
    to === 'hangar' ||
    to === 'loading' ||
    to === 'unknown'
  ) {
    if (battleOngoing && base.battleStartedAt != null && at != null && at >= base.battleStartedAt) {
      const dur = at - base.battleStartedAt;
      base.lastBattleDurationMs = dur <= 86400000 ? dur + 0 : null;
      base.battleEndedAt = at;
    } else if (battleOngoing && base.battleStartedAt != null) {
      base.battleEndedAt = null;
      base.lastBattleDurationMs = null;
    }
    base.battleStartedAt = null;
  }
  base.transitions = base.transitions
    .concat([{ from: from, to: to, at: at, reason: reason }])
    .slice(-SESSION_TRANSITIONS_CAP);
  delete base.ignored;
  return base;
}

module.exports = {
  SESSION_STATES: SESSION_STATES,
  SESSION_EDGES: SESSION_EDGES,
  SESSION_CONFIRMATIONS: SESSION_CONFIRMATIONS,
  SESSION_INSTANT_CONFIDENCE: SESSION_INSTANT_CONFIDENCE,
  SESSION_MIN_CONFIDENCE: SESSION_MIN_CONFIDENCE,
  createSessionState: createSessionState,
  stepSession: stepSession,
  REDACTION_FILL: Screenshot.REDACTION_FILL,
  normalizeRedactionRect: Screenshot.normalizeRedactionRect,
  redactionPlan: Screenshot.redactionPlan,
  applyBlackRectsToRgba: Screenshot.applyBlackRectsToRgba,
  SCREENSHOT_RETENTION_DAYS: Screenshot.SCREENSHOT_RETENTION_DAYS,
  SCREENSHOT_MAX_COUNT: Screenshot.SCREENSHOT_MAX_COUNT,
  SCREENSHOT_MAX_BYTES: Screenshot.SCREENSHOT_MAX_BYTES,
  screenshotRotationPlan: Screenshot.screenshotRotationPlan,
  screenshotDeleteAllPlan: Screenshot.screenshotDeleteAllPlan,
};
