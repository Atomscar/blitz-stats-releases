// П23DB234 (QC 01:24): неудавшееся удаление дампа заряжает бюджет.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const LogRotate = require('../log-rotate.js');
test('П23DB234 неудаляемый дамп сверх бюджета не даёт сохранить следующий', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dumps234-'));
  try {
    const mk = (name, size, ageMs) => {
      const p = path.join(dir, name);
      fs.writeFileSync(p, Buffer.alloc(size));
      const t = new Date(Date.now() - ageMs);
      fs.utimesSync(p, t, t);
      return p;
    };
    mk('newest.dmp', 100, 0);
    const stuck = path.join(dir, 'stuck.dmp');
    fs.mkdirSync(stuck);
    fs.writeFileSync(path.join(stuck, 'inner.txt'), Buffer.alloc(4060));
    const t = new Date(Date.now() - 1000);
    fs.utimesSync(stuck, t, t);
    mk('next.dmp', 40, 2000);
    const r = LogRotate.pruneCrashDumps(dir, { keep: 5, maxAgeDays: 30, maxTotalBytes: 150 });
    assert.strictEqual(r.failedRemovals, 1, 'неудача названа поименно');
    assert.ok(!fs.existsSync(path.join(dir, 'next.dmp')), 'следующий сверх бюджета удалён');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
