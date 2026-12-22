// first-render230.test.cjs — фаза 50 фронт A (buyer #39): скелет
// «Загрузка статистики…» висел 60 с без шапки/вкладок/шестерёнки при
// живом процессе: freshness poll failure (trial-expired) каждую
// секунду слал broadcast, каждый broadcast инвалидировал поколение
// load() и откладывал рендер скрытого окна, а сторожевой таймаут
// getState (15 с) молча отбрасывался гардом поколения. Первый рендер
// не имеет права хорониться гардами поколения/скрытого окна, а
// независимый сторож в раннем скрипте честно заменяет вечный скелет
// карточкой ошибки за 20 с. Тест извлекает реальные строки из
// renderer/index.html и гоняет их в vm со стабами IPC/DOM.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { processHtml } = require('./csp-hash230.cjs');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
const lines = html.split('\n');
const loadLine = lines.find((l) => l.startsWith('async function loadOnceSH()'));
const onStateLine = lines.find((l) => l.startsWith('window.blitz.onState('));
const helperLine = lines.find((l) => l.startsWith('function firstRenderPending230()'));
// 22 Dec 2026 (Ф55E): ранний блок вынесен из inline в
// renderer/early230.js (классический скрипт без defer на том же
// месте); тест гоняет тот же код из внешнего модуля.
const early = fs.readFileSync(path.join(ROOT, 'renderer/early230.js'), 'utf8');

