// install-gate-tools.cjs — LX-230: закреплённые actionlint/gitleaks локально.
// Версии и SHA-256 архивов закреплены в коде (сверены с официальными
// checksums-файлами релизов 13 Dec 2026); загрузка только с официальных
// GitHub Releases, распаковка в <repo>/.tools/ (в .gitignore).
// Использование: node tools/install-gate-tools.cjs [--check]
//
// Фаза 56 фронт F (release-build #1, windows-2025): шаг workflow идёт в
// pwsh 7, PSModulePath наследуется в дочерний powershell.exe 5.1, тот
// грузит Microsoft.PowerShell.Archive от PowerShell 7 и Expand-Archive
// падает non-terminating ошибкой (нет 3-аргументного ExtractToDirectory
// в .NET Framework): процесс выходит с кодом 0, ничего не распаковано, а
// прежний код верил status===0 и докладывал общее «не установлен» без
// причины. Ремонт классом: zip на Windows распаковывает встроенный
// System32\tar.exe (bsdtar, честный код выхода, без PSModulePath и
// execution policy); запасной путь — PowerShell без PSModulePath в env и
// с $ErrorActionPreference='Stop' + -ErrorAction Stop. После каждой
// попытки проверяется сам бинарь, а не только код выхода; каждая ошибка
// поименна (попытка, status/signal/код spawn, stderr, содержимое каталога).
'use strict';
const fs = require('node:fs');
const { trustedSystemRoot } = require('../system-root232.js'); // П22SYS232
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
const { pipeline } = require('node:stream/promises');
const { spawnSync } = require('node:child_process');

const GATE_TOOLS = {
  actionlint: {
    version: '1.7.12',
    assets: {
      'linux-x64': {
        file: 'actionlint_1.7.12_linux_amd64.tar.gz',
        sha256: '8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8',
      },
      'linux-arm64': {
        file: 'actionlint_1.7.12_linux_arm64.tar.gz',
        sha256: '325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6',
      },
      'win32-x64': {
        file: 'actionlint_1.7.12_windows_amd64.zip',
        sha256: '6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9',
      },
    },
    url: (file) => 'https://github.com/rhysd/actionlint/releases/download/v1.7.12/' + file,
    versionArgs: ['--version'],
  },
  gitleaks: {
    version: '8.30.1',
    assets: {
      'linux-x64': {
        file: 'gitleaks_8.30.1_linux_x64.tar.gz',
        sha256: '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb',
      },
      'linux-arm64': {
        file: 'gitleaks_8.30.1_linux_arm64.tar.gz',
        sha256: 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080',
      },
      'win32-x64': {
        file: 'gitleaks_8.30.1_windows_x64.zip',
        sha256: 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e',
      },
    },
    url: (file) => 'https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/' + file,
    versionArgs: ['version'],
  },
};

function toolsRoot() {
  const appRoot = path.join(__dirname, '..');
  const parent = path.join(appRoot, '..');
  const root = fs.existsSync(path.join(parent, '.github', 'workflows')) ? parent : appRoot;
  return path.join(root, '.tools');
}

function binaryPath(name, root, platform) {
  const ext = (platform || process.platform) === 'win32' ? '.exe' : '';
  return path.join(root || toolsRoot(), name + '-' + GATE_TOOLS[name].version, name + ext);
}

function download(url, dest, redirects, userAgent) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'user-agent': userAgent || 'blitz-stats-gate-tools' } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          if ((redirects || 0) > 5) reject(new Error('слишком много редиректов: ' + url));
          else resolve(download(res.headers.location, dest, (redirects || 0) + 1, userAgent));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error('HTTP ' + res.statusCode + ' для ' + url));
          return;
        }
        const out = fs.createWriteStream(dest);
        // QC 12:04 класс ожиданий потоков: pipe не пробрасывает
        // обрыв ответа в ожидание finish — pipeline отклоняется
        // поименно по ошибке/преждевременному закрытию обоих концов.
        pipeline(res, out).then(() => {
          if (out.closed) resolve();
          else out.once('close', resolve);
        }, reject);
      })
      .on('error', reject);
  });
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function excerpt(text, limit) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > (limit || 300) ? clean.slice(0, limit || 300) + '…' : clean;
}

// Поименное описание одного запуска: label, код выхода, сигнал, ошибка
// spawn и вывод. Общая фраза без этих полей диагнозом не считается.
function describeRun(label, run) {
  if (!run) return label + ': запуск не выполнен';
  const parts = [label + ': status=' + String(run.status)];
  if (run.signal) parts.push('signal=' + run.signal);
  if (run.error) {
    parts.push('spawn-error=' + (run.error.code || '?') + ' ' + excerpt(run.error.message, 200));
  }
  const err = excerpt(run.stderr);
  const out = excerpt(run.stdout);
  if (err) parts.push('stderr="' + err + '"');
  if (out) parts.push('stdout="' + out + '"');
  return parts.join(' ');
}

