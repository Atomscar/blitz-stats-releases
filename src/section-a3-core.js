// Blitz Stats — раздел А3, ядро (распил порция 19): строгие хелперы,
// п.47 полосы ТТХ, п.48 DPM/«пикабу»/шанс пробития, п.49 танк против
// среднего по уровню и схемы/хелперы сторожа полей WG API (п.50).
// Дословно из section-a3.js; публичный API прежний — реэкспорт
// оттуда (===), проверка/аналитика остались в section-a3.js.
const { strictNum, strictInt, normalizeId, strictIsoMs } = require('./strict-num230.js'); // П27HE-YE07
// П23CO-HS01: «из 101 танка уровня», «из 102/111 танков уровня».
function tanksGenitiveWordR(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'танков';
  if (!Number.isInteger(n)) return 'танка'; // П25CY-RA04
  const a = Math.abs(n) % 100;
  return a % 10 === 1 && !(a > 10 && a < 20) ? 'танка' : 'танков';
}

// ПЧИС230: только настоящее конечное число; null/''/true/'5' — null.
function num(v) {
  return strictNum(v);
}
function pos(v) {
  const n = strictNum(v);
  return n != null && n > 0 ? n : null;
}
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
function round(v, digits) {
  // FY18-230: round(1e308,1) не становится Infinity через v*10.
  if (!Number.isFinite(v)) return v;
  if (Math.abs(v) >= 1e15) return v;
  const k = 10 ** (digits || 0);
  const rSS = (Math.sign(v) * Math.round(Number(Math.abs(v).toFixed(10)) * k)) / k;
  return rSS === 0 ? 0 : rSS; // П29SS29-SS03
}

// ---------- п.47: полосы-распределения под ТТХ ----------
// tank-specs: [hp, speed, view, damage, pen, reload, dpm, priceType,
// price, gunType, tier, tankType]. Полоса строится по танкам ТОГО ЖЕ
// уровня из той же таблицы: min..max, квартили p25/p50/p75, маркер
// танка и процентиль «лучше, чем X% танков уровня» (для перезарядки
// меньше = лучше, процентиль считается в обратную сторону).
function readonlyViewA3(obj) {
  return new Proxy(obj, {
    set: () => true,
    deleteProperty: () => true,
    defineProperty: () => true,
  });
}
const BAND_FIELDS = readonlyViewA3(
  [
    /* ПDH0144D16-TE12 физические капы/целые полей, как SPEC_CAPS лаборатории */
    {
      key: 'hp',
      label: 'Прочность',
      idx: 0,
      unit: ' HP',
      better: 'high',
      min: 10,
      max: 10000,
      int: true,
    },
    { key: 'speed', label: 'Скорость', idx: 1, unit: ' км/ч', better: 'high', min: 5, max: 120 },
    {
      key: 'viewRange',
      label: 'Обзор',
      idx: 2,
      unit: ' м',
      better: 'high',
      min: 50,
      max: 600,
      int: true,
    },
    {
      key: 'damage',
      label: 'Разовый урон',
      idx: 3,
      unit: '',
      better: 'high',
      min: 1,
      max: 2000,
      int: true,
    },
    {
      key: 'penetration',
      label: 'Пробитие',
      idx: 4,
      unit: ' мм',
      better: 'high',
      min: 1,
      max: 500,
      int: true,
    },
    { key: 'reload', label: 'Перезарядка', idx: 5, unit: ' с', better: 'low', min: 1, max: 60 },
    { key: 'dpm', label: 'ДПМ', idx: 6, unit: '', better: 'high', min: 10, max: 10000, int: true },
  ].map(readonlyViewA3),
);
const BAND_MIN_PEERS = 8; // меньше танков уровня — полоса врёт, не рисуем

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (1 - (at - lo)) + sorted[hi] * (at - lo);
}

