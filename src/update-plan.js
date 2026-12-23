// update-plan.js — 2.3.0 пакет П8 (п.104) + ПАПД230: планирование
// обновления вокруг игры. Чистая функция решения: проверка обновлений
// лёгкая и идёт всегда; скачивание установщика откладывается, пока идёт
// игра (если пользователь не нажал «Обновить» вручную — ручное действие
// никогда не блокируем молча), на лимитном подключении (если оно
// помечено в настройках) и при нехватке места на диске (размер из
// канала + запас на распаковку). Неизвестный размер/место — не выдумка:
// решение честно помечает, что проверить не удалось.
// ПАПД230: единый strictNum — только конечное число типа number;
// null/''/'   '/true/[]/строка цифр = «неизвестно» (null), отрицательные
// байты = null, а не кламп и не выдуманный 0. JO11-230: присутствующие
// отрицательные байты (как NaN/Infinity) — битые данные, fail-closed
// defer/blocked с freeDiskBytes=null; отсутствующее/null место —
// прежний контракт OTA (download с честным «определить не удалось»).
// neededBytes никогда не меньше downloadBytes и никогда не Infinity.

const DEFAULT_RESERVE_BYTES = 300 * 1024 * 1024;
// П23FS232: резерв под промежуточную распакованную копию назван тем
// же числом, что порог установщика и переносной сборки (362351 КБ):
// свободное место считается один раз поименно на всех поверхностях.
const UNPACKED_RESERVE_BYTES = 362351 * 1024;

function strictNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Байты: целое число >= 0, иначе неизвестно (null). Не клампим:
// отрицательное свободное место — это битые данные, а не «0 свободно»;
// AE7: дробные байты (0.5) — тоже битые данные, не «нужен 1 байт».
function bytesOrNull(v) {
  const n = strictNum(v);
  // EG23-230: байты вне safe-integer — неизвестно, а не число, в
  // котором резерв тонет в округлении double.
  return n == null || n < 0 || !Number.isSafeInteger(n) ? null : n;
}
// AE7: флаги из store/flags.json могут прийти строками ('true'/'false'
// после сериализации) — 'true' раньше молча игнорировался и обновление
// качалось поверх игры. Неизвестное — null (дефолт вызывающего правила).
function boolOrNull(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    // AM15: 'yes'/'on' — тоже истина: gameRunning='yes' не fail-open.
    // EG24-230: однобуквенные y/n — тоже флаги, не мусор.
    if (t === 'true' || t === 'yes' || t === 'on' || t === '1' || t === 'y' || t === 't')
      return true; /* DH0026D17-ZKZ07 t/f */
    if (t === 'false' || t === 'no' || t === 'off' || t === '0' || t === 'n' || t === 'f')
      return false; /* DH0026D17-ZKZ07 */
  }
  return null;
}
// AE7: огромные размеры в сообщении — без экспоненты (9.5e+301 МБ).
function fmtMb(bytes) {
  const mb = bytes / 1048576;
  if (!Number.isFinite(mb) || mb >= 1e12) return 'более 1 трлн';
  // ПDH0114D16-SU07: группировка тысяч; нужный размер меньше мегабайта — «<1».
  if (mb > 0 && mb < 1) return '<1';
  return Math.ceil(mb).toLocaleString('ru-RU');
}
// ПDH0114D16-SU07: свободное место усечением, но 0,9 МБ — «<1», не «0»,
// и с группировкой тысяч, как нужный размер.
function fmtFreeMb(bytes) {
  const mb = bytes / 1048576;
  if (!Number.isFinite(mb) || mb >= 1e12) return 'более 1 трлн';
  if (mb > 0 && mb < 1) return '<1';
  return Math.floor(mb).toLocaleString('ru-RU');
}

