// Blitz Stats 2.3.0 (П10, п.159/162/176) — чистое ядро без Electron/IO:
// автомат состояний сессии с гистерезисом, редакция скриншота только
// сплошным чёрным прямоугольником (геометрия/превью/пиксели) и политика
// ротации скриншотов (кап/срок/«удалить все»). Файлами и canvas владеет
// main/renderer; здесь только решения, проверяемые известными значениями.

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------- п.176: автомат состояний сессии ----------
// Состояния: hangar (ангар) / loading (загрузка) / countdown / battle
// (бой) / dead (смерть) / results (результаты) / unknown.
// Гистерезис: новое состояние подтверждается N подряд наблюдений
// (по умолчанию 2) либо одним наблюдением с уверенностью >= 0.9;
// слабый сигнал (< 0.5) и устаревшие наблюдения игнорируются — экран
// не дёргается от одного шумного кадра OCR.
const SESSION_STATES = Object.freeze([
  'hangar',
  'loading',
  'countdown',
  'battle',
  'dead',
  'results',
  'unknown',
]);
// Разрешённые переходы; из unknown — в любое. Неразрешённый прыжок
// (например hangar -> dead) не запрещён навсегда, но требует на 2
// подтверждения больше: реальный экран мог быть пропущен опросом.
const SESSION_EDGES = Object.freeze({
  hangar: Object.freeze(['loading', 'results']),
  loading: Object.freeze(['countdown', 'battle', 'hangar']),
  countdown: Object.freeze(['battle', 'hangar']),
  battle: Object.freeze(['dead', 'results', 'hangar']),
  dead: Object.freeze(['results', 'hangar', 'battle']),
  results: Object.freeze(['hangar', 'loading']),
  unknown: SESSION_STATES,
});
const SESSION_CONFIRMATIONS = 2;
const SESSION_INSTANT_CONFIDENCE = 0.9;
const SESSION_MIN_CONFIDENCE = 0.5;
const SESSION_UNKNOWN_CONFIRMATIONS = 3;
const SESSION_TRANSITIONS_CAP = 50;

function createSessionState(nowMs) {
  return {
    state: 'unknown',
    since: num(nowMs),
    candidate: null,
    candidateCount: 0,
    unknownCount: 0,
    lastAt: null,
    battleStartedAt: null,
    transitions: [],
  };
}

function requiredConfirmations(from, to, confidence) {
  if (confidence >= SESSION_INSTANT_CONFIDENCE) return 1;
  const edges = SESSION_EDGES[from] || [];
  return edges.includes(to) ? SESSION_CONFIRMATIONS : SESSION_CONFIRMATIONS + 2;
}

// observation: { screen, confidence, at } — screen из SESSION_STATES
// (кроме unknown: нераспознанный кадр — screen null/'unknown').
// Возвращает НОВОЕ состояние; вход не мутируется.
function stepSession(prev, observation) {
  const s = isObj(prev) && SESSION_STATES.includes(prev.state) ? prev : createSessionState();
  const o = isObj(observation) ? observation : {};
  const at = num(o.at);
  const base = Object.assign({}, s, { transitions: (s.transitions || []).slice() });
  if (at != null && s.lastAt != null && at <= s.lastAt) {
    return Object.assign(base, { ignored: 'stale-observation' });
  }
  if (at != null) base.lastAt = at;
  const screen = SESSION_STATES.includes(o.screen) ? o.screen : 'unknown';
  const confidence = num(o.confidence) == null ? 0 : clamp01(num(o.confidence));
  if (screen === 'unknown' || confidence < SESSION_MIN_CONFIDENCE) {
    base.unknownCount = (s.unknownCount || 0) + 1;
    base.candidate = null;
    base.candidateCount = 0;
    if (base.unknownCount >= SESSION_UNKNOWN_CONFIRMATIONS && s.state !== 'unknown') {
      return commitTransition(base, 'unknown', at, 'screen-lost');
    }
    return Object.assign(base, { ignored: 'weak-observation' });
  }
  base.unknownCount = 0;
  if (screen === s.state) {
    base.candidate = null;
    base.candidateCount = 0;
    return base;
  }
  const count = s.candidate === screen ? (s.candidateCount || 0) + 1 : 1;
  base.candidate = screen;
  base.candidateCount = count;
  if (count >= requiredConfirmations(s.state, screen, confidence)) {
    return commitTransition(base, screen, at, 'confirmed');
  }
  return base;
}

function commitTransition(base, to, at, reason) {
  const from = base.state;
  base.state = to;
  base.since = at;
  base.candidate = null;
  base.candidateCount = 0;
  base.unknownCount = 0;
  if (to === 'battle' && from !== 'dead') base.battleStartedAt = at;
  if (to === 'hangar' || to === 'loading') base.battleStartedAt = null;
  base.transitions = base.transitions
    .concat([{ from: from, to: to, at: at, reason: reason }])
    .slice(-SESSION_TRANSITIONS_CAP);
  delete base.ignored;
  return base;
}

