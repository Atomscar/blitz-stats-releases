// Blitz Stats — тренд-аналитика формы (идея №14).
// Рядом с винрейтом и средним уроном — стрелка за 7 дней:
// ▲ +1,2% «форма растёт» / ▼ −0,8% «спад».
// Источник: ежедневные снэпшоты (store.snapshots: {date, regularBattles,
// wins, damageDealt}) — первая половина окна vs вторая. Запасной путь —
// sessionBattles: последние N боёв делятся пополам.
// Честное правило: меньше 20 боёв за 7 дней — «мало данных», стрелки нет.
'use strict';

const MIN_BATTLES = 20;
const WINDOW_DAYS = 7;

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function dayKey(d) {
  if (typeof d === 'string') return d.slice(0, 10);
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10);
}

// Снэпшоты -> дельты по дням: {date, battles, wins, damage}.
function snapshotDeltas(snapshots) {
  const list = (snapshots || [])
    .filter(function (s) {
      return s && s.date;
    })
    .sort(function (a, b) {
      return String(a.date) < String(b.date) ? -1 : 1;
    });
  const out = [];
  for (let i = 1; i < list.length; i++) {
    const b = num(list[i].regularBattles) - num(list[i - 1].regularBattles);
    if (b <= 0) continue;
    out.push({
      date: dayKey(list[i].date),
      battles: b,
      wins: num(list[i].wins) - num(list[i - 1].wins),
      damage: num(list[i].damageDealt) - num(list[i - 1].damageDealt),
    });
  }
  return out;
}

function aggregate(days) {
  let b = 0,
    w = 0,
    dmg = 0;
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

// Основной расчёт. Вход: {snapshots, sessionBattles, days=7, minBattles=20}.
function computeTrend(input) {
  input = input || {};
  const days = Number(input.days) || WINDOW_DAYS;
  const minBattles = Number(input.minBattles) || MIN_BATTLES;
  const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

  let deltas = snapshotDeltas(input.snapshots).filter(function (d) {
    return d.date >= cutoff;
  });
  let source = 'snapshots';
  if (deltas.length < 2) {
    // Запасной путь: бои сессии пополам.
    const sb = (input.sessionBattles || []).filter(function (b) {
      return b && typeof b.win === 'boolean';
    });
    if (sb.length >= minBattles) {
      const half = Math.floor(sb.length / 2);
      const first = sb.slice(0, half),
        second = sb.slice(half);
      const a1 = aggregate(
        first.map(function (b) {
          return { battles: 1, wins: b.win ? 1 : 0, damage: num(b.damage) };
        }),
      );
      const a2 = aggregate(
        second.map(function (b) {
          return { battles: 1, wins: b.win ? 1 : 0, damage: num(b.damage) };
        }),
      );
      return finish(a1, a2, 'session');
    }
    return {
      status: 'insufficient',
      source: source,
      battles: 0,
      minBattles: minBattles,
      message: 'Мало данных: нужно минимум ' + minBattles + ' боёв за ' + days + ' дней',
    };
  }
  const half = Math.ceil(deltas.length / 2);
  const a1 = aggregate(deltas.slice(0, half));
  const a2 = aggregate(deltas.slice(half));
  return finish(a1, a2, source);
}

function finish(first, second, source) {
  const total = first.battles + second.battles;
  if (total < MIN_BATTLES || first.winrate == null || second.winrate == null) {
    return {
      status: 'insufficient',
      source: source,
      battles: total,
      minBattles: MIN_BATTLES,
      message: 'Мало данных: нужно минимум ' + MIN_BATTLES + ' боёв за ' + WINDOW_DAYS + ' дней',
    };
  }
  const wrDelta = +(second.winrate - first.winrate).toFixed(1);
  const dmgDelta = (second.avgDamage || 0) - (first.avgDamage || 0);
  const arrow = wrDelta > 0.5 ? '▲' : wrDelta < -0.5 ? '▼' : '►';
  const label = wrDelta > 0.5 ? 'форма растёт' : wrDelta < -0.5 ? 'спад формы' : 'форма стабильна';
  return {
    status: 'ok',
    source: source,
    battles: total,
    winrateFrom: +first.winrate.toFixed(1),
    winrateTo: +second.winrate.toFixed(1),
    winrateDeltaPp: wrDelta,
    avgDamageDelta: dmgDelta,
    arrow: arrow,
    label: label,
    text: arrow + ' ' + (wrDelta >= 0 ? '+' : '') + wrDelta + '% — ' + label,
  };
}

module.exports = {
  computeTrend: computeTrend,
  snapshotDeltas: snapshotDeltas,
  MIN_BATTLES: MIN_BATTLES,
  WINDOW_DAYS: WINDOW_DAYS,
};
