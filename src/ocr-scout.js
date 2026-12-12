// Blitz Stats — OCR-скаут состава боя (идея №2). КАРКАС, не готовый сканер.
// Замысел (как BlitzPredict, https://blitzpredict.info/): игрок делает
// скриншот экрана загрузки 7×7, приложение локально распознаёт ники (OCR),
// тянет статистику 14 игроков из официального API WG и показывает HUD:
// кто опасен, кто слабый, сила своей и чужой команды.
// Честность — главный принцип (как у BlitzPredict):
//   ТОЛЬКО точное совпадение ника (без учёта регистра, уникальное).
//   Исправленные, похожие, дублирующиеся или сомнительные ники —
//   «не распознано», статистика НЕ приписывается чужому игроку.
//   Автозахвата экрана, оверлея поверх игры и фонового слежения — НЕТ:
//   только скриншот, который игрок выбрал сам.
// Что здесь готово: геометрия ростера 7×7, чистка ников, точное
// сопоставление, агрегаты команд, контракт OCR-движка.
// Чего НЕ хватает (осталось сделать): сам OCR-движок. В Electron нет
// встроенного OCR; нужен tesseract.js (MIT, ~30 МБ traineddata) или
// внешний tesseract.exe. Модуль принимает ocr-функцию снаружи, поэтому
// движок подключается одной строкой, когда появится зависимость.
// Скриншот игры не читается из памяти/файлов игры — только файл, выбранный игроком.
// ПОКР230: scanBattleScreenshot НЕ подключён к main и подключать его
// ради «оживления» нельзя — статистика соперников по экрану загрузки
// это зона риска бана/честной игры. Модуль — каркас с явной пометкой,
// не live-функция.
const { strictNum, strictPct, strictId } = require('./strict-num230.js');

// Геометрия стандартного ростера 7×7 в долях ширины/высоты скриншота.
// Левая команда x 0.02–0.46, правая 0.54–0.98; строки — в средней полосе
// экрана загрузки (0.18–0.82 высоты). Компактный ростер (preferential)
// уже/выше — для него та же сетка, но строки плотнее: параметр compact.
function rosterGeometry(width, height, compact) {
  const w = strictNum(width);
  const h = strictNum(height);
  const W = w != null && w > 0 ? w : 0;
  const H = h != null && h > 0 ? h : 0;
  // Единственный источник геометрии — относительная; здесь только
  // масштабирование в пиксели.
  return rosterGeometryRelative(compact).map((row) => ({
    index: row.index,
    left: {
      x: Math.round(W * row.left.x),
      y: Math.round(H * row.left.y),
      w: Math.round(W * row.left.w),
      h: Math.round(H * row.left.h),
    },
    right: {
      x: Math.round(W * row.right.x),
      y: Math.round(H * row.right.y),
      w: Math.round(W * row.right.w),
      h: Math.round(H * row.right.h),
    },
  }));
}

// Чистка строки OCR в кандидата на ник: убираем клан-тег [TAG], пробелы
// по краям, мусорные символы. Ник в Blitz: 3–24 символа, латиница/цифры/_/-.
function cleanNickname(raw) {
  if (typeof raw !== 'string') return '';
  // Клан-тег в любом месте отделяется, не склеивается с ником.
  const noTag = raw.replace(/\[[^\]]*\]/g, ' ').trim();
  // Ник — один токен; ll/II внутри ника НЕ режутся (Hillbilly цел).
  const token = noTag.split(/\s+/).filter(Boolean)[0] || '';
  // ПAP-230: повреждённый OCR не склеиваем в чужой ник: любой символ
  // вне контракта ника (латиница/цифры/_/-) в токене — «не распознано»
  // (Ni@ck не становится Nick, обрывок тега [ABC не становится ABC).
  // Усечения до 24 нет: длинный мусор остаётся длинным и честно
  // признаётся не-ником, а не правдоподобным ником.
  return /^[A-Za-z0-9_-]+$/.test(token) ? token : '';
}

function isPlausibleNickname(s) {
  if (typeof s !== 'string' || s.length < 3 || s.length > 24) return false;
  // ПAP-230: контракт ника Blitz — латиница/цифры/_/-; точка и
  // кириллица правдоподобным ником не являются.
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return false;
  const alnum = s.replace(/[^A-Za-z0-9]/g, '');
  // ---/___ не ник: нужны буквы/цифры, минимум одна буква.
  return alnum.length >= 2 && /[A-Za-z]/.test(s);
}

