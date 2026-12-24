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
const {
  normalizeRelPath,
  hasWindowsBadSegment,
  isUnsafeRelPath,
  coveredByBuildFiles,
} = require('./startup-paths230.js');

// Порядок = порядок первого обращения при холодном старте: манифест,
// main и preload, первый экран, модули top-level require main.js,
// renderer-модули первого экрана, логотип/заголовок/иконка, updater.
// Файлы, которых нет в списке, @electron/asar кладёт после — в своём
// порядке; список полон по shipped-модулям (корень + renderer, пакет
// «Синхронизация asar-списков» 13 Dec 2026) и обязан быть честным:
// каждая строка существует и покрыта build.files (проверяет тест).
// Фронт AD: все eager top-level require main.js (первые ~140 строк)
// обязаны быть в списке — иначе «горячие первыми» частично врёт.
// 13 Dec 2026 пакет «Catch-ratchet baseline для новых модулей волн»:
// список синхронизирован с asar-ordering.txt (17 позиций волн, вкл.
// replay-source230.js) — механически, порядок из txt.
// 13 Dec 2026 синхронизация asar-ordering↔startup230: добавлены
// hotkeys-capture/hotkeys-register (ядра перед hotkeys.js),
// external-p1-230 (после advice-facts230→advice-core230→
// advice-guard230→advice-quality, его require-цепочки),
// replay-stream230, fingerprint-drift (ядро перед fingerprint.js). Списки идентичны.
// biome-ignore format: ASAR_ORDERING уплотнён по несколько имён в
// строке (ratchet ≤600 при росте регистраций распилов); порядок и
// имена не менять форматером. Новую регистрацию вписывать в строку
// до 100 символов или новой строкой в нужном месте порядка.
const ASAR_ORDERING = Object.freeze([
  'package.json', 'main.js', 'main-store-core230.js',
  'main-store230.js', 'main-core230.js',
  'main-core2-230.js', 'main-core3-230.js', 'main-core4-230.js',
  'preload.js', 'startup230.js',
  'renderer/index.html', 'renderer/early230.js', 'preload-error230.js', 'win-env230.js', 'permission-policy230.js', 'keyboard230.js', 'medals-catalog230.js', 'fallback-tanks230.js',
  'startup-paths230.js', 'strict-num230.js', 'celebrate-core.js', 'celebrate.js',
  'popup-card-tank230.js', 'popup-card-core.js', 'popup-medals230.js', 'popup-card.js', 'renderer/p1-features-core.js',
  'renderer/p1-features-core2.js', 'renderer/p1-features-core3.js', 'renderer/p1-features-core4.js',
  'renderer/p1-features-core5.js', 'renderer/p1-features-core6.js',
  'renderer/p1-features.js', 'renderer/game-features-core.js',
  'renderer/game-features-core2.js', 'renderer/game-features.js', 'renderer/tank-specs-core.js',
  'renderer/tank-specs.js', 'tier-xi230.js',
  'discord-rpc.js', 'discord-activity.js', 'hotkeys-capture.js', 'hotkeys-register.js',
  'hotkeys.js', 'game-detect.js', 'trend.js', 'trend-stats.js', 'tank-compare-format.js',
  'section-a-core.js',
  'section-a-i18n3-230.js', 'section-a-i18n2-230.js',
  'section-a-i18n230.js', 'section-a.js',
  'section-a12-core.js', 'section-a12-medals-core230.js', 'section-a12.js',
  'section-a13-wn8-core230.js',
  'section-a13-wn8.js', 'section-a13-reconcile232.js', 'section-a13.js',
  'section-a3-core.js', 'section-a3-analytics-core.js', 'section-a3.js',
  'section-a4-core2.js', 'section-a4-core6.js', 'section-a4-core3.js',
  'section-a4-core4.js', 'section-a4-core5.js', 'section-a4.js',
  'section-a12-main.js', 'renderer/section-p6-core2.js', 'renderer/section-p6-core.js', 'renderer/section-p6.js',
  'renderer/section-p6-ui.js', // ПBA-230: целостность UI-секции П6
  'renderer/charts228-core.js', 'renderer/charts228-evo.js', 'renderer/charts228.js', 'renderer/pt228.js', 'renderer/pe228.js',
  'renderer/pek228.js', 'renderer/pd228-confirmations.js', 'renderer/pd228.js', 'section-p6-main-core230.js',
  'section-p6-main.js', 'section-a13-main-core.js',
  'section-a13-main.js', 'screenshot230.js', 'ocr-worker-entry.js', 'diagnostics-scrub230.js', 'diagnostics-core2.js',
  'diagnostics-core3.js', 'diagnostics-core4.js', 'diagnostics-core5.js',
  'diagnostics-core6.js', 'diagnostics-core7.js', 'diagnostics.js',
  'sac230.js', 'diag-sections-core230.js', 'diag-sections230.js', 'health-checks230.js',
  'live-diag230.js', 'ai-monitoring-core230.js', 'ai-monitoring230.js', 'advice-facts230.js',
  'advice-core230.js', 'advice-guard-core230.js', 'advice-guard230.js', 'advice-quality.js', 'external-p1-230.js',
  'integrity-core2.js', 'integrity-core3.js', 'integrity-zip230.js', 'integrity-core4.js', 'integrity-core5.js', 'integrity-core6.js', 'integrity-core7.js', 'integrity.js', 'delta-update-core230.js', 'delta-update.js', 'ota-decisions230.js', 'ota-max230.js',
  'ota-monotonic232.js', 'system-root232.js', 'ota-launch231.js', 'update-attempts-core230.js', 'update-journal230.js', 'update-attempts230.js',
  'delta-opts-core230.js', 'delta-opts.js', 'delta-cache-io.js', 'delta-blockmap-core230.js', 'delta-latest-yml.js', 'settings-validate.js',
  'key-nick230.js', 'key-layout.js', 'self-check-helpers-core230.js', 'self-check-core2.js',
  'self-check-core3.js', 'self-check-core4.js',
  'self-check-core5.js', 'self-check-core6.js', 'self-check-core8.js', 'self-check-core7.js', 'self-check.js',
  'atomic-write-core.js', 'atomic-write.js', 'resilience230.js', 'net-fetch.js', 'net-fetch-helpers.js', 'net-fetch-dedupe230.js',
  'system-net230.js', 'system-net-core230.js', 'content-tracing230.js', 'log-rotate.js',
  'stability-core.js', 'stability-checksum-core230.js', 'stability-checksum.js',
  'stability.js', 'automation-release.js',
  'automation.js', 'stats230.js', 'wiring-obs230-core.js', 'wiring-obs230.js', 'wiring230-core.js', 'wiring230.js', 'png-whole230.js',
  'wiring-diag230.js', 'session-core230.js',
  'session230.js', 'replay-pickle230.js', 'replay-source-core230.js', 'replay-source230.js',
  'replay-worker230.js', 'replay-import230.js', 'replay-stream230.js', 'coach230.js',
  'ai-max-core230.js', 'ai-max230.js', 'health-core230.js', 'health230.js',
  'ipc-validate.js', 'ipc-validate-core230.js', 'ipc-specs.js',
  'ipc-payload-budget.js', 'report-outbox.js', 'report-canonical.js',
  'report-preview.js', 'report-outbox-io.js', 'report-guard230.js', 'auto-refresh.js', 'freshness230.js',
  'renderer/tank-filter229-core.js', 'renderer/tank-filter229.js', 'renderer/coach229-core.js',
  'renderer/coach229-ai-core.js', 'renderer/coach229.js', 'renderer/replay-history230.js', 'renderer/replay-analytics229-core.js',
  'renderer/replay-analytics229-stream.js', 'renderer/replay-analytics229.js', 'autostart.js',
  'autostart-paths.js', 'widget-advice.js', 'state-slice230.js', 'period-tanks230.js',
  'dedupe228.js', 'widget-extras-core230.js', 'widget-extras.js',
  'widget-stats-text.js', 'widget-layout-core230.js', 'widget-layout-base230.js', 'widget-layout.js', 'widget-ux230.js', 'widget-session-sync230.js',
  'widget-profiles.js', 'widget-reliability.js', 'widget-audit-core230.js', 'widget-drag230.js', 'server-snapshots-clean.js', 'server-snapshots.js',
  'career-floor-core.js', 'career-floor.js', 'wg-accuracy.js', 'wg-accuracy-maintenance.js',
  'wg-accuracy-vehicle.js', 'ai-grounding-claims230.js', 'ai-grounding-validate230.js', 'ai-grounding230.js', 'pm228-session230.js', 'pm228-fields230.js', 'pm228-core.js', 'pm228-ai230.js', 'pm228.js',
  'pr228-core.js',
  'pr228.js',
  'ps228-io232.js', 'ps228-core.js', 'ps228-history232.js',
  'ps228.js',
  'renderer/perf230-core.js', 'renderer/perf230.js',
  // Пакет «Синхронизация asar-списков» (13 Dec 2026): все остальные
  // shipped-модули — renderer в порядке загрузки index.html, корневые
  // в порядке require-графа (зависимости раньше потребителей). Вне
  // списка остаются только assets/** (glob), node_modules/** (glob) и
  // *.traineddata (asarUnpack — в asar не лежат).
  'renderer/fonts.css', 'renderer/graphics.css', 'renderer/3d-effects.css',
  'renderer/confetti-core.js', 'renderer/confetti.js', 'renderer/premium-look-core.js',
  'renderer/premium-look.js', 'renderer/tank-lab229.js', 'renderer/speech.js',
  'renderer/3d-effects.js',
  'renderer/section-a4-screens.js', 'renderer/desktop-wave103.js', 'renderer/keyboard230-view.js', 'renderer/lab-html230.js',
  'renderer/section-a4-ui.js',
  'renderer/advice-validate230.js', 'renderer/diag-license230.js', 'renderer/widget-panel230.js', 'renderer/freshness-paint234.js', 'renderer/section-a12-ui.js', 'renderer/tank-image230.js', 'renderer/tank3d-model-core.js',
  'renderer/tank3d-model.js', 'renderer/web-vitals-attribution.js', 'renderer/marks-tracker230.js',
  'renderer/specs-diff230.js', 'renderer/own-meta230.js', 'renderer/stats230-view.js', 'renderer/drop-import230.js', 'renderer/local-tick232.js', 'renderer/cmdk-palette232.js',
  'renderer/to-top-fire232.js', 'renderer/widget-menu232.js',
  'renderer/toast.html',
  'analytics-core229.js', 'analytics229.js', 'tank-compare.js',
  'section-a12-watch-core.js',
  'section-a12-watch.js',
  'session-state-redaction.js', 'session-state-screenshot.js', 'session-state.js', 'update-plan.js', 'widget-countup.js',
  'embedded-ipv4-230.js', 'hwid-license.js', 'fingerprint-drift.js', 'fingerprint.js', 'trial-state-machine-core.js',
  'trial-state-machine.js', 'server-license-core.js', 'server-license-core2-230.js',
  'server-license-v2.js', 'license-fallback230.js', // П29PP29-PP01 зеркало asar-ordering.txt
  'trial-client-net.js', 'trial-client-core.js', 'trial-client.js', 'delta-blockmap.js', 'delta-io.js', 'delta-cache.js',
  'delta-net.js', 'wg-accuracy-ids.js', 'wg-accuracy-extra-core230.js',
  'wg-accuracy-extra.js', 'obs-card.js', 'obs-alerts.js',
  'obs-overlay.js', 'ocr-scout-core.js', 'ocr-scout.js', 'ocr-consensus230.js', 'ppocr230.js', 'ocr-utility-core.js', 'ocr-utility.js',
  'farm.js', 'quests.js', 'tournaments230.js', 'replay-parser-core2.js', 'replay-parser-core3.js', 'replay-parser.js',
  'assets/logo-3d.webp', 'assets/logo-3d-104.webp', 'assets/title-blitz-stats.png', 'assets/icon.png', 'assets/tray-icon.png',
  'changelog.json',
  'blitzkit-averages.json', // FL08-230: lazyRequire в main — файл в ordering
  'LICENSE', // HZ10-0424: пакуются в asar, ordering полный
  'THIRD-PARTY-NOTICES.md', // HZ10-0424
  'node_modules/electron-updater/package.json', 'node_modules/electron-updater/out/main.js',
  'node_modules/js-yaml/package.json', 'node_modules/tesseract.js/package.json', // ПDH0206D16-TN01 зеркало ordering
  'node_modules/zlibjs/package.json', 'node_modules/discord-rpc/package.json',
  'revoked-list234.js', // П23RV234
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
  if (typeof dir !== 'string' || dir.trim() === '') return false;
  // GM37: win32-путь на POSIX (и наоборот) — не абсолютный каталог этой ОС:
  // mkdir создал бы 'C:\\cache' внутри cwd.
  return process.platform === 'win32' ? path.win32.isAbsolute(dir) : path.posix.isAbsolute(dir);
}

// Включение compile cache. nodeModule/env инжектятся для тестов.
// Возвращает {ok, status, statusName, dir, reason?}; не бросает:
// скорость открытия не должна становиться причиной падения старта.
// Весь доступ к opts/env/nodeModule — внутри try (бросающие геттеры),
// dir — только непустая абсолютная строка, статус — только целое 0–3,
// созданный нами каталог при неудаче убирается.
// JE32-230: err.message может быть бросающим геттером — текст ошибки
// добывается безопасно, функция не бросает никогда.
function safeErrText(err) {
  try {
    const m = err && typeof err === 'object' ? err.message : null;
    if (typeof m === 'string' && m) return m.slice(0, 200);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  try {
    return String(err).slice(0, 200);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return 'unknown error';
  }
}
// JE36-230: убираем только пустой созданный нами каталог. Рекурсивное
// удаление сносило чужие файлы, появившиеся в каталоге во время
// enable (TOCTOU); непустой каталог честно остаётся.
function removeEmptyDir(dir) {
  try {
    fs.rmdirSync(dir);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
}
function enableNodeCompileCache(opts) {
  let dir = null;
  let dirExisted = false;
  let dirTouched = false;
  let enableReturned = false; // EQ07
  try {
    const o = opts && typeof opts === 'object' ? opts : {};
    // JE33-230: каждое поле opts — одно чтение (flip-getter не меняет
    // nodeModule/env между проверкой и использованием).
    const envRaw = o.env;
    const env = envRaw == null ? process.env : envRaw;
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
    const nodeModuleRaw = o.nodeModule;
    let nodeModule = nodeModuleRaw == null ? null : nodeModuleRaw;
    if (!nodeModule) {
      try {
        nodeModule = require('node:module');
      } catch (err) {
        return {
          ok: false,
          status: null,
          statusName: null,
          dir: dir,
          reason: 'no-node-module: ' + safeErrText(err).slice(0, 120),
        };
      }
    }
    const enableFn = nodeModule.enableCompileCache;
    if (typeof enableFn !== 'function') {
      // Node < 22.1 / старый Electron: честно «не поддерживается».
      return { ok: false, status: null, statusName: null, dir: dir, reason: 'unsupported-node' };
    }
    if (dir) {
      dirExisted = fs.existsSync(dir);
      dirTouched = true;
      fs.mkdirSync(dir, { recursive: true });
    }
    const result = dir ? enableFn.call(nodeModule, dir) : enableFn.call(nodeModule);
    enableReturned = true; // EQ07: Node уже может использовать каталог
    // Node >= 22.1: {status, directory, message?}; ранние формы — число.
    const rawStatus = result && typeof result === 'object' ? result.status : result;
    const status =
      Number.isInteger(rawStatus) && rawStatus >= 0 && rawStatus <= 3 ? rawStatus : null;
    // JE34-230: directory/message — одно чтение каждое.
    const rawResultDir = result && typeof result === 'object' ? result.directory : undefined;
    const hasResultDir = typeof rawResultDir === 'string' && rawResultDir !== '';
    const resultDir = hasResultDir ? rawResultDir : dir;
    const rawMessage = result && typeof result === 'object' ? result.message : undefined;
    const message = typeof rawMessage === 'string' ? rawMessage.slice(0, 200) : null;
    // EQ08: ALREADY_ENABLED/ENABLED с другим каталогом — не ok для
    // запрошенного dir: кэш включён, но не там, где просили.
    const sameDir = (a, b) => {
      if (!a || !b) return true;
      const norm = (x) => {
        const r = /^[A-Za-z]:[\\/]/.test(x) ? path.win32.resolve(x) : path.resolve(x);
        return /^[A-Za-z]:/.test(r) ? r.toLowerCase() : r;
      };
      return norm(a) === norm(b);
    };
    // JE35-230: ENABLED/ALREADY_ENABLED без directory при заданном dir —
    // не доказательство, что кэш включён именно там: не ok.
    const missingResultDir = (status === 1 || status === 2) && !!dir && !hasResultDir;
    const dirMismatch =
      (status === 1 || status === 2) && !!dir && (missingResultDir || !sameDir(resultDir, dir));
    const ok = (status === 1 || status === 2) && !dirMismatch;
    // HI01-230: ENABLED/ALREADY_ENABLED с другим каталогом — кэш жив
    // (Node мог уже писать и в запрошенный dir): созданный каталог
    // не удаляем, чистим только при FAILED/DISABLED/неизвестном.
    if (
      !ok &&
      (status !== 1 && status !== 2 ? true : missingResultDir) &&
      dir &&
      dirTouched &&
      !dirExisted
    ) {
      removeEmptyDir(dir);
    }
    if (status == null) {
      return {
        ok: false,
        status: Number.isInteger(rawStatus) ? rawStatus : null,
        statusName: 'FAILED',
        dir: resultDir,
        reason: message || 'unknown compile cache status: ' + safeErrText(rawStatus),
      };
    }
    return {
      ok: ok,
      status: status,
      statusName: COMPILE_CACHE_STATUS_NAMES[status],
      dir: resultDir,
      reason: ok
        ? undefined
        : dirMismatch
          ? missingResultDir
            ? 'compile cache enabled without directory for requested dir'
            : 'compile cache already enabled with different dir: ' + String(resultDir)
          : message || (status === 3 ? 'compile cache disabled' : 'compile cache failed'),
    };
  } catch (err) {
    // EQ07: enable уже вернул результат (бросил геттер status/directory) —
    // каталог не удаляем: Node может уже писать в него кэш.
    if (dir && dirTouched && !dirExisted && !enableReturned) removeEmptyDir(dir);
    return {
      ok: false,
      status: 0,
      statusName: 'FAILED',
      dir: dir,
      reason: safeErrText(err),
    };
  }
}

// Текст asar-ordering.txt: одна относительная строка на файл, LF,
// финальный перевод строки. Комментарии в формате @electron/asar не
// предусмотрены — только пути. Невалидные строки (не-строки, переводы
// строк внутри, абсолютные/../пути) в текст не попадают: инъекция
// второй строки через одну запись невозможна. Пустой список — ''.
// GM33: 8.3-алиас MAIN~1.JS — тот же файл, что main.js на Windows.
function orderingKey(s) {
  return s
    .normalize('NFC')
    .toLowerCase()
    .split('/')
    .map((seg) => {
      // HI02/JE38-230: 8.3-алиасом префикса считаем только базу 6-7
      // символов (MAIN~1 = main.js, GM33). База 8 (longfi~1, PROGRA~1) —
      // алиас ДЛИННОГО имени, а не файла-префикса: longfi.js и
      // longfi~1.js — разные файлы. Короткое a~12.js — тоже своё имя.
      const m = seg.match(/^(.+)~(\d+)(\..*)?$/);
      const base = m ? m[1] + '~' + m[2] : '';
      const alias = m && base.length >= 6 && base.length <= 7 ? m[1] + (m[3] || '') : seg;
      return alias.replace(/[. ]+$/, '');
    })
    .join('/');
}
function renderAsarOrdering(list) {
  const rows = list === undefined ? ASAR_ORDERING : list;
  if (!Array.isArray(rows)) return '';
  const out = [];
  const seen = new Set();
  for (let idx = 0; idx < rows.length; idx++) {
    // ПDV6-230: бросающий геттер элемента — пропуск, не throw.
    let entry;
    try {
      entry = rows[idx];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      continue;
    }
    const s = normalizeRelPath(entry);
    // CW-D21 + EQ06: дубли, варианты регистра и NFC/NFD (один файл на
    // Windows) не эмитятся мёртвыми строками.
    const key = s ? orderingKey(s) : null;
    if (s && !isUnsafeRelPath(s) && !hasWindowsBadSegment(s) && !seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  }
  return out.length ? out.join('\n') + '\n' : '';
}
function parseAsarOrdering(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  const seen = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || /^#(\s|$)/.test(line)) continue; // EQ05: '#notes.js' — файл, не комментарий
    // Допустим только пустой префикс «: путь»; «C:evil.js» и
    // «main.js:stream» НЕ срезаем — это не относительные пути, и
    // validateAsarOrdering обязан их увидеть и отклонить.
    if (line.startsWith(':')) line = line.slice(1).trim();
    const s = normalizeRelPath(line);
    // JE41-230: дубли (в т.ч. регистр/NFC-варианты одного файла) не
    // возвращаются дважды — как в renderAsarOrdering.
    if (s && !seen.has(orderingKey(s))) {
      seen.add(orderingKey(s));
      out.push(s);
    }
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
  // JE40-230: список ошибок капится — 20000 битых строк не дают
  // 20000 ошибок в отчёте/памяти.
  const pushError = (msg) => {
    if (errors.length < 99) errors.push(msg);
    else if (errors.length === 99) errors.push('… остальные ошибки ordering скрыты (кап 100)');
  };
  const o = opts && typeof opts === 'object' ? opts : {};
  let rootDir = null;
  let buildFiles = null;
  try {
    const rootDirRaw = o.rootDir;
    if (rootDirRaw !== undefined) {
      if (typeof rootDirRaw !== 'string' || !rootDirRaw) {
        pushError('rootDir должен быть непустой строкой');
      } else rootDir = rootDirRaw;
    }
    const buildFilesRaw = o.buildFiles;
    if (buildFilesRaw !== undefined) {
      if (!Array.isArray(buildFilesRaw)) {
        pushError('buildFiles должен быть массивом паттернов');
      } else buildFiles = buildFilesRaw;
    }
  } catch (err) {
    pushError('opts недоступны: ' + safeErrText(err).slice(0, 120));
  }
  // JE39-230: снимок списка одним чтением каждого элемента — flip-
  // геттер rows[0] не подменяет evil.js на package.json между циклом
  // и проверкой первых двух позиций.
  const rows = [];
  const unavailable = new Set();
  if (Array.isArray(list)) {
    for (let idx = 0; idx < list.length; idx++) {
      try {
        rows.push(list[idx]);
      } catch (e) {
        unavailable.add(idx);
        rows.push(null);
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
    }
  } else pushError('ordering должен быть массивом строк');
  const seen = new Set();
  for (let idx = 0; idx < rows.length; idx++) {
    if (unavailable.has(idx)) {
      pushError('ordering: элемент недоступен');
      continue;
    }
    const rel = rows[idx];
    const normalized = normalizeRelPath(rel);
    if (normalized == null) {
      // CW-D22: бросающий toString записи — ошибка в списке, не throw.
      let shown = '<нестрока>';
      try {
        shown = String(rel).slice(0, 200); // FW12-230: эхо входа ограничено
      } catch (e) {
        /* shown остаётся */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(e);
      }
      pushError('не относительный путь в ordering: ' + shown);
      continue;
    }
    // DI25: дубли по NFC+регистру (café NFC/NFD — один файл на
    // Windows/macOS) и сегмент с хвостовой точкой/пробелом (Windows
    // срезает) — не ok:true.
    const key = orderingKey(normalized);
    if (seen.has(key)) pushError('дубль в ordering: ' + String(rel).slice(0, 200));
    seen.add(key);
    if (hasWindowsBadSegment(normalized)) {
      pushError(
        'сегмент пути с хвостовой точкой/пробелом или зарезервированный в ordering: ' + rel,
      );
      continue;
    }
    if (isUnsafeRelPath(normalized) || normalized !== rel) {
      pushError('не относительный путь в ordering: ' + String(rel).slice(0, 200));
      continue;
    }
    if (rootDir) {
      let exists = false;
      let escapes = false;
      try {
        // CI20: каталог — не файл ordering.
        const full = path.join(rootDir, normalized);
        exists = fs.statSync(full).isFile();
        // GM32: symlink наружу rootDir — ordering не вправе тянуть внешний файл.
        const realRoot = fs.realpathSync(rootDir);
        const real = fs.realpathSync(full);
        escapes = !(real === realRoot || real.startsWith(realRoot + path.sep));
      } catch {
        exists = false;
      }
      if (escapes)
        pushError('файл из ordering выходит за rootDir (symlink): ' + String(rel).slice(0, 200));
      else if (!exists) pushError('файла из ordering нет на диске: ' + String(rel).slice(0, 200));
    }
    if (buildFiles && !coveredByBuildFiles(normalized, buildFiles)) {
      pushError('файл из ordering не покрыт build.files: ' + String(rel).slice(0, 200));
    }
  }
  if (!rows.length) pushError('ordering пуст');
  const first = rows.length > 0 ? rows[0] : null;
  const second = rows.length > 1 ? rows[1] : null;
  if (first !== 'package.json') pushError('первым в ordering должен быть package.json');
  if (second !== 'main.js') pushError('вторым в ordering должен быть main.js');
  return { ok: errors.length === 0, errors: errors, count: rows.length };
}

module.exports = {
  enableNodeCompileCache: enableNodeCompileCache,
  renderAsarOrdering: renderAsarOrdering,
  parseAsarOrdering: parseAsarOrdering,
  validateAsarOrdering: validateAsarOrdering,
  coveredByBuildFiles: coveredByBuildFiles,
};
// JE37-230: свежая копия на каждое чтение (как META в ai-max230):
// push в полученный массив не виден следующему читателю и не меняет
// дефолтный render (freeze на экспорте ломал бы strict-потребителей).
Object.defineProperties(module.exports, {
  ASAR_ORDERING: { enumerable: true, get: () => ASAR_ORDERING.slice() },
  COMPILE_CACHE_STATUS_NAMES: {
    enumerable: true,
    get: () => Object.assign({}, COMPILE_CACHE_STATUS_NAMES),
  },
});
