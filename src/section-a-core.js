// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// Blitz Stats — раздел А, ядро (распил порция 23): №6 прогноз
// топ-танков и №11 свой архив сезонов + «где я» по mm_rating.
// Дословно из section-a.js; публичный API прежний — реэкспорт
// оттуда (===), мини-график/парсинг/i18n остались в section-a.js.
const { strictNum, strictInt, strictCount, strictPct, normalizeId, validDateStr, strictIsoMs } =
  require('./strict-num230.js');
const CareerFloorCore = require('./career-floor-core.js'); // FR02-230: сырой сезон до пола

// ПЧИС230: num — только настоящее конечное число; счётчики целые >= 0,
// победы не больше боёв. Невозможное = null, не clamp и не 0.
function validWins(wins, battles) {
  const w = strictCount(wins);
  const b = strictCount(battles);
  return w != null && b != null && w <= b ? w : null;
}

// ---------- №6: прогноз топ-танков ----------
// Прогноз винрейта танка на ближайшие `horizon` боёв. База — своя
// статистика танка со сжатием к карьерному винрейту игрока (приор
// PRIOR_BATTLES боёв: танк на 25 боёв с 80% не обещает 80% дальше).
// Если по потанковым снимкам есть свежая форма за 30 дней (≥20 боёв),
// она весит половину — танк, на котором сейчас идёт, честно выше.
// Интервал — Уилсон 95% по фактическим боям танка. Урон — свой средний
// (разброса по боям API не даёт, интервал не выдумываем).
const FORECAST_PRIOR_BATTLES = 30;
const FORECAST_MIN_BATTLES = 20;

function wilson(wins, battles) {
  if (!(battles > 0)) return null;
  const z = 1.959963984540054;
  const p = wins / battles;
  const z2 = z * z;
  const denom = 1 + z2 / battles;
  const centre = (p + z2 / (2 * battles)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / battles + z2 / (4 * battles * battles))) / denom;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

// Свежая форма танков из потанковых снимков {date:{tankId:{b,w,d}}}:
// дельта между базой на начало окна (последний снимок танка на/до
// cutoff — carry-forward, снимки теперь delta: день содержит только
// изменившиеся танки) и самым поздним снимком танка.
// ПРЕЗ-230 (U03): БЕЗ полного индекса и БЕЗ кэша с сигнатурой по всем
// строкам. Прежняя сигнатура AO04 сканировала все 700×400 записей на
// каждый getState (~100 мс на песочнице) — кэш стоил дороже расчёта.
// Вместо этого обратный скан только нужного: от сегодня назад, пока
// каждый запрошенный танк не найдёт базу на/до cutoff (обычно ~31
// день окна, не 400). Правка снимка на месте видна сразу (AO04),
// устареть нечему. Delta-дни малы — идём по записям дня, full-дни —
// по запрошенным id, что дешевле в конкретный день.
function recentTankForms(tankSnapshots, tankIds, todayStr, windowDays) {
  const forms = new Map();
  if (!tankSnapshots || typeof tankSnapshots !== 'object') return forms;
  const ids = [...new Set(tankIds)];
  if (!ids.length) return forms;
  const dates = Object.keys(tankSnapshots).filter(validDateStr).sort();
  if (dates.length < 2) return forms;
  // Битый todayStr — честный null, не RangeError и не сдвиг окна.
  const today =
    todayStr == null ? dates[dates.length - 1] : validDateStr(todayStr) ? todayStr : null;
  if (!today) return forms;
  const win = strictInt(windowDays);
  // EO08: окно за пределами диапазона Date — clamp, не RangeError.
  const winDays = win != null && win > 0 ? Math.min(win, 3650) : 30;
  const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - winDays * 86400000)
    .toISOString()
    .slice(0, 10);
  const states = new Map();
  for (const id of ids) states.set(id, { last: null, base: null, earliestAfter: null });
  const pointOf = (row, date) => {
    if (!row || typeof row !== 'object') return null;
    const b = strictCount(row.b);
    const w = validWins(row.w, row.b);
    return b == null || w == null ? null : { date: date, b: b, w: w };
  };
  // ПU3-230: три фазы вместо одного скана до базы каждого танка.
  // Full-дни (legacy) раньше заставляли идти все 400 дней: танк
  // «закрывался» только на дате <= cutoff, хотя last/base находятся
  // в первых же днях своих диапазонов. Семантика та же: last —
  // новейшая валидная точка <= today, base — новейшая <= cutoff,
  // earliestAfter — ранняя валидная > cutoff (только без base).
  const scan = (dateOk, field, onlyMissingBase) => {
    const pending = new Set(
      ids.filter((id) => !states.get(id)[field] && (!onlyMissingBase || !states.get(id).base)),
    );
    for (let di = dates.length - 1; di >= 0 && pending.size; di--) {
      const date = dates[di];
      if (!dateOk(date)) continue;
      const day = tankSnapshots[date];
      if (!day || typeof day !== 'object') continue;
      const dayKeys = Object.keys(day);
      const done = [];
      if (dayKeys.length < pending.size) {
        for (const id of dayKeys) {
          if (!pending.has(id)) continue;
          const pt = pointOf(day[id], date);
          if (pt) {
            states.get(id)[field] = pt;
            done.push(id);
          }
        }
      } else {
        for (const id of pending) {
          const pt = pointOf(day[id], date);
          if (pt) {
            states.get(id)[field] = pt;
            done.push(id);
          }
        }
      }
      for (const id of done) pending.delete(id);
    }
  };
  scan((d) => d <= today, 'last', false);
  scan((d) => d <= cutoff, 'base', false);
  // earliestAfter: ранняя точка после cutoff — скан вперёд.
  {
    const pending = new Set(ids.filter((id) => !states.get(id).base));
    for (let di = 0; di < dates.length && pending.size; di++) {
      const date = dates[di];
      if (date <= cutoff || date > today) continue;
      const day = tankSnapshots[date];
      if (!day || typeof day !== 'object') continue;
      const dayKeys = Object.keys(day);
      const done = [];
      if (dayKeys.length < pending.size) {
        for (const id of dayKeys) {
          if (!pending.has(id)) continue;
          const pt = pointOf(day[id], date);
          if (pt) {
            states.get(id).earliestAfter = pt;
            done.push(id);
          }
        }
      } else {
        for (const id of pending) {
          const pt = pointOf(day[id], date);
          if (pt) {
            states.get(id).earliestAfter = pt;
            done.push(id);
          }
        }
      }
      for (const id of done) pending.delete(id);
    }
  }
  for (const id of ids) {
    const st = states.get(id);
    const first = st.base || st.earliestAfter;
    const last = st.last;
    if (!first || !last || first.date === last.date) continue;
    // CO-01-230: база старше окна с запасом — бои длинного срока не
    // выдаются за форму окна (как momentum: span > окно*1.5 — отказ).
    const spanDays = Math.round((Date.parse(last.date) - Date.parse(first.date)) / 86400000);
    if (!(spanDays >= 0) || spanDays > winDays * 1.5) continue;
    const ageDaysZFI = Math.round((Date.parse(today) - Date.parse(last.date)) / 86400000);
    if (!(ageDaysZFI >= 0) || ageDaysZFI > winDays / 2) continue; // ПDH1646D16-ZFI01 конец формы не старше половины окна
    const battles = last.b - first.b;
    const wins = last.w - first.w;
    if (!(battles > 0) || wins < 0 || wins > battles) continue;
    forms.set(id, {
      battles: battles,
      wins: wins,
      winrate: (100 * wins) / battles,
      from: first.date,
      to: last.date,
    });
  }
  return forms;
}
function recentTankForm(tankSnapshots, tankId, todayStr, windowDays) {
  const id = normalizeId(tankId);
  if (id == null) return null;
  return recentTankForms(tankSnapshots, [String(id)], todayStr, windowDays).get(String(id)) || null;
}

