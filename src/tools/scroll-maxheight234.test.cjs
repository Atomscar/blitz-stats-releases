// П23SC234 сторожевой тест класса «прокручиваемый контейнер без
// ограничения высоты» (урок 2.2.6: панель настроек росла за экран).
// Проход по всем объявлениям вертикальной прокрутки отрисовщика exe
// и дерева сайта: ограничение высоты в том же правиле, в правиле того
// же селектора или поименное исключение полноэкранного случая.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB =
  [
    path.join(SRC, '..', '..', 'blitz-stats-web'),
    path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js'))) ||
  path.join(SRC, '..', '..', 'blitz-stats-web');

const CONSTRAINT = /max-height|height\s*:|100vh|100dvh|inset\s*:\s*0/;
function violationsIn(text, name) {
  const out = [];
  const re = /overflow(-y)?\s*:\s*(auto|scroll)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 200), m.index);
    if (before.includes('[style*=')) continue; // селектор-атрибут, не объявление
    const lineStart = text.lastIndexOf('\n', m.index) + 1;
    if (text.slice(lineStart, m.index).includes('//')) continue; // комментарий
    const open = text.lastIndexOf('{', m.index);
    const close = text.indexOf('}', m.index);
    const styleAttr = text.lastIndexOf('style=', m.index);
    let seg;
    let selector = '';
    if (styleAttr > open) {
      const endQ = text.indexOf('"', m.index);
      seg = text.slice(styleAttr, endQ === -1 ? m.index + 200 : endQ);
    } else if (open !== -1 && close !== -1) {
      seg = text.slice(open, close);
      selector = text
        .slice(Math.max(0, open - 120), open)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(/[}\n;]/)
        .pop()
        .trim();
    } else {
      seg = text.slice(m.index, m.index + 200);
    }
    if (CONSTRAINT.test(seg)) continue;
    if (selector.includes(':fullscreen')) continue; // поименно: ограничен экраном
    // Ограничение может жить в отдельном правиле того же селектора.
    if (selector) {
      const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const same = new RegExp(esc + '\\s*\\{[^}]*\\}', 'g');
      let r;
      let covered = false;
      while ((r = same.exec(text)) !== null) if (CONSTRAINT.test(r[0])) covered = true;
      if (covered) continue;
    }
    out.push(
      name + ':' + text.slice(0, m.index).split('\n').length + ' ' + (selector || seg.slice(0, 60)),
    );
  }
  return out;
}
function scanDir(dir, recursive) {
  const bad = [];
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (recursive && e.name !== 'node_modules') bad.push(...scanDir(p, recursive));
      continue;
    }
    if (!/\.(js|html|css)$/.test(e.name) || e.name.includes('.min.')) continue;
    const text = fs.readFileSync(p, 'utf8');
    total += (text.match(/overflow(-y)?\s*:\s*(auto|scroll)/g) || []).length;
    bad.push(...violationsIn(text, e.name));
  }
  return { bad, total };
}

test('П23SC234 каждый вертикально прокручиваемый контейнер ограничен по высоте (exe+web)', (t) => {
  const exe = scanDir(path.join(SRC, 'renderer'), true);
  if (!fs.existsSync(WEB)) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const web = scanDir(WEB, false);
  assert.ok(exe.total + web.total >= 40, 'проход нашёл объявления прокрутки поименно');
  assert.deepEqual([...exe.bad, ...web.bad], [], 'контейнеры без ограничения высоты');
  // Seeded: новый контейнер без ограничения краснит сторож поименно.
  assert.equal(violationsIn('.new-panel{overflow-y:auto}', 'seeded').length, 1);
  assert.equal(violationsIn('.new-panel{max-height:50vh;overflow-y:auto}', 'seeded').length, 0);
  assert.equal(
    violationsIn('.new-panel{overflow-y:auto}.new-panel{max-height:50vh}', 'seeded').length,
    0,
  );
});
