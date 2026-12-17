// Blitz Stats 2.2.7, пакет 4б (п.15–21): чистые функции семи улучшений виджета — snap, цикл видов, цель дня, спарклайн, клик по цифре, текст статистики, приглушение. Без Electron/сети (tools/widget-extras.test.cjs).

// ПВИД229: строгие цифры. Счётчик — целое неотрицательное, процент — 0–100, урон — неотрицательный; невозможное = null («—»/пропуск), не кламп и не выдуманный ноль. Строка/bool — не цифра.
const COUNT_MAX = 1000000000; // ПАQ230: счётчик больше миллиарда — не счётчик
// Строгие снимки sg/pick и п.17 (виды/цикл) — widget-extras-core230.js (headroom-распил, дословно).
const {
  sg,
  pick,
  WIDGET_VIEWS,
  normalizeViewsEnabled,
  realEnabledViews,
  enabledWidgetViews,
  nextWidgetView,
} = require('./widget-extras-core230.js');
// П27ES-VL07: счётчики с группировкой тысяч (ru), как fmt главного интерфейса.
const fmtCountRu = (v) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ru-RU') : '—';
// DH0206D17-ZLX11: счётчики/проценты/урон строкой из синка/импорта —
// тот же факт, что числом (канон FN01/ZKY01: '+10', '10.0', '61,5',
// экспонента; тысячная точка '10.000' неоднозначна — не число).
// Bool/мусор по-прежнему не цифра.
function canonNumZLX(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'bigint')
    return v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : null;
  if (
    typeof v !== 'string' ||
    !/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(v.trim()) ||
    /^[+-]?0*[1-9]\d*\.000$/.test(v.trim())
  )
    return null;
  const n = Number(v.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function strictCount(v) {
  const n = canonNumZLX(v);
  return n != null && Number.isInteger(n) && n >= 0 && n <= COUNT_MAX ? n + 0 : null;
}
function strictPct(v) {
  const n = canonNumZLX(v);
  return n != null && n >= 0 && n <= 100 ? n + 0 : null;
}
function strictNonNeg(v) {
  const n = canonNumZLX(v);
  return n != null && n >= 0 ? n + 0 : null;
}

// ---------- п.16: snap к краям/углам workArea ---------- Порог и отступ совпадают с существующей сеткой 9 точек (28px порог сетки, отступ 12px), чтобы край и угол сетки не спорили: snap к краю ставит плашку
// ровно туда же, куда поставил бы угол сетки.
const SNAP_THRESHOLD = 16;
const SNAP_MARGIN = 12;
function snapToWorkAreaEdges(pos, size, wa, threshold) {
  // ПВИД229: NaN/Infinity в позиции, размере, workArea или пороге не уходят координатой окну: позиция
  // падает на левый верхний угол workArea с отступом, порог — на дефолт.
  const geoN = (v) =>
    typeof v === 'number'
      ? v
      : typeof v === 'bigint'
        ? v <= 9007199254740991n && v >= -9007199254740991n
          ? Number(v)
          : NaN
        : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
          ? Number(v.trim().replace(',', '.'))
          : NaN; /* DH1924D16-ZHI03 запятая и bigint тем же каноном, что widget-ux */
  const tN = geoN(threshold); // ПDH1649D15-NC01
  const t = Number.isFinite(tN) && tN >= 0 ? Math.min(tN, 64) : SNAP_THRESHOLD;
  // FZ08-230: астрономические координаты/размеры (1e308) — не экран: честный фолбэк, а не координата 1e308
  // окну.
  const bounded = (v, fallback) => {
    const n = geoN(v); /* DH1924D16-ZHI03 */
    return Number.isFinite(n) && Math.abs(n) <= 200000 ? n : fallback;
  }; // NC01
  const waX = bounded(sg(wa, 'x'), 0);
  const waY = bounded(sg(wa, 'y'), 0);
  const dimOf = (o, a, b) => {
    const v = bounded(sg(o, a), NaN);
    return Number.isFinite(v) ? v : bounded(sg(o, b), 0);
  }; /* DH2146D16-ZJE02 единый словарь w/width и h/height */
  const waW = Math.max(0, dimOf(wa, 'width', 'w'));
  const waH = Math.max(0, dimOf(wa, 'height', 'h'));
  const sizeW = Math.max(0, dimOf(size, 'width', 'w'));
  const sizeH = Math.max(0, dimOf(size, 'height', 'h'));
  const left = waX + SNAP_MARGIN;
  const right = waX + waW - sizeW - SNAP_MARGIN;
  const top = waY + SNAP_MARGIN;
  const bottom = waY + waH - sizeH - SNAP_MARGIN;
  let x = bounded(sg(pos, 'x'), left);
  let y = bounded(sg(pos, 'y'), top);
  let snappedX = false;
  let snappedY = false;
  // Ближайший край выигрывает; при равной близости — левый/верхний. ПАQ230: окно шире/выше workArea —
  // правый/нижний край уводит плашку почти целиком за экран, к нему не прилипаем (левый/верхний можно).
  const canRight = right >= left;
  const canBottom = bottom >= top;
  if (Math.abs(x - left) <= t && (!canRight || Math.abs(x - left) <= Math.abs(x - right))) {
    x = left;
    snappedX = true;
  } else if (canRight && Math.abs(x - right) <= t) {
    x = right;
    snappedX = true;
  }
  if (Math.abs(y - top) <= t && (!canBottom || Math.abs(y - top) <= Math.abs(y - bottom))) {
    y = top;
    snappedY = true;
  } else if (canBottom && Math.abs(y - bottom) <= t) {
    y = bottom;
    snappedY = true;
  }
  // CT21-230: позиция вне экрана клампится в workArea.
  x = Math.min(Math.max(x, waX), Math.max(waX, waX + waW - sizeW));
  y = Math.min(Math.max(y, waY), Math.max(waY, waY + waH - sizeH));
  // EH08-230: кламп (окно шире workArea) мог снять окно с края снапа — флаг не врёт
  // потребителю (П27GT-WV06, хвост комментария по-русски — П27GS-WV06).
  if (snappedX && x !== left && x !== right) snappedX = false;
  if (snappedY && y !== top && y !== bottom) snappedY = false;
  const rx = Math.max(
    -200000,
    Math.min(200000, Math.round(x)),
  ); /* DH2239D16-ZJW03 snap результат в капе 200000 */
  const ry = Math.max(-200000, Math.min(200000, Math.round(y)));
  // IS19/20-230: флаг только при точном маргине после округления, без -0.
  return {
    x: rx === 0 ? 0 : rx,
    y: ry === 0 ? 0 : ry,
    snappedX: snappedX && (rx === left || rx === right),
    snappedY: snappedY && (ry === top || ry === bottom),
  };
}

// ---------- ПЧ: приглушение убрано ---------- Приказ 12 Dec 08:44: приглушение плашки с ползунком яркости
// удалено. Яркость всегда полная, сохранённые старые значения игнорируются. Функции оставлены как честный
// no-op для старых вызовов/импортов: opacity всегда 1.
const HOVER_DIM_MIN = 0.45;
const HOVER_DIM_MAX = 0.9;
const HOVER_DIM_DEFAULT = 0.6;
function clampHoverDimLevel(v) {
  // ПАQ230: null/''/true/[] — мусор, а не 0/1: Number() превращал их в минимум/максимум вместо дефолта.
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
        ? Number(v.trim().replace(',', '.')) /* DH2026D16-ZII07 десятичная запятая */
        : NaN;
  if (!Number.isFinite(n)) return HOVER_DIM_DEFAULT;
  return Math.min(HOVER_DIM_MAX, Math.max(HOVER_DIM_MIN, Math.round(n * 100) / 100));
}
function hoverDimOpacity() {
  return 1;
}

// ---------- п.18: прогресс дневной цели ---------- Только реальные цифры dailyProgress(). Нет цели — null
// (виджет ничего не показывает и места не занимает). Цель по боям главнее: у неё есть честный прогресс X/Y;
// цель только по винрейту — текущий винрейт дня против цели, без боёв сегодня — честное «—».
function dailyGoalView(progress, goals) {
  const p = pick(progress, [
    'battles',
    'winrate',
    'wins',
    'losses',
    'draws',
  ]) /* DH1206D16-ZCG02 поражения/ничьи в совместной проверке цели */; // HF03c + П27FA-VQ03 точная дробь цели
  const g = pick(goals, ['targetBattles', 'targetWinrate']);
  // ПВИД229: цель — целое положительное число боёв / процент 0–100; дробная цель 0.5 и цель 150% не цель, а
  // битые настройки.
  const targetBattles = strictCount(g.targetBattles);
  const targetWinrate = strictPct(g.targetWinrate);
  // П25CV-QQ09: текущее значение ниже цели не печатается округлённым до цели.
  const fmtGoalWr = (wr, target) => {
    // П27EZ-VQ03/П28MX28-MX06: точная дробь, усечение до тысячных; малый ненулевой — «<0,01».
    // ПDH0304D16-UC09: усечение до тысячных по точной дроби/десятичной
    // записи (201/20000 = 1,005 — «1,005», не float-умножение 1,004).
    const fmtMilliUC09 = (milli) => {
      const frac = String(milli % 1000)
        .padStart(3, '0')
        .replace(/0+$/, '');
      return Math.floor(milli / 1000) + (frac ? ',' + frac : '');
    };
    const fmtTrunc3 = (x) => {
      if (x > 0 && x < 0.001) return '<0,01';
      const m = /^(\d+)(?:\.(\d+))?$/.exec(String(x));
      if (!m) return String(Math.floor(x * 1000) / 1000).replace('.', ',');
      return fmtMilliUC09(Number(m[1]) * 1000 + Number(((m[2] || '') + '000').slice(0, 3)));
    };
    const bEZ = strictCount(p.battles);
    const wEZ = strictCount(p.wins);
    if (bEZ != null && bEZ >= 1 && wEZ != null && wEZ <= bEZ && wEZ * 100 < target * bEZ) {
      if (wEZ > 0 && wEZ * 100000 < bEZ) return '<0,01';
      return fmtMilliUC09(Number((BigInt(wEZ) * 100000n) / BigInt(bEZ)));
    }
    const s = fmtPctNum(wr);
    if (Number(String(s).replace(',', '.')) < target) return s; // П27FA-VQ03 подпись не округляется до цели
    return fmtTrunc3(wr);
  };
  // DH1009D16-ZAS04: цель не округляется вверх до текущего значения:
  // 59,999 печатается «59,999», а не «60,00»; точные сотые — как раньше.
  const fmtTargetWr = (t) => {
    const s = fmtPctNum(t);
    if (s == null) return s;
    if (Math.abs(Number(String(s).replace(',', '.')) - t) < 1e-9) return s;
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(t));
    if (!m) return s;
    const frac = ((m[2] || '') + '000').slice(0, 3).replace(/0+$/, '');
    const out = m[1] + ',' + (frac + '00').slice(0, Math.max(2, frac.length));
    return out;
  };
  const fmtGoalPairZEU = (wr, target) => {
    const cur = fmtGoalWr(wr, target);
    const tgt = fmtTargetWr(target);
    const dec = (s) => {
      const m = /,([0-9]+)$/.exec(String(s));
      return m ? m[1].length : 0;
    };
    const pad = (s, d) => {
      const str = String(s);
      if (str.startsWith('<')) return str;
      const parts = str.split(',');
      return parts[0] + ',' + (parts[1] || '').padEnd(d, '0');
    };
    const d = Math.min(3, Math.max(2, dec(cur), dec(tgt)));
    return [pad(cur, d), pad(tgt, d)];
  }; /* DH1526D16-ZEU07 текущее и цель одной точности, третья цифра только когда нужна для честности края */
  // ПDH0304D16-UC08: цель боёв за COUNT_MAX — не цель (strictCount её
  // счётчиком не признаёт): астрономический счётчик не печатается,
  // дальше честно работает цель по винрейту или null.
  // П23BX-GR09: бои выполнены, а винрейт нет — виджет показывает
  // невыполненную цель по винрейту; done=true только при обеих целях.
  // biome-ignore format: компактно (лимит строк ядра)
  const battlesMetForBoth = targetBattles != null && targetBattles > 0 && strictCount(p.battles) != null && strictCount(p.battles) >= targetBattles;
  const wrContradiction = (() => {
    const b = strictCount(p.battles);
    const w = strictCount(p.wins);
    const ready = strictPct(p.winrate);
    if (b == null) return false;
    if (b < 1)
      return (
        (w != null && w > 0) ||
        ['losses', 'draws'].some(
          (k0) =>
            p[k0] != null && p[k0] !== '' && (strictCount(p[k0]) == null || strictCount(p[k0]) > 0),
        )
      );
    if (p.wins != null && p.wins !== '' && w == null) return true;
    if (w != null && w > b) return true;
    let sumZCG = w || 0;
    for (const kZCG of ['losses', 'draws']) {
      if (p[kZCG] == null || p[kZCG] === '') continue;
      const vZCG = strictCount(p[kZCG]);
      if (vZCG == null) return true;
      sumZCG += vZCG;
    }
    if (sumZCG > b) return true; /* DH1206D16-ZCG02 wins+losses+draws>боёв — противоречие цели */
    if (ready == null || w == null) return false;
    const decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(ready));
    const dec = decM230
      ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0))
      : 10; /* DH1926D16-ZHL02 */
    const tol = Math.max(0.01, 0.5 * 10 ** -dec) + 1e-9;
    return Math.abs(ready - (100 * w) / b) > tol;
  })(); // противоречие wins и готового winrate — неизвестное, не выбор источника
  // biome-ignore format: компактно (лимит строк ядра)
  const exactWrMet = (tw) => { if (wrContradiction) return false; const b = strictCount(p.battles); const w = strictCount(p.wins); return b != null && b >= 1 && w != null && w <= b ? w * 100 >= tw * b : strictPct(p.winrate) != null && strictPct(p.winrate) - 0.5 >= tw && w == null /* DH1814D16-ZGJ02 */; }; // П27FA-VQ03
  const winrateMetForBoth =
    targetWinrate != null &&
    targetWinrate > 0 &&
    strictCount(p.battles) >= 1 &&
    exactWrMet(targetWinrate);
  if (
    targetBattles != null &&
    targetBattles > 0 &&
    !(battlesMetForBoth && targetWinrate != null && targetWinrate > 0 && !winrateMetForBoth)
  ) {
    // ПАQ230+ПBO7-230: невозможный/отсутствующий прогресс — «—», не 0.
    if (strictCount(p.battles) == null) {
      // IS25-230: счётчик выше COUNT_MAX заведомо перекрыл цель.
      const huge =
        typeof p.battles === 'number' && Number.isFinite(p.battles) && p.battles > COUNT_MAX;
      return {
        kind: 'battles',
        battles: null,
        target: targetBattles,
        pct: huge ? 100 : null,
        done: huge,
        label: '—/' + fmtCountRu(targetBattles),
        title:
          'Цель дня: — из ' +
          fmtCountRu(targetBattles) +
          ' ' +
          pluralRu(targetBattles, 'боя', 'боёв', 'боёв'),
      };
    }
    if (wrContradiction) {
      // Противоречивый прогресс (побед/поражений больше, чем боёв)
      // не факт выполнения цели и в ветке только по боям, как в
      // ветке обеих целей: честное «—», done не ставится.
      return {
        kind: 'battles',
        battles: null,
        target: targetBattles,
        pct: null,
        done: false,
        label: '—/' + fmtCountRu(targetBattles),
        title: 'Цель дня: данные дня противоречивы',
      };
    }
    const battles = strictCount(p.battles) || 0;
    // CT18-230: 100% только при выполненной цели.
    const pct = Math.max(
      battles > 0 && battles < targetBattles ? 0.1 : 0 /* DH1334D16-ZDM03 десятые прогресса цели */, // ПDH0214D16-TN05
      Math.min(
        battles >= targetBattles ? 100 : 99.9,
        Math.round((1000 * battles) / targetBattles) / 10,
      ),
    );
    const pctTextTN =
      battles > 0 && battles * 1000 < targetBattles
        ? '<0,1'
        : pct.toFixed(1).replace('.', ','); /* DH1334D16-ZDM03 */ // ПDH0214D16-TN05
    return {
      kind: 'battles',
      battles: battles,
      target: targetBattles,
      pct: pct,
      done: battles >= targetBattles,
      label: fmtCountRu(battles) + '/' + fmtCountRu(targetBattles),
      title:
        'Цель дня: ' +
        fmtCountRu(battles) +
        ' из ' +
        fmtCountRu(targetBattles) +
        ' ' +
        pluralRu(targetBattles, 'боя', 'боёв', 'боёв') +
        ' (' +
        pctTextTN +
        '%)' +
        (battles >= targetBattles ? ' — выполнена ✓' : ''),
    };
  }
  if (targetWinrate != null && targetWinrate > 0) {
    // Винрейт дня вне 0–100 / NaN — неизвестен: честное «—», цель не закрыта. DG09-230: явные 0 боёв
    // сегодня — винрейта не существует, цель не выполнена, каким бы ни был присланный процент. FB14: без
    // положительных боёв винрейт-цель не выполнена.
    const battlesPresent =
      strictCount(p.battles) >= 1 ||
      (typeof p.battles === 'number' && Number.isFinite(p.battles) && p.battles > COUNT_MAX); // IS26
    const bCanon = strictCount(p.battles);
    const wCanon = strictCount(p.wins);
    const wr =
      !battlesPresent || wrContradiction
        ? null
        : bCanon >= 1 && wCanon != null
          ? (100 * wCanon) / bCanon
          : strictPct(p.winrate); // одна правда: точная дробь ведёт подпись/бар/done, противоречие — честное «—»
    const pct =
      wr == null
        ? null
        : Math.min(exactWrMet(targetWinrate) ? 100 : 99, Math.round((100 * wr) / targetWinrate));
    return {
      kind: 'winrate',
      winrate: wr,
      target: targetWinrate,
      pct: pct,
      done: wr != null && exactWrMet(targetWinrate),
      // П25CV-QQ09: подпись не округляется до цели/выше при невыполненной цели.
      label:
        (wr == null
          ? '—/' + fmtTargetWr(targetWinrate)
          : fmtGoalPairZEU(wr, targetWinrate).join('/')) + '%',
      title:
        'Цель дня по винрейту: ' +
        (wr == null
          ? battlesPresent
            ? 'данные дня противоречивы'
            : 'сегодня боёв ещё не было'
          : fmtGoalPairZEU(wr, targetWinrate)[0] +
            '% из ' +
            fmtGoalPairZEU(wr, targetWinrate)[1] +
            '%') +
        (wr != null && exactWrMet(targetWinrate) ? ' — выполнена ✓' : ''),
    };
  }
  return null;
}