// ---------- п.159: редакция только чёрным прямоугольником ----------
// Никаких blur/pixelate/полупрозрачности: размытие обратимо и честно
// не защищает ник. Единственный стиль — сплошной #000.
const REDACTION_FILL = '#000000';
const REDACTION_MIN_REL = 0.002; // мельче — случайный клик, не редакция

// Прямоугольник в относительных координатах 0–1: {x,y,w,h} или
// {x1,y1,x2,y2} (углы в любом порядке). Выход за кадр обрезается,
// вырожденный — null с причиной через redactionPlan.
function normalizeRedactionRect(rect) {
  if (!isObj(rect)) return null;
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
  const r6 = (v) => +v.toFixed(6); // без float-хвостов в превью/тестах
  return { x: r6(x), y: r6(y), w: r6(w), h: r6(h) };
}

function rectToPixels(rect, width, height) {
  // Округление наружу (floor начала, ceil конца): чёрный обязан
  // накрыть область целиком, а не оставить полпикселя ника.
  const x = Math.floor(rect.x * width);
  const y = Math.floor(rect.y * height);
  const x2 = Math.ceil((rect.x + rect.w) * width - 1e-9);
  const y2 = Math.ceil((rect.y + rect.h) * height - 1e-9);
  return { x: x, y: y, w: Math.min(width, x2) - x, h: Math.min(height, y2) - y };
}

// План редакции + данные превью: renderer рисует preview.rectsPx
// поверх уменьшенной копии тем же #000 — что видит, то и сохранится.
function redactionPlan(frame, rects, opts) {
  const o = isObj(opts) ? opts : {};
  if (o.style != null && o.style !== 'black-rect') {
    return { ok: false, reason: 'only-solid-black', fill: REDACTION_FILL, rectsPx: [] };
  }
  const width = Math.floor(num(frame?.width) || 0);
  const height = Math.floor(num(frame?.height) || 0);
  if (width <= 0 || height <= 0)
    return { ok: false, reason: 'bad-frame', fill: REDACTION_FILL, rectsPx: [] };
  const rel = [];
  let rejected = 0;
  for (const r of Array.isArray(rects) ? rects : []) {
    const n = normalizeRedactionRect(r);
    if (n) rel.push(n);
    else rejected += 1;
  }
  const rectsPx = rel.map((r) => rectToPixels(r, width, height));
  const covered = rectsPx.reduce((sum, r) => sum + r.w * r.h, 0);
  const previewWidth = Math.max(1, Math.floor(num(o.previewWidth) || width));
  const previewHeight = Math.max(1, Math.round((previewWidth * height) / width));
  return {
    ok: true,
    fill: REDACTION_FILL,
    style: 'black-rect',
    frame: { width: width, height: height },
    rectsRel: rel,
    rectsPx: rectsPx,
    rejected: rejected,
    // Доля кадра под чёрным; пересечения считаются дважды — это
    // верхняя оценка, честно помечена полем coverageIsUpperBound.
    coverageRatio: +(covered / (width * height)).toFixed(6),
    coverageIsUpperBound: true,
    preview: {
      width: previewWidth,
      height: previewHeight,
      fill: REDACTION_FILL,
      rectsPx: rel.map((r) => rectToPixels(r, previewWidth, previewHeight)),
    },
  };
}

// Применение к RGBA-буферу (Uint8ClampedArray/Buffer): копия, вход не
// мутируется; альфа — 255, иначе «чёрный» просвечивал бы при экспорте.
function applyBlackRectsToRgba(data, width, height, rectsPx) {
  const w = Math.floor(num(width) || 0);
  const h = Math.floor(num(height) || 0);
  if (!data || typeof data.length !== 'number' || w <= 0 || h <= 0 || data.length < w * h * 4) {
    return null;
  }
  const out = new Uint8ClampedArray(data.subarray ? data.subarray(0, w * h * 4) : data);
  for (const r of Array.isArray(rectsPx) ? rectsPx : []) {
    const x0 = Math.max(0, Math.floor(num(r.x) || 0));
    const y0 = Math.max(0, Math.floor(num(r.y) || 0));
    const x1 = Math.min(w, x0 + Math.max(0, Math.floor(num(r.w) || 0)));
    const y1 = Math.min(h, y0 + Math.max(0, Math.floor(num(r.h) || 0)));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4;
        out[i] = 0;
        out[i + 1] = 0;
        out[i + 2] = 0;
        out[i + 3] = 255;
      }
    }
  }
  return out;
}

// ---------- п.162: ротация скриншотов (чистая политика) ----------
// Локально, по умолчанию неделя; кап по количеству и объёму; pinned
// (закреплённые пользователем) ротация не трогает. «Удалить все» —
// отдельный план и только с явным подтверждением.
const SCREENSHOT_RETENTION_DAYS = 7;
const SCREENSHOT_MAX_COUNT = 100;
const SCREENSHOT_MAX_BYTES = 200 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

