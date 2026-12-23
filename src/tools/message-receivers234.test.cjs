'use strict';
/* П23MR234 (QC 20:09): класс приёмников сообщений сторожем не
 * закреплён — новый приёмник без проверки типа, идентификатора или
 * источника пройдёт зелёным. Сторож: места приёмников заморожены
 * поименно по файлам и числу, у каждого файла поименная проверка
 * рядом с приёмником; комментарий точки входа OCR — белое исключение. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const RECEIVER_RE =
  /(addEventListener\(\s*['"]message['"]|\.on\(\s*['"]message['"]|\.once\(\s*['"]message['"]|onmessage\s*=)/g;
const EXE_SITES = {
  'renderer/confetti.js': 2,
  'ocr-utility.js': 1,
  'replay-worker230.js': 1,
  'replay-import230.js': 1,
  'section-a4-core4.js': 1,
  'live-diag230.js': 1,
  'ocr-worker-entry.js': 1, // только комментарий, настоящий приёмник — скрипт OCR
};
const EXE_GUARDS = {
  'renderer/confetti.js': 'msg.data.callback !== id',
  'ocr-utility.js': "msg.type !== 'recognize'",
  'replay-worker230.js': "msg.type === 'init'",
  'replay-import230.js': 'msg.id !== p.id',
  'section-a4-core4.js': 'pending.has(msgId)',
  'live-diag230.js': "worker.once('error'",
};
const WEB_SITES = { 'sw.js': 1 };
const WEB_GUARDS = { 'sw.js': "event.data.type === 'SKIP_WAITING'" };

function scan(root) {
  const sites = {};
  const texts = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!['node_modules', 'dist', '.tools', '.git'].includes(e.name))
          walk(path.join(dir, e.name));
        continue;
      }
      if (!/\.(js|html)$/.test(e.name) || e.name.includes('.min.') || e.name.includes('.test.'))
        continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      const text = fs.readFileSync(full, 'utf8');
      const found = (text.match(RECEIVER_RE) || []).length;
      if (found) {
        sites[rel] = found;
        texts[rel] = text;
      }
    }
  };
  walk(root);
  return { sites, texts };
}

function check(found, expected, guards, label) {
  assert.deepEqual(
    found.sites,
    expected,
    label + ': приёмники сообщений разошлись с замороженным списком поименно',
  );
  for (const [file, token] of Object.entries(guards))
    assert.ok(
      found.texts[file] && found.texts[file].includes(token),
      label + ': приёмник без проверки типа/идентификатора/источника поименно: ' + file,
    );
}

test('П23MR234: приёмники сообщений приложения заморожены с проверками', () => {
  check(scan(ROOT), EXE_SITES, EXE_GUARDS, 'приложение');
  assert.throws(
    () =>
      check(
        { sites: { ...EXE_SITES, 'new-receiver.js': 1 }, texts: {} },
        EXE_SITES,
        EXE_GUARDS,
        'seeded',
      ),
    /разошлись с замороженным списком/,
  );
  const found = scan(ROOT);
  found.texts['replay-import230.js'] = found.texts['replay-import230.js'].replace(
    'msg.id !== p.id',
    'true',
  );
  assert.throws(() => check(found, EXE_SITES, EXE_GUARDS, 'seeded'), /replay-import230/);
});

test('П23MR234: приёмник сервис-воркера сайта заморожен с проверкой источника', (t) => {
  const candidates = [
    path.join(__dirname, '..', '..', '..', 'blitz-stats-web'),
    path.join(__dirname, '..', '..', '..', '..', 'blitz-stats-web'),
  ];
  const web = candidates.find((c) => fs.existsSync(path.join(c, 'sw.js')));
  if (!web) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  check(scan(web), WEB_SITES, WEB_GUARDS, 'сайт');
  const sw = fs.readFileSync(path.join(web, 'sw.js'), 'utf8');
  assert.ok(sw.includes('event.source?.url'), 'сайт: проверка источника SW потеряна поименно');
  assert.ok(sw.includes("'push-rotation-retry'"), 'сайт: второй тип сообщения SW потерян поименно');
});
