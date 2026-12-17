// dom-css-mutator230.cjs — ПФАЗЗ4-230 (2.3.0): DOM/CSS-мутаторы
// поверх buyer-audit инвариантов. Оракул статических инвариантов
// разметки (дубли id, битые aria-ссылки, label[for] в никуда,
// javascript: href, незакрытые CSS-скобки, var() без определения)
// должен ловить каждую мутацию; немутированный renderer — baseline
// (число нарушений фиксируется тестом, рост = регрессия, baseline
// молча не поднимается). Gremlins.js — ночной прогон в реальном
// браузере: tools/gremlins230.js + workflow fuzz-nightly230.yml.
'use strict';

function auditHtml(rawHtml) {
  // JS-шаблоны внутри <script> — не DOM: id="${...}" и повторяющиеся
  // шаблонные строки не дубли разметки.
  const html = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const bad = [];
  const ids = new Map();
  for (const m of html.matchAll(/\bid\s*=\s*"([^"]+)"/g)) {
    ids.set(m[1], (ids.get(m[1]) || 0) + 1);
  }
  for (const [id, count] of ids) if (count > 1) bad.push('duplicate-id:' + id);
  for (const m of html.matchAll(/\baria-(?:labelledby|describedby|controls)\s*=\s*"([^"]+)"/g)) {
    for (const ref of m[1].split(/\s+/).filter(Boolean)) {
      if (!ids.has(ref)) bad.push('broken-aria-ref:' + ref);
    }
  }
  for (const m of html.matchAll(/<label[^>]*\bfor\s*=\s*"([^"]+)"/g)) {
    if (!ids.has(m[1])) bad.push('broken-label-for:' + m[1]);
  }
  if (/href\s*=\s*"\s*javascript:/i.test(html)) bad.push('javascript-href');
  return bad;
}

function auditCss(css) {
  const bad = [];
  let depth = 0;
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (depth < 0) {
      bad.push('css-unbalanced-braces');
      return bad;
    }
  }
  if (depth !== 0) bad.push('css-unbalanced-braces');
  const defined = new Set([...css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]));
  for (const m of css.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*\)/g)) {
    if (!defined.has(m[1])) bad.push('css-var-undefined:' + m[1]);
  }
  return [...new Set(bad)];
}

// Мутации: каждая обязана быть поймана оракулом (mutation score 100%).
const HTML_MUTATIONS = [
  {
    name: 'duplicate-id',
    apply: (html) => html.replace(/(\bid\s*=\s*"[^"]+")/, '$1 $1'),
  },
  {
    name: 'broken-aria-ref',
    apply: (html) =>
      html.includes('aria-labelledby')
        ? html.replace(/aria-labelledby\s*=\s*"[^"]*"/, 'aria-labelledby="mutant-missing-id"')
        : html.replace(/<button/, '<button aria-labelledby="mutant-missing-id"'),
  },
  {
    name: 'broken-label-for',
    apply: (html) => html.replace(/<\/body>/, '<label for="mutant-missing-id">x</label></body>'),
  },
  {
    name: 'javascript-href',
    apply: (html) => html.replace(/<\/body>/, '<a href="javascript:void(0)">x</a></body>'),
  },
];

const CSS_MUTATIONS = [
  { name: 'css-unbalanced-braces', apply: (css) => css + '\n.mutant { color: red;' },
  {
    name: 'css-var-undefined',
    apply: (css) => css + '\n.mutant { color: var(--mutant-undefined-var); }',
  },
];

function mutationScore(rawHtml, css) {
  const results = [];
  // Мутируем именно разметку, а не JS-шаблоны внутри <script>.
  const html = rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const baseHtml = new Set(auditHtml(html));
  for (const mut of HTML_MUTATIONS) {
    const found = auditHtml(mut.apply(html)).filter((v) => !baseHtml.has(v));
    results.push({ name: mut.name, killed: found.length > 0, found });
  }
  const baseCss = new Set(auditCss(css));
  for (const mut of CSS_MUTATIONS) {
    const found = auditCss(mut.apply(css)).filter((v) => !baseCss.has(v));
    results.push({ name: mut.name, killed: found.length > 0, found });
  }
  return results;
}

module.exports = { auditHtml, auditCss, HTML_MUTATIONS, CSS_MUTATIONS, mutationScore };
