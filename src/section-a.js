// Blitz Stats — раздел А списка 2.2.8 (пакет П1): чистые функции.
// №6 прогноз топ-танков, №11 свой архив сезонов + «где я» по mm_rating,
// №13 мини-график формы, №3 фундамент парсинга экрана результатов,
// №17 фундамент i18n (RU по умолчанию). Без сети, без выдуманных цифр:
// нет данных — честный null/«недостаточно данных».
'use strict';

const Trend = require('./trend.js');

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function clampWins(wins, battles) {
  return Math.min(num(wins), num(battles));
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
// дельта между самым ранним снимком в окне 30 дней и самым поздним.
function recentTankForm(tankSnapshots, tankId, todayStr, windowDays) {
  if (!tankSnapshots || typeof tankSnapshots !== 'object') return null;
  const dates = Object.keys(tankSnapshots).sort();
  if (dates.length < 2) return null;
  const today = typeof todayStr === 'string' && todayStr ? todayStr : dates[dates.length - 1];
  const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - (windowDays || 30) * 86400000)
    .toISOString()
    .slice(0, 10);
  let first = null;
  let last = null;
  for (const d of dates) {
    if (d > today) continue;
    const row = tankSnapshots[d] && tankSnapshots[d][String(tankId)];
    if (!row) continue;
    if (!first && d >= cutoff) first = { date: d, b: num(row.b), w: clampWins(row.w, row.b) };
    last = { date: d, b: num(row.b), w: clampWins(row.w, row.b) };
  }
  if (!first || !last || first.date === last.date) return null;
  const battles = last.b - first.b;
  if (!(battles > 0)) return null;
  const wins = Math.min(Math.max(0, last.w - first.w), battles);
  return {
    battles: battles,
    wins: wins,
    winrate: (100 * wins) / battles,
    from: first.date,
    to: last.date,
  };
}

