// Фаза 25, фронт CB: DH2044 OJ/OK/OL (26 дефектов).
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
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));
const exeMain = read(path.join(SRC, 'main.js'));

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

test('OJ01–OJ05 честные факты не теряются, чужие сверяются со своим полем', () => {
  const F = require(path.join(SRC, 'advice-facts230.js'));
  const honest = F.coherentFacts({
    sessionBattles: 8,
    sessionWins: 5,
    sessionAvgDamage: 1500,
    sessionDamageTotal: 12000,
    lastDamage: 2100,
    pace: 2100,
    paceKind: 'lastBattle',
    baseline: 1400,
    baselineKind: 'career',
    careerAvgDamage: 1400,
    careerBattles: 20000,
    tankBattles: 300,
    tankAvgDamage: 1600,
    strong: true,
  });
  assert.strictEqual(honest.pace, 2100);
  assert.strictEqual(honest.sessionDamageTotal, 12000);
  assert.strictEqual(honest.careerBattles, 20000);
  assert.strictEqual(honest.lastDamage, 2100);
  assert.strictEqual(honest.strong, true);
  const swapped = F.coherentFacts({
    sessionBattles: 8,
    sessionWins: 5,
    sessionAvgDamage: 1500,
    baseline: 900,
    baselineKind: 'career',
    careerAvgDamage: 1400,
    strong: true,
  });
  assert.strictEqual(swapped.baseline, 1400);
});

test('OJ06–OJ09 честные ярлыки, ничьи, разрыв и доли проходят', () => {
  const Q = require(path.join(SRC, 'advice-quality.js'));
  const facts = Q.adviceFacts({
    session: { battles: 12, wins: 7, draws: 1, avgDamage: 2100, survival: 50, accuracy: 75 },
    career: { winrate: 58, avgDamage: 1700, regularBattles: 25000 },
    lastBattle: { win: true, damage: 2600 },
    results: [{ win: true }],
  });
  assert.strictEqual(
    Q.validateAdvice('Карьера: 25000 боёв, винрейт 58%, средний урон 1700.', facts).ok,
    true,
  );
  assert.strictEqual(
    Q.validateAdvice('Сессия: 12 боёв, 7 побед, 1 ничья, средний урон 2100.', facts).ok,
    true,
  );
  assert.strictEqual(Q.validateAdvice('Сессия: 25000 боёв, средний урон 2100.', facts).ok, false);
  const f2 = Q.adviceFacts({
    session: { battles: 10, wins: 4, avgDamage: 900 },
    career: { winrate: 55, avgDamage: 1800, regularBattles: 9000 },
    lastBattle: { win: false, damage: 900 },
    results: [{ win: false }],
  });
  assert.strictEqual(
    Q.validateAdvice('Средний урон сессии 900 составляет половину карьеры 1800.', f2).ok,
    true,
  );
  assert.strictEqual(
    Q.validateAdvice('До карьерного среднего не хватает 900 урона: сессия 900, карьера 1800.', f2)
      .ok,
    true,
  );
  assert.strictEqual(
    Q.validateAdvice('Сессия: средний урон 900, карьера 1800.', f2).ok, // Ф31: сущность из фактов
    true,
  );
});

test('OJ10/OJ11 честная строка фактов и обычный порядок боёв целы', () => {
  const G = require(path.join(SRC, 'ai-grounding230.js'));
  const line = G.factLine({
    careerTotal: 200,
    careerRegular: 180,
    careerWins: 110,
    sessionBattles: 10,
    sessionWins: 6,
    sessionLosses: 3,
    sessionDamage: 15000,
    sessionAvgDamage: 1500,
    sessionWinrate: 60,
    lastWin: true,
    lastDamage: 2100,
  });
  assert.ok(line.includes('сессия_побед=6') && line.includes('сессия_поражений=3'));
  assert.ok(line.includes('сессия_средний_урон=1500') && line.includes('последний_бой_урон=2100'));
  const A = require(path.join(SRC, 'ai-max230.js'));
  const w = A.createSessionWatcher({ cooldownMs: 0 });
  w.observe({ id: 41, win: false });
  w.observe({ id: 42, win: false });
  const ev = w.observe({ id: 43, win: false });
  assert.ok(ev.some((e) => e.kind === 'tilt'));
  assert.deepStrictEqual(w.observe({ id: 40, win: false }), []);
});

test('OK класс: шаг 1, aria горячих клавиш, label for, прокрутка, подтверждения', () => {
  const panel = read(path.join(SRC, 'renderer', 'widget-panel230.js'));
  assert.ok(/wSet(?:Stats)?Opacity"[^>]*step="0\.01"/.test(panel + webIndex)); // Ф31: точный шаг
  assert.ok(panel.includes('step="1"') && webIndex.includes('step="1"'));
  for (const label of ['Сбросить горячую клавишу виджета', 'Выключить горячую клавишу выхода']) {
    assert.ok(exeIndex.includes('aria-label="' + label), label);
  }
  const orphans = (s) =>
    [...s.matchAll(/<label\b([^>]*)>(.*?)<\/label>/gs)].filter(
      (m) => !m[1].includes('for=') && !m[2].includes('<input') && !m[2].includes('<select'),
    ).length;
  assert.strictEqual(orphans(exeIndex), 0);
  assert.strictEqual(orphans(webIndex), 0);
  assert.strictEqual(orphans('<label class="hint">Группа</label>'), 1); // seeded
  assert.ok(exeIndex.includes("'.w-settings,.w-tanks,.w-menu,"));
  assert.ok(webIndex.includes("'.w-settings,.w-tanks,.w-menu,"));
  assert.ok(exeIndex.includes("askDestructive('reset-vehicle-columns')"));
  assert.ok(webIndex.includes("askDestructive('Сбросить парную сессию?")); // Ф31: общий диалог
  assert.ok(webIndex.includes('Сбросить колонки техники'));
  assert.ok(!/renderDeferredAt > 30000\) return false/.test(exeIndex + webIndex));
});

test('OL класс: ключи регион|язык, дедлайн 60 с, джиттер, нормализация дедупа', () => {
  for (const src of [webBlitz, exeMain]) {
    assert.ok(src.includes('achMetaInFlightMap'));
    assert.match(src, /region \+ '\|' \+ wg(Api)?Language\(\)/); // web: wgApiLanguage, exe: wgLanguage
    assert.ok(src.includes('encycloInfoInFlightMap'));
    assert.ok(/Object\.keys\(meta\)\.length/.test(src));
    assert.ok(/Object\.keys\(secs\)\.length|bsWk\(secs\)\.length/.test(src));
  }
  assert.ok(webBlitz.includes('MANUAL_REFRESH_DEADLINE_MS = 60000'));
  assert.ok(webBlitz.includes('gatePauseMs + jitterMs'));
  assert.ok(webBlitz.includes('function inflightKeyWeb(url)'));
  assert.ok(!webBlitz.includes('if (externalSignal) return fetchJsonOnce'));
  // Seeded: старый единственный слот детектором виден.
  assert.ok(/let achMetaInFlight = null/.test('let achMetaInFlight = null;'));
  assert.ok(!/let achMetaInFlight = null/.test(webBlitz + exeMain));
});
