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

const Analytics229 = require('./analytics229.js'); // п.66–68

const MIN_BATTLES = 20;
const WINDOW_DAYS = 7;
const GAME_DAY_HOUR = 5; // как gameDayStr() в main.js
const Z_95 = 1.959963984540054;
// «Форма стабильна» заявляем, только когда весь 95% интервал разницы
// внутри ±5 п.п.; интервал шире и накрывает 0 — «мало данных для вывода».
const STABLE_MARGIN_PP = 5;

// Средний урон за бой выше этого — не бой, а битый счётчик (лишний
// ноль в damageDealt): такой урон честно «неизвестен», а не +2,2 млн.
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
    String(d.getFullYear()).padStart(4, '0') +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}

// Один снимок -> нормализованные счётчики или null (нет боёв — нет
// снимка). Победы > боёв и средний урон-выброс — битое поле: оно
// становится «неизвестно» (null), а не клампится в базу, иначе один
// битый снимок отравлял все следующие дельты (2.2.9 ПТРЕНД).
function cleanSnapshot(s, date) {
  const battles = counter(s.regularBattles);
  if (battles == null) return null;
  let wins = counter(s.wins);
  if (wins != null && wins > battles) wins = null;
  let damage = counter(s.damageDealt);
  if (damage != null && (battles === 0 ? damage > 0 : damage / battles > MAX_AVG_DAMAGE)) {
    damage = null;
  }
  return { date: date, battles: battles, wins: wins, damage: damage };
}

// Снэпшоты -> внутренние дельты: {fromDate, date, gapDays, battles,
// wins, damage, rollbackGap}, где wins/damage могут быть null
// («неизвестно»: поле отсутствовало, было битым или счётчик
// сбросился). Сброс/откат одного счётчика не отравляет следующие
// дельты: базой становится текущее значение, неизвестна только
// дельта самого сброса. Одна дата — снимок с максимальными боями
// (устаревший дубль не затирает свежий). Снимок с откатом боёв не
// становится базой, но помечает следующую дельту rollbackGap: бои
// между соседями не теряются из-за дырки в один день.
function snapshotDeltasInternal(snapshots) {
  const byDate = {};
  // ПФАЗ230: не-массив (битый store) — пустой список, не throw.
  (Array.isArray(snapshots) ? snapshots : []).forEach((s) => {
    if (!s || typeof s !== 'object') return;
    const date = dayKey(s.date);
    if (!date) return;
    const cur = cleanSnapshot(s, date);
    if (!cur) return;
    const old = byDate[date];
    if (!old) {
      byDate[date] = cur;
    } else {
      // ПАГ3-230: дубль даты сливает известные поля (максимум
      // счётчиков): снимок с max боёв без wins не касует wins,
      // известные из соседнего снимка той же даты.
      const battles = Math.max(old.battles, cur.battles);
      const winsKnown = [old.wins, cur.wins].filter((v) => v != null && v <= battles);
      const dmgKnown = [old.damage, cur.damage].filter(
        (v) => v != null && (battles === 0 ? v === 0 : v / battles <= MAX_AVG_DAMAGE),
      );
      byDate[date] = {
        date: date,
        battles: battles,
        wins: winsKnown.length ? Math.max.apply(null, winsKnown) : null,
        damage: dmgKnown.length ? Math.max.apply(null, dmgKnown) : null,
      };
    }
  });
  const dates = Object.keys(byDate).sort();
  const out = [];
  let prev = null;
  let pendingRollback = false;
  dates.forEach((date) => {
    const cur = byDate[date];
    if (prev && cur.battles < prev.battles) {
      pendingRollback = true; // откат счётчика — не база
      return;
    }
    if (prev && cur.battles === prev.battles) {
      // День без боёв: дата базы сдвигается (разрыва нет), счётчики —
      // максимум известного (коррекция того же дня не теряется).
      prev = {
        date: date,
        battles: cur.battles,
        wins:
          prev.wins == null
            ? cur.wins
            : cur.wins == null
              ? prev.wins
              : Math.max(prev.wins, cur.wins),
        damage:
          prev.damage == null
            ? cur.damage
            : cur.damage == null
              ? prev.damage
              : Math.max(prev.damage, cur.damage),
      };
      // ПАГ3-230: день равных боёв закрывает откат — исключение
      // rollbackGap не переживает его на несвязанный разрыв.
      pendingRollback = false;
      return;
    }
    if (prev) {
      const b = cur.battles - prev.battles;
      let wins = null;
      if (prev.wins != null && cur.wins != null && cur.wins >= prev.wins) {
        // ПАГ3-230: дельта побед больше дельты боёв — счётчики
        // несогласованы: wins неизвестны, а не clamp до 100%.
        const dw = cur.wins - prev.wins;
        wins = dw <= b ? dw : null;
      }
      let damage = null;
      if (prev.damage != null && cur.damage != null && cur.damage >= prev.damage) {
        const d = cur.damage - prev.damage;
        if (d / b <= MAX_AVG_DAMAGE) damage = d;
      }
      out.push({
        fromDate: prev.date,
        date: date,
        gapDays: dayDiff(prev.date, date),
        battles: b,
        wins: wins,
        damage: damage,
        rollbackGap: pendingRollback,
      });
    }
    pendingRollback = false;
    prev = cur;
  });
  return out;
}

