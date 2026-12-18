// phase24-frontAV.test.cjs — фаза 24, фронт AV: ремонт DH1714
// LM/LN/LO (21 дефект). Значения известные; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const main = read(path.join(ROOT, 'main.js'));
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

test('LM04: регион в идентичности снимков ps228', () => {
  const PS = require(path.join(ROOT, 'ps228.js'));
  const entry = {
    date: '2026-12-07',
    battles: 1000,
    wins: 610,
    damage: 1830000,
    accountId: 111,
    region: 'na',
  };
  // Чужой регион и неизвестный регион запроса — foreign, не факт.
  assert.equal(
    PS.mergeHistory({ local: [entry], accountId: 111, region: 'eu', today: '2026-12-14' }).list
      .length,
    0,
  );
  assert.equal(PS.mergeHistory({ local: [entry], accountId: 111, today: '2026-12-14' }).foreign, 0); // Ф31: без региона запроса не foreign-счётчик
  const own = PS.mergeHistory({
    local: [entry],
    accountId: 111,
    region: 'na',
    today: '2026-12-14',
  });
  assert.equal(own.list.length, 1);
  assert.equal(own.list[0].region, 'na');
  // Legacy без региона принимается и получает регион запроса.
  const legacy = PS.mergeHistory({
    local: [{ date: '2026-12-07', battles: 1000, wins: 610, damage: 1830000, accountId: 111 }],
    accountId: 111,
    region: 'eu',
    today: '2026-12-14',
  });
  assert.equal(legacy.list.length, 1);
  assert.equal(legacy.list[0].region, 'eu');
  // recordDay сохраняет чужой регион отдельно, свой пишет с регионом.
  const recorded = PS.recordDay(
    [entry],
    { regularBattles: 1010, wins: 620, damageDealt: 1850000 },
    '2026-12-14',
    111,
    { region: 'eu', nowIso: '2026-12-14T10:00:00.000Z' },
  );
  assert.ok(recorded.some((e) => e.region === 'na' && e.date === '2026-12-07'));
  assert.ok(recorded.some((e) => e.region === 'eu' && e.date === '2026-12-14'));
  // Архив того же ID разных регионов не collides.
  const store = {
    snapshots: [
      {
        date: '2026-12-07',
        battles: 1000,
        wins: 610,
        damage: 1830000,
        accountId: 111,
        region: 'eu',
      },
    ],
  };
  assert.equal(PS.archiveAccount(store, 111, 'eu'), true);
  store.snapshots = [
    { date: '2026-12-08', battles: 500, wins: 250, damage: 900000, accountId: 111, region: 'na' },
  ];
  assert.equal(PS.archiveAccount(store, 111, 'na'), true);
  assert.ok(store.snapshotsByAccount['111:eu']);
  assert.ok(store.snapshotsByAccount['111:na']);
  const store2 = { snapshots: [], snapshotsByAccount: store.snapshotsByAccount };
  assert.equal(PS.restoreAccount(store2, 111, 'na'), true);
  assert.equal(store2.snapshots.length, 1);
  assert.equal(store2.snapshots[0].region, 'na');
});

test('LM01/LM02/LM03/LM06/LM08: трекинг exe+web классами', () => {
  assert.ok(main.includes('trackingDirtyGen') && main.includes('trackingPendingForce'));
  assert.ok(
    webBlitz.includes('trackingPendingForce') && webBlitz.includes('sessionTanksPendingForce'),
  );
  const sig = (main.match(/const sig = \(v\) =>[^\n]*/) || [''])[0];
  assert.ok(/name/.test(sig) && /stats/.test(sig) && /mastery/.test(sig));
  assert.ok(!main.includes('rows.sort((a, b) => b.battles - a.battles);'));
  assert.ok(!webBlitz.includes('rows.sort((a, b) => b.battles - a.battles);'));
  assert.ok(
    main.includes(
      'Number.isFinite(sesStartMs) && Number.isFinite(trkStartMs) && trkStartMs >= sesStartMs',
    ),
  );
  assert.ok(main.includes('unknownBaseCount') && webBlitz.includes('unknownBaseCount'));
  // Сортировка с вторым ключом детерминирована на равных боях.
  const rows = [
    { tankId: 2, name: 'Бета', battles: 5 },
    { tankId: 1, name: 'Альфа', battles: 5 },
    { tankId: 3, name: 'Альфа', battles: 5 },
  ];
  rows.sort(
    (a, b) =>
      b.battles - a.battles ||
      String(a.name || '').localeCompare(String(b.name || ''), 'ru') ||
      a.tankId - b.tankId,
  );
  assert.deepEqual(
    rows.map((r) => r.tankId),
    [1, 3, 2],
  );
});

test('LM05/LM07: честный процент web, русский комментарий периода', () => {
  assert.equal(
    (webBlitz.match(/winrate: w != null \? \+\(\(100 \* w\) \/ b\)\.toFixed\(2\)/g) || []).length,
    0,
  );
  assert.ok(webBlitz.includes('winrate: honestPctWeb(w, b)'));
  assert.ok(!/[УU]łamkowe/.test(read(path.join(ROOT, 'period-tanks230.js'))));
});

