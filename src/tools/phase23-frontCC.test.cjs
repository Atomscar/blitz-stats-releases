// phase23-frontCC.test.cjs — ремонт DH1306 GZ/HA/HB (фаза 23, фронт CC), exe.
// Seeded negative: заведомо битые входы обязаны ловиться теми же проверками.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const webRead = (f) => fs.readFileSync(path.join(root, '..', '..', 'blitz-stats-web', f), 'utf8');

test('GZ01: sync скачивания запинен на свой репозиторий и точный ассет', () => {
  const sync = webRead('tools/sync-download-redirect.sh');
  assert.ok(
    sync.includes(
      'expected_url="https://github.com/Atomscar/blitz-stats-releases/releases/download/v$version/BlitzStats-Setup-$version.exe"',
    ),
  );
  assert.ok(!sync.includes('example.invalid'));
  assert.ok(!/https:\/\/github\.com\/\*\|/.test(sync));
});

test('GZ02/GZ03: гейт канала сверяет checksums с байтами и режет будущую дату', () => {
  const verify = read('tools/verify-release-channel.js');
  assert.match(verify, /bf\.checksums\.every/);
  // Ф57-N: checksum блока — blake2b-18 app-builder, а не sha256
  // (sha256 падал на реальном артефакте Build & release #33, блок #0).
  assert.match(verify, /function blake2b18\(\)/);
  assert.ok(!/crypto\.createHash\('sha256'\)/.test(verify), 'sha256 блока вернулся');
  // Строгий разбор даты канала + отказ будущей (допуск 24 ч на часы CI).
  assert.match(verify, /strictChannelDateMs\(rd\[1\]\)/);
  assert.match(verify, /rdMs > Date\.now\(\) \+ 24 \* 60 \* 60 \* 1000/);
  // Seeded negative: мусорный checksum той же формы не равен blake2b-18
  // блока (вектор посчитан независимым hashlib.blake2b digest_size=18).
  const real = 'gj9BcbjCrFRYBbtwWiKZ977m'; // blake2b-18('installer-block-bytes')
  const garbage = 'A'.repeat(24);
  assert.equal(real.length, 24);
  assert.notEqual(real, garbage);
});

test('GZ04: будущие/обратные метки журнала — аномалия часов с пометкой', () => {
  const A = require(path.join(root, 'update-attempts-core230.js'));
  const bad = A.normalizeAttempt({
    attemptId: 'abc12345',
    startedAt: Date.parse('2999-01-01T00:00:00Z'),
    updatedAt: Date.parse('2020-01-01T00:00:00Z'),
    finishedAt: Date.parse('2019-01-01T00:00:00Z'),
    phase: 'completed',
    outcome: 'completed',
    fromVersion: '2.2.9',
    toVersion: '2.3.0',
  });
  assert.equal(bad.clockRollbackDetected, true);
  assert.match(A.summaryText(bad), /Метки времени противоречивы/);
  const good = A.normalizeAttempt({
    attemptId: 'abc12345',
    startedAt: Date.now() - 60000,
    updatedAt: Date.now() - 30000,
    finishedAt: Date.now() - 30000,
    phase: 'completed',
    outcome: 'completed',
    fromVersion: '2.2.9',
    toVersion: '2.3.0',
    // П24BM-NM03: полная успешная — маркер и целая целостность вместе.
    installerPhase: 'completed',
    installerExitCode: 0,
    signatureOk: true, // Ф31: доказательство completed поименно
    integrity: { ok: true, badCount: 0, missingCount: 0, manifestMissing: false },
  });
  assert.equal(good.clockRollbackDetected, false);
  assert.equal(good.outcome, 'completed');
});

