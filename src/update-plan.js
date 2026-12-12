// update-plan.js — 2.3.0 пакет П8 (п.104): планирование обновления
// вокруг игры. Чистая функция решения: проверка обновлений лёгкая и
// идёт всегда; скачивание установщика откладывается, пока идёт игра
// (если пользователь не нажал «Обновить» вручную — ручное действие
// никогда не блокируем молча), на лимитном подключении (если оно
// помечено в настройках) и при нехватке места на диске (размер из
// канала + запас на распаковку). Неизвестный размер/место — не выдумка:
// решение честно помечает, что проверить не удалось.
'use strict';

function num(v) {
  if (v == null || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// input: {manual, gameRunning, deferDuringGame, metered,
//   allowMetered, freeDiskBytes, downloadBytes, reserveBytes}
// -> {action: 'download'|'defer'|'blocked', reason, message,
//     neededBytes, freeDiskBytes}
function updateDownloadPlan(input) {
  const i = input && typeof input === 'object' ? input : {};
  const manual = i.manual === true;
  const downloadBytes = num(i.downloadBytes);
  const freeDiskBytes = num(i.freeDiskBytes);
  const reserve = num(i.reserveBytes) != null ? num(i.reserveBytes) : 300 * 1024 * 1024;
  const neededBytes =
    downloadBytes != null && downloadBytes > 0 ? Math.ceil(downloadBytes + reserve) : null;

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

module.exports = { updateDownloadPlan, updateCheckPlan };
