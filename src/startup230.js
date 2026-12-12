// startup230.js — 2.3.0 пакет П9 (скорость открытия), main-сторона.
// п.155 Node compile cache: включение функцией, НЕ top-level побочным
//   эффектом. Wiring — в main.js сразу после noteSwallowedError, ДО
//   остальных локальных require, иначе кэш не покроет уже загруженные
//   модули; сам startup230.js при этом грузится без кэша — он мал:
//     const Startup230 = require('./startup230.js');
//     Startup230.enableNodeCompileCache({
//       dir: require('path').join(
//         require('electron').app.getPath('userData'), 'compile-cache'),
//     });
//   Альтернатива без кода: env NODE_COMPILE_CACHE=<каталог> при запуске.
//   Отключение: NODE_DISABLE_COMPILE_CACHE=1 (стандарт Node) или
//   BLITZ_DISABLE_COMPILE_CACHE=1 (также 'true'). Кэш привязан к версии
//   Node/Electron: после OTA-обновления Electron старый кэш Node просто
//   игнорирует и пересобирает — ручная чистка не нужна, битый кэш не
//   роняет старт (enableCompileCache возвращает статус FAILED).
// п.156 asar.ordering: список горячих файлов начала загрузки; тот же
//   порядок записан в asar-ordering.txt, на который ссылается
//   build.asar.ordering в package.json (electron-builder) и который
//   читает tools/pack-asar.js (ручная упаковка). Тест сверяет список,
//   файл и build.files, чтобы они не разошлись. Автозапуск (вторая
//   половина п.156) уже есть: autostart.js.

const fs = require('node:fs');
const path = require('node:path');

// Порядок = порядок первого обращения при холодном старте: манифест,
// main и preload, первый экран, модули top-level require main.js,
// renderer-модули первого экрана, логотип/заголовок/иконка, updater.
// Файлы, которых нет в списке, @electron/asar кладёт после — в своём
// порядке; список не обязан быть полным, но обязан быть честным:
// каждая строка существует и покрыта build.files (проверяет тест).
// Фронт AD: все eager top-level require main.js (первые ~140 строк)
// обязаны быть в списке — иначе «горячие первыми» частично врёт.
const ASAR_ORDERING = Object.freeze([
  'package.json',
  'main.js',
  'preload.js',
  'startup230.js',
  'renderer/index.html',
  'celebrate.js',
  'popup-card.js',
  'renderer/p1-features.js',
  'renderer/game-features.js',
  'renderer/tank-specs.js',
  'discord-rpc.js',
  'hotkeys.js',
  'game-detect.js',
  'trend.js',
  'section-a.js',
  'section-a3.js',
  'section-a4.js',
  'section-a12-main.js',
  'renderer/section-p6.js',
  'renderer/section-p6-ui.js', // ПBA-230: целостность UI-секции П6
  'renderer/charts228.js',
  'renderer/pt228.js',
  'renderer/pe228.js',
  'renderer/pek228.js',
  'renderer/pd228.js',
  'section-p6-main.js',
  'section-a13-main.js',
  'diagnostics.js',
  'integrity.js',
  'delta-update.js',
  'settings-validate.js',
  'key-layout.js',
  'self-check.js',
  'atomic-write.js',
  'net-fetch.js',
  'log-rotate.js',
  'stability.js',
  'automation.js',
  'wiring230.js',
  'ipc-validate.js',
  'report-outbox.js',
  'auto-refresh.js',
  'renderer/tank-filter229.js',
  'renderer/coach229.js',
  'renderer/replay-analytics229.js',
  'autostart.js',
  'widget-advice.js',
  'dedupe228.js',
  'widget-extras.js',
  'widget-layout.js',
  'widget-reliability.js',
  'server-snapshots.js',
  'career-floor.js',
  'wg-accuracy.js',
  'pm228.js',
  'pr228.js',
  'ps228.js',
  'renderer/perf230.js',
  'assets/logo-3d.webp',
  'assets/title-blitz-stats.png',
  'assets/icon.png',
  'assets/tray-icon.png',
  'changelog.json',
  'node_modules/electron-updater/package.json',
  'node_modules/electron-updater/out/main.js',
]);

const COMPILE_CACHE_STATUS_NAMES = Object.freeze({
  0: 'FAILED',
  1: 'ENABLED',
  2: 'ALREADY_ENABLED',
  3: 'DISABLED',
});

