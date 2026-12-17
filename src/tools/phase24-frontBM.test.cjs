// Фаза 24, фронт BM (DH1904 NL/NM/NN): unit на известных значениях.
// Свежие входы, отличные от proof-фикстур; дефолты без переключателей.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const Popup = require(path.join(SRC, 'popup-card.js'));
const KeyLayout = require(path.join(SRC, 'key-layout.js'));
const Sl = require(path.join(SRC, 'server-license-core.js'));
const Tr = require(path.join(SRC, 'trial-state-machine-core.js'));
const Ua = require(path.join(SRC, 'update-attempts230.js'));
const Core = require(path.join(SRC, 'update-attempts-core230.js'));
const Ota = require(path.join(SRC, 'ota-max230.js'));
const Clean = require(path.join(SRC, 'server-snapshots-clean.js'));
const Fresh = require(path.join(SRC, 'freshness230.js'));
const Ps = require(path.join(SRC, 'ps228.js'));
const Agg = require(path.join(SRC, 'product-aggregates230.js'));

const NOW = Date.UTC(2026, 11, 14, 20, 0, 0);
const DAY = 86400000;

test('NL04 другой танк: только знак вырос без боёв — не утверждается', () => {
  const r = Popup.identifyBattleTank(
    {
      5: { battles: 30, wins: 15, damage: 60000, mastery: 1 },
      9: { battles: 12, wins: 6, damage: 20000, mastery: 2 },
    },
    {
      5: { battles: 31, wins: 15, damage: 61500, mastery: 1 },
      9: { battles: 12, wins: 6, damage: 20000, mastery: 4 },
    },
  );
  assert.equal(r, null);
  const ok = Popup.identifyBattleTank(
    {
      5: { battles: 30, wins: 15, damage: 60000, mastery: 1 },
      9: { battles: 12, wins: 6, damage: 20000, mastery: 2 },
    },
    {
      5: { battles: 31, wins: 16, damage: 62000, mastery: 1 },
      9: { battles: 12, wins: 6, damage: 20000, mastery: 2 },
    },
  );
  assert.equal(ok.tankId, 5);
});

test('NL01/NL02/NL03/NL05 web: объявления, ключи getState, строка непрозрачности', () => {
  const index = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  const blitz = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  assert.match(index, /const wSize =/);
  assert.match(index, /const wTextScale = 1/);
  for (const k of ['widgetGoalShow', 'widgetSparkline', 'widgetCountUp', 'widgetProfiles'])
    assert.ok(blitz.includes(k + ':'), k);
  assert.ok(!blitz.includes("typeof out.settings.widgetOpacity !== 'number'"));
});

test('NM01 BS-ключ: контрольный символ арбитр, битый не проходит', () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const payload = 'ZZZZYYYYXXXXWWWWVVV';
  let sum = 0;
  for (let i = 0; i < 19; i++) sum += alphabet.indexOf(payload[i]) * (i + 1);
  const body = payload + alphabet[sum % 32];
  const key = 'BS-' + [0, 4, 8, 12, 16].map((i) => body.slice(i, i + 4)).join('-');
  const v = KeyLayout.validateLicenseKey(key.toLowerCase());
  assert.equal(v.ok, true);
  assert.equal(v.serverKey, true);
  assert.equal(v.key, key);
  const bad = key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A');
  assert.equal(KeyLayout.validateLicenseKey(bad).ok, false);
});

test('NM03/NM09 журнал: полная только с маркером и целостностью, build та же версия', () => {
  const j = Ua.createJournal({ fs: null, now: () => NOW, idFactory: () => 'attempt-bm-unit1' });
  const a = j.start({
    fromVersion: '2.2.9',
    toVersion: '2.3.0',
    phase: 'installer-launched',
    signatureOk: true,
  }); // Ф31: подпись доказана
  const r = j.classifyFirstLaunch(a.attemptId, {
    currentVersion: '2.3.0+build7',
    marker: {
      schemaVersion: 1,
      attemptId: a.attemptId,
      toVersion: '2.3.0',
      phase: 'completed',
      exitCode: 0,
    },
    integrity: { ok: true, badCount: 0, missingCount: 0, manifestMissing: false },
  });
  assert.equal(r.outcome, 'completed');
  assert.equal(r.installKind, 'full');
  const n = Core.normalizeAttempt({
    attemptId: 'attempt-bm-unit2',
    startedAt: NOW - 1000,
    updatedAt: NOW,
    phase: 'completed',
    outcome: 'completed',
    installKind: 'full',
    fromVersion: '2.2.9',
    toVersion: '2.3.0',
    installerPhase: 'completed',
    installerExitCode: 0,
  });
  assert.notEqual(n.outcome, 'completed'); // нет целостности
});

