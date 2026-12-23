// wg-language234.test.cjs — побег владельца 23 Dec 2026 13:48 CET:
// INVALID_LANGUAGE (407) при введённом ключе. Причина: язык интерфейса
// uk уходил параметром language= в Wargaming API, а uk в списке языков
// API нет (допустимы, в частности, ru/en/pl/de/fr/es/tr/cs/th/vi/ko).
// Детектор: каждый путь language= в exe и web поименно, исполняемый
// маппинг языка интерфейса в язык API, честный текст ошибки, сценарий
// сохранения ключа и заголовок вкладки по языку интерфейса.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const EXE = path.join(__dirname, '..');
const WEB = [
  path.join(__dirname, '..', '..', '..', 'blitz-stats-web'),
  path.join(__dirname, '..', '..', '..', '..', 'blitz-stats-web'),
].find((d) => fs.existsSync(path.join(d, 'web-blitz.js')));
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Допустимые значения language по документации Wargaming API;
// приложение шлёт только подмножество ru/en.
const WG_ALLOWED = new Set([
  'en',
  'ru',
  'pl',
  'de',
  'fr',
  'es',
  'zh-cn',
  'zh-tw',
  'tr',
  'cs',
  'th',
  'vi',
  'ko',
]);

function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `функция ${name} не найдена`);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`функция ${name} не закрыта`);
}

// Все места '&language=' поименно: выражение после знака равно.
function languageSites(root, rel) {
  const src = read(root, rel);
  const sites = [];
  const re = /&language=(?:'\s*\+\s*'?(?=[A-Za-z_$])|\s*\+\s*|)([A-Za-z_$][\w$]*(?:\(\))?)/g;
  for (const m of src.matchAll(re)) {
    const line = src.slice(0, m.index).split('\n').length;
    sites.push({ file: rel, line, expr: m[1] });
  }
  return sites;
}

const SAFE_EXPR = new Set([
  'wgLanguage()',
  'wgApiLanguage()',
  'sectionsLang',
  'metaLang',
  'medalsLangZO',
  'ru',
]);

function scanSites(sites) {
  return sites.filter((s) => !SAFE_EXPR.has(s.expr));
}

test('exe wgLanguage: uk интерфейса не уходит в API, ru/en сохраняются', () => {
  const src = read(EXE, 'main.js');
  const fn = extractFunction(src, 'wgLanguage');
  for (const [ui, want] of [
    ['ru', 'ru'],
    ['en', 'en'],
    ['uk', 'ru'],
  ]) {
    const wgLanguage = new Function('uiLang', `${fn}; return wgLanguage;`)(() => ui);
    const got = wgLanguage();
    assert.ok(WG_ALLOWED.has(got), `exe ui=${ui}: language=${got} недопустим для Wargaming`);
    assert.equal(got, want, `exe ui=${ui}`);
  }
});

test('web wgApiLanguage: uk интерфейса не уходит в API, ru/en сохраняются', (t) => {
  if (!WEB) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const src = read(WEB, 'web-blitz.js');
  const uiFn = extractFunction(src, 'wgLanguage');
  const apiFn = extractFunction(src, 'wgApiLanguage');
  for (const [ui, want] of [
    ['ru', 'ru'],
    ['en', 'en'],
    ['uk', 'ru'],
  ]) {
    const make = new Function(
      'bsWl',
      'bsWp',
      `${uiFn}\n${apiFn}\nreturn { wgLanguage, wgApiLanguage };`,
    );
    const { wgLanguage, wgApiLanguage } = make(
      () => ({ getItem: () => JSON.stringify(ui) }),
      (v) => JSON.parse(v),
    );
    assert.equal(wgLanguage(), ui, `web язык интерфейса ${ui} не переписывается`);
    const got = wgApiLanguage();
    assert.ok(WG_ALLOWED.has(got), `web ui=${ui}: language=${got} недопустим для Wargaming`);
    assert.equal(got, want, `web ui=${ui}`);
  }
});

test('все пути language= в exe и web поименно безопасны', (t) => {
  if (!WEB) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const sites = [
    ...languageSites(EXE, 'main.js'),
    ...languageSites(WEB, 'web-blitz.js'),
    ...languageSites(WEB, 'diagnostics-web.js'),
    ...languageSites(WEB, 'tools/cache-wg-images.js'),
  ];
  assert.ok(sites.length >= 15, `путей language= найдено ${sites.length}, ожидалось не меньше 15`);
  const bad = scanSites(sites);
  assert.deepEqual(
    bad.map((s) => `${s.file}:${s.line} language=${s.expr}`),
    [],
    'недопустимые пути языка запроса',
  );
  // web-ideas-core4: энциклопедия тир-листа — язык тоже через маппинг API.
  const core4 = read(WEB, 'web-ideas-core4.js');
  assert.match(
    core4,
    /&language=' \+\s*encodeURIComponent\(lang\(\) === 'en' \? 'en' : 'ru'\)/,
    'web-ideas-core4.js: language= обязан маппиться в ru/en',
  );
});

