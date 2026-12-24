'use strict';
// Покупательский перебор 2.3.4 (23 Dec 2026): детекторы находок контроля
// качества 12:49–14:24 CET поименно. Красный до ремонта, зелёный после.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('12:54 Win+Ctrl+F4 зарезервирована, захват отклоняет', () => {
  const H = require('../hotkeys.js');
  const v = H.validateAccelerator('CommandOrControl+Super+F4', 'win32');
  assert.equal(v.ok, false);
  assert.equal(v.reason, 'reserved');
  const cap = H.acceleratorFromKeyEvent(
    { code: 'F4', key: 'F4', ctrlKey: true, metaKey: true, altKey: false, shiftKey: false },
    null,
    'win32',
  );
  assert.equal(cap.ok, false);
  // Соседи класса по-прежнему отклоняются, обычная клавиша жива.
  assert.equal(H.validateAccelerator('CommandOrControl+Shift+B', 'win32').ok, true);
});

test('13:04 чужие записи карт и последний бой не архивируются', () => {
  const Ps = require('../ps228.js');
  const s = {
    account: { account_id: 111, region: 'eu' },
    accountScopedOwnerId: 111,
    accountScopedOwnerRegion: 'eu',
    snapshots: [],
    battleHistory: [{ account_id: 111, region: 'eu' }],
    sessionArchive: [{ account_id: 111 }],
    celebrated: { own: '2026-12-01T00:00:00.000Z', foreign: { account_id: 222 } },
    masteryByTank: { 1: { m: 4 }, 2: { account_id: 222, mark: 3 } },
    replayMasteryByTank: { 3: { m: 4 }, 4: { account_id: 222, m: 4 } },
    replayStreamSources: { a: { path: 'x' }, b: { account_id: 222, path: 'y' } },
    lastBattle: { account_id: 222, region: 'eu', dmg: 999 },
    maxBattleDamage: 5000,
  };
  assert.equal(Ps.archiveAccount(s, 111, 'eu'), true);
  const hist = s.historySectionsByAccount['111:eu'].historySections;
  assert.deepEqual(Object.keys(hist.celebrated), ['own']);
  assert.deepEqual(Object.keys(hist.masteryByTank), ['1']);
  assert.deepEqual(Object.keys(hist.replayMasteryByTank), ['3']);
  assert.deepEqual(Object.keys(hist.replayStreamSources), ['a']);
  assert.equal(hist.lastBattle, null);
  // Свой последний бой архивируется как раньше.
  const s2 = { ...s, historySectionsByAccount: {}, lastBattle: { account_id: 111, region: 'eu' } };
  assert.equal(Ps.archiveAccount(s2, 111, 'eu'), true);
  assert.equal(s2.historySectionsByAccount['111:eu'].historySections.lastBattle.account_id, 111);
});

test('13:09 единый канон знака и потолков журнала экономики', () => {
  const P6 = require('../renderer/section-p6.js');
  const { createP6 } = require('../section-p6-main.js');
  const handlers = {};
  const store = { account: { account_id: 111, region: 'eu' }, ocrEconomy: [] };
  createP6({
    ipcMain: {
      handle: (n, fn) => {
        handlers[n] = fn;
      },
    },
    isPlainObj: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
    SectionA: { parseBattleResultText: () => ({}) },
    SectionP6: P6,
    getStore: () => store,
    saveStore: () => {},
    broadcast: () => {},
    log: () => {},
  }).registerIpc();
  const add = (input) => handlers['ocr-economy-add']({}, input);
  // Отрицательные кредиты ручным вводом — убыточный бой записывается.
  assert.equal(add({ tank: 'X', credits: '-500', xp: '100', durationMin: '5' }).ok, true);
  assert.equal(store.ocrEconomy.at(-1).credits, -500);
  // 2 000 000 приняты валидатором — модель их считает, не молчит.
  assert.equal(add({ tank: 'X', credits: '2000000', xp: '100', durationMin: '5' }).ok, true);
  const model = P6.economyModel(store.ocrEconomy);
  assert.equal(model.avgCredits, Math.round((2000000 - 500) / 2));
  // Длительность: один потолок у обработчика и валидатора, сообщение то же.
  const dur = add({ tank: 'X', credits: '1000', xp: '100', durationMin: '90' });
  assert.equal(dur.ok, false);
  assert.match(dur.message, /60/);
  assert.doesNotMatch(dur.message, /180/);
  // Границы канона поименно: кредиты ±10 000 000, опыт 0–100 000.
  assert.equal(
    P6.validateEconomyEntry({ credits: 10000000, xp: 100000, durationMin: 60 }, {}).ok,
    true,
  );
  assert.equal(P6.validateEconomyEntry({ credits: 10000001 }, {}).ok, false);
  assert.equal(
    P6.economyModel([{ tank: 'X', credits: -10000000, xp: 100000, durationMin: 5 }]).avgCredits,
    -10000000,
  );
  // Интерфейс: среднее опыта 20 000 и кредитов 2 000 000 — не прочерк.
  const sandbox = { console };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('renderer/section-p6-ui.js'), sandbox);
  const html = sandbox.SectionP6Ui.economyHtml(
    {},
    P6.economyModel([{ tank: 'X', credits: 2000000, xp: 20000, durationMin: 5 }]),
  );
  const head = html.match(/Средние кредиты \/ опыт за бой<\/span><b>([^<]+)<\/b>/)?.[1] || '';
  assert.match(head, /2\s000\s000/);
  assert.match(head, /20\s000/);
  assert.doesNotMatch(head, /—/);
});

