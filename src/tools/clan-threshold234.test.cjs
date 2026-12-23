// П23TL234 (QC 00:24): подпись порогов светофора называет урон
// обязательным критерием зелёного, как логика вердикта строки.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('П23TL234 подпись порогов: урон обязателен, без данных — жёлтый', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'desktop-wave103.js'), 'utf8');
  assert.ok(
    src.includes('известный средний урон ≥1200 (без данных об уроне — жёлтый)'),
    'подпись честная',
  );
  assert.ok(!src.includes('урон ≥1200, если известен'), 'старой обещающей подписи нет');
});
