// replay-source230.test.cjs — откуда брать/где хранятся реплеи:
// кандидаты путей, автоопределение, drop, архив без дублей, карантин.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const RS = require('../replay-source230.js');

test('кандидаты папки реплеев Windows', () => {
  const c = RS.candidateReplayDirs({
    env: { USERPROFILE: 'C:\\Users\\P', LOCALAPPDATA: 'C:\\Users\\P\\AppData\\Local' },
    documents: 'C:\\Users\\P\\Documents',
  });
  assert.ok(c.some((x) => x.endsWith('Documents\\World of Tanks Blitz\\replays')));
  assert.ok(c.some((x) => x.includes('steamapps')));
  assert.strictEqual(new Set(c.map((x) => x.toLowerCase())).size, c.length);
});

test('detect: честно не найдена / предпочитает папку с файлами', () => {
  const none = RS.detectReplayDir({ fs, candidates: ['/nope-230-a'] });
  assert.strictEqual(none.dir, null);
  assert.match(none.message, /не найдена/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rs230-'));
  fs.writeFileSync(path.join(tmp, 'a.wotbreplay'), 'x');
  const det = RS.detectReplayDir({ fs, candidates: ['/nope-230-a', tmp] });
  assert.strictEqual(det.dir, tmp);
  assert.strictEqual(det.replayCount, 1);
});

test('collectReplayPaths: папка рекурсивно, дедуп, мусор ignored', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rs230-'));
  fs.mkdirSync(path.join(tmp, 'sub'));
  fs.writeFileSync(path.join(tmp, 'a.wotbreplay'), 'x');
  fs.writeFileSync(path.join(tmp, 'sub', 'b.WOTBREPLAY'), 'y');
  fs.writeFileSync(path.join(tmp, 'note.txt'), 'z');
  const r = RS.collectReplayPaths([tmp, path.join(tmp, 'a.wotbreplay')], fs);
  assert.strictEqual(r.files.length, 2);
  assert.ok(r.ignored >= 1);
});

test('архив: повторный импорт и переименованные копии не плодят', () => {
  const results = [
    {
      ok: true,
      name: 'a.wotbreplay',
      hash: 'a'.repeat(64),
      entry: { id: '111', ts: 1700000000000, tankId: 7169, roomTypeId: 54, masteryDegree: 4 },
    },
    {
      ok: false,
      name: 'b.wotbreplay',
      hash: 'b'.repeat(64),
      stub: { arenaId: '222', ts: 1700000100000, resultsMissing: true },
    },
  ];
  const a1 = RS.mergeArchive([], results);
  assert.strictEqual(a1.added, 2);
  const a2 = RS.mergeArchive(
    a1.archive,
    results.map((r) => ({ ...r, name: 'copy_' + r.name })),
  );
  assert.strictEqual(a2.added, 0);
  assert.strictEqual(a2.archive.length, 2);
  assert.strictEqual(a1.archive[1].masteryDegree, 4);
});

test('карантин дедуп по хэшу; classifyParseError', () => {
  const item = { name: 'x.wotbreplay', hash: 'c'.repeat(64), stub: { arenaId: '333' } };
  const q = RS.recordQuarantine(
    RS.recordQuarantine([], item, 'нет battle_results.dat'),
    item,
    'нет battle_results.dat',
  );
  assert.strictEqual(q.length, 1);
  assert.strictEqual(RS.classifyParseError('bad-zip: не найден EOCD'), 'maybe-writing');
  assert.strictEqual(RS.classifyParseError('bad-pickle: запрещённый опкод'), 'broken');
});

test('parseBatch сохраняет порядок при конкуренции', async () => {
  const out = await RS.parseBatch([30, 10, 20], {
    concurrency: 3,
    parse: async (ms) => {
      await new Promise((r) => setTimeout(r, ms));
      return ms;
    },
  });
  assert.deepStrictEqual(out, [30, 10, 20]);
});
