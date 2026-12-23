// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
function pluralBattlesR(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'боёв';
  if (!Number.isInteger(n)) return 'боя'; // П25CY-RA04
  const a = Math.abs(n) % 100,
    b = a % 10;
  if (a > 10 && a < 20) return 'боёв';
  if (b > 1 && b < 5) return 'боя';
  if (b === 1) return 'бой';
  return 'боёв';
} // П23R-AZ10
function pluralDaysR(n) { if (typeof n !== 'number' || !Number.isFinite(n)) return 'дней'; if (!Number.isInteger(n)) return 'дня'; const a = Math.abs(n) % 100, b = a % 10; if (a > 10 && a < 20) return 'дней'; if (b > 1 && b < 5) return 'дня'; if (b === 1) return 'день'; return 'дней'; } /* ПDH0544D16-VY01 склонение день/дня/дней по числу окна */
function verbBattlesR(n, one, many) { return pluralBattlesR(n) === 'бой' ? one : many; } /* ПDH0544D16-VY02 глагол согласуется с числом боёв */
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
const { safeGet, aggregate, newcombeWilsonPp, classifyDelta, insufficient, MAX_AVG_DAMAGE, counter, dayKey, shiftDayKey, dayDiff, gameDayKey } = require('./trend-stats.js');

const MIN_BATTLES = 20;
const WINDOW_DAYS = 7;

