// minify-stage.js — минификация/обфускация staged-сборки перед
// упаковкой в asar. Запускается из pack-asar.js; манифест целостности
// генерируется ПОСЛЕ этого шага, поэтому хэши сходятся с релизом.
//
// 2.2.8 (п.43): раньше минифицировались только main.js, preload.js,
// server-snapshots.js и инлайн-скрипты — остальные модули (лицензии,
// триал, целостность) уходили в asar читаемыми. Теперь:
//  - ВСЕ корневые модули приложения и renderer/*.js — terser;
//    CommonJS-модули — mangle toplevel, а browser classic scripts
//    (renderer/**, inline и src из renderer/*.html) — без toplevel:
//    фаза 52 доказала, что пофайловое переименование top-level
//    let/const/function в общей global lexical scope даёт коллизии
//    вида const n/let n и ломает cross-file ссылки, главный inline
//    умирает до load(), хотя getState/broadcast при этом живы;
//  - чувствительные модули (SENSITIVE) — дополнительно
//    javascript-obfuscator 5.12.0 (BSD-2-Clause, пин в devDependencies;
//    локальный obfuscate(), Pro API не используется и код наружу не уходит),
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

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto'); // П25DB-RG02
const { minify } = require('terser');

const SENSITIVE = [
  'hwid-license.js',
  'server-license-core.js',
  'server-license-core2-230.js',
  'server-license-v2.js',
  'trial-state-machine-core.js',
  'trial-state-machine.js',
  'trial-client.js',
  'trial-client-core.js',
  'trial-client-net.js',
  'integrity-core5.js',
  'integrity-core6.js',
  'integrity-core7.js',
  'integrity.js',
  'integrity-core2.js',
  'integrity-core3.js',
  'integrity-core4.js',
  'fingerprint.js',
  'key-layout.js', // DH1714-LO06: контрольная сумма лицензионного ключа
  'obs-overlay.js', // DH1714-LO06: генерация/проверка токена оверлея
];
const OBFUSCATOR_OPTIONS = {
  advertisement: false, // 5.x: без рекламы Pro в логе сборки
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
  stringArrayThreshold: 1, // HS10: 0.75 случайно оставлял единственную строку читаемой
  unicodeEscapeSequence: false,
  seed: 777, // MAXR2-AA2: воспроизводимая обфускация
};

const JS_SCRIPT_TYPES = new Set([
  '',
  'module',
  'text/javascript',
  'application/javascript',
  'text/ecmascript',
  'application/ecmascript',
]);
async function minifyCode(src, file, opts) {
  const out = await minify(src, {
    compress: {},
    // Фаза 52: browser classic scripts делят global lexical scope.
    // Локальные имена по-прежнему мangle-ятся, top-level контракт
    // между файлами и inline сохраняется дословно.
    mangle: { toplevel: !opts?.browserClassic },
    format: { comments: false },
    module: Boolean(opts?.module),
  });
  if (out.error) throw new Error(file + ': ' + out.error);
  return out.code;
}

function obfuscateCode(src, file, opts) {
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
  const options = { ...OBFUSCATOR_OPTIONS };
  if (opts?.browserClassic) {
    // Helper-имена обфускатора тоже top-level: одинаковый seed у двух
    // browser classic файлов мог дать одну лексическую декларацию.
    const key = String(opts.rel || path.basename(file));
    const digest = crypto.createHash('sha256').update(key).digest();
    options.seed = 777 + (digest.readUInt32BE(0) % 1000000);
  }
  return obfuscator.obfuscate(src, options).getObfuscatedCode();
}

async function processJsFile(file, sensitive, opts) {
  if (fs.lstatSync(file).isSymbolicLink())
    throw new Error('minify-stage: симлинк не обрабатываем: ' + file);
  const src = fs.readFileSync(file, 'utf8');
  let code = await minifyCode(src, file, opts);
  if (sensitive) code = obfuscateCode(code, file, opts);
  fs.writeFileSync(file, code);
  return { before: src.length, after: code.length, obfuscated: !!sensitive };
}

