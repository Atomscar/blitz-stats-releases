// Фаза 25, фронт CG: поиск DH2124 PB/PC/PD (28 дефектов, P1=1 PD01).
// Свежий store с дефолтами без переключателей (урок 2.2.6); фикстуры
// отличны от proof, parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return (
    scripts.length > 0 &&
    scripts.every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    })
  );
}

test('свежий store: дефолты целы без переключателей', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.language, 'ru');
  assert.strictEqual(fresh.license == null, true);
});

test('parse-гейт: inline exe+web+companion+статика парсится, seeded красный', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'buy.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('PD01 P1: спарклайн дневных точек рисуется с полной датой', () => {
  const Charts = require(path.join(SRC, 'renderer', 'charts228.js'));
  const html = Charts.trendSparkHtml({
    points: [
      { date: '2026-12-10', battles: 8, winrate: 50 },
      { date: '2026-12-11', battles: 9, winrate: 55.6 },
    ],
  });
  assert.ok(html.includes('<polyline'));
  assert.ok(html.includes('10.12.2026') || html.includes('11.12.2026'));
});

test('PB03/PB06: чужая лента закрыта, пробельное имя дозаполняется', () => {
  const filter = require(path.join(SRC, 'renderer', 'tank-filter229.js'));
  const feed = [
    { accountId: 777, tankId: 1, masteryDegree: 4 },
    { accountId: 888, tankId: 1, masteryDegree: 3 },
  ];
  assert.strictEqual(filter.ownAccountFeed(feed, -5).length, 0);
  assert.strictEqual(filter.ownAccountFeed(feed, 0).length, 0);
  assert.strictEqual(filter.ownAccountFeed(feed, '0777').length, 1);
  const gun = filter.gunMarksByTank([
    { tankId: 7, tankName: '  ', tier: 9, xp: 10, ts: 1700000000000, arenaId: 'x1' },
    { tankId: 7, tankName: ' Maus ', tier: 9, xp: 20, ts: 1700000100000, arenaId: 'x2' },
  ]);
  assert.strictEqual(gun[0].tankName, 'Maus');
});

test('PB04/PB05: картинка только картинный ассет, knownIds каноничны, модель жива', () => {
  const image = require(path.join(SRC, 'renderer', 'tank-image230.js'));
  assert.notStrictEqual(
    image.resolveTankImage({ name: 'Танк', image: 'assets/model.glb' }).kind,
    'image',
  );
  assert.strictEqual(
    image.resolveTankImage({ name: 'Танк', image: 'assets/pic.webp' }).kind,
    'fallback', // Ф31: относительный ассет не доверяется
  );
  assert.strictEqual(
    image.resolveTankImage({ tankId: 12, name: 'Танк' }, { knownIds: new Set(['012']) }).kind,
    'image', // Ф31: knownIds канон
  );
  const visual = image.popupTankVisual(
    { tankId: 12, name: 'Танк' },
    { quality3d: true, modelSrc: 'assets/model.glb' },
  );
  assert.strictEqual(visual.kind, 'model3d');
});

test('PB07/PB08/PB10: пробельное имя, переполнение подписки, тёзки с id', () => {
  const lab = require(path.join(SRC, 'renderer', 'tank-lab229.js'));
  const cmp = lab.compareMany(
    { tanks: { 3: [900, 40, 200, 200, 150, 8, 1500, 0, 1, 0, 7, 0] } },
    [3],
    { 3: '\t ' },
  );
  assert.strictEqual(cmp.tanks[0].name, 'Танк 3');
  assert.strictEqual(lab.subscriptionCalc({ price: 50, days: 5, battlesPerDay: 1e308 }), null);
  assert.strictEqual(lab.subscriptionCalc({ price: 0, days: 5, battlesPerDay: 3 }).perBattle, 0);
  const marks = require(path.join(SRC, 'renderer', 'marks-tracker230.js'));
  const hom = marks.computeMarksTracker([], {}, [
    { battles: 1, wins: 1, at: '2026-12-02T10:00:00Z', tank: 'T-34', tankId: 10, damage: 400 },
    { battles: 1, wins: 0, at: '2026-12-02T11:00:00Z', tank: 'T-34', tankId: 20, damage: 200 },
  ]);
  const names = hom.window50.tanks.map((t) => t.name);
  assert.strictEqual(new Set(names).size, 2);
  assert.ok(names.every((n) => n.includes('(id ')));
});