// П26EJ-UW05: десятые процента с краевым стражем по сырой доле
// (класс FP04/GR08): доля ниже 1 не печатается 100, выше 0 — не 0.
function pctTenthsEdge(raw) {
  if (raw == null || !Number.isFinite(raw)) return null;
  // П27IP-ZH01R: десятичное half-up, как экран: 1,15% -> 1,2, не 1,1 из float.
  const v = roundHalfUpPlaces(100 * raw, 1);
  return raw < 1 && v >= 100 ? 99.9 : raw > 0 && v <= 0 ? 0.1 : v;
}
// П27IP-ZH01R: half-up до places знаков по строковой записи (класс ZH01).
function roundHalfUpPlaces(v, places) {
  const dec = Math.abs(v).toFixed(10);
  const dotAt = dec.indexOf('.');
  const scale = 10 ** places;
  let units =
    Number(dec.slice(0, dotAt)) * scale + Number(dec.slice(dotAt + 1, dotAt + 1 + places) || 0);
  if (dec[dotAt + 1 + places] >= '5') units += 1;
  return (v < 0 ? -units : units) / scale;
}
function forecastTopTanks(rows, opts) {
  opts = opts || {};
  const horizonIn = strictInt(opts.horizon);
  const horizon = horizonIn != null && horizonIn > 0 ? Math.min(100, horizonIn) : 10; // П25CV-QQ04 0/отрицательный — дефолт, как web
  const limitIn = strictInt(opts.limit);
  const limit = limitIn != null && limitIn > 0 ? Math.min(20, limitIn) : 6; // П25CV-QQ04
  const careerPct = strictPct(opts.careerWinrate);
  const careerWr = careerPct != null ? careerPct / 100 : null;
  const out = [];
  const eligibleByTank = new Map();
  (Array.isArray(rows) ? rows : []).forEach((t) => {
    if (!t || typeof t !== 'object') return;
    const tankId = normalizeId(t.tankId);
    if (tankId == null) return;
    const battles = strictCount(t.battles);
    if (battles == null || battles < FORECAST_MIN_BATTLES) return;
    const wins = validWins(t.wins, battles);
    if (wins == null) return;
    // ПCZ5-230: дубль танка — свежая запись с большим числом боёв,
    // а не первая попавшаяся устаревшая.
    const prev = eligibleByTank.get(tankId);
    if (prev?.conflictZFI) return; // ПDH1646D16-ZFI02 карантин конфликта равных боёв
    if (!prev || battles > prev.battles)
      eligibleByTank.set(tankId, { t: t, tankId: tankId, battles: battles, wins: wins });
    else if (battles === prev.battles && wins !== prev.wins)
      eligibleByTank.set(tankId, { conflictZFI: true }); // ПDH1646D16-ZFI02 порядок строк конфликт не решает
    else if (battles === prev.battles) {
      const nameZFI = typeof t.name === 'string' ? t.name : '';
      const prevNameZFI = typeof prev.t.name === 'string' ? prev.t.name : '';
      if (nameZFI && (!prevNameZFI || nameZFI < prevNameZFI))
        eligibleByTank.set(tankId, { t: t, tankId: tankId, battles: battles, wins: wins }); // ПDH1646D16-ZFI02 детерминированное имя при равных счётчиках
    }
  });
  const eligible = Array.from(eligibleByTank.values()).filter((e) => !e.conflictZFI); // ПDH1646D16-ZFI02
  // ПРЕЗ-230: один обратный скан окна на все eligible-танки.
  const forms = recentTankForms(
    opts.tankSnapshots,
    eligible.map((e) => String(e.tankId)),
    opts.todayStr,
    30,
  );
  eligible.forEach(({ t, tankId, battles, wins }) => {
    const rawWr = wins / battles;
    const prior = careerWr != null ? careerWr : rawWr;
    const shrunk = (wins + prior * FORECAST_PRIOR_BATTLES) / (battles + FORECAST_PRIOR_BATTLES);
    const recentRaw = forms.get(String(tankId)) || null;
    // COREB05-230: свежая форма не может быть больше lifetime танка:
    // снимок новее строки/противоречит ей — форма неизвестна, не прогноз.
    const recent =
      recentRaw && recentRaw.battles <= battles && recentRaw.wins <= wins ? recentRaw : null;
    let forecast = shrunk;
    let basis = careerWr != null ? 'career-tank' : 'tank';
    if (recent && recent.battles >= 20) {
      const recentShrunk =
        (recent.wins + prior * FORECAST_PRIOR_BATTLES) / (recent.battles + FORECAST_PRIOR_BATTLES);
      forecast = 0.5 * shrunk + 0.5 * recentShrunk;
      basis = careerWr != null ? 'recent+career-tank' : 'recent+tank';
    }
    // ПCG3-230: интервал — объединение сырого Wilson и постериора
    // прогноза: и фактический винрейт, и expectedWins внутри своего CI.
    const ciRaw = wilson(wins, battles);
    const ciPost = wilson(
      forecast * (battles + FORECAST_PRIOR_BATTLES),
      battles + FORECAST_PRIOR_BATTLES,
    );
    const ci =
      ciRaw && ciPost
        ? { low: Math.min(ciRaw.low, ciPost.low), high: Math.max(ciRaw.high, ciPost.high) }
        : ciRaw || ciPost;
    const avgIn = strictNum(t.avgDamage);
    // HB32-230: мусорный damageTotal не блокирует валидный damage.
    const totalIn =
      strictCount(t.damageTotal) != null ? strictCount(t.damageTotal) : strictCount(t.damage);
    // KM11-230: мусорный avgDamage (>капа) не блокирует валидный total.
    const avgRaw =
      avgIn != null && avgIn >= 0 && avgIn <= 30000
        ? avgIn
        : totalIn != null
          ? totalIn / battles
          : null;
    // AO05: средний урон выше физически возможного — честный null.
    const avgDamage = avgRaw != null && avgRaw <= 30000 ? Math.round(avgRaw) : null;
    out.push({
      tankId: tankId,
      name: typeof t.name === 'string' && t.name ? [...t.name].slice(0, 128).join('') : 'Танк ' + tankId, /* DH1726D16-ZFU02 обрезка по кодовым точкам */
      battles: battles,
      winrate: rawWr >= 1 ? 100 : rawWr <= 0 ? 0 : Math.min(99.99, Math.max(0.01, roundHalfUpPlaces(100 * rawWr, 2))), // П26DJ-RY03; П27IP-ZH01R half-up
      // П23BX-GR08: прогноз ниже 100 не округляется в 100,00 (и выше 0 — не в 0,00).
      forecastWinrate:
        forecast >= 1
          ? 100
          : forecast <= 0
            ? 0
            : Math.min(99.99, Math.max(0.01, roundHalfUpPlaces(100 * forecast, 2))), // П27IP-ZH01R
      _rawForecast: forecast,
      ciLow: ci ? pctTenthsEdge(ci.low) : null, // П26EJ-UW05
      ciHigh: ci ? pctTenthsEdge(ci.high) : null,
      expectedWins: roundHalfUpPlaces(forecast * horizon, 1), /* DH1726D16-ZFU01 десятые десятичным half-up, как винрейт прогноза */
      expectedWinsLow: ci ? Math.floor(ci.low * horizon) : null,
      expectedWinsHigh: ci ? Math.ceil(ci.high * horizon) : null,
      avgDamage: avgDamage,
      recentBattles: recent ? recent.battles : 0,
      recentWinrate: recent ? pctTenthsEdge(recent.battles > 0 ? recent.wins / recent.battles : null) : null, // П26EJ-UW05
      basis: basis,
      confidence: battles >= 300 ? 'высокая' : battles >= 100 ? 'средняя' : 'низкая',
    });
  });
  // ПCZ5-230: сортировка по сырому прогнозу, не по округлённому.
  out.sort(
    (a, b) => b._rawForecast - a._rawForecast || b.battles - a.battles || ((x, y) => { const s = (v) => { const t = typeof v === 'bigint' ? v.toString() : typeof v === 'number' && Number.isInteger(v) ? BigInt(v).toString() : typeof v === 'string' ? v.trim() : ''; return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : ''; }; const sx = s(x), sy = s(y); return sx === sy ? 0 : !sx ? 1 : !sy ? -1 : sx.length !== sy.length ? sx.length - sy.length : sx < sy ? -1 : 1; })(a.tankId, b.tankId),
  ); // П25CV-QQ06 детерминированный тай-брейк
  out.forEach((r) => {
    delete r._rawForecast;
  });
  return {
    horizon: horizon,
    rows: out.slice(0, limit),
    note:
      'Приблизительный прогноз по вашим боям на танке' +
      (careerWr != null ? ' с поправкой на карьерный винрейт' : '') +
      (careerWr != null
        ? '; интервал — 95% с учётом поправки на карьерный винрейт (объединение фактических боёв и приора прогноза). Это не обещание результата.'
        : '; интервал — 95% по боям танка и приору из его собственного винрейта (объединение фактических боёв и приора прогноза). Это не обещание результата.'),
  };
}

