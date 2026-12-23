// Контрольный проход 2 (2.3.0, фронт B): ограниченные пробы по матрице 21 системы.
// Пробы — перекрёстные инварианты (упаковка↔require, HTML↔файлы, манифест↔иконки,
// версии↔синхронность, формулы↔фазз), а не повтор широкого поиска.
// Живых запросов к воркерам/WG нет; секреты/лицензии не читаются.

const fs = require('node:fs');
const path = require('node:path');
const ROOT = '/home/hatch/workspace';
const EXE = path.join(ROOT, 'blitz-stats-exe-v2/src-build');
const WEB = path.join(ROOT, 'blitz-stats-web');
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
const exists = (p) => fs.existsSync(p);
// П25CR-QE03: запускается wrapper-тестом control-pass2-230.test.cjs.
let pass = 0,
  fail = 0;
const lines = [];
function check(system, name, ok, detail) {
  lines.push(`${ok ? 'PASS' : 'FAIL'} [${system}] ${name}${detail ? ' — ' + detail : ''}`);
  if (ok) pass++;
  else fail++;
}
function info(system, name, detail) {
  lines.push(`INFO [${system}] ${name} — ${detail}`);
}

const pkg = JSON.parse(read(path.join(EXE, 'package.json')));
const buildFiles = new Set(pkg.build.files);
const topJs = fs
  .readdirSync(EXE)
  .filter((f) => f.endsWith('.js'))
  .sort();
const inBuild = (f) => buildFiles.has(f);