function specRow(specs, tankId) {
  if (!specs?.tanks) return null;
  const id = normalizeId(tankId);
  if (id == null) return null;
  const row = specs.tanks[String(id)];
  return Array.isArray(row) ? row : null;
}

function distributionBands(specs, tankId) {
  const row = specRow(specs, tankId);
  if (!row) return null;
  const tier = strictInt(row[10]);
  if (tier == null || tier < 1 || tier > 11) return null;
  // JS20-230: ключи '01' и '1' — один танк, не два пира в полосе.
  const seenPeers = new Set();
  const peers = Object.entries(specs.tanks)
    .filter(([key, r]) => {
      if (!Array.isArray(r) || strictInt(r[10]) !== tier) return false;
      const id = normalizeId(key);
      if (id == null || seenPeers.has(id)) return false;
      seenPeers.add(id);
      return true;
    })
    .map(([, r]) => r);
  if (peers.length < BAND_MIN_PEERS) return null;
  const bands = [];
  for (const f of BAND_FIELDS) {
    const judgeTE = (v) => {
      const n = num(v);
      if (n == null || n < f.min || n > f.max || (f.int && !Number.isInteger(n))) return null;
      return f.key === 'speed' || f.key === 'reload' ? round(n, 2) : n;
    }; // ПDH0144D16-TE12/TE02
    const value = judgeTE(row[f.idx]);
    const vals = peers
      .map((r) => judgeTE(r[f.idx]))
      .filter((v) => v != null)
      .sort((a, b) => a - b);
    if (value == null || value <= 0 || vals.length < BAND_MIN_PEERS) {
      bands.push({ key: f.key, label: f.label, unit: f.unit, value: null, note: 'нет данных' });
      continue;
    }
    const min = vals[0];
    const max = vals[vals.length - 1];
    const span = max - min;
    const markerPct = span > 0 ? clamp(((value - min) / span) * 100, 0, 100) : 50;
    const betterCount =
      f.better === 'low'
        ? vals.filter((v) => v > value).length
        : vals.filter((v) => v < value).length;
    const equalCount = vals.filter((v) => v === value).length;
    bands.push({
      key: f.key,
      label: f.label,
      unit: f.unit,
      value: value,
      min: min,
      max: max,
      p25: round(quantile(vals, 0.25), 1),
      p50: round(quantile(vals, 0.5), 1),
      p75: round(quantile(vals, 0.75), 1),
      markerPct: round(markerPct, 1),
      // ПCG3-230: все равны (span=0) — квартили в центре, не выдуманный разброс.
      p25Pct: span > 0 ? round(clamp(((quantile(vals, 0.25) - min) / span) * 100, 0, 100), 1) : 50,
      p75Pct: span > 0 ? round(clamp(((quantile(vals, 0.75) - min) / span) * 100, 0, 100), 1) : 50,
      // DH0929-DR07: «лучше, чем X%» среди ОСТАЛЬНЫХ танков уровня (без
      // себя, как ранги лаборатории): лучший — 100%, худший — 0%; равные
      // другие — половиной, чтобы медиана давала ~50%.
      percentile:
        vals.length > 1
          ? round((100 * (betterCount + (equalCount - 1) / 2)) / (vals.length - 1), 0)
          : 50,
      peers: vals.length,
    });
  }
  return {
    tankId: normalizeId(tankId),
    tier: tier,
    peersTotal: peers.length,
    bands: bands,
    note:
      'Полоса — танки ' +
      tier +
      ' уровня из таблицы ТТХ: тёмная часть — ' +
      'средняя половина (25–75%), точка — этот танк.',
  };
}

