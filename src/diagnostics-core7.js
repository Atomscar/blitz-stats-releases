// diagnostics-core7.js — подавление повторов в error.log
// (распил diagnostics-core3.js, порция 5, 13 Dec 2026): блок
// LogRepeatSuppressor, его константы и общие хелперы часов/опций
// дословно, без изменения поведения; API родителя прежний
// (=== через реэкспорт core3), хелперы core3 импортирует обратно.
const DiagCore2 = require('./diagnostics-core2.js');
const { sanitizeLogText } = require('./stability-core.js'); // console-зеркало — тот же sanitize, что файл лога
const { scrubText, normalizeErrorMessage } = DiagCore2;
const MAX_QUEUE = 20; // максимум отчётов в локальной очереди
const MAX_REPORT_BYTES = 64 * 1024; // Worker отклоняет тело больше 64 КиБ
const ERROR_DEDUP_WINDOW_MS = 60 * 60 * 1000; // повторы по отпечатку — час только считаются
const ERROR_REPORT_MAX_PER_HOUR = 10; // глобальный кап отправок в скользящий час
const FLUSH_BACKOFF_BASE_MS = 60 * 1000; // flush после неудачи: backoff 1→2→4→8→15 мин
const FLUSH_BACKOFF_MAX_MS = 15 * 60 * 1000;
const ERROR_DEDUP_MAX_ENTRIES = 200;
const ERROR_LOG_REPEAT_MS = 60 * 1000; // одинаковая строка error.log — не чаще раза в минуту

// NaN/бросающие часы: последнее валидное время, иначе 0 (DQ-F05/F06-230).
function readNow(owner) {
  let t = NaN;
  try {
    t = owner.now();
  } catch (_e) {
    t = NaN;
  }
  if (Number.isFinite(t)) owner._lastNow = t;
  return Number.isFinite(t) ? t : owner._lastNow != null ? owner._lastNow : 0;
}
// Опции: не-число/<=0 — дефолт, абсурд капается (DQ-F04/JH32/KD08-10-230).
const capNum = (v, def, cap) => (Number.isFinite(v) && v > 0 ? Math.min(v, cap) : def);
const capInt = (v, def, cap) => (Number.isInteger(v) && v > 0 ? Math.min(v, cap) : def);

