// set-fuses.js — Electron fuses (поток 3, п.105/122).
//
// Отключает опасные возможности упакованного .exe:
//   RunAsNode=false — нельзя запустить exe как node (ELECTRON_RUN_AS_NODE)
//   EnableNodeOptionsEnvironmentVariable=false — NODE_OPTIONS не подхватываются
//   EnableNodeCliInspectArguments=true — !!! НЕ false: Playwright _electron.launch()
//     подключается к main-процессу через Node-инспектор (--inspect); при false
//     launch вечно висит в таймауте ("Process failed to launch!"), хотя само
//     приложение исправно (диагноз 2.2.5, 11 Dec 2026, поток H; Playwright docs,
//     класс Electron, "Known issues": fuse nodeCliInspect НЕ должен быть false).
//     Цена true: к main-процессу можно прицепить дебаггер через CLI —
//     практический риск для stats-приложения низкий. Вернуть false —
//     только после опции B (перевод smoke на spawn +
//     --remote-debugging-port + connectOverCDP), и то НЕ полностью:
//     app.evaluate в CDP нет, поэтому часть проверок smoke (перечисление
//     BrowserWindow, app.getVersion()) придётся переписать через
//     preload-мост / window.blitz или убрать. См. заметку об опции B:
//     ~/workspace/blitz-stats-option-b-notes.md.
//   EnableCookieEncryption=true — куки шифруются (DPAPI на Windows)
//   OnlyLoadAppFromAsar=true — код приложения грузится только из app.asar
// EnableEmbeddedAsarIntegrityValidation НЕ включён (оценка — пакет 6в,
// находка #102): fuse безопасен только с ручным встраиванием хэша
// заголовка asar в ресурсы exe ПОСЛЕ финальной упаковки (pack-asar
// перепаковывает asar после electron-builder, хэш electron-builder
// не подходит). Встроить можно (resedit), но проверить, что приложение
// с fuse запускается на реальном Windows и подменённый asar ловится,
// в этом пакете нельзя: asar integrity validation работает только на
// Windows/macOS, на Linux-ВМ не воспроизводится. Включать вслепую —
// класс аварии 2.2.5 (релиз, который не запускается). Покрытие при этом
// не теряется: подписанный манифест целостности (integrity.js, пакет
// 6в) хэширует каждую запись asar и сам app.asar, проверка при запуске.
// Вернуться к fuse после ручной проверки на ПК пользователя: встроить
// хэш после pack-asar, включить fuse, тест запуска + подменённого asar.
//
// Интеграция: вызывается из tools/pack-asar.js ПОСЛЕ electron-builder
// --win --dir (CI windows-latest), когда exe уже лежит в
// dist/win-unpacked/Blitz Stats.exe. На Linux pack-asar пропускает шаг
// (нет Windows-exe). Можно вызвать и вручную:
//   node tools/set-fuses.js "C:\path\to\Blitz Stats.exe"
// или как afterPack-хук electron-builder (module.exports = async (ctx) => ...).
// flipFuses идемпотентен — повторный прогон безопасен.
// Подпись кода — только после первых денег, НЕ делать сейчас.
'use strict';
const fs = require('fs');
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

const FUSES = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  // EnableEmbeddedAsarIntegrityValidation — см. шапку: выключено сознательно.
};

async function setFuses(exePath) {
  if (!exePath || !fs.existsSync(exePath)) {
    console.log('[fuses] пропущено: нет exe:', exePath || '(пусто)');
    return { skipped: true, reason: 'no-exe' };
  }
  await flipFuses(exePath, { version: FuseVersion.V1, ...FUSES });
  console.log('[fuses] OK:', exePath);
  return { skipped: false, exe: exePath };
}

// afterPack-хук electron-builder: context.appOutDir + имя exe из конфига.
async function afterPack(context) {
  const dir = (context && context.appOutDir) || '';
  const exe = path.join(dir, 'Blitz Stats.exe');
  return setFuses(exe);
}

if (require.main === module) {
  const target = process.argv[2];
  setFuses(target).catch((e) => {
    console.error('[fuses] ОШИБКА:', e.message);
    process.exit(1);
  });
}

module.exports = afterPack;
module.exports.setFuses = setFuses;
module.exports.FUSES = FUSES;
