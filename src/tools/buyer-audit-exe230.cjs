// buyer-audit-exe230.cjs — С12/DEL-H2 (2.3.0): buyer-аудит
// УПАКОВАННОГО .exe через Playwright `_electron` (executablePath).
// Фаза 45 фронт A: корень buyer #32 — launch/firstWindow timeout 60с,
// finally rmSync профиля бросал EBUSY (declarative_performance_
// observer.db) и маскировал исходную ошибку, app=null не закрыт,
// deadline очищен после throw, node висел на дочерних до step
// timeout 12 мин. Теперь: cleanup никогда не бросает (retry +
// warning в progress), launch/firstWindow — раздельные этапы,
// при ошибке процесс приложения убивается, stdout/stderr — в
// evidence buyer-audit-app.log, main выходит exit 1 форсом.
// Фаза 1: свежий профиль, дефолты БЕЗ предвключения (урок 2.2.6),
// welcome + настройки ключей/лицензии + инвентарь каждой контролы
// (клик по безопасным; опасные — честный skipped-danger, не PASS).
// Фаза 2: синтетический профиль без ключа — матрица экранов×тем +
// DOM-пробник. SHA артефакта сверяется с каналом до запуска.
// Нет Windows/.exe/Playwright = честный SKIP (STRICT=1 → exit 2).
// Запуск: node tools/buyer-audit-exe230.cjs [--check] [--out dir]
//         [--channel-latest latest.yml]
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('./playwright.electron230.config.cjs');
const { checkEnvironment } = require('./pe2e230-electron-smoke.cjs');
const { writeFixtureProfile } = require('./buyer-audit-fixture230.cjs');
// Кнопки, которые аудит не нажимает: разрушительные/внешние/платёжные.
// Попадание сюда — не PASS, а явный skipped-danger в отчёте.
// Фаза 44 фронт B: корень cancelled buyer-audit #30 — job timeout
// 30 мин был ЕДИНСТВЕННОЙ границей: evaluate/screenshot/app.close
// без таймаута висели до отмены job GitHub-ом (conclusion cancelled,
// артефакт только prun/eventlog, этап зависания не назван). Теперь:
// внутренний дедлайн процесса, прогресс-файл перед каждым рискованным
// await и ограниченные evaluate/screenshot/close. Дедлайн = честный
// exit 1 (failure с названным этапом), а не cancelled без диагноза.
function deadlineMsFromEnv(env) {
  const raw = Number((env || process.env).BLITZ_BUYER_AUDIT_DEADLINE_MS);
  if (!Number.isFinite(raw) || raw <= 0) return 600000;
  return Math.max(30000, Math.min(900000, Math.round(raw)));
}
function withTimeout(promise, ms, label) {
  let timer = null;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('buyer-audit timeout ' + ms + 'ms: ' + label)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}
