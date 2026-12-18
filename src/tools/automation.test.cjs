// automation.test.cjs — пакет ПА 2.2.8: автоматизация ответов и
// быстрый фикс. Первая фаза — свежий store с дефолтами (урок 2.2.6 №2:
// тесты не включают переключатели перед проверкой). Дальше: сигнатура,
// триаж, rollout, kill-switch, безопасный режим, реестр инцидентов.
// Запуск: node --test tools/automation.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../automation.js');
const Stability = require('../stability.js');
const Diagnostics = require('../diagnostics.js');
const CareerFloor = require('../career-floor.js');

const SRC = path.join(__dirname, '..');

// --- Фаза 1: свежие дефолты, ничего не включено руками ---
test('ПА фаза 1: дефолты флагов = реестр, сырая фича выкл, выпущенные вкл', () => {
  for (const f of A.FEATURE_FLAG_REGISTRY) {
    assert.equal(Stability.FLAG_DEFAULTS[f.name], f.defaultOn, f.name);
    // Офлайн без кэша: evaluateFlag(null) = defaults.
    assert.equal(Stability.evaluateFlag(null, f.name, 'seed'), f.defaultOn, f.name);
  }
  assert.equal(Stability.FLAG_DEFAULTS.crashDumpUpload, false);
});

test('ПА фаза 1: свежий store — widgetShowTank по умолчанию включён', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  // ПД: дефолты виджета — один источник renderer/pd228.js, свежий store собирается из него.
  assert.equal(require('../renderer/pd228.js').widgetDefaults().widgetShowTank, true);
  assert.ok(main.includes('...Pd228.widgetDefaults()'));
  assert.match(main, /errorReporting: false/); // opt-in: свежий профиль не шлёт отчёты без согласия
});

// --- 1. Сигнатура ---
test('ПА-1: сигнатура стабильна при числах/кавычках/строках стека, зависит от версии и экрана', () => {
  const e1 = {
    name: 'TypeError',
    message: "Cannot read 'x' of 42 items",
    stack: 'TypeError: x\n    at render (C:\\Users\\bob\\app\\main.js:10:5)',
  };
  const e2 = {
    name: 'TypeError',
    message: "Cannot read 'y' of 7 items",
    stack: 'TypeError: x\n    at render (C:\\Users\\alice\\app\\main.js:99:1)',
  };
  const s1 = A.errorSignature(e1, { version: '2.2.8', screen: 'main' });
  assert.equal(s1, A.errorSignature(e2, { version: '2.2.8', screen: 'main' }));
  assert.match(s1, /^[0-9a-f]{16}$/);
  assert.notEqual(s1, A.errorSignature(e1, { version: '2.2.7', screen: 'main' }));
  assert.notEqual(s1, A.errorSignature(e1, { version: '2.2.8', screen: 'widget' }));
  // Свободный текст экрана не протекает в сигнатуру.
  assert.equal(
    A.errorSignature(e1, { version: '2.2.8', screen: 'ник-игрока' }),
    A.errorSignature(e1, { version: '2.2.8', screen: 'unknown' }),
  );
});

test('ПА-1: суффикс сигнатуры уезжает в отчёт и не ломает дедуп-отпечаток', () => {
  const err = { name: 'Error', message: 'boom 123', stack: 'at f (main.js:1:1)' };
  const suffix = A.signatureSuffix(A.errorSignature(err, { version: '2.2.8' }), 'crash');
  const built = Diagnostics.buildReport({
    kind: 'error',
    version: '2.2.8',
    platform: 'win32',
    arch: 'x64',
    installId: 'a'.repeat(64),
    error: err,
    errorRepeats: 3,
    errorSignatureSuffix: suffix,
    diagnostics: [],
    counters: {},
  });
  assert.equal(built.ok, true);
  assert.match(
    built.report.error.message,
    /\[повторов подавлено: 3\] \[сигнатура: [0-9a-f]{16}; класс: crash\]$/,
  );
  // Отпечаток очереди одинаков с суффиксом и без.
  assert.equal(Diagnostics.errorFingerprint(built.report.error), Diagnostics.errorFingerprint(err));
  // Мусорный суффикс не уезжает.
  const bad = Diagnostics.buildReport({
    kind: 'error',
    version: '2.2.8',
    platform: 'win32',
    arch: 'x64',
    installId: 'a'.repeat(64),
    error: err,
    errorSignatureSuffix: ' [сигнатура: hack; класс: crash]',
    diagnostics: [],
    counters: {},
  });
  assert.doesNotMatch(bad.report.error.message, /hack/);
});

