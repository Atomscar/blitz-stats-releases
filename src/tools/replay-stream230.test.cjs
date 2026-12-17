// replay-stream230.test.cjs — дозаполнение stream после прерывания
// fill: рестарт, удалённый/вернувшийся/заменённый файл, легаси-скан,
// хэш-скип, ошибка fill, прунинг карты источников. Без спама.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const RS = require(path.join(root, 'replay-stream230.js'));
const RI = require(path.join(root, 'replay-import230.js'));
const Source = require(path.join(root, 'replay-source230.js'));

const GOLDEN = { events: [{ t: 1, kind: 'shot', dmg: 390 }], summary: { frags: 2 } };
const fakeFill = async (jobs) => ({
  results: jobs.map((j) => ({
    arenaId: j.arenaId,
    hash: j.hash,
    stream: JSON.parse(JSON.stringify(GOLDEN)),
    warnings: [],
  })),
});

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rstream230-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function pendingRec(buffer, extra) {
  return Object.assign(
    {
      arenaId: '424242',
      hash: Source.contentHash(buffer),
      accountId: '7',
      stream: null,
      streamPending: true,
      streamStatus: 'pending',
      warnings: [],
      players: [{ accountId: '7', nickname: 'Owner', name: 'Owner' }],
    },
    extra || {},
  );
}
const roundtrip = (v) => JSON.parse(JSON.stringify(v));

test('needsStream: pending/unavailable да, ready/failed/empty нет', () => {
  assert.equal(RS.needsStream({ stream: null, streamPending: true }), true);
  assert.equal(RS.needsStream({ stream: null, streamStatus: 'unavailable' }), true);
  assert.equal(RS.needsStream({ stream: { a: 1 }, streamPending: true }), false);
  assert.equal(RS.needsStream({ stream: null, streamStatus: 'failed' }), false);
  assert.equal(RS.needsStream({ stream: null, streamStatus: 'empty' }), false);
  assert.equal(RS.needsStream(null), false);
});

test('прерванный fill -> рестарт (JSON) -> stream байт-в-байт как golden', async (t) => {
  const dir = tmpDir(t);
  const buffer = Buffer.from('replay-bytes-1');
  const file = path.join(dir, 'a.wotbreplay');
  fs.writeFileSync(file, buffer);
  // Приложение закрыли до fill: в store только запись + карта путей.
  const feed = roundtrip([pendingRec(buffer)]);
  const sources = roundtrip({
    [feed[0].hash]: { path: file, name: 'a.wotbreplay', ownerName: 'Owner' },
  });
  let seenJob = null;
  const res = await RS.refillPendingStreams({
    feed,
    sources,
    replayDir: '',
    scan: true,
    fillStreams: async (jobs) => {
      seenJob = jobs[0];
      return fakeFill(jobs);
    },
  });
  assert.equal(res.filled, 1);
  assert.ok(seenJob.buffer.equals(buffer), 'тот же файл по пути из карты');
  assert.equal(seenJob.ownerName, 'Owner');
  assert.equal(JSON.stringify(feed[0].stream), JSON.stringify(GOLDEN));
  assert.equal(feed[0].streamPending, false);
  assert.equal(feed[0].streamStatus, 'ready');
  assert.deepEqual(res.sources, {}, 'источник готового stream не хранится');
});

test('файл удалён: честный unavailable без спама, вернулся — дозаполнился', async (t) => {
  const dir = tmpDir(t);
  const buffer = Buffer.from('replay-bytes-2');
  const file = path.join(dir, 'gone.wotbreplay');
  const feed = [pendingRec(buffer)];
  const sources = { [feed[0].hash]: { path: file, name: 'gone.wotbreplay', ownerName: 'Owner' } };
  const first = await RS.refillPendingStreams({
    feed,
    sources,
    scan: true,
    fillStreams: fakeFill,
    now: '2026-12-13T00:00:00.000Z',
  });
  assert.equal(first.unavailable, 1);
  assert.equal(feed[0].streamPending, false);
  assert.equal(feed[0].streamStatus, 'unavailable');
  assert.equal(feed[0].streamUnavailableReason, 'source-missing');
  assert.deepEqual(feed[0].warnings, ['stream-source-unavailable']);
  // Повторный старт без изменений: ни перехода, ни предупреждения, ни save.
  const second = await RS.refillPendingStreams({
    feed,
    sources: first.sources,
    scan: true,
    fillStreams: fakeFill,
    now: '2026-12-14T00:00:00.000Z',
  });
  assert.equal(second.unavailable, 0);
  assert.equal(second.changed, false);
  assert.equal(feed[0].warnings.length, 1);
  assert.equal(feed[0].streamUnavailableAt, '2026-12-13T00:00:00.000Z');
  // Файл вернулся на тот же путь — unavailable не терминален.
  fs.writeFileSync(file, buffer);
  const third = await RS.refillPendingStreams({
    feed,
    sources: second.sources,
    scan: true,
    fillStreams: fakeFill,
  });
  assert.equal(third.filled, 1);
  assert.equal(feed[0].streamStatus, 'ready');
  assert.equal(feed[0].streamUnavailableReason, null);
});