function checkBinary(name, root, platform, spawnFn) {
  const bin = binaryPath(name, root, platform);
  if (!fs.existsSync(bin)) {
    return { ok: false, bin, note: 'не установлен: нет файла ' + bin };
  }
  const spawn = spawnFn || spawnSync;
  // biome-ignore format: nosemgrep обязан быть на строке вызова spawnSync
  const run = spawn(bin, GATE_TOOLS[name].versionArgs, { encoding: 'utf8', timeout: 30000 }); // nosemgrep: blitz-no-shell-open-unchecked -- проба версии закреплённого gate-инструмента из .tools, args фиксированы по имени, без shell
  const out = String(run.stdout || '') + String(run.stderr || '');
  // Фаза 23 фронт E: точный токен версии, не подстрока (см. gates.cjs).
  const { versionTokenOk } = require('./gates.cjs');
  const ok = !run.error && run.status === 0 && versionTokenOk(out, GATE_TOOLS[name].version);
  if (ok) return { ok, bin, note: GATE_TOOLS[name].version };
  let note;
  if (run.error) {
    note =
      'не запускается: ' +
      bin +
      ' (spawn-error=' +
      (run.error.code || '?') +
      ' ' +
      excerpt(run.error.message, 200) +
      ')';
  } else if (run.status !== 0) {
    note =
      'проверка версии упала: ' +
      describeRun(bin + ' ' + GATE_TOOLS[name].versionArgs.join(' '), run);
  } else {
    note =
      'чужая версия: нужна ' +
      GATE_TOOLS[name].version +
      ', ' +
      bin +
      ' вывел "' +
      excerpt(out, 120) +
      '"';
  }
  return { ok, bin, note };
}

// PowerShell single-quoted строка: апостроф удваивается (путь вида
// C:\Users\O'Brien\... иначе ломает команду).
function psQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function expandArchiveCommand(archive, destDir) {
  return (
    "$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath " +
    psQuote(archive) +
    ' -DestinationPath ' +
    psQuote(destDir) +
    ' -Force -ErrorAction Stop'
  );
}

// PSModulePath от pwsh 7 ломает powershell.exe 5.1 (см. шапку файла):
// дочернему Windows PowerShell env отдаётся без этой переменной, он
// соберёт собственный путь модулей.
function envWithoutPsModulePath(env) {
  const clean = {};
  for (const key of Object.keys(env || {})) {
    if (!/^psmodulepath$/i.test(key)) clean[key] = env[key];
  }
  return clean;
}

function systemTarPath(env, deps) {
  const root = trustedSystemRoot(env && (env.SystemRoot || env.WINDIR), deps); // П22SYS232
  return path.win32.join(root, 'System32', 'tar.exe');
}

function listDirNames(dir, limit) {
  let names;
  try {
    names = fs.readdirSync(dir, { recursive: true }).map(String);
  } catch (e) {
    return '(каталог не читается: ' + dir + ' — ' + (e.code || excerpt(e.message, 120)) + ')';
  }
  if (!names.length) return '(пусто: ' + dir + ')';
  const shown = names.slice(0, limit || 40);
  const tail = names.length > shown.length ? ', … ещё ' + (names.length - shown.length) : '';
  return shown.join(', ') + tail;
}

// Распаковка с поименными попытками. Успех попытки — не status===0 сам по
// себе (PowerShell умеет выходить с 0 без распаковки), а появившийся
// expectedBin; иначе пробуется следующий распаковщик. Возвращает
// { ok, via, attempts: [строки-диагнозы] } и не бросает: поименную
// ошибку с контекстом архива/каталога собирает installOne.
function unpackArchive(archive, destDir, expectedBin, opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const spawn = o.spawn || spawnSync;
  const env = o.env || process.env;
  const existsSync = o.existsSync || fs.existsSync;
  const attempts = [];
  const plan = [];
  if (archive.endsWith('.zip')) {
    if (platform === 'win32') {
      const tarExe = systemTarPath(env);
      if (existsSync(tarExe)) {
        plan.push({
          label: 'tar.exe (System32 bsdtar)',
          cmd: tarExe,
          args: ['-xf', archive, '-C', destDir],
        });
      } else {
        attempts.push('tar.exe (System32 bsdtar): не найден ' + tarExe + ' — попытка пропущена');
      }
      plan.push({
        label: 'powershell Expand-Archive (без PSModulePath, ErrorAction Stop)',
        cmd: 'powershell',
        args: [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          expandArchiveCommand(archive, destDir),
        ],
        env: envWithoutPsModulePath(env),
      });
    } else {
      plan.push({ label: 'tar -xf', cmd: 'tar', args: ['-xf', archive, '-C', destDir] });
    }
  } else {
    plan.push({
      label: 'tar --no-same-owner -xzf',
      cmd: 'tar',
      args: ['--no-same-owner', '-xzf', archive, '-C', destDir],
    });
    plan.push({ label: 'tar -xzf', cmd: 'tar', args: ['-xzf', archive, '-C', destDir] });
  }
  for (const step of plan) {
    // biome-ignore format: nosemgrep обязан быть на строке вызова spawn
    const run = spawn(step.cmd, step.args, { encoding: 'utf8', timeout: 120000, env: step.env || env }); // nosemgrep: blitz-no-shell-open-unchecked -- фиксированные распаковщики (System32 tar.exe/tar/powershell), argv-массив без shell, архив с проверенным SHA-256
    if (!run.error && run.status === 0 && existsSync(expectedBin)) {
      attempts.push(describeRun(step.label, run) + ' — бинарь на месте: ' + expectedBin);
      return { ok: true, via: step.label, attempts };
    }
    if (!run.error && run.status === 0) {
      attempts.push(
        describeRun(step.label, run) +
          ' — но ожидаемый бинарь не появился: ' +
          expectedBin +
          ' (тихий отказ распаковщика)',
      );
    } else {
      attempts.push(describeRun(step.label, run));
    }
  }
  return { ok: false, via: null, attempts };
}

