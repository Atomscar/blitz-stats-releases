'use strict';
/* П24AD234, QC 24 Dec 2026 07:09 CET (P3): класс «обращение к элементу
 * без определения» не был закреплён сторожем. В главном окне мертвы
 * были два обращения: точечное обновление времени последней ошибки
 * API искало элемент, который нигде не создаётся, а проверка и
 * сохранение ключа запасным поиском обращались к старому полю,
 * которого в приложении больше нет. Полный проход класса тем же
 * детектором по сайту нашёл ещё три мёртвых: запасной поиск кнопки
 * настроек и подписку на полосу скачивания обновления, которой на
 * сайте нет. Все пять веток убраны; сторож ниже полным проходом
 * держит класс в обоих деревьях.
 *
 * Определения элемента: id="x" в разметке и шаблонах, присваивание
 * el.id = 'x', setAttribute('id', 'x'), создание кнопки общим
 * помощником addButton(parent, 'x', ...) и динамический префикс
 * id="префикс${...}" / el.id = 'префикс' + ... (покрывает обращения
 * с этим префиксом, например панели настроек).
 * Обращения: getElementById('x'), querySelector(All)('#x'),
 * помощник $('x'), val('x'), markFieldOk/Error('x', 'y'),
 * activateKey('x', 'y', 'z'), bindRecentChips('x', 'y'), карта
 * ENTER_SEARCH_MAP, связи for=/aria-controls/labelledby/describedby
 * и якорь href="#x". Комментарии не считаются ни определением, ни
 * обращением.
 *
 * Честные границы: динамические обращения getElementById(переменная)
 * текстовый сканер не доказывает — их аргументы-строки ловятся
 * формами помощников выше, остальные остаются вне сторожа;
 * внедрённые пробы главного процесса (main.js) намеренно проверяют
 * отсутствие старых идентификаторов и в проход не входят, как и
 * сгенерированные страницы сайта (seo/, tanks/, dist/, *.min.js —
 * копии сборки, источник считается вместо них) и воркеры без DOM. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ID = '[A-Za-z][\\w-]*';
const DEF_RES = [
  [new RegExp(`\\bid\\s*=\\s*(["'])(${ID})\\1`, 'g'), 2],
  [new RegExp(`\\.id\\s*=\\s*(["'])(${ID})\\1(?!\\s*\\+)`, 'g'), 2],
  [new RegExp(`setAttribute\\(\\s*(["'])id\\1\\s*,\\s*(["'])(${ID})\\2`, 'g'), 3],
  [new RegExp(`addButton\\([^,]+,\\s*(["'])(${ID})\\1`, 'g'), 2],
];
const DYN_DEF_RES = [
  new RegExp(`\\bid\\s*=\\s*(["'])(${ID})\\$\\{`, 'g'),
  new RegExp(`\\.id\\s*=\\s*(["'])(${ID})\\1\\s*\\+`, 'g'),
];
const REF_RES = [
  ['getElementById', new RegExp(`getElementById\\(\\s*(["'])(${ID})\\1\\s*\\)`, 'g'), [2]],
  ['querySelector', new RegExp(`querySelector(?:All)?\\(\\s*(["'])#(${ID})`, 'g'), [2]],
  ['$', new RegExp(`(?<![\\w$.])\\$\\(\\s*(["'])(${ID})\\1\\s*\\)`, 'g'), [2]],
  ['val', new RegExp(`(?<![\\w$.])val\\(\\s*(["'])(${ID})\\1\\s*\\)`, 'g'), [2]],
  [
    'markField',
    new RegExp(`markField(?:Ok|Error)\\(\\s*(["'])(${ID})\\1\\s*,\\s*(["'])(${ID})\\3`, 'g'),
    [2, 4],
  ],
  [
    'activateKey',
    new RegExp(
      `activateKey\\(\\s*(["'])(${ID})\\1\\s*,\\s*(["'])(${ID})\\3\\s*,\\s*(["'])(${ID})\\5`,
      'g',
    ),
    [2, 4, 6],
  ],
  [
    'bindRecentChips',
    new RegExp(`bindRecentChips\\(\\s*(["'])(${ID})\\1\\s*,\\s*(["'])(${ID})\\3`, 'g'),
    [2, 4],
  ],
  ['for', new RegExp(`\\bfor\\s*=\\s*(["'])(${ID})\\1`, 'g'), [2]],
  ['href', new RegExp(`href\\s*=\\s*(["'])#(${ID})\\1`, 'g'), [2]],
];

function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
}

function scanSources(sources) {
  const defs = new Set();
  const dynPrefixes = new Set();
  const refs = new Map();
  const addRef = (rel, kind, id) => {
    if (!refs.has(id)) refs.set(id, []);
    refs.get(id).push(`${rel}|${kind}|${id}`);
  };
  for (const { rel, text: raw } of sources) {
    const text = stripComments(raw);
    for (const [re, group] of DEF_RES) for (const m of text.matchAll(re)) defs.add(m[group]);
    for (const re of DYN_DEF_RES) for (const m of text.matchAll(re)) dynPrefixes.add(m[2]);
    for (const [kind, re, groups] of REF_RES)
      for (const m of text.matchAll(re)) for (const g of groups) addRef(rel, kind, m[g]);
    const aria = new RegExp(
      `aria-(?:controls|labelledby|describedby)\\s*=\\s*(["'])(${ID}(?: ${ID})*)\\1`,
      'g',
    );
    for (const m of text.matchAll(aria)) for (const id of m[2].split(' ')) addRef(rel, 'aria', id);
    const enterMap = /ENTER_SEARCH_MAP\s*=\s*\{([^}]*)\}/.exec(text);
    if (enterMap) {
      for (const m of enterMap[1].matchAll(/'([^']*)'\s*:\s*'([^']*)'/g)) {
        addRef(rel, 'enterMapKey', m[1]);
        const target = m[2].replace(/^@/, '');
        if (target) addRef(rel, 'enterMapTarget', target);
      }
    }
  }
  const missing = [];
  for (const [id, places] of refs) {
    if (defs.has(id)) continue;
    if ([...dynPrefixes].some((prefix) => id.startsWith(prefix))) continue;
    missing.push(...places);
  }
  return { defs, dynPrefixes, refs, missing: missing.sort() };
}

function readSources(root, rels) {
  return rels.map((rel) => ({ rel, text: fs.readFileSync(path.join(root, rel), 'utf8') }));
}

function exeSources() {
  const root = path.join(__dirname, '..');
  const renderer = fs
    .readdirSync(path.join(root, 'renderer'))
    .filter((name) => /\.(js|html)$/.test(name))
    .sort()
    .map((name) => `renderer/${name}`);
  return readSources(root, [...renderer, 'obs-overlay.js']);
}

function webSources(webRoot) {
  const rels = [];
  for (const dir of ['.', 'assets']) {
    for (const name of fs.readdirSync(path.join(webRoot, dir)).sort()) {
      if (!/\.(js|html)$/.test(name) || name.includes('.min.')) continue;
      rels.push(dir === '.' ? name : `${dir}/${name}`);
    }
  }
  return readSources(webRoot, rels);
}

test('П24AD234: каждое обращение к элементу в приложении имеет определение', (t) => {
  const found = scanSources(exeSources());
  t.diagnostic(
    `приложение: определений ${found.defs.size}, обращений уникальных ${found.refs.size}`,
  );
  assert.ok(found.defs.size >= 500, `определений подозрительно мало: ${found.defs.size}`);
  assert.ok(found.refs.size >= 400, `обращений подозрительно мало: ${found.refs.size}`);
  assert.deepEqual(
    found.missing,
    [],
    `обращения к элементам без определения поименно: ${found.missing.join('; ')}`,
  );
});

test('П24AD234: каждое обращение к элементу на сайте имеет определение', (t) => {
  const exeRoot = path.join(__dirname, '..');
  const webRoot = [
    path.join(exeRoot, '..', '..', 'blitz-stats-web'),
    path.join(exeRoot, '..', '..', '..', 'blitz-stats-web'),
  ].find((dir) => fs.existsSync(path.join(dir, 'web-blitz.js')));
  if (!webRoot) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const found = scanSources(webSources(webRoot));
  t.diagnostic(`сайт: определений ${found.defs.size}, обращений уникальных ${found.refs.size}`);
  assert.ok(found.defs.size >= 380, `определений подозрительно мало: ${found.defs.size}`);
  assert.ok(found.refs.size >= 300, `обращений подозрительно мало: ${found.refs.size}`);
  assert.deepEqual(
    found.missing,
    [],
    `обращения к элементам без определения поименно: ${found.missing.join('; ')}`,
  );
});

test('П24AD234 seeded: мёртвое обращение каждой формы краснит поименно', () => {
  const src = [
    "document.getElementById('deadById');",
    "document.querySelector('#deadBySelector');",
    "$('deadByDollar'); val('deadByVal');",
    "markFieldOk('deadField', 'deadMsg', 'x');",
    "activateKey('deadLic', 'deadLicMsg', 'deadLicBtn');",
    "bindRecentChips('deadNick', 'deadSearchBtn');",
    'const h = `<label for="deadLabel">x</label><a href="#deadAnchor">y</a>`;',
    'const a = `<div aria-controls="deadPane"></div>`;',
    "const ENTER_SEARCH_MAP = { 'deadEnterKey': 'deadEnterTarget' };",
  ].join('\n');
  const found = scanSources([{ rel: 'seeded.js', text: src }]);
  for (const id of [
    'deadById',
    'deadBySelector',
    'deadByDollar',
    'deadByVal',
    'deadField',
    'deadMsg',
    'deadLic',
    'deadLicMsg',
    'deadLicBtn',
    'deadNick',
    'deadSearchBtn',
    'deadLabel',
    'deadAnchor',
    'deadPane',
    'deadEnterKey',
    'deadEnterTarget',
  ]) {
    assert.ok(
      found.missing.some((place) => place.endsWith(`|${id}`)),
      `seeded: ${id} не назван мёртвым: ${found.missing.join('; ')}`,
    );
  }
});

test('П24AD234 seeded: все формы определения и комментарии не краснят', () => {
  const src = [
    // biome-ignore lint/suspicious/noTemplateCurlyInString: seeded-текст шаблона, не настоящий шаблон
    'const h = `<div id="byTemplate"></div><div id="pane${suf}"></div>`;',
    "el.id = 'byAssign'; el2.setAttribute('id', 'byAttr');",
    "addButton(parent, 'byHelper', 'Кнопка', () => {});",
    "document.getElementById('byTemplate'); document.getElementById('paneKeys');",
    "$('byAssign'); document.querySelector('#byAttr');",
    "document.getElementById('byHelper');",
    "// document.getElementById('onlyInComment');",
    '/* id="commentDef" */ document.getElementById(\'commentDef\');',
  ].join('\n');
  const found = scanSources([{ rel: 'seeded.js', text: src }]);
  assert.deepEqual(found.missing, ['seeded.js|getElementById|commentDef']);
});