// Точное сопоставление: lookup(nickname) -> {account_id, nickname} | null.
// Дубликат внутри ростера или несколько кандидатов — воздержаться.
function resolveNicknames(rawNames, lookup) {
  const raw = Array.isArray(rawNames) ? rawNames : [];
  const seen = new Map(); // lower -> count
  const cleaned = raw.map(cleanNickname);
  cleaned.forEach((n) => {
    const k = n.toLowerCase();
    if (k) seen.set(k, (seen.get(k) || 0) + 1);
  });
  const out = cleaned.map((name, i) => {
    const team = i < 7 ? 'ally' : 'enemy';
    const row = i % 7;
    if (!isPlausibleNickname(name))
      return {
        team: team,
        row: row,
        raw: raw[i],
        nickname: null,
        status: 'unrecognized',
        reason: 'не распознано',
      };
    if ((seen.get(name.toLowerCase()) || 0) > 1)
      return {
        team: team,
        row: row,
        raw: raw[i],
        nickname: name,
        status: 'abstained',
        reason: 'дубликат ника в ростере',
      };
    let found = null;
    try {
      found = typeof lookup === 'function' ? lookup(name) : null;
    } catch (_e) {
      found = null;
    }
    // Trusted — только точное совпадение ника (без учёта регистра) и
    // положительный account_id. Чужой ник из lookup не доверяется.
    const foundNick = found && typeof found.nickname === 'string' ? found.nickname.trim() : '';
    const accountId = found ? strictId(found.account_id) : null;
    if (!found || foundNick.toLowerCase() !== name.toLowerCase() || accountId == null)
      return {
        team: team,
        row: row,
        raw: raw[i],
        nickname: name,
        status: 'unrecognized',
        reason: 'точного совпадения в API нет',
      };
    return {
      team: team,
      row: row,
      raw: raw[i],
      nickname: foundNick,
      accountId: accountId,
      status: 'trusted',
    };
  });
  // Один account_id на два ника ростера — воздержаться по обоим.
  const byAccount = new Map();
  for (const r of out) {
    if (r.status === 'trusted') byAccount.set(r.accountId, (byAccount.get(r.accountId) || 0) + 1);
  }
  for (const r of out) {
    if (r.status === 'trusted' && byAccount.get(r.accountId) > 1) {
      r.status = 'abstained';
      r.reason = 'дубликат account_id в ростере';
      delete r.accountId;
    }
  }
  return out;
}

// Агрегаты команд по доверенным игрокам. statsById: account_id -> {winrate, avgDamage, battles}.
function teamStrength(resolved, statsById) {
  const stats = statsById && typeof statsById === 'object' ? statsById : {};
  function agg(team) {
    const seenIds = new Set();
    const list = (Array.isArray(resolved) ? resolved : []).filter((r) => {
      if (!r || r.team !== team || r.status !== 'trusted') return false;
      const id = strictId(r.accountId);
      if (id == null || seenIds.has(id) || !stats[id]) return false;
      seenIds.add(id);
      return true;
    });
    const metric = (get) => {
      const vals = list.map((r) => get(stats[strictId(r.accountId)])).filter((v) => v != null);
      return vals.length
        ? { avg: vals.reduce((a, b) => a + b, 0) / vals.length, known: vals.length }
        : { avg: null, known: 0 };
    };
    const wr = metric((st) => strictPct(st.winrate));
    const dmg = metric((st) => {
      const v = strictNum(st.avgDamage);
      return v != null && v >= 0 ? v : null;
    });
    return {
      pub: {
        trusted: list.length,
        avgWinrate: wr.avg != null ? +wr.avg.toFixed(1) : null,
        avgDamage: dmg.avg != null ? Math.round(dmg.avg) : null,
        winrateKnown: wr.known,
        damageKnown: dmg.known,
      },
      rawWinrate: wr.avg,
    };
  }
  const allyAgg = agg('ally');
  const enemyAgg = agg('enemy');
  const ally = allyAgg.pub;
  const enemy = enemyAgg.pub;
  let verdict = 'недостаточно данных';
  // Вердикт — только при покрытии обеих команд (>=4 из 7 с известным
  // винрейтом); 1 против 7 силы не доказывает, null не считается 0.
  if (
    ally.winrateKnown >= 4 &&
    enemy.winrateKnown >= 4 &&
    allyAgg.rawWinrate != null &&
    enemyAgg.rawWinrate != null
  ) {
    // ПAP-230: вердикт — по сырым средним, не по округлённым для
    // показа (52,06 против 50,14 — разница 1,92, а не 2,0).
    const d = allyAgg.rawWinrate - enemyAgg.rawWinrate;
    verdict =
      d >= 2
        ? 'своя команда сильнее'
        : d <= -2
          ? 'команда противника сильнее'
          : 'команды примерно равны';
  }
  return { ally: ally, enemy: enemy, verdict: verdict };
}

