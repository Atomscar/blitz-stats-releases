// install-nsis.cjs — Ф56Q: закреплённый NSIS для release-build.
// Release-build #10 (run 50298929939, windows-2025): сборка приложения и
// подписанный манифест зелёные, шаг makensis упал
// «spawnSync makensis ENOENT» — NSIS на раннере не предустановлен, а
// release-build.yml его не ставил (build-release.yml ставил Chocolatey
// 3.11.0, но этот workflow — другой). Ремонт классом, как Gate tools
// (install-gate-tools.cjs): официальный zip NSIS 3.11 с SourceForge,
// SHA-256 закреплён в коде (сверен двумя независимыми загрузками с
// downloads.sourceforge.net и sourceforge.net 18 Dec 2026, файлы
// идентичны), распаковка в <repo>/.tools/nsis-3.11/ (в .gitignore),
// каталог makensis.exe добавляется в PATH через GITHUB_PATH, версия и
// штатные компоненты проверяются поименно. Сторонние плагины не нужны:
// installer.nsi/portable.nsi используют только штатные Include
// (MUI2, LogicLib, FileFunc, x64, WordFunc, nsDialogs), плагины
// System/nsExec/nsDialogs/LangDLL и языковые файлы English/Russian/
// Ukrainian — всё внутри официального zip, проверяется списком ниже.
// Использование: node tools/install-nsis.cjs [--check]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { pipeline } = require('node:stream/promises');
const { spawnSync } = require('node:child_process');
const {
  toolsRoot,
  sha256File,
  unpackArchive,
  describeRun,
  listDirNames,
} = require('./install-gate-tools.cjs');
const { parseMakensisVersion } = require('./build-makensis.cjs');

const NSIS = {
  version: '3.11',
  file: 'nsis-3.11.zip',
  sha256: 'c7d27f780ddb6cffb4730138cd1591e841f4b7edb155856901cdf5f214394fa1',
  url: 'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.11/nsis-3.11.zip',
};

// Штатные компоненты официального zip, от которых зависят .nsi:
// отсутствие любого поименно красное, а не «makensis как-нибудь соберёт».
const NSIS_COMPONENTS = [
  'makensis.exe',
  'Include/MUI2.nsh',
  'Include/LogicLib.nsh',
  'Include/FileFunc.nsh',
  'Include/x64.nsh',
  'Include/WordFunc.nsh',
  'Include/nsDialogs.nsh',
  'Plugins/x86-unicode/System.dll',
  'Plugins/x86-unicode/nsExec.dll',
  'Plugins/x86-unicode/nsDialogs.dll',
  'Plugins/x86-unicode/LangDLL.dll',
  'Contrib/Language files/English.nlf',
  'Contrib/Language files/Russian.nlf',
  'Contrib/Language files/Ukrainian.nlf',
];

function nsisDir(root) {
  return path.join(root || toolsRoot(), 'nsis-' + NSIS.version);
}

function makensisPath(root) {
  return path.join(nsisDir(root), 'makensis.exe');
}

function missingComponents(root, existsSync) {
  const exists = existsSync || fs.existsSync;
  const dir = nsisDir(root);
  return NSIS_COMPONENTS.filter((rel) => !exists(path.join(dir, rel)));
}

// Проверка установленной копии: бинарь, все штатные компоненты и ровно
// закреплённая версия (makensis -VERSION). Каждая причина поименна.
function checkInstalled(root, opts) {
  const o = opts || {};
  const bin = makensisPath(root);
  const missing = missingComponents(root, o.existsSync);
  if (missing.length) {
    return {
      ok: false,
      bin,
      note: 'нет штатных компонентов NSIS ' + NSIS.version + ': ' + missing.join(', '),
    };
  }
  const spawn = o.spawn || spawnSync;
  // biome-ignore format: nosemgrep обязан быть на строке вызова spawn
  const run = spawn(bin, ['-VERSION'], { encoding: 'utf8', timeout: 30000 }); // nosemgrep: blitz-no-shell-open-unchecked -- проба версии закреплённого NSIS из .tools, argv фиксирован, без shell
  if (run.error) {
    return { ok: false, bin, note: 'не запускается: ' + describeRun(bin + ' -VERSION', run) };
  }
  if (run.status !== 0) {
    return {
      ok: false,
      bin,
      note: 'проверка версии упала: ' + describeRun(bin + ' -VERSION', run),
    };
  }
  const out = String(run.stdout || '') + String(run.stderr || '');
  const v = parseMakensisVersion(out);
  if (!v || v.join('.') !== NSIS.version) {
    return {
      ok: false,
      bin,
      note:
        'чужая версия makensis: нужна закреплённая ' +
        NSIS.version +
        ', ' +
        bin +
        ' -VERSION вывел "' +
        out.replace(/\s+/g, ' ').trim().slice(0, 120) +
        '"',
    };
  }
  return { ok: true, bin, note: NSIS.version };
}