test('легаси без пути: имя из архива и скан папки по хэшу (переименован)', async (t) => {
  const dir = tmpDir(t);
  const b1 = Buffer.from('legacy-1');
  const b2 = Buffer.from('legacy-2');
  fs.writeFileSync(path.join(dir, 'old-name.wotbreplay'), b1);
  fs.writeFileSync(path.join(dir, 'renamed-copy.wotbreplay'), b2);
  fs.writeFileSync(path.join(dir, 'other.wotbreplay'), Buffer.from('noise'));
  const feed = [pendingRec(b1, { arenaId: '1' }), pendingRec(b2, { arenaId: '2' })];
  delete feed[0].streamStatus; // запись до фикса: только streamPending
  const res = await RS.refillPendingStreams({
    feed,
    sources: {},
    archive: [{ hash: feed[0].hash, fileName: 'old-name.wotbreplay' }],
    replayDir: dir,
    scan: true,
    fillStreams: fakeFill,
  });
  assert.equal(res.filled, 2);
  assert.ok(res.scanned >= 1, 'второй найден сканом по хэшу');
  assert.equal(feed[0].streamStatus, 'ready');
  assert.equal(feed[1].streamStatus, 'ready');
});

test('unavailable не сканирует папку каждый старт, scanUnavailable находит', async (t) => {
  const dir = tmpDir(t);
  const buffer = Buffer.from('legacy-3');
  fs.writeFileSync(path.join(dir, 'moved.wotbreplay'), buffer);
  const feed = [
    pendingRec(buffer, {
      streamPending: false,
      streamStatus: 'unavailable',
      streamUnavailableReason: 'source-unknown',
      warnings: ['stream-source-unavailable'],
    }),
  ];
  const quiet = await RS.refillPendingStreams({
    feed,
    sources: {},
    replayDir: dir,
    scan: true,
    fillStreams: fakeFill,
  });
  assert.equal(quiet.scanned, 0);
  assert.equal(quiet.changed, false);
  const rescan = await RS.refillPendingStreams({
    feed,
    sources: quiet.sources,
    replayDir: dir,
    scan: true,
    scanUnavailable: true,
    fillStreams: fakeFill,
  });
  assert.equal(rescan.filled, 1);
  assert.equal(feed[0].streamStatus, 'ready');
});

test('заменённый файл того же пути: source-changed, чужой stream не ляжет', async (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'a.wotbreplay');
  fs.writeFileSync(file, Buffer.from('another-battle'));
  const feed = [pendingRec(Buffer.from('original-battle'))];
  let fillCalled = false;
  const res = await RS.refillPendingStreams({
    feed,
    sources: { [feed[0].hash]: { path: file, name: 'a.wotbreplay', ownerName: 'Owner' } },
    scan: true,
    fillStreams: async (jobs) => {
      fillCalled = true;
      return fakeFill(jobs);
    },
  });
  assert.equal(fillCalled, false);
  assert.equal(res.filled, 0);
  assert.equal(feed[0].stream, null);
  assert.equal(feed[0].streamUnavailableReason, 'source-changed');
});

test('имя из архива не выходит из папки реплеев (traversal)', async (t) => {
  const dir = tmpDir(t);
  const inner = path.join(dir, 'replays');
  fs.mkdirSync(inner);
  const buffer = Buffer.from('outside-file');
  fs.writeFileSync(path.join(dir, 'outside.wotbreplay'), buffer);
  const feed = [pendingRec(buffer)];
  const res = await RS.refillPendingStreams({
    feed,
    sources: {},
    archive: [{ hash: feed[0].hash, fileName: '../outside.wotbreplay' }],
    replayDir: inner,
    scan: false,
    fillStreams: fakeFill,
  });
  assert.equal(res.filled, 0);
  assert.equal(feed[0].streamStatus, 'unavailable');
});