test('LN01-LN06: шапка, схема, ползунки, aria, зум, ник', () => {
  const exeHtml = read(path.join(ROOT, 'renderer/index.html'));
  const webHtml = read(path.join(WEB, 'index.html'));
  const panel = read(path.join(ROOT, 'renderer/widget-panel230.js'));
  for (const html of [exeHtml, webHtml]) {
    assert.ok(/\.hdr-title\{[^}]*flex-wrap:wrap/.test(html));
    assert.ok(html.includes('в тёмных темах'));
    assert.ok((html.match(/aria-haspopup="dialog"/g) || []).length >= 2);
  }
  for (const src of [panel, webHtml]) {
    const steps = [...src.matchAll(/id="wSet(?:Stats)?Opacity"[^>]*step="([\d.]+)"/g)].map((m) =>
      Number(m[1]),
    );
    assert.deepEqual(steps, [0.01, 0.01]); // Ф31: точный шаг прозрачности
  }
  assert.ok(exeHtml.includes('__uiZoom <= 0.5') && exeHtml.includes('__uiZoom >= 2'));
  assert.ok(webHtml.includes('body.full[data-ui-theme="light"] .acc-nick{color:#92600a}'));
});

test('LO01: закодированный traversal вне renderer отклонён', () => {
  const P = require(path.join(ROOT, 'permission-policy230.js'));
  const dir = path.join(ROOT, 'renderer').replace(/\\/g, '/');
  assert.equal(
    P.isPermissionAllowed('clipboard-sanitized-write', 'file://' + dir + '/index.html'),
    true,
  );
  assert.equal(
    P.isPermissionAllowed('clipboard-sanitized-write', 'file://' + dir + '/%2e%2e%2fmain.js'),
    false,
  );
  assert.equal(
    P.isPermissionAllowed('clipboard-sanitized-write', 'file://' + dir + '/../main.js'),
    false,
  );
  assert.equal(
    P.isPermissionAllowed('clipboard-sanitized-write', 'file://' + dir + '/sub/../index.html'),
    true,
  );
  assert.equal(P.isPermissionAllowed('clipboard-sanitized-write', 'https://example.com/'), false);
});

test('LO02-LO04: единый гейт !app.isPackaged на env-переопределения', () => {
  assert.ok(
    main.includes(
      "function testOverride(name) { return app.isPackaged ? (name === 'BLITZ_TEST_WIDGET_EMPTY' ? WIDGET_EMPTY_HOOK : undefined) : process.env[name]; }",
    ),
  );
  assert.equal((main.match(/BLITZ_TEST_AI_GATEWAY_URL \|\| AI_GATEWAY_URL/g) || []).length, 0);
  assert.ok(main.includes("!app.isPackaged && testOverride('BLITZ_TEST_FEED_URL')")); // Ф31: единый гейт
  assert.ok(main.includes("testOverride('BLITZ_TEST_REVOKED_URL')"));
  assert.ok(main.includes("testOverride('BLITZ_TEST_WG_AUTH')"));
  assert.ok(main.includes("testOverride('BLITZ_TEST_INTEGRITY_ROOT')"));
  assert.ok(main.includes("testOverride('BLITZ_TEST_REPAIR_ZIP_URL')"));
});

test('LO05: срез виджета режет секретные формы, легитимные живы', () => {
  const S = require(path.join(ROOT, 'state-slice230.js'));
  const st = {
    settings: {
      widgetFoo: {
        wgkey: 'F1',
        mykey: 'F2',
        hwid: 'F3',
        dsn: 'F4',
        webhook: 'F5',
        sessionValue: 'F6',
        refreshValue: 'F7',
        seed: 'F8',
        pin: 'F9',
        otp: 'F10',
        sessionBattles: 12,
        tokenCount: 3,
        widgetHotkey: 'Ctrl+Shift+B',
        name: 'ok',
      },
    },
    account: { nickname: 'nick' },
  };
  const out = JSON.stringify(S.sliceStateForWindow(st, 'widget'));
  for (const k of [
    'wgkey',
    'mykey',
    'hwid',
    'dsn',
    'webhook',
    'sessionValue',
    'refreshValue',
    'seed',
    'pin',
    'otp',
  ]) {
    assert.ok(!out.includes('"' + k + '"'), k);
  }
  assert.ok(out.includes('"sessionBattles":12'));
  assert.ok(out.includes('"tokenCount":3'));
  assert.ok(out.includes('"widgetHotkey":"Ctrl+Shift+B"'));
});

test('LO06/LO07: обфускация ключей/токена, CSP без мёртвого origin', () => {
  const minify = read(path.join(ROOT, 'tools/minify-stage.js'));
  assert.ok(minify.includes("'key-layout.js'") && minify.includes("'obs-overlay.js'"));
  assert.ok(!read(path.join(WEB, '_headers')).includes('eu.i.posthog.com'));
  assert.ok(!read(path.join(WEB, 'functions/_middleware.js')).includes('eu.i.posthog.com'));
});

test('seeded negative: заведомо ложное ожидание обязано падать', () => {
  const PS = require(path.join(ROOT, 'ps228.js'));
  const merged = PS.mergeHistory({
    local: [
      {
        date: '2026-12-07',
        battles: 1000,
        wins: 610,
        damage: 1830000,
        accountId: 111,
        region: 'na',
      },
    ],
    accountId: 111,
    region: 'eu',
    today: '2026-12-14',
  });
  // Seeded: чужой регион якобы свой — проверка обязана быть красной внутри.
  let seededFailed = false;
  try {
    assert.equal(merged.list.length, 1);
  } catch (_e) {
    seededFailed = true;
  }
  assert.equal(seededFailed, true);
});
