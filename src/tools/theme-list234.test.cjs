// П23TH234 сторож равенства копий списка фоновых тем (QC 15:54):
// плитки отрисовщика, правила оформления, допустимые значения
// главного процесса и список экспорта настроек — один набор из 25;
// классическая тема поименно без картинки, остальные — с файлами
// полного фона и миниатюры. Расхождение копии краснит поименно.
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
const BASE = ['battle', 'metal', 'sunset', 'classic'];
const read = (p) => fs.readFileSync(p, 'utf8');
function tilesOf(html, marker) {
  const start = html.indexOf(marker);
  assert.ok(start >= 0, 'список плиток не найден поименно: ' + marker);
  const seg = html.slice(start, html.indexOf('];', start));
  return [...seg.matchAll(/\{ v:\s*'([a-z_]+)'/g)].map((m) => m[1]);
}
function cssThemes(html) {
  return [...new Set([...html.matchAll(/body\.full\[data-theme="([a-z_]+)"\]/g)].map((m) => m[1]))];
}
function exportList(file) {
  const m = read(file).match(/'(battle metal sunset classic [a-z_ ]+)'/);
  assert.ok(m, 'список экспорта тем не найден поименно: ' + file);
  return m[1].split(' ');
}
function checkSets(label, sets) {
  const [first, ...rest] = sets;
  for (const [name, list] of rest) {
    const missing = first[1].filter((x) => !list.includes(x));
    const extra = list.filter((x) => !first[1].includes(x));
    assert.deepEqual(
      { missing, extra },
      { missing: [], extra: [] },
      label + ': копия «' + name + '» разошлась с «' + first[0] + '» поименно',
    );
  }
  return first[1];
}

test('П23TH234 копии списка фоновых тем равны поименно, файлы на месте (exe+web)', (t) => {
  if (!fs.existsSync(WEB)) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const exeHtml = read(path.join(SRC, 'renderer', 'index.html'));
  const offline = tilesOf(exeHtml, 'const OFFLINE_BGS = [');
  const allowed = [
    ...BASE,
    ...read(path.join(SRC, 'main-core3-230.js'))
      .match(/OFFLINE_THEME_VALUES = \[([^\]]+)\]/)[1]
      .match(/'([a-z_]+)'/g)
      .map((x) => x.replace(/'/g, '')),
  ];
  const all = checkSets('exe', [
    ['плитки+базовые', [...BASE, ...offline]],
    ['допустимые значения main', allowed],
    ['экспорт настроек', exportList(path.join(SRC, 'renderer', 'p1-features.js'))],
  ]);
  assert.equal(all.length, 25);
  // Правила оформления: все, кроме классической поименно без картинки.
  const css = cssThemes(exeHtml);
  assert.deepEqual(
    all.filter((x) => x !== 'classic' && !css.includes(x)),
    [],
    'темы без правила оформления поименно',
  );
  assert.ok(!css.includes('classic'), 'classic поименно без правила с картинкой');
  // Файлы: офлайн-темы — полный фон и миниатюра, базовые — webp и миниатюра.
  for (const v of offline) {
    assert.ok(
      fs.existsSync(path.join(SRC, 'assets', 'offline', 'backgrounds', v + '_4k.jpg')),
      'нет полного фона поименно: ' + v,
    );
    assert.ok(
      fs.existsSync(path.join(SRC, 'assets', 'offline', 'backgrounds', 'thumbs', v + '.jpg')),
      'нет миниатюры поименно: ' + v,
    );
  }
  for (const v of ['battle', 'metal', 'sunset']) {
    assert.ok(fs.existsSync(path.join(SRC, 'assets', 'bg-' + v + '.webp')), 'нет фона: ' + v);
    assert.ok(
      fs.existsSync(path.join(SRC, 'assets', 'offline', 'backgrounds', 'thumbs', v + '.jpg')),
      'нет миниатюры: ' + v,
    );
  }
  // Web: плитки, допустимые значения и экспорт — тот же набор.
  const webHtml = read(path.join(WEB, 'index.html'));
  const webOffline = tilesOf(webHtml, 'const OFFLINE_BGS_WEB = [');
  checkSets('web', [
    ['exe набор', all],
    ['web плитки+базовые', [...BASE, ...webOffline]],
    ['web экспорт настроек', exportList(path.join(WEB, 'p1-features.js'))],
  ]);
  const webCss = cssThemes(webHtml);
  assert.deepEqual(
    all.filter((x) => x !== 'classic' && !webCss.includes(x)),
    [],
    'web темы без правила оформления поименно',
  );
  // Seeded: плитка без правила/допустимого значения краснит поименно.
  assert.throws(
    () =>
      checkSets('seeded', [
        ['плитки+базовые', [...all, 'new_theme']],
        ['допустимые значения main', all],
      ]),
    /new_theme|разошлась/,
  );
});
