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
// Атрибуция: «ТТХ: базовые значения из файлов игры; средние: эталонные значения».

const ATTRIBUTION =
  'ТТХ: базовые значения из файлов игры (без экипажа и оборудования). Средние по серверу: эталонные значения.';

// tank-specs.js: [здоровье, скорость, обзор, урон, пробитие, перезарядка,
// ДПМ, тип цены, цена, тип орудия, уровень, тип танка]
const SPEC_FIELDS = [
  { key: 'hp', label: 'Прочность', idx: 0, unit: ' HP', better: 'high' },
  { key: 'speed', label: 'Скорость', idx: 1, unit: ' км/ч', better: 'high' },
  { key: 'viewRange', label: 'Обзор', idx: 2, unit: ' м', better: 'high' },
  { key: 'damage', label: 'Разовый урон', idx: 3, unit: '', better: 'high' },
  { key: 'penetration', label: 'Пробитие', idx: 4, unit: ' мм', better: 'high' },
  { key: 'reload', label: 'Перезарядка', idx: 5, unit: ' с', better: 'low' },
  // 2.2.7 (баг 7): у автозарядки перезарядки нет (null → честное «—»),
  // поэтому рядом — строка «Тип орудия»: она объясняет, почему «—».
  // format переводит код типа орудия в текст; better: null.
  { key: 'gunType', label: 'Тип орудия', idx: 9, unit: '', better: null, format: gunTypeRu },
  { key: 'dpm', label: 'ДПМ', idx: 6, unit: '', better: 'high' },
  // ПАГ5-230: уровень — не качество: better нет.
  { key: 'tier', label: 'Уровень', idx: 10, unit: '', better: null },
  // 2.2.7: тип танка (idx 11): 0 — исследуемый, 1 — премиум,
  // 2 — коллекционный. Код → текст, как gunTypeRu у типа орудия;
  // better: null (у типа нет «лучше/хуже»).
  { key: 'tankType', label: 'Тип танка', idx: 11, unit: '', better: null, format: tankTypeRu },
  // 2.2.7: класс танка (idx 12): НЕ из tank-specs.js (там только idx 0–11),
  // а из assets/offline/data/tanks.json (поле type) — main.js передаёт
  // opts.classes {tankId: type}. better: null (у класса нет «лучше/хуже»).
  {
    key: 'tankClass',
    label: 'Класс',
    idx: 12,
    unit: '',
    better: null,
    format: tankClassRu,
    source: 'classes',
  },
  // 2.2.7: броня и УВН (idx 13–15): НЕ из tank-specs.js — из энциклопедии
  // через fetchTankProfile (main.js): armorHull/armorTurret {front,side,rear},
  // depression/elevation. main.js передаёт opts.profiles {a, b}; нет профиля
  // (без ключа/офлайн) — null → честное «—». better — по числу: броня по
  // лобовой плите (high), УВН по модулю depression (low: −8 лучше −5).
  {
    key: 'armorHull',
    label: 'Броня корпуса',
    idx: 13,
    unit: '',
    better: 'high',
    format: armorRu,
    source: 'profiles',
    pick: (p) => (p && p.armorHull) || null,
    // ПАГ5-230: та же bramka, что у показа (armorRu): front вне
    // [0,10000] или не число не выигрывает better при «—» на экране.
    num: (v) =>
      v &&
      typeof v.front === 'number' &&
      Number.isFinite(v.front) &&
      v.front >= 0 &&
      v.front <= 10000
        ? v.front
        : null,
  },
  {
    key: 'armorTurret',
    label: 'Броня башни',
    idx: 14,
    unit: '',
    better: 'high',
    format: armorRu,
    source: 'profiles',
    pick: (p) => (p && p.armorTurret) || null,
    // ПАГ5-230: та же bramka, что у показа (armorRu): front вне
    // [0,10000] или не число не выигрывает better при «—» на экране.
    num: (v) =>
      v &&
      typeof v.front === 'number' &&
      Number.isFinite(v.front) &&
      v.front >= 0 &&
      v.front <= 10000
        ? v.front
        : null,
  },
  {
    key: 'gunDepression',
    label: 'УВН',
    idx: 15,
    unit: '',
    better: 'low',
    format: gunDepressionRu,
    source: 'profiles',
    pick: (p) =>
      p
        ? {
            depression: p.depression != null ? p.depression : null,
            elevation: p.elevation != null ? p.elevation : null,
          }
        : null,
    // ПАГ5-230: better — по показываемому (округлённому) углу:
    // −0,4° и −0,49° на экране оба «−0°», скрытая дробь не решает.
    num: (v) =>
      v &&
      typeof v.depression === 'number' &&
      Number.isFinite(v.depression) &&
      v.depression <= 0 &&
      v.depression >= -90
        ? -Math.abs(Math.round(v.depression))
        : null,
  },
  // 2.2.7: маскировка (idx 16): НЕ из WG API (он коэффициент не публикует)
  // и НЕ из tank-specs.js — из assets/offline/data/camo.json (742 танка,
  // [неподвижно, в движении, при выстреле], %): эффективные значения из
  // файлов игры (tools/gen-camo.js), сверены с эталоном 10/10. main.js
  // передаёт opts.camo {tankId: [still, moving, shooting]}; нет танка в
  // файле — null → честное «—». better — по still (high).
  {
    key: 'camo',
    label: 'Маскировка',
    idx: 16,
    unit: '',
    better: 'high',
    format: camoRu,
    source: 'camo',
    num: (v) => (v && v[0] != null ? Number(v[0]) : null),
  },
];

