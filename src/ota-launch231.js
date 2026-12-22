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
// Модуль без Electron: план запуска, классификация исхода и сам
// PowerShell-launcher (spawn/log инъекцией из main.js); guard
// installLaunched живёт в main.js.

const { installerLaunchArgs } = require('./ota-decisions230.js');
const { isTrustedPowerShellExe } = require('./system-root232.js'); // П22SYS232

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
// П22SYS232: только настоящий корень X:\\Windows, чужая папка с
// вложенной System32 (диск E:, профиль) планом не принимается.
const POWERSHELL_EXE_RE =
  /^[A-Za-z]:\\Windows(?:\.\d+)?\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i;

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
  if (
    typeof powerShellExe !== 'string' ||
    !POWERSHELL_EXE_RE.test(powerShellExe) ||
    !isTrustedPowerShellExe(powerShellExe, input?.systemRootDeps)
  )
    return null; // П22SYS232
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
    const pid = pidMatch ? +pidMatch[1] : null;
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

// Сам запуск помощника: исход launched / uac-cancelled / failed /
// skipped / unconfirmed (таймаут или сигнал: установщик мог стартовать
// в гонке, второй запуск запрещает вызывающий, как ZDE02). Ошибка до
// события spawn — помощник точно не стартовал, можно идти дальше по
// цепочке; ошибка после spawn — не доказательство, исход решают
// exit/таймаут, иначе openPath запустил бы второй установщик.
async function launchInstallerViaPowerShell(installerPath, attemptId, deps) {
  if (deps.platform !== 'win32')
    return {
      outcome: 'skipped',
      launched: false,
      mayStillStart: false,
      pid: null,
      detail: 'не Windows',
    };
  const plan = buildPowerShellInstallerLaunch({
    installerPath,
    attemptId,
    powerShellExe: deps.powerShellExe,
  });
  if (!plan)
    return {
      outcome: 'skipped',
      launched: false,
      mayStillStart: false,
      pid: null,
      detail: 'путь установщика или системный PowerShell не прошли проверку плана запуска',
    };
  deps.log(
    'installer fallback: PowerShell Start-Process -Verb RunAs, args preserved (' +
      plan.installerArgs.join(' ') +
      '), path/args via environment',
  );
  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let helperSpawned = false;
    let stdout = '';
    let stderr = '';
    let timer = null;
    let killTimer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      resolve(result);
    };
    let child;
    try {
      // nosemgrep justification (detect-child-process): команда — системный PowerShell абсолютным путём, -Command фиксированный литерал этого модуля, путь проверенного установщика и фиксированные аргументы переданы окружением.
      child = deps.spawn(plan.command, plan.args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, ...plan.env },
      }); // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process, blitz-no-shell-open-unchecked -- системный PowerShell, команда фиксирована, путь окружением
    } catch (e) {
      deps.log('PowerShell installer fallback spawn threw: ' + (e.message || e));
      finish({
        outcome: 'failed',
        launched: false,
        mayStillStart: false,
        pid: null,
        detail: String(e.message || e),
      });
      return;
    }
    if (child.stdout)
      child.stdout.on('data', (c) => {
        stdout = (stdout + c).slice(-1000);
      });
    if (child.stderr)
      child.stderr.on('data', (c) => {
        stderr = (stderr + c).slice(-4000);
      });
    child.on('spawn', () => {
      helperSpawned = true;
    });
    child.on('error', (e) => {
      deps.log('PowerShell installer fallback error: ' + (e.message || e));
      if (!helperSpawned)
        finish({
          outcome: 'failed',
          launched: false,
          mayStillStart: false,
          pid: null,
          detail: String(e.message || e),
        });
    });
    child.on('exit', (code, signal) => {
      const classified = classifyPowerShellInstallerLaunch({
        code,
        signal,
        stdout,
        stderr,
        timedOut,
      });
      finish({ ...classified, code, signal, detail: stderr.trim().slice(0, 300) });
    });
    timer = setTimeout(() => {
      timedOut = true;
      deps.log(
        'PowerShell installer fallback: no outcome in ' +
          Math.round(plan.timeoutMs / 1000) +
          ' s (UAC не подтверждён?) — killing helper, outcome unconfirmed, second launch refused',
      );
      try {
        child.kill();
      } catch (e) {
        deps.noteSwallowedError(e); /* исход всё равно unconfirmed ниже */
      }
      killTimer = setTimeout(() => {
        try {
          child.unref();
        } catch (e) {
          deps.noteSwallowedError(
            e,
          ); /* помощник мог остаться ждать UAC — guard вызывающего не отпускается */
        }
        finish({
          outcome: 'unconfirmed',
          launched: false,
          mayStillStart: true,
          pid: null,
          detail: 'PowerShell не завершился после таймаута ожидания UAC и kill',
        });
      }, 3000);
    }, plan.timeoutMs);
  });
}