// ---------- Подавление повторов в error.log (пакет 6б) ----------
// Одинаковая (по нормализации: числа/кавычки не в счёт) строка —
// пишется раз в минуту; повторы считаются и помечаются ×N в
// следующей записи или сводной строкой flushExpired(). FATAL не
// подавляется никогда: строка краша обязана быть в логе всегда.
class LogRepeatSuppressor {
  constructor(opts) {
    const o = opts || {};
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.windowMs = capNum(o.windowMs, ERROR_LOG_REPEAT_MS, 86400000); // KD09-230
    this.maxEntries = capInt(o.maxEntries, ERROR_DEDUP_MAX_ENTRIES, 10000);
    this.entries = new Map(); // key -> {level, msg, windowStart, total, suppressed}
    this._evictedSummaries = []; // KD12-230: сводки вытесненных записей
  }
  // KW11-230: бросающий toString level/msg не роняет путь логирования.
  _safeStr(v, fallback) {
    try {
      return String(v == null || v === '' ? fallback : v);
    } catch {
      return fallback;
    }
  }
  key(level, msg) {
    return this._safeStr(level, 'ERROR') + '|' + normalizeErrorMessage(this._safeStr(msg, ''));
  }
  // DQ-F06-230: NaN-часы — не вечный suppress и не мгновенный expiry.
  _nowMs() {
    return readNow(this);
  }
  consider(level, msg) {
    // KD11-230: 'fatal'/' Fatal ' — тот же FATAL, регистр не плодит записи.
    const lvl = this._safeStr(level, 'ERROR').trim().toUpperCase() || 'ERROR';
    if (lvl === 'FATAL') return { write: true, suppressed: 0 };
    const nowMs = this._nowMs();
    const key = this.key(lvl, msg);
    const entry = this.entries.get(key);
    // KL10-230: откат часов (windowStart в будущем) — окно истекло, не вечный suppress.
    if (!entry || nowMs < entry.windowStart || nowMs - entry.windowStart >= this.windowMs) {
      const suppressed = entry ? entry.suppressed : 0;
      this.entries.set(key, {
        level: lvl,
        // EU25-230: msg kapowana i scrubowana.
        msg: scrubText(this._safeStr(msg, '').slice(0, 2000))
          .slice(0, 500)
          .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */,
        windowStart: nowMs,
        total: 1,
        suppressed: 0,
      });
      this.prune();
      return { write: true, suppressed };
    }
    entry.total += 1;
    entry.suppressed += 1;
    this.entries.delete(key); // LRU-порядок для prune (откат часов не вытесняет свежую)
    this.entries.set(key, entry);
    return { write: false, suppressed: entry.suppressed };
  }
  // Сводки по истёкшим окнам с подавленными повторами: вызывающий
  // пишет их в лог, чтобы счётчик не терялся, если ошибка прекратилась.
  // П23S-BE02: запись в лог не удалась (полный диск/нет прав) —
  // счётчик подавленных повторов не сбрасывается: возвращаем его в
  // запись, сводка уйдёт при следующей успешной записи/flushExpired.
  noteWriteFailed(level, msg, suppressed) {
    // DH1009-EN04: Infinity/абсурд капается конечным, msg scrub'ится
    // с предкапом (как consider EU25), сводки — кап 1000 (KD12).
    const n =
      typeof suppressed === 'number' && suppressed > 0
        ? Math.min(Number.isFinite(suppressed) ? Math.floor(suppressed) : 1000000, 1000000)
        : 0;
    if (!n) return;
    const lvl = this._safeStr(level, 'ERROR').trim().toUpperCase() || 'ERROR';
    const entry = this.entries.get(this.key(lvl, msg));
    if (entry) {
      entry.suppressed = Math.min(entry.suppressed + n, 2000000);
      entry.total = Math.min(entry.total + n, 2000001);
    } else {
      this._evictedSummaries.push({
        level: lvl,
        msg: scrubText(this._safeStr(msg, '').slice(0, 2000))
          .slice(0, 500)
          .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */,
        total: n + 1,
        suppressed: n,
      });
      if (this._evictedSummaries.length > 1000)
        this._evictedSummaries.splice(0, this._evictedSummaries.length - 1000);
    }
  }
  flushExpired() {
    const nowMs = this._nowMs();
    // KD12-230: сводки вытесненных отдаются здесь, не теряются.
    const out = this._evictedSummaries.splice(0);
    for (const [key, e] of this.entries) {
      if (nowMs >= e.windowStart && nowMs - e.windowStart < this.windowMs) continue; // KL10
      if (e.suppressed > 0) {
        out.push({ level: e.level, msg: e.msg, total: e.total, suppressed: e.suppressed });
      }
      this.entries.delete(key);
    }
    return out;
  }
  prune() {
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value; // LRU, не windowStart
      if (oldestKey === undefined) break;
      const e = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      // KD12-230: подавленные повторы вытесненной записи — в сводку.
      if (e && e.suppressed > 0) {
        this._evictedSummaries.push({
          level: e.level,
          msg: e.msg,
          total: e.total,
          suppressed: e.suppressed,
        });
        if (this._evictedSummaries.length > 1000) this._evictedSummaries.shift();
      }
    }
  }
}

// KW13/KW15-230: внешний detail — scrub, одна строка, кап:
// секрет и newline-инъекция фальшивой строки в отчёт не едут.
function cleanDetail(v, max) {
  let raw;
  try {
    raw = String(v == null ? '' : v);
  } catch {
    raw = '';
  }
  // ПLV5-230: undefined — 800, целое >=0 — кап, остальное — пусто.
  const cap = max === undefined ? 800 : Number.isInteger(max) && max >= 0 ? max : 0;
  return scrubText(raw.slice(0, 4000))
    .replace(/[\r\n]+/g, ' ')
    .slice(0, cap)
    .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */;
}
function safeErrMessage(e) {
  let m;
  try {
    m = e?.message ? e.message : 'ошибка';
  } catch {
    m = 'ошибка';
  }
  return cleanDetail(m, 300);
}