// input: {manual, gameRunning, deferDuringGame, metered,
//   allowMetered, freeDiskBytes, downloadBytes, reserveBytes}
// -> {action: 'download'|'defer'|'blocked', reason, message,
//     neededBytes, freeDiskBytes}
function updateDownloadPlan(input) {
  // GK05-230: функция с полями — тот же носитель параметров, что объект.
  const src = input && (typeof input === 'object' || typeof input === 'function') ? input : {};
  // FV16-18: снимок каждого поля одним чтением. Stateful getter
  // (gameRunning true->false, rolloutAction stop->advance,
  // downloadBytes 1e308->100) раньше проходил проверку первым
  // значением, а решение принималось по второму — fail-open.
  let i;
  try {
    i = {
      manual: src.manual,
      gameRunning: src.gameRunning,
      deferDuringGame: src.deferDuringGame,
      metered: src.metered,
      allowMetered: src.allowMetered,
      freeDiskBytes: src.freeDiskBytes,
      freeDiskVolumes: src.freeDiskVolumes,
      freeDiskLabel: src.freeDiskLabel,
      downloadBytes: src.downloadBytes,
      reserveBytes: src.reserveBytes,
      rolloutAction: src.rolloutAction,
    };
  } catch (_e) {
    // GA10-230: бросающий getter — fail-closed, не сырой throw.
    return {
      action: 'defer',
      reason: 'input-unknown',
      message: 'Обновление отложено: не удалось прочитать параметры загрузки.',
      neededBytes: null,
      freeDiskBytes: null,
    };
  }
  const manual = boolOrNull(i.manual) === true;
  const manualGarbage = i.manual != null && boolOrNull(i.manual) === null;
  const downloadRaw = bytesOrNull(i.downloadBytes);
  // Размер 0 — канал размер не назвал (установщик не бывает 0 байт).
  // methods36-A D2: дробный положительный размер — не «неизвестно»:
  // нужно ceil байт, проверка диска не обходится. Дробное свободное
  // место — floor (целых свободных байт не больше). Отрицательное/
  // нечисло по-прежнему неизвестно (null), как раньше.
  const fracBytes = (v, mode) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 && !Number.isInteger(v) ? mode(v) : null;
  // AE7: дробный размер установщика (0.5) — битые данные канала,
  // neededBytes честно null, а не выдуманный 1 байт.
  // DH1719-LP01: дробный размер >=1 байта — ceil (комментарий выше
  // обещал, код не строил: 5 ГБ с .5 обходили проверку диска);
  // 0<v<1 — битые данные канала (AE7), fail-closed ниже.
  const downloadFrac = fracBytes(i.downloadBytes, Math.ceil);
  const downloadBytes =
    downloadRaw != null && downloadRaw > 0
      ? downloadRaw
      : downloadFrac != null && downloadFrac >= 1 && i.downloadBytes >= 1
        ? downloadFrac
        : null;
  const freeRaw = bytesOrNull(i.freeDiskBytes);
  let freeDiskBytes = freeRaw != null ? freeRaw : fracBytes(i.freeDiskBytes, Math.floor);
  // П23DV232: минимум по томам называет виновный диск поименно:
  // установка на E: при минимуме на системном C: не выглядит ложной
  // блокировкой. Подпись тома чистится от управляющих символов и
  // капится — в сообщение покупателя сырой ввод не идёт.
  const cleanLabel = (v) =>
    typeof v === 'string'
      ? [...v]
          .map((ch) => (ch.codePointAt(0) < 32 || ch.codePointAt(0) === 127 ? ' ' : ch))
          .join('')
          .trim()
          .slice(0, 120) || null
      : null;
  let freeDiskLabel = cleanLabel(i.freeDiskLabel);
  try {
    if (Array.isArray(i.freeDiskVolumes)) {
      let minVolume = null;
      for (const entry of i.freeDiskVolumes.slice(0, 16)) {
        if (!entry || typeof entry !== 'object') continue;
        const raw = bytesOrNull(entry.bytes);
        const bytes = raw != null ? raw : fracBytes(entry.bytes, Math.floor);
        if (bytes == null) continue;
        if (minVolume == null || bytes < minVolume.bytes)
          minVolume = { bytes, label: cleanLabel(entry.label) };
      }
      if (minVolume != null) {
        freeDiskBytes = minVolume.bytes;
        freeDiskLabel = minVolume.label;
      }
    }
  } catch (_e) {
    // Битый список томов — скалярное место выше остаётся честным.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  const diskWhere = freeDiskLabel ? ' ' + freeDiskLabel : '';
  const reserveRaw = bytesOrNull(i.reserveBytes);
  const reserveFrac = fracBytes(i.reserveBytes, Math.ceil);
  // DH2144-S09: дефолтный резерв учитывает пик: копия в delta-кэш +
  // pending + распаковка NSIS — до двух лишних размеров установщика
  // сверх скачанного; явный reserveBytes вызывающего не трогаем.
  const peakReserve =
    downloadBytes != null
      ? Math.max(DEFAULT_RESERVE_BYTES, UNPACKED_RESERVE_BYTES, downloadBytes * 2)
      : Math.max(DEFAULT_RESERVE_BYTES, UNPACKED_RESERVE_BYTES);
  /* DH1829D16-ZGO04: явный резерв ниже пикового минимума (0, 0.5, 1
     байт) запас диска не отменяет — neededBytes не ниже
     downloadBytes + пиковый резерв; больший явный резерв цел. */
  const reserveExplicit =
    reserveRaw != null && reserveRaw > 0 ? reserveRaw : reserveFrac != null ? reserveFrac : null;
  const reserve = reserveExplicit != null ? Math.max(reserveExplicit, peakReserve) : peakReserve;
  // EG23-230: присутствующие, но небезопасные байты — битые данные
  // канала/диска: fail-closed, а не download по поглощённому резерву.
  // GK01-04-230: присутствующие Infinity/NaN — битые данные, а не
  // «размер неизвестен»: fail-closed, резерв не подменяется дефолтом.
  const unsafeBytes = [i.downloadBytes, i.freeDiskBytes, i.reserveBytes].some(
    (v) =>
      // KZ13-230: присутствующие байты не-number (строка/bool/объект) —
      // битые данные fail-closed, не «размер неизвестен».
      (v != null && typeof v !== 'number') ||
      (typeof v === 'number' &&
        (!Number.isFinite(v) || v < 0 || Math.abs(v) > Number.MAX_SAFE_INTEGER)) ||
      // DH1719-LP01: размер установщика между 0 и 1 байтом — битый канал.
      (v === i.downloadBytes && typeof v === 'number' && v > 0 && v < 1),
  );
  // П27HL-YI14: присутствующий битый резерв дефолтным пиком не
  // подменяется (GK01): neededBytes честно null, действие прежнее.
  const reserveBroken = i.reserveBytes != null && reserveRaw == null && reserveFrac == null;
  let neededBytes = null;
  let neededOverflow = false;
  if (downloadBytes != null && !reserveBroken) {
    const sum = downloadBytes + reserve;
    // GA09-230: сумма вне safe-integer — честный null + fail-closed,
    // а не число, в котором резерв тонет в округлении double.
    if (Number.isSafeInteger(sum)) neededBytes = sum;
    else neededOverflow = true;
  }

  if (unsafeBytes || neededOverflow) {
    // CR-P08-230: битый резерв не отменяет известную нехватку диска:
    // свободного места меньше самого установщика (резерв >= 0) —
    // blocked с цифрами и в авто-режиме, а не defer «неизвестно».
    if (freeDiskBytes != null && downloadBytes != null && freeDiskBytes < downloadBytes) {
      return {
        action: 'blocked',
        reason: 'disk-space',
        message:
          'Не хватает места на диске' +
          diskWhere +
          ' для обновления: нужно минимум около ' +
          fmtMb(downloadBytes) +
          ' МБ, свободно ' +
          fmtFreeMb(freeDiskBytes) +
          ' МБ. Освободите место и нажмите «Обновить» ещё раз.',
        neededBytes,
        freeDiskBytes,
        freeDiskLabel,
      };
    }
    return {
      action: manual ? 'blocked' : 'defer',
      reason: 'disk-space-unknown',
      message:
        'Не удалось достоверно определить размер обновления или свободное место на диске. Скачивание отложено.',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  // DE15: 0 свободных байт — места нет при любом размере установщика,
  // даже если канал размер не назвал (neededBytes=null).
  if (freeDiskBytes === 0) {
    return {
      action: 'blocked',
      reason: 'disk-space',
      message:
        'Не хватает места на диске' +
        diskWhere +
        ' для обновления: свободно 0 МБ. ' +
        'Освободите место и нажмите «Обновить» ещё раз.',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  // IM04-230: размер неизвестен, но свободного места меньше резерва —
  // staging всё равно умрёт посреди записи: blocked с цифрами, а не
  // fail-open download при 1 байте свободного места.
  if (neededBytes == null && freeDiskBytes != null && freeDiskBytes < reserve) {
    return {
      action: 'blocked',
      reason: 'disk-space-unknown',
      message:
        'Не хватает места на диске' +
        diskWhere +
        ' для обновления: свободно ' +
        fmtFreeMb(freeDiskBytes) +
        ' МБ, нужно минимум около ' +
        fmtMb(reserve) +
        ' МБ запаса. Освободите место и нажмите «Обновить» ещё раз.',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  // Места заведомо не хватает — блокируем и ручную загрузку: установщик
  // всё равно упадёт посреди записи, честнее сказать сразу с цифрами.
  if (neededBytes != null && freeDiskBytes != null && freeDiskBytes < neededBytes) {
    return {
      action: 'blocked',
      reason: 'disk-space',
      message:
        'Не хватает места на диске' +
        diskWhere +
        ' для обновления: нужно около ' +
        fmtMb(neededBytes) +
        ' МБ, свободно ' +
        fmtFreeMb(freeDiskBytes) +
        ' МБ. Освободите место и нажмите «Обновить» ещё раз.',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  // ПJ-АПД230: остановленный канареечный rollout гейтит скачивание:
  // stop — авто defer, ручное blocked (версия с краш-кластером не
  // ставится даже по кнопке, пока rollout не отпустят); hold — только
  // авто defer, ручное действие пользователя не блокируем по неполным данным.
  // AE7: rolloutAction нормализуем (регистр/пробелы из flags.json);
  // неизвестное непустое значение — fail-closed, а не fail-open download.
  // AM01: advance/done — здоровая канарейка, скачивание разрешено, а не
  // «неизвестное значение». AM15: не-строка (123/true/{}) — битые данные,
  // fail-closed, а не молчаливый download.
  const rolloutAction =
    typeof i.rolloutAction === 'string' && i.rolloutAction.trim()
      ? i.rolloutAction.trim().toLowerCase()
      : i.rolloutAction == null || (typeof i.rolloutAction === 'string' && !i.rolloutAction.trim())
        ? null
        : 'invalid';
  if (rolloutAction != null && rolloutAction !== 'advance' && rolloutAction !== 'done') {
    // DH1459-IX08: hold не блокирует ручное; мусорный manual ниже даст честный defer
    if (rolloutAction === 'hold' && (manual || manualGarbage)) {
      // hold ручное действие не блокирует — падаем дальше по правилам.
    } else {
      return {
        action: manual || manualGarbage ? 'blocked' : 'defer',
        reason: 'rollout-' + rolloutAction,
        message:
          rolloutAction === 'stop'
            ? 'Обновление остановлено: канареечный rollout зафиксировал проблемы у этой версии. Скачивание возобновится после исправления.'
            : 'Обновление отложено: канареечный rollout ещё наблюдает эту версию.',
        neededBytes,
        freeDiskBytes,
        freeDiskLabel,
      };
    }
  }
  // methods36-A D2: мусорное (присутствует, но не boolean) условие —
  // fail-closed defer, как rolloutAction (AM15): неизвестная игра не
  // равна «игры нет», неизвестный лимит не равен «лимита нет».
  // Отсутствующее/null — прежняя политика «неизвестно, не блокируем».
  const garbageFlag = (v) => v != null && boolOrNull(v) === null;
  if (manualGarbage) {
    return {
      action: 'defer',
      reason: 'manual-state-unknown',
      message: 'Обновление отложено: не удалось определить, ручное ли это действие.',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  if (!manual && garbageFlag(i.gameRunning) && boolOrNull(i.deferDuringGame) !== false) {
    return {
      action: 'defer',
      reason: 'game-state-unknown',
      message:
        'Обновление отложено: не удалось определить, идёт ли игра. Скачать сейчас можно кнопкой «Обновить».',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  if (!manual && garbageFlag(i.metered) && boolOrNull(i.allowMetered) !== true) {
    return {
      action: 'defer',
      reason: 'metered-state-unknown',
      message:
        'Обновление отложено: не удалось определить, лимитное ли подключение. Скачать сейчас можно кнопкой «Обновить».',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  if (!manual && boolOrNull(i.gameRunning) === true && boolOrNull(i.deferDuringGame) !== false) {
    return {
      action: 'defer',
      reason: 'game-running',
      message:
        'Обновление отложено: идёт игра. Скачивание начнётся после закрытия игры или по кнопке «Обновить».',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  if (!manual && boolOrNull(i.metered) === true && boolOrNull(i.allowMetered) !== true) {
    return {
      action: 'defer',
      reason: 'metered-connection',
      message:
        'Обновление отложено: подключение помечено как лимитное. Скачать сейчас можно кнопкой «Обновить».',
      neededBytes,
      freeDiskBytes,
      freeDiskLabel,
    };
  }
  return {
    action: 'download',
    reason: manual ? 'manual' : 'scheduled',
    message:
      neededBytes == null
        ? 'Размер обновления канал не назвал — место на диске проверить не удалось.'
        : freeDiskBytes == null
          ? 'Свободное место на диске определить не удалось.'
          : 'Место на диске хватает, скачивание разрешено.',
    neededBytes,
    freeDiskBytes,
    freeDiskLabel,
  };
}

// Проверка (latest.yml) — лёгкая, вокруг игры не откладывается; эта
// функция существует, чтобы правило было явным и тестируемым, а не
// подразумевалось.
function updateCheckPlan(input) {
  let manual = null;
  try {
    manual =
      input && (typeof input === 'object' || typeof input === 'function') ? input.manual : null;
  } catch (_e) {
    manual = null;
  }
  return {
    action: 'check',
    reason: boolOrNull(manual) === true ? 'manual' : 'scheduled',
    message: 'Проверка обновлений не откладывается: это один лёгкий запрос канала.',
  };
}

module.exports = Object.freeze({
  updateDownloadPlan,
  updateCheckPlan,
  strictNum,
  UNPACKED_RESERVE_BYTES,
}); // GK37-230
