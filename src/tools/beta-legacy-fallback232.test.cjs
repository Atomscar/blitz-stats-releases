// Детектор P3 контроля качества 23 Dec 2026 01:54 CET: legacy-флаг
// бета-канала без опубликованного beta.yml не останавливает стабильные
// обновления — эффективный канал честно откатывается на stable поименно,
// а при опубликованном манифесте выбор beta снова действует.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../section-a4-core5.js');

function checkSources(main, html) {
  const box = html.match(/<input[^>]*id="inBetaChannel"[^>]*>/);
  assert.ok(box, 'галочка бета-канала не найдена поименно');
  if (/\bdisabled\b/.test(box[0])) {
    assert.match(
      html,
      /канал превью пока не публикуется/,
      'отключённая галочка без честной причины отсутствия манифеста',
    );
  }
  assert.doesNotMatch(
    main,
    /autoUpdater\.channel\s*=\s*betaChannelName\(\s*store\.settings\.betaChannel/,
    'канал updater выставляется из сырого legacy-флага в обход отката на stable',
  );
  assert.match(
    main,
    /autoUpdater\.channel = betaChannelName\(SectionA4\.effectiveBetaChannel\(store\.settings, APP_VERSION\)\)/,
    'канал updater не выводится из эффективного канала с откатом на stable',
  );
}

test('legacy beta без манифеста: эффективный канал stable поименно', () => {
  assert.equal(C.effectiveBetaChannel({ betaChannel: true }, '2.3.3'), false, 'legacy betaChannel');
  assert.equal(
    C.effectiveBetaChannel({ betaChannelChoice: 'beta' }, '2.3.3'),
    false,
    'явный betaChannelChoice',
  );
  assert.equal(C.effectiveBetaChannel({ betaChannel: 'beta' }, '2.3.3'), false, 'строковая форма');
  assert.equal(C.effectiveBetaChannel({}, '2.3.3-beta.1'), false, 'prerelease без манифеста');
  assert.equal(
    C.betaChannelFileName(C.effectiveBetaChannel({ betaChannel: true }, '2.3.3'), 'win32', 'x64'),
    'latest.yml',
  );
});

test('опубликованный манифест: выбор beta снова действует, stable старше', () => {
  assert.equal(C.effectiveBetaChannel({ betaChannel: true }, '2.3.3', true), true);
  assert.equal(C.effectiveBetaChannel({ betaChannelChoice: 'beta' }, '2.3.3', true), true);
  assert.equal(C.effectiveBetaChannel({}, '2.3.3-beta.1', true), true);
  assert.equal(
    C.effectiveBetaChannel({ betaChannel: true, betaChannelChoice: 'stable' }, '2.3.3', true),
    false,
  );
  assert.equal(C.effectiveBetaChannel({}, '2.3.3', true), false);
});

test('источники: галочка и канал updater согласованы с откатом', () => {
  checkSources(
    fs.readFileSync(path.join(SRC, 'main.js'), 'utf8'),
    fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8'),
  );
});

test('seeded: сырой флаг в канале updater краснеет поименно', () => {
  assert.throws(
    () =>
      checkSources(
        'autoUpdater.channel = betaChannelName(store.settings.betaChannel);',
        '<input type="checkbox" id="inBetaChannel" disabled> канал превью пока не публикуется',
      ),
    /сырого legacy-флага/,
  );
});