test('13:39 палитра на языке интерфейса, поиск на трёх языках', () => {
  const PL = require('../renderer/premium-look.js');
  const en = PL.filterCommands('settings', true, 'en');
  assert.ok(en.some((c) => c.id === 'settings' && /settings/i.test(c.title)));
  assert.ok(PL.filterCommands('find player', true, 'en').some((c) => c.id === 'search'));
  assert.ok(PL.filterCommands('theme', true, 'en').some((c) => c.id === 'scheme'));
  const uk = PL.filterCommands('налаштування', true, 'uk');
  assert.ok(uk.some((c) => c.id === 'settings'));
  assert.ok(PL.filterCommands('оновити', true, 'uk').some((c) => c.id === 'refresh'));
  assert.ok(PL.filterCommands('знайти гравця', true, 'uk').some((c) => c.id === 'search'));
  // Русский запрос работает и при английском интерфейсе (запасной).
  assert.ok(PL.filterCommands('настройки', true, 'en').some((c) => c.id === 'settings'));
  // Подписи при английском не русские.
  const allEn = PL.filterCommands('', true, 'en');
  assert.equal(allEn.length, 14);
  assert.ok(allEn.every((c) => !/[а-яё]/i.test(c.title + c.hint)));
  const allUk = PL.filterCommands('', true, 'uk');
  assert.ok(allUk.every((c) => !/[ыэъ]/i.test(c.title + c.hint)));
});

test('13:54 подпись светофора называет решающую причину', () => {
  const wave = require('../renderer/desktop-wave103.js');
  const agg = require('../product-aggregates230.js');
  const cases = [
    [{ battles: 5000, winrate: 55 }, /нет данных об уроне/],
    [{ battles: 5000, winrate: 55, avgDamage: 1199 }, /урон ниже 1 200|урон ниже 1200/],
    [{ battles: 1000, winrate: 50, avgDamage: 900 }, /средний уровень/],
    [{ battles: 5000, wins: 2750, damage: 6000000 }, /5 000|5000/],
  ];
  for (const [p, re] of cases) {
    assert.match(wave.clanCandidateLight(p).label || '', re);
    assert.match(agg.clanCandidateLight(p).label || '', re);
  }
  const green = wave.clanCandidateLight(cases[3][0]).label;
  assert.match(green, /55/);
  assert.match(green, /1 200|1200/);
  // Строка дашборда несёт причину, а не только общую подпись цвета.
  const src = read('renderer/desktop-wave103.js');
  assert.match(src, /lightLabel|label/);
});

test('14:04 политика репутации называет Setup и Portable поименно', () => {
  const W = require('../win-env230.js');
  const pol = W.REPUTATION_POLICY;
  assert.match(pol.note, /Setup/);
  assert.match(pol.note, /Portable/);
  assert.ok(pol.submissionIds && 'setup' in pol.submissionIds && 'portable' in pol.submissionIds);
});

