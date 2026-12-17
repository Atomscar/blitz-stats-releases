// session-state-redaction.js — Blitz Stats 2.3.0: общие строгие хелперы и п.159 редакция
// скриншота только сплошным чёрным прямоугольником (геометрия/превью/пиксели), вынесены
// дословно из session-state-screenshot.js (591 строка) ради лимита ≤560/600, без изменения
// поведения; родитель реэкспортирует API (===). Файлами и canvas владеет main/renderer;
// здесь только решения, проверяемые известными значениями. ПСЕС230: строгое число — только
// настоящий конечный number. Number(v) превращал null/'' в 0 (epoch: файл «expired» и
// удалялся, наблюдение ставило lastAt=0), true в 1 (confidence мгновенно 1.0), а строку '1'
// в счётчик подтверждений. Мусор — null, не выдуманный 0.
function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function countOrZero(v, max) {
  const n = num(v);
  // ПAR230: счётчик выше легитимного максимума (999 из битого store) — коррупция, не «уже
  // подтверждено»: сброс в 0, а не мгновенный прыжок.
  return n != null && Number.isInteger(n) && n > 0 && (max == null || n <= max) ? n : 0;
}
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
// FC13: бросающий getter — битое поле (undefined), не throw.
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));
// KJ-230 (KJ11): бросающий getter length — null, не throw.
function arrayLen(arr) {
  try {
    const n = arr.length;
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}
// ID08-230: бросающий getter элемента массива — пропуск элемента, не throw
// (transitions/rects/files из битого store/IPC).
function safeArrayItems(arr, cap) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  const len = arrayLen(arr);
  if (len == null) return out;
  // KX11-230: cap 2.5 — не больше 2; NaN/отрицательный — 0, не всё.
  const limit =
    cap == null || cap === Infinity
      ? len
      : Number.isFinite(cap)
        ? Math.min(len, Math.max(0, Math.floor(cap)))
        : 0;
  for (let i = 0; i < limit; i++) {
    const v = safeGet(arr, i);
    if (v !== undefined) out.push(v);
  }
  return out;
}
// ---------- п.159: редакция только чёрным прямоугольником ----------
// Никаких blur/pixelate/полупрозрачности: размытие обратимо и честно
// не защищает ник. Единственный стиль — сплошной #000.
const REDACTION_FILL = '#000000';
const REDACTION_MIN_REL = 0.002; // мельче — случайный клик, не редакция
// Прямоугольник в относительных координатах 0–1: {x,y,w,h} или {x1,y1,x2,y2} (углы в любом
// порядке). Выход за кадр обрезается, вырожденный — null с причиной через redactionPlan.
function normalizeRedactionRect(rectIn) {
  if (!isObj(rectIn)) return null;
  const rect = {
    x: safeGet(rectIn, 'x'),
    y: safeGet(rectIn, 'y'),
    w: safeGet(rectIn, 'w'),
    h: safeGet(rectIn, 'h'),
    x1: safeGet(rectIn, 'x1'),
    y1: safeGet(rectIn, 'y1'),
    x2: safeGet(rectIn, 'x2'),
    y2: safeGet(rectIn, 'y2'),
  };
  // LO11-230: обе формы сразу (x/y/w/h и углы) — конфликт, не
  // тихий приоритет углов: редакция не того региона опаснее отказа.
  const hasXY =
    num(rect.x) != null || num(rect.y) != null || num(rect.w) != null || num(rect.h) != null;
  const hasCorners =
    num(rect.x1) != null || num(rect.y1) != null || num(rect.x2) != null || num(rect.y2) != null;
  if (hasXY && hasCorners) return null;
  let x, y, w, h;
  if (
    num(rect.x1) != null &&
    num(rect.x2) != null &&
    num(rect.y1) != null &&
    num(rect.y2) != null
  ) {
    x = Math.min(num(rect.x1), num(rect.x2));
    y = Math.min(num(rect.y1), num(rect.y2));
    w = Math.abs(num(rect.x2) - num(rect.x1));
    h = Math.abs(num(rect.y2) - num(rect.y1));
  } else if (
    num(rect.x) != null &&
    num(rect.y) != null &&
    num(rect.w) != null &&
    num(rect.h) != null
  ) {
    x = num(rect.x);
    y = num(rect.y);
    w = num(rect.w);
    h = num(rect.h);
    if (w < 0) {
      x += w;
      w = -w;
    }
    if (h < 0) {
      y += h;
      h = -h;
    }
  } else return null;
  const x2 = clamp01(x + w);
  const y2 = clamp01(y + h);
  x = clamp01(x);
  y = clamp01(y);
  w = x2 - x;
  h = y2 - y;
  if (w < REDACTION_MIN_REL || h < REDACTION_MIN_REL) return null;
  // ПJK-230 (JK14/JK15): округление до 6 знаков — только наружу (начало floor, конец ceil в
  // микроединицах): r6 к ближайшему сдвигала край внутрь и на 100000px открывала пиксель ника.
  // Эпсилон 1e-9 микроединицы гасит float-ошибку точных 6-значных значений
  // (0.4*1e6=400000.00000000006), не настоящие края.
  const EPS = 1e-9;
  const xMicro = Math.floor(x * 1e6 + EPS);
  const yMicro = Math.floor(y * 1e6 + EPS);
  const x2Micro = Math.ceil(x2 * 1e6 - EPS);
  const y2Micro = Math.ceil(y2 * 1e6 - EPS);
  return {
    x: xMicro / 1e6,
    y: yMicro / 1e6,
    w: (x2Micro - xMicro) / 1e6,
    h: (y2Micro - yMicro) / 1e6,
  };
}
function rectToPixels(rect, width, height) {
  // Округление наружу (floor начала, ceil конца): чёрный обязан накрыть область целиком, а не
  // оставить полпикселя ника.
  const x = Math.floor(rect.x * width);
  const y = Math.floor(rect.y * height);
  const x2 = Math.ceil((rect.x + rect.w) * width - 1e-9);
  const y2 = Math.ceil((rect.y + rect.h) * height - 1e-9);
  return { x: x, y: y, w: Math.min(width, x2) - x, h: Math.min(height, y2) - y };
}
// План редакции + данные превью: renderer рисует preview.rectsPx поверх уменьшенной копии тем же
// #000 — что видит, то и сохранится.
function redactionPlan(frame, rects, opts) {
  // FU15: бросающие getter'ы frame/opts — битые поля, не throw.
  const o = isObj(opts)
    ? { style: safeGet(opts, 'style'), previewWidth: safeGet(opts, 'previewWidth') }
    : {};
  if (o.style != null && o.style !== 'black-rect') {
    return { ok: false, reason: 'only-solid-black', fill: REDACTION_FILL, rectsPx: [] };
  }
  const width = Math.floor(num(safeGet(frame, 'width')) || 0);
  const height = Math.floor(num(safeGet(frame, 'height')) || 0);
  // ПФАЗ230: кадр выше 100000px по стороне невозможен; 1e308 давал coverageRatio NaN (covered и
  // width*height оба Infinity).
  if (width <= 0 || height <= 0 || width > 100000 || height > 100000)
    return { ok: false, reason: 'bad-frame', fill: REDACTION_FILL, rectsPx: [] };
  // ПСЕС230: не-массив (один rect-объект) — отказ, а не ok с нулём чёрного: вызывающий сохранил
  // бы скриншот с открытым ником.
  if (!Array.isArray(rects)) {
    return { ok: false, reason: 'rects-not-array', fill: REDACTION_FILL, rectsPx: [] };
  }
  const rel = [];
  let rejected = 0;
  // DQ-F17-230: кап числа rects — 100k прямоугольников не строят 100k rectsPx; лишние честно в
  // rejected.
  const cappedRects = safeArrayItems(rects, 1000);
  // KS23-230: нечитаемая длина Proxy-rects — потерянные rects честно
  // в rejected (>=1), а не 0 при исчезнувшем прямоугольнике.
  const rectsLen = arrayLen(rects);
  rejected += rectsLen == null ? 1 : Math.max(0, rectsLen - cappedRects.length);
  for (const r of cappedRects) {
    const n = normalizeRedactionRect(r);
    if (n) rel.push(n);
    else rejected += 1;
  }
  const rectsPx = rel.map((r) => rectToPixels(r, width, height));
  const covered = rectsPx.reduce((sum, r) => sum + r.w * r.h, 0);
  // ПСЕС230: превью капится 4096 по обеим сторонам (1e9 не аллоцируем).
  let previewWidth = Math.min(4096, Math.max(1, Math.floor(num(o.previewWidth) || width)));
  let previewHeight = Math.max(1, Math.round((previewWidth * height) / width));
  if (previewHeight > 4096) {
    previewWidth = Math.max(1, Math.floor((previewWidth * 4096) / previewHeight));
    previewHeight = 4096;
  }
  // ПAZ230 (AZ01, приватность): ноль принятых rects — не ok: план с нулём чёрного вызывающий
  // сохранил бы как «редакция применена» с открытым ником. Форма плана та же, ok:false + причина.
  const plan = {
    // KX09-230: rejected>0 — план неполон, ok:true врёт вызывающему.
    ok: rel.length > 0 && rejected === 0,
    fill: REDACTION_FILL,
    style: 'black-rect',
    frame: { width: width, height: height },
    rectsRel: rel,
    rectsPx: rectsPx,
    rejected: rejected,
    // Доля кадра под чёрным; пересечения считаются дважды — это верхняя оценка, честно помечена
    // полем coverageIsUpperBound.
    coverageRatio: Math.min(1, +(covered / (width * height)).toFixed(6)), // ПСЕС230: дубли не дают 200%
    coverageIsUpperBound: true,
    preview: {
      width: previewWidth,
      height: previewHeight,
      fill: REDACTION_FILL,
      rectsPx: rel.map((r) => rectToPixels(r, previewWidth, previewHeight)),
    },
  };
  if (rel.length === 0) plan.reason = 'no-rects';
  else if (rejected > 0) plan.reason = 'rects-rejected';
  return plan;
}
// Применение к RGBA-буферу (Uint8ClampedArray/Buffer): копия, вход не мутируется; альфа — 255,
// иначе «чёрный» просвечивал бы при экспорте.
function applyBlackRectsToRgba(data, width, height, rectsPx) {
  const w = Math.floor(num(width) || 0);
  const h = Math.floor(num(height) || 0);
  // ПAR230: строка/объект с length — не пиксели: раньше давали пустой массив вместо честного
  // null. ПAZ230 (AZ02): ArrayBuffer.isView пропускал DataView (нет slice/subarray — throw) и
  // BigInt-массивы (копия в Uint8ClampedArray бросает): принимаем только байтовые массивы (Buffer
  // — подкласс Uint8Array) и plain Array чисел.
  const isPixels =
    Array.isArray(data) || data instanceof Uint8Array || data instanceof Uint8ClampedArray;
  // KS23-230: длина через arrayLen — Proxy с бросающим getter'ом
  // length даёт null (fail-closed), а не throw.
  let dataLen = null;
  if (isPixels) {
    if (Array.isArray(data)) dataLen = arrayLen(data);
    else {
      try {
        dataLen = data.length;
      } catch {
        dataLen = null;
      }
    }
  }
  if (!isPixels || w <= 0 || h <= 0 || dataLen == null || dataLen < w * h * 4) {
    return null;
  }
  if (Array.isArray(data)) {
    for (let i = 0; i < w * h * 4; i++) {
      // LO11-230: plain-array пиксели — конечные 0..255; NaN/
      // Infinity/-5/999 не фабрикуются в пиксели clamp'ом.
      const px = safeGet(data, i);
      if (num(px) == null || px < 0 || px > 255) return null;
    }
  }
  // ПСЕС230: не-массив rects (кроме null/undefined = «прямоугольников нет») — отказ null, а не
  // молчаливая незакрытая копия кадра.
  if (rectsPx != null && !Array.isArray(rectsPx)) return null;
  // ПET5-230 (ET19): тот же cap 1000, что redactionPlan. KJ-230: нечитаемый length — null, не
  // незакрытая копия кадра.
  if (Array.isArray(rectsPx) && (arrayLen(rectsPx) == null || arrayLen(rectsPx) > 1000))
    return null;
  let out;
  try {
    out = new Uint8ClampedArray(
      data.subarray ? data.subarray(0, w * h * 4) : data.slice(0, w * h * 4),
    );
  } catch {
    return null; // KS23-230: Proxy slice/subarray бросает — отказ, не throw
  }
  // KX10-230: union интервалов по строкам — 1000 накладок не красят
  // один пиксель 1000 раз (бюджет = площадь кадра, не сумма rects).
  const rows = new Map();
  for (const r of safeArrayItems(rectsPx)) {
    // П25BU-NV07: битый элемент списка — отказ null целиком, как
    // не-массив: незакрытая копия кадра за редакцию не выдаётся.
    if (!isObj(r)) return null;
    let rx = num(safeGet(r, 'x'));
    let ry = num(safeGet(r, 'y'));
    let rw = num(safeGet(r, 'w'));
    let rh = num(safeGet(r, 'h'));
    if (rx == null || ry == null || rw == null || rh == null) return null;
    if (rw === 0 || rh === 0) continue; // FU14: нулевая площадь не красит пиксель
    if (rw < 0) {
      rx += rw;
      rw = -rw;
    }
    if (rh < 0) {
      ry += rh;
      rh = -rh;
    }
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(w, Math.floor(rx) + Math.ceil(rw) + (Number.isInteger(rx) ? 0 : 1));
    const y1 = Math.min(h, Math.floor(ry) + Math.ceil(rh) + (Number.isInteger(ry) ? 0 : 1));
    for (let y = y0; y < y1; y++) {
      const list = rows.get(y);
      if (list) list.push([x0, x1]);
      else rows.set(y, [[x0, x1]]);
    }
  }
  for (const [y, list] of rows) {
    list.sort((a, b) => a[0] - b[0]);
    let [cur0, cur1] = list[0];
    const paint = (a, b) => {
      out.fill(0, (y * w + a) * 4, (y * w + b) * 4);
      for (let x = a; x < b; x++) out[(y * w + x) * 4 + 3] = 255;
    };
    for (let k = 1; k < list.length; k++) {
      if (list[k][0] <= cur1) cur1 = Math.max(cur1, list[k][1]);
      else {
        paint(cur0, cur1);
        [cur0, cur1] = list[k];
      }
    }
    paint(cur0, cur1);
  }
  return out;
}

module.exports = {
  num,
  countOrZero,
  isObj,
  safeGet,
  clamp01,
  arrayLen,
  safeArrayItems,
  REDACTION_FILL,
  normalizeRedactionRect,
  redactionPlan,
  applyBlackRectsToRgba,
};
