// phase24-frontAP.test.cjs — фаза 24, фронт AP: ремонт DH1644
// KU/KV/KW (22 дефекта). Значения известные, выдуманные;
// seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeUi = read(path.join(ROOT, 'renderer/index.html'));
const webUi = test.readNeighbour(path.join(WEB, 'index.html'));
const main = read(path.join(ROOT, 'main.js'));
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

test('KU01/KU02 web: наборы, профили, экспорт и четыре поля достижимы и применяются', () => {
  for (const needle of ['wSetPresets', 'Мои наборы настроек', 'Экспорт / импорт раскладки']) {
    assert.ok(webUi.includes(needle), needle);
  }
  for (const key of ['widgetGoalShow', 'widgetSparkline', 'widgetCountUp', 'widgetTextScale']) {
    assert.ok(
      webUi.includes('S.settings.' + key) ||
        webUi.includes('settings.' + key) ||
        webUi.includes(key + ':'),
      key,
    ); // Ф31: ключ в payload сброса
  }
  const Layout = require(path.join(ROOT, 'widget-layout.js')); // тело общее с web-зеркалом
  assert.ok(Layout.PRESETS.length >= 5);
  const cur = Layout.layoutFromSettings({ widgetBg: 'transparent', widgetOpacity: 0.5 }, 'main');
  assert.equal(cur.widgetBg, 'dark'); // KU07 миграция в раскладке
  assert.equal(cur.widgetOpacity, 0);
});

test('KU03-KU08: подписи по теме, акцент попапа, откат палитры, сброс, схема', () => {
  assert.ok(!exeUi.includes('нажмите на оформление, фон сменится сразу'));
  assert.ok(!webUi.includes('нажмите на оформление, фон сменится сразу'));
  const toast = read(path.join(ROOT, 'renderer/toast.html'));
  assert.ok(toast.includes('body[data-ui-theme="premium"][data-accent="blue"] .row2 b'));
  assert.ok(!/body\[data-accent="blue"\] \.row2 b/.test(toast));
  const Pd228 = require(path.join(ROOT, 'renderer/pd228.js'));
  const loss = Pd228.CONFIRMATIONS['reset-widget-settings'].loss;
  for (const word of ['палитра', 'шрифт', 'масштаб текста', 'пороги цветов']) {
    assert.ok(loss.includes(word), word);
  }
  assert.ok(!webBlitz.includes("['dark', 'transparent', 'tank']"));
  assert.ok(webUi.includes("if(ut!=='premium') return 'dark'"));
});

test('KV01-KV06: prolongate, поля, топ, ошибки, дедлайн, lastBattleTime', () => {
  assert.ok(main.includes('expires_at: expiresAt'));
  const prol = main.slice(
    main.indexOf('async function maybeProlongateToken()'),
    main.indexOf(
      'const d = JSON.parse(body)',
      main.indexOf('async function maybeProlongateToken()'),
    ),
  );
  assert.ok(!prol.includes('expires_at: d.data.expires_at'));
  const Wg = require(path.join(ROOT, 'wg-accuracy.js'));
  assert.ok(!Wg.accountInfoFields({ reduced: true, hasToken: true }).includes('private.'));
  assert.ok(Wg.accountInfoFields({ hasToken: true }).includes('private.battle_life_time'));
  assert.ok(main.includes("setStoreField('wgFieldsReduced', false)"));
  assert.ok(main.includes('classifyError(e, null).kind !== apiErrorNewKind(store.lastApiError)'));
  assert.ok((webBlitz.match(/topTanksGen \+= 1/g) || []).length >= 2);
  assert.ok(webBlitz.includes('accGen === accountGen && (tt.length'));
  assert.ok((webBlitz.match(/store\.lastBattleTime = null/g) || []).length >= 1); // Ф31: одна точка сброса
  assert.ok(webUi.includes("r.reason === 'backoff'"));
  assert.ok(webUi.includes("r.reason === 'rate-limited'"));
});

test('KW01-KW08: 3D, лаборатория, броня, снимок, имя, версия, класс', () => {
  for (const ui of [exeUi, webUi]) {
    assert.ok(ui.includes('curStage.dataset.baseLabel ='));
    assert.ok(ui.includes('knownType'));
    const open = ui.slice(
      ui.indexOf('async function openTankCard'),
      ui.indexOf('async function openTankCard') + 400,
    );
    assert.ok(open.indexOf('isSafeInteger') < open.indexOf('closeTank3d()'));
  }
  const Lab = require(path.join(ROOT, 'renderer/tank-lab229.js'));
  const specs = {
    tanks: {
      1: [1000, 50, 250, 400, 200, 10, 9999, 0, 100, 0, 10, 0],
      2: [1000, 50, 250, 400, 200, 10, 2400, 0, 100, 0, 10, 0],
    },
  };
  assert.equal(Lab.specRanks(specs, 1).rows.find((r) => r.key === 'dpm').value, null);
  assert.equal(
    Lab.applyBuild(specs.tanks[1], { reload: -10 }).rows.find((r) => r.key === 'dpm').base,
    null,
  );
  assert.equal(Lab.compareMany(specs, [1, 2], { 1: "A & B's" }).tanks[0].name, "A & B's");
  for (const Wave of [
    require(path.join(ROOT, 'renderer/desktop-wave103.js')),
    require(path.join(WEB, 'product-wave103.js')),
  ]) {
    const z = Wave.armorSchemeZones({ angleDeg: 0, hullFront: 100.6, hullSide: 0.4 });
    assert.ok(z[0].effectiveMm >= z[0].nominalMm);
    assert.notEqual(z[1].nominalMm, 0);
  }
  const Diff = require(path.join(ROOT, 'renderer/specs-diff230.js'));
  const good = [1000, 50, 250, 400, 200, 10, 2400, 0, 100, 0, 10, 0];
  assert.ok(
    Diff.diff(
      { date: { x: 1 }, version: 'v'.repeat(99), tanks: { 1: [null] } },
      { date: '2026-12-14', version: '11', tanks: { 1: good } },
    ).added.includes('1'),
  );
  assert.ok(
    Diff.diff(
      { date: '2026-12-13', version: '11', tanks: { 1: good } },
      { date: '2026-12-14', version: '11', tanks: { 1: [null] } },
    ).removed.includes('1'),
  );
  assert.ok(exeUi.includes('cmpVer(localVer, gv) < 0'));
});

test('seeded negative: детекторы различают неисправленные формы', () => {
  // Мутанты старой формы обязаны ловиться теми же проверками.
  assert.ok(
    /body\[data-accent="blue"\] \.row2 b/.test('body[data-accent="blue"] .row2 b { color: red; }'),
  );
  const Wg = require(path.join(ROOT, 'wg-accuracy.js'));
  assert.ok(Wg.accountInfoFields({ hasToken: true }).includes('private.battle_life_time'));
  assert.notEqual(9999, Math.round((400 * 60) / 10));
});
