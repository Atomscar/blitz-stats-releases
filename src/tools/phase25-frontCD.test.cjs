// Фаза 25, фронт CD: DH2101 OP/OQ/OR (26 дефектов, P1=2: OQ01, OQ02).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть.
// Parse-гейт inline-скриптов обязателен.
'use strict';
process.env.TZ = 'Europe/Warsaw';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return (
    scripts.length > 0 &&
    scripts.every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    })
  );
}

test('свежий store: дефолты целы без переключателей', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.theme, 'emblem');
  assert.strictEqual(fresh.settings.language, 'ru');
  assert.strictEqual(fresh.license == null, true);
  assert.notStrictEqual(fresh.settings.errorReporting, true);
});

test('parse-гейт: inline exe+toast+web+companion, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'toast.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('OQ01 P1: сессия ветерана импортируется, битая пара базы — нет', () => {
  const Pm = require(path.join(SRC, 'pm228.js'));
  const now = new Date().toISOString();
  const veteran = Pm.sanitizeImportedSession({
    startedAt: now,
    baseBattles: 41000,
    baseWins: 25000,
    baseDamage: 74000000,
    battles: 3,
    wins: 2,
    damage: 6100,
  });
  assert.ok(veteran && veteran.battles === 3);
  // Seeded-мутант: побед базы больше боёв базы — битая сессия.
  assert.strictEqual(
    Pm.sanitizeImportedSession({
      startedAt: now,
      baseBattles: 100,
      baseWins: 101,
      baseDamage: 1000,
      battles: 3,
      wins: 2,
      damage: 6100,
    }),
    null,
  );
  // Победы сессии больше боёв сессии — тоже отказ.
  assert.strictEqual(
    Pm.sanitizeImportedSession({
      startedAt: now,
      baseBattles: 100,
      baseWins: 60,
      baseDamage: 180000,
      battles: 3,
      wins: 4,
      damage: 6100,
    }),
    null,
  );
});

test('OQ08: бои без танка названы, покрытие byTank честное', () => {
  for (const root of [SRC, WEB]) {
    const Ses = require(path.join(root, 'session230.js'));
    const s = Ses.replaySessionSummary([
      { arenaId: 11, result: 'win', damage: 1000 },
      { arenaId: 12, result: 'loss', damage: 500, tankId: 0 },
      { arenaId: 13, result: 'win', damage: 2000, tankId: 77 },
    ]);
    assert.strictEqual(s.battles, 3);
    assert.strictEqual(s.unknownTankBattles, 2);
    assert.deepStrictEqual(s.byTankCoverage, { known: 1, total: 3, complete: false });
    assert.strictEqual(
      s.byTank.reduce((sum, t) => sum + t.battles, 0) + s.unknownTankBattles,
      s.battles,
    );
  }
});

test('OQ09: обе границы повторяющегося часа и весенний пропуск', () => {
  const web = read(path.join(WEB, 'web-blitz.js'));
  const a = web.indexOf('function sessionResetDayKeyWeb');
  const b = web.indexOf('function maybeResetSessionOnGameDayChange', a);
  const key = new Function(web.slice(a, b) + '; return sessionResetDayKeyWeb;')();
  // Осень: первое и второе 02:30 — разные ключи при часе сброса 2.
  assert.notStrictEqual(
    key(Date.parse('2026-10-25T00:30:00Z'), 2),
    key(Date.parse('2026-10-25T01:30:00Z'), 2),
  );
  // Весна: часа 2 нет; до перехода ключ вчерашний, после — новый.
  assert.notStrictEqual(
    key(Date.parse('2026-03-28T12:00:00Z'), 2),
    key(Date.parse('2026-03-29T02:00:00Z'), 2),
  );
  // Seeded: тот же момент — тот же ключ.
  assert.strictEqual(
    key(Date.parse('2026-12-14T10:00:00Z'), 6),
    key(Date.parse('2026-12-14T11:00:00Z'), 6),
  );
});

test('OQ10: база танков сессии едет в пакете exe+web и обратно', () => {
  const stb = {
    accountId: 42,
    region: 'eu',
    startedAt: new Date().toISOString(),
    tanks: { 5: { battles: 10, wins: 6, damage: 18000 } },
    baseTotal: { battles: 100, wins: 60, damage: 180000 },
  };
  for (const p1Path of [
    path.join(WEB, 'p1-features.js'),
    path.join(SRC, 'renderer', 'p1-features.js'),
  ]) {
    const P1 = require(p1Path);
    const bundle = P1.buildExportBundle({
      account: { account_id: 42, nickname: 'A', region: 'eu' },
      sessionTanksBase: stb,
      tracking: null,
    });
    assert.ok(bundle.sessionTanksBase, p1Path);
    const v = P1.validateImportBundle(bundle);
    assert.strictEqual(v.ok, true, p1Path);
    assert.ok(v.data.present.includes('sessionTanksBase'), p1Path);
    assert.strictEqual(v.data.sessionTanksBase.baseTotal.battles, 100);
  }
});

test('OP04/OP05: танк 0 боёв со знаком и конфликт дублей', () => {
  const Popup = require(path.join(SRC, 'popup-card.js'));
  assert.strictEqual(
    Popup.identifyBattleTank(
      { 1: { battles: 5, wins: 3, damage: 9000, mastery: 1 } },
      {
        1: { battles: 6, wins: 4, damage: 12000, mastery: 2 },
        9: { battles: 0, wins: 0, damage: 0, mastery: 3 },
      },
    ),
    null,
  );
  // Честный новый танк с 0 боёв без знака не мешает.
  const okIdent = Popup.identifyBattleTank(
    { 1: { battles: 5, wins: 3, damage: 9000, mastery: 1 } },
    {
      1: { battles: 6, wins: 4, damage: 12000, mastery: 2 },
      9: { battles: 0, wins: 0, damage: 0, mastery: 0 },
    },
  );
  assert.ok(okIdent && okIdent.tankId === 1);
  // Конфликт копий одного боя рвёт серию; точный дубль — нет.
  assert.strictEqual(
    Popup.battleStreak([
      { id: '07', at: 1000, battles: 1, wins: 1 },
      { id: 8, at: 2000, battles: 1, wins: 1 },
      { id: 7, at: 3000, battles: 1, wins: 0 },
    ]),
    null,
  );
  const streak = Popup.battleStreak([
    { id: 7, at: 1000, battles: 1, wins: 1 },
    { id: 7, at: 1000, battles: 1, wins: 1 },
    { id: 8, at: 2000, battles: 1, wins: 1 },
  ]);
  assert.ok(streak && streak.n === 2);
});

test('OP06/OP07/OP08: капы карточки и архива, слабый ключ', () => {
  const Stream = require(path.join(SRC, 'renderer', 'replay-analytics229-stream.js'));
  const card = Stream.battleCard(
    {
      damage: 31000,
      frags: 11,
      assisted: 26000,
      blocked: 24000,
      shots: 50,
      hits: 40,
      penetrations: 25,
      players: [{ damage: 28000, frags: 9 }],
    },
    [],
  );
  assert.strictEqual(card.hitlog.damage, 31000);
  assert.strictEqual(card.hitlog.frags, 11);
  assert.strictEqual(card.entry.players[0].damage, 28000);
  // Seeded: невозможный урон по-прежнему null.
  const bad = Stream.battleCard({ damage: 999999, frags: 99, players: [] }, []);
  assert.strictEqual(bad.hitlog.damage, null);
  assert.strictEqual(bad.hitlog.frags, null);

  const RS = require(path.join(SRC, 'replay-source230.js'));
  const ts = Date.UTC(2026, 5, 1);
  const merged = RS.mergeArchive(
    [{ arenaId: '55', ts, tankId: 3, damage: 1500, result: 'win' }],
    [{ entry: { ts, tankId: 3, damage: 1500, result: 'win' } }],
  );
  assert.strictEqual(merged.archive.length, 1); // тот же бой без arenaId сливается
  const arch = RS.archiveRecord({
    entry: { arenaId: '9', damage: 50000, frags: 14, xp: 100000, credits: 10000000 },
  });
  assert.strictEqual(arch.damage, 50000);
  assert.strictEqual(arch.frags, 14);
});

test('OP02: агрегат очереди попапа не выдумывает слагаемые', () => {
  const toast = read(path.join(SRC, 'renderer', 'toast.html'));
  const m = toast.match(/var sumKnownQ = function \(prevV, curV\) \{[^}]*\};/);
  assert.ok(m);
  const sumKnownQ = new vm.Script(
    '(' + m[0].replace('var sumKnownQ = ', '').replace(/;$/, '') + ')',
  ).runInNewContext({});
  assert.strictEqual(sumKnownQ(100, 250), 350);
  assert.strictEqual(sumKnownQ('100', 250), null);
  assert.strictEqual(sumKnownQ(-5, 250), null);
  assert.strictEqual(sumKnownQ(null, 250), null);
  // Канон battleId в toast: 1, '01', '1.0' — один бой.
  const cm = toast.match(/function canonicalBattleId\(idRaw\)\{[\s\S]*?\n {2}\}/);
  assert.ok(cm);
  const canonicalBattleId = new vm.Script(
    '(' + cm[0].replace('function canonicalBattleId', 'function') + ')',
  ).runInNewContext({});
  assert.strictEqual(canonicalBattleId(1), canonicalBattleId('01'));
  assert.strictEqual(canonicalBattleId(1), canonicalBattleId('1.0'));
  assert.notStrictEqual(canonicalBattleId(1), canonicalBattleId(2));
});

