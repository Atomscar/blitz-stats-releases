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
// байты = null, а не кламп и не выдуманный 0. Отрицательный/битый резерв
// не отменяет проверку диска: берётся дефолтный запас, neededBytes
// никогда не меньше downloadBytes и никогда не Infinity.

const DEFAULT_RESERVE_BYTES = 300 * 1024 * 1024;

function strictNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Байты: целое число >= 0, иначе неизвестно (null). Не клампим:
// отрицательное свободное место — это битые данные, а не «0 свободно»;
// AE7: дробные байты (0.5) — тоже битые данные, не «нужен 1 байт».
function bytesOrNull(v) {
  const n = strictNum(v);
  return n == null || n < 0 || !Number.isInteger(n) ? null : n;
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
    if (t === 'true' || t === 'yes' || t === 'on' || t === '1') return true;
    if (t === 'false' || t === 'no' || t === 'off' || t === '0') return false;
  }
  return null;
}
// AE7: огромные размеры в сообщении — без экспоненты (9.5e+301 МБ).
function fmtMb(bytes) {
  const mb = bytes / 1048576;
  if (!Number.isFinite(mb) || mb >= 1e12) return 'более 1 трлн';
  return String(Math.ceil(mb));
}

// input: {manual, gameRunning, deferDuringGame, metered,
//   allowMetered, freeDiskBytes, downloadBytes, reserveBytes}
// -> {action: 'download'|'defer'|'blocked', reason, message,
//     neededBytes, freeDiskBytes}
function updateDownloadPlan(input) {
  const i = input && typeof input === 'object' ? input : {};
  const manual = boolOrNull(i.manual) === true;
  const downloadRaw = bytesOrNull(i.downloadBytes);
  // Размер 0 — канал размер не назвал (установщик не бывает 0 байт).
  const downloadBytes = downloadRaw != null && downloadRaw > 0 ? downloadRaw : null;
  const freeDiskBytes = bytesOrNull(i.freeDiskBytes);
  const reserveRaw = bytesOrNull(i.reserveBytes);
  const reserve = reserveRaw != null ? reserveRaw : DEFAULT_RESERVE_BYTES;
  let neededBytes = null;
  if (downloadBytes != null) {
    const sum = downloadBytes + reserve;
    // Переполнение суммы не печатаем как Infinity МБ: нужно как минимум
    // сам установщик, это конечная честная нижняя граница.
    neededBytes = Number.isFinite(sum) ? Math.ceil(sum) : Math.ceil(downloadBytes);
  }

  // Места заведомо не хватает — блокируем и ручную загрузку: установщик
  // всё равно упадёт посреди записи, честнее сказать сразу с цифрами.
  if (neededBytes != null && freeDiskBytes != null && freeDiskBytes < neededBytes) {
    return {
      action: 'blocked',
      reason: 'disk-space',
      message:
        'Не хватает места на диске для обновления: нужно около ' +
        fmtMb(neededBytes) +
        ' МБ, свободно ' +
        (freeDiskBytes / 1048576 >= 1e12 ? 'более 1 трлн' : Math.floor(freeDiskBytes / 1048576)) +
        ' МБ. Освободите место и нажмите «Обновить» ещё раз.',
      neededBytes,
      freeDiskBytes,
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
    if (rolloutAction === 'hold' && manual) {
      // hold ручное действие не блокирует — падаем дальше по правилам.
    } else {
      return {
        action: manual ? 'blocked' : 'defer',
        reason: 'rollout-' + rolloutAction,
        message:
          rolloutAction === 'stop'
            ? 'Обновление остановлено: канареечный rollout зафиксировал проблемы у этой версии. Скачивание возобновится после исправления.'
            : 'Обновление отложено: канареечный rollout ещё наблюдает эту версию.',
        neededBytes,
        freeDiskBytes,
      };
    }
  }
  if (!manual && boolOrNull(i.gameRunning) === true && boolOrNull(i.deferDuringGame) !== false) {
    return {
      action: 'defer',
      reason: 'game-running',
      message:
        'Обновление отложено: идёт игра. Скачивание начнётся после закрытия игры или по кнопке «Обновить».',
      neededBytes,
      freeDiskBytes,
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
  };
}

// Проверка (latest.yml) — лёгкая, вокруг игры не откладывается; эта
// функция существует, чтобы правило было явным и тестируемым, а не
// подразумевалось.
function updateCheckPlan(input) {
  const i = input && typeof input === 'object' ? input : {};
  return {
    action: 'check',
    reason: boolOrNull(i.manual) === true ? 'manual' : 'scheduled',
    message: 'Проверка обновлений не откладывается: это один лёгкий запрос канала.',
  };
}

module.exports = { updateDownloadPlan, updateCheckPlan, strictNum };
