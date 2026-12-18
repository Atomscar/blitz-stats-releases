'use strict';
/*
 * renderer-esbuild230.cjs — С13 (2.3.0): esbuild-чанки renderer
 * вместо inline, ТОЛЬКО dev. Релизный путь не трогается:
 * renderer/index.html не изменяется, чанки пишутся в renderer-dev/
 * (gitignore, вне build.files), откат = удалить каталог.
 *
 * Семантика порядка сохранена честно, а не «как получится»:
 * classic-скрипты index.html делятся на три группы исполнения —
 * sync-внешние (без defer, по порядку), inline-блок, defer-внешние
 * (после парсинга, по порядку). Чанки: chunk-sync.js,
 * chunk-inline.js, chunk-defer-N.js (defer режется по ~256 КБ).
 * Внутри чанка файлы идут в исходном порядке, каждый проходит
 * esbuild transform (синтаксис/таргет, без минификации в dev) и
 * отделяется баннером с именем файла. Глобальная область classic-
 * скриптов сохраняется конкатенацией, а не IIFE-обёрткой: модули
 * renderer общаются через window/глобалы, IIFE их бы сломала.
 * Renderer под линтом уже: biome includes **\/*.js (проверено
 * biome check renderer/ exit 0, только warnings).
 *
 * HMR только dev: --watch пересобирает чанки при правках,
 * --serve раздаёт renderer-dev + SSE live-reload (полная
 * перезагрузка страницы, не модульный HMR: classic-скрипты
 * живут глобалами, точечная замена модуля честно невозможна).
 * В релиз ни то ни другое не попадает.
 *
 * esbuild не в devDependencies дерева: ищется require('esbuild'),
 * BLITZ_ESBUILD_PATH, затем workspace .build-tools. Нет esbuild —
 * честный exit 3 с инструкцией, не тихий пропуск.
 *
 * Использование:
 *   node tools/renderer-esbuild230.cjs [--out renderer-dev]
 *   node tools/renderer-esbuild230.cjs --watch [--serve 8317]
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DEFER_CHUNK_TARGET_BYTES = 256 * 1024;

function loadEsbuild() {
  const candidates = [];
  if (process.env.BLITZ_ESBUILD_PATH) candidates.push(process.env.BLITZ_ESBUILD_PATH);
  candidates.push('esbuild');
  candidates.push(path.join(ROOT, '..', '..', '.build-tools', 'node_modules', 'esbuild'));
  const errors = [];
  for (const c of candidates) {
    try {
      return { esbuild: require(c), from: c };
    } catch (e) {
      errors.push(c + ': ' + e.code);
    }
  }
  const err = new Error(
    'esbuild не найден (' + errors.join('; ') + '). Поставьте dev-зависимость: npm i -D esbuild',
  );
  err.code = 'ESBUILD_MISSING';
  throw err;
}

// Разбор script-тегов index.html в порядке документа.
function parseScripts(html) {
  const scripts = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  for (m = re.exec(String(html || '')); m !== null; m = re.exec(String(html || ''))) {
    const attrs = m[1] || '';
    const srcMatch = attrs.match(/\bsrc="([^"]+)"/);
    scripts.push({
      src: srcMatch ? srcMatch[1] : null,
      defer: /\bdefer\b/.test(attrs),
      inline: srcMatch ? null : m[2],
      index: m.index,
      length: m[0].length,
    });
  }
  return scripts;
}

// Группы исполнения + план чанков. sizes: {src: bytes} для defer-реза.
function planChunks(scripts, sizes) {
  const sync = scripts.filter((s) => s.src && !s.defer).map((s) => s.src);
  const inline = scripts.filter((s) => !s.src);
  const defer = scripts.filter((s) => s.src && s.defer).map((s) => s.src);
  const chunks = [];
  if (sync.length) chunks.push({ file: 'chunk-sync.js', kind: 'sync', sources: sync });
  inline.forEach((s, i) => {
    chunks.push({
      file: 'chunk-inline' + (inline.length > 1 ? '-' + (i + 1) : '') + '.js',
      kind: 'inline',
      sources: ['<inline#' + (i + 1) + '>'],
      inlineCode: s.inline,
    });
  });
  let part = [];
  let partBytes = 0;
  let n = 0;
  const flush = () => {
    if (!part.length) return;
    n += 1;
    chunks.push({ file: 'chunk-defer-' + n + '.js', kind: 'defer', sources: part });
    part = [];
    partBytes = 0;
  };
  for (const src of defer) {
    const size = sizes?.[src] || 0;
    if (part.length && partBytes + size > DEFER_CHUNK_TARGET_BYTES) flush();
    part.push(src);
    partBytes += size;
  }
  flush();
  return { sync, defer, inlineCount: inline.length, chunks };
}

function resolveSource(src) {
  return path.resolve(ROOT, 'renderer', src);
}

async function buildChunks(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const outDir = o.outDir || path.join(ROOT, 'renderer-dev');
  const { esbuild, from } = loadEsbuild();
  const htmlPath = path.join(ROOT, 'renderer', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const scripts = parseScripts(html);
  const sizes = {};
  for (const s of scripts) {
    if (s.src) sizes[s.src] = fs.statSync(resolveSource(s.src)).size;
  }
  const plan = planChunks(scripts, sizes);
  fs.mkdirSync(outDir, { recursive: true });
  const written = [];
  for (const chunk of plan.chunks) {
    const parts = ['/* С13 dev-чанк ' + chunk.file + ' (' + chunk.kind + '), esbuild transform */'];
    const codes =
      chunk.kind === 'inline'
        ? [{ name: chunk.sources[0], code: chunk.inlineCode }]
        : chunk.sources.map((src) => ({
            name: src,
            code: fs.readFileSync(resolveSource(src), 'utf8'),
          }));
    for (const { name, code } of codes) {
      const out = await esbuild.transform(code, {
        loader: 'js',
        target: 'es2022',
        sourcemap: false,
        sourcefile: name,
      });
      parts.push('/* ===== ' + name + ' ===== */\n' + out.code);
    }
    const body = parts.join('\n;\n');
    // Чанк обязан парситься как classic-скрипт целиком.
    new Function(body.replace(/^\s*\/\*[\s\S]*?\*\//, '')); // nosemgrep: blitz-no-eval blitz-new-function -- только парсинг чанка, без вызова
    fs.writeFileSync(path.join(outDir, chunk.file), body);
    written.push({
      file: chunk.file,
      kind: chunk.kind,
      sources: chunk.sources,
      bytes: Buffer.byteLength(body),
    });
  }
  // Dev index.html: внешние теги убраны, inline заменён чанками в том
  // же месте документа; defer-чанки остаются defer.
  let devHtml = html;
  const tags = plan.chunks
    .map(
      (c) => '<script src="' + c.file + '"' + (c.kind === 'defer' ? ' defer' : '') + '></script>',
    )
    .join('');
  let inlineReplaced = false;
  devHtml = devHtml.replace(/<script([^>]*)>([\s\S]*?)<\/script>/gi, (_whole, attrs) => {
    if (/\bsrc="/.test(attrs)) return '';
    if (inlineReplaced) return '';
    inlineReplaced = true;
    return tags;
  });
  fs.writeFileSync(path.join(outDir, 'index.html'), devHtml);
  const manifest = {
    esbuildFrom: from,
    releaseIndexUntouched: true,
    sync: plan.sync.length,
    defer: plan.defer.length,
    inlineBlocks: plan.inlineCount,
    chunks: written,
  };
  fs.writeFileSync(path.join(outDir, 'chunks-manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

// Dev-статика: чанки и index.html — из outDir; CSS/шрифты/картинки
// renderer и ../assets — read-only fallback из дерева, иначе dev-
// превью было голым HTML без стилей (fonts.css, ../assets/* 404).
// Выход за пределы outDir/renderer/assets запрещён (traversal=null).
function resolveDevFile(outDir, rel) {
  const clean = String(rel || '').replace(/^\/+/, '');
  if (!clean || clean.includes('\0')) return null;
  const roots = [path.resolve(outDir), path.join(ROOT, 'renderer'), ROOT];
  for (const root of roots) {
    const file = path.resolve(root, clean);
    if (file !== root && !file.startsWith(root + path.sep)) continue;
    // Из корня дерева отдаём только assets/: исходники main.js и
    // конфиги dev-серверу не нужны и наружу не светятся.
    if (root === ROOT && !clean.startsWith('assets/')) continue;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

const DEV_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function serveDev(outDir, port) {
  const clients = new Set();
  const server = http.createServer((req, res) => {
    const url = String(req.url || '/').split('?')[0];
    if (url === '/__hmr') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    let rel = url === '/' ? 'index.html' : url.replace(/^\//, '');
    try {
      rel = decodeURIComponent(rel);
    } catch (e) {
      res.writeHead(400);
      res.end('bad url: ' + e.message);
      return;
    }
    const file = resolveDevFile(outDir, rel);
    if (!file) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    let body = fs.readFileSync(file);
    if (rel === 'index.html') {
      body = Buffer.from(
        body
          .toString('utf8')
          .replace(
            '</body>',
            '<script>new EventSource("/__hmr").onmessage=()=>location.reload()</script></body>',
          ),
      );
    }
    res.writeHead(200, {
      'Content-Type': DEV_MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream',
    });
    res.end(body);
  });
  server.listen(port, () => console.log('[renderer-esbuild] dev serve http://127.0.0.1:' + port));
  return {
    reload() {
      for (const res of clients) res.write('data: reload\n\n');
    },
  };
}

async function main(argv) {
  const args = argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : path.join(ROOT, 'renderer-dev');
  const manifest = await buildChunks({ outDir });
  console.log(
    '[renderer-esbuild] чанков ' +
      manifest.chunks.length +
      ' (sync ' +
      manifest.sync +
      ', inline ' +
      manifest.inlineBlocks +
      ', defer ' +
      manifest.defer +
      '), релизный index.html не тронут, out=' +
      outDir,
  );
  if (args.includes('--watch')) {
    const serveIdx = args.indexOf('--serve');
    const hmr = serveIdx >= 0 ? serveDev(outDir, Number(args[serveIdx + 1]) || 8317) : null;
    let timer = null;
    const rebuild = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        buildChunks({ outDir })
          .then(() => {
            console.log('[renderer-esbuild] пересобрано (HMR dev)');
            if (hmr) hmr.reload();
          })
          .catch((e) => console.error('[renderer-esbuild] пересборка упала: ' + e.message));
      }, 150);
    };
    fs.watch(path.join(ROOT, 'renderer'), { recursive: true }, rebuild);
    console.log('[renderer-esbuild] watch renderer/ (HMR только dev, Ctrl+C стоп)');
  }
}

if (require.main === module) {
  main(process.argv).catch((e) => {
    console.error('[renderer-esbuild] ОШИБКА: ' + e.message);
    process.exitCode = e.code === 'ESBUILD_MISSING' ? 3 : 1;
  });
}

module.exports = {
  parseScripts,
  planChunks,
  buildChunks,
  loadEsbuild,
  resolveDevFile,
  DEFER_CHUNK_TARGET_BYTES,
};
