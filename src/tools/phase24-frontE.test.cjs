// phase24-frontE.test.cjs — ремонт DH1414-IG (фаза 24, фронт E), exe.
// IG01 P0: ремонтные комментарии проглатывали код после себя на той же
// строке, главный inline-скрипт не парсился. Гейт класса (useful №1270):
// vm.Script по ВСЕМ inline-скриптам всех html рендерера, не только
// первому/главному. Seeded negative: подсаженное проглатывание обязано
// отклоняться тем же детектором.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const renderer = path.join(__dirname, '..', 'renderer');
const html = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8');
const TF = require('../renderer/tank-filter229.js');

function inlineScripts(src) {
  // П29OX07fix: тип — белым списком JS (JSON-LD/importmap — не код и не
  // должны ни ложно краснеть, ни прятать настоящий inline); module идёт
  // в vm.Script и при import/export краснеет громко, а не пропускается.
  return [...src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter((m) => {
      if (/\bsrc\s*=/.test(m[1]) || !m[2].trim()) return false;
      const type = ((m[1].match(/\btype\s*=\s*["']([^"']+)["']/i) || [])[1] || '').toLowerCase();
      return (
        !type ||
        ['module', 'text/javascript', 'application/javascript', 'text/ecmascript'].includes(type)
      );
    })
    .map((m) => m[2]);
}

test('IG01: все inline-скрипты всех html рендерера парсятся (vm.Script)', () => {
  const files = fs.readdirSync(renderer).filter((f) => f.endsWith('.html'));
  assert.ok(files.includes('index.html') && files.includes('toast.html'));
  for (const f of files) {
    const src = fs.readFileSync(path.join(renderer, f), 'utf8');
    for (const code of inlineScripts(src)) {
      assert.doesNotThrow(() => new vm.Script(code), f + ': inline-скрипт парсится');
    }
  }
  // Seeded negative: комментарий, проглотивший закрытие, детектор видит.
  assert.throws(() => new vm.Script('function f(){ return 1; // метка } \n f();'));
  assert.throws(() => new vm.Script('try { x(); } catch (e) { // метка y(); }'));
  // П29OX07fix seeded: точная форма разрыва OX07 — незакрытый else if
  // обработчика стрелок (лишний '});' вместо '} } });') обязан краснеть.
  assert.throws(
    () =>
      new vm.Script(
        "sm.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ go(); } else if(['ArrowDown'].includes(e.key)){ const next=rows[0]; if(next){ next.focus(); } }); });",
      ),
  );
  assert.doesNotThrow(
    () =>
      new vm.Script(
        "sm.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ go(); } else if(['ArrowDown'].includes(e.key)){ const next=rows[0]; if(next){ next.focus(); } } });",
      ),
  );
});

test('IG01: сводка знаков и load не внутри комментария', () => {
  assert.doesNotMatch(html, /\/\/[^\n]*if \(Number\.isInteger\(v\)[^\n]*counts\[v\]/);
  assert.match(html, /if\(doFlash\) flashKpi\(prevKpi\); applyBgFx\(\);/);
  assert.match(html, /function renderDirect\(\)\{[^}]*lastRenderedStateSig = stateSig\(S\); \}/);
});

test('IG02: закрытие карточки по оверлею делегировано, прокрутка сохраняется', () => {
  const open = html.slice(
    html.indexOf('async function openTankCard'),
    html.indexOf('function refreshTankCard'),
  );
  assert.doesNotMatch(open, /wn-overlay'\)\.addEventListener/);
  assert.match(
    html,
    /__cardOk\) \{ closeTankCard\(\); return; \}/, // Ф31: жест down+up на фоне
  );
  const refresh = html.slice(
    html.indexOf('function refreshTankCard'),
    html.indexOf('function closeTankCard'),
  );
  assert.match(refresh, /modalScroll/);
  assert.match(refresh, /modalEl2\.scrollTop = modalScroll/);
});

test('IG03: неизвестный класс канонизируется по регистру, как нация', () => {
  assert.deepEqual(TF.normalizeFilter({ types: ['SPG', 'spg', ' Spg '] }).types, ['spg']);
  assert.equal(TF.matches({ type: 'SPG', tier: 10 }, { types: ['spg'] }), true);
  assert.equal(TF.matches({ type: 'spg', tier: 10 }, { types: ['SPG'] }), true);
  // Известные классы канон не теряют; свежий фильтр пуст.
  assert.deepEqual(TF.normalizeFilter({ types: ['at-spg', 'HeavyTank'] }).types, [
    'AT-SPG',
    'heavyTank',
  ]);
  assert.equal(TF.isActive(TF.emptyFilter()), false);
  // Seeded negative: призрак регистра не возвращается.
  assert.notEqual(TF.normalizeFilter({ types: ['SPG', 'spg'] }).types.length, 2);
});

// Фаза 24, фронт N (P0): класс «метка проглотила код» повторился после
// фронта J — гейт покраснел Unexpected end of input в обоих деревьях.
// Правило класса: ремонтная метка — только в конце строки; код после
// метки на той же строке запрещён (он внутри комментария и не работает,
// а закрывающая скобка там ломает баланс). Детектор ищет в комментарии
// с меткой исполняемый хвост и лишнюю закрывающую скобку без открывающей.
const MARKER230 =
  /\/\/\s*(?:DH\d{4}-[A-Z]{2}\d{2}|П\d+[A-ZА-Я0-9]*-[A-Z]{2}\d{2}|[A-Z]{2}\d{2}\b|buyer-audit\d*)/;
// П28LL28-LO01/LO02: формы «метка, затем присваивание» и «метка { if» —
// тот же класс; комментарий ищется по самой метке, не по первому // (URL).
const SWALLOWED230 =
  /;\s*(?:return|if|for|while|else|const|let|var|throw)\b|;\s*[A-Za-z_$][\w$.]*\s*\(|;\s*}|}\s*else\b|\)\s*;\s*[A-Za-z_$][\w$.]*\s*\(|\{\s*(?:if|return|for|while)\b|\b[A-Za-z_$][\w$.]*\s*=\s*\(/;
function markerSwallows(code) {
  const hits = [];
  code.split('\n').forEach((line, i) => {
    const marker = line.match(MARKER230);
    if (!marker) return;
    const comment = line.slice(marker.index + 2);
    const open = (comment.match(/\{/g) || []).length;
    const close = (comment.match(/\}/g) || []).length;
    if (SWALLOWED230.test(comment) || close > open) hits.push(i + 1);
  });
  return hits;
}
function htmlFilesRecursive(dir, out) {
  const acc = out || [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.obf')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) htmlFilesRecursive(p, acc);
    else if (e.name.endsWith('.html')) acc.push(p);
  }
  return acc;
}

test('IG01 класс (фронт N): метки только в конце строки, все html дерева', () => {
  const files = htmlFilesRecursive(path.join(__dirname, '..'));
  assert.ok(files.length >= 2, 'html дерева найдены');
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const code of inlineScripts(src)) {
      // Сначала метки: их строки называют причину, vm.Script — следствие.
      assert.deepEqual(markerSwallows(code), [], f + ': метка не проглотила код');
      assert.doesNotThrow(() => new vm.Script(code), f + ': inline-скрипт парсится');
    }
  }
  // Seeded negative: проглоченный код и лишняя скобка ловятся, честная
  // метка в конце строки и описание формы объекта не метятся.
  assert.equal(markerSwallows('x(); // IG01 ремонт; renderAll(); }').length, 1);
  assert.equal(markerSwallows('function f(){ return 1; // DH1414-IG01 метка }').length, 1);
  assert.equal(markerSwallows('if(a){ b(); // П24N-IG01 хвост; } else { c(); }').length, 1);
  assert.equal(markerSwallows('const x = 1; // DH1414-IG01 честная метка').length, 0);
  assert.equal(markerSwallows('let x = null; // DH0929-DQ09 {players, region}').length, 0);
  // Фаза 24, фронт R (P0): повтор класса от параллельной записи JC —
  // точные формы DH1519-JC05, сломавшие оба index.html 14 Dec 2026.
  assert.equal(markerSwallows('if(a){ b.onkeydown=(e)=>{ c(); }; // DH1519-JC05 }').length, 1);
  assert.equal(
    markerSwallows(
      'x.addEventListener("keydown",(e)=>{ if(e.repeat) return; // DH1519-JC05 e.preventDefault(); go(); });',
    ).length,
    1,
  );
  assert.equal(
    markerSwallows(
      'document.addEventListener("keydown",(e)=>{ const el=f(); // DH1519-JC05 if(!el) return; go(el); });',
    ).length,
    1,
  );
  // Восстановленные формы: код перед меткой, метка в конце строки.
  assert.equal(markerSwallows('if(a){ b.onkeydown=(e)=>{ c(); }; } // DH1519-JC05').length, 0);
  assert.equal(
    markerSwallows(
      'x.addEventListener("keydown",(e)=>{ if(e.repeat) return; e.preventDefault(); go(); }); // DH1519-JC05',
    ).length,
    0,
  );
  // П28LL28-LO01/LO02: точные формы повтора 15 Dec 2026 и честный URL.
  assert.equal(
    markerSwallows('f=(r)=>{ g(r); // П28LA28-LG05 подпись sig = (sig*33+(r.battles||0))|0; };')
      .length,
    1,
  );
  assert.equal(
    markerSwallows('h=(e)=>{ if(e.key===1) // П28KZ28-LC04 { e.preventDefault(); go(); } };')
      .length,
    1,
  );
  assert.equal(
    markerSwallows('a.onclick=()=>go("https://example.test/x"); // П27IH-YX04 клик копирует')
      .length,
    0,
  );
});
