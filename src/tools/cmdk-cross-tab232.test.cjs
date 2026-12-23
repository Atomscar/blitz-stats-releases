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