function isDisabledValue(v) {
  return typeof v === 'string' && (v.trim() === '1' || v.trim().toLowerCase() === 'true');
}
function isAbsoluteDir(dir) {
  return (
    typeof dir === 'string' &&
    dir.trim() !== '' &&
    (path.isAbsolute(dir) || path.win32.isAbsolute(dir))
  );
}

// Включение compile cache. nodeModule/env инжектятся для тестов.
// Возвращает {ok, status, statusName, dir, reason?}; не бросает:
// скорость открытия не должна становиться причиной падения старта.
// Весь доступ к opts/env/nodeModule — внутри try (бросающие геттеры),
// dir — только непустая абсолютная строка, статус — только целое 0–3,
// созданный нами каталог при неудаче убирается.
function enableNodeCompileCache(opts) {
  let dir = null;
  let dirExisted = false;
  let dirTouched = false;
  try {
    const o = opts && typeof opts === 'object' ? opts : {};
    const env = o.env == null ? process.env : o.env;
    const rawDir = o.dir;
    const dirInvalid = rawDir != null && !isAbsoluteDir(rawDir);
    dir = dirInvalid ? null : rawDir == null ? null : rawDir;
    if (
      env &&
      (isDisabledValue(env.NODE_DISABLE_COMPILE_CACHE) ||
        isDisabledValue(env.BLITZ_DISABLE_COMPILE_CACHE))
    ) {
      return {
        ok: false,
        status: 3,
        statusName: 'DISABLED',
        dir: dir,
        reason: 'disabled-by-env',
      };
    }
    if (dirInvalid) {
      return {
        ok: false,
        status: 0,
        statusName: 'FAILED',
        dir: null,
        reason: 'invalid-dir: нужна непустая абсолютная строка',
      };
    }
    let nodeModule = o.nodeModule == null ? null : o.nodeModule;
    if (!nodeModule) {
      try {
        nodeModule = require('node:module');
      } catch (err) {
        return {
          ok: false,
          status: null,
          statusName: null,
          dir: dir,
          reason: 'no-node-module: ' + String((err && err.message) || err).slice(0, 120),
        };
      }
    }
    if (typeof nodeModule.enableCompileCache !== 'function') {
      // Node < 22.1 / старый Electron: честно «не поддерживается».
      return { ok: false, status: null, statusName: null, dir: dir, reason: 'unsupported-node' };
    }
    if (dir) {
      dirExisted = fs.existsSync(dir);
      dirTouched = true;
      fs.mkdirSync(dir, { recursive: true });
    }
    const result = dir ? nodeModule.enableCompileCache(dir) : nodeModule.enableCompileCache();
    // Node >= 22.1: {status, directory, message?}; ранние формы — число.
    const rawStatus = result && typeof result === 'object' ? result.status : result;
    const status =
      Number.isInteger(rawStatus) && rawStatus >= 0 && rawStatus <= 3 ? rawStatus : null;
    const resultDir =
      result && typeof result === 'object' && typeof result.directory === 'string'
        ? result.directory
        : dir;
    const message =
      result && typeof result === 'object' && typeof result.message === 'string'
        ? result.message.slice(0, 200)
        : null;
    const ok = status === 1 || status === 2;
    if (!ok && dir && dirTouched && !dirExisted) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // Очистка не должна маскировать исходную неудачу.
      }
    }
    if (status == null) {
      return {
        ok: false,
        status: Number.isInteger(rawStatus) ? rawStatus : null,
        statusName: 'FAILED',
        dir: resultDir,
        reason: message || 'unknown compile cache status: ' + String(rawStatus),
      };
    }
    return {
      ok: ok,
      status: status,
      statusName: COMPILE_CACHE_STATUS_NAMES[status],
      dir: resultDir,
      reason: ok
        ? undefined
        : message || (status === 3 ? 'compile cache disabled' : 'compile cache failed'),
    };
  } catch (err) {
    if (dir && dirTouched && !dirExisted) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // См. выше: исходная ошибка важнее очистки.
      }
    }
    return {
      ok: false,
      status: 0,
      statusName: 'FAILED',
      dir: dir,
      reason: String((err && err.message) || err).slice(0, 200),
    };
  }
}