test('13:24 ноль console.log/debug в рендерере закреплён', () => {
  const files = fs.readdirSync(path.join(ROOT, 'renderer')).filter((f) => f.endsWith('.js'));
  const bad = [];
  for (const f of files) {
    const src = read(path.join('renderer', f));
    if (/console\.(log|debug)\s*\(/.test(src)) bad.push(f);
  }
  assert.deepEqual(bad, []);
  const index = read('renderer/index.html');
  assert.doesNotMatch(index, /console\.(log|debug)\s*\(/);
});

test('14:24 свёрнутое главное окно не перезаписывает монитор разворота', () => {
  const main = read('main.js');
  const save = main.slice(main.indexOf('const saveMainWinBoundsNow'));
  const chunk = save.slice(0, save.indexOf('flushBoundsSave'));
  assert.match(chunk, /isMinimized/);
  assert.doesNotMatch(chunk, /getDisplayMatching\(bdZE04\)/);
});

test('14:19 баннер остановленного rollout гасится при обновлении флагов', () => {
  const main = read('main.js');
  const fn = main.slice(main.indexOf('async function refreshFeatureFlags'));
  const chunk = fn.slice(0, fn.indexOf('async function uploadCrashDumps'));
  assert.match(chunk, /updateAvailable/);
  assert.match(chunk, /rollout/);
});

test('13:44 закреплённые ярлыки перецеливаются за прежней папкой', () => {
  const ps1 = read('tools/refresh-taskbar-icon.ps1');
  assert.match(ps1, /BLITZ_PREVIOUS_EXE_PATH/);
  const nsi = fs.readFileSync(path.join(ROOT, '..', 'installer.nsi'), 'utf8');
  assert.match(nsi, /BLITZ_PREVIOUS_EXE_PATH/);
});

test('12:49 чеклист отката не обещает откат latest.yml клиентам', () => {
  const checklist = fs.readFileSync(path.join(ROOT, '..', 'RELEASE-CHECKLIST.md'), 'utf8');
  assert.doesNotMatch(checklist, /OTA-фейлы — откат latest\.yml/);
  assert.match(checklist, /stagingPercentage|процент/);
});

test('живой запуск: объявление A12Main не закомментировано', () => {
  const main = read('main.js');
  assert.match(main, /const A12Main = lazyRequire\('\.\/section-a12-main\.js'\)/);
  assert.doesNotMatch(main, /\/\/[^\n]*const A12Main =/);
  // Класс целиком: ни одно объявление require не стоит после // в строке main.
  const bad = main
    .split('\n')
    .filter((l) =>
      /\/\/[^'"]*\b(const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(require|lazyRequire)\(/.test(l),
    );
  assert.deepEqual(bad, []);
});

test('15:04 снимки канала: дыра 9–10 Dec названа, срок 400 един, засеянная строка помечена как дефект', () => {
  const doc = read('docs/snapshots-channel234.md');
  assert.match(doc, /9 Dec 2026 и 10 Dec 2026/);
  assert.match(doc, /SNAPSHOT_KEEP_DAYS = 400/);
  assert.match(doc, /120 дней каноном не является/);
  assert.match(doc, /83860 из 100000/);
  assert.match(doc, /source: "seeded"/);
  const core = read('main-core2-230.js');
  assert.match(core, /const SNAPSHOT_KEEP_DAYS = 400;/);
});

test('15:09 сброс настроек называет настройки ИИ нетронутыми, мёртвой ветки автозапуска нет', () => {
  // ПAN-234: текст живёт в настоящем источнике — CONFIRMATIONS вынесены
  // пакетом AF в renderer/pd228-confirmations.js; проверяем источник,
  // регистрацию модуля и живой реэкспорт, а не копию текста в pd228.js.
  const confirmations = read('renderer/pd228-confirmations.js');
  assert.match(confirmations, /настройки ИИ \(включение, провайдер, модель и локальный режим\)/);
  const html = read('renderer/index.html');
  assert.ok(
    html.indexOf('<script src="pd228-confirmations.js" defer></script>') >= 0 &&
      html.indexOf('pd228-confirmations.js') < html.indexOf('<script src="pd228.js"'),
    'pd228-confirmations.js грузится перед pd228.js',
  );
  const ordering = read('asar-ordering.txt').split('\n');
  assert.ok(
    ordering.indexOf('renderer/pd228-confirmations.js') >= 0 &&
      ordering.indexOf('renderer/pd228-confirmations.js') < ordering.indexOf('renderer/pd228.js'),
    'asar-ordering: pd228-confirmations перед pd228',
  );
  const startup = read('startup230.js');
  assert.ok(
    startup.indexOf("'renderer/pd228-confirmations.js'") >= 0 &&
      startup.indexOf("'renderer/pd228-confirmations.js'") < startup.indexOf("'renderer/pd228.js'"),
    'startup integrity: pd228-confirmations перед pd228',
  );
  const Pd = require('../renderer/pd228.js');
  assert.equal(Pd.CONFIRMATIONS, require('../renderer/pd228-confirmations.js'), 'реэкспорт ===');
  assert.match(
    Pd.CONFIRMATIONS['reset-settings'].kept,
    /настройки ИИ \(включение, провайдер, модель и локальный режим\)/,
  );
  const main = read('main.js');
  assert.doesNotMatch(main, /prevAutostartVQ05/);
});

test('15:14 откат установщика возвращает дату установки или удаляет поле', () => {
  const fs2 = require('node:fs');
  const nsi = fs2.readFileSync(
    require('node:path').join(__dirname, '..', '..', 'installer.nsi'),
    'utf8',
  );
  // ПBA234: запись и удаление даты — один раз в едином макросе
  // полей, макрос вставлен в оба отката поименно.
  const restores =
    nsi.match(/WriteRegStr HKLM "\$\{UNINST_KEY\}" "InstallDate" "\$PrevInstallDate"/g) || [];
  assert.equal(restores.length, 1);
  const deletes = nsi.match(/DeleteRegValue HKLM "\$\{UNINST_KEY\}" "InstallDate"/g) || [];
  assert.equal(deletes.length, 1);
  const inserts = nsi.match(/!insertmacro RestorePrevRegistrationFields234/g) || [];
  assert.equal(inserts.length, 2);
});