function forecastTopTanks(rows, opts) {
  opts = opts || {};
  const horizon = Math.min(100, Math.max(1, Math.floor(Number(opts.horizon)) || 10));
  const limit = Math.min(20, Math.max(1, Math.floor(Number(opts.limit)) || 6));
  const careerWr =
    opts.careerWinrate != null && Number.isFinite(Number(opts.careerWinrate))
      ? Math.min(100, Math.max(0, Number(opts.careerWinrate))) / 100
      : null;
  const out = [];
  (rows || []).forEach(function (t) {
    if (!t || t.tankId == null) return;
    const battles = num(t.battles);
    if (battles < FORECAST_MIN_BATTLES) return;
    const wins = clampWins(t.wins, battles);
    const rawWr = wins / battles;
    const prior = careerWr != null ? careerWr : rawWr;
    const shrunk = (wins + prior * FORECAST_PRIOR_BATTLES) / (battles + FORECAST_PRIOR_BATTLES);
    const recent = recentTankForm(opts.tankSnapshots, t.tankId, opts.todayStr, 30);
    let forecast = shrunk;
    let basis = 'career-tank';
    if (recent && recent.battles >= 20) {
      const recentShrunk =
        (recent.wins + prior * FORECAST_PRIOR_BATTLES) / (recent.battles + FORECAST_PRIOR_BATTLES);
      forecast = 0.5 * shrunk + 0.5 * recentShrunk;
      basis = 'recent+career-tank';
    }
    const ci = wilson(wins, battles);
    const avgDamage =
      t.avgDamage != null && num(t.avgDamage) > 0
        ? Math.round(num(t.avgDamage))
        : t.damageTotal != null && battles > 0
          ? Math.round(num(t.damageTotal) / battles)
          : t.damage != null && battles > 0
            ? Math.round(num(t.damage) / battles)
            : null;
    out.push({
      tankId: t.tankId,
      name: t.name || 'Танк ' + t.tankId,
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
  out.sort(function (a, b) {
    return b.forecastWinrate - a.forecastWinrate || b.battles - a.battles;
  });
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
  const v = Number(mm);
  if (mm == null || !Number.isFinite(v) || v <= 0) return null; // ПТОЧ: 0/минус — не Бронза
  if (calibrationBattlesLeft != null && Number(calibrationBattlesLeft) !== 0) return null; // калибровка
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
  const list = Array.isArray(archive) ? archive.map((e) => Object.assign({}, e)) : [];
  if (!career || accountId == null) return { archive: list, changed: false };
  const mm =
    career.ratedMmRating != null && Number.isFinite(Number(career.ratedMmRating))
      ? Number(career.ratedMmRating)
      : null;
  const open = list.find((e) => e && e.accountId === accountId && !e.endedAt) || null;
  let changed = false;
  if (mm != null) {
    if (!open) {
      list.push({
        accountId: accountId,
        startedAt: nowIso,
        endedAt: null,
        peakMm: mm,
        lastMm: mm,
        ratedBattlesStart: num(career.ratedBattles),
        ratedBattlesEnd: num(career.ratedBattles),
        ratedWinsStart: clampWins(career.ratedWins, career.ratedBattles),
        ratedWinsEnd: clampWins(career.ratedWins, career.ratedBattles),
      });
      changed = true;
    } else {
      if (mm > num(open.peakMm)) {
        open.peakMm = mm;
        changed = true;
      }
      if (open.lastMm !== mm) {
        open.lastMm = mm;
        changed = true;
      }
      const rb = num(career.ratedBattles);
      if (rb > num(open.ratedBattlesEnd)) {
        open.ratedBattlesEnd = rb;
        changed = true;
      }
      const rw = clampWins(career.ratedWins, career.ratedBattles);
      if (rw > num(open.ratedWinsEnd)) {
        open.ratedWinsEnd = rw;
        changed = true;
      }
    }
  } else if (open) {
    open.endedAt = nowIso;
    changed = true;
  }
  // Архив не растёт бесконечно: последние 24 сезона всех аккаунтов.
  const trimmed = list.slice(-24);
  return { archive: trimmed, changed: changed || trimmed.length !== list.length };
}

function seasonView(career, archive, accountId) {
  const mm =
    career && career.ratedMmRating != null && Number.isFinite(Number(career.ratedMmRating))
      ? Number(career.ratedMmRating)
      : null;
  const mine = (Array.isArray(archive) ? archive : [])
    .filter((e) => e && (accountId == null || e.accountId === accountId))
    .slice()
    .reverse()
    .map(function (e) {
      const battles = Math.max(0, num(e.ratedBattlesEnd) - num(e.ratedBattlesStart));
      const wins = Math.min(Math.max(0, num(e.ratedWinsEnd) - num(e.ratedWinsStart)), battles);
      const peak = leagueOf(e.peakMm);
      return {
        startedAt: e.startedAt || null,
        endedAt: e.endedAt || null,
        open: !e.endedAt,
        peakMm: e.peakMm != null ? Math.round(Number(e.peakMm)) : null,
        lastMm: e.lastMm != null ? Math.round(Number(e.lastMm)) : null,
        peakLeague: peak ? peak.ru : null,
        battles: battles,
        winrate: battles ? +((100 * wins) / battles).toFixed(1) : null,
      };
    });
  return {
    mmRating: mm != null ? Math.round(mm) : null,
    league: leagueOf(
      mm,
      career && career.ratingView ? career.ratingView.calibrationBattlesLeft : null,
    ),
    ratedBattles: career ? num(career.ratedBattles) : 0,
    ratedWinrate: career && career.ratedWinrate != null ? career.ratedWinrate : null,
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
  const today =
    typeof opts.todayStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(opts.todayStr)
      ? opts.todayStr
      : null;
  if (!today) return { points: [], polyline: '', days: days };
  const shift = typeof opts.shiftDay === 'function' ? opts.shiftDay : null;
  const dayKey = function (offset) {
    if (shift) return shift(today, offset);
    return new Date(Date.parse(today + 'T00:00:00Z') + offset * 86400000)
      .toISOString()
      .slice(0, 10);
  };
  const byDate = {};
  Trend.snapshotDeltas(snapshots).forEach(function (d) {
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
        d && d.battles && d.winsKnown !== false ? +((100 * d.wins) / d.battles).toFixed(1) : null,
    });
  }
  const present = points.filter((p) => p.winrate != null);
  let polyline = '';
  if (present.length >= 2) {
    polyline = points
      .map(function (p, idx) {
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
  const hasWin = /победа|victory/.test(lower);
  const hasLoss = /поражение|defeat/.test(lower);
  if (hasWin && !hasLoss) win = true;
  else if (hasLoss && !hasWin) win = false;
  function field(labels, max) {
    const found = new Set();
    for (const label of labels) {
      const re = new RegExp(label + '[^0-9]{0,24}([0-9][0-9 \\u00a0]{0,9})', 'gi');
      let m;
      while ((m = re.exec(lower)) !== null) {
        const v = Number(String(m[1]).replace(/[^0-9]/g, ''));
        if (Number.isFinite(v) && v >= 0 && v <= max) found.add(v);
      }
    }
    return found.size === 1 ? Array.from(found)[0] : null;
  }
  const damage = field(['урон', 'damage'], 30000);
  const frags = field(['фраги', 'фраг', 'frags', 'kills', 'уничтожено'], 7);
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
  return (I18N[l] && I18N[l][key]) || I18N.ru[key] || key;
}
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
