// Детектор класса «дельта в форматтере счётчика» (контроль качества
// 21 Dec 2026 21:30 CET): подпись среднего урона сессии после боя при
// падении печатала «(—)» вместо «(-55)», потому что отрицательная дельта
// уходила в fmt — форматтер счётчика, который минус печатает прочерком.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');

// fmt повторяет контракт настоящего форматтера счётчика: отрицательное
// и нечисло — прочерк, неотрицательное — число с разделителями тысяч.
function fmt(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return '—';
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function loadCaption(html) {
  const m = html.match(/function sesAvgDamageDeltaHtml\(S\)\{[\s\S]*?\n\}/);
  assert.ok(m, 'sesAvgDamageDeltaHtml не найдена поименно');
  return new Function('fmt', `${m[0]}; return sesAvgDamageDeltaHtml;`)(fmt);
}

function state(before, after) {
  // Сессия 10 боёв; последний бой подобран так, что среднее до него —
  // ровно before, а после — ровно after.
  const damage = after * 10;
  const lastDamage = damage - before * 9;
  return {
    lastBattle: { battles: 1, damage: lastDamage, totalDamage: lastDamage },
    session: { battles: 10, damage, avgDamage: after },
  };
}

function check(html) {
  const caption = loadCaption(html);
  assert.equal(caption(state(2100, 2045)), ' · Ср. урон сессии: 2 100 → 2 045 (-55)');
  assert.equal(caption(state(2050, 2100)), ' · Ср. урон сессии: 2 050 → 2 100 (+50)');
  assert.equal(caption(state(2100, 2100)), ' · Ср. урон сессии: 2 100 → 2 100 (0)');
}

test('дельта среднего урона сессии: падение, рост и равенство со знаком', () => {
  check(fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8'));
});

test('seeded-мутация: дельта без знака в форматтер счётчика красная', () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  const mutated = html.replace('fmt(Math.abs(d))', 'fmt(d)');
  assert.notEqual(mutated, html, 'мутация не применилась');
  assert.throws(() => check(mutated), /-55/);
});
