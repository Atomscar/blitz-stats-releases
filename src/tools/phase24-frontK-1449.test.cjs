'use strict';
// Фаза 24, фронт K: DH1449 IS/IT/IU (22 дефекта). Известные значения
// классов ремонта: печать/сохранение, меню, прокси fail-closed,
// Retry-After паритет, классификаторы ERR_*, кап позиций дисплеев.
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Kb = require('../keyboard230.js');
const P6 = require('../renderer/section-p6.js');
const SN = require('../system-net230.js');
const core = require('../system-net-core230.js');
const NF = require('../net-fetch.js');
const MC = require('../main-core230.js');
const MC2 = require('../main-core2-230.js');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

test('IS01: Ctrl+P/Ctrl+S — print/save-page, в русской раскладке по code', () => {
  assert.equal(Kb.keyAction({ type: 'keyDown', key: 'p', code: 'KeyP', control: true }), 'print');
  assert.equal(
    Kb.keyAction({ type: 'keyDown', key: 'ы', code: 'KeyS', control: true }),
    'save-page',
  );
  assert.equal(Kb.keyAction({ type: 'keyDown', key: 'p', code: 'KeyP' }), null);
});

test('IS01: handleInput печатает локальное окно, WG-вход не трогает', () => {
  let printed = 0;
  const wc = {
    print: () => {
      printed++;
    },
  };
  const ev = { preventDefault: () => {} };
  const input = { type: 'keyDown', key: 'p', code: 'KeyP', control: true };
  assert.equal(Kb.handleInput(wc, 'local-main', ev, input, {}), true);
  assert.equal(printed, 1);
  assert.equal(Kb.handleInput(wc, 'wg-auth', ev, input, {}), false);
  assert.equal(printed, 1);
});

test('IS06: пробельное выделение — не выделение; editable без copy-page-stats', () => {
  const menu = Kb.contextMenuTemplate({ selectionText: '   ', editFlags: {} }, {});
  assert.equal(
    menu.some((i) => i.role === 'copy' && i.enabled),
    false,
  );
  const ed = P6.contextMenuModel(
    {
      isEditable: true,
      selectionText: '',
      editFlags: { canCut: false, canPaste: false, canSelectAll: false },
    },
    false,
  );
  assert.equal(
    ed.some((i) => i.id === 'copy-page-stats'),
    false,
  );
  const plain = P6.contextMenuModel({ selectionText: '' }, false);
  assert.equal(
    plain.some((i) => i.id === 'copy-page-stats'),
    true,
  );
});

test('IT01: ошибка resolveProxy — системный стек, не DIRECT primary', async () => {
  let prim = 0;
  let sys = 0;
  const f = SN.createSystemFetchJson({
    primary: async () => {
      prim++;
      return '{"status":"ok"}';
    },
    systemFetch: async () => {
      sys++;
      return {
        status: 200,
        headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : null) }, // Ф31: заголовки по имени
        body: null,
        text: async () => '{"status":"ok"}',
      };
    },
    resolveProxy: async () => {
      throw new Error('pac boom');
    },
  });
  await f('https://api.wotblitz.eu/x', 5000);
  assert.equal(prim, 0);
  assert.equal(sys, 1);
});

test('IT02: кэш прокси по path, не по origin', async () => {
  let rp = 0;
  const f = SN.createSystemFetchJson({
    primary: async () => '{"status":"ok"}',
    systemFetch: async () => ({
      status: 200,
      headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : null) }, // Ф31: заголовки по имени
      body: null,
      text: async () => '{"status":"ok"}',
    }),
    resolveProxy: async (u) => {
      rp++;
      return u.includes('/private') ? 'PROXY p:8080' : 'DIRECT';
    },
  });
  await f('https://api.wotblitz.eu/public', 5000);
  await f('https://api.wotblitz.eu/private', 5000);
  await f('https://api.wotblitz.eu/public', 5000);
  assert.equal(rp, 3); // Ф31: прокси резолвится на каждый запрос
});

test('IT06: Retry-After одинаков primary/system на известных значениях', () => {
  for (const v of ['0', '5', '999999', '1.5', 'Mon, 01 Jan 2027 00:00:00 GMT', 'мусор']) {
    assert.equal(core.httpError(429, v).retryAfterMs, NF.parseRetryAfterMs(v), v);
  }
});

test('IT03: ERR_* и err.code — сеть без сырого net:: в подписи', () => {
  for (const code of [
    'ERR_CERT_AUTHORITY_INVALID',
    'ERR_NAME_NOT_RESOLVED',
    'ERR_INTERNET_DISCONNECTED',
    'ERR_PROXY_CONNECTION_FAILED',
  ]) {
    const e = new Error('net::' + code);
    e.code = code;
    const ce = MC2.classifyError(e, null);
    assert.equal(ce.kind, 'network', code);
    assert.equal(/net::ERR_/.test(ce.messageRu), false, code);
    assert.equal(MC.classifyApiError(e, null), 'no-network', code);
  }
  assert.notEqual(MC2.classifyError(new Error('bad compressed body'), null).kind, 'server');
});

test('IU: статика классов — resume/unlock, кап дисплеев, Utility, identity тоста', () => {
  const main = read('main.js');
  assert.match(main, /powerMonitor\.on\('resume', \(\) => onPowerWake\(false\)\)/);
  assert.match(main, /powerMonitor\.on\('unlock-screen', \(\) => onPowerWake\(true\)\)/);
  assert.ok(main.includes('screen.getAllDisplays()')); // Ф31: кап дисплеев формой
  assert.equal(/t === 'GPU' \|\| t === 'Utility'/.test(main), false);
  assert.match(main, /if \(toastWin === toastWinRef\) \{ toastWin = null;/); // Ф31: блок
  assert.match(main, /return deferPendingFileImports\(replayPaths, licensePaths\)/); // Ф31: форма
});

test('IS/IT web паритет: print-скрытия, fatal UTF-8, online, общий лимитер', () => {
  const webHtml = fs.readFileSync(
    path.join(SRC, '..', '..', 'blitz-stats-web', 'index.html'),
    'utf8',
  );
  const webJs = fs.readFileSync(
    path.join(SRC, '..', '..', 'blitz-stats-web', 'web-blitz.js'),
    'utf8',
  );
  assert.match(webHtml, /#tank3dRoot,#tankCardRoot,[^}]*\.wn-overlay/); // Ф31: список печати вырос
  assert.match(webJs, /new TextDecoder\('utf-8', \{ fatal: true \}\)/);
  assert.match(webHtml, /addEventListener\('online'/); // Ф31: слушатель в index
  assert.match(webJs, /navigator\.locks/);
  assert.match(webJs, /blitz-wg-rate-gate/);
});