// --- 2. Триаж ---
test('ПА-2: classifyIncident — все классы, порядок правил', () => {
  assert.equal(A.classifyIncident({ message: 'ENOTFOUND api' }).class, 'network');
  assert.equal(A.classifyIncident({ message: 'timeout' }).class, 'network');
  assert.equal(A.classifyIncident({ message: 'INVALID_APPLICATION_ID' }).class, 'key');
  assert.equal(A.classifyIncident({ statusCode: 401 }).class, 'key');
  assert.equal(A.classifyIncident({ statusCode: 429 }).class, 'api');
  assert.equal(A.classifyIncident({ statusCode: 503 }).class, 'api');
  assert.equal(A.classifyIncident({ message: 'checksum mismatch store.json' }).class, 'integrity');
  assert.equal(A.classifyIncident({ message: 'render-process-gone crashed' }).class, 'crash');
  assert.equal(A.classifyIncident({ message: 'updater: latest.yml 404' }).class, 'update');
  assert.equal(A.classifyIncident({ message: 'trial expired' }).class, 'licence');
  assert.equal(A.classifyIncident({ message: 'что-то странное' }).class, 'unknown');
  // Целостность раньше сети: битый файл выглядит как fetch-fail.
  assert.equal(
    A.classifyIncident({ message: 'integrity-failure fetch failed' }).class,
    'integrity',
  );
  for (const cls of A.INCIDENT_CLASSES) {
    const r = A.classifyIncident({ kind: cls === 'unknown' ? '' : cls });
    assert.ok(r.title && r.cause && r.nextStep && r.autoAction, cls);
  }
});

test('ПА-2: triageDiagnostics — fail раньше warn, дубли классов схлопнуты', () => {
  const tri = A.triageDiagnostics([
    { id: 'snapshots', status: 'warn', detail: 'сеть недоступна' },
    { id: 'integrity', status: 'fail', detail: 'битые файлы' },
    { id: 'internet', status: 'fail', detail: 'нет интернета' },
    { id: 'widget', status: 'ok', detail: '' },
  ]);
  assert.equal(tri.ok, false);
  assert.equal(tri.incidents[0].status, 'fail');
  const network = tri.incidents.find((i) => i.class === 'network');
  assert.deepEqual(network.checks.sort(), ['internet', 'snapshots']);
  // Headline — по тяжести класса, не по порядку проверок (ПА2).
  assert.equal(tri.incidents[0].class, 'integrity');
  assert.match(tri.headline, /Файлы приложения повреждены/);
  assert.equal(A.triageDiagnostics([{ id: 'widget', status: 'ok' }]).ok, true);
});

// --- 4. Rollout ---
test('ПА-4: rolloutDecision — ступени 1→10→50→100, hold и stop', () => {
  assert.deepEqual(A.ROLLOUT_STAGES, [1, 10, 50, 100]);
  // AM02: advance требует телеметрии — без данных краш-кластера и
  // обновлений rollout не растёт (отсутствие данных не здоровье).
  const ready = {
    hoursAtStage: 25,
    reportingInstalls: 80,
    newCrashClusterInstalls: 0,
    updateAttempts: 80,
    updateErrors: 0,
  };
  assert.equal(A.rolloutDecision({ currentPct: 1, ...ready }).nextPct, 10);
  assert.equal(A.rolloutDecision({ currentPct: 10, ...ready }).nextPct, 50);
  assert.equal(A.rolloutDecision({ currentPct: 50, ...ready }).nextPct, 100);
  assert.equal(A.rolloutDecision({ currentPct: 100, ...ready }).action, 'done');
  // Мало наблюдения или установок — hold, процент не растёт.
  const hold = A.rolloutDecision({ currentPct: 10, hoursAtStage: 2, reportingInstalls: 80 });
  assert.equal(hold.action, 'hold');
  assert.equal(hold.nextPct, 10);
  assert.equal(
    A.rolloutDecision({ currentPct: 10, hoursAtStage: 25, reportingInstalls: 3 }).action,
    'hold',
  );
  // Всплеск краш-кластера — stop на предыдущую ступень даже при готовности.
  const stop = A.rolloutDecision({ currentPct: 10, ...ready, newCrashClusterInstalls: 10 });
  assert.equal(stop.action, 'stop');
  assert.equal(stop.nextPct, 1);
  // Первая ступень при всплеске — полный стоп для новых (0%).
  assert.equal(
    A.rolloutDecision({ currentPct: 1, ...ready, newCrashClusterInstalls: 25 }).nextPct,
    0,
  );
  // Ошибки обновления >5% от 20+ попыток — stop. Малая выборка с
  // ошибками — hold, не advance (ПА2/№243: 9/10 — не доказательство,
  // что расти безопасно, ждём выборку от 20 попыток).
  assert.equal(
    A.rolloutDecision({ currentPct: 50, ...ready, updateAttempts: 100, updateErrors: 6 }).action,
    'stop',
  );
  assert.equal(
    A.rolloutDecision({ currentPct: 50, ...ready, updateAttempts: 10, updateErrors: 9 }).action,
    'hold',
  );
});

