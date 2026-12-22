// shipped-modules-bx.test.cjs — BX10 (2.3.0): поставляемые модули без
// единого упоминания в тестах получают настоящие unit-тесты:
// delta-io, section-a12-main, wiring-diag230, obs-card,
// renderer/web-vitals-attribution.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const DeltaIo = require('../delta-io.js');
const A12Main = require('../section-a12-main.js');
const WiringDiag = require('../wiring-diag230.js');
const ObsCard = require('../obs-card.js');

test('BX10 delta-io: writeAllSync/readExactSync roundtrip, sameFilePath, битая позиция', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bx-delta-io-'));
  try {
    const file = path.join(dir, 'blob.bin');
    const fd = fs.openSync(file, 'w+');
    const data = Buffer.from('blitz-stats-delta-io');
    DeltaIo.writeAllSync(fd, data, 0);
    const back = DeltaIo.readExactSync(fd, data.length, 0);
    fs.closeSync(fd);
    assert.deepEqual(back, data);
    assert.equal(DeltaIo.sameFilePath(file, file), true);
    assert.equal(DeltaIo.sameFilePath(file, path.join(dir, 'other.bin')), false);
    const fd2 = fs.openSync(file, 'r');
    assert.throws(() => DeltaIo.readExactSync(fd2, 4, -1));
    fs.closeSync(fd2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('BX10 section-a12-main: normalizeFeed чинит битые записи, не падает', () => {
  assert.deepEqual(A12Main.normalizeFeed(null), []);
  // Обоснование смены ожидания (не ослабление): GR02/GR03-230 — белый
  // список полей, неизвестное x и секреты в рендерер не проходят;
  // JG23-230 — дубли схлопываются. Записи без содержательных полей
  // ({x:1}, null, строка) не «чинятся» в фантомные бои из null, а
  // отбрасываются (иначе state() показывал lastBattle «реплей»).
  assert.deepEqual(A12Main.normalizeFeed([{ x: 1 }, null, 'строка']), []);
  const out = A12Main.normalizeFeed([
    { id: 'r1', damage: 100, x: 1, apiKey: 'секрет', accountId: { nested: 1 } },
    { id: 'r1', damage: 999 },
    { ts: 1700000000000, damage: 300 },
    { ts: 1700000000000, damage: 300 },
    { ts: 1700000001000, damage: 400 },
  ]);
  assert.equal(out.length, 3);
  assert.equal(out[0].id, 'r1');
  assert.equal(out[0].damage, 100);
  assert.equal(out[0].x, undefined);
  assert.equal(out[0].apiKey, undefined);
  // П21REG: битый/конфликтный accountId — карантинный сентинел 0, не null:
  // null означал бы legacy-свой и чужая запись усыновилась бы владельцем.
  assert.equal(out[0].accountId, 0);
  assert.deepEqual(out[0].players, []);
  assert.equal(out[1].id, null);
  assert.equal(out[1].damage, 300);
  assert.equal(out[2].damage, 400);
  assert.equal(typeof A12Main.createA12, 'function');
});

test('BX10 wiring-diag230: санитизация имени, состояния ai/store/rollout', () => {
  assert.equal(WiringDiag.sanitizeFilePart('a/b:c*d?e'), 'a-b-c-d-e');
  assert.ok(!/[\\/:*?"<>|]/.test(WiringDiag.sanitizeFilePart('..\\evil:name')));
  const st = WiringDiag.diagAiStoreStateOf(null);
  assert.equal(st.ai.status, 'skip');
  assert.equal(st.store.status, 'fail');
  assert.equal(WiringDiag.rolloutStateFromFlagsRaw(null), null);
  assert.equal(WiringDiag.rolloutStateFromFlagsRaw('мусор'), null);
});

test('BX10 obs-card: строгие числа, escXml, SVG-карточка', () => {
  assert.equal(ObsCard.strictNum(42), 42);
  assert.equal(ObsCard.strictNum(NaN), null);
  assert.equal(ObsCard.nonNeg(-1), null);
  assert.equal(ObsCard.escXml('<a href="x">&'), '&lt;a href=&quot;x&quot;&gt;&amp;');
  const svg = ObsCard.renderBattleCardSvg(ObsCard.battleCardData(null));
  assert.ok(typeof svg === 'string' && svg.includes('<svg'));
  assert.equal(ObsCard.CARD_W, 1200);
  assert.equal(ObsCard.CARD_H, 630);
});

test('BX10 web-vitals-attribution: без PerformanceObserver — пустой api, с ним — подписки', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'renderer', 'web-vitals-attribution.js'),
    'utf8',
  );
  const bare = {};
  vm.runInNewContext(src, bare);
  assert.deepEqual(Object.keys(bare.webVitalsAttribution), []);

  const observed = [];
  class FakePO {
    constructor(cb) {
      this.cb = cb;
    }
    observe(opts) {
      observed.push(opts.type);
    }
    disconnect() {}
  }
  const withPo = { PerformanceObserver: FakePO, performance: { now: () => 0 } };
  vm.runInNewContext(src, withPo);
  const api = withPo.webVitalsAttribution;
  for (const fn of ['onLCP', 'onINP', 'onCLS', 'onFCP', 'onTTFB']) {
    assert.equal(typeof api[fn], 'function', fn);
  }
});
