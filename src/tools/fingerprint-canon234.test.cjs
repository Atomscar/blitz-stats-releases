// П23FP234 (QC 00:39): согласие нормализации и хэш-канона заглушек.
const test = require('node:test');
const assert = require('node:assert/strict');
const fp = require('../fingerprint.js');
const FORMS = [
  'UNKNOWN1000',
  'UNKNOWNAB',
  'TEST500',
  'QWERTYAB1',
  'XYZXYZXYZ',
  '3456789ABC',
  '3456789012',
  'ZZZZYYYYXXXX',
  '11113333',
  'AAAAB',
  'AAAA123',
  '0000000A',
  '223344556677',
  'НЕИЗВЕСТНО1000',
  'UNKNOWN500',
  'TESTAB',
  '11112222',
];
test('П23FP234 каждая форма отклонена нормализацией и признана каноном по хэшу', () => {
  for (const v of FORMS) {
    assert.equal(fp._normalizeComponent(v), null, `${v}: нормализация`);
    for (const name of ['board', 'disk', 'uuid', 'fallback'])
      assert.equal(
        fp.isPlaceholderHash(name, fp._hashComponent(name, v)),
        true,
        `${v}/${name}: канон`,
      );
  }
});
