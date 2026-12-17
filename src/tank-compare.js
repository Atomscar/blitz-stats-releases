// Blitz Stats — сравнение танков лоб в лоб (идея №15). «ИС-7 или Об. 705 — что качать?» — одна таблица: ТТХ, средний урон, винрейт, выживаемость. Подсветка, где какой танк лучше. ТТХ — ТОЛЬКО из вшитой таблицы tank-specs.js (BlitzKit game files
// 11.22.0.1379, базовые значения без бонусов экипажа/оборудования — см. шапку tank-specs.js). Ничего не выдумывается: нет данных —
// честно «нет данных», а не ноль.
// Средние по серверу — из blitzkit-averages.json (mu: суммарные значения
// среднего игрока; за бой = значение / mu.b). Статистика игрока —
// из tanks/stats (battles/wins/damage_dealt/survived_battles).
// Атрибуция: «ТТХ: базовые значения из файлов игры; средние: эталонные значения».

const {
  dpmConsistent,
  gunTypeRu,
  tankTypeRu,
  camoRu,
  tankClassRu,
  armorRu,
  gunDepressionRu,
  gunDepressionBetter,
  armorBetter,
  camoBetter,
  betterOf,
  pctTenths,
  roundHalfUp,
  ownGet,
  tankName,
} = require('./tank-compare-format.js');
const ATTRIBUTION =
  'ТТХ: базовые значения из файлов игры (без экипажа и оборудования). Средние по серверу: эталонные значения.';
// biome-ignore format: компактно (лимит 600); П27GX-YA05 ненулевое среднее — не ложный 0
const avgRound = (v, digits) => { const r = digits ? roundHalfUp(v, digits) : Math.round(v); return r === 0 && v > 0 ? Number(v.toPrecision(2)) : r; };

// ПАГ5-230: тот же гейт, что показ (armorRu/gunDepressionRu):
// front вне [0,10000] или не число не выигрывает better при «—»
// на экране; УВН — по показываемому округлённому углу.
// biome-ignore format: компактно (лимит 600 строк модуля)
const armorFrontNum = (v) => { const f = v ? safeGet(v, 'front') : null; return typeof f === 'number' && Number.isFinite(f) && f >= 0 && f <= 10000 ? f : null; };
// biome-ignore format: компактно (лимит 600 строк модуля)
const depressionNum = (v) => { const d = v ? safeGet(v, 'depression') : null; return typeof d === 'number' && Number.isFinite(d) && d <= 0 && d >= -90 ? -Math.abs(Math.round(d)) : null; };
// biome-ignore format: компактно (лимит 600 строк модуля)
const depressionPick = (p) => (p ? { depression: safeGet(p, 'depression') != null ? safeGet(p, 'depression') : null, elevation: safeGet(p, 'elevation') != null ? safeGet(p, 'elevation') : null } : null);
// tank-specs.js: [здоровье, скорость, обзор, урон, пробитие, перезарядка, ДПМ, тип цены, цена, тип орудия, уровень, тип танка]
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
  // biome-ignore format: компактно (лимит 600 строк модуля)
  { key: 'tankClass', label: 'Класс', idx: 12, unit: '', better: null, format: tankClassRu, source: 'classes' },
  // 2.2.7: броня и УВН (idx 13–15): НЕ из tank-specs.js — из энциклопедии
  // через fetchTankProfile (main.js): armorHull/armorTurret {front,side,rear},
  // depression/elevation. main.js передаёт opts.profiles {a, b}; нет профиля
  // (без ключа/офлайн) — null → честное «—». better — по числу: броня по
  // лобовой плите (high), УВН по модулю depression (low: −8 лучше −5).
  // biome-ignore format: компактно (лимит 600 строк модуля)
  { key: 'armorHull', label: 'Броня корпуса', idx: 13, unit: '', better: 'high', format: armorRu, source: 'profiles', pick: (p) => (p && safeGet(p, 'armorHull')) || null, num: armorFrontNum },
  // biome-ignore format: компактно (лимит 600 строк модуля)
  { key: 'armorTurret', label: 'Броня башни', idx: 14, unit: '', better: 'high', format: armorRu, source: 'profiles', pick: (p) => (p && safeGet(p, 'armorTurret')) || null, num: armorFrontNum },
  // biome-ignore format: компактно (лимит 600 строк модуля)
  { key: 'gunDepression', label: 'УВН', idx: 15, unit: '', better: 'low', format: gunDepressionRu, source: 'profiles', pick: depressionPick, num: depressionNum },
  // 2.2.7: маскировка (idx 16): НЕ из WG API (он коэффициент не публикует)
  // и НЕ из tank-specs.js — из assets/offline/data/camo.json (742 танка,
  // [неподвижно, в движении, при выстреле], %): эффективные значения из
  // файлов игры (tools/gen-camo.js), сверены с эталоном 10/10. main.js
  // передаёт opts.camo {tankId: [still, moving, shooting]}; нет танка в
  // файле — null → честное «—». better — по still (high).
  // biome-ignore format: компактно (лимит 600 строк модуля)
  { key: 'camo', label: 'Маскировка', idx: 16, unit: '', better: 'high', format: camoRu, source: 'camo', num: (v) => (v && safeGet(v, 0) != null ? Number(safeGet(v, 0)) : null) },
];

