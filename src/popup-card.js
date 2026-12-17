// popup-card.js — 2.2.7 пакет 4 (п.9–10): шаблоны попапа после боя и карточка сессии PNG. Чистая логика без Electron: main.js только wiring (окно тоста, буфер обмена, диалог
// сохранения).  Честные определения (API Wargaming не отдаёт ни рекорды за бой, ни танк одного боя): - «рекорд» = урон одиночного боя выше максимума, который приложение само наблюдало
// (maxBattleDamage / журнал боёв), ЛИБО выше всех предыдущих одиночных боёв текущей сессии по журналу. Подпись в попапе называет, какой именно рекорд побит; «рекорд карьеры» не обещаем
// — настоящий карьерный максимум API не публикует. - «серия ≥3» = текущая серия побед по журналу (Celebrate.currentWinStreak: агрегат из одних побед серию не рвёт, смешанный рвёт (П28NH28DH NH06)). - лучший танк сессии = по среднему урону среди танков сессии (tracking-строки API; если их нет — ручные записи с названием танка). Нет данных — null, карточка
// честно пишет, что танк не определён, а не выдумывает. GL-230: общие хелперы карточек и пилюли/цель — obs-card.js (ratchet).
const {
  strictNumLoose: strictNum,
  countInt,
  safeGet,
  parseWinBool,
  dailyGoalProgress,
  vsAveragePills,
} = require('./obs-card.js');
const { embeddedIpv4s, specialIpv6 } = require('./embedded-ipv4-230.js'); // П28MH28 (MH09)
const POPUP_TEMPLATES = Object.freeze(['always', 'win', 'record', 'streak', 'off']); // GL17-230
const POPUP_POSITIONS = Object.freeze([
  'bottom-right',
  'bottom-left',
  'top-right',
  'top-left',
  'widget-display',
]);
const POPUP_DURATION_MIN = 3;
const POPUP_DURATION_MAX = 15;
const POPUP_DURATION_DEFAULT = 6;
// 2.2.8: 0 = «не закрывать сам» (заказ пользователя 12.12.2026). Варианты в UI: 3/5/8/12 с и «не закрывать сам»; старые значения 4/6/10/15 из store сохраняются как есть
// (кламп 3–15), дефолт 6.
const POPUP_DURATION_NEVER = 0;
const POPUP_DURATION_CHOICES = Object.freeze([3, 5, 8, 12, 0]);
// Распил порция 20: карточка сессии (данные/SVG/форматтеры) — popup-card-core.js, реэкспорт ниже прежний (===).
const {
  canonicalBattleId, // DH1126-FM06
  CARD_W,
  CARD_H,
  cleanName,
  bestSessionTank,
  sessionCardData,
  renderSessionCardSvg,
} = require('./popup-card-core.js');
// Нормализация настроек попапа. Старый store без новых полей: шаблон выводится из battlePopups (выкл → 'off', иначе 'always') — поведение существующих пользователей не
// меняется, настройки не сбрасываются.
function normalizePopupSettings(settings) {
  const src = settings && typeof settings === 'object' ? settings : {};
  // IJ04c/IJ13c-230: снимок полей один раз через safeGet.
  const s = {
    popupTemplate: safeGet(src, 'popupTemplate'),
    battlePopups: safeGet(src, 'battlePopups'),
    popupPosition: safeGet(src, 'popupPosition'),
    popupDurationSec: safeGet(src, 'popupDurationSec'),
    popupModel: safeGet(src, 'popupModel'),
    popupAdvice: safeGet(src, 'popupAdvice'),
  };
  // FB11: fail-closed — включено только явное true/1/'true'/'yes'/'on'/ 'enabled' и отсутствующее поле (дефолт старого store); 'disabled' и мусор ([]/{}/строка) не
  // включают попап/модель/совет.
  const boolSetting = (v) => {
    // DH1126-FM04: null = отсутствие значения (дефолт включён, как JQ02 в видах), 1n = включено (как KS07), не тихое выключение.
    if (v === undefined || v === null) return true;
    if (v === true || v === 1 || v === 1n) return true;
    if (typeof v === 'string')
      // IJ14-230: русские string-bool из синка, как в celebrate.
      return ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        v.trim().toLowerCase(),
      );
    return false;
  };
  // EF29-230: шаблон из синка регистронезависим — 'WIN' не fail-open в 'always'.
  const templateNorm =
    typeof s.popupTemplate === 'string' ? s.popupTemplate.trim().toLowerCase() : null;
  let template = POPUP_TEMPLATES.includes(templateNorm) ? templateNorm : null;
  // DG30-230: battlePopups:'false'/0/'off' из синка выключает попапы.
  if (s.battlePopups !== undefined && s.battlePopups !== null && !boolSetting(s.battlePopups))
    template = 'off'; // DH1126-FM04: null не выключает
  if (!template) template = 'always';
  // GI15: позиция регистронезависима (EF29).
  const positionNorm =
    typeof s.popupPosition === 'string' ? s.popupPosition.trim().toLowerCase() : null;
  const position = POPUP_POSITIONS.includes(positionNorm) ? positionNorm : 'bottom-right';
  // «Не закрывать сам» — только настоящий числовой 0 из UI. null/''/ false/'0'/[] — битый store: дефолт 6, а не вечный попап.
  const rawDur = s.popupDurationSec;
  let durationSec;
  if (rawDur === POPUP_DURATION_NEVER || rawDur === 0n) {
    // DH1126-FM04: 0n = «не закрывать сам», как 0
    durationSec = POPUP_DURATION_NEVER;
  } else {
    const n = strictNum(rawDur);
    durationSec =
      n != null && n > 0
        ? Math.min(POPUP_DURATION_MAX, Math.max(POPUP_DURATION_MIN, Math.round(n)))
        : POPUP_DURATION_DEFAULT;
  }
  // 2.2.8: моделька танка и совет в попапе — отдельные выключатели, по умолчанию включены; старый store без полей = включено. (boolSetting определён выше: 'FALSE'/'
  // false ' из синка — выключено)
  const modelZIP = boolSetting(s.popupModel); /* DH2106D16-ZIP06 */
  const adviceZIP = boolSetting(s.popupAdvice); /* DH2106D16-ZIP06 */
  return {
    template,
    position,
    durationSec,
    model: modelZIP,
    advice: adviceZIP,
    popupModel: modelZIP /* DH2106D16-ZIP06 имя поля настроек рядом с коротким */,
    popupAdvice: adviceZIP /* DH2106D16-ZIP06 */,
  };
}
// Показывать ли попап для этого боя по шаблону. battle: {win: true|false|null, record, sessionRecord, winStreak, test}. Тестовый показ (кнопка «Проверить») — всегда:
// пользователь явно нажал проверку, даже если шаблон «выключено». Настоящий бой при шаблоне 'off' не показывается никогда.
function shouldShowPopup(settings, battle) {
  // JP22-230: снимок через safeGet — бросающий getter не propaguje.
  const src = battle && typeof battle === 'object' ? battle : {};
  const b = {
    test: safeGet(src, 'test'),
    win: safeGet(src, 'win'),
    record: safeGet(src, 'record'),
    sessionRecord: safeGet(src, 'sessionRecord'),
    winStreak: safeGet(src, 'winStreak'),
  };
  // DH1126-FM05: формы исхода из журнала/синка ('true'/1/1n) — тот же bool-контракт, что серия (parseWinBool); 1n parseWinBool не знает.
  const flag = (v) => v === 1n || parseWinBool(v) === true;
  if (flag(b.test)) return true;
  const { template } = normalizePopupSettings(settings);
  if (template === 'off') return false;
  if (template === 'always') return true;
  if (template === 'win') return flag(b.win); // DH1126-FM05
  if (template === 'record') return flag(b.record) || flag(b.sessionRecord); // DH1126-FM05
  if (template === 'streak') {
    // Серия побед — только на победе и только конечная целая: устаревший winStreak на поражении и Infinity не показываем.
    const n = strictNum(b.winStreak);
    return flag(b.win) && n != null && Number.isInteger(n) && n >= 3; // DH1126-FM05
  }
  return true;
}
// Позиция окна попапа в workArea дисплея. 'widget-display' здесь — тот же правый нижний угол: выбор дисплея делает main (дисплей виджета, если виджет виден, иначе
// основной) — честно, монитор игры по списку процессов определить нельзя.
function popupPosition(position, workArea, width, height, margin) {
  const src = workArea && typeof workArea === 'object' ? workArea : {};
  // EF25-230: абсурдная геометрия (1e308) переполняла координаты в Infinity/null — дисплей физически ограничен, капим все размеры.
  const capCoord = (v) => {
    const n = strictNum(v);
    return n == null ? 0 : Math.min(200000, Math.max(-200000, n)); /* DH2026D16-ZII02 */
  };
  const capSize = (v, fallback) => {
    const n = strictNum(v);
    return n != null && n > 0 ? Math.min(200000, n) : fallback; /* DH2026D16-ZII02 */
  };
  const waWidthRaw = strictNum(safeGet(src, 'width'));
  const waHeightRaw = strictNum(safeGet(src, 'height'));
  const wa = {
    x: capCoord(safeGet(src, 'x')),
    y: capCoord(safeGet(src, 'y')),
    width: waWidthRaw != null && waWidthRaw <= 0 ? 0 : capSize(safeGet(src, 'width'), 1280), // явный ноль workArea — не фантомные 1280
    height: waHeightRaw != null && waHeightRaw <= 0 ? 0 : capSize(safeGet(src, 'height'), 800),
  };
  // NaN/мусор в размере окна не даёт NaN-координат setPosition: фолбэк — реальный размер тоста из main (452×292); явный 0 — честный 0.
  const w = strictNum(width) === 0 ? 0 : capSize(width, 452);
  const h = strictNum(height) === 0 ? 0 : capSize(height, 292);
  const mRaw = strictNum(margin);
  const m = mRaw != null && mRaw >= 0 ? Math.min(200000, mRaw) : 16; /* DH2026D16-ZII02 */
  const left = wa.x + m;
  const right = wa.x + wa.width - w - m;
  const top = wa.y + m;
  const bottom = wa.y + wa.height - h - m;
  const pos = typeof position === 'string' ? position.trim().toLowerCase() : position; // П28JY-KJ05: позиция по значению
  let out;
  if (pos === 'bottom-left') out = { x: left, y: bottom };
  else if (pos === 'top-right') out = { x: right, y: top };
  else if (pos === 'top-left') out = { x: left, y: top };
  else out = { x: right, y: bottom }; // bottom-right и widget-display
  // ПН-4: попап не уезжает за экран даже на маленьком workArea.
  out.x = Math.min(Math.max(out.x, wa.x), Math.max(wa.x, wa.x + wa.width - w));
  out.y = Math.min(Math.max(out.y, wa.y), Math.max(wa.y, wa.y + wa.height - h));
  // setPosition ждёт целые координаты.
  out.x = Math.round(out.x);
  out.y = Math.round(out.y);
  return out;
}
// П23S-BC08: размер тоста под маленькую workArea (1024 при масштабе 250%, 800x600 при 200%): фиксированные 452x292 с minWidth/minHeight в тот же размер уводили правый край и кнопку
// закрытия за экран — popupPosition клампил только позицию. Размер ужимается до workArea с запасом margin с обеих сторон; обычная workArea — прежние 452x292.
function popupSize(workArea, width, height, margin) {
  const src = workArea && typeof workArea === 'object' ? workArea : {};
  const cap = (v, fallback) => {
    const n = strictNum(v);
    return n != null && n > 0 ? Math.min(200000, n) : fallback; /* DH2026D16-ZII02 */
  };
  const waWRaw = strictNum(safeGet(src, 'width'));
  const waHRaw = strictNum(safeGet(src, 'height'));
  if ((waWRaw != null && waWRaw <= 0) || (waHRaw != null && waHRaw <= 0))
    return { width: 0, height: 0 }; // нулевая workArea — попап не открывается за экраном
  const waW = cap(safeGet(src, 'width'), 1280);
  const waH = cap(safeGet(src, 'height'), 800);
  const mRaw = strictNum(margin);
  const m = mRaw != null && mRaw >= 0 ? Math.min(200000, mRaw) : 16; /* DH2026D16-ZII02 */
  // П28JY-KJ05: размер окну целый, как координаты (floor не выходит за workArea).
  const dimZIP = (want, wa) => {
    const v = Math.min(want, wa, Math.max(Math.min(60, wa), wa - m * 2));
    return v >= 1 ? Math.floor(v) : v;
  }; /* DH2106D16-ZIP15 дробная workArea меньше 1px не округляется вверх за её пределы */
  return {
    width: dimZIP(cap(width, 452), waW),
    height: dimZIP(cap(height, 292), waH),
  }; /* DH2106D16-ZIP15 */
}
// Рекорд сессии: урон боя выше всех предыдущих одиночных боёв сессии (prevDamages — только известные уроны одиночных боёв). Первый бой сессии рекордом не считается:
// сравнивать не с чем.
function isSessionRecord(prevDamages, damage) {
  if (!Array.isArray(prevDamages) || !prevDamages.length) return false;
  const d = strictNum(damage);
  // CT17-230: рекорд — целый урон в физических границах.
  if (d == null || d <= 0 || !Number.isInteger(d) || d > 50000) return false; // JP23-230
  let max = null;
  for (const v of prevDamages) {
    const n = strictNum(v); // null/''/false цифрой не являются
    // Отрицательный/бесконечный «предыдущий урон» — битая база: игнорируем, рекорд по ней не утверждаем.
    if (n != null && n >= 0 && Number.isInteger(n) && n <= 50000 && (max == null || n > max))
      max = n;
  }
  return max != null && d > max;
}
// 2.2.8: какой танк сыграл бой — по диффу tanks/stats против прошлого снимка. Честно только при ровно одном кандидате с приростом ровно в 1 бой: агрегат, несколько
// кандидатов или нет снимка — null (танк и знак не выдумываем). Знак: before из прошлого снимка, after из текущего; gained — знак вырос именно за этот бой. API отдал 0 —
// знака нет, даже если в игре он есть.
function identifyBattleTank(prevTanks, curTanks) {
  if (!prevTanks || typeof prevTanks !== 'object') return null;
  if (!curTanks || typeof curTanks !== 'object') return null;
  // JP24-230: скан капится — снимок >10000 танков невозможен (в игре сотни), танк честно не утверждаем, а не сканируем 200k.
  let prevKeys;
  let curKeys;
  try {
    prevKeys = Object.keys(prevTanks);
    curKeys = Object.keys(curTanks);
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return null;
  } // П29OP29-OP09 бросающий ownKeys — честный null
  if (prevKeys.length > 10000 || curKeys.length > 10000) return null;
  for (const id of prevKeys.concat(curKeys)) {
    // CT15-230: id вне safe integer округлился бы в другой танк.
    if (!/^[1-9]\d{0,15}$/.test(id) || BigInt(id) > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  }
  // DA07-230: танк, исчезнувший из ответа API (продажа/фильтр), без прироста боёв — не противоречие: кандидат по-прежнему ровно один. Исчезновение само по себе бой не создаёт и не
  // отменяет чужой +1.
  const cand = [];
  // IJ04f-230: записи снимков — снимок полей через safeGet.
  const snapEntry = (e) => {
    if (!e || typeof e !== 'object') return null;
    const dualBadZKP = [
      ['damage', 'damage_dealt'],
      ['survived', 'survived_battles'],
    ].some(([a, b]) => {
      const va = safeGet(e, a);
      const vb = safeGet(e, b);
      return (
        va != null &&
        vb != null &&
        (countInt(va) == null || countInt(vb) == null || countInt(va) !== countInt(vb))
      );
    }); /* ПDH2346D16-ZKP03 конфликт двух форм счётчика снимка — танк не утверждается */
    if (dualBadZKP) return null;
    return {
      battles: safeGet(e, 'battles'),
      mastery: safeGet(e, 'mastery'),
      wins: safeGet(e, 'wins'),
      losses: safeGet(e, 'losses') /* DH1946D16-ZHR02 совместные счётчики fallback-детекта */,
      frags: safeGet(e, 'frags'),
      xp: safeGet(e, 'xp'),
      spotted: safeGet(e, 'spotted'),
      survived:
        safeGet(e, 'survived_battles') != null
          ? safeGet(e, 'survived_battles')
          : safeGet(e, 'survived'),
      damage: safeGet(e, 'damage') != null ? safeGet(e, 'damage') : safeGet(e, 'damage_dealt'),
    };
  };
  for (const id of curKeys) {
    // ПAP-230: битая запись снимка (null/не-объект) в любом из снимков — танк не утверждаем, а не считаем её нулём боёв.
    const cur = snapEntry(safeGet(curTanks, id));
    if (!cur) return null;
    let prevKnown;
    try {
      prevKnown = Object.hasOwn(prevTanks, id);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return null;
    } // П29OP29-OP09
    const prev = prevKnown
      ? snapEntry(safeGet(prevTanks, id))
      : {
          battles: 0,
          mastery: null,
          wins: 0,
          losses: 0,
          frags: 0,
          xp: 0,
          spotted: 0,
          survived: 0,
          damage: 0,
        }; /* DH1946D16-ZHR02 */
    if (!prev) return null;
    const curBattles = countInt(cur.battles);
    const prevBattles = countInt(prev.battles);
    if (curBattles == null || prevBattles == null) return null;
    const masteryBadZHC = (v) =>
      v != null &&
      v !== '' &&
      (countInt(v) == null ||
        countInt(v) > 4); /* DH1906D16-ZHC05 битый знак снимка танк не подтверждает */
    if (masteryBadZHC(cur.mastery) || masteryBadZHC(prev.mastery)) return null;
    // П26DX-230 (TL04): побед больше, чем боёв, — противоречивый снимок.
    const curWinsInv = countInt(cur.wins);
    const prevWinsInv = countInt(prev.wins);
    if (curWinsInv != null && curWinsInv > curBattles) return null;
    if (prevWinsInv != null && prevWinsInv > prevBattles) return null;
    const jointBadZHR = (snap, b, w) => {
      /* DH1946D16-ZHR02 инварианты одного снимка, как identifyBattleTankByTime */
      const l = countInt(snap.losses);
      const f = countInt(snap.frags);
      const x = countInt(snap.xp);
      const sp = countInt(snap.spotted);
      const sv = countInt(snap.survived);
      return (
        (l != null && l > b) ||
        (w != null && l != null && w + l > b) ||
        (f != null && f > b * 14) ||
        (x != null && x > b * 10000) ||
        (sp != null && sp > b * 14) ||
        (sv != null && sv > b)
      );
    };
    if (jointBadZHR(cur, curBattles, curWinsInv) || jointBadZHR(prev, prevBattles, prevWinsInv))
      return null;
    const db = curBattles - prevBattles;
    // П24BK-NF01: победы/урон кандидата сверяются с одним боем: прирост побед вне 0..1 или откат/невозможный прирост урона — снимок противоречив, танк не утверждаем. Отсутствующие поля
    // не выдумываем.
    if (db === 1) {
      const cw = countInt(cur.wins);
      const pw = countInt(prev.wins);
      if (cw != null && pw != null && (cw - pw < 0 || cw - pw > 1)) return null;
      const cd = countInt(cur.damage);
      const pd = countInt(prev.damage);
      if (cd != null && pd != null && (cd - pd < 0 || cd - pd > 50000)) return null;
      for (const [kZHR, capZHR] of [
        ['losses', 1],
        ['frags', 14],
        ['xp', 10000],
        ['spotted', 14],
        ['survived', 1],
      ]) {
        /* DH1946D16-ZHR02 прирост за один бой в физических границах */
        const cvZHR = countInt(cur[kZHR]);
        const pvZHR = countInt(prev[kZHR]);
        if (cvZHR != null && pvZHR != null && (cvZHR - pvZHR < 0 || cvZHR - pvZHR > capZHR))
          return null;
      }
      const clZHR = countInt(cur.losses);
      const plZHR = countInt(prev.losses);
      if (
        cw != null &&
        pw != null &&
        clZHR != null &&
        plZHR != null &&
        cw - pw + (clZHR - plZHR) > 1
      )
        return null;
      cand.push({ id, cur, prev, prevKnown: !!prevKnown });
    } else if (db === 0) {
      // П24BM-NL04: у танка без прироста боёв победы, урон и знак обязаны не меняться; рост без боя — противоречивый снимок (не тот интервал или битые данные), танк боя честно не
      // утверждаем. Отсутствующие поля не выдумываем.
      // П25CD-OP04 (остаток NL04): танк с 0 боёв и знаком/победами/
      // уроном — противоречивый снимок и для нового танка: знак без
      // боёв невозможен, утверждение танка боя останавливается.
      if (curBattles === 0) {
        const cm0 = countInt(cur.mastery);
        const cw0 = countInt(cur.wins);
        const cd0 = countInt(cur.damage);
        if ((cm0 != null && cm0 > 0) || (cw0 != null && cw0 > 0) || (cd0 != null && cd0 > 0))
          return null;
        for (const kZHR of ['losses', 'frags', 'xp', 'spotted', 'survived']) {
          /* DH1946D16-ZHR02 счётчики без боёв невозможны */
          const v0ZHR = countInt(cur[kZHR]);
          if (v0ZHR != null && v0ZHR > 0) return null;
        }
      }
      if (prevKnown) {
        const cw = countInt(cur.wins);
        const pw = countInt(prev.wins);
        if (cw != null && pw != null && cw !== pw) return null;
        const cd = countInt(cur.damage);
        const pd = countInt(prev.damage);
        if (cd != null && pd != null && cd !== pd) return null;
        const cm = countInt(cur.mastery);
        const pm = countInt(prev.mastery);
        if (cm != null && pm != null && cm !== pm) return null;
        for (const kZHR of ['losses', 'frags', 'xp', 'spotted', 'survived']) {
          /* DH1946D16-ZHR02 рост без боя — противоречивый снимок */
          const cvZHR = countInt(cur[kZHR]);
          const pvZHR = countInt(prev[kZHR]);
          if (cvZHR != null && pvZHR != null && cvZHR !== pvZHR) return null;
        }
      }
    } else return null; // агрегат (>1) или откат (<0) — не один бой
  }
  if (cand.length !== 1) return null;
  const { id, cur, prev, prevKnown } = cand[0];
  const validM = (v) => {
    const n = strictNum(v);
    return n != null && Number.isInteger(n) && n >= 0 && n <= 4 ? n : null;
  };
  // ПТОЧ: mark вне 0–4 — не Мастер (показываем 0). А валидный откат знака 4→3 невозможен: снимок противоречив, танк не утверждаем.
  const beforeRaw = validM(prev.mastery);
  const afterRaw = validM(cur.mastery);
  if (beforeRaw != null && afterRaw != null && afterRaw < beforeRaw) return null;
  // Танки в прошлом снимке были, а этого не было — база знака неизвестна: не «0 → Мастер за бой». Пустой прошлый снимок — честный ноль (первый танк аккаунта).
  const baselineKnown = prevKnown || prevKeys.length === 0;
  // ПAP-230: знак отсутствует/бит в снимке — неизвестен (null), а не выдуманный 0. Ноль честен только для танка, которого в пустом прошлом снимке ещё не было.
  const masteryBefore = !baselineKnown
    ? null
    : beforeRaw != null
      ? beforeRaw
      : prevKnown
        ? null
        : 0;
  const masteryAfter = afterRaw;
  return {
    tankId: ((v) => {
      const t =
        typeof v === 'bigint'
          ? v.toString()
          : typeof v === 'number' && Number.isInteger(v)
            ? BigInt(v).toString()
            : typeof v === 'string'
              ? v.trim()
              : String(v);
      const c = /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : t;
      const n = Number(c);
      return Number.isSafeInteger(n) && String(n) === c ? n : c;
    })(id),
    masteryBefore,
    masteryAfter,
    masteryGained:
      masteryAfter != null &&
      ((masteryBefore != null && beforeRaw != null) || (baselineKnown && !prevKnown))
        ? masteryAfter > (masteryBefore ?? 0)
        : false,
  };
}
// 2.2.8: медали именно за этот бой — прирост счётчиков account/achievements против прошлого списка. Нет прошлого снимка (первая загрузка) — пусто: все медали pre-
// existing, не «за бой». Знаки классности сюда не попадают: у них своя иконка и иерархия.
function medalsGained(prevList, curList) {
  if (!Array.isArray(prevList) || !prevList.length) return [];
  if (!Array.isArray(curList)) return [];
  // JP25-230: список >10000 медалей невозможен — честно пусто.
  if (prevList.length > 10000 || curList.length > 10000) return [];
  // IJ03d/IJ04e-230: id-объект — канонический JSON-ключ (разные объекты не сливаются в '[object Object]'); поля — снимок safeGet.
  const medalKey = (v) => {
    if (typeof v === 'string' && v.trim()) {
      const t = v.trim();
      const m = /^([+-]?\d+)(?:\.(?:0|00|0{4,}))?$/.exec(t);
      if (m) {
        try {
          return BigInt(m[1]).toString();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return (
        {
          medalpoppel: 'medalpopel',
          medalleclerc: 'medalleclerc',
          medaltarczay: 'medaltarcay',
          avenger: 'punisher',
          sinailion: 'lionofsinai',
          sinai: 'lionofsinai',
          tankexpert0: 'expert0',
          tankexpert1: 'expert1',
          tankexpert2: 'expert2',
          tankexpert3: 'expert3',
          tankexpert4: 'expert4',
          tankexpert5: 'expert5',
          tankexpert6: 'expert6',
          tankexpert7: 'expert7',
          tankexpert8: 'expert8',
        }[t.toLowerCase()] ||
        ((k) =>
          ({
            воин: 'warrior',
            воина: 'warrior',
            воїн: 'warrior',
            warrior: 'warrior',
            warriors: 'warrior',
            снайпер: 'sniper',
            снайпера: 'sniper',
            sniper: 'sniper',
            'стальная стена': 'steel-wall',
            'стальной стены': 'steel-wall',
            'стальную стену': 'steel-wall',
            'стальной стеной': 'steel-wall',
            'сталева стіна': 'steel-wall',
            'steel wall': 'steel-wall',
            'основной калибр': 'high-caliber',
            'основного калибра': 'high-caliber',
            'основному калибру': 'high-caliber',
            'основным калибром': 'high-caliber',
            'основний калібр': 'high-caliber',
            'high caliber': 'high-caliber',
            мастер: 'mastery',
            майстер: 'mastery',
            mastery: 'mastery',
            поддержка: 'support',
            поддержки: 'support',
            поддержку: 'support',
            підтримка: 'support',
            support: 'support',
            'танкист-снайпер': 'tank-sniper',
            'танкиста-снайпера': 'tank-sniper',
            'танкіст-снайпер': 'tank-sniper',
            'tank sniper': 'tank-sniper',
          })[k] || k)(t.normalize('NFC').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' '))
      );
    } /* DH0026D17-ZKY07 канон группы медали, как session-core230 */ /* DH2114D16-ZIU02 регистр id медали один канон, показ сохраняет имя записи */ // П29OP29-OP03 '01'===1; ПDH0306D16-UC01 алиасы каталога — один ключ, как celebrate
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (v && typeof v === 'object') {
      // AS10-230: канонический ключ рекурсивно — вложенные значения не срезаются replacer-массивом верхнего уровня, разные объектные id не склеиваются; цикл/глубина — честный null.
      const canon = (x, depth, seen) => {
        if (x == null || typeof x === 'number' || typeof x === 'boolean') return JSON.stringify(x);
        if (typeof x === 'string') return JSON.stringify(x);
        if (typeof x !== 'object' || depth > 8 || seen.has(x)) return undefined;
        seen.add(x);
        let out;
        if (Array.isArray(x)) {
          const parts = x.map((el) => canon(el, depth + 1, seen));
          out = parts.some((p) => p === undefined) ? undefined : '[' + parts.join(',') + ']';
        } else {
          const parts = Object.keys(x)
            .sort()
            .map((k) => {
              const val = canon(x[k], depth + 1, seen);
              return val === undefined ? undefined : JSON.stringify(k) + ':' + val;
            });
          out = parts.some((p) => p === undefined) ? undefined : '{' + parts.join(',') + '}';
        }
        seen.delete(x);
        return out;
      };
      try {
        const json = canon(v, 0, new Set());
        if (json && json !== '{}' && json !== '[]') return 'o:' + json;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    return null;
  };
  const isMark = (id) =>
    id
      .toLowerCase()
      .replace(
        /[авегкмнорстухαεικνορτυχ]/g,
        (c) =>
          ({
            а: 'a',
            в: 'b',
            е: 'e',
            г: 'r',
            к: 'k',
            м: 'm',
            н: 'h',
            о: 'o',
            р: 'p',
            с: 'c',
            т: 't',
            у: 'y',
            х: 'x',
            α: 'a',
            ε: 'e',
            ι: 'i',
            κ: 'k',
            ν: 'v',
            ο: 'o',
            ρ: 'p',
            τ: 't',
            υ: 'u',
            χ: 'x',
          })[c],
      )
      .replace(/[^a-z0-9]/g, '')
      .indexOf('markofmastery') === 0; // П29OP29-OP04 гомоглиф знака не медаль
  const snapMedal = (a) =>
    a && typeof a === 'object'
      ? {
          id: safeGet(a, 'id'),
          count: safeGet(a, 'count'),
          name: safeGet(a, 'name'),
          imageBig: safeGet(a, 'imageBig'),
          image: safeGet(a, 'image'),
          fbImage: safeGet(a, 'fbImage'),
        }
      : null;
  // ПAP-230: null-прототип — медаль 'constructor' считается честно.
  const prev = Object.create(null);
  for (let i = 0; i < prevList.length; i++) {
    const a = snapMedal(safeGet(prevList, i));
    if (!a) continue;
    const id = medalKey(a.id);
    if (!id) continue;
    // П28KH28-KP07: знак классности в прошлом снимке — не медаль, как в
    // cur: снимок только со знаком медалей не содержит и прирост не
    // утверждает (гейт YH02 ниже видит пустой prev).
    if (isMark(id)) continue; // П29OP29-OP04
    const c = countInt(a.count);
    // ПBO5-230: дубли id — валидный счётчик побеждает битый в любом порядке; null-маркер только если валидного не было вовсе.
    if (c == null) {
      if (!(id in prev)) prev[id] = null;
    } else prev[id] = Math.max(prev[id] || 0, c);
  }
  // FB17: дубли id в cur — max счётчика, как в prev (первый не маскирует больший); имя/картинка — первые валидные из дублей.
  const curById = Object.create(null);
  const curOrder = [];
  for (let i = 0; i < curList.length; i++) {
    const a = snapMedal(safeGet(curList, i));
    if (!a) continue;
    const id = medalKey(a.id);
    if (!id) continue;
    // AS10-230: знак классности в любом регистре/разделителях — не медаль.
    if (isMark(id)) continue; // П29OP29-OP04
    const c = countInt(a.count);
    if (c == null) continue;
    if (!(id in curById)) {
      curById[id] = {
        count: c,
        name: a.name,
        imageBig: a.imageBig,
        image: a.image,
        fbImage: a.fbImage,
      };
      curOrder.push(id);
    } else {
      const agg = curById[id];
      if (c > agg.count) agg.count = c;
      if (typeof agg.name !== 'string' || !agg.name) agg.name = a.name;
      for (const k of ['imageBig', 'image', 'fbImage'])
        if (typeof agg[k] !== 'string' || !agg[k].trim()) agg[k] = a[k];
    }
  }
  // П27HK-YH02: прошлый снимок без единой читаемой записи (все id
  // битые) — неизвестен, а не пуст: прирост за бой не утверждаем.
  if (Object.keys(prev).length === 0) return [];
  const out = [];
  for (const id of curOrder) {
    const a = curById[id];
    const cur = a.count;
    let gained;
    if (!(id in prev)) {
      // Медали не было в прошлом снимке: за один бой честен только первый экземпляр (count=1). count=5 — снимок неполон, «+5 за бой» не выдумываем.
      if (cur !== 1) continue;
      gained = 1;
    } else {
      if (prev[id] == null) continue;
      if (cur < prev[id])
        return []; /* DH1946D16-ZHR04 откат счётчика медали — снимок противоречив целиком */
      gained = cur - prev[id];
      // +98 одной медали за бой — неполный прошлый снимок, не бой.
      if (gained <= 0 || gained > 10) continue;
    }
    // ПAP-230: картинка — только непустая строка; объект в image ронял тост, а не показывал медаль без иконки. CT16-230: картинка медали — только https/data-image.
    // EF28-230: traversal (..) и data:image/svg+xml (скрипт в SVG) — не картинка медали; data: только растровые типы.
    const image = [a.imageBig, a.image, a.fbImage].find((v) => {
      if (typeof v !== 'string') return false;
      const u = v.trim();
      // JP26-230: мегабайтный data URI тост не грузит.
      if (u.length > 100000) return false;
      // GI17: кавычка/уголки/пробел — инъекция в src, не URL.
      if (/(^|\/)\.\.(\/|$)/.test(u) || u.includes('\\') || /[\s"'<>`]/.test(u)) return false;
      // GL11-230: https с userinfo (пароль в URL) — не картинка медали.
      if (/^https:\/\//i.test(u)) {
        try {
          const parsed = new URL(u);
          if (parsed.username || parsed.password || !parsed.hostname) return false;
          // JP26-230: loopback/частная сеть — не картинка медали.
          const host = parsed.hostname
            .toLowerCase()
            .replace(/^\[|\]$/g, '')
            .replace(/\.$/, '');
          // DH1126-FM10: IPv4-mapped/compatible IPv6 (::ffff:127.0.0.1, ::ffff:7f00:1, ::127.0.0.1) — та же приватная четвёрка.
          const mapped =
            /^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(host) ||
            (() => {
              const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
              if (!hex) return null;
              const hi = parseInt(hex[1], 16);
              const lo = parseInt(hex[2], 16);
              return [null, `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`];
            })();
          const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(mapped ? mapped[1] : host);
          const isPrivateOctets = (a, b) =>
            a === 0 ||
            a === 10 ||
            a === 127 ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 100 && b >= 64 && b <= 127);
          const privateIp =
            (ip && isPrivateOctets(+ip[1], +ip[2])) ||
            // П28MH28 (MH09): вложенный IPv4 во всех IPv6-формах.
            /^64:ff9b:1:/.test(host) ||
            specialIpv6(host) /* ПDH0009D17-ZKX01 специальные IPv6 — не публичная картинка  */ ||
            embeddedIpv4s(host).some((v4) => {
              const o = v4.split('.').map(Number);
              return isPrivateOctets(o[0], o[1]);
            });
          if (
            privateIp ||
            host === 'localhost' ||
            host.endsWith('.localhost') ||
            (!host.includes(':') && !host.includes('.')) /* DH2306D16-ZKE01 */ ||
            /\.(?:local|internal|lan|home\.arpa|intranet|corp|home|localdomain|onion)$/.test(
              host,
            ) /* DH2306D16-ZKE01 */ ||
            host === '::1' ||
            host === '::' ||
            /^fe[89ab]/.test(host) ||
            /^f[cd]/.test(host)
          )
            return false;
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          return false;
        }
      }
      return (
        /^https:\/\/[^\s]+$/i.test(u) ||
        /^data:image\/(png|jpe?g|gif|webp)[;,]/i.test(u) ||
        // Относительный путь ассета без схемы — свой файл, не javascript:.
        /^[\w][\w./-]*$/.test(u)
      );
    });
    out.push({
      id,
      name: cleanName(typeof a.name === 'string' ? a.name : '') || id,
      image: image ? image.trim() : null, // FB17
      gained,
    });
  }
  return out; // П28NY28-NY04 все медали за бой: молчаливое усечение до шести теряло медали, рендер попапа сам капит DOM и честно пишет «и ещё N»
}
// Серия побед/поражений по журналу: агрегат из одних побед/поражений счёт не рвёт (П28NH28DH NH06), смешанный рвёт. n<2 — серии нет.
function battleStreak(history) {
  if (!Array.isArray(history) || !history.length) return null;
  // IJ11b-230: кап скана — последние 10000 записей; снимок полей один раз (IJ02b/IJ03b: win-строка и id-объект не ломают серию).
  const src = history.slice(-10000);
  const snapped = [];
  for (let i = 0; i < src.length; i++) {
    const h = safeGet(src, i);
    snapped.push(
      h && typeof h === 'object'
        ? {
            id: safeGet(h, 'id'),
            at: safeGet(h, 'at'),
            ts: safeGet(h, 'ts'),
            date: safeGet(h, 'date') /* DH2246D16-ZKA03 канон времени ts/at/date */,
            battles: safeGet(h, 'battles'),
            wins: safeGet(h, 'wins'),
            win: safeGet(h, 'win'),
            result: safeGet(h, 'result'),
            damage: safeGet(h, 'damage'),
            losses: safeGet(h, 'losses'),
            draws: safeGet(h, 'draws'), // DH1539-JJ08 + П28NH28DH NH06
            recordId: safeGet(h, 'recordId'),
            accountId: (() => {
              const set = new Set(
                ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
                  .map((k) => canonicalBattleId(safeGet(h, k)))
                  .filter((c) => c?.startsWith('n:')),
              );
              return set.size > 1 ? 'conflict' : [...set][0] || null;
            })() /* DH2246D16-ZKA02 все owner-формы одним владельцем, конфликт форм — conflict */,
            region: (() => {
              const set = new Set(
                ['region', 'ownerRegion', 'owner_region']
                  .map((k) => {
                    const v = safeGet(h, k);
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
              return set.size > 1 ? 'conflict' : [...set][0] || null;
            })() /* DH2246D16-ZKA02 */,
            arenaId: safeGet(h, 'arenaId') != null ? safeGet(h, 'arenaId') : safeGet(h, 'arena_id'), // П26DX-230 TL01
            idConflict:
              new Set(
                ['arenaId', 'arena_id', 'id', 'recordId']
                  .map((k) => canonicalBattleId(safeGet(h, k)))
                  .filter(Boolean),
              ).size >
              1 /* ПDH2346D16-ZKP02 конфликт форм идентичности боя — карантин, как identOfZFD сессии */,
          }
        : null,
    );
  }
  const impossibleIso = (v) => {
    if (typeof v !== 'string') return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(v.trim());
    if (!m) return false;
    const probe = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
    probe.setUTCFullYear(+m[1]);
    return !(
      probe.getUTCFullYear() === +m[1] &&
      probe.getUTCMonth() === +m[2] - 1 &&
      probe.getUTCDate() === +m[3] &&
      (m[4] == null || (+m[4] <= 23 && +m[5] <= 59 && (m[6] == null || +m[6] <= 59)))
    );
  };
  const parseAt = (v) => {
    const epoch = (n) => (n > 0 && Number.isFinite(n) ? (n < 100000000000 ? n * 1000 : n) : null);
    if (typeof v === 'number') return epoch(v);
    if (v instanceof Date) {
      try {
        return epoch(v.getTime());
      } catch {
        return null;
      }
    }
    if (typeof v === 'string' && v.trim()) {
      if (/^\d+(\.\d+)?$/.test(v.trim())) return epoch(+v);
      if (impossibleIso(v)) return null;
      const t = Date.parse(v);
      return Number.isFinite(t) && t > 0 ? t : null;
    }
    return null;
  };
  const effTimeZKA = (h) => {
    for (const k of ['ts', 'at', 'date']) {
      const raw = h[k];
      if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) continue;
      const t = parseAt(raw);
      if (t != null) return { t, raw };
    }
    return { t: null, raw: null };
  }; /* DH2246D16-ZKA03 единый канон ts/at/date, как сводка сессии */
  // DG31-230: копии одного боя по id — один бой, не серия.
  // П25CD-OP05: конфликтные копии одного боя (разный исход) — не
  // первая по массиву как факт: бой карантинится в неизвестный
  // исход на обеих позициях, серия честно рвётся.
  const seenIds = new Map();
  const seenExact = new Map(); // DH1539-JJ08 точный дубль без id
  const outcomeKey = (h) => [h.battles, h.wins, h.win, h.result].map((v) => String(v)).join('|');
  const acctKeyOf = (h) =>
    h.accountId === 'conflict'
      ? 'conflict'
      : typeof h.accountId === 'string' && h.accountId.startsWith('n:')
        ? h.accountId
        : ''; /* DH2246D16-ZKA02 снимок уже канон n:/conflict */
  const regKeyOf = (h) =>
    h.region === 'conflict'
      ? 'conflict'
      : typeof h.region === 'string'
        ? h.region
        : ''; /* DH2246D16-ZKA02 */
  const ownerCompat = (a, b) =>
    a.acct !== 'conflict' &&
    b.acct !== 'conflict' &&
    a.reg !== 'conflict' &&
    b.reg !== 'conflict' &&
    (!a.acct || !b.acct || a.acct === b.acct) &&
    (!a.reg || !b.reg || a.reg === b.reg); /* DH2246D16-ZKA02 конфликт форм владельца не мостится */
  const deduped = [];
  for (const h of snapped) {
    if (!h) {
      deduped.push(h);
      continue;
    }
    const owner = { acct: acctKeyOf(h), reg: regKeyOf(h) };
    if (h.idConflict) {
      deduped.push({ ...h, wins: null, win: null, result: null });
      continue;
    } /* ПDH2346D16-ZKP02 спорный бой серию не утверждает и не дедупится чужим id */
    const k =
      canonicalBattleId(h.arenaId) || canonicalBattleId(h.id) || canonicalBattleId(h.recordId); // П26DX-230 TL01
    if (k) {
      const entries = seenIds.get(k) || [];
      const compat = entries.filter((e) => ownerCompat(e.owner, owner));
      const same = compat.find((e) => outcomeKey(e.h) === outcomeKey(h));
      if (same) continue;
      if (compat.length) {
        const first = compat[0].h;
        first.wins = null;
        first.win = null;
        first.result = null;
        deduped.push({ ...h, wins: null, win: null, result: null });
        entries.push({ h: deduped[deduped.length - 1], owner });
        seenIds.set(k, entries);
        continue;
      }
      entries.push({ h, owner });
      seenIds.set(k, entries);
      deduped.push(h);
      continue;
    }
    const effZKA = effTimeZKA(h); /* DH2246D16-ZKA03 */
    const exact = [effZKA.t, h.battles, h.wins, h.damage, h.win, h.result].join('|');
    if (effZKA.t != null) {
      const owners = seenExact.get(exact) || [];
      if (owners.some((o) => ownerCompat(o, owner))) continue;
      owners.push(owner);
      seenExact.set(exact, owners);
    }
    deduped.push(h);
  }
  // GL12-230: хронология по at (секунды epoch — секунды, GL14), а не порядок массива; без валидной метки запись держит позицию соседей.
  // ZDN08 (класс LB05): невозможная календарная дата не роллится
  // Date.parse в следующий месяц, а бой из будущего не становится
  // последним — такие записи карантинятся из хронологии серии,
  // как в obs-alerts, а не наследуют время соседа.
  const keyed = deduped
    .filter((h) => {
      if (!h) return true;
      const eff = effTimeZKA(h); /* DH2246D16-ZKA03 хронология по ts/at/date */
      if (eff.raw == null) return true;
      if (impossibleIso(eff.raw)) return false;
      return eff.t == null || eff.t <= Date.now() + 300000;
    })
    .map((h, i) => ({ h, i, t: h ? effTimeZKA(h).t : null }));
  let carry = null;
  for (const k of keyed) {
    if (k.t != null) carry = k.t;
    else k.t = carry;
  }
  const firstTimed = keyed.find((k) => k.t != null);
  for (const k of keyed) if (k.t == null) k.t = firstTimed ? firstTimed.t : 0;
  const rows = keyed.sort((a, b) => a.t - b.t || a.i - b.i).map((k) => k.h);
  if (!rows.length) return null;
  // DG31-230: конфликт wins/win/result — исход неизвестен, серия рвётся.
  const singleWin = (h) => {
    if (!h || typeof h !== 'object') return null;
    // П28NH28DH NH06: агрегат k/k побед или k/k поражений — точный счёт
    // серии; смешанный/конфликтный агрегат серию честно обрывает.
    const aggB = strictNum(h.battles);
    if (aggB != null && aggB > 1) {
      const aggW = strictNum(h.wins),
        aggL = strictNum(h.losses),
        aggD = strictNum(h.draws);
      const aggResult = typeof h.result === 'string' ? h.result.trim().toLowerCase() : null;
      if (!Number.isInteger(aggB) || aggB > 10000 || aggD > 0) return null;
      if (
        aggW === aggB &&
        !(aggL > 0) &&
        parseWinBool(h.win) !== false &&
        ![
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
        ].includes(aggResult)
      )
        return {
          win: true,
          count: aggB,
        }; /* ПDH2346D16-ZKP06 агрегат сверяется со всем словарём исхода, не только win/loss */
      if (
        aggL === aggB &&
        !(aggW > 0) &&
        parseWinBool(h.win) !== true &&
        ![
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
          'draw',
          'draws',
          'drawn',
          'ничья',
          'ничьи',
          'ничей',
          'нічия',
          'нічиї',
        ].includes(aggResult)
      )
        return { win: false, count: aggB }; /* ПDH2346D16-ZKP06 */
      return null;
    }
    if (aggB !== 1) return null;
    const aggD1 = strictNum(h.draws);
    const aggL1 = strictNum(h.losses);
    if (aggD1 != null && aggD1 !== 0) return null;
    if (aggL1 != null && aggL1 !== 0 && aggL1 !== 1) return null; // П29OP29-OP02 draws:1 — ничья, серия рвётся
    const known = [];
    const w = strictNum(h.wins);
    // П24BK-NF02: wins вне 0..1 при одном бое — битая запись, исход неизвестен и серия рвётся, а не игнорируется ради win-флага.
    if (w != null && w !== 0 && w !== 1) return null;
    if (w === 0 && aggL1 === 0)
      return null; /* ПDH0806D16-ZB02 wins:0+losses:0 — ничья по построению; result/win о победе/поражении противоречат, серия рвётся */
    if (w === 1) known.push(true);
    else if (w === 0 && aggL1 !== 0) known.push(false); // П29OP29-OP02 wins:0+losses:0 при одном бое — ничья
    if (aggL1 === 1) known.push(false);
    const winBool = parseWinBool(h.win); // IJ02b-230
    if (winBool != null) known.push(winBool);
    const result = typeof h.result === 'string' ? h.result.trim().toLowerCase() : null;
    if (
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
      ].includes(result)
    )
      known.push(true); /* ПDH2346D16-ZKP06/ZKQ02 словарь исхода целиком */
    else if (
      [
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
      ].includes(result)
    )
      known.push(false); /* ПDH2346D16-ZKP06 */
    else if (
      ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(result)
    )
      return null; /* ПDH2346D16-ZKP06 ничья ru/uk серию рвёт */ // П28NY28-NY01 ничья — не серия побед/поражений и не win:null, серия честно рвётся
    if (!known.length) return null;
    return known.every((v) => v === known[0]) ? { win: known[0], count: 1 } : null; // П28NH28DH NH06
  };
  const lastOutcome = singleWin(rows[rows.length - 1]);
  if (lastOutcome == null) return null;
  const win = lastOutcome.win;
  let n = 0;
  let ownerZHR = null; /* DH1946D16-ZHR03 серия только одного владельца пары ID+регион */
  for (let i = rows.length - 1; i >= 0; i--) {
    const outcome = singleWin(rows[i]);
    if (!outcome || outcome.win !== win) break;
    const rowOwnerZHR = rows[i]
      ? { acct: acctKeyOf(rows[i]), reg: regKeyOf(rows[i]) }
      : { acct: '', reg: '' };
    if (ownerZHR && !ownerCompat(ownerZHR, rowOwnerZHR)) break;
    if (!ownerZHR) ownerZHR = rowOwnerZHR;
    else {
      if (!ownerZHR.acct) ownerZHR.acct = rowOwnerZHR.acct;
      if (!ownerZHR.reg) ownerZHR.reg = rowOwnerZHR.reg;
    }
    n += outcome.count;
  }
  return n >= 2 ? { win, n } : null;
}
module.exports = {
  POPUP_TEMPLATES,
  POPUP_POSITIONS,
  POPUP_DURATION_MIN,
  POPUP_DURATION_MAX,
  POPUP_DURATION_DEFAULT,
  POPUP_DURATION_NEVER,
  POPUP_DURATION_CHOICES,
  CARD_W,
  CARD_H,
  normalizePopupSettings,
  shouldShowPopup,
  popupPosition,
  popupSize,
  isSessionRecord,
  bestSessionTank,
  sessionCardData,
  renderSessionCardSvg,
  identifyBattleTank,
  medalsGained,
  battleStreak,
  dailyGoalProgress,
  vsAveragePills,
};
