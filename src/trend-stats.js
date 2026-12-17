// trend-stats.js — 2.3.0: чистая статистика тренда формы (счётчик/
// даты игрового дня, агрегат половины, Уилсон/Ньюкомб, классификация
// дельты, insufficient-результат), вынесено из trend.js ради ratchet
// ≤600 строк (вторая порция распила grandfathered-модулей). Без
// состояния и зависимостей; trend.js реэкспортирует
// newcombeWilsonPp/classifyDelta, публичный API trend не изменился.
// safeGet переехал сюда, т.к. нужен classifyDelta; trend.js
// импортирует его обратно.

const Z_95 = 1.959963984540054;
function pluralRuTS(n, one, few, many) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return many;
  if (!Number.isInteger(n)) return few;
  const a = Math.abs(n) % 100,
    b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
} /* ПDH0544D16-VY01 склонение в insufficient-сообщении */
// «Форма стабильна» заявляем, только когда весь 95% интервал разницы
// внутри ±5 п.п.; интервал шире и накрывает 0 — «мало данных для вывода».
const STABLE_MARGIN_PP = 5;

function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined; // FC05: бросающий getter — битое поле, не throw
  }
}

function aggregate(days) {
  // IZ12-IZ16-230: строка с невозможными/типовыми мусорными
  // счётчиками не даёт факта; поля читаются один раз, null-строка
  // и не-массив не бросают, NaN-урон — avgDamage null, не NaN.
  const list = Array.isArray(days) ? days : [];
  let b = 0;
  let w = 0;
  let dmg = 0;
  let dmgComplete = list.length > 0;
  // KB01-230: отсутствующие победы при боях > 0 — неизвестно, не 0%:
  // winrate/wins честно null, бои и средний урон при этом известны.
  let winsComplete = true;
  // KT10-230: невалидная строка дня — агрегат неполон целиком:
  // винрейт подмножества не публикуется как полный факт.
  let rowsComplete = true;
  let counted = 0;
  // П28KO28-KT06: точный дубль даты идемпотентен (повторный импорт дня
  // не двоит бои), конфликтная копия той же даты — агрегат неполон
  // целиком, винрейт подмножества не публикуется. Строки без валидной
  // даты (дельты сессии) не дедуплицируются.
  const byDate = new Map();
  const conflictDates = new Set();
  // П28NP28-NP08: присутствующая невозможная дата — невалидная строка,
  // не бездатная дельта сессии: агрегат неполон, строка не считается.
  const invalidDateRow = (d) => {
    const raw = safeGet(d, 'date');
    return raw != null && !(typeof raw === 'string' && raw.trim() === '') && !dayKey(raw);
  };
  if (list.some((d) => d && typeof d === 'object' && invalidDateRow(d))) {
    rowsComplete = false;
    dmgComplete = false;
  }
  for (const d of list) {
    if (!d || typeof d !== 'object') continue;
    const date = dayKey(safeGet(d, 'date'));
    if (!date) continue;
    // П28OA28-OA09 подпись дубля канонизирует числовые строки счётчиков:
    // damage '10000' и 10000 — тот же день, настоящий конфликт цифр — null.
    // П28OA28DH OA06: комплементарный дубль даты сливается по известным
    // полям (null дозаполняется), конфликт известных — агрегат неполон.
    const canonV = (v) =>
      typeof v === 'string' &&
      /^[+-]?\d+(?:[.,]0+)?$/.test(v.trim()) /* DH0206D17-ZLZ02 счётчик 10,0 — тот же факт */
        ? 'n:' + BigInt(v.trim().replace(/[.,]0+$/, '')).toString()
        : Number.isSafeInteger(v)
          ? 'n:' + v
          : (v ?? null);
    const cur = {
      battles: safeGet(d, 'battles') ?? null,
      wins: safeGet(d, 'wins') ?? null,
      damage: safeGet(d, 'damage') ?? null,
    };
    const prev = byDate.get(date);
    if (!prev) byDate.set(date, { ...cur, count: 1 });
    else {
      prev.count++;
      for (const k of ['battles', 'wins', 'damage']) {
        if (prev[k] == null) prev[k] = cur[k];
        else if (cur[k] != null && canonV(cur[k]) !== canonV(prev[k])) conflictDates.add(date);
        else if (typeof prev[k] === 'string' && typeof cur[k] === 'number') prev[k] = cur[k];
      }
    }
  }
  if (conflictDates.size) {
    rowsComplete = false;
    dmgComplete = false;
  }
  const seenDates = new Set();
  const rows = [];
  for (const d of list) {
    if (!d || typeof d !== 'object') {
      rows.push(d);
      continue;
    }
    if (invalidDateRow(d)) continue; // П28NP28-NP08
    const date = dayKey(safeGet(d, 'date'));
    if (!date) {
      rows.push(d);
      continue;
    }
    if (conflictDates.has(date) || seenDates.has(date)) continue;
    seenDates.add(date);
    const m = byDate.get(date);
    if (m.count === 1) {
      rows.push(d);
      continue;
    }
    // Слитая строка дублей: числовые строки счётчиков — числа (OA09).
    const num = (v) =>
      typeof v === 'string' &&
      /^[+-]?\d+(?:[.,]0+)?$/.test(v.trim()) &&
      Number.isSafeInteger(Number(v.trim().replace(',', '.'))) /* DH0206D17-ZLZ02 */
        ? Number(v.trim().replace(',', '.'))
        : v;
    rows.push({ date, battles: num(m.battles), wins: num(m.wins), damage: num(m.damage) });
  }
  for (const d of rows) {
    if (!d || typeof d !== 'object') {
      dmgComplete = false;
      rowsComplete = false;
      continue;
    }
    // DH0206D17-ZLZ02: строковые счётчики одиночной строки — тот же
    // факт, что у её дубля после слияния; идемпотентность не меняет факт.
    const cntZLZ = (v) =>
      typeof v === 'string' &&
      /^[+-]?\d+(?:[.,]0+)?$/.test(v.trim()) &&
      Number.isSafeInteger(Number(v.trim().replace(',', '.')))
        ? Number(v.trim().replace(',', '.'))
        : v;
    const battles = cntZLZ(safeGet(d, 'battles'));
    const winsRaw = cntZLZ(safeGet(d, 'wins'));
    const damage = cntZLZ(safeGet(d, 'damage'));
    const wins = winsRaw == null ? 0 : winsRaw;
    const okCount = (v) =>
      typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1000000000;
    if (!okCount(battles) || !okCount(wins) || wins > battles) {
      dmgComplete = false;
      rowsComplete = false;
      continue;
    }
    counted++;
    b += battles;
    // KB03b-230: сумма боёв выше капа строки — невозможный агрегат
    // целиком (как overflow в aggregateExpected), не насыщение.
    if (b > 1000000000) {
      return { battles: null, wins: null, damage: null, winrate: null, avgDamage: null };
    }
    if (winsRaw == null && battles > 0) winsComplete = false;
    else w += wins;
    // KB02-230: урон строки без боёв в среднее не входит и не
    // отравляет его; отсутствующий урон при 0 боёв — тоже не пробел.
    if (battles === 0) continue;
    if (damage == null) dmgComplete = false;
    else if (
      // KB03-230: суммарный урон — целый счётчик; KB02b-230: выше
      // 20000/бой — невозможное, среднее неизвестно, не миллиард.
      typeof damage === 'number' &&
      Number.isSafeInteger(damage) &&
      damage >= 0 &&
      damage <= Math.max(battles * MAX_AVG_DAMAGE, battles > 0 ? 50000 : 0) && // П29TQ29-TQ02
      Number.isSafeInteger(dmg + damage)
    )
      dmg += damage;
    else dmgComplete = false;
  }
  if (!counted) dmgComplete = false;
  return {
    battles: rowsComplete ? b : null,
    wins: rowsComplete && winsComplete ? w : null,
    damage: dmgComplete ? dmg : null,
    winrate: b && rowsComplete && winsComplete ? (100 * w) / b : null,
    // Средний урон — только когда урон известен за все бои половины:
    // неизвестный урон не ноль и не тянет среднее к нулю.
    avgDamage:
      b && dmgComplete && dmg <= Math.max(b * MAX_AVG_DAMAGE, 50000)
        ? Math.round(dmg / b)
        : null /* DH0006D17-ZKT07 */,
  };
}

