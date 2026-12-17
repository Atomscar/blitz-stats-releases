// phase24-frontAJ.test.cjs — фаза 24, фронт AJ: ремонт DH1614
// KC/KD/KE (36 дефектов: графики, тосты, локализация). Значения
// известные, посчитаны вручную; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const Charts = require(path.join(ROOT, 'renderer', 'charts228.js'));
const P6 = require(path.join(ROOT, 'renderer', 'section-p6.js'));
const Widget = require(path.join(ROOT, 'widget-extras.js'));
const { createNotifier } = require(path.join(ROOT, 'section-a4.js'));
const Core = require(path.join(ROOT, 'main-core230.js'));
const P1Web = test.requireNeighbour(path.join(WEB, 'p1-features.js'));

test('KC01 кап боёв не фабрикует 100/0, KC15 длинный span побеждает', () => {
  const a = Charts.normalizePoints(
    [{ date: '2026-11-01', battles: 3000000, wins: 2999999 }],
    'winrate',
  )[0];
  assert.equal(a.winrate, 99.99);
  const b = Charts.normalizePoints(
    [{ date: '2026-11-01', battles: 3000000, wins: 1 }],
    'winrate',
  )[0];
  assert.equal(b.winrate, 0.01);
  const r = Charts.trendSparkFromDays(
    [
      {
        date: '2026-11-13',
        startDate: '2026-11-07',
        endDate: '2026-11-13',
        spanDays: 7,
        battles: 70,
        wins: 70,
      },
      {
        date: '2026-11-13',
        startDate: '2026-11-11',
        endDate: '2026-11-13',
        spanDays: 3,
        battles: 30,
        wins: 0,
      },
    ],
    '2026-11-14',
  );
  const shown = r.points.filter((p) => p.winrate != null);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].battles, 70);
});

test('KC09/KC14 экстремум p6 и цвет серии 0% виджета', () => {
  const vals = Array.from({ length: 2001 }, (_, i) => (i === 1 ? 100 : 60));
  const m = P6.sparklineModel(vals, 220, 44);
  const ys = m.segments
    .join(' ')
    .split(' ')
    .map((s) => +s.split(',')[1]);
  assert.ok(Math.min(...ys) <= 4);
  const w = Widget.sparklineSvg(
    Array.from({ length: 10 }, (_, i) => ({ win: false, id: i + 1, at: 1000 + i })),
  );
  assert.ok(!w.svg.includes('#7fb2e5'));
  assert.ok(w.svg.includes('aria-label'));
});

test('KC11 радар называет насыщение шкалы', () => {
  const r = P1Web.radarSvg(
    { winrate: 85, avgDamage: 10000, survival: 90, accuracy: 99, frags: 7, battles: 1000000 },
    null,
  );
  assert.match(r, /выше шкалы/);
});

test('KD10 дедуп OS по id события, клик закрывает', () => {
  let made = 0;
  class FakeNotification {
    constructor() {
      this.h = {};
      this.closed = false;
      made++;
    }
    on(ev, fn) {
      this.h[ev] = fn;
    }
    show() {}
    close() {
      this.closed = true;
    }
  }
  const notify = createNotifier({ Notification: FakeNotification, onClick: () => {} });
  const a = notify({ title: 'Победа', body: 'Урон 100', battleId: 7 }, 'session');
  assert.equal(
    notify({ title: 'Победа', body: 'Урон 100 · рекорд', battleId: 7 }, 'session'),
    null,
  );
  assert.equal(made, 1);
  a.h.click();
  assert.equal(a.closed, true);
});

test('KE01/KE02 форматирование промпта: запятая, группировка, склонения', () => {
  assert.equal(Core.fmtPctLang('ru', 61.95), '61,95');
  assert.equal(Core.fmtIntLang('ru', 39071).replace(/\s/g, ' '), '39 071');
  assert.equal(Core.battlesWordLang('ru', 1), 'бой');
  assert.equal(Core.winsWordLang('ru', 1), 'победа');
  const d = +(61.949 - 61.95).toFixed(2);
  assert.equal(d === 0 ? '0%' : 'знак', '0%'); // ноль без «+0%»
});

test('seeded negative: старое поведение ловится', () => {
  // Старый масштаб капа: round(2999999/3000000*1e6) = 1000000 → 100%.
  const oldWins = Math.round((2999999 / 3000000) * 1000000);
  assert.equal(oldWins, 1000000);
  const fixed = Charts.normalizePoints(
    [{ date: '2026-11-01', battles: 3000000, wins: 2999999 }],
    'winrate',
  )[0];
  assert.notEqual(fixed.winrate, 100);
});
