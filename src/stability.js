// stability.js — чистая логика стабильности Blitz Stats 2.2.8 (раздел А2,
// п.18/19/22/24/28/31/37/41). Без Electron: время, id и данные приходят
// аргументами, всё тестируется обычным node (tools/stability.test.cjs).
// Секреты сюда не попадают: модуль работает с хэшами, флагами и метаданными.
// Распил порция 14 (2.3.0): хелперы/rollout/флаги/лог —
// stability-core.js, checksum — stability-checksum.js (1218 строк
// одним новым модулем в оба ≤600 не влезали); здесь краш-лестница,
// краш-дампы и HiDPI, публичный API прежний (реэкспорт ===,
// FLAG_DEFAULTS и LOG_LEVELS — копии, как раньше).
const {
  validNow,
  safeGetStab,
  safeStringStab,
  rolloutUuidForInstall,
  rolloutBucketPercent,
  isInRollout,
  parseStagingPercentage,
  FLAG_DEFAULTS,
  parseFeatureFlags,
  evaluateFlag,
  LOG_LEVELS,
  normalizeLogLevel,
  sanitizeLogText,
  formatLogLine,
} = require('./stability-core.js');
const { embeddedIpv4s, specialIpv6 } = require('./embedded-ipv4-230.js'); // П28MH28 (MH09)
const {
  stableStringify,
  checksumOf,
  withChecksum,
  serializeWithChecksum,
  verifyChecksum,
} = require('./stability-checksum.js');
// ---------- п.18/19: краш-лестница рендерера/GPU ----------
// Маркер renderer-crash-loop.json в userData: { crashes: [ms...],
// hwDisablePending: bool, hwDisableUsedAt: ms|null }.
// Лестница: 1-2 краша за окно — обычная перезагрузка окна; >=3 за 10 мин —
// следующий запуск ОДИН раз без аппаратного ускорения (белая полоса/GPU);
// если и без ускорения краши продолжаются — ускорение остаётся выключенным
// до чистого запуска без крашей (hwDisablePending выставляется заново).
const CRASH_WINDOW_MS = 10 * 60 * 1000;
const CRASH_LOOP_THRESHOLD = 3;
const RECOVERY_MAX_ATTEMPTS = 3;
const RECOVERY_BACKOFF_MS = [1000, 3000, 8000];
function normalizeCrashMarker(raw) {
  const m = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  // JO12-230: каждое поле читается ОДИН раз снимком. Flip-getter
  // раньше проходил валидацию первыми значениями, а в маркер
  // ложилась последняя непроверенная ('evil'/999999).
  const snap = {};
  for (const k of [
    'crashes',
    'hwDisablePending',
    'hwDisableUsedAt',
    'gpuSafeMode',
    'gpuSafeModeAuto',
    'stableSafeBoots',
    'lastBootAt',
    'cleanExit',
    'stableBoot',
    'unstableBoots',
  ]) {
    snap[k] = safeGetStab(m, k);
  }
  const crashesRaw = snap.crashes;
  // JO29-230: кап ДО скана — у огромного массива читается только
  // хвост (краши дописываются хронологически, нужны последние 20),
  // а не все 50000 элементов через Proxy/getter'ы.
  const crashesTail = [];
  if (Array.isArray(crashesRaw)) {
    let len = 0;
    try {
      len = crashesRaw.length;
    } catch {
      len = 0;
    }
    const from = Math.max(0, len - 500);
    for (let i = from; i < len; i += 1) crashesTail.push(safeGetStab(crashesRaw, i));
  }
  // AM22: одна и та же миллисекунда — одно сообщение о краше, не три.
  const crashes = [
    ...new Set(
      crashesTail
        .filter(
          (t) => typeof t === 'number' && Number.isFinite(t) && t > 0 && t <= Date.UTC(2100, 0, 1), // JO13-230: метка за 2100 — мусор
        )
        // DE22: дробные метки одной миллисекунды — один краш (AM22).
        .map((t) => Math.floor(t)),
    ),
  ]
    .sort((a, b) => a - b)
    .slice(-20);
  const epochOrNull = (v) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= Date.UTC(2100, 0, 1) ? v : null;
  const countOr0 = (v, max) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
  return {
    crashes,
    hwDisablePending: snap.hwDisablePending === true,
    hwDisableUsedAt: epochOrNull(snap.hwDisableUsedAt),
    // Находка #115 (12 Dec 2026): постоянный безопасный режим графики +
    // boot-маркер. gpuSafeMode переживает перезапуски, пока пользователь
    // сам не выключит его в настройках.
    gpuSafeMode: snap.gpuSafeMode === true,
    // 2.2.9 (ПСТАБ): авто-режим обязан сам попробовать вернуть ускорение
    // после стабильных запусков, ручной выбор пользователя — нет.
    // Legacy-маркер без флага при включённом режиме считаем авто: иначе
    // старые установки навсегда останутся в программном рендере. Ручное
    // включение идёт через readCrashMarker (нормализация при выключенном
    // режиме даёт auto=false) и потому переживает стабильные запуски.
    gpuSafeModeAuto:
      snap.gpuSafeMode === true &&
      (typeof snap.gpuSafeModeAuto === 'boolean' ? snap.gpuSafeModeAuto : true),
    stableSafeBoots: countOr0(snap.stableSafeBoots, 1000),
    // AM09: отрицательный/нулевой lastBootAt — не время прошлого бута.
    lastBootAt: epochOrNull(snap.lastBootAt),
    // 2.2.9 (ПСТАБ): отсутствие cleanExit при известном lastBootAt — это
    // «неизвестно», а не «чисто»: раньше битый/старый маркер маскировал
    // нестабильный запуск и лестница не срабатывала.
    cleanExit: snap.cleanExit === true,
    stableBoot: snap.stableBoot === true,
    unstableBoots: countOr0(snap.unstableBoots, 1000),
  };
}
// Старт приложения: нужно ли в ЭТОМ запуске отключить ускорение.
// Одноразовость: pending потребляется здесь же (usedAt), следующий
// запуск снова с ускорением, пока новые краши не выставят pending опять.
function consumeHwDisable(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = validNow(nowMs);
  if (!marker.hwDisablePending) return { disable: false, marker };
  // AM23: pending без свежего краша в окне протух (давний/битый маркер) —
  // ускорение не отключаем по археологии.
  const fresh = marker.crashes.some((t) => t <= now && now - t <= CRASH_WINDOW_MS);
  if (!fresh) {
    marker.hwDisablePending = false;
    return { disable: false, marker };
  }
  marker.hwDisablePending = false;
  marker.hwDisableUsedAt = now;
  return { disable: true, marker };
}
// Записать краш. Возвращает { marker, recentCount, loop } — loop=true,
// когда порог достигнут и следующий запуск пойдёт без ускорения.
function recordCrash(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = Math.floor(validNow(nowMs)); // DE22: одна ms — один краш
  // AM22: повторное сообщение той же миллисекунды не второй краш.
  if (!marker.crashes.includes(now)) marker.crashes.push(now);
  // Краши из будущего (часы уехали назад) не держим: они вечно попадали
  // бы в окно и навсегда включали безопасный режим.
  marker.crashes = marker.crashes.filter((t) => t <= now && now - t <= CRASH_WINDOW_MS).slice(-20);
  const loop = marker.crashes.length >= CRASH_LOOP_THRESHOLD;
  // EK05-230: протухший pending без loop не живёт до следующего краша.
  marker.hwDisablePending = loop;
  return { marker, recentCount: marker.crashes.length, loop };
}
const BOOT_STABLE_MS = 2 * 60 * 1000;
const BOOT_LOOP_THRESHOLD = 3;
// Старт приложения (находка #115): предыдущий запуск не завершился
// чисто и не прожил 2 мин стабильно — нестабильный бут. Три подряд —
// приложение САМО переходит в программный рендер (gpuSafeMode), а не
// показывает белое окно вечно. Возвращает маркер для записи: текущий
// бут помечен cleanExit=false/stableBoot=false до отметок ниже.
const SAFE_MODE_RETRY_STABLE_BOOTS = 3;
function bootDecision(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = validNow(nowMs);
  marker.crashes = marker.crashes.filter((t) => t <= now && now - t <= CRASH_WINDOW_MS);
  const prevKnown = marker.lastBootAt != null && marker.lastBootAt <= now;
  const prevUnstable = prevKnown && !marker.cleanExit && !marker.stableBoot;
  // EK06-230: lastBootAt из будущего (часы назад) — предыдущий бут
  // неизвестен, счётчик не сбрасываем и не наращиваем.
  const prevFuture = marker.lastBootAt != null && marker.lastBootAt > now;
  marker.unstableBoots = prevUnstable
    ? marker.unstableBoots + 1
    : prevFuture
      ? marker.unstableBoots
      : 0;
  // 2.2.9 (ПСТАБ): авто-безопасный режим не вечен. Предыдущий запуск
  // прожил стабильно (stableBoot) — считаем; после нескольких таких
  // этот запуск пробует аппаратное ускорение снова. Если снова упадёт,
  // лестница включит режим обратно. Ручной режим не трогаем.
  let safeModeRetried = false;
  // AM09: stableSafeBoots >= порога в маркере невозможен при живой лестнице
  // (она бы уже попробовала HW и сбросила счётчик) — битый счётчик в ноль,
  // а не мгновенный retry по 999.
  if (marker.stableSafeBoots >= SAFE_MODE_RETRY_STABLE_BOOTS) marker.stableSafeBoots = 0;
  if (marker.gpuSafeMode && marker.gpuSafeModeAuto) {
    if (prevKnown && marker.stableBoot && !prevUnstable) {
      marker.stableSafeBoots += 1;
      if (marker.stableSafeBoots >= SAFE_MODE_RETRY_STABLE_BOOTS) {
        marker.gpuSafeMode = false;
        marker.gpuSafeModeAuto = false;
        marker.stableSafeBoots = 0;
        safeModeRetried = true;
      }
    } else if (prevUnstable) {
      marker.stableSafeBoots = 0;
    }
  } else {
    marker.stableSafeBoots = 0;
  }
  let autoSafeMode = false;
  if (marker.unstableBoots >= BOOT_LOOP_THRESHOLD && !marker.gpuSafeMode) {
    marker.gpuSafeMode = true;
    marker.gpuSafeModeAuto = true;
    marker.stableSafeBoots = 0;
    autoSafeMode = true;
  }
  marker.lastBootAt = now;
  marker.cleanExit = false;
  marker.stableBoot = false;
  return {
    marker,
    unstableBoots: marker.unstableBoots,
    autoSafeMode,
    safeModeRetried,
    disableHw: marker.gpuSafeMode,
  };
}
// Прожили 2 мин без краша — бут стабилен, счётчик нестабильных сброшен.
function markStableBoot(rawMarker) {
  const marker = normalizeCrashMarker(rawMarker);
  marker.stableBoot = true;
  marker.unstableBoots = 0;
  return marker;
}