test('seeded недопустимый язык краснеет поименно', () => {
  const seeded = [
    { file: 'seeded.js', line: 1, expr: 'uiLang()' },
    { file: 'seeded.js', line: 2, expr: 'uk' },
    { file: 'seeded.js', line: 3, expr: 'wgLanguage()' },
  ];
  assert.deepEqual(
    scanSites(seeded).map((s) => `${s.file}:${s.line} language=${s.expr}`),
    ['seeded.js:1 language=uiLang()', 'seeded.js:2 language=uk'],
  );
});

test('INVALID_LANGUAGE честно называет язык запроса, а не ключ и не интернет', (t) => {
  if (!WEB) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const exeCore = require(path.join(EXE, 'main-core230.js'));
  const msg = exeCore.wgApiErrorMessage(
    { error: { message: 'INVALID_LANGUAGE', code: 407, field: 'language' } },
    'проверка ключа',
  );
  assert.match(msg, /язык запроса/);
  assert.match(msg, /ключ и интернет ни при чём/);
  assert.doesNotMatch(msg, /Проверьте ключ/);
  const health = require(path.join(EXE, 'health-checks230.js'));
  const action = health.actionFor(
    'wg-api',
    'fail',
    'Ошибка Wargaming API: INVALID_LANGUAGE (код 407)',
  );
  assert.match(action, /языка запроса приложения/);
  assert.match(action, /ключ заново вводить не нужно/);
  assert.doesNotMatch(action, /Проверьте ключ Wargaming в настройках и интернет/);
  const web = read(WEB, 'web-blitz.js');
  assert.match(web, /INVALID_LANGUAGE[\s\S]{0,300}язык запроса/);
});

test('сохранение ключа: проверка допустимым языком не блокирует запись', (t) => {
  if (!WEB) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  // Проверка ключа в exe и web идёт тем же wgLanguage/wgApiLanguage.
  const main = read(EXE, 'main.js');
  assert.match(
    main,
    /encyclopedia\/info\/\?application_id=' \+ encodeURIComponent\(k\) \+ '&language=' \+ wgLanguage\(\)/,
  );
  const web = read(WEB, 'web-blitz.js');
  assert.match(web, /&language=' \+\s*wgApiLanguage\(\)/);
  // Рендерер: сначала checkApiKey, запись только после ok — обе формы.
  const renderer = read(EXE, 'renderer/index.html');
  for (const marker of ["case 'btnSaveKey':", 'sk.onclick']) {
    const at = renderer.indexOf(marker);
    assert.ok(at >= 0, `${marker} не найден`);
    const seg = renderer.slice(at, at + 4200);
    const checkAt = seg.indexOf('checkApiKey(v)');
    const saveAt = seg.indexOf('saveSettingsChecked({apiKey:v})');
    assert.ok(checkAt >= 0 && saveAt > checkAt, `${marker}: проверка обязана идти до записи`);
    assert.match(seg, /if\(!cr\.ok\)/, `${marker}: отказ проверки блокирует запись`);
  }
});

test('заголовок вкладки диагностики следует языку интерфейса поименно', () => {
  const SectionA = require(path.join(EXE, 'section-a.js'));
  assert.equal(SectionA.i18nView('ru').dict['settings.tabDiagnostics'], 'Диагностика');
  assert.equal(SectionA.i18nView('uk').dict['settings.tabDiagnostics'], 'Діагностика');
  assert.equal(SectionA.i18nView('en').dict['settings.tabDiagnostics'], 'Diagnostics');
  // Один источник: словарь строится из settings.language, не из языка API.
  const main = read(EXE, 'main.js');
  assert.match(main, /i18n: SectionA\.i18nView\(store\.settings\.language\)/);
});

test('шифрование: проба хранилища ждёт готовности приложения и не кэширует отказ навсегда', () => {
  const main = read(EXE, 'main.js');
  const probe = extractFunction(main, 'probeKeyVault');
  assert.match(probe, /app\.whenReady\(\)/, 'encryptStringAsync до ready даёт отказ на Windows');
  assert.match(probe, /vaultProbePromise = null/, 'отказ пробы не кэшируется навсегда');
});
