// Blitz Stats 2.2.7, пакет 4б (п.15–21): чистые функции семи улучшений
// виджета — snap к краям, цикл включённых видов, цель дня, спарклайн,
// клик по цифре, текст статистики для копирования, приглушение.
// Без Electron и сети: всё юнит-тестируется (tools/widget-extras.test.cjs).
'use strict';

// ---------- п.16: snap к краям/углам workArea ----------
// Порог и отступ совпадают с существующей сеткой 9 точек (28px порог
// сетки, отступ 12px), чтобы край и угол сетки не спорили: snap к краю
// ставит плашку ровно туда же, куда поставил бы угол сетки.
const SNAP_THRESHOLD = 16;
const SNAP_MARGIN = 12;
function snapToWorkAreaEdges(pos, size, wa, threshold) {
  const t = typeof threshold === 'number' && threshold >= 0 ? threshold : SNAP_THRESHOLD;
  if (!pos || !size || !wa)
    return { x: pos ? pos.x : 0, y: pos ? pos.y : 0, snappedX: false, snappedY: false };
  const left = wa.x + SNAP_MARGIN;
  const right = wa.x + wa.width - size.width - SNAP_MARGIN;
  const top = wa.y + SNAP_MARGIN;
  const bottom = wa.y + wa.height - size.height - SNAP_MARGIN;
  let x = pos.x;
  let y = pos.y;
  let snappedX = false;
  let snappedY = false;
  // Ближайший край выигрывает; при равной близости — левый/верхний.
  if (Math.abs(x - left) <= t && Math.abs(x - left) <= Math.abs(x - right)) {
    x = left;
    snappedX = true;
  } else if (Math.abs(x - right) <= t) {
    x = right;
    snappedX = true;
  }
  if (Math.abs(y - top) <= t && Math.abs(y - top) <= Math.abs(y - bottom)) {
    y = top;
    snappedY = true;
  } else if (Math.abs(y - bottom) <= t) {
    y = bottom;
    snappedY = true;
  }
  return { x: Math.round(x), y: Math.round(y), snappedX: snappedX, snappedY: snappedY };
}

// ---------- п.17: включённые виды и цикл ----------
// Порядок и подписи — как в рендерере (allViews). «Основной» выключить
// нельзя: это дом виджета и точка возврата при скрытом текущем виде.
const WIDGET_VIEWS = [
  ['main', 'Основной'],
  ['session', 'Сессия'],
  ['career', 'Карьера'],
  ['mini', 'Минимум'],
  ['tanks', 'Сессия по танкам'],
  ['pre', 'До боя'],
  ['post', 'После боя'],
];
function normalizeViewsEnabled(v) {
  const out = {};
  for (const [id] of WIDGET_VIEWS)
    out[id] = id === 'main' ? true : !(v && typeof v === 'object' && v[id] === false);
  return out;
}
function enabledWidgetViews(settings) {
  const s = settings || {};
  const en = normalizeViewsEnabled(s.widgetViewsEnabled);
  return WIDGET_VIEWS.filter(([id]) => {
    if (!en[id]) return false;
    if (id === 'session' && s.widgetShowSession === false) return false;
    if (id === 'tanks' && s.widgetShowTank === false) return false;
    return true;
  }).map(([id]) => id);
}
function nextWidgetView(current, settings) {
  const views = enabledWidgetViews(settings);
  if (!views.length) return 'main';
  const i = views.indexOf(current);
  return views[(i + 1) % views.length];
}

// ---------- п.15: приглушение в покое ----------
// Дефолт ВЫКЛ (существующий пользователь не видит изменений). Уровень —
// яркость в покое 45–90%: ниже 45% цифры на светлой игре перестают
// читаться честно, выше 90% эффекта почти нет.
const HOVER_DIM_MIN = 0.45;
const HOVER_DIM_MAX = 0.9;
const HOVER_DIM_DEFAULT = 0.6;
function clampHoverDimLevel(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return HOVER_DIM_DEFAULT;
  return Math.min(HOVER_DIM_MAX, Math.max(HOVER_DIM_MIN, Math.round(n * 100) / 100));
}
// Яркость плашки прямо сейчас: 1 = полная. Приглушение снимается при
// наведении, открытой панели/меню и перетаскивании. Сквозной режим:
// мышь проходит сквозь плашку, hover дёргал бы яркость при каждом
// пролёте курсора — приглушение честно приостановлено (полная яркость).
function hoverDimOpacity(settings, state) {
  const s = settings || {};
  const st = state || {};
  if (s.widgetHoverDim !== true) return 1;
  if (s.widgetClickThrough === true) return 1;
  if (st.hover || st.panelOpen || st.menuOpen || st.dragging) return 1;
  return clampHoverDimLevel(s.widgetHoverDimLevel);
}