function fileTimeMs(f) {
  if (!isObj(f)) return null;
  if (num(f.at) != null) return num(f.at);
  const t = f.atIso ? Date.parse(f.atIso) : NaN;
  return Number.isFinite(t) ? t : null;
}

// files: [{name|path, at|atIso, sizeBytes, pinned}] -> {keep, remove}
// remove: [{file, reason: 'expired'|'over-count'|'over-bytes'}].
// Файл без времени не удаляется по сроку (нельзя доказать возраст),
// но честно помечается в keep reason 'unknown-age' и считается в капах.
function screenshotRotationPlan(files, nowMs, opts) {
  const o = isObj(opts) ? opts : {};
  const now = num(nowMs) != null ? num(nowMs) : Date.now();
  const retentionMs =
    (num(o.retentionDays) != null ? Math.max(0, num(o.retentionDays)) : SCREENSHOT_RETENTION_DAYS) *
    DAY_MS;
  const maxCount =
    num(o.maxCount) != null ? Math.max(0, Math.floor(num(o.maxCount))) : SCREENSHOT_MAX_COUNT;
  const maxBytes = num(o.maxBytes) != null ? Math.max(0, num(o.maxBytes)) : SCREENSHOT_MAX_BYTES;
  const list = (Array.isArray(files) ? files : []).filter(isObj);
  // Новые первыми; при равном времени — по имени, детерминированно.
  const sorted = list.slice().sort((a, b) => {
    const ta = fileTimeMs(a);
    const tb = fileTimeMs(b);
    if (ta != null && tb != null && ta !== tb) return tb - ta;
    if (ta == null && tb != null) return 1;
    if (ta != null && tb == null) return -1;
    return String(a.name || a.path || '').localeCompare(String(b.name || b.path || ''));
  });
  const keep = [];
  const remove = [];
  let keptBytes = 0;
  let keptCount = 0;
  for (const f of sorted) {
    if (f.pinned === true) {
      keep.push({ file: f, reason: 'pinned' });
      continue;
    }
    const at = fileTimeMs(f);
    const size = Math.max(0, num(f.sizeBytes) || 0);
    if (at != null && now - at > retentionMs) {
      remove.push({ file: f, reason: 'expired' });
    } else if (keptCount >= maxCount) {
      remove.push({ file: f, reason: 'over-count' });
    } else if (keptBytes + size > maxBytes && keptCount > 0) {
      // Один файл больше капа целиком не удаляем по объёму: иначе
      // свежий единственный скриншот исчезал бы сразу после записи.
      remove.push({ file: f, reason: 'over-bytes' });
    } else {
      keep.push({ file: f, reason: at == null ? 'unknown-age' : 'within-retention' });
      keptCount += 1;
      keptBytes += size;
    }
  }
  return {
    keep: keep,
    remove: remove,
    keptCount: keptCount,
    keptBytes: keptBytes,
    retentionDays: retentionMs / DAY_MS,
    maxCount: maxCount,
    maxBytes: maxBytes,
  };
}

// «Удалить все»: включая pinned — но только с confirmed:true от UI
// (подтверждение пользователя), иначе план пустой и ok:false.
function screenshotDeleteAllPlan(files, opts) {
  const o = isObj(opts) ? opts : {};
  const list = (Array.isArray(files) ? files : []).filter(isObj);
  if (o.confirmed !== true) {
    return { ok: false, reason: 'confirmation-required', remove: [], count: 0 };
  }
  return {
    ok: true,
    reason: 'delete-all',
    remove: list.map((f) => ({ file: f, reason: 'delete-all' })),
    count: list.length,
  };
}

module.exports = {
  SESSION_STATES: SESSION_STATES,
  SESSION_EDGES: SESSION_EDGES,
  SESSION_CONFIRMATIONS: SESSION_CONFIRMATIONS,
  SESSION_INSTANT_CONFIDENCE: SESSION_INSTANT_CONFIDENCE,
  SESSION_MIN_CONFIDENCE: SESSION_MIN_CONFIDENCE,
  createSessionState: createSessionState,
  stepSession: stepSession,
  REDACTION_FILL: REDACTION_FILL,
  normalizeRedactionRect: normalizeRedactionRect,
  redactionPlan: redactionPlan,
  applyBlackRectsToRgba: applyBlackRectsToRgba,
  SCREENSHOT_RETENTION_DAYS: SCREENSHOT_RETENTION_DAYS,
  SCREENSHOT_MAX_COUNT: SCREENSHOT_MAX_COUNT,
  SCREENSHOT_MAX_BYTES: SCREENSHOT_MAX_BYTES,
  screenshotRotationPlan: screenshotRotationPlan,
  screenshotDeleteAllPlan: screenshotDeleteAllPlan,
};