// ФB-2б: проверка раскладки вынесена из diagnostics.js (ratchet ≤600), поведение дословно.
async function runLayoutCheck(d, push, timed) {
  // 10. Раскладка: DOM-пробник главного окна и виджета (2.2.7). Геометрию собирает рендерер, вердикт считает self-check.js.
  try {
    if (typeof d.layoutProbe !== 'function') {
      push('layout', 'skip', 'Пробник раскладки недоступен.');
    } else {
      const layout = await timed(d.layoutProbe(), 10000, 'раскладка');
      if (!layout || typeof layout !== 'object') {
        push('layout', 'skip', 'Пробник раскладки недоступен — окно ещё не готово.');
      } else {
        const c = layout.counts && typeof layout.counts === 'object' ? layout.counts : {};
        // DH1009-EN06: битая запись issue — warn/skip по ней, не fail
        // всей проверки; мусорные счётчики дословно не печатаются.
        const rawIssues = Array.isArray(layout.issues) ? layout.issues : [];
        const validIssues = rawIssues.filter(
          (i) => i && typeof i === 'object' && !Array.isArray(i),
        );
        const examples = validIssues
          .slice(0, 3)
          .map(
            (i) =>
              (i.scope === 'widget' ? 'виджет: ' : 'главное окно: ') +
              String(i.label == null ? '' : i.label)
                .slice(0, 120)
                .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */ +
              ' — ' +
              String(i.detail == null ? '' : i.detail)
                .slice(0, 200)
                .replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */,
          )
          .join('; ');
        const countOk = (k) =>
          c[k] == null || (Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 1000000);
        const countText = (k) =>
          c[k] == null
            ? 'не доказано'
            : countOk(k)
              ? String(Math.floor(c[k]))
              : 'не доказано'; /* DH0106D17-ZLN36 */
        const badCounts = [
          'overlaps',
          'clipped',
          'clippedSevere',
          'smallTargets',
          'lowContrast',
        ].some((k) => c[k] != null && (!countOk(k) || c[k] > 0));
        const badIssues =
          (layout.issues != null && !Array.isArray(layout.issues)) ||
          validIssues.length !== rawIssues.length;
        // DH0106D17-ZLN36: ok только с полными counts и issues-массивом.
        const countsComplete =
          layout.counts &&
          typeof layout.counts === 'object' &&
          ['overlaps', 'clipped', 'clippedSevere', 'smallTargets', 'lowContrast'].every(
            (k) => Number.isFinite(c[k]) && c[k] >= 0,
          ) &&
          Array.isArray(layout.issues);
        if (
          layout.status === 'ok' &&
          countsComplete &&
          !badCounts &&
          !badIssues &&
          !(layout.issues || []).length
        ) {
          push('layout', 'ok', 'Наложений, обрезок, мелких целей и низкого контраста не найдено.');
        } else {
          push(
            'layout',
            layout.status === 'fail' ? 'fail' : 'warn',
            'Наложений: ' +
              countText('overlaps') +
              ', обрезок текста: ' +
              countText('clipped') +
              ', целей меньше 24×24: ' +
              countText('smallTargets') +
              ', низкого контраста: ' +
              countText('lowContrast') +
              (examples ? '. Примеры: ' + examples + '.' : '.'),
          );
        }
      }
    }
  } catch (e) {
    push('layout', 'fail', 'Проверка не выполнилась: ' + (e && e.message ? e.message : 'ошибка'));
  }
}

