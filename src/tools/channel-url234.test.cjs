// П23CH234 сторож равенства копий адреса канала обновлений (QC 15:49):
// адрес в коде приложения, публикации сборки, файле разработки и
// копиях дерева сайта — один и тот же; расхождение любой копии
// краснит тест поименно. Шаблон pack-asar допускает только точный адрес.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB =
  [
    path.join(SRC, '..', '..', 'blitz-stats-web'),
    path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js'))) ||
  path.join(SRC, '..', '..', 'blitz-stats-web');
const CHANNEL = 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main';
const norm = (u) =>
  String(u)
    .replace(/\/(latest\.yml|snapshots(\/.*)?)$/, '')
    .replace(/\/$/, '');
function grab(file, re, label) {
  const text = fs.readFileSync(file, 'utf8');
  const m = text.match(re);
  assert.ok(m, 'копия адреса канала не найдена поименно: ' + label);
  return norm(m[1]);
}
function copies() {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  return [
    [
      'exe main-core4 DIRECT_UPDATE_BASE',
      grab(path.join(SRC, 'main-core4-230.js'), /DIRECT_UPDATE_BASE = '([^']+)'/, 'main-core4'),
    ],
    ['exe package.json publish.url', norm(pkg.build.publish.url)],
    [
      'exe dev-app-update.yml',
      grab(path.join(SRC, 'dev-app-update.yml'), /^url:\s*(\S+)/m, 'dev-app-update'),
    ],
    [
      'exe server-snapshots BASE_URL',
      grab(path.join(SRC, 'server-snapshots.js'), /BASE_URL = '([^']+)'/, 'server-snapshots'),
    ],
    [
      'exe main snapshotBaseUrl',
      grab(path.join(SRC, 'main.js'), /snapshotBaseUrl: '([^']+)'/, 'main snapshotBaseUrl'),
    ],
    [
      'web UPDATE_BASE',
      grab(path.join(WEB, 'web-blitz.js'), /UPDATE_BASE = '([^']+)'/, 'web UPDATE_BASE'),
    ],
    [
      'web diagnostics RELEASES_BASE',
      grab(path.join(WEB, 'diagnostics-web.js'), /RELEASES_BASE = '([^']+)'/, 'web diagnostics'),
    ],
    [
      'web server-snapshots BASE_URL',
      grab(path.join(WEB, 'server-snapshots.js'), /BASE_URL = '([^']+)'/, 'web server-snapshots'),
    ],
    // П23CH234 остаток (QC 19:34): три функциональные копии вне
    // списка — функция загрузки, скрипт синхронизации редиректа и
    // адрес снимка воркера. Документационные копии (README, RUNBOOK,
    // health.html, docs/stream8) поименно исключены: адрес там текст
    // для читателя, не исполняемый путь.
    [
      'web functions/api/download.js',
      grab(
        path.join(WEB, 'functions', 'api', 'download.js'),
        /'(https:\/\/raw\.githubusercontent\.com[^']+)'/,
        'web download function',
      ),
    ],
    [
      'web tools/sync-download-redirect.sh CHANNEL',
      grab(
        path.join(WEB, 'tools', 'sync-download-redirect.sh'),
        /CHANNEL='([^']+)'/,
        'web sync-download-redirect',
      ),
    ],
    [
      'web workers/api-worker.js snapshot',
      grab(
        path.join(WEB, 'workers', 'api-worker.js'),
        /'(https:\/\/raw\.githubusercontent\.com[^']+)'/,
        'web api-worker snapshot',
      ),
    ],
  ];
}
function checkCopies(list) {
  for (const [label, url] of list)
    assert.equal(url, CHANNEL, 'копия адреса канала разошлась поименно: ' + label + ' = ' + url);
  return list.length;
}

test('П23CH234 все копии адреса канала равны поименно (exe+web)', (t) => {
  if (!fs.existsSync(WEB)) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  assert.equal(checkCopies(copies()), 11);
  // Seeded: подсаженное изменение одной копии краснит поименно.
  const seeded = copies().map(([l, u], i) => [l, i === 1 ? u + '/other-branch' : u]);
  assert.throws(() => checkCopies(seeded), /publish\.url/);
  for (const idx of [8, 9, 10]) {
    const mutated = copies().map(([l, u], i) => [l, i === idx ? u + '/other-branch' : u]);
    assert.throws(() => checkCopies(mutated), new RegExp(copies()[idx][0].split(' ')[1]));
  }
  // Шаблон pack-asar — только точный адрес канала, не любой путь.
  const pack = fs.readFileSync(path.join(SRC, 'tools', 'pack-asar.js'), 'utf8');
  assert.ok(
    pack.includes('blitz-stats-releases\\/main$'),
    'PUBLISH_URL_RE не закреплён на точный адрес канала',
  );
});