// ---------- №11: сезонный рейтинг — свой архив + «где я» ----------
// Настоящего лидерборда чужих игроков в публичном API нет (исследование
// 11 Dec), топ не выдумываем. Что честно: текущий mm_rating, лига,
// расстояние до следующей лиги и СВОЙ архив наблюдаемых сезонов:
// сезон открывается, когда API отдаёт mm_rating, закрывается, когда
// перестаёт отдавать (межсезонье). Пик и финал фиксируются как есть.
const LEAGUES = [
  { id: 'Bronze', ru: 'Бронза', min: 0 },
  { id: 'Silver', ru: 'Серебро', min: 2000 },
  { id: 'Gold', ru: 'Золото', min: 3000 },
  { id: 'Platinum', ru: 'Платина', min: 4000 },
  { id: 'Diamond', ru: 'Бриллиантовая', min: 5000 }, // П24AF: имя лиги как в игре
];

function leagueOf(mm, calibrationBattlesLeft) {
  // П24AF-230: mm здесь — отображаемый рейтинг сезона (3000+mm_rating*10,
  // конверсия на границе API в wg-accuracy/main-core2), не сырой индекс.
  const rawV = strictNum(mm);
  // ПDH1049D15-YR07: кап шкалы 20000 и лига по округлённому
  // показанному рейтингу внутри самой формулы (PG03/SO06).
  if (rawV == null || rawV <= 0 || rawV > 20000) return null; // ПТОЧ: 0/минус/строка — не Бронза
  const v = Math.round(rawV);
  if (v <= 0) return null;
  if (calibrationBattlesLeft != null && strictInt(calibrationBattlesLeft) !== 0) return null; // калибровка
  let cur = LEAGUES[0];
  for (const l of LEAGUES) if (v >= l.min) cur = l;
  const idx = LEAGUES.indexOf(cur);
  const next = idx + 1 < LEAGUES.length ? LEAGUES[idx + 1] : null;
  return {
    id: cur.id,
    ru: cur.ru,
    next: next ? { id: next.id, ru: next.ru, at: next.min, need: Math.ceil(next.min - v) } : null,
    // KM12-230: до следующей лиги прогресс не 100% (округление 99.96).
    progressPct: next
      ? Math.min(99, Math.max(v > cur.min ? 1 : 0, Math.round((100 * (v - cur.min)) / (next.min - cur.min)))) // ПDH0214D16-TN05
      : 100,
  };
}