// ---------- п.19: спарклайн винрейта сессии ---------- Точки — накопленный винрейт сессии после каждого
// реального боя из журнала (sessionBattles, win:boolean). ПГ: точка с первого боя, линия со второго (раньше
// до 5 боёв спарклайн молча отсутствовал — «нету графиков»); 0 боёв — null, выдуманной точки нет.
// Показываем последние 30 боёв, но значения — честный накопленный винрейт всей сессии на момент того боя.
const SPARK_MIN_BATTLES = 1;
const SPARK_MAX_POINTS = 30;
// JQ01/JQ14-230: канонический id как widget-advice scalarId: 0/'0' — placeholder (не дедупит), '001'==1, '
// abc '=='abc', '1e3'==1000.
function sparkIdKey(v) {
  // DH0206D17-ZLX04 sweep: id боя — положительное целое; отрицательное/
  // дробное не идентичность, целое за 2^53 — точная строка.
  if (typeof v === 'number')
    return Number.isInteger(v) && v > 0
      ? Number.isSafeInteger(v)
        ? String(v)
        : BigInt(v).toString()
      : null;
  if (typeof v === 'bigint') return v > 0n ? v.toString() : null;
  if (typeof v !== 'string' || v.trim() === '') return null;
  const t = v.trim();
  // LG15: hex/bin/oct id из синка — то же число.
  if (
    /^[+-]?0[xX][0-9a-fA-F]+$/.test(t) ||
    /^[+-]?0[bB][01]+$/.test(t) ||
    /^[+-]?0[oO][0-7]+$/.test(t)
  ) {
    try {
      const n = BigInt(t.replace(/^\+/, ''));
      return n > 0n ? n.toString() : null; /* DH0206D17-ZLX04 */
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return null; // П29OP29-OP01 битый id не идентичность
    }
  }
  const m = /^([+-]?\d+)(?:\.(?:0|00|0{4,}))?$/.exec(t);
  if (m) {
    try {
      const n = BigInt(m[1]);
      return n > 0n ? n.toString() : null; /* DH0206D17-ZLX04 */
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return null; // П29OP29-OP01 битый id не идентичность
    }
  }
  // DH0206D17-ZLX04 sweep: экспонента точным сдвигом ('1e21' — та же
  // строка, что десятичная запись), '-1e3'/'15e-1'/'1.5' — не id.
  const exp = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
  if (exp) {
    const fr = exp[3] != null ? exp[3] : exp[4] || '';
    const digits = ((exp[2] || '') + fr).replace(/^0+/, '');
    const shift = Number(exp[5]) - fr.length;
    if (!digits || exp[1] === '-' || shift > 1000) return null;
    if (shift >= 0) return digits + '0'.repeat(shift);
    const cut = digits.length + shift;
    return cut > 0 && /^0*$/.test(digits.slice(cut)) ? digits.slice(0, cut) : null;
  }
  return null; // П29OP29-OP01 'abc' анонимен, валидный id ниже не прячется
}
function sparklineData(battles) {
  // DG10-230: дубли одного боя по id — один бой, не два. HJ08-230: кумулятив считается по всей сессии
  // (10001-й бой не теряет первую победу); FZ09-230: флуд-вход (>20000) ограничен последними 10000 боями до
  // фильтра/сортировки, чтобы не считать 200k записей. HF03d-230: снимок полей — бросающий геттер боя не
  // роняет спарклайн.
  const snapB = (b) => {
    if (!b || typeof b !== 'object') return b;
    let hasWin = false;
    try {
      hasWin = 'win' in b;
    } catch {
      hasWin = false;
    }
    return {
      ...pick(b, [
        'win',
        'draw',
        'result',
        'battles',
        'id',
        'arenaId',
        'arena_id',
        'recordId',
        'at',
        'ts',
        // DH0206D17-ZLX10: метки владельца боя в снимке спарклайна.
        'accountId',
        'account_id',
        'ownerAccountId',
        'owner_account_id',
        'region',
        'ownerRegion',
        'owner_region',
      ]),
      hasWin,
    };
  };
  // JT-230: снимок по индексам — бросающий getter элемента/length не роняет спарклайн.
  const rawList = [];
  if (Array.isArray(battles)) {
    let len = null;
    try {
      len = battles.length;
    } catch {
      len = null;
    }
    if (typeof len === 'number' && Number.isFinite(len) && len >= 0) {
      const start = len > 20000 ? len - 10000 : 0;
      for (let i = start; i < len; i++) rawList.push(sg(battles, String(i)));
    } else {
      for (let i = 0; i < 10000; i++) {
        const v = sg(battles, String(i));
        if (v === undefined) break;
        rawList.push(v);
      }
    }
  }
  const snappedAllZLX = rawList.map(snapB);
  // DH0206D17-ZLX10: спарклайн одного владельца, как серия совета
  // (ZHC04): метки всех форм, битая/конфликтная метка — не свой бой,
  // legacy без меток совместим, при нескольких владельцах ведёт
  // последний помеченный бой (остатки прежнего аккаунта не тренд).
  const ownerOfZLX = (b) => {
    const idRaws = [b.accountId, b.account_id, b.ownerAccountId, b.owner_account_id].filter(
      (v) => v != null && !(typeof v === 'string' && !v.trim()),
    );
    const idKeys = new Set(idRaws.map(sparkIdKey).filter((v) => v != null));
    const regRaws = [b.region, b.ownerRegion, b.owner_region].filter(
      (v) => v != null && !(typeof v === 'string' && !v.trim()),
    );
    const regOf = (v) => {
      const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
      return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
    };
    const regKeys = new Set(regRaws.map(regOf).filter(Boolean));
    const bad =
      (idRaws.length > 0 && (idKeys.size !== 1 || idRaws.some((v) => sparkIdKey(v) == null))) ||
      (regRaws.length > 0 && (regKeys.size !== 1 || regRaws.some((v) => !regOf(v))));
    return {
      id: idKeys.size === 1 ? [...idKeys][0] : null,
      reg: regKeys.size === 1 ? [...regKeys][0] : null,
      bad,
      tagged: idRaws.length > 0 || regRaws.length > 0,
    };
  };
  const atMsZLX = (b) => {
    const v = b.at != null ? b.at : b.ts;
    if (v instanceof Date) {
      try {
        const t = v.getTime();
        return Number.isFinite(t) ? t : 0;
      } catch {
        return 0;
      }
    }
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
    const t = typeof v === 'string' ? Date.parse(v) : NaN;
    return Number.isFinite(t) ? t : 0;
  };
  const snappedZZ = (() => {
    const withOwner = snappedAllZLX.map((b, idx) =>
      b && typeof b === 'object' ? { b, idx, own: ownerOfZLX(b) } : { b, idx, own: null },
    );
    const tagged = withOwner.filter((x) => x.own?.tagged && !x.own.bad);
    const keys = new Set(tagged.map((x) => (x.own.id || '') + '|' + (x.own.reg || '')));
    let keep = null;
    if (keys.size > 1) {
      const latest = tagged
        .slice()
        .sort((a, b2) => atMsZLX(a.b) - atMsZLX(b2.b) || a.idx - b2.idx)
        .pop();
      keep = latest.own;
    }
    return withOwner
      .filter(
        (x) =>
          !x.own ||
          (!x.own.bad &&
            (!keep ||
              !x.own.tagged ||
              ((!keep.id || !x.own.id || keep.id === x.own.id) &&
                (!keep.reg || !x.own.reg || keep.reg === x.own.reg)))),
      )
      .map((x) => x.b);
  })();
  const oneBattleZFI = (v) => v === undefined || v === 1n || sparkIdKey(v) === '1';
  const totalZZ = (() => {
    const seenZZ = new Set();
    let nZZ = 0;
    for (const b of snappedZZ) {
      if (!b || typeof b !== 'object') continue;
      const kZZ =
        sparkIdKey(b.arenaId) ??
        sparkIdKey(b.arena_id) ??
        sparkIdKey(b.id) ??
        sparkIdKey(b.recordId);
      if (kZZ != null) {
        if (seenZZ.has(kZZ)) continue;
        seenZZ.add(kZZ);
      }
      const zeroBattlesZIP =
        b.battles === 0 ||
        b.battles === 0n ||
        (typeof b.battles === 'string' &&
          /^[+-]?0+(\.0+)?$/.test(
            b.battles.trim(),
          )); /* DH2106D16-ZIP10 явный ноль боёв — ноль, не неизвестный бой */
      const canonZFI = b.battles === undefined ? '1' : sparkIdKey(b.battles);
      nZZ += zeroBattlesZIP
        ? 0
        : canonZFI != null && /^\d+$/.test(canonZFI)
          ? Math.min(10000, Number(canonZFI))
          : 1;
    }
    return nZZ;
  })(); /* ПDH1646D16-ZFI04 канон одного боя и честный знаменатель */
  const filtered = snappedZZ.filter((b) => {
    // FB03: ничья (win:null/result:'draw'/draw:true) — бой в знаменателе без победы, не выброшенный бой.
    const boolLoose = (v) =>
      v === true ||
      v === 1 ||
      v === 1n ||
      (typeof v === 'string' &&
        ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
          v.trim().toLowerCase(),
        ))
        ? true
        : v === false ||
            v === 0 ||
            v === 0n ||
            (typeof v === 'string' &&
              [
                'false',
                '0',
                'no',
                'n',
                'off',
                'disabled',
                'нет',
                'не',
                'выкл',
                'выключено',
              ].includes(v.trim().toLowerCase()))
          ? false
          : null; // П29OP29-OP10 единый словарь исхода синка
    if (b && typeof b.win !== 'boolean' && b.win !== null) {
      const wb = boolLoose(b.win);
      if (wb != null) b.win = wb;
    }
    const drawLoose = b && boolLoose(b.draw) === true;
    const isDraw =
      b &&
      (drawLoose ||
        (typeof b.result === 'string' && b.result.trim().toLowerCase() === 'draw') ||
        (b.hasWin && b.win === null));
    // LG17: result 'won'/'lost' без win — известный исход.
    const resultKnown =
      b &&
      typeof b.result === 'string' &&
      [
        'win',
        'wins',
        'won',
        'victory',
        'победа',
        'победы',
        'побед',
        'победил',
        'выиграл',
        'перемога',
        'перемоги',
        'перемог',
        'виграв',
        'loss',
        'losses',
        'defeat',
        'lost',
        'lose',
        'поражение',
        'поражения',
        'поражений',
        'проиграл',
        'поразка',
        'поразки',
        'поразок',
        'програв',
        'draw',
        'draws',
        'drawn',
        'ничья',
        'ничьи',
        'ничей',
        'нічия',
        'нічиї',
      ] /* DH0026D17-ZKY02 */
        .includes(b.result.trim().toLowerCase());
    if (!b || (typeof b.win !== 'boolean' && !isDraw && !resultKnown)) return false;
    // HJ04-230: win:true при result:'draw'/draw:true (и любой конфликт win/result) — исход неизвестен: бой
    // в знаменателе, не победа.
    const resultNorm = typeof b.result === 'string' ? b.result.trim().toLowerCase() : null;
    const resultWin = [
      'win',
      'wins',
      'won',
      'victory',
      'победа',
      'победы',
      'побед',
      'победил',
      'выиграл',
      'перемога',
      'перемоги',
      'перемог',
      'виграв',
    ].includes(resultNorm) /* DH0026D17-ZKY02 словарь исхода ядра */
      ? true
      : [
            'loss',
            'losses',
            'defeat',
            'lost',
            'lose',
            'поражение',
            'поражения',
            'поражений',
            'проиграл',
            'поразка',
            'поразки',
            'поразок',
            'програв',
          ].includes(resultNorm) /* DH0026D17-ZKY02 */
        ? false
        : null;
    if (typeof b.win !== 'boolean' && resultWin != null && !isDraw) b.win = resultWin;
    else if (typeof b.win !== 'boolean' && isDraw) b.win = null;
    if (
      (isDraw && b.win === true) ||
      (typeof b.win === 'boolean' && resultWin != null && resultWin !== b.win)
    ) {
      b.win = null;
    }
    // EH09-230: агрегат battles>1 — не один бой; порядок внутри неизвестен, винрейт из него был бы
    // выдуман.
    // LG16: battles:'1' из синка — один бой.
    if (!oneBattleZFI(b.battles)) return false; // ПDH1646D16-ZFI04 '01'/' 1 '/'+1'/'1.0' — один бой
    return true;
  });
  // EH10-230: хронология по at, а не порядок массива из хранилища.
  const parseSparkAt = (v) => {
    // JQ12-230: at как Date — та же метка, что в widget-advice parseAt.
    if (v instanceof Date) {
      let t = null;
      try {
        t = v.getTime();
      } catch {
        t = null;
      } // JT-230: бросающий getTime
      return Number.isFinite(t) && t > 0 ? t : null;
    }
    // HJ03b-230: epoch-секунды масштабируются как в widget-advice.
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e10 ? v * 1000 : v;
    if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) {
      const n = Number(v.trim());
      return n > 0 ? (n < 1e10 ? n * 1000 : n) : null;
    }
    if (typeof v === 'string' && v) {
      // ПDH0054D16-SP03: строгий момент, как web-ideas atMsOf — реальный
      // календарь (HJ03: 31 февраля не март), время только с зоной,
      // смещение -12:00..+14:00; локальный формат и наивное время момент
      // не выдумывают, бой сохраняет позицию массива.
      const m =
        /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2}))?$/.exec(
          v.trim(),
        );
      if (!m) return null;
      const d = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
      d.setUTCFullYear(+m[1]);
      if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3])
        return null;
      if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) return null;
      const off = m[7] && m[7] !== 'Z' && m[7] !== 'z' ? /^[+-](\d{2}):?(\d{2})$/.exec(m[7]) : null;
      if (off && (+off[2] > 59 || +off[1] * 60 + +off[2] > (m[7][0] === '+' ? 840 : 720)))
        return null;
      const t = Date.parse(v.trim());
      return Number.isFinite(t) ? t : null;
    }
    return null;
  };
  const nowSpark = Date.now();
  const keyed = filtered.map((b, i) => {
    const t0 = parseSparkAt(b.at != null ? b.at : b.ts);
    return { b, i, t: t0 != null && t0 > nowSpark ? nowSpark : t0 };
  }); // П24AS-LE15: будущая метка не факт и не обгоняет хронологию
  let carry = null;
  for (const k of keyed) {
    if (k.t != null) carry = k.t;
    else k.t = carry;
  }
  const firstTimed = keyed.find((k) => k.t != null);
  for (const k of keyed) if (k.t == null) k.t = firstTimed ? firstTimed.t : 0;
  const sorted = keyed.sort((a, b) => a.t - b.t || a.i - b.i).map((k) => k.b);
  // JQ06b-230: дедуп после хронологии; конфликт исхода одного id — win:null (бой в знаменателе, не победа),
  // порядок массива не решает.
  const byId = new Map();
  const list = [];
  for (const b of sorted) {
    const k =
      sparkIdKey(b.arenaId) ?? sparkIdKey(b.arena_id) ?? sparkIdKey(b.id) ?? sparkIdKey(b.recordId); // П28LD28-LD05 тройная идентичность боя, как серия попапа
    if (
      new Set([b.arenaId, b.arena_id, b.id, b.recordId].map(sparkIdKey).filter((v) => v != null))
        .size > 1
    ) {
      b.win = null;
      list.push(b);
      continue;
    } /* ПDH2346D16-ZKP02 конфликт форм id — исход неизвестен, не победа */
    const prev = k == null ? null : byId.get(k);
    if (!prev) {
      if (k != null) byId.set(k, b);
      list.push(b);
    } else if (prev.win !== b.win) prev.win = null;
  }
  if (list.length < SPARK_MIN_BATTLES) return null;
  let wins = 0;
  const all = list.map((b, i) => {
    if (b.win === true) wins++;
    const wrV = Number((20000n * BigInt(wins) + BigInt(i + 1)) / (2n * BigInt(i + 1))) / 100; // ПDH0346D16-UN01
    return {
      n: i + 1,
      winrate: wins < i + 1 && wrV >= 100 ? 99.99 : wins > 0 && wrV <= 0 ? 0.01 : wrV,
    }; // П25BY-OB04 класс
  });
  const points = all.slice(-SPARK_MAX_POINTS);
  return {
    points: points,
    battles: list.length,
    wins: wins,
    winrate: all[all.length - 1].winrate,
    totalBattles: Math.max(totalZZ, list.length),
    unknownBattles: Math.max(0, totalZZ - list.length),
  }; /* ПDH0929D16-ZZ05 */
}
function sparklineSvg(battles, width, height) {
  const data = sparklineData(battles);
  if (!data) return null;
  // ПВИД229: явно заданные битые размеры — null, не SVG с минусами. ПФАЗ230: размер выше 10000px невозможен
  // для спарклайна; 1e308 переполнял координаты точек в Infinity внутри SVG-строки. ПAA5-230: 5x5 — точка
  // r=2 упиралась в край viewBox; слишком маленький спарклайн честно не рисуем.
  if (
    width != null &&
    !(typeof width === 'number' && Number.isFinite(width) && width >= 12 && width <= 10000)
  )
    return null;
  if (
    height != null &&
    !(typeof height === 'number' && Number.isFinite(height) && height >= 10 && height <= 10000)
  )
    return null;
  const w = width || 56;
  const h = height || 18;
  const pad = 2;
  const pts = data.points;
  const xy = pts.map((p, i) => {
    const x = pts.length === 1 ? w / 2 : pad + ((w - pad * 2) * i) / (pts.length - 1);
    const y = pad + (h - pad * 2) * (1 - p.winrate / 100);
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  });
  const line = xy.map((c) => c[0] + ',' + c[1]).join(' ');
  const last = xy[xy.length - 1];
  // DH1614-KC14: цвет по итогу серии и текстовая альтернатива.
  const sparkCol = data.winrate < 50 ? '#f87171' : '#7fb2e5';
  const sparkWord =
    data.battles % 10 === 1 && data.battles % 100 !== 11
      ? 'бой'
      : data.battles % 10 >= 2 &&
          data.battles % 10 <= 4 &&
          !(data.battles % 100 >= 12 && data.battles % 100 <= 14)
        ? 'боя'
        : 'боёв';
  const sparkLabel =
    'Спарклайн винрейта сессии: ' +
    data.winrate.toFixed(2).replace('.', ',') /* DH0906D16-ZU01 хвостовой ноль сотых */ +
    '% за ' +
    fmtCountRu(data.battles) +
    (data.unknownBattles > 0
      ? ' ' +
        (data.battles % 10 === 1 && data.battles % 100 !== 11 ? 'известный' : 'известных') +
        ' '
      : ' ') /* DH1106D16-ZBL01 прилагательное по числу */ +
    sparkWord +
    (data.unknownBattles > 0
      ? ' из ' +
        fmtCountRu(data.totalBattles) +
        ' ' +
        (data.totalBattles % 10 === 1 && data.totalBattles % 100 !== 11 ? 'боя' : 'боёв') +
        ' сессии (неизвестен исход ' +
        fmtCountRu(data.unknownBattles) +
        ' ' +
        (data.unknownBattles % 10 === 1 && data.unknownBattles % 100 !== 11 ? 'боя' : 'боёв') +
        ')'
      : '') /* ПDH0929D16-ZZ05 знаменатель назван известной частью */ +
    (data.points.length < data.battles
      ? ', показаны последние ' + fmtCountRu(data.points.length)
      : '') +
    ', пунктир — 50%'; // П24AS-LE15
  const poly =
    xy.length >= 2
      ? '<polyline points="' +
        line +
        '" fill="none" stroke="' +
        sparkCol +
        '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>'
      : '';
  return {
    data: data,
    svg:
      '<svg class="w-spark-svg" width="' +
      w +
      '" height="' +
      h +
      '" viewBox="0 0 ' +
      w +
      ' ' +
      h +
      '" role="img" aria-label="' +
      sparkLabel +
      '">' +
      '<line x1="' +
      pad +
      '" y1="' +
      h / 2 +
      '" x2="' +
      (w - pad) +
      '" y2="' +
      h / 2 +
      '" stroke="rgba(154,167,181,.35)" stroke-width="1" stroke-dasharray="2 2"/>' +
      poly +
      '<circle cx="' +
      last[0] +
      '" cy="' +
      last[1] +
      '" r="2" fill="' +
      sparkCol +
      '"><title>' +
      sparkLabel +
      '</title></circle></svg>',
  };
}