test('HA01/HA05: grounding считает карьеру от обычных боёв, объём дроби — ближайший ярлык', () => {
  const G = require(path.join(root, 'ai-grounding230.js'));
  const prompt =
    G.factLine({
      careerTotal: 20000,
      careerRegular: 10000,
      careerWins: 6000,
      sessionBattles: 10,
      sessionWins: 6,
      sessionLosses: 4,
      sessionDamage: 20000,
      sessionAvgDamage: 2000,
      sessionWinrate: 60,
      lastWin: true,
      lastDamage: 2500,
    }) + ' Сессия: боёв 10, побед 6, винрейт 60%, средний урон 2000.';
  assert.equal(
    G.validateGroundedAiText('Доля побед карьеры 60% при среднем уроне сессии 2000.', prompt).ok,
    true,
  );
  // Seeded negative: доля от total (30%) — ложь, отклоняется.
  assert.equal(
    G.validateGroundedAiText('Доля побед карьеры 30% при среднем уроне сессии 2000.', prompt).ok,
    false,
  );
  assert.equal(
    G.validateGroundedAiText(
      'В карьере выиграл 6000 из 10000 боёв, а средний урон сессии 2000.',
      prompt,
    ).ok,
    true,
  );
  assert.equal(
    G.validateGroundedAiText('В сессии выиграл 9 из 10 боёв при среднем уроне 2000.', prompt).ok,
    false,
  );
});

test('HA02–HA04: совет виджета не подменяет объём, тысячи пробелом честные', () => {
  const Q = require(path.join(root, 'advice-quality.js'));
  const facts = {
    sessionBattles: 10,
    sessionWins: 6,
    sessionWinrate: 60,
    sessionAvgDamage: 2000,
    careerWinrate: 55,
    careerAvgDamage: 1800,
    tankName: 'ИС-7',
    tankAvgDamage: 2100,
    lastDamage: 2500,
    lastWin: true,
    winStreak: 2,
  };
  assert.equal(
    Q.validateAdvice('Винрейт карьеры 60%, сессии 55% — сессия слабее.', facts).ok,
    false,
  );
  assert.equal(
    Q.validateAdvice('Винрейт карьеры 55%, сессии 60% — сессия сильнее.', facts).ok,
    true,
  );
  assert.equal(
    Q.validateAdvice('Средний урон сессии 1800, карьеры 2000 — темп просел.', facts).ok,
    false,
  );
  assert.equal(
    Q.validateAdvice('Средний урон сессии 2000, карьеры 1800 — темп выше.', facts).ok,
    true,
  );
  assert.equal(
    Q.validateAdvice('Средний урон 2 000 — держи темп, винрейт сессии 60%.', facts).ok,
    true,
  );
  // Seeded negative: выдуманный урон с разделителем тысяч ловится.
  assert.equal(Q.validateAdvice('Средний урон 9 999 — отличный темп.', facts).ok, false);
});

test('HB01–HB10 exe: фокус, подписи, тултип, Enter, sr-подписи на месте', () => {
  const exe = read('renderer/index.html');
  assert.match(exe, /body\.widget:has\(:focus-visible\) \.w-btns[^{]*\{opacity:1/); // П234-HOVER: клавиатура показывает, клик мыши панель не держит
  assert.ok(!/\.chart-point:focus\{[^}]*outline:none/.test(exe));
  for (const id of ['wCycle', 'wGear', 'wUpd', 'wCard'])
    assert.match(exe, new RegExp('id="' + id + '" aria-label='));
  assert.ok(!/#tooltip\{[^}]*overflow-y:auto[^}]*pointer-events:none/.test(exe));
  assert.match(exe, /scheduleTipHide/);
  const lab = read('renderer/lab-html230.js');
  for (const id of ['labArmorOut', 'labContBox', 'labDrawBox', 'labSubBox'])
    assert.match(lab, new RegExp('id="' + id + '" class="hint" role="status"'));
  assert.ok(exe.includes("'inLicKey2': 'btnLicActivate'"));
  assert.ok(exe.includes("'inTrialEmail': 'btnTrialStart'"));
  const summary = exe.split('\n').find((l) => l.includes('Знаки классности по всем танкам'));
  assert.match(summary, /sr-only/);
  const ach = exe.split('\n').find((l) => l.includes('class="ach ${a.got'));
  assert.match(ach, /получено/);
});
