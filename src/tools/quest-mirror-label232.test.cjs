// Детектор P3 контроля качества 23 Dec 2026 02:16 CET: метка владельца
// зеркала квестов (questsLegacyClaimedBy, пара «идентификатор:регион»)
// чистится на всех трёх явных путях — очистка аккаунта, выход из
// Wargaming и смена ключа — вместе с зеркалом и картой квестов, а на
// сайте в resetAccountState. Обычная смена аккаунта метку не трогает:
// история прежнего сохраняется. Слияние с резервной копией чужую метку
// зеркало оправдывать не даёт (exe и web поименно).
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
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const NEEDLE = 'delete store.settings.questsLegacyClaimedBy;';
const seg = (src, from, to) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
  return src.slice(a, b);
};

test('П22QL232 метка зеркала квестов чистится на трёх явных путях поименно', () => {
  const paths = [
    ['clear-account', seg(main, "ipcMain.handle('clear-account'", "ipcMain.handle('set-mode'")],
    ['wgLogout', seg(main, 'async function wgLogout()', 'function wgAuthState()')],
    ['keyChanged', seg(main, 'keyChanged = true;', 'if (typeof s.gpuSafeMode')],
  ];
  for (const [name, s] of paths) {
    assert.ok(s.includes('store.settings.questsUnlocked = {}'), name + ': зеркало не чистится');
    assert.ok(s.includes(NEEDLE), name + ': метка владельца зеркала переживает явную очистку');
    // seeded: удаление очистки метки краснит проверку поименно
    assert.strictEqual(s.replace(NEEDLE, '').includes(NEEDLE), false, name + ' seeded');
  }
  // обычная смена аккаунта историю прежнего сохраняет, метку не стирает
  const sel = seg(main, 'async function selectAccount', 'async function fetchAchSections');
  assert.ok(!sel.includes(NEEDLE), 'смена аккаунта метку зеркала не стирает');
});

test('П22QL232 сайт и слияние с копией: метка без владельца не доказательство', (t) => {
  // слияние exe: чужая метка не пропускает зеркало и саму метку
  assert.ok(
    main.includes("k === 'questsUnlocked' || k === 'questsLegacyClaimedBy') && claimedForeignWX"),
    'exe слияние: чужая метка оправдывает зеркало',
  );
  if (!fs.existsSync(path.join(WEB, 'web-blitz.js'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  const reset = seg(web, 'function resetAccountState()', '// ---------- Публичный интерфейс');
  assert.ok(reset.includes('store.settings.questsUnlocked = {}'), 'web reset: зеркало');
  assert.ok(reset.includes(NEEDLE), 'web reset: метка владельца зеркала переживает очистку');
  assert.strictEqual(reset.replace(NEEDLE, '').includes(NEEDLE), false, 'web reset seeded');
  const backup = fs.readFileSync(path.join(WEB, 'blitz-store-backup.js'), 'utf8');
  assert.ok(
    backup.includes(
      "k === 'questsUnlocked' || k === 'questsLegacyClaimedBy') && primaryClaimedForeignMR",
    ),
    'web слияние: чужая метка оправдывает зеркало',
  );
});
