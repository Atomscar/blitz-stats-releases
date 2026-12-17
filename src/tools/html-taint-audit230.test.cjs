'use strict';
// html-taint-audit230.test.cjs — ПOPENGREP2: valid/invalid proof аудита.
// Valid: реальное дерево в пределах ratchet-baseline.
// Invalid: фикстуры с raw-sink, неполным санитайзером и превышением
// потолка обязаны падать.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const audit = require('./html-taint-audit230.cjs');

test('классификация RHS: literal/escaped/builder/raw', () => {
  assert.equal(audit.classifyRhs("'<b>готово</b>'"), 'literal');
  assert.equal(audit.classifyRhs("'<b>' + escHtml(nick) + '</b>'"), 'escaped');
  // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура исходника, не шаблон
  assert.equal(audit.classifyRhs('`<b>${escHtml(nick)}</b>`'), 'escaped');
  assert.equal(audit.classifyRhs('html'), 'builder');
  assert.equal(audit.classifyRhs('renderAiBlocks(r)'), 'builder');
  assert.equal(audit.classifyRhs("'<b>' + nickHtml + '</b>'"), 'builder');
  assert.equal(audit.classifyRhs("'<b>' + user.nick + '</b>'"), 'raw');
  // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура исходника, не шаблон
  assert.equal(audit.classifyRhs('`<b>${user.nick}</b>`'), 'raw');
  // String() — не санитайзер; частичный replace только по < — тоже.
  assert.equal(audit.classifyRhs('String(msg)'), 'raw');
  assert.equal(audit.classifyRhs("String(msg).replace(/</g, '&lt;')"), 'raw');
  // Словарный lookup с фолбэком локально не доказан: raw, держится потолком.
  assert.equal(audit.classifyRhs("(titles[d.kind] || '🎉')"), 'raw');
});

test('map-join с экранированием — escaped (палитра команд)', () => {
  const rhs =
    "items.map(function(c,i){ return '<button id=\"o-'+i+'\" aria-selected=\"'+(i===sel)+'\" data-cmd=\"'+escHtml(c.id)+'\">'+escHtml(c.title)+'</button>'; }).join('') || '<div>нет</div>'";
  assert.equal(audit.classifyRhs(rhs), 'escaped');
  const bad = "items.map(function(c){ return '<b>'+c.title+'</b>'; }).join('')";
  assert.equal(audit.classifyRhs(bad), 'raw');
});

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'html-taint-'));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

test('invalid: raw-sink во внешнем .js и неполный esc видны аудиту', () => {
  const dir = fixture({
    'app.js':
      "const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');\n" +
      "el.innerHTML = '<b>' + user.nick + '</b>';\n" +
      // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура исходника, не шаблон
      'el2.innerHTML = `<i>${esc(x)}</i>`;\n',
    'page.html': '<button onclick="go()">x</button><script>el.innerHTML = html;</script>',
  });
  const report = audit.scanTree(dir);
  assert.equal(report.byKind.raw, 1);
  assert.equal(report.byKind.escaped, 1);
  assert.equal(report.byKind.builder, 1);
  assert.equal(report.handlersAttr, 1);
  assert.equal(report.inlineBlocks, 1);
  assert.equal(report.incompleteSanitizers, 1);
  assert.deepEqual(report.sanitizers[0].gaps, ['>', '"', "'"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('invalid: превышение ratchet-потолка = FAIL, в пределах = PASS', () => {
  const dir = fixture({ 'app.js': "el.innerHTML = '<b>' + user.nick + '</b>';\n" });
  const report = audit.scanTree(dir);
  const tight = {
    ceilings: {
      raw: 0,
      builder: 0,
      handlersAttr: 0,
      handlersGenerated: 0,
      inlineBytes: 0,
      incompleteSanitizers: 0,
    },
  };
  assert.ok(audit.checkBaseline(report, tight).length >= 1);
  const exact = { ceilings: audit.ceilingsOf(report) };
  assert.deepEqual(audit.checkBaseline(report, exact), []);
  assert.ok(audit.checkBaseline(report, {}).length >= 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('valid: реальное дерево в пределах baseline', () => {
  let root = __dirname;
  while (!fs.existsSync(path.join(root, '.github', 'html-taint-audit-baseline.json'))) {
    const parent = path.dirname(root);
    assert.notEqual(parent, root, 'baseline не найден вверх от tools/');
    root = parent;
  }
  const baseline = JSON.parse(
    fs.readFileSync(path.join(root, '.github', 'html-taint-audit-baseline.json'), 'utf8'),
  );
  const report = audit.scanTree(root);
  assert.deepEqual(audit.checkBaseline(report, baseline), []);
  assert.ok(report.sites.length > 0);
});

test('фаза32: esc через ESC_MAP и класс с backtick полны, неполная карта красна', () => {
  const dir = fixture({
    'a.js':
      "const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' };\n" +
      'function esc(v) { return String(v).replace(/[&<>"\'`]/g, (c) => ESC_MAP[c]); }\n' +
      'el.innerHTML = esc(x);\n',
    'b.js':
      "const ESC_MAP = { '&': '&amp;', '<': '&lt;' };\n" +
      'function escHtml(v) { return String(v).replace(/[&<]/g, (c) => ESC_MAP[c]); }\n' +
      'el.innerHTML = escHtml(x);\n',
  });
  const report = audit.scanTree(dir);
  assert.equal(report.sanitizers.length, 2);
  assert.equal(report.incompleteSanitizers, 1);
  assert.deepEqual(report.sanitizers.find((s) => s.file === 'a.js').gaps, []);
  assert.ok(report.sanitizers.find((s) => s.file === 'b.js').gaps.length > 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
