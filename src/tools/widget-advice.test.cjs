// Blitz Stats — тесты пакета 3 топ-виджета 2.2.7 (пункты 6–8):
// ИИ-совет одной строкой, предупреждение о тильте, авто-компакт при игре.
// Запуск: node --test tools/widget-advice.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const WA = requireHere('../widget-advice.js');

const T0 = Date.parse('2026-12-12T01:00:00.000Z');
const at = (min) => new Date(T0 + min * 60000).toISOString();
const hist = (spec) =>
  spec.map((s, i) => ({
    at: at(i + 1),
    battles: 1,
    damage: s[1],
    wins: s[0] ? 1 : 0,
    source: 'api',
  }));

test('sessionResults: история сессии, агрегаты и бои до сессии отрезаны', () => {
  const h = hist([
    [true, 2000],
    [false, 900],
    [false, 800],
  ]);
  h.push({ at: at(9), battles: 3, damage: 5000, wins: 2, source: 'api' });
  h.unshift({
    at: new Date(T0 - 3600000).toISOString(),
    battles: 1,
    damage: 3000,
    wins: 0,
    source: 'api',
  });
  const r = WA.sessionResults([], h, new Date(T0).toISOString());
  assert.deepEqual(
    r.map((x) => x.win),
    [true, false, false],
  );
  assert.deepEqual(
    r.map((x) => x.damage),
    [2000, 900, 800],
  );
});

test('sessionResults: sessionBattles только fallback, без удвоения ручной записи', () => {
  const sb = [{ at: at(1), damage: 1000, win: false, tank: '' }];
  const both = WA.sessionResults(sb, hist([[false, 1000]]), new Date(T0).toISOString());
  assert.equal(both.length, 1);
  const onlySb = WA.sessionResults(sb, [], new Date(T0).toISOString());
  assert.equal(onlySb.length, 1);
  assert.equal(onlySb[0].win, false);
});

test('тильт: порог 3 поражения подряд, победа сбрасывает', () => {
  const two = WA.sessionResults(
    [],
    hist([
      [true, 1],
      [false, 1],
      [false, 1],
    ]),
    null,
  );
  assert.equal(WA.tiltState(two).active, false);
  const three = WA.sessionResults(
    [],
    hist([
      [true, 1],
      [false, 1],
      [false, 1],
      [false, 1],
    ]),
    null,
  );
  const t = WA.tiltState(three);
  assert.equal(t.active, true);
  assert.equal(t.losses, 3);
  const reset = WA.sessionResults(
    [],
    hist([
      [false, 1],
      [false, 1],
      [false, 1],
      [true, 1],
    ]),
    null,
  );
  assert.equal(WA.tiltState(reset).active, false);
  assert.equal(WA.tiltState([]).active, false);
});

test('событие совета: рекорд > тильт > бой; агрегат события не рождает', () => {
  const results = WA.sessionResults(
    [],
    hist([
      [true, 2000],
      [true, 2100],
      [true, 3200],
    ]),
    null,
  );
  const ev = WA.adviceEvent({
    lastBattle: { battles: 1, win: true, damage: 3200 }, // FB06: id только у lb != тот же бой
    results,
  });
  assert.equal(ev.kind, 'record');
  assert.equal(ev.prevRecord, 2100);
  const tiltResults = WA.sessionResults(
    [],
    hist([
      [false, 500],
      [false, 600],
      [false, 700],
    ]),
    null,
  );
  assert.equal(
    WA.adviceEvent({
      lastBattle: { battles: 1, win: false, damage: 700 },
      results: tiltResults,
    }).kind,
    'tilt',
  );
  assert.equal(
    WA.adviceEvent({ lastBattle: { id: 5, battles: 3, win: null, damage: null }, results }),
    null,
  );
  // Первый бой сессии — не «рекорд».
  const first = WA.sessionResults([], hist([[true, 5000]]), null);
  assert.equal(
    WA.adviceEvent({ lastBattle: { battles: 1, win: true, damage: 5000 }, results: first }).kind,
    'battle',
  );
});

function factsFor(kind) {
  const results =
    kind === 'tilt'
      ? WA.sessionResults(
          [],
          hist([
            [false, 500],
            [false, 600],
            [false, 700],
          ]),
          null,
        )
      : WA.sessionResults(
          [],
          hist([
            [true, 2000],
            [false, 900],
            [true, 2500],
          ]),
          null,
        );
  const lb =
    kind === 'tilt'
      ? { battles: 1, win: false, damage: 700 }
      : { battles: 1, win: true, damage: 2500 };
  const ev = WA.adviceEvent({ lastBattle: lb, results });
  return WA.adviceFacts({
    event: ev,
    lastBattle: lb,
    session: { battles: 12, wins: 8, winrate: 66.67, avgDamage: 2500 },
    career: { winrate: 61.95, avgDamage: 1841 },
  });
}

