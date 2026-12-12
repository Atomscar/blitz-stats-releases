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
'use strict';

const DEFAULT_RESERVE_BYTES = 300 * 1024 * 1024;

function strictNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Байты: конечное число >= 0, иначе неизвестно (null). Не клампим:
// отрицательное свободное место — это битые данные, а не «0 свободно».
function bytesOrNull(v) {
  const n = strictNum(v);
  return n == null || n < 0 ? null : n;
}

// input: {manual, gameRunning, deferDuringGame, metered,
//   allowMetered, freeDiskBytes, downloadBytes, reserveBytes}
// -> {action: 'download'|'defer'|'blocked', reason, message,
//     neededBytes, freeDiskBytes}
function updateDownloadPlan(input) {
  const i = input && typeof input === 'object' ? input : {};
  const manual = i.manual === true;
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
        Math.ceil(neededBytes / 1048576) +
        ' МБ, свободно ' +
        Math.floor(freeDiskBytes / 1048576) +
        ' МБ. Освободите место и нажмите «Обновить» ещё раз.',
      neededBytes,
      freeDiskBytes,
    };
  }
  // ПJ-АПД230: остановленный канареечный rollout гейтит скачивание:
  // stop — авто defer, ручное blocked (версия с краш-кластером не
  // ставится даже по кнопке, пока rollout не отпустят); hold — только
  // авто defer, ручное действие пользователя не блокируем по неполным данным.
  if (i.rolloutAction === 'stop' || (!manual && i.rolloutAction === 'hold')) {
    return {
      action: manual ? 'blocked' : 'defer',
      reason: 'rollout-' + i.rolloutAction,
      message:
        i.rolloutAction === 'stop'
          ? 'Обновление остановлено: канареечный rollout зафиксировал проблемы у этой версии. Скачивание возобновится после исправления.'
          : 'Обновление отложено: канареечный rollout ещё наблюдает эту версию.',
      neededBytes,
      freeDiskBytes,
    };
  }
  if (!manual && i.gameRunning === true && i.deferDuringGame !== false) {
    return {
      action: 'defer',
      reason: 'game-running',
      message:
        'Обновление отложено: идёт игра. Скачивание начнётся после закрытия игры или по кнопке «Обновить».',
      neededBytes,
      freeDiskBytes,
    };
  }
  if (!manual && i.metered === true && i.allowMetered !== true) {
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
    reason: i.manual === true ? 'manual' : 'scheduled',
    message: 'Проверка обновлений не откладывается: это один лёгкий запрос канала.',
  };
}

module.exports = { updateDownloadPlan, updateCheckPlan, strictNum };
