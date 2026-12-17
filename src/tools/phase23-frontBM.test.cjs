// phase23-frontBM.test.cjs — ремонт DH1126-FM/FN/FO (фаза 23, фронт BM):
// виджет/попап, сессия/тренер, навигация. Proof-детекторы — в
// hidden_files test-frontDH-FM/FN/FO-1126-230.js, здесь unit на модулях.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const extras = require('../widget-extras-core230.js');
const ux = require('../widget-ux230.js');
const popup = require('../popup-card.js');
const sync = require('../widget-session-sync230.js');
const coach = require('../renderer/coach229-core.js');
const advice = require('../advice-core230.js');

test('FM02: compact достижим на поле масштаба 0,9', () => {
  assert.equal(ux.derivedSizeName(0.9), 'compact');
  assert.equal(ux.derivedSizeName(1), 'medium');
  assert.equal(ux.derivedSizeName(1.2), 'wide');
});

test('FM08: скаляр и дубли регистра видов — одна семантика', () => {
  assert.ok(Object.values(extras.normalizeViewsEnabled(true)).every(Boolean));
  assert.ok(Object.values(extras.normalizeViewsEnabled(1)).every(Boolean));
  assert.ok(Object.values(extras.normalizeViewsEnabled(false)).every((v) => !v));
  assert.equal(
    extras.normalizeViewsEnabled({ Main: false, main: true }).main,
    extras.normalizeViewsEnabled(
      new Map([
        ['Main', false],
        ['main', true],
      ]),
    ).main,
  );
});

test('FM04/FM05: null/1n попапа и формы исхода из журнала', () => {
  const p = popup.normalizePopupSettings({
    battlePopups: null,
    popupModel: null,
    popupAdvice: 1n,
    popupDurationSec: 0n,
  });
  assert.notEqual(p.template, 'off');
  assert.equal(p.model, true);
  assert.equal(p.advice, true);
  assert.equal(p.durationSec, 0);
  assert.equal(popup.shouldShowPopup({ popupTemplate: 'win' }, { win: 'true' }), true);
  assert.equal(popup.shouldShowPopup({ popupTemplate: 'record' }, { record: 1 }), true);
  assert.equal(popup.shouldShowPopup({ popupTemplate: 'off' }, { test: 'true' }), true);
  // seeded negative: настоящий бой при off и поражение при win не показываются
  assert.equal(popup.shouldShowPopup({ popupTemplate: 'off' }, { win: true }), false);
  assert.equal(popup.shouldShowPopup({ popupTemplate: 'win' }, { win: 'false' }), false);
});

test('FM06/FM10: канонический id серии и IPv4-mapped медаль', () => {
  assert.equal(
    popup.battleStreak([
      { id: ' 123 ', battles: 1, wins: 1, at: 1 },
      { id: 123, battles: 1, wins: 1, at: 2 },
      { id: '0123', battles: 1, wins: 1, at: 3 },
    ]),
    null,
  );
  const medals = popup.medalsGained(
    [{ id: 'a', count: 1 }],
    [{ id: 'a', count: 2, name: 'A', imageBig: 'https://[::ffff:127.0.0.1]/x.png' }],
  );
  assert.equal(medals[0].image, null);
  const hex = popup.medalsGained(
    [{ id: 'a', count: 1 }],
    [{ id: 'a', count: 2, name: 'A', imageBig: 'https://[::ffff:7f00:1]/x.png' }],
  );
  assert.equal(hex[0].image, null);
});

test('FN01/FN02: строковые счётчики и большие tankId', () => {
  const T = 1765000000000;
  const r = sync.reconcileSession(
    { battles: '5', wins: '3', damage: '5000', startedAt: T },
    {
      startedAt: T,
      rows: [{ tankId: 1, battles: 2, wins: 1, damage: 2000 }],
      total: { battles: 2, wins: 1, damage: 2000 },
    },
  );
  assert.equal(r.session.battles, 5);
  assert.equal(r.session.wins, 3);
  const rows = sync.rowsTotals([
    { tankId: '9007199254740993', battles: 1, wins: 1, damage: 100 },
    { tankId: '9007199254740992', battles: 1, wins: 0, damage: 100 },
  ]);
  assert.equal(rows.battles, 2);
  assert.equal(rows.contradiction, false);
});

test('FN03/FN04/FN05/FN07: тренер честен о покрытии, конфликте, cooldown, капе', () => {
  const T = 1765000000000;
  const rs = Array.from({ length: 20 }, (_, i) => ({
    win: i % 2 === 0,
    damage: i < 3 ? 3000 : null,
    ts: T + i * 60000,
  }));
  const out = coach.sessionEvents(rs, { avgDamage: 1500 });
  const career = out.events.find((e) => e.type === 'career');
  assert.match(career.text, /урон известен в 3 боях из 20/);
  assert.equal(out.damageKnown, 3);
  assert.equal(out.damageBattles, 20);
  assert.equal(coach.sessionEvents([{ result: 'win', win: false }], null).battles, 0);
  assert.equal(
    coach.shouldNotify({ seenKeys: [], lastAt: T + 86400000 }, { key: 'tilt@0' }, T, 300000).show,
    false,
  );
  const capped = coach.sessionEvents(
    Array.from({ length: 5 }, () => ({ win: true, damage: 1500 })),
    { avgDamage: 99999 },
  );
  assert.ok(!capped.events.some((e) => e.type === 'career'));
});

test('FN06: одноимённые разные танки не агрегируются', () => {
  const r = advice.resolveTankContext({
    lastBattle: { tank: 'Chi-Ha' },
    sessionRows: [
      { name: 'Chi-Ha', tankId: 1, battles: 2, avgDamage: 500 },
      { name: 'Chi-Ha', tankId: 2, battles: 3, avgDamage: 1500 },
    ],
    topTanks: [
      { name: 'Chi-Ha', tankId: 1, battles: 100, avgDamage: 600 },
      { name: 'Chi-Ha', tankId: 2, battles: 100, avgDamage: 1600 },
    ],
  });
  assert.equal(r.sessionBattles, null);
  assert.equal(r.sessionAvgDamage, null);
  assert.equal(r.avgDamage, null);
});

test('FO/FM статика exe: период не перекрывает вкладку, гард, aria, совет', () => {
  const html = fs.readFileSync(path.join(root, 'renderer/index.html'), 'utf8');
  assert.ok(!html.includes("mainTab==='session' || S.period==='session'"));
  assert.match(
    html,
    /e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \|\| e\.shiftKey \|\| e\.isComposing/,
  );
  assert.match(html, /id="btnMute" aria-pressed=/);
  assert.match(html, /локальный совет'\}\)<\/span>/);
  const toast = fs.readFileSync(path.join(root, 'renderer/toast.html'), 'utf8');
  assert.ok(!toast.includes('MASTERY_LABELS'));
  assert.match(toast, /masteryLabel\(d\.mastery\)/);
  assert.match(toast, /Math\.abs\(v\) < 100 && Math\.abs\(r\) >= 100/);
});
