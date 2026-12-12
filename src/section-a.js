// Blitz Stats — раздел А списка 2.2.8 (пакет П1): чистые функции.
// №6 прогноз топ-танков, №11 свой архив сезонов + «где я» по mm_rating,
// №13 мини-график формы, №3 фундамент парсинга экрана результатов,
// №17 фундамент i18n (RU по умолчанию). Без сети, без выдуманных цифр:
// нет данных — честный null/«недостаточно данных».

const Trend = require('./trend.js');
const { strictNum, strictInt, strictCount, strictPct, normalizeId, validDateStr } =
  require('./strict-num230.js');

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

// Свежая форма танка из потанковых снимков {date:{tankId:{b,w,d}}}:
// дельта между базой на начало окна (последний снимок танка на/до
// cutoff — carry-forward, снимки теперь delta: день содержит только
// изменившиеся танки) и самым поздним снимком танка.
// ПСКАЛ3-230: даты сортируются ОДИН раз и строится индекс по танкам
// (было: Object.keys().sort() 400 дат на каждый из 700 танков в
// каждом getState). Индекс кэшируется по идентичности объекта
// снимков + сигнатуре (число дат, последняя дата, записи/сумма боёв
// последнего дня): recordTankSnapshots пишет только сегодняшний день,
// prune/импорт заменяют объект целиком — кэш не врёт.
const tankFormIndexCache = new WeakMap();
function tankFormIndex(tankSnapshots) {
  if (!tankSnapshots || typeof tankSnapshots !== 'object') return null;
  const dates = Object.keys(tankSnapshots).filter(validDateStr).sort();
  if (dates.length < 2) return null;
  // AO04: сигнатура по ВСЕМ строкам (хеш id+b+w по всем датам):
  // правка старого снимка на месте не должна отдавать устаревшую форму.
  let hash = 2166136261;
  const mix = (n) => {
    hash ^= n & 0xffffffff;
    hash = Math.imul(hash, 16777619);
  };
  for (const d of dates) {
    const day = tankSnapshots[d];
    if (!day || typeof day !== 'object') continue;
    for (const id of Object.keys(day)) {
      const row = day[id];
      if (!row || typeof row !== 'object') continue;
      for (let i = 0; i < id.length; i++) mix(id.charCodeAt(i));
      mix(typeof row.b === 'number' ? row.b : -1);
      mix(typeof row.w === 'number' ? row.w : -1);
    }
  }
  const sig = dates.length + '|' + dates[0] + '|' + dates[dates.length - 1] + '|' + (hash >>> 0);
  const hit = tankFormIndexCache.get(tankSnapshots);
  if (hit && hit.sig === sig) return hit;
  const byTank = new Map();
  for (const d of dates) {
    const day = tankSnapshots[d];
    if (!day || typeof day !== 'object') continue;
    for (const id of Object.keys(day)) {
      const row = day[id];
      if (!row || typeof row !== 'object') continue;
      const b = strictCount(row.b);
      const w = validWins(row.w, row.b);
      if (b == null || w == null) continue;
      let series = byTank.get(id);
      if (!series) {
        series = [];
        byTank.set(id, series);
      }
      series.push({ date: d, b: b, w: w });
    }
  }
  const index = { sig: sig, dates: dates, byTank: byTank };
  tankFormIndexCache.set(tankSnapshots, index);
  return index;
}
function recentTankFormFromIndex(index, tankId, todayStr, windowDays) {
  if (!index) return null;
  const id = normalizeId(tankId);
  if (id == null) return null;
  const dates = index.dates;
  // Битый todayStr — честный null, не RangeError и не сдвиг окна.
  const today =
    todayStr == null ? dates[dates.length - 1] : validDateStr(todayStr) ? todayStr : null;
  if (!today) return null;
  const win = strictInt(windowDays);
  const cutoff = new Date(
    Date.parse(today + 'T00:00:00Z') - (win != null && win > 0 ? win : 30) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  const series = index.byTank.get(String(id));
  if (!series || series.length < 2) return null;
  // ПСКАЛ3-230: обратный скан — last и baseline у конца серии,
  // не вся серия на каждый танк (700×400 на getState).
  let first = null;
  let last = null;
  for (let i = series.length - 1; i >= 0; i--) {
    const point = series[i];
    if (point.date > today) continue;
    if (!last) last = point;
    if (point.date <= cutoff) {
      first = point;
      break;
    }
    first = point;
  }
  if (!first || !last || first.date === last.date) return null;
  const battles = last.b - first.b;
  const wins = last.w - first.w;
  if (!(battles > 0) || wins < 0 || wins > battles) return null;
  return {
    battles: battles,
    wins: wins,
    winrate: (100 * wins) / battles,
    from: first.date,
    to: last.date,
  };
}
function recentTankForm(tankSnapshots, tankId, todayStr, windowDays) {
  return recentTankFormFromIndex(tankFormIndex(tankSnapshots), tankId, todayStr, windowDays);
}

function forecastTopTanks(rows, opts) {
  opts = opts || {};
  const horizonIn = strictInt(opts.horizon);
  const horizon = horizonIn != null ? Math.min(100, Math.max(1, horizonIn)) : 10;
  const limitIn = strictInt(opts.limit);
  const limit = limitIn != null ? Math.min(20, Math.max(1, limitIn)) : 6;
  const careerPct = strictPct(opts.careerWinrate);
  const careerWr = careerPct != null ? careerPct / 100 : null;
  const out = [];
  const seenTanks = new Set();
  const formIndex = tankFormIndex(opts.tankSnapshots); // ПСКАЛ3-230: один индекс на все танки
  (Array.isArray(rows) ? rows : []).forEach((t) => {
    if (!t || typeof t !== 'object') return;
    const tankId = normalizeId(t.tankId);
    if (tankId == null || seenTanks.has(tankId)) return;
    const battles = strictCount(t.battles);
    if (battles == null || battles < FORECAST_MIN_BATTLES) return;
    const wins = validWins(t.wins, battles);
    if (wins == null) return;
    seenTanks.add(tankId);
    const rawWr = wins / battles;
    const prior = careerWr != null ? careerWr : rawWr;
    const shrunk = (wins + prior * FORECAST_PRIOR_BATTLES) / (battles + FORECAST_PRIOR_BATTLES);
    const recent = recentTankFormFromIndex(formIndex, tankId, opts.todayStr, 30);
    let forecast = shrunk;
    let basis = 'career-tank';
    if (recent && recent.battles >= 20) {
      const recentShrunk =
        (recent.wins + prior * FORECAST_PRIOR_BATTLES) / (recent.battles + FORECAST_PRIOR_BATTLES);
      forecast = 0.5 * shrunk + 0.5 * recentShrunk;
      basis = 'recent+career-tank';
    }
    const ci = wilson(wins, battles);
    const avgIn = strictNum(t.avgDamage);
    const totalIn = strictCount(t.damageTotal != null ? t.damageTotal : t.damage);
    const avgRaw = avgIn != null && avgIn >= 0 ? avgIn : totalIn != null ? totalIn / battles : null;
    // AO05: средний урон выше физически возможного — честный null.
    const avgDamage = avgRaw != null && avgRaw <= 30000 ? Math.round(avgRaw) : null;
    out.push({
      tankId: tankId,
      name: typeof t.name === 'string' && t.name ? t.name.slice(0, 128) : 'Танк ' + tankId,
      battles: battles,
      winrate: +(100 * rawWr).toFixed(1),
      forecastWinrate: +(100 * forecast).toFixed(1),
      ciLow: ci ? +(100 * ci.low).toFixed(1) : null,
      ciHigh: ci ? +(100 * ci.high).toFixed(1) : null,
      expectedWins: Math.round(forecast * horizon * 10) / 10,
      expectedWinsLow: ci ? Math.floor(ci.low * horizon) : null,
      expectedWinsHigh: ci ? Math.ceil(ci.high * horizon) : null,
      avgDamage: avgDamage,
      recentBattles: recent ? recent.battles : 0,
      recentWinrate: recent ? +recent.winrate.toFixed(1) : null,
      basis: basis,
      confidence: battles >= 300 ? 'высокая' : battles >= 100 ? 'средняя' : 'низкая',
    });
  });
  out.sort((a, b) => b.forecastWinrate - a.forecastWinrate || b.battles - a.battles);
  return {
    horizon: horizon,
    rows: out.slice(0, limit),
    note:
      'Приблизительный прогноз по вашим боям на танке' +
      (careerWr != null ? ' с поправкой на карьерный винрейт' : '') +
      '; интервал — 95% по фактическим боям. Это не обещание результата.',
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
  { id: 'Diamond', ru: 'Алмаз', min: 5000 },
];

function leagueOf(mm, calibrationBattlesLeft) {
  const v = strictNum(mm);
  if (v == null || v <= 0) return null; // ПТОЧ: 0/минус/строка — не Бронза
  if (calibrationBattlesLeft != null && strictInt(calibrationBattlesLeft) !== 0) return null; // калибровка
  let cur = LEAGUES[0];
  for (const l of LEAGUES) if (v >= l.min) cur = l;
  const idx = LEAGUES.indexOf(cur);
  const next = idx + 1 < LEAGUES.length ? LEAGUES[idx + 1] : null;
  return {
    id: cur.id,
    ru: cur.ru,
    next: next ? { id: next.id, ru: next.ru, at: next.min, need: Math.ceil(next.min - v) } : null,
    progressPct: next
      ? Math.min(100, Math.max(0, Math.round((100 * (v - cur.min)) / (next.min - cur.min))))
      : 100,
  };
}

// archive: [{accountId, startedAt, endedAt, peakMm, lastMm,
//   ratedBattlesStart, ratedBattlesEnd, ratedWinsStart, ratedWinsEnd}]
// Возвращает {archive, changed} — вход не мутируется.
function updateSeasonArchive(archive, career, accountId, nowIso) {
  const list = (Array.isArray(archive) ? archive : [])
    .filter((e) => e && typeof e === 'object')
    .map((e) => Object.assign({}, e));
  const id = normalizeId(accountId);
  if (!career || typeof career !== 'object' || id == null) return { archive: list, changed: false };
  const mmRaw = career.ratedMmRating;
  const mm = strictNum(mmRaw);
  // mm отсутствует = межсезонье (сезон закрывается). mm есть, но
  // невозможен (<=0/строка/NaN) — данные битые: сезон НЕ открываем и
  // существующий НЕ закрываем по мусору.
  if (mmRaw != null && (mm == null || mm <= 0)) return { archive: list, changed: false };
  const opens = list.filter((e) => normalizeId(e.accountId) === id && !e.endedAt);
  const open = opens[0] || null;
  let changed = false;
  // AO03: битый nowIso не открывает/не закрывает сезон (endedAt=undefined
  // навсегда ломал архив); обновления пика без метки времени допустимы.
  const nowValid = typeof nowIso === 'string' && !Number.isNaN(Date.parse(nowIso));
  // Дубли открытых сезонов одного аккаунта (123 vs "123") схлопываем.
  if (nowValid) {
    for (const dup of opens.slice(1)) {
      dup.endedAt = nowIso;
      changed = true;
    }
  }
  const rb = strictCount(career.ratedBattles);
  const rw = rb != null ? validWins(career.ratedWins, rb) : null;
  if (mm != null) {
    if (!open && nowValid) {
      list.push({
        accountId: id,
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
    } else if (open) {
      const peak = strictNum(open.peakMm);
      if (peak == null || peak <= 0 || mm > peak) {
        open.peakMm = mm;
        changed = true;
      }
      if (open.lastMm !== mm) {
        open.lastMm = mm;
        changed = true;
      }
      if (rb != null && (strictCount(open.ratedBattlesEnd) == null || rb > open.ratedBattlesEnd)) {
        open.ratedBattlesEnd = rb;
        changed = true;
      }
      if (rw != null && (strictCount(open.ratedWinsEnd) == null || rw > open.ratedWinsEnd)) {
        open.ratedWinsEnd = rw;
        changed = true;
      }
    }
  } else if (open && nowValid) {
    open.endedAt = nowIso;
    changed = true;
  }
  // Архив не растёт бесконечно: последние 24 сезона, но AO02 — открытый
  // сезон обрезка не выбрасывает (иначе следующий апдейт откроет дубль).
  let trimmed = list;
  if (list.length > 24) {
    const openEntries = list.filter((e) => !e.endedAt);
    const closed = list.filter((e) => e.endedAt);
    const keepClosed = new Set(closed.slice(-Math.max(0, 24 - openEntries.length)));
    trimmed = list.filter((e) => !e.endedAt || keepClosed.has(e));
  }
  return { archive: trimmed, changed: changed || trimmed.length !== list.length };
}

function seasonView(career, archive, accountId) {
  const mmIn = career && typeof career === 'object' ? strictNum(career.ratedMmRating) : null;
  const mm = mmIn != null && mmIn > 0 ? mmIn : null;
  const id = normalizeId(accountId);
  const mine = (Array.isArray(archive) ? archive : [])
    .filter((e) => e && typeof e === 'object' && id != null && normalizeId(e.accountId) === id)
    .slice()
    .reverse()
    .map((e) => {
      const bStart = strictCount(e.ratedBattlesStart);
      const bEnd = strictCount(e.ratedBattlesEnd);
      const wStart = strictCount(e.ratedWinsStart);
      const wEnd = strictCount(e.ratedWinsEnd);
      const battles = bStart != null && bEnd != null && bEnd >= bStart ? bEnd - bStart : null;
      const wins = wStart != null && wEnd != null && wEnd >= wStart ? wEnd - wStart : null;
      const peakIn = strictNum(e.peakMm);
      const lastIn = strictNum(e.lastMm);
      const peak = peakIn != null && peakIn > 0 ? peakIn : null;
      const last = lastIn != null && lastIn > 0 ? lastIn : null;
      return {
        startedAt: e.startedAt || null,
        endedAt: e.endedAt || null,
        open: !e.endedAt,
        peakMm: peak != null ? Math.round(peak) : null,
        lastMm: last != null ? Math.round(last) : null,
        peakLeague: peak != null && leagueOf(peak) ? leagueOf(peak).ru : null,
        battles: battles,
        winrate:
          battles != null && battles > 0 && wins != null && wins <= battles
            ? +((100 * wins) / battles).toFixed(1)
            : null,
      };
    });
  return {
    mmRating: mm != null ? Math.round(mm) : null,
    league: leagueOf(
      mm,
      career && career.ratingView ? career.ratingView.calibrationBattlesLeft : null,
    ),
    ratedBattles: career ? strictCount(career.ratedBattles) : null,
    ratedWinrate: career ? strictPct(career.ratedWinrate) : null,
    archive: mine,
    note: 'Топ других игроков публичный API не публикует — здесь ваш рейтинг, лига и ваш архив сезонов с момента наблюдений приложения.',
  };
}

// ---------- №13: мини-график формы за 7 дней ----------
// Точки — винрейт каждого дня окна по дельтам снимков (та же честность
// разрывов, что trend.js: дельта через пропуск снимков дню не
// приписывается). Нет дельты дня — точка отсутствует, линия рвётся.
function trendSparkline(snapshots, opts) {
  opts = opts || {};
  const days = 7;
  const today = validDateStr(opts.todayStr) ? opts.todayStr : null;
  if (!today) return { points: [], polyline: '', days: days };
  const shift = typeof opts.shiftDay === 'function' ? opts.shiftDay : null;
  const dayKey = (offset) => {
    if (shift) return shift(today, offset);
    return new Date(Date.parse(today + 'T00:00:00Z') + offset * 86400000)
      .toISOString()
      .slice(0, 10);
  };
  const byDate = {};
  Trend.snapshotDeltas(snapshots).forEach((d) => {
    if (d.gapDays > 1) return;
    byDate[d.date] = d;
  });
  const points = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = dayKey(-i);
    const d = byDate[date];
    // 2.2.9 wiring: winsKnown=false — победы дня неизвестны, точка
    // честно отсутствует, а не рисует 0% по подставленному нулю.
    points.push({
      date: date,
      battles: d ? d.battles : 0,
      winrate:
        d &&
        strictCount(d.battles) > 0 &&
        validWins(d.wins, d.battles) != null &&
        d.winsKnown !== false
          ? +((100 * d.wins) / d.battles).toFixed(1)
          : null,
    });
  }
  const present = points.filter((p) => p.winrate != null);
  let polyline = '';
  if (present.length >= 2) {
    polyline = points
      .map((p, idx) => {
        if (p.winrate == null) return null;
        const x = Math.round((idx / (days - 1)) * 1000) / 10;
        const y = Math.round((100 - Math.min(100, Math.max(0, p.winrate))) * 10) / 10;
        return x + ',' + y;
      })
      .filter(Boolean)
      .join(' ');
  }
  return { points: points, polyline: polyline, days: days };
}

// ---------- №3 (фундамент): парсинг текста экрана результатов ----------
// Полная реализация — №152 (пакет П8). Здесь чистый парсер уже
// распознанного текста: победа/поражение, урон, фраги, опыт. Сомнение —
// null, а не догадка: два разных числа у одной подписи = воздержаться.
function parseBattleResultText(text) {
  const s = String(text || '');
  const lower = s.toLowerCase();
  let win = null;
  const hasWin = /(?<![\p{L}])(?:победа|victory)(?![\p{L}])/u.test(lower);
  const hasLoss = /(?<![\p{L}])(?:поражение|defeat)(?![\p{L}])/u.test(lower);
  if (hasWin && !hasLoss) win = true;
  else if (hasLoss && !hasWin) win = false;
  // ПОКР230: число — только сразу за своей подписью (пробелы/:/=),
  // не через следующую подпись и не со следующей строки; минус не
  // срезается; разделители тысяч (3 056 / 3.056) — целое 3056, а
  // десятичный мусор (3.5) — воздержаться, не 3.
  function field(labels, max) {
    const found = new Set();
    let poisoned = false;
    for (const label of labels) {
      const re = new RegExp(
        '(?<![\\p{L}])' + label + '(?![\\p{L}])[ \\t]*[:=]?[ \\t]*(-?\\d[\\d \\u00a0.,]*)',
        'giu',
      );
      let m;
      while ((m = re.exec(lower)) !== null) {
        const token = m[1].trim().replace(/[.,]+$/, '');
        if (token.startsWith('-')) {
          poisoned = true;
          continue;
        }
        let v = null;
        if (/^\d+$/.test(token)) v = Number(token);
        else if (/^\d{1,3}(?:[ \u00a0.,]\d{3})+$/.test(token))
          v = Number(token.replace(/[^0-9]/g, ''));
        if (v == null || v > max) poisoned = true;
        else found.add(v);
      }
    }
    return !poisoned && found.size === 1 ? Array.from(found)[0] : null;
  }
  const damage = field(['урон', 'damage dealt', 'damage'], 30000);
  const frags = field(
    [
      'фраги',
      'фраг',
      'frags',
      'kills',
      'уничтожено техники',
      'уничтожено',
      'vehicles destroyed',
      'destroyed',
    ],
    7,
  );
  const xp = field(['опыт', 'experience', 'xp'], 10000);
  const credits = field(['кредиты', 'credits'], 1000000);
  const known = [win, damage, frags, xp].filter((v) => v != null).length;
  return {
    win: win,
    damage: damage,
    frags: frags,
    xp: xp,
    credits: credits,
    confidence: known >= 3 ? 'high' : known >= 2 ? 'medium' : 'low',
    preliminary: true,
    note: 'Распознано со скриншота, предварительно; итог сверяется с официальными данными.',
  };
}

// ---------- №17: i18n-фундамент (RU по умолчанию) ----------
// Ключевые экраны: вкладки, заголовки новых карточек, настройки языка.
// Полный перевод всего UI — отдельный объём (тысячи строк в index.html);
// словарь-архитектура и переключатель здесь, RU никогда не ломается:
// нет ключа в EN/UK — русский текст, нет языка — ru.
const I18N = {
  ru: {
    'tab.main': 'Статистика',
    'tab.session': 'Сессия',
    'tab.vehicles': 'Техника',
    'tab.progress': 'Прогресс',
    'settings.tabAppearance': 'Оформление',
    'settings.tabWidget': 'Виджет: клавиши',
    'settings.tabKeys': 'Ключи',
    'settings.tabOther': 'Остальное',
    'settings.tabLicense': 'Лицензия',
    'settings.tabDiagnostics': 'Диагностика',
    'card.forecast': 'Прогноз топ-танков',
    'card.season': 'Сезонный рейтинг',
    'card.quests': 'Квесты Blitz Stats',
    'card.compare': 'Сравнение танков лоб в лоб',
    'settings.language': 'Язык интерфейса',
    'settings.languageHint':
      'Переведены вкладки и ключевые заголовки; остальной интерфейс пока на русском.',
  },
  en: {
    'tab.main': 'Stats',
    'tab.session': 'Session',
    'tab.vehicles': 'Vehicles',
    'tab.progress': 'Progress',
    'settings.tabAppearance': 'Appearance',
    'settings.tabWidget': 'Widget: hotkeys',
    'settings.tabKeys': 'Keys',
    'settings.tabOther': 'Other',
    'settings.tabLicense': 'License',
    'settings.tabDiagnostics': 'Diagnostics',
    'card.forecast': 'Top tank forecast',
    'card.season': 'Season rating',
    'card.quests': 'Blitz Stats quests',
    'card.compare': 'Head-to-head tank comparison',
    'settings.language': 'Interface language',
    'settings.languageHint':
      'Tabs and key headings are translated; the rest of the interface is still in Russian.',
  },
  uk: {
    'tab.main': 'Статистика',
    'tab.session': 'Сесія',
    'tab.vehicles': 'Техніка',
    'tab.progress': 'Прогрес',
    'settings.tabAppearance': 'Оформлення',
    'settings.tabWidget': 'Віджет: клавіші',
    'settings.tabKeys': 'Ключі',
    'settings.tabOther': 'Інше',
    'settings.tabLicense': 'Ліцензія',
    'settings.tabDiagnostics': 'Діагностика',
    'card.forecast': 'Прогноз топ-танків',
    'card.season': 'Сезонний рейтинг',
    'card.quests': 'Квести Blitz Stats',
    'card.compare': 'Порівняння танків віч-на-віч',
    'settings.language': 'Мова інтерфейсу',
    'settings.languageHint':
      'Перекладено вкладки та ключові заголовки; решта інтерфейсу поки російською.',
  },
};
const LANGS = ['ru', 'en', 'uk'];

function normalizeLang(lang) {
  return LANGS.includes(lang) ? lang : 'ru';
}
function translate(lang, key) {
  const l = normalizeLang(lang);
  const k = String(key);
  if (Object.hasOwn(I18N[l], k)) return I18N[l][k];
  if (Object.hasOwn(I18N.ru, k)) return I18N.ru[k];
  return k;
}
// Словарь — не мутабельный экспорт: вызывающий не перепишет переводы.
for (const lang of Object.keys(I18N)) Object.freeze(I18N[lang]);
Object.freeze(I18N);
Object.freeze(LANGS);
function i18nView(lang) {
  const l = normalizeLang(lang);
  return { lang: l, dict: Object.assign({}, I18N.ru, I18N[l]) };
}

module.exports = {
  forecastTopTanks: forecastTopTanks,
  recentTankForm: recentTankForm,
  leagueOf: leagueOf,
  updateSeasonArchive: updateSeasonArchive,
  seasonView: seasonView,
  trendSparkline: trendSparkline,
  parseBattleResultText: parseBattleResultText,
  normalizeLang: normalizeLang,
  translate: translate,
  i18nView: i18nView,
  I18N: I18N,
  LANGS: LANGS,
  FORECAST_MIN_BATTLES: FORECAST_MIN_BATTLES,
};