// Нормализация относительного пути ordering: '/' на любой ОС, без
// ведущего './' и хвостового '/'. Возвращает null для мусора.
function normalizeRelPath(value) {
  if (typeof value !== 'string') return null;
  let s = value.trim().replace(/\\/g, '/');
  if (!s || /[\r\n]/.test(s)) return null;
  while (s.startsWith('./')) s = s.slice(2);
  while (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return s || null;
}
function isUnsafeRelPath(s) {
  return (
    s.startsWith('/') ||
    /^[A-Za-z]:/.test(s) ||
    s.includes(':') ||
    s.split('/').includes('..') ||
    s.split('/').includes('')
  );
}

// Текст asar-ordering.txt: одна относительная строка на файл, LF,
// финальный перевод строки. Комментарии в формате @electron/asar не
// предусмотрены — только пути. Невалидные строки (не-строки, переводы
// строк внутри, абсолютные/../пути) в текст не попадают: инъекция
// второй строки через одну запись невозможна. Пустой список — ''.
function renderAsarOrdering(list) {
  const rows = list === undefined ? ASAR_ORDERING : list;
  if (!Array.isArray(rows)) return '';
  const out = [];
  for (const entry of rows) {
    const s = normalizeRelPath(entry);
    if (s && !isUnsafeRelPath(s)) out.push(s);
  }
  return out.length ? out.join('\n') + '\n' : '';
}
function parseAsarOrdering(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    // Допустим только пустой префикс «: путь»; «C:evil.js» и
    // «main.js:stream» НЕ срезаем — это не относительные пути, и
    // validateAsarOrdering обязан их увидеть и отклонить.
    if (line.startsWith(':')) line = line.slice(1).trim();
    const s = normalizeRelPath(line);
    if (s) out.push(s);
  }
  return out;
}
// Сверка ordering с реальностью: дубли (включая эквивалентные ./, регистр,
// хвостовой /, backslash), отсутствующие файлы, файлы вне build.files
// (asar их не положит — строка мертва и врёт о порядке). Типы opts
// проверяются: rootDir/buildFiles мусором — {ok:false}, не throw и не
// молчаливое игнорирование проверки.
function validateAsarOrdering(list, opts) {
  const errors = [];
  const o = opts && typeof opts === 'object' ? opts : {};
  let rootDir = null;
  let buildFiles = null;
  try {
    if (o.rootDir !== undefined) {
      if (typeof o.rootDir !== 'string' || !o.rootDir) {
        errors.push('rootDir должен быть непустой строкой');
      } else rootDir = o.rootDir;
    }
    if (o.buildFiles !== undefined) {
      if (!Array.isArray(o.buildFiles)) {
        errors.push('buildFiles должен быть массивом паттернов');
      } else buildFiles = o.buildFiles;
    }
  } catch (err) {
    errors.push('opts недоступны: ' + String((err && err.message) || err).slice(0, 120));
  }
  const rows = Array.isArray(list) ? list : [];
  if (!Array.isArray(list)) errors.push('ordering должен быть массивом строк');
  const seen = new Set();
  for (const rel of rows) {
    const normalized = normalizeRelPath(rel);
    if (normalized == null) {
      errors.push('не относительный путь в ordering: ' + String(rel));
      continue;
    }
    const key = normalized.toLowerCase();
    if (seen.has(key)) errors.push('дубль в ordering: ' + rel);
    seen.add(key);
    if (isUnsafeRelPath(normalized) || normalized !== rel) {
      errors.push('не относительный путь в ordering: ' + rel);
      continue;
    }
    if (rootDir) {
      let exists = false;
      try {
        exists = fs.existsSync(path.join(rootDir, normalized));
      } catch {
        exists = false;
      }
      if (!exists) errors.push('файла из ordering нет на диске: ' + rel);
    }
    if (buildFiles && !coveredByBuildFiles(normalized, buildFiles)) {
      errors.push('файл из ordering не покрыт build.files: ' + rel);
    }
  }
  if (!rows.length) errors.push('ordering пуст');
  if (rows[0] !== 'package.json') errors.push('первым в ordering должен быть package.json');
  if (rows[1] !== 'main.js') errors.push('вторым в ordering должен быть main.js');
  return { ok: errors.length === 0, errors: errors, count: rows.length };
}

