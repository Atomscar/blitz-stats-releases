// self-check-core4.js — санитизация производных представлений
// самопроверки (распил порция 2 self-check.js 2086 строк ради
// ratchet ≤600, 13 Dec 2026): cleanCount и sanitizeHistoryChart/
// sanitizeQuests/sanitizeFarm/sanitizeTrend вынесены дословно из
// self-check.js, без изменения поведения; блок несвязный с
// аномалиями (core3), поэтому отдельный модуль. self-check.js
// реэкспортирует публичную часть прежним API (===).
const Trend = require('./trend.js');
const { isNum, isPlainObj, safeGetSC, scrubTrendMessage } = require('./self-check-core2.js');
const { roundTo, snapshotDayMs } = require('./self-check-core3.js');
// ---------- 1б. Санитизация производных представлений (пакет 5б) ----------
// history chart / quests / farm / trend раньше читали сырые производные
// данные в обход validateStats: невозможное значение (винрейт 200%,
// отрицательный прогресс, NaN) могло дойти до экрана. Эти функции —
// последний рубеж перед UI: невозможное отбрасывается или становится
// null («—»), а не ложной цифрой. Источники (quests/farm/trend/main)
// дополнительно клампят свои входы.
function cleanCount(v) {
  return isNum(v) && v >= 0 ? v : null;
}
function sanitizeHistoryChart(raw) {
  const srcRaw = raw && typeof raw === 'object' ? raw : {};
  const src = { days: safeGetSC(srcRaw, 'days'), snapshots: safeGetSC(srcRaw, 'snapshots') };
  const seenDates = new Set(); // принятые + невозможные даты
  let lastSeenDate = null; // KE08: серия дублей одной даты — без хэша Set
  const maxDayMs = Date.now() + 86400000;
  const days = [];
  // KE08-230: индексный скан с ранним дедупом по дате — 200k
  // одинаковых дней не стоят 200k полных валидаций; валидный день
  // после битого с той же датой по-прежнему находится (seenDates —
  // только принятые и невозможные даты, не битые счётчики).
  // Бросающий getter date: catch возобновляет скан со следующего дня.
  const rawDays = Array.isArray(src.days) ? src.days : [];
  // ПLN8-230: длина снимком в try — Proxy с бросающим getter'ом
  // length не вылетает из санитайзера (последний рубеж перед UI).
  let rawLen = 0;
  try {
    rawLen = rawDays.length;
  } catch {
    rawLen = 0;
  }
  if (!Number.isSafeInteger(rawLen) || rawLen < 0) rawLen = 0;
  let idx = 0;
  while (idx < rawLen) {
    try {
      for (; idx < rawLen; idx += 1) {
        const dRaw = rawDays[idx];
        if (!dRaw || typeof dRaw !== 'object') continue;
        const date = dRaw.date;
        if (date === lastSeenDate) continue;
        if (typeof date === 'string' && seenDates.has(date)) {
          lastSeenDate = date;
          continue;
        }
        // JO26-230: поля дня снимком один раз — flip-getter date раньше
        // проходил валидацию «сегодня», а в результат ложился 2999-01-01.
        const d = {
          date,
          battles: safeGetSC(dRaw, 'battles'),
          wins: safeGetSC(dRaw, 'wins'),
          avgDamage: safeGetSC(dRaw, 'avgDamage'),
          spanDays: safeGetSC(dRaw, 'spanDays'),
        };
        // 2.2.9 (ПСЕЛФ): нецелая победа и битая дата — не точка графика.
        // AT24: несуществующая дата (31.02), дубль даты, будущее и
        // невозможный средний урон — тоже не точка.
        // KE07-230: бои дня выше капа карьеры (1e6) — невозможная точка.
        const dayMs = snapshotDayMs(d.date);
        if (dayMs == null || dayMs > maxDayMs) {
          if (typeof date === 'string') {
            seenDates.add(date);
            lastSeenDate = date;
          }
          continue;
        }
        const battles = cleanCount(d.battles);
        if (!battles || !Number.isInteger(battles) || battles > 1000000) continue;
        const wins = cleanCount(d.wins);
        if (wins == null || !Number.isInteger(wins) || wins > battles) continue;
        const avgDamageRaw = d.avgDamage == null ? null : cleanCount(d.avgDamage);
        /* DH1304D16-ZDC05 единый динамический кап: превышение — avgDamage=null, день цела */
        const avgDamage =
          avgDamageRaw == null || avgDamageRaw > Math.max(20000, 50000 / battles)
            ? null
            : avgDamageRaw;
        seenDates.add(d.date);
        lastSeenDate = d.date;
        days.push({
          date: typeof d.date === 'string' ? d.date : '',
          battles,
          wins,
          winrate: roundTo((100 * wins) / battles, 2),
          avgDamage: avgDamage == null ? null : Math.round(avgDamage),
          // ПГ: spanDays нужен графикам — точка за несколько дней между
          // снимками подписана диапазоном, а разрывы линии считаются по
          // покрытым дням, а не по соседству в массиве.
          spanDays:
            Number.isInteger(d.spanDays) && d.spanDays >= 1 && d.spanDays <= 400 ? d.spanDays : 1,
        });
        // ПBM33: хронология по дате, последние 30 — самые свежие; буфер
        // периодически ужимается, скан при этом не обрывается.
        if (days.length > 90) {
          days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
          days.splice(0, days.length - 30);
        }
      }
    } catch {
      idx += 1; // бросающий getter одного дня не роняет весь график
    }
  }
  days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return {
    hasData: days.length > 0,
    days: days.slice(-30),
    // KE07-230: snapshots=9e15 — невозможное число, честный 0.
    snapshots:
      Number.isInteger(src.snapshots) && src.snapshots >= 0 && src.snapshots <= 1000000
        ? src.snapshots
        : 0, // GV20
  };
}
function sanitizeQuests(raw) {
  // KE10-230: выход ограничен 1000, но скан идёт мимо не-объектов до
  // заполнения — кап до фильтра прятал валидные квесты за мусором.
  const outQuests = [];
  const seenQuestIds = new Map(); // DH1009D16-ZAS07 дедуп по id, как sanitizeFarm по tankId
  for (const qRaw of Array.isArray(raw) ? raw : []) {
    if (!qRaw || typeof qRaw !== 'object') continue;
    if (outQuests.length >= 1000) break;
    const itemQuest = (() => {
      // FW15-230: снимок полей через safeGet — бросающий getter id
      // не роняет санитизацию (поле честно отсутствует).
      const q = {};
      for (const k of [
        'id',
        'icon',
        'title',
        'desc',
        'target',
        'progress',
        'eligible', // ПDH0919-WT07 гейт открытия переживает санитизацию
        'percent',
        'unlockedAt',
        'done',
        'baseline',
        'isNew',
      ]) {
        q[k] = safeGetSC(qRaw, k);
      }
      const target = cleanCount(q.target);
      const progress = cleanCount(q.progress);
      // Белый список полей квеста и целые target/progress: сырые поля
      // и дроби в UI не едут (AT25).
      // KE09-230: строки квеста скрабятся — token=... в id/title/desc
      // не уезжает в UI/диагностику сырым секретом.
      const out = {
        id:
          typeof q.id === 'string'
            ? scrubTrendMessage(q.id)
                .slice(0, 64)
                .replace(/[\ud800-\udbff]$/, '') /* DH1859D16-ZGZ06 */
            : '',
        // ПDH1059D15-YU08: иконка — короткий значок, не HTML: разметка,
        // кавычки и управляющие символы границу не проходят.
        icon:
          typeof q.icon === 'string' &&
          !/[<>&"'`\\]/.test(q.icon) &&
          ![...q.icon].some((ch) => ch.codePointAt(0) < 32 || ch.codePointAt(0) === 127)
            ? scrubTrendMessage(q.icon)
                .slice(0, 8)
                .replace(/[\ud800-\udbff]$/, '') /* DH1859D16-ZGZ06 */
            : '',
        title:
          typeof q.title === 'string'
            ? scrubTrendMessage(q.title)
                .slice(0, 120)
                .replace(/[\ud800-\udbff]$/, '') /* DH1859D16-ZGZ06 */
            : '',
        desc:
          typeof q.desc === 'string'
            ? scrubTrendMessage(q.desc)
                .slice(0, 300)
                .replace(/[\ud800-\udbff]$/, '') /* DH1859D16-ZGZ06 */
            : '',
        target: target == null ? 0 : Math.floor(target),
        // П25DA-RG05: прогресс процентных квестов не занижается полом
        // (59,96 у цели 60 — не 59): сотые сохраняются, но округление
        // не пересекает цель снизу вверх.
        // ПDH0919-WT09: null-прогресс (противоречие) сохраняется как «—», не 0.
        progress: progress == null ? null : Math.round(progress * 100) / 100,
      };
      if (out.target > 0 && progress != null && progress < out.target && out.progress >= out.target)
        out.progress = out.target - 0.01;
      // 2.2.9 (ПСЕЛФ): прогресс на экране не выше цели, percent
      // пересчитывается из прогресса, а не доверяется сырому полю
      // (50/10 и percent 500 раньше показывались как есть).
      const reached =
        out.target > 0 && progress != null && progress >= out.target && q.eligible !== false; // ПDH0919-WT07
      // П29RJ29-RJ01 (остаток YL10): при закрытом пороге боёв фактический
      // процент выше цели не режется до цели (65,4/60); кламп — только
      // eligible и target=0 (GV19).
      if (out.progress > out.target && !(q.eligible === false && out.target > 0))
        out.progress = out.target;
      if (q.percent != null) {
        out.percent =
          out.target > 0 && out.progress != null
            ? q.eligible === false && out.progress > out.target
              ? Math.round((100 * out.progress) / out.target) // П29RJ29-RJ01 фактический процент закрытого порога
              : Math.min(reached ? 100 : 99, Math.round((100 * out.progress) / out.target))
            : null;
      }
      // 2.2.8 (П4б): полученное достижение санитизация не отзывает.
      // done не пересчитывается вслепую из текущего прогресса: запись
      // о получении (done/baseline/валидная дата) переживает и падение
      // прогресса, и битые поля. Мусорная дата -> null («открыто
      // ранее»), но само достижение остаётся открытым.
      // Дата из будущего — битая запись, а не получение: она не
      // открывает достижение и не сохраняет done без прогресса/baseline.
      // EQ23: несуществующая дата (2026-02-31) — не получение:
      // Date.parse откатывает её на март, проверяем roundtrip дня.
      const dateOk =
        typeof q.unlockedAt === 'string' &&
        /^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(q.unlockedAt) &&
        snapshotDayMs(q.unlockedAt.slice(0, 10)) != null;
      const atMs = dateOk ? Date.parse(q.unlockedAt) : NaN;
      const futureAt = Number.isFinite(atMs) && atMs > Date.now() + 86400000;
      const validAt = dateOk && Number.isFinite(atMs) && !futureAt ? q.unlockedAt : null;
      out.done = (q.done === true && !futureAt) || q.baseline === true || !!validAt || reached;
      out.unlockedAt = out.done ? validAt : null;
      out.baseline = out.done && !validAt && q.baseline === true;
      out.isNew = q.isNew === true && out.done;
      out.eligible = q.eligible !== false; // ПDH0919-WT07
      return out;
    })();
    if (itemQuest.id && seenQuestIds.has(itemQuest.id)) {
      // DH1009D16-ZAS07: дубль сливается в первую запись — получение
      // необратимо (done/дата/baseline не теряются), прогресс — максимум.
      const prevQuest = seenQuestIds.get(itemQuest.id);
      prevQuest.done = prevQuest.done || itemQuest.done;
      prevQuest.baseline = prevQuest.baseline || itemQuest.baseline;
      prevQuest.isNew = prevQuest.isNew || itemQuest.isNew;
      if (!prevQuest.unlockedAt && itemQuest.unlockedAt)
        prevQuest.unlockedAt = itemQuest.unlockedAt;
      if (
        itemQuest.progress != null &&
        (prevQuest.progress == null || itemQuest.progress > prevQuest.progress)
      )
        prevQuest.progress = itemQuest.progress;
      if (prevQuest.percent == null && itemQuest.percent != null)
        prevQuest.percent = itemQuest.percent;
      prevQuest.eligible = prevQuest.eligible && itemQuest.eligible;
      continue;
    }
    if (itemQuest.id) seenQuestIds.set(itemQuest.id, itemQuest);
    outQuests.push(itemQuest);
  }
  return outQuests;
}
function sanitizeFarm(raw) {
  const srcRaw = raw && typeof raw === 'object' ? raw : {};
  // KE11-230: все поля — снимком через safeGetSC: бросающий getter
  // tankName/note/credits не роняет санитизацию.
  const src = {
    topByXp: safeGetSC(srcRaw, 'topByXp'),
    note: safeGetSC(srcRaw, 'note'),
    credits: safeGetSC(srcRaw, 'credits'),
  };
  // KE12-230: капа скана до фильтра нет (валидный танк после 10000
  // битых строк находится), выход — топ-1000 по счёту; буфер
  // периодически ужимается сортировкой+дедупом, скан не обрывается.
  let rows = [];
  const flushRows = () => {
    rows.sort(
      (a, b) =>
        b.xpScore - a.xpScore ||
        b.xpPerBattle - a.xpPerBattle ||
        b.battles - a.battles ||
        ((x, y) => {
          const s = (v) => {
            const t =
              typeof v === 'bigint'
                ? v.toString()
                : typeof v === 'number' && Number.isInteger(v)
                  ? BigInt(v).toString()
                  : typeof v === 'string'
                    ? v.trim()
                    : '';
            return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
          };
          const sx = s(x),
            sy = s(y);
          return sx === sy
            ? 0
            : !sx
              ? 1
              : !sy
                ? -1
                : sx.length !== sy.length
                  ? sx.length - sy.length
                  : sx < sy
                    ? -1
                    : 1;
        })(a.tankId, b.tankId), // П29SX29-SX05 финальный ключ tankId
    );
    // ПBM36: один танк — одна строка (лучшая по счёту).
    const seenTank = new Set();
    rows = rows
      .filter((r) => {
        if (seenTank.has(r.tankId)) return false;
        seenTank.add(r.tankId);
        return true;
      })
      .slice(0, 1000);
  };
  for (const rRaw of Array.isArray(src.topByXp) ? src.topByXp : []) {
    if (!rRaw || typeof rRaw !== 'object') continue;
    const r = {};
    for (const k of [
      'tankId',
      'battles',
      'xpPerBattle',
      'avgDamage',
      'winrate',
      'xpScore',
      'tier',
      'tankName',
    ]) {
      r[k] = safeGetSC(rRaw, k);
    }
    // ПСЕЛФ2-230: tankId — целое >0, бои — целое, xp/бой в физических границах.
    // ПLN11-230: tankId вне safe-integer теряет идентичность (1e20).
    if (!Number.isSafeInteger(r.tankId) || r.tankId <= 0 || r.tankId > 1000000000000) continue;
    const battles = cleanCount(r.battles);
    const xpPerBattle = cleanCount(r.xpPerBattle);
    if (
      !battles ||
      !Number.isInteger(battles) ||
      battles > 1000000 ||
      xpPerBattle == null ||
      xpPerBattle > 10000
    ) {
      continue;
    }
    const avgDamageRaw = r.avgDamage == null ? null : cleanCount(r.avgDamage);
    /* DH1304D16-ZDC05 единый кап farm/dynamic: превышение — avgDamage=null, строка цела */
    const avgDamage =
      avgDamageRaw == null || avgDamageRaw > Math.max(20000, 50000 / battles) ? null : avgDamageRaw;
    const winrate =
      r.winrate == null
        ? null
        : isNum(r.winrate) && r.winrate >= 0 && r.winrate <= 100
          ? r.winrate
          : null;
    // ПАГ2-230: xpScore (усадка малой выборки) и tier переживают
    // санитизацию; сортировка — по счёту, а не по сырому xp/бой,
    // иначе sanitize откатывал бы рейтинг фарма.
    const xpScore = cleanCount(r.xpScore);
    const tier = Number.isInteger(r.tier) && r.tier >= 1 && r.tier <= 11 ? r.tier : null;
    // Белый список полей строки фарма: сырые поля в UI не едут (AT25).
    rows.push({
      tankId: r.tankId,
      tankName: typeof r.tankName === 'string' ? scrubTrendMessage(r.tankName).slice(0, 64) : null,
      tier,
      battles,
      xpPerBattle: Math.round(xpPerBattle),
      xpScore: xpScore == null || xpScore > 10000 ? Math.round(xpPerBattle) : Math.round(xpScore),
      avgDamage: avgDamage == null ? null : Math.round(avgDamage),
      winrate,
    });
    if (rows.length > 5000) flushRows();
  }
  flushRows();
  const topByXp = rows;
  // Верхний уровень — тоже белый список: note/credits/topByXp, кредиты
  // санитизируются по полям, а не едут сырыми (AT25).
  const creditsRaw = isPlainObj(src.credits) ? src.credits : null;
  let credits = null;
  if (creditsRaw) {
    const c = {};
    for (const k of ['ok', 'reason', 'message', 'perBattle', 'winrate']) {
      c[k] = safeGetSC(creditsRaw, k);
    }
    credits = {};
    if (typeof c.ok === 'boolean') credits.ok = c.ok;
    if (typeof c.reason === 'string') credits.reason = scrubTrendMessage(c.reason).slice(0, 64);
    if (typeof c.message === 'string') credits.message = scrubTrendMessage(c.message).slice(0, 500);
    if (c.perBattle !== undefined) {
      const perBattle = cleanCount(c.perBattle);
      credits.perBattle = perBattle == null || perBattle > 500000 ? null : Math.round(perBattle);
    }
    if (c.winrate !== undefined) {
      credits.winrate = isNum(c.winrate) && c.winrate >= 0 && c.winrate <= 100 ? c.winrate : null;
    }
  }
  return {
    note: typeof src.note === 'string' ? scrubTrendMessage(src.note).slice(0, 500) : '',
    credits,
    topByXp,
  };
}
function sanitizeTrend(raw) {
  const srcRaw = raw && typeof raw === 'object' ? raw : null;
  if (!srcRaw) return srcRaw;
  // KE11-230: снимок полей через safeGetSC — бросающий getter message
  // не роняет санитизацию тренда.
  const src = {};
  for (const k of [
    'source',
    'minBattles',
    'windowDays',
    'status',
    'battles',
    'message',
    'winrateFrom',
    'winrateTo',
    'firstBattles',
    'firstWins',
    'secondBattles',
    'secondWins',
    'avgDamageDelta',
  ]) {
    src[k] = safeGetSC(srcRaw, k);
  }
  const source = src.source === 'session' ? 'session' : 'snapshots';
  // Порог тренда не опускается ниже 20 боёв чужим minBattles (AT26),
  // окно — целое 2..31 день, как в trend.js.
  // KE13-230: minBattles=9e15 не эхоится в UI — кап капа карьеры.
  const minBattles = Math.min(1000000, Math.max(20, Math.floor(cleanCount(src.minBattles) || 20)));
  const windowDays =
    Number.isInteger(src.windowDays) && src.windowDays >= 2 && src.windowDays <= 31
      ? src.windowDays
      : 7;
  if (src.status !== 'ok') {
    return {
      status: 'insufficient',
      source,
      battles: Math.min(cleanCount(src.battles) || 0, 1000000),
      minBattles,
      windowDays,
      message:
        typeof src.message === 'string' && src.message
          ? scrubTrendMessage(src.message)
          : 'Недостаточно данных: тренд формы появится, когда накопится достаточно боёв',
    };
  }
  const pctOrNull = (v) => (isNum(v) && v >= 0 && v <= 100 ? v : null);
  const from = pctOrNull(src.winrateFrom);
  const to = pctOrNull(src.winrateTo);
  const battles = cleanCount(src.battles);
  const intCount = (v) => {
    const n = cleanCount(v);
    return n != null && Number.isInteger(n) ? n : null;
  };
  const firstBattles = intCount(src.firstBattles);
  const firstWins = intCount(src.firstWins);
  const secondBattles = intCount(src.secondBattles);
  const secondWins = intCount(src.secondWins);
  // Половины обязаны сходиться с итогом и винрейтами: без этого стрелку
  // честно не пересчитать, а доверять готовой нельзя (пакет 6е).
  const halvesOk =
    battles != null &&
    battles <= 1000000 &&
    firstBattles > 0 &&
    secondBattles > 0 &&
    firstWins != null &&
    secondWins != null &&
    firstWins <= firstBattles &&
    secondWins <= secondBattles &&
    battles === firstBattles + secondBattles &&
    from != null &&
    to != null &&
    Math.abs(from - (100 * firstWins) / firstBattles) <= 0.11 &&
    Math.abs(to - (100 * secondWins) / secondBattles) <= 0.11;
  if (!halvesOk || battles < minBattles) {
    return {
      status: 'insufficient',
      source,
      battles: Math.min(battles || 0, 1000000),
      minBattles,
      windowDays,
      message: 'Недостаточно данных: тренд формы появится, когда накопится достаточно боёв',
    };
  }
  // ПАГ3-230: классификация по неокруглённой дельте из половин
  // (from/to уже округлены до 0,1 и съедали значимый сдвиг 0,04).
  const wrDeltaRaw = (100 * secondWins) / secondBattles - (100 * firstWins) / firstBattles;
  const ci = Trend.newcombeWilsonPp(firstWins, firstBattles, secondWins, secondBattles);
  const cls = Trend.classifyDelta(wrDeltaRaw, ci);
  // QC232-DELTA: показываемые from/to/delta/text — ТОЛЬКО единой
  // формулой Trend.trendDisplay. Вторая копия здесь округляла сырую
  // разницу до десятых и расходилась с модулем тренда: 999/2000 ->
  // 1000/2000 печатало «+0,1%» при 50,0/50,0, равные половины —
  // «+0%» со знаком при нуле, 3/700 -> 20/700 — 2,4 вместо 2,5.
  const disp = Trend.trendDisplay(
    { wins: firstWins, battles: firstBattles, winrate: (100 * firstWins) / firstBattles },
    { wins: secondWins, battles: secondBattles, winrate: (100 * secondWins) / secondBattles },
    cls,
    battles,
    minBattles,
  );
  // Белый список полей тренда: сырой note/прочее в UI не едет (AT26).
  return {
    status: 'ok',
    source,
    battles,
    firstBattles,
    firstWins,
    secondBattles,
    secondWins,
    minBattles,
    windowDays,
    winrateFrom: disp.winrateFrom,
    winrateTo: disp.winrateTo,
    winrateDeltaPp: disp.winrateDeltaPp,
    ciLowPp: ci ? ci.lowPp : null,
    ciHighPp: ci ? ci.highPp : null,
    significant: cls.significant,
    avgDamageDelta: (() => {
      // GV21: только десятичная строка; '0x10' — null.
      const raw =
        typeof src.avgDamageDelta === 'string' &&
        /^-?\d+([.,]\d+)?$/.test(src.avgDamageDelta.trim())
          ? Number(src.avgDamageDelta.trim().replace(',', '.'))
          : typeof src.avgDamageDelta === 'string'
            ? null
            : src.avgDamageDelta;
      return isNum(raw) && Math.abs(raw) <= 15000 ? Math.round(raw) : null;
    })(), // 2.2.9: запятая читается, null — честный null
    arrow: cls.arrow,
    label: cls.label,
    text: disp.text,
  };
}
module.exports = {
  sanitizeHistoryChart,
  sanitizeQuests,
  sanitizeFarm,
  sanitizeTrend,
};
