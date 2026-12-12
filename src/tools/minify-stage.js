// minify-stage.js — минификация/обфускация staged-сборки перед
// упаковкой в asar. Запускается из pack-asar.js; манифест целостности
// генерируется ПОСЛЕ этого шага, поэтому хэши сходятся с релизом.
//
// 2.2.8 (п.43): раньше минифицировались только main.js, preload.js,
// server-snapshots.js и инлайн-скрипты — остальные модули (лицензии,
// триал, целостность) уходили в asar читаемыми. Теперь:
//  - ВСЕ корневые модули приложения и renderer/*.js — terser
//    (mangle toplevel, свойства/экспорты не переименовываются);
//  - чувствительные модули (SENSITIVE) — дополнительно
//    javascript-obfuscator 4.1.1 (BSD-2-Clause, пин в devDependencies),
//    умеренный пресет: stringArray base64 + hex-имена, БЕЗ
//    controlFlowFlattening/deadCodeInjection/selfDefending — они дают
//    рост размера, замедление и риск ложных срабатываний Defender
//    несоразмерно пользе. Замер 12 Dec 2026: 5 модулей 74 702 ->
//    79 402 символа (+6,3%), обфускация ~0,8 с суммарно.
//  - node_modules и ассеты не трогаются; исходники в src/ читаемы,
//    тесты гоняются по ним, staged-копия проверяется
//    tools/minify-stage.test.cjs (экспорты совпадают, модули грузятся).
// Честно: 100% защиты клиентского кода не бывает — настоящая защита
// серверная проверка лицензии; это лишь поднимает цену копирования.
// Минификация НЕ ломает OTA: канал и подписи не зависят от JS.
// Usage: node tools/minify-stage.js <stage-dir>
'use strict';
const fs = require('fs');
const path = require('path');
const { minify } = require('terser');

const SENSITIVE = [
  'hwid-license.js',
  'server-license-v2.js',
  'trial-state-machine.js',
  'trial-client.js',
  'integrity.js',
  'fingerprint.js',
];
const OBFUSCATOR_OPTIONS = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  debugProtection: false,
  disableConsoleOutput: false,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  renameProperties: false,
  selfDefending: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  unicodeEscapeSequence: false,
};

async function minifyCode(src, file) {
  const out = await minify(src, {
    compress: {},
    mangle: { toplevel: true },
    format: { comments: false },
  });
  if (out.error) throw new Error(file + ': ' + out.error);
  return out.code;
}

function obfuscateCode(src, file) {
  let obfuscator;
  try {
    obfuscator = require('javascript-obfuscator');
  } catch {
    // Молча пропустить обфускацию чувствительных модулей нельзя:
    // релиз ушёл бы читаемым, а отчёт врал бы про защиту.
    throw new Error(
      file + ': javascript-obfuscator не установлен (devDependency) — сборка остановлена',
    );
  }
  return obfuscator.obfuscate(src, OBFUSCATOR_OPTIONS).getObfuscatedCode();
}

async function processJsFile(file, sensitive) {
  const src = fs.readFileSync(file, 'utf8');
  let code = await minifyCode(src, file);
  if (sensitive) code = obfuscateCode(code, file);
  fs.writeFileSync(file, code);
  return { before: src.length, after: code.length, obfuscated: !!sensitive };
}

async function minifyInlineScript(file) {
  const html = fs.readFileSync(file, 'utf8');
  // ВСЕ inline-скрипты, включая <script type=...>: внешние (src=) не трогаем.
  const re = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g;
  let out = '';
  let last = 0;
  let before = 0;
  let after = 0;
  let found = false;
  for (const m of html.matchAll(re)) {
    if (/\bsrc\s*=/.test(m[1]) || !m[2].trim()) continue;
    const code = await minifyCode(m[2], file);
    out += html.slice(last, m.index) + m[1] + code + m[3];
    last = m.index + m[0].length;
    before += m[2].length;
    after += code.length;
    found = true;
  }
  if (!found) return null;
  fs.writeFileSync(file, out + html.slice(last));
  return { before: before, after: after, obfuscated: false };
}

function stageJsFiles(stage) {
  const files = [];
  for (const name of fs.readdirSync(stage)) {
    if (name.endsWith('.js') && fs.statSync(path.join(stage, name)).isFile()) files.push(name);
  }
  const rendererDir = path.join(stage, 'renderer');
  if (fs.existsSync(rendererDir)) {
    const walk = (dir, rel) => {
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) walk(p, rel + '/' + name);
        else if (name.endsWith('.js')) files.push(rel + '/' + name);
      }
    };
    walk(rendererDir, 'renderer');
  }
  return files.sort();
}

async function runStage(stage) {
  const report = {};
  for (const f of stageJsFiles(stage)) {
    report[f] = await processJsFile(path.join(stage, f), SENSITIVE.includes(f));
  }
  const htmlFiles = [];
  const walkHtml = (dir, rel) => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) walkHtml(p, rel + '/' + name);
      else if (name.endsWith('.html')) htmlFiles.push(rel + '/' + name);
    }
  };
  walkHtml(path.join(stage, 'renderer'), 'renderer');
  for (const f of htmlFiles.sort()) {
    const r = await minifyInlineScript(path.join(stage, f));
    if (r) report[f] = r;
  }
  return report;
}

async function main() {
  const stage = process.argv[2];
  if (!stage) {
    console.error('usage: node tools/minify-stage.js <stage-dir>');
    process.exit(1);
  }
  const report = await runStage(stage);
  console.log('minify-stage:', JSON.stringify(report));
  const totalBefore = Object.values(report).reduce((s, r) => s + (r ? r.before : 0), 0);
  const totalAfter = Object.values(report).reduce((s, r) => s + (r ? r.after : 0), 0);
  console.log(
    'minify-stage: total ' +
      totalBefore +
      ' -> ' +
      totalAfter +
      ' chars (' +
      Math.round(100 * (1 - totalAfter / totalBefore)) +
      '% smaller), obfuscated: ' +
      Object.keys(report)
        .filter((f) => report[f].obfuscated)
        .join(', '),
  );
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { SENSITIVE, OBFUSCATOR_OPTIONS, stageJsFiles, runStage, processJsFile };
