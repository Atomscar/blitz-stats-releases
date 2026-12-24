'use strict';
// cmdk-cross-tab232 — контроль качества 23 Dec 2026 05:57 CET: «Найти
// игрока» мертва с чужих вкладок (P2), экспорт PNG с чужих вкладок не
// называет исход (P3), запрос только из пунктуации показывает все
// команды вместо «Ничего не найдено» (P3). Тот же код на сайте.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.resolve(__dirname, '..');
const WEB =
  [
    path.join(SRC, '..', '..', 'blitz-stats-web'),
    path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
  ].find((p) => fs.existsSync(path.join(p, 'cmdk-palette-web232.js'))) ||
  path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const HAS_WEB = fs.existsSync(path.join(WEB, 'cmdk-palette-web232.js'));

test('запрос только из пунктуации честно пуст, пустой — все команды', (t) => {
  const PL = require(path.join(SRC, 'renderer', 'premium-look.js'));
  assert.equal(PL.filterCommands('!!!', true).length, 0, '!!! дал все команды');
  assert.equal(PL.filterCommands('...', false).length, 0, '... дал все команды');
  assert.ok(PL.filterCommands('', true).length >= 14, 'пустой запрос потерял команды');
  assert.ok(PL.filterCommands('   ', false).length >= 5, 'пробелы потеряли команды');
  assert.ok(PL.filterCommands('настройки', false).length >= 1, 'обычный запрос сломан');
  if (!HAS_WEB)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const web = read(path.join(WEB, 'cmdk-palette-web232.js'));
  assert.ok(
    /if \(query && !tokensFb\.length\) return \[\];/.test(web),
    'fallback сайта: пунктуация не даёт пустой список поименно',
  );
});

// Исполняет runPremiumCommand из исходника на фейковом документе.
function runCmd(code, id, els, extra) {
  const timers = [];
  const sandbox = Object.assign(
    {
      document: { getElementById: (x) => els[x] || null },
      setTimeout: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      setInterval: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearInterval: () => {},
      S: { account: { nickname: 'Nick' }, settings: {} },
      window: {},
      console,
    },
    extra || {},
  );
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code + '\nrunPremiumCommand(' + JSON.stringify(id) + ');', sandbox);
  for (let i = 0; i < 60 && timers.length; i++) timers.shift()();
  return sandbox;
}
function extractRun(html) {
  const m = html.match(/function runPremiumCommand\(id\)\s*\{[\s\S]*?\n\}\n/);
  assert.ok(m, 'runPremiumCommand не найдена поименно');
  return m[0];
}
const el = (extra) =>
  Object.assign(
    {
      clicks: 0,
      focused: 0,
      click() {
        this.clicks++;
        if (this.onClick) this.onClick();
      },
      focus() {
        this.focused++;
      },
      scrollIntoView() {},
    },
    extra || {},
  );

for (const [name, code] of [
  ['exe', () => extractRun(read(path.join(SRC, 'renderer', 'cmdk-palette232.js')))],
  ['web', () => extractRun(read(path.join(WEB, 'cmdk-palette-web232.js')))],
]) {
  test(name + ': «Найти игрока» с чужой вкладки переходит и фокусирует поле', (t) => {
    if (name === 'web' && !HAS_WEB)
      return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    const field = el();
    const els = {};
    els.tabMain = el({
      onClick() {
        els.inNickMain = field;
      },
    });
    runCmd(code(), 'search', els, { showGenericToast() {}, announceLive() {} });
    assert.equal(els.tabMain.clicks, 1, 'перехода на вкладку «Статистика» нет');
    assert.equal(field.focused, 1, 'поле поиска не получило фокус после перехода');
  });

  test(name + ': экспорт PNG без кнопки называет исход тостом', async (t) => {
    if (name === 'web' && !HAS_WEB)
      return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    const toasts = [];
    runCmd(
      code(),
      'export-png',
      {},
      {
        showGenericToast: (t) => toasts.push(t),
        announceLive() {},
        exportPngCard: async () => ({ ok: false, reason: 'cancelled' }),
      },
    );
    await new Promise((r) => setImmediate(r));
    assert.ok(
      toasts.some((t) => /Отменено/.test(t)),
      'отмена экспорта не названа: ' + JSON.stringify(toasts),
    );
    const toasts2 = [];
    runCmd(
      code(),
      'export-png',
      {},
      {
        showGenericToast: (t) => toasts2.push(t),
        announceLive() {},
        exportPngCard: async () => ({ ok: true, path: 'card.png' }),
      },
    );
    await new Promise((r) => setImmediate(r));
    assert.ok(
      toasts2.some((t) => /card\.png/.test(t)),
      'успех экспорта не назван: ' + JSON.stringify(toasts2),
    );
  });
}