// ---------- п.18: прогресс дневной цели ----------
// Только реальные цифры dailyProgress(). Нет цели — null (виджет ничего
// не показывает и места не занимает). Цель по боям главнее: у неё есть
// честный прогресс X/Y; цель только по винрейту — текущий винрейт дня
// против цели, без боёв сегодня — честное «—».
function dailyGoalView(progress, goals) {
  const p = progress || {};
  const g = goals || {};
  const targetBattles = Number(g.targetBattles) || 0;
  const targetWinrate = Number(g.targetWinrate) || 0;
  if (targetBattles > 0) {
    const battles = Math.max(0, Number(p.battles) || 0);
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
        ' боёв (' +
        pct +
        '%)' +
        (battles >= targetBattles ? ' — выполнена ✓' : ''),
    };
  }
  if (targetWinrate > 0) {
    const wr = typeof p.winrate === 'number' ? p.winrate : null;
    const pct = wr == null ? 0 : Math.min(100, Math.round((100 * wr) / targetWinrate));
    return {
      kind: 'winrate',
      winrate: wr,
      target: targetWinrate,
      pct: pct,
      done: wr != null && wr >= targetWinrate,
      label: (wr == null ? '—' : String(wr).replace('.', ',')) + '/' + targetWinrate + '%',
      title:
        'Цель дня по винрейту: ' +
        (wr == null
          ? 'сегодня боёв ещё не было'
          : String(wr).replace('.', ',') + '% из ' + targetWinrate + '%') +
        (wr != null && wr >= targetWinrate ? ' — выполнена ✓' : ''),
    };
  }
  return null;
}

// ---------- п.19: спарклайн винрейта сессии ----------
// Точки — накопленный винрейт сессии после каждого реального боя из
// журнала (sessionBattles, win:boolean). Меньше 5 боёв — null: линия из
// 2–3 точек врёт о тренде. Показываем последние 30 боёв, но значения —
// честный накопленный винрейт всей сессии на момент того боя.
const SPARK_MIN_BATTLES = 5;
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
      '<polyline points="' +
      line +
      '" fill="none" stroke="#7fb2e5" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>' +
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
  const chain = GOTO_MAP[key];
  if (!chain) return null;
  const enabled = enabledWidgetViews(settings);
  for (const v of chain) {
    if (v !== current && enabled.indexOf(v) >= 0) return v;
  }
  return null;
}
// Клик против перетаскивания: движение меньше порога и быстро — клик.
function isClickGesture(down, up) {
  if (!down || !up) return false;
  const dx = up.x - down.x;
  const dy = up.y - down.y;
  if (Math.hypot(dx, dy) > 5) return false;
  if (typeof down.t === 'number' && typeof up.t === 'number' && up.t - down.t > 600) return false;
  return true;
}

// ---------- п.21: статистика текстом для копирования ----------
// Только реальные цифры; неизвестное честно опускается, а не рисуется
// нулём. Формат — plain text для Discord/Telegram/форума.
function fmtNum(v) {
  return typeof v === 'number' && Number.isFinite(v)
    ? String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
    : null;
}
function fmtPct(v) {
  return typeof v === 'number' && Number.isFinite(v)
    ? String(Math.round(v * 100) / 100).replace('.', ',') + '%'
    : null;
}
function buildStatsText(input) {
  const d = input || {};
  const lines = [];
  const nick = d.nickname ? String(d.nickname) : '';
  lines.push('Blitz Stats' + (nick ? ' — ' + nick : ''));
  const c = d.career || null;
  if (c) {
    const parts = [];
    const b = fmtNum(c.totalBattles != null ? c.totalBattles : c.regularBattles);
    if (b) parts.push(b + ' боёв');
    const wr = fmtPct(c.winrate);
    if (wr) parts.push('винрейт ' + wr);
    const dmg = fmtNum(c.avgDamage);
    if (dmg) parts.push('ср. урон ' + dmg);
    if (parts.length) lines.push('Карьера: ' + parts.join(' · '));
  }
  const s = d.session || null;
  if (s && typeof s.battles === 'number') {
    if (s.battles > 0) {
      const parts = [s.battles + ' ' + pluralRu(s.battles, 'бой', 'боя', 'боёв')];
      if (typeof s.wins === 'number') parts.push(s.wins + ' побед');
      const wr = fmtPct(s.winrate);
      if (wr) parts.push('винрейт ' + wr);
      const dmg = fmtNum(s.avgDamage);
      if (dmg) parts.push('ср. урон ' + dmg);
      lines.push('Сессия: ' + parts.join(' · '));
    } else {
      lines.push('Сессия: боёв ещё не было');
    }
  }
  if (d.streak && d.streak.n > 0) {
    lines.push(
      'Серия: ' + d.streak.n + ' ' + (d.streak.kind === 'W' ? 'побед' : 'поражений') + ' подряд',
    );
  }
  if (d.goal)
    lines.push(
      'Цель дня: ' + d.goal.label + (d.goal.done ? ' — выполнена ✓' : ' (' + d.goal.pct + '%)'),
    );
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