// --- 5. Kill switch ---
test('ПА-5: флаг выкл — фича молчит; офлайн/битый JSON — кэш или defaults', () => {
  const killed = Stability.parseFeatureFlags({ flags: { popupModel3d: false, aiAdvice: true } });
  assert.equal(Stability.evaluateFlag(killed, 'popupModel3d', 'seed'), false);
  assert.equal(Stability.evaluateFlag(killed, 'aiAdvice', 'seed'), true);
  assert.equal(Stability.parseFeatureFlags('{битый json'), null);
  assert.equal(Stability.evaluateFlag(null, 'popupModel3d', 'seed'), true);
  assert.equal(Stability.evaluateFlag(null, 'crashDumpUpload', 'seed'), false);
  // Rollout флага: 0% — никто, 100% — все.
  const zero = Stability.parseFeatureFlags({ flags: { aiAdvice: { enabled: true, rollout: 0 } } });
  assert.equal(Stability.evaluateFlag(zero, 'aiAdvice', 'seed'), false);
  // Гейты в main.js реально подключены, а не только реестр.
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.match(main, /flagEnabled\('popupModel3d'\)/);
  assert.match(main, /flagEnabled\('aiAdvice'\)/);
  assert.match(main, /flagEnabled\('deltaUpdate'\)/);
  assert.match(main, /flagEnabled\('crashDumpUpload'\)/);
});

// --- 6. Безопасный режим ---
test('ПА-6: safeModePlan — краш-луп включает план, обычный запуск нет', () => {
  assert.equal(A.safeModePlan({ unstableBoots: 1 }).active, false);
  const plan = A.safeModePlan({ autoSafeMode: true });
  assert.equal(plan.active, true);
  assert.deepEqual(plan.disabledFlags, A.SAFE_MODE_DISABLED_FLAGS);
  assert.match(plan.userText, /безопасный режим/);
  assert.match(plan.userText, /переустановите/);
  // Boot-маркер: 3 нестабильных бута подряд — авто-безопасный режим.
  let marker = null;
  let boot = null;
  for (let i = 0; i < 4; i++) {
    boot = Stability.bootDecision(marker, 1_700_000_000_000 + i * 60_000);
    marker = boot.marker;
  }
  assert.equal(boot.autoSafeMode, true);
  assert.equal(boot.disableHw, true);
});

// --- 7/8. Самовосстановление и авто-ответ ---
test('ПА-7: store-corruption — checksum ловит порчу, legacy принимается', () => {
  const good = Stability.withChecksum({ settings: { widgetShowTank: true } });
  assert.equal(Stability.verifyChecksum(good).ok, true);
  const corrupt = { ...good, settings: { widgetShowTank: false } };
  assert.deepEqual(Stability.verifyChecksum(corrupt), { ok: false, reason: 'mismatch' });
  assert.equal(Stability.verifyChecksum({ settings: {} }).reason, 'legacy');
  // Карантин даже без живой .bak и честная запись — в main.js.
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.match(main, /noteRecovery\('store-defaults'\)/);
  assert.match(main, /noteRecovery\('store-bak'\)/);
  assert.match(main, /noteRecovery\('flags-reset'\)/);
  assert.ok(A.recoveryNotice('store-bak').length > 10);
  assert.equal(A.recoveryNotice('нет-такого'), '');
});

test('ПА-8: dataStatusText — статус и свежесть вместо сырой ошибки', () => {
  const at = new Date(2026, 11, 12, 7, 5).getTime();
  const sameDay = new Date(2026, 11, 12, 9, 0).getTime();
  const text = A.dataStatusText({ message: 'ENOTFOUND', lastGoodAt: at, nowMs: sameDay });
  assert.match(text, /Нет связи — данные на 07:05/);
  // Не сегодняшние данные — с датой, иначе выглядят свежими (ПЛОК4).
  const stale = A.dataStatusText({
    message: 'ENOTFOUND',
    lastGoodAt: at,
    nowMs: new Date(2026, 11, 13, 9, 0).getTime(),
  });
  assert.match(stale, /Нет связи — данные на 12\.12 07:05/);
  assert.doesNotMatch(text, /ENOTFOUND/);
  assert.match(A.dataStatusText({ message: 'timeout' }), /сохранённых данных пока нет/);
});

