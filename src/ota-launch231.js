'use strict';
// ota-launch231.js — 2.3.1: arg-preserving fallback запуска установщика.
//
// Дефект: прямой spawn Setup на ПК владельца падает (EACCES — манифест
// установщика требует повышения, CreateProcess без elevation не может),
// а прежний единственный fallback shell.openPath аргументы передать не
// может: --updated/--force-run/--blitz-update-attempt терялись, вместо
// тихой установки в прежнюю папку открывался GUI-мастер.
//
// Средний fallback: системный Windows PowerShell абсолютным путём
// (%WINDIR%\System32\WindowsPowerShell\v1.0\powershell.exe, не из PATH)
// запускает установщик через Start-Process -Verb RunAs: UAC показывает
// сама Windows по манифесту Setup, аргументы тихой установки сохраняются.
//
// Безопасность: текст -Command — фиксированный литерал этого модуля.
// Путь установщика и каждый аргумент передаются ТОЛЬКО переменными
// окружения и читаются PowerShell как значения, не как код: апостроф,
// пробелы или $(...) в пути не ломают команду и ничего не выполняют в
// повышенном процессе. Аргументы строит installerLaunchArgs (attemptId
// валидируется там же), произвольного ввода в окружении нет: все три
// BLITZ_INSTALLER_ARG* выставляются явно, унаследованное значение
// подменить третий аргумент не может. PSModulePath прибит к модулям
// системного PowerShell 5.1 (прецедент installer.nsi: унаследованный от
// PowerShell 7 PSModulePath ломает автозагрузку встроенных модулей).
//
// Чистый модуль без Electron: построение плана запуска и классификация
// исхода; сам spawn и guard installLaunched живут в main.js.

const { installerLaunchArgs } = require('./ota-decisions230.js');

// Ожидание решения пользователя в UAC: как у повышенного помощника
// ремонта (180 с). Таймаут — не «провал»: установщик мог стартовать в
// гонке с убийством PowerShell, поэтому исход честно «не подтверждён»
// и второй запуск (openPath) запрещён вызывающим.
const POWERSHELL_LAUNCH_TIMEOUT_MS = 180000;

// Фиксированный скрипт: ни путь, ни аргументы сюда не интерполируются.
// Start-Process при отмене UAC бросает Win32Exception 1223
// (ERROR_CANCELLED) — код пробрасывается в exit code и stderr-маркер,
// чтобы отмена отличалась от прочих провалов и не называлась успехом.
const POWERSHELL_INSTALLER_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  'try {',
  '  $blitzArgs = @()',
  "  foreach ($blitzName in @('BLITZ_INSTALLER_ARG1', 'BLITZ_INSTALLER_ARG2', 'BLITZ_INSTALLER_ARG3')) {",
  '    $blitzValue = [Environment]::GetEnvironmentVariable($blitzName)',
  '    if ($blitzValue) { $blitzArgs += $blitzValue }',
  '  }',
  '  $blitzProc = Start-Process -FilePath $env:BLITZ_INSTALLER_PATH -ArgumentList $blitzArgs -Verb RunAs -PassThru',
  '  [Console]::Out.Write([string]$blitzProc.Id)',
  '  exit 0',
  '} catch {',
  '  $blitzCode = 0',
  '  $blitzEx = $_.Exception',
  '  while ($blitzEx) {',
  '    if ($blitzEx -is [System.ComponentModel.Win32Exception]) { $blitzCode = $blitzEx.NativeErrorCode; break }',
  '    $blitzEx = $blitzEx.InnerException',
  '  }',
  "  [Console]::Error.Write('BLITZ_LAUNCH_ERROR:' + $blitzCode + ':' + $_.Exception.Message)",
  '  if ($blitzCode -eq 1223) { exit 1223 }',
  '  exit 1',
  '}',
].join('\n');