test('PB01/PB02: web-процент краёв и канон id по исходнику функции', () => {
  const webBlitz = read(path.join(WEB, 'web-blitz.js'));
  const seg = (webBlitz.match(/const pctTenthsWeb =[\s\S]*?\};/) || [''])[0];
  const pct = new Function(seg + '; return pctTenthsWeb;')();
  assert.strictEqual(pct(19999, 20000), 99.9);
  assert.strictEqual(pct(1, 20000), 0.1);
  assert.strictEqual(pct(20000, 20000), 100);
  assert.strictEqual(pct(0, 20000), 0);
  assert.ok(!webBlitz.includes('specs[String(aId)]'));
  assert.ok(webBlitz.includes('specs[canon]')); // Ф31: канон переменной
});

test('PD05/PD06: вотчлист белый список региона, дедуп и одна правда винрейта', () => {
  const P4 = require(path.join(SRC, 'renderer', 'p1-features-core4.js'));
  const list = P4.watchlistSort([
    { account_id: 5, nickname: 'Echo', region: 'EU', battles: 50, wins: 10, winrate: 99 },
    { account_id: 5, nickname: 'Echo', battles: 50, wins: 10, winrate: 20 },
    { account_id: 6, nickname: 'Foxtrot', region: 'ru', battles: 50, wins: 25, winrate: 50 },
    { account_id: 7, nickname: 'Golf', region: 'asia', battles: 100, wins: 61, winrate: 61 },
  ]);
  assert.strictEqual(list.filter((e) => e.account_id === 5).length, 1);
  assert.strictEqual(list.find((e) => e.account_id === 5).winrate, 20);
  assert.strictEqual(list.find((e) => e.account_id === 6).region, null);
  assert.strictEqual(list[0].account_id, 7);
});

test('PD07/PD08/PD09: точный ник после чистки, история по регионам, кап по точкам', () => {
  const Pr = require(path.join(SRC, 'pr228-core.js'));
  const sorted = Pr.sortPlayersByExact(
    [
      { account_id: 1, nickname: 'Xy\u202ez' },
      { account_id: 2, nickname: 'XyzW' },
    ],
    'Xyz',
  );
  assert.strictEqual(sorted[0].exact, true);
  assert.strictEqual(
    Pr.pickExactPlayer([{ account_id: 1, nickname: 'Xy\u202ez' }], 'Xyz').account_id,
    1,
  );
  const recent = Pr.normalizeRecent([
    { nickname: 'Hero', account_id: 9, region: 'asia' },
    { nickname: 'Hero', account_id: null, region: 'eu' },
    { nickname: 'Hero', account_id: null, region: 'eu' },
  ]);
  assert.strictEqual(recent.length, 2);
  const long = Pr.normalizeRecent([
    { nickname: 'b'.repeat(62) + '\u{1F600}\u{1F600}c', account_id: 1, region: 'eu' },
  ]);
  assert.strictEqual([...long[0].nickname].length, 64);
});

test('PC01-PC09: словари, заголовки, skip-link статики, пейджер, фраза', () => {
  const { I18N } = require(path.join(SRC, 'section-a-i18n230.js'));
  for (const k of ['whatsNew.inVersion', 'common.close', 'a11y.skipToStats', 'delta.up']) {
    assert.ok(I18N.ru[k] && I18N.en[k] && I18N.uk[k], k);
  }
  const exeHtml = read(path.join(SRC, 'renderer', 'index.html'));
  const webHtml = read(path.join(WEB, 'index.html'));
  for (const html of [exeHtml, webHtml]) {
    assert.strictEqual((html.match(/class="card[^"]*"[^>]*>\s*<div class="lab"/g) || []).length, 0);
    assert.ok((html.match(/class="card[^"]*"[^>]*>\s*<h2 class="lab"/g) || []).length >= 29);
    assert.ok(!html.includes("plural(dieN, 'бой', 'боя', 'боёв')"));
    assert.ok(!html.includes('боях из 100'));
    assert.ok(/aria-label="Страница \$\{/.test(html));
    assert.ok(/Награды: \$\{fmt\(/.test(html));
  }
  for (const f of ['buy.html', 'privacy.html', '404.html', 'offline.html']) {
    const page = read(path.join(WEB, f));
    assert.ok(page.includes('<a class="skip-link" href="#main">'), f);
    assert.ok(/<main[^>]* id="main" tabindex="-1">/.test(page), f);
  }
  const core2 = read(path.join(WEB, 'web-ideas-core2.js'));
  assert.ok(core2.includes('function applyPartLang'));
  assert.ok(core2.includes("el.setAttribute('lang', 'ru')"));
});