// ---------- п.48: DPM / «пикабу» / шанс пробития ----------
// Допущения (показываются в UI коротко): базовые ТТХ без экипажа и
// оборудования; пробитие ±25% равномерно; нормализация ББ 5°,
// подкалиберный 2°, кумулятивный 0°; рикошет от 70° (без правила
// «калибр втрое толще брони» — калибра в ТТХ нет); броня — номинальная
// плита без экранов и приведённой брони от наклона корпуса.
// KM10-230: таблица приватная; экспортируется копия, её мутация
// (добавление he) не меняет механику penChance.
const SHELL_NORM_DEG_PRIVATE = Object.freeze({ ap: 5, apcr: 2, heat: 0 });
const SHELL_NORM_DEG = { ...SHELL_NORM_DEG_PRIVATE };
const RICOCHET_DEG = 70;
const PEN_SPREAD = 0.25;

// Белый список снарядов: '__proto__'/'constructor' — не снаряд (раньше
// SHELL_NORM_DEG['__proto__'] давал Object.prototype и NaN-шанс).
function shellNorm(shell) {
  const key = typeof shell === 'string' ? shell.trim().toLowerCase() : shell;
  return Object.hasOwn(SHELL_NORM_DEG_PRIVATE, key)
    ? SHELL_NORM_DEG_PRIVATE[key]
    : SHELL_NORM_DEG_PRIVATE.ap;
}
function shellKey(shell) {
  const key = typeof shell === 'string' ? shell.trim().toLowerCase() : shell;
  return Object.hasOwn(SHELL_NORM_DEG_PRIVATE, key) ? key : 'ap';
}
function angleOrNull(v) {
  if (v == null) return 0;
  const n = strictNum(v);
  return n != null && n >= 0 && n <= 89 ? n : null;
}
function effectiveArmor(armorMm, angleDeg, shell) {
  const armorRaw = pos(armorMm);
  if (armorRaw == null) return null;
  const angle = angleOrNull(angleDeg);
  if (angle == null) return null;
  const norm = shellNorm(shell);
  const effAngle = Math.max(0, angle - norm);
  // JS21-230: без капа-факта 100000: броня 1e6 — эффективная 1e6.
  // CG09/CY24-230: переполнение (броня ~1e308 под углом) насыщается
  // конечным потолком 1e15, а не Infinity/null: шанс считается по
  // отношению отдельно и остаётся точным, цифра брони не врёт порядком.
  const eff = armorRaw / Math.cos((effAngle * Math.PI) / 180);
  return Number.isFinite(eff) ? Math.min(eff, 1e15) : 1e15;
}

function penChance(opts) {
  const o = opts || {};
  const penRaw = pos(o.penetration);
  const armorRaw = pos(o.armor);
  if (penRaw == null || armorRaw == null) return null;
  // FY15/CG09/CY24-230: effectiveArmor конечен (кап внутри
  // effectiveArmor). HX06-230: шанс считается по ОТНОШЕНИЮ брони к
  // пробитию, а не по обоим, клампнутым в 10000: pen=1e6 против
  // armor=20000 — 100%, а не ложные 50% от равных капов.
  const pen = penRaw;
  const armor = armorRaw;
  const angle = angleOrNull(o.angleDeg);
  if (angle == null) return null;
  // JS22-230: заданный, но неизвестный снаряд (HE и пр.) — null, а не
  // тихий расчёт как AP: у HE другая механика, шанс не выдумываем.
  if (
    o.shell != null &&
    !(
      typeof o.shell === 'string' &&
      Object.hasOwn(SHELL_NORM_DEG_PRIVATE, o.shell.trim().toLowerCase())
    )
  )
    return null;
  const shell = shellKey(o.shell); // FY16-230: 'HEAT' — heat, не ap
  if (angle >= RICOCHET_DEG && shell !== 'heat') {
    return {
      chancePct: 0,
      effectiveArmor: (() => {
        const e = effectiveArmor(armor, angle, shell);
        return e == null ? null : round(e, 0);
      })(),
      ricochet: true,
      note: 'Угол от 70° — рикошет (без правила калибра).',
    };
  }
  const eff = effectiveArmor(armor, angle, shell);
  // Ролл пробития равномерный [pen*0.75, pen*1.25]: шанс = доля роллов
  // не ниже эффективной брони. Считаем через eff/pen (без переполнения
  // pen*1.25 при pen~1e308 и без потери отношения при клампах).
  const effAngle = Math.max(0, angle - shellNorm(shell));
  const ratio = armor / pen / Math.cos((effAngle * Math.PI) / 180);
  const chance = clamp((1 + PEN_SPREAD - ratio) / (2 * PEN_SPREAD), 0, 1);
  let chancePctTE = round(chance * 100, 0); /* ПDH0144D16-TE08 целый процент без ложных 100/0 */
  if (chance < 1 && chancePctTE >= 100) chancePctTE = 99;
  if (chance > 0 && chancePctTE <= 0) chancePctTE = 1;
  return {
    chancePct: chancePctTE,
    effectiveArmor: eff == null ? null : round(eff, 0),
    ricochet: false,
    note: 'Оценка: пробитие ±25%, нормализация снаряда, без экранов.',
  };
}

