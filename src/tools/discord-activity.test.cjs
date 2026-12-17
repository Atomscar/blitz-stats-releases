// discord-activity.test.cjs — 2.3.0, распил порция 3: чистая часть
// Discord Rich Presence вынесена из discord-rpc.js (746->567) в
// discord-activity.js ради ratchet ≤600. Известные значения,
// реэкспорт API discord-rpc и регистрация модуля в упаковке.
// Запуск: node --test tools/discord-activity.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const A = require('../discord-activity.js');
const D = require('../discord-rpc.js');

test('распил: clampStr/cleanDiscordText — обрезка и чистка', () => {
  assert.equal(A.clampStr('abcdef', 3), 'abc');
  assert.equal(A.clampStr('😀😀😀', 2), '😀😀'); // по кодовым точкам
  assert.equal(A.clampStr(null, 5), '');
  assert.equal(A.cleanDiscordText('a\u200bb\n c'), 'ab c');
  assert.equal(A.cleanDiscordText('x\u202ey'), 'xy'); // bidi не уезжает
  assert.equal(A.cleanDiscordText(123), '');
});

test('распил: скраб секретов, pluralRu, finiteNonNeg, safeMsg', () => {
  assert.ok(!A.scrubSecretText('token=abc123 ok').includes('abc123'));
  assert.ok(!A.cleanDiscordTextScrubbed('apiKey=XYZ Игрок').includes('XYZ'));
  assert.deepEqual(
    [1, 2, 5, 11, 21, 22, 25, 101].map((n) => A.pluralRu(n, 'бой', 'боя', 'боёв')),
    ['бой', 'боя', 'боёв', 'боёв', 'бой', 'боя', 'боёв', 'бой'],
  );
  assert.equal(A.finiteNonNeg(0), 0);
  assert.equal(A.finiteNonNeg(-1), null);
  assert.equal(A.finiteNonNeg(NaN), null);
  assert.equal(A.finiteNonNeg('5'), null);
  assert.ok(!A.safeMsg(new Error('token=abc123 fail')).includes('abc123'));
  assert.equal(A.safeMsg('plain'), 'plain');
});

test('распил: buildActivity — известные значения и невозможное', () => {
  assert.deepEqual(
    A.buildActivity({
      nickname: 'KoJlu6pu',
      tankName: 'ИС-7',
      inBattle: true,
      session: { battles: 10, wins: 6, avgDamage: 1841 },
      startedAt: 1700000000000,
    }),
    {
      details: 'В бою на ИС-7',
      state: 'сессия 60% WR · 1\u00a0841 ср. урона · 10 боёв',
      largeImageKey: 'blitz_logo',
      largeImageText: 'Игрок KoJlu6pu',
      smallImageKey: undefined,
      startTimestamp: 1700000000000,
      instance: false,
    },
  );
  const notInBattle = A.buildActivity({
    tankName: 'E 75',
    inBattle: false,
    session: { battles: 3, wins: 3, avgDamage: 2000 },
  });
  assert.equal(notInBattle.details, 'Не в бою · E 75');
  assert.equal(notInBattle.state, 'сессия 100% WR · 2\u00a0000 ср. урона · 3 боя');
  assert.deepEqual(A.buildActivity(null), {
    details: 'World of Tanks Blitz',
    state: 'Blitz Stats',
    largeImageKey: 'blitz_logo',
    largeImageText: 'Blitz Stats',
    smallImageKey: undefined,
    startTimestamp: undefined,
    instance: false,
  });
  // IZ27-230: wins > battles — невозможная сессия целиком, avg/battles
  // тоже не показываем как факты.
  assert.equal(
    A.buildActivity({ session: { battles: 5, wins: 7, avgDamage: 100 } }).state,
    'Blitz Stats',
  );
});

test('распил: validClientId и DISCORD_SETUP — известные значения', () => {
  assert.equal(A.validClientId('12345678901234567'), '12345678901234567');
  assert.equal(A.validClientId(' 12345678901234567 '), '12345678901234567');
  assert.equal(A.validClientId('01234567890123456'), ''); // snowflake не с нуля
  assert.equal(A.validClientId('12345'), '');
  assert.equal(A.validClientId(Number('12345678901234567')), ''); // число теряет точность
  assert.equal(A.DISCORD_SETUP.split('\n').length, 5);
});

test('распил: API discord-rpc прежний, реэкспорт — те же функции', () => {
  assert.equal(D.buildActivity, A.buildActivity);
  assert.equal(D.validClientId, A.validClientId);
  assert.equal(D.DISCORD_SETUP, A.DISCORD_SETUP);
  assert.deepEqual(Object.keys(D).sort(), [
    'DEFAULT_CLIENT_ID',
    'DISCORD_SETUP',
    'RECONNECT_DELAYS_MS',
    'buildActivity',
    'createDiscordPresence',
    'validClientId',
  ]);
  assert.equal(D.DEFAULT_CLIENT_ID, '');
  assert.deepEqual(D.RECONNECT_DELAYS_MS, [5000, 15000, 30000, 60000]);
});

test('распил: оба модуля ≤600, новый в build.files и asar-ordering', () => {
  const lines = (name) => fs.readFileSync(path.join(SRC, name), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('discord-rpc.js') <= capFor('discord-rpc.js', 600),
    'discord-rpc ' + lines('discord-rpc.js'),
  );
  assert.ok(
    lines('discord-activity.js') <= capFor('discord-activity.js', 600),
    'discord-activity ' + lines('discord-activity.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('discord-activity.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('discord-activity.js'), 'нет в asar-ordering');
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.includes("'discord-activity.js'"), 'нет в ASAR_ORDERING startup230');
  const baseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.grandfathered['discord-rpc.js'] === undefined ||
      baseline.grandfathered['discord-rpc.js'] > 600,
    'grandfathered только для >600: discord-rpc.js',
  ); // фаза32
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['discord-activity.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
});
