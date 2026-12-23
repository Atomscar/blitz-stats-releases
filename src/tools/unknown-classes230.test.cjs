// unknown-classes230.test.cjs — пакет «Неизвестные классы дефектов»
// 2.3.0 (13 Dec 2026): системный прокси/PAC + корпоративный CA,
// Controlled Folder Access при сохранении картинки, IME-композиция
// в командной палитре. Proof красный→зелёный: до фикса все три
// теста падают (нет системного пути сети, save-image молчит в лог,
// Enter посреди IME-композиции запускает команду).
// Запуск: node --test tools/unknown-classes230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('ПНЕИЗВ1-230 прокси/PAC: primary падает по сертификату, системный путь (Electron net) спасает GET', async () => {
  const SystemNet = require('../system-net230.js');
  let systemCalls = 0;
  const fetchJson = SystemNet.createSystemFetchJson({
    primary: async () => {
      const e = new Error('unable to verify the first certificate');
      e.code = 'UNABLE_TO_VERIFY_LEAF_SIGNATURE';
      throw e;
    },
    systemFetch: async (_url, init) => {
      systemCalls += 1;
      assert.equal(init.redirect, 'manual');
      return {
        status: 200,
        headers: { get: (n) => (n.toLowerCase() === 'content-type' ? 'application/json' : null) },
        text: async () => '{"status":"ok"}',
      };
    },
    resolveProxy: async () => 'DIRECT',
    userAgent: 'BlitzStats/test',
  });
  const body = await fetchJson(
    'https://api.worldoftanks.eu/wotb/account/info/?application_id=x',
    5000,
  );
  assert.equal(body, '{"status":"ok"}');
  assert.equal(systemCalls, 1);
});

test('ПНЕИЗВ1-230 прокси задан в системе: системный путь первый, HTTP-статус не ретраится вторым стеком', async () => {
  const SystemNet = require('../system-net230.js');
  let primaryCalls = 0;
  const fetchJson = SystemNet.createSystemFetchJson({
    primary: async () => {
      primaryCalls += 1;
      return '{"from":"primary"}';
    },
    systemFetch: async () => ({
      status: 429,
      headers: {
        get: (n) =>
          n.toLowerCase() === 'retry-after'
            ? '30'
            : n.toLowerCase() === 'content-type'
              ? 'application/json'
              : null,
      },
      text: async () => '{"status":"error"}',
    }),
    resolveProxy: async () => 'PROXY proxy.corp.example:8080',
    userAgent: 'BlitzStats/test',
  });
  await assert.rejects(
    () => fetchJson('https://api.worldoftanks.eu/x?application_id=x', 5000),
    (e) => e.statusCode === 429 && e.retryAfterMs === 30000,
  );
  assert.equal(primaryCalls, 0, '429 — ответ сервера, второй стек не дёргаем');
});

test('ПНЕИЗВ1-230 cross-origin редирект системного пути отклоняется, ключ не уходит чужому хосту', async () => {
  const SystemNet = require('../system-net230.js');
  const fetchJson = SystemNet.createSystemFetchJson({
    primary: async () => {
      const e = new Error('getaddrinfo ENOTFOUND');
      e.code = 'ENOTFOUND';
      throw e;
    },
    systemFetch: async () => ({
      status: 302,
      headers: {
        get: (n) => (n.toLowerCase() === 'location' ? 'https://evil.example/steal' : null),
      },
      text: async () => '',
    }),
    resolveProxy: async () => 'DIRECT',
    userAgent: 'BlitzStats/test',
  });
  await assert.rejects(
    () => fetchJson('https://api.worldoftanks.eu/x?application_id=SECRETKEY', 5000),
    (e) => !String(e.message).includes('SECRETKEY') && !String(e.message).includes('evil'),
  );
});

test('ПНЕИЗВ2-230 Controlled Folder Access: save-image при EPERM честно показывает диалог, не молчит в лог', async () => {
  const { createP6 } = require('../section-p6-main.js');
  const dialogs = [];
  let menuTemplate = null;
  let contextHandler = null;
  const p6 = createP6({
    getStore: () => ({ career: {}, account: { nickname: 'P' } }),
    app: { isPackaged: true, getAppPath: () => root },
    SectionP6: {
      contextMenuModel: () => [{ id: 'save-image', label: 'Сохранить картинку' }],
    },
    Menu: {
      buildFromTemplate: (tpl) => {
        menuTemplate = tpl;
        return { popup: () => {} };
      },
    },
    dialog: {
      showSaveDialog: async () => ({
        canceled: false,
        filePath: 'C:\\Users\\P\\Documents\\blitz-stats-image.png',
      }),
      showMessageBox: async (_win, opts) => {
        dialogs.push(opts);
        return { response: 0 };
      },
    },
    fs: {
      writeFileSync: () => {
        const e = new Error('EPERM: operation not permitted');
        e.code = 'EPERM';
        throw e;
      },
    },
    nativeImage: {
      createFromPath: () => ({ isEmpty: () => false, toPNG: () => Buffer.from([137, 80, 78, 71]) }),
    },
    clipboard: {},
    log: () => {},
  });
  const win = {
    webContents: {
      on: (ev, fn) => {
        if (ev === 'context-menu') contextHandler = fn;
      },
    },
  };
  p6.attachContextMenu(win);
  const src = 'file:///' + path.join(root, 'assets', 'icon.png').replace(/\\/g, '/');
  contextHandler({}, { mediaType: 'image', srcURL: src });
  assert.ok(menuTemplate?.[0], 'меню построено');
  await menuTemplate[0].click();
  assert.equal(dialogs.length, 1, 'пользователь видит причину, а не тишину');
  assert.match(String(dialogs[0].message), /не удалось сохранить/i);
  assert.match(String(dialogs[0].message), /Controlled Folder Access|защищ/i);
});

test('ПНЕИЗВ3-230 IME: командная палитра игнорирует Enter/Escape/стрелки посреди композиции', () => {
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  assert.ok(
    html.includes('<script src="cmdk-palette232.js"></script>'),
    'палитра грузится поименно',
  );
  const palette = fs.readFileSync(path.join(root, 'renderer', 'cmdk-palette232.js'), 'utf8'); // канон после выноса из inline
  const at = palette.indexOf("inp.addEventListener('keydown'");
  assert.ok(at > 0, 'обработчик палитры найден');
  const handler = palette.slice(at, at + 700);
  assert.match(handler, /isComposing/, 'Enter подтверждения IME не запускает команду');
  assert.match(handler, /229/, 'keyCode 229 (VK_PROCESSKEY) — запасной признак композиции');
});

test('ПНЕИЗВ1-230 проводка: main требует system-net230, модуль в build.files (урок 2.2.6)', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.match(main, /require\('\.\/system-net230\.js'\)/);
  assert.match(main, /electronNet\.fetch|net\.fetch/);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('system-net230.js'), 'system-net230.js в build.files');
  const lines = fs.readFileSync(path.join(root, 'system-net230.js'), 'utf8').split('\n').length - 1;
  assert.ok(lines <= capFor('system-net230.js', 600), 'модуль сверх cap: ' + lines); // фаза32
});