// Интервал Уилсона для одной доли.
function wilsonInterval(wins, battles) {
  // IZ17-230: невозможный вход — null, а не p=1.5/NaN-интервал.
  const ok =
    typeof wins === 'number' &&
    typeof battles === 'number' &&
    Number.isSafeInteger(wins) &&
    Number.isSafeInteger(battles) &&
    battles > 0 &&
    battles <= 1000000000 &&
    wins >= 0 &&
    wins <= battles;
  if (!ok) return null;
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
  // ПФАЗ230: строгие счётчики; победы вне [0, бои] — невозможное
  // (null), а не clamp до правдоподобного; мусор типов — null, не NaN.
  const okCount = (w, b) =>
    typeof w === 'number' &&
    typeof b === 'number' &&
    Number.isSafeInteger(w) &&
    Number.isSafeInteger(b) &&
    b > 0 &&
    b <= 1e9 &&
    w >= 0 &&
    w <= b;
  if (!okCount(firstWins, firstBattles) || !okCount(secondWins, secondBattles)) return null;
  const a = wilsonInterval(firstWins, firstBattles);
  const b = wilsonInterval(secondWins, secondBattles);
  const diff = b.p - a.p;
  const low = diff - Math.sqrt((b.p - b.low) ** 2 + (a.high - a.p) ** 2);
  const high = diff + Math.sqrt((b.high - b.p) ** 2 + (a.p - a.low) ** 2);
  // Классификация — по неокруглённым границам: округление до 0,1
  // съедало значимый интервал с low=+0,04 в «не значимо» (2.2.9).
  // П27HI-ZB10: округление до 4 знаков тоже съедало значимый
  // low=+0,00002 в ровно 0 — границы возвращаются как есть
  // (показ округляет потребитель), -0 нормализуется в 0.
  const rawPp = (x) => (x === 0 ? 0 : x);
  return { lowPp: rawPp(100 * low), highPp: rawPp(100 * high) };
}

