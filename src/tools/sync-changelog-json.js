// sync-changelog-json.js — проверка + нормализация changelog.json (2.2.6, п.99).
//
// Образец — tools/sync-changelog-json.js в blitz-stats-web (там источник
// правды CHANGELOG.md, а здесь источник правды — сам changelog.json:
// у .exe нет CHANGELOG.md, список живёт только в JSON). Поэтому этот
// скрипт не генерирует JSON из другого файла, а сверяет его:
//   1) массив непуст, записи {version semver, date, items[] непуст};
//   2) версии уникальны и строго по убыванию (свежая — первая);
//   3) первая запись == package.json version (иначе окно
//      «Что нового» покажет старую версию после обновления);
//   4) в main.js не осталось встроенного const CHANGELOG
//      (иначе вынос из бандла откачен, а JSON — мёртвый файл).
// После успешной проверки файл перезаписывается нормализованным
// (JSON, 2 пробела) — ручные правки форматирования не копятся.
//
// Запуск (из src-build/): node tools/sync-changelog-json.js
// После каждой правки changelog.json (новый релиз) — запустить снова.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const jsonPath = path.join(root, 'changelog.json');
const pkgPath = path.join(root, 'package.json');
const mainPath = path.join(root, 'main.js');

function fail(msg) {
  console.error('sync-changelog-json: FAIL: ' + msg);
  process.exit(1);
}
function cmp(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

const raw = fs.readFileSync(jsonPath, 'utf8');
let data;
try {
  data = JSON.parse(raw);
} catch (e) {
  fail('changelog.json не парсится: ' + e.message);
}
if (!Array.isArray(data) || !data.length) fail('changelog.json пуст или не массив');
const seen = new Set();
for (let i = 0; i < data.length; i++) {
  const v = data[i];
  if (!v || typeof v.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(v.version)) {
    fail('запись #' + i + ': нет version semver X.Y.Z');
  }
  if (seen.has(v.version)) fail('дубль версии ' + v.version);
  seen.add(v.version);
  // ПКАНАЛ230: дата — настоящий ISO-день, а не любая строка.
  if (
    typeof v.date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v.date) ||
    Number.isNaN(Date.parse(v.date + 'T00:00:00Z')) ||
    new Date(Date.parse(v.date + 'T00:00:00Z')).toISOString().slice(0, 10) !== v.date
  ) {
    fail('версия ' + v.version + ': date не ISO-дата YYYY-MM-DD: ' + v.date);
  }
  if (
    !Array.isArray(v.items) ||
    !v.items.length ||
    v.items.some((it) => typeof it !== 'string' || !it.trim())
  ) {
    fail('версия ' + v.version + ': пустые items');
  }
  if (i > 0 && cmp(data[i - 1].version, v.version) <= 0) {
    fail('порядок: ' + data[i - 1].version + ' должна быть строго новее ' + v.version);
  }
}
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
if (data[0].version !== pkg.version) {
  fail('первая запись changelog.json — ' + data[0].version + ', а package.json — ' + pkg.version);
}
if (fs.existsSync(mainPath) && fs.readFileSync(mainPath, 'utf8').includes('const CHANGELOG = [')) {
  fail('в main.js остался встроенный const CHANGELOG — вынос откачен, JSON мёртв');
}
if (!fs.readFileSync(mainPath, 'utf8').includes('loadChangelog()')) {
  fail('в main.js нет loadChangelog() — ленивая загрузка потеряна');
}
if (!process.argv.includes('--check')) {
  fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}
console.log(
  'sync-changelog-json: OK — версий ' +
    data.length +
    ', пунктов ' +
    data.reduce((n, v) => n + v.items.length, 0) +
    ', первая ' +
    data[0].version +
    ' == package.json',
);