// Главный конвейер. ocr(imagePath, geometry) — внешняя функция движка:
// возвращает {names: string[14]} (порядок: 7 своих, 7 чужих) или бросает.
// lookup(nickname) — синхронный поиск точного ника (через WG account/list
// с type=exact + сверка, кэш — на стороне main). fetchStats(ids) —
// асинхронный запрос статистики доверенных игроков.
async function scanBattleScreenshot(opts) {
  opts = opts || {};
  if (!opts.imagePath)
    return {
      ok: false,
      reason: 'no-image',
      message: 'Выбери скриншот экрана загрузки боя (PNG/JPG).',
    };
  if (typeof opts.ocr !== 'function') {
    return {
      ok: false,
      reason: 'ocr-not-installed',
      message:
        'OCR-движок не установлен. Установи tesseract.js (MIT): npm install tesseract.js — и передай его как ocr-функцию (см. WIRING). Скриншот никуда не отправляется, распознавание локальное.',
    };
  }
  let ocrOut;
  try {
    ocrOut = await opts.ocr(
      opts.imagePath,
      rosterGeometry(
        strictNum(opts.width) > 0 ? opts.width : 1920,
        strictNum(opts.height) > 0 ? opts.height : 1080,
        !!opts.compact,
      ),
    );
  } catch (e) {
    return {
      ok: false,
      reason: 'ocr-failed',
      message: 'OCR не смог прочитать скриншот: ' + ((e && e.message) || e),
    };
  }
  // ПAP-230: ростер 7×7 — ровно 14 строк; лишние имена OCR не
  // принимаются (totalRows обязан называть правду).
  const names =
    ocrOut && Array.isArray(ocrOut.names)
      ? ocrOut.names.slice(0, 14).map((n) => (typeof n === 'string' ? n : ''))
      : [];
  if (names.length < 14)
    return {
      ok: false,
      reason: 'bad-geometry',
      message:
        'OCR вернул меньше 14 строк (' +
        names.length +
        ') — скриншот не похож на экран загрузки 7×7.',
    };
  const resolved = resolveNicknames(names, opts.lookup || (() => null));
  const trustedIds = resolved.filter((r) => r.status === 'trusted').map((r) => r.accountId);
  let statsById = {};
  if (trustedIds.length && typeof opts.fetchStats === 'function') {
    try {
      statsById = (await opts.fetchStats(trustedIds)) || {};
    } catch (_e) {
      statsById = {};
    }
  }
  const players = resolved.map((r) => {
    // ПAP-230: не-объект в статистике (число/строка) — нет данных,
    // а не undefined-поля; числа санитизируются, мусор — null.
    const rawSt = r.accountId != null ? statsById[r.accountId] : null;
    const st = rawSt && typeof rawSt === 'object' && !Array.isArray(rawSt) ? rawSt : null;
    const dmg = st ? strictNum(st.avgDamage) : null;
    const bat = st ? strictNum(st.battles) : null;
    return {
      team: r.team,
      row: r.row,
      nickname: r.nickname,
      status: r.status,
      reason: r.reason || null,
      winrate: st ? strictPct(st.winrate) : null,
      avgDamage: dmg != null && dmg >= 0 ? dmg : null,
      battles: bat != null && Number.isInteger(bat) && bat >= 0 ? bat : null,
    };
  });
  return {
    ok: true,
    players: players,
    strength: teamStrength(resolved, statsById),
    trustedCount: trustedIds.length,
    totalRows: 14,
  };
}

// 2.2.8 (П1, №8): порядок имён для resolveNicknames — сначала 7 своих
// (левая колонка сверху вниз), потом 7 чужих. ocrEngine в main.js раньше
// собирал построчно (левая, правая, левая, правая...) — команды в
// результате перемешивались. Эта функция — единственный контракт порядка.
function orderRosterNames(leftNames, rightNames) {
  const left = Array.isArray(leftNames) ? leftNames.slice(0, 7) : [];
  const right = Array.isArray(rightNames) ? rightNames.slice(0, 7) : [];
  while (left.length < 7) left.push('');
  while (right.length < 7) right.push('');
  return left.concat(right);
}