// П25DB-RG02: после минификации inline хэши meta CSP пересчитываются
// по фактическому staged-тексту, иначе упакованный exe блокирует
// собственные скрипты. Не-хэш токены script-src сохраняются.
function refreshCspHashes(html) {
  const hashes = [];
  const re = /<script(?![^>]*\bsrc=)(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of String(html).matchAll(re)) {
    hashes.push('sha256-' + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64'));
  }
  return String(html).replace(/script-src[^;"]*/, (directive) => {
    const kept = directive.split(/\s+/).filter((t) => t && !/^'sha256-/.test(t));
    return kept.concat(hashes.map((h) => "'" + h + "'")).join(' ');
  });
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
    // HS12: data-src — не src; атрибут ищем с границей пробела.
    if (/(?:^|\s)src\s*=/i.test(m[1]) || !m[2].trim()) continue;
    // ПDT8-230: тип скрипта решает. importmap/JSON/прочий не-JS не
    // минифицируем как классический скрипт (terser fail/коррупция);
    // type=module минифицируем как модуль (import/export легальны).
    const typeMatch = /(?:^|\s)type\s*=\s*["']?([^"'\s>]+)/i.exec(m[1]);
    const scriptType = typeMatch ? typeMatch[1].toLowerCase() : '';
    if (!JS_SCRIPT_TYPES.has(scriptType)) continue;
    const code = await minifyCode(m[2], file, {
      module: scriptType === 'module',
      browserClassic: scriptType !== 'module',
    });
    out += html.slice(last, m.index) + m[1] + code + m[3];
    last = m.index + m[0].length;
    before += m[2].length;
    after += code.length;
    found = true;
  }
  const staged = refreshCspHashes(found ? out + html.slice(last) : html); // П25DB-RG02
  if (staged !== html) fs.writeFileSync(file, staged);
  if (!found) return null;
  return { before: before, after: after, obfuscated: false };
}

// HS10: .cjs/.mjs тоже код приложения; чувствительное имя в любом
// каталоге (renderer/license.js, trial-secret.cjs) — обфускация.
const JS_FILE = /\.(?:js|cjs|mjs)$/i;
const SENSITIVE_NAME = /(license|trial|hwid|integrity|fingerprint|key-layout|obs-overlay)/i; // DH1714-LO06: чувствительное по смыслу, не только по имени
function isSensitiveFile(rel) {
  return SENSITIVE.includes(rel) || SENSITIVE_NAME.test(path.basename(rel));
}
function stageJsFiles(stage) {
  // LH20: JS во всех подкаталогах stage (кроме node_modules), не только
  // root + renderer/**: sub/license-secret.js не уезжает читаемым.
  const files = [];
  const walk = (dir, rel) => {
    for (const name of fs.readdirSync(dir)) {
      if (name === 'node_modules' || name === '.git' || name === '.stryker-tmp') continue; // П22УП232
      // Не-staged каталоги исходного дерева не минифицируем как приложение.
      if (
        !rel &&
        [
          'tools',
          'tests',
          'docs',
          'docs-stream8',
          'dist',
          '.wrangler',
          '.tools',
          '.github',
          '.cache',
          'coverage',
          '.nyc_output',
          'jscpd-report',
          'reports',
          'tmp',
          'buyer-audit-session-ai',
          '_apalache-out',
          'renderer-dev',
        ].includes(name)
      )
        continue;
      const p = path.join(dir, name);
      const r = rel ? rel + '/' + name : name;
      if (fs.lstatSync(p).isSymbolicLink()) {
        console.warn('minify-stage: симлинк в stage пропущен: ' + r);
        continue;
      }
      if (fs.statSync(p).isDirectory()) walk(p, r);
      else if (JS_FILE.test(name)) files.push(r);
    }
  };
  walk(stage, '');
  return files.sort();
}
function collectHtmlFiles(stage) {
  const htmlFiles = [];
  const walkHtml = (dir, rel) => {
    if (!fs.existsSync(dir) || fs.lstatSync(dir).isSymbolicLink()) return;
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.lstatSync(p).isSymbolicLink()) continue; // HS11: вне stage не пишем
      if (fs.statSync(p).isDirectory()) walkHtml(p, rel + '/' + name);
      else if (name.endsWith('.html')) htmlFiles.push(rel + '/' + name);
    }
  };
  walkHtml(path.join(stage, 'renderer'), 'renderer');
  return htmlFiles.sort();
}
// Фаза 52, класс целиком: browser classic — весь renderer/**
// (включая ленивые tank-specs*.js) плюс любой локальный classic
// <script src> из renderer/*.html, например корневые analytics229.js.
// Внешние URL и type=module сюда не входят: у module своя scope.
function browserClassicFiles(stage, jsFiles, htmlFiles) {
  const jsSet = new Set(jsFiles);
  const out = new Set(jsFiles.filter((f) => f.startsWith('renderer/')));
  const attr = (attrs, name) => {
    const m = new RegExp(
      '(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]+)"|\'([^\']+)\'|([^\\s>]+))',
      'i',
    ).exec(attrs);
    return m ? m[1] || m[2] || m[3] || '' : '';
  };
  for (const html of htmlFiles || collectHtmlFiles(stage)) {
    const text = fs.readFileSync(path.join(stage, html), 'utf8');
    for (const m of text.matchAll(/<script\b([^>]*)>/gi)) {
      const src = attr(m[1], 'src').split(/[?#]/)[0];
      const type = attr(m[1], 'type').toLowerCase();
      if (!src || type === 'module' || !JS_SCRIPT_TYPES.has(type)) continue;
      if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(src) || /^[a-z][a-z0-9+.-]*:/i.test(src)) continue;
      const rel = path.posix.normalize(
        path.posix.join(path.posix.dirname(html), src.replace(/\\/g, '/')),
      );
      if (jsSet.has(rel)) out.add(rel);
    }
  }
  return out;
}

async function runStage(stage) {
  // ПDB13-230: пустой/неполный stage — ошибка сборки, а не exit 0 с
  // «NaN% smaller». Все SENSITIVE обязаны присутствовать: переименованный
  // чувствительный модуль раньше молча переставал обфусцироваться.
  if (!stage || !fs.existsSync(stage) || !fs.statSync(stage).isDirectory()) {
    throw new Error('minify-stage: stage-каталог не найден: ' + stage);
  }
  const jsFiles = stageJsFiles(stage);
  if (!jsFiles.length) {
    throw new Error('minify-stage: в stage нет JS-файлов (' + stage + ') — сборка пуста');
  }
  // HS10: чувствительный модуль по имени в любом месте stage
  // обфусцируется автоматически (isSensitiveFile), а не уезжает читаемым
  // и не роняет сборку только из-за отсутствия в списке SENSITIVE.
  const missingSensitive = SENSITIVE.filter((f) => !jsFiles.includes(f));
  if (missingSensitive.length) {
    throw new Error(
      'minify-stage: в stage нет чувствительных модулей: ' +
        missingSensitive.join(', ') +
        ' — обфускация не применена, сборка остановлена',
    );
  }
  const htmlFiles = collectHtmlFiles(stage);
  const browserClassic = browserClassicFiles(stage, jsFiles, htmlFiles);
  const report = {};
  for (const f of jsFiles) {
    report[f] = await processJsFile(path.join(stage, f), isSensitiveFile(f), {
      browserClassic: browserClassic.has(f),
      rel: f,
    });
  }
  const notObfuscated = SENSITIVE.filter((f) => !report[f]?.obfuscated);
  if (notObfuscated.length) {
    throw new Error('minify-stage: не обфусцированы: ' + notObfuscated.join(', '));
  }
  for (const f of htmlFiles) {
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
  if (!Object.keys(report).length) {
    console.error('minify-stage: пустой отчёт — stage пуст, сборка остановлена');
    process.exit(1);
  }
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

module.exports = {
  SENSITIVE,
  isSensitiveFile,
  OBFUSCATOR_OPTIONS,
  stageJsFiles,
  collectHtmlFiles,
  browserClassicFiles,
  runStage,
  processJsFile,
  minifyInlineScript,
  refreshCspHashes, // П25DB-RG02
};
