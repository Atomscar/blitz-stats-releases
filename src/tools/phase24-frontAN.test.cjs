// phase24-frontAN.test.cjs — DH1634 KO/KP/KQ (14 Dec 2026), exe.
// Классы: идентичность боя с accountId, meta-танк, OCR-разделители,
// канонизация дублей, консенсус движков, meta-заглушка, чужие окна,
// капы предварительной записи; лицензия/диагностика; средние/тоталы
// техники, знаки, период, поиск. Seeded negative поименно внутри.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const Wg = require(path.join(ROOT, 'wg-accuracy.js'));
const A13 = require(path.join(ROOT, 'section-a13.js'));
const Sess = require(path.join(ROOT, 'session-core230.js'));
const Pp = require(path.join(ROOT, 'ppocr230.js'));
const Shot = require(path.join(ROOT, 'screenshot230.js'));
const Diag = require(path.join(ROOT, 'diag-sections230.js'));
const Pt = require(path.join(ROOT, 'renderer/pt228.js'));
const Marks = require(path.join(ROOT, 'renderer/marks-tracker230.js'));
const Period = require(path.join(ROOT, 'period-tanks230.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('П24AN KO01/03/04/05/07/08 классы реплеев/OCR/сессии', () => {
  assert.notEqual(
    Wg.replayDedupKey({ arenaId: '777', accountId: 111 }),
    Wg.replayDedupKey({ arenaId: '777', accountId: 222 }),
  );
  assert.equal(Wg.replayDedupKey({ arenaId: '777' }), 'arena|777'); // legacy
  const known = ['Obj. 704', 'VK 72.01 (K)', 'T-34', 'T-34-85'];
  assert.equal(A13.parseTankName('Победа Obj 704', known), 'Obj. 704');
  assert.equal(A13.parseTankName('Победа VK 72.01 K', known), 'VK 72.01 (K)');
  assert.equal(A13.parseTankName('Победа T-34-85', known), 'T-34-85'); // AO41 цел
  const base = { arenaId: '1', result: 'win', damage: 100, ts: Date.now() - 3600e3 };
  assert.equal(
    Sess.quarantineBattles([
      { ...base, tankName: 'E 75', mode: 'Встречный бой' },
      { ...base, tankName: 'E-75', mode: 'встречный бой' },
    ]).duplicates,
    1,
  );
  const eng = { damage: 100 };
  assert.notEqual(Pp.mergeEngineFields([eng, eng]).damage.confidence, 'high');
  assert.equal(
    Pp.mergeEngineFields([
      { engine: 'tesseract', damage: 100 },
      { engine: 'Tesseract', damage: 100 },
    ]).damage.confidence,
    'low',
  );
  const win = (name) => ({ name, thumbnail: { isEmpty: () => false } });
  assert.equal(Shot.pickGameWindowSource([win('World of Tanks Blitz — трансляция')]), null);
  assert.equal(Shot.pickGameWindowSource([win('World of Tanks Blitz — TikTok')]), null);
  const prelim = (over) =>
    A13.buildPreliminaryEntry(
      { isResult: true, win: true, damage: 31000, frags: 8, xp: 500, confidence: 'high', ...over },
      new Date().toISOString(),
    );
  assert.ok(prelim({}));
  assert.equal(prelim({ frags: 15 }), null); // seeded: кап сессии 14
  assert.equal(prelim({ damage: 50001 }), null);
});

