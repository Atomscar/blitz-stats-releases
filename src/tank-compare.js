// Blitz Stats — сравнение танков лоб в лоб (идея №15).
// «ИС-7 или Об. 705 — что качать?» — одна таблица: ТТХ, средний урон,
// винрейт, выживаемость. Подсветка, где какой танк лучше.
// ТТХ — ТОЛЬКО из вшитой таблицы tank-specs.js (BlitzKit game files
// 11.22.0.1379, базовые значения без бонусов экипажа/оборудования —
// см. шапку tank-specs.js). Ничего не выдумывается: нет данных —
// честно «нет данных», а не ноль.
// Средние по серверу — из blitzkit-averages.json (mu: суммарные значения
// среднего игрока; за бой = значение / mu.b). Статистика игрока —
// из tanks/stats (battles/wins/damage_dealt/survived_battles).
// Атрибуция: «ТТХ: BlitzKit (файлы игры 11.22.0.1379); средние: BlitzKit».
'use strict';

const ATTRIBUTION =
  'ТТХ: BlitzKit, файлы игры 11.22.0.1379 (базовые значения, без экипажа и оборудования). Средние по серверу: BlitzKit averages.';

// tank-specs.js: [здоровье, скорость, обзор, урон, пробитие, перезарядка,
// ДПМ, тип цены, цена, тип орудия, уровень, тип танка]
const SPEC_FIELDS = [
  { key: 'hp', label: 'Прочность', idx: 0, unit: ' HP', better: 'high' },
  { key: 'speed', label: 'Скорость', idx: 1, unit: ' км/ч', better: 'high' },
  { key: 'viewRange', label: 'Обзор', idx: 2, unit: ' м', better: 'high' },
  { key: 'damage', label: 'Разовый урон', idx: 3, unit: '', better: 'high' },
  { key: 'penetration', label: 'Пробитие', idx: 4, unit: ' мм', better: 'high' },
  { key: 'reload', label: 'Перезарядка', idx: 5, unit: ' с', better: 'low' },
  { key: 'dpm', label: 'ДПМ', idx: 6, unit: '', better: 'high' },
  { key: 'tier', label: 'Уровень', idx: 10, unit: '', better: 'high' },
];

function specOf(specs, tankId) {
  if (!specs || !specs.tanks) return null;
  const row = specs.tanks[String(tankId)] || specs.tanks[Number(tankId)];
  return Array.isArray(row) ? row : null;
}

// Адаптер blitzkit-averages.json: data[tankId].mu.{b,d,w,s,f,x} —
// суммарные значения среднего игрока; среднее за бой = значение / mu.b.
function blitzkitAverage(averages, tankId) {
  const data = (averages && (averages.data || averages.tanks)) || null;
  if (!data) return null;
  const e = data[String(tankId)] || data[Number(tankId)];
  const mu = e && e.mu;
  if (!mu || !num(mu.b)) return null;
  return {
    avgDamage: Math.round(num(mu.d) / num(mu.b)),
    winrate: +((100 * num(mu.w)) / num(mu.b)).toFixed(1),
    avgFrags: +(num(mu.f) / num(mu.b)).toFixed(2),
    avgXp: Math.round(num(mu.x) / num(mu.b)),
    battles: Math.round(num(mu.b)),
  };
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function playerStatsRow(stats) {
  if (!stats || !num(stats.battles)) return null;
  return {
    avgDamage: Math.round(num(stats.damage_dealt) / num(stats.battles)),
    winrate: +((100 * num(stats.wins)) / num(stats.battles)).toFixed(1),
    survival: +((100 * num(stats.survived_battles)) / num(stats.battles)).toFixed(1),
    battles: num(stats.battles),
  };
}

function betterOf(a, b, better) {
  if (a == null || b == null) return null;
  if (a === b) return 'tie';
  if (better === 'low') return a < b ? 'a' : 'b';
  return a > b ? 'a' : 'b';
}

// compareTanks(aId, bId, {specs, statsA, statsB, averages, names})
// names: {tankId: 'ИС-7'} — имена танков (из encyclopedia/vehicles или FALLBACK_TANK_META).
function compareTanks(aId, bId, opts) {
  opts = opts || {};
  const specA = specOf(opts.specs, aId),
    specB = specOf(opts.specs, bId);
  const nameA =
    (opts.names && (opts.names[String(aId)] || opts.names[Number(aId)])) || 'Танк ' + aId;
  const nameB =
    (opts.names && (opts.names[String(bId)] || opts.names[Number(bId)])) || 'Танк ' + bId;
  const rows = [];
  SPEC_FIELDS.forEach(function (f) {
    const a = specA ? specA[f.idx] : null;
    const b = specB ? specB[f.idx] : null;
    rows.push({
      group: 'ТТХ',
      key: f.key,
      label: f.label,
      unit: f.unit,
      a: a,
      b: b,
      better: betterOf(a, b, f.better),
    });
  });
  const psA = playerStatsRow(opts.statsA),
    psB = playerStatsRow(opts.statsB);
  [
    {
      key: 'myAvgDamage',
      label: 'Мой средний урон',
      unit: '',
      better: 'high',
      get: function (p) {
        return p && p.avgDamage;
      },
    },
    {
      key: 'myWinrate',
      label: 'Мой винрейт',
      unit: '%',
      better: 'high',
      get: function (p) {
        return p && p.winrate;
      },
    },
    {
      key: 'mySurvival',
      label: 'Моя выживаемость',
      unit: '%',
      better: 'high',
      get: function (p) {
        return p && p.survival;
      },
    },
    {
      key: 'myBattles',
      label: 'Моих боёв',
      unit: '',
      better: 'high',
      get: function (p) {
        return p && p.battles;
      },
    },
  ].forEach(function (f) {
    const a = f.get(psA),
      b = f.get(psB);
    rows.push({
      group: 'Моя статистика',
      key: f.key,
      label: f.label,
      unit: f.unit,
      a: a == null ? null : a,
      b: b == null ? null : b,
      better: betterOf(a, b, f.better),
    });
  });
  const avA = blitzkitAverage(opts.averages, aId),
    avB = blitzkitAverage(opts.averages, bId);
  [
    {
      key: 'srvAvgDamage',
      label: 'Средний урон (сервер)',
      unit: '',
      better: 'high',
      get: function (p) {
        return p && p.avgDamage;
      },
    },
    {
      key: 'srvWinrate',
      label: 'Винрейт (сервер)',
      unit: '%',
      better: 'high',
      get: function (p) {
        return p && p.winrate;
      },
    },
  ].forEach(function (f) {
    const a = f.get(avA),
      b = f.get(avB);
    rows.push({
      group: 'Средние по серверу',
      key: f.key,
      label: f.label,
      unit: f.unit,
      a: a == null ? null : a,
      b: b == null ? null : b,
      better: betterOf(a, b, f.better),
    });
  });
  return {
    tankA: { id: aId, name: nameA, hasSpecs: !!specA },
    tankB: { id: bId, name: nameB, hasSpecs: !!specB },
    rows: rows,
    attribution: ATTRIBUTION,
  };
}

module.exports = {
  compareTanks: compareTanks,
  blitzkitAverage: blitzkitAverage,
  SPEC_FIELDS: SPEC_FIELDS,
  ATTRIBUTION: ATTRIBUTION,
};