test('хэш-скип повторного импорта не блокирует дозаполнение', async (t) => {
  const dir = tmpDir(t);
  const buffer = Buffer.from('known-replay');
  const file = path.join(dir, 'known.wotbreplay');
  fs.writeFileSync(file, buffer);
  const feed = [
    pendingRec(buffer, {
      streamPending: false,
      streamStatus: 'unavailable',
      streamUnavailableReason: 'source-missing',
      warnings: ['stream-source-unavailable'],
    }),
  ];
  const { results } = await RI.parseBatchFast([{ name: 'known.wotbreplay', buffer, path: file }], {
    knownHashes: new Set([feed[0].hash]),
    workers: 0,
  });
  assert.equal(results[0].skippedKnown, true);
  assert.equal(results[0].path, file, 'путь источника проходит через батч');
  assert.ok(results[0].buffer.equals(buffer), 'буфер для fill возвращён');
  // Как main.queueRefillForKnown + scheduleStreamFill:
  const { results: fills } = await fakeFill([
    {
      arenaId: feed[0].arenaId,
      hash: results[0].hash,
      buffer: results[0].buffer,
      players: feed[0].players,
      ownerName: 'Owner',
    },
  ]);
  const applied = RS.applyStreamFill(feed, fills);
  assert.equal(applied.filled, 1);
  assert.equal(feed[0].streamStatus, 'ready');
  // Повторный apply (гонка двух fill) ничего не дублирует.
  const again = RS.applyStreamFill(feed, fills);
  assert.equal(again.changed, 0);
  assert.equal(feed[0].warnings.length, 1);
});

