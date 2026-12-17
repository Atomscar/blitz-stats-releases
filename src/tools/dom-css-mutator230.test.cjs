// dom-css-mutator230.test.cjs — ПФАЗЗ4-230 proof: baseline renderer
// чист по инвариантам buyer-audit, каждая DOM/CSS-мутация убита.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('./dom-css-mutator230.cjs');

test('ПФАЗЗ4: renderer baseline чист, mutation score 6/6', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  let css = '';
  for (const f of fs.readdirSync(path.join(root, 'renderer')).filter((x) => x.endsWith('.css'))) {
    css += fs.readFileSync(path.join(root, 'renderer', f), 'utf8') + '\n';
  }
  assert.deepEqual(M.auditHtml(html), [], 'дубли id/битые aria в разметке');
  assert.deepEqual(M.auditCss(css), [], 'CSS скобки/var');
  const score = M.mutationScore(html, css);
  for (const r of score) assert.ok(r.killed, 'мутация не поймана: ' + r.name);
  assert.equal(score.length, 6);
});
