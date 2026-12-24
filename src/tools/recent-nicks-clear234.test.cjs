'use strict';
/* П23RN234 (QC 20:34 + остаток 01:49): недавние ники и метка ИИ-шлюза
 * гаснут каждым путём смены владельца поименно по сегменту обработчика,
 * а не подсчётом меток по файлу (ложная зелень). Сегменты ограничены
 * соседними обработчиками: гашение в чужом пути свой не закрывает. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const NEEDLES = [
  "setStoreField('recentNicks', []);",
  'store.settings.recentNicknames = [];',
  "setStoreField('aiPollinationsLastAt', 0);",
];

function segment(main, startMark, endMark) {
  const start = main.indexOf(startMark);
  assert.ok(start >= 0, 'нет начала сегмента: ' + startMark);
  const end = endMark ? main.indexOf(endMark, start + startMark.length) : -1;
  assert.ok(!endMark || end > start, 'нет конца сегмента: ' + endMark);
  return end > start ? main.slice(start, end) : main.slice(start, start + 9000);
}
function checkSegment(label, seg) {
  for (const needle of NEEDLES)
    assert.ok(seg.includes(needle), label + ': не гаснет поименно: ' + needle);
}

test('П23RN234: каждый путь смены владельца гасит recentNicks поименно', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const segments = {
    'явная очистка': segment(
      main,
      "ipcMain.handle('clear-account'",
      "ipcMain.handle('reset-settings'",
    ),
    выход: segment(main, 'async function wgLogout', 'function wgAuthState'),
    'смена ключа': segment(main, 'смена ключа — полный сброс', 'if (typeof s.gpuSafeMode'),
  };
  for (const [label, seg] of Object.entries(segments)) {
    checkSegment(label, seg);
    // Мутация: удаление любого гашения из этого сегмента краснит
    // сторож поименно, соседние пути дыру не закрывают.
    for (const needle of NEEDLES)
      assert.throws(
        () => checkSegment(label, seg.split(needle).join('')),
        new RegExp(label),
        label + ': мутация без ' + needle + ' прошла зелёной',
      );
  }
  const pm = fs.readFileSync(path.join(__dirname, '..', 'pm228.js'), 'utf8');
  assert.ok(pm.includes('recentNicks: []'), 'канон ACCOUNT_SCOPED_FIELDS без recentNicks');
});