// П23S-BE02: писатель error.log — результат appendLogRotated
// проверяется (state.writeFailed), подавленные повторы при неудачной
// записи не сбрасываются (suppressor.noteWriteFailed), сводки ×N
// добиваются flushSummaries. deps: {path, maxBytes, formatLine,
// redact, suppressor, note, append, keepBytes}.
function createErrorLog(deps) {
  const d = deps || {};
  const state = { writeFailed: false };
  const noteRaw = typeof d.note === 'function' ? d.note : () => {};
  const note = (e) => {
    try {
      noteRaw(e);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      /* DH1009-EN05: note не роняет писатель лога */
    }
  };
  function writeErrorLogLine(level, text) {
    // DH1009-EN05: битый форматтер/append — writeFailed, не throw наружу.
    try {
      const line = d.formatLine(level || 'ERROR', 'main', text);
      const r = d.append(d.path, line, d.maxBytes, d.keepBytes);
      state.writeFailed = !(r && r.ok) || !!(r && (r.oversize || r.trimFailed)); // П26EK-VA09
    } catch (e) {
      state.writeFailed = true;
      note(e);
    }
    return !state.writeFailed;
  }
  function logAppError(level, msg) {
    let clean;
    try {
      // П25DE-RM07: предкап до чистки — мегабайтный стек не вешает main,
      // строка лога всё равно капится formatLogLine.
      clean = d.redact(
        typeof msg === 'string' && msg.length > 32000
          ? msg.slice(0, 32000).replace(/[\ud800-\udbff]$/, '') /* DH1906D16-ZHD03 */ + ' [усечено]'
          : msg,
      );
    } catch (e) {
      note(e);
      clean = '[redact failed]';
    }
    if (typeof clean !== 'string') {
      try {
        clean = String(clean == null ? '' : clean);
      } catch (_e) {
        clean = '';
      }
    }
    let decision = { write: true, suppressed: 0 };
    try {
      decision = d.suppressor.consider(level || 'ERROR', clean);
    } catch (e) {
      note(e); // подавление не должно терять лог
    }
    // DH1009-EN05: decision=null/мусор — пишем строку, не TypeError.
    if (!decision || typeof decision !== 'object' || typeof decision.write !== 'boolean')
      decision = { write: true, suppressed: 0 };
    if (!Number.isFinite(decision.suppressed) || decision.suppressed < 0)
      decision = { write: decision.write, suppressed: 0 };
    if (!decision.write) return;
    const suffix =
      decision.suppressed > 0
        ? ' (×' + (decision.suppressed + 1) + ' за минуту, повторы подавлены)'
        : '';
    const wrote = writeErrorLogLine(level, clean + suffix);
    if (!wrote && decision.suppressed > 0 && typeof d.suppressor.noteWriteFailed === 'function') {
      try {
        d.suppressor.noteWriteFailed(level || 'ERROR', clean, decision.suppressed);
      } catch (e) {
        note(e);
      }
    }
    try {
      console.log('[app-error] ' + sanitizeLogText(clean + suffix)); // сырой перевод строки/ANSI в console не печатается
    } catch (e) {
      note(e);
    }
  }
  function flushSummaries() {
    // DH1009-EN05: flushExpired=null/бросок — не наружу.
    let summaries = [];
    try {
      summaries = d.suppressor.flushExpired();
    } catch (e) {
      note(e);
      return;
    }
    if (!Array.isArray(summaries)) return;
    summaries.forEach((s, idxSummary) => {
      if (!s || typeof s !== 'object') return;
      const firstLine = String(s.msg || '')
        .split('\n')[0]
        .slice(0, 300)
        .replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 */
      const total = Number.isFinite(s.total) && s.total >= 0 ? Math.floor(s.total) : 0;
      const suppressed =
        Number.isFinite(s.suppressed) && s.suppressed > 0
          ? Math.floor(s.suppressed)
          : Math.max(0, total - 1);
      const wrote =
        idxSummary < 1000 &&
        writeErrorLogLine(s.level, 'повторы подавлены: ×' + total + ' за минуту — ' + firstLine);
      if (!wrote && suppressed > 0 && typeof d.suppressor.noteWriteFailed === 'function') {
        // Неудачная запись сводки счётчик не теряет: возврат в suppressor,
        // как обычная запись, повторный flush при живом диске допишет.
        try {
          d.suppressor.noteWriteFailed(s.level || 'ERROR', s.msg || firstLine, suppressed);
        } catch (e) {
          note(e);
        }
      }
    });
  }
  return { logAppError, writeErrorLogLine, flushSummaries, state };
}