async function installOne(name, root, opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  const arch = o.arch || process.arch;
  const tool = GATE_TOOLS[name];
  const key = platform + '-' + arch;
  const asset = tool.assets[key];
  if (!asset) throw new Error(name + ': нет закреплённого ассета для ' + key);
  const existing = checkBinary(name, root, platform, o.spawn);
  if (existing.ok) {
    console.log('[gate-tools] ' + name + ' ' + tool.version + ' уже установлен: ' + existing.bin);
    return existing.bin;
  }
  const dlDir = path.join(root, 'dl');
  fs.mkdirSync(dlDir, { recursive: true });
  const archive = path.join(dlDir, asset.file);
  console.log('[gate-tools] качаю ' + tool.url(asset.file));
  await (o.downloadFn || download)(tool.url(asset.file), archive);
  if (!fs.existsSync(archive)) {
    throw new Error(
      name + ': после загрузки нет архива ' + archive + ' (URL ' + tool.url(asset.file) + ')',
    );
  }
  const archiveSize = fs.statSync(archive).size;
  const actual = sha256File(archive);
  if (actual !== asset.sha256) {
    fs.rmSync(archive, { force: true });
    throw new Error(
      name +
        ': SHA-256 архива не совпал (ожидался закреплённый ' +
        asset.sha256 +
        ', получен ' +
        actual +
        ', размер ' +
        archiveSize +
        ' байт) — архив удалён',
    );
  }
  const destDir = path.join(root, name + '-' + tool.version);
  fs.mkdirSync(destDir, { recursive: true });
  const bin = binaryPath(name, root, platform);
  const unpacked = unpackArchive(archive, destDir, bin, o);
  if (!unpacked.ok) {
    throw new Error(
      name +
        ': распаковка ' +
        asset.file +
        ' (' +
        archive +
        ', ' +
        archiveSize +
        ' байт, SHA-256 совпал) не дала бинарь ' +
        bin +
        '; попытки: [' +
        unpacked.attempts.join(' | ') +
        ']; содержимое ' +
        destDir +
        ': ' +
        listDirNames(destDir),
    );
  }
  const checked = checkBinary(name, root, platform, o.spawn);
  if (!checked.ok) {
    throw new Error(
      name +
        ': после установки проверка версии упала: ' +
        checked.note +
        '; распаковка: [' +
        unpacked.attempts.join(' | ') +
        ']; содержимое ' +
        destDir +
        ': ' +
        listDirNames(destDir),
    );
  }
  console.log(
    '[gate-tools] ' +
      name +
      ' ' +
      tool.version +
      ' установлен: ' +
      checked.bin +
      ' (распаковка: ' +
      unpacked.via +
      ')',
  );
  return checked.bin;
}

async function main() {
  const root = toolsRoot();
  if (process.argv.includes('--check')) {
    let ok = true;
    for (const name of Object.keys(GATE_TOOLS)) {
      const r = checkBinary(name, root);
      console.log(
        '[gate-tools] ' + name + ': ' + (r.ok ? 'OK ' : 'FAIL ') + r.note + ' (' + r.bin + ')',
      );
      if (!r.ok) ok = false;
    }
    process.exitCode = ok ? 0 : 1;
    return;
  }
  for (const name of Object.keys(GATE_TOOLS)) await installOne(name, root);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('[gate-tools] FAIL: ' + String(e?.message || e));
    process.exitCode = 1;
  });
}

module.exports = {
  GATE_TOOLS,
  download,
  binaryPath,
  checkBinary,
  toolsRoot,
  sha256File,
  installOne,
  unpackArchive,
  expandArchiveCommand,
  envWithoutPsModulePath,
  systemTarPath,
  describeRun,
  listDirNames,
};
