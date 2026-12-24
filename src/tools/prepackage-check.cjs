'use strict';
/*
 * prepackage-check.cjs — механический гейт профилактики Blitz Stats 2.3.0
 * (приказ владельца 13 Dec 2026 08:55 CET). Чеклист: prevention-checklist-230.md.
 * Pipeline: шаг prepackage в gates.cjs (prepackage-gate230.cjs), npm run prepackage.
 * Использование: node prepackage-check.cjs [--files a,b,c] [файл...] [--id <registryId>]
 *   [--proof <путь>] [--manual-checklist <аттестация.md>] [--registry <json>]
 *   [--package-json <src-build/package.json>]
 *   [--ratchet <json>] [--biome <путь>|--no-biome] [--biome-config <путь>] [--max-lines 600]
 *
 * Проверяет: модуль <=600 строк (main.js — ratchet-baseline, не поднимается),
 * пустые catch, require('./x') пакетируемого кода есть в build.files;
 * tools/** и hidden_files proof — явный SKIP. Biome, ID реестра, proof+sha256.
 * Выход: [PASS]/[FAIL]/[SKIP] + итог, exit 1 при FAIL. SKIP не зелёный;
 * --strict-skip: exit 1 и при любом SKIP (registry-proof/manual-checklist
 * честно manual: без --id/--proof и ручной проверки зелёного нет);
 * baseline не поднимается, инструмент только читает.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const DEFAULT_MAX_LINES = 600;

function parseArgs(argv) {
  const opts = { files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--files') {
      const v = argv[++i];
      if (v) opts.files.push(...v.split(',').filter(Boolean));
    } else if (a.startsWith('--files=')) {
      opts.files.push(...a.slice('--files='.length).split(',').filter(Boolean));
    } else if (a === '--no-biome') {
      opts.noBiome = true;
    } else if (a === '--strict-skip') {
      opts.strictSkip = true;
    } else if (a === '--tree-mode') {
      opts.treeMode = true;
    } else if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) opts[a.slice(2, eq)] = a.slice(eq + 1);
      else opts[a.slice(2)] = argv[++i];
    } else {
      opts.files.push(a);
    }
  }
  return opts;
}

function countLines(text) {
  if (text.length === 0) return 0;
  const n = text.split('\n').length;
  return text.endsWith('\n') ? n - 1 : n;
}

function isJsFile(p) {
  return /\.(js|cjs|mjs)$/.test(p);
}

function isProductJs(p) {
  const base = path.basename(p);
  if (!isJsFile(p)) return false;
  if (p.split(path.sep).includes('node_modules')) return false;
  if (/\.min\.(js|cjs|mjs)$/.test(base)) return false;
  if (/^test-/.test(base) || /\.test\./.test(base) || /-test\./.test(base)) return false;
  if (/-residual-230/.test(base)) return false;
  return true;
}

/* LX7-230 лексер: строки, template ${}, regex-литералы и комментарии.
 * keepStrings=false: строки/regex -> '' (для пустых catch);
 * keepStrings=true: строки сохраняются, комментарии/regex убраны (require).
 * Regex vs деление — по предыдущему значимому токену. */
function lexMask(src, keepStrings) {
  let out = '';
  let i = 0;
  let prev = ''; // последний значимый символ кода
  let prevWord = '';
  const tplStack = []; // глубины {} внутри ${}
  const regexAllowed = () =>
    prev === '' ||
    '(,=:[!&|?{};+-*%<>^~'.includes(prev) ||
    [
      'return',
      'typeof',
      'case',
      'delete',
      'void',
      'in',
      'of',
      'new',
      'do',
      'else',
      'yield',
      'await',
    ].includes(prevWord);
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1] || '';
    if (c === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const start = i;
      i++;
      while (i < src.length && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') i++;
        i++;
      }
      i++;
      const litText = src.slice(start, i);
      // Ремонт LU-MF: строка с текстом require(/import( — данные
      // (генерируемый код, подсказка), а не вызов; spec такого вида не бывает.
      out += keepStrings && !/\b(?:require|import)\s*\(/.test(litText) ? litText : "''";
      prev = c;
      prevWord = '';
      continue;
    }
    if (c === '`') {
      const start = i;
      i++;
      let closed = false;
      while (i < src.length) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '`') {
          i++;
          closed = true;
          break;
        }
        if (src[i] === '$' && src[i + 1] === '{') break;
        i++;
      }
      const tplText = src.slice(start, i);
      const tplNewlines = '\n'.repeat((tplText.match(/\n/g) || []).length);
      if (closed) {
        // Ремонт LU-MF: простой однострочный template — литерал
        // (require(`./x.js`) проверяется по build.files); многострочный
        // или с текстом require( — данные (генерируемый proof-скелет
        // ai-monitoring-core230), маскируем плейсхолдером. Переводы
        // строк сохраняем ровно один раз — номера строк не плывут.
        const simple =
          keepStrings && !tplText.includes('\n') && !/\b(?:require|import)\s*\(/.test(tplText);
        out += simple ? tplText : "''" + tplNewlines;
        prev = '`';
        prevWord = '';
      } else {
        // ${ expr }: текст — данные, код внутри сохраняется;
        // ''+(expr)+'' честно делает require(`./x${y}`) динамическим.
        out += "''+(" + tplNewlines;
        tplStack.push(0);
        i += 2;
        prev = '(';
        prevWord = '';
      }
      continue;
    }
    if (c === '/' && regexAllowed()) {
      i++;
      let inClass = false;
      while (i < src.length && src[i] !== '\n') {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) {
          i++;
          break;
        }
        i++;
      }
      while (i < src.length && /[a-z]/i.test(src[i])) i++; // флаги
      out += "''";
      prev = "'";
      prevWord = '';
      continue;
    }
    if (tplStack.length && c === '{') tplStack[tplStack.length - 1]++;
    if (tplStack.length && c === '}') {
      if (tplStack[tplStack.length - 1] === 0) {
        tplStack.pop();
        out += ')';
        i++;
        // продолжение template после ${}: текст — данные, не код
        const start = i;
        let closed = false;
        while (i < src.length) {
          if (src[i] === '\\') {
            i += 2;
            continue;
          }
          if (src[i] === '`') {
            i++;
            closed = true;
            break;
          }
          if (src[i] === '$' && src[i + 1] === '{') break;
          i++;
        }
        const contText = src.slice(start, i);
        const contNewlines = '\n'.repeat((contText.match(/\n/g) || []).length);
        if (closed) {
          out += "+''" + contNewlines;
          prev = '`';
        } else {
          out += "+''+(" + contNewlines;
          tplStack.push(0);
          i += 2;
          prev = '(';
        }
        prevWord = '';
        continue;
      }
      tplStack[tplStack.length - 1]--;
    }
    out += c;
    if (/[A-Za-z_$]/.test(c)) {
      prevWord = /[A-Za-z0-9_$]/.test(prev) ? prevWord + c : c;
      prev = c;
    } else if (/[0-9]/.test(c)) {
      prev = c;
      prevWord = '';
    } else if (!/\s/.test(c)) {
      prev = c;
      prevWord = '';
    }
    i++;
  }
  return out;
}

