// Фаза 25, фронт BX: DH2009 NX/NY/NZ (22 дефекта).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть.
// Parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeIndex = read(path.join(SRC, 'renderer', 'index.html'));
const webIndex = test.readNeighbour(path.join(WEB, 'index.html'));
const companion = test.readNeighbour(path.join(WEB, 'companion.html'));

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
});

test('parse-гейт: inline exe+web+companion парсится, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(exeIndex), true);
  assert.strictEqual(inlineParses(webIndex), true);
  assert.strictEqual(inlineParses(companion), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('NX01/NX04/NX07 класс: нет Tab-спама календаря и disabled под фокусом', () => {
  const p6 = read(path.join(SRC, 'renderer', 'section-p6-ui.js'));
  const feat = read(path.join(WEB, 'web-features.js'));
  const cellsTab = (s) => /tabindex="0" role="img" aria-label=/.test(s);
  assert.strictEqual(cellsTab(p6), false);
  assert.strictEqual(cellsTab(feat), false);
  assert.strictEqual(cellsTab(exeIndex), false);
  // Seeded: ячейка с tabindex=0 детектором ловится.
  assert.strictEqual(cellsTab('<div tabindex="0" role="img" aria-label="x">'), true);
  assert.ok(!/btnUiZoom\w+'\); if \(\w+\) \w+\.disabled/.test(exeIndex + webIndex));
  assert.ok(exeIndex.includes('setAriaDisabled(__zp, __uiZoom >= 2)'));
  assert.ok(webIndex.includes('setAriaDisabled(zp, window.__blitzUiZoom >= 2)'));
  assert.ok(!companion.includes('qrBtn.disabled'));
  assert.ok(companion.includes("qrBtn.setAttribute('aria-busy','true')"));
});

test('NY01/NY02 UNC-класс: чужие формы отклонены, локальный long-path жив', () => {
  const A4 = require(path.join(SRC, 'section-a4.js'));
  const V = require(path.join(SRC, 'ipc-validate.js'));
  for (const p of [
    '//evil.example/share/a.wotbreplay',
    '\\\\?\\UNC\\evil.example\\share\\a.wotbreplay',
    '\\\\.\\pipe\\a.wotbreplay',
  ]) {
    assert.strictEqual(A4.replayPathsFromArgv(['exe', p], 'C:\\u').length, 0, p);
  }
  assert.strictEqual(
    A4.replayPathsFromArgv(['exe', '\\\\?\\C:\\games\\a.wotbreplay'], 'C:\\u').length,
    1,
  );
  assert.strictEqual(
    A4.licensePathsFromArgv(['exe', 'D:\\keys\\a.blitz-license'], 'C:\\u').length,
    1,
  );
  assert.strictEqual(
    V.validateIpcPayload('import-replays-paths', [['//evil.example/share']]).ok,
    false,
  );
  assert.strictEqual(
    V.validateIpcPayload('import-replays-paths', [['C:\\games\\replays']]).ok,
    true,
  );
});

test('NY04 русские подписи: чужие формы режутся в обоих редакторах', () => {
  const A4 = require(path.join(SRC, 'section-a4.js'));
  const RS = require(path.join(SRC, 'replay-source-core230.js'));
  assert.ok(!String(A4.stripSecrets('ваш пароль: qwerty987', 0)).includes('qwerty987'));
  assert.ok(!String(A4.stripSecrets('код доступа: 778899', 0)).includes('778899'));
  assert.ok(!RS.scrubSecretText('секрет: abc987xyz').includes('abc987xyz'));
  assert.ok(!RS.scrubSecretText('ключ лицензии: AAAA-BBBB').includes('AAAA-BBBB'));
  // Невинный текст жив.
  assert.strictEqual(
    A4.stripSecrets('ключ к победе: командная игра', 0),
    'ключ к победе: командная игра',
  );
});

test('NZ02/NZ04/NZ08 строгие границы на чужих входах', () => {
  const strict = require(path.join(SRC, 'strict-num230.js'));
  assert.strictEqual(strict.isoOrNull('2026-12-14'), '2026-12-14'); // Ф31: дата-день без зоны
  assert.strictEqual(strict.isoOrNull('2026-12-14T12:00:00-12:01'), null);
  assert.ok(strict.isoOrNull('2026-12-14T12:00:00-12:00'));
  assert.strictEqual(strict.isoOrNull('2026-12-14 12:00:00'), null);
  const trend = require(path.join(SRC, 'trend.js'));
  const mk = (date, battles, wins) => ({ date, regularBattles: battles, wins, damageDealt: 0 });
  const full = trend.computeTrend({
    todayStr: '2026-12-14',
    days: 7,
    minBattles: 20,
    snapshots: [
      mk('2026-12-07', 0, 0),
      mk('2026-12-08', 100, 100),
      mk('2026-12-09', 100, 100),
      mk('2026-12-10', 100, 100),
      mk('2026-12-11', 200, 100),
      mk('2026-12-12', 200, 100),
      mk('2026-12-13', 200, 100),
      mk('2026-12-14', 200, 100),
    ],
  });
  assert.strictEqual(full.winrateFrom, 100); // полный числитель — честные 100
  const marks = require(path.join(WEB, 'marks-tracker230.js'));
  const now = Date.now();
  const histStrSec = Array.from({ length: 55 }, (_, i) => ({
    battles: 1,
    wins: 0,
    damage: 500,
    at: String(Math.floor((now - (55 - i) * 120000) / 1000)),
  }));
  assert.strictEqual(marks.singles50(histStrSec).length, 50);
});

test('NZ03/NZ05/NZ06 даты: завтра будущее, сдвиг и период со стражем', () => {
  const core = require(path.join(SRC, 'session-core230.js'));
  const now = Date.parse('2026-06-15T10:00:00Z');
  const local = new Date(now);
  const iso = (d) =>
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0');
  const tomorrow = iso(new Date(local.getFullYear(), local.getMonth(), local.getDate() + 1));
  assert.ok(
    core
      .battleAnomalies({ result: 'win', damage: 1, at: tomorrow }, now)
      .some((a) => a.code === 'futureTs'),
  );
  const webBlitz = read(path.join(WEB, 'web-blitz.js'));
  assert.ok(webBlitz.includes('d.getFullYear() > 9999'));
  assert.ok(webBlitz.includes('Конец периода позже текущего игрового дня')); // Ф31: игровой день
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(main.includes('Конец периода позже текущего игрового дня'));
  assert.ok(main.includes('importLicensePathsSequential'));
  assert.ok(!/initialLic\.forEach/.test(main));
});