test('web: «Новая сессия» с чужой вкладки не мертва поименно', (t) => {
  if (!HAS_WEB)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const code = extractRun(read(path.join(WEB, 'cmdk-palette-web232.js')));
  const btn = el();
  const els = {};
  els.tabSession = el({
    onClick() {
      els.btnResetSession = btn;
    },
  });
  runCmd(code, 'new-session', els, { showGenericToast() {}, announceLive() {} });
  assert.equal(els.tabSession.clicks, 1, 'перехода на вкладку «Сессия» нет');
  assert.equal(btn.clicks, 1, 'кнопка сброса сессии не нажата после перехода');
});

// ПAY234 (QC 09:54): повторная команда, пока поле/кнопка не появились,
// не плодит параллельные интервалы и стопку одинаковых тостов —
// общая ручка гасит прежнее ожидание, предупреждение ровно одно.
function runCmdRepeat(code, id, els, extra) {
  const timers = new Map();
  let nextId = 1;
  const sandbox = Object.assign(
    {
      document: { getElementById: (x) => els[x] || null },
      setTimeout: () => 0,
      setInterval: (fn) => {
        const tid = nextId++;
        timers.set(tid, fn);
        return tid;
      },
      clearInterval: (tid) => timers.delete(tid),
      S: { account: { nickname: 'Nick' }, settings: {} },
      window: {},
      console,
    },
    extra || {},
  );
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return {
    sandbox,
    timers,
    call: () => sandbox.runPremiumCommand(id),
    tick: (n) => {
      for (let i = 0; i < n; i++) for (const fn of [...timers.values()]) fn();
    },
  };
}

for (const [name, code] of [
  ['exe', () => extractRun(read(path.join(SRC, 'renderer', 'cmdk-palette232.js')))],
  ['web', () => extractRun(read(path.join(WEB, 'cmdk-palette-web232.js')))],
]) {
  test(name + ': повторный «Найти игрока» — один интервал, один тост', (t) => {
    if (name === 'web' && !HAS_WEB)
      return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    const toasts = [];
    const els = { tabMain: el() };
    const h = runCmdRepeat(code(), 'search', els, {
      showGenericToast: (x) => toasts.push(x),
      announceLive() {},
    });
    h.call();
    h.call();
    h.call();
    assert.equal(h.timers.size, 1, 'параллельные интервалы ожидания: ' + h.timers.size);
    h.tick(50);
    assert.equal(h.timers.size, 0, 'интервал не погашен по пределу попыток');
    assert.equal(toasts.length, 1, 'стопка одинаковых предупреждений: ' + toasts.length);
    // После предела ручка свободна: новый вызов снова ждёт и предупреждает один раз.
    h.call();
    assert.equal(h.timers.size, 1, 'повтор после предела не завёл ожидание');
    h.tick(50);
    assert.equal(toasts.length, 2, 'второе ожидание не дало своё одно предупреждение');
    // Поле появилось во время ожидания: фокус один раз, тоста нет.
    const field = el();
    h.call();
    h.call();
    els.inNickMain = field;
    h.tick(3);
    assert.equal(field.focused, 1, 'фокус поля не один раз: ' + field.focused);
    assert.equal(toasts.length, 2, 'лишний тост при появившемся поле');
    assert.equal(h.timers.size, 0, 'интервал жив после фокуса');
  });
}

test('web: повторная «Новая сессия» — один интервал, один тост', (t) => {
  if (!HAS_WEB)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const code = extractRun(read(path.join(WEB, 'cmdk-palette-web232.js')));
  const toasts = [];
  const els = { tabSession: el() };
  const h = runCmdRepeat(code, 'new-session', els, {
    showGenericToast: (x) => toasts.push(x),
    announceLive() {},
  });
  h.call();
  h.call();
  h.call();
  assert.equal(h.timers.size, 1, 'параллельные интервалы ожидания сессии: ' + h.timers.size);
  h.tick(50);
  assert.equal(h.timers.size, 0, 'интервал сессии не погашен по пределу');
  assert.equal(toasts.length, 1, 'стопка предупреждений сессии: ' + toasts.length);
});
