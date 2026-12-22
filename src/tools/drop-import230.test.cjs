'use strict';
// drop-import230.test.cjs — ПРЕП230: вынесенный из inline блок
// перетаскивания грузится отдельным модулем и ведёт себя как раньше:
// ссылка не импортируется, виджет не импортирует, JSON/лицензия/
// реплеи маршрутизируются поименно, виртуальный файл назван.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function harness(opts = {}) {
  const listeners = {};
  const calls = { load: 0, importStats: [], importLicense: [], importReplays: [], confirm: 0 };
  const elements = {};
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    IS_WIDGET: !!opts.widget,
    IS_WIDGET_SETTINGS: false,
    updateMsg: '',
    tr: (k, ru) => ru,
    load: () => {
      calls.load += 1;
    },
    noteSwallowedError: () => {},
    announceLive: () => {},
    fmtDateOnly: () => '01.12.2026',
    askDestructive: async () => opts.confirmJson !== false,
    readImportFileText: async (f) => f.text || '{"account":{"nickname":"N","region":"eu"}}',
  };
  sandbox.window = sandbox;
  sandbox.document = {
    body: {
      classList: { add: () => {}, remove: () => {} },
      appendChild: (el) => {
        elements[el.id] = el;
      },
    },
    getElementById: (id) => elements[id] || null,
    createElement: () => ({
      id: '',
      style: {},
      textContent: '',
      setAttribute: () => {},
    }),
    querySelectorAll: () => [],
  };
  sandbox.window.addEventListener = (name, fn) => {
    (listeners[name] = listeners[name] || []).push(fn);
  };
  sandbox.window.confirm = () => {
    calls.confirm += 1;
    return true;
  };
  sandbox.window.P1Features = { parseJsonBom: (s) => JSON.parse(s) };
  sandbox.window.blitz = {
    pathForFile: (f) => f.path || '',
    importStats: async (text) => {
      calls.importStats.push(text);
      return { ok: true };
    },
    importLicense: async (p) => {
      calls.importLicense.push(p);
      return { ok: true, message: 'ok' };
    },
    importReplaysPaths: async (paths) => {
      calls.importReplays.push(paths);
      return { added: paths.length, skipped: 0, quarantined: 0, failed: 0, ignored: 0 };
    },
    onImportReplaysProgress: (fn) => {
      calls.progress = fn;
    },
    onReplayImportResult: (fn) => {
      calls.result = fn;
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, '..', 'renderer', 'drop-import230.js'), 'utf8'),
    sandbox,
  );
  const fire = async (name, event) => {
    for (const fn of listeners[name] || []) await fn(event);
  };
  return { sandbox, calls, fire, elements };
}

function dropEvent(files) {
  return {
    preventDefault: () => {},
    target: null,
    dataTransfer: { types: ['Files'], files },
  };
}

test('drop-import230: регистрация, ссылка, прогресс и результат', async () => {
  const h = harness();
  assert.equal(h.sandbox.window.__replayDrop230, true);
  await h.fire('dragover', {
    preventDefault: () => {},
    target: null,
    dataTransfer: { types: ['text/uri-list'], dropEffect: '' },
  });
  await h.fire('drop', {
    preventDefault: () => {},
    target: null,
    dataTransfer: { types: ['text/uri-list'], files: [] },
  });
  assert.match(h.sandbox.updateMsg, /Ссылка сюда не импортируется/);
  h.calls.progress({ processed: 2, total: 3, added: 1, cancelled: true });
  assert.match(h.sandbox.updateMsg, /обработано 2/);
  h.calls.result({ ok: true, added: 2, skipped: 1, failed: 0, ignored: 1 });
  assert.match(h.sandbox.updateMsg, /добавлено 2/);
  h.calls.result({ ok: false, message: 'битый' });
  assert.match(h.sandbox.updateMsg, /битый/);
});

test('drop-import230: JSON, лицензия, реплей и виртуальный файл поименно', async () => {
  const h = harness();
  const files = [
    {
      name: 'pack.json',
      size: 10,
      path: 'C:\\pack.json',
      text: '{"account":{"nickname":"N","region":"eu"},"exportedAt":"2026-12-01"}',
    },
    { name: 'key.blitz-license', size: 10, path: 'C:\\key.blitz-license' },
    { name: 'battle.wotbreplay', size: 10, path: 'C:\\battle.wotbreplay' },
    { name: 'virtual.wotbreplay', size: 10, path: '' },
  ];
  await h.fire('drop', dropEvent(files));
  assert.equal(h.calls.importStats.length, 1);
  assert.deepEqual(h.calls.importLicense, ['C:\\key.blitz-license']);
  assert.equal(JSON.stringify(h.calls.importReplays), JSON.stringify([['C:\\battle.wotbreplay']]));
  assert.match(h.sandbox.updateMsg, /virtual\.wotbreplay/);
  assert.equal(h.sandbox.window.__dropBusy, false);
});

test('drop-import230: виджет и занятый импорт не импортируют молча', async () => {
  const widget = harness({ widget: true });
  await widget.fire('drop', dropEvent([{ name: 'a.wotbreplay', size: 1, path: 'C:\\a' }]));
  assert.equal(widget.calls.importReplays.length, 0);
  assert.match(widget.elements.widgetDropMsg.textContent, /главное окно/);
  const busy = harness();
  busy.sandbox.window.__dropBusy = true;
  await busy.fire('drop', dropEvent([{ name: 'a.wotbreplay', size: 1, path: 'C:\\a' }]));
  assert.equal(busy.calls.importReplays.length, 0);
  assert.match(busy.sandbox.updateMsg, /Импорт уже идёт/);
});

test('drop-import230: отмена JSON и файл без пути названы честно', async () => {
  const h = harness({ confirmJson: false });
  await h.fire(
    'drop',
    dropEvent([{ name: 'pack.json', size: 10, path: 'C:\\pack.json', text: '{}' }]),
  );
  assert.equal(h.calls.importStats.length, 0);
  assert.match(h.sandbox.updateMsg, /Импорт JSON отменён/);
  const virtual = harness();
  await virtual.fire('drop', dropEvent([{ name: 'x.wotbreplay', size: 1, path: '' }]));
  assert.match(virtual.sandbox.updateMsg, /не имеет пути на диске|Пропущено без пути/);
});