// ПФАЗ230: id танка — положительный safe-integer или каноническая
// строка цифр; NaN/'abc'/0/-1/1e308 — не танк (null), а не «Танк NaN».
function normalizeTankId(v) {
  /* DH2206D16-ZJK01 канон id как TankSpecs.get: '+49'/'49.0'/'0x31'/'4.9e1' */
  let n = NaN;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'bigint') n = v > 0n && v <= 9007199254740991n ? Number(v) : NaN;
  else if (typeof v === 'string') {
    const t = v.trim();
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      const b = BigInt(t.replace(/^[+]/, ''));
      n = b <= 9007199254740991n ? Number(b) : NaN;
    } else if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
      const b = BigInt(t.replace(/^[+]/, '').replace(/\.0+$/, ''));
      n = b <= 9007199254740991n ? Number(b) : NaN;
    } else if (
      /^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) &&
      t.replace(/\D/g, '').length <= 15
    )
      n = Number(t);
  }
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
function specOf(specs, tankId) {
  const id = normalizeTankId(tankId); /* DH2206D16-ZJK01 */
  const tanks = specs && typeof specs === 'object' ? safeGet(specs, 'tanks') : null;
  if (id == null || !tanks || typeof tanks !== 'object') return null;
  const row = ownGet(tanks, String(id));
  if (Array.isArray(row)) return row;
  let keys;
  try {
    keys = Object.keys(tanks);
  } catch {
    return null;
  }
  const rows = keys
    .filter((k) => normalizeTankId(k) === id)
    .map((k) => ownGet(tanks, k))
    .filter(Array.isArray); /* DH2206D16-ZJK01 алиас ключа любой канон-формы */
  return rows.length &&
    rows.every((r) => {
      try {
        return JSON.stringify(r) === JSON.stringify(rows[0]);
      } catch {
        return r === rows[0];
      }
    })
    ? rows[0]
    : null; // WM10 алиас ключа таблицы, конфликт — null
}
const gunCodeOf = (spec) => {
  const v = spec ? safeGet(spec, 9) : null;
  return typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
}; // WM06/WM14
const reloadBlockedOf = (spec) => {
  const g = gunCodeOf(spec);
  return g != null && g !== 0;
}; /* DH2349D16-ZKP08 перезарядка только обычного орудия: барабан/дозарядка/битый код — «—» */
const profileFor = (p, id) => {
  if (!p || typeof p !== 'object') return null;
  const raw = safeGet(p, 'tankId');
  if (raw == null) return p;
  const pid = normalizeTankId(raw);
  return id != null && pid === id ? p : null;
}; /* DH2206D16-ZJK01 */
// DH0206D17-ZLZ04: «моя» статистика сверяется с танком и владельцем,
// как профиль: чужая строка танка/аккаунта не становится моей.
const ownerPairZLZ = (o) => {
  if (!o || typeof o !== 'object') return null;
  const ids = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => safeGet(o, k))
    .filter((v) => v != null && v !== '');
  const regs = ['region', 'ownerRegion', 'owner_region']
    .map((k) => safeGet(o, k))
    .filter((v) => v != null && v !== '');
  if (!ids.length && !regs.length) return null;
  const idSet = new Set(ids.map((v) => normalizeTankId(v)));
  const regSet = new Set(
    regs.map((v) => {
      const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
      return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
    }),
  );
  return {
    id: idSet.size === 1 ? [...idSet][0] : null,
    badId: ids.length > 0 && (idSet.size !== 1 || [...idSet][0] == null),
    region: regSet.size === 1 ? [...regSet][0] : null,
    badRegion: regs.length > 0 && (regSet.size !== 1 || [...regSet][0] == null),
  };
};
const ownerConflictZLZ = (a, b) =>
  !!(
    a &&
    b &&
    ((a.id != null && b.id != null && a.id !== b.id) ||
      (a.region && b.region && a.region !== b.region))
  );