// Фундамент парсинга состава из сырого текста OCR (когда движок отдаёт
// весь экран одним текстом, а не по ячейкам): строки с клан-тегом или
// правдоподобным ником, максимум 14, порядок как в тексте. Сомнительные
// строки отбрасываются, а не чинятся догадками.
function parseRosterLines(text) {
  const out = [];
  String(text || '')
    .split(/\r?\n/)
    .forEach((line) => {
      if (out.length >= 14) return;
      const clean = cleanNickname(line);
      // Ник в Blitz — латиница/цифры/_/-: кириллический мусор OCR не ник.
      if (isPlausibleNickname(clean) && /^[A-Za-z0-9_-]+$/.test(clean)) out.push(clean);
    });
  return out;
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
  const vals = [roi.x, roi.y, roi.w, roi.h].map(strictNum);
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
  const aspectIn = strictNum(targetAspect);
  const aspect = aspectIn != null && aspectIn > 0 ? aspectIn : 16 / 9;
  if (W <= 0 || H <= 0) return null;
  const frameAspect = W / H;
  if (Math.abs(frameAspect - aspect) < 1e-9)
    return { x: 0, y: 0, w: W, h: H, letterbox: 'none', barPx: 0 };
  if (frameAspect > aspect) {
    const w = Math.floor(H * aspect);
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
// letterbox-план; кадр уже 4:3/выше 21:9 для ростера не годится.
function validateFrameAspect(frameWidth, frameHeight, opts) {
  const o = opts || {};
  const W = strictNum(frameWidth);
  const H = strictNum(frameHeight);
  if (W == null || H == null || !(W > 0) || !(H > 0))
    return { ok: false, reason: 'bad-frame-size' };
  const expectedIn = strictNum(o.expectedAspect);
  const expected = expectedIn != null && expectedIn > 0 ? expectedIn : 16 / 9;
  const toleranceIn = strictNum(o.tolerance);
  const tolerance = toleranceIn != null && toleranceIn >= 0 ? toleranceIn : 0.02;
  const aspect = W / H;
  const content = contentRect(W, H, expected);
  const within = Math.abs(aspect - expected) / expected <= tolerance;
  // ПAP-230: ожидаемый aspect вне правдоподобного диапазона окна игры
  // или вырожденная картинка (h=0 при aspect=10000) — не ok.
  const expectedPlausible = expected >= 4 / 3 - ROI_EPS && expected <= 21 / 9 + 0.05;
  const contentOk = !!content && content.w > 0 && content.h > 0;
  const plausible =
    aspect >= 4 / 3 - ROI_EPS && aspect <= 21 / 9 + 0.05 && expectedPlausible && contentOk;
  return {
    ok: plausible,
    aspect: +aspect.toFixed(6),
    expectedAspect: +expected.toFixed(6),
    matchesExpected: within,
    letterbox: within ? 'none' : content.letterbox,
    barPx: within ? 0 : content.barPx,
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
  const o = opts || {};
  const content = contentRect(frameWidth, frameHeight, o.targetAspect);
  if (!content || content.w <= 0 || content.h <= 0) return null;
  const r = v.roi;
  // ПAP-230: округление не выводит ROI за кадр и не даёт 0×0:
  // размер ужимается до остатка картинки, вырожденный ROI — null.
  const x = Math.min(content.x + Math.round(r.x * content.w), content.x + content.w);
  const y = Math.min(content.y + Math.round(r.y * content.h), content.y + content.h);
  const w = Math.min(Math.round(r.w * content.w), content.x + content.w - x);
  const h = Math.min(Math.round(r.h * content.h), content.y + content.h - y);
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

// Ростер в относительных координатах — единственный источник
// геометрии; rosterGeometry ниже только масштабирует её в пиксели.
function rosterGeometryRelative(compact) {
  const rows = [];
  const top = compact ? 0.22 : 0.18;
  const bottom = compact ? 0.78 : 0.82;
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
  rosterGeometry: rosterGeometry,
  rosterGeometryRelative: rosterGeometryRelative,
  validateRelativeRoi: validateRelativeRoi,
  contentRect: contentRect,
  validateFrameAspect: validateFrameAspect,
  roiToPixels: roiToPixels,
  orderRosterNames: orderRosterNames,
  parseRosterLines: parseRosterLines,
  OCR_PARAMS: OCR_PARAMS,
  cleanNickname: cleanNickname,
  isPlausibleNickname: isPlausibleNickname,
  resolveNicknames: resolveNicknames,
  teamStrength: teamStrength,
  scanBattleScreenshot: scanBattleScreenshot,
};