function markCleanExit(rawMarker) {
  const marker = normalizeCrashMarker(rawMarker);
  marker.cleanExit = true;
  marker.unstableBoots = 0;
  return marker;
}

// Диалог «перезапустить без ускорения»: 2+ GPU-краша за 5 мин или
// 2 краша главного окна подряд (recentCount считает вызывающий).
function gpuDialogDecision(recentCount, alreadySafeMode) {
  // JO30-230: только строго true — строка 'false' из синка truthy и
  // раньше глушила диалог о краш-лупе GPU.
  if (alreadySafeMode === true) return { dialog: false, reason: 'already-safe' };
  // DE13: только целое число крашей; '2'/Infinity/2.5 — нет данных.
  return Number.isSafeInteger(recentCount) && recentCount >= 2
    ? { dialog: true, reason: 'gpu-crash-loop' }
    : { dialog: false, reason: null };
}

// Чистый запуск без крашей дольше окна — счётчик сбрасывается, чтобы
// давняя серия не отключала ускорение вечно.
function pruneCrashMarker(rawMarker, nowMs) {
  const marker = normalizeCrashMarker(rawMarker);
  const now = validNow(nowMs);
  marker.crashes = marker.crashes.filter((t) => t <= now && now - t <= CRASH_WINDOW_MS);
  // EK05-230: pending без loop в окне — протух.
  if (marker.crashes.length < CRASH_LOOP_THRESHOLD) marker.hwDisablePending = false;
  return marker;
}

