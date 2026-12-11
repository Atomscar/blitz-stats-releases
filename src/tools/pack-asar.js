// pack-asar.js — manual app.asar packer + app-update.yml writer.
//
// electron-builder --win --dir упаковывает asar сам, но релизная процедура
// Blitz Stats (с 2.2.2) перепаковывает его здесь: минификация кода
// (tools/minify-stage.js), integrity.json и app-update.yml для
// generic-провайдера — ровно то, что electron-builder положил бы сам.
// Usage: node tools/pack-asar.js   (run from src/)
//
// ИСПРАВЛЕНО для автосборки (было — ломало чистый checkout):
//   1) STAGE был захардкожен как '/tmp/blitz-asar-stage' (Linux-путь) —
//      теперь os.tmpdir(), работает и на windows-раннере;
//   2) build-конфиг читался из <repo-root>/package.json — в репозитории
//      единственный package.json лежит рядом, в src/ (ROOT/package.json);
//   3) @electron/asar и terser теперь объявлены в devDependencies
//      (раньше asar был недокументированным транзитивным пакетом,
//      а terser вообще брался из локальной папки ~/.build-tools).
// OUT_DIR: ../dist/win-unpacked/resources — electron-builder в src/
// кладёт распакованную сборку в ../dist (directories.output).
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execSync } = require('child_process');
const asar = require('@electron/asar');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, '..', 'dist', 'win-unpacked', 'resources');
const STAGE = path.join(os.tmpdir(), 'blitz-asar-stage');

function copyRecursive(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const e of fs.readdirSync(src)) copyRecursive(path.join(src, e), path.join(dest, e));
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

async function main() {
  // build-конфиг (files/publish) живёт в src/package.json.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.mkdirSync(STAGE, { recursive: true });
  for (const pattern of pkg.build.files) {
    if (pattern.startsWith('!')) continue; // исключения — не копируем
    if (pattern.endsWith('/**/*')) {
      const dir = pattern.slice(0, -5);
      const src = path.join(ROOT, dir);
      if (!fs.existsSync(src)) {
        console.warn('missing dir for pattern', pattern);
        continue;
      }
      copyRecursive(src, path.join(STAGE, dir));
    } else {
      const src = path.join(ROOT, pattern);
      if (!fs.existsSync(src)) {
        console.warn('missing file', pattern);
        continue;
      }
      copyRecursive(src, path.join(STAGE, pattern));
    }
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // 2.2.3: защита — минификация/обфускация кода приложения в staged-
  // сборке (исходники в src/ не трогаются). См. tools/minify-stage.js.
  console.log('minifying staged app code...');
  execSync('node ' + path.join(__dirname, 'minify-stage.js') + ' ' + STAGE, { stdio: 'inherit' });
  // 2.2.3: integrity.json — sha256 ключевых файлов СБОРКИ (после
  // минификации), рядом с app.asar. Приложение сверяет его при запуске.
  const integrityFiles = [
    'main.js',
    'preload.js',
    'server-snapshots.js',
    'sentry-init.js',
    'renderer/index.html',
    'renderer/toast.html',
    'package.json',
  ];
  const manifest = { version: pkg.version, generatedAt: new Date().toISOString(), files: {} };
  for (const f of integrityFiles) {
    const p = path.join(STAGE, f);
    if (fs.existsSync(p))
      manifest.files[f] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  }
  fs.writeFileSync(path.join(OUT_DIR, 'integrity.json'), JSON.stringify(manifest, null, 2));
  console.log('integrity.json written:', Object.keys(manifest.files).length, 'files');
  const asarPath = path.join(OUT_DIR, 'app.asar');
  await asar.createPackage(STAGE, asarPath);
  const files = asar.listPackage(asarPath);
  console.log(
    'asar written:',
    asarPath,
    '(' + files.length + ' entries, ' + fs.statSync(asarPath).size + ' bytes)',
  );
  // app-update.yml — what electron-builder embeds for the generic provider.
  const pub = pkg.build.publish || {};
  const yml = 'provider: generic\nurl: ' + pub.url + '\nupdaterCacheDirName: blitz-stats\n';
  fs.writeFileSync(path.join(OUT_DIR, 'app-update.yml'), yml);
  console.log('app-update.yml written:\n' + yml);
  fs.rmSync(STAGE, { recursive: true, force: true });
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
