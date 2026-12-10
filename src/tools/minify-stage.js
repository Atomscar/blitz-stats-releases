// minify-stage.js — обфускация/минификация staged-сборки перед упаковкой
// в asar. Запускается из pack-asar.js. Минифицируются ТОЛЬКО файлы
// приложения (main.js, preload.js, server-snapshots.js + инлайн-скрипты
// renderer/index.html и renderer/toast.html). node_modules и ассеты не
// трогаются. Исходники в src/ остаются читаемыми — тесты гоняются
// по ним, а в релиз уходит минифицированный код: имена, комментарии и
// структура сжаты, читать логику и копировать её заметно сложнее.
// Честно: 100% защиты клиентского кода не бывает — минификация +
// asar + integrity + привязка лицензии к ПК делают кражу максимально
// сложной, но не невозможной. Минификация НЕ ломает OTA: версии,
// канал и подписи установщика не зависят от содержимого JS.
//
// ИСПРАВЛЕНО для автосборки: terser брался по абсолютному пути
// /home/hatch/workspace/.build-tools/node_modules/terser (локальная папка
// вне репозитория) — теперь это обычный devDependency (см. package.json),
// require('terser') работает из чистого checkout на любом раннере.
// Usage: node tools/minify-stage.js <stage-dir>
'use strict';
const fs = require('fs');
const path = require('path');
const { minify } = require('terser');

async function minifyJsFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  const out = await minify(src, {
    compress: {},
    mangle: { toplevel: true },
    format: { comments: false },
  });
  if (out.error) throw new Error(file + ': ' + out.error);
  fs.writeFileSync(file, out.code);
  return { before: src.length, after: out.code.length };
}
async function minifyInlineScript(file) {
  const html = fs.readFileSync(file, 'utf8');
  const m = html.match(/(<script>)([\s\S]*?)(<\/script>)/);
  if (!m) return null;
  const out = await minify(m[2], {
    compress: {},
    mangle: { toplevel: true },
    format: { comments: false },
  });
  if (out.error) throw new Error(file + ': ' + out.error);
  fs.writeFileSync(
    file,
    html.slice(0, m.index) + m[1] + out.code + m[3] + html.slice(m.index + m[0].length),
  );
  return { before: m[2].length, after: out.code.length };
}
async function main() {
  const stage = process.argv[2];
  if (!stage) {
    console.error('usage: node tools/minify-stage.js <stage-dir>');
    process.exit(1);
  }
  const report = {};
  for (const f of ['main.js', 'preload.js', 'server-snapshots.js']) {
    const p = path.join(stage, f);
    if (fs.existsSync(p)) report[f] = await minifyJsFile(p);
  }
  for (const f of ['renderer/index.html', 'renderer/toast.html']) {
    const p = path.join(stage, f);
    if (fs.existsSync(p)) report[f] = await minifyInlineScript(p);
  }
  console.log('minify-stage:', JSON.stringify(report));
  const totalBefore = Object.values(report).reduce((s, r) => s + (r ? r.before : 0), 0);
  const totalAfter = Object.values(report).reduce((s, r) => s + (r ? r.after : 0), 0);
  console.log(
    'minify-stage: total ' +
      totalBefore +
      ' -> ' +
      totalAfter +
      ' bytes (' +
      Math.round(100 * (1 - totalAfter / totalBefore)) +
      '% smaller)',
  );
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