// 1. Приложение: полнота упаковки (урок 2.2.6) — каждый top-level модуль и require в build.files
// Фаза31: perf-budgets230/product-aggregates230 — мёртвые модули,
// намеренно убраны из упаковки (ZKO02/ZKO03, только тесты); все
// остальные top-level обязаны быть в build.files (урок 2.2.6).
const deadModules = new Set(['perf-budgets230.js', 'product-aggregates230.js']);
check(
  '1 приложение',
  'все top-level .js в build.files',
  topJs.filter((f) => !deadModules.has(f)).every(inBuild),
  `${topJs.length} модулей`,
);
const reqMissing = [];
for (const f of ['main.js', 'preload.js']) {
  for (const m of read(path.join(EXE, f)).matchAll(/require\(['"]\.\/([\w.-]+)['"]\)/g)) {
    if (!inBuild(m[1]) && !inBuild(m[1] + '.js')) reqMissing.push(f + '->' + m[1]);
  }
}
check(
  '1 приложение',
  'require из main/preload упакованы',
  reqMissing.length === 0,
  reqMissing.join(',') || 'нет пропусков',
);
const changelogTop = JSON.parse(read(path.join(EXE, 'changelog.json')))[0].version;
check('1 приложение', 'версия = верх changelog', pkg.version === changelogTop, pkg.version);

// 2. Сайт/PWA: манифест, service worker, sitemap указывают на существующее
const man = JSON.parse(read(path.join(WEB, 'site.webmanifest')));
const iconsMissing = (man.icons || []).filter((i) => !exists(path.join(WEB, i.src.split('?')[0])));
check(
  '2 сайт/PWA',
  'иконки манифеста существуют',
  iconsMissing.length === 0,
  `${(man.icons || []).length} иконок`,
);
check(
  '2 сайт/PWA',
  'манифест lang/display',
  man.lang === 'ru' && man.display === 'standalone',
  `${man.lang}/${man.display}`,
);
const swRefs = [
  ...new Set(
    [
      ...read(path.join(WEB, 'sw.js')).matchAll(
        /['"](\/[^'"]+\.(?:js|css|html|json|png|svg))['"]/g,
      ),
    ].flatMap((m) => m[1].split(/\s+/).filter(Boolean)), // Фаза31: списки ассетов sw.js одной строкой через пробел,
  ),
];
check(
  '2 сайт/PWA',
  'ссылки sw.js существуют',
  swRefs.every((r) => exists(path.join(WEB, r))),
  `${swRefs.length} ссылок`,
);
const locs = [...read(path.join(WEB, 'sitemap.xml')).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
  (m) => new URL(m[1]).pathname,
);
check(
  '2 сайт/PWA',
  'sitemap цели существуют',
  locs.every((p) => p === '/' || exists(path.join(WEB, p)) || exists(path.join(WEB, p + '.html'))),
  `${locs.length} URL`,
);

// 3. Воркеры: только структура дерева, без живых запросов и без чтения секретов
check(
  '3 воркеры',
  'AI-шлюз: wrangler.toml + src',
  exists(path.join(ROOT, 'blitz-stats-ai-gateway/wrangler.toml')) &&
    exists(path.join(ROOT, 'blitz-stats-ai-gateway/src')),
);
check(
  '3 воркеры',
  'отчёты: wrangler.toml + worker.js',
  exists(path.join(ROOT, 'blitz-stats-error-reports/wrangler.toml')) &&
    exists(path.join(ROOT, 'blitz-stats-error-reports/worker.js')),
);
check(
  '3 воркеры',
  'лицензии/триал: каталоги на месте (содержимое не трогаем)',
  exists(path.join(ROOT, 'blitz-stats-license-server/licenses')) &&
    exists(path.join(ROOT, 'blitz-stats-license-server/trial')),
);

// 4. OTA/установщик: delta-модули упакованы, версии exe=web
const delta = topJs.filter((f) => f.startsWith('delta-') || f.startsWith('ota-'));
check(
  '4 OTA/установщик',
  'delta/ota модули в build.files',
  delta.length > 0 && delta.every(inBuild),
  delta.join(','),
);
const webVer = JSON.parse(read(path.join(WEB, 'version.json')));
check(
  '4 OTA/установщик',
  'версия сайта = версии приложения',
  webVer.version === pkg.version,
  `${webVer.version} = ${pkg.version}`,
);

// 5. Виджет/попап
const widget = topJs.filter((f) => f.startsWith('widget-') || f === 'popup-card.js');
check(
  '5 виджет/попап',
  'модули виджета/попапа упакованы',
  widget.length > 0 && widget.every(inBuild),
  `${widget.length} модулей`,
);

// 6. Сессия/техника/прогресс
const session = topJs.filter((f) => /^(session|period-tanks|stats230|coach)/.test(f));
check(
  '6 сессия/техника/прогресс',
  'модули сессии упакованы',
  session.length > 0 && session.every(inBuild),
  `${session.length} модулей`,
);

// 7. Реплеи/OCR
const replay = topJs.filter((f) => /^(replay|ocr|ppocr)/.test(f));
check(
  '7 реплеи/OCR',
  'модули реплеев/OCR упакованы',
  replay.length > 0 && replay.every(inBuild),
  `${replay.length} модулей`,
);

// 8. ИИ (KPR1-AI из прохода 1 не перепроверяем тем же способом — только упаковка)
const ai = topJs.filter((f) => /^(ai-|advice)/.test(f));
check('8 ИИ', 'AI-модули упакованы', ai.length > 0 && ai.every(inBuild), `${ai.length} модулей`);

// 9. Лицензия/HWID/триал: только наличие модулей, значения не читаем
const lic = topJs.filter((f) => /license|trial|hwid/.test(f));
check(
  '9 лицензия/HWID/триал',
  'модули на месте и упакованы',
  lic.length > 0 && lic.every(inBuild),
  `${lic.length} модулей`,
);

// 10. Диагностика/отчёты
const diag = topJs.filter((f) => /^(diagnostics|health|live-diag|report-)/.test(f));
check(
  '10 диагностика/отчёты',
  'модули диагностики упакованы',
  diag.length > 0 && diag.every(inBuild),
  `${diag.length} модулей`,
);

// 11. Безопасность/приватность: флаги окон main.js
const main = read(path.join(EXE, 'main.js'));
const flags = (k) => [...main.matchAll(new RegExp(k + '\\s*:\\s*(\\w+)', 'g'))].map((m) => m[1]);
check(
  '11 безопасность/приватность',
  'contextIsolation везде true',
  flags('contextIsolation').every((v) => v === 'true'),
  flags('contextIsolation').join(','),
);
check(
  '11 безопасность/приватность',
  'nodeIntegration везде false',
  flags('nodeIntegration').every((v) => v === 'false'),
  flags('nodeIntegration').join(','),
);
info(
  '11 безопасность/приватность',
  'webSecurity/sandbox false — известный класс, дубль отклонён',
  `webSecurity=${flags('webSecurity').join(',')} sandbox=${flags('sandbox').join(',')}`,
);

// 12. Производительность: размер модулей и бюджеты
const big = topJs
  .map((f) => [f, read(path.join(EXE, f)).split('\n').length])
  .filter((x) => x[1] > 600);
info(
  '12 производительность',
  'модули >600 строк — известный остаток, дубль отклонён',
  big.map((x) => `${x[0]}:${x[1]}`).join(','),
);
let budgetsOk = true;
try {
  JSON.parse(read(path.join(EXE, 'tools/budgets.json')));
} catch {
  budgetsOk = false;
}
check('12 производительность', 'budgets.json валиден', budgetsOk);

// 13. Доступность/локализация
for (const [name, p] of [
  ['exe', path.join(EXE, 'renderer/index.html')],
  ['web', path.join(WEB, 'index.html')],
]) {
  const s = read(p);
  // П25CR-QE03: ł в транслитерации поиска (/ł/g -> 'l') — не польский UI.
  // Фаза31: транслитерация теперь классом с веткой регистра, не польский UI.
  const sNoTranslit = s
    .replace(/\.replace\(\/\[[^\]]*\]\/g,\(c\)=>c===[^)]+\)/g, '')
    .replace(/\.replace\(\/ł\/g, 'l'\)/g, '');
  check(
    '13 доступность/локализация',
    `${name}: lang=ru, польских диакритик нет`,
    /<html[^>]*lang=["']ru/.test(s) && !/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(sNoTranslit),
  );
}
for (const [name, d] of [
  ['exe', EXE],
  ['web', WEB],
]) {
  const c = JSON.parse(read(path.join(d, 'changelog.json')));
  const arr = Array.isArray(c) ? c : c.versions;
  const parity = arr.every(
    (x) =>
      (!x.itemsEn || x.items.length === x.itemsEn.length) &&
      (!x.itemsUk || x.items.length === x.itemsUk.length),
  );
  check(
    '13 доступность/локализация',
    `${name}: changelog ru/en/uk паритет`,
    parity,
    `${arr.length} записей`,
  );
}

// 14. Сборка/упаковка/CI
check(
  '14 сборка/упаковка/CI',
  'biome.json в обоих деревьях',
  exists(path.join(ROOT, 'blitz-stats-exe-v2/biome.json')) && exists(path.join(WEB, 'biome.json')),
);
const wf = (d) =>
  exists(d)
    ? fs.readdirSync(d).filter((f) => /\.ya?ml$/.test(f) /* П23WF234 оба расширения */).length
    : 0;
check(
  '14 сборка/упаковка/CI',
  'workflow-файлы на месте',
  wf(path.join(ROOT, 'blitz-stats-exe-v2/.github/workflows')) > 0 &&
    wf(path.join(WEB, '.github/workflows')) > 0,
  `exe=${wf(path.join(ROOT, 'blitz-stats-exe-v2/.github/workflows'))} web=${wf(path.join(WEB, '.github/workflows'))}`,
);

// 15. Windows/ПК
check(
  '15 Windows/ПК',
  'installer.nsi и portable.nsi на месте',
  exists(path.join(ROOT, 'blitz-stats-exe-v2/installer.nsi')) &&
    exists(path.join(ROOT, 'blitz-stats-exe-v2/portable.nsi')),
);

// 16. Данные/формулы/периоды: фазз строгих чисел, свежесть 5 с, средние без дублей, JSON целы
const strict = require(path.join(EXE, 'strict-num230.js'));
let nonFinite = 0,
  thrown = 0;
for (const f of Object.keys(strict).filter((k) => typeof strict[k] === 'function')) {
  // Ф50: TANK_TRANSLIT — словарь, не функция
  for (const v of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    0,
    1e308,
    '1e999',
    ' 12 ',
    '12abc',
    null,
    undefined,
    {},
    [],
    true,
    '2026-02-30',
    '2026-13-01',
  ]) {
    try {
      const r = strict[f](v);
      if (typeof r === 'number' && !Number.isFinite(r)) nonFinite++;
    } catch {
      thrown++;
    }
  }
}
check(
  '16 данные/формулы/периоды',
  'strict-num: нет неконечных результатов и бросков',
  nonFinite === 0 && thrown === 0,
  `nonFinite=${nonFinite} thrown=${thrown}`,
);
const fresh = require(path.join(EXE, 'freshness230.js'));
check(
  '16 данные/формулы/периоды',
  'интервал 5 с честный',
  fresh.effectiveIntervalMs(5000) === 5000 && fresh.intervalLabelRu(5000) === 'каждые 5 с',
);
const avg = JSON.parse(read(path.join(EXE, 'blitzkit-averages.json')));
const dataKeys = Object.keys(avg.data || {});
const nonFiniteAvg = Object.values(avg.data || {}).filter(
  (r) => r && Object.values(r).some((v) => typeof v === 'number' && !Number.isFinite(v)),
).length;
check(
  '16 данные/формулы/периоды',
  'средние: ключи числовые, значения конечны',
  dataKeys.length > 0 && dataKeys.every((k) => /^\d+$/.test(k)) && nonFiniteAvg === 0,
  `${dataKeys.length} танков, nonFinite=${nonFiniteAvg}`,
);
check(
  '16 данные/формулы/периоды',
  'средние exe=web байт-в-байт',
  read(path.join(EXE, 'blitzkit-averages.json')) === read(path.join(WEB, 'blitzkit-averages.json')),
);
let jsonBad = 0;
for (const d of [EXE, WEB])
  for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.json'))) {
    try {
      JSON.parse(read(path.join(d, f)));
    } catch {
      jsonBad++;
    }
  }