// «Пикабу»: урон за окно выглядывания и время убийства цели.
// Обычное орудие: выстрелы в моменты 0, reload, 2*reload... в окне.
// Барабан/дозарядка: перезарядки одного выстрела в ТТХ нет (null) —
// честно считаем только по ДПМ, без выдуманного клипа.
function peekaboo(opts) {
  const o = opts || {};
  const damage = pos(o.damage);
  const reload = pos(o.reload);
  // DPM из damage/reload — источник правды; противоречащий входной dpm
  // не печатается рядом молча. Входной dpm — только для барабана
  // (reload нет).
  const computedDpm = damage && reload ? (damage * 60) / reload : null;
  const dpm = computedDpm != null ? computedDpm : pos(o.dpm);
  if (damage == null && dpm == null) return null;
  // AO14: физически невозможные ТТХ (reload 0.001 -> DPM 6 млн) — null.
  if (dpm != null && dpm > 20000) return null;
  // EO13: перезарядка в годы — невозможные ТТХ, не dpm=0/убийство за 9e9 с.
  if (reload != null && reload > 3600) return null;
  if (dpm != null && dpm < 1) return null;
  if (damage != null && damage > 30000) return null;
  // FY17-230: микроскопический урон (<1 HP) — невозможные ТТХ:
  // масштабирование damage/reload не обходит капы DPM.
  if (damage != null && damage < 1) return null;
  if (reload != null && reload < 0.05) return null;
  if (o.windowSec != null && pos(o.windowSec) == null) return null;
  // CY23-230: окно сатурируется на сутки, HP цели — на 1e12; сатурация
  // НЕ молчаливая: нота ниже прямо говорит, что секунды — нижняя
  // граница для капа, а не точное время убийства абсурдной цели
  // (HX07-230: молчаливый кламп в 1e7 занижал секунды в 100 раз).
  const windowCapped = pos(o.windowSec) != null && pos(o.windowSec) > 86400;
  const windowSec = Math.min(pos(o.windowSec) || 10, 86400);
  let shotsInWindow = null;
  let burstInWindow = null;
  if (damage != null && reload != null) {
    // ПCG3-230: float-граница (0.3/0.1=2.999…) не теряет выстрел на краю окна.
    shotsInWindow = Math.floor(windowSec / reload + 1e-9) + 1;
    if (!Number.isSafeInteger(shotsInWindow) || shotsInWindow > 100000) return null;
    burstInWindow = shotsInWindow * damage;
    if (!Number.isFinite(burstInWindow)) return null;
  }
  let secondsToKill = null;
  const targetHpRaw = pos(o.targetHp);
  const hpCapped = targetHpRaw != null && targetHpRaw > 1e12;
  const targetHp = hpCapped ? 1e12 : targetHpRaw;
  if (targetHp != null && damage != null && reload != null) {
    const shots = Math.ceil(targetHp / damage);
    secondsToKill = round((shots - 1) * reload, 1);
  } else if (targetHp != null && dpm != null) {
    secondsToKill = round((targetHp / dpm) * 60, 1);
  }
  if (secondsToKill != null && !Number.isFinite(secondsToKill)) return null;
  const capNote =
    (windowCapped ? ' Окно ограничено сутками (86400 с).' : '') +
    (hpCapped
      ? ' HP цели выше капа 1e12: секунды убийства — нижняя граница, не точное значение.'
      : '');
  return {
    dpm: dpm != null ? round(dpm, 0) : null,
    damage: damage,
    reload: reload,
    windowSec: windowSec,
    shotsInWindow: shotsInWindow,
    burstInWindow: burstInWindow,
    secondsToKill: secondsToKill,
    note:
      (reload == null
        ? 'Барабан/дозарядка: ДПМ из ТТХ, клип не выдумываем.'
        : 'Базовые ТТХ без экипажа и оборудования.') + capNote,
  };
}