// --- 3. Реестр инцидентов ---
test('ПА-3: реестр инцидентов — у каждого класса есть живой тест-сторож', () => {
  assert.ok(A.KNOWN_INCIDENTS.length >= 8);
  for (const inc of A.KNOWN_INCIDENTS) {
    const file = path.join(SRC, inc.guardFile);
    assert.ok(fs.existsSync(file), inc.id + ': нет файла ' + inc.guardFile);
    const body = fs.readFileSync(file, 'utf8');
    assert.ok(body.includes(inc.guardMarker), inc.id + ': нет маркера ' + inc.guardMarker);
  }
});

test('ПА-3: миграция widgetShowTank одноразовая, безусловного сброса нет', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  // widgetShowTankRepaired226 — guard одноразового ремонта.
  // ПDV4-230: guard в любом регистре ('TRUE' из синка), ремонт один раз.
  assert.match(main, /!guardOn\(st\.widgetShowTankRepaired226\)/);
  assert.match(main, /st\.widgetShowTank === false\) st\.widgetShowTank = true/);
  // Единственное присваивание false — в selftest миграции, не в проде.
  const assigns = main.match(/settings\.widgetShowTank = false/g) || [];
  assert.equal(assigns.length, 1);
  const migBody = main.slice(
    main.indexOf('function migrateStore222()'),
    main.indexOf('migrateStore222();'),
  );
  assert.doesNotMatch(migBody, /widgetShowTank = false/);
});

test('ПА-3: отзыв счётчиков сервером не роняет карьеру ниже пола', () => {
  const prev = { accountId: 1, regularBattles: 1000, wins: 600, ratedBattles: 500, ratedWins: 300 };
  const revoked = { accountId: 1, regularBattles: 1000, wins: 600, ratedBattles: 0, ratedWins: 0 };
  const out = CareerFloor.applyCareerFloor(revoked, { prev, accountId: 1 });
  assert.ok(out.career.ratedBattles >= 500, 'rated не упал ниже пола');
  assert.ok(out.career.totalBattles >= 1500, 'total не упал');
});