const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');

function slice(from, to) {
  const a = indexHtml.indexOf(from);
  assert.ok(a >= 0, `нет маркера ${from}`);
  const b = indexHtml.indexOf(to, a);
  assert.ok(b > a, `нет конца ${to}`);
  return indexHtml.slice(a, b);
}

test('П24AD234 исполнение: точечное обновление времён не ищет несуществующий элемент', () => {
  const queried = [];
  const elements = {
    refreshMeta: { textContent: '' },
    sesTanksUpdated: { textContent: '' },
    duoUpdated: { textContent: '' },
    setLastFetch: {
      args: null,
      replaceChildren(...args) {
        this.args = args;
      },
    },
  };
  const documentStub = {
    getElementById(id) {
      queried.push(id);
      return elements[id] || null;
    },
    createElement: () => ({}),
  };
  const state = {
    settings: { refreshIntervalMs: 60000 },
    career: { updatedAt: 2000 },
    lastFetchAt: 1000,
    sessionTanks: { updatedAt: 3000 },
    duo: { updatedAt: 4000 },
    freshness: null,
    lastRefreshSkipped: false,
  };
  const updateVolatileTimes = new Function(
    'document',
    'S',
    'refreshIntervalLabelRu',
    'fmtTimeOfDay',
    'fmtDateTime',
    'paintCountdown',
    'paintFreshnessBanner',
    'noteSwallowedError',
    `${slice('function updateVolatileTimes(){', '\nfunction requestRender(')}\nreturn updateVolatileTimes;`,
  )(
    documentStub,
    state,
    () => '1 мин',
    (v) => `время${v}`,
    (v) => `дата${v}`,
    () => {},
    () => {},
    (e) => {
      throw e;
    },
  );
  updateVolatileTimes();
  assert.deepEqual(queried, ['refreshMeta', 'sesTanksUpdated', 'duoUpdated', 'setLastFetch']);
  assert.match(elements.refreshMeta.textContent, /проверено: время1000/);
  assert.match(elements.setLastFetch.args[0], /Последнее обновление данных: дата1000/);
});

