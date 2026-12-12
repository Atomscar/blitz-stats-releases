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
const hist = (spec) => spec.map((s, i) => ({
  at: at(i + 1), battles: 1, damage: s[1], wins: s[0] ? 1 : 0, source: 'api',
}));

test('sessionResults: история сессии, агрегаты и бои до сессии отрезаны', () => {
  const h = hist([[true, 2000], [false, 900], [false, 800]]);
  h.push({ at: at(9), battles: 3, damage: 5000, wins: 2, source: 'api' });
  h.unshift({ at: new Date(T0 - 3600000).toISOString(), battles: 1, damage: 3000, wins: 0, source: 'api' });
  const r = WA.sessionResults([], h, new Date(T0).toISOString());
  assert.deepEqual(r.map((x) => x.win), [true, false, false]);
  assert.deepEqual(r.map((x) => x.damage), [2000, 900, 800]);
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
  const two = WA.sessionResults([], hist([[true, 1], [false, 1], [false, 1]]), null);
  assert.equal(WA.tiltState(two).active, false);
  const three = WA.sessionResults([], hist([[true, 1], [false, 1], [false, 1], [false, 1]]), null);
  const t = WA.tiltState(three);
  assert.equal(t.active, true);
  assert.equal(t.losses, 3);
  const reset = WA.sessionResults([], hist([[false, 1], [false, 1], [false, 1], [true, 1]]), null);
  assert.equal(WA.tiltState(reset).active, false);
  assert.equal(WA.tiltState([]).active, false);
});

test('событие совета: рекорд > тильт > бой; агрегат события не рождает', () => {
  const results = WA.sessionResults([], hist([[true, 2000], [true, 2100], [true, 3200]]), null);
  const ev = WA.adviceEvent({ lastBattle: { id: 3, battles: 1, win: true, damage: 3200 }, results });
  assert.equal(ev.kind, 'record');
  assert.equal(ev.prevRecord, 2100);
  const tiltResults = WA.sessionResults([], hist([[false, 500], [false, 600], [false, 700]]), null);
  assert.equal(WA.adviceEvent({ lastBattle: { id: 4, battles: 1, win: false, damage: 700 }, results: tiltResults }).kind, 'tilt');
  assert.equal(WA.adviceEvent({ lastBattle: { id: 5, battles: 3, win: null, damage: null }, results }), null);
  // Первый бой сессии — не «рекорд».
  const first = WA.sessionResults([], hist([[true, 5000]]), null);
  assert.equal(WA.adviceEvent({ lastBattle: { id: 6, battles: 1, win: true, damage: 5000 }, results: first }).kind, 'battle');
});

function factsFor(kind) {
  const results = kind === 'tilt'
    ? WA.sessionResults([], hist([[false, 500], [false, 600], [false, 700]]), null)
    : WA.sessionResults([], hist([[true, 2000], [false, 900], [true, 2500]]), null);
  const lb = kind === 'tilt'
    ? { id: 1, battles: 1, win: false, damage: 700 }
    : { id: 2, battles: 1, win: true, damage: 2500 };
  const ev = WA.adviceEvent({ lastBattle: lb, results });
  return WA.adviceFacts({
    event: ev, lastBattle: lb,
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
  assert.match(WA.localAdvice(factsFor('battle')), /2500/);
  assert.match(WA.localAdvice(factsFor('battle')), /1841/);
});

test('валидация совета шлюза: валидный проходит, выдуманные цифры отклоняются', () => {
  const facts = factsFor('battle');
  const good = WA.validateAdvice('Победа с 2 500 урона при среднем 1841 — держи темп, цель не ниже 1841.', facts);
  assert.equal(good.ok, true, JSON.stringify(good));
  const pct = WA.validateAdvice('Винрейт сессии 66,67% выше карьеры 61,95% — продолжай так же.', facts);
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
