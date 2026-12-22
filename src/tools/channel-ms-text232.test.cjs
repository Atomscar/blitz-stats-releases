'use strict';
/* channel-ms-text232.test.cjs — P3 22:59 CET 22 Dec 2026: живые носители
 * канала не расходятся о состоянии проверки Microsoft. Если README
 * называет заявки поданными с идентификаторами, причина в flags.json
 * обязана называть те же идентификаторы поименно, без будущего времени.
 * Запуск: node --test tools/channel-ms-text232.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');

test('причина flags.json согласована с README о заявках Microsoft', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const flags = JSON.parse(fs.readFileSync(path.join(root, 'flags.json'), 'utf8'));
  const ids = [
    ...readme.matchAll(
      /Заявки Microsoft [^:]*: Setup `([0-9a-f-]{36})`, Portable `([0-9a-f-]{36})`/g,
    ),
  ].flatMap((m) => [m[1], m[2]]);
  assert.equal(ids.length, 2, 'README называет оба идентификатора заявок поименно');
  const reason = flags.rollout.reason;
  assert.equal(flags.rollout.version, '2.3.3', 'версия канала в flags');
  assert.equal(flags.rollout.currentPct, 100, 'раздача канала не изменена');
  for (const id of ids) assert.ok(reason.includes(id), `причина flags называет заявку ${id}`);
  assert.ok(reason.includes('поданы'), 'причина flags: заявки поданы, не будущее время');
  assert.ok(!reason.includes('будут поданы'), 'причина flags без будущего времени о подаче');
  assert.ok(reason.includes('Pending'), 'причина flags: результат в ожидании');
  assert.ok(reason.includes('Malware'), 'причина flags: текущее определение названо честно');
});