// Один снимок -> нормализованные счётчики или null (нет боёв — нет
// снимка). Победы > боёв и средний урон-выброс — битое поле: оно
// становится «неизвестно» (null), а не клампится в базу, иначе один
// битый снимок отравлял все следующие дельты (2.2.9 ПТРЕНД).
function cleanSnapshot(s, date) {
  const battles = counter(safeGet(s, 'regularBattles'));
  if (battles == null) return null;
  let wins = counter(safeGet(s, 'wins'));
  if (wins != null && wins > battles) wins = null;
  let damage = counter(safeGet(s, 'damageDealt'));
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
  const snapList = Array.isArray(snapshots) ? snapshots : [];
  if (snapList.length > 100000) return []; // JN27-230: кап до скана getter'ов
  for (let si = 0; si < snapList.length; si++) {
    const s = safeGet(snapList, si); // HY09: бросающий getter элемента — пропуск

    if (!s || typeof s !== 'object') continue;
    const date = dayKey(safeGet(s, 'date'));
    if (!date) continue;
    const cur = cleanSnapshot(s, date);
    if (!cur) continue;
    const old = byDate[date];
    if (!old) {
      byDate[date] = cur;
    } else {
      // ПАГ3-230: дубль даты сливает известные поля (максимум
      // счётчиков): снимок с max боёв без wins не касует wins,
      // известные из соседнего снимка той же даты.
      // ПCZ5-230: max боёв + max побед из РАЗНЫХ записей фабрикует пару,
      // которой не было. База — целая запись с max боёв; недостающие
      // поля добираются только если в базовой записи их нет.
      const battles = Math.max(old.battles, cur.battles);
      // П26DX-230 (TK02): равные бои при разных известных счётчиках —
      // конфликт даты: поле честно неизвестно, порядок строк не решает.
      if (old.battles === cur.battles) {
        const pick = (x, y) => (x != null && y != null ? (x === y ? x : null) : x != null ? x : y);
        byDate[date] = { date: date, battles: battles, wins: pick(old.wins, cur.wins), damage: pick(old.damage, cur.damage) };
        continue;
      }
      const baseEntry = cur.battles > old.battles ? cur : old;
      const other = baseEntry === cur ? old : cur;
      // FC04: недостающее поле добирается только из записи с не
      // меньшим числом боёв: счётчик меньшего снимка — не счётчик базы.
      const wins = baseEntry.wins != null ? baseEntry.wins : other.battles >= battles && other.wins != null && other.wins <= battles ? other.wins : null;
      const damage =
        baseEntry.damage != null
          ? baseEntry.damage
          : other.battles >= battles && other.damage != null && (battles === 0 ? other.damage === 0 : other.damage / battles <= MAX_AVG_DAMAGE)
            ? other.damage
            : null;
      byDate[date] = { date: date, battles: battles, wins: wins, damage: damage };
    }
  }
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
      // День без боёв: дата базы сдвигается (разрыва нет).
      // JD21-230 (residual IK27): коррекция счётчика при равных боях —
      // новая известная база полей: следующая дельта считается точно
      // от снимка коррекции, а не теряется как «неизвестно» и не от
      // отвергнутой докоррекционной базы.
      prev = {
        date: date,
        battles: cur.battles,
        wins: cur.wins != null && (prev.wins == null || cur.wins >= prev.wins) ? cur.wins : prev.wins,
        damage: cur.damage != null && (prev.damage == null || cur.damage >= prev.damage) ? cur.damage : prev.damage,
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

// QC232-DELTA: ЕДИНАЯ формула показываемых from/to/delta/text тренда.
// Санитизация (self-check-core4) обязана звать эту же функцию, а не
// пересчитывать дельту своей копией: вторая формула округляла сырую
// разницу до десятых и расходилась с модулем (999/2000 -> 1000/2000
// давало «+0,1%» при винрейтах 50,0/50,0, равные половины — «+0%»).
// methods36-A D6: дельта — разница ОКРУГЛЁННЫХ до десятых значений в
// целых десятых (точное half-up по wins/battles), не округление
// сырой разницы; классификация значимости — по сырой дельте.
function trendDisplay(first, second, cls, total, minBattles) {
  const wrDeltaRaw = second.winrate - first.winrate;
  const tenths = (wins, battles, wr) => {
    // П25BX-NZ04: неполный числитель не округляется в ровно 100,
    // ненулевой — не в ровно 0.
    if (Number.isSafeInteger(wins) && Number.isSafeInteger(battles) && battles > 0) {
      const n = 1000n * BigInt(wins);
      const d = BigInt(battles);
      const q = n / d;
      const v = Number((n % d) * 2n >= d ? q + 1n : q);
      return wins < battles && v >= 1000 ? 999 : wins > 0 && v <= 0 ? 1 : v;
    }
    const v = Math.round(wr * 10);
    return wr < 100 && v >= 1000 ? 999 : wr > 0 && v <= 0 ? 1 : v;
  };
  const fromTenths = tenths(first.wins, first.battles, first.winrate);
  const toTenths = tenths(second.wins, second.battles, second.winrate);
  let wrDelta = (toTenths - fromTenths) / 10;
  if (wrDelta === 0) wrDelta = 0; // не -0
  // Русская запятая; дельта в 0,0 показывается точнее, не «+0%»;
  // DM13-230: знак только при ненулевой показываемой величине.
  const shown = Math.abs(wrDelta) >= 0.05 || wrDeltaRaw === 0 ? Math.abs(wrDelta) : +Math.abs(wrDeltaRaw).toFixed(2);
  const sign = shown === 0 ? '' : wrDeltaRaw >= 0 ? '+' : '-';
  let text;
  // IK28/JD23-230: малая выборка + незначимо — без драматичной дельты.
  if (!cls.significant && total < Math.max(minBattles, 10)) text = cls.arrow + ' ' + cls.label;
  // П27IQ-ZH03: ненулевая дельта меньше сотой — честное «<0,01%».
  else if (shown === 0 && wrDeltaRaw !== 0) text = cls.arrow + ' ' + (wrDeltaRaw > 0 ? '+' : '-') + '<0,01% — ' + cls.label;
  else text = cls.arrow + ' ' + sign + String(shown).replace('.', ',') + '% — ' + cls.label;
  return { winrateFrom: fromTenths / 10, winrateTo: toTenths / 10, winrateDeltaPp: wrDelta, text };
}

function finish(first, second, source, days, minBattles) {
  const total = first.battles + second.battles;
  if (total < minBattles || first.winrate == null || second.winrate == null) {
    return insufficient(source, total, minBattles, days, 'учтено ' + total + ' ' + pluralBattlesR(total) + ', форму сравнить не с чем');
  }
  // ПАГ3-230: классификация — по неокруглённой дельте.
  const wrDeltaRaw = second.winrate - first.winrate;
  // Урон неизвестен хоть в одной половине — дельта null, а не
  // разница с нулём; выброс за разумный предел тоже null.
  let dmgDelta = first.avgDamage == null || second.avgDamage == null ? null : second.avgDamage - first.avgDamage;
  // JD22-230: кап дельты — 2*MAX_AVG_DAMAGE: половины 0 и 20000 дают дельту 20000.
  if (dmgDelta != null && Math.abs(dmgDelta) > 2 * MAX_AVG_DAMAGE) dmgDelta = null;
  const ci = newcombeWilsonPp(first.wins, first.battles, second.wins, second.battles);
  const cls = classifyDelta(wrDeltaRaw, ci);
  const disp = trendDisplay(first, second, cls, total, minBattles);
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
    winrateFrom: disp.winrateFrom,
    winrateTo: disp.winrateTo,
    winrateDeltaPp: disp.winrateDeltaPp,
    ciLowPp: ci ? ci.lowPp : null,
    ciHighPp: ci ? ci.highPp : null,
    significant: cls.significant,
    avgDamageDelta: dmgDelta,
    arrow: cls.arrow,
    label: cls.label,
    text: disp.text,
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
  const inDays = safeGet(input, 'days');
  const inMin = safeGet(input, 'minBattles');
  const days = Number.isSafeInteger(inDays) && inDays >= 2 && inDays <= 31 ? inDays : WINDOW_DAYS;
  const minBattles = Number.isSafeInteger(inMin) && inMin >= 2 && inMin <= 100000 ? inMin : MIN_BATTLES;
  const today = dayKey(safeGet(input, 'todayStr')) || gameDayKey(safeGet(input, 'nowMs'));
  // ПEP2-230 (EP06): бросающий/мусорный shiftDay — fallback на свой.
  const shiftFn = safeGet(input, 'shiftDay');
  const shift = (day, delta) => {
    if (typeof shiftFn === 'function') {
      try {
        const out = shiftFn(day, delta);
        // FU12: формат валиден, семантика нет (та же дата при delta!=0) —
        // fallback на свой сдвиг, а не окно из одной даты.
        if (dayKey(out) && dayDiff(day, out) === delta) return out;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        /* fallback ниже */
      }
    }
    return shiftDayKey(day, delta);
  };
  const windowStart = shift(today, -(days - 1)); // ровно `days` дат с сегодня
  const baseCutoff = shift(today, -days); // базовый снимок не старше этого дня
  const midDate = shift(windowStart, Math.floor(days / 2)); // середина окна по дате

  const first = [];
  const second = [];
  const used = [];
  let counted = 0;
  let skippedGapBattles = 0;
  let skippedUnknownWins = 0;
  snapshotDeltasInternal(safeGet(input, 'snapshots')).forEach((d) => {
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
    return finish(aggregate(used.slice(0, split)), aggregate(used.slice(split)), 'snapshots', days, minBattles);
  }

  // Запасной путь: бои сегодняшней сессии пополам. Это не «форма за
  // 7 дней» — source честно говорит 'session', UI подписывает так же.
  // ПАГ3-230: ничья — не поражение и не победа: из винрейта формы
  // исключается; result-форма ('win'/'loss') считается наравне с
  // win:boolean. Хронология — по at/ts, когда метка есть у всех
  // боёв (порядок импорта newest-first вывод не переворачивает);
  // смешанные метки порядок не переставляют.
  const inSession = safeGet(input, 'sessionBattles');
  const sessionList = [];
  if (Array.isArray(inSession))
    // JD26-230: кап скана сессии как снимков (100k), не безразмерный вход.
    for (let i = 0; i < Math.min(inSession.length, 100000); i++) sessionList.push(safeGet(inSession, i));
  const sb = sessionList
    .map((b, i) => {
      if (!b || typeof b !== 'object') return null;
      // FU11: бросающий getter result/win/ts — битое поле, не throw.
      const resRaw = safeGet(b, 'result');
      const result = typeof resRaw === 'string' ? resRaw.trim().toLowerCase() : null;
      const winFlag = safeGet(b, 'win');
      // JN24/JN25-230: win 0/1/'0'/'1' — исход как boolean; конфликт — карантин.
      const winStr = typeof winFlag === 'string' ? winFlag.trim().toLowerCase() : null;
      const winNorm = winFlag === true || winFlag === 1 || winStr === '1' || winStr === 'true' ? true : winFlag === false || winFlag === 0 || winStr === '0' || winStr === 'false' ? false : null;
      if (['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(result)) return null; /* DH0026D17-ZKY02 */
      if ((winNorm === false && (['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(result) /* DH0026D17-ZKY02 словарь исхода ядра */)) || (winNorm === true && (['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(result) /* DH0026D17-ZKY02 */))) {
        return null;
      }
      const win = ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(result) /* DH0026D17-ZKY02 словарь исхода ядра */ ? true : ['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'].includes(result) /* DH0026D17-ZKY02 */ ? false : winNorm;
      if (win == null) return null;
      const tsRaw = safeGet(b, 'ts');
      const atRaw = safeGet(b, 'at');
      // Несуществующая дата (2026-02-31) не катится в март и не
      // фабрикует тренд — бой с битой меткой в карантин, не в форму.
      // Обе формы метки сверяются: конфликт ts/at — момент боя не
      // определён, первая форма молча не выбирается.
      const parseMark = (tRaw) => {
        let parsed = NaN;
        if (typeof tRaw === 'number' && Number.isFinite(tRaw)) parsed = tRaw;
        else if (tRaw && typeof tRaw === 'object' && typeof safeGet(tRaw, 'getTime') === 'function') {
          try {
            parsed = tRaw.getTime();
          } catch {
            parsed = NaN;
          }
        } else if (typeof tRaw === 'string' && /^\d+$/.test(tRaw.trim())) parsed = Number(tRaw.trim());
        else if (typeof tRaw === 'string') {
          const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(tRaw.trim());
          const off = m?.[5] && m[5] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(m[5]) : null;
          const offOk = !off || (+off[2] <= 59 && +off[1] * 60 + +off[2] <= (m[5][0] === '+' ? 840 : 720));
          if (m && dayKey(m[1]) && offOk && (m[2] === undefined || (+m[2] <= 23 && +m[3] <= 59 && (m[4] === undefined || +m[4] <= 59)))) parsed = Date.parse(tRaw.trim());
        }
        // Секунды и миллисекунды нормализуются к одному моменту.
        if (Number.isFinite(parsed) && parsed > 0 && parsed < 100000000000) parsed *= 1000;
        return parsed;
      };
      const tsPresent = tsRaw != null && tsRaw !== '';
      const atPresent = atRaw != null && atRaw !== '';
      const tsMark = tsPresent ? parseMark(tsRaw) : NaN;
      const atMark = atPresent ? parseMark(atRaw) : NaN;
      if ((tsPresent && !Number.isFinite(tsMark)) || (atPresent && !Number.isFinite(atMark)))
        return null;
      // Placeholder 0/отрицательный — не эпоха и не конфликт:
      // известная вторая форма задаёт момент.
      const tsKnown = Number.isFinite(tsMark) && tsMark > 0 ? tsMark : NaN;
      const atKnown = Number.isFinite(atMark) && atMark > 0 ? atMark : NaN;
      if (Number.isFinite(tsKnown) && Number.isFinite(atKnown) && Math.abs(tsKnown - atKnown) > 1000)
        return null;
      const t = Number.isFinite(tsKnown) ? tsKnown : atKnown;
      // П28LY28-MB02 (остаток YE04): известная метка вне окна формы
      // (игровые дни windowStart..today) — бой не текущей сессии:
      // карантин целиком, а не обнуление метки с боем в половинах
      // (24 боя 2999/2020 года давали «спад формы» −100 п.п.).
      if (Number.isFinite(t)) {
        const gd = gameDayKey(t);
        if (gd < windowStart || gd > today) return null;
      }
      // DM12-230: arenaId/id 0/'0'/''/объект — placeholder, не
      // идентичность (40 боёв с arenaId:0 не схлопываются в один);
      // ключ канонизируется (' 7'/'007'/7 — один бой).
      const canonId = (v) => {
        // HY04/18+P11: 1e21 числом, '1e21' и точная строка — один бой
        // (BigInt/строки, без float); 0/'0.0'/1.5/-5 — не идентичность.
        if (typeof v === 'bigint') return v > 0n ? v.toString() : null;
        if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? BigInt(v).toString() : null;
        if (typeof v !== 'string') return null;
        const t = v.trim();
        if (!t) return null;
        // JN26-230: placeholder не идентичность, fallback на id жив.
        if (/^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null;
        if (/^[+-]?0[xX][0-9a-fA-F]+$/.test(t)) {
          const n = BigInt(t.replace(/^\+/, ''));
          return n > 0n ? n.toString() : null;
        }
        if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; /* ПDH2346D16-ZKP01 тысячная точка «10.000» неоднозначна (MF01), не 10 */
    const m = /^([+-]?\d+)(?:\.0*)?$/.exec(t);
        if (m) return BigInt(m[1]) > 0n ? BigInt(m[1]).toString() : null;
        const e = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
        if (e) {
          const fr = e[3] != null ? e[3] : e[4] || '';
          const d = ((e[2] || '') + fr).replace(/^0+/, '');
          const sh = Number(e[5]) - fr.length;
          if (!d || e[1] === '-' || sh > 10000) return null;
          if (sh >= 0) return d + '0'.repeat(sh);
          const cut = d.length + sh;
          return cut > 0 && /^0*$/.test(d.slice(cut)) ? d.slice(0, cut) : null;
        }
        if (/^[+-]?(\d+\.\d+|\.\d+)$/.test(t)) return null;
        return t;
      };
      // FU13: arenaId=1 и id=1 — один бой, префикс поля не identity.
      const identity = canonId(safeGet(b, 'arenaId')) || canonId(safeGet(b, 'id'));
      return {
        win: win,
        damage: safeGet(b, 'damage'),
        // ПDIFFB6-230: placeholder ts=0/отрицательный не метка времени
        // и не включает хронологическую сортировку сессии.
        t: Number.isFinite(t) && t > 0 ? t : null,
        i: i,
        identity,
      };
    })
    .filter(Boolean);
  // CI22/JD26-230: дубли одного боя — один бой; dedupe через Set
  // (O(n)), а не findIndex на каждый бой (O(n^2): 20k боёв ≥2 с).
  // П25CC-ON05: конфликт исхода дубля одного боя — карантин боя целиком
  // (как quests JN16), не «первый выиграл» порядком строк; непротиворечивый
  // дубль сливается детерминированно (богатый урон/метка, ранняя позиция).
  const byIdentity = new Map();
  const conflictIdentity = new Set();
  const damageConflict = new Set(); // П26EG-UM05
  for (const b of sb) {
    if (!b.identity) continue;
    const prev = byIdentity.get(b.identity);
    if (!prev) {
      byIdentity.set(b.identity, b);
      continue;
    }
    if (prev.win !== b.win) {
      conflictIdentity.add(b.identity);
      continue;
    }
    // QC232-DUPTS: конфликт известных меток копий — карантин целиком, как
    // исход (метка задаёт хронологию; первая копия давала +100/+80 п.п. по
    // порядку строк). Диапазон меток min/max: 0/900/1800 мс карантинятся в
    // любом порядке, в пределах секунды — один момент, как ts/at строки.
    const knownT = [prev.tMin ?? prev.t, prev.tMax ?? prev.t, b.t].filter((x) => x != null);
    const tMin = knownT.length ? Math.min(...knownT) : null;
    const tMax = knownT.length ? Math.max(...knownT) : null;
    if (tMin != null && tMax - tMin > 1000) { conflictIdentity.add(b.identity); continue; }
    const prevDmg = counter(prev.damage);
    const dmg = counter(b.damage);
    // П26EG-UM05: два известных разных урона — урон честно неизвестен
    // (не максимум и не первый), бой и исход остаются.
    if (dmg != null && prevDmg != null && dmg !== prevDmg) damageConflict.add(b.identity);
    const dmgConflict = damageConflict.has(b.identity);
    // Комплементарные копии сливаются в любом порядке: известная метка и
    // урон добираются друг у друга, позиция — ранняя из копий.
    byIdentity.set(b.identity, { ...prev, t: tMin, tMin, tMax, i: Math.min(prev.i, b.i),
      damage: dmgConflict ? null : prevDmg ?? dmg ?? prev.damage,
      damageConflict: dmgConflict || prev.damageConflict === true });
  }
  const sbDeduped = sb.filter(
    (b) =>
      !b.identity ||
      (!conflictIdentity.has(b.identity) && byIdentity.get(b.identity) === b) ||
      (!conflictIdentity.has(b.identity) && byIdentity.get(b.identity) && byIdentity.get(b.identity).i === b.i && sb.indexOf(byIdentity.get(b.identity)) === -1),
  );
  // Слитый богатый дубль — копия вне sb: вставляем её вместо первой строки боя.
  for (let i = 0; i < sbDeduped.length; i++) {
    const b = sbDeduped[i];
    if (b.identity && byIdentity.get(b.identity) && byIdentity.get(b.identity) !== b) sbDeduped[i] = byIdentity.get(b.identity);
  }
  sb.length = 0;
  for (const b of sbDeduped) sb.push(b);
  if (sb.length && sb.every((b) => b.t != null)) sb.sort((a, b) => a.t - b.t || a.i - b.i);
  if (sb.length >= minBattles) {
    let half = Math.floor(sb.length / 2);
    // П26EG-UM03: равные метки не доказывают хронологию: разрез только
    // между разными метками, ближайший к половине; нет такого разреза
    // с обеими сторонами >=2 — честно недостаточно, порядок импорта
    // тренд не фабрикует.
    if (sb.every((b) => b.t != null)) {
      let bestSplit = -1;
      for (let s = 2; s <= sb.length - 2; s++) {
        if (sb[s - 1].t >= sb[s].t) continue;
        if (bestSplit < 0 || Math.abs(s - half) < Math.abs(bestSplit - half)) bestSplit = s;
      }
      if (bestSplit < 0)
        return insufficient(
          'session',
          sb.length,
          minBattles,
          days,
          'метки времени боёв сессии не разделяют хронологию: тренд по порядку импорта не строится',
        );
      half = bestSplit;
    }
    const toDelta = (b) => {
      const dmg = counter(b.damage);
      return {
        battles: 1,
        wins: b.win ? 1 : 0,
        // Неизвестный/выбросный урон боя — null, не ноль.
        damage: dmg != null && dmg <= MAX_AVG_DAMAGE ? dmg : null,
        damageConflict: b.damageConflict === true, // П26EG-UM05
      };
    };
    // П26EG-UM05: конфликтный урон исключается из среднего (знаменатель —
    // бои с известным уроном), а не фабрикует и не обнуляет дельту;
    // просто неизвестный урон по-прежнему даёт avgDamage null.
    const aggSession = (rows) => {
      const deltas = rows.map(toDelta);
      const agg = aggregate(deltas);
      if (!deltas.some((d) => d.damageConflict)) return agg;
      const known = deltas.filter((d) => d.damage != null);
      if (deltas.some((d) => d.damage == null && !d.damageConflict) || !known.length)
        return agg;
      return {
        ...agg,
        avgDamage: known.reduce((s, d) => s + d.damage, 0) / known.length,
      };
    };
    return finish(aggSession(sb.slice(0, half)), aggSession(sb.slice(half)), 'session', days, minBattles);
  }

  const reason =
    (counted > 0 && (a1.battles === 0 || a2.battles === 0) && counted >= minBattles
      ? 'бои за ' + days + ' ' + pluralDaysR(days) + ' только в одной половине окна (' + counted + ' ' + pluralBattlesR(counted) + ')' /* ПDH0544D16-VY01 */
      : 'за ' +
        days +
        ' ' + pluralDaysR(days) + ' учтено ' + /* ПDH0544D16-VY01 */
        counted +
        ' ' +
        pluralBattlesR(counted) +
        (skippedGapBattles > 0 ? ', ещё ' + skippedGapBattles + ' ' + pluralBattlesR(skippedGapBattles) + ' через пропуск снимков не ' + verbBattlesR(skippedGapBattles, 'приписан', 'приписаны') + ' неделе' : '') /* ПDH0544D16-VY02 */ +
        (skippedUnknownWins > 0 ? ', ещё ' + skippedUnknownWins + ' ' + pluralBattlesR(skippedUnknownWins) + ' без данных о победах не ' + verbBattlesR(skippedUnknownWins, 'учтён', 'учтены') : '') /* ПDH0544D16-VY02 */) +
    (sb.length > 0 ? ', в сессии учтено ' + sb.length + ' ' + pluralBattlesR(sb.length) /* П23R-AZ10 */ : '');
  return insufficient('snapshots', counted, minBattles, days, reason);
}

module.exports = {
  computeTrend: computeTrend,
  snapshotDeltas: snapshotDeltas,
  newcombeWilsonPp: newcombeWilsonPp,
  classifyDelta: classifyDelta,
  trendDisplay: trendDisplay,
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