// Публичная форма дельт: wins/damage числами (неизвестное — 0) плюс
// флаги winsKnown/damageKnown, чтобы потребитель не принял
// «неизвестно» за честный ноль. computeTrend ходит во внутреннюю.
function snapshotDeltas(snapshots) {
  return snapshotDeltasInternal(snapshots).map((d) => ({
    fromDate: d.fromDate,
    date: d.date,
    gapDays: d.gapDays,
    battles: d.battles,
    wins: d.wins == null ? 0 : d.wins,
    damage: d.damage == null ? 0 : d.damage,
    winsKnown: d.wins != null,
    damageKnown: d.damage != null,
    rollbackGap: d.rollbackGap,
  }));
}

function aggregate(days) {
  let b = 0;
  let w = 0;
  let dmg = 0;
  let dmgComplete = days.length > 0;
  days.forEach((d) => {
    b += d.battles;
    w += d.wins || 0;
    if (d.damage == null) dmgComplete = false;
    else dmg += d.damage;
  });
  return {
    battles: b,
    wins: w,
    damage: dmgComplete ? dmg : null,
    winrate: b ? (100 * w) / b : null,
    // Средний урон — только когда урон известен за все бои половины:
    // неизвестный урон не ноль и не тянет среднее к нулю.
    avgDamage: b && dmgComplete ? Math.round(dmg / b) : null,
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
  const round4 = (x) => {
    const r = Math.round(x * 10000) / 10000;
    return r === 0 ? 0 : r;
  };
  return { lowPp: round4(100 * low), highPp: round4(100 * high) };
}

// Единая классификация для trend и санитизации self-check: стрелка и
// подпись выводятся из интервала, а не из порога ±0,5 п.п.
function classifyDelta(deltaPp, ci) {
  // ПФАЗ230: битый интервал (NaN/строки/low>high) — нет интервала,
  // а не «стабильно» по случайным сравнениям.
  if (
    !ci ||
    typeof ci.lowPp !== 'number' ||
    typeof ci.highPp !== 'number' ||
    !Number.isFinite(ci.lowPp) ||
    !Number.isFinite(ci.highPp) ||
    ci.lowPp > ci.highPp
  ) {
    ci = null;
  }
  if (typeof deltaPp !== 'number' || !Number.isFinite(deltaPp)) deltaPp = null;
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
  // ПАГ3-230: классификация — по неокруглённой дельте (CI целиком
  // >0 при дельте 0,04 п.п. — значимый рост, а не «мало данных»);
  // округляется только показываемая цифра.
  const wrDeltaRaw = second.winrate - first.winrate;
  let wrDelta = +wrDeltaRaw.toFixed(1);
  if (wrDelta === 0) wrDelta = 0; // не -0
  // Урон неизвестен хоть в одной половине — дельта null, а не
  // разница с нулём; выброс за разумный предел тоже null.
  let dmgDelta =
    first.avgDamage == null || second.avgDamage == null ? null : second.avgDamage - first.avgDamage;
  if (dmgDelta != null && Math.abs(dmgDelta) > 10000) dmgDelta = null;
  const ci = newcombeWilsonPp(first.wins, first.battles, second.wins, second.battles);
  const cls = classifyDelta(wrDeltaRaw, ci);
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
    // Русская десятичная запятая: «+1,2%», не «+1.2%». Дельта,
    // округляющаяся в 0,0, показывается точнее, а не «+0%».
    text:
      cls.arrow +
      ' ' +
      (wrDeltaRaw >= 0 ? '+' : '-') +
      String(
        Math.abs(wrDelta) >= 0.05 || wrDeltaRaw === 0
          ? Math.abs(wrDelta)
          : +Math.abs(wrDeltaRaw).toFixed(2),
      ).replace('.', ',') +
      '% — ' +
      cls.label,
  };
}