// Единая классификация для trend и санитизации self-check: стрелка и
// подпись выводятся из интервала, а не из порога ±0,5 п.п.
function classifyDelta(deltaPp, ciRaw) {
  // HY12/13: границы читаются один раз через safeGet — бросающий или
  // мутирующий getter не выдумывает значимость.
  const lowPp = safeGet(ciRaw, 'lowPp');
  const highPp = safeGet(ciRaw, 'highPp');
  let ci =
    typeof lowPp === 'number' &&
    typeof highPp === 'number' &&
    Number.isFinite(lowPp) &&
    Number.isFinite(highPp) &&
    lowPp <= highPp
      ? { lowPp, highPp }
      : null;
  if (typeof deltaPp !== 'number' || !Number.isFinite(deltaPp)) deltaPp = null;
  // CI24: дельта/CI вне +-100 п.п. невозможны.
  if (deltaPp != null && Math.abs(deltaPp) > 100) deltaPp = null;
  if (ci && (ci.lowPp < -100 || ci.highPp > 100)) ci = null;
  if (deltaPp == null || (ci && (deltaPp < ci.lowPp - 1e-9 || deltaPp > ci.highPp + 1e-9))) {
    return { arrow: '►', label: 'мало данных для вывода', significant: false };
  }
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
  // IZ18-230: числа валидируются, reason скрабится и одна строка —
  // NaN/Infinity/секрет/перевод строки в message не попадают.
  const num = (v) =>
    typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1000000000 ? v : 0;
  const b = num(battles);
  const min = num(minBattles);
  const d = num(days);
  // KT11-230: один скраб для reason и source: голый key=, схема
  // Bearer (значение, не само слово) и session/cookie/jwt тоже
  // режутся; source — одна строка, как reason.
  const scrub = (v, cap) =>
    String(v == null ? '' : v)
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
        '$1=[скрыто]',
      ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
      .replace(/\bBearer\s+\S+/gi, 'Bearer [скрыто]')
      .replace(
        // B23-230: JSON/кавычечная форма {"apiKey":"…"} — кавычки
        // вокруг ключа не прячут значение от скраба.
        /(["']?)([A-Za-z][\w-]*(?:token|secret|password|passwd|api[-_]?key|credential|auth|session|cookie|bearer|jwt)[\w-]*|token|secret|password|apiKey|key|auth|session|cookie|bearer|jwt|credential)(["']?)(\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi,
        '$1$2$3$4[скрыто]',
      )
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, cap);
  const cleanReason = scrub(reason, 300);
  const cleanSource = scrub(typeof source === 'string' ? source : '', 64);
  return {
    status: 'insufficient',
    source: cleanSource || 'unknown',
    battles: b,
    minBattles: min,
    windowDays: d,
    message:
      'Недостаточно данных: ' +
      cleanReason +
      ' (нужно минимум ' +
      min +
      ' ' +
      pluralRuTS(min, 'бой', 'боя', 'боёв') +
      ' за ' +
      d +
      ' ' +
      pluralRuTS(d, 'день', 'дня', 'дней') +
      ' с ежедневными снимками)' /* ПDH0544D16-VY01 */,
  };
}

const GAME_DAY_HOUR = 5; // как gameDayStr() в main.js

// Средний урон выше этого — битый счётчик: урон «неизвестен», не +2,2 млн.
const MAX_AVG_DAMAGE = 20000;

function counter(v) {
  // Накопительный счётчик: целое >= 0 или null («неизвестно»).
  // Отсутствующее/битое поле — НЕ ноль: ноль побед в свежих снимках
  // рисовал ложный «спад формы -45%» (2.2.9 ПТРЕНД).
  // ПФАЗ230: только настоящее число (строка/массив/bool — не данные)
  // и в разумном пределе: 1e308 боёв — невозможное, null, а не
  // переполнение сумм агрегатов в Infinity/NaN дальше по цепочке.
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1e12 ? v : null;
}

// Календарная дата 'YYYY-MM-DD' или ''. Снимки датируются игровым днём
// в main.js, здесь строка только проверяется, не пересчитывается по UTC.
function dayKey(d) {
  if (typeof d !== 'string') return '';
  // CI23: мусорный суффикс после даты — не дата.
  if (d.length !== 10) return '';
  const s = d;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  const y = +m[1];
  const mo = +m[2];
  const da = +m[3];
  // Арифметика календарных дат (не отсечка по времени): несуществующая
  // дата вида 2026-02-31 отклоняется, а не превращается в март.
  const x = new Date(Date.UTC(2000, mo - 1, da));
  x.setUTCFullYear(y);
  return x.getUTCFullYear() === y && x.getUTCMonth() === mo - 1 && x.getUTCDate() === da ? s : '';
}

function shiftDayKey(dateStr, days) {
  // KB11-230: не-дата/дробный сдвиг — null, не мусорная строка и не
  // throw; за краем представимого YYYY-MM-DD насыщаемся на границе,
  // как shiftDate в wg-accuracy-extra ('10000-01-01'/'00-1-12-31'
  // не проходили собственный dayKey).
  if (!dayKey(dateStr) || !Number.isSafeInteger(days) || Math.abs(days) > 3652500) return null;
  const p = dateStr.split('-');
  // GJ01: год 0099 не превращается в 1999 (Date.UTC 0-99).
  const x = new Date(Date.UTC(2000, +p[1] - 1, +p[2]));
  x.setUTCFullYear(+p[0]);
  x.setUTCDate(x.getUTCDate() + days);
  const y = x.getUTCFullYear();
  if (Number.isNaN(y)) return null;
  if (y < 0) return '0000-01-01';
  if (y > 9999) return '9999-12-31';
  const pad = (v, n) => String(v).padStart(n, '0');
  return pad(y, 4) + '-' + pad(x.getUTCMonth() + 1, 2) + '-' + pad(x.getUTCDate(), 2);
}

function dayDiff(fromStr, toStr) {
  // KT12-230: не-дата/rollover (2026-02-31) — null, не NaN/-1.
  if (!dayKey(fromStr) || !dayKey(toStr)) return null;
  const toMs = (s) => {
    const p = s.split('-');
    const x = new Date(Date.UTC(2000, +p[1] - 1, +p[2]));
    x.setUTCFullYear(+p[0]);
    return x.getTime();
  };
  return Math.round((toMs(toStr) - toMs(fromStr)) / 86400000);
}

// Игровой день по умолчанию (если main не передал todayStr): тот же
// сдвиг на 05:00 местного, что gameDayStr() в main.js, без UTC-даты.
function gameDayKey(nowMs) {
  // GJ02: nowMs вне диапазона Date (1e21) — fallback на сейчас.
  const valid =
    Number.isFinite(nowMs) &&
    Math.abs(nowMs) <= 8640000000000000 &&
    !Number.isNaN(new Date(nowMs).getTime());
  const d = new Date(valid ? nowMs : Date.now());
  d.setHours(d.getHours() - GAME_DAY_HOUR);
  // KT13-230: результат обязан проходить собственный dayKey:
  // отрицательный/пятизначный год насыщается на границе, как
  // shiftDayKey, а не печатается '00-1-12-31'.
  const y = d.getFullYear();
  if (Number.isNaN(y) || y < 0) return '0000-01-01';
  if (y > 9999) return '9999-12-31';
  return (
    String(y).padStart(4, '0') +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

module.exports = {
  safeGet: safeGet,
  aggregate: aggregate,
  wilsonInterval: wilsonInterval,
  newcombeWilsonPp: newcombeWilsonPp,
  classifyDelta: classifyDelta,
  insufficient: insufficient,
  MAX_AVG_DAMAGE: MAX_AVG_DAMAGE,
  counter: counter,
  dayKey: dayKey,
  shiftDayKey: shiftDayKey,
  dayDiff: dayDiff,
  gameDayKey: gameDayKey,
};
