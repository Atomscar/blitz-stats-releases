// ocr-scout-core.js — ядро OCR-скаута (headroom-распил
// ocr-scout.js 595 строк ради запаса ≤560, 13 Dec 2026): safeGet,
// параметры OCR, относительные ROI/letterbox/contentRect,
// проверка aspect кадра, ROI в пиксели и относительная геометрия
// ростера дословно из ocr-scout.js, без изменения поведения и
// семантики IL. Родитель реэкспортирует публичную часть прежним
// API и в прежнем порядке (===).
const { strictNum } = require('./strict-num230.js');
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    return undefined;
  }
}
// Предобработка/параметры OCR (№2): ники — одна строка латиницы/цифр,
// поэтому PSM single-line и белый список символов честнее полного
// словаря: меньше мусорных букв в никах. Применяет main.js через
// worker.setParameters; здесь только контракт, чтобы тестировалось.
const OCR_PARAMS = {
  tessedit_pageseg_mode: '7', // одна текстовая строка
  tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-[]',
  preserve_interword_spaces: '0',
};
// ---------- 2.3.0 (П10, п.161): ROI только относительные 0–1 ----------
// ROI задаётся долями кадра окна игры, никогда пикселями: смена
// разрешения не сдвигает области. Letterbox (чёрные полосы при
// несовпадении aspect) учитывается явно: относительные координаты
// отсчитываются от игровой картинки внутри кадра, а не от полос.
const ROI_EPS = 1e-9;
const ROI_MIN_REL = 0.005;
function validateRelativeRoi(roi) {
  if (!roi || typeof roi !== 'object' || Array.isArray(roi))
    return { ok: false, reason: 'roi-not-object' };
  const vals = ['x', 'y', 'w', 'h'].map((k) => strictNum(safeGet(roi, k))); // IP19-230
  if (vals.some((v) => v == null)) return { ok: false, reason: 'roi-not-finite' };
  const [x, y, w, h] = vals;
  if (x < -ROI_EPS || y < -ROI_EPS || x > 1 || y > 1)
    return { ok: false, reason: 'roi-origin-outside-frame' };
  if (w < ROI_MIN_REL || h < ROI_MIN_REL) return { ok: false, reason: 'roi-too-small' };
  if (x + w > 1 + ROI_EPS || y + h > 1 + ROI_EPS)
    return { ok: false, reason: 'roi-overflows-frame' };
  return {
    ok: true,
    roi: {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
      w: Math.min(1, w),
      h: Math.min(1, h),
    },
  };
}
// Игровая картинка внутри кадра при целевом aspect (по умолчанию
// 16/9): полосы сверху/снизу (pillarbox — по бокам) не входят в ROI.
function contentRect(frameWidth, frameHeight, targetAspect) {
  const wIn = strictNum(frameWidth);
  const hIn = strictNum(frameHeight);
  const W = wIn != null && wIn > 0 ? Math.floor(wIn) : 0;
  const H = hIn != null && hIn > 0 ? Math.floor(hIn) : 0;
  if (targetAspect != null && !(strictNum(targetAspect) > 0)) return null; // GH05 NaN aspect — null
  const aspectIn = strictNum(targetAspect);
  const aspect = aspectIn != null && aspectIn > 0 ? aspectIn : 16 / 9;
  if (W <= 0 || H <= 0 || W > 16384 || H > 16384) return null; // IP14-230 кап кадра
  if (aspect < 0.1 || aspect > 10) return null;
  const frameAspect = W / H;
  if (Math.abs(frameAspect - aspect) < 1e-9)
    return { x: 0, y: 0, w: W, h: H, letterbox: 'none', barPx: 0 };
  if (frameAspect > aspect) {
    const w = Math.floor(H * aspect);
    if (w <= 0) return null;
    return {
      x: Math.floor((W - w) / 2),
      y: 0,
      w: w,
      h: H,
      letterbox: 'pillarbox',
      barPx: Math.floor((W - w) / 2),
    };
  }
  const h = Math.floor(W / aspect);
  if (h <= 0) return null;
  return {
    x: 0,
    y: Math.floor((H - h) / 2),
    w: W,
    h: h,
    letterbox: 'letterbox',
    barPx: Math.floor((H - h) / 2),
  };
}
// Проверка кадра: aspect в допуске от ожидаемого либо честный
// letterbox-план; кадр уже 5:4/выше 32:9 для ростера не годится (ZM02).
function validateFrameAspect(frameWidth, frameHeight, opts) {
  const W = strictNum(frameWidth);
  const H = strictNum(frameHeight);
  if (W == null || H == null || !(W > 0) || !(H > 0))
    return { ok: false, reason: 'bad-frame-size' };
  // KJ-230 (KJ19): бросающие getter'ы opts — битые поля, не throw.
  // KX13-230: явно заданный мусорный expectedAspect/tolerance — отказ,
  // не тихий дефолт 16/9 с ok:true.
  const expectedRaw = safeGet(opts, 'expectedAspect');
  const expectedIn = strictNum(expectedRaw);
  if (expectedRaw != null && (expectedIn == null || !(expectedIn > 0)))
    return { ok: false, reason: 'bad-expected-aspect' };
  const expected = expectedIn != null ? expectedIn : 16 / 9;
  const toleranceRaw = safeGet(opts, 'tolerance');
  const toleranceIn = strictNum(toleranceRaw);
  if (toleranceRaw != null && (toleranceIn == null || toleranceIn < 0))
    return { ok: false, reason: 'bad-tolerance' };
  const tolerance = toleranceIn != null ? Math.min(toleranceIn, 0.1) : 0.02;
  const aspect = W / H;
  const content = contentRect(W, H, expected);
  const within = Math.abs(aspect - expected) / expected <= tolerance;
  // ПAP-230: ожидаемый aspect вне правдоподобного диапазона окна игры
  // или вырожденная картинка (h=0 при aspect=10000) — не ok.
  const expectedPlausible =
    expected >= 5 / 4 - ROI_EPS &&
    expected <= 3.6 /* ZM02 реальные панели 5:4 и 32:9 (5120x1440=3.556) */;
  const contentOk = !!content && content.w > 0 && content.h > 0;
  const plausible =
    aspect >= 5 / 4 - ROI_EPS && aspect <= 3.6 /* ZM02 */ && expectedPlausible && contentOk;
  return {
    ok: plausible,
    aspect: +aspect.toFixed(6),
    expectedAspect: +expected.toFixed(6),
    matchesExpected: within,
    letterbox: within ? 'none' : content ? content.letterbox : 'none',
    barPx: within ? 0 : content ? content.barPx : 0,
    content: content,
    reason: plausible
      ? within
        ? 'aspect совпадает с ожидаемым'
        : 'кадр с полосами: ROI отсчитывается от игровой картинки'
      : 'aspect кадра вне правдоподобного диапазона окна игры',
  };
}
// Относительный ROI -> пиксели внутри contentRect (letterbox-aware).
// Невалидный ROI/кадр — null, пиксели не выдумываются.
function roiToPixels(roi, frameWidth, frameHeight, opts) {
  const v = validateRelativeRoi(roi);
  if (!v.ok) return null;
  const targetAspect = safeGet(opts, 'targetAspect'); // JR03: одно чтение
  if (targetAspect != null && !(strictNum(targetAspect) > 0)) return null;
  const content = contentRect(frameWidth, frameHeight, targetAspect);
  if (!content || content.w <= 0 || content.h <= 0) return null;
  if (content.w > 16384 || content.h > 16384) return null; // GH06 кадр выше капа ячейки OCR
  // FR02-230: кадр вне правдоподобного диапазона validateFrameAspect
  // (10000x10) не даёт пикселей ROI. Явный targetAspect вне стандартного
  // диапазона (квадрат 1:1) допустим, если кадр близок к нему.
  const frameAspect = strictNum(frameWidth) / strictNum(frameHeight);
  const expected = targetAspect != null ? strictNum(targetAspect) : 16 / 9;
  const plausibleFrame =
    (frameAspect >= 5 / 4 - ROI_EPS && frameAspect <= 3.6) /* ZM02 */ ||
    (targetAspect != null && frameAspect >= expected / 2 && frameAspect <= expected * 2);
  if (!plausibleFrame) return null;
  const r = v.roi;
  // ПAP-230/FR01-230: округление не выводит ROI за кадр и не даёт 0×0:
  // валидный ROI у правого/нижнего края остаётся 1px внутри картинки.
  const x = Math.min(content.x + Math.round(r.x * content.w), content.x + content.w - 1);
  const y = Math.min(content.y + Math.round(r.y * content.h), content.y + content.h - 1);
  const w = Math.max(1, Math.min(Math.round(r.w * content.w), content.x + content.w - x));
  const h = Math.max(1, Math.min(Math.round(r.h * content.h), content.y + content.h - y));
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}
// Ростер в относительных координатах — единственный источник
// геометрии; rosterGeometry ниже только масштабирует её в пиксели.
function rosterGeometryRelative(compact) {
  const rows = [];
  const top = compact === true ? 0.22 : 0.18; // IP18-230: только true
  const bottom = compact === true ? 0.78 : 0.82;
  for (let i = 0; i < 7; i++) {
    const y = top + ((bottom - top) * i) / 7;
    const h = (bottom - top) / 7;
    rows.push({
      index: i,
      left: { x: 0.02, y: y, w: 0.44, h: h },
      right: { x: 0.54, y: y, w: 0.44, h: h },
    });
  }
  return rows;
}
Object.freeze(OCR_PARAMS);
module.exports = {
  safeGet: safeGet,
  OCR_PARAMS: OCR_PARAMS,
  validateRelativeRoi: validateRelativeRoi,
  contentRect: contentRect,
  validateFrameAspect: validateFrameAspect,
  roiToPixels: roiToPixels,
  rosterGeometryRelative: rosterGeometryRelative,
};