// Прогресс пишется ДО рискованного шага: даже при убийстве job по
// timeout артефакт называет последний этап и уже снятые скриншоты.
function writeProgress(outDir, stage, extra) {
  console.log('[BUYER-AUDIT] stage=' + stage);
  if (!outDir) return;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'buyer-audit-progress.json'),
      JSON.stringify(Object.assign({ stage, at: new Date().toISOString() }, extra || {}), null, 2),
    );
  } catch (_) {
    /* прогресс не должен ронять аудит */
  }
}
// Фаза 45: stdout/stderr приложения и диагнозы запуска — в evidence
// файл рядом с progress, чтобы следующий провал был с причиной, а
// не голый timeout. Запись evidence никогда не роняет аудит.
function appendAppLog(outDir, phase, stream, chunk) {
  if (!outDir) return;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.appendFileSync(
      path.join(outDir, 'buyer-audit-app.log'),
      '[' + new Date().toISOString() + '] ' + phase + ' ' + stream + ': ' + String(chunk),
    );
  } catch (_) {
    /* evidence не должен ронять аудит */
  }
}
// Warning cleanup пишется В progress, но этап и исходную ошибку не
// затирает: предыдущий progress сохраняется, добавляется поле.
function writeCleanupWarning(outDir, warning) {
  console.error('[BUYER-AUDIT] WARNING cleanup: ' + warning);
  if (!outDir) return;
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, 'buyer-audit-progress.json');
    let prev = { stage: 'cleanup-warning' };
    try {
      prev = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (_) {
      prev = { stage: 'cleanup-warning' };
    }
    fs.writeFileSync(
      file,
      JSON.stringify(
        Object.assign({}, prev, {
          cleanupWarning: warning,
          cleanupWarningAt: new Date().toISOString(),
        }),
        null,
        2,
      ),
    );
  } catch (_) {
    /* warning уже в консоли, progress не должен ронять аудит */
  }
}
// Фаза 45 (#32): cleanup профиля НИКОГДА не бросает и не маскирует
// исходную ошибку. EBUSY/EPERM (Chromium держит .db профиля после
// timeout) — retry внутри rmSync, после исчерпания — warning в
// progress, не throw. rmImpl — только для seeded proof-теста.
function cleanupProfile(dir, outDir, rmImpl) {
  if (config.keepProfile) return { ok: true, kept: true };
  try {
    (rmImpl || fs.rmSync)(dir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 500,
    });
    return { ok: true };
  } catch (err) {
    const code = err?.code ? err.code : '?';
    const warning = 'профиль не удалён после retry (' + code + '): ' + dir + ' — ' + err?.message;
    writeCleanupWarning(outDir, warning);
    return { ok: false, warning, code };
  }
}
// Фаза 45 (#32): при ошибке launch/firstWindow процесс приложения
// убивается сразу, а не висит дочерним до step timeout. app=null
// (launch не вернул приложение) — честный диагноз: убивать некого,
// Playwright процесс не exposed, завершение гарантирует force
// exit в main.
function killApp(app, phase, outDir) {
  if (!app) {
    const reason = 'app=null: Playwright не вернул приложение, процесс не exposed, убивать некого';
    appendAppLog(outDir, phase, 'diagnosis', reason + '\n');
    return { killed: false, reason };
  }
  try {
    const proc = app.process();
    if (!proc || typeof proc.kill !== 'function') {
      const reason = 'app.process() без kill: процесс приложения недоступен';
      appendAppLog(outDir, phase, 'diagnosis', reason + '\n');
      return { killed: false, reason };
    }
    const ok = proc.kill();
    appendAppLog(outDir, phase, 'diagnosis', 'app process kill pid=' + (proc.pid || '?') + '\n');
    return { killed: ok !== false, pid: proc.pid || null };
  } catch (err) {
    const reason = 'kill app process не удался: ' + err?.message;
    appendAppLog(outDir, phase, 'diagnosis', reason + '\n');
    return { killed: false, reason };
  }
}
async function closeApp(app, phase, outDir) {
  if (!app) return;
  let closing;
  try {
    closing = app.close();
  } catch (_) {
    killApp(app, phase || 'close', outDir);
    return;
  }
  await withTimeout(closing, 15000, 'app.close').catch(() =>
    killApp(app, phase || 'close', outDir),
  );
}
// Подписка на stdout/stderr сразу после launch, ДО firstWindow:
// зависание окна тогда оставляет вывод приложения в evidence.
function attachAppOutput(app, outDir, phase) {
  const state = { tail: '' };
  try {
    const proc = app.process();
    for (const stream of ['stdout', 'stderr']) {
      if (typeof proc?.[stream]?.on === 'function') {
        proc[stream].on('data', (chunk) => {
          const text = String(chunk);
          state.tail = (state.tail + text).slice(-8000);
          appendAppLog(outDir, phase, stream, text);
        });
      }
    }
    if (typeof proc?.on === 'function') {
      proc.on('exit', (code, signal) => {
        appendAppLog(outDir, phase, 'exit', 'code=' + code + ' signal=' + signal + '\n');
      });
    }
  } catch (err) {
    appendAppLog(outDir, phase, 'diagnosis', 'stdout/stderr недоступны: ' + err?.message + '\n');
  }
  return state;
}
// Фаза 45 (#32): launch и firstWindow — РАЗДЕЛЬНЫЕ этапы progress
// (раньше один fresh:launch на оба, место timeout не названо).
// Ошибка любого — исходная ошибка сохранена в тексте, процесс
// убит (если app есть), диагноз и хвост вывода — в progress/log.
async function launchApp(_electron, env, profileDir, outDir, phase) {
  writeProgress(outDir, phase + ':launch');
  let app = null;
  try {
    app = await _electron.launch({
      executablePath: env.exePath,
      args: ['--user-data-dir=' + profileDir].concat(config.launchArgs),
      env: Object.assign({}, process.env, config.env),
      timeout: config.timeoutMs,
    });
  } catch (err) {
    const message = String(err?.message || err);
    const diagnosis =
      'launch не вернул app (app=null): процесс приложения Playwright не exposed, ' +
      'stdout/stderr недоступны, убивать некого; завершение — force exit в main';
    appendAppLog(outDir, phase, 'diagnosis', diagnosis + '\n');
    writeProgress(outDir, phase + ':launch-failed', { error: message, diagnosis });
    throw new Error(phase + ' launch failed: ' + message + ' [' + diagnosis + ']');
  }
  const output = attachAppOutput(app, outDir, phase);
  let pid = null;
  try {
    pid = app.process().pid || null;
  } catch (_) {
    pid = null;
  }
  writeProgress(outDir, phase + ':firstWindow', { pid });
  let win;
  try {
    win = await app.firstWindow({ timeout: config.timeoutMs });
  } catch (err) {
    const message = String(err?.message || err);
    const kill = killApp(app, phase, outDir);
    writeProgress(outDir, phase + ':firstWindow-failed', {
      error: message,
      killed: kill.killed,
      pid,
      appOutputTail: output.tail.slice(-2000),
    });
    throw new Error(
      phase +
        ' firstWindow failed: ' +
        message +
        ' [app process kill: ' +
        JSON.stringify(kill) +
        ']',
    );
  }
  writeProgress(outDir, phase + ':firstWindow-ok', { pid });
  return { app, win, output };
}
const DANGER_RE =
  /удалить|сбросить|сброс|обновить сейчас|установить|купить|оплатить|активировать|выйти|закрыть приложение|delete|reset|uninstall|buy|pay|activate|quit/i;

