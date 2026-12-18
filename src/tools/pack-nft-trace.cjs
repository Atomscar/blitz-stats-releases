// pack-nft-trace.cjs — П24Q-1278 (useful №1278, фаза 24 фронт Q).
//
// Второй НЕЗАВИСИМЫЙ детектор полноты упаковки против класса урока
// 2.2.6 (diagnostics.js не попал в build.files, установщик падал с
// «Cannot find module»): @vercel/nft статически трейсит require/import
// и fs-ссылки от точек входа main.js + preload.js, список рантайм-
// файлов сверяется с build.files другим методом, чем
// pack-completeness.js (маска спецификаторов + glob). Расхождение
// методов = красный гейт с именем файла, а не молчаливый пропуск.
//
// Честные границы nft: динамический require(переменная) и DLL
// нативных .node не видит; renderer-ассеты и extraResources сюда не
// попадают (их сторожит pack-completeness). Явные исключения
// build.files ('!...') — осознанные, не шум. tools/vendor/
// register-scheme трейсится по исходному пути file:-зависимости, а
// в пакет едет node_modules/register-scheme/** — маппинг явный.
//
// Запуск: node tools/pack-nft-trace.cjs [корень приложения]
// Exit 1 при любом непокрытом файле поименно.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { coveredByFiles, patternMatches } = require('./pack-refs.js');

// Исходный путь file:-зависимости -> паттерн, которым она едет в пакет.
const VENDOR_MAP = [['tools/vendor/register-scheme/', 'node_modules/register-scheme/']];

// Сознательные исключения трассируемых файлов — только
// поименный allowlist с причиной; любое другое трассируемое+исключённое
// = uncovered (класс 2.2.6), а не тихий excluded.
const EXCLUDED_ALLOWLIST = new Set([
  // DH1446D16-ZEG08
  'assets/offline/data/tanks.pb', // runtime не читает, сознательно вне asar (ПDW-230)
  'assets/offline/data/averages.json', // runtime не читает, сознательно вне asar (ПDW-230)
  'assets/offline/manifest.json', // манифест генерации offline, не runtime
]);
function isExplicitlyExcluded(file, patterns) {
  return patterns.some(
    (p) => typeof p === 'string' && p.startsWith('!') && patternMatches(file, p.slice(1)),
  );
}

// Чистая сверка (unit/seeded без трейса): fileList nft + build.files.
function compareTrace(fileList, patterns) {
  const pats = Array.isArray(patterns) ? patterns : [];
  const local = [...fileList]
    .map((f) => String(f).replace(/\\/g, '/'))
    .filter((f) => f && !f.startsWith('node_modules/'))
    .sort();
  const uncovered = [];
  const excluded = [];
  for (const file of local) {
    if (coveredByFiles(file, pats)) continue;
    if (isExplicitlyExcluded(file, pats)) {
      excluded.push(file);
      if (!EXCLUDED_ALLOWLIST.has(file)) uncovered.push(file); // DH1446D16-ZEG08
      continue;
    }
    const vendor = VENDOR_MAP.find(([src]) => file.startsWith(src));
    if (vendor && coveredByFiles(vendor[1] + file.slice(vendor[0].length), pats)) continue;
    uncovered.push(file);
  }
  return { local, uncovered, excluded };
}

// Ф56K: nft ignoreFn отсекает только '..\\' относительные пути.
// Cross-drive на Windows (base D:\\a\\..., asset C:\\Users\\...\\AppData\\Local
// из path.join(os.homedir(), 'AppData', 'Local') в main.js) даёт
// path.relative = АБСОЛЮТНЫЙ путь, nft считает его внутри base и
// emitDependency падает 'File ... does not exist' на каталоге.
// Абсолютный относительный-от-base путь = вне base по определению
// (внутри base relative всегда относителен) — игнорируем поименно
// только такие, локальные файлы трейса не трогаем.
function isOutsideBaseRel(relPath) {
  const p = String(relPath || '');
  return path.win32.isAbsolute(p) || path.posix.isAbsolute(p);
}

async function runTrace(rootDir) {
  const { nodeFileTrace } = require('@vercel/nft');
  const entries = ['main.js', 'preload.js']
    .map((f) => path.join(rootDir, f))
    .filter((f) => fs.existsSync(f));
  if (!entries.length) throw new Error('точки входа main.js/preload.js не найдены в ' + rootDir);
  const { fileList } = await nodeFileTrace(entries, {
    base: rootDir,
    ignore: (relPath) => isOutsideBaseRel(relPath),
  });
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const patterns = pkg.build?.files || [];
  return { entries, ...compareTrace([...fileList], patterns) };
}

if (require.main === module) {
  const rootDir = path.resolve(process.argv[2] || path.join(__dirname, '..'));
  runTrace(rootDir)
    .then(({ local, uncovered, excluded }) => {
      console.log(
        'pack-nft-trace: локальных файлов по трейсу ' +
          local.length +
          ', явных исключений ' +
          excluded.length +
          ', непокрытых ' +
          uncovered.length,
      );
      if (uncovered.length) {
        console.error('НЕ ПОКРЫТО build.files (класс 2.2.6):');
        for (const f of uncovered) console.error('  ' + f);
        process.exit(1);
      }
      console.log('pack-nft-trace: OK');
    })
    .catch((e) => {
      console.error('pack-nft-trace: FAIL ' + (e?.message || e));
      process.exit(1);
    });
}

module.exports = { compareTrace, runTrace, isOutsideBaseRel, VENDOR_MAP, EXCLUDED_ALLOWLIST };