test('ошибка fill: запись остаётся pending, источник сохранён', async (t) => {
  const dir = tmpDir(t);
  const buffer = Buffer.from('fill-fails');
  const file = path.join(dir, 'a.wotbreplay');
  fs.writeFileSync(file, buffer);
  const feed = [pendingRec(buffer)];
  const res = await RS.refillPendingStreams({
    feed,
    sources: { [feed[0].hash]: { path: file, name: 'a.wotbreplay', ownerName: 'Owner' } },
    scan: true,
    fillStreams: async () => {
      throw new Error('worker pool dead');
    },
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /worker pool dead/);
  assert.equal(feed[0].streamPending, true);
  assert.equal(feed[0].streamStatus, 'pending');
  assert.equal(res.sources[feed[0].hash].path, file);
});

test('pending без хэша: честный unavailable, не вечный pending', async () => {
  const feed = [pendingRec(Buffer.from('x'), { hash: null })];
  const res = await RS.refillPendingStreams({ feed, sources: {}, fillStreams: fakeFill });
  assert.equal(res.unavailable, 1);
  assert.equal(feed[0].streamPending, false);
  assert.equal(feed[0].streamUnavailableReason, 'source-unknown');
});

test('pruneStreamSources: только нужные записи, без прототипного мусора', () => {
  const b = Buffer.from('prune-me');
  const hash = Source.contentHash(b);
  const feed = [
    pendingRec(b),
    pendingRec(Buffer.from('ready'), { stream: { a: 1 }, streamPending: false }),
  ];
  const sources = JSON.parse(
    JSON.stringify({
      [hash]: { path: '/x/a.wotbreplay', name: 'a.wotbreplay', ownerName: 'Owner' },
      [feed[1].hash]: { path: '/x/b.wotbreplay', name: 'b.wotbreplay', ownerName: 'Owner' },
      ['f'.repeat(64)]: { path: '/x/c.wotbreplay', name: 'c.wotbreplay', ownerName: null },
    }),
  );
  Object.defineProperty(sources, '__proto__', { value: { polluted: true }, enumerable: true });
  const out = RS.pruneStreamSources(sources, feed);
  assert.deepEqual(Object.keys(out), [hash]);
  assert.equal({}.polluted, undefined);
});

test('applyStreamFill: failed/empty честно, предупреждения без дублей', () => {
  const b1 = Buffer.from('f1');
  const b2 = Buffer.from('f2');
  const feed = [pendingRec(b1, { arenaId: '1' }), pendingRec(b2, { arenaId: '2' })];
  const applied = RS.applyStreamFill(feed, [
    { arenaId: '1', hash: feed[0].hash, stream: null, warnings: ['stream-parse-failed'] },
    { arenaId: '2', hash: feed[1].hash, stream: null, warnings: [] },
  ]);
  assert.equal(applied.failed, 1);
  assert.equal(applied.empty, 1);
  assert.equal(feed[0].streamStatus, 'failed');
  assert.equal(feed[1].streamStatus, 'empty');
  assert.equal(RS.needsStream(feed[0]), false);
  assert.equal(RS.needsStream(feed[1]), false);
});

// ---------- UI: пометка streamStatus у записи реплея ----------
test('UI: pending/unavailable+причина видны у записи, ready/failed/empty — без пометки', () => {
  const vm = require('node:vm');
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  const fn = html.match(/function replayStreamNote229\(r\)\{[\s\S]*?\n\}/);
  assert.ok(fn, 'replayStreamNote229 есть в рендерере');
  // Пометка стоит в обеих строках записи: история/карточка/поиск
  // (replayRowHtml229) и лента «Реплеи — лента боёв» (rpFeed).
  const uses = html.match(/replayStreamNote229\(r\)/g) || [];
  assert.ok(uses.length >= 2, 'вызовов пометки: ' + uses.length);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fn[0] + '\nthis.__note = replayStreamNote229;', ctx);
  const note = ctx.__note;
  const mut = (text) => ' <span class="p1-mut">· ' + text + '</span>';
  assert.equal(
    note({ stream: null, streamStatus: 'pending', streamPending: true }),
    mut('поток боя догружается'),
  );
  // Легаси-запись до streamStatus: только streamPending.
  assert.equal(note({ stream: null, streamPending: true }), mut('поток боя догружается'));
  const reasons = {
    'source-missing': 'файл реплея не найден',
    'source-changed': 'файл реплея изменился — это уже не тот бой',
    'source-unreadable': 'файл реплея не читается',
    'source-too-large': 'файл реплея слишком большой',
    'source-unknown': 'источник реплея неизвестен',
  };
  for (const [code, text] of Object.entries(reasons)) {
    assert.equal(
      note({ stream: null, streamStatus: 'unavailable', streamUnavailableReason: code }),
      mut('поток боя недоступен: ' + text),
      code,
    );
  }
  // Неизвестная причина: честно без причины, сырой код/разметка в UI не идут.
  const unknown = note({
    stream: null,
    streamStatus: 'unavailable',
    streamUnavailableReason: '<script>alert(1)</script>',
  });
  assert.equal(unknown, mut('поток боя недоступен'));
  assert.ok(!unknown.includes('script'));
  assert.equal(
    note({ stream: null, streamStatus: 'unavailable', streamUnavailableReason: null }),
    mut('поток боя недоступен'),
  );
  // Поток на месте важнее устаревшего статуса; ready/failed/empty/мусор — пусто.
  assert.equal(note({ stream: { timeline: [] }, streamStatus: 'pending' }), '');
  assert.equal(note({ stream: { timeline: [] }, streamStatus: 'unavailable' }), '');
  assert.equal(note({ stream: null, streamStatus: 'ready' }), '');
  assert.equal(note({ stream: null, streamStatus: 'failed' }), '');
  assert.equal(note({ stream: null, streamStatus: 'empty' }), '');
  assert.equal(note({ stream: null }), '');
  assert.equal(note(null), '');
  assert.equal(note(undefined), '');
});

test('UI: pending->unavailable той же ленты пробивает кэш аналитики истории', () => {
  const RA = require(path.join(root, 'renderer', 'replay-analytics229.js'));
  const rec = {
    ts: Date.UTC(2026, 11, 12, 12),
    map: 'Mines',
    mode: 'Обычный бой',
    result: 'win',
    tankId: 1,
    tankName: 'ИС-7',
    damage: 1500,
    frags: 2,
    stream: null,
    streamPending: true,
    streamStatus: 'pending',
    streamUnavailableReason: null,
    players: [],
  };
  const feed = [rec];
  const before = RA.analytics(feed, { now: rec.ts + 1000 });
  assert.equal(before.history.rows[0].streamStatus, 'pending');
  // Resume пометил недоступным ту же запись той же ленты (мутация).
  rec.streamPending = false;
  rec.streamStatus = 'unavailable';
  rec.streamUnavailableReason = 'source-missing';
  const after = RA.analytics(feed, { now: rec.ts + 1000 });
  assert.equal(after.history.rows[0].streamStatus, 'unavailable');
  assert.equal(after.history.rows[0].streamUnavailableReason, 'source-missing');
  assert.equal(after.latestCard.entry.streamStatus, 'unavailable');
});
