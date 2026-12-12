// set-fuses.js — Electron fuses (поток 3, п.105/122).
//
// Отключает опасные возможности упакованного .exe:
//   RunAsNode=false — нельзя запустить exe как node (ELECTRON_RUN_AS_NODE)
//   EnableNodeOptionsEnvironmentVariable=false — NODE_OPTIONS не подхватываются
//   EnableNodeCliInspectArguments=false — 2.3.0 (фронт M): к main-процессу
//     нельзя прицепить дебаггер через CLI. ЦЕНА (честно): Playwright
//     _electron.launch() подключается через Node-инспектор (--inspect) и при
//     false вечно висит в таймауте (диагноз 2.2.5) — windows-smoke E2E на
//     установленном exe НЕ заработает, пока smoke не переведён на опцию B
//     (spawn + --remote-debugging-port + connectOverCDP; app.evaluate в CDP
//     нет, часть проверок переписывается через preload-мост). До опции B
//     релизный smoke-гейт будет красным — это осознанный остаток фронта M,
//     а не сюрприз: см. отчёт фронта M 2.3.0.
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

const fs = require('fs');
const path = require('path');
const { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } = require('@electron/fuses');

const FUSES = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  // EnableEmbeddedAsarIntegrityValidation — см. шапку: выключено сознательно.
};

async function setFuses(exePath) {
  if (!exePath || !fs.existsSync(exePath)) {
    console.log('[fuses] пропущено: нет exe:', exePath || '(пусто)');
    return { skipped: true, reason: 'no-exe' };
  }
  await flipFuses(exePath, { version: FuseVersion.V1, ...FUSES });
  // ПБК7-230: read-back — flipFuses без проверки мог молча не применить
  // (чужой exe, обрезанный файл); сверяем провод обратно и падаем громко,
  // иначе CI зелёный, а RunAsNode/OnlyLoadAppFromAsar в релизе не те.
  const wire = await getCurrentFuseWire(exePath);
  const mismatches = [];
  for (const [option, expected] of Object.entries(FUSES)) {
    const actual = wire[option];
    // FuseState: 0x31 '1' = enable, 0x30 '0' = disable (см. @electron/fuses).
    const actualBool = actual === 0x31 ? true : actual === 0x30 ? false : null;
    if (actualBool !== expected) mismatches.push(option + '=' + String(actual));
  }
  if (mismatches.length) {
    throw new Error('[fuses] read-back не совпал: ' + mismatches.join(', '));
  }
  console.log('[fuses] OK (read-back подтверждён):', exePath);
  return { skipped: false, exe: exePath, readBack: true };
}

// afterPack-хук electron-builder: context.appOutDir + имя exe из конфига.
// AX11 (2.3.0): FAIL-HARD, как pack-asar-путь. afterPack вызывается
// electron-builder'ом только когда exe уже собран, поэтому отсутствие
// exe здесь — не «Linux-сборка», а переименованный/пропавший артефакт:
// молчаливый skipped отправлял бы exe без fuse (RunAsNode и т.д.) при
// зелёном логе. Ручной CLI-вызов setFuses() сохраняет мягкий skip.
async function afterPack(context) {
  const dir = (context && context.appOutDir) || '';
  const exe = path.join(dir, 'Blitz Stats.exe');
  if (!dir || !fs.existsSync(exe)) {
    throw new Error('[fuses] afterPack: exe не найден, fuse не применены: ' + exe);
  }
  const res = await setFuses(exe);
  if (res?.skipped) {
    throw new Error('[fuses] afterPack: setFuses пропустил существующий exe: ' + exe);
  }
  return res;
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
