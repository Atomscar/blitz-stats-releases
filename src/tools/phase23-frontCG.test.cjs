// phase23-frontCG.test.cjs — ремонт DH1314 HC/HD/HE (фаза 23, фронт CG), exe.
// Seeded negative: заведомо ложные советы/цифры обязаны отклоняться.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const facts = () => ({
  lang: 'en',
  sessionBattles: 10,
  sessionWins: 6,
  sessionLosses: 4,
  sessionWinrate: 60,
  sessionAvgDamage: 2000,
  careerWinrate: 55,
  careerAvgDamage: 1800,
  tankName: 'IS-7',
  tankAvgDamage: 1900,
  tankBattles: 100,
  tankWinrate: 58,
  lastDamage: 2500,
  lastWin: true,
  winStreak: 1,
  lossStreak: 0,
  pace: 2000,
  paceKind: 'sessionAvg',
  baseline: 1900,
  baselineKind: 'tank',
  targetDamage: 2050,
  sessionRecordDamage: 3200,
  prevSessionRecordDamage: 3000,
});

test('HC01–HC05: язык, атрибуция uk/en, исход/рекорд, мостики, сравнение', () => {
  const Q = require(path.join(root, 'advice-quality.js'));
  assert.equal(
    Q.validateAdvice('Session winrate 60%, avg damage 2000, target 2050.', facts()).ok, // Ф31: цель, не темп
    true,
  );
  // Seeded negative: выдуманный танк именем собственным по-английски.
  assert.equal(
    Q.validateAdvice('Strong session: winrate 60%, switch to Tiger and keep pace 2050.', facts())
      .ok,
    false,
  );
  assert.equal(
    Q.validateAdvice('Вінрейт карєри 55%, сесії 60%, середня шкода сесії 2000.', {
      ...facts(),
      lang: 'uk',
    }).ok, // Ф31: язык фактов
    true,
  );
  assert.equal(
    Q.validateAdvice('Career winrate 60%, session 55%, avg damage 2000.', facts()).ok,
    false,
  );
  assert.equal(
    Q.validateAdvice('Последний бой выигран, рекорд сессии 3200, винрейт 60%.', {
      ...facts(),
      lang: 'ru',
    }).ok,
    true,
  );
  assert.equal(
    Q.validateAdvice('Предыдущий рекорд сессии 3000, винрейт 60%, средний урон 2000.', {
      ...facts(),
      lang: 'ru',
    }).ok,
    true,
  );
  assert.equal(
    Q.validateAdvice('Wins in session 9, winrate 60%, avg damage 2000.', facts()).ok,
    false,
  );
  assert.equal(
    Q.validateAdvice('Побед в сессии 6, винрейт 60%, средний урон 2000.', {
      ...facts(),
      lang: 'ru',
    }).ok,
    true,
  );
  // Сравнительная подмена: владелец — первый объём, чужая цифра отклоняется.
  assert.equal(
    Q.validateAdvice('Карьера слабее сессии: винрейт 60%, средний урон 2000.', {
      ...facts(),
      lang: 'ru',
    }).ok,
    false,
  );
  assert.equal(
    Q.validateAdvice('Сессия сильнее карьеры: средний урон 1800, винрейт 60%.', {
      ...facts(),
      lang: 'ru',
    }).ok,
    false,
  );
});

test('HC06–HC09: ничья тренера, покрытие рекорда, en/uk локальный совет', () => {
  const Coach = require(path.join(root, 'renderer/coach229-core.js'));
  const mk = (arr) =>
    arr.map((r, i) => ({
      result: r,
      damage: 1000 + i * 100,
      tank: 'T',
      ts: 1700000000000 + i * 60000,
    }));
  const drawWin = Coach.sessionEvents(mk(['win', 'win', 'draw', 'win']), {});
  assert.equal(drawWin.battles, 4);
  assert.equal(drawWin.streak.length, 1);
  assert.ok(!drawWin.events.some((e) => e.type === 'winstreak'));
  const Q = require(path.join(root, 'advice-quality.js'));
  const small = (lang, battles) => ({
    lang,
    event: 'battle',
    sessionBattles: battles,
    sessionWins: battles,
    sessionWinrate: 100,
    sessionAvgDamage: 3000,
    pace: 3000,
    paceKind: 'sessionAvg',
    baseline: 1000,
    strong: true,
    smallSample: battles < 5,
    lastWin: true,
    targetDamage: 3100,
  });
  assert.match(Q.localAdvice(small('en', 1)), /Victory: 1 battle,/); // Ф31: исход вместо ярлыка
  assert.match(Q.localAdvice(small('en', 1)), /Small sample/);
  assert.doesNotMatch(Q.localAdvice(small('en', 10)), /Small sample/);
  assert.match(Q.localAdvice(small('uk', 2)), /2 бої/);
  assert.match(Q.localAdvice(small('uk', 5)), /5 боїв/);
});

