// Фаза 25, фронт BV: DH0809-BN + DH0926-DO/DP.
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть детекторами.
// Parse-гейт inline-скриптов обязателен (escape фронта BP, урок BT).
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const MC = require(path.join(SRC, 'main-core230.js'));
const read = (p) => fs.readFileSync(p, 'utf8');
const exeIndex = read(path.join(SRC, 'renderer', 'index.html'));
const webIndex = test.readNeighbour(path.join(WEB, 'index.html'));
const webJs = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

function inlineScripts(html) {
  return [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
}
function inlineParses(html) {
  return inlineScripts(html).every((s) => {
    try {
      new vm.Script(s);
      return true;
    } catch {
      return false;
    }
  });
}
// Класс BN02/DO: aria-disabled без стража клик не останавливает.
const guarded = (h) =>
  /disabled\s*=\s*true/.test(h) ||
  (/setAriaDisabled\([^,]+,\s*true\)/.test(h) && (/isAriaDisabled\(/.test(h) || /Busy/.test(h)));

test('свежий store: дефолты целы без переключателей', () => {
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.theme, 'emblem');
  assert.strictEqual(fresh.settings.language, 'ru');
  assert.strictEqual(fresh.aiCoach ?? null, null);
});

test('parse-гейт: inline exe+web парсится, seeded комментарий-грабли виден', () => {
  assert.ok(inlineScripts(exeIndex).length > 0 && inlineScripts(webIndex).length > 0);
  assert.strictEqual(inlineParses(exeIndex), true);
  assert.strictEqual(inlineParses(webIndex), true);
  const mutant = '<script>function f(){ if (x) { g(); // комм } }; }</script>';
  assert.strictEqual(inlineParses(mutant), false);
});

test('BN02/DO класс: страж у AI-кнопок exe и сравнения танков exe+web', () => {
  for (const [html, el] of [
    [exeIndex, 'bacc'],
    [exeIndex, 'bses'],
    [exeIndex, 'bct'],
    [exeIndex, 'bao'],
    [webIndex, 'bctW'],
  ]) {
    const i = html.indexOf('onclick=async()=>{ if (isAriaDisabled(' + el + ')) return;');
    assert.ok(i > 0, el + ' без стража');
    assert.ok(guarded(html.slice(i, i + 900)), el);
  }
  // Seeded: тот же обработчик без стража детектор отвергает.
  const noGuard = 'b.onclick=async()=>{ setAriaDisabled(b, true); try{ await x(); }catch(e){} };';
  assert.strictEqual(guarded(noGuard), false);
  const withGuard =
    'b.onclick=async()=>{ if (isAriaDisabled(b)) return; setAriaDisabled(b, true); try{ await x(); }catch(e){} };';
  assert.strictEqual(guarded(withGuard), true);
});

test('BN01 коуч: выражение UI показывает ai раньше text на чужих входах', () => {
  const i = webIndex.indexOf('const aiHtml = S.aiCoach');
  const expr = (webIndex.slice(i, i + 700).match(/esc\((S\.aiCoach\.[^)]*)\)/) || [])[1]; // ПAG234 ветка устаревшего совета перед показом
  assert.ok(expr);
  const show = (coach) => Function('S', 'return String(' + expr + ')')({ aiCoach: coach });
  assert.strictEqual(show({ ai: 'A', text: 'T' }), 'A');
  assert.strictEqual(show({ text: 'T' }), 'T');
  assert.strictEqual(show({}), '');
});

test('BN07/BN05 web: resetSession чистит AI, подпись между блоками', () => {
  const reset = webJs.slice(webJs.indexOf('function resetSession()'));
  assert.ok(/store\.aiAnalysis = null/.test(reset.slice(0, 4000))); // Ф31: функция выросла
  assert.ok(/store\.aiCoach = null/.test(reset.slice(0, 4000)));
  assert.ok(/careerSigNowBetween !== careerSig/.test(webJs));
  assert.ok(/deadlineMs = bsWd\(\) \+ 90000/.test(webJs));
});

test('DP05/DP11 web: модалки — один скроллер, тултип прячется при прокрутке', () => {
  assert.ok(/\.cmdk-modal\{[^}]*max-height:[^}]*overflow-y:auto/.test(webIndex));
  assert.ok(/\.wn-modal\{[^}]*max-height:[^}]*overflow:auto/.test(webIndex));
  assert.ok(
    /document\.addEventListener\('scroll', \(e\)=>\{ if\(e\.target === tipEl\) return;/.test(
      // Ф31: фокус переживает
      webIndex,
    ),
  );
});
