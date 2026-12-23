// desktop-wave103.test.cjs — волна 103: ПВ1 ПП1 ПД1 ПИ1 ПО1
// ПКОН2-4 DEL-H2 UP-H4 MAXC4-10 ПБА229B. Свежий store не нужен:
// чистые функции + текстовый аудит wiring, цветов не вводим.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const M = require('../renderer/desktop-wave103.js');
const WinEnv = require('../win-env230.js');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const index = read('renderer/index.html');
const main = read('main.js');
const pkg = JSON.parse(read('package.json'));

test('ПВ1: системная тема, явный выбор сильнее, nativeTheme wiring', () => {
  assert.deepEqual(M.effectiveScheme('system', true), { scheme: 'dark', source: 'system' });
  assert.deepEqual(M.effectiveScheme('system', false), { scheme: 'light', source: 'system' });
  assert.deepEqual(M.effectiveScheme('light', true), { scheme: 'light', source: 'user' });
  assert.deepEqual(M.effectiveScheme('junk', null), { scheme: 'dark', source: 'default' });
  assert.match(main, /nativeTheme\.themeSource = 'system'/);
  assert.match(main, /nativeTheme\.on\('updated'/);
  assert.match(main, /\['dark', 'light', 'system'\]\.includes\(s\.colorScheme\)/);
  assert.match(index, /data-scheme-btn="system"/);
  assert.match(index, /DesktopWave103\.effectiveScheme\('system'/);
});

test('ПП1: timeline попапа и glTF/meshopt честный fallback', () => {
  const t = M.popupTimeline({ durationMs: 320 });
  assert.equal(t.motion, 'full');
  assert.ok(t.totalMs > 320 && t.steps.length === 3);
  assert.deepEqual(M.popupTimeline({ reducedMotion: true }).totalMs, 0);
  assert.equal(M.gltfModelVerdict({ hasModelFile: false }).renderer, 'own-canvas-viewer');
  assert.equal(
    M.gltfModelVerdict({ hasModelFile: true, extensionsUsed: ['EXT_meshopt_compression'] })
      .renderer,
    'gltf-meshopt',
  );
});

test('ПД1: токены без цветов, применены в CSS всех тем', () => {
  const css = M.tokensCss();
  assert.match(css, /--bs-ease-standard/);
  assert.match(css, /--bs-shadow-md/);
  assert.doesNotMatch(css, /--bs-(bg|text|accent)/);
  assert.match(index, /--bs-ease-standard:cubic-bezier/);
  assert.match(index, /transition:box-shadow var\(--bs-motion-base\)/);
});

test('ПИ1: контракт кэша шлюза без секретов, exact-cache на месте', () => {
  const ok = M.aiGatewayCachePlan({ factsHash: 'a'.repeat(32), model: 'workers-ai-70b' });
  assert.equal(ok.ok, true);
  assert.match(ok.cacheKey, /^ai:workers-ai-70b:a{32}$/);
  assert.equal(M.aiGatewayCachePlan({ factsHash: 'сырой промпт', model: 'x' }).ok, false);
  assert.equal(M.aiGatewayCachePlan({ factsHash: 'a'.repeat(32), model: 'api-key' }).ok, false);
  assert.match(main, /aiExact\.lookup/);
});

test('ПО1: sidecar/capture только Windows+флаг, fallback честный', () => {
  assert.equal(
    M.ocrSidecarPlan({ platform: 'linux', flagEnabled: true }).windowsMediaOcr,
    'unavailable',
  );
  assert.equal(
    M.ocrSidecarPlan({ platform: 'win32', flagEnabled: false }).windowsCapture,
    'unavailable',
  );
  assert.equal(
    M.ocrSidecarPlan({ platform: 'win32', flagEnabled: true }).windowsMediaOcr,
    'sidecar-prototype',
  );
});

test('ПКОН2: скрим и клан из загруженных данных, карточка в Прогрессе', () => {
  const s = M.scrimSummary([
    { result: 'win' },
    { win: false },
    { result: 'draw' },
    { result: 'junk' },
  ]);
  assert.deepEqual([s.battles, s.wins, s.losses, s.draws, s.winratePct], [3, 1, 1, 1, 33.33]); // DH1349-HU01: ничья в знаменателе, 1/3
  const clan = M.clanCardModel({
    tag: 'ABC',
    members: [1, 2],
    averages: { winrate: 55.25, avgDamage: 1500.4 },
  });
  // Фаза31: модель честно называет неполноту/покрытие средних и own
  // (YF02/YF08/NA06) — поля в ожидании поименно, значения из фактов.
  assert.deepEqual(clan, {
    tag: 'ABC',
    name: null,
    members: 2,
    region: null,
    avgWinratePct: 55.25,
    avgDamage: 1500,
    updatedAt: null,
    own: null,
    stale: false,
    dropped: 0,
    duplicates: 0,
    missingCareers: 0,
    invalidCareers: 0,
    truncated: false,
    expectedMembers: null,
    countMismatch: false,
    incomplete: false,
    winrateMembers: null,
    damageMembers: null,
  });
  assert.equal(M.clanCardModel(null), null);
  assert.match(index, /DesktopWave103\.progressCardHtml/);
});

test('ПКОН3: схема брони зоны, угол 90 — честное null', () => {
  const zones = M.armorSchemeZones({ angleDeg: 60, hullFront: 100, hullSide: 50 });
  assert.equal(zones[0].effectiveMm, 200);
  assert.equal(zones[2].nominalMm, null);
  assert.equal(M.armorSchemeZones({ angleDeg: 90, hullFront: 100 })[0].effectiveMm, null);
  assert.match(index, /tankLabHtml\(\)/);
});

test('ПКОН4: розыгрыш и турнир, пустые данные не выдумываются', () => {
  const d = M.drawCalc({ tries: 10, chancePct: 10, pricePerTry: 5 });
  assert.equal(d.expected, 1);
  assert.equal(d.probAtLeastOnePct, 65.13);
  assert.equal(d.totalCost, 50);
  assert.equal(M.drawCalc({ tries: 0, chancePct: 10 }), null);
  const b = M.tournamentBracket([
    { name: 'A', rating: 10 },
    { name: 'B', rating: 30 },
    { name: 'C', rating: 20 },
  ]);
  /* П25CI-PG04: пропуск — сильнейшей B, пара C-A (было ожидание
     дефекта: bye средней C и пара B-A) */
  assert.equal(b.bye.name, 'B');
  assert.equal(b.pairs[0][0].name, 'C');
  assert.equal(b.pairs[0][1].name, 'A');
  assert.equal(M.tournamentBracket([]).pairs.length, 0);
});

test('DEL-H2: один контрол функции на экран, подписи различают', () => {
  const audit = M.duplicateControlAudit([
    { name: 'настройки', functions: ['save-key', 'check-key-without-save', 'license'] },
    { name: 'главная', functions: ['find-clan', 'open-license'] },
    { name: 'вход', functions: ['save-key', 'check-key-without-save', 'find-clan'] },
  ]);
  assert.equal(audit.ok, true);
  assert.equal(
    M.duplicateControlAudit([{ name: 'x', functions: ['license', 'license'] }]).ok,
    false,
  );
  assert.match(index, /Проверить без сохранения/);
  assert.match(index, /Открыть лицензию/);
  assert.equal((index.match(/id="btnSearchClanMain"/g) || []).length, 1);
  assert.equal((index.match(/id="btnSearchClan"/g) || []).length, 1);
});

test('UP-H4: викторина/миксер во вкладке Игры, не в Прогрессе', () => {
  assert.deepEqual(M.gamesTabModel().controls, ['btnQuizExe', 'btnMixerExe']);
  assert.match(index, /id="tabGames"/);
  assert.match(index, /function gamesHtmlExe\(\)/);
  const progress = index.slice(
    index.indexOf('function progressHtmlExe()'),
    index.indexOf('function gamesHtmlExe()'),
  );
  assert.doesNotMatch(progress, /btnQuizExe|btnMixerExe/);
  assert.equal((index.match(/id="btnQuizExe"/g) || []).length, 1);
});

test('MAXC4-10: политики win-env + wiring main/installer', () => {
  // MAXC4 mixed-DPI two-pass
  const plan = WinEnv.twoPassBoundsPlan({
    bounds: { x: 2000, y: 100, width: 400, height: 60 },
    workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
    scaleFactor: 1.5,
  });
  assert.equal(plan.createHidden, true);
  assert.equal(plan.physical.width, 600);
  assert.equal(WinEnv.boundsWithinTolerance(plan.target, plan.target, 2), true);
  // Фаза31: two-pass на win (ready-to-show), форма та же: показ без
  // фокуса, затем setBounds снимка b103.
  assert.match(main, /win\.showInactive\(\); win\.setBounds\(b103\)/);
  assert.match(main, /toastWin\.setBounds/);
  // MAXC5 proxy/cert
  const proxy = WinEnv.proxyPathsVerdict({ renderer: true, main: true, updater: false });
  assert.deepEqual(proxy.failed, ['updater']);
  assert.match(main, /setProxy\(\{ mode: 'system' \}\)/);
  assert.match(main, /certificate-error/);
  assert.match(main, /callback\(false\)/);
  // MAXC6 long paths
  const lp = WinEnv.longPathCheck({
    manifestText: 'ManifestLongPathAware true <longPathAware>true</longPathAware>',
    profilePath: 'C:\\' + 'x'.repeat(210),
  });
  assert.equal(lp.nsisLongPathAware, true);
  assert.equal(lp.appLongPathAware, true);
  assert.equal(lp.deepProfile, true);
  const installer = fs.readFileSync(path.join(SRC, '..', 'installer.nsi'), 'utf8');
  assert.match(installer, /^ManifestLongPathAware true$/m);
  // MAXC7 DND
  assert.equal(WinEnv.dndDeliveryVerdict({ popupShown: true }).delivered, true);
  assert.equal(WinEnv.dndDeliveryVerdict({ popupShown: false }).toastIsDelivery, false);
  assert.match(main, /alwaysOnTop: true, skipTaskbar: true, show: false/);
  // MAXC8 OneDrive/CFA
  assert.equal(WinEnv.cloudFileErrorVerdict({ placeholder: true }).kind, 'onedrive-placeholder');
  assert.equal(WinEnv.cloudFileErrorVerdict({ code: 'EPERM' }).kind, 'controlled-folder-access');
  // MAXC9 RDP/display churn
  const churn = WinEnv.displayChurnPlan({
    bounds: { x: 5000, y: 100, width: 400, height: 60 },
    displays: [{ id: 1, primary: true, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
    wasMaximized: true,
  });
  assert.equal(churn.moved, true);
  assert.equal(churn.restoreMaximized, false);
  assert.match(main, /display-added.*display-removed.*display-metrics-changed/s);
  // MAXC10 OS policy
  assert.equal(WinEnv.osPolicy({ build: 19045 }).supported, 'legacy');
  assert.equal(WinEnv.osPolicy({ build: 26100 }).supported, true);
  assert.match(WinEnv.osPolicy({ build: 19045 }).detail, /14 октября 2025/);
});

test('ПБА229B P3: бюджет canvas, онбординг id и демо-пометки на месте', () => {
  assert.equal(M.canvasBudget({ frameMs: 16 }).particleScale, 1);
  assert.equal(M.canvasBudget({ frameMs: 60 }).background, 'paused');
  assert.equal(M.canvasBudget({ reducedMotion: true }).particleScale, 0);
  assert.match(index, /DesktopWave103\.canvasBudget/);
  for (const id of ['wObMain', 'wObSession', 'wObMini', 'wObSkip']) {
    assert.match(index, new RegExp(id));
  }
});

test('упаковка и гигиена: build.files, модуль ≤600, main не вырос, без пустых catch', () => {
  assert.ok(
    pkg.build.files.includes('renderer/desktop-wave103.js') ||
      pkg.build.files.includes('renderer/**/*'),
    'renderer/desktop-wave103.js покрыт build.files (фаза31: glob renderer/**/*)',
  );
  assert.ok(pkg.build.files.includes('renderer/**/*'));
  const mod = read('renderer/desktop-wave103.js');
  assert.ok(
    mod.split('\n').length - 1 <= capFor('renderer/desktop-wave103.js', 600),
    'модуль сверх cap',
  ); // фаза32
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main не вырос');
  assert.doesNotMatch(mod, /catch\s*\{\s*\}/);
  assert.doesNotMatch(mod, /catch\s*\([^)]*\)\s*\{\s*\}/);
  assert.match(index, /desktop-wave103\.js/);
  // дельта винрейта остаётся %, цвета порогов не тронуты этим пакетом
  assert.match(M.progressCardHtml({ sessionBattles: [{ win: true }] }), /винрейт 100%/);
});

test('ПКЛ1: дашборд клана — светофор, невозможное «—», карточка с датой', () => {
  const dash = M.clanDashboardModel(
    {
      tag: 'AUDIT',
      name: 'Buyer Audit',
      updatedAt: '2026-12-13T00:00:00.000Z',
      averages: { winrate: 140, avgDamage: -5 },
      careers: [
        { nickname: 'Pro', battles: 6000, winrate: 60, avgDamage: 1800 },
        { nickname: 'Mid', battles: 2000, winrate: 52, avgDamage: 1100 },
        { nickname: 'Bad', battles: -1, winrate: 140, avgDamage: -5 },
      ],
    },
    [{ nickname: 'Cand', battles: 100, winrate: 40, avgDamage: 500 }],
  );
  assert.deepEqual(dash.counts, { green: 1, yellow: 1, red: 0, gray: 1 });
  assert.equal(dash.card.avgWinratePct, null);
  assert.equal(dash.card.avgDamage, null);
  assert.equal(dash.members[2].winratePct, null);
  assert.equal(dash.candidates[0].light, 'red');
  const html = M.progressCardHtml({
    clan: {
      tag: 'AUDIT',
      name: 'Buyer Audit',
      updatedAt: '2026-12-13T00:00:00.000Z',
      members: [1],
      careers: [{ nickname: 'Pro', battles: 6000, winrate: 60, avgDamage: 1800 }],
    },
    candidates: [],
  });
  assert.match(html, /Клановый дашборд \(локально\)/);
  assert.match(html, /AUDIT Buyer Audit/);
  assert.match(html, /обновлено 13.12.2026/);
  assert.match(html, /зелёный — 5 000\+ боёв, винрейт 55%\++, урон 1 200\+/);
  const main = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '..', 'main.js'),
    'utf8',
  );
  assert.match(main, /tag: \(mem\.clan\?\.tag\)/);
});