function download(url, dest, redirects) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'user-agent': 'blitz-stats-nsis' } }, (res) => {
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

// Каталог makensis.exe — в PATH следующих шагов CI. Вне CI (нет
// GITHUB_PATH) только печатается: локально PATH правит владелец.
function publishToGithubPath(root, env) {
  const dir = nsisDir(root);
  const e = env || process.env;
  if (e.GITHUB_PATH) {
    fs.appendFileSync(e.GITHUB_PATH, dir + '\n');
    console.log('[nsis] каталог makensis добавлен в GITHUB_PATH: ' + dir);
  } else {
    console.log('[nsis] GITHUB_PATH не задан — добавь в PATH вручную: ' + dir);
  }
  return dir;
}

async function installNsis(opts) {
  const o = opts || {};
  const platform = o.platform || process.platform;
  if (platform !== 'win32') {
    throw new Error(
      'install-nsis ставит Windows NSIS ' +
        NSIS.version +
        ' (makensis.exe) для release-build; текущая платформа ' +
        platform +
        ' — локально поставь NSIS >= 3.11 пакетом системы и проверь makensis -VERSION',
    );
  }
  const root = o.root || toolsRoot();
  const existing = checkInstalled(root, o);
  if (existing.ok) {
    console.log('[nsis] NSIS ' + NSIS.version + ' уже установлен: ' + existing.bin);
    publishToGithubPath(root, o.env);
    return existing.bin;
  }
  const dlDir = path.join(root, 'dl');
  fs.mkdirSync(dlDir, { recursive: true });
  const archive = path.join(dlDir, NSIS.file);
  const expectedSha = o.expectedSha256 || NSIS.sha256;
  // SourceForge умеет обрывать загрузку: повтор до 3 попыток, но
  // SHA-256 — жёсткий гейт каждой попытки, ослабления нет.
  const failures = [];
  let archiveSize = 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log('[nsis] качаю ' + NSIS.url + ' (попытка ' + attempt + '/3)');
      await (o.downloadFn || download)(NSIS.url, archive);
      if (!fs.existsSync(archive)) throw new Error('после загрузки нет архива ' + archive);
      archiveSize = fs.statSync(archive).size;
      const actual = sha256File(archive);
      if (actual !== expectedSha) {
        fs.rmSync(archive, { force: true });
        throw new Error(
          'SHA-256 архива не совпал (ожидался закреплённый ' +
            expectedSha +
            ', получен ' +
            actual +
            ', размер ' +
            archiveSize +
            ' байт) — архив удалён',
        );
      }
      failures.length = 0;
      break;
    } catch (e) {
      failures.push('попытка ' + attempt + ': ' + String(e?.message || e));
    }
  }
  if (failures.length) {
    throw new Error('NSIS ' + NSIS.version + ': загрузка не удалась — ' + failures.join(' | '));
  }
  const bin = makensisPath(root);
  const unpacked = (o.unpackFn || unpackArchive)(archive, root, bin, o);
  if (!unpacked.ok) {
    throw new Error(
      'NSIS ' +
        NSIS.version +
        ': распаковка ' +
        NSIS.file +
        ' (' +
        archive +
        ', ' +
        archiveSize +
        ' байт, SHA-256 совпал) не дала бинарь ' +
        bin +
        '; попытки: [' +
        unpacked.attempts.join(' | ') +
        ']; содержимое ' +
        root +
        ': ' +
        listDirNames(root),
    );
  }
  const checked = checkInstalled(root, o);
  if (!checked.ok) {
    throw new Error(
      'NSIS ' +
        NSIS.version +
        ': после установки проверка упала: ' +
        checked.note +
        '; распаковка: [' +
        unpacked.attempts.join(' | ') +
        ']; содержимое ' +
        nsisDir(root) +
        ': ' +
        listDirNames(nsisDir(root)),
    );
  }
  console.log(
    '[nsis] NSIS ' +
      NSIS.version +
      ' установлен: ' +
      checked.bin +
      ' (распаковка: ' +
      unpacked.via +
      ', штатные компоненты на месте)',
  );
  publishToGithubPath(root, o.env);
  return checked.bin;
}

async function main(argv) {
  const args = (argv || process.argv).slice(2);
  const unknown = args.filter((a) => a !== '--check');
  if (unknown.length || args.length > 1) {
    console.error(
      '[nsis] FAIL: неизвестные аргументы: ' + args.join(' ') + ' (допустим только --check)',
    );
    process.exitCode = 1;
    return;
  }
  if (args.includes('--check')) {
    const r = checkInstalled(toolsRoot());
    console.log('[nsis] ' + (r.ok ? 'OK ' : 'FAIL ') + r.note + ' (' + r.bin + ')');
    process.exitCode = r.ok ? 0 : 1;
    return;
  }
  await installNsis();
}

if (require.main === module) {
  main().catch((e) => {
    console.error('[nsis] FAIL: ' + String(e?.message || e));
    process.exitCode = 1;
  });
}

module.exports = {
  NSIS,
  download,
  NSIS_COMPONENTS,
  nsisDir,
  makensisPath,
  missingComponents,
  checkInstalled,
  publishToGithubPath,
  installNsis,
};
