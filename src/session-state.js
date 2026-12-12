// Blitz Stats 2.3.0 (П10, п.159/162/176) — чистое ядро без Electron/IO:
// автомат состояний сессии с гистерезисом, редакция скриншота только
// сплошным чёрным прямоугольником (геометрия/превью/пиксели) и политика
// ротации скриншотов (кап/срок/«удалить все»). Файлами и canvas владеет
// main/renderer; здесь только решения, проверяемые известными значениями.

// ПСЕС230: строгое число — только настоящий конечный number.
// Number(v) превращал null/'' в 0 (epoch: файл «expired» и удалялся,
// наблюдение ставило lastAt=0), true в 1 (confidence мгновенно 1.0),
// а строку '1' в счётчик подтверждений. Мусор — null, не выдуманный 0.
function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function countOrZero(v, max) {
  const n = num(v);
  // ПAR230: счётчик выше легитимного максимума (999 из битого store) —
  // коррупция, не «уже подтверждено»: сброс в 0, а не мгновенный прыжок.
  return n != null && Number.isInteger(n) && n > 0 && (max == null || n <= max) ? n : 0;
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
  hangar: Object.freeze(['loading', 'countdown', 'battle', 'results']), // ПJ-СЕС230: loading/countdown транзиентны, опрос мог их пропустить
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
// ПAZ230 (AZ03): наблюдение дальше +5 мин от настенных часов — битое
// (сбой часов/OCR): принятое, оно ставило lastAt в будущее и все
// реальные наблюдения дальше отбрасывались как stale навсегда.
const SESSION_FUTURE_WINDOW_MS = 5 * 60 * 1000;

function createSessionState(nowMs) {
  return {
    state: 'unknown',
    since: num(nowMs),
    candidate: null,
    candidateCount: 0,
    unknownCount: 0,
    lastAt: null,
    battleStartedAt: null,
    battleEndedAt: null,
    lastBattleDurationMs: null,
    transitions: [],
  };
}

function requiredConfirmations(from, to, confidence) {
  const edges = SESSION_EDGES[from] || [];
  // ПСЕС230: нелегальный прыжок сначала платит +2 подтверждения —
  // высокая уверенность первого кадра его не обходит.
  if (!edges.includes(to)) return SESSION_CONFIRMATIONS + 2;
  if (confidence >= SESSION_INSTANT_CONFIDENCE) return 1;
  return SESSION_CONFIRMATIONS;
}

// observation: { screen, confidence, at } — screen из SESSION_STATES
// (кроме unknown: нераспознанный кадр — screen null/'unknown').
// Возвращает НОВОЕ состояние; вход не мутируется.
function stepSession(prev, observation) {
  const s = isObj(prev) && SESSION_STATES.includes(prev.state) ? prev : createSessionState();
  const o = isObj(observation) ? observation : {};
  const at = num(o.at);
  const futureLimit = Date.now() + SESSION_FUTURE_WINDOW_MS;
  // Время из далёкого будущего в prev (отравленный store) — не факт:
  // иначе автомат навсегда в stale. Честный null, не выдуманное время.
  const saneTime = (v) => {
    const n = num(v);
    return n != null && n <= futureLimit ? n : null;
  };
  // ПAZ230 (AZ05): base — белый список полей автомата, а не spread
  // prev: произвольные поля битого/старого store (в т.ч. секреты) не
  // протекают в новое состояние, которое wiring персистит.
  const base = {
    state: s.state,
    since: saneTime(s.since),
    candidate: SESSION_STATES.includes(s.candidate) ? s.candidate : null,
    // Битый store не воскрешает счётчики строкой/NaN.
    candidateCount: countOrZero(s.candidateCount, SESSION_CONFIRMATIONS + 1),
    unknownCount: countOrZero(s.unknownCount, SESSION_UNKNOWN_CONFIRMATIONS - 1),
    lastAt: saneTime(s.lastAt),
    battleStartedAt: saneTime(s.battleStartedAt),
    battleEndedAt: saneTime(s.battleEndedAt),
    lastBattleDurationMs:
      num(s.lastBattleDurationMs) != null && s.lastBattleDurationMs >= 0
        ? s.lastBattleDurationMs
        : null,
    transitions: (Array.isArray(s.transitions) ? s.transitions : [])
      .filter(isObj)
      .map((t) => ({
        from: SESSION_STATES.includes(t.from) ? t.from : 'unknown',
        to: SESSION_STATES.includes(t.to) ? t.to : 'unknown',
        at: saneTime(t.at),
        reason: typeof t.reason === 'string' ? t.reason : null,
      }))
      .slice(-SESSION_TRANSITIONS_CAP),
  };
  // ПAZ230 (AZ04): без конечного at наблюдение не засчитывается:
  // дубль одного кадра (повтор IPC/ретрай) иначе давал 2 подтверждения
  // гистерезиса и переход с since:null.
  if (at == null) {
    return Object.assign(base, { ignored: 'no-timestamp' });
  }
  // ПAZ230 (AZ03): будущее наблюдение игнорируем целиком, lastAt не
  // отравляем.
  if (at > futureLimit) {
    return Object.assign(base, { ignored: 'future-observation' });
  }
  if (base.lastAt != null && at <= base.lastAt) {
    return Object.assign(base, { ignored: 'stale-observation' });
  }
  base.lastAt = at;
  const screen = SESSION_STATES.includes(o.screen) ? o.screen : 'unknown';
  const confidence = num(o.confidence) == null ? 0 : clamp01(num(o.confidence));
  if (screen === 'unknown' || confidence < SESSION_MIN_CONFIDENCE) {
    // ПJ-СЕС230: явный unknown с высокой уверенностью (выход из игры —
    // main шлёт одно событие 0.95) переводит автомат сразу; слабые
    // кадры по-прежнему требуют SESSION_UNKNOWN_CONFIRMATIONS подряд.
    if (screen === 'unknown' && confidence >= SESSION_INSTANT_CONFIDENCE && s.state !== 'unknown') {
      return commitTransition(base, 'unknown', at, 'screen-lost');
    }
    base.unknownCount = base.unknownCount + 1;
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
  const count = base.candidate === screen ? base.candidateCount + 1 : 1;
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
  // ПAZ230 (AZ07): на results бой окончен — старт прошлого боя не
  // висит «растущей длительностью» на экране результатов; длительность
  // сохраняется отдельным полем. На dead старт сохраняем: бой ещё идёт
  // (режим с возрождением вернётся в battle тем же боем), на countdown
  // прошлый бой точно окончен, новый поставит свой старт.
  if (to === 'results' || to === 'countdown') {
    if (base.battleStartedAt != null && at != null && at >= base.battleStartedAt) {
      base.lastBattleDurationMs = at - base.battleStartedAt;
      base.battleEndedAt = at;
    }
    base.battleStartedAt = null;
  }
  if (to === 'hangar' || to === 'loading' || to === 'unknown') base.battleStartedAt = null;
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
  // ПФАЗ230: кадр выше 100000px по стороне невозможен; 1e308 давал
  // coverageRatio NaN (covered и width*height оба Infinity).
  if (width <= 0 || height <= 0 || width > 100000 || height > 100000)
    return { ok: false, reason: 'bad-frame', fill: REDACTION_FILL, rectsPx: [] };
  // ПСЕС230: не-массив (один rect-объект) — отказ, а не ok с нулём
  // чёрного: вызывающий сохранил бы скриншот с открытым ником.
  if (!Array.isArray(rects)) {
    return { ok: false, reason: 'rects-not-array', fill: REDACTION_FILL, rectsPx: [] };
  }
  const rel = [];
  let rejected = 0;
  for (const r of rects) {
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
  // ПAZ230 (AZ01, приватность): ноль принятых rects — не ok: план с
  // нулём чёрного вызывающий сохранил бы как «редакция применена» с
  // открытым ником. Форма плана та же, ok:false + причина.
  const plan = {
    ok: rel.length > 0,
    fill: REDACTION_FILL,
    style: 'black-rect',
    frame: { width: width, height: height },
    rectsRel: rel,
    rectsPx: rectsPx,
    rejected: rejected,
    // Доля кадра под чёрным; пересечения считаются дважды — это
    // верхняя оценка, честно помечена полем coverageIsUpperBound.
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
  return plan;
}

// Применение к RGBA-буферу (Uint8ClampedArray/Buffer): копия, вход не
// мутируется; альфа — 255, иначе «чёрный» просвечивал бы при экспорте.
function applyBlackRectsToRgba(data, width, height, rectsPx) {
  const w = Math.floor(num(width) || 0);
  const h = Math.floor(num(height) || 0);
  // ПAR230: строка/объект с length — не пиксели: раньше давали пустой
  // массив вместо честного null. ПAZ230 (AZ02): ArrayBuffer.isView
  // пропускал DataView (нет slice/subarray — throw) и BigInt-массивы
  // (копия в Uint8ClampedArray бросает): принимаем только байтовые
  // массивы (Buffer — подкласс Uint8Array) и plain Array чисел.
  const isPixels =
    Array.isArray(data) || data instanceof Uint8Array || data instanceof Uint8ClampedArray;
  if (!isPixels || w <= 0 || h <= 0 || data.length < w * h * 4) {
    return null;
  }
  if (Array.isArray(data)) {
    for (let i = 0; i < w * h * 4; i++) {
      if (typeof data[i] !== 'number') return null;
    }
  }
  // ПСЕС230: не-массив rects (кроме null/undefined = «прямоугольников
  // нет») — отказ null, а не молчаливая незакрытая копия кадра.
  if (rectsPx != null && !Array.isArray(rectsPx)) return null;
  const out = new Uint8ClampedArray(
    data.subarray ? data.subarray(0, w * h * 4) : data.slice(0, w * h * 4),
  );
  for (const r of Array.isArray(rectsPx) ? rectsPx : []) {
    if (!isObj(r)) continue;
    let rx = num(r.x);
    let ry = num(r.y);
    let rw = num(r.w);
    let rh = num(r.h);
    if (rx == null || ry == null || rw == null || rh == null) continue;
    if (rw < 0) {
      rx += rw;
      rw = -rw;
    }
    if (rh < 0) {
      ry += rh;
      rh = -rh;
    }
    // Конец считается от исходного span, а не от обрезанного начала:
    // x=-2,w=4 кроет 0..2, а не 0..4. Дробное начало — +1 охранный
    // пиксель справа/снизу: лишнее чёрное безопаснее полпикселя ника.
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(w, Math.floor(rx) + Math.ceil(rw) + (Number.isInteger(rx) ? 0 : 1));
    const y1 = Math.min(h, Math.floor(ry) + Math.ceil(rh) + (Number.isInteger(ry) ? 0 : 1));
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
  // ПAR230: atIso — только ISO-строка с реальной датой: число 2026
  // Date.parse превращал в 1 января 2026 и файл удалялся как expired.
  if (typeof f.atIso !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f.atIso);
  if (!m) return null;
  const d = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
  d.setUTCFullYear(+m[1]);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    return null;
  }
  const t = Date.parse(f.atIso);
  return Number.isFinite(t) ? t : null;
}

// ПФАЗ230: план не эхоит битый вход как есть (sizeBytes -Infinity,
// at 1e308): копия файла с честными полями, имя/путь сохранены для
// удаления, невозможные числа — null. ПAZ230 (AZ08): белый список
// полей — вложенные объекты не уезжают в план по ссылке (мутация
// плана мутировала вход, произвольные поля попадали в логи).
function cleanScreenshotFile(f) {
  const out = {};
  if (typeof f.name === 'string') out.name = f.name;
  if (typeof f.path === 'string') out.path = f.path;
  out.at = fileTimeMs(f);
  if (typeof f.atIso === 'string') out.atIso = f.atIso;
  const size = num(f.sizeBytes);
  out.sizeBytes = size != null && size >= 0 && size <= 1e12 ? Math.floor(size) : null;
  if (typeof f.pinned === 'boolean') out.pinned = f.pinned;
  return out;
}
function screenshotSize(f) {
  const size = num(f.sizeBytes);
  return size != null && size >= 0 && size <= 1e12 ? Math.floor(size) : 0;
}

// files: [{name|path, at|atIso, sizeBytes, pinned}] -> {keep, remove}
// remove: [{file, reason: 'expired'|'over-count'|'over-bytes'}].
// Файл без времени не удаляется по сроку (нельзя доказать возраст),
// но честно помечается в keep reason 'unknown-age' и считается в капах.
function screenshotRotationPlan(files, nowMs, opts) {
  const o = isObj(opts) ? opts : {};
  const now = num(nowMs) != null ? num(nowMs) : Date.now();
  // ПФАЗ230: опции вне разумных пределов — дефолт, не Infinity в
  // retentionDays и не кап 1e308 в плане.
  const retentionDays =
    num(o.retentionDays) != null && o.retentionDays >= 0 && o.retentionDays <= 36500
      ? o.retentionDays
      : SCREENSHOT_RETENTION_DAYS;
  const retentionMs = retentionDays * DAY_MS;
  const maxCount =
    num(o.maxCount) != null && o.maxCount >= 0 && o.maxCount <= 1000000
      ? Math.floor(o.maxCount)
      : SCREENSHOT_MAX_COUNT;
  const maxBytes =
    num(o.maxBytes) != null && o.maxBytes >= 0 && o.maxBytes <= 1e15
      ? o.maxBytes
      : SCREENSHOT_MAX_BYTES;
  // ПСЕС230: дубли одного файла (тот же объект/путь/имя) — одна
  // запись: иначе файл одновременно в keep и remove, план удалит
  // сохранённый. ПAZ230 (AZ06): записи сливаются, а не first-wins —
  // pinned второй записи того же path раньше молча выбрасывался и
  // закреплённый файл уходил в remove как expired. База — самая
  // свежая запись, pinned — если закреплена хоть одна.
  const byKey = new Map();
  for (const f of (Array.isArray(files) ? files : []).filter(isObj)) {
    const key = f.path || f.name || f;
    const prevRec = byKey.get(key);
    if (!prevRec) {
      byKey.set(key, f);
      continue;
    }
    const tPrev = fileTimeMs(prevRec);
    const tCur = fileTimeMs(f);
    const baseRec =
      tCur != null && (tPrev == null || tCur > tPrev)
        ? f
        : tPrev == null && tCur == null && f.pinned === true
          ? f
          : prevRec;
    byKey.set(
      key,
      Object.assign({}, baseRec, {
        pinned: prevRec.pinned === true || f.pinned === true ? true : baseRec.pinned,
      }),
    );
  }
  const list = Array.from(byKey.values());
  // Новые первыми; будущее время (часы/копия) и неизвестный возраст —
  // после свежих: будущий файл не занимает кап и не вытесняет свежий.
  const sorted = list.slice().sort((a, b) => {
    const ta = fileTimeMs(a);
    const tb = fileTimeMs(b);
    const rank = (t) => (t == null ? 2 : t > now ? 1 : 0);
    if (rank(ta) !== rank(tb)) return rank(ta) - rank(tb);
    if (ta != null && tb != null && ta !== tb) return tb - ta;
    return String(a.name || a.path || '').localeCompare(String(b.name || b.path || ''));
  });
  const keep = [];
  const remove = [];
  // keptCount/keptBytes — честные итоги keep (включая pinned/будущие);
  // кап считают только обычные файлы внутри срока.
  let keptBytes = 0;
  let keptCount = 0;
  let capCount = 0;
  let capBytes = 0;
  for (const f of sorted) {
    const at = fileTimeMs(f);
    const size = screenshotSize(f);
    const file = cleanScreenshotFile(f);
    if (f.pinned === true) {
      keep.push({ file: file, reason: 'pinned' });
      keptCount += 1;
      keptBytes += size;
      continue;
    }
    if (at != null && at > now) {
      // Будущее время нельзя доказать как возраст: не удаляем и кап
      // не занимаем, но честно помечаем.
      keep.push({ file: file, reason: 'future-dated' });
      keptCount += 1;
      keptBytes += size;
    } else if (at != null && now - at > retentionMs) {
      remove.push({ file: file, reason: 'expired' });
    } else if (capCount >= maxCount) {
      remove.push({ file: file, reason: 'over-count' });
    } else if (capBytes + size > maxBytes && capCount > 0) {
      // Один файл больше капа целиком не удаляем по объёму: иначе
      // свежий единственный скриншот исчезал бы сразу после записи.
      remove.push({ file: file, reason: 'over-bytes' });
    } else {
      keep.push({ file: file, reason: at == null ? 'unknown-age' : 'within-retention' });
      keptCount += 1;
      keptBytes += size;
      capCount += 1;
      capBytes += size;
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
  // ПAR230: без дедупа по имени — две записи с одним именем это два
  // файла в плане «удалить все», а не один.
  const list = (Array.isArray(files) ? files : []).filter(isObj);
  if (o.confirmed !== true) {
    return { ok: false, reason: 'confirmation-required', remove: [], count: 0 };
  }
  return {
    ok: true,
    reason: 'delete-all',
    remove: list.map((f) => ({ file: cleanScreenshotFile(f), reason: 'delete-all' })),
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