test('П24AN KP01-KP07 лицензия и самодиагностика', () => {
  const now = Date.now();
  const base = {
    activated: true,
    keyDaysLeft: 30,
    hwidBound: true,
    resetsLeft: 2,
    revokedCheck: 'ok',
    lastOnlineCheckAt: new Date(now).toISOString(),
    offlineGraceUntil: new Date(now + 14 * 864e5).toISOString(),
  };
  assert.ok(!/Seat/.test(Diag.licenceSection(base).detail)); // нет seat — нет warn-строки
  assert.match(
    Diag.licenceSection({ activated: false, hwidPending: true, trialState: 'NO_TRIAL' }).detail,
    /ещё проверяется/,
  );
  assert.match(
    Diag.licenceSection({ activated: false, hwidMismatch: true, trialState: 'NO_TRIAL' }).detail,
    /не совпала/,
  );
  assert.match(
    Diag.licenceSection({ ...base, revokedCheck: 'pending' }).detail,
    /проверка ещё идёт/,
  );
  const absurd = Diag.licenceSection({
    ...base,
    resetsLeft: 999,
    offlineGraceUntil: new Date(now + 3650 * 864e5).toISOString(),
  });
  assert.equal(absurd.status, 'warn');
  assert.match(absurd.detail, /неправдоподоб/);
  const main = read('main.js');
  const licState = main.slice(
    main.indexOf('function licenseState()'),
    main.indexOf('let licenseChangeInFlight'),
  );
  assert.ok(licState.includes('function licenseState()'), 'licenseState не найден');
  assert.match(main, /seatUsed: lic && Number\.isSafeInteger\(lic\.seatUsed\)/); // Ф31: seat в licenseStateInner
  assert.match(main, /hwidMismatch: true/); // Ф31: в licenseStateInner
  assert.match(main, /!hadLicenseKey && !hadImportedOnly/);
  const tab = read('renderer/diag-license230.js');
  for (const r of [
    'bad_key_checksum',
    'unknown_status',
    'unknown_plan',
    'resets_exhausted',
    'email_verification_required',
  ])
    assert.ok(tab.includes(r), r);
});

test('П24AN KQ01-KQ08 техника/знаки/период/стиль', () => {
  const t = {
    battles: 10,
    damage: 300000,
    frags: 150, // Ф31: кап 14/бой
    spotted: 100,
    xp: 200000,
    battleTime: 10000000,
  };
  for (const k of ['avgDamage', 'fragsPerBattle', 'spottedPerBattle', 'avgXp', 'avgBattleTime'])
    assert.equal(Pt.columnValue(Pt.BY_KEY[k], t), null, k);
  assert.equal(Pt.columnValue(Pt.BY_KEY.avgDamage, { battles: 10, damage: 200000 }), 20000); // граница
  const h = Pt.honestTotals({ battles: 0, damage: 5000, xp: 9000, frags: 3 });
  assert.deepEqual([h.damage, h.xp, h.frags], [null, null, null]);
  assert.equal(Pt.columnValue(Pt.BY_KEY.damage, { battles: 0, damage: 5000 }), null);
  const mk = Marks.computeMarksTracker(
    [{ tankId: 1, name: 'A', battles: '100', mastery: 4 }],
    {},
    [],
  );
  assert.equal(mk.counts.master, 1);
  assert.equal(mk.zeroBattleMarks, 0);
  assert.equal(mk.unknownBattleMarks, 0); // Ф31: строковые бои канонизируются
  const snaps = {
    '2026-12-01': { 1: { b: 10, w: 5, d: 10000 } },
    '2026-12-10': { 1: { b: 20, w: 10, d: 50000 } },
  };
  const r = Period.perTankPeriod(
    snaps,
    [{ tankId: 1, name: 'A', battles: 20, wins: 10, damageTotal: 30000, damage: 60000 }],
    30,
    '2026-12-14',
  );
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].avgDamage, null);
  const hist = [];
  for (let i = 0; i < 20; i++)
    hist.push({
      battles: 1,
      wins: i % 2,
      damage: 1500,
      tank: 'A',
      tankId: 1,
      xp: 500,
      frags: i === 0 ? 7 : null,
      at: new Date(Date.now() - (20 - i) * 3600000).toISOString(),
    });
  assert.equal(Marks.computeStyleProfile(hist).avgFrags, null);
});

test('П24AN KQ09/KQ12 поиск: limit 100, пустые скобки клана', () => {
  const main = read('main.js');
  assert.ok(
    main.includes("'&type=' + (typeZB === 'exact' ? 'exact' : 'startswith') + '&limit=100'"),
  ); // Ф31: exact/startswith
  assert.ok(!main.includes('type=startswith&limit=20'));
  assert.ok(!main.includes('q.length > 2'));
});
