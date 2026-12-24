'use strict';
/* П23CS234 (QC 02:24 CET 24 Dec 2026): «Копировать статистику экрана»
 * спаривало ник текущего аккаунта с чужой карьерой. Сторож исполняет
 * настоящую copyPageStatsText дословно из section-p6-main.js: своя
 * карьера парой ID+регион копируется, чужая и без владельца — пустой
 * отказ (буфер не трогается видимым отказом вызывающего). */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadCopyPageStatsText() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'section-p6-main.js'), 'utf8');
  const start = src.indexOf('function copyPageStatsText');
  const end = src.indexOf('async function writeClipboardText', start);
  assert.ok(start >= 0 && end > start, 'copyPageStatsText не найдена');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src.slice(start, end) + '\nthis.__copy = copyPageStatsText;', ctx);
  return ctx.__copy;
}

test('П23CS234: копирование статистики требует владельца карьеры парой ID+регион', () => {
  const copy = loadCopyPageStatsText();
  const career = {
    accountId: 111,
    region: 'eu',
    wins: 600,
    regularBattles: 1000,
    avgDamage: 1500,
  };
  const own = { account: { account_id: 111, nickname: 'СвойНик', region: 'eu' }, career };
  assert.match(copy(own, 'ru'), /^СвойНик · 60,00% побед · 1\s500 ср\. урона · 1\s000 боёв$/);
  // Чужая карьера под своим ником не копируется.
  assert.equal(
    copy({ account: { account_id: 222, nickname: 'СвойНик', region: 'eu' }, career }, 'ru'),
    '',
  );
  // Карьера без владельца не копируется ни с аккаунтом, ни без него.
  const ownerless = { ...career };
  delete ownerless.accountId;
  assert.equal(copy({ account: own.account, career: ownerless }, 'ru'), '');
  assert.equal(copy({ account: null, career }, 'ru'), '');
  // Тот же ID другого региона — чужая карьера; com канонизируется в na.
  assert.equal(
    copy({ account: { account_id: 111, nickname: 'СвойНик', region: 'na' }, career }, 'ru'),
    '',
  );
  assert.ok(
    copy(
      {
        account: { account_id: 111, nickname: 'СвойНик', region: 'com' },
        career: { ...career, region: 'na' },
      },
      'ru',
    ).startsWith('СвойНик · '),
  );
});