// Чистая классификация одной контролы из инвентаря страницы.
// c: {tag,type,id,text,visible,disabled,href,clicked,effect}
function classifyControl(c) {
  const text = String(c?.text || '').trim();
  const label = text || String(c?.id || '') || String(c?.tag || '?');
  if (!c?.visible) return { label, verdict: 'hidden', reason: 'не видна на дефолтном экране' };
  if (c.disabled) return { label, verdict: 'disabled', reason: 'выключена в дефолтном состоянии' };
  const href = String(c.href || '');
  if (/^javascript:\s*(void|;|$)/i.test(href)) {
    return { label, verdict: 'dead', reason: 'href=' + href };
  }
  if (DANGER_RE.test(label)) {
    return { label, verdict: 'skipped-danger', reason: 'опасное действие, аудит не нажимает' };
  }
  const clickable =
    c.tag === 'button' ||
    c.tag === 'a' ||
    c.role === 'button' ||
    (c.tag === 'input' && ['button', 'submit', 'checkbox', 'radio'].includes(c.type));
  if (!clickable) return { label, verdict: 'input', reason: 'поле ввода, клик не требуется' };
  if (!c.clicked) return { label, verdict: 'not-clicked', reason: 'клик не выполнен' };
  if (c.effect) return { label, verdict: 'alive', reason: 'клик дал видимый эффект: ' + c.effect };
  return { label, verdict: 'dead', reason: 'клик без видимого эффекта (DOM/навигация/диалог)' };
}

function summarizeInventory(controls) {
  const rows = (Array.isArray(controls) ? controls : []).map(classifyControl);
  const by = {};
  for (const r of rows) by[r.verdict] = (by[r.verdict] || 0) + 1;
  return {
    total: rows.length,
    by,
    dead: rows.filter((r) => r.verdict === 'dead'),
    // Критерий ПSKILL10: инвентарь = 0 мёртвых. not-clicked видимой
    // безопасной кнопки — тоже провал аудита, а не тихий пропуск.
    ok: rows.length > 0 && !by.dead && !by['not-clicked'],
    rows,
  };
}

// С12: все экраны главного окна и все 6 тем оформления. Экраны —
// вкладки tabMain/tabVehicles/tabSession/tabProgress (+tabGames,
// если видна на свежем профиле; её отсутствие не провал). Темы —
// UI_THEMES renderer/index.html; тест сверяет список с исходником,
// дрейф темы в UI без аудита не пройдёт.
const AUDIT_SCREENS = Object.freeze([
  { id: 'main', tabId: 'tabMain', label: 'Статистика', required: true },
  { id: 'vehicles', tabId: 'tabVehicles', label: 'Техника', required: true },
  { id: 'session', tabId: 'tabSession', label: 'Сессия', required: true },
  { id: 'progress', tabId: 'tabProgress', label: 'Прогресс', required: true },
  { id: 'games', tabId: 'tabGames', label: 'Игры', required: false },
]);
const AUDIT_THEMES = Object.freeze(['premium', 'military', 'neon', 'light', 'emerald', 'ice']);

// DEL-H2: экраны настроек, где живут парные контроли «Сохранить/
// Проверить ключ» и «Лицензия». Достижимы и со свежего профиля
// (шестерёнка welcome), в отличие от вкладок статистики, которым
// нужен аккаунт. «Найти клан» снимается на welcome/главной.
const AUDIT_SETTINGS = Object.freeze([
  { id: 'keys', setTab: 'keys', label: 'Настройки: Ключи' },
  { id: 'license', setTab: 'license', label: 'Настройки: Лицензия' },
]);