const statsForZLZ = (stats, tankId, ownPair, otherPair) => {
  if (!stats || typeof stats !== 'object') return null;
  const rawTank = ['tankId', 'tank_id']
    .map((k) => safeGet(stats, k))
    .filter((v) => v != null && v !== '');
  if (rawTank.length && !rawTank.every((v) => normalizeTankId(v) === tankId)) return null;
  const pair = ownerPairZLZ(stats);
  if (pair && (pair.badId || pair.badRegion)) return null;
  if (ownerConflictZLZ(pair, ownPair) || ownerConflictZLZ(pair, otherPair)) return null;
  return stats;
};

// Адаптер blitzkit-averages.json: data[tankId].mu.{b,d,w,s,f,x} —
// суммарные значения среднего игрока; среднее за бой = значение / mu.b.
function blitzkitAverage(averages, tankId) {
  const id = normalizeTankId(tankId);
  if (id == null || !averages || typeof averages !== 'object') return null;
  const estList = safeGet(averages, 'estimatedTanks');
  // ПАГ5-230: mu — суммарные значения СРЕДНЕГО игрока, дробные
  // (mu.b=17,88 в реальном файле): целое требование num() обнуляло
  // все серверные средние. Тип строгий (строка/bool — null),
  // значения — конечные >=0, средние за бой — в физических капах:
  // avgDamage=999999/avgFrags=99 не печатаются как «средние сервера».
  const muNum = (v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e12 ? v : null;
  const evaluate = (e) => {
    const mu = e && typeof e === 'object' ? safeGet(e, 'mu') : null;
    // DH2144-U: оценочные средние помечены estimated:true в ответе.
    // biome-ignore format: компактно (лимит 600 строк модуля)
    const estimated = (e && safeGet(e, 'estimated') === true) || (Array.isArray(estList) && estList.some((x) => normalizeTankId(x) === id) /* DH2034D16-ZIJ05 оценочность не зависит от позиции в списке, как web */);
    const b = muNum(mu && safeGet(mu, 'b'));
    if (!mu || !b) return null;
    // DM14-230: та же минимальная выборка, что гейт better (CR31,
    // mu.b>=10), действует и на показ: mu.b=0.001 не даёт «средние
    // сервера» 20000/100%/7 из одной тысячной боя.
    if (b < 10) {
      return { avgDamage: null, winrate: null, avgFrags: null, avgXp: null, battles: b, estimated };
    }
    // CM40: битый mu.x не убивает валидные damage/winrate — per-field null ниже.
    const perBattle = (k, cap) => {
      const v = muNum(safeGet(mu, k));
      return v == null || v / b > cap ? null : v / b;
    };
    const w = muNum(safeGet(mu, 'w'));
    const dmgRaw = perBattle('d', 20000);
    const dmg = dmgRaw != null && dmgRaw >= 100 ? dmgRaw : null; // пол среднего урона, как WN8
    const frags = perBattle('f', 7);
    const xp = perBattle('x', 10000);
    return {
      avgDamage: dmg == null ? null : avgRound(dmg, 0),
      // DH2219-PV02 + П28ML28-ML08: край в десятых, как pctTenths и
      // web pctTenthsWeb: 9999/10000 — 99,9 в обоих деревьях, не 99,99.
      winrate:
        w == null || w > b || (100 * w) / b < 20 || (100 * w) / b > 80
          ? null
          : (() => {
              const wr = roundHalfUp((100 * w) / b, 1);
              return w < b && wr >= 100 ? 99.9 : w > 0 && wr <= 0 ? 0.1 : wr;
            })(),
      avgFrags: frags == null ? null : avgRound(frags, 2),
      avgXp: xp == null ? null : avgRound(xp, 0),
      battles: b,
      estimated,
    };
  };
  // JD20-230 + П28ML28-ML06: пустая, малая (mu.b<10) или полностью
  // битая запись data не затеняет валидные средние tanks — берётся
  // первая форма с хотя бы одним честным средним; usable нет нигде —
  // первая честная форма как раньше (малая выборка названа числом).
  // JD19-230: mu/поля через safeGet.
  // Конфликт алиасов ключа и форм data/tanks — карантин, как поиск
  // ТТХ: спорящие средние не выбираются порядком или точным ключом.
  const entries = [];
  for (const form of [safeGet(averages, 'data'), safeGet(averages, 'tanks')]) {
    if (!form || typeof form !== 'object') continue;
    let keys;
    try {
      keys = Object.keys(form);
    } catch {
      continue;
    }
    for (const k of keys) {
      if (!/^\d+$/.test(k.trim()) || Number(k.trim()) !== id) continue;
      const entry = ownGet(form, k);
      if (entry != null) entries.push(entry);
    }
  }
  let fallback = null;
  const usable = [];
  for (const entry of entries) {
    const result = evaluate(entry);
    if (
      result &&
      (result.avgDamage != null ||
        result.winrate != null ||
        result.avgFrags != null ||
        result.avgXp != null)
    )
      usable.push(result);
    else if (fallback == null) fallback = result;
  }
  const distinctUsable = [...new Map(usable.map((r) => [JSON.stringify(r), r])).values()];
  if (distinctUsable.length > 1)
    return {
      avgDamage: null,
      winrate: null,
      avgFrags: null,
      avgXp: null,
      battles: null,
      estimated: false,
      conflict: true,
    };
  if (distinctUsable.length === 1) return distinctUsable[0];
  return fallback;
}

function num(v) {
  // ПСР229: строгий целый счётчик >= 0; строка/bool/дробь — null.
  // ПФАЗ230: safe-integer — 1e308 счётчиком не является.
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
}
// biome-ignore format: компактно (лимит 600 строк модуля)
const POSITIVE_SPEC_KEYS = new Set(['hp', 'speed', 'viewRange', 'damage', 'penetration', 'reload', 'dpm', 'tier']);
// biome-ignore format: компактно (лимит 600 строк модуля)
const SPEC_CAPS = { hp: 10000, speed: 120, viewRange: 600, damage: 2000, penetration: 500, reload: 60, dpm: 10000 };
const INTEGER_SPEC_KEYS = new Set(['hp', 'viewRange', 'damage', 'penetration', 'dpm']);
// JD18-230: физические минимумы паспорта (реальные минимумы таблицы
// 742 танков заметно выше): hp 0.5/скорость 0.001 — не факт и не better.
const SPEC_MINS = { hp: 10, speed: 5, viewRange: 50, damage: 1, penetration: 1, dpm: 10 };
// UP-H1-230: Update 2.0 (6 Jan 2027) — уровни I-XI, MAX_TIER=11
// (как farm/advice/section-a3/self-check и реестр 9 XI танков);
// tier 12+ — невозможное. DF31 I-X superseded, как DF01.
const MAX_TIER = 11;
function specNum(v, key) {
  // П28OB28DH-OB04: паритет с лабораторией и strictNum фильтра —
  // строгая десятичная строка ТТХ ('1000') факт везде, '1e3'/'1,5' нет.
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) v = Number(v.trim());
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e9) return null;
  if (key && POSITIVE_SPEC_KEYS.has(key) && v <= 0) return null;
  // KB09-230: целые паспортные факты (дробны скорость/перезарядка).
  if (key && INTEGER_SPEC_KEYS.has(key) && !Number.isInteger(v)) return null;
  if (key === 'tier' && (!Number.isInteger(v) || v > 15))
    return null; /* ПDH0959D16-ZAM04 ТТХ/справочник до XV, как web compare и фильтр; MAX_TIER=11 — геймплей */
  if (key && SPEC_CAPS[key] != null && v > SPEC_CAPS[key]) return null;
  if (key && SPEC_MINS[key] != null && v < SPEC_MINS[key]) return null;
  if (key === 'reload' && v < 1) return null;
  // П29RK29-RK09 (остаток GO01): скорость/перезарядка печатаются двумя
  // знаками — канонизация до двух знаков, better не объявляется по
  // невидимой дроби глубже печати (60,001 против 60,004 — ничья).
  if (key === 'speed' || key === 'reload')
    return roundHalfUp(v, 2); /* DH2349D16-ZKR05 десятичный half-up: 4,015 -> 4,02 */
  return v;
}
// KB09b-230: ДПМ с проверкой сходимости (format.dpmConsistent).
function specDpm(spec) {
  if (!spec) return null;
  const n = (idx, key) => specNum(safeGet(spec, idx), key);
  return dpmConsistent(n(6, 'dpm'), n(3, 'damage'), n(5, 'reload'), safeGet(spec, 9));
}