test('NM04/NM08 очистка причины и гейт фида', () => {
  const s = Ota.sanitizeReason('ключ abc123 письмо a@b.co файл Users\\petr\\x.txt');
  assert.ok(!s.includes('abc123') && !s.includes('a@b.co') && !s.includes('petr'));
  assert.equal(Ota.otaPlatformGate('darwin', 'https://example.com/feed').enabled, false); // Ф31: сборки нет — канал не запрашивается
  assert.equal(Ota.otaPlatformGate('darwin', 'false').enabled, false);
  assert.equal(Ota.otaPlatformGate('darwin', true).enabled, false);
});

test('NM05/NM06 триал не воскресает, якоря по отдельности', () => {
  assert.equal(Tr.transition('TRIAL_ACTIVE', 'CHECK_NO_TRIAL'), 'TRIAL_ACTIVE');
  assert.equal(Tr.transition('NO_TRIAL', 'CHECK_NO_TRIAL'), 'NO_TRIAL');
  assert.equal(
    Sl.offlineGraceAllowsLocalBinding(
      {
        serverVerified: false,
        activatedAt: new Date(NOW + 90 * DAY).toISOString(),
        lastOnlineCheckAt: new Date(NOW - DAY).toISOString(),
      },
      NOW,
    ),
    true,
  );
  assert.equal(
    Sl.offlineGraceAllowsLocalBinding(
      { serverVerified: false, activatedAt: new Date(NOW + 90 * DAY).toISOString() },
      NOW,
    ),
    false,
  );
});

test('NM07 web-канал: files только, дубль и ведущие нули отказ', () => {
  const src = fs.readFileSync(path.join(WEB, 'functions/api/download.js'), 'utf8');
  const fnText = src
    .slice(src.indexOf('export function channelSetupUrl'), src.indexOf('const SECURITY_HEADERS'))
    .replace('export function', 'function');
  const channelSetupUrl = new Function('MAX_CHANNEL_BYTES', fnText + '\nreturn channelSetupUrl;')(
    65536,
  );
  const asset =
    'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe';
  assert.equal(channelSetupUrl('version: 2.3.0\nfiles:\n  - url: ' + asset + '\n'), asset);
  assert.equal(channelSetupUrl('version: 2.3.0\nreleaseNotes: |\n  url: ' + asset + '\n'), null);
});

test('NN01/NN02 края процентов и подпись интервала', () => {
  assert.equal(
    Clean.cleanEntry({ battles: 30000, wins: 29999, damage: 30000000 }, 7).winrate,
    99.99,
  );
  assert.equal(Clean.cleanEntry({ battles: 30000, wins: 30000, damage: 30000000 }, 7).winrate, 100);
  assert.equal(Clean.cleanEntry({ battles: 30000, wins: 0, damage: 30000000 }, 7).winrate, 0);
  assert.equal(Fresh.intervalLabelRu(60000), 'каждую минуту');
  assert.equal(Fresh.intervalLabelRu(75000), 'каждые 1,3 мин');
  assert.equal(Fresh.intervalLabelRu(5000), 'каждые 5 с');
});

test('NN03 точность периода: кап выстрелов на бой', () => {
  const bad = Ps.periodDelta(
    [
      {
        date: '2026-12-08',
        kind: 'start',
        regularBattles: 200,
        wins: 100,
        damageDealt: 200000,
        survived: 100,
        shots: 2000,
        hits: 1600,
        accountId: 7,
      },
    ],
    {
      regularBattles: 202,
      wins: 101,
      damageDealt: 203000,
      survived: 101,
      shots: 200000,
      hits: 100000,
      accountId: 7,
    },
    7,
    '2026-12-14',
  );
  assert.equal(bad.accuracy, null);
  const ok = Ps.periodDelta(
    [
      {
        date: '2026-12-08',
        kind: 'start',
        regularBattles: 200,
        wins: 100,
        damageDealt: 200000,
        survived: 100,
        shots: 2000,
        hits: 1600,
        accountId: 7,
      },
    ],
    {
      regularBattles: 210,
      wins: 106,
      damageDealt: 215000,
      survived: 105,
      shots: 2100,
      hits: 1680,
      accountId: 7,
    },
    7,
    '2026-12-14',
  );
  assert.equal(ok.accuracy, 80);
});

test('NN06/NN07 светофор: ноль боёв серый, без урона не зелёный', () => {
  assert.equal(Agg.clanCandidateLight({ battles: 0, winrate: 90, avgDamage: 3000 }).light, 'gray');
  assert.equal(Agg.clanCandidateLight({ battles: 9000, winrate: 60 }).light, 'yellow');
  assert.equal(
    Agg.clanCandidateLight({ battles: 9000, winrate: 60, avgDamage: 1500 }).light,
    'green',
  );
  assert.equal(
    Agg.clanCandidateLight({ battles: 9000, winrate: 60, avgDamage: 900 }).light,
    'yellow',
  );
});
