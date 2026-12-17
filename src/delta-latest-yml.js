// delta-latest-yml.js — вынесено из delta-blockmap.js (ratchet ≤600): URL blockmap из URL установщика и разбор latest.yml канала. Фабрика с
const { formatBytes, unquoteYaml, splitFlow, flowTopBlockLines } =
  require('./delta-blockmap-core230.js');
function createLatestYml(deps) {
  if (!deps || (typeof deps !== 'object' && typeof deps !== 'function')) deps = {}; // DH0206D17-ZLY06 функция-носитель, как GK05
  const { deltaError, coerceSize, isPlausibleSha512, noteSwallowedSafe } = deps;
  // URL blockmap выводится из files[].url: установщик и blockmap лежат рядом ассетами одного релиза GitHub, канал latest.yml при этом читается
  function blockMapUrlFor(installerUrl) {
    let u;
    try {
      u = new URL(String(installerUrl));
    } catch {
      // AE4b: сырой URL в ошибку не кладём — в нём могут быть credentials, а ошибки попадают в логи/отчёты.
      throw deltaError('bad-url', 'некорректный URL установщика');
    }
    // ПДБЛОК230: только https (http — лишь loopback тестового фида, сеть всё равно отрежет http без allowHttp); file:// и прочие
    const hostNorm = u.hostname; // ПDH2254D16-ZKA10 localhost. трактуется как в validateDeltaOpts/isCacheDownloadUrl: не loopback, мёртвой ветки нет
    const loopback =
      u.protocol === 'http:' &&
      (hostNorm === '127.0.0.1' || hostNorm === 'localhost' || hostNorm === '[::1]');
    if (u.protocol !== 'https:' && !loopback) {
      throw deltaError('bad-url', 'нужен https URL установщика');
    }
    // AE4c: blockmap выводится только из .exe установщика; корень сайта раньше давал 'https://example.com/.blockmap'.
    let decodedPath = u.pathname;
    try {
      decodedPath = decodeURIComponent(u.pathname);
    } catch (_e) {
      noteSwallowedSafe(_e);
    }
    if (!/\.exe$/i.test(decodedPath)) {
      throw deltaError('bad-url', 'URL установщика должен оканчиваться на .exe');
    }
    // FS20-230: '/.exe' — пустое имя файла, не установщик.
    const stem = decodedPath.split('/').pop().slice(0, -4);
    if (!stem || /^\.+$/.test(stem)) {
      throw deltaError('bad-url', 'URL установщика должен называть файл .exe');
    }
    u.username = '';
    u.password = '';
    // Query/hash установщика (подписанный токен чужого файла) в URL blockmap не тащим: с ним CDN отдаёт 403/404 и дельта мертва.
    u.search = '';
    u.hash = '';
    u.pathname = u.pathname + '.blockmap';
    return u.toString();
  }

  // Разбор latest.yml канала: только поля, нужные дельте и сверке с подписанным каналом. Первый files[] — установщик.
  function stripYamlComment(line) {
    // AE3b: YAML-комментарий — '#' в начале или после пробела, вне кавычек. '#' внутри URL (fragment) комментарием не является.
    let quote = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote) {
        if (quote === '"' && ch === '\\') i++;
        else if (ch === quote) {
          if (quote === "'" && line[i + 1] === "'") i++;
          else quote = null;
        }
      } else if (ch === "'" || ch === '"') {
        let j = i - 1;
        while (j >= 0 && (line[j] === ' ' || line[j] === '\t')) j--;
        if (j < 0 || line[j] === ':' || line[j] === '-') quote = ch;
      } else if (ch === '#' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
        return line.slice(0, i).replace(/\s+$/, '');
      }
    }
    return line;
  }

  function parseLatestYml(text) {
    let raw;
    try {
      raw = String(text || '').replace(/^\uFEFF/, '');
    } catch (_e) {
      noteSwallowedSafe(_e); // KR06-230: toString-throw — null-поля
      return {
        version: null,
        url: null,
        sha512: null,
        size: null,
        blockMapSize: null,
        stagingPercentage: null,
        path: null,
      };
    }
    if (raw.length > 65536)
      return {
        version: null,
        url: null,
        sha512: null,
        size: null,
        blockMapSize: null,
        stagingPercentage: null,
        path: null,
      }; /* кап тела канала как у воркера загрузки, разбор сверх капа не начинается */
    // FS21-230: CR — разделитель строк YAML. GS12-230: табы расширяем до minIndent (staging-stop tab-документа виден), но П29OR29-OR08: таб
    // в отступе js-yaml отвергает — доверенным полям ниже не верим.
    const tabIndent = raw
      .split(/\r\n|\r|\n/)
      .some((l) => /^[ ]*\t[ ]*(?:-\s*)?["']?[A-Za-z]/.test(l));
    let lines = raw
      .split(/\r\n|\r|\n/)
      .map((l) => l.replace(/^[\t ]+/, (ws) => ws.replace(/\t/g, '  ')));
    // FS06-230: весь документ с общим отступом — валидный YAML; срезаем общий минимальный отступ (комментарии/--- не в счёт).
    let minIndent = Infinity;
    for (const l of lines) {
      if (
        !l.trim() ||
        /^\s*#/.test(l) ||
        /^\s*(---|\.\.\.)\s*$/.test(l) ||
        /^%[A-Za-z]/.test(l.trim())
      )
        continue; // П28LK28-LN03: директивы %YAML отступ не задают
      minIndent = Math.min(minIndent, l.match(/^ */)[0].length);
    }
    if (minIndent > 0 && minIndent !== Infinity)
      lines = lines.map((l) => l.slice(Math.min(minIndent, l.match(/^ */)[0].length)));
    // П29OR29-OR01: dq-ключ с YAML-escape ("versi\U0000006fn") — тот же ключ, что читает js-yaml: декодируем ключ в plain до разбора
    // (block, explicit и flow формы), значения не трогаем.
    const dqKey = (_m, pre, rawKey, colon) => {
      const d = unquoteYaml('"' + rawKey + '"');
      return /^[A-Za-z][A-Za-z0-9_-]*$/.test(d) ? pre + d + colon : _m;
    };
    lines = lines.map((l) =>
      l
        .replace(/^(\s*(?:-\s+|\?\s+)?(?:(?:!!?\S+|&\S+)\s+){0,2})"((?:[^"\\]|\\.)*)"(\s*:)/, dqKey)
        .replace(/([{,]\s*(?:(?:!!?\S+|&\S+)\s+){0,2})"((?:[^"\\]|\\.)*)"(\s*:)/g, dqKey),
    );
    const nbspStagingZJZ =
      /(?:^|[{,])[ \t]*(?:(?:!!?\S+|&\S+)[ \t]+){0,2}['"]?stagingPercentage['"]?(?:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+:|[ \t]*:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]|[ \t]*:[ \t]+(?:!!?\S+|&\S+)[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF])|^[ \t]*[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+['"]?stagingPercentage|^[ \t]*\?(?:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+|[ \t]+(?:!!?\S+|&\S+)[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+)['"]?stagingPercentage|(?:^|[{,])[ \t]*<<(?:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+:|[ \t]*:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF])|^[ \t]*\"[^\"]*staging[^\"]*\"[ \t]*:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]/m.test(
        lines.join('\n'),
      ); /* DH2246D16-ZJZ05 NBSP-разделитель staging: паритет гейта/js-yaml, staging не изобретается */
    const out = {
      version: null,
      url: null,
      sha512: null,
      size: null,
      blockMapSize: null,
      stagingPercentage: null,
      path: null,
    };
    let inFiles = false;
    let filesSeen = false;
    let dupTopKey = false; // П29QZ29-QZ05 дубль files/sha512 — документ битый
    let dupEntryKey = false; /* DH1426D16-ZDZ03 дубль ключа записи files[] — тот же битый документ */
    let entry = null; // текущая запись files[]
    let firstEntry = null;
    const allEntries = []; // DH2144-S06: все записи files[] для выбора по арке
    let entryCount = 0;
    let entryIndent = null; // FS04-230: отступ полей записи; глубже — вложенное
    let dashIndent = null;
    let entryPoisoned = false; // GS13-230: Franken-merge после вложенного dash
    let expectBlock = false; // последнее поле пустое — ждём вложенный блок
    let topSha = null;
    let pendingBlock = null; // FS09-230: block scalar (>-, |, ...)
    let pendingFlow = null; // JM09-230: {parts, scan} — инкрементно, не O(n^2)
    const topSeen = new Set();
    const anchors = new Map(); // FS08-230: &anchor / *alias

    // Скаляр с anchor/tag/alias: '&v 2.3.0' — значение 2.3.0, не '&v 2.3.0'.
    const scalarValue = (value) => {
      let v = String(value == null ? '' : value).trim();
      let anchor = null;
      for (;;) {
        let m = v.match(/^&([^\s[\]{},]+)(?:\s+(.*))?$/s);
        if (m) {
          anchor = m[1];
          v = (m[2] || '').trim();
          continue;
        }
        m = v.match(/^(!\S+)\s+(.*)$/s);
        if (m) {
          // KN06a-230: неизвестный тег (!evil) — поле null.
          if (!/^!!(str|int|float|bool|null|seq|map|set|omap|pairs|timestamp|binary)$/.test(m[1]))
            return '';
          v = m[2].trim();
          continue;
        }
        break;
      }
      const alias = v.match(/^\*([^\s[\]{},]+)$/);
      const resolved = alias
        ? anchors.has(alias[1])
          ? anchors.get(alias[1])
          : ''
        : unquoteYaml(v);
      if (anchor) anchors.set(anchor, resolved);
      return resolved;
    };
    const blockHead = (value) => {
      const v = String(value || '')
        .trim()
        .replace(/^&[^\s[\]{},]+\s+/, '')
        .replace(/^!(?:![A-Za-z][\w-]*|[^\s]+)\s+/, '');
      const m = v.match(/^([>|])([+-]?)(\d?)\s*$/) || v.match(/^([>|])(\d)([+-]?)\s*$/);
      return m ? { style: m[1], chomp: m[2] === '+' || m[2] === '-' ? m[2] : m[3] || '' } : null;
    };
    // Значение поля: обычный скаляр сразу, block scalar — сбором строк.
    const handleValue = (value, indent, set) => {
      const head = blockHead(value);
      if (!head) {
        set(scalarValue(value));
        return;
      }
      const anchorMatch = String(value)
        .trim()
        .match(/^&([^\s[\]{},]+)\s+/);
      pendingBlock = {
        indent: indent,
        style: head.style,
        chomp: head.chomp,
        lines: [],
        contentIndent: null,
        set: (txt) => {
          if (anchorMatch) anchors.set(anchorMatch[1], txt);
          set(txt);
        },
      };
    };
    const finalizeBlock = () => {
      if (!pendingBlock) return;
      const b = pendingBlock;
      pendingBlock = null;
      const body = b.lines.slice();
      while (body.length && body[body.length - 1] === '' && b.chomp !== '+') body.pop();
      let txt;
      if (b.style === '|') txt = body.join('\n');
      else {
        // Folded: одиночные переводы — пробелы, пустая строка — перевод.
        txt = '';
        body.forEach((l, i) => {
          if (i === 0) txt = l;
          else if (l === '' || body[i - 1] === '') txt += '\n' + l;
          else txt += ' ' + l;
        });
      }
      b.set(b.chomp === '-' ? txt.replace(/\n+$/, '') : txt.trim());
    };

    const setEntryField = (target, key, value) => {
      if (!target) return;
      if (key === 'url') target.url = value || null;
      else if (key === 'sha512') target.sha512 = isPlausibleSha512(value) ? value : null;
      else if (key === 'size') target.size = coerceSize(value);
      else if (key === 'blockMapSize') target.blockMapSize = coerceSize(value);
    };
    // AE3c: первое вхождение поля побеждает, даже пустое/битое (FS02).
    const applyField = (key, value, indent) => {
      // DH1426D16-ZDZ03: повторный ключ записи (block и flow одним
      // путём) — js-yaml отвергает документ, первая пара не доверяется.
      if (entry && entry.seen.has(key)) dupEntryKey = true;
      if (!entry || entry.seen.has(key)) return;
      entry.seen.add(key);
      const target = entry;
      handleValue(value, indent, (v) => setEntryField(target, key, v));
    };
    const startEntry = () => {
      entryCount += 1;
      entry = { url: null, sha512: null, size: null, blockMapSize: null, seen: new Set() };
      entryIndent = null;
      entryPoisoned = false;
      expectBlock = false;
      if (entryCount === 1) firstEntry = entry;
      allEntries.push(entry);
    };
    // KR07b-230: merge-key '<<: *a' — поля anchor-карты; явные важнее (merge не помечает seen, явное поле позже перебивает).
    const applyMerge = (name) => {
      const a = entry && anchors.has(name) ? String(anchors.get(name)).trim() : '';
      if (!a.startsWith('{') || !a.endsWith('}')) return;
      for (const part of splitFlow(a.slice(1, -1))) {
        const kv = part.match(
          /^\s*['"]?([A-Za-z][A-Za-z0-9]*)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/s,
        );
        if (kv && !entry.seen.has(kv[1])) setEntryField(entry, kv[1], scalarValue(kv[2]));
      }
    };
    const applyFlowEntry = (inner) => {
      for (const part of splitFlow(inner)) {
        const merge = part.match(/^\s*<<\s*:\s+\*([^\s[\]{},]+)\s*$/);
        if (merge) {
          applyMerge(merge[1]);
          continue;
        }
        const kv = part.match(
          /^\s*['"]?([A-Za-z][A-Za-z0-9]*)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/s,
        );
        if (kv) applyField(kv[1], kv[2], entryIndent == null ? 0 : entryIndent);
      }
    };
    const applyFlowFiles = (flowText) => {
      const inner = flowText.trim().replace(/^\[/, '').replace(/\]$/, '');
      if (!inner.trim()) return;
      for (const item of splitFlow(inner)) {
        startEntry();
        const t = item.trim().replace(/^&[^\s[\]{},]+\s+/, '');
        if (t.startsWith('{') && t.endsWith('}')) applyFlowEntry(t.slice(1, -1));
      }
      entry = null;
      inFiles = false;
    };
    // GS15-230: 'bad' (несоответствие скобок) отличаем от 'open' (незакрытый flow на несколько строк): битый flow не отравляет
    const newFlowScan = () => ({ stack: [], quote: null, esc: false, bad: false, prev: '' });
    const scanFlow = (st, t) => {
      for (let i = 0; i < t.length && !st.bad; i++) {
        const ch = t[i];
        if (st.esc) st.esc = false;
        else if (st.quote) {
          if (st.quote === '"' && ch === '\\') st.esc = true;
          else if (ch === st.quote) st.quote = null;
        } else if ((ch === '"' || ch === "'") && (st.prev === '' || '[{,:-'.includes(st.prev)))
          st.quote = ch; // KN01-03-230: plain scalar с апострофом
        else if (ch === '[' || ch === '{') st.stack.push(ch);
        else if (ch === ']' || ch === '}') {
          if (st.stack.pop() !== (ch === ']' ? '[' : '{')) st.bad = true;
        }
        if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') st.prev = ch;
      }
      return st.bad ? 'bad' : st.stack.length || st.quote ? 'open' : 'ok';
    };
    const applyStaging = (value) => {
      if (nbspStagingZJZ) {
        topSeen.add('stagingPercentage');
        return;
      } /* DH2246D16-ZJZ05 */
      // DE05/DE06/FS10-230: битое первое значение отравляет поле, дубль — минимум. П28KA28-KL04: канон гейта OTA — целое 0..100, YAML-формы как js-yaml.
      const v = String(value == null ? '' : value).trim();
      let pct = NaN;
      if (/^[+-]?\d+$/.test(v)) pct = Number(v);
      else if (
        /^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) ||
        /^[+-]?\d+[eE][+-]?\d+$/.test(v)
      )
        pct = Number(v);
      else if (/^[+-]?0x[0-9a-fA-F]+$/.test(v)) pct = Number.parseInt(v, 16);
      else if (/^[+-]?0o[0-7]+$/.test(v))
        pct =
          Number.parseInt(v.slice(v[0] === '+' || v[0] === '-' ? 3 : 2), 8) *
          (v[0] === '-' ? -1 : 1);
      else if (/^[+-]?0b[01]+$/.test(v))
        pct =
          Number.parseInt(v.slice(v[0] === '+' || v[0] === '-' ? 3 : 2), 2) *
          (v[0] === '-' ? -1 : 1);
      const valid = Number.isInteger(pct) && pct >= 0 && pct <= 100;
      topSeen.add('stagingPercentage');
      // KN04/П28NG28-NG04: минимум валидных дублей; битый не глушит валидный stop после него.
      if (valid)
        out.stagingPercentage =
          out.stagingPercentage == null ? pct : Math.min(out.stagingPercentage, pct);
    };

    // DH1426D16-ZDZ02: якорь блочной коллекции (base: &b + карта,
    // x: &f + список) — flow-текст в реестре якорей, как flow-якорь:
    // top-level merge и files: *alias читают документ js-yaml целиком.
    const mergedTopSeen = new Set();
    // biome-ignore format: компактно (лимит строк модуля)
    const quoteFlowVal = (v) => /[,{}[\]]/.test(v) && !/^['"]/.test(v) ? "'" + v.replace(/'/g, "''") + "'" : v;
    const collectBlockAnchor = (fromIdx, name) => {
      const items = [];
      for (let j = fromIdx + 1; j < lines.length; j++) {
        const raw = stripYamlComment(lines[j]);
        if (!raw.trim()) continue;
        const ind = raw.match(/^ */)[0].length;
        if (ind === 0) break;
        items.push({ ind, text: raw.trim() });
      }
      if (!items.length) return;
      const minInd = Math.min(...items.map((x) => x.ind));
      // biome-ignore format: компактно (лимит строк модуля)
      const kvOf = (text) => text.match(/^['"]?([A-Za-z][A-Za-z0-9_-]*)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/);
      let flowText = null;
      if (/^-($|\s)/.test(items[0].text)) {
        const entries = [];
        let cur = null;
        for (const it of items) {
          if (it.ind === minInd && /^-($|\s)/.test(it.text)) {
            cur = [];
            entries.push(cur);
            const rest = it.text.replace(/^-\s*/, '');
            if (rest) cur.push(rest);
          } else if (cur) cur.push(it.text);
        }
        // biome-ignore format: компактно (лимит строк модуля)
        flowText = '[' + entries.map((parts) => { const kvs = parts.map(kvOf).filter(Boolean); return kvs.length && kvs.length === parts.length ? '{' + kvs.map((kv) => kv[1] + ': ' + quoteFlowVal(kv[2].trim())).join(', ') + '}' : quoteFlowVal(parts.join(' ')); }).join(', ') + ']';
      } else {
        const kvs = items
          .filter((it) => it.ind === minInd)
          .map((it) => kvOf(it.text))
          .filter(Boolean);
        if (kvs.length)
          flowText =
            '{' + kvs.map((kv) => kv[1] + ': ' + quoteFlowVal(kv[2].trim())).join(', ') + '}';
      }
      if (flowText) anchors.set(name, flowText);
    };
    const applyTopMerge = (names) => {
      for (const name of names) {
        const a = anchors.has(name) ? String(anchors.get(name)).trim() : '';
        if (!a.startsWith('{') || !a.endsWith('}')) continue;
        for (const part of splitFlow(a.slice(1, -1))) {
          const kv = part.match(
            /^\s*['"]?([A-Za-z][A-Za-z0-9]*)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/s,
          );
          if (!kv) continue;
          const key = kv[1];
          const value = kv[2].trim();
          if (key === 'stagingPercentage') {
            if (!topSeen.has(key)) applyStaging(scalarValue(value));
          } else if (key === 'files') {
            if (!filesSeen && value.startsWith('[')) {
              applyFlowFiles(value);
              filesSeen = true;
            }
          } else if (
            ['version', 'path', 'sha512'].includes(key) &&
            !topSeen.has(key) &&
            !mergedTopSeen.has(key)
          ) {
            mergedTopSeen.add(key); // явный ключ важнее merge в любом порядке
            const v = scalarValue(value) || null;
            if (key === 'version') out.version = v;
            else if (key === 'path') out.path = v;
            else topSha = v;
          }
        }
      }
    };
    // П28LK28-LN03: flow top-level — block-строки (delta-blockmap-core230).
    // DH1426D16-ZDZ01: false — flow-документ с содержанием после корня:
    // битый манифест, идентичность не доверяется (как multi-doc ниже).
    const flowLines = flowTopBlockLines(lines);
    let flowTailBad = flowLines === false;
    if (Array.isArray(flowLines)) lines = flowLines;
    // biome-ignore format: П28NG28-NG05 explicit-key '? key' / ': value' — тот же ключ, что читает js-yaml
    { const merged = []; for (let i = 0; i < lines.length; i++) { const m = lines[i].match(/^(\s*(?:-\s*)?)\?\s*['"]?(version|stagingPercentage|path|sha512|files|url|size|blockMapSize)['"]?\s*(?::(?:\s+|\s*$)((?:\S(?:.*\S)?)?))?\s*$/); const nx = m && m[3] == null && i + 1 < lines.length ? lines[i + 1].match(/^\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/) : null; if (m && (m[3] != null || nx)) { merged.push(m[1] + m[2] + ': ' + (m[3] != null ? m[3] : nx[1])); if (nx) i++; } else merged.push(lines[i]); } lines = merged; }
    let sawContent = false;
    let badDoc = flowTailBad; // DH1426D16-ZDZ01
    let endedDoc = false; /* ПDH0406D16-UR06: второй документ отравляет доверенные поля */
    let pendingDirective = false; // П28LK28-LN03: %YAML без '---' — битый документ
    let seenYamlDirective = false; // DH0206D17-ZLY04
    const tagHandles = new Set(); // DH0206D17-ZLY04
    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const rawLine = lines[lineIdx].replace(/^[\t ]+/, (ws) => ws.replace(/\t/g, '  '));
      if (pendingBlock) {
        if (!rawLine.trim()) {
          pendingBlock.lines.push('');
          continue;
        }
        const ind = rawLine.match(/^ */)[0].length;
        if (ind > pendingBlock.indent) {
          if (pendingBlock.contentIndent == null) pendingBlock.contentIndent = ind;
          pendingBlock.lines.push(rawLine.slice(Math.min(pendingBlock.contentIndent, ind)));
          continue;
        }
        finalizeBlock();
      }
      if (pendingFlow != null) {
        const chunk = '\n' + stripYamlComment(rawLine);
        pendingFlow.parts.push(chunk);
        const state = scanFlow(pendingFlow.scan, chunk); // JM09-230
        if (state !== 'open') {
          const done = pendingFlow.parts.join('');
          pendingFlow = null;
          if (state === 'ok') {
            if (!filesSeen) applyFlowFiles(done);
            filesSeen = true;
          }
        }
        continue;
      }
      const line = stripYamlComment(rawLine);
      if (!line.trim()) continue;
      if (/^%/.test(line.trim())) {
        // П28LK28-LN03: директива валидна только до документа.
        // DH0206D17-ZLY04: битая директива (%YAML 9.9, дубль %YAML или
        // %TAG handle, лишние/недостающие аргументы, отступ) — документ
        // битый целиком, как у js-yaml electron-updater.
        badDoc = sawContent || endedDoc || /^[ \t]/.test(rawLine);
        const dm = line.trim().match(/^%([^\s]+)(?:[ \t]+(.*))?$/);
        if (!dm) badDoc = true;
        else {
          const args = (dm[2] || '')
            .trim()
            .split(/[ \t]+/)
            .filter(Boolean);
          if (dm[1] === 'YAML') {
            if (seenYamlDirective || args.length !== 1 || !/^1\.\d+$/.test(args[0])) badDoc = true;
            seenYamlDirective = true;
          } else if (dm[1] === 'TAG') {
            if (
              args.length !== 2 ||
              !/^!(?:[A-Za-z0-9_-]+!)?$/.test(args[0]) ||
              tagHandles.has(args[0])
            )
              badDoc = true;
            else tagHandles.add(args[0]);
          }
        }
        if (badDoc) break;
        pendingDirective = true;
        continue;
      }
      if (/^\s*---(?:\s|$)/.test(line)) {
        /* ПDH0406D16-UR06: второй документ js-yaml отвергает целиком. */
        badDoc = sawContent || endedDoc;
        if (badDoc) break;
        pendingDirective = false;
        if (!/^\s*---\s*$/.test(line)) sawContent = true;
        continue;
      }
      // DH0206D17-ZLY03: после '...' на той же строке допустим только
      // комментарий (он уже срезан stripYamlComment); мусор — битый doc.
      if (/^\.\.\./.test(line)) {
        if (!/^\.\.\.[ \t]*$/.test(line)) badDoc = true;
        endedDoc = true;
      } else if (/^\s+\.\.\.(?:\s|$)/.test(line)) endedDoc = true;
      else if (endedDoc || pendingDirective) badDoc = true;
      if (badDoc) break;
      if (endedDoc) continue;
      sawContent = true;
      const indent = line.match(/^ */)[0].length;
      // DH1426D16-ZDZ02: якорь блочной коллекции и top-level merge-key.
      if (indent === 0) {
        const anchorHead = line.match(
          /^['"]?[A-Za-z][\w-]*['"]?\s*:\s*(?:!!?\S+\s+)?&([^\s[\]{},]+)(?:\s+!!?\S+)?\s*$/,
        );
        if (anchorHead) collectBlockAnchor(lineIdx, anchorHead[1]);
        const mergeTop = line.match(/^<<\s*:\s+(.+)$/);
        if (mergeTop) {
          const names = [...mergeTop[1].matchAll(/\*([^\s[\]{},]+)/g)].map((x) => x[1]);
          if (names.length) applyTopMerge(names);
          else if (mergeTop[1].trim().startsWith('{')) {
            /* DH1906D16-ZHD01 inline merge-карта — тот же staging, что гейт/js-yaml */
            const inlineStaging = mergeTop[1].match(/['"]?stagingPercentage['"]?\s*:\s*([^,}]+)/);
            if (inlineStaging && !topSeen.has('stagingPercentage'))
              applyStaging(scalarValue(inlineStaging[1]));
          }
          continue;
        }
      }

      // files: / files: [{...}] / files: &anchor — только top-level.
      const filesMatch =
        indent === 0 ? line.match(/^['"]?files['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/) : null;
      if (filesMatch) {
        if (filesSeen) dupTopKey = true; // П29QZ29-QZ05 вторая секция files:
        topSeen.add('files'); /* DH1826D16-ZGK02 */
        // GS11-230: anchor/tag перед flow ('files: &a [...]', '!!seq [...]').
        let rest = filesMatch[1].trim().replace(/^&[^\s[\]{},]+\s+/, '');
        const tagMatch = rest.match(/^(!\S+)\s+/);
        if (tagMatch && !/^!!(seq|str)$/.test(tagMatch[1])) {
          filesSeen = true; // KN06a-230: неизвестный тег секции
          inFiles = false;
          entry = null;
          continue;
        }
        rest = rest.replace(/^!!(?:seq|str)\s+/, '').replace(/^&[^\s[\]{},]+\s+/, '');
        const filesAlias = rest.match(/^\*([^\s[\]{},]+)$/); // KR07a-230
        if (filesAlias) {
          const a = anchors.has(filesAlias[1]) ? String(anchors.get(filesAlias[1])).trim() : '';
          if (a.startsWith('[') && !filesSeen) applyFlowFiles(a);
          filesSeen = true;
          inFiles = false;
          entry = null;
          continue;
        }
        if (rest.startsWith('[')) {
          const scan = newFlowScan();
          const state = scanFlow(scan, rest);
          if (state === 'ok') {
            if (!filesSeen) applyFlowFiles(rest);
            filesSeen = true;
          } else if (state === 'open') pendingFlow = { parts: [rest], scan };
          // 'bad': секция битая, filesSeen не ставим (GS15-230).
          inFiles = false;
          entry = null;
        } else {
          // Дубликат секции files: — первая побеждает, вторая игнорируется.
          inFiles = !filesSeen && (rest === '' || /^&[^\s]+$/.test(rest));
          filesSeen = true;
          entry = null;
          dashIndent = null;
        }
        continue;
      }
      // FS01-230: indentless sequence ('- url' в колонке 0) остаётся в files; top-level ключ в колонке 0 секцию закрывает.
      if (inFiles && indent === 0 && !/^-\s/.test(line) && line !== '-') {
        inFiles = false;
        entry = null;
      }
      if (inFiles) {
        const dash = line.match(/^(\s*)-\s*(.*)$/);
        if (dash && (dashIndent == null || indent <= dashIndent)) {
          dashIndent = indent;
          startEntry();
          let rest = dash[2].trim();
          rest = rest.replace(/^&[^\s[\]{},]+\s+(?=\{)/, '');
          if (!rest) continue; // AE3a: голый '-' — новая запись
          if (rest.startsWith('{') && rest.endsWith('}')) {
            entryIndent = indent + 2;
            applyFlowEntry(rest.slice(1, -1)); // FA03/FS11-230
            continue;
          }
          const dashMerge = rest.match(/^<<\s*:\s+\*([^\s[\]{},]+)\s*$/);
          if (dashMerge) {
            entryIndent = indent + 2; // KR07b-230
            applyMerge(dashMerge[1]);
            continue;
          }
          const kv = rest.match(
            /^['"]?([A-Za-z][A-Za-z0-9]*)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/,
          );
          if (kv) {
            // FS02/FS03-230: пустое первое поле ('- url:', '- note:') всё равно начинает запись — второй файл не становится первым.
            entryIndent = line.indexOf(rest, indent + 1); // колонка ключа, с кавычкой если есть
            expectBlock = kv[2].trim() === '';
            applyField(kv[1], kv[2], entryIndent);
          }
          // Скалярная запись '- https://...' — запись без полей, не пропуск.
          continue;
        }
        if (dash && indent > dashIndent) {
          // GS13-230: вложенный список без пустого поля-родителя — Franken-merge: поля после него записи не доклеиваем.
          if (!expectBlock) entryPoisoned = true;
          continue;
        }
        const mergeLine = line.match(/^\s*<<\s*:\s+\*([^\s[\]{},]+)\s*$/);
        if (mergeLine && entry && !entryPoisoned) {
          if (entryIndent == null) entryIndent = indent;
          if (indent === entryIndent) applyMerge(mergeLine[1]); // KR07b-230
          continue;
        }
        const m = line.match(
          /^\s*['"]?([A-Za-z][A-Za-z0-9]*)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/,
        );
        if (m && entry) {
          if (entryIndent == null) entryIndent = indent;
          // FS04-230: глубже полей записи — вложенная карта (extra.sha512 не adopt-ится), мельче — не поле этой записи.
          if (indent === entryIndent && !entryPoisoned) {
            expectBlock = m[2].trim() === '';
            applyField(m[1], m[2], indent);
          }
        }
        continue;
      }
      if (indent !== 0) continue; // вложенное под чужим ключом — не top-level
      const top = line.match(
        // П26DQ-SS01: тег/якорь перед top-level ключом — тот же ключ.
        /^(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?(version|stagingPercentage|path|sha512)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/,
      );
      if (!top) {
        // IM05d-230: anchor на неизвестном ключе (x: &s 0) регистрируем, иначе stagingPercentage: *s терялся в null (fail-open).
        const unknown = line.match(
          /^(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?([A-Za-z][\w-]*)['"]?\s*:(?:\s+|\s*$)((?:\S(?:.*\S)?)?)\s*$/,
        );
        if (unknown) {
          if (topSeen.has(unknown[1]))
            dupTopKey = true; /* DH1826D16-ZGK02 дубль любого top-level ключа — битый документ, как js-yaml/web */
          else topSeen.add(unknown[1]);
          if (/^&[^\s[\]{},]+\s+\S/.test(unknown[2])) handleValue(unknown[2], 0, () => null);
        }
        continue;
      }
      const key = top[1];
      let topValue = top[2] || ''; // П28ND28-ND02: отступленный скаляр/продолжение — значение ключа
      // DH0206D17-ZLY05: тег !!int/!!float без скаляра на строке ключа +
      // plain-скаляр следующей строкой js-yaml отвергает целиком.
      const tagOnlyZLY = topValue
        .trim()
        .match(
          /^(?:(?:&[^\s[\]{},]+|!!(?:int|float))\s+){0,1}!!(?:int|float)(?:\s+&[^\s[\]{},]+)?$/,
        );
      // biome-ignore format: компактно (лимит строк модуля)
      if (!/^[[{>|'"]/.test(topValue.trim())) for (;;) { let j = lineIdx + 1; while (j < lines.length && !stripYamlComment(lines[j]).trim()) j++; if (j >= lines.length || !/^[ \t]/.test(lines[j])) break; lineIdx = j; const cont = stripYamlComment(lines[j]).trim(); topValue = topValue.trim() ? topValue + ' ' + cont : cont; }
      topValue = topValue.replace(/^[>|][+-]?\d?\s+(?=\S)/, ''); // block-заголовок следующей строки
      if (tagOnlyZLY) {
        const contZLY = topValue.trim().replace(/^(?:(?:&[^\s[\]{},]+|!!(?:int|float))\s+)+/, '');
        if (contZLY && !/^['">|]/.test(contZLY)) {
          badDoc = true; // ZLY05: идентичность не доверяется, как multi-doc
          topValue = '';
        }
      }
      if (key === 'stagingPercentage') {
        if (topSeen.has(key))
          dupTopKey = true; /* DH1826D16-ZGK02 дубль stagingPercentage — тот же битый документ (rollout-stop минимумом сохраняется) */
        // П28KA28-KL04: тег !!str/!!bool и т.п. делает значение не числом (гейт OTA — invalid); числом остаются !!int/!!float.
        const tagM = topValue
          .trim()
          .replace(/^(?:&[^\s[\]{},]+\s+)+/, '')
          .match(/^(!{1,2}[A-Za-z][A-Za-z0-9_-]*)\s+/);
        if (tagM && tagM[1] !== '!!int' && tagM[1] !== '!!float')
          handleValue(topValue, 0, () => applyStaging(''));
        else handleValue(topValue, 0, applyStaging);
      } else if (!topSeen.has(key)) {
        // DE20/DE21: пустое первое значение — seen, дубль не доклеивает.
        topSeen.add(key);
        handleValue(topValue, 0, (v) => {
          if (key === 'version') out.version = v || null;
          else if (key === 'path') out.path = v || null;
          else topSha = v || null;
        });
      } else {
        // П29OR29-OR08: дубль скалярного ключа js-yaml отвергает целиком — поле отравлено (null), а не first-wins чужая версия поверх ассета.
        dupTopKey = true; /* DH1826D16-ZGK02 дубль version/path/sha512 одинаково отравляет идентичность, как web */
        if (key === 'version') out.version = null;
        else if (key === 'path') out.path = null;
        else topSha = null;
      }
    }
    finalizeBlock();
    let entryShaSeen = false;
    // DH2144-S06 findFile; П28NG28-NG01/NG02: exe/арка по декодированному basename без query/fragment, битая %-кодировка — отказ.
    // biome-ignore format: компактно (лимит строк модуля)
    const urlBase = (url) => { try { return decodeURIComponent(String(url).split(/[?#]/)[0].split(/[\\/]/).pop() || '').split(/[\\/]/).pop(); } catch (_e) { noteSwallowedSafe(_e); return null; } };
    // biome-ignore format: компактно (лимит строк модуля)
    const exeEntries = allEntries.filter((e) => { const b = e.url && urlBase(e.url); return b ? /\.exe$/i.test(b) : !!e.url && /\.exe$/i.test(String(e.url).split(/[?#]/)[0]); });
    // CD-HB13/HO04-230: своя арка > нейтральный .exe; П28ND28-ND04: Setup важнее Portable.
    const archTokens = ['arm64', 'x64', 'ia32', 'armv7l', 'arm'];
    // biome-ignore format: компактно (лимит строк модуля)
    const archOf = (url) => { const b = urlBase(url); return b ? archTokens.find((t) => new RegExp('(^|[-_.])' + t + '([-_.]|$)').test(b.toLowerCase())) || null : 'invalid-encoding'; };
    const isSetup = (e) => /^BlitzStats-Setup-[^/]*\.[eE][xX][eE]$/.test(urlBase(e.url) || ''); // П28OR28-OR04
    // biome-ignore format: компактно (лимит строк модуля)
    const pick = (setupOnly) => exeEntries.find((e) => (!setupOnly || isSetup(e)) && archOf(e.url) === process.arch) || exeEntries.find((e) => (!setupOnly || isSetup(e)) && archOf(e.url) === null);
    const chosenEntry = pick(true) || pick(false) || (exeEntries.length ? null : firstEntry);
    if (chosenEntry) {
      out.url = chosenEntry.url;
      out.sha512 = chosenEntry.sha512;
      out.size = chosenEntry.size;
      out.blockMapSize = chosenEntry.blockMapSize;
      entryShaSeen = chosenEntry.seen.has('sha512');
    } else if (exeEntries.length) {
      out.path = null;
      entryShaSeen = true;
    } // П28NG28-NG03
    // П29QZ29-QZ05: дубль files/sha512 js-yaml отвергает целиком —
    // идентичность установщика из такого манифеста не доверяется.
    if (dupTopKey || dupEntryKey) {
      /* DH1426D16-ZDZ03 */
      out.version =
        out.path =
        out.url =
        out.sha512 =
        out.size =
        out.blockMapSize =
          null; /* DH2019D16-ZIF03 битый манифест не доверяется частично: version/path тоже null, staging-stop сохранён */
      return finishLatestYml(out, null, true);
    }
    // П29OR29-OR08: таб-отступ — документ невалиден для updater: доверенные поля null, stagingPercentage (rollout-stop) сохранён.
    /* ПDH0406D16-UR06: multi-doc — как таб-отступ. */
    if (tabIndent || badDoc) {
      out.version = out.url = out.sha512 = out.size = out.blockMapSize = out.path = null;
      return finishLatestYml(out, null, true);
    }
    return finishLatestYml(out, topSha, entryShaSeen);
  }

  function finishLatestYml(out, topSha, entryShaSeen) {
    // IM05b-230: version — только semver (v-префикс нормализуем); flow/block-мусор ([2,3,0], '2.3.0 evil') — null, не версия.
    if (out.version != null) {
      // JM18-230: строгий semver как isSafeVersion: без ведущих нулей (2.3.0-01), сегменты в safe-integer (20 цифр — не версия).
      const m =
        /^v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/.exec(
          String(out.version).trim(),
        );
      let v = m && m[1].length <= 64 ? m[1] : null;
      if (v) {
        // П28KI28-KQ07: build-метаданные (+build-01) отрезаются ДО prerelease-проверки: дефис и ведущие нули в них валидны
        // по semver, проверка ведущих нулей — только prerelease.
        const mainPart = v.split('+')[0];
        const core = mainPart.split('-')[0].split('.');
        const pre = mainPart.includes('-') ? mainPart.slice(mainPart.indexOf('-') + 1) : '';
        if (
          core.some((seg) => BigInt(seg) > 9007199254740991n) ||
          pre?.split('.').some((id) => /^0\d+$/.test(id))
        )
          v = null;
        /* DH0729D16-WS02: версия канала — грамматика установщика
           X.Y.Z[-(alpha|beta|rc).N] с капами 65535, как гейт exe. */
        const chanM =
          v &&
          /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(0|[1-9]\d*))?$/.exec(
            mainPart,
          ); /* DH1429D16-ZED01 грамматика установщика — по ядру без build-метаданных, версия канала не теряется */
        if (
          v &&
          (!chanM || [chanM[1], chanM[2], chanM[3], chanM[4] || '0'].some((n) => Number(n) > 65535))
        )
          v = null;
        if (v) v = mainPart; // ПDH2254D16-ZKA09 каноническая версия канала без +build: isSafeVersion/compareSafeVersions ту же строку принимают
      }
      out.version = v;
    }
    // IM05c-230: path обязан совпадать с basename(url); расхождение — path null (сигнал), url подписанного канала не трогаем.
    if (out.path && /[\\/]/.test(String(out.path))) out.path = null;
    if (out.path && out.url) {
      let urlBase = null;
      try {
        // П28NG28-NG06: относительный url — basename из строки
        urlBase = decodeURIComponent(String(out.url).split(/[?#]/)[0].split(/[\\/]/).pop() || '');
      } catch (_e) {
        noteSwallowedSafe(_e);
      }
      const pathBase = String(out.path).split(/[\\/]/).pop();
      if (!urlBase || pathBase !== urlBase) out.path = null;
    }
    // Top-level sha512 — только legacy-форма без sha512 в записи files[]; битый sha512 записи не «лечится» чужим значением из другой секции.
    if (!out.sha512 && !entryShaSeen && topSha) {
      out.sha512 = isPlausibleSha512(topSha) ? topSha : null;
    }
    return out;
  }
  return { blockMapUrlFor, parseLatestYml };
}
module.exports = Object.freeze({ createLatestYml, formatBytes }); // DH0206D17-ZLY07