async function runKeyCase(caseName, nextCase, checkResult) {
  const queried = [];
  const marks = [];
  const saved = [];
  let loadCalls = 0;
  const field = { value: 'fake-key-for-test', isConnected: true };
  const elements = { inKeySet: field, keyCheckMsg: { textContent: '' } };
  const documentStub = {
    getElementById(id) {
      queried.push(id);
      return elements[id] || null;
    },
  };
  const windowStub = { blitz: { checkApiKey: async () => checkResult } };
  const body = slice(`case '${caseName}': {`, `case '${nextCase}':`);
  const run = new Function(
    'document',
    'window',
    'S',
    'noteSwallowedError',
    'markFieldOk',
    'markFieldError',
    'askDestructive',
    'saveSettingsChecked',
    'load',
    `let updateMsg = '';\nreturn (async () => {\nswitch ('${caseName}') {\n${body}}\nreturn updateMsg;\n})();`,
  );
  const updateMsg = await run(
    documentStub,
    windowStub,
    { account: null, settings: { hasApiKey: false } },
    (e) => {
      throw e;
    },
    (...args) => marks.push(['ok', ...args]),
    (...args) => marks.push(['error', ...args]),
    async () => true,
    async (patch) => {
      saved.push(patch);
      return {};
    },
    () => {
      loadCalls += 1;
    },
  );
  return { queried, marks, saved, loadCalls, updateMsg, msg: elements.keyCheckMsg.textContent };
}