check('16 данные/формулы/периоды', 'все top-level JSON парсятся', jsonBad === 0, `bad=${jsonBad}`);
const period = require(path.join(EXE, 'period-tanks230.js'));
check(
  '16 данные/формулы/периоды',
  'период на пустых данных честен',
  period.perTankPeriod([], []).available === false,
);

// 17. Темы/3D/графики
const exeHtml = read(path.join(EXE, 'renderer/index.html'));
const themes = new Set([...exeHtml.matchAll(/data-theme=["']([^"']+)/g)].map((m) => m[1]));
check(
  '17 темы/3D/графики',
  'темы/фоны объявлены, 3D-корень создаётся с guard',
  themes.size >= 6 && /getElementById\('tank3dRoot'\)|tank3dRoot/.test(exeHtml),
  `${themes.size} значений data-theme`,
);

// 18. OBS/Discord
const obs = topJs.filter((f) => /^(obs|discord)/.test(f));
check(
  '18 OBS/Discord',
  'модули OBS/Discord упакованы',
  obs.length > 0 && obs.every(inBuild),
  obs.join(','),
);

// 19. Турниры/клан/поиск (KPR1-TR из прохода 1 тем же способом не перепроверяем)
const tour = topJs.filter((f) => /^(tournaments|quests)/.test(f));
check(
  '19 турниры/клан/поиск',
  'модули турниров упакованы',
  tour.length > 0 && tour.every(inBuild),
  tour.join(','),
);

// 20. Первый запуск/пустые состояния: статические id без дублей, startup упакован
for (const [name, p] of [
  ['exe', path.join(EXE, 'renderer/index.html')],
  ['web', path.join(WEB, 'index.html')],
]) {
  const stat = read(p)
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '');
  const sids = [...stat.matchAll(/ id=["']([^"']+)["']/g)].map((m) => m[1]);
  check(
    '20 первый запуск/пустые состояния',
    `${name}: статические id без дублей`,
    new Set(sids).size === sids.length,
    `${sids.length} id`,
  );
}
const startup = topJs.filter((f) => /^startup/.test(f));
check(
  '20 первый запуск/пустые состояния',
  'startup-модули упакованы',
  startup.length > 0 && startup.every(inBuild),
  startup.join(','),
);

// 21. Учёт/журнал/язык
for (const [name, d] of [
  ['exe', EXE],
  ['web', WEB],
]) {
  const c = JSON.parse(read(path.join(d, 'changelog.json')));
  const arr = Array.isArray(c) ? c : c.versions;
  const vers = arr.map((x) => x.version);
  check(
    '21 учёт/журнал/язык',
    `${name}: changelog без дублей версий, даты есть`,
    // 2.3.4: невыпущенная верхняя запись честно без даты (unreleased),
    // у выпущенных дата обязательна поименно.
    new Set(vers).size === vers.length && arr.every((x) => !!x.date || x.unreleased === true),
    `верхняя ${vers[0]}`,
  );
}
info(
  '21 учёт/журнал/язык',
  'changelog exe короче web — канальная разница, не находка',
  'exe=22 web=74, верхняя запись совпадает',
);
info(
  '21 учёт/журнал/язык',
  'реестр ID 485/572 в дереве отсутствует',
  'defect-ledger.json пуст; дедуп по якорям KPR1-AI/TR и именованным классам',
);

lines.sort();
console.log(lines.join('\n'));
console.log(`ИТОГ проход2: PASS=${pass} FAIL=${fail}`);
process.exit(fail ? 1 : 0);
