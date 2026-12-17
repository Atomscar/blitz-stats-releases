// session-state-screenshot.js — Blitz Stats 2.3.0 (П10, п.162): политика ротации
// скриншотов (кап/срок/«удалить все»). Общие строгие хелперы и п.159 редакция чёрным
// прямоугольником вынесены дословно в session-state-redaction.js (591 строка родителя
// превышала лимит ≤560/600), без изменения поведения; API здесь реэкспортируется (===),
// session-state.js требует его отсюда, его API прежний. Файлами владеет main/renderer;
// здесь только решения, проверяемые известными значениями.
const {
  num,
  countOrZero,
  isObj,
  safeGet,
  clamp01,
  safeArrayItems,
  REDACTION_FILL,
  normalizeRedactionRect,
  redactionPlan,
  applyBlackRectsToRgba,
} = require('./session-state-redaction.js');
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
  // CW-D28: время вне диапазона Date (1e308) — unknown-age, а не вечное future-dated keep вне
  // капов.
  const atNumTB =
    num(f.at) != null
      ? f.at
      : typeof f.at === 'string' && /^\d+(?:\.0*)?$/.test(f.at.trim())
        ? Number(f.at.trim())
        : null; // ПDH0126D16-TB06 at строкой цифр — тот же момент
  if (atNumTB != null) {
    f = { ...f, at: atNumTB };
    // AE: at в секундах (epoch) — тот же момент, не 1970 год.
    if (f.at >= 946684800 && f.at <= 4102444800) return f.at * 1000;
    if ((f.at >= 1e8 && f.at < 946684800) || (f.at > 4102444800 && f.at < 1e11)) return null; // П28MG28-MG06 секунды вне окна 2000–2100: возраст недоказуем, не 1970
    return f.at >= 0 && f.at <= 253402300799999 ? f.at : null;
  }
  // ПAR230: atIso — только ISO-строка с реальной датой: число 2026 Date.parse превращал в 1
  // января 2026 и файл удалялся как expired.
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

// ПФАЗ230: план не эхоит битый вход как есть (sizeBytes -Infinity, at 1e308): копия файла с
// честными полями, имя/путь сохранены для удаления, невозможные числа — null. ПAZ230 (AZ08):
// белый список полей — вложенные объекты не уезжают в план по ссылке (мутация плана мутировала
// вход, произвольные поля попадали в логи). GG19: размер строкой цифр — известный, не 0 (иначе
// обход капа объёма).
function sizeNum(v) {
  const t = typeof v === 'string' ? v.trim() : '';
  // ID09-230: экспоненциальная строка '1e12' — известный размер, не 0. ПJK-230 (JK18):
  // '+100000000' — тоже известный размер (как GG19).
  return (
    num(v) ??
    (/^\+?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/.test(
      t,
    )
      ? Number(t)
      : null)
  ); // П28MG28-MG07 hex/bin/oct размер известен
}
function snapshotScreenshotFile(f) {
  const keys = ['name', 'path', 'at', 'atIso', 'sizeBytes', 'pinned'];
  // П29QY29-QY12: name/path — только строки; объект с бросающим
  // toString сортировку ротации не роняет.
  return Object.fromEntries(
    keys.map((k) => {
      const v = safeGet(f, k);
      return [k, (k === 'name' || k === 'path') && typeof v !== 'string' ? null : v];
    }),
  );
}
function cleanScreenshotFile(f) {
  const out = {};
  if (typeof f.name === 'string') out.name = f.name;
  if (typeof f.path === 'string') out.path = f.path;
  out.at = fileTimeMs(f);
  if (typeof f.atIso === 'string') out.atIso = f.atIso;
  const size = sizeNum(f.sizeBytes);
  // ID09-230: размер выше 1e12 учитывается как есть (safe-integer), а не превращается в null/0 в
  // обход капа объёма.
  out.sizeBytes =
    size != null && size >= 0
      ? Math.min(Math.floor(size), Number.MAX_SAFE_INTEGER) + 0
      : null; /* П26EF-UK11 огромный размер капится, не ноль */
  if (typeof f.pinned === 'boolean') out.pinned = f.pinned;
  return out;
}
function screenshotSize(f) {
  const size = sizeNum(f.sizeBytes);
  return size != null && size >= 0
    ? Math.min(Math.floor(size), Number.MAX_SAFE_INTEGER) + 0
    : 0; /* П26EF-UK11 */
}