test('локальный совет: одна строка, реальные цифры, без звёздочек', () => {
  for (const kind of ['battle', 'tilt']) {
    const text = WA.localAdvice(factsFor(kind));
    assert.ok(text.length <= WA.ADVICE_MAX_CHARS, text);
    assert.ok(!/[*#\n]/.test(text), text);
    assert.ok(!/выводов нет/i.test(text), text);
  }
  assert.match(WA.localAdvice(factsFor('tilt')), /3 поражения подряд/);
  assert.match(WA.localAdvice(factsFor('battle')), /2[\s\u00a0]500/);
  assert.match(WA.localAdvice(factsFor('battle')), /2[\s\u00a0]650/); // ПИИ: цель выше темпа 2500, не среднее карьеры 1841
});

test('валидация совета шлюза: валидный проходит, выдуманные цифры отклоняются', () => {
  const facts = factsFor('battle');
  const good = WA.validateAdvice(
    'Победа с 2 500 урона при среднем 1841 — держи темп, цель не ниже 2650.',
    facts,
  ); // ПИИ: цель выше темпа 2500, не среднее карьеры
  assert.equal(good.ok, true, JSON.stringify(good));
  const pct = WA.validateAdvice(
    'Винрейт сессии 66,67% выше карьеры 61,95% — продолжай так же.',
    facts,
  );
  assert.equal(pct.ok, true, JSON.stringify(pct));
  const invented = WA.validateAdvice('Ты нанёс 9999 урона, отличный бой!', facts);
  assert.equal(invented.ok, false);
  assert.match(invented.reason, /invented-number/);
  assert.equal(WA.validateAdvice('Сделал 4 фрага — так держать!', facts).ok, false);
  assert.equal(WA.validateAdvice('На этой карте играй от башни.', facts).ok, false);
  assert.equal(WA.validateAdvice('**Победа** с 2500 урона!', facts).ok, false);
  assert.equal(WA.validateAdvice('Выводов нет, играй дальше.', facts).ok, false);
  assert.equal(WA.validateAdvice('', facts).ok, false);
  assert.equal(WA.validateAdvice('x'.repeat(200), facts).ok, false);
});

test('промпт совета: только цифры фактов, без ника/танка/карты/фрагов', () => {
  const msgs = WA.advicePrompt(factsFor('tilt'));
  const all = msgs.map((m) => m.content).join('\n');
  assert.match(all, /Поражений подряд: 3/);
  assert.match(all, /61,95%/);
  assert.ok(!/KoJlu|ИС-7|account/i.test(all));
});

test('авто-компакт: запуск игры → compact, закрытие → возврат; настройка не трогается', () => {
  const st = WA.createAutoCompact();
  WA.autoCompactOnLaunch(st, { enabled: true, userSize: 'wide' });
  assert.equal(WA.effectiveWidgetSize(st, 'wide'), 'compact');
  WA.autoCompactOnExit(st);
  assert.equal(WA.effectiveWidgetSize(st, 'wide'), 'wide');
  // Уже компактный — ничего не меняется.
  WA.autoCompactOnLaunch(st, { enabled: true, userSize: 'compact' });
  assert.equal(st.active, false);
  assert.equal(WA.effectiveWidgetSize(st, 'compact'), 'compact');
  // Выключено — не применяется.
  WA.autoCompactOnExit(st);
  WA.autoCompactOnLaunch(st, { enabled: false, userSize: 'medium' });
  assert.equal(WA.effectiveWidgetSize(st, 'medium'), 'medium');
});

test('авто-компакт: ручной размер во время игры уважается до следующего запуска', () => {
  const st = WA.createAutoCompact();
  WA.autoCompactOnLaunch(st, { enabled: true, userSize: 'medium' });
  assert.equal(WA.effectiveWidgetSize(st, 'medium'), 'compact');
  WA.autoCompactManualSize(st, { enabled: true });
  assert.equal(WA.effectiveWidgetSize(st, 'wide'), 'wide');
  WA.autoCompactOnExit(st);
  assert.equal(WA.effectiveWidgetSize(st, 'wide'), 'wide');
  // Следующий запуск игры — авто-компакт снова работает.
  WA.autoCompactOnLaunch(st, { enabled: true, userSize: 'wide' });
  assert.equal(WA.effectiveWidgetSize(st, 'wide'), 'compact');
});

test('авто-компакт: переключатель во время игры применяется сразу', () => {
  const st = WA.createAutoCompact();
  WA.autoCompactOnLaunch(st, { enabled: true, userSize: 'medium' });
  WA.autoCompactSetEnabled(st, false, 'medium');
  assert.equal(WA.effectiveWidgetSize(st, 'medium'), 'medium');
  WA.autoCompactSetEnabled(st, true, 'medium');
  assert.equal(WA.effectiveWidgetSize(st, 'medium'), 'compact');
});

// ---------- ПИИ 2.2.8: качество совета виджета и попапа ----------
function piiFacts(over) {
  return WA.adviceFacts(Object.assign({ event: { kind: 'battle' } }, over));
}
const STRONG = () =>
  piiFacts({
    lastBattle: { win: true, damage: 3252 },
    session: { battles: 2, wins: 2, winrate: 100, avgDamage: 2821 },
    career: { winrate: 61.95, avgDamage: 1538 },
    tank: { name: 'Charlemagne', tier: 8, type: 'heavyTank', avgDamage: null },
    results: [{ win: true }, { win: true }],
    knownTankNames: ['Charlemagne', 'ИС-7'],
  });

test('ПИИ сильная сессия 2/2821/100% Charlemagne VIII: цель выше темпа, не 1538', () => {
  const f = STRONG();
  assert.equal(f.strong, true);
  assert.equal(f.smallSample, true);
  assert.equal(f.targetDamage, 2950); // 2821*1.05=2962 -> 2950, выше темпа
  const text = WA.localAdvice(f);
  assert.match(text, /Сильный старт на Charlemagne \(VIII\)/);
  assert.match(text, /2 боя, винрейт 100%, ср\. урон 2[\s\u00a0]821/);
  assert.match(text, /Выборка мала/);
  assert.match(text, /Цель — 2[\s\u00a0]950/);
  assert.ok(!/1538/.test(text), text);
  assert.ok(text.length <= WA.ADVICE_MAX_CHARS && !/[*#\n]/.test(text), text);
});

test('ПИИ валидатор ловит плохой совет «не менее 1538» при темпе 2821', () => {
  const f = STRONG();
  const bad = WA.validateAdvice('Следующий бой постарайся нанести не менее 1538 урона.', f);
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /target-not-fact:1538/); // явная цель != targetDamage — точнее below-pace
  assert.equal(WA.validateAdvice('Цель на бой — 1538 урона, так держать.', f).ok, false);
  const good = WA.validateAdvice(
    'Сильный старт на Charlemagne (VIII): ср. урон 2821, выборка мала, цель — не ниже 2950.', // П28JV-KG15,
    f,
  );
  assert.equal(good.ok, true, JSON.stringify(good));
  // Выдуманный танк и generic без цифр тоже отклоняются.
  assert.equal(WA.validateAdvice('Играй на ИС-7, цель 2950.', f).ok, false);
  assert.equal(WA.validateAdvice('Продолжай в том же духе, играй лучше!', f).ok, false);
  assert.equal(WA.validateAdvice('Ты нанёс 9999 урона!', f).ok, false);
});

test('ПИИ слабая сессия: честно, конкретное действие по выживаемости, шаг-цель', () => {
  const f = piiFacts({
    lastBattle: { win: false, damage: 700 },
    session: { battles: 10, wins: 3, winrate: 30, avgDamage: 900, survival: 20, accuracy: 80 },
    career: { winrate: 61.95, avgDamage: 1841 },
    tank: { name: 'Charlemagne', tier: 8, type: 'heavyTank', avgDamage: 1900, battles: 94 },
  });
  assert.equal(f.weak, true);
  assert.equal(f.baselineKind, 'tank');
  assert.equal(f.targetDamage, 1300); // 900 + 40% разрыва до 1900 = 1300
  const text = WA.localAdvice(f);
  assert.match(
    text,
    /Сессия проседает на Charlemagne \(VIII\): ср\. урон 900, среднее танка 1[\s\u00a0]900/,
  );
  assert.match(text, /Не выезжай первым \(выживаемость 20%\)/);
  assert.match(text, /Цель — 1[\s\u00a0]300/);
  assert.ok(text.length <= WA.ADVICE_MAX_CHARS, text);
});

test('ПИИ слабая точность и танк без среднего: база — карьера, среднее танка не выдумано', () => {
  const acc = piiFacts({
    lastBattle: { win: false, damage: 700 },
    session: { battles: 10, wins: 4, winrate: 40, avgDamage: 1000, survival: 50, accuracy: 55 },
    career: { avgDamage: 1841 },
  });
  assert.match(WA.localAdvice(acc), /Целься дольше, не стреляй на ходу \(точность 55%\)/);
  const noAvg = piiFacts({
    lastBattle: { win: false, damage: 1200 },
    session: { battles: 6, wins: 3, winrate: 50, avgDamage: 1500 },
    career: { avgDamage: 1841 },
    tank: { name: 'Type 59', tier: 8, type: 'mediumTank', avgDamage: null },
  });
  assert.equal(noAvg.baselineKind, 'career');
  assert.match(WA.localAdvice(noAvg), /среднее карьеры 1[\s\u00a0]841/);
  assert.match(WA.localAdvice(noAvg), /Вторая линия, меняй фланг после выстрела/);
  assert.match(WA.advicePromptText(noAvg), /среднего урона на танке нет/);
});

test('ПИИ мало боёв и нет сессии: оговорка выборки, без выдуманных цифр', () => {
  const small = piiFacts({
    lastBattle: { win: true, damage: 1800 },
    session: { battles: 1, wins: 1, winrate: 100, avgDamage: 1800 },
    career: { avgDamage: 1841 },
  });
  assert.equal(small.smallSample, true);
  assert.match(WA.localAdvice(small), /Выборка мала, выводы осторожные/);
  const none = piiFacts({
    lastBattle: { win: true, damage: null },
    session: { battles: 0 },
    career: { avgDamage: 1841 },
    tank: { name: 'ИС-7', tier: 10, type: 'heavyTank' },
  });
  assert.match(
    WA.localAdvice(none),
    /Сессии пока нет\. Цель на первый бой — не ниже 1[\s\u00a0]850 урона на ИС-7 \(X\)/,
  );
  const empty = piiFacts({ lastBattle: {}, session: { battles: 0 }, career: {} });
  assert.equal(empty.targetDamage, null);
  assert.ok(!/\d/.test(WA.localAdvice(empty)), WA.localAdvice(empty));
});

test('ПИИ промпт шлюза/ключей: сессия, танк, уровень, запрет цели ниже темпа', () => {
  const text = WA.advicePromptText(STRONG());
  assert.match(text, /Танк: Charlemagne, уровень 8/);
  assert.match(text, /Сессия: боёв 2, побед 2, винрейт 100%, средний урон 2[\s\u00a0]821/);
  assert.match(text, /СИЛЬНАЯ сессия/);
  assert.match(text, /цель ниже темпа 2[\s\u00a0]821 ЗАПРЕЩЕНА/);
  assert.match(text, /Выборка мала \(2 боя\)/);
  assert.match(text, /Цель по урону на следующий бой: 2[\s\u00a0]950/);
  assert.match(text, /Побед подряд: 2/);
});

test('ПИИ resolveTankContext: единственный танк сессии, несколько — честно неизвестно', () => {
  const rows = [
    { name: 'Charlemagne', tankId: 59537, battles: 2, avgDamage: 2821, tier: 8, type: 'heavyTank' },
  ];
  const top = [
    {
      tankId: 59537,
      name: 'Charlemagne',
      tier: 8,
      type: 'heavyTank',
      avgDamage: 1900,
      battles: 94,
      winrate: 55,
    },
  ];
  const one = WA.resolveTankContext({
    lastBattle: { win: true },
    sessionRows: rows,
    topTanks: top,
    metaOf: () => null,
  });
  assert.equal(one.name, 'Charlemagne');
  assert.equal(one.avgDamage, 1900);
  assert.equal(one.tier, 8);
  const many = WA.resolveTankContext({
    lastBattle: { win: true },
    sessionRows: rows.concat([{ name: 'ИС-7', tankId: 7169, battles: 3 }]),
    topTanks: top,
    metaOf: () => null,
  });
  assert.equal(many, null);
  const explicit = WA.resolveTankContext({
    lastBattle: { tank: 'ИС-7', tankId: 7169 },
    sessionRows: rows,
    topTanks: top,
    metaOf: () => ({ name: 'ИС-7', tier: 10, type: 'heavyTank' }),
  });
  assert.equal(explicit.name, 'ИС-7');
  assert.equal(explicit.avgDamage, null); // нет в topTanks — не выдумываем
});

test('ПИИ targetFor на известных значениях', () => {
  assert.equal(WA.targetFor(2821, 1538, true, false), 2950);
  assert.equal(WA.targetFor(900, 1900, false, true), 1300);
  assert.equal(WA.targetFor(1800, 1841, false, false), 1850);
  assert.equal(WA.targetFor(2000, null, false, false), 2100);
  assert.equal(WA.targetFor(null, 1841, false, false), 1850);
  assert.equal(WA.targetFor(null, null, false, false), null);
});