function planSettingsScreenshots() {
  return AUDIT_SETTINGS.map((s) => ({
    kind: 'settings',
    id: s.id,
    setTab: s.setTab,
    file: 'screen-settings-' + s.id + '.png',
  }));
}

// DEL-H2: одна функция — один видимый контрол на экране. Пары id —
// тот же контрол на разных экранах (welcome/настройки, вход/главная);
// оба видимы одновременно = дубль функции на одном экране = FAIL.
// «Сохранить ключ» и «Проверить без сохранения» — разные функции,
// подписи честно различают, парой дубля не считаются.
const FUNCTION_CONTROLS = Object.freeze({
  'save-key': Object.freeze(['btnSaveKey', 'btnSaveKeyLogin']),
  'check-key': Object.freeze(['btnCheckKey', 'btnCheckKeyLogin']),
  'find-clan': Object.freeze(['btnSearchClan', 'btnSearchClanMain']),
  'open-license': Object.freeze(['btnLicStrip']),
  'activate-license': Object.freeze(['btnLicActivate']),
});

function duplicateFunctionProblems(screen, visibleIds) {
  const visible = new Set(Array.isArray(visibleIds) ? visibleIds : []);
  const problems = [];
  for (const [fn, ids] of Object.entries(FUNCTION_CONTROLS)) {
    const present = ids.filter((id) => visible.has(id));
    if (present.length > 1) {
      problems.push(
        screen + ': функция ' + fn + ' продублирована на экране (' + present.join(', ') + ')',
      );
    }
  }
  return problems;
}

// Состояние свежего профиля: вкладки статистики есть только при
// выбранном аккаунте; без него — welcome. Аудит не маскирует это
// PASS-ом: экраны без аккаунта честно остаются проблемой (нужен
// синтетический фикстурный профиль в CI, а не ключ владельца).
function classifyAuditState(tabIds, visibleIds) {
  const tabs = new Set(Array.isArray(tabIds) ? tabIds : []);
  const visible = new Set(Array.isArray(visibleIds) ? visibleIds : []);
  if (tabs.has('tabMain')) return 'account';
  if (visible.has('btnSaveKeyLogin') || visible.has('btnSearchClan')) return 'welcome';
  return 'unknown';
}

// План скриншотов С12: полная матрица каждый экран × каждая тема
// (5×6=30 при всех вкладках), а не экран в одной теме + темы на
// главной. Имена стабильны — манифест эталонов screenshot-diff
// ключуется ими. Нет вкладок (welcome) — снимков матрицы нет,
// недостающие обязательные экраны честно в missingRequired.
function planScreenshots(presentTabIds) {
  const present = new Set(Array.isArray(presentTabIds) ? presentTabIds : []);
  const shots = [];
  const missingRequired = [];
  for (const s of AUDIT_SCREENS) {
    if (!present.has(s.tabId)) {
      if (s.required) missingRequired.push(s.id);
      continue;
    }
    for (const t of AUDIT_THEMES) {
      shots.push({
        kind: 'screen',
        id: s.id,
        theme: t,
        tabId: s.tabId,
        file: 'screen-' + s.id + '-theme-' + t + '.png',
      });
    }
  }
  return { shots, missingRequired };
}

// Ожидаемый полный набор PNG аудита для манифеста эталонов: матрица
// всех экранов/тем + welcome + настройки ключей/лицензии + после
// кликов. Эталоны фиксируются только по реальным Windows-снимкам.
function expectedScreenshotFiles() {
  const allTabs = AUDIT_SCREENS.map((s) => s.tabId);
  return [
    '00-default-screen.png',
    ...planScreenshots(allTabs).shots.map((s) => s.file),
    ...planSettingsScreenshots().map((s) => s.file),
    '01-after-clicks.png',
  ];
}

// DOM-пробник одного экрана: чистый вердикт по собранным фактам.
// probe: {screen, uiTheme, scheme, tabIds, controls, headings,
//   horizontalOverflowPx, undefinedHits, brokenImages}
function summarizeDomProbe(probe) {
  const p = probe && typeof probe === 'object' ? probe : {};
  const problems = [];
  if (!p.controls) problems.push(p.screen + ': 0 контролов в DOM');
  if (p.horizontalOverflowPx > 1) {
    problems.push(p.screen + ': горизонтальный перелив ' + p.horizontalOverflowPx + 'px');
  }
  if (p.undefinedHits > 0) {
    problems.push(p.screen + ': видимый текст undefined/NaN x' + p.undefinedHits);
  }
  if (p.brokenImages > 0) problems.push(p.screen + ': битых картинок ' + p.brokenImages);
  problems.push(...duplicateFunctionProblems(p.screen || '?', p.visibleFunctionIds));
  return { screen: p.screen || '?', uiTheme: p.uiTheme || null, problems, ok: !problems.length };
}