// Сводка п.48 для пары танков: A стреляет по лбу B и наоборот.
// profiles: {a:{armorHull:{front}}, b:{...}} — нет профиля, шанс null.
function gunVsArmor(specs, tankId, targetArmorFront) {
  const row = specRow(specs, tankId);
  if (!row) return null;
  return {
    peekaboo: peekaboo({ damage: row[3], reload: row[5], dpm: row[6] }),
    penVsFront: penChance({ penetration: row[4], armor: targetArmorFront, angleDeg: 0 }),
    penVsFront30: penChance({ penetration: row[4], armor: targetArmorFront, angleDeg: 30 }),
  };
}

// ---------- п.49: танк против среднего по уровню ----------
// Среднее по уровню — из эталонных средних (mu): по каждому танку
// уровня среднее за бой = mu.d/mu.b и т.д.; агрегат уровня — взвешенно
// по mu.b (популярность) + медиана по танкам. Периода у источника нет:
// честно «данные на <дата файла>», а не «за 3 месяца».
function tankAverage(averages, tankId) {
  const data = averages && (averages.data || averages.tanks);
  const id = normalizeId(tankId);
  const e = data && id != null ? data[String(id)] : null;
  const mu = e?.mu;
  // mu эталонных средних — взвешенные дробные агрегаты (b=195.32),
  // не счётчики: строгое конечное число >= 0, но не целое.
  const b = mu ? strictNum(mu.b) : null;
  // EO14: mu.b=1e-9 — эпсилон, не выборка: winrate 100% из него ложь.
  // LA24-230: астрономическая выборка — не факт, overflow не считаем.
  if (b == null || b < 1 || b > 10000000) return null;
  const per = (v, max) => {
    const n = strictNum(v);
    if (n == null || n < 0) return null;
    const avg = n / b;
    return avg <= max ? avg : null; // AO12: невозможная средняя — null
  };
  const wins = strictNum(mu.w);
  // П28KP28-KU03: выживаемость — mu.v; mu.s — засветы, не survival.
  const survived = strictNum(mu.v);
  // DH0929-DR08: оценочность среднего не теряется (как tank-compare).
  const estList = averages && averages.estimatedTanks;
  const estimated =
    (e && e.estimated === true) ||
    (Array.isArray(estList) &&
      estList.some(
        (x) => normalizeId(x) === id,
      )) /* DH2034D16-ZIJ05 sweep: тот же срез 5000 в средних по танку */;
  return {
    estimated: estimated,
    battles: b,
    avgDamage: (() => {
      const v = per(mu.d, 20000);
      return v != null && v >= 100 ? v : null;
    })() /* DH1814D16-ZGH01 */,
    winrate:
      wins != null && wins >= 0 && wins <= b && 100 * (wins / b) >= 20 && 100 * (wins / b) <= 80
        ? 100 * (wins / b)
        : null /* DH1814D16-ZGH01 */,
    avgFrags: per(mu.f, 7),
    avgXp: per(mu.x, 10000),
    survival: survived != null && survived >= 0 && survived <= b ? 100 * (survived / b) : null,
  };
}