// Исход PowerShell-fallback -> решение вызывающего: launched — успех с
// сохранёнными аргументами; uac-cancelled — честный провал, guard
// отпускается, второй запрос через openPath не показывается;
// unconfirmed — второй запуск запрещён, guard не отпускается; прочие
// исходы — null, цепочка идёт в последний shell.openPath.
function powerShellFallbackResult(psLaunch) {
  if (psLaunch.outcome === 'launched') {
    return {
      log:
        'installer launched via PowerShell Start-Process -Verb RunAs WITH args (--updated/--force-run preserved)' +
        (psLaunch.pid ? ' pid=' + psLaunch.pid : ' (pid не отдан)'),
      result: { ok: true, method: 'powershell', pid: psLaunch.pid || null, argsLost: false },
    };
  }
  if (psLaunch.outcome === 'uac-cancelled') {
    return {
      releaseGuard: true,
      log:
        'installer launch via PowerShell: UAC cancelled by user (1223) — installer not launched, openPath not attempted' +
        (psLaunch.detail ? ': ' + psLaunch.detail : ''),
      result: {
        ok: false,
        reason:
          'Запрос администратора отклонён — установщик не запущен. Нажмите «Обновить» ещё раз и подтвердите запрос Windows.',
        uacCancelled: true,
      },
    };
  }
  if (psLaunch.outcome === 'unconfirmed') {
    return {
      log:
        'installer launch via PowerShell unconfirmed — openPath fallback refused, installer may still start' +
        (psLaunch.detail ? ': ' + psLaunch.detail : ''),
      result: {
        ok: false,
        reason: 'installer-launch-unconfirmed',
        alreadyLaunched: true,
        spawnUnconfirmed: true,
        message:
          'Запуск установщика не подтверждён: он мог уже стартовать, поэтому второй запуск не делается. Если окно установки не появилось, перезапустите приложение и нажмите «Обновить» ещё раз.',
      },
    };
  }
  return null;
}

// Хвост цепочки после неудавшегося прямого spawn: PowerShell-fallback
// с сохранением аргументов, затем последний shell.openPath без них
// (argsLost честно назван вызывающему и в журнал: интерактивный
// установщик, marker и автоперезапуска не будет). ZDE01: файл
// сверяется перед каждым запуском — ожидание UAC могло занять до
// 180 секунд. Guard отпускается только когда установщик точно не
// стартовал; успешный запуск guard не отпускает.
async function runInstallerFallbackChain(deps) {
  const reverifiedPowerShell = await deps.reverify();
  if (!reverifiedPowerShell.ok) {
    deps.releaseGuard();
    deps.log(
      'installer re-verification before PowerShell fallback failed: ' + reverifiedPowerShell.reason,
    );
    return {
      ok: false,
      reason: 'installer re-verification failed: ' + reverifiedPowerShell.reason,
    };
  }
  const psLaunch = await deps.launchPowerShell(deps.installerPath, deps.attemptId);
  const psDecision = powerShellFallbackResult(psLaunch);
  if (psDecision) {
    if (psDecision.releaseGuard) deps.releaseGuard();
    deps.log(psDecision.log);
    return psDecision.result;
  }
  deps.log(
    'PowerShell installer fallback ' +
      psLaunch.outcome +
      (psLaunch.detail ? ': ' + psLaunch.detail : '') +
      ' — falling back to shell.openPath',
  );
  const reverifiedFallback = await deps.reverify();
  if (!reverifiedFallback.ok) {
    deps.releaseGuard();
    deps.log('installer re-verification before openPath failed: ' + reverifiedFallback.reason);
    return { ok: false, reason: 'installer re-verification failed: ' + reverifiedFallback.reason };
  }
  try {
    const err = await deps.openPath(deps.installerPath, (lateErr) =>
      deps.log('shell.openPath installer late error: ' + lateErr),
    );
    if (!err) {
      deps.log(
        'installer launched via shell.openPath WITHOUT args (--updated/--force-run/--blitz-update-attempt lost): interactive installer, no marker, no auto-restart',
      );
      return {
        ok: true,
        method: 'openPath',
        pid: null,
        argsLost: true,
        manualInteractive: true,
        message:
          'Установщик запущен в ручном режиме (прямой запуск не удался): пройдите его шаги в открывшемся окне — автоматический перезапуск и тихая установка в этом режиме недоступны.',
      };
    }
    deps.log('shell.openPath installer failed: ' + err);
  } catch (e) {
    deps.log('shell.openPath installer threw: ' + (e.message || e));
  }
  deps.releaseGuard();
  deps.log('installer launch failed (spawn + PowerShell + openPath), guard released for retry');
  return { ok: false, reason: 'installer launch failed (spawn + PowerShell + openPath)' };
}

module.exports = Object.freeze({
  POWERSHELL_INSTALLER_SCRIPT,
  POWERSHELL_LAUNCH_TIMEOUT_MS,
  buildPowerShellInstallerLaunch,
  classifyPowerShellInstallerLaunch,
  launchInstallerViaPowerShell,
  powerShellFallbackResult,
  runInstallerFallbackChain,
});
