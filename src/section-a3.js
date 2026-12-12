// Blitz Stats — раздел А3 списка 2.2.8 (пакет П3, п.44/47/48/49/50).
// Чистые функции без Electron и сети (сеть аналитики — инъекция send):
//  п.47 полосы-распределения ТТХ среди танков того же уровня;
//  п.48 DPM/«пикабу» и шанс пробития из ТТХ (честные допущения);
//  п.49 танк против среднего по уровню (период источник не даёт);
//  п.50 сторож полей ответов WG API для диагностики;
//  п.44 анонимная аналитика: opt-in, по умолчанию выкл, без ключа —
//       полное молчание, свой минимальный клиент вместо SDK.
// Источники данных: tank-specs.js (базовые ТТХ из файлов игры) и
// blitzkit-averages.json (эталонные средние, дата внутри файла).
// Нет данных — честный null, цифры не выдумываются.

const { strictNum, strictInt, strictCount, normalizeId, validDateStr } =
  require('./strict-num230.js');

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
  const k = 10 ** (digits || 0);
  return Math.round(v * k) / k;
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
    { key: 'hp', label: 'Прочность', idx: 0, unit: ' HP', better: 'high' },
    { key: 'speed', label: 'Скорость', idx: 1, unit: ' км/ч', better: 'high' },
    { key: 'viewRange', label: 'Обзор', idx: 2, unit: ' м', better: 'high' },
    { key: 'damage', label: 'Разовый урон', idx: 3, unit: '', better: 'high' },
    { key: 'penetration', label: 'Пробитие', idx: 4, unit: ' мм', better: 'high' },
    { key: 'reload', label: 'Перезарядка', idx: 5, unit: ' с', better: 'low' },
    { key: 'dpm', label: 'ДПМ', idx: 6, unit: '', better: 'high' },
  ].map(readonlyViewA3),
);
const BAND_MIN_PEERS = 8; // меньше танков уровня — полоса врёт, не рисуем

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