test('П24AD234 исполнение: проверка ключа идёт только по живому полю настроек', async () => {
  const ok = await runKeyCase('btnCheckKey', 'btnSaveKey', { ok: true, message: 'ключ жив' });
  assert.deepEqual(ok.queried, ['keyCheckMsg', 'inKeySet']);
  assert.deepEqual(ok.marks, [['ok', 'inKeySet', 'keyCheckMsg', 'ключ жив']]);
  assert.equal(ok.msg, 'Проверяю ключ…');
  const bad = await runKeyCase('btnCheckKey', 'btnSaveKey', { ok: false, message: 'ключ мёртв' });
  assert.deepEqual(bad.queried, ['keyCheckMsg', 'inKeySet']);
  assert.deepEqual(bad.marks, [['error', 'inKeySet', 'keyCheckMsg', 'ключ мёртв']]);
});

test('П24AD234 исполнение: сохранение ключа идёт только по живому полю настроек', async () => {
  const got = await runKeyCase('btnSaveKey', 'btnSaveAi', { ok: true, message: 'ключ жив' });
  assert.deepEqual(got.queried, ['inKeySet']);
  assert.equal(got.saved.length, 1);
  assert.match(got.updateMsg, /проверен и сохранён/);
  assert.equal(got.loadCalls, 1);
});
