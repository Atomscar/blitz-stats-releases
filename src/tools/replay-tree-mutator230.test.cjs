// replay-tree-mutator230.test.cjs — ПФАЗЗ6-230 proof: 1500
// структурных мутаций дерева реплея + complexity/image fuzz OCR.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Replay = require('../replay-parser.js');
const Mutator = require('./replay-tree-mutator230.cjs');
const Oracles = require('./fuzz-oracles230.cjs');
const Target = require('./jazzer-target230.cjs');
const OcrCore = require('../ocr-scout-core.js');
const Consensus = require('../ocr-consensus230.js');

test('ПФАЗЗ6: структурные мутации дерева реплея — честный отказ или конечная запись', async () => {
  const dict = Target.loadDictionary();
  const rng = Oracles.seededRng(2306);
  const before = Oracles.snapshotPrototype();
  const started = Date.now();
  let accepted = 0;
  let rejected = 0;
  for (let i = 0; i < 1500; i++) {
    let tree = Mutator.seedTree();
    const rounds = 1 + Math.floor(rng() * 3);
    for (let r = 0; r < rounds; r++) tree = Mutator.mutateTree(tree, rng, dict);
    const zip = Mutator.buildZip(tree);
    try {
      const entry = await Replay.parseReplay(new Uint8Array(zip), 'mutant.wotbreplay');
      accepted++;
      assert.deepEqual(Oracles.oracleFiniteNumbers(entry), [], 'NaN/Inf в записи реплея');
    } catch (e) {
      rejected++;
      assert.ok(e instanceof Error && e.message.length > 0, 'отказ должен быть честным Error');
      assert.deepEqual(Oracles.oracleNoSecretLeak(e.message, []), []);
    }
  }
  assert.ok(Date.now() - started < 60000, 'complexity: 1500 мутаций без зависаний');
  assert.deepEqual(Oracles.oraclePrototypeClean(before), []);
  assert.ok(rejected > 0, 'мутации реально отклоняются, accepted=' + accepted);
});

test('ПФАЗЗ6: image/complexity fuzz OCR-ядра — геометрия и консенсус конечны', () => {
  const rng = Oracles.seededRng(2307);
  const dict = Target.loadDictionary();
  // PNG-подобные байты: сигнатура + мутированные IHDR-поля.
  const pngSeed = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64, 7),
  ]);
  for (let i = 0; i < 2000; i++) {
    const img = Oracles.mutateBytes(pngSeed, rng, dict);
    const padded = Buffer.concat([img, Buffer.alloc(32)]);
    const w = padded.readUInt32BE(16);
    const h = padded.readUInt32BE(20);
    const roi = {
      x: (rng() - 0.5) * 4,
      y: (rng() - 0.5) * 4,
      w: rng() * 4 - 1,
      h: rng() * 4 - 1,
    };
    const valid = OcrCore.validateRelativeRoi(roi);
    assert.deepEqual(Oracles.oracleFiniteNumbers(valid), []);
    const px = OcrCore.roiToPixels(roi, w % 100000, h % 100000);
    if (px) assert.deepEqual(Oracles.oracleFiniteNumbers(px), []);
    const aspect = OcrCore.validateFrameAspect(w % 100000, h % 100000);
    assert.deepEqual(Oracles.oracleFiniteNumbers(aspect), []);
    const nums = Array.from({ length: 5 }, () => Math.floor(rng() * 1e9) - 5e8);
    const consensus = Consensus.consensusNumbers(nums);
    if (consensus != null) assert.deepEqual(Oracles.oracleFiniteNumbers(consensus), []);
  }
});
