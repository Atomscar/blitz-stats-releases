// product-aggregates230.test.cjs — proof продуктовых агрегатов 2.3.0:
// новые честные ядра + полнота ПСД1/ПСТ1/ПБ1/ПСК1 по живому дереву.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../product-aggregates230.js');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('ПВ1 DIP/якорь/системная тема', () => {
  assert.equal(P.dipToPhysical(100, 1.5), 150);
  assert.equal(P.physicalToDip(150, 1.5), 100);
  assert.equal(P.dipToPhysical('x', 1), null);
  const a = P.displayAnchor({ x: 960, y: 540 }, { x: 0, y: 0, width: 1920, height: 1080 });
  assert.deepEqual(a, { fx: 0.5, fy: 0.5 });
  assert.deepEqual(
    P.anchorToBounds(a, { width: 400, height: 200 }, { x: 0, y: 0, width: 1920, height: 1080 }),
    { x: 960, y: 540, width: 400, height: 200 },
  );
  assert.equal(P.systemThemeDecision('system', false).theme, 'light');
  assert.equal(P.systemThemeDecision('dark', false).source, 'user');
});

test('ПП1/ПД1 анимации, токены, контраст без перекраски', () => {
  assert.equal(P.animationPlan({ reducedMotion: true }).durationMs, 0);
  assert.equal(P.animationPlan({ active: Array(20).fill('x') }).willChange.length, 8);
  assert.equal(P.contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(P.contrastRatio('мусор', '#fff'), null);
  assert.equal(
    P.validatePalette({
      bg: '#10131a',
      surface: '#1a1f2b',
      text: '#ffffff',
      muted: '#c8d0e0',
      accent: '#f7c948',
    }).ok,
    true,
  );
  assert.equal(
    P.validatePalette({
      bg: '#ffffff',
      surface: '#ffffff',
      text: '#ffffff',
      muted: '#ffffff',
      accent: '#ffffff',
    }).ok,
    false,
  );
  assert.equal(P.validateTokens({ 'color-bg': '#10131a' }).ok, true);
  assert.equal(P.validateTokens({ Bad: 'url(evil)' }).ok, false);
});

test('ПАВ1 near-duplicate merge', () => {
  assert.equal(
    P.nearDuplicate(
      'ошибка загрузки статистики игрока сегодня',
      'ошибка загрузки статистики игрока сегодня',
    ).duplicate,
    true,
  );
  const merged = P.mergeNearDuplicates([
    { text: 'a b c d e' },
    { text: 'a b c d e' },
    { text: 'x y z w v' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].count, 2);
});

test('ПЛ1 Crockford check symbol и решения без сервера', () => {
  const code = P.crockfordEncode([1, 2, 3, 250]);
  assert.equal(P.crockfordValidate(code).ok, true);
  assert.equal(P.crockfordValidate(code.slice(0, -1) + (code.endsWith('0') ? '1' : '0')).ok, false);
  assert.equal(P.crockfordValidate('UUUU').ok, false);
  assert.equal(P.deactivationDecision({ serverFirst: false }).allowed, false);
  assert.equal(
    P.deactivationDecision({ serverFirst: true, lastDeactivatedAt: 0, now: 1000 }).allowed,
    false,
  );
  assert.equal(P.cloneFlagDecision({ seatsUsed: 3, seatLimit: 2 }).flag, true);
  assert.equal(P.trialStartDecision({ firstMeaningfulAction: true }).start, true);
});

test('ПБ1/ПСТ1 readback и план; дерево: fuses/integrity/WDSI/utilityProcess', () => {
  assert.equal(P.fuseReadbackVerdict({ a: false }, { a: false }).ok, true);
  assert.equal(P.fuseReadbackVerdict({ a: false }, { a: true }).ok, false);
  assert.equal(P.diskCachePlan({}).capBytes, 67108864);
  assert.match(read('tools/set-fuses.js'), /fuseMismatches/);
  assert.match(read('integrity.js'), /verifyManifestSignature|buildManifest/);
  assert.match(read('docs/wdsi-checklist-230.md'), /WDSI/);
  const main = read('main.js');
  assert.match(main, /utilityProcess\.fork/);
  assert.match(main, /setPriority/);
  assert.match(main, /disk-cache-size/);
  assert.match(main, /spellcheck: false/);
});

test('ПСД1 дерево: resilience wired, crash-loop, MAD/EWMA', () => {
  assert.match(read('tournaments230.js'), /createCircuitBreaker/);
  assert.match(read('tournaments230.js'), /createBulkhead/);
  assert.match(read('resilience230.js'), /madEwmaAnomalies/);
  assert.match(read('stability.js'), /CRASH_LOOP_THRESHOLD|crash.*loop/i);
  assert.match(read('main.js'), /anomalyDetection/);
});

test('ПСК1 дерево: ast-grep/jscpd/dependency-cruiser/paths-filter', () => {
  assert.ok(fs.existsSync(path.join(root, 'tools/pstat230/ast-grep/sgconfig.yml')));
  assert.match(read('tools/code-quality-ratchet.cjs'), /checkJscpd/);
  assert.match(read('tools/code-quality-ratchet.cjs'), /checkDepcruise/);
  assert.match(read('docs/ci-gates-230.md'), /paths-фильтры|paths-filter/);
});

test('ПКЛ1/ПКОМ1/ПСТР1 светофор, pairing, стример', () => {
  assert.equal(
    P.clanCandidateLight({ battles: 9000, winrate: 60, avgDamage: 1800 }).light,
    'green',
  );
  assert.equal(P.clanCandidateLight({}).light, 'gray');
  assert.equal(
    P.parsePairingPayload('https://blitz-stats.pages.dev/companion?pair=abcdefgh12345678').ok,
    true,
  );
  assert.equal(P.parsePairingPayload('javascript:alert(1)').ok, false);
  assert.equal(P.webPushBudget('x'.repeat(4000)).ok, false);
  assert.deepEqual(P.streamerRedactionPlan({ streamerMode: true }).hide.includes('apiKey'), true);
});

test('ППР1 рефералка выключена, A/B детерминирован, выдача после оплаты', () => {
  assert.equal(P.referralDecision({ code: 'ABC1' }).active, false);
  assert.equal(P.abBucket('user-1', ['a', 'b']), P.abBucket('user-1', ['a', 'b']));
  assert.equal(P.issuancePlan({ idempotencyKey: 'order-1234', paymentVerified: false }).ok, false);
  assert.equal(P.issuancePlan({ idempotencyKey: 'order-1234', paymentVerified: true }).ok, true);
});

test('ПКОН2-5 реплеи, броня, перцентиль, подписка, сетка, транслит, sitemap', () => {
  assert.deepEqual(P.replayDropFilter(['a.wotreplay', 'b.exe']).accepted, ['a.wotreplay']);
  assert.equal(P.compareSelection([1, 2, 3, 4, 5, 6, 7, 8, 9]).truncated, true);
  assert.equal(P.effectiveArmor(100, 60), 200);
  assert.equal(P.effectiveArmor(100, 90), null);
  // IJ06-230: формула specRanks — знаменатель без себя, лучший 100.
  assert.equal(P.specPercentile(90, [10, 50, 90, 100]), 66.67);
  assert.equal(P.specPercentile(100, [10, 50, 90, 100]), 100);
  assert.equal(P.specPercentile(2, [2, 2, 2]), 50);
  assert.equal(P.subscriptionBreakEven({ price: 100, valuePerBattle: 3 }).battles, 34);
  const seed = P.tournamentSeeding([
    { name: 'A', rating: 1 },
    { name: 'B', rating: 9 },
    { name: 'C', rating: 5 },
  ]); /* П25CI-PG08: безымянные не сеются */
  // MAX-COV MC14-230: bye сильнейшему, пара — следующие по рейтингу.
  assert.equal(seed.bye.rating, 9);
  assert.equal(seed.pairs[0][0].rating, 5);
  assert.equal(P.translitNormalize('ИС-7'), 'is7');
  assert.equal(P.playerSlug('Колибри'), 'kolibri');
  assert.deepEqual(
    P.sitemapCanonicalFilter(
      [
        'https://blitz-stats.pages.dev/',
        'https://blitz-stats.pages.dev/x.html',
        'https://evil.example/',
      ],
      'https://blitz-stats.pages.dev',
    ),
    ['https://blitz-stats.pages.dev/'],
  );
});

test('регистрация: build.files не содержит мёртвый модуль (DH2334D16-ZKO02)', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(!pkg.build.files.includes('product-aggregates230.js'));
});