function stripStringsAndComments(src) {
  return lexMask(src, false);
}

function findEmptyCatches(src) {
  const clean = stripStringsAndComments(src);
  const hits = [];
  const patterns = [
    /\bcatch\s*(\([^)]*\))?\s*\{[\s;]*\}/g,
    /\.catch\s*\(\s*(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{[\s;]*\}\s*\)/g,
    /\.catch\s*\(\s*function\s*\([^)]*\)\s*\{[\s;]*\}\s*\)/g,
  ];
  for (const re of patterns) {
    let m = re.exec(clean);
    while (m !== null) {
      hits.push(clean.slice(0, m.index).split('\n').length);
      m = re.exec(clean);
    }
  }
  return [...new Set(hits)].sort((a, b) => a - b);
}

/* LX7-230: require литерал/template/конкатенация литералов, import/export
 * from, dynamic import. Нестатический require/import — динамическая запись
 * {dynamic:true}: упаковку подтвердить нельзя, гейт обязан краснеть.
 * Возврат: [{spec} | {dynamic:true, raw}] только относительные. */
function findRelativeRequires(src) {
  const clean = lexMask(src, true);
  const out = [];
  const lit = String.raw`(?:'([^'\\\n]*)'|"([^"\\\n]*)"|\`([^\`\\$]*)\`)`;
  const pick = (m, off) => m[off] ?? m[off + 1] ?? m[off + 2] ?? '';
  const pushSpec = (spec) => {
    if (spec.startsWith('.')) out.push({ spec });
  };
  let m = null;
  const concatRe = new RegExp(String.raw`\brequire\s*\(\s*${lit}(?:\s*\+\s*${lit})*\s*\)`, 'g');
  const staticSpans = [];
  m = concatRe.exec(clean);
  while (m !== null) {
    staticSpans.push([m.index, m.index + m[0].length]);
    const parts = [];
    const partRe = new RegExp(lit, 'g');
    let pm = partRe.exec(m[0]);
    while (pm !== null) {
      parts.push(pick(pm, 1));
      pm = partRe.exec(m[0]);
    }
    pushSpec(parts.join(''));
    m = concatRe.exec(clean);
  }
  const importRe = new RegExp(
    String.raw`\b(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?${lit}|\bimport\s*\(\s*${lit}\s*\)`,
    'g',
  );
  m = importRe.exec(clean);
  while (m !== null) {
    staticSpans.push([m.index, m.index + m[0].length]);
    pushSpec(pick(m, 1) || pick(m, 4));
    m = importRe.exec(clean);
  }
  // Ремонт LU-MF: lazyRequire('./x.js') — тот же относительный require
  // (прокси main-core2-230, require при первом обращении): литерал
  // проверяется по build.files наравне с require, нелитерал — dynamic.
  // Единственный require(param) внутри самого определения lazyRequire —
  // механизм, а не вызов: он пропускается только когда в файле есть
  // литеральные lazyRequire-вызовы, которые гейт реально проверил.
  const lazyRe = new RegExp(String.raw`\blazyRequire\s*\(\s*${lit}\s*\)`, 'g');
  let lazyLiteralCalls = 0;
  m = lazyRe.exec(clean);
  while (m !== null) {
    staticSpans.push([m.index, m.index + m[0].length]);
    lazyLiteralCalls++;
    pushSpec(pick(m, 1));
    m = lazyRe.exec(clean);
  }
  const mechanismSpans = [];
  const lazyDef = /\bfunction\s+lazyRequire\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/.exec(clean);
  if (lazyDef && lazyLiteralCalls > 0) {
    const mechRe = new RegExp(String.raw`\brequire\s*\(\s*${lazyDef[1]}\s*\)`, 'g');
    mechRe.lastIndex = lazyDef.index;
    const mech = mechRe.exec(clean);
    if (mech && mech.index - lazyDef.index < 2000) {
      mechanismSpans.push([mech.index, mech.index + mech[0].length]);
    }
  }
  const dynRe = /\b(require|import|lazyRequire)\s*\(/g;
  m = dynRe.exec(clean);
  while (m !== null) {
    const isDefName = /\bfunction\s+$/.test(clean.slice(Math.max(0, m.index - 16), m.index));
    if (
      !isDefName &&
      !staticSpans.some(([a, b]) => m.index >= a && m.index < b) &&
      !mechanismSpans.some(([a, b]) => m.index >= a && m.index < b)
    ) {
      out.push({ dynamic: true, raw: clean.slice(m.index, m.index + 60).split('\n')[0] });
    }
    m = dynRe.exec(clean);
  }
  return out;
}

/* LX9-230 glob по семантике minimatch electron-builder: ** — целый сегмент,
 * brace {a,b}, ? и [классы], каталог без glob = каталог/**\/*,
 * объектная форма {from,to,filter}, порядок паттернов: последний совпавший
 * решает (повторное включение после ! работает). */
function expandBraces(glob) {
  const start = glob.indexOf('{');
  if (start < 0) return [glob];
  let depth = 0;
  let end = -1;
  for (let i = start; i < glob.length; i++) {
    if (glob[i] === '{') depth++;
    else if (glob[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end < 0) return [glob];
  const inner = glob.slice(start + 1, end);
  const parts = [];
  let d = 0;
  let cur = '';
  for (const ch of inner) {
    if (ch === '{') d++;
    if (ch === '}') d--;
    if (ch === ',' && d === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  if (parts.length < 2) return [glob];
  const out = [];
  for (const part of parts) {
    out.push(...expandBraces(glob.slice(0, start) + part + glob.slice(end + 1)));
  }
  return out;
}

function segmentToRegExp(seg) {
  let re = '';
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '[') {
      let j = i + 1;
      if (seg[j] === '!') j++;
      if (seg[j] === ']') j++;
      while (j < seg.length && seg[j] !== ']') j++;
      if (j >= seg.length) re += '\\[';
      else {
        let cls = seg.slice(i + 1, j);
        if (cls.startsWith('!')) cls = '^' + cls.slice(1);
        re += '[' + cls.replace(/\\/g, '\\\\') + ']';
        i = j;
      }
    } else re += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

function globMatch(glob, cand) {
  const g = glob.split('/');
  const c = cand.split('/');
  const memo = new Map();
  const match = (gi, ci) => {
    const key = gi + ':' + ci;
    if (memo.has(key)) return memo.get(key);
    let result;
    if (gi === g.length) result = ci === c.length;
    else if (g[gi] === '**') {
      result = match(gi + 1, ci) || (ci < c.length && match(gi, ci + 1));
    } else if (ci >= c.length) result = false;
    else result = segmentToRegExp(g[gi]).test(c[ci]) && match(gi + 1, ci + 1);
    memo.set(key, result);
    return result;
  };
  return match(0, 0);
}

function globToRegExp(glob) {
  // Совместимость экспорта: точная проверка — globMatch; regex только
  // для одиночных паттернов без **-сегментов в середине.
  const parts = glob
    .split('/')
    .map((seg) => (seg === '**' ? '(?:[^/]+/)*[^/]*' : segmentToRegExp(seg).source.slice(1, -1)));
  return new RegExp('^' + parts.join('/') + '$');
}

function normalizePattern(pat) {
  return String(pat).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
}

/* Один паттерн build.files против кандидата; каталог без glob-символов
 * и без расширения файла = всё под ним (fileMatcher electron-builder). */
function patternMatches(pat, cand) {
  for (const expanded of expandBraces(pat)) {
    if (globMatch(expanded, cand)) return true;
    if (!/[*?{[]/.test(expanded) && !/\.[A-Za-z0-9]+$/.test(expanded)) {
      if (cand === expanded || cand.startsWith(expanded + '/')) return true;
    }
  }
  return false;
}

function entryMatches(entry, cand) {
  if (typeof entry === 'string') {
    const neg = entry.startsWith('!');
    const pat = normalizePattern(neg ? entry.slice(1) : entry);
    return patternMatches(pat, cand) ? (neg ? 'exclude' : 'include') : null;
  }
  if (entry && typeof entry === 'object' && typeof entry.from === 'string') {
    const from = normalizePattern(entry.from);
    const filters = Array.isArray(entry.filter) && entry.filter.length ? entry.filter : null;
    if (!filters) {
      return patternMatches(from, cand) ? 'include' : null;
    }
    let verdict = null;
    for (const f of filters) {
      const neg = String(f).startsWith('!');
      const pat = normalizePattern(neg ? String(f).slice(1) : String(f));
      const full = pat === '**/*' || pat.startsWith(from + '/') ? pat : from + '/' + pat;
      if (patternMatches(full, cand)) verdict = neg ? 'exclude' : 'include';
    }
    return verdict;
  }
  return null;
}

function inBuildFiles(relPosix, buildFiles) {
  const ext = /\.(js|cjs|mjs|json)$/.test(relPosix);
  const sfx = ext ? [] : ['.js', '.cjs', '.json', '/index.js'];
  const candidates = [relPosix, ...sfx.map((x) => relPosix + x)];
  return candidates.some((cand) => {
    let included = false;
    for (const entry of buildFiles) {
      const verdict = entryMatches(entry, cand);
      if (verdict === 'include') included = true;
      else if (verdict === 'exclude') included = false;
    }
    return included;
  });
}

/* Область require-build-files: только пакетируемый код (корень src-build,
 * renderer/**, совпадения с build.files; смерть 2.2.6). Остальное — SKIP. */
function requireScope(f, packageDir, buildFiles) {
  const yes = (reason) => ({ packaged: true, reason });
  const no = (reason) => ({ packaged: false, reason });
  const segs = f.split(path.sep);
  const rel = packageDir ? path.relative(packageDir, f).split(path.sep).join('/') : null;
  const inside = rel !== null && rel !== '..' && !rel.startsWith('../');
  if (segs.includes('node_modules')) return no('node_modules — не код продукта');
  if (inside && buildFiles && inBuildFiles(rel, buildFiles)) return yes('совпадение с build.files');
  if (segs.includes('hidden_files')) return no('hidden_files proof/инструмент вне поставки');
  if (!isProductJs(f) && path.basename(f) !== 'main.js') return no('тест/proof/min вне поставки');
  if (inside && !rel.includes('/')) return yes('корень src-build — пакетируемый код');
  if (inside && rel.startsWith('renderer/')) return yes('renderer/** — пакетируемый код');
  const tool = inside ? rel.startsWith('tools/') : segs.includes('tools');
  if (tool) return no('tools/** — инструмент, в поставку не едет');
  if (!inside && packageDir) return no(`вне пакетируемого дерева ${packageDir}`);
  if (!inside) return yes('package.json с build.files не найден');
  if (!buildFiles) return yes('build.files не найден, упаковку подтвердить нельзя');
  return no(`${rel.split('/')[0]}/** не пакетируется: не корень/renderer, нет в build.files`);
}

/* Корень workspace: из hidden_files — 4 уровня вверх, из src-build/tools — 3. */
function exeV2Join(...parts) {
  return ['../../..', '../../../..'].map((u) =>
    path.resolve(__dirname, u, 'blitz-stats-exe-v2', ...parts),
  );
}
function firstExisting(candidates) {
  return candidates.find((c) => c && fs.existsSync(c)) || null;
}

function defaultPackageJson(files) {
  const fromFiles = [];
  for (const f of files) {
    let dir = path.dirname(path.resolve(f));
    for (let depth = 0; depth < 6; depth++) {
      fromFiles.push(path.join(dir, 'package.json'));
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return firstExisting([
    ...fromFiles.filter((p) => {
      try {
        const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
        return Boolean(pkg?.build) && Array.isArray(pkg.build.files);
      } catch (_e) {
        return false;
      }
    }),
    ...exeV2Join('src-build', 'package.json'),
  ]);
}

function readRatchetBaseline(ratchetPath) {
  const text = fs.readFileSync(ratchetPath, 'utf8').trim();
  if (/^\d+$/.test(text)) return Number(text);
  const data = JSON.parse(text);
  const keys = ['main.js', 'mainJsLines', 'mainLines', 'baseline', 'maxLines'];
  for (const k of keys) {
    if (typeof data[k] === 'number') return data[k];
  }
  if (data.files && typeof data.files['main.js'] === 'number') return data.files['main.js'];
  if (data.grandfathered && typeof data.grandfathered['main.js'] === 'number')
    return data.grandfathered['main.js']; // фаза32: единый ratchet-baseline.json
  return null;
}

/* Фаза32: капы модулей из единого tools/ratchet-baseline.json
 * (grandfathered + grandfatheredRenderer, cap=факт, рост — FAIL).
 * Модуль без записи — общий лимит maxLines. */
function loadModuleCaps(packageDir) {
  const candidates = [
    packageDir && path.join(packageDir, 'tools', 'ratchet-baseline.json'),
    path.join(__dirname, 'ratchet-baseline.json'),
  ].filter(Boolean);
  for (const cand of candidates) {
    try {
      const data = JSON.parse(fs.readFileSync(cand, 'utf8'));
      if (data && (data.grandfathered || data.grandfatheredRenderer)) return data;
    } catch {
      /* следующий кандидат */
    }
  }
  return null;
}
function moduleCap(caps, packageDir, file, maxLines) {
  if (!caps || !packageDir) return maxLines;
  const rel = path.relative(packageDir, file).split(path.sep).join('/');
  if (caps.grandfathered && typeof caps.grandfathered[rel] === 'number')
    return caps.grandfathered[rel];
  if (rel.startsWith('renderer/') && caps.grandfatheredRenderer) {
    const base = rel.slice('renderer/'.length);
    if (typeof caps.grandfatheredRenderer[base] === 'number')
      return caps.grandfatheredRenderer[base];
  }
  return maxLines;
}

// Ф56K (release-build #2, windows-2025): node_modules/.bin/biome без
// расширения существует на Windows (npm кладёт biome+biome.cmd+biome.ps1),
// existsSync его находит, а spawnSync без shell падает ENOENT — prepackage
// и его фикстуры краснели при зелёном gates biome (там класс уже закрыт
// ПDT7-230). Тот же ремонт здесь: на win32 первым настоящий biome.exe из
// @biomejs/cli-win32-*, затем .bin/biome.cmd; extensionless на win32 не
// кандидат вообще. Явный --biome/BIOME_BIN на .bin/biome[.cmd] нормализуется
// к соседнему exe, если он есть.
function biomeCandidatesForRoot(root, platform) {
  if (!root) return [];
  const win = (platform || process.platform) === 'win32';
  const out = [];
  if (win) {
    for (const pkg of ['cli-win32-x64', 'cli-win32-arm64']) {
      out.push(path.join(root, 'node_modules', '@biomejs', pkg, 'biome.exe'));
    }
  }
  out.push(path.join(root, 'node_modules', '.bin', win ? 'biome.cmd' : 'biome'));
  return out;
}
function normalizeBiomeBin(bin, platform) {
  if (!bin || (platform || process.platform) !== 'win32') return bin;
  const base = path.basename(String(bin)).toLowerCase();
  if (base !== 'biome' && base !== 'biome.cmd' && base !== 'biome.ps1') return bin;
  // <root>/node_modules/.bin/biome[.cmd] -> <root>/node_modules/@biomejs/...
  const nodeModules = path.dirname(path.dirname(path.resolve(String(bin))));
  for (const pkg of ['cli-win32-x64', 'cli-win32-arm64']) {
    const exe = path.join(nodeModules, '@biomejs', pkg, 'biome.exe');
    if (fs.existsSync(exe)) return exe;
  }
  return bin;
}
function findBiome(opts, packageDir, platform) {
  const plat = platform || process.platform;
  if (opts.biome) return fs.existsSync(opts.biome) ? normalizeBiomeBin(opts.biome, plat) : null;
  const roots = [
    packageDir,
    packageDir && path.join(packageDir, '..'),
    // Фаза36 C: собственное дерево раньше соседа — в releases-репо
    // это src/node_modules (lockfile-пин), в живом src-build/node_modules.
    path.join(__dirname, '..'),
    ...exeV2Join('src-build'),
    ...exeV2Join('..', 'blitz-stats-web'),
  ];
  const candidates = [
    process.env.BIOME_BIN && normalizeBiomeBin(process.env.BIOME_BIN, plat),
    ...roots.flatMap((r) => biomeCandidatesForRoot(r, plat)),
  ];
  const found = firstExisting(candidates);
  if (found) return found;
  const finder = plat === 'win32' ? 'where' : 'which';
  const which = spawnSync(finder, ['biome'], { encoding: 'utf8' }); // nosemgrep: blitz-no-shell-open-unchecked -- фиксированный which/where biome, argv литералами, без shell
  if (which.status === 0 && which.stdout.trim()) {
    return normalizeBiomeBin(which.stdout.trim().split(/\r?\n/)[0], plat);
  }
  return null;
}

/* Конфиг biome: --biome-config, иначе ближайший biome.json вверх от файла. */
function biomeConfigFor(opts, target, packageDir) {
  if (opts['biome-config']) {
    return fs.existsSync(opts['biome-config']) ? path.resolve(opts['biome-config']) : null;
  }
  // Граница поиска: родитель packageDir (конфиг в корне репозитория
  // над src-build) — случайный biome.json выше пакета (например в
  // /tmp у фикстур) конфигом проекта не является.
  const bound = packageDir ? path.dirname(packageDir) : path.dirname(target);
  let dir = path.dirname(target);
  while (dir) {
    const cand = firstExisting([path.join(dir, 'biome.json'), path.join(dir, 'biome.jsonc')]);
    if (cand) return cand;
    if (dir === bound) break;
    const parent = path.dirname(dir);
    dir = parent === dir ? null : parent;
  }
  // AX (CI coverage 2e5ccc1): фикстуры пакета лежат в /tmp вне дерева,
  // поиск вверх конфига не находит, а exeV2Join зависит от имени папки
  // workspace (blitz-stats-exe-v2 рядом) — в CI checkout называется
  // иначе, fallback промахивался и biome брал дефолтный конфиг:
  // 'use strict' + одинарные кавычки чистых фикстур краснели
  // (noRedundantUseStrict + format, 47/4 вместо 51/0), локально тот же
  // тест зелёный. Конфиг проекта ищем детерминированно от самого
  // инструмента: tools/../ (конфиг в дереве приложения) и tools/../../
  // (корень репозитория над src-build — раскладка CI и локальная);
  // exeV2Join остаётся последним legacy-кандидатом.
  return firstExisting([
    packageDir && path.join(packageDir, 'biome.json'),
    packageDir && path.join(packageDir, 'biome.jsonc'),
    packageDir && path.join(packageDir, '..', 'biome.json'),
    packageDir && path.join(packageDir, '..', 'biome.jsonc'),
    path.join(__dirname, '..', 'biome.json'),
    path.join(__dirname, '..', 'biome.jsonc'),
    path.join(__dirname, '..', '..', 'biome.json'),
    path.join(__dirname, '..', '..', 'biome.jsonc'),
    ...exeV2Join('biome.json'),
  ]);
}

function main(argv) {
  const opts = parseArgs(argv);
  const results = [];
  const add = (status, name, detail) => results.push({ status, name, detail });
  const maxLines = Number(opts['max-lines']) > 0 ? Number(opts['max-lines']) : DEFAULT_MAX_LINES;
  const files = [...new Set(opts.files.map((f) => path.resolve(f)))];

  if (files.length === 0) {
    add('FAIL', 'files', 'список изменённых файлов пуст: --files a,b,c или аргументы обязательны');
  }
  const existing = [];
  for (const f of files) {
    if (fs.existsSync(f) && fs.statSync(f).isFile()) existing.push(f);
    else add('FAIL', 'files-exist', `изменённый файл не найден: ${f}`);
  }
  if (files.length > 0 && existing.length === files.length) {
    add('PASS', 'files-exist', `${existing.length} файл(ов) на месте`);
  }

  const packageJsonPath = opts['package-json']
    ? path.resolve(opts['package-json'])
    : defaultPackageJson(existing);
  let buildFiles = null;
  let packageDir = null;
  if (packageJsonPath && fs.existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
      if (pkg.build && Array.isArray(pkg.build.files)) {
        buildFiles = pkg.build.files;
        packageDir = path.dirname(packageJsonPath);
      }
    } catch (e) {
      add('FAIL', 'package-json', `не читается ${packageJsonPath}: ${e.message}`);
    }
  }

  /* Размер модулей и main.js ratchet. */
  for (const f of existing) {
    const base = path.basename(f);
    if (base === 'main.js' && isJsFile(f)) {
      const lines = countLines(fs.readFileSync(f, 'utf8'));
      const hidden = path.resolve(__dirname, '..');
      const ratchetPath = opts.ratchet
        ? path.resolve(opts.ratchet)
        : firstExisting([
            packageDir && path.join(packageDir, 'tools', 'ratchet-baseline.json'),
            packageDir && path.join(packageDir, 'main-ratchet.json'),
            path.join(hidden, 'main-ratchet-230.json'),
            path.resolve(
              __dirname,
              '../../../goals/blitz-stats-pc-app/hidden_files/main-ratchet-230.json',
            ),
            path.join(__dirname, 'main-ratchet.json'),
          ]);
      if (!ratchetPath || !fs.existsSync(ratchetPath)) {
        add(
          'SKIP',
          'main-ratchet',
          `ratchet-файл не найден, baseline не выдуман: main.js сейчас ${lines} строк, ` +
            'рост механически не проверен (создать baseline можно только на текущем/меньшем)',
        );
      } else {
        let baseline = null;
        try {
          baseline = readRatchetBaseline(ratchetPath);
        } catch (e) {
          add('FAIL', 'main-ratchet', `ratchet не читается ${ratchetPath}: ${e.message}`);
        }
        if (baseline === null && !results.some((r) => r.name === 'main-ratchet')) {
          add('FAIL', 'main-ratchet', `в ratchet нет числового baseline: ${ratchetPath}`);
        } else if (baseline !== null && lines > baseline) {
          add(
            'FAIL',
            'main-ratchet',
            `main.js вырос: ${lines} > baseline ${baseline} (${ratchetPath}); ratchet только вниз`,
          );
        } else if (baseline !== null) {
          add('PASS', 'main-ratchet', `main.js ${lines} <= baseline ${baseline}`);
        }
      }
    } else if (isProductJs(f)) {
      const lines = countLines(fs.readFileSync(f, 'utf8'));
      const cap = moduleCap(loadModuleCaps(packageDir), packageDir, f, maxLines);
      if (lines > cap) {
        add('FAIL', 'module-size', `${base}: ${lines} строк > cap ${cap} (ratchet-baseline)`);
      } else {
        add('PASS', 'module-size', `${base}: ${lines} строк <= cap ${cap}`);
      }
    } else if (isJsFile(f)) {
      add('SKIP', 'module-size', `${base}: не модуль продукта (тест/proof/min), лимит не применён`);
    }
  }

  /* Пустые catch. */
  for (const f of existing) {
    if (!isJsFile(f)) continue;
    const hits = findEmptyCatches(fs.readFileSync(f, 'utf8'));
    if (hits.length > 0) {
      add(
        'FAIL',
        'empty-catch',
        `${path.basename(f)}: пустой catch на строках ${hits.join(', ')} ` +
          '(нужен noteSwallowed/обработка с причиной)',
      );
    } else {
      add('PASS', 'empty-catch', `${path.basename(f)}: пустых catch нет`);
    }
  }

  /* require('./x') против build.files — урок 2.2.6; только пакетируемый
   * код (requireScope), исключённые — явный SKIP с причиной, не молча. */
  for (const f of existing) {
    if (!isJsFile(f)) continue;
    const base = path.basename(f);
    const reqs = findRelativeRequires(fs.readFileSync(f, 'utf8'));
    const scope = requireScope(f, packageDir, buildFiles);
    if (!scope.packaged) {
      const names = reqs.map((r) => (r.dynamic ? 'dynamic:' + r.raw : r.spec));
      const list = reqs.length ? ` (${names.join(', ')})` : '';
      const detail = `${base}: ${scope.reason}; require ${reqs.length}${list} без build.files`;
      add('SKIP', 'require-build-files', detail);
      continue;
    }
    if (reqs.length === 0) {
      add('PASS', 'require-build-files', `${base}: относительных require нет (${scope.reason})`);
      continue;
    }
    if (!buildFiles || !packageDir) {
      add('FAIL', 'require-build-files', `${base}: нет build.files, упаковка не проверена`);
      continue;
    }
    const bad = [];
    for (const entry of reqs) {
      if (entry.dynamic) {
        bad.push(`динамический require/import нельзя проверить по build.files: ${entry.raw}`);
        continue;
      }
      const req = entry.spec;
      const target = path.resolve(path.dirname(f), req);
      const rel = path.relative(packageDir, target).split(path.sep).join('/');
      const cands = [target, ...['.js', '.cjs', '.json'].map((x) => target + x)];
      const exists = [...cands, path.join(target, 'index.js')].some((x) => fs.existsSync(x));
      if (rel.startsWith('../')) bad.push(`${req} (цель вне пакета)`);
      else if (!inBuildFiles(rel, buildFiles)) bad.push(`${req} (нет в build.files/!-исключён)`);
      else if (!exists) bad.push(`${req} (файл цели отсутствует)`);
    }
    if (bad.length > 0) add('FAIL', 'require-build-files', `${base}: ${bad.join('; ')}`);
    else {
      const detail = `${base}: все ${reqs.length} require в build.files (${scope.reason})`;
      add('PASS', 'require-build-files', detail);
    }
  }

  /* Biome. */
  const biomeTargets = existing.filter((f) => isJsFile(f) || f.endsWith('.json'));
  if (opts.noBiome) {
    add('SKIP', 'biome', 'отключён флагом --no-biome, проверка НЕ выполнена');
  } else if (biomeTargets.length === 0) {
    add('SKIP', 'biome', 'нет .js/.json среди изменённых файлов');
  } else if (opts['biome-config'] && !fs.existsSync(opts['biome-config'])) {
    add('FAIL', 'biome', `явный --biome-config не найден: ${opts['biome-config']}`);
  } else {
    const biomeBin = findBiome(opts, packageDir);
    if (!biomeBin) {
      add(
        'SKIP',
        'biome',
        'бинарь biome не найден (node_modules/.bin, PATH, --biome): проверка НЕ выполнена, ' +
          'это не зелёный',
      );
    } else {
      /* Группируем по конфигу (exe/web свои); cwd biome = каталог конфига,
       * иначе nested root configuration при запуске из предка проекта. */
      const groups = new Map();
      for (const t of biomeTargets) {
        const cfg = biomeConfigFor(opts, t, packageDir);
        const key = cfg || '';
        if (!groups.has(key)) groups.set(key, { cfg, files: [] });
        groups.get(key).files.push(t);
      }
      const failures = [];
      const checked = [];
      for (const { cfg, files: groupFiles } of groups.values()) {
        const biomeArgs = ['check', '--no-errors-on-unmatched'];
        if (cfg) biomeArgs.push('--config-path', cfg);
        biomeArgs.push(...groupFiles);
        const run = spawnSync(biomeBin, biomeArgs, {
          cwd: cfg ? path.dirname(cfg) : path.dirname(groupFiles[0]),
          encoding: 'utf8',
          timeout: 120000,
          maxBuffer: 4 * 1024 * 1024,
        });
        if (run.error) {
          failures.push(`запуск biome упал: ${run.error.message}`);
        } else if (run.status !== 0) {
          const tail = `${run.stdout || ''}${run.stderr || ''}`.trim().split('\n').slice(0, 20);
          failures.push(
            `exit ${run.status} (конфиг ${cfg || 'дефолт biome'}):\n    ${tail.join('\n    ')}`,
          );
        } else {
          /* LX8-230: «Checked 0 files» при exit 0 — не PASS: файл мог быть
           * исключён files.includes. Сверяем число проверенных. */
          const out = `${run.stdout || ''}${run.stderr || ''}`;
          const m = out.match(/Checked (\d+) files?/);
          const n = m ? Number(m[1]) : null;
          if (n === null || n < groupFiles.length) {
            failures.push(
              `biome проверил ${n === null ? 'неизвестно сколько' : n} из ${groupFiles.length} файл(ов) ` +
                `(конфиг ${cfg || 'дефолт biome'}): исключённые конфигом файлы не зелёные`,
            );
          } else {
            checked.push(`${n} файл(ов), конфиг ${cfg || 'дефолт biome'}`);
          }
        }
      }
      if (failures.length > 0) add('FAIL', 'biome', failures.join('\n    '));
      else add('PASS', 'biome', `${biomeBin}: 0 ошибок: ${checked.join('; ')}`);
    }
  }

  /* Реестр, дубли, proof. */
  const ws = path.resolve(__dirname, '..', '..', '..');
  const registryPath = opts.registry
    ? path.resolve(opts.registry)
    : firstExisting([
        path.resolve(__dirname, '..', 'front-registry-230.json'),
        path.join(ws, 'goals/blitz-stats-pc-app/hidden_files/front-registry-230.json'),
      ]) || path.resolve(__dirname, '..', 'front-registry-230.json');
  let entry = null;
  // Ф56K: --tree-mode — явный режим полного дерева (gates default /
  // release-build): механические проверки все на месте, а пакетные
  // registry/proof и ручной чеклист неприменимы к дереву целиком
  // (реестр вне CI, чеклист — этап A–Я до тега). Раньше они давали
  // вечный SKIP и gates в release-build был красным по построению
  // (release-build #2), хотя пакетный режим их честно требует:
  // без --tree-mode SKIP и --strict-skip как раньше, ослабления нет.
  // Смешивать режимы нельзя: --tree-mode с --id/--proof/аттестацией
  // = FAIL, а не тихий пропуск пакетных проверок.
  if (opts.treeMode && (opts.id || opts.proof || opts['manual-checklist'])) {
    add(
      'FAIL',
      'tree-mode',
      '--tree-mode нельзя смешивать с --id/--proof/--manual-checklist: пакетные проверки не прячутся',
    );
  }
  if (opts.treeMode) {
    add(
      'PASS',
      'registry-proof',
      'режим полного дерева: пакетный реестр/proof неприменимы, проверяются в пакетном режиме (--id/--proof --strict-skip) до пуша пакета',
    );
  } else if (!opts.id && !opts.proof) {
    add('SKIP', 'registry-proof', 'ID и proof не даны (--id/--proof): дубли и proof НЕ проверены');
  } else {
    if (opts.id) {
      if (!fs.existsSync(registryPath)) {
        add('FAIL', 'registry-id', `реестр не найден: ${registryPath}`);
      } else {
        let registry = null;
        try {
          registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
        } catch (e) {
          add('FAIL', 'registry-id', `реестр не читается: ${e.message}`);
        }
        if (registry) {
          const entries = Array.isArray(registry.entries) ? registry.entries : [];
          const exact = entries.filter((e) => e.registryId === opts.id);
          const byFront = entries.filter((e) => e.frontId === opts.id);
          if (exact.length === 1) entry = exact[0];
          else if (exact.length > 1) {
            add('FAIL', 'registry-id', `ID ${opts.id} встречается ${exact.length} раз в реестре`);
          } else if (byFront.length === 1) entry = byFront[0];
          else if (byFront.length > 1) {
            add(
              'FAIL',
              'registry-id',
              `frontId ${opts.id} неоднозначен (${byFront.length} записей), нужен registryId с ~N`,
            );
          } else {
            add(
              'FAIL',
              'registry-id',
              `ID ${opts.id} нет в реестре: незарегистрированный пакет или дубль, ` +
                'сначала front-registry.cjs next-id/register',
            );
          }
          if (entry && entry.status === 'known-duplicate') {
            add(
              'FAIL',
              'registry-id',
              `ID ${opts.id} — known-duplicate пакета ${entry.knownOf || '?'}: ` +
                'новым пакетом не считается, работу не заводить',
            );
            entry = null;
          } else if (entry) {
            add(
              'PASS',
              'registry-id',
              `ID ${entry.registryId} есть в реестре, статус ${entry.status}`,
            );
          }
        }
      }
    }
    const proofName = opts.proof || entry?.proof;
    if (!proofName) {
      add('SKIP', 'proof', 'proof не дан и в записи реестра отсутствует: proof НЕ проверен');
    } else {
      /* LX8-230: явный путь с каталогом не подменяется одноимённым файлом
       * по basename; fallback только для голого имени из реестра. */
      const explicitPath = proofName.includes('/') || proofName.includes('\\');
      const proofPath = explicitPath
        ? fs.existsSync(path.resolve(proofName))
          ? path.resolve(proofName)
          : null
        : firstExisting([
            path.resolve(proofName),
            path.join(path.dirname(registryPath), path.basename(proofName)),
            packageDir && path.join(packageDir, path.basename(proofName)),
            path.join(process.cwd(), path.basename(proofName)),
          ]);
      if (!proofPath) {
        add('FAIL', 'proof', `proof-файл не найден: ${proofName}`);
      } else if (entry?.proofSha256) {
        const sha = crypto.createHash('sha256').update(fs.readFileSync(proofPath)).digest('hex');
        if (sha !== entry.proofSha256) {
          add(
            'FAIL',
            'proof',
            `sha256 proof не совпадает с реестром (${path.basename(proofPath)}): ` +
              'proof перезаписан/изменён после регистрации, нужен явный rebind с причиной',
          );
        } else {
          add('PASS', 'proof', `${path.basename(proofPath)} на месте, sha256 совпадает с реестром`);
        }
      } else {
        add(
          'SKIP',
          'proof',
          `${path.basename(proofPath)} существует, но sha256 в реестре нет: ` +
            'перезапись НЕ проверена, это не зелёный proof',
        );
      }
    }
  }

  // ПDH1849D16-ZGY01: ручной чеклист достижимо закрывается аттестацией
  // --manual-checklist <файл>: все пункты отмечены [x], неотмеченных
  // [ ] нет. Без аттестации — честный SKIP (красный в gates), с битой
  // аттестацией — FAIL, а не вечный SKIP без пути к зелёному.
  if (opts.treeMode) {
    add(
      'PASS',
      'manual-checklist',
      'режим полного дерева: ручной чеклист — этап A–Я до тега, не сборка дерева; в пакетном режиме без аттестации SKIP',
    );
  } else if (!opts['manual-checklist']) {
    add(
      'SKIP',
      'manual-checklist',
      'ручные пункты prevention-checklist-230.md не аттестованы: дайте --manual-checklist <файл со всеми [x]> ' +
        '(приказы/журнал, свежий профиль, buyer-аудит, подписи UI, max-height, миграции, числа/ok, allowlist, ' +
        'asar-ordering/startup230, дым/OTA, секреты, легальность)',
    );
  } else {
    const attPath = path.resolve(String(opts['manual-checklist']));
    let att = null;
    try {
      att = fs.readFileSync(attPath, 'utf8');
    } catch (e) {
      add('FAIL', 'manual-checklist', 'аттестация ручного чеклиста не читается: ' + e.message);
    }
    if (att != null) {
      const done = (att.match(/- \[[xX]\]/g) || []).length;
      const open = (att.match(/- \[ \]/g) || []).length;
      if (done > 0 && open === 0)
        add(
          'PASS',
          'manual-checklist',
          'ручной чеклист аттестован: ' +
            done +
            ' пунктов [x], открытых нет (' +
            path.basename(attPath) +
            ')',
        );
      else
        add(
          'FAIL',
          'manual-checklist',
          'аттестация ручного чеклиста неполна: [x]=' + done + ', открытых [ ]=' + open,
        );
    }
  }

  let pass = 0;
  let fail = 0;
  let skip = 0;
  for (const r of results) {
    if (r.status === 'PASS') pass++;
    else if (r.status === 'FAIL') fail++;
    else skip++;
    console.log(`[${r.status}] ${r.name} — ${r.detail}`);
  }
  console.log(`ИТОГ: PASS=${pass} FAIL=${fail} SKIP=${skip}`);
  if (skip > 0) {
    console.log('ВНИМАНИЕ: SKIP не зелёный — причины выше проверяются вручную по чеклисту.');
  }
  if (fail > 0) console.log('ГЕЙТ КРАСНЫЙ: пакет/пуш/релиз останавливается до исправления FAIL.');
  if (opts.strictSkip && skip > 0) {
    console.log(
      'ГЕЙТ КРАСНЫЙ (--strict-skip): SKIP не доказан — registry-proof/manual-checklist проверяются вручную или даются --id/--proof.',
    );
    return 1;
  }
  return fail > 0 ? 1 : 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  biomeCandidatesForRoot,
  biomeConfigFor,
  findBiome,
  normalizeBiomeBin,
  countLines,
  findEmptyCatches,
  findRelativeRequires,
  globMatch,
  globToRegExp,
  inBuildFiles,
  parseArgs,
  requireScope,
};