// files: [{name|path, at|atIso, sizeBytes, pinned}] -> {keep, remove} remove: [{file, reason:
// 'expired'|'over-count'|'over-bytes'}]. Файл без времени не удаляется по сроку (нельзя доказать
// возраст), но честно помечается в keep reason 'unknown-age' и считается в капах. FU17:
// Windows-пути нечувствительны к регистру и разделителю: C:\Shots\A.png и c:\shots\a.png — один
// файл, не keep+remove.
function screenshotPathKey(p) {
  if (typeof p !== 'string' || !p) return null;
  const isWindows = /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\') || p.includes('\\');
  // ПJK-230 (JK16/JK17): лексическая канонизация сегментов — C:\shots\.\a.png, C:/shots//a.png и
  // C:\shots\a.png один файл, иначе план ротации удалял сохранённый файл, а delete-all считал его
  // дважды. '..' сворачивается лексически, корень/UNC не теряются.
  const unified = isWindows ? p.replace(/\//g, '\\') : p;
  const sep = isWindows ? '\\' : '/';
  let prefix = '';
  let rest = unified;
  if (isWindows && unified.startsWith('\\\\')) {
    prefix = '\\\\';
    rest = unified.slice(2);
  } else if (unified.startsWith(sep)) {
    prefix = sep;
    rest = unified.slice(1);
  }
  const drive = isWindows ? /^([a-zA-Z]:)(?=$|\\)/.exec(rest) : null;
  if (drive) {
    prefix += drive[1];
    rest = rest.slice(2);
    if (rest.startsWith('\\')) {
      prefix += '\\';
      rest = rest.slice(1);
    }
  }
  const rooted = prefix.endsWith(sep);
  const segs = [];
  for (const rawSeg of rest.split(sep)) {
    // KJ-230 (KJ09): Windows срезает хвостовые точки/пробелы сегмента: a.png. и 'a.png ' — тот же
    // файл, что a.png.
    const seg =
      isWindows && rawSeg !== '.' && rawSeg !== '..' ? rawSeg.replace(/[. ]+$/, '') : rawSeg;
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (segs.length && segs[segs.length - 1] !== '..') segs.pop();
      else if (!rooted && !prefix) segs.push(seg);
      continue;
    }
    segs.push(seg);
  }
  const joined = prefix + segs.join(sep);
  if (!joined) return null;
  return 'p:' + (isWindows ? joined.toLowerCase() : joined);
}
// KJ-230 (KJ10): план удаления — только картинки вне системных каталогов; произвольный путь
// (System32\*.dll, ADS, device) не удаляется никогда, delete-all с таким входом целиком ok:false.
const SCREENSHOT_IMAGE_RE = /\.(png|jpe?g|bmp|webp|tiff?|pnm)$/i;
function screenshotPathUnsafe(f) {
  const p = typeof f.path === 'string' ? f.path.trim() : '';
  const name = typeof f.name === 'string' ? f.name.trim() : '';
  const target = (p || name).replace(/[. ]+$/, '');
  if (!target || !SCREENSHOT_IMAGE_RE.test(target)) return true;
  // ПMD4-230 (паритет web): traversal, UNC и зарезервированные имена
  // Windows (CON/nul, хвостовые пробелы/точки stem) не удаляются.
  const baseName = target.split(/[\\/]/).pop() || '';
  const stem = baseName
    .replace(/\.[^.]*$/, '')
    .toUpperCase()
    .replace(/[. ]+$/, '');
  if (
    /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|COM[0-9¹²³]|LPT[0-9¹²³])$/.test(
      stem.normalize('NFKC'),
    )
  )
    return true; /* DH1859D16-ZGZ03 единый канон reserved */
  if (!p) return /[\\/]/.test(name);
  if (/^[\\/]{2}/.test(p) || p.split(/[\\/]/).indexOf('..') !== -1) return true;
  const norm = p.replace(/\//g, '\\').toLowerCase();
  if (norm.startsWith('\\\\.\\') || (norm.includes(':') && !/^[a-z]:\\/.test(norm))) return true;
  // AE: сегменты с хвостовыми пробелами/точками и 8.3-алиасы (WINDOW~1)
  // — тот же системный каталог Windows.
  const segments = norm.split('\\').map((seg) => seg.replace(/[. ]+$/, ''));
  if (
    segments.some((seg) =>
      /^(windows|window~\d|winnt|system32|syswow64|program files( \(x86\))?|progra~[12]|programdata|system volume information|\$recycle\.bin|recovery|boot|efi)$/.test(
        seg,
      ),
    )
  )
    return true;
  return /^\/(etc|usr|bin|sbin|sys|proc|dev|boot|root|var|lib|opt)(\/|$)/.test(p);
}
function screenshotRotationPlan(files, nowMs, opts) {
  const o = isObj(opts)
    ? {
        retentionDays: safeGet(opts, 'retentionDays'),
        maxCount: safeGet(opts, 'maxCount'),
        maxBytes: safeGet(opts, 'maxBytes'),
      }
    : {};
  // ID11-230: отравленный nowMs (0/epoch/далёкое будущее) не отключает срок ротации: вне
  // sane-диапазона — настоящие часы.
  const nowRaw0 = num(nowMs);
  const nowRaw =
    nowRaw0 != null && nowRaw0 >= 946684800 && nowRaw0 <= 4102444800 ? nowRaw0 * 1000 : nowRaw0; // ПDH0126D16-TB06 now в секундах — тот же момент
  const now =
    nowRaw != null && nowRaw > 0 && nowRaw <= Date.now() + 366 * DAY_MS ? nowRaw : Date.now();
  // ПФАЗ230: опции вне разумных пределов — дефолт, не Infinity в retentionDays и не кап 1e308 в
  // плане.
  const retentionDays =
    num(o.retentionDays) != null && o.retentionDays >= 0 && o.retentionDays <= 36500
      ? o.retentionDays
      : SCREENSHOT_RETENTION_DAYS;
  const retentionMs = retentionDays * DAY_MS;
  // DQ-F27-230: дробный maxCount (0.5) — дефолт, не кап 0.
  const maxCount =
    num(o.maxCount) != null &&
    Number.isInteger(o.maxCount) &&
    o.maxCount >= 0 &&
    o.maxCount <= 1000000
      ? o.maxCount
      : SCREENSHOT_MAX_COUNT;
  const maxBytes =
    num(o.maxBytes) != null && o.maxBytes >= 0 && o.maxBytes <= 1e15
      ? o.maxBytes
      : SCREENSHOT_MAX_BYTES;
  // ПСЕС230: дубли одного файла (тот же объект/путь/имя) — одна запись: иначе файл одновременно в
  // keep и remove, план удалит сохранённый. ПAZ230 (AZ06): записи сливаются, а не first-wins —
  // pinned второй записи того же path раньше молча выбрасывался и закреплённый файл уходил в
  // remove как expired. База — самая свежая запись, pinned — если закреплена хоть одна.
  const byKey = new Map();
  // FC13: снимок полей через safeGet — бросающий getter path/at/pinned не роняет план;
  // идентичность объекта для дедупа сохраняем отдельно. KJ-230 (KJ12): скан файлов капится 10000,
  // не вся лента целиком.
  const totalCount = Array.isArray(files) ? Math.min(safeGet(files, 'length') || 0, 100000000) : 0;
  const truncated = totalCount > 10000; // ПDH0426D16-UZ07 кап скана не врёт о полноте
  const snapshots = safeArrayItems(files, 10000)
    .filter(isObj)
    .map((orig) => ({ orig, rec: snapshotScreenshotFile(orig) }));
  for (const { orig, rec: f } of snapshots) {
    // CI13: имя без path — не идентичность (разные каталоги); ключ только path/объект.
    const key = screenshotPathKey(f.path) || orig;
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
    // ID10-230: известный размер не стирается свежей записью с size null: берётся больший из
    // известных размеров дублей.
    const sizePrev = sizeNum(prevRec.sizeBytes);
    const sizeCur = sizeNum(f.sizeBytes);
    const knownSize =
      sizePrev != null && sizeCur != null
        ? Math.max(sizePrev, sizeCur)
        : sizePrev != null
          ? sizePrev
          : sizeCur;
    byKey.set(
      key,
      Object.assign({}, baseRec, {
        pinned: prevRec.pinned === true || f.pinned === true ? true : baseRec.pinned,
        sizeBytes: knownSize != null ? knownSize : baseRec.sizeBytes,
      }),
    );
  }
  const list = Array.from(byKey.values());
  // Новые первыми; будущее время (часы/копия) и неизвестный возраст — после свежих: будущий файл
  // не занимает кап и не вытесняет свежий.
  const sorted = list.slice().sort((a, b) => {
    const ta = fileTimeMs(a);
    const tb = fileTimeMs(b);
    const rank = (t) => (t == null ? 2 : t > now ? 1 : 0);
    if (rank(ta) !== rank(tb)) return rank(ta) - rank(tb);
    if (ta != null && tb != null && ta !== tb) return tb - ta;
    return String(a.name || a.path || '').localeCompare(String(b.name || b.path || ''), 'ru', {
      numeric: true,
    }); // П29SX29-SX08 sweep
  });
  const keep = [];
  const remove = [];
  // keptCount/keptBytes — честные итоги keep (включая pinned/будущие); кап считают только обычные
  // файлы внутри срока.
  let keptBytes = 0;
  let keptCount = 0;
  let capCount = 0;
  let capBytes = 0;
  for (const f of sorted) {
    const at = fileTimeMs(f);
    const size = screenshotSize(f);
    const file = cleanScreenshotFile(f);
    if (f.pinned === true || screenshotPathUnsafe(f)) {
      // KJ-230 (KJ10): небезопасный путь ротация не удаляет.
      keep.push({ file: file, reason: f.pinned === true ? 'pinned' : 'unsafe-path' });
      keptCount += 1;
      keptBytes += size;
      continue;
    }
    if (at != null && at <= now && now - at > retentionMs) {
      remove.push({ file: file, reason: 'expired' });
    } else if (capCount >= maxCount) {
      remove.push({ file: file, reason: 'over-count' });
    } else if (capBytes + size > maxBytes && capCount > 0) {
      // Один файл больше капа целиком не удаляем по объёму: иначе свежий единственный скриншот
      // исчезал бы сразу после записи.
      remove.push({ file: file, reason: 'over-bytes' });
    } else {
      // CW-D27: future-dated файлы считаются в капах count/bytes как обычные: 10 000 файлов «из
      // завтра» не обходят ротацию. По сроку они не удаляются (возраст недоказуем), только по
      // капам.
      keep.push({
        file: file,
        reason: at == null ? 'unknown-age' : at > now ? 'future-dated' : 'within-retention',
      });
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
    truncated: truncated,
    totalCount: totalCount,
  }; // ПDH0426D16-UZ07 усечённый скан назван честно
}

// «Удалить все»: включая pinned — но только с confirmed:true от UI (подтверждение пользователя),
// иначе план пустой и ok:false.
function screenshotDeleteAllPlan(files, opts) {
  const confirmed = isObj(opts) ? safeGet(opts, 'confirmed') : undefined;
  // FU16: снимок полей через safeGet — бросающий getter name/path не роняет план. ПAR230: без
  // дедупа по имени — две записи с одним именем это два файла. CI12: без name/path удалить
  // нельзя.
  const totalCount = Array.isArray(files) ? Math.min(safeGet(files, 'length') || 0, 100000000) : 0;
  const list = safeArrayItems(files, 10000) // KJ-230 (KJ12) cap скана
    .filter(isObj)
    .map(snapshotScreenshotFile)
    .filter(
      (f) =>
        (typeof f.name === 'string' && f.name.trim()) ||
        (typeof f.path === 'string' && f.path.trim()),
    );
  if (confirmed !== true) {
    return { ok: false, reason: 'confirmation-required', remove: [], count: 0 };
  }
  if (totalCount > 10000) {
    return {
      ok: false,
      reason: 'scan-truncated',
      remove: [],
      count: 0,
      truncated: true,
      totalCount: totalCount,
    }; // ПDH0426D16-UZ07 удалить-все не обещает полноту при усечённом скане
  }
  // KJ-230 (KJ10): хоть один небезопасный путь — весь план отказ.
  if (list.some(screenshotPathUnsafe)) {
    return { ok: false, reason: 'unsafe-path', remove: [], count: 0 };
  }
  // DQ-F16-230/FU17: один path (Windows — без регистра) дважды — один файл в плане (имя без path
  // по-прежнему не идентичность).
  const seenPaths = new Set();
  const unique = list.filter((f) => {
    const key = screenshotPathKey(f.path);
    if (!key) return true;
    if (seenPaths.has(key)) return false;
    seenPaths.add(key);
    return true;
  });
  return {
    ok: true,
    reason: 'delete-all',
    remove: unique.map((f) => ({ file: cleanScreenshotFile(f), reason: 'delete-all' })),
    count: unique.length,
    truncated: false,
    totalCount: totalCount,
  };
}

module.exports = {
  num,
  countOrZero,
  isObj,
  safeGet,
  clamp01,
  safeArrayItems,
  REDACTION_FILL,
  normalizeRedactionRect,
  redactionPlan,
  applyBlackRectsToRgba,
  SCREENSHOT_RETENTION_DAYS,
  SCREENSHOT_MAX_COUNT,
  SCREENSHOT_MAX_BYTES,
  screenshotRotationPlan,
  screenshotDeleteAllPlan,
};
