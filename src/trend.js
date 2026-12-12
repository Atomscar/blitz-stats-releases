// Blitz Stats — тренд-аналитика формы (идея №14), честность пакета 6е.
// Рядом с винрейтом и средним уроном — форма за 7 игровых дней:
// ▲ +1,2% «форма растёт» / ▼ −0,8% «спад формы» / ► без стрелки,
// когда разница внутри 95% интервала Ньюкомба–Уилсона (шум, не факт).
// Источник: ежедневные снэпшоты (store.snapshots: {date, regularBattles,
// wins, damageDealt}). Окно — ровно `days` игровых дат, включая сегодня
// (игровой день с 05:00 местного, дату и сдвиг передаёт main.js:
// todayStr + shiftDay; UTC-отсечки здесь нет). Дельта между снимками
// засчитывается, только если дата дельты внутри окна, базовый снимок не
// старше дня перед окном, а разрыв между снимками — соседние даты
// (номинально ≤36 ч, как computeSnapshotGap в main.js): бои через
// месячный пропуск не приписываются неделе и не делятся по половинам
// задним числом. Половины окна делятся по дате середины окна, а не по
// числу дельт. Нет честной базы — «недостаточно данных» с честным N.
// Запасной путь — sessionBattles (бои сегодняшней сессии пополам);
// он честно помечен source:'session', а не «форма за 7 дней».
'use strict';

const MIN_BATTLES = 20;
const WINDOW_DAYS = 7;
const GAME_DAY_HOUR = 5; // как gameDayStr() в main.js
const Z_95 = 1.959963984540054;
// «Форма стабильна» заявляем, только когда весь 95% интервал разницы
// внутри ±5 п.п.; интервал шире и накрывает 0 — «мало данных для вывода».
const STABLE_MARGIN_PP = 5;

function num(v) {
  // Пакет 5б: накопительный счётчик не бывает отрицательным/NaN.
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Календарная дата 'YYYY-MM-DD' или ''. Снимки датируются игровым днём
// в main.js, здесь строка только проверяется, не пересчитывается по UTC.
function dayKey(d) {
  if (typeof d !== 'string') return '';
  const s = d.slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  const y = +m[1];
  const mo = +m[2];
  const da = +m[3];
  // Арифметика календарных дат (не отсечка по времени): несуществующая
  // дата вида 2026-02-31 отклоняется, а не превращается в март.
  const x = new Date(Date.UTC(y, mo - 1, da));
  return x.getUTCFullYear() === y && x.getUTCMonth() === mo - 1 && x.getUTCDate() === da ? s : '';
}

function shiftDayKey(dateStr, days) {
  const p = dateStr.split('-');
  const x = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + days));
  return (
    x.getUTCFullYear() +
    '-' +
    String(x.getUTCMonth() + 1).padStart(2, '0') +
    '-' +
    String(x.getUTCDate()).padStart(2, '0')
  );
}

