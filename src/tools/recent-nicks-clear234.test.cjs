'use strict';
/* П23RN234 (QC 20:34 + остаток 01:49): недавние ники и метка ИИ-шлюза
 * гаснут каждым путём смены владельца поименно по сегменту обработчика,
 * а не подсчётом меток по файлу (ложная зелень). */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('П23RN234: каждый путь смены владельца гасит recentNicks поименно', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const segments = {
    'явная очистка': main.slice(main.indexOf("ipcMain.handle('clear-account'")),
    выход: main.slice(main.indexOf('async function wgLogout')),
    'смена ключа': main.slice(main.indexOf('смена ключа — полный сброс')),
  };
  for (const [label, seg] of Object.entries(segments)) {
    const head = seg.slice(0, 9000);
    assert.ok(
      head.includes("setStoreField('recentNicks', []);"),
      label + ': recentNicks не гаснет',
    );
    assert.ok(head.includes('store.settings.recentNicknames = [];'), label + ': зеркало не гаснет');
    assert.ok(
      head.includes("setStoreField('aiPollinationsLastAt', 0);"),
      label + ': метка ИИ-шлюза не гаснет',
    );
  }
  const pm = fs.readFileSync(path.join(__dirname, '..', 'pm228.js'), 'utf8');
  assert.ok(pm.includes('recentNicks: []'), 'канон ACCOUNT_SCOPED_FIELDS без recentNicks');
});