function playerStatsRow(stats) {
  // JD19-230: поля статистики снимком через safeGet.
  const battles = num(stats && safeGet(stats, 'battles'));
  // HX14-230: бои на танке выше lifetime-капа (как COUNT_MAX виджета) —
  // не факт: вся строка неизвестна, а не «1e12 боёв».
  if (battles == null || battles > 1000000000) return null;
  // ПEP3-230 (EP09): известные 0 боёв — честный 0, не null/«—»;
  // средние при 0 боёв неизвестны.
  if (battles === 0) {
    return { avgDamage: null, winrate: null, survival: null, avgXp: null, battles: 0 };
  }
  const wins = num(safeGet(stats, 'wins'));
  const survived = num(safeGet(stats, 'survived_battles'));
  const dmg = num(safeGet(stats, 'damage_dealt'));
  const xp = num(safeGet(stats, 'xp'));
  return {
    // П28ML28-ML07: паритет web compareTanksWeb и физический кап
    // одного боя 50000: 1 бой с уроном 50000 — средний 50000, не «—».
    avgDamage:
      dmg == null || dmg > Math.max(20000 * battles, 50000) ? null : avgRound(dmg / battles),
    winrate: wins == null || wins > battles ? null : pctTenths(wins, battles),
    survival: survived == null || survived > battles ? null : pctTenths(survived, battles),
    avgXp: xp == null || xp / battles > 10000 ? null : avgRound(xp / battles),
    battles: battles,
  };
}