// ПФАЗ230: id танка — положительный safe-integer или каноническая
// строка цифр; NaN/'abc'/0/-1/1e308 — не танк (null), а не «Танк NaN».
function normalizeTankId(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v)) return Number(v);
  return null;
}
function tankName(names, id) {
  const raw = id != null && names && typeof names === 'object' ? names[String(id)] : null;
  if (typeof raw === 'string' && raw.trim()) return raw;
  return id != null ? 'Танк ' + id : 'Танк —';
}
function specOf(specs, tankId) {
  const id = normalizeTankId(tankId);
  if (id == null || !specs || typeof specs !== 'object' || !specs.tanks) return null;
  const row = specs.tanks[String(id)];
  return Array.isArray(row) ? row : null;
}

// Адаптер blitzkit-averages.json: data[tankId].mu.{b,d,w,s,f,x} —
// суммарные значения среднего игрока; среднее за бой = значение / mu.b.
function blitzkitAverage(averages, tankId) {
  const id = normalizeTankId(tankId);
  const data = averages && typeof averages === 'object' ? averages.data || averages.tanks : null;
  if (id == null || !data || typeof data !== 'object') return null;
  const e = data[String(id)];
  const mu = e && e.mu;
  // ПАГ5-230: mu — суммарные значения СРЕДНЕГО игрока, дробные
  // (mu.b=17,88 в реальном файле): целое требование num() обнуляло
  // все серверные средние. Тип строгий (строка/bool — null),
  // значения — конечные >=0, средние за бой — в физических капах:
  // avgDamage=999999/avgFrags=99 не печатаются как «средние сервера».
  const muNum = (v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e12 ? v : null;
  const b = muNum(mu && mu.b);
  if (!mu || !b) return null;
  for (const k of ['d', 'w', 's', 'f', 'x']) {
    if (mu[k] != null && muNum(mu[k]) == null) return null;
  }
  const perBattle = (k, cap) => {
    const v = muNum(mu[k]);
    return v == null || v / b > cap ? null : v / b;
  };
  const w = muNum(mu.w);
  const dmg = perBattle('d', 20000);
  const frags = perBattle('f', 7);
  const xp = perBattle('x', 10000);
  return {
    avgDamage: dmg == null ? null : Math.round(dmg),
    winrate: w == null || w > b ? null : +((100 * w) / b).toFixed(1),
    avgFrags: frags == null ? null : +frags.toFixed(2),
    avgXp: xp == null ? null : Math.round(xp),
    battles: b,
  };
}

function num(v) {
  // ПСР229: строгий целый счётчик >= 0; строка/bool/дробь — null.
  // ПФАЗ230: safe-integer — 1e308 счётчиком не является.
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
}
const POSITIVE_SPEC_KEYS = new Set([
  'hp',
  'speed',
  'viewRange',
  'damage',
  'penetration',
  'reload',
  'dpm',
  'tier',
]);
function specNum(v, key) {
  // ТТХ выше 1e9 не существует (цена/ДПМ/HP на порядки ниже):
  // невозможное — null, а не 1e308 в таблице сравнения.
  // ПГ-ЦИФ230: перезарядка/HP/урон = 0 невозможны — null, не «лучший».
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9) return null;
  if (key && POSITIVE_SPEC_KEYS.has(key) && v <= 0) return null;
  if (key === 'tier' && (!Number.isInteger(v) || v > 11)) return null;
  return v;
}

