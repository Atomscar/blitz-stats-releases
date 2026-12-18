// set-fuses.js — Electron fuses (поток 3, п.105/122).
//
// Отключает опасные возможности упакованного .exe:
//   RunAsNode=false — нельзя запустить exe как node (ELECTRON_RUN_AS_NODE)
//   EnableNodeOptionsEnvironmentVariable=false — NODE_OPTIONS не подхватываются
//   EnableNodeCliInspectArguments=false — 2.3.0 (фронт M): к main-процессу
//     нельзя прицепить дебаггер через CLI. ЦЕНА (честно): инспекторный
//     запуск Playwright (--inspect) при false вечно висит в таймауте
//     (диагноз 2.2.5). Фаза 46 фронт B: все упакованные smoke вне
//     buyer-audit переведены на опцию B (spawn + --remote-debugging-port
//     + connectOverCDP, проверки через page/preload): electron-smoke,
//     test-widget, visual (PACKAGED_EXE), pe2e230. Dev-спеки a11y и
//     network-chaos запускают dev-electron без fuse и работают как
//     есть. Fuse покупателю НЕ ослаблять ради тестов.
//   EnableCookieEncryption=true — куки шифруются (DPAPI на Windows)
//   OnlyLoadAppFromAsar=true — код приложения грузится только из app.asar
//   GrantFileProtocolExtraPrivileges=true — фаза 48: false в Electron 45
//     ломает file:// изнутри app.asar (ERR_FILE_NOT_FOUND на
//     существующий renderer/index.html, buyer #36/#37); true = дефолт
//     Electron и поведение 2.2.9, false только с app:// в 2.3.1.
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

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } = require('@electron/fuses');

// @electron/fuses 2.1.3 (ESM-only; require(esm) — Node >=22.12, ровно
// engines дерева): знает WasmTrapHandlers (индекс 8 провода Electron
// 45). Старая 1.8.0 этого fuse не знала, и readback честно падал на
// «неизвестный fuse включён» — сборка на Electron 45 не проходила.
// Откат библиотеки ниже 2.x обязан падать здесь, а не молча терять fuse.
if (typeof FuseV1Options.WasmTrapHandlers !== 'number') {
  throw new Error('[fuses] @electron/fuses без WasmTrapHandlers — нужна версия 2.1.3');
}

const FUSES = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  // ПDT2-230: явный false, а не дефолт Electron: браузерный
  // V8-snapshot не грузится.
  [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
  // Фаза 48 (buyer #36/#37): GrantFileProtocolExtraPrivileges=false
  // в Electron 45 ломает загрузку file:// изнутри app.asar —
  // ERR_FILE_NOT_FOUND на существующий renderer/index.html
  // (воспроизведено стендом: один этот fuse, без guard/query,
  // даёт -6; файл вне asar грузится). Явный true = дефолт Electron
  // и поведение выпущенной 2.2.9; остальные fuse не ослаблены.
  // false возможен только с кастомным app:// протоколом — 2.3.1.
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: true,
  // ПСЕК6-230: явно false, а не дефолт: readback доказывает состояние.
  // Включение — только после Windows tamper-теста (см. шапку), вслепую
  // не включать: класс аварии «релиз не запускается».
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
  // Явно true = дефолт Electron 45 (провод: индекс 8 = 0x31): V8
  // trap-обработчики для wasm. Отключать вслепую нельзя — в приложении
  // wasm-OCR (tesseract.js); явная запись нужна, чтобы readback
  // доказывал состояние, а не принимал неизвестный включённый fuse.
  [FuseV1Options.WasmTrapHandlers]: true,
};

// ПSKILL5-230: имена fuse для отчёта readback (индекс провода -> имя).
const FUSE_NAMES = {};
for (const [name, idx] of Object.entries(FuseV1Options)) {
  if (typeof idx === 'number') FUSE_NAMES[idx] = name;
}

// Чистая сверка провода с ожидаемым набором. Неизвестный байт (не
// 0x30/0x31), отсутствующий индекс и пустой провод — mismatch, не
// «совпало»: readback-гейт не зеленится на мусоре.
function fuseMismatches(wire, expected) {
  const exp = expected || FUSES;
  if (!wire || typeof wire !== 'object') return ['wire отсутствует или не объект'];
  const mismatches = [];
  // getCurrentFuseWire (@electron/fuses 2.x) кладёт в провод ключ
  // version ('1' для FuseVersion.V1) рядом с индексами: это не fuse,
  // но чужая версия провода — mismatch, а не молчаливое принятие.
  if ('version' in wire && String(wire.version) !== String(FuseVersion.V1)) {
    mismatches.push('версия провода fuse: ожидалась ' + FuseVersion.V1 + ', в exe ' + wire.version);
  }
  for (const [option, want] of Object.entries(exp)) {
    const actual = wire[option];
    // FuseState: 0x31 '1' = enable, 0x30 '0' = disable (см. @electron/fuses).
    const actualBool = actual === 0x31 ? true : actual === 0x30 ? false : null;
    if (actualBool !== want) {
      mismatches.push(
        (FUSE_NAMES[option] || option) +
          ': ожидалось ' +
          String(want) +
          ', в exe ' +
          (actualBool === null ? 'байт ' + String(actual) : String(actualBool)),
      );
    }
  }
  // LH21: неизвестный включённый индекс провода (новый fuse Electron,
  // включённый по умолчанию) — mismatch, не молчаливое принятие.
  for (const [option, actual] of Object.entries(wire)) {
    if (option === 'version') continue;
    if (Object.hasOwn(exp, option)) continue;
    if (actual === 0x31) {
      mismatches.push(
        (FUSE_NAMES[option] || 'fuse#' + option) + ': неизвестный fuse включён в exe',
      );
    } else if (actual !== 0x30) {
      mismatches.push(
        (FUSE_NAMES[option] || 'fuse#' + option) + ': неизвестный байт ' + String(actual),
      );
    }
  }
  return mismatches;
}