function dictAlias230(dict, tankId) {
  const id = normalizeTankId(tankId);
  if (id == null || !dict || typeof dict !== 'object') return undefined;
  let keys;
  try {
    keys = Object.keys(dict);
  } catch {
    return undefined;
  }
  const vals = keys
    .filter((k) => /^\d+$/.test(k.trim()) && Number(k.trim()) === id)
    .map((k) => ownGet(dict, k))
    .filter((v) => v !== undefined);
  if (!vals.length) return undefined;
  const sig = (v) => {
    try {
      return JSON.stringify(v);
    } catch {
      return null;
    }
  };
  return vals.every((v) => sig(v) != null && sig(v) === sig(vals[0])) ? vals[0] : undefined;
} /* DH1814D16-ZGH04 алиас ключа, конфликт — карантин */
function classOf(classes, tankId) {
  const v = dictAlias230(classes, tankId);
  return typeof v === 'string' ? v : null;
} /* DH1814D16-ZGH04 */
function camoOf(camo, tankId) {
  const v = dictAlias230(camo, tankId);
  return Array.isArray(v) ? v : null;
} /* DH1814D16-ZGH04 */

// JD17-230: hasSpecs — хотя бы одно валидное поле паспорта, а не
// просто непустой/пустой массив строки.
function hasValidSpec(spec) {
  if (!Array.isArray(spec)) return false;
  return SPEC_FIELDS.filter((f) => !f.source).some((f) => {
    if (f.key === 'dpm') return specDpm(spec) != null;
    const v = safeGet(spec, f.idx);
    if (f.key === 'reload' && reloadBlockedOf(spec)) return false; // WM14 + DH2349D16-ZKP08
    return f.format ? f.format(v) != null : specNum(v, f.key) != null;
  });
}