// archive: [{accountId, startedAt, endedAt, peakMm, lastMm,
//   ratedBattlesStart, ratedBattlesEnd, ratedWinsStart, ratedWinsEnd}]
// Возвращает {archive, changed} — вход не мутируется.
// П24AF-230: архив до фикса хранил сырой mm_rating (302 вместо 6017).
// Legacy-записи без scale:'display' с пиком/финалом в (0,1700] — сырой
// индекс (старый код писал только mm>0, т.е. рейтинг >3000): конвертируем
// один раз и помечаем, новые записи помечаются при создании.
function legacySeasonMm(e, v) {
  const n = strictNum(v);
  if (n == null) return null;
  return e && e.scale !== 'display' && n > 0 && n <= 1700 ? Math.round(3000 + n * 10) : n;
}
// П26DM-230 SF0146-SF03: регион архива канонизируется (com в na).
function canonArchiveRegion(v) {
  const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null;
}
// П28KC28-KN04: legacy-сезон без региона — исторический eu, как
// голая запись квестов; na/asia его не видят, не усыновляют и в
// экспорт не уносят. Неизвестный регион вызывающего (legacy-вызов
// без региона) прежний вид своего ID сохраняет.
function seasonRegionMatchesKC28(entryRegion, region) {
  const er = canonArchiveRegion(entryRegion);
  const r = canonArchiveRegion(region);
  return er ? r == null || er === r : r == null || r === 'eu';
}
// П29TL29-TL01/TL02: единый гейт калибровки — ratingView и плоские поля
// карьеры web-формы (ratedCalibrationLeft) одним каноном; присутствующий
// битый остаток — прочерк/блок, не показ рейтинга.
function calGateTL(career) {
  const rv = career && typeof career === 'object' && career.ratingView && typeof career.ratingView === 'object' ? career.ratingView : null;
  const raw = rv && rv.calibrationBattlesLeft != null ? rv.calibrationBattlesLeft : career ? career.ratedCalibrationLeft : null;
  const num = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  const left = Number.isSafeInteger(num) && num >= 0 && num <= 1000 ? num : null;
  const recalRaw = rv && rv.isRecalibration != null ? rv.isRecalibration : career ? (career.ratedIsRecalibration != null ? career.ratedIsRecalibration : career.isRecalibration) : null;
  return { left, broken: (raw != null && left == null) || (recalRaw != null && typeof recalRaw !== 'boolean'), calibrating: !!(rv && rv.calibrating === true) || recalRaw === true || (left != null && left > 0) };
}
// Доверенный ratingView: пустой/противоречащий объект legacy-рейтинг
// не открывает — mmRating согласован с показанным, калибровка завершена.
function trustedRatingView(career, mmIn) {
  const rv = career && typeof career === 'object' && career.ratingView && typeof career.ratingView === 'object' && !Array.isArray(career.ratingView) ? career.ratingView : null;
  if (rv?.calibrating !== false) return false;
  const rvMm = strictNum(rv.mmRating);
  if (rvMm == null || rvMm <= 0 || rvMm > 20000 || mmIn == null) return false;
  if (Math.round(rvMm) !== Math.round(mmIn)) return false;
  const leftRaw = rv.calibrationBattlesLeft;
  if (leftRaw != null) {
    const left = typeof leftRaw === 'string' && /^\d+$/.test(leftRaw.trim()) ? Number(leftRaw.trim()) : leftRaw;
    if (!(Number.isSafeInteger(left) && left === 0)) return false;
  }
  return true;
}
function updateSeasonArchive(archive, career, accountId, nowIso, region) {
  let legacyChanged = false;
  const list = (Array.isArray(archive) ? archive : [])
    .filter((e) => e && typeof e === 'object')
    .map((e) => {
      const c = Object.assign({}, e);
      if (c.scale !== 'display') {
        const peak = legacySeasonMm(c, c.peakMm);
        const last = legacySeasonMm(c, c.lastMm);
        if (peak != null && peak !== strictNum(c.peakMm)) c.peakMm = peak;
        if (last != null && last !== strictNum(c.lastMm)) c.lastMm = last;
        if (peak != null || last != null) {
          c.scale = 'display';
          legacyChanged = true;
        }
      }
      for (const kMm of ['peakMm', 'lastMm']) { const vMm = strictNum(c[kMm]); if (c[kMm] != null && (vMm == null || vMm <= 0 || vMm > 20000)) { c[kMm] = null; legacyChanged = true; } } /* ПDH1246D16-ZCX12 отравленный пик/финал архива санитизируется при обновлении, не живёт в store */
      return c;
    });
  const id = normalizeId(accountId);
  const careerIdsZCX = career && typeof career === 'object' ? [career.accountId, career.account_id, career.ownerAccountId, career.owner_account_id].map((v) => normalizeId(v)).filter((v) => v != null) : []; /* ПDH1246D16-ZCX03 владелец карьеры всеми формами метки */
  const careerRegsZCX = career && typeof career === 'object' ? [career.region, career.ownerRegion, career.owner_region].map((v) => canonArchiveRegion(v)).filter(Boolean) : []; /* ПDH1246D16-ZCX03 */
  const careerRawRegsZCX = career && typeof career === 'object' ? [career.region, career.ownerRegion, career.owner_region].filter((v) => v != null && String(v).trim() !== '') : []; /* ПDH1246D16-ZCX03 */
  if (!career || typeof career !== 'object' || id == null || careerIdsZCX.some((v) => v !== id) || new Set(careerRegsZCX).size > 1 || careerRawRegsZCX.some((v) => !canonArchiveRegion(v)) || (canonArchiveRegion(region) && careerRegsZCX.length && canonArchiveRegion(region) !== careerRegsZCX[0]))
    return { archive: list, changed: legacyChanged }; /* ПDH1246D16-ZCX03 чужая/конфликтная карьера сезон текущего не открывает */
  const mmRaw = career.ratedMmRating;
  const mmIn = strictNum(mmRaw);
  // П25BO-230: legacy сырой mm <=1700 без ratingView архив не открывает
  // и пик не отравляет (302 не становится пиком сезона).
  const mm = mmIn != null && mmIn <= 1700 && !trustedRatingView(career, mmIn) ? null : mmIn; // пустой ratingView архив не открывает
  // П24AF-230: калибровка — рейтинг временно не публикуется, сезон
  // при этом идёт: не открываем и не закрываем архив по этому null.
  const gateTL = calGateTL(career); // П29TL29-TL02 калибровка блокирует архив независимо от присутствия рейтинга
  if (gateTL.calibrating || gateTL.broken) return { archive: list, changed: legacyChanged };
  // mm отсутствует = межсезонье (сезон закрывается). mm есть, но
  // невозможен (<=0/строка/NaN) — данные битые: сезон НЕ открываем и
  // существующий НЕ закрываем по мусору.
  if (mmRaw != null && (mm == null || mm <= 0 || mm > 20000))
    return {
      archive: list,
      changed: legacyChanged,
    }; /* П25CI-PG03: рейтинг выше шкалы 20000 — не факт */
  // П26DP-SO01: рейтинг без доказуемых боёв сезона и без явно
  // завершённой калибровки архив не открывает и существующий не
  // закрывает (тот же гейт SE03, что при построении карьеры).
  const archiveCalLeft = gateTL.left; // П29TL29-TL01 плоский остаток тоже гейт
  if (
    mm != null &&
    (strictCount(career.ratedBattlesSeason) === 0 || // П28JC-ZS05 явные 0 боёв сезона закрывают архив при любом остатке калибровки
      (!(strictCount(career.ratedBattlesSeason) > 0) && archiveCalLeft !== 0))
  )
    return { archive: list, changed: legacyChanged };
  const reg = canonArchiveRegion(region) || careerRegsZCX[0] || null; /* ПDH1246D16-ZCX03 */
  // П26DM-230 SF0146-SF03: открытый сезон ищется по паре ID+регион;
  // legacy без региона усыновляется первым известным регионом ниже.
  const entryOwnerZCX = (e) => { const ids = [e.accountId, e.account_id, e.ownerAccountId, e.owner_account_id].map((v) => normalizeId(v)).filter((v) => v != null); return ids.length && ids.every((v) => v === id); }; const entryRegionZCX = (e) => [e.region, e.ownerRegion, e.owner_region].find((v) => v != null && String(v).trim() !== ''); /* ПDH1246D16-ZCX03 запись архива владельцем всеми формами */
  const opens = list.filter((e) => entryOwnerZCX(e) && !e.endedAt && seasonRegionMatchesKC28(entryRegionZCX(e), reg)); /* ПDH1246D16-ZCX03 */ // П28KC28-KN04
  const open = opens[0] || null;
  let changed = legacyChanged;
  // AO03: битый nowIso не открывает/не закрывает сезон (endedAt=undefined
  // навсегда ломал архив); обновления пика без метки времени допустимы.
  // KM13-230: реальный календарь (2026-02-30 Date.parse перекатывает).
  const nowMs = strictIsoMs(nowIso);
  const nowValid =
    nowMs != null &&
    nowMs <= Date.now() + 300000; /* П25CI-PG09+П28LY28-MB03: будущая метка сверх допуска рассинхрона часов 5 мин сезон не открывает/не закрывает (было +24 ч: startedAt/endedAt завтра) */
  // Дубли открытых сезонов одного аккаунта (123 vs "123") схлопываем
  // ПCY22-230: даже при битом nowIso дубль не остаётся открытым.
  for (const dup of opens.slice(1)) {
    dup.endedAt = nowValid && !(strictIsoMs(dup.startedAt) != null && nowMs < strictIsoMs(dup.startedAt))
      ? nowIso
      : strictIsoMs(dup.startedAt) != null
        ? dup.startedAt
        : new Date(0).toISOString();
    const dupPeak = strictNum(dup.peakMm);
    const openPeak = strictNum(open.peakMm);
    if (dupPeak != null && (openPeak == null || dupPeak > openPeak)) open.peakMm = dupPeak;
    // KM14-230: слияние дублей не теряет финальные счётчики дубля:
    // пара (бои, победы) с большим числом боёв — самая свежая правда.
    const dupEnd = strictCount(dup.ratedBattlesEnd);
    const openEnd = strictCount(open.ratedBattlesEnd);
    if (dupEnd != null && (openEnd == null || dupEnd > openEnd)) {
      open.ratedBattlesEnd = dupEnd;
      const dupWins = strictCount(dup.ratedWinsEnd);
      open.ratedWinsEnd = dupWins != null && dupWins <= dupEnd ? dupWins : null;
    }
    changed = true;
  }
  // FR02-230: архив питается сырым сезонным счётчиком, не карьерой с
  // полом (иначе бои нового сезона невидимы, пока не перегонят пол).
  const rawSeason = CareerFloorCore.rawRatedSeason(id, reg); // PZ01 пара ID+регион
  const seasonB = strictCount(career.ratedBattlesSeason);
  const rb =
    seasonB != null
      ? seasonB
      : rawSeason &&
          strictCount(career.ratedBattles) != null &&
          strictCount(career.ratedBattles) > rawSeason.battles
        ? rawSeason.battles
        : strictCount(career.ratedBattles);
  const rw =
    rb != null
      ? validWins(
          seasonB != null
            ? career.ratedWinsSeason
            : rb === (rawSeason && rawSeason.battles)
              ? rawSeason.wins
              : career.ratedWins,
          rb,
        )
      : null;
  // П29PX01: тождество сезона — номер сезона и сброс сезонного
  // счётчика боёв: новый сезон без наблюдаемого межсезонья не
  // наследует пик/бои/винрейт старого. Малый откат счётчика API
  // (меньше половины конца) сезон не закрывает.
  const seasonIdRaw = strictInt(career.ratingView && career.ratingView.currentSeason != null ? career.ratingView.currentSeason : career.ratedCurrentSeason);
  const seasonId = seasonIdRaw != null && seasonIdRaw > 0 && seasonIdRaw <= 10000 ? seasonIdRaw : null;
  const openSeasonRaw = open ? strictInt(open.season != null ? open.season : open.currentSeason) : null;
  const openSeason = openSeasonRaw != null && openSeasonRaw > 0 && openSeasonRaw <= 10000 ? openSeasonRaw : null;
  const openEndB = open ? strictCount(open.ratedBattlesEnd) : null;
  const openStartedMs = open ? strictIsoMs(open.startedAt) : null;
  const closeStampOk = nowValid && !(openStartedMs != null && nowMs < openStartedMs); // ПDH0626D16-XD02 откат часов сезон не закрывает инверсией
  const rolloverSignal =
    mm != null &&
    open &&
    ((seasonId != null && openSeason != null && seasonId !== openSeason) ||
      (seasonB != null && openEndB != null && openEndB > 0 && seasonB * 2 < openEndB && !(seasonId != null && openSeason != null)));
  const seasonRollover =
    mm != null &&
    open &&
    closeStampOk &&
    ((seasonId != null && openSeason != null && seasonId !== openSeason) ||
      (seasonB != null && openEndB != null && openEndB > 0 && seasonB * 2 < openEndB && !(seasonId != null && openSeason != null)));
  if (seasonRollover) {
    open.endedAt = nowIso;
    list.push({
      scale: 'display',
      season: seasonId,
      accountId: id,
      region: reg,
      startedAt: nowIso,
      endedAt: null,
      peakMm: mm,
      lastMm: mm,
      // Сезонный счётчик известен — начало сезона 0, бои нового сезона
      // видны целиком, а не дельтой с момента обнаружения смены.
      ratedBattlesStart: seasonB != null && rb === seasonB ? 0 : rb,
      ratedBattlesEnd: rb,
      ratedWinsStart: seasonB != null && rb === seasonB ? 0 : rw,
      ratedWinsEnd: rw,
    });
    changed = true;
  } else if (mm != null) {
    if (!open && nowValid) {
      list.push({
        scale: 'display', // П24AF-230: peak/last — рейтинг сезона, не сырой mm
        season: seasonId, // П29PX01
        accountId: id,
        region: reg, // П26DM-230 SF0146-SF03
        startedAt: nowIso,
        endedAt: null,
        peakMm: mm,
        lastMm: mm,
        ratedBattlesStart: rb,
        ratedBattlesEnd: rb,
        ratedWinsStart: rw,
        ratedWinsEnd: rw,
      });
      changed = true;
    } else if (open && rolloverSignal && !closeStampOk) {
      // ПDH0626D16-XD02 новый сезон при откате часов пик старого не переписывает: воздержание до честной метки
    } else if (open) {
      if (openSeason == null && seasonId != null) { open.season = seasonId; changed = true; } // П29PX01 legacy-запись получает тождество
      if (canonArchiveRegion(open.region) == null && reg != null) { open.region = reg; changed = true; } // П26DM-230 SF0146-SF03 legacy усыновлён
      const peak = strictNum(open.peakMm);
      if (peak == null || peak <= 0 || mm > peak) {
        open.peakMm = mm;
        changed = true;
      }
      if (open.lastMm !== mm) {
        open.lastMm = mm;
        changed = true;
      }
      // ПLY7-230: пара (бои, победы) обновляется атомарно: победы
      // только вместе с не меньшим числом боёв и не выше дельты
      // боёв от начала сезона. Откат счётчиков API (боёв меньше,
      // побед больше) не даёт 80 побед на 5 боёв дельты архива.
      const curB = strictCount(open.ratedBattlesEnd);
      const curW = strictCount(open.ratedWinsEnd);
      if (rb != null && (curB == null || rb >= curB)) {
        if (curB == null || rb > curB) {
          open.ratedBattlesEnd = rb;
          changed = true;
        }
        const bStart = strictCount(open.ratedBattlesStart);
        const wStart = strictCount(open.ratedWinsStart);
        const deltaOk =
          bStart == null || wStart == null || rw == null || rw - wStart <= rb - bStart;
        if (rw != null && deltaOk && (curW == null || rw > curW)) {
          open.ratedWinsEnd = rw;
          changed = true;
        }
      }
    }
  } else if (open && closeStampOk) {
    const liveSeasonWN = (seasonId != null && openSeason != null && seasonId === openSeason && seasonB != null && seasonB > 0 && (openEndB == null || seasonB >= openEndB)) || (seasonB != null && openEndB != null && seasonB > openEndB); // WN13 частичный ответ без рейтинга живой сезон не закрывает
    if (liveSeasonWN) { if (rb != null && (openEndB == null || rb > openEndB)) { open.ratedBattlesEnd = rb; const curWWN = strictCount(open.ratedWinsEnd); if (rw != null && (curWWN == null || rw > curWWN)) open.ratedWinsEnd = rw; changed = true; } } // WN13 бои живого сезона не теряются
    else { open.endedAt = nowIso; changed = true; }
  }
  // ПLY7-230: уже невозможная пара в архиве (побед дельты больше
  // боёв дельты) не живёт дальше как факт: победы конца честно
  // null, бои и даты сезона сохраняются.
  if (open) {
    const bS = strictCount(open.ratedBattlesStart);
    const bE = strictCount(open.ratedBattlesEnd);
    const wS = strictCount(open.ratedWinsStart);
    const wE = strictCount(open.ratedWinsEnd);
    if (
      wE != null &&
      ((bE != null && wE > bE) || (bS != null && bE != null && wS != null && wE - wS > bE - bS))
    ) {
      open.ratedWinsEnd = null;
      changed = true;
    }
  }
  // Архив не растёт бесконечно: последние 24 сезона, но AO02 — открытый
  // сезон обрезка не выбрасывает (иначе следующий апдейт откроет дубль).
  let trimmed = list;
  if (list.length > 24) {
    // HB13-230: cap 24 — общий, включая открытые сезоны чужих аккаунтов;
    // открытый сезон текущего аккаунта сохраняем первым (AO02), дальше —
    // самые свежие записи, порядок архива не меняем.
    const keep = new Set(list.filter((e) => !e.endedAt && entryOwnerZCX(e) && seasonRegionMatchesKC28(entryRegionZCX(e), reg))); /* ПDH1246D16-ZCX03 */ // П26DM-230 SF0146-SF03 + П28KC28-KN04
    /* DH0709D16-WQ04: свежесть — по дате начала сезона, а не по позиции
       в списке: импортированный/слитый архив не по хронологии обрезка
       новейший сезон не выбрасывает; битые даты — последними, при
       равных датах позже стоящий в списке свежее (прежний порядок). */
    const byStartWQ = list
      .map((e, i) => ({ e, i, ms: strictIsoMs(e.startedAt) }))
      .sort((a, b) => (a.ms == null ? 1 : 0) - (b.ms == null ? 1 : 0) || (b.ms || 0) - (a.ms || 0) || b.i - a.i);
    for (const x of byStartWQ) {
      if (keep.size >= 24) break;
      keep.add(x.e);
    }
    trimmed = list.filter((e) => keep.has(e));
  }
  return { archive: trimmed, changed: changed || trimmed.length !== list.length };
}