test('HD01–HD06: знаки, OCR-падежи, автомат, scrub, архив, таймауты', async () => {
  const Marks = require(path.join(root, 'renderer/marks-tracker230.js'));
  const now = Date.now();
  const hist = [
    {
      battles: 1,
      wins: 1,
      at: new Date(now - 2000).toISOString(),
      damage: 99999,
      frags: 99,
      tank: 'E 75',
      tankId: 5,
    },
    {
      battles: 1,
      wins: 1,
      at: new Date(now - 1000).toISOString(),
      damage: 2000,
      frags: 2,
      tank: 'E 75',
      tankId: 5,
    },
  ];
  const tracker = Marks.computeMarksTracker([], {}, hist);
  assert.equal(tracker.window50.avgDamage, 2000);
  assert.equal(tracker.window50.damageBattles, 1);
  assert.equal(Marks.computeStyleProfile(hist).avgFrags, 2);
  const SectionA = require(path.join(root, 'section-a.js'));
  // Seeded negative: квалифицированный урон в родительном падеже — не основной.
  const qualified = SectionA.parseBattleResultText('Победа Среднего урона 3056 Опыта 1234');
  assert.equal(qualified.damage, null);
  assert.equal(qualified.xp, 1234);
  const SessionState = require(path.join(root, 'session-state.js'));
  const dead = SessionState.stepSession(
    {
      state: 'battle',
      since: now - 90000,
      lastAt: now - 80000,
      battleStartedAt: now - 90000,
      battleEndedAt: now - 70000,
      lastBattleDurationMs: 60000,
      candidate: null,
      candidateCount: 0,
      unknownCount: 0,
      transitions: [],
    },
    { screen: 'dead', confidence: 0.95, at: now - 1000 },
  );
  assert.equal(dead.battleEndedAt, null);
  assert.equal(dead.lastBattleDurationMs, null);
  const Shot = require(path.join(root, 'screenshot230.js'));
  assert.ok(!Shot.scrubScreenshotText('логин player123').includes('player123'));
  assert.ok(!Shot.scrubScreenshotText('ключ доступа: ABCD-EFGH').includes('ABCD-EFGH'));
  assert.ok(Shot.scrubScreenshotText('ключевой танк сессии').includes('ключевой танк'));
  const ReplaySource = require(path.join(root, 'replay-source230.js'));
  const existing = Array.from({ length: 5000 }, (_, i) => ({
    arenaId: String(100000 + i),
    ts: now - i * 1000,
    tankId: 5,
    result: 'win',
    damage: 100,
  }));
  const merged = ReplaySource.mergeArchive(existing, [
    {
      entry: { id: '999999', ts: now + 1000, tankId: 5, result: 'win', damage: 100 },
      hash: 'c'.repeat(64),
      name: 'new.wotbreplay',
    },
  ]);
  assert.equal(merged.added, 1);
  assert.ok(merged.archive.some((r) => r.arenaId === '999999'));
  const parserSrc = read('replay-parser.js');
  assert.match(parserSrc, /arrayBuffer не ответил за 30 с/);
  assert.match(parserSrc, /stream-timeout'\)\),\s*30000,/); // Ф31: таймер с unref
});

test('HE01/HE03/HE04/HE07/HE08 exe: цвета, попап, подпись, превью, группы', () => {
  const exe = read('renderer/index.html');
  assert.ok(!exe.includes('color:#ff6b6b'));
  assert.ok(!exe.includes('color:#f5c542'));
  assert.ok(!exe.includes('<b style="color:#ffb347">'));
  assert.ok(exe.includes('Победа — небесно-голубой, поражение — вермильон.'));
  assert.match(exe, /\.dp-row\{display:flex;flex-wrap:wrap/);
  for (const label of ['Дизайн', 'Фон и картинки приложения', 'Цвет акцента'])
    assert.ok(exe.includes('role="group" aria-label="' + label + '"'), label);
  const toast = read('renderer/toast.html');
  assert.match(
    toast,
    /querySelectorAll\('\.main, \.side'\)[\s\S]{0,300}setAttribute\('role', 'region'\)/,
  ); // Ф31: Tab только при прокрутке
  assert.match(toast, /addEventListener\('focusin'/);
  assert.match(toast, /addEventListener\('focusout'/);
});
