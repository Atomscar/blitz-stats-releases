// Фаза 11 фронт C (338): локальный proof неусиленных подчастей 239
// другими пробами, чем фазы 3–10: инвентарь buyer-audit (вкладки,
// настройки, темы), мёртвые кнопки, дубли id, прокручиваемые
// контейнеры, меню/трей, установщик, OTA latest.yml, 49 правок
// поименно в чеклисте. Без Windows/ПК/живых сервисов; параметры
// целиком в 100% не переводятся — остаток упакованный exe и ПК.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const repo = path.join(root, '..');
const index = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const checklist = fs.readFileSync(path.join(root, 'docs', 'buyer-audit-checklist-230.md'), 'utf8');

// --- детекторы (чистые функции, seeded negative ниже) ---
function orphanButtons(html, corpus) {
  const btns = [...html.matchAll(/<button[^>]*\bid="([A-Za-z][\w-]*)"([^>]*)>/g)];
  return btns
    .filter(([, id, rest]) => {
      if (/data-[a-z-]+="[^"]+"/.test(rest)) return false; // делегированный обработчик
      const refs = corpus.split(id).length - 1;
      return refs < 2;
    })
    .map(([, id]) => id);
}
function duplicateIds(html) {
  const ids = [...html.matchAll(/\bid="([A-Za-z][\w-]*)"/g)].map((m) => m[1]);
  return [...new Set(ids.filter((v, i) => ids.indexOf(v) !== i))].sort();
}
function scrollWithoutMaxHeight(html) {
  const rules = [...html.matchAll(/([^{}]+)\{([^{}]*overflow(?:-y)?:\s*(?:auto|scroll)[^{}]*)\}/g)];
  return rules
    .filter(([, , body]) => !/max-height/.test(body) && !/position:\s*fixed/.test(body))
    .map(([, sel]) => sel.trim().split('\n').pop().trim());
}
function pravkiRows(md) {
  return [...md.matchAll(/^\| (\d+) \|/gm)].map((m) => Number(m[1]));
}

