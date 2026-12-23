'use strict';
// inline-tick232.test.cjs — повторный проход гейтов 23 Dec 2026 перед
// заморозкой 2.3.4: ratchet inlineBytes пробит (1634909 > 1633332),
// потолок только вниз. Ремонт: секундный локальный тик вынесен из
// inline renderer/index.html в renderer/local-tick232.js, грузится
// script-тегом после основного inline-скрипта и модулей выносов
// (регистрация интервала в том же парсинге, первый тик через 1000 мс),
// CSP sha256 пересчитан по новому inline-телу, потолок не поднят.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.resolve(__dirname, '..');
const ROOT = path.resolve(SRC, '..');
const OLD_CEILING = 1633332;

test('секундный тик вынесен из inline поименно, порядок загрузки сохранён', () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.ok(
    !html.includes('__blitzTickCount'),
    'секундный тик всё ещё в inline renderer/index.html',
  );
  const tag = '<script src="local-tick232.js"></script>';
  assert.ok(
    html.includes('<script src="drop-import230.js"></script>' + tag + '</body>'),
    'local-tick232.js грузится не после модулей выносов в конце body',
  );
  const mod = fs.readFileSync(path.join(SRC, 'renderer', 'local-tick232.js'), 'utf8');
  assert.ok(mod.includes('__blitzTickCount'), 'в модуле нет счётчика тика');
  assert.ok(mod.includes('paintCountdown()'), 'в модуле нет перекраски отсчёта');
  assert.ok(mod.includes("getElementById('sesClock')"), 'в модуле нет живых часов сессии');
  assert.ok(mod.includes('}, 1000);'), 'интервал тика не 1000 мс');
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
