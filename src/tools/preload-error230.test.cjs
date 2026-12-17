// preload-error230.test.cjs — useful №1272 (фаза 24 фронт I):
// слепая зона самодиагностики preload-error. Известные значения
// формата, seeded битый preload даёт запись журнала с путём и
// причиной, здоровый preload записи не даёт, дубль harden не плодит
// вторую запись, чистка секретов применяется, регистрация в
// build.files и подключение классом в hardenWebContents.
// Запуск: node --test tools/preload-error230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const SRC = path.join(__dirname, '..');
const P = require('../preload-error230.js');

test('формат: окно, путь и причина в одной строке (известное значение)', () => {
  const line = P.formatPreloadError(
    'главное окно',
    'C:\\app\\preload.js',
    new Error('contextBridge недоступен'),
    (t) => t, // Ф31: scrub передан
  );
  assert.ok(line.startsWith('preload-error (главное окно): C:\\app\\preload.js — '));
  assert.ok(line.includes('contextBridge недоступен'));
  assert.ok(!/[\r\n]/.test(line));
});

test('формат: битые входы честно называются, не undefined', () => {
  const line = P.formatPreloadError('', null, null, (t) => t); // Ф31
  assert.ok(line.includes('окно без подписи'));
  assert.ok(line.includes('путь preload не сообщён'));
  assert.ok(line.includes('причина не сообщена'));
  assert.ok(!line.includes('undefined'));
});

test('формат: scrub применяется к пути и причине, кап длины держится', () => {
  const scrub = (t) => String(t).replace(/SECRET/g, '[скрыто]');
  const line = P.formatPreloadError(
    'виджет',
    'C:\\Users\\SECRET\\preload.js',
    new Error('SECRET ' + 'x'.repeat(2000)),
    scrub,
  );
  assert.ok(!line.includes('SECRET'));
  assert.ok(line.length <= P.MAX_LINE_CHARS + 1);
});

test('seeded битый preload: запись журнала и отчёт с путём и причиной', () => {
  const wc = new EventEmitter();
  const logs = [];
  const reports = [];
  assert.equal(
    P.attachPreloadErrorHandler(wc, 'виджет', {
      log: (lvl, msg) => logs.push([lvl, msg]),
      report: (err) => reports.push(err),
      scrub: (t) => String(t),
      note: () => {},
    }),
    true,
  );
  wc.emit('preload-error', {}, 'C:\\app\\preload.js', new Error('seeded: мост упал'));
  assert.equal(logs.length, 1);
  assert.equal(logs[0][0], 'ERROR');
  assert.ok(logs[0][1].includes('preload.js'));
  assert.ok(logs[0][1].includes('seeded: мост упал'));
  assert.equal(reports.length, 1);
  assert.ok(reports[0] instanceof Error);
});

test('здоровый preload: события нет — записи нет; дубль harden не плодит вторую', () => {
  const wc = new EventEmitter();
  const logs = [];
  const deps = { log: (_lvl, msg) => logs.push(msg), report: () => {}, note: () => {} };
  assert.equal(P.attachPreloadErrorHandler(wc, 'тост после боя', deps), true);
  assert.equal(P.attachPreloadErrorHandler(wc, 'тост после боя', deps), false);
  assert.equal(logs.length, 0);
  wc.emit('preload-error', {}, 'preload.js', new Error('один раз'));
  assert.equal(logs.length, 1);
});

test('сбой журнала/отчёта не роняет обработчик, уходит в note', () => {
  const wc = new EventEmitter();
  const notes = [];
  P.attachPreloadErrorHandler(wc, 'главное окно', {
    log: () => {
      throw new Error('диск полон');
    },
    report: () => Promise.reject(new Error('сеть')),
    note: (e) => notes.push(e),
  });
  wc.emit('preload-error', {}, 'preload.js', new Error('причина'));
  assert.equal(notes.length, 1);
  return new Promise((resolve) =>
    setImmediate(() => {
      assert.equal(notes.length, 1); // report не вызывался после throw log — честно
      resolve();
    }),
  );
});

test('регистрация: модуль в build.files, подключение классом в hardenWebContents', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('preload-error230.js'));
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.ok(main.includes("require('./preload-error230.js')"));
  const harden = main.slice(
    main.indexOf('function hardenWebContents'),
    main.indexOf('function hardenWebContents') + 1200,
  );
  assert.ok(harden.includes('attachPreloadErrorHandler'));
  assert.ok(harden.includes('redactSecrets'));
  // Все 4 окна с preload проходят harden с русской подписью.
  for (const label of ['главное окно', 'виджет', 'настройки виджета', 'тост после боя']) {
    assert.ok(main.includes("'" + label + "'"), label);
  }
  assert.equal((main.match(/preload: path\.join\(__dirname, 'preload\.js'\)/g) || []).length, 4);
});
