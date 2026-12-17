// self-check-core3.js — аномалии в цифрах самопроверки (распил
// порция 2 self-check.js 2086 строк ради ratchet ≤600, 13 Dec
// 2026): roundTo/median/mad и snapshotDayMs/detectAnomalies
// (медиана/MAD) вынесены дословно из self-check.js, без изменения
// поведения; self-check.js реэкспортирует detectAnomalies прежним
// API (===), roundTo/snapshotDayMs — внутренние для пары модулей
// и санитизации в self-check-core4.js.
const { isNum, isPlainObj, safeGetSC } = require('./self-check-core2.js');
function roundTo(v, decimals) {
  // KE05-230: decimals=1e308 давал p=Infinity и NaN из конечного v.
  // Разумный диапазон точности — кламп, не NaN; переполнение v*p —
  // исходное конечное v, а не Infinity/NaN.
  if (!isNum(v)) return null; // Фаза 19: строка/Symbol — не число, не коэрция.
  const d = isNum(decimals) ? Math.max(-15, Math.min(15, Math.trunc(decimals))) : 0;
  const p = 10 ** d;
  const r = (Math.sign(v) * Math.round(Number(Math.abs(v).toFixed(10)) * p)) / p; // П29SS29-SS03 половина от нуля
  return Number.isFinite(r) ? r : v;
}
function median(values) {
  const a = values
    .filter(isNum)
    .slice()
    .sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}
