// section-a12-watch-core.js — ядро А12, вынесено дословно из
// section-a12-watch.js (распил 13 Dec 2026, section-a12-watch.js
// 605 строк > лимита 600): безопасное имя реплея и настройки
// раздела А12 (дефолты свежего store, пресеты попапа, нормализация).
// Чистые функции/константы без Electron/DOM; section-a12-watch.js
// реэкспортирует их как прежний API (те же ссылки).

function num(v) {
  // ПВОТЧ230: строгое число — Number(null)/Number('')===0 превращали час
  // автосброса в полночь вместо дефолта 06:00.
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// ПВОТЧ230: имя реплея — только basename внутри папки, без traversal.
function safeReplayName(name) {
  const n = typeof name === 'string' ? name : '';
  // FZ16-230: имя длиннее 255 — не файл Windows.
  if (n.length > 255) return null;
  // CP30: control/bidi/Cf в имени — отказ.
  // ПCG1-230: drive-relative (C:evil) и двоеточие вообще — не basename.
  if (!n || n === '.' || n === '..' || /[/\\:]/.test(n) || /[\p{Cc}\p{Cf}]/u.test(n)) return null;
  if (!n.toLowerCase().endsWith('.wotbreplay')) return null;
  // EW13-230: pusty stem i zarezerwowane nazwy Windows (CON/PRN/AUX/
  // NUL/COM1-9/LPT1-9, tez z rozszerzeniem) odrzucane.
  const stem = n.slice(0, -'.wotbreplay'.length);
  if (!stem.trim()) return null;
  // FZ16-230: 'COM1 .wotbreplay' — Windows всё равно видит COM1.
  // KS20-230: та же полная список устройств, что scoutPathError:
  // CONIN$/CONOUT$/CLOCK$/COM0/LPT0 — тоже устройства Windows.
  if (
    /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i.test(
      stem.trimEnd().normalize('NFKC') /* DH1859D16-ZGZ03 */,
    )
  )
    return null;
  return n;
}

// ---------- настройки А12 (дефолты свежего store) ----------
// AO31: экспортируемые константы нельзя переписать снаружи. Proxy с
// игнорирующим set вместо freeze: freeze в strict-mode бросает у
// вызывающего, а мутация дефолтов всё равно не должна проходить.
function readonlyView(obj) {
  // KX14-230: freeze честный — preventExtensions включает режим, в
  // котором defineProperty реально применяется; вне freeze не врёт.
  let freezing = false;
  const view = new Proxy(obj, {
    set: () => true,
    deleteProperty: () => true,
    preventExtensions: (t) => {
      freezing = true;
      Object.preventExtensions(t);
      return true;
    },
    defineProperty: (t, k, desc) => (freezing ? Reflect.defineProperty(t, k, desc) : true),
    // GR14-230: мутаторы массива не врут возвратом (push возвращал 5 при
    // длине 4): честный no-op с фактической длиной/видом.
    get: (t, k, r) => {
      if (Array.isArray(t) && typeof k === 'string') {
        if (k === 'push' || k === 'unshift') return () => t.length;
        if (k === 'pop' || k === 'shift') return () => undefined;
        if (k === 'splice') return () => [];
        if (['sort', 'reverse', 'fill', 'copyWithin'].includes(k)) return () => view;
      }
      return Reflect.get(t, k, r);
    },
  });
  return view;
}
const A12_DEFAULTS = readonlyView({
  replayDir: '',
  replayWatch: false,
  sessionAutoResetHour: 6,
  popupPreset: 'standard',
});
const POPUP_PRESETS = readonlyView(
  [
    { id: 'standard', label: 'Стандартный попап', template: 'always', durationSec: 6 },
    { id: 'compact', label: 'Короткий попап', template: 'always', durationSec: 3 },
    { id: 'record', label: 'Попап только при рекорде', template: 'record', durationSec: 8 },
    { id: 'off', label: 'Попап выключен', template: 'off', durationSec: 6 },
  ].map(readonlyView),
);
function normalizeA12Settings(s) {
  const o = s && typeof s === 'object' ? s : {};
  // JC01-04-230: поля снимком один раз, бросающий getter — дефолт.
  const get = (k) => {
    try {
      return o[k];
    } catch {
      return undefined;
    }
  };
  const hour = num(get('sessionAutoResetHour'));
  const replayDirRaw = get('replayDir');
  // ПDH0114D16-SW08: путь в кавычках (копирование из Проводника
  // «"C:\\Games\\replays"») принимается без кавычек, а не превращается
  // молча в пустоту; относительный путь по-прежнему отклоняется ниже
  // и называется пользователю в UI.
  const replayDirTrim = typeof replayDirRaw === 'string' ? replayDirRaw.trim() : '';
  const replayDir =
    replayDirTrim.length >= 2 &&
    ((replayDirTrim.startsWith('"') && replayDirTrim.endsWith('"')) ||
      (replayDirTrim.startsWith("'") && replayDirTrim.endsWith("'")))
      ? replayDirTrim.slice(1, -1).trim()
      : replayDirTrim;
  // MAXE3-230: sessionModes удалён (вариант Б) — без UI/потребителя не воскресает.
  const popupPreset = get('popupPreset');
  return {
    // CP31/KX15-230: только абсолютный путь без .., %VAR% и
    // drive-relative (C:replays) — watcher не зависит от cwd/env.
    replayDir:
      replayDir.length <= 4096 &&
      !/[\p{Cc}\p{Cf}\u2065]/u.test(replayDir) &&
      !/%[^%]+%/.test(replayDir) &&
      !replayDir.split(/[\\/]/).includes('..') &&
      // ПLR17-230: namespace устройств Windows (\\?\, \\.\ и
      // forward-slash варианты) — не папка реплеев.
      !/^[\\/]{2}[?.][\\/]/.test(replayDir) &&
      // DH0824D16-ZL01: папка реплеев — не устройство Windows
      // (C:\\CON, C:\\AUX\\replays, \\host\\share\\NUL): тот же
      // класс, что IPC-пути; POSIX-папка с именем con законна.
      !(
        (/^[A-Za-z]:[\\/]/.test(replayDir) &&
          replayDir
            .split(/[\\/]/)
            .slice(1)
            .some((seg) =>
              /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i.test(
                seg.replace(/[. ]+$/, ''),
              ),
            )) ||
        (/^\\\\[^\\]+\\[^\\]+/.test(replayDir) &&
          replayDir
            .split(/[\\/]/)
            .slice(4)
            .some((seg) =>
              /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i.test(
                seg.replace(/[. ]+$/, ''),
              ),
            ))
      ) &&
      (/^[A-Za-z]:[\\/]/.test(replayDir) ||
        /^\\\\[^\\]+\\[^\\]+/.test(replayDir) ||
        replayDir.startsWith('/'))
        ? replayDir
        : '',
    replayWatch: get('replayWatch') === true,
    sessionAutoResetHour:
      hour != null && hour >= 0 && hour <= 23
        ? Math.floor(hour)
        : A12_DEFAULTS.sessionAutoResetHour,
    popupPreset: POPUP_PRESETS.some((p) => p.id === popupPreset) ? popupPreset : 'standard',
  };
}
function popupPresetById(id) {
  return POPUP_PRESETS.find((p) => p.id === id) || POPUP_PRESETS[0];
}

// DH0904-DB06: отбор начального скана — новейшие по mtime ВСЕХ
// невиданных (переименованный свежий бой не теряется из-за имени);
// бюджет stat — общий на невиданных и виденных; недосканированное
// возвращается unscanned/unscannedSeen и виденным не помечается. Чистая
// функция: мутации seenSig применяет вызывающий по adopted/overflow.
function selectInitialScanCandidates(
  unseen,
  seenNamesIn,
  statBudgetIn,
  fileSig,
  seenSig,
  seenKey,
  seenNoSig,
  maxInitial,
) {
  const candidates = [];
  const adopted = [];
  const unscanned = [];
  const unscannedSeen = [];
  const mtimeOf = (sig) => (sig ? Number(sig.split(':')[1]) || 0 : 0);
  let statBudget =
    typeof statBudgetIn === 'number' && Number.isFinite(statBudgetIn)
      ? Math.max(0, Math.floor(statBudgetIn))
      : 0;
  for (const name of unseen) {
    if (statBudget <= 0) {
      unscanned.push(name);
      continue;
    }
    statBudget -= 1;
    const sig = fileSig(name);
    candidates.push({ name: name, sig: sig, mtime: mtimeOf(sig) });
  }
  const seenNames = seenNamesIn.slice().sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  for (const name of seenNames) {
    if (statBudget <= 0) {
      unscannedSeen.push(name);
      continue;
    }
    statBudget -= 1;
    const sig = fileSig(name);
    if (sig && seenSig.get(seenKey(name)) === sig) continue;
    if (seenSig.get(seenKey(name)) === seenNoSig) {
      if (sig) adopted.push({ name: name, sig: sig });
      continue; // GR13-230: уже доставлен, сигнатуру усыновили
    }
    candidates.push({ name: name, sig: sig, mtime: mtimeOf(sig) });
  }
  candidates.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
  return {
    fresh: candidates.slice(0, maxInitial),
    overflow: candidates.slice(maxInitial),
    adopted: adopted,
    unscanned: unscanned,
    unscannedSeen: unscannedSeen,
  };
}

// Применение отбора: усыновлённые сигнатуры и overflow помечаются
// виденными (overflow — честно вне окна ленты, по измеренному mtime).
function applyInitialScanPick(seenSig, seenKey, picked, maxEntries) {
  const cap =
    typeof maxEntries === 'number' && Number.isFinite(maxEntries) && maxEntries > 0
      ? Math.floor(maxEntries)
      : Infinity;
  for (const c of picked.adopted) seenSig.set(seenKey(c.name), c.sig);
  for (const c of picked.overflow) {
    if (!c.sig) continue;
    const k = seenKey(c.name);
    if (!seenSig.has(k) && seenSig.size >= cap) continue;
    seenSig.set(k, c.sig);
  }
}

// JC08/JC09-230: бросающий log не пропагандирует; переводы строк и
// управляющие символы не дают log-injection.
function createWatchLog(rawLog) {
  const scrubLine = (v) =>
    String(v == null ? '' : v)
      .replace(/[\r\n\u2028\u2029]+/g, ' ')
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы в логе запрещены намеренно
      .replace(/[\u0000-\u001f\u007f]/g, ' ');
  const errText = (e) => {
    try {
      const m = e && typeof e === 'object' ? e.message : null;
      return scrubLine(typeof m === 'string' && m ? m : e);
    } catch (err) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(err);
      return 'unknown error';
    }
  };
  const log = (msg) => {
    try {
      rawLog(scrubLine(msg));
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  };
  return { scrubLine: scrubLine, errText: errText, log: log };
}

module.exports = {
  safeReplayName,
  A12_DEFAULTS,
  POPUP_PRESETS,
  normalizeA12Settings,
  popupPresetById,
  selectInitialScanCandidates,
  applyInitialScanPick,
  createWatchLog,
};
