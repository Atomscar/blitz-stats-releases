// phase25-frontBO.test.cjs — unit фазы 25 фронта BO: свежий store с
// дефолтами, фикстуры отличны от proof. Виджет/рейтинг/XI/аккаунт.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const WL = require('../widget-layout-core230.js');
const WU = require('../widget-ux230.js');
const Wg = require('../wg-accuracy.js');
const SA = require('../section-a-core.js');
const XI = require('../tier-xi230.js');
const Pm = require('../pm228.js');

let n = 0;
function t(name, fn) {
  fn();
  n++;
  console.log('ok ' + name);
}

// Свежие дефолты виджета: подсказка свежему, высота по контенту.
t('fresh widget defaults', () => {
  assert.strictEqual(WU.widgetOnboardDecision({}, {}).onboarded, false);
  assert.strictEqual(WL.widgetContentHeight({ sections: [58] }), 110);
  assert.strictEqual(
    WL.widgetTooltipTop({ windowH: 110, tipH: 30, sessionBottom: 58 }).visible,
    true,
  );
  // П28JB-ZR03: подсказка не прячется и не режется при нехватке места
  // ниже сессии — пузырь растёт вверх от резервной зоны.
  assert.strictEqual(
    WL.widgetTooltipTop({ windowH: 110, tipH: 44, sessionBottom: 90 }).visible,
    true,
  );
});
t('rating known values', () => {
  assert.strictEqual(Wg.displayRating(-155.5), 1445);
  assert.strictEqual(Wg.ratedLeague(-155.5, 0), 'Бронза');
  assert.strictEqual(Wg.displayRating(200), 5000);
  assert.strictEqual(Wg.ratedLeague(200, 0), 'Бриллиантовая');
  assert.strictEqual(Wg.displayRating(9999), null);
});
t('legacy raw rating honest dash, fresh bronze shown', () => {
  const legacy = SA.seasonView({ ratedMmRating: 150 }, [], 42);
  assert.strictEqual(legacy.mmRating, null);
  assert.strictEqual(legacy.league, null);
  const fresh = SA.seasonView(
    {
      ratedMmRating: 1500,
      ratedBattlesSeason: 10, // Ф31: бои сезона доказывают рейтинг
      ratingView: {
        calibrating: false,
        calibrationBattlesLeft: 0,
        currentSeason: 3,
        mmRating: 1500,
      }, // Ф31: согласованный рейтинг
    },
    [],
    42,
  );
  assert.strictEqual(fresh.mmRating, 1500);
  assert.strictEqual(fresh.league.ru, 'Бронза');
  assert.strictEqual(fresh.position, null);
});
t('xi plates all nine', () => {
  assert.strictEqual(XI.TIER_XI_TANKS.length, 9);
  for (const tank of XI.TIER_XI_TANKS) {
    const img = XI.tierXiImage(tank.name);
    assert.ok(img && fs.existsSync(path.join(__dirname, '..', img.exe)), tank.name);
    assert.strictEqual(img.official, false);
  }
  assert.strictEqual(XI.tierXiImage('IS-7'), null);
});
t('second account scoped reset fresh store', () => {
  const store = {
    account: { account_id: 111 },
    accountScopedOwnerId: 111,
    session: { battles: 3 },
    sessionBattles: [{}],
    replayArchive: [{}],
    maxBattleFrags: 5,
    aiTankAnalysis: {},
    celebrated: { a: 1 },
  };
  Pm.resetAccountScoped(store, 222);
  assert.strictEqual(store.session, null);
  assert.deepStrictEqual(store.replayArchive, []);
  assert.strictEqual(store.maxBattleFrags, 0);
  assert.strictEqual(store.aiTankAnalysis, null);
  assert.deepStrictEqual(store.celebrated, {});
  // Тот же аккаунт повторно — свои данные не стираются.
  const own = {
    account: { account_id: 222 },
    accountScopedOwnerId: 222,
    sessionBattles: [{ accountId: 222 }],
  };
  Pm.resetAccountScoped(own, 222);
  assert.strictEqual(own.sessionBattles.length, 1);
});
console.log(n + '/5 PASS');
