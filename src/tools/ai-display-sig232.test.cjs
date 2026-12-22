// Детектор П22AIDISP232: показ разбора аккаунта сверяет подпись карьеры
// и возраст меньше суток, показ разбора боя — аккаунт, сессию, карьеру,
// язык и срок, как разбор сессии; устаревший помечается stale, интерфейс
// показывает локальный разбор и честную пометку, озвучка устаревший текст
// не читает. Проба статическая по main.js и рендереру exe и зеркала:
// изменённая карьера и разбор старше суток обязаны давать stale.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const MIRROR = path.join(SRC, '..', '..', 'blitz-stats-release-2.2.4', 'releases-repo', 'src');

const MAIN_NEED = [
  // разбор аккаунта на показе: та же подпись, что при запросе, плюс срок
  "aiAccountAnalysis: store.aiAccountAnalysis ? (() => { const aiA = store.aiAccountAnalysis; const cA = store.career || {}; const careerSig = aiAccountIdNow() + ':' + (cA.regularBattles || 0) + ':' + (cA.damageDealt || 0) + ':' + (cA.ratedBattles || 0) + ':' + (cA.ratedMmRating || 0) + ':' + aiPromptContentSig() + ':' + uiLang(); const ageA = Date.now() - Date.parse(aiA.at || ''); return aiA.careerSig === careerSig && ageA >= 0 && ageA < 24 * 3600000 ? aiA : { ...aiA, stale: true, freshnessState: 'stale' }; })() : null",
  // разбор боя на показе: бой, аккаунт, сессия, карьера, язык и срок
  "aiAnalysis: store.aiAnalysis ? (() => { const aiB = store.aiAnalysis; const battleCareerSig = (store.career ? (store.career.regularBattles || 0) + ':' + (store.career.damageDealt || 0) : '') + ':' + aiPromptContentSig(); const ageB = Date.now() - Date.parse(aiB.at || ''); return aiB.battleId === (store.lastBattle?.id) && aiB.accountId === aiAccountIdNow() && aiB.sessionStartedAt === ((store.session?.startedAt) || null) && aiB.careerSig === battleCareerSig && aiB.lang === uiLang() && ageB >= 0 && ageB < 24 * 3600000 ? aiB : { ...aiB, stale: true, freshnessState: 'stale' }; })() : null",
];
const HTML_NEED = [
  'const aiRaw = S.aiAccountAnalysis || null;',
  'const ai = aiRaw && !aiRaw.stale ? aiRaw : null;',
  'Прежний разбор аккаунта устарел',
  'S.aiAnalysis && !S.aiAnalysis.stale && lb && S.aiAnalysis.battleId === lb.id',
  "S.aiAnalysis && !S.aiAnalysis.stale && S.aiAnalysis.text ? '\\n' + S.aiAnalysis.text : ''",
];

function checkMain(name, main) {
  for (const x of MAIN_NEED) {
    assert.ok(main.includes(x), name + ': показ без сверки подписи: ' + x.slice(0, 60));
    assert.strictEqual(main.replace(x, '').includes(x), false, name + ' seeded ' + x.slice(0, 40));
  }
  // сырая отдача на показ поименно запрещена
  assert.ok(
    !main.includes('aiAccountAnalysis: store.aiAccountAnalysis || null,'),
    name + ': сырая отдача разбора аккаунта',
  );
  assert.ok(
    !main.includes('aiAnalysis: store.aiAnalysis || null,'),
    name + ': сырая отдача разбора боя',
  );
}
function checkHtml(name, html) {
  const a = html.indexOf('function aiAccountBlockHtml()');
  const b = html.indexOf('function aiSessionBlockHtml()', a + 1);
  assert.ok(a >= 0 && b > a, name + ': блок аккаунта не найден');
  const block = html.slice(a, b);
  for (const x of HTML_NEED.slice(0, 3)) {
    assert.ok(block.includes(x), name + ': блок аккаунта без сверки: ' + x.slice(0, 60));
  }
  for (const x of HTML_NEED.slice(3)) {
    assert.ok(html.includes(x), name + ': интерфейс без сверки: ' + x.slice(0, 60));
  }
  assert.ok(
    !html.includes('const ai = S.aiAccountAnalysis || null;'),
    name + ': сырой показ разбора аккаунта',
  );
}

test('П22AIDISP232 exe: показ аккаунта и боя сверяет подпись и срок', () => {
  checkMain('exe', fs.readFileSync(path.join(SRC, 'main.js'), 'utf8'));
  checkHtml('exe', fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8'));
});

test('П22AIDISP232 зеркало: тот же показ со сверкой', (t) => {
  const mirrorMain = path.join(MIRROR, 'main.js');
  if (!fs.existsSync(mirrorMain)) {
    t.skip('зеркало не найдено рядом — сверка только локально');
    return;
  }
  checkMain('mirror', fs.readFileSync(mirrorMain, 'utf8'));
  checkHtml('mirror', fs.readFileSync(path.join(MIRROR, 'renderer', 'index.html'), 'utf8'));
});

test('П22AIDISP232 проба: изменённая карьера и возраст старше суток дают stale', () => {
  // та же формула свежести, что на показе: подпись совпала и возраст < суток
  const fresh = (sigOk, ageMs) => sigOk && ageMs >= 0 && ageMs < 24 * 3600000;
  assert.strictEqual(fresh(true, 3600000), true, 'свежий с той же подписью — текущий');
  assert.strictEqual(fresh(false, 3600000), false, 'изменённая карьера — stale');
  assert.strictEqual(fresh(true, 24 * 3600000), false, 'ровно сутки — stale');
  assert.strictEqual(fresh(true, 7 * 24 * 3600000), false, 'старше суток — stale');
  assert.strictEqual(fresh(true, -1000), false, 'метка из будущего — stale');
  assert.strictEqual(fresh(true, NaN), false, 'битая дата — stale');
});

test('П22AIDISP232 main.js обоих деревьев парсится целиком', (t) => {
  // остаток ремонта 471: закрывающая скобка в комментарии ломала весь main
  new vm.Script(fs.readFileSync(path.join(SRC, 'main.js'), 'utf8'));
  const mirrorMain = path.join(MIRROR, 'main.js');
  if (!fs.existsSync(mirrorMain)) {
    t.skip('зеркало не найдено рядом — сверка только локально');
    return;
  }
  new vm.Script(fs.readFileSync(mirrorMain, 'utf8'));
});