// ---------- п.20: клик по цифре → вид ---------- Карта: винрейт/бои/серия → «Сессия», урон → «Сессия по
// танкам», выживаемость → «Карьера». Цель выключена — запасной вид; уже в целевом виде — следующий
// осмысленный (сессия ↔ танки), а не мёртвый клик.
// LG13: каждая строка конструктора ведёт в осмысленный вид.
const GOTO_MAP = Object.assign(
  { winrate: ['session', 'tanks', 'career'], battles: ['session', 'career'] },
  { sessionBattles: ['session', 'tanks'], streak: ['session', 'tanks'] },
  { damage: ['tanks', 'session', 'career'], survival: ['career', 'main'] },
  { accuracy: ['career', 'session'], frags: ['session', 'career'] },
  { xp: ['career', 'session'], spotted: ['session', 'career'] },
  { lifetime: ['career', 'main'], battleDamage: ['post', 'session'] },
  { battleAssist: ['post', 'session'], battleBlocked: ['post', 'session'] },
);
function gotoViewFor(key, current, settings) {
  // ПФАЗ230: только собственный ключ карты — 'toString'/'__proto__' наследуются от Object.prototype и
  // роняли for..of.
  // П28LS28-LV04: ключ строки и текущий вид нормализуются (регистр/пробелы
  // синка), camelCase-ключи карты находятся без потери регистра.
  const normKey = typeof key === 'string' ? key.trim().toLowerCase() : '';
  const mapKey = Object.keys(GOTO_MAP).find((k) => k.toLowerCase() === normKey);
  const chain = mapKey ? GOTO_MAP[mapKey] : null;
  if (!chain) return null;
  const cur = typeof current === 'string' ? current.trim().toLowerCase() : current;
  // ПАQ230: все виды выключены — клик никуда не прыгает, а не в фолбэк-main только для цепочек, где main
  // есть.
  const enabled = realEnabledViews(settings);
  if (!enabled.length) return null;
  for (const v of chain) {
    if (v !== cur && enabled.indexOf(v) >= 0) return v;
  }
  return null;
}
// Клик против перетаскивания: движение меньше порога и быстро — клик.
function isClickGesture(down, up) {
  down = pick(down, ['x', 'y', 't', 'button', 'pointerId']);
  up = pick(up, ['x', 'y', 't', 'button', 'pointerId']);
  if (!down || !up) return false;
  // DG14-230: правый/средний клик — не жест клика по цифре.
  // LG19: button:'0' из синка — левый клик.
  const leftBtn = (v) =>
    v === undefined ||
    v === 0 ||
    v === 0n ||
    (typeof v === 'string' &&
      /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim()) &&
      Number(v.trim().replace(',', '.')) ===
        0); /* DH2239D16-ZJW07 */ /* DH2106D16-ZIP13 */ /* DH1806D16-ZGE03 */
  if (!leftBtn(down.button) || !leftBtn(up.button)) return false;
  // HJ06-230: down/up разных указателей (мультитач) — не один клик.
  const pidZIP = (v) =>
    v === undefined
      ? undefined
      : typeof v === 'bigint' && v <= 9007199254740991n && v >= -9007199254740991n
        ? Number(v)
        : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
          ? Number(v.trim().replace(',', '.'))
          : v; /* DH2106D16-ZIP13 pointerId числом и строкой — один указатель */
  if (
    down.pointerId !== undefined &&
    up.pointerId !== undefined &&
    pidZIP(down.pointerId) !== pidZIP(up.pointerId)
  )
    return false;
  // ПВИД229: NaN-координаты/время и отрицательная длительность — не клик.
  const coordZIP = (v) =>
    typeof v === 'number'
      ? v
      : typeof v === 'bigint' && v <= 9007199254740991n && v >= -9007199254740991n
        ? Number(v)
        : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim())
          ? Number(v.trim().replace(',', '.'))
          : NaN; /* DH2106D16-ZIP13 координаты/время десятичным каноном */
  const vals = [down.x, down.y, up.x, up.y, down.t, up.t].map(coordZIP);
  if (!vals.every((v) => Number.isFinite(v))) return false;
  const dx = vals[2] - vals[0];
  const dy = vals[3] - vals[1];
  if (Math.hypot(dx, dy) >= 4) return false; // П28JY-KJ06: единый порог жеста — клик строго ниже drag (4px)
  const dt = vals[5] - vals[4]; /* DH2106D16-ZIP13 */
  if (dt < 0 || dt > 600) return false;
  return true;
}