// Сверка артефакта с каналом: sha512 (base64) из latest.yml и/или
// ожидаемый sha256. Нет эталона = честно unknown, не «тот же артефакт».
function parseChannelLatest(text) {
  const m = String(text || '').match(/sha512:\s*'?([A-Za-z0-9+/=]+)'?/);
  const v = String(text || '').match(/^version:\s*'?([^'\s]+)'?/m);
  return { sha512: m ? m[1] : null, version: v ? v[1] : null };
}

function artifactVerdict(hashes, expected) {
  const e = expected || {};
  const checks = [];
  if (e.sha256) {
    checks.push({
      kind: 'sha256',
      ok: String(hashes.sha256).toLowerCase() === String(e.sha256).toLowerCase(),
    });
  }
  if (e.sha512) checks.push({ kind: 'sha512', ok: hashes.sha512 === e.sha512 });
  if (!checks.length) return { status: 'unknown', checks, reason: 'нет эталона канала' };
  return { status: checks.every((c) => c.ok) ? 'match' : 'mismatch', checks, reason: '' };
}

function hashFile(file) {
  const data = fs.readFileSync(file);
  return {
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
    sha512: crypto.createHash('sha512').update(data).digest('base64'),
    bytes: data.length,
  };
}

// Свежий профиль: каталог создаётся пустым, настройки НЕ сидятся и
// переключатели НЕ предвключаются (урок 2.2.6). Возвращает путь и
// доказательство пустоты до запуска.
function freshProfileDir(seed) {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), config.profileDirName + ' audit ' + seed + '-'),
  );
  return { dir, entriesBefore: fs.readdirSync(dir) };
}

function probeInPage(screenId) {
  const text = document.body ? document.body.innerText || '' : '';
  return {
    screen: screenId,
    uiTheme: document.body ? document.body.dataset.uiTheme || null : null,
    scheme: document.body ? document.body.dataset.scheme || null : null,
    tabIds: Array.from(document.querySelectorAll('[id^="tab"]'))
      .map((el) => el.id)
      .filter((id) => /^tab[A-Z]/.test(id)),
    controls: document.querySelectorAll('button, input, select, textarea, a[href], [role="button"]')
      .length,
    headings: Array.from(document.querySelectorAll('h1, h2'))
      .map((el) => (el.innerText || '').trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8),
    horizontalOverflowPx: Math.max(
      0,
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    undefinedHits: (text.match(/\bundefined\b|\bNaN\b/g) || []).length,
    brokenImages: Array.from(document.images).filter(
      (img) => img.complete && img.naturalWidth === 0 && img.src,
    ).length,
    // DEL-H2: видимые контроли функций этого экрана. Панели
    // настроек с display:none и скрытые ветки не считаются:
    // rect 0 или visibility/display скрывают контрол честно.
    visibleFunctionIds: [
      'btnSaveKey',
      'btnSaveKeyLogin',
      'btnCheckKey',
      'btnCheckKeyLogin',
      'btnSearchClan',
      'btnSearchClanMain',
      'btnLicStrip',
      'btnLicActivate',
    ].filter((id) => {
      const el = document.getElementById(id);
      if (!el) return false;
      // Открытая модалка настроек перекрывает экран под ней:
      // контроли под оверлеем покупатель не видит и не нажимает.
      const overlay = document.getElementById('stOverlay');
      if (overlay && !overlay.contains(el)) return false;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none'
      );
    }),
  };
}