function playerStatsRow(stats) {
  const battles = num(stats && stats.battles);
  if (!battles) return null;
  // ПСР229: отсутствующий числитель — null; wins>battles клампится
  // к 100 (сохранённое поведение), битый тип — null.
  const wins = num(stats.wins);
  const survived = num(stats.survived_battles);
  const dmg = num(stats.damage_dealt);
  const xp = num(stats.xp);
  return {
    // ПАГ5-230: капы на бой — невозможное среднее не печатается.
    avgDamage: dmg == null || dmg / battles > 20000 ? null : Math.round(dmg / battles),
    winrate: wins == null || wins > battles ? null : +((100 * wins) / battles).toFixed(1),
    survival:
      survived == null || survived > battles ? null : +((100 * survived) / battles).toFixed(1),
    avgXp: xp == null || xp / battles > 10000 ? null : Math.round(xp / battles),
    battles: battles,
  };
}

// 2.2.7 (баг 7): у типа орудия нет «лучше/хуже» — better: null, и
// betterOf с better=null возвращает null, а не «a > b».
function gunTypeRu(v) {
  if (v === 0) return 'Обычное';
  if (v === 1) return 'Барабан';
  if (v === 2) return 'Дозарядка';
  return null;
}
function tankTypeRu(v) {
  if (v == null) return null;
  if (v === 0) return 'Исследуемый';
  if (v === 1) return 'Премиум';
  if (v === 2) return 'Коллекционный';
  return null;
}
function classOf(classes, tankId) {
  const id = normalizeTankId(tankId);
  if (id == null || !classes || typeof classes !== 'object') return null;
  const v = classes[String(id)];
  return typeof v === 'string' ? v : null;
}
function camoOf(camo, tankId) {
  const id = normalizeTankId(tankId);
  if (id == null || !camo || typeof camo !== 'object') return null;
  const v = camo[String(id)];
  return Array.isArray(v) ? v : null;
}
// Маскировка [неподвижно, в движении, при выстреле] → «27.8 / 17.2 / 7.2»
// (1 знак после запятой, % подразумеваются подписью строки). Нет значения —
// «—» (null). Частичные данные — «—» на месте отсутствующего.
function camoRu(v) {
  if (!v || !Array.isArray(v)) return null;
  const ok = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100;
  if (!ok(v[0])) return null;
  const f = (x) => (ok(x) ? (Math.round(x * 10) / 10).toFixed(1) : '—');
  return f(v[0]) + ' / ' + f(v[1]) + ' / ' + f(v[2]);
}
function tankClassRu(v) {
  if (v == null) return null;
  if (v === 'heavyTank') return 'Тяжёлый танк';
  if (v === 'mediumTank') return 'Средний танк';
  if (v === 'lightTank') return 'Лёгкий танк';
  if (v === 'AT-SPG') return 'ПТ-САУ';
  return null;
}
function armorRu(v) {
  if (!v || typeof v !== 'object') return null;
  // Броня выше 10000 мм не существует: невозможное — «—», не 1e308 мм.
  const ok = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 10000;
  if (!ok(v.front) && !ok(v.side) && !ok(v.rear)) return null;
  const c = (x) => (ok(x) ? Math.round(x) : '—');
  return c(v.front) + ' / ' + c(v.side) + ' / ' + c(v.rear) + ' мм';
}
function gunDepressionRu(v) {
  if (!v || typeof v !== 'object') return null;
  // ПСР229: depression <= 0, elevation >= 0; знак не переворачиваем.
  // ПФАЗ230: угол вне [-90, 90] невозможен — null, не «−1e308°».
  const d =
    typeof v.depression === 'number' &&
    Number.isFinite(v.depression) &&
    v.depression <= 0 &&
    v.depression >= -90
      ? v.depression
      : null;
  const e =
    typeof v.elevation === 'number' &&
    Number.isFinite(v.elevation) &&
    v.elevation >= 0 &&
    v.elevation <= 90
      ? v.elevation
      : null;
  if (d == null && e == null) return null;
  if (v.depression != null && d == null) return null;
  if (v.elevation != null && e == null) return null;
  const ds = d == null ? '—' : '−' + Math.abs(Math.round(d)) + '°';
  const es = e == null ? '—' : '+' + Math.round(e) + '°';
  return ds + ' / ' + es;
}
// ПАГ5-230: УВН — сначала показываемый угол склонения, при равенстве
// угол возвышения (раньше +20 против +5 игнорировался).
function gunDepressionBetter(a0, b0) {
  if (gunDepressionRu(a0) == null || gunDepressionRu(b0) == null) return null;
  const dep = (v) =>
    v && typeof v.depression === 'number' && Number.isFinite(v.depression)
      ? Math.abs(Math.round(v.depression))
      : null;
  const ele = (v) =>
    v && typeof v.elevation === 'number' && Number.isFinite(v.elevation)
      ? Math.round(v.elevation)
      : null;
  const da = dep(a0);
  const db = dep(b0);
  if (da == null || db == null) return null;
  if (da !== db) return da > db ? 'a' : 'b';
  const ea = ele(a0);
  const eb = ele(b0);
  if (ea == null || eb == null || ea === eb) return 'tie';
  return ea > eb ? 'a' : 'b';
}
function betterOf(a, b, better) {
  if (!better) return null;
  if (a == null || b == null) return null;
  if (a === b) return 'tie';
  if (better === 'low') return a < b ? 'a' : 'b';
  return a > b ? 'a' : 'b';
}