function tierAverage(specs, averages, tankId) {
  const row = specRow(specs, tankId);
  if (!row || !averages) return null;
  const tier = strictInt(row[10]);
  if (tier == null || tier < 1 || tier > 11) return null;
  const rows = [];
  for (const id of Object.keys(specs.tanks)) {
    const r = specs.tanks[id];
    if (!Array.isArray(r) || strictInt(r[10]) !== tier) continue;
    const avg = tankAverage(averages, id);
    if (avg) rows.push(avg);
  }
  const mine = tankAverage(averages, tankId);
  if (rows.length < BAND_MIN_PEERS || !mine) return null;
  // Метрика уровня — только по танкам, где она известна; null не
  // разбавляет среднее нулём и не превращается в NaN.
  const wavg = (get) => {
    const known = rows.filter((r) => get(r) != null);
    if (known.length < BAND_MIN_PEERS) return null;
    const weight = known.reduce((sum, r) => sum + r.battles, 0);
    return known.reduce((sum, r) => sum + get(r) * r.battles, 0) / weight;
  };
  const median = (get) => {
    const vals = rows
      .map(get)
      .filter((v) => v != null)
      .sort((a, b) => a - b);
    return vals.length >= BAND_MIN_PEERS ? quantile(vals, 0.5) : null;
  };
  const rnd = (v, d) => (v != null && Number.isFinite(v) ? round(v, d) : null);
  const level = {
    avgDamage: rnd(
      wavg((r) => r.avgDamage),
      0,
    ),
    winrate: rnd(
      wavg((r) => r.winrate),
      1,
    ),
    avgFrags: rnd(
      wavg((r) => r.avgFrags),
      2,
    ),
    avgXp: rnd(
      wavg((r) => r.avgXp),
      0,
    ),
    medianDamage: rnd(
      median((r) => r.avgDamage),
      0,
    ),
    medianWinrate: rnd(
      median((r) => r.winrate),
      1,
    ),
  };
  const delta = (a, b, d) => (a != null && b != null ? round(a - b, d) : null);
  // HX10-230: дата источника из будущего — не факт, честный null.
  // П27HE-YE07: будущее определяется по моменту с зоной (строгий
  // парсер strictIsoMs), а не срезом ISO против UTC-сегодня: момент
  // 2026-12-16T00:30+13:00 уже наступил к 2026-12-15T12:00Z. Дата
  // подписи — локальный календарный день момента у пользователя,
  // допуск рассинхрона часов 5 минут, как в остальных модулях.
  const sourceMs = typeof averages.time === 'string' ? strictIsoMs(averages.time) : null;
  const date =
    sourceMs != null && sourceMs <= Date.now() + 5 * 60 * 1000
      ? (() => {
          const d = new Date(sourceMs);
          const y = d.getFullYear();
          if (y < 0 || y > 9999) return null;
          return (
            String(y).padStart(4, '0') +
            '-' +
            String(d.getMonth() + 1).padStart(2, '0') +
            '-' +
            String(d.getDate()).padStart(2, '0')
          );
        })()
      : null;
  const dateLabel = date
    ? date.slice(8, 10) + '.' + date.slice(5, 7) + '.' + date.slice(0, 4)
    : null;
  const estimatedCount = rows.filter((r) => r.estimated).length;
  return {
    tier: tier,
    tanks: rows.length,
    // DH0929-DR08: доля оценочных средних названа, а не молча в агрегате.
    estimated: estimatedCount > 0,
    estimatedCount: estimatedCount,
    estimatedShare: rows.length ? round((100 * estimatedCount) / rows.length, 0) : 0,
    tank: {
      estimated: !!mine.estimated,
      avgDamage: rnd(mine.avgDamage, 0),
      winrate: rnd(mine.winrate, 1),
      avgFrags: rnd(mine.avgFrags, 2),
      avgXp: rnd(mine.avgXp, 0),
    },
    level: level,
    delta: {
      avgDamage: delta(mine.avgDamage, level.avgDamage, 0),
      winrate: delta(mine.winrate, level.winrate, 1),
      avgFrags: delta(mine.avgFrags, level.avgFrags, 2),
      avgXp: delta(mine.avgXp, level.avgXp, 0),
    },
    sourceDate: date,
    note:
      'Среднее по ' +
      tier +
      ' уровню из эталонных средних' +
      (dateLabel ? ' (данные на ' + dateLabel + ')' : '') + // П27HE-YE07
      (estimatedCount
        ? '; оценочные средние у ' +
          estimatedCount +
          ' из ' +
          rows.length +
          ' ' +
          tanksGenitiveWordR(rows.length) +
          ' уровня' // П23CO-HS01
        : '') +
      '; период источник не указывает — это не «за 3 месяца».',
  };
}

