// install-gate-tools.cjs — LX-230: закреплённые actionlint/gitleaks локально.
// Версии и SHA-256 архивов закреплены в коде (сверены с официальными
// checksums-файлами релизов 13 Dec 2026); загрузка только с официальных
// GitHub Releases, распаковка в <repo>/.tools/ (в .gitignore).
// Использование: node tools/install-gate-tools.cjs [--check]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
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

function binaryPath(name, root) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  return path.join(root || toolsRoot(), name + '-' + GATE_TOOLS[name].version, name + ext);
}

function download(url, dest, redirects) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'user-agent': 'blitz-stats-gate-tools' } }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          if ((redirects || 0) > 5) reject(new Error('слишком много редиректов: ' + url));
          else resolve(download(res.headers.location, dest, (redirects || 0) + 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error('HTTP ' + res.statusCode + ' для ' + url));
          return;
        }
        const out = fs.createWriteStream(dest);
        res.pipe(out);
        out.on('finish', () => out.close(resolve));
        out.on('error', reject);
      })
      .on('error', reject);
  });
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function checkBinary(name, root) {
  const bin = binaryPath(name, root);
  if (!fs.existsSync(bin)) return { ok: false, bin, note: 'не установлен' };
  const run = spawnSync(bin, GATE_TOOLS[name].versionArgs, { encoding: 'utf8' });
  const out = String(run.stdout || '') + String(run.stderr || '');
  // Фаза 23 фронт E: точный токен версии, не подстрока (см. gates.cjs).
  const { versionTokenOk } = require('./gates.cjs');
  const ok = run.status === 0 && versionTokenOk(out, GATE_TOOLS[name].version);
  return {
    ok,
    bin,
    note: ok ? GATE_TOOLS[name].version : 'чужая версия: ' + out.trim().slice(0, 80),
  };
}

async function installOne(name, root) {
  const tool = GATE_TOOLS[name];
  const key = process.platform + '-' + process.arch;
  const asset = tool.assets[key];
  if (!asset) throw new Error(name + ': нет закреплённого ассета для ' + key);
  const existing = checkBinary(name, root);
  if (existing.ok) {
    console.log('[gate-tools] ' + name + ' ' + tool.version + ' уже установлен: ' + existing.bin);
    return existing.bin;
  }
  const dlDir = path.join(root, 'dl');
  fs.mkdirSync(dlDir, { recursive: true });
  const archive = path.join(dlDir, asset.file);
  console.log('[gate-tools] качаю ' + tool.url(asset.file));
  await download(tool.url(asset.file), archive);
  const actual = sha256File(archive);
  if (actual !== asset.sha256) {
    fs.rmSync(archive, { force: true });
    throw new Error(
      name +
        ': SHA-256 архива не совпал (ожидался закреплённый, получен ' +
        actual +
        ') — архив удалён',
    );
  }
  const destDir = path.join(root, name + '-' + tool.version);
  fs.mkdirSync(destDir, { recursive: true });
  let unpack;
  if (asset.file.endsWith('.zip')) {
    unpack = spawnSync(
      'powershell',
      ['-NoProfile', '-Command', `Expand-Archive -Force '${archive}' '${destDir}'`],
      { encoding: 'utf8' },
    );
  } else {
    // biome-ignore format: nosemgrep обязан быть на строке вызова semgrep
    unpack = spawnSync('tar', ['--no-same-owner', '-xzf', archive, '-C', destDir], { // nosemgrep: blitz-no-shell-open-unchecked -- фиксированный tar, argv-массив без shell, архив с проверенным SHA-256
      encoding: 'utf8',
    });
    if (unpack.status !== 0) {
      unpack = spawnSync('tar', ['-xzf', archive, '-C', destDir], { encoding: 'utf8' }); // nosemgrep: blitz-no-shell-open-unchecked -- фиксированный tar, argv-массив без shell, архив с проверенным SHA-256
    }
  }
  if (!unpack || unpack.status !== 0) {
    throw new Error(name + ': распаковка упала: ' + String((unpack && unpack.stderr) || ''));
  }
  const checked = checkBinary(name, root);
  if (!checked.ok)
    throw new Error(name + ': после установки проверка версии упала: ' + checked.note);
  console.log('[gate-tools] ' + name + ' ' + tool.version + ' установлен: ' + checked.bin);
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
    console.error('[gate-tools] FAIL: ' + String((e && e.message) || e));
    process.exitCode = 1;
  });
}

module.exports = { GATE_TOOLS, binaryPath, checkBinary, toolsRoot, sha256File };