// Только системный PowerShell абсолютным путём System32: голое имя из
// PATH/CWD и чужие папки — отказ (fail closed, дальше openPath).
const POWERSHELL_EXE_RE =
  /^[A-Za-z]:\\[^<>:"|?*\r\n]*\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i;

// Путь установщика: абсолютный Windows-путь (диск или UNC), без
// управляющих символов. Апостроф/пробелы/$(...) разрешены — значение
// идёт окружением и кодом не становится.
function isAbsoluteInstallerPath(installerPath) {
  if (typeof installerPath !== 'string' || installerPath.length === 0) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы в пути установщика запрещены явно
  if (/[\u0000-\u001f\u007f]/.test(installerPath)) return false;
  return /^[A-Za-z]:[\\/]/.test(installerPath) || /^\\\\[^\\]+\\[^\\]+/.test(installerPath);
}

// План запуска или null (fallback недоступен, вызывающий идёт дальше
// по цепочке). command/args/env готовы для spawn без shell.
function buildPowerShellInstallerLaunch(input) {
  const installerPath = input?.installerPath;
  const powerShellExe = input?.powerShellExe;
  if (!isAbsoluteInstallerPath(installerPath)) return null;
  if (typeof powerShellExe !== 'string' || !POWERSHELL_EXE_RE.test(powerShellExe)) return null;
  const installerArgs = installerLaunchArgs(input?.attemptId);
  const modulesDir = powerShellExe.replace(/powershell\.exe$/i, 'Modules');
  return Object.freeze({
    method: 'powershell',
    command: powerShellExe,
    args: Object.freeze(['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_INSTALLER_SCRIPT]),
    env: Object.freeze({
      BLITZ_INSTALLER_PATH: installerPath,
      BLITZ_INSTALLER_ARG1: installerArgs[0] || '',
      BLITZ_INSTALLER_ARG2: installerArgs[1] || '',
      BLITZ_INSTALLER_ARG3: installerArgs[2] || '',
      PSModulePath: modulesDir,
    }),
    installerArgs: Object.freeze(installerArgs.slice()),
    timeoutMs: POWERSHELL_LAUNCH_TIMEOUT_MS,
  });
}

// Классификация исхода PowerShell-помощника. outcome:
//  launched      — Start-Process вернул процесс (exit 0), pid если отдан;
//  uac-cancelled — пользователь отклонил UAC (1223): установщик точно
//                  не стартовал, но повторный запрос через openPath не
//                  делается — отказ пользователя уважается;
//  failed        — помощник не стартовал/упал до запуска установщика:
//                  можно идти в последний fallback openPath;
//  unconfirmed   — таймаут или смерть помощника по сигналу: установщик
//                  мог стартовать в гонке, второй запуск запрещён.
function classifyPowerShellInstallerLaunch(result) {
  const code = typeof result?.code === 'number' ? result.code : null;
  const signal = typeof result?.signal === 'string' && result.signal ? result.signal : null;
  const stdout = typeof result?.stdout === 'string' ? result.stdout : '';
  const stderr = typeof result?.stderr === 'string' ? result.stderr : '';
  if (code === 0) {
    // Exit 0 возможен только после возврата Start-Process: даже если
    // таймер таймаута уже сработал, это доказательство запуска.
    const pidMatch = /^\s*(\d+)\s*$/.exec(stdout);
    const pid = pidMatch ? Number(pidMatch[1]) : null;
    return { outcome: 'launched', launched: true, mayStillStart: false, pid: pid > 0 ? pid : null };
  }
  if (code === 1223 || stderr.includes('BLITZ_LAUNCH_ERROR:1223:')) {
    // Код/маркер 1223 — доказательство, что Start-Process бросил до
    // создания процесса, даже если ответ пришёл уже после таймаута.
    return { outcome: 'uac-cancelled', launched: false, mayStillStart: false, pid: null };
  }
  if (result?.timedOut === true || signal) {
    return { outcome: 'unconfirmed', launched: false, mayStillStart: true, pid: null };
  }
  return { outcome: 'failed', launched: false, mayStillStart: false, pid: null };
}

module.exports = Object.freeze({
  POWERSHELL_INSTALLER_SCRIPT,
  POWERSHELL_LAUNCH_TIMEOUT_MS,
  buildPowerShellInstallerLaunch,
  classifyPowerShellInstallerLaunch,
});