// ---------- п.50: сторож полей WG API ----------
// Ожидаемые поля тех ответов, на которых живёт приложение. Пропажа
// критичного поля или смена типа = fail диагностики, необязательного =
// warn. Сигнатура стабильна: endpoint + отсортированные проблемы,
// чтобы один и тот же слом не плодил разные отчёты. Живых запросов
// здесь нет — проверка на уже полученном ответе/фикстурах.
const WG_FIELD_SCHEMAS = {
  'account/info': {
    root: 'account',
    critical: [
      ['nickname', 'string'],
      ['statistics.all.battles', 'number'],
      ['statistics.all.wins', 'number'],
      ['statistics.all.damage_dealt', 'number'],
    ],
    optional: [
      ['statistics.all.survived_battles', 'number'],
      ['statistics.all.xp', 'number'],
      ['statistics.all.shots', 'number'],
      ['statistics.all.hits', 'number'],
      ['statistics.all.frags', 'number'],
      // Дрейф rating/времени сторож тоже видит, а не только all.
      ['statistics.rating.battles', 'number'],
      ['statistics.rating.wins', 'number'],
      ['updated_at', 'number'],
      ['last_battle_time', 'number'],
    ],
  },
  'tanks/stats': {
    root: 'tankList',
    critical: [
      ['tank_id', 'number'],
      ['all.battles', 'number'],
      ['all.wins', 'number'],
      ['all.damage_dealt', 'number'],
    ],
    optional: [
      ['mark_of_mastery', 'number'],
      ['all.survived_battles', 'number'],
      ['all.xp', 'number'],
      ['all.shots', 'number'],
      ['all.hits', 'number'],
    ],
  },
  'encyclopedia/vehicles': {
    root: 'vehicleMap',
    critical: [
      ['name', 'string'],
      ['tier', 'number'],
    ],
    optional: [
      ['type', 'string'],
      ['nation', 'string'],
      ['images', 'object'],
      ['armor', 'object'],
      ['gun', 'object'],
    ],
  },
  'encyclopedia/info': {
    root: 'data',
    critical: [],
    optional: [['achievement_sections', 'object']],
  },
};

function getPath(obj, path) {
  // Фаза 19: не-строка пути — undefined, не сырой TypeError.
  if (typeof path !== 'string') return undefined;
  let cur = obj;
  for (const part of path.split('.')) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}
function typeOk(value, type) {
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  // HX09-230: массив — не объект энциклопедии (images/armor/gun).
  if (type === 'object') return !!value && typeof value === 'object' && !Array.isArray(value);
  return typeof value === type;
}
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

module.exports = {
  BAND_FIELDS,
  BAND_MIN_PEERS,
  distributionBands,
  SHELL_NORM_DEG,
  effectiveArmor,
  penChance,
  peekaboo,
  gunVsArmor,
  tankAverage,
  tierAverage,
  WG_FIELD_SCHEMAS,
  getPath,
  typeOk,
  fnv1a,
};
