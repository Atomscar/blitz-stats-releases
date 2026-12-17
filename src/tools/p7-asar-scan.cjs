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

// ПLT9-230: .mjs и .js.map — тоже текст со секретами, не бинарь.
const TEXT_RE = /\.(js|mjs|cjs|json|html|css|md|txt|yml|yaml|map|ts|tsx|xml|svg)$/i;

// ПDB7-230: текстовый файл сканируется целиком независимо от размера
// (раньше >=8 MB — только по имени, секрет в конце большого бандла
// проходил). Чтение чанками с перекрытием, чтобы не держать десятки
// мегабайт строкой и не разрезать паттерн на границе чанка.
function scanTextFile(full, rel) {
  const fd = fs.openSync(full, 'r');
  try {
    const hits = [];
    const seen = new Set();
    const CHUNK = 1024 * 1024;
    const OVERLAP = 4096;
    const buf = Buffer.alloc(CHUNK);
    let carry = '';
    let pos = 0;
    for (;;) {
      const read = fs.readSync(fd, buf, 0, CHUNK, pos);
      if (read === 0) break;
      pos += read;
      const text = carry + buf.toString('latin1', 0, read);
      for (const h of Lib.scanText(rel, text)) {
        const key = h.kind + '|' + h.file;
        if (!seen.has(key)) {
          seen.add(key);
          hits.push(h);
        }
      }
      carry = text.slice(-OVERLAP);
    }
    if (pos === 0) hits.push(...Lib.scanText(rel, ''));
    return hits;
  } finally {
    fs.closeSync(fd);
  }
}

function scanDir(dir, base) {
  const hits = [];
  for (const name of fs.readdirSync(dir)) {
    // ПDB6-230: node_modules НЕ пропускается — упакованные зависимости
    // (в build.files ~30 записей) раньше никогда не сканировались.
    const full = path.join(dir, name);
    const rel = path.relative(base, full).replace(/\\/g, '/');
    const st = fs.statSync(full);
    if (st.isDirectory()) hits.push(...scanDir(full, base));
    else if (TEXT_RE.test(name)) hits.push(...scanTextFile(full, rel));
    else hits.push(...Lib.scanText(rel, ''));
  }
  return hits;
}
function scanPackaged(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const files = (pkg.build && pkg.build.files) || [];
  const hits = [];
  let scanned = 0;
  // ПLT9-230: пустой/битый build.files — находка, не OK на 0 записей.
  if (
    !Array.isArray(files) ||
    files.filter((e) => typeof e === 'string' && !e.startsWith('!')).length === 0
  ) {
    hits.push({ file: 'package.json', kind: 'empty-build-files' });
  }
  for (const entry of Array.isArray(files) ? files : []) {
    if (typeof entry !== 'string' || !entry) {
      hits.push({ file: 'package.json', kind: 'bad-build-file-entry' });
      continue;
    }
    if (entry.startsWith('!')) continue; // исключение electron-builder — не файл
    // Фаза 31 (17 Dec 2026): glob в последнем сегменте (js-yaml/index.*,
    // zlibjs/bin/node-zlib.*) electron-builder разворачивает в реальные
    // файлы, а сканер искал файл с буквальной звёздочкой и давал ложный
    // missing-build-file. Разворачиваем сами и сканируем совпадения;
    // ноль совпадений — по-прежнему находка missing-build-file.
    if (/[*?]/.test(entry) && !entry.endsWith('/**/*') && !entry.endsWith('/*')) {
      const slash = entry.lastIndexOf('/');
      const dirRel = slash < 0 ? '.' : entry.slice(0, slash);
      const pat = slash < 0 ? entry : entry.slice(slash + 1);
      const re = new RegExp(
        '^' +
          pat
            .split('')
            .map((c) =>
              c === '*' ? '[^/]*' : c === '?' ? '[^/]' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
            )
            .join('') +
          '$',
      );
      let matched = [];
      try {
        matched = fs.readdirSync(path.join(root, dirRel)).filter((n) => re.test(n));
      } catch (_e) {
        matched = [];
      }
      if (!matched.length) {
        hits.push({ file: entry, kind: 'missing-build-file' });
        continue;
      }
      for (const name of matched.sort()) {
        const relM = (dirRel === '.' ? name : dirRel + '/' + name).replace(/\\/g, '/');
        const fullM = path.join(root, relM);
        if (fs.statSync(fullM).isDirectory()) hits.push(...scanDir(fullM, root));
        else if (TEXT_RE.test(relM)) hits.push(...scanTextFile(fullM, relM));
        else hits.push(...Lib.scanText(relM, ''));
        scanned += 1;
      }
      continue;
    }
    const rel = entry.replace(/\/\*\*\/\*$/, '').replace(/\/\*$/, '');
    const full = path.join(root, rel);
    // ПDB6-230: отсутствующий файл из build.files — находка, а не тихий
    // continue: установщик с таким списком падает или теряет модуль.
    if (!fs.existsSync(full)) {
      hits.push({ file: rel, kind: 'missing-build-file' });
      continue;
    }
    if (fs.statSync(full).isDirectory()) {
      hits.push(...scanDir(full, root));
      scanned += 1;
    } else if (TEXT_RE.test(rel)) {
      hits.push(...scanTextFile(full, rel));
      scanned += 1;
    } else {
      hits.push(...Lib.scanText(rel, ''));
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