// С12: второй запуск — синтетический профиль без ключа (фикстура
// buyer-audit-fixture230): матрица экранов×тем + DOM-пробник каждого
// снимка. Отсутствующая обязательная вкладка = проблема аудита.
async function runFixturePhase(_electron, env, outDir, problems) {
  const profile = freshProfileDir(config.seed + '-fixture');
  writeFixtureProfile(profile.dir);
  let app = null;
  let completed = false;
  const screenshots = [];
  const domProbes = [];
  try {
    const launched = await launchApp(_electron, env, profile.dir, outDir, 'fixture');
    app = launched.app;
    const win = launched.win;
    win.on('pageerror', (err) => problems.push('fixture pageerror: ' + err.message));
    await win.waitForLoadState('domcontentloaded', { timeout: config.timeoutMs });
    await win.waitForTimeout(600);
    const first = await withTimeout(
      win.evaluate(probeInPage, 'fixture:main'),
      config.timeoutMs,
      'fixture probe',
    );
    const state = classifyAuditState(first.tabIds, first.visibleFunctionIds);
    const plan = planScreenshots(first.tabIds);
    for (const id of plan.missingRequired) {
      problems.push(
        'экран отсутствует на синтетическом профиле: ' + id + ' (состояние: ' + state + ')',
      );
    }
    for (const shot of plan.shots) {
      writeProgress(outDir, 'fixture:shot:' + shot.file, { screenshots });
      await withTimeout(
        win.evaluate((arg) => {
          document.body.dataset.uiTheme = arg.theme;
          document.body.dataset.scheme = arg.theme === 'light' ? 'light' : 'dark';
          const tab = document.getElementById(arg.tabId);
          if (tab) tab.click();
        }, shot),
        config.timeoutMs,
        'fixture theme/tab ' + shot.file,
      );
      await win.waitForTimeout(600);
      if (outDir) {
        await withTimeout(
          win.screenshot({ path: path.join(outDir, shot.file) }),
          config.timeoutMs,
          'fixture screenshot ' + shot.file,
        );
        screenshots.push(shot.file);
      }
      const probe = summarizeDomProbe(
        await withTimeout(
          win.evaluate(probeInPage, 'screen:' + shot.id + ':theme:' + shot.theme),
          config.timeoutMs,
          'fixture probe ' + shot.file,
        ),
      );
      domProbes.push(probe);
      problems.push(...probe.problems);
    }
    completed = true;
    return { state, screenshots, domProbes };
  } finally {
    if (app) {
      if (completed) await closeApp(app, 'fixture', outDir);
      else killApp(app, 'fixture', outDir);
    }
    cleanupProfile(profile.dir, outDir);
  }
}