// Glob в семантике minimatch/electron-builder, нужной build.files:
// ** — только целым сегментом, * и ? не пересекают '/', [классы],
// {альтернативы} с вложенностью, ./ и backslash нормализуются.
function escapeRegExpChar(c) {
  return c.replace(/[.+^$()|[\]\\]/g, '\\$&');
}
function globFragmentToRegExp(pattern) {
  let re = '';
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i];
    const atSegmentStart = i === 0 || pattern[i - 1] === '/';
    if (c === '*') {
      if (atSegmentStart && pattern.startsWith('**/', i)) {
        re += '(?:[^/]+/)*';
        i += 3;
      } else if (atSegmentStart && pattern.slice(i) === '**') {
        re += '.*';
        i += 2;
      } else {
        // Одиночная * и ** внутри сегмента: '/' не пересекается.
        re += '[^/]*';
        i += 1;
      }
    } else if (c === '?') {
      re += '[^/]';
      i += 1;
    } else if (c === '[') {
      let j = i + 1;
      if (pattern[j] === '!' || pattern[j] === '^') j++;
      if (pattern[j] === ']') j++;
      while (j < pattern.length && pattern[j] !== ']') j++;
      if (j >= pattern.length) {
        re += '\\[';
        i += 1;
      } else {
        let cls = pattern.slice(i + 1, j);
        let negated = false;
        if (cls.startsWith('!') || cls.startsWith('^')) {
          negated = true;
          cls = cls.slice(1);
        }
        cls = cls.replace(/\\/g, '\\\\').replace(/\]/g, '\\]');
        re += '[' + (negated ? '^' : '') + cls + ']';
        i = j + 1;
      }
    } else if (c === '{') {
      let depth = 0;
      let j = i;
      for (; j < pattern.length; j++) {
        if (pattern[j] === '{') depth++;
        else if (pattern[j] === '}') {
          depth--;
          if (depth === 0) break;
        }
      }
      if (j >= pattern.length) {
        re += '\\{';
        i += 1;
      } else {
        const inner = pattern.slice(i + 1, j);
        const alts = [];
        let level = 0;
        let start = 0;
        for (let k = 0; k < inner.length; k++) {
          if (inner[k] === '{') level++;
          else if (inner[k] === '}') level--;
          else if (inner[k] === ',' && level === 0) {
            alts.push(inner.slice(start, k));
            start = k + 1;
          }
        }
        alts.push(inner.slice(start));
        if (alts.length < 2) {
          re += escapeRegExpChar('{') + globFragmentToRegExp(inner) + escapeRegExpChar('}');
        } else {
          re += '(?:' + alts.map((alt) => globFragmentToRegExp(alt)).join('|') + ')';
        }
        i = j + 1;
      }
    } else if (c === '/' && pattern.slice(i) === '/**') {
      re += '(?:/.*)?';
      i += 3;
    } else {
      re += escapeRegExpChar(c);
      i += 1;
    }
  }
  return re;
}
function globToRegExp(pattern) {
  return new RegExp('^' + globFragmentToRegExp(pattern) + '$');
}
function normalizePattern(pattern) {
  let s = pattern.trim().replace(/\\/g, '/');
  while (s.startsWith('./')) s = s.slice(2);
  return s;
}
function coveredByBuildFiles(rel, patterns) {
  const target = normalizeRelPath(rel);
  if (target == null || !Array.isArray(patterns)) return false;
  let covered = false;
  for (const pattern of patterns) {
    if (typeof pattern !== 'string' || !pattern.trim()) continue;
    const negated = pattern.trim().startsWith('!');
    const pat = normalizePattern(negated ? pattern.trim().slice(1) : pattern);
    if (!pat) continue;
    // 'dir/**/*' и 'dir/**' покрывают и сам каталог-цель.
    const hit =
      globToRegExp(pat).test(target) ||
      (pat.endsWith('/**/*') && target === pat.slice(0, -5)) ||
      (pat.endsWith('/**') && target === pat.slice(0, -3));
    if (hit) covered = !negated;
  }
  return covered;
}

module.exports = {
  // Копии наружу: push/запись снаружи не меняют дефолтный render и
  // имена статусов (freeze на экспорте ломал бы strict-потребителей).
  ASAR_ORDERING: ASAR_ORDERING.slice(),
  COMPILE_CACHE_STATUS_NAMES: Object.assign({}, COMPILE_CACHE_STATUS_NAMES),
  enableNodeCompileCache: enableNodeCompileCache,
  renderAsarOrdering: renderAsarOrdering,
  parseAsarOrdering: parseAsarOrdering,
  validateAsarOrdering: validateAsarOrdering,
  coveredByBuildFiles: coveredByBuildFiles,
};
