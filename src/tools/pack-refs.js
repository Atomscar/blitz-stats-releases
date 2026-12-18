// pack-refs.js — HTML/CSS-ссылки и build-конфиг для pack-completeness
// (AX7/HE05/HE10-230, вынесено ради лимита строк). Инструмент сборки,
// в поставку не едет (tools/ вне build.files).
const fs = require('node:fs');
const path = require('node:path');

// Фаза 47: зеркальный pack-completeness (дедуп) импортировал
// entryKind отсюда, а экспорта не было — детектор зеркала падал
// TypeError на любом вызове. Вид записи каталога с разыменованием
// symlink; битая ссылка — null (пропуск вызывающим), не throw.
function entryKind(entry, full) {
  let isDir = entry.isDirectory();
  let isFile = entry.isFile();
  if (entry.isSymbolicLink()) {
    try {
      const st = fs.statSync(full);
      isDir = st.isDirectory();
      isFile = st.isFile();
    } catch {
      return null;
    }
  }
  return { isDir, isFile };
}

function checkHtmlCssRefs(rootDir, patterns, coveredByFiles, errors) {
  const rendererDir = path.join(rootDir, 'renderer');
  let checkedCount = 0;
  // 3б) AX7 (2.3.0): ссылки HTML/CSS (src=/href= в renderer/*.html,
  // url() в renderer/*.css) обязаны существовать и быть покрыты
  // build.files — так ускользнул favicon на исключённый assets/logo.png.
  // Только простые относительные пути с расширением: динамические
  // JS-строки ('../assets/...' + id) и внешние URL не статические ссылки.
  // ПLT7-230: нет renderer/ — ошибка упаковки, а не тихий checked=0.
  if (!fs.existsSync(rendererDir) || !fs.statSync(rendererDir).isDirectory()) {
    errors.push('renderer/ нет на диске — HTML/CSS ссылки не проверены');
    return checkedCount;
  }
  {
    // HS03: регистр, пробелы вокруг =, без кавычек, больше расширений.
    // ПLT7-230: %20, a+b@2x.png и абсолютный /assets/... — тоже
    // статические ссылки, а не невидимки whitelist-regex.
    const plainRef =
      /^(?:\.\.?\/)?[\w\-./+@%]+\.(?:js|mjs|cjs|css|png|webp|svg|jpg|jpeg|gif|avif|ico|woff2|woff|ttf|otf|json|html|htm|mp3|mp4|webm|wasm)$/i;
    const isStaticRef = (ref) =>
      plainRef.test(ref) && !ref.startsWith('//') && !/^[a-z][a-z0-9+.-]*:/i.test(ref);
    const htmlFiles = [];
    const seenDirs = new Set();
    const collectHtml = (dir, rel) => {
      // HS06: симлинк-каталоги обходим (с защитой от циклов по realpath),
      // а не молча пропускаем битые ссылки внутри.
      let real;
      try {
        real = fs.realpathSync(dir);
      } catch {
        return;
      }
      if (seenDirs.has(real)) return;
      seenDirs.add(real);
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const r = rel ? rel + '/' + e.name : e.name;
        const full = path.join(dir, e.name);
        let isDir = e.isDirectory();
        let isFile = e.isFile();
        if (e.isSymbolicLink()) {
          try {
            const st = fs.statSync(full);
            isDir = st.isDirectory();
            isFile = st.isFile();
          } catch {
            continue;
          }
        }
        if (isDir) collectHtml(full, r);
        else if (isFile && /\.(html|css)$/i.test(e.name)) htmlFiles.push(r);
      }
    };
    collectHtml(rendererDir, '');
    for (const f of htmlFiles) {
      const text = fs.readFileSync(path.join(rendererDir, f), 'utf8');
      const refs = new Set();
      // EE08: одинарные кавычки, ?query/#hash и подкаталоги тоже видны.
      for (const m of text.matchAll(
        /(?<![-\w])(?:src|href|poster)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))|url\(\s*([^)]+)\)/gi, // LH06 poster; LH07 data-src — не ref
      )) {
        const ref = (m[1] || m[2] || m[3] || m[4] || '')
          .trim()
          .replace(/^['"]|['"]$/g, '')
          .split(/[?#]/)[0];
        if (isStaticRef(ref)) refs.add(ref);
      }
      // HE10-230: srcset (каждый кандидат) и CSS @import 'x.css'.
      for (const m of text.matchAll(/(?<![-\w])srcset\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
        for (const cand of (m[1] || m[2] || '').split(',')) {
          const ref = cand.trim().split(/\s+/)[0].split(/[?#]/)[0];
          if (isStaticRef(ref)) refs.add(ref);
        }
      }
      for (const m of text.matchAll(/@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)')/gi)) {
        const ref = (m[1] || m[2] || '').split(/[?#]/)[0];
        if (isStaticRef(ref)) refs.add(ref);
      }
      for (const ref of refs) {
        // ПLT7-230: %20 декодируется в имя на диске; /assets/... —
        // от корня приложения, не от корня файловой системы.
        let decoded = ref;
        try {
          decoded = decodeURIComponent(ref);
        } catch {
          decoded = ref;
        }
        const resolved = decoded.startsWith('/')
          ? path.join(rootDir, decoded.slice(1))
          : path.resolve(path.dirname(path.join(rendererDir, f)), decoded);
        const rel = path.relative(rootDir, resolved).split(path.sep).join('/');
        checkedCount += 1;
        if (rel.startsWith('../') || !fs.existsSync(resolved)) {
          errors.push('renderer/' + f + ': ссылка ' + ref + ' -> ' + rel + ' нет на диске');
        } else if (!coveredByFiles(rel, patterns)) {
          errors.push(
            'renderer/' + f + ': ссылка ' + ref + ' -> ' + rel + ' НЕ покрыт build.files',
          );
        }
      }
    }
  }
  return checkedCount;
}

function checkBuildConfig(rootDir, pkg, patterns, coveredByFiles, errors) {
  // 3г) AX7: build-конфиг, на который ссылается упаковка, существует:
  // afterPack, win.icon, asar.ordering (+ его записи), asarUnpack.
  // Фаза 23 фронт E: битый pkg — ошибка упаковки поименно, не сырой
  // TypeError и не тихий зелёный.
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    errors.push('package.json не объект — build-конфиг не проверен');
    return;
  }
  const build =
    pkg.build && typeof pkg.build === 'object' && !Array.isArray(pkg.build) ? pkg.build : {};
  // ПLT7-230: afterPack/win.icon обязаны быть файлами, не каталогами.
  const isFile = (rel) => {
    try {
      return fs.statSync(path.join(rootDir, rel)).isFile();
    } catch {
      return false;
    }
  };
  if (build.afterPack && !isFile(build.afterPack)) {
    errors.push('build.afterPack нет файла на диске: ' + build.afterPack);
  }
  const winIcon = build.win?.icon;
  if (winIcon && !isFile(winIcon)) {
    errors.push('build.win.icon нет файла на диске: ' + winIcon);
  }
  // LH08: extraResources/extraFiles[].from, nsis include/icons, mac/linux icon.
  const refExists = (label, ref) => {
    if (typeof ref !== 'string' || !ref) return;
    const base = ref.split(/[*?{]/)[0].replace(/\/$/, '');
    if (base && !fs.existsSync(path.join(rootDir, base)))
      errors.push(label + ' нет на диске: ' + ref);
  };
  for (const key of ['extraResources', 'extraFiles']) {
    const list = Array.isArray(build[key]) ? build[key] : build[key] ? [build[key]] : [];
    for (const item of list)
      refExists('build.' + key + '.from', typeof item === 'string' ? item : item?.from);
  }
  for (const key of [
    'include',
    'installerIcon',
    'uninstallerIcon',
    'installerHeaderIcon',
    'license',
  ])
    refExists('build.nsis.' + key, build.nsis?.[key]);
  refExists('build.mac.icon', build.mac?.icon);
  refExists('build.linux.icon', build.linux?.icon);
  refExists('build.icon', build.icon);
  const ordering = build.asar?.ordering;
  if (ordering) {
    const orderingPath = path.join(rootDir, ordering);
    if (!isFile(ordering)) {
      errors.push('build.asar.ordering нет файла на диске: ' + ordering);
    } else {
      const orderingSet = new Set();
      for (const entry of fs.readFileSync(orderingPath, 'utf8').split(/\r?\n/)) {
        const rel = entry.trim();
        if (!rel) continue;
        orderingSet.add(rel);
        if (!fs.existsSync(path.join(rootDir, rel))) {
          errors.push('asar ordering: записи нет на диске: ' + rel);
        } else if (!coveredByFiles(rel, patterns)) {
          // HE05-230: ordering не воскрешает файл вне build.files.
          errors.push('asar ordering: запись не покрыта build.files: ' + rel);
        }
      }
      // DH1519-JD11: ordering полон против поставляемых модулей.
      const listed = patterns.filter(
        (f) => !f.startsWith('!') && !/[*?{[]/.test(f) && /\.(js|json)$/.test(f),
      );
      let rendererFiles = [];
      try {
        rendererFiles = fs
          .readdirSync(path.join(rootDir, 'renderer'), { withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => 'renderer/' + e.name);
      } catch {
        rendererFiles = [];
      }
      const missingOrdering = [...new Set([...listed, ...rendererFiles])].filter(
        (f) => !orderingSet.has(f),
      );
      if (missingOrdering.length)
        errors.push('asar ordering неполон, вне списка: ' + missingOrdering.join(', '));
    }
  }
  const asarUnpack = Array.isArray(build.asarUnpack) ? build.asarUnpack : [];
  if (build.asarUnpack != null && !Array.isArray(build.asarUnpack)) {
    errors.push('build.asarUnpack не массив — распаковка не проверена');
  }
  for (const pattern of asarUnpack) {
    if (typeof pattern !== 'string' || !pattern) {
      errors.push('build.asarUnpack запись не строка: ' + String(pattern));
      continue;
    }
    if (pattern.endsWith('/**/*')) {
      const dir = pattern.slice(0, -5);
      // HS05: не только package.json-прокси. Каталог обязан существовать,
      // и либо build.files покрывает дерево целиком (probe-файлы), либо
      // каждый реальный файл каталога покрыт явно.
      const dirAbs = path.join(rootDir, dir);
      if (!fs.existsSync(dirAbs) || !fs.statSync(dirAbs).isDirectory()) {
        errors.push('build.asarUnpack каталог нет на диске: ' + pattern);
        continue;
      }
      const probeCovered =
        coveredByFiles(dir + '/__pack_refs_probe__.js', patterns) &&
        coveredByFiles(dir + '/sub/__pack_refs_probe__.js', patterns);
      if (!probeCovered) {
        const uncovered = [];
        const walk = (d, rel) => {
          for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const r = rel + '/' + e.name;
            if (e.isDirectory()) walk(path.join(d, e.name), r);
            else if (e.isFile() && !coveredByFiles(r, patterns)) uncovered.push(r);
          }
        };
        walk(dirAbs, dir);
        if (uncovered.length)
          errors.push(
            'build.asarUnpack не покрыт build.files: ' +
              pattern +
              ' (не покрыто файлов: ' +
              uncovered.length +
              ', напр. ' +
              uncovered[0] +
              ')',
          );
      }
    } else if (pattern.startsWith('*.')) {
      const ext = pattern.slice(1);
      // HS04: negation-паттерн (!**/*.node) не «покрывает» asarUnpack.
      const pats = Array.isArray(patterns) ? patterns : [];
      if (
        !pats.some((pat) => typeof pat === 'string' && !pat.startsWith('!') && pat.endsWith(ext))
      ) {
        errors.push('build.asarUnpack без поставляемых файлов: ' + pattern);
      }
    } else if (!coveredByFiles(pattern, patterns)) {
      errors.push('build.asarUnpack не покрыт build.files: ' + pattern);
    }
  }
}

/* DH1146D16-ZCC01 диалект minimatch electron-builder целиком:
   extglob @ ? * + !(...), brace-диапазоны {1..3}/{a..z} с padding,
   POSIX-классы [[:alpha:]], {x} без запятой — литерал, \escape.
   Самодостаточно: pack-refs копируется в FAKE-дерево без node_modules. */
function braceRangeZCC(content) {
  const num = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/.exec(content);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[2]);
    let step = num[3] != null ? Math.abs(Number(num[3])) : 1;
    if (!step) step = 1;
    if (Math.abs(b - a) / step > 1000) return null;
    const pad = Math.max(num[1].replace('-', '').length, num[2].replace('-', '').length);
    const padded = /^-?0\d/.test(num[1]) || /^-?0\d/.test(num[2]);
    const out = [];
    for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step) {
      const sign = v < 0 ? '-' : '';
      const digits = String(Math.abs(v));
      out.push(sign + (padded ? digits.padStart(pad, '0') : digits));
    }
    return out;
  }
  const chr = /^([a-zA-Z])\.\.([a-zA-Z])(?:\.\.(-?\d+))?$/.exec(content);
  if (chr) {
    const a = chr[1].charCodeAt(0);
    const b = chr[2].charCodeAt(0);
    let step = chr[3] != null ? Math.abs(Number(chr[3])) : 1;
    if (!step) step = 1;
    const out = [];
    for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step)
      out.push(String.fromCharCode(v));
    return out;
  }
  return null;
}
function expandBraces(glob) {
  // BF3 + DH1146D16-ZCC01: {a,b} альтернативы, {1..3} диапазон,
  // {x} без запятой/диапазона — литерал, как minimatch.
  if (typeof glob !== 'string') return [];
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '[') {
      const j = glob.indexOf(']', i + 1);
      if (j > i) {
        i = j;
        continue;
      }
    }
    if (c !== '{') continue;
    let depth = 0;
    let j = i;
    for (; j < glob.length; j++) {
      if (glob[j] === '\\') {
        j++;
        continue;
      }
      if (glob[j] === '{') depth++;
      else if (glob[j] === '}' && --depth === 0) break;
    }
    if (j >= glob.length) return [glob];
    const content = glob.slice(i + 1, j);
    const range = braceRangeZCC(content);
    let alts = range;
    if (!alts) {
      alts = [];
      let d = 0;
      let cur = '';
      for (const ch of content) {
        if (ch === '{') d++;
        else if (ch === '}') d--;
        if (ch === ',' && d === 0) {
          alts.push(cur);
          cur = '';
        } else cur += ch;
      }
      alts.push(cur);
      if (alts.length < 2) continue; // {x} литерал — ищем следующую скобку
    }
    const out = [];
    for (const alt of alts) out.push(...expandBraces(glob.slice(0, i) + alt + glob.slice(j + 1)));
    return out.slice(0, 4096);
  }
  return [glob];
}
// DH1519-JD03: одна семантика glob на checker/prepackage/packer —
// minimatch electron-builder: ** только целый сегмент, [классы], ?,
// каталог без glob = всё под ним, assets/**.png не уходит вглубь.
const POSIX_CLASS_ZCC = {
  alnum: 'a-zA-Z0-9',
  alpha: 'a-zA-Z',
  ascii: '\\x00-\\x7f',
  blank: ' \\t',
  cntrl: '\\x00-\\x1f\\x7f',
  digit: '0-9',
  graph: '!-~',
  lower: 'a-z',
  print: ' -~',
  punct: '!-/:-@\\[-`{-~',
  space: '\\s',
  upper: 'A-Z',
  word: 'a-zA-Z0-9_',
  xdigit: 'A-Fa-f0-9',
};
function splitAltsZCC(inner) {
  const alts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      cur += ch + inner[++i];
      continue;
    }
    if (ch === '[') {
      const j = inner.indexOf(']', i + 1);
      if (j > i) {
        cur += inner.slice(i, j + 1);
        i = j;
        continue;
      }
    }
    if (ch === '(' || ch === '{') depth++;
    else if (ch === ')' || ch === '}') depth--;
    if (ch === '|' && depth === 0) {
      alts.push(cur);
      cur = '';
    } else cur += ch;
  }
  alts.push(cur);
  return alts;
}
function segmentSourceZCC(seg) {
  let re = '';
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === '\\' && i + 1 < seg.length) {
      re += seg[++i].replace(/[.+^${}()|[\]\\*?]/g, '\\$&'); /* DH1146D16-ZCC01 */
      continue;
    }
    if ('@?*+!'.includes(c) && seg[i + 1] === '(') {
      let depth = 0;
      let j = i + 1;
      for (; j < seg.length; j++) {
        if (seg[j] === '\\') {
          j++;
          continue;
        }
        if (seg[j] === '[') {
          const k = seg.indexOf(']', j + 1);
          if (k > j) {
            j = k;
            continue;
          }
        }
        if (seg[j] === '(') depth++;
        else if (seg[j] === ')' && --depth === 0) break;
      }
      if (j < seg.length) {
        const alts = splitAltsZCC(seg.slice(i + 2, j))
          .map(segmentSourceZCC)
          .join('|');
        if (c === '@') re += '(?:' + alts + ')';
        else if (c === '?') re += '(?:' + alts + ')?';
        else if (c === '*') re += '(?:' + alts + ')*';
        else if (c === '+') re += '(?:' + alts + ')+';
        else {
          // !(alts)rest: середина — не одна из альтернатив целиком.
          const rest = segmentSourceZCC(seg.slice(j + 1));
          re += '(?!(?:' + alts + ')(?:' + rest + ')$)[^/]*?(?:' + rest + ')';
          return re;
        }
        i = j;
        continue;
      }
    }
    if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else if (c === '[') {
      let j = i + 1;
      if (seg[j] === '!' || seg[j] === '^') j++;
      if (seg[j] === ']') j++;
      while (j < seg.length && !(seg[j] === ']' && seg[j - 1] !== '[')) {
        if (seg[j] === '[' && seg[j + 1] === ':') {
          const k = seg.indexOf(':]', j + 2);
          if (k > j) {
            j = k + 2;
            continue;
          }
        }
        j++;
      }
      if (j >= seg.length) re += '\\[';
      else {
        let cls = seg.slice(i + 1, j);
        let neg = '';
        if (cls.startsWith('!') || cls.startsWith('^')) {
          neg = '^';
          cls = cls.slice(1);
        }
        cls = cls.replace(/\[:([a-z]+):\]/g, (m, name) => POSIX_CLASS_ZCC[name] || m);
        re += '[' + neg + cls.replace(/\\/g, '\\\\') + ']';
        i = j;
      }
    } else re += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return re;
}
function segmentToRegExp(seg) {
  return new RegExp('^' + segmentSourceZCC(seg) + '$');
}
function globMatch(glob, cand) {
  const g = String(glob).split('/');
  const c = String(cand).split('/');
  const memo = new Map();
  const match = (gi, ci) => {
    const key = gi + ':' + ci;
    if (memo.has(key)) return memo.get(key);
    let result;
    if (gi === g.length) result = ci === c.length;
    else if (g[gi] === '**') result = match(gi + 1, ci) || (ci < c.length && match(gi, ci + 1));
    else if (ci >= c.length) result = false;
    else result = segmentToRegExp(g[gi]).test(c[ci]) && match(gi + 1, ci + 1);
    memo.set(key, result);
    return result;
  };
  return match(0, 0);
}
function globToRegExp(glob) {
  if (typeof glob !== 'string') return /$^/;
  const parts = glob
    .split('/')
    .map((seg) => (seg === '**' ? '(?:[^/]+/)*[^/]*' : segmentToRegExp(seg).source.slice(1, -1)));
  return new RegExp('^' + parts.join('/') + '$');
}
function patternMatches(rel, pattern) {
  if (typeof rel !== 'string' || typeof pattern !== 'string') return false;
  // Фаза 47 фронт A (buyer #36): rel с Windows-разделителями
  // (renderer\index.html) не совпадал ни с одним posix-паттерном
  // build.files — нормализуем rel так же, как паттерн ниже.
  rel = rel.replace(/\\/g, '/');
  for (const raw of expandBraces(pattern)) {
    // Зеркало normalizePattern builder-а целиком:
    // backslash -> '/', posix.normalize (//, ./, sub/../ схлопываются).
    const expanded = path.posix.normalize(raw.replace(/\\/g, '/').replace(/^\.\//, '')); // DH1446D16-ZEG02
    if (globMatch(expanded, rel)) return true;
    if (expanded.endsWith('/**/*') || expanded.endsWith('/**')) {
      const dir = expanded.replace(/\/\*\*(?:\/\*)?$/, '');
      if (!/[*?{[(@+!]/.test(dir) && rel === dir) return true; /* DH1146D16-ZCC01 */
    }
    // П28KI28-KQ04: builder добавляет /**/* только паттерну БЕЗ точки
    // вообще (fileMatcher computeParsedPatterns: !pattern.includes('.')),
    // а не «без расширения в конце»: 'my.dir/sub' детей не покрывает.
    if (!/[*?{[(@+!]/.test(expanded) && !expanded.includes('.')) {
      /* DH1146D16-ZCC01 */
      if (rel === expanded || rel.startsWith(expanded + '/')) return true;
    }
  }
  return false;
}
// П28KI28-KQ03: appended-исключения electron-builder (getMainFileMatchers
// пушит их ПОСЛЕ пользовательских паттернов, переопределить нельзя):
// excludedNames/excludedExts (+pdb без includePdb), ._*,
// electron-builder.{yaml,yml,json,json5,toml,ts} — на любой глубине;
// .yarn{,/**/*}, .editorconfig, .yarnrc.yml — только корень.
// Список зеркалит app-builder-lib/out/fileMatcher.js установленной версии.
const BUILDER_EXCLUDED_NAMES = new Set(
  (
    '.git,.hg,.svn,CVS,RCS,SCCS,__pycache__,.DS_Store,thumbs.db,.gitignore,' +
    '.gitkeep,.gitattributes,.npmignore,.idea,.vs,.flowconfig,.jshintrc,' +
    '.eslintrc,.circleci,.yarn-integrity,.yarn-metadata.json,yarn-error.log,' +
    'yarn.lock,package-lock.json,npm-debug.log,pnpm-lock.yaml,bun.lock,' +
    'bun.lockb,appveyor.yml,.travis.yml,circle.yml,.nyc_output,.husky,' +
    '.github,electron-builder.env'
  ).split(','),
);
const BUILDER_EXCLUDED_EXTS = (
  'iml,hprof,orig,pyc,pyo,rbc,swp,csproj,sln,suo,xproj,cc,d.ts,mk,a,o,obj,' + 'forge-meta,pdb'
).split(',');
function builderExcluded(rel) {
  if (typeof rel !== 'string' || !rel) return false;
  rel = rel.replace(/\\/g, '/'); // Фаза 47 фронт A: Windows-rel как posix
  const base = rel.split('/').pop();
  if (BUILDER_EXCLUDED_NAMES.has(base)) return true;
  if (base.startsWith('._')) return true;
  if (/^electron-builder\.(?:yaml|yml|json|json5|toml|ts)$/.test(base)) return true;
  if (BUILDER_EXCLUDED_EXTS.some((ext) => base.endsWith('.' + ext))) return true;
  if (rel === '.yarn' || rel.startsWith('.yarn/')) return true;
  if (rel === '.editorconfig' || rel === '.yarnrc.yml') return true;
  return false;
}
function coveredByFiles(rel, patterns) {
  // ПКАНАЛ230: '!'-исключения учитываются, порядок важен (последний
  // совпавший паттерн решает, как в electron-builder).
  if (typeof rel !== 'string' || !Array.isArray(patterns)) return false;
  let covered = false;
  for (const pattern of patterns) {
    if (typeof pattern !== 'string') continue;
    if (pattern.startsWith('!') && pattern.slice(1).includes('!(')) {
      covered = false; // DH1446D16-ZEG01 двойное отрицание !(...) в исключении — неподдерживаемая форма, fail-closed поименно через непокрытый файл
    } else if (pattern.startsWith('!')) {
      if (patternMatches(rel, pattern.slice(1))) covered = false;
    } else if (patternMatches(rel, pattern)) {
      covered = true;
    }
  }
  // П28KI28-KQ03: appended-исключения builder решают последними —
  // checker не обещает файл, который в пакет не поедет.
  if (covered && builderExcluded(rel)) return false;
  return covered;
}
module.exports = {
  entryKind,
  checkHtmlCssRefs,
  checkBuildConfig,
  coveredByFiles,
  builderExcluded,
  globToRegExp,
  expandBraces,
  patternMatches,
};
