// advice-core230.test.cjs — 2.3.0, распил порция 15:
// advice-quality.js 1213->408 (факт выше baseline 1212); одним
// новым модулем 1213 в оба ≤600 не влезали, поэтому два новых:
// advice-core230.js (398: константы/цель/контекст танка/
// форматтеры/числа) и advice-guard230.js (509: промпт и
// валидация), всё дословно. Известные значения (golden снят до
// распила и совпал после), реэкспорт API advice-quality (===),
// регистрация в упаковке/startup/catch-baseline, grandfathered
// advice-quality убрана. advice-quality в renderer не грузился
// (чистый CJS main) — index.html не трогается.
// Запуск: node --test tools/advice-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor, byteCapFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../advice-core230.js');
const G = require('../advice-guard230.js');
const AQ = require('../advice-quality.js');
const FACTS = require('../advice-facts230.js');

const INPUT = {
  event: { kind: 'battle' },
  lastBattle: { damage: 2821, win: true, tank: 'Charlemagne', tankId: 12345 },
  session: { battles: 2, wins: 2, winrate: 100, avgDamage: 2821 },
  career: { winrate: 61.95, avgDamage: 1841 },
  results: [{ win: true }, { win: true }],
  sessionRows: [
    { name: 'Charlemagne', battles: 2, tankId: 12345, tier: 8, type: 'heavy', avgDamage: 2821 },
  ],
  topTanks: [
    {
      tankId: 12345,
      name: 'Charlemagne',
      avgDamage: 2100,
      tier: 8,
      type: 'heavy',
      battles: 300,
      winrate: 63,
    },
  ],
};

test('ядро: цель по урону — известные значения', () => {
  assert.equal(C.TILT_THRESHOLD, 3);
  assert.equal(C.ADVICE_MAX_CHARS, 140);
  assert.equal(C.targetFor(2821, 1841, true, false), 2950);
  assert.equal(C.targetFor(1100, 1841, false, true), 1400);
  assert.equal(C.targetFor(1841, 1841, false, false), 1900);
  assert.equal(C.targetFor(null, 1841, false, false), 1850);
  assert.equal(C.targetFor(2000, null, false, false), 2100);
  assert.equal(C.targetFor(0, null, false, false), null);
  assert.equal(C.targetFor(null, null, false, false), null);
  assert.equal(C.targetFor(Infinity, 1841, true, false), 1850);
  assert.equal(C.targetFor(-5, -1, false, false), null);
  assert.equal(Object.isFrozen(C), true);
  assert.equal(Object.isFrozen(G), true);
});

test('UP-H1: tierRoman 10/11 — X/XI, 12+ и мусор — null', () => {
  assert.equal(C.tierRoman(1), 'I');
  assert.equal(C.tierRoman(10), 'X');
  assert.equal(C.tierRoman(11), 'XI');
  assert.equal(C.tierRoman(12), null);
  assert.equal(C.tierRoman(0), null);
  assert.equal(C.tierRoman(null), null);
  assert.equal(C.tierRoman('11'), null);
  // Контекст танка (tierOf) XI не срезает, 12 — честный null.
  const ctxTier = (tier) =>
    C.resolveTankContext({
      lastBattle: { tank: 'KR-1', tankId: 1 },
      sessionRows: [{ name: 'KR-1', battles: 2, tankId: 1, tier }],
      topTanks: [],
    }).tier;
  assert.deepEqual([ctxTier(10), ctxTier(11), ctxTier(12)], [10, 11, null]);
});

test('ядро: контекст танка и числа — известные значения', () => {
  assert.deepEqual(C.resolveTankContext(INPUT), {
    name: 'Charlemagne',
    tier: 8,
    type: null,
    avgDamage: 2100,
    battles: 300,
    winrate: 63,
    sessionBattles: 2,
    sessionAvgDamage: 2821,
  });
  assert.equal(C.resolveTankContext(null), null);
  assert.deepEqual(C.extractNumbers('урон 1 841 и 61,95%'), [1841, 61.95]);
  assert.deepEqual(C.extractNumbers('нет цифр'), []);
  assert.deepEqual(C.extractNumbers(null), []);
  const facts = AQ.adviceFacts(INPUT);
  assert.deepEqual(
    [...C.allowedNumbers(facts)].sort((a, b) => a - b),
    // Фаза31: ZIA01 — честные дельты разрешены: 100-61.95=38.05 и
    // (2821-1841)/1841*100=53.23 с округлениями; DH1639-KT02 сумма 2821*2.
    [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 38, 38.05, 38.1, 53, 53.2, 53.23, 61.95, 62, 100, 1841,
      2821, 2950, 5642,
    ],
  );
});

test('родитель: факты и локальный совет — известные значения', () => {
  const facts = AQ.adviceFacts(INPUT);
  assert.equal(facts.targetDamage, 2950);
  assert.equal(facts.strong, true);
  assert.equal(facts.weak, false);
  assert.equal(
    AQ.localAdvice(facts),
    'Сильный старт: 2 боя, винрейт 100%, ср. урон 2\u00a0821. Выборка мала. Цель — 2\u00a0950.',
  );
  const tilt = AQ.adviceFacts({
    event: { kind: 'tilt' },
    lastBattle: { damage: 600, win: false },
    session: { battles: 15, wins: 5, winrate: 33.33, avgDamage: 1100 },
    career: { winrate: 61.95, avgDamage: 1841 },
    results: [{ win: false }, { win: false }, { win: false }, { win: false }],
  });
  assert.equal(
    AQ.localAdvice(tilt),
    '4 поражения подряд — пауза на 5 минут, потом следующий бой на свежую голову.',
  );
});