test('338 buyer-audit инвентарь: 5 вкладок, 6 вкладок настроек, 6 тем в чеклисте', () => {
  for (const tab of ['tabMain', 'tabVehicles', 'tabSession', 'tabProgress', 'tabGames']) {
    assert.ok(index.includes(`id="${tab}"`), tab);
    assert.ok(checklist.includes(tab), `чеклист: ${tab}`);
  }
  for (const tab of ['appearance', 'widget', 'keys', 'other', 'license', 'diagnostics']) {
    assert.ok(checklist.includes(tab), `чеклист настроек: ${tab}`);
  }
  const themesBlock = index.match(/const UI_THEMES = \[([\s\S]*?)\];/)[1];
  const themes = [...themesBlock.matchAll(/\{ v: '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(themes, ['premium', 'military', 'neon', 'light', 'emerald', 'ice']);
  for (const name of ['Премиум тёмная', 'Военная', 'Неон', 'Светлая', 'Изумрудная', 'Ледяная']) {
    assert.ok(checklist.includes(name), `чеклист тема: ${name}`);
  }
  // У каждой не-премиум темы есть CSS-правила фона/переменных, не только акцент.
  for (const v of themes.slice(1)) {
    assert.ok(index.includes(`body[data-ui-theme="${v}"]{--accent:`), `тема ${v}: переменные`);
    const bgRule = new RegExp(`data-ui-theme="${v}"[^}]*\\{background:`);
    assert.ok(bgRule.test(index), `тема ${v}: фон`);
  }
});

test('338 мёртвые кнопки: каждая статическая кнопка имеет обработчик или data-действие', () => {
  let corpus = index + main;
  for (const f of fs.readdirSync(path.join(root, 'renderer'))) {
    if (f.endsWith('.js')) corpus += fs.readFileSync(path.join(root, 'renderer', f), 'utf8');
  }
  assert.deepEqual(orphanButtons(index, corpus), []);
  // PASS-контроль: онбординг виджета жив через data-obview делегирование.
  assert.ok(index.includes("querySelectorAll('[data-obview]')"));
  // Seeded negative: кнопка без обработчика детектором ловится.
  const seeded = `${index}<button id="btnSeededDead11">Мёртвая</button>`;
  assert.deepEqual(orphanButtons(seeded, corpus), ['btnSeededDead11']);
});

test('338 дубли id: только известные взаимоисключающие ветки рендера', () => {
  // Каждая пара — разные return/тернарные ветки одного экрана, в DOM
  // одновременно не живут; новый дубль вне списка = красный гейт.
  const known = [
    'btnCheckUpd',
    'btnCloseMainSearch',
    'btnHideSessionTanks',
    'btnInstallUpd',
    'btnLoadTopTanksEmpty',
    'btnLoadVehicles',
    'btnRefreshSessionTanks',
    'btnReloadApp', // ветки showLoadError: баннер/timeout/ошибка, не одновременно
    'btnRetryAchievements',
    'btnUpdDismiss',
    'freshnessBanner',
    'integrityProgressBar', // тернарные ветки прогресса целостности
    'integrityProgressText',
    'integrityStatus',
    'loadErrorBanner230', // includes-строка проверки + сам баннер
    'sessionTanksBody', // взаимоисключающие ветки панели сессии
    'updBar',
    'updPct',
    'updProg',
    'vehColsPanel', // тернарные ветки панели колонок (Pt228 есть/нет)
  ];
  assert.deepEqual(duplicateIds(index), known);
  const seeded = `${index}<div id="tabMain"></div>`;
  assert.ok(duplicateIds(seeded).includes('tabMain'));
});

test('338 прокрутка: overflow auto/scroll только с max-height или fixed overlay', () => {
  assert.deepEqual(scrollWithoutMaxHeight(index), []);
  const seeded = `${index}.seeded11{overflow-y:auto}`;
  assert.deepEqual(scrollWithoutMaxHeight(seeded), ['.seeded11']);
});

test('338 окно/трей: меню-бара нет, левый и правый клик трея различны', () => {
  assert.ok(main.includes('Menu.setApplicationMenu(null)'));
  const left = main.slice(main.indexOf("tray.on('click'"), main.indexOf("tray.on('click'") + 300);
  const right = main.slice(
    main.indexOf("tray.on('right-click'"),
    main.indexOf("tray.on('right-click'") + 300,
  );
  assert.ok(left.length > 0 && !left.includes('popUpContextMenu'), 'левый клик — не меню');
  assert.ok(right.includes('popUpContextMenu'), 'правый клик — меню трея');
});

test('338 установщик: иконки, ярлыки, деинсталлятор и ассеты на месте', () => {
  const nsi = fs.readFileSync(path.join(repo, 'installer.nsi'), 'utf8');
  assert.ok(nsi.includes('MUI_ICON') && nsi.includes('assets\\icon.ico'));
  assert.ok(nsi.includes('UninstallIcon'));
  assert.ok(/CreateShortcut "\$DESKTOP/.test(nsi), 'ярлык рабочего стола');
  assert.ok(/CreateShortcut "\$SMPROGRAMS/.test(nsi), 'ярлык меню Пуск');
  assert.ok(nsi.includes('$SMPROGRAMS'), 'меню Пуск');
  for (const asset of [
    'icon.ico',
    'icon.png',
    'tray-icon.png',
    'install-welcome.bmp',
    'install-header.bmp',
    'title-blitz-stats.png',
  ]) {
    assert.ok(fs.existsSync(path.join(root, 'assets', asset)), `ассет ${asset}`);
  }
});

test('338 OTA: blockmap только из полного https URL установщика', () => {
  const { createLatestYml } = require('../delta-latest-yml.js');
  const yml = createLatestYml({
    deltaError: (code, msg) => Object.assign(new Error(msg), { code }),
    noteSwallowedSafe: () => {},
  });
  const good =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/Setup.exe';
  assert.equal(yml.blockMapUrlFor(good), `${good}.blockmap`);
  // Относительное имя (урок 2.1.15) и http — честный отказ, не тихий 404.
  assert.throws(() => yml.blockMapUrlFor('Setup.exe'));
  assert.throws(() => yml.blockMapUrlFor('http://example.com/Setup.exe'));
  assert.throws(() => yml.blockMapUrlFor('https://example.com/'));
});

test('338 чеклист: 49 правок владельца поименно, каждая ровно один раз', () => {
  const rows = pravkiRows(checklist);
  assert.deepEqual(
    rows,
    Array.from({ length: 49 }, (_, i) => i + 1),
  );
  for (const must of ['NOT_MEASURED', 'свежий профиль', 'windows-2022', 'windows-2025']) {
    assert.ok(checklist.toLowerCase().includes(must.toLowerCase()), must);
  }
  // Seeded negative: потерянная строка правки детектором видна.
  const seeded = checklist.replace('| 34 |', '| 340 |');
  assert.ok(!pravkiRows(seeded).includes(34));
});