function seasonView(career, archive, accountId, region) { // П26DM-230 SF0146-SF03
  const careerForeignNA = !!(career && typeof career === 'object' && ([career.accountId, career.account_id, career.ownerAccountId, career.owner_account_id].map((v) => normalizeId(v)).filter((v) => v != null).some((v) => v !== normalizeId(accountId)) || [career.region, career.ownerRegion, career.owner_region].map((v) => canonArchiveRegion(v)).filter(Boolean).some((v) => canonArchiveRegion(region) && v !== canonArchiveRegion(region)))); /* ПDH1246D16-ZCX03 чужая карьера всеми формами метки в виде сезона */
  const mmIn = career && typeof career === 'object' && !careerForeignNA ? strictNum(career.ratedMmRating) : null;
  const gateTL = !careerForeignNA ? calGateTL(career) : { left: null, broken: false, calibrating: false }; // П29TL29-TL01 оба источника, чужая карьера — прочерк
  const calLeft = gateTL.left;
  const calibrating = gateTL.calibrating;
  // П24AF-230: в калибровке игра рейтинг не показывает — и мы не показываем.
  // П25BO-230: legacy-store до П24AF хранил сырой mm (302 вместо 6017) без
  // ratingView; значение <=1700 без ratingView неотличимо от сырого индекса
  // (потолок сырого 1700) — честный прочерк до свежего API, не 302/Бронза.
  // Настоящий рейтинг <=1700 приходит только с ratingView и показывается.
  const legacyRawMm = mmIn != null && mmIn <= 1700 && !trustedRatingView(career, mmIn); // пустой/противоречащий ratingView — не доказательство шкалы
  // П26DP-SO01: показ — тот же гейт SE03: рейтинг и лига только при
  // боях сезона больше нуля либо явно завершённой калибровке;
  // сохранённая/импортированная карьера гейт не обходит.
  const seasonBattlesGate = career ? strictCount(career.ratedBattlesSeason) : null;
  const noSeasonRating =
    seasonBattlesGate === 0 || (!(seasonBattlesGate > 0) && calLeft !== 0); // П27HU-YO10
  const mm =
    !calibrating && !gateTL.broken && !legacyRawMm && !noSeasonRating && mmIn != null && mmIn > 0 && mmIn <= 20000
      ? mmIn
      : null; /* П25CI-PG03 */
  const id = normalizeId(accountId);
  const viewReg = canonArchiveRegion(region) || (careerForeignNA ? null : [career && career.region, career && career.ownerRegion, career && career.owner_region].map((v) => canonArchiveRegion(v)).find(Boolean) || null); /* ПDH1246D16-ZCX03 */ // П28NA28-NA01
  const mine = (Array.isArray(archive) ? archive : [])
    .filter((e) => e && typeof e === 'object' && id != null && [e.accountId, e.account_id, e.ownerAccountId, e.owner_account_id].map((v) => normalizeId(v)).filter((v) => v != null).length && [e.accountId, e.account_id, e.ownerAccountId, e.owner_account_id].map((v) => normalizeId(v)).filter((v) => v != null).every((v) => v === id) && seasonRegionMatchesKC28([e.region, e.ownerRegion, e.owner_region].find((v) => v != null && String(v).trim() !== ''), viewReg)) /* ПDH1246D16-ZCX03 */ // П26DM-230 SF0146-SF03 + П28KC28-KN04 вид по паре ID+регион, legacy без региона — eu
    /* DH0709D16-WQ04: порядок — по дате начала (новейший первым), а не
       reverse позиции: архив не по хронологии старейший новейшим не
       называет; битая/инвертированная дата — в конец, равные даты —
       позже стоящий первым, как прежний reverse. */
    .map((e, i) => {
      const sMs = strictIsoMs(e.startedAt);
      const eMs = strictIsoMs(e.endedAt);
      const futureMs = Date.now() + 300000;
      return { e, i, ms: sMs != null && sMs <= futureMs && !(eMs != null && sMs > eMs) ? sMs : null };
    })
    .sort((a, b) => (a.ms == null ? 1 : 0) - (b.ms == null ? 1 : 0) || (b.ms || 0) - (a.ms || 0) || b.i - a.i)
    .map((x) => x.e)
    .map((e) => {
      const bStart = strictCount(e.ratedBattlesStart);
      const bEnd = strictCount(e.ratedBattlesEnd);
      const wStart = strictCount(e.ratedWinsStart);
      const wEnd = strictCount(e.ratedWinsEnd);
      const battles = bStart != null && bEnd != null && bEnd >= bStart ? bEnd - bStart : null;
      const wins = wStart != null && wEnd != null && wEnd >= wStart ? wEnd - wStart : null;
      const peakIn = legacySeasonMm(e, e.peakMm); // П24AF: legacy-архив сырого mm
      const lastIn = legacySeasonMm(e, e.lastMm);
      const last = lastIn != null && lastIn > 0 && lastIn <= 20000 ? lastIn : null; /* П25CI-PG03 */
      // HB14-230: peak<last — противоречие: пик честно null, не две цифры.
      const peak =
        peakIn != null && peakIn > 0 && peakIn <= 20000 && !(last != null && peakIn < last)
          ? peakIn
          : null; /* П25CI-PG03 */
      const startMsRaw = strictIsoMs(e.startedAt);
      const endMsRaw = strictIsoMs(e.endedAt);
      const futureLimitMs = Date.now() + 300000;
      const startMs = startMsRaw != null && startMsRaw <= futureLimitMs ? startMsRaw : null;
      const endMs = endMsRaw != null && endMsRaw <= futureLimitMs ? endMsRaw : null;
      // ПLY6-230: начало позже конца — противоречивая запись: честный
      // null дат/открытости и цифр сезона, а не закрытый факт.
      const inverted = (startMs != null && endMs != null && startMs > endMs) || (startMsRaw != null && startMs == null);
      return {
        season: (() => { const sv = strictInt(e.season != null ? e.season : e.currentSeason); return sv != null && sv > 0 && sv <= 10000 ? sv : null; })(), // П29PX01
        // KM13-230: несуществующие календарные даты — null, не rollover.
        startedAt: !inverted && startMs != null ? e.startedAt : null,
        endedAt: !inverted && endMs != null ? e.endedAt : null,
        // EO09: битый endedAt — сезон не доказан закрытым: open=true
        // согласован с endedAt=null, а не противоречит ему.
        open: inverted ? null : endMs == null,
        // П30VI07: инверсия дат — пик/последний/лига пика тоже честный
        // null, как даты/бои/винрейт (обещание LY6 целиком).
        peakMm: !inverted && peak != null ? Math.round(peak) : null,
        lastMm: !inverted && last != null ? Math.round(last) : null,
        peakLeague: !inverted && peak != null && leagueOf(Math.round(peak)) ? leagueOf(Math.round(peak)).ru : null, // П26DP-SO06
        battles: inverted ? null : battles,
        winrate:
          !inverted && battles != null && battles > 0 && wins != null && wins <= battles
            ? wins >= battles
              ? 100
              : wins <= 0
                ? 0
                : Math.min(99.9, Math.max(0.1, Number((2000n * BigInt(wins) + BigInt(battles)) / (2n * BigInt(battles))) / 10)) /* DH2349D16-ZKR02 точный half-up десятых из счётчиков */
            : null,
      };
    });
  // П24AF-230: бои/победы СЕЗОНА — сырой счётчик API (ratedBattlesSeason),
  // а не карьерный пол ratedBattles (у владельца 570/326, не 6894/56,31%).
  // Нет сезонного счётчика — честный null («—»), карьера не подставляется.
  const seasonBattles = career && !careerForeignNA ? strictCount(career.ratedBattlesSeason) : null; // П28NA28-NA01
  const seasonWinsIn = career && !careerForeignNA ? strictCount(career.ratedWinsSeason) : null;
  const seasonWins =
    seasonBattles != null && seasonWinsIn != null && seasonWinsIn <= seasonBattles
      ? seasonWinsIn
      : null;
  const seasonIdIn = career && !careerForeignNA ? strictInt(career.ratingView && career.ratingView.currentSeason != null ? career.ratingView.currentSeason : career.ratedCurrentSeason) : null; // П28NA28-NA01 + П29TL29-TL01 плоский номер сезона не теряется
  const updRawWN = career && !careerForeignNA ? (career.updatedAt != null ? career.updatedAt : career.fetchedAt) : null; const updMsWN = typeof updRawWN === 'number' && Number.isFinite(updRawWN) ? (updRawWN > 0 && updRawWN < 1e11 ? updRawWN * 1000 : updRawWN) : typeof updRawWN === 'string' ? strictIsoMs(updRawWN) : null; const dataUpdatedAtWN = updMsWN != null && updMsWN >= Date.UTC(2014, 0, 1) && updMsWN <= Date.now() + 864e5 ? new Date(updMsWN).toISOString() : null; const dataStaleWN = dataUpdatedAtWN != null && Date.now() - updMsWN > 2 * 864e5; // WN14
  return {
    dataUpdatedAt: dataUpdatedAtWN, dataStale: dataStaleWN, // WN14 давность данных сезона
    mmRating: mm != null ? Math.round(mm) : null,
    league: leagueOf(mm != null ? Math.round(mm) : null, calLeft), // П26DP-SO06: лига по показанному (округлённому) рейтингу
    calibrating: calibrating,
    calibrationBattlesLeft:
      calLeft != null && calLeft >= 0 && calLeft <= 1000 ? calLeft : null /* П25CI-PG03 */,
    currentSeason:
      seasonIdIn != null && seasonIdIn > 0 && seasonIdIn <= 10000
        ? seasonIdIn
        : null /* П25CI-PG03 */,
    // Место в лиге и даты сезона API не публикует — прочерк, не выдумка
    // из боёв/рейтинга (у владельца в игре 641/173318, сезон 04.10–01.01).
    position: null,
    seasonBattles: seasonBattles,
    seasonWins: seasonWins,
    seasonWinrate:
      seasonBattles != null && seasonBattles > 0 && seasonWins != null
        ? seasonWins >= seasonBattles
          ? 100
          : seasonWins <= 0
            ? 0
            : Math.min(99.99, Math.max(0.01, Number((20000n * BigInt(seasonWins) + BigInt(seasonBattles)) / (2n * BigInt(seasonBattles))) / 100)) /* DH2349D16-ZKR03 точный half-up сотых, паритет web */
        : null,
    ratedBattles: career && !careerForeignNA ? strictCount(career.ratedBattles) : null, // П28NA28-NA01
    ratedWinrate:
      career && !careerForeignNA && strictCount(career.ratedBattles) > 0 ? strictPct(career.ratedWinrate) : null,
    archive: mine,
    note: 'Рейтинг и лига — из API (mm_rating пересчитан в рейтинг сезона, как в игре). Место в лиге и даты сезона публичный API не публикует — там прочерк, а не выдуманная цифра. Архив — ваши сезоны с момента наблюдений приложения.' + (dataUpdatedAtWN ? ' Данные обновлено: ' + dataUpdatedAtWN.slice(0, 10) + (dataStaleWN ? ' — данные устарели, сезон мог смениться.' : '') : ''), // WN14
  };
}

