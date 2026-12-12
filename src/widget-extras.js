// Blitz Stats 2.2.7, пакет 4б (п.15–21): чистые функции семи улучшений
// виджета — snap к краям, цикл включённых видов, цель дня, спарклайн,
// клик по цифре, текст статистики для копирования, приглушение.
// Без Electron и сети: всё юнит-тестируется (tools/widget-extras.test.cjs).

// ПВИД229: строгие цифры. Счётчик — целое неотрицательное, процент —
// 0–100, урон — неотрицательный; невозможное = null («—»/пропуск),
// не кламп и не выдуманный ноль. Строка/bool — не цифра.
const COUNT_MAX = 1000000000; // ПАQ230: счётчик больше миллиарда — не счётчик
function strictCount(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= COUNT_MAX ? v : null;
}
function strictPct(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
}
function strictNonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}
function finiteOr(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

// ---------- п.16: snap к краям/углам workArea ----------
// Порог и отступ совпадают с существующей сеткой 9 точек (28px порог
// сетки, отступ 12px), чтобы край и угол сетки не спорили: snap к краю
// ставит плашку ровно туда же, куда поставил бы угол сетки.
const SNAP_THRESHOLD = 16;
const SNAP_MARGIN = 12;
function snapToWorkAreaEdges(pos, size, wa, threshold) {
  // ПВИД229: NaN/Infinity в позиции, размере, workArea или пороге не
  // уходят координатой окну: позиция падает на левый верхний угол
  // workArea с отступом, порог — на дефолт.
  const t =
    typeof threshold === 'number' && Number.isFinite(threshold) && threshold >= 0
      ? Math.min(threshold, 64)
      : SNAP_THRESHOLD;
  const waX = finiteOr(wa && wa.x, 0);
  const waY = finiteOr(wa && wa.y, 0);
  const waW = Math.max(0, finiteOr(wa && wa.width, 0));
  const waH = Math.max(0, finiteOr(wa && wa.height, 0));
  const sizeW = Math.max(0, finiteOr(size && size.width, 0));
  const sizeH = Math.max(0, finiteOr(size && size.height, 0));
  const left = waX + SNAP_MARGIN;
  const right = waX + waW - sizeW - SNAP_MARGIN;
  const top = waY + SNAP_MARGIN;
  const bottom = waY + waH - sizeH - SNAP_MARGIN;
  let x = finiteOr(pos && pos.x, left);
  let y = finiteOr(pos && pos.y, top);
  let snappedX = false;
  let snappedY = false;
  // Ближайший край выигрывает; при равной близости — левый/верхний.
  // ПАQ230: окно шире/выше workArea — правый/нижний край уводит плашку
  // почти целиком за экран, к нему не прилипаем (левый/верхний можно).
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
  return { x: Math.round(x), y: Math.round(y), snappedX: snappedX, snappedY: snappedY };
}

// ---------- п.17: включённые виды и цикл ----------
// Порядок и подписи — как в рендерере (allViews). ПВ п.8б: «Основной»
// отключается как любой вид (кастомизация без форса), но последний
// включённый вид панель не даёт выключить, а все выключены — фолбэк
// на main в enabledWidgetViews, виджет никогда не пустой.
const WIDGET_VIEWS = [
  ['main', 'Основной'],
  ['session', 'Сессия'],
  ['career', 'Карьера'],
  ['mini', 'Минимум'],
  ['tanks', 'Сессия по танкам'],
  ['pre', 'До боя'],
  ['post', 'После боя'],
];
// ПАQ230: значение из синка строкой/числом ('false'/0) — выключено, а
// не «не false, значит включено»; массив/строка — список включённых
// видов; мусорное присутствующее значение вид не воскрешает. Нет
// значения вовсе (свежий профиль) — вид включён по умолчанию.
function viewEnabledValue(v) {
  if (v === true || v === 1) return true;
  if (typeof v === 'string' && ['true', '1'].includes(v.trim().toLowerCase())) return true;
  return false;
}
function normalizeViewsEnabled(v) {
  const out = {};
  if (v == null) {
    for (const [id] of WIDGET_VIEWS) out[id] = true;
    return out;
  }
  if (Array.isArray(v) || typeof v === 'string') {
    const list = Array.isArray(v) ? v : [v];
    for (const [id] of WIDGET_VIEWS) out[id] = list.includes(id);
    return out;
  }
  if (typeof v !== 'object') {
    for (const [id] of WIDGET_VIEWS) out[id] = false;
    return out;
  }
  for (const [id] of WIDGET_VIEWS) {
    out[id] = Object.hasOwn(v, id) ? viewEnabledValue(v[id]) : true; // ПВ п.8б
  }
  return out;
}
function realEnabledViews(settings) {
  const s = settings || {};
  const en = normalizeViewsEnabled(s.widgetViewsEnabled);
  return WIDGET_VIEWS.filter(([id]) => {
    if (!en[id]) return false;
    if (id === 'session' && s.widgetShowSession === false) return false;
    if (id === 'tanks' && s.widgetShowTank === false) return false;
    return true;
  }).map(([id]) => id);
}
function enabledWidgetViews(settings) {
  const list = realEnabledViews(settings);
  return list.length ? list : ['main']; // ПВ п.8б: все выключены — честный фолбэк, не ноль видов
}
function nextWidgetView(current, settings) {
  const views = enabledWidgetViews(settings);
  if (!views.length) return 'main';
  const i = views.indexOf(current);
  return views[(i + 1) % views.length];
}

// ---------- ПЧ: приглушение убрано ----------
// Приказ 12 Dec 08:44: приглушение плашки с ползунком яркости
// удалено. Яркость всегда полная, сохранённые старые значения
// игнорируются. Функции оставлены как честный no-op для старых
// вызовов/импортов: opacity всегда 1.
const HOVER_DIM_MIN = 0.45;
const HOVER_DIM_MAX = 0.9;
const HOVER_DIM_DEFAULT = 0.6;
function clampHoverDimLevel(v) {
  // ПАQ230: null/''/true/[] — мусор, а не 0/1: Number() превращал их
  // в минимум/максимум вместо дефолта.
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return HOVER_DIM_DEFAULT;
  return Math.min(HOVER_DIM_MAX, Math.max(HOVER_DIM_MIN, Math.round(n * 100) / 100));
}
function hoverDimOpacity() {
  return 1;
}

// ---------- п.18: прогресс дневной цели ----------
// Только реальные цифры dailyProgress(). Нет цели — null (виджет ничего
// не показывает и места не занимает). Цель по боям главнее: у неё есть
// честный прогресс X/Y; цель только по винрейту — текущий винрейт дня
// против цели, без боёв сегодня — честное «—».
function dailyGoalView(progress, goals) {
  const p = progress || {};
  const g = goals || {};
  // ПВИД229: цель — целое положительное число боёв / процент 0–100;
  // дробная цель 0.5 и цель 150% не цель, а битые настройки.
  const targetBattles = strictCount(g.targetBattles);
  const targetWinrate = strictPct(g.targetWinrate);
  if (targetBattles != null && targetBattles > 0) {
    // ПАQ230: невозможный прогресс (2,5 боя) — неизвестен, не выдуманный 0.
    if (p.battles !== undefined && strictCount(p.battles) == null) {
      return {
        kind: 'battles',
        battles: null,
        target: targetBattles,
        pct: null,
        done: false,
        label: '—/' + targetBattles,
        title:
          'Цель дня: — из ' + targetBattles + ' ' + pluralRu(targetBattles, 'боя', 'боёв', 'боёв'),
      };
    }
    const battles = strictCount(p.battles) || 0;
    const pct = Math.min(100, Math.round((100 * battles) / targetBattles));
    return {
      kind: 'battles',
      battles: battles,
      target: targetBattles,
      pct: pct,
      done: battles >= targetBattles,
      label: battles + '/' + targetBattles,
      title:
        'Цель дня: ' +
        battles +
        ' из ' +
        targetBattles +
        ' ' +
        pluralRu(targetBattles, 'боя', 'боёв', 'боёв') +
        ' (' +
        pct +
        '%)' +
        (battles >= targetBattles ? ' — выполнена ✓' : ''),
    };
  }
  if (targetWinrate != null && targetWinrate > 0) {
    // Винрейт дня вне 0–100 / NaN — неизвестен: честное «—», цель не закрыта.
    const wr = strictPct(p.winrate);
    const pct = wr == null ? null : Math.min(100, Math.round((100 * wr) / targetWinrate));
    return {
      kind: 'winrate',
      winrate: wr,
      target: targetWinrate,
      pct: pct,
      done: wr != null && wr >= targetWinrate,
      label: (wr == null ? '—' : fmtPctNum(wr)) + '/' + fmtPctNum(targetWinrate) + '%',
      title:
        'Цель дня по винрейту: ' +
        (wr == null
          ? 'сегодня боёв ещё не было'
          : fmtPctNum(wr) + '% из ' + fmtPctNum(targetWinrate) + '%') +
        (wr != null && wr >= targetWinrate ? ' — выполнена ✓' : ''),
    };
  }
  return null;
}

// ---------- п.19: спарклайн винрейта сессии ----------
// Точки — накопленный винрейт сессии после каждого реального боя из
// журнала (sessionBattles, win:boolean). ПГ: точка с первого боя,
// линия со второго (раньше до 5 боёв спарклайн молча отсутствовал —
// «нету графиков»); 0 боёв — null, выдуманной точки нет. Показываем
// последние 30 боёв, но значения — честный накопленный винрейт всей
// сессии на момент того боя.
const SPARK_MIN_BATTLES = 1;
const SPARK_MAX_POINTS = 30;
function sparklineData(battles) {
  const list = (Array.isArray(battles) ? battles : []).filter(
    (b) => b && typeof b.win === 'boolean',
  );
  if (list.length < SPARK_MIN_BATTLES) return null;
  let wins = 0;
  const all = list.map((b, i) => {
    if (b.win) wins++;
    return { n: i + 1, winrate: Math.round((10000 * wins) / (i + 1)) / 100 };
  });
  const points = all.slice(-SPARK_MAX_POINTS);
  return { points: points, battles: list.length, wins: wins, winrate: all[all.length - 1].winrate };
}
function sparklineSvg(battles, width, height) {
  const data = sparklineData(battles);
  if (!data) return null;
  // ПВИД229: явно заданные битые размеры — null, не SVG с минусами.
  // ПФАЗ230: размер выше 10000px невозможен для спарклайна; 1e308
  // переполнял координаты точек в Infinity внутри SVG-строки.
  // ПAA5-230: 5x5 — точка r=2 упиралась в край viewBox; слишком
  // маленький спарклайн честно не рисуем.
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
  const poly =
    xy.length >= 2
      ? '<polyline points="' +
        line +
        '" fill="none" stroke="#7fb2e5" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>'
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
      '" aria-hidden="true">' +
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
      '" r="2" fill="#7fb2e5"/></svg>',
  };
}