async function runAudit(env, opts) {
  const { _electron } = require(env.playwright);
  if (!_electron || typeof _electron.launch !== 'function') {
    throw new Error('Playwright без _electron.launch: ' + env.playwright);
  }
  const outDir = opts.outDir || null;
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  const profile = freshProfileDir(config.seed);
  if (profile.entriesBefore.length) throw new Error('профиль не свежий: ' + profile.dir);
  const problems = [];
  let app = null;
  try {
    const launched = await launchApp(_electron, env, profile.dir, outDir, 'fresh');
    app = launched.app;
    const win = launched.win;
    win.on('pageerror', (err) => problems.push('pageerror: ' + err.message));
    await win.waitForLoadState('domcontentloaded', { timeout: config.timeoutMs });
    writeProgress(outDir, 'fresh:first-screenshot');
    if (outDir)
      await withTimeout(
        win.screenshot({ path: path.join(outDir, '00-default-screen.png') }),
        config.timeoutMs,
        'screenshot 00-default-screen.png',
      );

    // С12: все экраны + все темы + DOM-пробник, ДО инвентаря кликов
    // (клики меняют состояние). Темы применяются dataset-ом body,
    // а не сохранением настроек: store свежего профиля не трогается,
    // дефолты для инвентаря ниже восстанавливаются явно.
    const collectProbe = (screen) =>
      withTimeout(win.evaluate(probeInPage, screen), config.timeoutMs, 'probe ' + screen);
    const defaultProbe = await collectProbe('main');
    const auditState = classifyAuditState(defaultProbe.tabIds, defaultProbe.visibleFunctionIds);
    // Свежий профиль = welcome: матрицу экранов×тем снимает второй
    // запуск с синтетическим профилем (runFixturePhase ниже), здесь
    // welcome + настройки + инвентарь дефолтов без предвключения.
    const domProbes = [summarizeDomProbe(defaultProbe)];
    const screenshots = outDir ? ['00-default-screen.png'] : [];
    // Вернуть дефолтный вид: главная вкладка, тема premium.
    await withTimeout(
      win.evaluate(() => {
        document.body.dataset.uiTheme = 'premium';
        document.body.dataset.scheme = 'dark';
        const tab = document.getElementById('tabMain');
        if (tab) tab.click();
      }),
      config.timeoutMs,
      'restore default view',
    );
    await win.waitForTimeout(600);
    // DEL-H2/С12: настройки «Ключи» и «Лицензия» скриншотами +
    // пробник дублей функций. Шестерёнка есть и на welcome, и при
    // аккаунте; отсутствие кнопки — честная проблема, не пропуск.
    writeProgress(outDir, 'fresh:settings');
    const settingsOpened = await withTimeout(
      win.evaluate(() => {
        const btn =
          document.getElementById('btnSettings') || document.getElementById('btnSettingsWelcome');
        if (!btn) return false;
        btn.click();
        return true;
      }),
      config.timeoutMs,
      'open settings',
    );
    if (!settingsOpened) {
      problems.push('настройки: кнопка шестерёнки не найдена, экраны ключей/лицензии не сняты');
    } else {
      await win.waitForTimeout(600);
      for (const shot of planSettingsScreenshots()) {
        const tabClicked = await withTimeout(
          win.evaluate((setTab) => {
            const tab = document.getElementById('setTab-' + setTab);
            if (!tab) return false;
            tab.click();
            return true;
          }, shot.setTab),
          config.timeoutMs,
          'settings tab ' + shot.setTab,
        );
        if (!tabClicked) {
          problems.push('настройки: вкладка ' + shot.setTab + ' не найдена');
          continue;
        }
        await win.waitForTimeout(600);
        if (outDir) {
          await withTimeout(
            win.screenshot({ path: path.join(outDir, shot.file) }),
            config.timeoutMs,
            'screenshot ' + shot.file,
          );
          screenshots.push(shot.file);
        }
        domProbes.push(summarizeDomProbe(await collectProbe('settings:' + shot.id)));
      }
      await withTimeout(
        win.evaluate(() => {
          const close = document.getElementById('btnSetCloseX');
          if (close) close.click();
        }),
        config.timeoutMs,
        'close settings',
      );
      await win.waitForTimeout(600);
    }
    for (const probe of domProbes) problems.push(...probe.problems);

    // Инвентарь контролов дефолтного экрана + клик по безопасным.
    // Эффект клика: мутация DOM, смена URL или диалог за 700 мс.
    writeProgress(outDir, 'fresh:inventory', { screenshots });
    const controls = await withTimeout(
      win.evaluate(async (dangerSrc) => {
        const danger = new RegExp(dangerSrc, 'i');
        const els = Array.from(
          document.querySelectorAll('button, input, select, textarea, a[href], [role="button"]'),
        );
        const rows = [];
        for (const el of els) {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const visible =
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none';
          const row = {
            tag: el.tagName.toLowerCase(),
            type: el.getAttribute('type') || '',
            role: el.getAttribute('role') || '',
            id: el.id || '',
            text: (el.innerText || el.value || el.getAttribute('aria-label') || '')
              .trim()
              .slice(0, 80),
            visible,
            disabled: !!el.disabled,
            href: el.getAttribute('href') || '',
            clicked: false,
            effect: '',
          };
          const label = row.text || row.id;
          const clickable =
            row.tag === 'button' ||
            row.tag === 'a' ||
            row.role === 'button' ||
            (row.tag === 'input' && ['button', 'submit', 'checkbox', 'radio'].includes(row.type));
          if (visible && !row.disabled && clickable && !danger.test(label)) {
            let mutated = false;
            const obs = new MutationObserver(() => {
              mutated = true;
            });
            obs.observe(document.body, { subtree: true, childList: true, attributes: true });
            const urlBefore = location.href;
            try {
              el.click();
              row.clicked = true;
            } catch (e) {
              row.effect = 'click-error: ' + e.message;
            }
            await new Promise((r) => setTimeout(r, 700));
            obs.disconnect();
            if (!row.effect && mutated) row.effect = 'dom-mutation';
            if (!row.effect && location.href !== urlBefore) row.effect = 'navigation';
          }
          rows.push(row);
        }
        return rows;
      }, DANGER_RE.source),
      180000,
      'inventory clicks',
    );
    if (outDir) {
      await withTimeout(
        win.screenshot({ path: path.join(outDir, '01-after-clicks.png') }),
        config.timeoutMs,
        'screenshot 01-after-clicks.png',
      );
      screenshots.push('01-after-clicks.png');
    }
    const summary = summarizeInventory(controls);
    const report = {
      seed: config.seed,
      exePath: env.exePath,
      profileDir: profile.dir,
      profileEntriesBefore: profile.entriesBefore,
      defaultsUntouched: true,
      auditState,
      screenshots,
      domProbes,
      problems,
      inventory: { total: summary.total, by: summary.by, dead: summary.dead, rows: summary.rows },
      ok: summary.ok && problems.length === 0,
    };
    await closeApp(app, 'fresh', outDir);
    app = null;
    const fixture = await runFixturePhase(_electron, env, outDir, problems);
    report.fixture = fixture.state;
    report.screenshots.push(...fixture.screenshots);
    report.domProbes.push(...fixture.domProbes);
    report.ok = summary.ok && problems.length === 0;
    if (outDir)
      fs.writeFileSync(path.join(outDir, 'buyer-audit.json'), JSON.stringify(report, null, 2));
    return report;
  } finally {
    // app не null здесь = путь ошибки (успех закрыл и обнулил выше):
    // убиваем процесс, а не ждём graceful close зависшего приложения.
    if (app) killApp(app, 'fresh', outDir);
    cleanupProfile(profile.dir, outDir);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const env = checkEnvironment();
  const outIdx = argv.indexOf('--out');
  const outDir = outIdx >= 0 ? argv[outIdx + 1] : null;
  const latestIdx = argv.indexOf('--channel-latest');
  let artifact = { status: 'unknown', reason: 'нет .exe' };
  if (env.exePath) {
    const expected = { sha256: process.env.BLITZ_EXPECTED_SHA256 || null, sha512: null };
    if (latestIdx >= 0 && argv[latestIdx + 1]) {
      const ch = parseChannelLatest(fs.readFileSync(argv[latestIdx + 1], 'utf8'));
      expected.sha512 = ch.sha512;
      artifact.channelVersion = ch.version;
    }
    artifact = Object.assign(artifactVerdict(hashFile(env.exePath), expected), {
      channelVersion: artifact.channelVersion || null,
    });
  }
  if (argv.includes('--check')) {
    console.log(JSON.stringify(Object.assign({}, env, { artifact })));
    return;
  }
  console.log(
    '[BUYER-AUDIT] seed=' +
      env.seed +
      ' platform=' +
      env.platform +
      ' exe=' +
      (env.exePath || 'нет') +
      ' artifact=' +
      artifact.status,
  );
  if (artifact.status === 'mismatch') {
    console.error('[BUYER-AUDIT] FAIL: артефакт не совпадает с каналом, аудит не по тому exe');
    process.exitCode = 1;
    return;
  }
  if (env.status === 'skip') {
    console.log('[BUYER-AUDIT] SKIP (честно, не PASS): ' + env.reasons.join('; '));
    if (config.strict) process.exitCode = 2;
    return;
  }
  const deadlineMs = deadlineMsFromEnv(process.env);
  writeProgress(outDir, 'start', { deadlineMs });
  const deadline = setTimeout(() => {
    writeProgress(outDir, 'deadline-exceeded', { deadlineMs });
    console.error(
      '[BUYER-AUDIT] FAIL: внутренний дедлайн ' +
        deadlineMs +
        'ms исчерпан, этап см. buyer-audit-progress.json',
    );
    process.exit(1);
  }, deadlineMs);
  // Фаза 45 (#32): deadline НЕ очищается до выхода процесса, а
  // ошибка аудита завершает процесс форсом exit 1 сразу: раньше
  // finally clearTimeout снимал единственную границу и node висел
  // на дочерних процессах Electron до step timeout 12 мин.
  void deadline;
  let report;
  try {
    report = await runAudit(env, { outDir });
  } catch (err) {
    const message = String(err?.message || err);
    writeProgress(outDir, 'failed', { error: message });
    console.error('[BUYER-AUDIT] FAIL: ' + message);
    process.exit(1);
  }
  writeProgress(outDir, 'done', { screenshots: report.screenshots });
  console.log(
    '[BUYER-AUDIT] контролов=' +
      report.inventory.total +
      ' dead=' +
      report.inventory.dead.length +
      ' problems=' +
      report.problems.length,
  );
  if (!report.ok) {
    console.error('[BUYER-AUDIT] FAIL: ' + JSON.stringify(report.inventory.dead));
    process.exit(1);
  }
  console.log('[BUYER-AUDIT] PASS: свежий профиль, дефолты, 0 мёртвых контролов');
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[BUYER-AUDIT] FAIL seed=' + config.seed + ': ' + err.message);
    // Форс: дочерние процессы Electron не должны держать аудит.
    process.exit(1);
  });
}

module.exports = {
  DANGER_RE,
  AUDIT_SCREENS,
  AUDIT_THEMES,
  AUDIT_SETTINGS,
  FUNCTION_CONTROLS,
  planScreenshots,
  expectedScreenshotFiles,
  planSettingsScreenshots,
  duplicateFunctionProblems,
  classifyAuditState,
  summarizeDomProbe,
  classifyControl,
  summarizeInventory,
  parseChannelLatest,
  artifactVerdict,
  hashFile,
  freshProfileDir,
  deadlineMsFromEnv,
  withTimeout,
  writeProgress,
  cleanupProfile,
  killApp,
  closeApp,
  launchApp,
  attachAppOutput,
  appendAppLog,
};