// п.21: текст статистики — widget-stats-text.js (ratchet).
const { buildStatsText, fmtPctNum } = require('./widget-stats-text.js').createWidgetStatsText({
  strictCount,
  strictPct,
  strictNonNeg,
  pluralRu,
  pick,
});

function pluralRu(n, one, few, many) {
  // П23J-AZ: дробное — «1,5 боя», отрицательное по модулю, bool/мусор — many.
  if (typeof n !== 'number' || !Number.isFinite(n)) return many;
  if (!Number.isInteger(n)) return few;
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

module.exports = {
  SNAP_THRESHOLD: SNAP_THRESHOLD,
  SNAP_MARGIN: SNAP_MARGIN,
  snapToWorkAreaEdges: snapToWorkAreaEdges,
  WIDGET_VIEWS: WIDGET_VIEWS,
  normalizeViewsEnabled: normalizeViewsEnabled,
  enabledWidgetViews: enabledWidgetViews,
  nextWidgetView: nextWidgetView,
  HOVER_DIM_MIN: HOVER_DIM_MIN,
  HOVER_DIM_MAX: HOVER_DIM_MAX,
  HOVER_DIM_DEFAULT: HOVER_DIM_DEFAULT,
  clampHoverDimLevel: clampHoverDimLevel,
  hoverDimOpacity: hoverDimOpacity,
  dailyGoalView: dailyGoalView,
  SPARK_MIN_BATTLES: SPARK_MIN_BATTLES,
  SPARK_MAX_POINTS: SPARK_MAX_POINTS,
  sparklineData: sparklineData,
  sparklineSvg: sparklineSvg,
  gotoViewFor: gotoViewFor,
  isClickGesture: isClickGesture,
  buildStatsText: buildStatsText,
};