// ---------- п.20: клик по цифре → вид ----------
// Карта: винрейт/бои/серия → «Сессия», урон → «Сессия по танкам»,
// выживаемость → «Карьера». Цель выключена — запасной вид; уже в целевом
// виде — следующий осмысленный (сессия ↔ танки), а не мёртвый клик.
const GOTO_MAP = {
  winrate: ['session', 'tanks', 'career'],
  battles: ['session', 'career'],
  sessionBattles: ['session', 'tanks'],
  streak: ['session', 'tanks'],
  damage: ['tanks', 'session', 'career'],
  survival: ['career', 'main'],
};
function gotoViewFor(key, current, settings) {
  // ПФАЗ230: только собственный ключ карты — 'toString'/'__proto__'
  // наследуются от Object.prototype и роняли for..of.
  const chain = typeof key === 'string' && Object.hasOwn(GOTO_MAP, key) ? GOTO_MAP[key] : null;
  if (!chain) return null;
  // ПАQ230: все виды выключены — клик никуда не прыгает, а не в
  // фолбэк-main только для цепочек, где main есть.
  const enabled = realEnabledViews(settings);
  if (!enabled.length) return null;
  for (const v of chain) {
    if (v !== current && enabled.indexOf(v) >= 0) return v;
  }
  return null;
}
// Клик против перетаскивания: движение меньше порога и быстро — клик.
function isClickGesture(down, up) {
  if (!down || !up) return false;
  // ПВИД229: NaN-координаты/время и отрицательная длительность — не клик.
  const vals = [down.x, down.y, up.x, up.y, down.t, up.t];
  if (!vals.every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
  const dx = up.x - down.x;
  const dy = up.y - down.y;
  if (Math.hypot(dx, dy) > 5) return false;
  const dt = up.t - down.t;
  if (dt < 0 || dt > 600) return false;
  return true;
}

// ---------- п.21: статистика текстом для копирования ----------
// Только реальные цифры; неизвестное честно опускается, а не рисуется
// нулём. Формат — plain text для Discord/Telegram/форума.
function fmtNum(v) {
  const n = strictNonNeg(v);
  // ПАQ230: средний урон 1e21 — невозможное, опускается, не «1e+21».
  if (n == null || n > 10000000) return null;
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
function fmtCount(v) {
  const n = strictCount(v);
  return n != null ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : null;
}
function fmtPctNum(v) {
  const n = strictPct(v);
  if (n == null) return null;
  // ПЛОК1-230: 99,999% не округляется в «100%» — сотня только при ровно 100.
  // ПАQ230: ненулевой процент не округляется в «0» — честное «<0,01».
  const r = Math.round(n * 100) / 100;
  if (n > 0 && r === 0) return '<0,01';
  return String(r >= 100 && n < 100 ? 99.99 : r).replace('.', ',');
}
function fmtPct(v) {
  const s = fmtPctNum(v);
  return s == null ? null : s + '%';
}
// ПВИД229: ник одной строкой — перевод строки в нике не подделывает
// строки статистики в копируемом тексте.
function cleanTextLine(v, maxChars) {
  if (typeof v !== 'string') return '';
  let stripped = '';
  for (const ch of v) {
    const code = ch.codePointAt(0);
    // ПЛОК1-230: bidi/zero-width (U+202E, U+200B и родня) не уезжают
    // в буфер обмена — они переворачивают/прячут текст статистики.
    // ПАQ230: + C1, soft hyphen, U+2028/2029, U+206A–206F, U+180E.
    const invisible =
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2060 && code <= 0x2064) ||
      (code >= 0x2066 && code <= 0x206f) ||
      code === 0x00ad ||
      code === 0x180e ||
      code === 0xfeff ||
      code === 0x061c;
    const lineBreak =
      code < 32 ||
      code === 127 ||
      (code >= 0x80 && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029;
    stripped += lineBreak ? ' ' : invisible ? '' : ch;
  }
  // Обрезка по кодовым точкам: slice по UTF-16 резал суррогатную пару.
  return [...stripped.replace(/\s+/g, ' ').trim()].slice(0, maxChars).join('');
}
function cleanNick(v) {
  return cleanTextLine(v, 64);
}
function buildStatsText(input) {
  const d = input || {};
  const lines = [];
  const nick = cleanNick(d.nickname);
  lines.push('Blitz Stats' + (nick ? ' — ' + nick : ''));
  const c = d.career || null;
  if (c) {
    const parts = [];
    // ПАQ230: битый totalBattles не прячет валидный regularBattles.
    const totalCount = strictCount(c.totalBattles);
    const bCount = totalCount != null ? totalCount : strictCount(c.regularBattles);
    const b = fmtCount(bCount);
    if (b) parts.push(b + ' ' + pluralRu(bCount || 0, 'бой', 'боя', 'боёв'));
    const wr = fmtPct(c.winrate);
    if (wr) parts.push('винрейт ' + wr);
    const dmg = fmtNum(c.avgDamage);
    if (dmg) parts.push('ср. урон ' + dmg);
    if (parts.length) lines.push('Карьера: ' + parts.join(' · '));
  }
  const s = d.session || null;
  const sBattles = s ? strictCount(s.battles) : null;
  if (sBattles != null) {
    if (sBattles > 0) {
      const parts = [fmtCount(sBattles) + ' ' + pluralRu(sBattles, 'бой', 'боя', 'боёв')];
      const sWins = strictCount(s.wins);
      // Побед больше боёв не бывает: битый счётчик опускается.
      if (sWins != null && sWins <= sBattles)
        parts.push(sWins + ' ' + pluralRu(sWins, 'выигрыш', 'выигрыша', 'выигрышей'));
      const wr = fmtPct(s.winrate);
      if (wr) parts.push('винрейт ' + wr);
      const dmg = fmtNum(s.avgDamage);
      if (dmg) parts.push('ср. урон ' + dmg);
      lines.push('Сессия: ' + parts.join(' · '));
    } else {
      lines.push('Сессия: боёв ещё не было');
    }
  }
  const streakN = d.streak ? strictCount(d.streak.n) : null;
  if (streakN != null && streakN > 0 && (d.streak.kind === 'W' || d.streak.kind === 'L')) {
    lines.push(
      'Серия: ' +
        fmtCount(streakN) +
        ' ' +
        (d.streak.kind === 'W'
          ? pluralRu(streakN, 'выигрыш', 'выигрыша', 'выигрышей')
          : pluralRu(streakN, 'поражение', 'поражения', 'поражений')) +
        ' подряд',
    );
  }
  // ПАQ230: подпись цели чистится как ник и режется по длине — bidi/
  // управляющие символы и простыня в буфер обмена не уезжают.
  const goalLabel = d.goal ? cleanTextLine(d.goal.label, 64) : '';
  if (goalLabel) {
    const pct = fmtPct(d.goal.pct);
    lines.push(
      'Цель дня: ' +
        goalLabel +
        (d.goal.done ? ' — выполнена ✓' : pct != null ? ' (' + pct + ')' : ''),
    );
  }
  return lines.join('\n');
}
function pluralRu(n, one, few, many) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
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
