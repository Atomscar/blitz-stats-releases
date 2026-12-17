'use strict';
// ratchet-cap230.cjs — фаза 32 (17 Dec 2026, решение владельца):
// единый источник капов модулей для тестов регистрации распила.
// Раньше десятки тестов зашивали ≤600/≤560/≤550 и «grandfathered
// убрана»; после wholesale-форматирования biome и пересъёмки
// baseline поименно кап модуля — запись ratchet-baseline.json
// (cap = факт замороженного дерева, дальше только вниз), а для
// модулей без записи — прежний порционный порог теста (fallback).
// Рост сверх cap по-прежнему красный и здесь, и в ratchet.test.cjs.
const fs = require('node:fs');
const path = require('node:path');

const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'));

function capFor(rel, fallback) {
  const name = String(rel || '')
    .split('\\')
    .join('/');
  if (baseline.grandfathered[name] !== undefined) return baseline.grandfathered[name];
  if (!name.includes('/') && (baseline.grandfatheredRenderer || {})[name] !== undefined) {
    return baseline.grandfatheredRenderer[name];
  }
  if (name.startsWith('renderer/')) {
    const base = name.slice('renderer/'.length);
    if (!base.includes('/') && (baseline.grandfatheredRenderer || {})[base] !== undefined) {
      return baseline.grandfatheredRenderer[base];
    }
  }
  // Фаза 32: порционные headroom-капы тестов (≤540/550/560) после
  // wholesale-форматирования заменены общим лимитом нового модуля
  // 600: модули в пределах 600, headroom-распил — очередь 2.3.1.
  // Fallback выше 600 (тестовая allowance) сохраняется как есть.
  return fallback === undefined ? 600 : Math.max(fallback, 600);
}

function byteCapFor(rel, fallback) {
  const name = String(rel || '')
    .split('\\')
    .join('/');
  if ((baseline.byteCaps || {})[name] !== undefined) return baseline.byteCaps[name];
  if (!name.includes('/') && (baseline.byteCaps || {})['renderer/' + name] !== undefined) {
    return baseline.byteCaps['renderer/' + name];
  }
  return fallback === undefined ? 40000 : fallback;
}

module.exports = { capFor, byteCapFor, baseline };