function makeCtx(opts) {
  const o = Object.assign(
    { hidden: true, search: '', getState: () => new Promise(() => {}) },
    opts || {},
  );
  const timers = [];
  const app = {
    innerHTML: '<div class="skel">Загрузка статистики…</div>',
    children: [],
    querySelector(sel) {
      return sel.includes('.skel') && this.innerHTML.includes('class="skel"') ? {} : null;
    },
    replaceChildren(...nodes) {
      this.children = nodes;
      this.innerHTML = '';
    },
  };
  const btn = { addEventListener: () => {} };
  // 22 Dec 2026: карточка сторожа строится DOM-узлами и textContent
  // без innerHTML (ремонт красного gate/all) — стаб даёт createElement
  // с className/style/textContent/appendChild/addEventListener.
  const makeEl = (tag) => ({
    tag,
    className: '',
    id: '',
    style: {},
    textContent: '',
    children: [],
    appendChild(node) {
      this.children.push(node);
      return node;
    },
    addEventListener() {},
  });
  const calls = { render: 0, requestRender: 0, showLoadError: [] };
  let onStateCb = null;
  const ctx = {
    console,
    Promise,
    Date,
    Error,
    JSON,
    Object,
    String,
    Number,
    URLSearchParams,
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout: () => {},
    location: { search: o.search, reload() {} },
    document: {
      hidden: o.hidden,
      createElement: makeEl,
      getElementById: (id) => (id === 'app' ? app : id === 'btnReloadAppWatch230' ? btn : null),
      querySelector: (sel) => app.querySelector(sel),
      addEventListener: () => {},
    },
    IS_WIDGET: false,
    IS_WIDGET_SETTINGS: false,
    S: null,
    stateLoadGen: 0,
    renderDeferred: false,
    renderDeferredAt: 0,
    lastRenderedStateSig: null,
    deltaFlashUntil: 0,
    updateMsg: '',
    mergeHeavyQG: (x) => x,
    applyRendererOffline: (x) => x,
    deriveTopTanks: (x) => x,
    syncUiZoomFromSettings230: () => {},
    vehResetForAccount: () => {},
    applyWindowTitle: () => {},
    stateSig: () => 'sig1',
    snapshotKpi: () => null,
    flashKpi: () => {},
    render: () => {
      calls.render += 1;
      app.innerHTML = '<header>шапка</header>';
    },
    applyBgFx: () => {},
    ensureHeavyQG: () => {},
    updateVolatileTimes: () => {},
    showLoadError: (m) => {
      calls.showLoadError.push(m);
      app.innerHTML = '<div class="card">Ошибка загрузки</div>';
    },
    maybePlaySoundCues: () => Promise.resolve(null),
    wSyncClickThroughZone: () => {},
    wLastPointerEvent: null,
    wZoneInteractive: null,
    tryPatchVehiclesTick: () => false,
    tryPatchDiagnosticsLive: () => false,
    requestRender: () => {
      calls.requestRender += 1;
      calls.render += 1;
      app.innerHTML = '<header>шапка</header>';
      ctx.lastRenderedStateSig = 'sig1';
    },
    noteSwallowedError: () => {},
  };
  ctx.window = {
    blitz: {
      getState: o.getState,
      onState: (cb) => {
        onStateCb = cb;
      },
    },
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(early, ctx);
  if (helperLine) vm.runInContext(helperLine, ctx);
  vm.runInContext(loadLine, ctx);
  vm.runInContext(onStateLine, ctx);
  return {
    ctx,
    app,
    calls,
    timers,
    fireTimers(ms) {
      const due = timers.filter((t) => ms === undefined || t.ms === ms);
      for (const t of due) t.fn();
    },
    broadcast: (s) => onStateCb(s),
    skeleton: () => app.innerHTML.includes('class="skel"'),
  };
}
const tick = () => new Promise((r) => setImmediate(r));
const trialState = {
  license: { trialExpired: true },
  freshness: { kind: 'poll-error' },
};

test('buyer #39: скрытое окно + broadcast каждую секунду + getState молчит — первый рендер не хоронится', async () => {
  const h = makeCtx();
  vm.runInContext('loadOnceSH()', h.ctx);
  for (let i = 0; i < 5; i++) h.broadcast(trialState);
  h.fireTimers();
  await tick();
  assert.equal(h.skeleton(), false, 'скелет снят первым же broadcast');
  assert.ok(h.calls.requestRender >= 1, 'рендер выполнен несмотря на hidden');
});

test('таймаут getState при инвалидированном поколении и живом скелете — честная карточка, не молчание', async () => {
  const h = makeCtx({ hidden: false });
  vm.runInContext('loadOnceSH()', h.ctx);
  h.ctx.stateLoadGen += 1; // broadcast, который не отрендерился
  h.fireTimers(15000);
  await tick();
  assert.equal(h.calls.showLoadError.length, 1);
  assert.match(h.calls.showLoadError[0], /не ответило за 15 секунд/);
  assert.equal(h.skeleton(), false);
});

test('поздний ответ getState при живом скелете рендерится, а не отбрасывается поколением', async () => {
  let resolveState;
  const h = makeCtx({
    hidden: false,
    getState: () =>
      new Promise((r) => {
        resolveState = r;
      }),
  });
  const p = vm.runInContext('loadOnceSH()', h.ctx);
  h.ctx.stateLoadGen += 1;
  resolveState(trialState);
  await p;
  assert.equal(h.skeleton(), false);
  assert.ok(h.calls.render >= 1);
});

test('сторож раннего скрипта: скелет дольше 20 с — карточка ошибки с кнопкой', () => {
  const h = makeCtx();
  h.fireTimers(20000);
  assert.equal(h.skeleton(), false);
  assert.equal(h.app.children.length, 1, 'карточка поставлена replaceChildren');
  const card = h.app.children[0];
  assert.equal(card.className, 'card');
  assert.match(card.children[0].textContent, /Приложение не загрузилось/);
  assert.match(card.children[1].textContent, /не завершилась за 20 секунд/);
  const rb = card.children[2].children[0];
  assert.equal(rb.id, 'btnReloadAppWatch230');
  assert.equal(rb.textContent, 'Обновить окно');
  assert.ok(!early.includes('app.innerHTML'), 'сторож не использует innerHTML');
});

test('сторож не трогает виджет и уже отрендеренный экран', () => {
  const w = makeCtx({ search: '?mode=widget' });
  w.fireTimers(20000);
  assert.equal(w.skeleton(), true, 'плашка виджета не сносится карточкой');
  const ok = makeCtx();
  ok.app.innerHTML = '<header>шапка</header>';
  ok.fireTimers(20000);
  assert.equal(ok.app.innerHTML, '<header>шапка</header>');
});

test('регрессия: после первого рендера скрытое окно снова откладывает broadcast', () => {
  const h = makeCtx();
  h.broadcast(trialState); // первый рендер
  const before = h.calls.requestRender;
  h.broadcast(trialState); // окно скрыто, экран уже есть — откладываем
  assert.equal(h.calls.requestRender, before);
  assert.ok(h.ctx.__nb28PendingState, 'состояние отложено до возврата окна');
});

test('контракт: гарды первого рендера на месте, CSP-хэши совпадают', () => {
  assert.ok(helperLine, 'firstRenderPending230 объявлена');
  assert.match(loadLine, /gen !== stateLoadGen && !firstRenderPending230\(\)/);
  assert.match(
    onStateLine,
    /document\.hidden && !IS_WIDGET && !IS_WIDGET_SETTINGS && !firstRenderPending230\(\)/,
  );
  assert.match(early, /Ф50A \(buyer #39\): сторож первого рендера/);
  assert.ok(
    html.includes('<script src="early230.js"></script>'),
    'early230.js подключён без defer на месте бывшего inline',
  );
  assert.equal(processHtml(html, false).ok, true, 'CSP script-src актуален');
});
