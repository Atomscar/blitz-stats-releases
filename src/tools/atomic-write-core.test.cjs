// Blitz Stats — тесты atomic-write-core.js (распил порция 22): хелперы
// и stale-tmp/карантин вынесены из atomic-write.js дословно, API
// родителя прежний, реэкспорты — те же ссылки.
// Запуск: node --test tools/atomic-write-core.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../atomic-write-core.js');
const AW = requireHere('../atomic-write.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-atomic-core-test-'));
}

test('реэкспорт из atomic-write.js — те же ссылки (===), API прежний', () => {
  assert.deepEqual(Object.keys(AW).sort(), [
    'isRetryableRenameError',
    'pruneQuarantineSync',
    'pruneStaleTmpSync',
    'recoverStaleTmpSync',
    'writeAtomicAsync',
    'writeAtomicSync',
  ]);
  assert.equal(AW.pruneQuarantineSync, Core.pruneQuarantineSync);
  assert.equal(AW.pruneStaleTmpSync, Core.pruneStaleTmpSync);
  assert.equal(AW.recoverStaleTmpSync, Core.recoverStaleTmpSync);
  assert.equal(AW.isRetryableRenameError, Core.isRetryableRenameError);
});

test('modeOf/sanitizeRetries/isRetryableRenameError: честные границы', () => {
  assert.equal(Core.modeOf(null), 0o600);
  assert.equal(Core.modeOf({}), 0o600);
  assert.equal(Core.modeOf({ mode: 0o777 }), 0o700);
  assert.equal(Core.modeOf({ mode: 0 }), 0);
  assert.throws(
    () => Core.modeOf({ mode: -1 }),
    (e) => e.code === 'bad-mode',
  );
  assert.throws(
    () => Core.modeOf({ mode: 1.5 }),
    (e) => e.code === 'bad-mode',
  );
  assert.equal(Core.sanitizeRetries(undefined), 3);
  assert.equal(Core.sanitizeRetries(NaN), 3);
  assert.equal(Core.sanitizeRetries(-5), 0);
  assert.equal(Core.sanitizeRetries(999), 10);
  assert.equal(Core.sanitizeRetries(2.9), 2);
  assert.equal(Core.isRetryableRenameError({ code: 'EPERM' }), true);
  assert.equal(Core.isRetryableRenameError({ code: 'EBUSY' }), true);
  assert.equal(Core.isRetryableRenameError({ code: 'ENOENT' }), false);
  assert.equal(Core.isRetryableRenameError(null), false);
});

test('toBuffer: снимок, типы, честная ошибка на мусоре', () => {
  assert.equal(Core.toBuffer('привет').toString('utf8'), 'привет');
  const src = Buffer.from('orig');
  const snap = Core.toBuffer(src);
  src.write('XXXX');
  assert.equal(snap.toString('utf8'), 'orig');
  assert.deepEqual([...Core.toBuffer(new Uint8Array([1, 2]))], [1, 2]);
  assert.throws(
    () => Core.toBuffer(null),
    (e) => e.code === 'bad-data',
  );
  assert.throws(() => Core.toBuffer(42), TypeError);
  assert.throws(() => Core.toBuffer({}), TypeError);
});

test('tmpPathFor: уникальный непредсказуемый суффикс рядом с целью', () => {
  const a = Core.tmpPathFor('/x/store.json');
  const b = Core.tmpPathFor('/x/store.json');
  assert.notEqual(a, b);
  assert.match(a, /^\/x\/store\.json\.tmp-\d+-\d+-[0-9a-f]{16}$/);
});

test('writeAllSync: дописывает короткие записи, ноль — EIO', () => {
  const chunks = [];
  const shortFs = {
    writeSync: (_fd, buf) => {
      const n = Math.min(3, buf.length);
      chunks.push(Buffer.from(buf.subarray(0, n)));
      return n;
    },
  };
  assert.equal(Core.writeAllSync(shortFs, 1, Buffer.from('0123456789')), 10);
  assert.equal(Buffer.concat(chunks).toString('utf8'), '0123456789');
  assert.throws(
    () => Core.writeAllSync({ writeSync: () => 0 }, 1, Buffer.from('x')),
    (e) => e.code === 'EIO',
  );
});

test('recover/prune/quarantine через core: восстановление и чистка', () => {
  const d = tmpdir();
  const p = path.join(d, 'store.json');
  fs.writeFileSync(p, 'corrupt{');
  const tmp = path.join(d, 'store.json.tmp-111-1-abcdef01');
  fs.writeFileSync(tmp, '{"ok":true}');
  assert.equal(
    Core.recoverStaleTmpSync(fs, p, (s) => {
      try {
        JSON.parse(s);
        return true;
      } catch (_e) {
        return false;
      }
    }),
    true,
  );
  assert.equal(fs.readFileSync(p, 'utf8'), '{"ok":true}');
  fs.writeFileSync(path.join(d, 'other.json.tmp-222-3'), 'stale');
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(path.join(d, 'other.json.tmp-222-3'), old, old);
  assert.equal(Core.pruneStaleTmpSync(fs, p), 1);
  for (let i = 0; i < 3; i++) {
    const q = path.join(d, 'store.json.corrupt-2026-01-0' + i);
    fs.writeFileSync(q, 'q');
    const w = new Date(Date.now() - i * 86400000);
    fs.utimesSync(q, w, w);
  }
  assert.equal(Core.pruneQuarantineSync(fs, p, { keep: 1 }), 2);
  fs.rmSync(d, { recursive: true, force: true });
});
