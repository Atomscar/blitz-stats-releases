// Детектор P3 контроля качества 23 Dec 2026 05:12 CET: сброс реестра
// копирования при ротации токена OBS, смене аккаунта и явной очистке
// чистил только реестр главного процесса; локальные реестры окон —
// главного окна и виджета (renderer/index.html), тоста
// (renderer/toast.html) и служебного экрана (section-a4-screens.js) —
// никто не сбрасывал, и позднее асинхронное копирование после ротации
// восстанавливало в буфер старую ссылку OBS со старым токеном, а при
// смене аккаунта — текст прежнего аккаунта. Ремонт: локальные реестры
// сверяются с поколением главного процесса перед восстановлением
// (П23CR232) — главное окно, виджет, тост и служебный экран поименно
// спрашивают main и при сбросе после начала копирования локальную
// копию не восстанавливают и локальный реестр гасят; main при сбросе
// после начала позднего копирования убирает устаревшую запись из
// буфера. На сайте тот же класс: сброс аккаунта ставит межвкладочную
// reset-метку вместо удаления записи, локальный реестр помечается
// unknown, чтобы поздняя запись убиралась, а не восстанавливала старое.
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
const read = (p) => fs.readFileSync(p, 'utf8');
const surfaces = () => [
  ['главное окно и виджет', read(path.join(SRC, 'renderer', 'index.html'))],
  ['тост', read(path.join(SRC, 'renderer', 'toast.html'))],
  ['служебный экран', read(path.join(SRC, 'renderer', 'section-a4-screens.js'))],
];

test('П23CR232 main: сброс после начала позднего копирования убирает запись из буфера', async () => {
  const R = require(path.join(SRC, 'resilience230.js'));
  assert.strictEqual(typeof R.copyResetSince230, 'function', 'нет сверки поколения сброса');
  const since = Date.now() - 1000;
  R.noteExternalCopy230('старая ссылка OBS со старым токеном');
  R.resetCopyRegistry230(); // ротация токена / смена аккаунта / очистка
  assert.strictEqual(R.copyResetSince230(since), true, 'сброс после начала не виден окну');
  assert.strictEqual(R.copyResetSince230(Date.now() + 60000), false, 'будущий сброс не заявляется');
  let buf = 'поздний текст прежнего аккаунта';
  const clipboard = {
    clear: () => {
      buf = '';
    },
    writeText: (t) => {
      buf = t;
    },
  };
  const restored = await R.restoreCopy230('поздний текст прежнего аккаунта', since, clipboard);
  assert.strictEqual(restored, true, 'устаревшая запись после сброса не убрана');
  assert.strictEqual(buf, '', 'старая ссылка OBS вернулась в буфер после ротации');
  // новая копия после сброса восстанавливается как прежде
  R.noteExternalCopy230('новая ссылка OBS');
  buf = 'поздний текст';
  assert.strictEqual(await R.restoreCopy230('поздний текст', since, clipboard), true);
  assert.strictEqual(buf, 'новая ссылка OBS');
});

test('П23CR232 окна поименно сверяются с main перед локальным восстановлением', () => {
  for (const [name, s] of surfaces()) {
    assert.ok(s.includes('П23CR232'), name + ': нет сверки поколения сброса с main');
    assert.ok(
      /copyRegistry\(\{\s*action: 'restore'/.test(s),
      name + ': нет запроса восстановления в main',
    );
    assert.ok(/\.reset\b/.test(s), name + ': ответ main о сбросе не читается');
    // seeded: снятие маркера сверки краснит проверку поименно
    assert.strictEqual(s.replaceAll('П23CR232', '').includes('П23CR232'), false, name + ' seeded');
  }
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(main.includes('copyResetSince230'), 'main не называет сброс окну поименно');
  assert.strictEqual(
    main.replaceAll('copyResetSince230', '').includes('copyResetSince230'),
    false,
    'main seeded',
  );
});

test('П23CR232 сайт: сброс ставит межвкладочную reset-метку, локальный реестр unknown', (t) => {
  if (!fs.existsSync(path.join(WEB, 'web-blitz.js')))
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const web = read(path.join(WEB, 'web-blitz.js'));
  const a = web.indexOf('function clearAccountScopedWeb');
  assert.ok(a >= 0, 'clearAccountScopedWeb не найдена');
  const seg = web.slice(a, a + 1200);
  assert.ok(seg.includes('П23CR232'), 'сайт: нет reset-метки реестра копирования');
  assert.ok(/unknown: true, reset: true/.test(seg), 'сайт: межвкладочная метка не reset');
  assert.ok(seg.includes('lastUnknown = true'), 'сайт: локальный реестр не помечен unknown');
  assert.ok(seg.includes('lastRestore = null'), 'сайт: локальное восстановление не погашено');
  assert.strictEqual(seg.replaceAll('П23CR232', '').includes('П23CR232'), false, 'сайт seeded');
});