// Решение восстановления окна по причине render-process-gone.
// attempts — сколько автоперезагрузок уже было за окно; сверх лимита —
// честный диалог, а не бесконечный цикл перезагрузок.
function recoveryDecision(reason, attempts) {
  // 2.2.9 (ПСТАБ): варианты регистра/разделителей от Electron и обёрток
  // ('Crashed', 'cleanExit', 'abnormal_exit') — та же причина, а не
  // неизвестная: раньше 'Crashed' уходил в диалог вместо перезагрузки.
  const r = safeStringStab(reason || '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
  const n =
    typeof attempts === 'number' && Number.isFinite(attempts) && attempts > 0
      ? Math.floor(attempts)
      : 0;
  if (r === 'clean-exit' || r === 'killed') return { action: 'ignore', delayMs: 0 };
  if (
    r === 'crashed' ||
    r === 'oom' ||
    r === 'abnormal-exit' ||
    r === 'launch-failed' ||
    r === 'integrity-failure'
  ) {
    if (n >= RECOVERY_MAX_ATTEMPTS) return { action: 'dialog', delayMs: 0 };
    return {
      action: 'reload',
      delayMs: RECOVERY_BACKOFF_MS[Math.min(n, RECOVERY_BACKOFF_MS.length - 1)],
    };
  }
  return { action: 'dialog', delayMs: 0 };
}

// ---------- п.31: краш-дампы ----------
// Отправка только при включённых отчётах И включённом флаге (сырая фича
// выключена по умолчанию). Метаданные — без ника, ключей и путей.
const CRASH_DUMP_MAX_BYTES = 5 * 1024 * 1024;

function crashUploadDecision(opts) {
  const o = opts || {};
  const reportingEnabled = safeGetStab(o, 'reportingEnabled');
  const flagEnabled = safeGetStab(o, 'flagEnabled');
  const endpoint = safeGetStab(o, 'endpoint');
  const size = safeGetStab(o, 'size');
  // 2.2.9 (ПСТАБ): согласие — только строго true. Строка 'false'
  // truthy и раньше разрешала загрузку краш-дампа без согласия.
  if (reportingEnabled !== true) return { upload: false, reason: 'reporting-off' };
  if (flagEnabled !== true) return { upload: false, reason: 'flag-off' };
  if (typeof endpoint !== 'string' || !endpoint) {
    return { upload: false, reason: 'no-endpoint' };
  }
  // HI27-230: размер дампа — целое число байт, 0.5 — битые данные.
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
    return { upload: false, reason: 'empty' };
  }
  if (size > CRASH_DUMP_MAX_BYTES) return { upload: false, reason: 'too-large' };
  // ПСЕТЬ230: краш-дампы — только по https. DE11/DE12: схема
  // регистронезависима (HTTPS:// валиден), userinfo в endpoint запрещён.
  let endpointUrl = null;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    endpointUrl = null;
  }
  if (endpointUrl?.protocol !== 'https:' || !endpointUrl?.hostname) {
    return { upload: false, reason: 'endpoint-not-https' };
  }
  if (endpointUrl.username || endpointUrl.password) {
    return { upload: false, reason: 'endpoint-userinfo' };
  }
  // HI27-230: query/fragment в endpoint (токен в URL) и loopback/
  // приватный хост — краш-дамп туда не уходит (SSRF/утечка токена).
  if (endpointUrl.search || endpointUrl.hash) {
    return { upload: false, reason: 'endpoint-query' };
  }
  // JO14-230: 'localhost.' (точка), IPv4-mapped IPv6
  // ([::ffff:127.0.0.1] URL нормализует в ::ffff:7f00:1), CGNAT
  // 100.64/10 и [::] раньше проходили как публичные endpoint'ы.
  const host = endpointUrl.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  const isPrivateV4 = (a, b, c) =>
    a === 127 ||
    a === 10 ||
    a === 0 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64/10
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 240;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  let privateV4 = !!ipv4 && isPrivateV4(+ipv4[1], +ipv4[2], +ipv4[3]);
  // П28MH28 (MH09): вложенный IPv4 во всех IPv6-формах, не только mapped.
  if (
    specialIpv6(host) /* ПDH0009D17-ZKX01 специальные IPv6 — не публичный endpoint  */ ||
    embeddedIpv4s(host).some((v4) => {
      const o = v4.split('.').map(Number);
      return isPrivateV4(o[0], o[1], o[2]);
    }) ||
    /^64:ff9b:1:/.test(host)
  )
    privateV4 = true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    (!host.includes(':') && !host.includes('.')) /* DH2306D16-ZKE01 */ ||
    /\.(?:local|internal|lan|home\.arpa|intranet|corp|home|localdomain|onion)$/.test(
      host,
    ) /* DH2306D16-ZKE01 */ ||
    host === '::1' ||
    host === '::' ||
    host.startsWith('fe80:') ||
    /^f[cd][0-9a-f]{2}:/.test(host) ||
    privateV4
  ) {
    return { upload: false, reason: 'endpoint-private' };
  }
  return { upload: true, reason: null };
}