test('OR01/OR03: генератор покрытия и маркер backup', () => {
  const { insertIntoBuildFiles } = require(path.join(SRC, 'tools', 'gen-package.cjs'));
  const { coveredByFiles } = require(path.join(SRC, 'tools', 'pack-refs.js'));
  const text = JSON.stringify(
    { build: { files: ['main.js', 'bar.js', '!bar.js', 'baz.js'] } },
    null,
    2,
  );
  const out = insertIntoBuildFiles(text, 'bar.js');
  assert.ok(out && coveredByFiles('bar.js', JSON.parse(out).build.files));
  // Уже покрытая запись — честный null, дубль не плодится.
  assert.strictEqual(
    insertIntoBuildFiles(
      JSON.stringify({ build: { files: ['main.js', 'bar.js'] } }, null, 2),
      'bar.js',
    ),
    null,
  );

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'front-cd-'));
  try {
    const installDir = path.join(tmp, 'Blitz Stats');
    const backupDir = installDir + '.blitz-backup';
    fs.mkdirSync(installDir, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });
    const { createJournal, createRecorder } = require(path.join(SRC, 'update-attempts230.js'));
    const journal = createJournal({ filePath: path.join(tmp, 'journal.json') });
    const attempt = journal.start({
      fromVersion: '2.2.9',
      toVersion: '2.3.0',
      signatureOk: true,
    }) /* Ф31: подпись */;
    journal.record(attempt.attemptId, { phase: 'app-quit' });
    // Терминальный маркер в backup — доказательство, не unknown.
    fs.writeFileSync(
      path.join(backupDir, '.blitz-update-result-' + attempt.attemptId + '.json'),
      JSON.stringify({
        schemaVersion: 1,
        attemptId: attempt.attemptId,
        toVersion: '2.3.0',
        phase: 'completed',
        exitCode: 0,
      }),
    );
    const recorder = createRecorder({ journal, installDir, currentVersion: '2.3.0' });
    const classified = recorder.classify(
      { ok: true, bad: [], extra: [], issues: [], signature: { ok: true }, versionMismatch: null },
      false,
    );
    assert.ok(classified && classified.outcome === 'completed');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