// compareTanks(aId, bId, {specs, statsA, statsB, averages, names})
// names: {tankId: 'ИС-7'} — имена танков (из encyclopedia/vehicles или FALLBACK_TANK_META).
function compareTanks(aId, bId, rawOpts) {
  // IT21-230: снимок opts, бросающий getter = поля нет.
  const opts =
    rawOpts && typeof rawOpts === 'object'
      ? {
          specs: safeGet(rawOpts, 'specs'),
          names: safeGet(rawOpts, 'names'),
          profiles: safeGet(rawOpts, 'profiles'),
          classes: safeGet(rawOpts, 'classes'),
          camo: safeGet(rawOpts, 'camo'),
          statsA: safeGet(rawOpts, 'statsA'),
          statsB: safeGet(rawOpts, 'statsB'),
          accountId: safeGet(rawOpts, 'accountId'),
          region: safeGet(rawOpts, 'region'),
          averages: safeGet(rawOpts, 'averages'),
        }
      : {};
  aId = normalizeTankId(aId);
  bId = normalizeTankId(bId);
  const specA = specOf(opts.specs, aId),
    specB = specOf(opts.specs, bId);
  const nameA = tankName(opts.names, aId);
  const nameB = tankName(opts.names, bId);
  const rows = [];
  const profA = profileFor(opts.profiles && safeGet(opts.profiles, 'a'), aId); // WM03
  const profB = profileFor(opts.profiles && safeGet(opts.profiles, 'b'), bId); // WM03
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
              ? safeGet(specA, f.idx)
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
              ? safeGet(specB, f.idx)
              : null;
    const a =
      f.key === 'reload' && reloadBlockedOf(specA)
        ? null
        : f.key === 'dpm'
          ? specDpm(specA)
          : f.format
            ? f.format(a0)
            : specNum(a0, f.key); // WM14 перезарядка барабана — прочерк, better нет
    const b =
      f.key === 'reload' && reloadBlockedOf(specB)
        ? null
        : f.key === 'dpm'
          ? specDpm(specB)
          : f.format
            ? f.format(b0)
            : specNum(b0, f.key); // WM14
    rows.push({
      group: 'ТТХ',
      key: f.key,
      label: f.label,
      unit: f.unit,
      a: a,
      b: b,
      better:
        f.key === 'camo'
          ? camoBetter(a0, b0)
          : f.key === 'gunDepression'
            ? gunDepressionBetter(a0, b0)
            : f.key === 'armorHull' || f.key === 'armorTurret'
              ? armorBetter(a0, b0)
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
  // DH0206D17-ZLZ04: владелец из opts (если передан) и пара сторон
  // сверяются; конфликт владельцев A/B — ни одна сторона не «моя».
  const ownPairZLZ = ownerPairZLZ(opts);
  const pairAZLZ = ownerPairZLZ(opts.statsA);
  const pairBZLZ = ownerPairZLZ(opts.statsB);
  const psA = playerStatsRow(statsForZLZ(opts.statsA, aId, ownPairZLZ, pairBZLZ)),
    psB = playerStatsRow(statsForZLZ(opts.statsB, bId, ownPairZLZ, pairAZLZ));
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
      // DH2144-U: оценочные средние помечены в строке сравнения.
      // П29RK29-RK05 (остаток DR04): бейдж «оценка» только при показанном значении, не рядом с «—».
      estimatedA: !!(avA && avA.estimated && a != null),
      estimatedB: !!(avB && avB.estimated && b != null),
      // CR31: минимальная выборка серверных средних (mu.b).
      better:
        avA && avB && avA.battles >= 10 && avB.battles >= 10 ? betterOf(a, b, f.better) : null,
    });
  });
  return {
    sameTank: aId != null && aId === bId, // DH0929-DR06: танк против себя назван честно
    // biome-ignore format: компактно (лимит 600 строк модуля)
    tankA: { id: aId, name: nameA, hasSpecs: hasValidSpec(specA), estimated: !!(avA && avA.estimated && (avA.avgDamage != null || avA.winrate != null)) }, // П29RK29-RK05
    // biome-ignore format: компактно (лимит 600 строк модуля)
    tankB: { id: bId, name: nameB, hasSpecs: hasValidSpec(specB), estimated: !!(avB && avB.estimated && (avB.avgDamage != null || avB.winrate != null)) }, // П29RK29-RK05
    rows: rows,
    attribution: ATTRIBUTION,
  };
}

