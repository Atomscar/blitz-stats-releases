// startup230.js — 2.3.0 пакет П9 (скорость открытия), main-сторона.
// п.155 Node compile cache: включение функцией, НЕ top-level побочным
//   эффектом — main.js этот пакет не трогает. Wiring (первой строкой
//   main.js, ДО остальных require, иначе кэш не покроет уже загруженные
//   модули; сам startup230.js при этом грузится без кэша — он мал):
//     const Startup230 = require('./startup230.js');
//     Startup230.enableNodeCompileCache({
//       dir: require('path').join(
//         require('electron').app.getPath('userData'), 'compile-cache'),
//     });
//   Альтернатива без кода: env NODE_COMPILE_CACHE=<каталог> при запуске.
//   Отключение: NODE_DISABLE_COMPILE_CACHE=1 (стандарт Node) или
//   BLITZ_DISABLE_COMPILE_CACHE=1. Кэш привязан к версии Node/Electron:
//   после OTA-обновления Electron старый кэш Node просто игнорирует и
//   пересобирает — ручная чистка не нужна, битый кэш не роняет старт
//   (enableCompileCache возвращает статус FAILED, а не бросает).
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
const ASAR_ORDERING = [
  'package.json',
  'main.js',
  'preload.js',
  'startup230.js',
  'renderer/index.html',
  'diagnostics.js',
  'integrity.js',
  'stability.js',
  'automation.js',
  'settings-validate.js',
  'atomic-write.js',
  'log-rotate.js',
  'net-fetch.js',
  'autostart.js',
  'hotkeys.js',
  'game-detect.js',
  'trend.js',
  'section-a.js',
  'section-a3.js',
  'section-a4.js',
  'celebrate.js',
  'popup-card.js',
  'key-layout.js',
  'self-check.js',
  'auto-refresh.js',
  'renderer/perf230.js',
  'renderer/p1-features.js',
  'renderer/game-features.js',
  'renderer/tank-specs.js',
  'renderer/pt228.js',
  'renderer/pe228.js',
  'renderer/pek228.js',
  'renderer/pd228.js',
  'renderer/tank-filter229.js',
  'renderer/coach229.js',
  'renderer/replay-analytics229.js',
  'assets/logo-3d.webp',
  'assets/title-blitz-stats.png',
  'assets/icon.png',
  'assets/tray-icon.png',
  'changelog.json',
  'node_modules/electron-updater/package.json',
  'node_modules/electron-updater/out/main.js',
];

const COMPILE_CACHE_STATUS_NAMES = {
  0: 'FAILED',
  1: 'ENABLED',
  2: 'ALREADY_ENABLED',
  3: 'DISABLED',
};

// Включение compile cache. nodeModule/env инжектятся для тестов.
// Возвращает {ok, status, statusName, dir, reason?}; не бросает:
// скорость открытия не должна становиться причиной падения старта.
function enableNodeCompileCache(opts) {
  const o = opts || {};
  const env = o.env || process.env;
  const dir = o.dir ? String(o.dir) : null;
  if (env.NODE_DISABLE_COMPILE_CACHE === '1' || env.BLITZ_DISABLE_COMPILE_CACHE === '1') {
    return { ok: false, status: 3, statusName: 'DISABLED', dir: dir, reason: 'disabled-by-env' };
  }
  let nodeModule = o.nodeModule || null;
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
  try {
    if (dir) fs.mkdirSync(dir, { recursive: true });
    const result = dir ? nodeModule.enableCompileCache(dir) : nodeModule.enableCompileCache();
    // Node >= 22.1: {status, directory, message?}; ранние формы — число.
    const status = result && typeof result === 'object' ? result.status : result;
    const statusName = COMPILE_CACHE_STATUS_NAMES[status] || null;
    return {
      ok: status === 1 || status === 2,
      status: status == null ? null : status,
      statusName: statusName,
      dir: (result && result.directory) || dir,
      reason:
        status === 0
          ? String((result && result.message) || 'compile cache failed').slice(0, 200)
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusName: 'FAILED',
      dir: dir,
      reason: String((err && err.message) || err).slice(0, 200),
    };
  }
}

// Текст asar-ordering.txt: одна относительная строка на файл, LF,
// финальный перевод строки. Комментарии в формате @electron/asar не
// предусмотрены — только пути (допустим префикс «<что угодно>:»).
function renderAsarOrdering(list) {
  const rows = (Array.isArray(list) ? list : ASAR_ORDERING)
    .map((s) => String(s).trim().split(path.sep).join('/'))
    .filter(Boolean);
  return rows.join('\n') + '\n';
}
function parseAsarOrdering(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      // Форматы @electron/asar: «filepath», «: filepath», «<x>:filepath».
      const m = line.match(/^(?:[^:]*:)?\s*(.+)$/);
      return m ? m[1].trim() : line;
    });
}
// Сверка ordering с реальностью: дубли, отсутствующие файлы, файлы вне
// build.files (asar их не положит — строка мертва и врёт о порядке).
function validateAsarOrdering(list, opts) {
  const o = opts || {};
  const rows = Array.isArray(list) ? list : [];
  const errors = [];
  const seen = new Set();
  for (const rel of rows) {
    if (seen.has(rel)) errors.push('дубль в ordering: ' + rel);
    seen.add(rel);
    if (
      typeof rel !== 'string' ||
      rel.startsWith('/') ||
      rel.startsWith('\\') ||
      /^[A-Za-z]:/.test(rel) ||
      rel.split(/[\\/]/).includes('..')
    ) {
      errors.push('не относительный путь в ordering: ' + rel);
      continue;
    }
    if (o.rootDir && !fs.existsSync(path.join(o.rootDir, rel))) {
      errors.push('файла из ordering нет на диске: ' + rel);
    }
    if (Array.isArray(o.buildFiles) && !coveredByBuildFiles(rel, o.buildFiles)) {
      errors.push('файл из ordering не покрыт build.files: ' + rel);
    }
  }
  if (!rows.length) errors.push('ordering пуст');
  if (rows[0] !== 'package.json') errors.push('первым в ordering должен быть package.json');
  if (rows[1] !== 'main.js') errors.push('вторым в ordering должен быть main.js');
  return { ok: errors.length === 0, errors: errors, count: rows.length };
}
function globToRegExp(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = pattern.indexOf('}', i);
      if (end < 0) re += '\\{';
      else {
        re +=
          '(?:' +
          pattern
            .slice(i + 1, end)
            .split(',')
            .map((alt) => alt.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
            .join('|') +
          ')';
        i = end;
      }
    } else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}
function coveredByBuildFiles(rel, patterns) {
  if (typeof rel !== 'string' || !Array.isArray(patterns)) return false;
  let covered = false;
  for (const pattern of patterns) {
    if (typeof pattern !== 'string' || !pattern) continue;
    const negated = pattern.startsWith('!');
    const pat = negated ? pattern.slice(1) : pattern;
    // 'dir/**/*' покрывает и сам каталог-цель в прежней семантике тестов.
    const hit = globToRegExp(pat).test(rel) || (pat.endsWith('/**/*') && rel === pat.slice(0, -5));
    if (hit) covered = !negated;
  }
  return covered;
}

module.exports = {
  ASAR_ORDERING,
  COMPILE_CACHE_STATUS_NAMES,
  enableNodeCompileCache,
  renderAsarOrdering,
  parseAsarOrdering,
  validateAsarOrdering,
  coveredByBuildFiles,
};
