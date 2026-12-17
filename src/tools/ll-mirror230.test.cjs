// ll-mirror230.test.cjs — 2.3.0: desktop-зеркала web-модулей LL
// (исправления LL03/04/05/06/07/08/09/10/11/12 из web перенесены в
// exe: widget-profiles, session-core230, server-snapshots-clean),
// ПР11 recentPerf со встроенной базой дельт и распил п.81 сезон
// section-a4-core4 -> core6 (≤540). Differential web/exe по этим
// функциям — 0 (web-дерево рядом; без него проверяются exe-значения).
// Запуск: node --test tools/ll-mirror230.test.cjs
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SessionExe = require('../session-core230.js');
const SnapExe = require('../server-snapshots-clean.js');
const { createWidgetProfiles } = require('../widget-profiles.js');
const Pr = require('../pr228.js');
const SelfCheck = require('../self-check.js');
const A4 = require('../section-a4.js');
const C4 = require('../section-a4-core4.js');
const C6 = require('../section-a4-core6.js');

const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const hasWeb = fs.existsSync(path.join(WEB, 'session-core230.js'));
const SessionWeb = hasWeb ? require(path.join(WEB, 'session-core230.js')) : null;
const SnapWeb = hasWeb ? require(path.join(WEB, 'server-snapshots-clean.js')) : null;
let createWidgetProfilesWeb = null;
if (hasWeb) {
  require(path.join(WEB, 'widget-profiles.js'));
  createWidgetProfilesWeb = globalThis.BlitzWidgetProfiles.createWidgetProfiles;
}

// Одинаковые стаб-зависимости фабрики профилей для exe и web.
function profilesApi(create) {
  return create({
    isPlainObj: (v) => !!v && typeof v === 'object' && !Array.isArray(v),
    defaultLayout: () => ({ view: 'main' }),
    LAYOUT_KEYS: ['view'],
    normalizeLayout: (layout) => ({
      ok: true,
      error: null,
      layout: { view: layout.view || 'main' },
    }),
    layoutsEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    MAX_PROFILES: 12,
    MAX_PROFILE_NAME: 24,
    EXPORT_PREFIX: 'BLITZW1.',
    EXPORT_MAX_LEN: 100000,
  });
}
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}
function importString(jsonText) {
  const payload = Buffer.from(jsonText, 'utf8').toString('base64url');
  return 'BLITZW1.' + payload + '.' + fnv1a(payload);
}

