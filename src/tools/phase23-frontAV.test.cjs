// phase23-frontAV.test.cjs — ремонт DZ/EA/EB DH0944 (фаза 23, фронт AV).
// Реальные модули exe+web; seeded negative — старые формулы/разметка
// обязаны НЕ проходить критерии ремонта.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

test('DZ01/DZ02 карточка аккаунта: шрифт, ширина ника, русские форматы', () => {
  const A4 = require('../section-a4.js');
  const svg = A4.renderAccountCardSvg(
    A4.accountCardData({
      nickname: '漢'.repeat(32),
      career: { regularBattles: 29209, totalBattles: 39071, winrate: 61.95, avgDamage: 1841 },
      session: { battles: 1, winrate: 100, avgDamage: 2000 },
    }),
  );
  assert.ok(svg.includes('font-family='));
  assert.ok(!svg.includes('漢'.repeat(32)), 'ник обрезан по ширине');
  assert.ok(svg.includes('61,95%') && svg.includes('29 209') && svg.includes('Сессия: 1 бой'));
  // seeded negative: старый формат критерий не проходит
  assert.ok(!'61.95% 29209 Сессия: 1 боёв'.includes('61,95%'));
});

test('DZ03/DZ04/DZ07/DZ08 PNG-карточка exe+web: паритет превью и карточки', () => {
  for (const html of [
    read(path.join(SRC, 'renderer/index.html')),
    read(path.join(WEB, 'index.html')),
  ]) {
    assert.ok(!html.includes('const showSes = !!(pngSel.session && ses);'));
    // Ф31: значения карточки через fmtPngCap230 с капом.
    assert.ok(html.includes("['Боёв', (c && c.regularBattles"));
    assert.ok(html.includes('fmtPngCap230(c.regularBattles, 1000000)'));
    assert.ok(/if \(!x\) throw new Error\('canvas недоступен/.test(html));
  }
  const web = read(path.join(WEB, 'index.html'));
  assert.ok(!web.includes("fmt(tk.battles) + ' боёв · '"));
});

test('DZ05/DZ06 диаг-снимок resize и график web по теме со шрифтом', () => {
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(main.includes('img.resize({ width: 1920 })'));
  const feat = read(path.join(WEB, 'web-features.js'));
  assert.ok(feat.includes("clone.setAttribute('font-family'"));
  assert.ok(!feat.includes("ctx.fillStyle = '#0f141c'"));
});

test('EA01 автосброс в несуществующий час весеннего DST', () => {
  const out = execFileSync(
    process.execPath,
    [
      '-e',
      "const a=require(process.argv[1]);console.log(a.autoResetDue({sessionAutoResetHour:2},{startedAt:'2026-03-28T10:00:00+01:00'},new Date('2026-03-29T10:00:00').getTime()))",
      path.join(SRC, 'section-a12-core.js'),
    ],
    { env: { ...process.env, TZ: 'Europe/Warsaw' }, encoding: 'utf8' },
  );
  assert.equal(out.trim(), 'true');
});

test('EA02 web-форма отвергает несуществующие даты снимков', () => {
  global.window = global;
  global.location = { hash: '', origin: 'https://example.invalid', pathname: '/' };
  global.document = {
    documentElement: { lang: 'ru' },
    addEventListener() {},
    querySelectorAll: () => [],
  };
  delete require.cache[require.resolve(path.join(WEB, 'web-features.js'))];
  const web = require(path.join(WEB, 'web-features.js'));
  const rows = [{ tankId: 1, battles: 100, wins: 60, winrate: 60, avgDamage: 1000 }];
  const bad = web.forecastTopTanks(rows, {
    careerWinrate: 55,
    todayStr: '2026-03-20',
    tankSnapshots: {
      '2026-02-31': { 1: { b: 50, w: 25 } },
      '2026-03-20': { 1: { b: 100, w: 60 } },
    },
  });
  assert.notEqual(bad.rows[0].basis, 'recent+career-tank');
  assert.doesNotThrow(() =>
    web.forecastTopTanks(rows, {
      careerWinrate: 55,
      tankSnapshots: {
        '2026-13-01': { 1: { b: 50, w: 25 } },
        '2026-13-20': { 1: { b: 100, w: 60 } },
      },
    }),
  );
});

test('EA03/EA04 будущий бой не маскирует старт, момент истечения — expired', () => {
  const wg = require('../wg-accuracy-extra.js');
  const now = Date.parse('2026-12-14T10:00:00Z');
  const idle = wg.sessionIdleState({ startedAt: now - 2 * 3600000 }, now + 30 * 86400000, now);
  assert.equal(idle.idle, true);
  assert.equal(idle.idleMs, 2 * 3600000);
  const lic = require('../server-license-core.js');
  assert.equal(lic.formatLicenseRemaining(now, now).kind, 'expired');
  assert.equal(lic.resolveKeyExpiry({ storedExpiresAt: now, nowMs: now }).expired, true);
});

test('EB01/EB02 одно меню главного окна, editFlags и bmp/ico в модели', () => {
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(!main.includes('attachContextMenu(mainWin)'));
  assert.ok(main.includes('extraContextItems'));
  const P6 = require('../renderer/section-p6.js');
  const items = P6.contextMenuModel(
    { isEditable: true, selectionText: '', editFlags: { canCut: false, canPaste: false } },
    false,
  );
  assert.ok(!items.some((i) => i.id === 'cut' || i.id === 'paste'));
  const bmp = P6.contextMenuModel({ mediaType: 'image', srcURL: 'file:///C:/app/icon.bmp' }, false);
  assert.ok(bmp.some((i) => i.id === 'copy-image'));
});

test('EB03/EB04/EB10 свои файлы из ОС и drop, очередь с капом', () => {
  const A4 = require('../section-a4.js');
  assert.equal(A4.licensePathsFromArgv(['exe', 'C:\\x.blitz-license'], 'C:\\cwd').length, 1);
  const pkg = JSON.parse(read(path.join(SRC, 'package.json')));
  assert.ok(pkg.build.fileAssociations.some((f) => f.ext === 'blitz-license'));
  assert.ok(pkg.build.fileAssociations.some((f) => f.ext === 'wotbreplay'));
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(/pendingReplayPaths\.length < 200/.test(main));
  const exeHtml = read(path.join(SRC, 'renderer/index.html'));
  // 2.3.4: drop-импорт вынесен в renderer/drop-import230.js, статика за кодом.
  const dropMod = read(path.join(SRC, 'renderer/drop-import230.js'));
  assert.ok(dropMod.includes('window.blitz.importStats(')); // Ф31: peek до импорта
  assert.ok(dropMod.includes('peekTexts.has(jf) ? peekTexts.get(jf)'));
  assert.ok(exeHtml.includes('IS_WIDGET_SETTINGS'));
});

test('EB05 web drop-guard виджета, вторичных страниц и companion', () => {
  const web = read(path.join(WEB, 'index.html'));
  assert.ok((web.match(/addEventListener\('dragover'/g) || []).length > 1);
  assert.ok(read(path.join(WEB, 'privacy.html')).includes('dragover'));
  assert.ok(/drop[\s\S]{0,300}textContent/.test(read(path.join(WEB, 'companion.html'))));
});

test('EB07/EB08 argv long-path и --, нормализация вставки', () => {
  const A4 = require('../section-a4-core6.js');
  assert.equal(A4.replayPathsFromArgv(['exe', '\\\\?\\C:\\a.wotbreplay'], 'C:\\cwd').length, 1);
  assert.equal(A4.replayPathsFromArgv(['exe', '--', '-a.wotbreplay'], 'C:\\cwd').length, 1);
  const KeyLayout = require('../key-layout.js');
  const first12 = 'ABCDEFGHJKLM';
  const key =
    first12.slice(0, 4) +
    '-' +
    first12.slice(4, 8) +
    '-' +
    first12.slice(8, 12) +
    '-' +
    KeyLayout.keyChecksum(first12);
  assert.equal(KeyLayout.validateLicenseKey(key.replace(/-/g, '–')).ok, true);
  assert.equal(KeyLayout.fixApiKey('a'.repeat(16) + '\u200B' + 'a'.repeat(16)).rejected, false);
  const Layout = require('../widget-layout.js');
  const s = Layout.exportLayoutString(Layout.defaultLayout());
  assert.equal(Layout.importLayoutString(s.slice(0, 30) + '\n' + s.slice(30)).ok, true);
});

test('EB09 fallback-копирование: позиция и восстановление фокуса везде', () => {
  const sites = [
    read(path.join(SRC, 'renderer/index.html')),
    read(path.join(WEB, 'index.html')),
    read(path.join(WEB, 'web-features.js')),
    read(path.join(WEB, 'web-blitz.js')),
    read(path.join(WEB, 'companion.html')),
  ];
  for (const s of sites) {
    assert.ok(/ta\.style\.top/.test(s), 'textarea закреплена в углу');
    assert.ok(/prevFocus/.test(s), 'фокус восстанавливается');
  }
});
