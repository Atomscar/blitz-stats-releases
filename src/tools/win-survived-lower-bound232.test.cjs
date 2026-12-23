// Детектор QC 22 Dec 2026 23:59 CET: пересечение побед и выживаний
// не ниже wins+survived-battles; невозможное — «—» и без пилюли,
// в таблице техники, валидаторе блока WG, производителе и сессии.
// Запуск: node --test tools/win-survived-lower-bound232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const SRC = path.join(__dirname, '..');
const WEB = [
  path.join(SRC, '..', '..', 'blitz-stats-web'),
  path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
].find((d) => fs.existsSync(path.join(d, 'index.html')));
// 100 боёв, 60 побед, 50 выживаний: побед с выживанием не меньше 10.
const bad = {
  battles: 100,
  wins: 60,
  losses: 40,
  survived: 50,
  winSurvived: 5,
  damage: 180000,
  xp: 70000,
};
const edge = { ...bad, winSurvived: 10 };

function checkPt(Pt, name) {
  assert.equal(
    Pt.honestTotals({ ...bad }).winSurvived,
    null,
    name + ': очистка тоталов ниже нижней границы не null',
  );
  assert.equal(
    Pt.honestTotals({ ...edge }).winSurvived,
    10,
    name + ': граница 10 потеряна очисткой',
  );
  assert.equal(
    Pt.columnValue(Pt.BY_KEY.winSurvival, { ...bad }),
    null,
    name + ': колонка ниже нижней границы не «—»',
  );
  assert.equal(
    Pt.columnValue(Pt.BY_KEY.winSurvival, { ...edge }),
    10,
    name + ': колонка на границе не 10%',
  );
  // Сессия: 30 боёв, все выиграны и выжиты, побед с выживанием 0 — невозможно.
  const sesBad = { battles: 30, wins: 30, stats: { survived: 30, winSurvived: 0 } };
  const cur = { battles: 130, wins: 90, survived: 80, winSurvived: 40 };
  assert.equal(
    Pt.columnDelta(Pt.BY_KEY.winSurvival, cur, sesBad),
    null,
    name + ': пилюля невозможной сессии не отсутствует',
  );
  const sesOk = { battles: 30, wins: 30, stats: { survived: 30, winSurvived: 30 } };
  assert.ok(
    Pt.columnDelta(Pt.BY_KEY.winSurvival, cur, sesOk),
    name + ': пилюля честной сессии потеряна',
  );
}

test('232 таблица техники приложения: нижняя граница пересечения поименно', () => {
  checkPt(requireHere('../renderer/pt228.js'), 'приложение');
});

test('232 таблица техники сайта: нижняя граница пересечения поименно', (t) => {
  if (!WEB)
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  checkPt(requireHere(path.join(WEB, 'pt228.js')), 'сайт');
});

test('232 валидатор блока WG и производитель: нижняя граница поименно', () => {
  const A4 = requireHere('../section-a4-core2.js');
  const payload = JSON.parse(JSON.stringify(A4.WG_FIXTURES.accountInfo));
  Object.assign(payload.data['100000001'].statistics.all, {
    battles: 100,
    wins: 60,
    losses: 40,
    survived_battles: 50,
    win_and_survived: 5,
  });
  const res = A4.validateWgResponse('accountInfo', payload);
  assert.ok(
    res.errors.some((e) => e.path.endsWith('.win_and_survived') && /меньше/.test(e.message)),
    'валидатор WG: нижняя граница win_and_survived не названа поименно',
  );
  const MC3 = requireHere('../main-core3-230.js');
  const entry = MC3.tankStatsEntry({
    tank_id: 1,
    all: {
      battles: 100,
      wins: 60,
      losses: 40,
      survived_battles: 50,
      win_and_survived: 5,
      damage_dealt: 180000,
      xp: 70000,
    },
  });
  assert.equal(entry.winSurvived, null, 'производитель: winSurvived ниже нижней границы не null');
  const ok = MC3.tankStatsEntry({
    tank_id: 1,
    all: {
      battles: 100,
      wins: 60,
      losses: 40,
      survived_battles: 50,
      win_and_survived: 10,
      damage_dealt: 180000,
      xp: 70000,
    },
  });
  assert.equal(ok.winSurvived, 10, 'производитель: граница 10 потеряна');
});

test('232 сессионная дельта трекинга и самодиагностика: нижняя граница поименно', (t) => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.ok(
    /dv < w \+ stats\.survived - b/.test(main),
    'приложение: дельта сессии ниже нижней границы не отсекается',
  );
  if (WEB) {
    const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
    assert.ok(
      /dv < w \+ stats\.survived - b/.test(web),
      'сайт: дельта сессии ниже нижней границы не отсекается',
    );
    assert.ok(
      /winSurvivedRaw < winsOk \+ survivedRaw - battlesN/.test(web),
      'сайт: производитель ниже нижней границы не отсекает',
    );
  } else t.diagnostic('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  const SC = requireHere('../self-check.js');
  const out = SC.validateStats({
    topTanks: [
      {
        tankId: 1,
        battles: 100,
        wins: 60,
        losses: 40,
        damage: 180000,
        stats: { battles: 100, wins: 60, losses: 40, survived: 50, winSurvived: 5 },
      },
    ],
  });
  assert.ok(
    out.violations.some((v) => /winSurvived/.test(v.path || '') && /меньше/.test(v.message || '')),
    'самодиагностика: нижняя граница winSurvived не названа поименно',
  );
});