// Сравнение до 8 танков по базовым ТТХ (ПКОН3); best — индексы лучших.
function compareMany(ids, rawOpts) {
  const opts =
    rawOpts && typeof rawOpts === 'object'
      ? { specs: safeGet(rawOpts, 'specs'), names: safeGet(rawOpts, 'names') }
      : {};
  // ПФАЗ230: только валидные id (мусор не становится «Танк NaN»),
  // дубли после нормализации ('5' и 5) — один танк.
  let inputIds = [];
  try {
    if (Array.isArray(ids)) inputIds = ids;
  } catch {
    inputIds = [];
  }
  // П28ML28-ML12: кап входа 100000, как лаборатория: 200000 id не
  // обрабатываются целиком, усечение названо inputCapped.
  const idsLen = safeGet(inputIds, 'length') || 0;
  const inputCapped = idsLen > 100000;
  const normalized = [];
  for (let i = 0; i < Math.min(idsLen, 100000); i++)
    normalized.push(normalizeTankId(safeGet(inputIds, i))); // JD19
  // DF32: невалидные id не выбрасываются молча — dropped в ответе.
  // DM16-230: дубли того же id — тоже потеря входа, а не тишина:
  // duplicates отдельно, dropped считает обе причины.
  const invalid = normalized.filter((id) => id == null).length;
  const unique = [...new Set(normalized.filter((id) => id != null))];
  const duplicates = normalized.length - invalid - unique.length;
  const dropped = invalid + duplicates;
  const list = unique.slice(0, 8);
  const tanks = list.map((id) => ({
    id,
    name: tankName(opts.names, id),
    spec: specOf(opts.specs, id),
  }));
  const rows = SPEC_FIELDS.filter((f) => !f.source).map((f) => {
    const raw = tanks.map((t) => (t.spec ? safeGet(t.spec, f.idx) : null));
    const values = raw.map(
      (v, i) =>
        f.key === 'reload' && reloadBlockedOf(tanks[i].spec)
          ? null
          : f.key === 'dpm'
            ? specDpm(tanks[i].spec)
            : f.format
              ? f.format(v)
              : specNum(v, f.key), // WM14
    );
    let best = [];
    // ПАГ5-230: один танк не «лучший во всём» — сравнивать не с чем.
    if (f.better && tanks.length >= 2) {
      const nums =
        f.key === 'dpm' || f.key === 'reload' ? values : raw.map((v) => specNum(v, f.key)); // WM14 best по тем же значениям, что показ
      const known = nums.filter((v) => v != null && Number.isFinite(v));
      // DF27: «лучший» только при >=2 известных значениях: одно
      // известное без соперника — не best (как better=null в паре).
      // JD15-230: best только когда известны ВСЕ значения: неизвестный
      // третий танк мог бы быть лучше — «лучший» не объявляется.
      if (known.length >= 2 && known.length === tanks.length) {
        const target = f.better === 'low' ? Math.min(...known) : Math.max(...known);
        best = nums.map((v, i) => (v === target ? i : -1)).filter((i) => i >= 0);
      }
    }
    return { key: f.key, label: f.label, unit: f.unit, values, best };
  });
  return {
    tanks: tanks.map((t) => ({ id: t.id, name: t.name, hasSpecs: hasValidSpec(t.spec) })),
    rows,
    // ПАГ5-230: обрезание >8 танков — явное, не тихая потеря.
    // DF32: dropped — число отброшенных невалидных id.
    truncated: unique.length > list.length,
    // JD16-230: сколько танков отрезано лимитом 8 — числом, не флагом.
    truncatedCount: unique.length - list.length,
    omitted: unique.length - list.length,
    dropped: dropped,
    duplicates: duplicates,
    inputCapped: inputCapped,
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
  // CR33-230: экспорт заморожен вместе с элементами.
  SPEC_FIELDS: Object.freeze(SPEC_FIELDS.map((f) => Object.freeze(Object.assign({}, f)))),
  ATTRIBUTION: ATTRIBUTION,
  MAX_TIER: MAX_TIER,
};
