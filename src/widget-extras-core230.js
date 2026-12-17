// widget-extras-core230.js — 2.3.0 headroom-распил widget-extras.js
// (599 -> <=560): строгие снимки sg/pick и п.17 (включённые виды и
// цикл видов) вынесены дословно, без изменения поведения.
// API widget-extras прежний: он реэкспортирует WIDGET_VIEWS/
// normalizeViewsEnabled/enabledWidgetViews/nextWidgetView отсюда (===);
// realEnabledViews — внутренняя, для gotoViewFor родителя.
// HF03-230: бросающий геттер входа = отсутствующее значение, не throw.
const sg = (o, k) => {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
};
const pick = (o, ks) => {
  const r = {};
  for (const k of ks) r[k] = sg(o, k);
  return r;
};

// ---------- п.17: включённые виды и цикл ---------- Порядок и подписи — как в рендерере (allViews). ПВ
// п.8б: «Основной» отключается как любой вид (кастомизация без форса), но последний включённый вид панель
// не даёт выключить, а все выключены — фолбэк на main в enabledWidgetViews, виджет никогда не пустой.
// EH13-230: экспортируемый список видов заморожен (как layout/reliability).
const WIDGET_VIEWS = Object.freeze(
  [
    ['main', 'Основной'],
    ['session', 'Сессия'],
    ['career', 'Карьера'],
    ['mini', 'Минимум'],
    ['tanks', 'Сессия по танкам'],
    ['pre', 'До боя'],
    ['post', 'После боя'],
  ].map((pair) => Object.freeze(pair)),
);
// ПАQ230: значение из синка строкой/числом ('false'/0) — выключено, а не «не false, значит включено»;
// массив/строка — список включённых видов; мусорное присутствующее значение вид не воскрешает. Нет значения
// вовсе (свежий профиль) — вид включён по умолчанию.
function viewEnabledValue(v) {
  if (v === true || v === 1 || v === 1n) return true; // KS07-230: bigint 1n = включено
  // CT20-230: legacy 'yes'/'on' — включённый вид.
  // П28KH28-KP08: единый словарь string-bool продукта, как попап IJ14.
  if (
    typeof v === 'string' &&
    ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
      v.trim().toLowerCase(),
    )
  )
    return true;
  return false;
}
function normalizeViewsEnabled(v) {
  const out = {};
  if (v == null) {
    for (const [id] of WIDGET_VIEWS) out[id] = true;
    return out;
  }
  // KS06-230: Map из синка — та же карта id->флаг, что объект; Set —
  // список включённых видов, как массив. Игнор воскрешал все виды.
  if (v instanceof Map) {
    // ПLY3-230: ключи Map с регистром/пробелами — те же id видов.
    const byId = {};
    try {
      for (const [k, val] of v) {
        if (typeof k !== 'string') continue;
        const id = k.trim().toLowerCase();
        if (WIDGET_VIEWS.some(([wid]) => wid === id)) byId[id] = val;
      }
    } catch (e) {
      // Бросающая Map — как отсутствие значений: виды включены.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    for (const [id] of WIDGET_VIEWS)
      out[id] = Object.hasOwn(byId, id) ? viewEnabledValue(byId[id]) : true;
    return out;
  }
  // ZDN01: скалярная строка-bool ('true'/'yes'/'false'/'0') — все виды
  // вкл/выкл, как обещает FM08, а не список из одного неизвестного id.
  if (
    typeof v === 'string' &&
    [
      'true',
      '1',
      'yes',
      'y',
      'on',
      'enabled',
      'да',
      'вкл',
      'включено',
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
    ].includes(v.trim().toLowerCase())
  ) {
    const on = viewEnabledValue(v);
    for (const [id] of WIDGET_VIEWS) out[id] = on;
    return out;
  }
  if (Array.isArray(v) || typeof v === 'string' || v instanceof Set) {
    // DG13-230: строка из синка 'main,session' — список видов, а не один неизвестный id, выключающий всё.
    const list = [];
    let srcArr;
    if (v instanceof Set) {
      try {
        srcArr = [...v].slice(0, 1000);
      } catch {
        srcArr = [];
      }
    } else srcArr = Array.isArray(v) ? v : [v];
    const srcLen = Math.min(srcArr.length, 1000);
    for (let i = 0; i < srcLen && list.length < 1000; i++) {
      const x = sg(srcArr, String(i)); // IS11
      if (typeof x === 'string') {
        // KS14-230: длинная строка из синка — кап + push в цикле;
        // spread split'а ронял RangeError на сотнях тысяч токенов.
        for (const part of x.slice(0, 65536).split(/[\s,;|]+/)) {
          // ПLY3-230: id из синка с регистром/пробелами — тот же вид.
          if (part) list.push(part.trim().toLowerCase());
          if (list.length >= 1000) break;
        }
      } else if (x !== undefined) list.push(x);
    }
    for (const [id] of WIDGET_VIEWS) out[id] = list.includes(id);
    return out;
  }
  if (typeof v !== 'object') {
    // DH1126-FM08: скаляр true/1/'true' = все виды включены (как
    // viewEnabledValue), false/0/мусор = все выключены.
    const on = viewEnabledValue(v);
    for (const [id] of WIDGET_VIEWS) out[id] = on;
    return out;
  }
  // ПLY3-230: ключи объекта с регистром/пробелами ({Main:false})
  // — те же id видов, а не воскрешение всех видов включёнными.
  let keys = [];
  try {
    keys = Object.getOwnPropertyNames(v);
  } catch {
    keys = [];
  }
  const keyById = {};
  for (const k of keys) {
    const id = k.trim().toLowerCase();
    if (WIDGET_VIEWS.some(([wid]) => wid === id)) keyById[id] = k; // DH1126-FM08: дубли регистра — последний побеждает, как в Map
  }
  for (const [id] of WIDGET_VIEWS) {
    // IS10/12-230: бросающий trap/getter = как отсутствие поля (включён).
    if (!Object.hasOwn(keyById, id)) {
      out[id] = true;
      continue;
    }
    let val;
    let threw = false;
    try {
      val = v[keyById[id]];
    } catch {
      threw = true;
    }
    out[id] = threw ? true : viewEnabledValue(val);
  }
  return out;
}
function realEnabledViews(settings) {
  const s = pick(settings, ['widgetViewsEnabled', 'widgetShowSession', 'widgetShowTank']);
  const en = normalizeViewsEnabled(s.widgetViewsEnabled);
  return WIDGET_VIEWS.filter(([id]) => {
    if (!en[id]) return false;
    // ПBO7-230: legacy-флаги строкой 'false' из синка выключают вид. JQ02-230: null из синка — отсутствие
    // значения, не «выключено». KS24-230: не-скалярный мусор ([]/{}) из
    // синка — тоже отсутствие, а не выключение вида.
    const legacyOff = (val) =>
      val != null &&
      ['boolean', 'number', 'string', 'bigint'].includes(typeof val) &&
      !viewEnabledValue(val);
    if (id === 'session' && legacyOff(s.widgetShowSession)) return false;
    if (id === 'tanks' && legacyOff(s.widgetShowTank)) return false;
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
  const cur = typeof current === 'string' ? current.trim().toLowerCase() : current;
  const i = views.indexOf(cur);
  if (i >= 0) return views[(i + 1) % views.length];
  // ПLY4-230: текущий вид отключён — следующий включённый после его
  // позиции в полном порядке видов, а не прыжок в main.
  const pos = WIDGET_VIEWS.findIndex(([id]) => id === cur);
  if (pos < 0) return views[0];
  for (let step = 1; step <= WIDGET_VIEWS.length; step++) {
    const cand = WIDGET_VIEWS[(pos + step) % WIDGET_VIEWS.length][0];
    if (views.includes(cand)) return cand;
  }
  return views[0];
}

module.exports = {
  sg,
  pick,
  WIDGET_VIEWS,
  normalizeViewsEnabled,
  realEnabledViews,
  enabledWidgetViews,
  nextWidgetView,
};