// ПSKILL5-230: НЕЗАВИСИМЫЙ readback упакованного exe (только чтение,
// без flip): CI-гейт на артефакте, а не на конфиге и не внутри той же
// операции, что ставила fuse. Откаченный/невыставленный fuse, NSIS-
// установщик вместо приложения и отсутствующий exe — громкий отказ.
async function verifyFuses(exePath, readWire) {
  if (!exePath || !fs.existsSync(exePath)) {
    throw new Error('[fuses] verify: exe не найден: ' + (exePath || '(пусто)'));
  }
  if (fs.readFileSync(exePath).includes(Buffer.from('NullsoftInst', 'ascii'))) {
    throw new Error('[fuses] verify REFUSED: ' + exePath + ' — NSIS installer/launcher');
  }
  const wire = await (readWire || getCurrentFuseWire)(exePath);
  const mismatches = fuseMismatches(wire);
  if (mismatches.length) {
    throw new Error('[fuses] verify FAIL ' + exePath + ': ' + mismatches.join('; '));
  }
  console.log('[fuses] verify OK (readback упакованного exe):', exePath);
  return { ok: true, exe: exePath, wire };
}

async function setFuses(exePath) {
  if (!exePath || !fs.existsSync(exePath)) {
    console.log('[fuses] пропущено: нет exe:', exePath || '(пусто)');
    return { skipped: true, reason: 'no-exe' };
  }
  // HS02: NSIS-инсталлер fuse'ами не трогаем (как fix-icon/stamp).
  if (fs.readFileSync(exePath).includes(Buffer.from('NullsoftInst', 'ascii'))) {
    throw new Error('[fuses] REFUSED: ' + exePath + ' — NSIS installer/launcher (NullsoftInst)');
  }
  // ПDT2-230: flipFuses мутирует exe in-place; backup до мутации и
  // восстановление при любом сбое/read-back mismatch — частично
  // przestawiony exe в dist не остаётся.
  // HS22: непредсказуемый backup + COPYFILE_EXCL (O_EXCL) — чужой файл
  // по предсказуемому пути не перезаписывается.
  const backupPath =
    exePath + '.fuses-bak-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  fs.copyFileSync(exePath, backupPath, fs.constants.COPYFILE_EXCL);
  try {
    await flipFuses(exePath, { version: FuseVersion.V1, ...FUSES });
    // ПБК7-230: read-back — flipFuses без проверки мог молча не применить
    // (чужой exe, обрезанный файл); сверяем провод обратно и падаем громко,
    // иначе CI зелёный, а RunAsNode/OnlyLoadAppFromAsar в релизе не те.
    const wire = await getCurrentFuseWire(exePath);
    const mismatches = fuseMismatches(wire);
    if (mismatches.length) {
      throw new Error('[fuses] read-back не совпал: ' + mismatches.join(', '));
    }
  } catch (e) {
    fs.copyFileSync(backupPath, exePath);
    fs.unlinkSync(backupPath);
    throw e;
  }
  fs.unlinkSync(backupPath);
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
  const dir = context?.appOutDir || '';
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
  // ПSKILL5-230: --verify <exe> — readback-гейт CI (только чтение).
  const verify = process.argv[2] === '--verify';
  const target = verify ? process.argv[3] : process.argv[2];
  if (process.argv.length > (verify ? 4 : 3) || target?.startsWith('-')) {
    /* DH2026D16-ZIG05 хвост/флаг не игнорируется */
    console.error('usage: node tools/set-fuses.js [--verify] <path-to-exe>');
    process.exit(2);
  }
  // ПDT2-230: CLI без аргумента — ошибка использования (exit 2), а не
  // молчаливый skipped/exit 0, похожий на успех в CI.
  if (!target) {
    console.error('usage: node tools/set-fuses.js [--verify] <path-to-exe>');
    process.exit(2);
  }
  // HS01: CLI с несуществующим exe — ошибка, а не тихий skipped/exit 0.
  // (Мягкий skip setFuses() остаётся для pack-asar на Linux.)
  if (!fs.existsSync(target)) {
    console.error('[fuses] ОШИБКА: exe не найден:', target);
    process.exit(1);
  }
  (verify ? verifyFuses(target) : setFuses(target)).catch((e) => {
    console.error('[fuses] ОШИБКА:', e.message);
    process.exit(1);
  });
}

module.exports = afterPack;
module.exports.setFuses = setFuses;
module.exports.verifyFuses = verifyFuses;
module.exports.fuseMismatches = fuseMismatches;
module.exports.FUSES = FUSES;
