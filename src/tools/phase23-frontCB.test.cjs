// phase23-frontCB.test.cjs — аудит покрытия, пробел 9 (фаза 23, фронт CB):
// юникод-формы имени секрета скрабятся в диагностике и ai-max, exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const diag = require('../diagnostics-core2.js').scrubText;
const ai = require('../ai-max-core230.js').scrubText;
const X = 'SECRETVALUE123';
const forms = [
  '𝐭𝐨𝐤𝐞𝐧=' + X,
  'ⓣⓞⓚⓔⓝ=' + X,
  'ᴛᴏᴋᴇɴ=' + X,
  'to\u00adken=' + X,
  'to\u2060ken=' + X,
  'to\u202eken=' + X,
  '\u2066token\u2069=' + X,
  'to\u{e006b}ken=' + X,
  'tok&#101;n=' + X,
  'tok&#x65;n=' + X,
  'tok%65n=' + X,
  'tok%2565n=' + X,
  't\u03bfken=' + X,
  't\u0585ken=' + X,
  't\u043eken=' + X,
  'pa\u017f\u017fword=' + X,
  'token\u2248' + X,
  'token\u207c' + X,
  'api\u2011key=' + X,
  '"t\\u006fken":"' + X + '"',
];

test('CB exe diag: юникод-формы секрета не утекают', () => {
  for (const s of forms) assert.ok(!diag(s).includes(X), s);
});

test('CB exe ai: юникод-формы секрета не утекают', () => {
  for (const s of forms) assert.ok(!ai(s, 10000).includes(X), s);
});

test('CB exe: контроли author/tokenCount/русский целы, seeded negative', () => {
  for (const fn of [(s) => diag(s), (s) => ai(s, 10000)]) {
    const alive = fn('author=ALIVE1 tokenCount=ALIVE2 hotkey=F1');
    assert.ok(alive.includes('ALIVE1') && alive.includes('ALIVE2'));
    assert.ok(fn('серия побед: 5').includes('серия побед'));
  }
  assert.ok(forms[0].includes(X)); // тождественная логика утечку даёт
});