function mad(values, med) {
  if (!values.length || med == null) return null;
  return median(values.map((v) => Math.abs(v - med)));
}
// ---------- 3. Аномалии в цифрах (медиана/MAD) ----------
function snapshotDayMs(date) {
  // Строгий YYYY-MM-DD с roundtrip: 2026-02-31 — не 2026-03-03 (AT24/AT27).
  // KE06/KE08-230: ручной разбор вместо regex+Date на каждый снимок
  // (50k дублей/200k дней уходили за 500 мс); семантика та же, годы
  // <100 по-прежнему null (Date.UTC мапил их в 19xx и roundtrip падал).
  if (typeof date !== 'string' || date.length !== 10) return null;
  if (date[4] !== '-' || date[7] !== '-') return null;
  let y = 0;
  let mo = 0;
  let da = 0;
  for (let i = 0; i < 10; i += 1) {
    if (i === 4 || i === 7) continue;
    const c = date.charCodeAt(i) - 48;
    if (c < 0 || c > 9) return null;
    if (i < 4) y = y * 10 + c;
    else if (i < 7) mo = mo * 10 + c;
    else da = da * 10 + c;
  }
  if (y < 100 || mo < 1 || mo > 12 || da < 1) return null;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (da > dim) return null;
  // days_from_civil (Hinnant): дни от 1970-01-01 без объекта Date.
  const yy = mo <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (mo + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + da - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return (era * 146097 + doe - 719468) * 86400000;
}
function detectAnomalies(snapshots, options) {
  const optsRaw = isPlainObj(options) ? options : {};
  // JO25-230: бросающий getter опций — отсутствующая опция, не throw.
  const opts = {
    windowDays: safeGetSC(optsRaw, 'windowDays'),
    threshold: safeGetSC(optsRaw, 'threshold'),
    minPoints: safeGetSC(optsRaw, 'minPoints'),
  };
  // 2.2.9 (ПСЕЛФ): битые опции не должны рождать аномалии из нормы:
  // threshold=0/minPoints=0/windowDays<0 раньше давали медиану пустого
  // окна и z в десятки на ровной серии. Вне разумного — дефолты.
  const windowDays =
    isNum(opts.windowDays) && opts.windowDays >= 1 && opts.windowDays <= 365 ? opts.windowDays : 28;
  // JO25-230: threshold=1e308 — не «никогда не аномалия», а битая
  // опция: вне разумного диапазона берётся дефолт, как у windowDays.
  const threshold =
    isNum(opts.threshold) && opts.threshold >= 1 && opts.threshold <= 10 ? opts.threshold : 3.5;
  const minPoints =
    isNum(opts.minPoints) &&
    Number.isInteger(opts.minPoints) &&
    opts.minPoints >= 3 &&
    opts.minPoints <= 1000
      ? opts.minPoints
      : 10;
  // KE04/KE06-230: поля снимка читаются ОДИН раз в плоскую запись
  // (бросающий getter wins не роняет проверку, flip-getter не меняет
  // дату после валидации), ms считается один раз —
  // раньше snapshotDayMs вызывался в компараторе сортировки и в
  // каждом цикле: 50k дублей одной даты стоили ~1 с.
  const maxDayMs = Date.now() + 86400000;
  const anomalies = [];
  // KV04-230: список аномалий капится (20k битых снимков давали
  // 40k записей в отчёт/память); скан продолжается, truncated честен.
  let anomaliesTruncated = false;
  const pushAnomaly = (a) => {
    if (anomalies.length >= 1000) {
      anomaliesTruncated = true;
      return;
    }
    anomalies.push(a);
  };
  const finish = (points) => {
    const out = { ok: anomalies.length === 0 && !anomaliesTruncated, anomalies, points };
    if (anomaliesTruncated) out.truncated = true;
    return out;
  };
  const canonBattles = (e) => (e.regularBattles != null ? e.regularBattles : e.battles);
  const canonDamage = (e) => (e.damageDealt != null ? e.damageDealt : e.damage);
  // Дубли одной даты схлопываются при скане (Map по ms): помечаем и
  // оставляем самый полный снимок дня, иначе прирост между дублями
  // выглядит как день игры; сортировка — только уникальных дней.
  const byMs = new Map();
  const dupDates = new Set();
  let lastDate = null;
  let lastMs = null;
  let lastKept = null;
  let lastDupFlagged = false;
  // KE06-230: индексный скан, прямой доступ к полям, серия дублей
  // одной даты — без парсинга даты, Map и Set на каждый снимок.
  // Бросающий getter: catch возобновляет скан со следующего снимка,
  // поля читаются в локальные до мутации сохранённой записи.
  const rawSnaps = Array.isArray(snapshots) ? snapshots : [];
  let idx = 0;
  while (idx < rawSnaps.length) {
    try {
      for (; idx < rawSnaps.length; idx += 1) {
        const snap = rawSnaps[idx];
        if (!snap || typeof snap !== 'object' || Array.isArray(snap)) continue;
        const date = snap.date;
        const sameDate = date === lastDate;
        const ms = sameDate ? lastMs : snapshotDayMs(date);
        if (!sameDate) {
          lastDate = date;
          lastMs = ms;
          lastKept = ms == null ? null : byMs.get(ms) || null;
          lastDupFlagged = false;
        }
        if (ms == null) continue;
        const kept = lastKept;
        if (kept) {
          if (!lastDupFlagged && !dupDates.has(date)) {
            dupDates.add(date);
            pushAnomaly({
              code: 'duplicate-date',
              date,
              metric: 'snapshots',
              message: 'Снимок ' + date + ': несколько снимков на одну дату',
            });
          }
          lastDupFlagged = true;
          // Дубль, не вытесняющий сохранённый, остальные поля не читает.
          const regularBattles = snap.regularBattles;
          const battles = snap.battles;
          const snapBattles = regularBattles != null ? regularBattles : battles;
          const keptBattles = canonBattles(kept);
          if (!isNum(snapBattles) || (isNum(keptBattles) && snapBattles <= keptBattles)) {
            continue;
          }
          const wins = snap.wins;
          const damage = snap.damage;
          const damageDealt = snap.damageDealt;
          kept.battles = battles;
          kept.regularBattles = regularBattles;
          kept.wins = wins;
          kept.damage = damage;
          kept.damageDealt = damageDealt;
          continue;
        }
        // Новая дата: поля через safeGetSC — бросающий wins не теряет
        // весь снимок, поле честно отсутствует.
        const entry = {
          date,
          ms,
          battles: safeGetSC(snap, 'battles'),
          regularBattles: safeGetSC(snap, 'regularBattles'),
          wins: safeGetSC(snap, 'wins'),
          damage: safeGetSC(snap, 'damage'),
          damageDealt: safeGetSC(snap, 'damageDealt'),
        };
        byMs.set(ms, entry);
        lastKept = entry;
      }
    } catch {
      idx += 1; // бросающий getter одного снимка не роняет проверку
    }
  }
  const list = [...byMs.values()].sort((a, b) => a.ms - b.ms);
  // CT39-230: дробные/отрицательные счётчики снимка — аномалия.
  // KE01/KE02/KE03-230: будущий снимок, победы выше боёв, урон выше
  // физического максимума, бои выше капа карьеры и расхождение
  // алиасов battles/regularBattles (damage/damageDealt) — тоже
  // аномалии, а не норма: раньше 2999-01-01 и wins=999 при 10 боях
  // давали ok=true. Невозможный снимок в приросты не идёт.
  const sane = [];
  for (const snap of list) {
    let bad = false;
    for (const f of ['battles', 'regularBattles', 'wins', 'damage', 'damageDealt']) {
      const v = snap[f];
      if (v != null && (!isNum(v) || !Number.isInteger(v) || v < 0)) {
        bad = true;
        pushAnomaly({
          code: 'fractional-counter',
          date: snap.date,
          metric: f,
          message: 'Снимок ' + snap.date + ': счётчик ' + f + ' не целое неотрицательное',
        });
      }
    }
    if (snap.ms > maxDayMs) {
      bad = true;
      pushAnomaly({
        code: 'future-snapshot',
        date: snap.date,
        metric: 'snapshots',
        message: 'Снимок ' + snap.date + ': дата из будущего',
      });
    }
    if (isNum(snap.battles) && isNum(snap.regularBattles) && snap.battles !== snap.regularBattles) {
      bad = true;
      pushAnomaly({
        code: 'alias-mismatch',
        date: snap.date,
        metric: 'battles',
        message: 'Снимок ' + snap.date + ': battles не сходится с regularBattles',
      });
    }
    if (isNum(snap.damage) && isNum(snap.damageDealt) && snap.damage !== snap.damageDealt) {
      bad = true;
      pushAnomaly({
        code: 'alias-mismatch',
        date: snap.date,
        metric: 'damage',
        message: 'Снимок ' + snap.date + ': damage не сходится с damageDealt',
      });
    }
    const b = canonBattles(snap);
    const dmg = canonDamage(snap);
    if (
      (isNum(b) && b > 1000000) ||
      (isNum(snap.wins) && snap.wins > 1000000) ||
      (isNum(b) && isNum(snap.wins) && snap.wins > b) ||
      (isNum(dmg) && isNum(b) && dmg > 15000 * b) ||
      // KV03-230: победы/урон без единого боя — невозможный счётчик,
      // а не ok (pair-check раньше требовал battles и молчал).
      (!isNum(b) && ((isNum(snap.wins) && snap.wins > 0) || (isNum(dmg) && dmg > 0)))
    ) {
      bad = true;
      pushAnomaly({
        code: 'impossible-counter',
        date: snap.date,
        metric: 'snapshots',
        message: 'Снимок ' + snap.date + ': счётчики невозможны (побед/урона больше боёв)',
      });
    }
    if (!bad) sane.push(snap);
  }
  list.length = 0;
  list.push(...sane);
  if (list.length < 2) return finish(0);
  const increments = [];
  for (let i = 1; i < list.length; i += 1) {
    const prev = list[i - 1];
    const cur = list[i];
    const days = Math.max(1, Math.round((cur.ms - prev.ms) / 86400000));
    const prevBattles = canonBattles(prev);
    const curBattles = canonBattles(cur);
    const prevDamage = canonDamage(prev);
    const curDamage = canonDamage(cur);
    // Невозможный ноль накопительного счётчика после положительных
    // значений — пропуск данных, а не «игрок откатился к нулю».
    const impossibleZero =
      (prevBattles > 0 && curBattles === 0) ||
      (prev.wins > 0 && cur.wins === 0) ||
      (prevDamage > 0 && curDamage === 0);
    if (impossibleZero) {
      pushAnomaly({
        code: 'impossible-zero',
        date: cur.date,
        metric: 'snapshots',
        message:
          'Снимок ' + cur.date + ': накопительный счётчик стал нулём — похоже на пропуск данных',
      });
      continue;
    }
    const dBattles = isNum(curBattles) && isNum(prevBattles) ? curBattles - prevBattles : null;
    const dWins = isNum(cur.wins) && isNum(prev.wins) ? cur.wins - prev.wins : null;
    const dDamage = isNum(curDamage) && isNum(prevDamage) ? curDamage - prevDamage : null;
    if (
      (dBattles != null && dBattles < 0) ||
      (dWins != null && dWins < 0) ||
      (dDamage != null && dDamage < 0)
    ) {
      pushAnomaly({
        code: 'counter-reset',
        date: cur.date,
        metric: 'snapshots',
        message: 'Снимок ' + cur.date + ': накопительный счётчик уменьшился',
      });
      continue;
    }
    // 2.2.9 (ПСЕЛФ): побед/урона прибавилось больше, чем боёв (или без
    // боёв вовсе) — невозможный прирост, а не винрейт дня 200%.
    if (
      (dBattles != null && dWins != null && dWins > dBattles) ||
      (dBattles === 0 && dDamage != null && dDamage > 0) ||
      // EQ27: прирост урона выше физического максимума на бой.
      (dBattles != null && dBattles > 0 && dDamage != null && dDamage > 15000 * dBattles)
    ) {
      pushAnomaly({
        code: 'impossible-increment',
        date: cur.date,
        metric: 'snapshots',
        message: 'Снимок ' + cur.date + ': побед/урона прибавилось больше, чем боёв — данные битые',
      });
      continue;
    }
    increments.push({
      date: cur.date,
      at: cur.ms,
      weekday: new Date(cur.ms).getUTCDay(),
      battlesPerDay: dBattles == null ? null : dBattles / days,
      winrate: dBattles > 0 && dWins != null ? (100 * dWins) / dBattles : null,
      avgDamage: dBattles > 0 && dDamage != null ? dDamage / dBattles : null,
      battles: dBattles,
    });
  }
  // Плоская линия: счётчик не двигался минимум 14 дней подряд при
  // регулярных снимках — возможен зависший кэш (но может быть и отпуск,
  // поэтому это предупреждение, а не провал).
  let flatStart = null;
  let flatStartMs = 0;
  let flatCount = 0;
  let flatRegular = true;
  for (let i = 1; i < list.length; i += 1) {
    const prevBattles = canonBattles(list[i - 1]);
    const curBattles = canonBattles(list[i]);
    if (isNum(prevBattles) && prevBattles > 0 && curBattles === prevBattles) {
      if (!flatStart) {
        flatStart = list[i - 1].date;
        flatStartMs = list[i - 1].ms;
        flatCount = 1;
        flatRegular = true;
      }
      flatCount += 1;
      // EQ27: «регулярные снимки» — разрыв больше недели не flatline,
      // а просто отсутствие данных (2 снимка за 19 дней).
      const gapDays = Math.round((list[i].ms - list[i - 1].ms) / 86400000);
      if (gapDays > 7) flatRegular = false;
      const spanDays = Math.round((list[i].ms - flatStartMs) / 86400000);
      if (spanDays >= 14 && flatCount >= 3 && flatRegular && i === list.length - 1) {
        pushAnomaly({
          code: 'flatline',
          date: list[i].date,
          metric: 'battles',
          message:
            'Бои не менялись ' +
            spanDays.toLocaleString('ru-RU') +
            ' дн. — проверьте, не завис ли кэш статистики', // ПDH0144D17-ZLV03
        });
      }
    } else {
      flatStart = null;
      flatCount = 0;
      flatRegular = true;
    }
  }
  if (!increments.length) return finish(0);
  const last = increments[increments.length - 1];
  const metrics = [
    { key: 'battlesPerDay', label: 'боёв в день', minScale: 1, minBattles: 0 },
    { key: 'winrate', label: 'винрейт за день', minScale: 1, minBattles: 10 },
    { key: 'avgDamage', label: 'средний урон за день', minScale: 25, minBattles: 10 },
  ];
  for (const metric of metrics) {
    const value = last[metric.key];
    if (!isNum(value) || (last.battles || 0) < metric.minBattles) continue;
    const baselineAll = increments
      .slice(0, -1)
      .filter(
        (p) =>
          isNum(p[metric.key]) &&
          (p.battles || 0) >= metric.minBattles &&
          last.at - p.at <= windowDays * 86400000,
      );
    if (baselineAll.length < minPoints) continue;
    // День недели: если тех же дней недели хватает, центр берём по ним
    // (выходные у Blitz тяжелее будней), масштаб — по всему окну.
    const sameWeekday = baselineAll.filter((p) => p.weekday === last.weekday);
    const centerPool = sameWeekday.length >= 3 ? sameWeekday : baselineAll;
    const center = median(centerPool.map((p) => p[metric.key]));
    const allMedian = median(baselineAll.map((p) => p[metric.key]));
    let scale = mad(
      baselineAll.map((p) => p[metric.key]),
      allMedian,
    );
    if (!isNum(scale) || scale < metric.minScale) scale = metric.minScale;
    const z = (0.6745 * (value - center)) / scale;
    if (Math.abs(z) >= threshold) {
      pushAnomaly({
        code: 'robust-outlier',
        date: last.date,
        metric: metric.key,
        value: roundTo(value, 2),
        median: roundTo(center, 2),
        z: roundTo(z, 2),
        message:
          'Аномалия: ' +
          metric.label +
          ' = ' +
          roundTo(value, 2) +
          ' при обычной медиане ' +
          roundTo(center, 2) +
          ' (z=' +
          roundTo(z, 2) +
          ')',
      });
    }
  }
  return finish(increments.length);
}

module.exports = {
  roundTo,
  snapshotDayMs,
  detectAnomalies,
};