// Основной расчёт. Вход: {snapshots, sessionBattles, days=7,
// minBattles=20, todayStr, shiftDay} — todayStr/shiftDay игрового дня
// передаёт main.js (gameDayStr/gameDayShift).
function computeTrend(input) {
  input = input && typeof input === 'object' ? input : {};
  // ПФАЗ230: days/minBattles — только настоящие целые в разумных
  // пределах; Infinity/строка/1e308 — дефолт, а не «нужно минимум
  // Infinity боёв» в сообщении и не вечное insufficient.
  const days =
    Number.isSafeInteger(input.days) && input.days >= 2 && input.days <= 31
      ? input.days
      : WINDOW_DAYS;
  const minBattles =
    Number.isSafeInteger(input.minBattles) && input.minBattles >= 2 && input.minBattles <= 100000
      ? input.minBattles
      : MIN_BATTLES;
  const today = dayKey(input.todayStr) || gameDayKey(input.nowMs);
  const shift = typeof input.shiftDay === 'function' ? input.shiftDay : shiftDayKey;
  const windowStart = shift(today, -(days - 1)); // ровно `days` дат с сегодня
  const baseCutoff = shift(today, -days); // базовый снимок не старше этого дня
  const midDate = shift(windowStart, Math.floor(days / 2)); // середина окна по дате

  const first = [];
  const second = [];
  const used = [];
  let counted = 0;
  let skippedGapBattles = 0;
  let skippedUnknownWins = 0;
  snapshotDeltasInternal(input.snapshots).forEach((d) => {
    if (d.date < windowStart || d.date > today) return; // вне окна, включая 8-ю дату и будущее
    if (d.fromDate < baseCutoff || (d.gapDays > 1 && !(d.rollbackGap && d.gapDays <= 2))) {
      // Разрыв >36 ч (несоседние даты) или база старше окна: когда именно
      // сыграны эти бои, неизвестно — неделе и половине не приписываем.
      // Исключение: дырка в один день из-за отката снимка — бои между
      // соседними честными снимками внутри окна не теряются.
      skippedGapBattles += d.battles;
      return;
    }
    if (d.wins == null) {
      // Победы за эти бои неизвестны (битый/отсутствующий счётчик):
      // в тренд винрейта не входят, а не считаются нулём побед.
      skippedUnknownWins += d.battles;
      return;
    }
    counted += d.battles;
    used.push(d);
    if (d.date < midDate) first.push(d);
    else second.push(d);
  });

  const a1 = aggregate(first);
  const a2 = aggregate(second);
  if (counted >= minBattles && a1.battles > 0 && a2.battles > 0) {
    return finish(a1, a2, 'snapshots', days, minBattles);
  }
  if (counted >= minBattles && used.length >= 2 && used.some((d) => d.rollbackGap)) {
    // Откат снимка сдвинул все восстановленные бои в одну половину
    // окна: сравниваем хронологические половины самих боёв (как
    // сессионный путь), а не теряем их в «недостаточно данных».
    let split = 1;
    let cum = used[0].battles;
    for (let i = 1; i < used.length - 1; i++) {
      if (Math.abs(cum + used[i].battles - counted / 2) < Math.abs(cum - counted / 2)) {
        cum += used[i].battles;
        split = i + 1;
      } else break;
    }
    return finish(
      aggregate(used.slice(0, split)),
      aggregate(used.slice(split)),
      'snapshots',
      days,
      minBattles,
    );
  }

  // Запасной путь: бои сегодняшней сессии пополам. Это не «форма за
  // 7 дней» — source честно говорит 'session', UI подписывает так же.
  // ПАГ3-230: ничья — не поражение и не победа: из винрейта формы
  // исключается; result-форма ('win'/'loss') считается наравне с
  // win:boolean. Хронология — по at/ts, когда метка есть у всех
  // боёв (порядок импорта newest-first вывод не переворачивает);
  // смешанные метки порядок не переставляют.
  const sb = (Array.isArray(input.sessionBattles) ? input.sessionBattles : [])
    .map((b, i) => {
      if (!b || typeof b !== 'object') return null;
      if (b.result === 'draw') return null;
      const win =
        b.result === 'win' || b.result === 'victory'
          ? true
          : b.result === 'loss' || b.result === 'defeat'
            ? false
            : typeof b.win === 'boolean'
              ? b.win
              : null;
      if (win == null) return null;
      const tRaw = b.ts != null ? b.ts : b.at;
      const t =
        typeof tRaw === 'number' && Number.isFinite(tRaw)
          ? tRaw
          : typeof tRaw === 'string'
            ? Date.parse(tRaw)
            : NaN;
      return { win: win, damage: b.damage, t: Number.isFinite(t) ? t : null, i: i };
    })
    .filter(Boolean);
  if (sb.length && sb.every((b) => b.t != null)) sb.sort((a, b) => a.t - b.t || a.i - b.i);
  if (sb.length >= minBattles) {
    const half = Math.floor(sb.length / 2);
    const toDelta = (b) => {
      const dmg = counter(b.damage);
      return {
        battles: 1,
        wins: b.win ? 1 : 0,
        // Неизвестный/выбросный урон боя — null, не ноль.
        damage: dmg != null && dmg <= MAX_AVG_DAMAGE ? dmg : null,
      };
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
    (counted > 0 && (a1.battles === 0 || a2.battles === 0) && counted >= minBattles
      ? 'бои за ' + days + ' дней только в одной половине окна (' + counted + ' боёв)'
      : 'за ' +
        days +
        ' дней учтено ' +
        counted +
        ' боёв' +
        (skippedGapBattles > 0
          ? ', ещё ' + skippedGapBattles + ' боёв через пропуск снимков не приписаны неделе'
          : '') +
        (skippedUnknownWins > 0
          ? ', ещё ' + skippedUnknownWins + ' боёв без данных о победах не учтены'
          : '')) + (sb.length > 0 ? ', в сессии учтено ' + sb.length + ' боёв' : '');
  return insufficient('snapshots', counted, minBattles, days, reason);
}

module.exports = {
  computeTrend: computeTrend,
  snapshotDeltas: snapshotDeltas,
  newcombeWilsonPp: newcombeWilsonPp,
  classifyDelta: classifyDelta,
  bayesShrinkRate: Analytics229.bayesShrinkRate,
  bhFdr: Analytics229.bhFdr,
  conformalInterval: Analytics229.conformalInterval,
  mannKendallTheilSen: Analytics229.mannKendallTheilSen,
  kaplanMeier: Analytics229.kaplanMeier,
  sprtTilt: Analytics229.sprtTilt,
  madAnomalies: Analytics229.madAnomalies,
  radarPercentiles: Analytics229.radarPercentiles,
  hexbinCounts: Analytics229.hexbinCounts,
  spreadsheetXml: Analytics229.spreadsheetXml,
  jsonRepairLite: Analytics229.jsonRepairLite,
  glicko2: Analytics229.glicko2,
  cusumWinShift: Analytics229.cusumWinShift,
  MIN_BATTLES: MIN_BATTLES,
  WINDOW_DAYS: WINDOW_DAYS,
};