test('guard: промпт и валидация — известные значения', () => {
  const facts = AQ.adviceFacts(INPUT);
  assert.deepEqual(
    G.advicePrompt(facts).map((m) => m.role),
    ['user'],
  );
  assert.ok(G.advicePromptText(facts).startsWith('Ты — тренер по World of Tanks Blitz.'));
  assert.equal(
    G.adviceRuleText(facts),
    'Правило совета: сессия сильная (темп 2\u00a0821 выше базы 1\u00a0841): признай результат, ' +
      'цель ниже темпа запрещена; выборка мала (2 боя) — оговори это; ' +
      'цель по урону на следующий бой: 2\u00a0950.',
  );
  // П28JV-KG15: при малой выборке совет шлюза обязан оговорить её.
  assert.deepEqual(G.validateAdvice('Выборка мала, держи темп, цель не менее 2950 урона.', facts), {
    ok: true,
    text: 'Выборка мала, держи темп, цель не менее 2950 урона.',
  });
  assert.deepEqual(G.validateAdvice('Цель не менее 1538 урона.', facts), {
    ok: false,
    reason: 'target-not-fact:1538', // фаза31: явная цель != targetDamage 2950 — точнее below-pace
  });
  // JA06-230: ярлык урона с чужим числом — invented-damage-field,
  // а не общий invented-number (продукт прав, тест был stale).
  assert.deepEqual(G.validateAdvice('Средний урон 9999, отлично.', facts), {
    ok: false,
    reason: 'invented-damage-field:9999',
  });
  // Контроль: выдуманное число без ярлыка урона — прежний invented-number.
  assert.deepEqual(G.validateAdvice('Цель 2950, цифра 9999.', facts), {
    ok: false,
    reason: 'invented-number:9999',
  });
  assert.deepEqual(G.validateAdvice('Играй на Maus, цель 2950.', facts), {
    ok: false,
    reason: 'invented-tank:Maus',
  });
  assert.deepEqual(G.validateAdvice('', facts), { ok: false, reason: 'empty' });
  assert.deepEqual(
    G.validateAdvice('Цель 2950.', facts, () => {
      throw new Error('boom');
    }),
    { ok: false, reason: 'scrub-failed' },
  );
});

test('API advice-quality прежний, реэкспорт ===', () => {
  assert.deepEqual(Object.keys(AQ), [
    'TILT_THRESHOLD',
    'ADVICE_MAX_CHARS',
    'num',
    'currentStreak',
    'targetFor',
    'resolveTankContext',
    'adviceFacts',
    'localAdvice',
    'cleanTankName',
    'advicePrompt',
    'advicePromptText',
    'adviceRuleText',
    'allowedNumbers',
    'extractNumbers',
    'validateAdvice',
  ]);
  assert.equal(AQ.TILT_THRESHOLD, C.TILT_THRESHOLD);
  assert.equal(AQ.ADVICE_MAX_CHARS, C.ADVICE_MAX_CHARS);
  assert.equal(AQ.num, FACTS.num);
  assert.equal(AQ.currentStreak, FACTS.currentStreak);
  assert.equal(AQ.cleanTankName, FACTS.cleanTankName);
  assert.equal(AQ.targetFor, C.targetFor);
  assert.equal(AQ.resolveTankContext, C.resolveTankContext);
  assert.equal(AQ.allowedNumbers, C.allowedNumbers);
  assert.equal(AQ.extractNumbers, C.extractNumbers);
  assert.equal(AQ.advicePrompt, G.advicePrompt);
  assert.equal(AQ.advicePromptText, G.advicePromptText);
  assert.equal(AQ.adviceRuleText, G.adviceRuleText);
  assert.equal(AQ.validateAdvice, G.validateAdvice);
});

test('регистрация: build.files/asar/startup/catch, grandfathered убрана', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  for (const f of ['advice-core230.js', 'advice-guard230.js']) {
    assert.equal(pkg.build.files.includes(f), true, f + ' в build.files');
    assert.ok(pkg.build.files.indexOf(f) < pkg.build.files.indexOf('advice-quality.js'));
  }
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  for (const f of ['advice-core230.js', 'advice-guard230.js']) {
    assert.equal(ordering.includes(f), true, f + ' в asar-ordering');
    assert.ok(ordering.indexOf(f) < ordering.indexOf('advice-quality.js'));
    assert.equal(startup.includes("'" + f + "'"), true, f + ' в startup230');
    assert.ok(startup.indexOf("'" + f + "'") < startup.indexOf("'advice-quality.js'"));
  }
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('advice-quality.js'), false);
  assert.equal(index.includes('advice-core230.js'), false);
  assert.equal(index.includes('advice-guard230.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  for (const f of ['advice-core230.js', 'advice-guard230.js']) {
    assert.deepEqual(catchBaseline.files[f], { commentOnly: 0, empty: 0, promiseEmpty: 0 });
  }
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('advice-quality.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['advice-quality.js'] > 600,
    'grandfathered только для >600: advice-quality.js',
  ); // фаза32: cap в baseline
  for (const f of ['advice-quality.js', 'advice-core230.js', 'advice-guard230.js']) {
    const text = fs.readFileSync(path.join(SRC, f), 'utf8');
    const lines = text.split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines + ' строк');
    assert.ok(Buffer.byteLength(text) <= byteCapFor(f), f + ': байты');
  }
});
