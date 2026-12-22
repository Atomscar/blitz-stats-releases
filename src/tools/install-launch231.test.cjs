// biome-ignore-all format: уплотнённый модуль, тесты сверяют проводку дословно.
'use strict';
/* 2.3.1: arg-preserving fallback запуска установщика.
 * Прямой spawn Setup падает EACCES (манифест requireAdministrator),
 * прежний shell.openPath терял --updated/--force-run/attemptId и
 * открывал GUI-мастер вместо тихой установки в прежнюю папку.
 * Средний fallback — системный PowerShell Start-Process -Verb RunAs,
 * путь и аргументы только окружением. Здесь: чистый план/классификация
 * (ota-launch231.js), порядок цепочки статически по main.js, журнал
 * метода и seeded-мутация, убирающая fallback. Живой Windows/UAC —
 * отдельный остаток, здесь не имитируется. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(SRC, name), 'utf8');
const launch = require(path.join(SRC, 'ota-launch231.js'));
const main = read('main.js');

const PS_EXE = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const SETUP = 'E:\\Program Files\\Blitz Stats\\BlitzStats-Setup-2.3.1.exe';

test('план: известные аргументы тихой установки, attemptId третьим', () => {
  const plan = launch.buildPowerShellInstallerLaunch({
    installerPath: SETUP,
    attemptId: 'attempt-12345678',
    powerShellExe: PS_EXE,
  });
  assert.ok(plan);
  assert.equal(plan.method, 'powershell');
  assert.equal(plan.command, PS_EXE);
  assert.deepEqual(plan.installerArgs, [
    '--updated',
    '--force-run',
    '--blitz-update-attempt=attempt-12345678',
  ]);
  assert.equal(plan.env.BLITZ_INSTALLER_PATH, SETUP);
  assert.equal(plan.env.BLITZ_INSTALLER_ARG1, '--updated');
  assert.equal(plan.env.BLITZ_INSTALLER_ARG2, '--force-run');
  assert.equal(plan.env.BLITZ_INSTALLER_ARG3, '--blitz-update-attempt=attempt-12345678');
  assert.equal(plan.env.PSModulePath, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules');
  assert.equal(plan.timeoutMs, 180000);
  assert.deepEqual(plan.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  assert.match(plan.args[3], /Start-Process -FilePath \$env:BLITZ_INSTALLER_PATH/);
  assert.match(plan.args[3], /-Verb RunAs/);
});

test('план: без attemptId третий аргумент пуст, унаследованный не подменит', () => {
  for (const attemptId of [
    undefined,
    null,
    '',
    '../../evil',
    '$(Remove-Item C:\\)',
    'короткий',
    'a b c d e f g h',
  ]) {
    const plan = launch.buildPowerShellInstallerLaunch({
      installerPath: SETUP,
      attemptId,
      powerShellExe: PS_EXE,
    });
    assert.ok(plan, String(attemptId));
    assert.deepEqual(plan.installerArgs, ['--updated', '--force-run']);
    assert.equal(plan.env.BLITZ_INSTALLER_ARG3, '');
  }
});

test('план: апостроф/пробелы/$(...) в пути — только окружение, не командная строка', () => {
  const evilPath =
    "C:\\Users\\O'Brien $(Remove-Item -Recurse C:\\); ' & calc.exe & '\\BlitzStats-Setup-2.3.1.exe";
  const plan = launch.buildPowerShellInstallerLaunch({
    installerPath: evilPath,
    attemptId: 'attempt-12345678',
    powerShellExe: PS_EXE,
  });
  assert.ok(plan);
  assert.equal(plan.env.BLITZ_INSTALLER_PATH, evilPath);
  const commandLine = [plan.command, ...plan.args].join(' ');
  assert.ok(!commandLine.includes(evilPath), 'путь попал в командную строку');
  assert.ok(!commandLine.includes("O'Brien"), 'апостроф из пути попал в командную строку');
  assert.ok(!commandLine.includes('Remove-Item'), '$(...) из пути попал в командную строку');
  assert.ok(!commandLine.includes('attempt-12345678'), 'attemptId попал в командную строку');
  assert.ok(!commandLine.includes('--updated'), 'аргументы установщика попали в командную строку');
  // Скрипт — фиксированный литерал модуля, одинаковый для любого пути.
  assert.equal(plan.args[3], launch.POWERSHELL_INSTALLER_SCRIPT);
});

test('план: только системный PowerShell абсолютным путём, путь установщика абсолютный', () => {
  const base = { installerPath: SETUP, attemptId: null };
  for (const powerShellExe of [
    'powershell.exe',
    'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'C:\\Temp\\powershell.exe',
    'C:\\Windows\\System32\\cmd.exe',
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe ',
    '',
    null,
  ]) {
    assert.equal(
      launch.buildPowerShellInstallerLaunch({ ...base, powerShellExe }),
      null,
      String(powerShellExe),
    );
  }
  // Регистр и несистемный диск Windows допустимы, если корень
  // настоящий (папка не записываема пользователем, П22SYS232).
  assert.ok(
    launch.buildPowerShellInstallerLaunch({
      ...base,
      powerShellExe: 'e:\\windows\\system32\\windowspowershell\\v1.0\\POWERSHELL.EXE',
      systemRootDeps: { accessSync: () => { const e = new Error('denied'); e.code = 'EACCES'; throw e; } },
    }),
  );
  // Чужая папка с вложенной System32 планом отклоняется (П22SYS232).
  assert.equal(
    launch.buildPowerShellInstallerLaunch({
      ...base,
      powerShellExe: 'e:\\evil\\system32\\windowspowershell\\v1.0\\powershell.exe',
    }),
    null,
  );
  for (const installerPath of [
    '',
    'BlitzStats-Setup.exe',
    'relative\\Setup.exe',
    'C:\\Setup\u0000.exe',
    null,
  ]) {
    assert.equal(
      launch.buildPowerShellInstallerLaunch({
        installerPath,
        attemptId: null,
        powerShellExe: PS_EXE,
      }),
      null,
      String(installerPath),
    );
  }
  assert.ok(
    launch.buildPowerShellInstallerLaunch({
      installerPath: '\\\\server\\share\\BlitzStats-Setup-2.3.1.exe',
      attemptId: null,
      powerShellExe: PS_EXE,
    }),
  );
});

test('классификация: успех, отмена UAC, провал, неподтверждённость', () => {
  const classify = launch.classifyPowerShellInstallerLaunch;
  assert.deepEqual(classify({ code: 0, stdout: '4242' }), {
    outcome: 'launched',
    launched: true,
    mayStillStart: false,
    pid: 4242,
  });
  // Exit 0 без pid — Start-Process всё равно вернул процесс.
  assert.equal(classify({ code: 0, stdout: '' }).outcome, 'launched');
  assert.equal(classify({ code: 0, stdout: '' }).pid, null);
  // Exit 0 после таймаута — доказательство запуска, не unconfirmed.
  assert.equal(classify({ code: 0, stdout: '7', timedOut: true }).outcome, 'launched');
  // Отмена UAC — честный провал, не успех и не mayStillStart.
  assert.deepEqual(classify({ code: 1223, stderr: 'BLITZ_LAUNCH_ERROR:1223:cancelled' }), {
    outcome: 'uac-cancelled',
    launched: false,
    mayStillStart: false,
    pid: null,
  });
  assert.equal(classify({ code: 1, stderr: 'BLITZ_LAUNCH_ERROR:1223:x' }).outcome, 'uac-cancelled');
  assert.equal(classify({ code: 1223, timedOut: true }).outcome, 'uac-cancelled');
  // Прочий провал помощника — можно в последний openPath.
  assert.equal(classify({ code: 1, stderr: 'BLITZ_LAUNCH_ERROR:2:not found' }).outcome, 'failed');
  assert.equal(classify({ code: null }).outcome, 'failed');
  // Таймаут/сигнал — установщик мог стартовать, второй запуск запрещён.
  assert.deepEqual(classify({ code: 1, timedOut: true }), {
    outcome: 'unconfirmed',
    launched: false,
    mayStillStart: true,
    pid: null,
  });
  assert.equal(classify({ code: null, signal: 'SIGTERM' }).outcome, 'unconfirmed');
});

// Статическая проверка цепочки в launchInstallerExplicitly: возвращает
// список нарушений (пустой — цепочка цела). Seeded-мутация ниже
// убирает PowerShell-fallback и обязана дать нарушения.
function launchChainViolations(mainText, moduleText) {
  const start = mainText.indexOf('async function launchInstallerExplicitly(');
  if (start < 0) return ['launchInstallerExplicitly не найден'];
  const end = mainText.indexOf('\n}\n', start);
  const body = mainText.slice(start, end < 0 ? undefined : end);
  const violations = [];
  const directSpawn = body.indexOf('spawn(installerPath, OtaMax230.installerLaunchArgs(attemptId)');
  const chain = body.indexOf('runInstallerFallbackChain({');
  if (directSpawn < 0) violations.push('нет прямого spawn с installerLaunchArgs');
  if (chain < 0) violations.push('нет arg-preserving PowerShell-fallback цепочки');
  if (directSpawn >= 0 && chain >= 0 && !(directSpawn < chain)) {
    violations.push('PowerShell-fallback не после прямого spawn');
  }
  if (!body.includes('launchPowerShell: launchInstallerViaPowerShell')) {
    violations.push('нет arg-preserving PowerShell-fallback');
  }
  if (!body.includes('openPath: shellOpenPathBounded')) {
    violations.push('нет последнего fallback shell.openPath');
  }
  // В модуле: PowerShell раньше openPath, argsLost:true ровно один раз
  // и только в openPath-ветке, решение по исходу на месте.
  const psAt = moduleText.indexOf('deps.launchPowerShell(deps.installerPath, deps.attemptId)');
  const openAt = moduleText.indexOf('deps.openPath(deps.installerPath');
  if (psAt < 0 || openAt < 0 || !(psAt < openAt)) {
    violations.push('shell.openPath не после PowerShell-fallback в модуле');
  }
  const argsLostAt = [...moduleText.matchAll(/argsLost: true/g)].map((m) => m.index);
  if (argsLostAt.length !== 1 || !(openAt >= 0 && argsLostAt[0] > openAt)) {
    violations.push('argsLost:true не ровно один раз в openPath-ветке');
  }
  if (!moduleText.includes('powerShellFallbackResult(psLaunch)')) {
    violations.push('нет решения по исходу PowerShell-fallback');
  }
  // Сверка sha512 перед каждым запуском: прямой в main, PowerShell и
  // openPath в модуле.
  const reverifies =
    [...body.matchAll(/await reverify\(\)/g)].length +
    [...moduleText.matchAll(/await deps\.reverify\(\)/g)].length;
  if (reverifies < 3) violations.push('reverify перед запусками меньше трёх: ' + reverifies);
  return violations;
}

test('main.js: порядок spawn -> PowerShell (args сохранены) -> openPath (argsLost)', () => {
  const moduleText = read('ota-launch231.js');
  assert.deepEqual(launchChainViolations(main, moduleText), []);
  // Helper живёт в ota-launch231.js: системный PowerShell инъекцией
  // POWERSHELL_EXE из main, таймаут с kill и unconfirmed, ошибка после
  // spawn не открывает дорогу второму установщику.
  assert.match(main, /powerShellExe: POWERSHELL_EXE/);
  const helper = read('ota-launch231.js');
  assert.match(helper, /env: \{ \.\.\.process\.env, \.\.\.plan\.env \}/);
  assert.match(helper, /classifyPowerShellInstallerLaunch/);
  assert.match(helper, /if \(!helperSpawned\)\s*finish\(\{\s*outcome: 'failed'/);
  assert.ok(
    helper.includes('deps.openPath(deps.installerPath'),
    'openPath только через инъекцию цепочки',
  );
  // Решение по исходу: отмена UAC отпускает guard и не идёт в
  // openPath; unconfirmed guard не отпускает; прочие — в openPath.
  const decide = launch.powerShellFallbackResult;
  assert.equal(decide({ outcome: 'launched', pid: 42 }).result.method, 'powershell');
  assert.equal(decide({ outcome: 'launched', pid: 42 }).result.argsLost, false);
  const uac = decide({ outcome: 'uac-cancelled', detail: '1223' });
  assert.equal(uac.releaseGuard, true);
  assert.equal(uac.result.uacCancelled, true);
  const unc = decide({ outcome: 'unconfirmed' });
  assert.ok(!unc.releaseGuard);
  assert.equal(unc.result.alreadyLaunched, true);
  assert.equal(decide({ outcome: 'failed', detail: 'x' }), null);
});

test('seeded: мутация, убирающая arg-preserving fallback, краснит проверку цепочки', () => {
  const mutated = main.replace(
    'launchPowerShell: launchInstallerViaPowerShell',
    'launchPowerShell: null',
  );
  assert.notEqual(mutated, main, 'seeded-мутация не применилась');
  const violations = launchChainViolations(mutated, read('ota-launch231.js'));
  assert.ok(
    violations.some((v) => v.includes('PowerShell-fallback')),
    'проверка не поймала удаление fallback: ' + violations.join('; '),
  );
  // И мутация порядка: openPath раньше PowerShell тоже ловится.
  const moduleText = read('ota-launch231.js');
  const reordered = moduleText.replace(
    'deps.launchPowerShell(deps.installerPath, deps.attemptId)',
    'deps.openPath(deps.installerPath)',
  );
  assert.ok(launchChainViolations(main, reordered).length > 0);
});

test('упаковка и журнал: модуль в build.files и asar-ordering, метод в allowlist', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('ota-launch231.js'), 'ota-launch231.js нет в build.files');
  // Pack-completeness (fuses-readback 20 Dec 2026): новый модуль обязан
  // быть и в asar-ordering, иначе pack-asar останавливает упаковку.
  const ordering = read('asar-ordering.txt').split('\n');
  assert.ok(ordering.includes('ota-launch231.js'), 'ota-launch231.js нет в asar-ordering');
  assert.equal(typeof launch.buildPowerShellInstallerLaunch, 'function');
  assert.equal(typeof launch.classifyPowerShellInstallerLaunch, 'function');
  assert.deepEqual(
    launch.buildPowerShellInstallerLaunch({
      installerPath: SETUP,
      attemptId: null,
      powerShellExe: PS_EXE,
    }).installerArgs,
    ['--updated', '--force-run'],
  );
  // Журнал попыток честно называет метод powershell, а не режет его
  // allowlist-ом в null (все пять мест сверки launchMethod).
  let allowlists = 0;
  for (const name of ['update-attempts-core230.js', 'update-journal230.js']) {
    const text = read(name);
    allowlists += [...text.matchAll(/\['spawn', 'powershell', 'openPath', 'manual', 'browser'\]/g)]
      .length;
    assert.ok(
      !text.includes("['spawn', 'openPath', 'manual', 'browser']"),
      name + ': остался allowlist без powershell',
    );
  }
  assert.equal(allowlists, 5);
  // Detail журнала называет метод и сохранённые аргументы поименно.
  assert.match(
    main,
    /launchMethod: launched\.method[\s\S]{0,400}PowerShell Start-Process -Verb RunAs с аргументами тихой установки/,
  );
});