function dayDiff(fromStr, toStr) {
  const a = fromStr.split('-');
  const b = toStr.split('-');
  return Math.round(
    (Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000,
  );
}

// Игровой день по умолчанию (если main не передал todayStr): тот же
// сдвиг на 05:00 местного, что gameDayStr() в main.js, без UTC-даты.
function gameDayKey(nowMs) {
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  d.setHours(d.getHours() - GAME_DAY_HOUR);
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

// Снэпшоты -> дельты: {fromDate, date, gapDays, battles, wins, damage}.
// Одна дата — один снимок (последний); счётчики монотонны: снимок с
// откатом боёв (устаревший/чужая правка) не становится базой и не даёт
// посчитать одни бои дважды, победы клампятся боями (пакет 5б).
function snapshotDeltas(snapshots) {
  const byDate = {};
  (snapshots || []).forEach(function (s) {
    if (!s) return;
    const date = dayKey(s.date);
    if (!date) return;
    byDate[date] = s;
  });
  const dates = Object.keys(byDate).sort();
  const out = [];
  let prev = null;
  dates.forEach(function (date) {
    const s = byDate[date];
    const battles = num(s.regularBattles);
    if (prev && battles < prev.battles) return; // откат счётчика — не база
    const cur = {
      date: date,
      battles: battles,
      wins: Math.min(num(s.wins), battles),
      damage: num(s.damageDealt),
    };
    if (prev) {
      if (prev.wins > cur.wins) cur.wins = prev.wins;
      if (prev.damage > cur.damage) cur.damage = prev.damage;
      const b = cur.battles - prev.battles;
      if (b > 0) {
        out.push({
          fromDate: prev.date,
          date: date,
          gapDays: dayDiff(prev.date, date),
          battles: b,
          wins: Math.min(Math.max(0, cur.wins - prev.wins), b),
          damage: Math.max(0, cur.damage - prev.damage),
        });
      }
    }
    prev = cur;
  });
  return out;
}

function aggregate(days) {
  let b = 0;
  let w = 0;
  let dmg = 0;
  days.forEach(function (d) {
    b += d.battles;
    w += d.wins;
    dmg += d.damage;
  });
  return {
    battles: b,
    wins: w,
    damage: dmg,
    winrate: b ? (100 * w) / b : null,
    avgDamage: b ? Math.round(dmg / b) : null,
  };
}

// Интервал Уилсона для одной доли.
function wilsonInterval(wins, battles) {
  const p = wins / battles;
  const z2 = Z_95 * Z_95;
  const denom = 1 + z2 / battles;
  const centre = (p + z2 / (2 * battles)) / denom;
  const half = (Z_95 * Math.sqrt((p * (1 - p)) / battles + z2 / (4 * battles * battles))) / denom;
  return { p: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

// 95% интервал Ньюкомба–Уилсона для разницы двух долей (вторая минус
// первая), в процентных пунктах: {lowPp, highPp} или null при пустой
// половине. Стрелка — только когда интервал целиком вне нуля.
function newcombeWilsonPp(firstWins, firstBattles, secondWins, secondBattles) {
  if (!(firstBattles > 0) || !(secondBattles > 0)) return null;
  const a = wilsonInterval(Math.min(Math.max(0, firstWins), firstBattles), firstBattles);
  const b = wilsonInterval(Math.min(Math.max(0, secondWins), secondBattles), secondBattles);
  const diff = b.p - a.p;
  const low = diff - Math.sqrt((b.p - b.low) ** 2 + (a.high - a.p) ** 2);
  const high = diff + Math.sqrt((b.high - b.p) ** 2 + (a.p - a.low) ** 2);
  return { lowPp: +(100 * low).toFixed(1), highPp: +(100 * high).toFixed(1) };
}

// Единая классификация для trend и санитизации self-check: стрелка и
// подпись выводятся из интервала, а не из порога ±0,5 п.п.
function classifyDelta(deltaPp, ci) {
  if (ci && ci.lowPp > 0 && deltaPp > 0) {
    return { arrow: '▲', label: 'форма растёт', significant: true };
  }
  if (ci && ci.highPp < 0 && deltaPp < 0) {
    return { arrow: '▼', label: 'спад формы', significant: true };
  }
  if (ci && ci.lowPp >= -STABLE_MARGIN_PP && ci.highPp <= STABLE_MARGIN_PP) {
    return { arrow: '►', label: 'форма стабильна', significant: false };
  }
  return { arrow: '►', label: 'мало данных для вывода', significant: false };
}

function insufficient(source, battles, minBattles, days, reason) {
  return {
    status: 'insufficient',
    source: source,
    battles: battles,
    minBattles: minBattles,
    windowDays: days,
    message:
      'Недостаточно данных: ' +
      reason +
      ' (нужно минимум ' +
      minBattles +
      ' боёв за ' +
      days +
      ' дней с ежедневными снимками)',
  };
}

function finish(first, second, source, days, minBattles) {
  const total = first.battles + second.battles;
  if (total < minBattles || first.winrate == null || second.winrate == null) {
    return insufficient(
      source,
      total,
      minBattles,
      days,
      'учтено ' + total + ' боёв, форму сравнить не с чем',
    );
  }
  const wrDelta = +(second.winrate - first.winrate).toFixed(1);
  const dmgDelta = (second.avgDamage || 0) - (first.avgDamage || 0);
  const ci = newcombeWilsonPp(first.wins, first.battles, second.wins, second.battles);
  const cls = classifyDelta(wrDelta, ci);
  return {
    status: 'ok',
    source: source,
    battles: total,
    firstBattles: first.battles,
    firstWins: first.wins,
    secondBattles: second.battles,
    secondWins: second.wins,
    minBattles: minBattles,
    windowDays: days,
    winrateFrom: +first.winrate.toFixed(1),
    winrateTo: +second.winrate.toFixed(1),
    winrateDeltaPp: wrDelta,
    ciLowPp: ci ? ci.lowPp : null,
    ciHighPp: ci ? ci.highPp : null,
    significant: cls.significant,
    avgDamageDelta: dmgDelta,
    arrow: cls.arrow,
    label: cls.label,
    text: cls.arrow + ' ' + (wrDelta >= 0 ? '+' : '') + wrDelta + '% — ' + cls.label,
  };
}

// Основной расчёт. Вход: {snapshots, sessionBattles, days=7,
// minBattles=20, todayStr, shiftDay} — todayStr/shiftDay игрового дня
// передаёт main.js (gameDayStr/gameDayShift).
function computeTrend(input) {
  input = input || {};
  const daysIn = Math.floor(Number(input.days));
  const days = daysIn >= 2 && daysIn <= 31 ? daysIn : WINDOW_DAYS;
  const minIn = Math.floor(Number(input.minBattles));
  const minBattles = minIn >= 2 ? minIn : MIN_BATTLES;
  const today = dayKey(input.todayStr) || gameDayKey(input.nowMs);
  const shift = typeof input.shiftDay === 'function' ? input.shiftDay : shiftDayKey;
  const windowStart = shift(today, -(days - 1)); // ровно `days` дат с сегодня
  const baseCutoff = shift(today, -days); // базовый снимок не старше этого дня
  const midDate = shift(windowStart, Math.floor(days / 2)); // середина окна по дате

  const first = [];
  const second = [];
  let counted = 0;
  let skippedGapBattles = 0;
  snapshotDeltas(input.snapshots).forEach(function (d) {
    if (d.date < windowStart || d.date > today) return; // вне окна, включая 8-ю дату и будущее
    if (d.fromDate < baseCutoff || d.gapDays > 1) {
      // Разрыв >36 ч (несоседние даты) или база старше окна: когда именно
      // сыграны эти бои, неизвестно — неделе и половине не приписываем.
      skippedGapBattles += d.battles;
      return;
    }
    counted += d.battles;
    if (d.date < midDate) first.push(d);
    else second.push(d);
  });

  const a1 = aggregate(first);
  const a2 = aggregate(second);
  if (counted >= minBattles && a1.battles > 0 && a2.battles > 0) {
    return finish(a1, a2, 'snapshots', days, minBattles);
  }

  // Запасной путь: бои сегодняшней сессии пополам. Это не «форма за
  // 7 дней» — source честно говорит 'session', UI подписывает так же.
  const sb = (input.sessionBattles || []).filter(function (b) {
    return b && typeof b.win === 'boolean';
  });
  if (sb.length >= minBattles) {
    const half = Math.floor(sb.length / 2);
    const toDelta = function (b) {
      return { battles: 1, wins: b.win ? 1 : 0, damage: num(b.damage) };
    };
    return finish(
      aggregate(sb.slice(0, half).map(toDelta)),
      aggregate(sb.slice(half).map(toDelta)),
      'session',
      days,
      minBattles,
    );
  }

  const reason =
    counted > 0 && (a1.battles === 0 || a2.battles === 0) && counted >= minBattles
      ? 'бои за ' + days + ' дней только в одной половине окна (' + counted + ' боёв)'
      : 'за ' +
        days +
        ' дней учтено ' +
        counted +
        ' боёв' +
        (skippedGapBattles > 0
          ? ', ещё ' + skippedGapBattles + ' боёв через пропуск снимков не приписаны неделе'
          : '');
  return insufficient('snapshots', counted, minBattles, days, reason);
}

module.exports = {
  computeTrend: computeTrend,
  snapshotDeltas: snapshotDeltas,
  newcombeWilsonPp: newcombeWilsonPp,
  classifyDelta: classifyDelta,
  MIN_BATTLES: MIN_BATTLES,
  WINDOW_DAYS: WINDOW_DAYS,
};
