// diff-exe-web.cjs — ПEF-TOPA-230 (№151): дифференциальный гейт
// exe↔web для общих renderer-модулей. Без него лаг web-копий
// повторяется в тот же день и цифры сайта расходятся с приложением.
// Использование: node tools/diff-exe-web.cjs --web <путь к blitz-stats-web>
//   [--exe-renderer <путь>]  (по умолчанию ../renderer рядом с tools)
// Exit 0 — все общие модули байт-в-байт равны; 1 — дрейф/пропажа;
// 2 — ошибка использования. CI exe-репо без web-дерева гейт не
// запускает (нет --web), локально/в объединённом прогоне — обязателен.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SHARED = [
  'p1-features.js',
  'p1-features-core.js',
  'p1-features-core2.js',
  'p1-features-core3.js',
  'p1-features-core4.js',
  'p1-features-core5.js',
  'p1-features-core6.js',
  'game-features.js',
  'game-features-core.js',
  'game-features-core2.js',
  'premium-look.js',
  'premium-look-core.js',
  'tank-specs.js',
  'tank-specs-core.js',
  // A15: marks-tracker230 равен в обоих деревьях, но раньше не
  // сторожился байт-parity гейтом (аудит gates 13 Dec).
  'marks-tracker230.js',
];

function md5(buf) {
  return crypto.createHash('md5').update(buf).digest('hex');
}

// Чистая проверка для тестов: exeDir/webDir — каталоги с модулями.
function checkShared(exeDir, webDir, files) {
  const drift = [];
  for (const f of files || SHARED) {
    const a = path.join(exeDir, f);
    const b = path.join(webDir, f);
    if (!fs.existsSync(a)) {
      drift.push({ file: f, reason: 'нет в exe' });
      continue;
    }
    if (!fs.existsSync(b)) {
      drift.push({ file: f, reason: 'нет в web' });
      continue;
    }
    const ba = fs.readFileSync(a);
    const bb = fs.readFileSync(b);
    if (!ba.equals(bb)) {
      drift.push({ file: f, reason: `md5 exe=${md5(ba)} web=${md5(bb)}` });
    }
  }
  return drift;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (name) => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
  };
  const webDir = get('--web');
  const exeDir = get('--exe-renderer') || path.join(__dirname, '..', 'renderer');
  if (!webDir) {
    console.error(
      'usage: node tools/diff-exe-web.cjs --web <blitz-stats-web> [--exe-renderer <dir>]',
    );
    process.exit(2);
  }
  const drift = checkShared(exeDir, webDir);
  if (drift.length) {
    for (const d of drift) console.error(`FAIL дрейф exe↔web: ${d.file} — ${d.reason}`);
    console.error(`ИТОГО: ${drift.length} общих модулей разошлись — синхронизировать до релиза.`);
    process.exit(1);
  }
  console.log(
    `OK: ${SHARED.length} общих модулей exe↔web байт-в-байт равны (md5 premium-look включён).`,
  );
}

module.exports = { SHARED, checkShared, md5 };