function specRow(specs, tankId) {
  if (!specs || !specs.tanks) return null;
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
  const peers = Object.values(specs.tanks).filter(
    (r) => Array.isArray(r) && strictInt(r[10]) === tier,
  );
  if (peers.length < BAND_MIN_PEERS) return null;
  const bands = [];
  for (const f of BAND_FIELDS) {
    const value = num(row[f.idx]);
    const vals = peers
      .map((r) => num(r[f.idx]))
      .filter((v) => v != null && v > 0)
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
      p25Pct: span > 0 ? round(clamp(((quantile(vals, 0.25) - min) / span) * 100, 0, 100), 1) : 25,
      p75Pct: span > 0 ? round(clamp(((quantile(vals, 0.75) - min) / span) * 100, 0, 100), 1) : 75,
      // «лучше, чем X%» — с половиной равных, чтобы медиана давала ~50%.
      percentile: round((100 * (betterCount + equalCount / 2)) / vals.length, 0),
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
const SHELL_NORM_DEG = { ap: 5, apcr: 2, heat: 0 };
const RICOCHET_DEG = 70;
const PEN_SPREAD = 0.25;

// Белый список снарядов: '__proto__'/'constructor' — не снаряд (раньше
// SHELL_NORM_DEG['__proto__'] давал Object.prototype и NaN-шанс).
function shellNorm(shell) {
  return Object.hasOwn(SHELL_NORM_DEG, shell) ? SHELL_NORM_DEG[shell] : SHELL_NORM_DEG.ap;
}
function angleOrNull(v) {
  if (v == null) return 0;
  const n = strictNum(v);
  return n != null && n >= 0 && n <= 89 ? n : null;
}
function effectiveArmor(armorMm, angleDeg, shell) {
  const armor = pos(armorMm);
  if (armor == null) return null;
  const angle = angleOrNull(angleDeg);
  if (angle == null) return null;
  const norm = shellNorm(shell);
  const effAngle = Math.max(0, angle - norm);
  return armor / Math.cos((effAngle * Math.PI) / 180);
}

function penChance(opts) {
  const o = opts || {};
  const pen = pos(o.penetration);
  const armor = pos(o.armor);
  if (pen == null || armor == null) return null;
  const angle = angleOrNull(o.angleDeg);
  if (angle == null) return null;
  const shell = Object.hasOwn(SHELL_NORM_DEG, o.shell) ? o.shell : 'ap';
  if (angle >= RICOCHET_DEG && shell !== 'heat') {
    return {
      chancePct: 0,
      effectiveArmor: round(effectiveArmor(armor, angle, shell), 0),
      ricochet: true,
      note: 'Угол от 70° — рикошет (без правила калибра).',
    };
  }
  const eff = effectiveArmor(armor, angle, shell);
  // Ролл пробития равномерный [pen*0.75, pen*1.25]: шанс = доля роллов
  // не ниже эффективной брони.
  const lo = pen * (1 - PEN_SPREAD);
  const hi = pen * (1 + PEN_SPREAD);
  const chance = clamp((hi - eff) / (hi - lo), 0, 1);
  return {
    chancePct: round(chance * 100, 0),
    effectiveArmor: round(eff, 0),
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
  if (damage != null && damage > 30000) return null;
  if (o.windowSec != null && pos(o.windowSec) == null) return null;
  const windowSec = pos(o.windowSec) || 10;
  let shotsInWindow = null;
  let burstInWindow = null;
  if (damage != null && reload != null) {
    shotsInWindow = Math.floor(windowSec / reload) + 1;
    burstInWindow = shotsInWindow * damage;
  }
  let secondsToKill = null;
  const targetHp = pos(o.targetHp);
  if (targetHp != null && damage != null && reload != null) {
    const shots = Math.ceil(targetHp / damage);
    secondsToKill = round((shots - 1) * reload, 1);
  } else if (targetHp != null && dpm != null) {
    secondsToKill = round((targetHp / dpm) * 60, 1);
  }
  return {
    dpm: dpm != null ? round(dpm, 0) : null,
    damage: damage,
    reload: reload,
    windowSec: windowSec,
    shotsInWindow: shotsInWindow,
    burstInWindow: burstInWindow,
    secondsToKill: secondsToKill,
    note:
      reload == null
        ? 'Барабан/дозарядка: ДПМ из ТТХ, клип не выдумываем.'
        : 'Базовые ТТХ без экипажа и оборудования.',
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
  const mu = e && e.mu;
  // mu эталонных средних — взвешенные дробные агрегаты (b=195.32),
  // не счётчики: строгое конечное число >= 0, но не целое.
  const b = mu ? strictNum(mu.b) : null;
  if (b == null || !(b > 0)) return null;
  const per = (v, max) => {
    const n = strictNum(v);
    if (n == null || n < 0) return null;
    const avg = n / b;
    return avg <= max ? avg : null; // AO12: невозможная средняя — null
  };
  const wins = strictNum(mu.w);
  const survived = strictNum(mu.s);
  return {
    battles: b,
    avgDamage: per(mu.d, 30000),
    winrate: wins != null && wins >= 0 && wins <= b ? (100 * wins) / b : null,
    avgFrags: per(mu.f, 7),
    avgXp: per(mu.x, 10000),
    survival: survived != null && survived >= 0 && survived <= b ? (100 * survived) / b : null,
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
  const dateRaw = typeof averages.time === 'string' ? averages.time.slice(0, 10) : null;
  const date = dateRaw && validDateStr(dateRaw) ? dateRaw : null;
  return {
    tier: tier,
    tanks: rows.length,
    tank: {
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
      (date ? ' (данные на ' + date + ')' : '') +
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
  let cur = obj;
  for (const part of path.split('.')) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}
function typeOk(value, type) {
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'object') return !!value && typeof value === 'object';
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

// payload — распарсенный ответ WG ({status, data}); accountId нужен для
// account/info и tanks/stats (data[accountId]). Ответ-ошибка WG
// (status !== 'ok') сторож не судит: это не пропажа полей.
function checkWgPayload(endpoint, payload, accountId) {
  const schema = Object.hasOwn(WG_FIELD_SCHEMAS, endpoint) ? WG_FIELD_SCHEMAS[endpoint] : null;
  if (!schema) return null;
  if (!payload || payload.status !== 'ok' || !payload.data) {
    return { endpoint: endpoint, status: 'skip', issues: [], signature: null };
  }
  let samples = [];
  if (schema.root === 'account') {
    const acc = payload.data[String(accountId)] || payload.data[Number(accountId)];
    if (acc) samples = [acc];
  } else if (schema.root === 'tankList') {
    const list = payload.data[String(accountId)] || payload.data[Number(accountId)];
    // Все образцы, не первые 5: битый 6-й танк — тоже слом ответа.
    if (Array.isArray(list)) samples = list.filter((x) => x && typeof x === 'object');
    // Пустой список танков при присутствующем аккаунте — не слом:
    // судить не по чему (skip), в отличие от отсутствующего аккаунта.
    if (Array.isArray(list) && list.length === 0)
      return { endpoint: endpoint, status: 'skip', issues: [], signature: null };
  } else if (schema.root === 'vehicleMap') {
    samples = Object.values(payload.data).filter((x) => x && typeof x === 'object');
  } else {
    samples = [payload.data];
  }
  if (!samples.length) {
    // Запрошенный аккаунт отсутствует в ok-ответе — это fail, а не skip:
    // summary skip фильтрует, и partial исчезал из диагностики.
    if ((schema.root === 'account' || schema.root === 'tankList') && accountId != null) {
      const issues = [{ path: 'data.<account>', kind: 'missing', severity: 'critical' }];
      return {
        endpoint: endpoint,
        status: 'fail',
        issues: issues,
        signature: 'wg-fields:' + endpoint + ':' + fnv1a(endpoint + '|data.<account>:missing'),
      };
    }
    return { endpoint: endpoint, status: 'skip', issues: [], signature: null };
  }
  const issues = [];
  // ПТЕЛ230: критичное поле обязано быть целым в КАЖДОМ сэмпле, а не
  // «хоть в одном»: 1 целый танк из 2 — это слом ответа, а не warn.
  // Необязательное — как раньше: пропажа во всех сэмплах = warn.
  const check = (fields, severity) => {
    for (const [path, type] of fields) {
      const badCount = samples.filter((s) => !typeOk(getPath(s, path), type)).length;
      const bad = severity === 'critical' ? badCount > 0 : badCount === samples.length;
      if (!bad) continue;
      const present = samples.some((s) => getPath(s, path) !== undefined);
      issues.push({
        path: path,
        kind: present ? 'type' : 'missing',
        severity: severity,
      });
    }
  };
  check(schema.critical, 'critical');
  check(schema.optional, 'optional');
  // Семантика счётчиков: целые >= 0, wins<=battles, hits<=shots,
  // survived<=battles. Невозможное в критичных полях = fail.
  const counterPaths = [
    'statistics.all.battles',
    'statistics.all.wins',
    'statistics.all.damage_dealt',
    'all.battles',
    'all.wins',
    'all.damage_dealt',
  ];
  for (const path of counterPaths) {
    if (!schema.critical.some(([p]) => p === path)) continue;
    if (samples.some((sm) => strictCount(getPath(sm, path)) == null)) {
      if (!issues.some((i) => i.path === path))
        issues.push({ path: path, kind: 'semantic', severity: 'critical' });
    }
  }
  // AO08: семантика необязательных полей (hits/survived) — warn, не fail:
  // критичность следует за схемой поля, а не за фактом невозможности.
  const pair = (winsPath, battlesPath, severity) => {
    if (
      samples.some((sm) => {
        const w = strictCount(getPath(sm, winsPath));
        const b = strictCount(getPath(sm, battlesPath));
        return w != null && b != null && w > b;
      }) &&
      !issues.some((i) => i.path === winsPath)
    )
      issues.push({ path: winsPath, kind: 'semantic', severity: severity });
  };
  pair('statistics.all.wins', 'statistics.all.battles', 'critical');
  pair('all.wins', 'all.battles', 'critical');
  pair('statistics.all.hits', 'statistics.all.shots', 'optional');
  pair('all.hits', 'all.shots', 'optional');
  pair('statistics.all.survived_battles', 'statistics.all.battles', 'optional');
  pair('all.survived_battles', 'all.battles', 'optional');
  issues.sort((a, b) => (a.path < b.path ? -1 : 1));
  const status = issues.some((i) => i.severity === 'critical')
    ? 'fail'
    : issues.length
      ? 'warn'
      : 'ok';
  const signature = issues.length
    ? 'wg-fields:' +
      endpoint +
      ':' +
      fnv1a(endpoint + '|' + issues.map((i) => i.path + ':' + i.kind).join(','))
    : null;
  return { endpoint: endpoint, status: status, issues: issues, signature: signature };
}

// Сводка для диагностики по последним проверкам каждого endpoint.
function wgFieldCheckSummary(results) {
  const list = (Array.isArray(results) ? results : []).filter((r) => r && r.status !== 'skip');
  if (!list.length) return null;
  const bad = list.filter((r) => r.status !== 'ok');
  if (!bad.length) {
    return {
      status: 'ok',
      detail: 'Поля ответов игрового API на месте (' + list.length + ' проверок).',
      signature: null,
    };
  }
  const parts = bad.map(
    (r) =>
      r.endpoint +
      ': ' +
      (Array.isArray(r.issues) ? r.issues : [])
        .map(
          (i) =>
            i.path +
            (i.kind === 'missing'
              ? ' пропало'
              : i.kind === 'semantic'
                ? ' невозможное значение'
                : ' сменило тип'),
        )
        .join(', '),
  );
  return {
    status: bad.some((r) => r.status === 'fail') ? 'fail' : 'warn',
    detail: 'Игровой API изменил ответ — ' + parts.join('; ') + '.',
    signature: bad
      .map((r) => r.signature)
      .filter(Boolean)
      .join(' '),
  };
}

// ---------- п.44: анонимная аналитика (opt-in, свой клиент) ----------
// SDK не тянем: официальный Electron SDK — бета, размер и риск цепочки
// поставок ради 10 событий не оправданы; шлём тот же batch-формат
// напрямую. Правила: выключено по умолчанию; без ключа проекта —
// полное молчание (события даже не копятся); без identify, только
// анонимный локальный UUID; без session replay; свойства чистятся от
// ников/ключей/почты; офлайн-очередь с потолком, сброс пачками.
const ANALYTICS_EVENTS = [
  'app_opened',
  'tab_viewed',
  'stats_refreshed',
  'tank_opened',
  'ai_requested',
  'ai_error',
  'widget_toggled',
  'update_installed',
  'page_viewed',
  'download_clicked',
];
const ANALYTICS_QUEUE_MAX = 200;
const ANALYTICS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // Y04: очередь аналитики живёт 30 дней, как outbox отчётов
const ANALYTICS_BATCH_MAX = 50;
const ANALYTICS_DEFAULT_HOST = 'https://eu.i.posthog.com';
// ПТЕЛ230: белый список свойств и форматов. Свободный текст (label,
// ник, почта, playerId) в аналитику не уходит по построению — раньше
// deny был только по имени ключа, а значение никто не проверял.
const ANALYTICS_PROP_RULES = {
  tab: (v) => (['main', 'vehicles', 'session', 'progress'].includes(v) ? v : undefined),
  widget: (v) => (typeof v === 'boolean' ? v : undefined),
  on: (v) => (typeof v === 'boolean' ? v : undefined),
  tier: (v) => {
    const n = strictInt(v);
    return n != null && n >= 1 && n <= 11 ? n : undefined;
  },
  from: (v) =>
    typeof v === 'string' && /^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z]+)?$/.test(v) ? v : undefined,
};
function sanitizeAnalyticsProps(props) {
  const out = {};
  if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
  for (const [k, v] of Object.entries(props)) {
    if (!Object.hasOwn(ANALYTICS_PROP_RULES, k)) continue;
    const clean = ANALYTICS_PROP_RULES[k](v);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// AO45: версия целиком по формату, суффикс-injection не проходит.
function cleanAppVersion(v) {
  return typeof v === 'string' && /^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z]+)?$/.test(v) ? v : '';
}
// AO48: битый/бросающий now() не роняет track.
function safeNowMs(nowFn) {
  try {
    const v = nowFn ? nowFn() : Date.now();
    return typeof v === 'number' && Number.isFinite(v) ? v : Date.now();
  } catch (_e) {
    return Date.now();
  }
}
function anonymousId(v) {
  return typeof v === 'string' && UUID_RE.test(v) ? v : 'anonymous';
}
// Очередь из storage пересобирается той же валидацией, что track:
// отравленная запись (чужое событие/ник в distinct_id/properties)
// не уходит наружу.
function sanitizeQueuedEvent(raw, appVersion, nowMs) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!ANALYTICS_EVENTS.includes(raw.event)) return null;
  const ts = typeof raw.timestamp === 'string' ? Date.parse(raw.timestamp) : NaN;
  if (!Number.isFinite(ts)) return null;
  // Y04: протухшее событие из очереди не отправляется после повторного
  // включения согласия спустя месяцы.
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  if (ts < now - ANALYTICS_TTL_MS) return null;
  if (ts > now + 5 * 60 * 1000) return null; // AO46: событие из будущего
  return {
    event: raw.event,
    distinct_id: anonymousId(raw.distinct_id),
    timestamp: new Date(ts).toISOString(),
    properties: Object.assign(sanitizeAnalyticsProps(raw.properties), {
      $lib: 'blitz-stats',
      app_version: cleanAppVersion(appVersion),
    }),
  };
}

// opts: {enabled, projectKey, host, distinctId, appVersion, send,
//        storage:{load,save}, now} — send(url, bodyObj) -> Promise<bool>.
// storage хранит очередь офлайн (main пишет в userData); без storage —
// очередь только в памяти.
// Y03: поколение согласия общее для всех клиентов процесса. main создаёт
// новый клиент на каждое событие, поэтому clear() одного экземпляра обязан
// останавливать in-flight flush другого — иначе отзыв согласия не работает.
let analyticsConsentGen = 0;
// AO47: flush сериализуется на весь процесс (main создаёт новый клиент
// и новый storage-объект на каждое событие, файл очереди один) и очередь
// перечитывается: одна офлайн-пачка не уходит дважды из двух экземпляров.
let analyticsFlushChain = Promise.resolve();
function createAnalyticsClient(opts) {
  const o = opts || {};
  const consentGen = analyticsConsentGen;
  let revoked = false;
  const host = String(o.host || ANALYTICS_DEFAULT_HOST).replace(/\/+$/, '');
  let queue = [];
  try {
    const saved = o.storage && o.storage.load ? o.storage.load() : null;
    if (Array.isArray(saved))
      queue = saved
        .map((raw) => sanitizeQueuedEvent(raw, o.appVersion, safeNowMs(o.now)))
        .filter(Boolean)
        .slice(-ANALYTICS_QUEUE_MAX);
  } catch (_e) {
    queue = [];
  }
  const persist = () => {
    try {
      if (o.storage && o.storage.save) o.storage.save(queue);
    } catch (_e) {
      /* очередь в памяти важнее падения */
    }
  };
  const active = () =>
    !revoked &&
    consentGen === analyticsConsentGen &&
    o.enabled === true &&
    !!String(o.projectKey || '').trim();
  function track(event, props) {
    if (!active()) return false;
    if (!ANALYTICS_EVENTS.includes(event)) return false;
    queue.push({
      event: event,
      distinct_id: anonymousId(o.distinctId),
      timestamp: new Date(safeNowMs(o.now)).toISOString(),
      properties: Object.assign(sanitizeAnalyticsProps(props), {
        $lib: 'blitz-stats',
        app_version: cleanAppVersion(o.appVersion),
      }),
    });
    if (queue.length > ANALYTICS_QUEUE_MAX) queue = queue.slice(-ANALYTICS_QUEUE_MAX);
    persist();
    return true;
  }
  let flushInFlight = null;
  async function doFlush() {
    // Y03: согласие перепроверяется непосредственно перед отправкой,
    // а не только в момент вызова flush(): отзыв в том же тике
    // останавливает пакет до сетевого вызова.
    await Promise.resolve();
    if (!active()) {
      queue = [];
      persist();
      return { sent: 0, queued: 0 };
    }
    // AO47: очередь могла уже отправить другой клиент с тем же storage.
    if (o.storage?.load) {
      try {
        const saved = o.storage.load();
        if (Array.isArray(saved))
          queue = saved
            .map((raw) => sanitizeQueuedEvent(raw, o.appVersion, safeNowMs(o.now)))
            .filter(Boolean)
            .slice(-ANALYTICS_QUEUE_MAX);
      } catch (_e) {
        /* память важнее */
      }
    }
    if (!queue.length || typeof o.send !== 'function') {
      return { sent: 0, queued: queue.length };
    }
    let sent = 0;
    while (queue.length) {
      if (!active()) {
        queue = [];
        persist();
        break;
      }
      const batch = queue.slice(0, ANALYTICS_BATCH_MAX);
      let ok = false;
      try {
        ok = await o.send(host + '/batch/', {
          api_key: String(o.projectKey).trim(),
          batch: batch,
        });
      } catch (_e) {
        ok = false;
      }
      if (!ok) break; // офлайн: очередь ждёт следующего сброса
      queue = queue.slice(batch.length);
      sent += batch.length;
      persist();
    }
    return { sent: sent, queued: queue.length };
  }
  function flush() {
    // Мьютекс: параллельный flush ждёт тот же прогон, одна пачка не
    // уходит дважды.
    if (flushInFlight) return flushInFlight;
    const run = analyticsFlushChain.then(doFlush, doFlush);
    analyticsFlushChain = run.catch(() => {});
    flushInFlight = run;
    const clearFlight = () => {
      if (flushInFlight === run) flushInFlight = null;
    };
    run.then(clearFlight, clearFlight);
    return run;
  }
  return {
    track: track,
    flush: flush,
    active: active,
    queued: () => queue.length,
    clear: () => {
      revoked = true;
      analyticsConsentGen += 1; // останавливает flush всех прежних клиентов
      queue = [];
      persist();
    },
  };
}

// AO11: BAND_FIELDS нельзя переписать снаружи (proxy-ignore, не freeze:
// freeze бросал бы в strict-mode у вызывающего).
Object.freeze(SHELL_NORM_DEG);
Object.freeze(ANALYTICS_EVENTS);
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
  checkWgPayload,
  wgFieldCheckSummary,
  ANALYTICS_EVENTS,
  ANALYTICS_QUEUE_MAX,
  ANALYTICS_TTL_MS,
  ANALYTICS_DEFAULT_HOST,
  sanitizeAnalyticsProps,
  createAnalyticsClient,
};