// compareTanks(aId, bId, {specs, statsA, statsB, averages, names})
// names: {tankId: 'ИС-7'} — имена танков (из encyclopedia/vehicles или FALLBACK_TANK_META).
function compareTanks(aId, bId, opts) {
  opts = opts && typeof opts === 'object' ? opts : {};
  aId = normalizeTankId(aId);
  bId = normalizeTankId(bId);
  const specA = specOf(opts.specs, aId),
    specB = specOf(opts.specs, bId);
  const nameA = tankName(opts.names, aId);
  const nameB = tankName(opts.names, bId);
  const rows = [];
  const profA = (opts.profiles && opts.profiles.a) || null;
  const profB = (opts.profiles && opts.profiles.b) || null;
  SPEC_FIELDS.forEach((f) => {
    const a0 =
      f.source === 'classes'
        ? classOf(opts.classes, aId)
        : f.source === 'camo'
          ? camoOf(opts.camo, aId)
          : f.source === 'profiles'
            ? f.pick
              ? f.pick(profA)
              : null
            : specA
              ? specA[f.idx]
              : null;
    const b0 =
      f.source === 'classes'
        ? classOf(opts.classes, bId)
        : f.source === 'camo'
          ? camoOf(opts.camo, bId)
          : f.source === 'profiles'
            ? f.pick
              ? f.pick(profB)
              : null
            : specB
              ? specB[f.idx]
              : null;
    const a = f.format ? f.format(a0) : specNum(a0, f.key);
    const b = f.format ? f.format(b0) : specNum(b0, f.key);
    rows.push({
      group: 'ТТХ',
      key: f.key,
      label: f.label,
      unit: f.unit,
      a: a,
      b: b,
      better:
        f.key === 'gunDepression'
          ? gunDepressionBetter(a0, b0)
          : f.num
            ? betterOf(
                f.key === 'camo'
                  ? camoRu(a0) == null
                    ? null
                    : f.num(a0)
                  : f.key === 'gunDepression'
                    ? gunDepressionRu(a0) == null
                      ? null
                      : f.num(a0)
                    : specNum(f.num(a0)),
                f.key === 'camo'
                  ? camoRu(b0) == null
                    ? null
                    : f.num(b0)
                  : f.key === 'gunDepression'
                    ? gunDepressionRu(b0) == null
                      ? null
                      : f.num(b0)
                    : specNum(f.num(b0)),
                f.better,
              )
            : betterOf(a, b, f.better),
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
      get: (p) => p && p.avgDamage,
    },
    {
      key: 'myWinrate',
      label: 'Мой винрейт',
      unit: '%',
      better: 'high',
      get: (p) => p && p.winrate,
    },
    {
      key: 'mySurvival',
      label: 'Моя выживаемость',
      unit: '%',
      better: 'high',
      get: (p) => p && p.survival,
    },
    {
      key: 'myAvgXp',
      label: 'Мой опыт за бой',
      unit: '',
      better: 'high',
      get: (p) => p && p.avgXp,
    },
    {
      key: 'myBattles',
      label: 'Моих боёв',
      unit: '',
      // ПАГ5-230: число боёв — не качество: better нет.
      better: null,
      get: (p) => p && p.battles,
    },
  ].forEach((f) => {
    const a = f.get(psA),
      b = f.get(psB);
    rows.push({
      group: 'Моя статистика',
      key: f.key,
      label: f.label,
      unit: f.unit,
      a: a == null ? null : a,
      b: b == null ? null : b,
      // ПАГ5-230: подсветка «лучше» только при достаточной выборке
      // с обеих сторон: 1 бой 100% не бьёт 10000 боёв 60%.
      better:
        psA && psB && psA.battles >= 30 && psB.battles >= 30 ? betterOf(a, b, f.better) : null,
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
      get: (p) => p && p.avgDamage,
    },
    {
      key: 'srvWinrate',
      label: 'Винрейт (сервер)',
      unit: '%',
      better: 'high',
      get: (p) => p && p.winrate,
    },
  ].forEach((f) => {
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

// Сравнение до 8 танков по базовым ТТХ (ПКОН3); best — индексы лучших.
function compareMany(ids, opts) {
  opts = opts && typeof opts === 'object' ? opts : {};
  // ПФАЗ230: только валидные id (мусор не становится «Танк NaN»),
  // дубли после нормализации ('5' и 5) — один танк.
  const unique = [
    ...new Set((Array.isArray(ids) ? ids : []).map(normalizeTankId).filter((id) => id != null)),
  ];
  const list = unique.slice(0, 8);
  const tanks = list.map((id) => ({
    id,
    name: tankName(opts.names, id),
    spec: specOf(opts.specs, id),
  }));
  const rows = SPEC_FIELDS.filter((f) => !f.source).map((f) => {
    const raw = tanks.map((t) => (t.spec ? t.spec[f.idx] : null));
    const values = raw.map((v) => (f.format ? f.format(v) : specNum(v, f.key)));
    let best = [];
    // ПАГ5-230: один танк не «лучший во всём» — сравнивать не с чем.
    if (f.better && tanks.length >= 2) {
      const nums = raw.map((v) => specNum(v, f.key));
      const known = nums.filter((v) => v != null && Number.isFinite(v));
      if (known.length) {
        const target = f.better === 'low' ? Math.min(...known) : Math.max(...known);
        best = nums.map((v, i) => (v === target ? i : -1)).filter((i) => i >= 0);
      }
    }
    return { key: f.key, label: f.label, unit: f.unit, values, best };
  });
  return {
    tanks: tanks.map((t) => ({ id: t.id, name: t.name, hasSpecs: !!t.spec })),
    rows,
    // ПАГ5-230: обрезание >8 танков — явное, не тихая потеря.
    truncated: unique.length > list.length,
    attribution: ATTRIBUTION,
  };
}
module.exports = {
  compareMany: compareMany,
  compareTanks: compareTanks,
  blitzkitAverage: blitzkitAverage,
  tankClassRu: tankClassRu,
  armorRu: armorRu,
  gunDepressionRu: gunDepressionRu,
  camoRu: camoRu,
  SPEC_FIELDS: SPEC_FIELDS,
  ATTRIBUTION: ATTRIBUTION,
};
