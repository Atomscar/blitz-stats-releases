'use strict';
// inline-totop232.test.cjs — кластер Г, 23 Dec 2026: ratchet inlineBytes
// пробит (1640731 > 1638951), потолок только вниз. Ремонт: кнопка
// «Наверх» с огнём вынесена дословно из inline renderer/index.html в
// renderer/to-top-fire232.js, грузится script-тегом сразу после
// основного inline-скрипта (порядок и глобалы те же), CSP sha256
// пересчитан по новому inline-телу, потолок не поднят.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.resolve(__dirname, '..');
const ROOT = path.resolve(SRC, '..');
const OLD_CEILING = 1638951;

test('кнопка «Наверх» вынесена из inline поименно, порядок загрузки сохранён', () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.ok(
    !html.includes("getElementById('toTopFire')"),
    'огонь кнопки всё ещё в inline renderer/index.html',
  );
  const tag = '<script src="to-top-fire232.js"></script>';
  assert.ok(
    html.includes('</script>' + tag + '<script src="widget-menu232.js"></script>'),
    'to-top-fire232.js грузится не сразу после основного inline-скрипта',
  );
  const mod = fs.readFileSync(path.join(SRC, 'renderer', 'to-top-fire232.js'), 'utf8');
  assert.ok(mod.includes("getElementById('btnToTop')"), 'в модуле нет привязки кнопки');
  assert.ok(mod.includes("getElementById('toTopFire')"), 'в модуле нет огня кнопки');
  assert.ok(mod.includes('fireSync'), 'в модуле нет гейта цикла огня');
});

test('CSP sha256 равен хэшу текущего inline-скрипта (seeded: мутация тела красна)', () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  const body = html.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/)[1];
  const hash = crypto.createHash('sha256').update(body, 'utf8').digest('base64');
  assert.ok(html.includes(`script-src 'self' 'sha256-${hash}'`), 'CSP не пересчитан под inline');
  const mutated = crypto
    .createHash('sha256')
    .update(body + ' ', 'utf8')
    .digest('base64');
  assert.notEqual(mutated, hash, 'seeded: изменённое тело даёт другой хэш');
});

test('потолок inlineBytes не поднят выше прежнего', () => {
  const baseline = JSON.parse(
    fs.readFileSync(path.join(ROOT, '.github', 'html-taint-audit-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.ceilings.inlineBytes <= OLD_CEILING,
    'потолок inlineBytes поднят: ' + baseline.ceilings.inlineBytes + ' > ' + OLD_CEILING,
  );
});
