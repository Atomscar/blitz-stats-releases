// Детектор находок владельца 22 Dec 2026: select-account, TDZ, fields, тип battle_life_time, пульс.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
// 1 P1 select-account: ник необязателен (загрузка по ID)
assert.match(read('ipc-specs.js'), /'select-account': \['id', 'nickname\?', 'region\?'\]/);
// 2 TDZ: broadcast на top-level только после ready
assert.match(
  read('main.js'),
  /if \(changed\) \{ saveStore\(\); if \(app\.isReady\(\)\) broadcast\(\); \}/,
);
// 3 fields: урезанный набор без clan_id/rating + откат без fields + имя поля из error.value
const Wg = require(path.join(root, 'wg-accuracy.js'));
const reduced = Wg.accountInfoFields({ reduced: true });
assert.ok(!reduced.includes('clan_id') && !reduced.includes('rating'), reduced);
assert.match(read('main.js'), /П22FIELDS232 последний откат без fields/);
const Core = require(path.join(root, 'main-core230.js'));
const msg = Core.wgApiErrorMessage(
  { error: { message: 'INVALID_FIELDS', field: 'fields', value: 'clan_id' } },
  'статистика',
);
assert.ok(msg.includes('clan_id') && !msg.includes('обновите приложение'), msg);
// 4 battle_life_time строкой и числом — оба ok; мусор — fail
const A4 = require(path.join(root, 'section-a4.js'));
function payload(blt) {
  return {
    status: 'ok',
    data: {
      1: {
        account_id: 1,
        nickname: 'X',
        statistics: {
          all: {
            battles: 100,
            wins: 50,
            losses: 40,
            damage_dealt: 100000,
            damage_received: 90000,
            frags: 100,
            survived_battles: 40,
            shots: 1000,
            hits: 800,
            xp: 50000,
            spotted: 100,
            battle_life_time: blt,
          },
        },
      },
    },
  };
}
const vNum = A4.validateWgResponse('accountInfo', payload(240000), 1);
const vStr = A4.validateWgResponse('accountInfo', payload('240000'), 1);
assert.strictEqual(vNum.ok, true, JSON.stringify(vNum));
assert.strictEqual(vStr.ok, true, JSON.stringify(vStr));
assert.strictEqual(A4.validateWgResponse('accountInfo', payload('abc'), 1).ok, false);
// 5 пульс: имя скрытого поля, 404 снимков не warn сам по себе, ключ не расшифровался
assert.match(read('diag-sections230.js'), /impossibleNames/);
assert.match(read('diagnostics-core6.js'), /П22SNAP232/);
assert.match(read('diagnostics-core6.js'), /не расшифровался/);
assert.match(read('diagnostics-core2.js'), /П22CHAN232/);
console.log('owner-pulse232: ok');