// HP1339-03-230: латинские гомоглифы внутри кириллического слова
// («Пoбеда», «Урoн», «Oпыт») сворачиваются в кириллицу, как уже для
// имени танка (SHOT230). Чисто латинские слова (damage/victory) не
// трогаем: фолдинг только смешанных слов с кириллицей.
const OCR_MIXED_FOLD = {
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  n: 'и',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
};
function foldMixedOcrWords(s) {
  // DH1814-MQ05: цифра 0 вместо буквы о внутри кириллического слова
  // («П0беда», «Ур0н», «0пыт») сворачивается до парсинга подписей;
  // числа (0 рядом с цифрой) не трогаются.
  const zeroAsO = String(s)
    .replace(/(?<=[\u0400-\u04ff])0(?=[\u0400-\u04ff])/g, 'о')
    .replace(/(^|[^\p{L}\d])0(?=[\u0400-\u04ff]{2})/gu, '$1о');
  return zeroAsO.replace(/[\p{L}]+/gu, (w) =>
    /[\u0400-\u04ff]/.test(w) ? w.replace(/[abcehkmnoptxy]/g, (ch) => OCR_MIXED_FOLD[ch]) : w,
  );
}
function ocrResultLayout(lower) {
  // HP1339-01-230: колоночный порядок «число перед подписью»
  // («3056 Урон 1234 Опыт 23456 Кредиты 3 Фраги») раньше сдвигал все
  // значения: подпись забирала число следующей колонки и давала
  // high-запись с выдуманными цифрами. Цепочка из >=3 пар
  // число+подпись подряд, не предварённая подписью поля и не
  // завершённая числом после последней подписи, — однозначный
  // колоночный порядок: число относится к своей подписи. Цепочка
  // из 2 пар неоднозначна (тот же токен-ряд даёт обрезанный обычный
  // порядок) — эти поля честно null, а не сдвинутая догадка.
  const labelStem =
    // DH1549-JN05: stem — тот же словарь подписей, что field(): уничтожено/destroyed тоже.
    '(?:урон\\p{L}*|опыт\\p{L}*|кредит\\p{L}*|фраг\\p{L}*|уничтожен\\p{L}*|шкод\\p{L}*|досвід\\p{L}*|damage|experience|credits?|frags?|kills?|vehicles destroyed|destroyed|xp|danno|esperienza|crediti|distrutti)'; /* DH2026D16-ZIH03 */
  // П26DS-SZ01: число пары — одно число или валидные тысячи (3 056),
  // а не склейка двух чисел («2000 900 Опыт» прятала смешанный порядок
  // и кредиты становились опытом с высокой уверенностью).
  const pairRe = new RegExp(
    '([+-]?(?:\\d{1,3}(?:[ \\u00a0.,\'’]\\d{3})+|\\d+))[ \\t]+(' + labelStem + ')(?![\\p{L}])', // ZM04
    'giu',
  );
  const pairs = [];
  for (let pm = pairRe.exec(lower); pm !== null; pm = pairRe.exec(lower)) {
    const prev = pairs[pairs.length - 1];
    if (prev && /^[ \t]+$/.test(lower.slice(prev.end, pm.index))) prev.chain.push(pm);
    else pairs.push({ start: pm.index, chain: [pm] });
    pairs[pairs.length - 1].end = pm.index + pm[0].length;
  }
  let numberFirst = false;
  const ambiguousStems = new Set();
  const mixedRanges = []; /* П26EF-UK01 вторичный блок не переворачивает раскладку */
  const labelFirstCount = (lower.match(new RegExp(labelStem + '[ \\t]*[:=][ \\t]*[+-]?\\d', 'giu')) || []).length;
  for (const group of pairs) {
    const beforeText = lower.slice(Math.max(0, group.start - 32), group.start);
    const afterText = lower.slice(group.end, group.end + 16);
    const precededByLabel = new RegExp(labelStem + '[ \\t]*[:=]?[ \\t]*$', 'iu').test(beforeText);
    const followedByNumber = /^[ \t]*[:=]?[ \t]*[+-]?\d/.test(afterText);
    if (precededByLabel || followedByNumber) continue;
    if (group.chain.length >= 3) { if (labelFirstCount >= 2) mixedRanges.push({ start: group.start, end: group.end }); else numberFirst = true; }
    else if (group.chain.length === 2)
      for (const p of group.chain) {
        // DH1504-IY01: stem канонизируется к словарю полей section-a
        // для всех языков подписей, а не slice(0,4) встречного написания:
        // EN/UK-цепочка обязана давать null так же, как RU.
        const w = p[2].toLowerCase();
        ambiguousStems.add(
          /^(урон|шкод|damage|danno)/.test(w)
            ? 'урон'
            : /^(опыт|досвід|experience|xp|esperienza)/.test(w)
              ? 'опыт'
              : /^(кредит|credits?|crediti)/.test(w) /* DH2026D16-ZIH03 */
                ? 'кред'
                : 'фраг',
        );
      }
  }
  return { numberFirst, ambiguousStems, mixedRanges };
}

module.exports = {
  validWins: validWins,
  forecastTopTanks: forecastTopTanks,
  recentTankForm: recentTankForm,
  leagueOf: leagueOf,
  updateSeasonArchive: updateSeasonArchive,
  seasonView: seasonView,
  FORECAST_MIN_BATTLES: FORECAST_MIN_BATTLES,
  foldMixedOcrWords: foldMixedOcrWords,
  ocrResultLayout: ocrResultLayout,
};
