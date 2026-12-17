// section-a4-screens.test.cjs — 2.3.0, распил renderer/section-a4-ui.js
// (879->565): экраны тура/онбординга/справки/обратной связи вынесены
// дословно в renderer/section-a4-screens.js (367) ради ratchet ≤600.
// Ядро (модалка, плашка, addButton/inject, MutationObserver, deep-link)
// и глобалы __blitzA4Ui/__blitzShowOnboarding остались в section-a4-ui.js;
// экраны грузятся предыдущим defer-скриптом и получают хелперы init(deps).
// Запуск: node --test tools/section-a4-screens.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const lines = (rel) => read(rel).split('\n').length - 1;

test('распил: оба модуля ≤600, экраны в screens, ядро и фикс observer в ui', () => {
  assert.ok(
    lines('renderer/section-a4-ui.js') <= capFor('renderer/section-a4-ui.js', 600),
    'ui ' + lines('renderer/section-a4-ui.js'),
  );
  assert.ok(
    lines('renderer/section-a4-screens.js') <= capFor('renderer/section-a4-screens.js', 600),
    'screens ' + lines('renderer/section-a4-screens.js'),
  );
  const ui = read('renderer/section-a4-ui.js');
  const screens = read('renderer/section-a4-screens.js');
  for (const name of ['showTour', 'showOnboarding', 'showHelp', 'showFeedback']) {
    assert.ok(screens.includes('function ' + name + '('), name + ' в screens');
    assert.ok(!ui.includes('function ' + name + '('), name + ' не дублируется в ui');
  }
  // buyer230: запись textContent только при отличии — иначе
  // MutationObserver зацикливает inject и окно виснет.
  assert.ok(ui.includes('if (existing.textContent !== label) existing.textContent = label;'));
  assert.ok(ui.includes('window.__blitzShowOnboarding = showOnboarding;'));
  assert.ok(screens.includes('setModalGuard(() => {'), 'guard обратной связи — через сеттер ядра');
});

test('распил: порядок загрузки и регистрация в упаковке', () => {
  const html = read('renderer/index.html');
  const iScreens = html.indexOf('<script src="section-a4-screens.js" defer></script>');
  const iUi = html.indexOf('<script src="section-a4-ui.js" defer></script>');
  assert.ok(iScreens >= 0 && iUi > iScreens, 'screens defer-скриптом перед ui');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'renderer покрыт glob в build.files');
  const ordering = read('asar-ordering.txt').split('\n');
  assert.equal(
    ordering.indexOf('renderer/section-a4-ui.js') >
      ordering.indexOf('renderer/section-a4-screens.js'),
    true, // Ф31: screens перед ui, не обязательно вплотную
    'asar-ordering: screens сразу перед ui',
  );
  const startup = read('startup230.js');
  assert.ok(
    startup.indexOf("'renderer/section-a4-screens.js'") <
      startup.indexOf("'renderer/section-a4-ui.js'"),
    'ASAR_ORDERING startup230: screens перед ui', // Ф31
  );
  const baseline = JSON.parse(read('tools/ratchet-baseline.json'));
  assert.ok(
    baseline.grandfatheredRenderer['section-a4-ui.js'] === undefined ||
      baseline.grandfatheredRenderer['section-a4-ui.js'] > 600,
    'grandfatheredRenderer только для >600: section-a4-ui.js',
  ); // фаза32
  const catchBaseline = JSON.parse(read('tools/catch-ratchet-baseline.json'));
  assert.deepEqual(catchBaseline.files['renderer/section-a4-screens.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
});

test('распил: vm-загрузка в порядке index.html ставит прежние глобалы', () => {
  const makeEl = () => ({
    style: {},
    children: [],
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    setAttribute() {},
    getAttribute() {
      return null;
    },
    focus() {},
    remove() {},
    addEventListener() {},
  });
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {}, // Ф31: harness
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    document: {
      createElement: makeEl,
      getElementById: () => null,
      querySelector: () => null,
      body: makeEl(),
      activeElement: null,
      addEventListener() {},
    },
    addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('renderer/section-a4-screens.js'), sandbox);
  assert.deepEqual(Object.keys(sandbox.__blitzA4Screens).sort(), [
    'init',
    'showFeedback',
    'showHelp',
    'showOnboarding',
    'showTour',
  ]);
  vm.runInContext(read('renderer/section-a4-ui.js'), sandbox);
  assert.equal(sandbox.__blitzA4Ui, true);
  assert.equal(typeof sandbox.__blitzShowOnboarding, 'function');
  assert.equal(sandbox.__blitzShowOnboarding, sandbox.__blitzA4Screens.showOnboarding);
});