test('ПА-3: wgBase обычный режим — настоящий URL без рекурсии, тестовый — мок', () => {
  // Регрессия мега-аудита 12 Dec 07:19: else-ветка wgBase вызывала
  // саму себя, первый запрос к WG падал со stack overflow.
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const grab = (name) => {
    const line = main.split('\n').find((l) => l.startsWith('function ' + name + '('));
    assert.ok(line, name + ' найден в main.js');
    return line;
  };
  // Фаза31: wgBase зовёт testOverride — извлекаем и его, как в main.
  const src = [grab('isTestMode'), grab('testOverride'), grab('apiHost'), grab('wgBase')].join(
    '\n',
  );
  assert.doesNotMatch(grab('wgBase'), /: wgBase\(/);
  const saved = { ...process.env };
  try {
    for (const k of Object.keys(process.env)) {
      if (k.startsWith('BLITZ_TEST')) delete process.env[k];
    }
    // Фаза31: isTestMode/wgBase читают app.isPackaged (тестовый режим
    // в packaged не включается средой) — harness даёт app как в main.
    const wgBase = new Function('app', 'BLITZ_E2E_MODE', src + '\n; return wgBase;')(
      { isPackaged: false },
      false,
    ); // nosemgrep: blitz-no-eval blitz-new-function -- тест: извлечение функции из исходника main.js
    assert.equal(wgBase('eu'), 'https://api.wotblitz.eu');
    assert.equal(wgBase('na'), 'https://api.wotblitz.com');
    assert.equal(wgBase('asia'), 'https://api.wotblitz.asia');
    assert.equal(wgBase(undefined), 'https://api.wotblitz.eu');
    process.env.BLITZ_TEST_WG_BASE = 'http://127.0.0.1:9999/';
    assert.equal(wgBase('eu'), 'http://127.0.0.1:9999');
  } finally {
    for (const k of Object.keys(process.env)) {
      if (k.startsWith('BLITZ_TEST')) delete process.env[k];
    }
    Object.assign(process.env, saved);
  }
});

// --- ПА2 2.2.9: остаточные дефекты deep-analysis 12 Dec 11:46 ---
test('ПА2: rollout не воскресает из стопа/мусора, битая выборка — hold', () => {
  const ready = { hoursAtStage: 999, reportingInstalls: 999 };
  assert.equal(A.rolloutDecision({ currentPct: 0, ...ready }).action, 'stop'); // CD-HB01: 0% блокирует и ручную загрузку
  assert.equal(A.rolloutDecision({ currentPct: 0, ...ready }).nextPct, 0);
  assert.equal(A.rolloutDecision({ currentPct: 'junk', ...ready }).action, 'hold');
  assert.equal(A.rolloutDecision({ currentPct: 5, ...ready }).action, 'hold');
  assert.equal(
    A.rolloutDecision({ currentPct: 10, ...ready, updateAttempts: 19, updateErrors: 19 }).action,
    'hold',
  );
  assert.equal(
    A.rolloutDecision({ currentPct: 10, ...ready, updateAttempts: 10, updateErrors: 50 }).action,
    'hold',
  );
  assert.equal(
    A.rolloutDecision({ currentPct: 10, hoursAtStage: 999, reportingInstalls: Number.NaN }).action,
    'hold',
  );
  assert.equal(
    A.rolloutDecision({ currentPct: 10, ...ready, newCrashClusterInstalls: 'много' }).action,
    'hold',
  );
  // Счастливый путь не пострадал.
  const ok = A.rolloutDecision({
    currentPct: 10,
    hoursAtStage: 48,
    reportingInstalls: 100,
    updateAttempts: 100,
    updateErrors: 1,
    newCrashClusterInstalls: 0,
  });
  assert.equal(ok.action, 'advance');
  assert.equal(ok.nextPct, 50);
});

test('ПА2: триаж по контексту, а не по подстрокам', () => {
  assert.notEqual(A.classifyIncident({ message: 'widget zoom level saved' }).class, 'crash');
  assert.notEqual(A.classifyIncident({ message: 'room is empty' }).class, 'crash');
  assert.equal(A.classifyIncident({ message: 'OOM killed' }).class, 'crash');
  assert.equal(
    A.classifyIncident({ message: 'обновление статистики: нет сети ENOTFOUND' }).class,
    'network',
  );
  assert.notEqual(A.classifyIncident({ message: 'cache corrupted, reset' }).class, 'integrity');
  assert.equal(
    A.classifyIncident({ message: 'ENOENT: no such file\nopen diagnostics.js' }).class,
    'integrity',
  );
  assert.notEqual(
    A.classifyIncident({ statusCode: 403, message: 'AI gateway forbidden' }).class,
    'key',
  );
  assert.equal(
    A.classifyIncident({ statusCode: 403, message: 'ключ отклонён сервером' }).class,
    'key',
  );
  assert.notEqual(A.classifyIncident({ message: 'пробный бой не засчитан' }).class, 'licence');
  assert.equal(A.classifyIncident({ message: 'пробный период закончился' }).class, 'licence');
  assert.equal(A.classifyIncident({ statusCode: 429 }).class, 'api');
  // CW-D16: строковый/дробный статус — не код HTTP.
  assert.notEqual(A.classifyIncident({ statusCode: '429' }).class, 'api');
  assert.notEqual(A.classifyIncident({ statusCode: 401.9 }).class, 'api');
});

test('ПА2: triage headline по тяжести, дубли id, widget/cache не crash/integrity', () => {
  const tri = A.triageDiagnostics([
    { id: 'internet', status: 'fail', detail: 'x' },
    { id: 'integrity', status: 'fail', detail: 'y' },
  ]);
  assert.equal(tri.incidents[0].class, 'integrity');
  const dup = A.triageDiagnostics([
    { id: 'internet', status: 'fail' },
    { id: 'internet', status: 'fail' },
  ]);
  assert.equal(dup.incidents[0].checks.length, 1);
  assert.notEqual(
    A.triageDiagnostics([{ id: 'widget', status: 'fail', detail: 'widget hidden' }]).incidents[0]
      .class,
    'crash',
  );
  assert.notEqual(
    A.triageDiagnostics([{ id: 'cache', status: 'warn', detail: 'кэш не найден' }]).incidents[0]
      .class,
    'integrity',
  );
});

test('ПА2: dataStatusText без undefined и будущего времени, normalizeScreen trim', () => {
  const junk = A.dataStatusText({ incident: {}, lastGoodAt: Date.now() });
  assert.doesNotMatch(junk, /undefined/);
  const future = A.dataStatusText({ kind: 'network', lastGoodAt: Date.now() + 86400000 });
  assert.match(future, /будущ|некоррект/);
  assert.equal(A.normalizeScreen(' Widget '), 'widget');
  assert.equal(A.safeModePlan({ unstableBoots: Number.NaN }).active, false);
  assert.equal(A.safeModePlan({ unstableBoots: '3' }).active, false);
  assert.equal(A.safeModePlan({ unstableBoots: 3 }).active, true);
});