// HG03-230: структурный вердикт тела latest.yml для диагностики
// канала exe (паритет web checkUpdateChannel + пин репозитория):
// version + files[] с .exe нашего репозитория той же версии + sha512.
// Одна строка version — не здоровый канал; staging<100 — поэтапный
// выход (warn у вызывающего), битый staging — не ok.
function updateChannelBodyVerdict(text) {
  const ymlText = typeof text === 'string' ? text : '';
  // П27HT-YP05/YP06 + П27HV: версия — вся строка целиком строгой
  // semver-формы гейта (кавычки парные, prerelease/build по правилам,
  // комментарий YAML допустим), дубль ключа version — битый канал,
  // включая ключ в кавычках и explicit-key форму.
  const verLines = [...ymlText.matchAll(/^(?:\?[ \t]+)?['"]?version['"]?[ \t]*:/gm)];
  const verRaw =
    verLines.length === 1
      ? /^version:[ \t]*(['\"]?)v?((0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?)\1[ \t]*(?:#.*)?$/m.exec(
          /* DH1726D16-ZFS03 */
          ymlText,
        )
      : null;
  // biome-ignore format: DH0729D16-WS02 грамматика установщика и капы 65535 компактно (лимит строк)
  const verM = verRaw && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(0|[1-9]\d*))?$/.test(verRaw[2].split('+')[0]) && verRaw[2].split('+')[0].split(/[-.]/) /* DH1429D16-ZED01 */.filter((x) => /^\d+$/.test(x)).every((n) => Number(n) <= 65535) ? [verRaw[0], verRaw[2].split('+')[0]] : null; /* DH1429D16-ZED01 ассет и тег — по ядру версии */
  const urlLines = [...ymlText.matchAll(/^\s*-?\s*url:\s*['"]?([^\s'"]+)['"]?\s*$/gm)].map(
    (m) => m[1],
  );
  // П27HT-YP03/YP04/YP10: каждая запись files[] — наш установщик ровно
  // BlitzStats-Setup-<version>.exe (допустим суффикс арки), без порта,
  // чужая запись или чужое имя — не structuralOk, паритет web и гейта.
  const hasPinnedExe =
    !!verM &&
    urlLines.length > 0 &&
    urlLines.every((u) => {
      try {
        const exeUrl = new URL(u);
        const asset = exeUrl.pathname.split('/').pop() || '';
        // biome-ignore format: DH0729D16-WS03 расширение без регистра компактно (лимит строк)
        const assetOk = new RegExp('^BlitzStats-Setup-' + verM[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:-(?:x64|arm64|ia32))?\\.[eE][xX][eE]$').test(asset);
        return (
          exeUrl.protocol === 'https:' &&
          !exeUrl.username &&
          !exeUrl.password &&
          !exeUrl.port &&
          !exeUrl.search &&
          !exeUrl.hash &&
          exeUrl.hostname === 'github.com' &&
          assetOk &&
          // П24BK-NH06: версия — сегмент релиза, sha512 — у записи exe.
          (exeUrl.pathname ===
            '/Atomscar/blitz-stats-releases/releases/download/v' + verM[1] + '/' + asset ||
            exeUrl.pathname ===
              '/Atomscar/blitz-stats-releases/releases/download/' + verM[1] + '/' + asset)
        );
      } catch (_e) {
        return false;
      }
    });
  const hasSha =
    [
      ...ymlText.matchAll(
        /^\s*-\s+url:\s*['"]?([^\s'"]+)['"]?\s*$([\s\S]*?)(?=^\s*-\s+url:|^\S|$(?![\s\S]))/gm,
      ),
    ].length > 0 &&
    [
      ...ymlText.matchAll(
        /^\s*-\s+url:\s*['"]?([^\s'"]+)['"]?\s*$([\s\S]*?)(?=^\s*-\s+url:|^\S|$(?![\s\S]))/gm,
      ),
    ].every(
      (entry) =>
        /\.exe$/i.test(entry[1]) /* DH0106D17-ZLN37 sha512 у каждой записи */ &&
        /^\s+sha512:\s*(?:[A-Za-z0-9+/]{86}(?:==|[A-Za-z0-9+/]{2})|[0-9a-fA-F]{128})\s*$/m.test(
          entry[2],
        ),
    ); // П24BK-NH06
  const hasFilesStructure = [
    /^files:\s*$/m,
    /^\s+-\s+url:\s*['"]?https:\/\//m,
    /^\s+sha512:\s*\S+/m,
  ].every((re) => re.test(ymlText));
  // П27HT-YP01/YP02 + П27HV: staging — только целый 0..100 и только
  // один ключ (включая ключ в кавычках), дробь и дубль — битый канал;
  // валидные формы гейта (50.0, 1e2, 0x32, якорь/тег, комментарий)
  // диагностика ложно не режет — паритет classifyStagingPercentage.
  const stagingLines = [...ymlText.matchAll(/^(?:\?[ \t]+)?['"]?stagingPercentage['"]?[ \t]*:/gm)];
  const stagingM =
    stagingLines.length === 1
      ? /^stagingPercentage:[ \t]*(?:&[A-Za-z0-9_-]+[ \t]+|!!(?:int|float)[ \t]+)?([+-]?(?:0[xX][0-9a-fA-F]+|0[oO][0-7]+|0[bB][01]+|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?))[ \t]*(?:#.*)?$/m.exec(
          ymlText,
        )
      : null;
  const stagingNum = stagingM ? Number(stagingM[1]) : null;
  const staging = stagingNum != null && Number.isInteger(stagingNum) ? stagingNum : null;
  const stagingBad =
    stagingLines.length > 0 && (staging == null || !(staging >= 0 && staging <= 100));
  return {
    version: verM ? verM[1] : null,
    structuralOk: !!verM && hasPinnedExe && hasSha && hasFilesStructure && !stagingBad,
    staging,
  };
}

// HG06-230: офлайн-файл «на месте» — существует и не пуст: файл
// размером 0 и пустой каталог фонов — битый комплект, не ok.
function offlineAssetBad(filePath, deps) {
  const d = deps && typeof deps === 'object' ? deps : {};
  const fs = require('node:fs');
  const existsSync = typeof d.existsSync === 'function' ? d.existsSync : fs.existsSync;
  const statSync = typeof d.statSync === 'function' ? d.statSync : fs.statSync;
  const readdirSync = typeof d.readdirSync === 'function' ? d.readdirSync : fs.readdirSync;
  try {
    if (!existsSync(filePath)) return true;
    const st = statSync(filePath);
    if (st && typeof st.isDirectory === 'function' && st.isDirectory())
      return readdirSync(filePath).length === 0;
    return !st || !(st.size > 0);
  } catch (_e) {
    return true;
  }
}

// ---------- П24Q-1279: Node process.report (useful №1279) ----------
// Дыра самодиагностики «main умер/завис, в логе пусто»: встроенный
// diagnostic report даёт стеки, кучу V8 и libuv-хэндлы без новой
// зависимости. Критично: по умолчанию отчёт содержит
// environmentVariables сырым process.env — excludeEnv=true ставится
// ПЕРВЫМ, до reportOnFatalError и до любой записи; записанный JSON
// дополнительно проходит scrubObject (режет environmentVariables по
// имени) и текстовую чистку вызывающего. Файл только локальный, в
// каталоге логов, ротация — последние 5. Renderer/GPU не покрывает.
const PROCESS_REPORT_KEEP = 5;
function setupProcessReport(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const report = o.report || (typeof process !== 'undefined' ? process.report : null);
  const directory = typeof o.directory === 'string' && o.directory ? o.directory : '';
  if (!report || !directory) return { ok: false, reason: 'no-report-or-directory' };
  try {
    report.excludeEnv = true; // П24Q-1279: первым, до включения записи
    report.excludeNetwork = true;
    const fs = require('node:fs');
    fs.mkdirSync(directory, { recursive: true });
    report.directory = directory;
    report.compact = true;
    // П26EK-VA04: fatal-запись Node идёт мимо scrubObject/текстовой
    // чистки — выключена; остаётся очищенный ручной writeProcessReport.
    // Старые отчёты обоих видов имён ротируются при старте.
    report.reportOnFatalError = false;
    pruneProcessReports(directory);
    return { ok: true, directory };
  } catch (_e) {
    return { ok: false, reason: 'setup-failed' };
  }
}
function pruneProcessReports(directory, keep) {
  const cap = capInt(keep, PROCESS_REPORT_KEEP, 50);
  try {
    const fs = require('node:fs');
    const path = require('node:path');
    const files = fs
      .readdirSync(directory)
      .filter((f) => /^report[.-].*\.json$/.test(f)) // П26EK-VA04 имя Node report.<дата>.<pid>.json тоже ротируется
      .map((f) => {
        // П28KG28-KO06: слоты ротации занимают только обычные файлы:
        // каталог/симлинк report-*.json настоящие отчёты не вытесняет
        // и сам ротацией не удаляется (как карантин store).
        try {
          const st = fs.lstatSync(path.join(directory, f));
          if (!st.isFile() || st.isSymbolicLink()) return null;
          return { f, mtime: st.mtimeMs };
        } catch (_e) {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    let removed = 0;
    for (const item of files.slice(cap)) {
      try {
        fs.unlinkSync(path.join(directory, item.f));
        removed += 1;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        /* файл уже ушёл — ротация не роняет приложение */
      }
    }
    return { ok: true, kept: Math.min(files.length, cap), removed };
  } catch (_e) {
    return { ok: false, kept: 0, removed: 0 };
  }
}
function writeProcessReport(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const report = o.report || (typeof process !== 'undefined' ? process.report : null);
  const directory = typeof o.directory === 'string' && o.directory ? o.directory : '';
  if (!report || typeof report.getReport !== 'function' || !directory)
    return { ok: false, reason: 'no-report-or-directory' };
  try {
    report.excludeEnv = true; // П24Q-1279: даже если setup не вызывался
    const fs = require('node:fs');
    const path = require('node:path');
    fs.mkdirSync(directory, { recursive: true });
    const raw = report.getReport(o.error instanceof Error ? o.error : undefined);
    const clean = DiagCore2.scrubObject(raw);
    let text = JSON.stringify(clean);
    if (typeof o.scrub === 'function') text = String(o.scrub(text));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    // П28KG28-KO06: имя непредсказуемо (crypto-хвост), запись wx+0600
    // с fchmod (umask не расширяет и не зануляет): пред-подсаженный
    // симлинк по угаданному имени содержимое отчёта не получает.
    const crypto = require('node:crypto');
    let file = null;
    for (let i = 0; i < 8 && !file; i++) {
      const tail = crypto.randomBytes(8).toString('hex');
      const candidate = path.join(directory, `report-${stamp}-${process.pid}-${tail}.json`);
      let fd = null;
      try {
        fd = fs.openSync(candidate, 'wx', 0o600);
        if (typeof fs.fchmodSync === 'function') fs.fchmodSync(fd, 0o600);
        fs.writeFileSync(fd, text, 'utf8');
        fs.closeSync(fd);
        fd = null;
        file = candidate;
      } catch (e) {
        if (fd != null) fs.closeSync(fd);
        if (!e || e.code !== 'EEXIST') throw e;
      }
    }
    if (!file) return { ok: false, reason: 'write-failed' };
    pruneProcessReports(directory, PROCESS_REPORT_KEEP);
    return { ok: true, file, bytes: Buffer.byteLength(text, 'utf8') };
  } catch (_e) {
    return { ok: false, reason: 'write-failed' };
  }
}

module.exports = {
  setupProcessReport, // П24Q-1279
  writeProcessReport, // П24Q-1279
  pruneProcessReports, // П24Q-1279
  PROCESS_REPORT_KEEP, // П24Q-1279
  offlineAssetBad,
  updateChannelBodyVerdict,
  runLayoutCheck,
  MAX_QUEUE,
  MAX_REPORT_BYTES,
  ERROR_DEDUP_WINDOW_MS,
  ERROR_REPORT_MAX_PER_HOUR,
  FLUSH_BACKOFF_BASE_MS,
  FLUSH_BACKOFF_MAX_MS,
  cleanDetail,
  safeErrMessage,
  ERROR_DEDUP_MAX_ENTRIES,
  ERROR_LOG_REPEAT_MS,
  LogRepeatSuppressor,
  readNow,
  capNum,
  capInt,
  createErrorLog, // П23S-BE02
};