// Метаданные уходят на сервер: только короткий токен без путей, переводов
// строк и bidi (версия вида '2.2.8\nC:\\Users\\name' не пройдёт).
function crashMetaToken(v) {
  const first =
    sanitizeLogText(v == null ? '' : v, 64)
      .trim()
      .split(/[\s\\/]+/)[0] || ''; // П23VF234 пробелы по краям не губят токен
  return first.replace(/[^A-Za-z0-9._+-]/g, '').slice(0, 32);
}

function crashReportMeta(opts) {
  const o = opts || {};
  const sizeRaw = safeGetStab(o, 'size');
  // П23VF234: версия краш-отчёта — строгая форма OTA-сравнения с
  // нормализацией v; ведущие нули/мусор честно пустая, не токен на сервер.
  const versionToken = crashMetaToken(safeGetStab(o, 'version')).replace(/^v/, '');
  const version =
    versionToken.length <= 32 &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.test(
      versionToken,
    )
      ? versionToken
      : '';
  return {
    kind: 'crash-dump',
    version,
    platform: crashMetaToken(safeGetStab(o, 'platform')),
    arch: crashMetaToken(safeGetStab(o, 'arch')),
    // ПСЕКР230: reason без путей (C:\Users\<имя>) и секретов.
    reason: sanitizeLogText(
      safeStringStab(safeGetStab(o, 'reason') || '')
        // AM11: путь с пробелами (C:\Users\John Doe\x) режется целиком
        // до конца строки, секрет после двоеточия — как после '='.
        .replace(
          /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
          '$1=[скрыто]',
        ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
        .replace(
          /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
          '[скрыто: ключ]',
        ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
        .replace(/[A-Za-z]:\\.*$/g, '<path>')
        .replace(/\\\\[^\s\\]+\\.*$/g, '<path>')
        .replace(/\/(?:home|Users)\/[^\s]*/g, '<path>')
        // EK03-230: относительный путь Users\<имя>\... — тоже путь с именем.
        .replace(/\b(?:Users|home)[\\/][^\s]+/g, '<path>')
        // FW08-230: userinfo в URL и цитированный секрет с пробелами.
        .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1<redacted>@')
        .replace(
          /(["']?\b(?!(?:author|token[_-]?count|hotkey)["']?\s*[:=])[a-z0-9_-]{0,64}?(?:token|secret|key|password|passwd|pwd|pass|auth|cookie|session|bearer|jwt|api[_-]?key|application[_-]?id|private[_-]?key|client[_-]?id)[a-z0-9_-]{0,64}["']?\s*[:=]\s*")[^"]*(")/gi,
          '$1<redacted>$2',
        )
        .replace(
          /(["']?\b(?!(?:author|token[_-]?count|hotkey)["']?\s*[:=])[a-z0-9_-]{0,64}?(?:token|secret|key|password|passwd|pwd|pass|auth|cookie|session|bearer|jwt|api[_-]?key|application[_-]?id|private[_-]?key|client[_-]?id)[a-z0-9_-]{0,64}["']?\s*[:=]\s*')[^']*(')/gi,
          '$1<redacted>$2',
        )
        // DE10: pwd=/pass:/Authorization Basic — те же секреты, что password=.
        .replace(
          /\bauthorization\s*[:=]\s*(?:basic|bearer|token|digest|hmac)?\s*\S+/gi,
          'authorization=<redacted>',
        )
        // EK03-230: JSON-форма {"password":"..."} и короткий
        // application_id=... — те же секреты, кавычки не спасают.
        .replace(
          /(["']?\b(?!(?:author|token[_-]?count|hotkey)["']?\s*[:=])[a-z0-9_-]{0,64}?(?:token|secret|key|password|passwd|pwd|pass|auth|cookie|session|bearer|jwt|api[_-]?key|application[_-]?id|private[_-]?key|client[_-]?id)[a-z0-9_-]{0,64}["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi,
          '$1<redacted>',
        )
        .replace(/\b(?:basic|bearer)\s+\S+/gi, '<redacted>')
        .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '<redacted>'),
      64,
    ),
    size:
      typeof sizeRaw === 'number' && Number.isFinite(sizeRaw) && sizeRaw > 0
        ? Math.floor(sizeRaw)
        : 0,
  };
}

// ---------- п.41: HiDPI размеры окна ----------
// CSS-px контента × масштаб = DIP окна: ceil (round вниз обрезал пиксель
// при дробном масштабе), кламп в workArea с запасом на квантование
// физических пикселей при scaleFactor>1.
function dipWindowSize(contentW, contentH, scale, workArea) {
  // 2.2.9 (ПСТАБ): Infinity/NaN в масштабе или контенте не должны давать
  // бесконечное окно; крошечная workArea не должна сжимать окно ниже
  // пригодного минимума (раньше 20px workArea давала окно 12px).
  // П28NU28-NU02: десятичные числовые строки синка — те же числа, как
  // NC01 в соседней геометрии; hex/bool/экспонента не геометрия.
  const geo = (v) =>
    typeof v === 'number'
      ? v
      : typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(v.trim())
        ? Number(v.trim())
        : NaN;
  const scN = geo(scale);
  const cwN = geo(contentW);
  const chN = geo(contentH);
  const sc = Number.isFinite(scN) && scN > 0 ? Math.min(scN, 4) : 1;
  const cw = Number.isFinite(cwN) && cwN > 0 ? cwN : 0;
  const ch = Number.isFinite(chN) && chN > 0 ? chN : 0;
  // П23AQ-DK07: пол 160 шире дока 120xscale — известная ширина
  // контента даёт точное окно; 160 только fallback без контента.
  let w = cw > 0 ? Math.max(28, Math.ceil(cw * sc)) : 160;
  let h = Math.max(28, Math.ceil(ch * sc));
  // HI28-230: бросающие геттеры workArea — нет workArea, не throw.
  const waW = geo(safeGetStab(workArea, 'width'));
  const waH = geo(safeGetStab(workArea, 'height'));
  // П28JG-ZQ04: пол не шире/выше самой workArea (класс DK07/KR06):
  // запас 8 DIP, но на крошечной области окно целиком внутри неё.
  if (Number.isFinite(waW) && waW > 0) {
    w = Math.min(w, Math.floor(waW) > 8 ? Math.floor(waW) - 8 : Math.max(1, Math.floor(waW)));
  }
  if (Number.isFinite(waH) && waH > 0) {
    h = Math.min(h, Math.floor(waH) > 8 ? Math.floor(waH) - 8 : Math.max(1, Math.floor(waH)));
  }
  // AM18: без workArea окно тоже имеет потолок (16384 — предел текстуры).
  return { width: Math.min(w, 16384), height: Math.min(h, 16384) };
}

// П23S-BE03: хранилище crash-маркера — неудачная запись не молчит:
// state.writeFailed/writeError в диагностику и честное предупреждение,
// recovery-notice только на переходе в failed. deps: {fs, markerPath,
// dirname, atomicWrite, readJson, noteRecovery, note}.
function createCrashMarkerStore(deps) {
  const d = deps || {};
  const state = { writeFailed: false, writeError: '' };
  function readCrashMarker() {
    try {
      return normalizeCrashMarker(d.readJson(d.markerPath, 262144));
    } catch (e) {
      if (e && e.code !== 'ENOENT' && typeof d.noteRecovery === 'function') {
        d.noteRecovery('crash-marker-reset');
      }
      return normalizeCrashMarker(null);
    }
  }
  function writeCrashMarker(marker) {
    try {
      d.fs.mkdirSync(d.dirname(d.markerPath), { recursive: true });
      d.atomicWrite(d.fs, d.markerPath, JSON.stringify(marker));
      state.writeFailed = false;
      state.writeError = '';
      return true;
    } catch (e) {
      if (!state.writeFailed && typeof d.noteRecovery === 'function') {
        d.noteRecovery('crash-marker-write-failed');
      }
      state.writeFailed = true;
      state.writeError = e?.code || String(e?.message || e);
      if (typeof d.note === 'function') d.note(e); // маркер не роняет запуск
      return false;
    }
  }
  return { readCrashMarker, writeCrashMarker, state };
}

module.exports = {
  CRASH_WINDOW_MS,
  CRASH_LOOP_THRESHOLD,
  RECOVERY_MAX_ATTEMPTS,
  normalizeCrashMarker,
  consumeHwDisable,
  recordCrash,
  pruneCrashMarker,
  recoveryDecision,
  BOOT_STABLE_MS,
  BOOT_LOOP_THRESHOLD,
  SAFE_MODE_RETRY_STABLE_BOOTS,
  bootDecision,
  markStableBoot,
  markCleanExit,
  gpuDialogDecision,
  rolloutUuidForInstall,
  rolloutBucketPercent,
  isInRollout,
  parseStagingPercentage,
  // FD12: наружу копия — мутация экспортированного объекта не меняет
  // внутренние defaults, по которым работает evaluateFlag.
  FLAG_DEFAULTS: Object.assign({}, FLAG_DEFAULTS),
  parseFeatureFlags,
  evaluateFlag,
  LOG_LEVELS: LOG_LEVELS.slice(),
  normalizeLogLevel,
  sanitizeLogText,
  formatLogLine,
  stableStringify,
  checksumOf,
  withChecksum,
  serializeWithChecksum,
  verifyChecksum,
  CRASH_DUMP_MAX_BYTES,
  crashUploadDecision,
  crashReportMeta,
  dipWindowSize,
  createCrashMarkerStore, // П23S-BE03
};