test('LL03/04/12 widget-profiles: seen после layout, имя <>, кап глубины 128', () => {
  const apis = [profilesApi(createWidgetProfiles)];
  if (createWidgetProfilesWeb) apis.push(profilesApi(createWidgetProfilesWeb));
  for (const api of apis) {
    // LL04: имя профиля — не HTML-разметка.
    assert.equal(api.cleanProfileName('<b>Танк</b>'), null);
    assert.equal(api.cleanProfileName('a>b'), null);
    assert.equal(api.cleanProfileName('Обычный'), 'Обычный');
    // LL03: бросающий layout первого не отравляет близнеца.
    const badLayout = {};
    Object.defineProperty(badLayout, 'view', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    const out = api.normalizeProfiles([
      { id: 'p1', name: 'Twin', layout: badLayout },
      { id: 'p1', name: 'Twin', layout: { view: 'session' } },
    ]);
    assert.deepEqual(
      out.map((p) => [p.id, p.name, p.layout.view]),
      [['p1', 'Twin', 'session']],
    );
    // LL12: вложенность 5000 — честный отказ, не RangeError.
    const deep = '{"v":1,"layout":{"view":' + '['.repeat(5000) + ']'.repeat(5000) + '}}';
    const res = api.importLayoutString(importString(deep));
    assert.equal(res.ok, false);
    assert.equal(res.layout, null);
    // Нормальный импорт по-прежнему проходит.
    const ok = api.importLayoutString(importString('{"v":1,"layout":{"view":"main"}}'));
    assert.equal(ok.ok, true);
  }
});

test('LL07/08/09/10 session-core230: pctExact, normId, ts, spotted, map', () => {
  const cores = SessionWeb ? [SessionExe, SessionWeb] : [SessionExe];
  const now = Date.UTC(2026, 5, 1, 12, 0, 0);
  for (const C of cores) {
    // LL08: вне домена — null, не 150/-5%.
    assert.equal(C.pctExact(15, 10), null);
    assert.equal(C.pctExact(-1, 10), null);
    assert.equal(C.pctExact(5, 10), 50);
    assert.equal(C.pctExact(0, 10), 0);
    // LL07: 0b/0o как hex, отрицательные — null.
    assert.equal(C.normId('0b101'), '5');
    assert.equal(C.normId('0o17'), '15');
    assert.equal(C.normId('0x10'), '16');
    assert.equal(C.normId('+0x10'), '16');
    assert.equal(C.normId('-0x10'), null);
    assert.equal(C.normId('-0b1'), null);
    // LL09: ts BigInt и десятичная строка — как счётчики.
    const future = now + 30 * 864e5;
    assert.deepEqual(
      C.battleAnomalies({ ts: BigInt(future) }, now).map((a) => a.code),
      ['futureTs'],
    );
    assert.deepEqual(
      C.battleAnomalies({ ts: String(future) + '.0' }, now).map((a) => a.code),
      ['futureTs'],
    );
    assert.deepEqual(C.battleAnomalies({ ts: BigInt(now - 1000) }, now), []);
    // LL10: spotted — поле боя (конфликт дубля), регистр map — нет.
    const row = (o) =>
      Object.assign(
        {
          arenaId: 777,
          damage: 1000,
          win: true,
          result: 'win',
          map: 'Himmelsdorf',
          spotted: 2,
          ts: now - 1000,
        },
        o,
      );
    const conflict = C.quarantineBattles([row({}), row({ spotted: 3 })], now);
    // DH1719-LQ01: конфликтный дубль — в карантин ОБЕ копии, первая
    // не побеждает молча (прежнее ожидание одной копии отменено).
    assert.equal(conflict.quarantined.length, 2);
    assert.equal(conflict.clean.length, 0);
    for (const q of conflict.quarantined) {
      assert.deepEqual(
        q.reasons.map((r) => r.code),
        ['dupConflictFields'],
      );
    }
    const dedup = C.quarantineBattles([row({}), row({ map: 'himmelsdorf' })], now);
    assert.equal(dedup.duplicates, 1);
    assert.equal(dedup.quarantined.length, 0);
    assert.equal(dedup.clean.length, 1);
  }
});

test('LL05/06/11 server-snapshots-clean: survived+deaths, ratio, даты, round2', () => {
  const cores = SnapWeb ? [SnapExe, SnapWeb] : [SnapExe];
  for (const S of cores) {
    // LL05: выжил+погиб больше боёв — оба счётчика null.
    const a = S.cleanCareer({ regularBattles: 10, wins: 5, survived: 8, deaths: 5 });
    assert.equal(a.survived, null);
    assert.equal(a.deaths, null);
    assert.equal(a.survival, null);
    // LL06: коэффициент без числителя — не факт; с числителем пересчитан.
    const b = S.cleanCareer({
      regularBattles: 10,
      wins: 5,
      damageReceived: 1000,
      damageRatio: 2.5,
      deaths: 5,
      destructionRatio: 1.5,
    });
    assert.equal(b.damageRatio, null);
    assert.equal(b.destructionRatio, null);
    const c = S.cleanCareer({
      regularBattles: 10,
      wins: 5,
      damageDealt: 2000,
      damageReceived: 1000,
      damageRatio: 9,
      frags: 10,
      deaths: 5,
      destructionRatio: 9,
    });
    assert.equal(c.damageRatio, 2);
    assert.equal(c.destructionRatio, 2);
    // LL11: год <0100, мусор в datePlusDays, round2(1e308).
    assert.equal(S.isCalendarDate('0099-02-28'), true);
    assert.equal(S.isCalendarDate('0099-02-29'), false);
    assert.equal(S.isCalendarDate('0000-02-29'), true);
    assert.equal(S.datePlusDays(null, 1), null);
    assert.equal(S.datePlusDays('0099-12-31', 1), '0100-01-01');
    assert.equal(S.datePlusDays('2026-01-01', 'x'), null);
    assert.equal(S.round2(1e308), 1e308);
    assert.equal(S.round2('5'), null);
    assert.equal(S.round2(61.954), 61.95);
  }
});

test('ПР11 recentPerf: встроенная база, подделка и отсутствие базы ловятся', () => {
  const hist = [
    { battles: 1, wins: 1, damage: 3000 },
    { battles: 1, wins: 0, damage: 1000 },
  ];
  const r = Pr.recentPerfFromHistory(hist, 100, { winrate: 61.95, avgDamage: 1841 });
  assert.equal(r.careerWinrate, 61.95);
  assert.equal(r.careerAvgDamage, 1841);
  assert.equal(r.winrateVsCareer, -11.95);
  assert.equal(r.avgDamageVsCareer, 159);
  // Без внешнего career self-check сверяет со встроенной базой: 0 нарушений.
  const ok = SelfCheck.validateStats({ career: null, recentPerf: r });
  assert.equal(ok.violations.length, 0, JSON.stringify(ok.violations));
  assert.equal(ok.sanitized.recentPerf.careerWinrate, 61.95);
  assert.equal(ok.sanitized.recentPerf.winrateVsCareer, -11.95);
  // Подделанная дельта при встроенной базе — mismatch, не тихий пропуск.
  const forged = SelfCheck.validateStats({
    career: null,
    recentPerf: Object.assign({}, r, { winrateVsCareer: 10 }),
  });
  assert.ok(forged.violations.some((v) => v.code === 'derived-mismatch'));
  assert.equal(forged.sanitized.recentPerf.winrateVsCareer, -11.95);
  // Дельта вообще без базы — derived-without-base и null.
  const noBase = SelfCheck.validateStats({
    career: null,
    recentPerf: Object.assign({}, r, { careerWinrate: null, careerAvgDamage: null }),
  });
  assert.ok(noBase.violations.some((v) => v.code === 'derived-without-base'));
  assert.equal(noBase.sanitized.recentPerf.winrateVsCareer, null);
  // Живой career авторитетнее встроенной базы.
  const stale = SelfCheck.validateStats({
    career: { regularBattles: 100, wins: 60, winrate: 60, avgDamage: 1800 },
    recentPerf: r,
  });
  assert.ok(stale.violations.some((v) => v.code === 'derived-mismatch'));
});

test('п.81 сезон: core4 ≤540, реэкспорт === core6 и родителя', () => {
  const core4Lines =
    fs.readFileSync(path.join(__dirname, '..', 'section-a4-core4.js'), 'utf8').split('\n').length -
    1;
  assert.ok(
    core4Lines <= capFor('section-a4-core4.js', 540),
    'section-a4-core4.js сверх cap: ' + core4Lines,
  ); // фаза32
  assert.equal(C4.seasonOf, C6.seasonOf);
  assert.equal(C4.seasonalQuests, C6.seasonalQuests);
  assert.equal(A4.seasonOf, C6.seasonOf);
  assert.deepEqual(C6.seasonOf('2026-12-13'), { id: 'winter', title: 'Зимний сезон' });
  assert.equal(C6.seasonOf('2026-02-31'), null);
});
