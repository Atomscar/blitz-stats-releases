// p7-asar-scan.cjs — п.100 (2.3.0): безопасность артефакта перед
// релизом локальным скриптом: секреты и запрещённые файлы в том, что
// реально попадёт в asar (build.files из package.json), либо в явно
// переданной папке/.asar. Запуск:
//   node tools/p7-asar-scan.cjs [папка|файл.asar]
// Без аргументов сканирует упакованный набор приложения. Exit 1 при находках.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Lib = require('./p7-lib.cjs');

const TEXT_RE = /\.(js|cjs|json|html|css|md|txt|yml|yaml)$/i;
function scanDir(dir, base) {
  const hits = [];
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const full = path.join(dir, name);
    const rel = path.relative(base, full).replace(/\\/g, '/');
    const st = fs.statSync(full);
    if (st.isDirectory()) hits.push(...scanDir(full, base));
    else if (TEXT_RE.test(name) && st.size < 8 * 1024 * 1024) {
      hits.push(...Lib.scanText(rel, fs.readFileSync(full, 'utf8')));
    } else {
      hits.push(...Lib.scanText(rel, ''));
    }
  }
  return hits;
}
function scanPackaged(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const files = (pkg.build && pkg.build.files) || [];
  const hits = [];
  let scanned = 0;
  for (const entry of files) {
    if (entry.startsWith('!') || entry.includes('node_modules')) continue;
    const rel = entry.replace(/\/\*\*\/\*$/, '').replace(/\/\*$/, '');
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) continue;
    if (fs.statSync(full).isDirectory()) {
      const sub = scanDir(full, root);
      hits.push(...sub);
      scanned += 1;
    } else if (TEXT_RE.test(rel)) {
      hits.push(...Lib.scanText(rel, fs.readFileSync(full, 'utf8')));
      scanned += 1;
    }
  }
  return { hits, scanned };
}
function scanAsar(file) {
  // Без @electron/asar честно сканируем сырые байты: секреты в asar
  // лежат открытым текстом, паттерны их видят.
  const raw = fs.readFileSync(file).toString('latin1');
  return Lib.scanText(path.basename(file), raw);
}
function main(argv) {
  const target = argv[0];
  let hits;
  let what;
  if (!target) {
    const root = path.join(__dirname, '..');
    const r = scanPackaged(root);
    hits = r.hits;
    what = 'упакованный набор build.files (' + r.scanned + ' записей)';
  } else if (target.endsWith('.asar')) {
    hits = scanAsar(target);
    what = target;
  } else {
    hits = scanDir(target, target);
    what = target;
  }
  if (hits.length) {
    for (const h of hits) console.log('[p7-asar-scan] НАХОДКА ' + h.kind + ' в ' + h.file);
    console.log('[p7-asar-scan] FAIL: ' + hits.length + ' находок в ' + what);
    process.exit(1);
  }
  console.log('[p7-asar-scan] OK: секретов и запрещённых файлов нет в ' + what);
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { scanDir, scanPackaged, scanAsar };
