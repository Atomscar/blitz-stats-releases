// phase23-frontAK.test.cjs — ремонт CS/CT/CU поиска 08:54 (фаза 23, фронт AK).
// Реальные модули + статика мест без Electron; seeded negative:
// старые формулы/пути обязаны НЕ проходить критерии.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exe = read(path.join(SRC, 'renderer/index.html'));
const toast = read(path.join(SRC, 'renderer/toast.html'));
const web = test.readNeighbour(path.join(WEB, 'index.html'));
const main = read(path.join(SRC, 'main.js'));
const Diag = require('../diagnostics.js');
const AtomicWrite = require('../atomic-write.js');
const UpdateAttempts = require('../update-attempts230.js');
const TankImage = require('../renderer/tank-image230.js');

function lum(hex) {
  const h = hex.replace('#', '');
  const c = [0, 2, 4]
    .map((i) => parseInt(h.substr(i, 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const cr = (a, b) => {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

test('CS01: светлый попап — все переопределённые цвета >=4.5 на #eef1f5, seeded старые <4.5', () => {
  for (const c of ['#92600a', '#9a3412', '#166534', '#b91c1c', '#1d4ed8', '#7c3aed', '#0369a1']) {
    assert.ok(cr(c, '#eef1f5') >= 4.5, c + ' ' + cr(c, '#eef1f5'));
  }
  for (const c of ['#ffd166', '#ffb347', '#3fce62', '#ff9d9d']) {
    assert.ok(cr(c, '#eef1f5') < 4.5, 'seeded ' + c);
  }
  for (const sel of ['.record', '.medals .medal', '.row2 b', '.streak.win', '.streak.loss']) {
    assert.ok(toast.includes('body:is([data-ui-theme="light"],[data-scheme="light"]) ' + sel), sel); // Ф31: :is() форма светлой темы
  }
});

test('CS02/CS03/CS05: web forced-colors паритет, prefers-contrast вес темы, cmp-best маркер везде', () => {
  const webFc = web.slice(
    web.indexOf('@media (forced-colors: active)'),
    web.indexOf('@media (prefers-contrast: more)'),
  );
  for (const s of [
    'pct-ring-val',
    'chart-line',
    '#tooltip',
    '.w-settings',
    '.cmdk-modal',
    '.progress',
    '.p1-bar',
    '.cmp-best',
  ]) {
    assert.ok(webFc.includes(s), s);
  }
  for (const src of [exe, web]) {
    assert.match(src, /prefers-contrast: more\)\{\s*body\[data-ui-theme\] \.hint[^}]*!important/);
    assert.ok(src.includes('<span class="sr-only">лучшее значение: </span>')); // Ф31: sr-only, не aria-label на td (П29QR29-QR01)
    // Ф31: cmp-best ячейка обязана нести sr-only маркер рядом.
    assert.ok(
      !/<td class="\$\{w===side\?'cmp-best':''\}"[^>]*>\$\{row\.fmt/.test(src),
      'seeded: cmp-best без sr-only маркера остался',
    );
  }
  const p6 = read(path.join(SRC, 'renderer/section-p6-ui.js'));
  assert.ok(
    p6.includes('<span class="sr-only">лучшее значение: </span>') && p6.includes("'✓ <span"),
  );
});

test('CS04: обе иконки-кнопки удаления с aria-label', () => {
  const btns = exe.match(/<button[^>]*data-del-(?:replay|hist)[^>]*>✕<\/button>/g) || [];
  assert.equal(btns.length, 2);
  // Ф31: доступное имя с контекстом (дата/танк/карта, DH0746D16-WW05).
  for (const b of btns)
    assert.ok(
      b.includes('aria-label="') &&
        (b.includes('Удалить эту запись') ||
          b.includes('escHtml(delLabelWW)') ||
          b.includes('Удалить запись журнала от')),
      b,
    );
});

test('CT01: scrub скрывает профиль во всех формах пути, seeded обычный текст цел', () => {
  const cases = [
    String.raw`C:\\Users\\Ivan Petrov\\AppData\\store.json`,
    String.raw`\\?\C:\Users\Ivan\store.json`,
    String.raw`\\?\UNC\server\share\Ivan\store.json`,
    'D:/Profiles/Ivan Petrov/AppData/store.json',
    String.raw`E:\Data\Ivan Petrov\AppData\Roaming\store.json`,
    String.raw`C:\Documents and Settings\Ivan Petrov\store.json`,
    String.raw`\\server\share\Ivan\store.json`,
    String.raw`C:\Users\Ivan Petrov\AppData`,
  ];
  for (const c of cases) {
    const out = Diag.scrubText(c);
    assert.ok(!out.includes('Ivan'), c + ' -> ' + out);
    assert.ok(!out.includes('server'), c + ' -> ' + out);
  }
  assert.equal(Diag.scrubText('серия побед: 5'), 'серия побед: 5');
});

test('CT02/CT03: BOM журнала, карантин дедуп+бюджет, гигантский журнал кап', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak-ct-'));
  try {
    const jf = path.join(dir, 'update-attempts.json');
    const j1 = UpdateAttempts.createJournal({ filePath: jf });
    j1.start({ fromVersion: '2.2.9', toVersion: '2.3.0' });
    fs.writeFileSync(jf, '﻿' + fs.readFileSync(jf, 'utf8'));
    const j2 = UpdateAttempts.createJournal({ filePath: jf });
    assert.equal(j2.attempts().length, 1);
    assert.equal(j2.loadError(), null);
    fs.writeFileSync(jf, '{broken');
    for (let i = 0; i < 4; i++)
      UpdateAttempts.createJournal({ filePath: jf, now: () => 1700000000000 + i * 1000 });
    const copies = fs.readdirSync(dir).filter((n) => n.includes('.corrupt-'));
    assert.equal(copies.length, 1, copies.join(','));
    const big = path.join(dir, 'big.json');
    fs.writeFileSync(big, '{' + 'x'.repeat(3 * 1024 * 1024));
    UpdateAttempts.createJournal({ filePath: big, now: () => 1700000100000 });
    const bigCopies = fs.readdirSync(dir).filter((n) => n.startsWith('big.json.corrupt-'));
    const bytes = bigCopies.reduce((s, n) => s + fs.statSync(path.join(dir, n)).size, 0);
    assert.ok(bytes <= 1024 * 1024, String(bytes));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CT04/CT07/CT08: лицензия проверяет диск, хвост лога по offset, .bak виден', () => {
  const sites = [...main.matchAll(/flushSaveStoreSync\(\); \/\/ Y16/g)].map((m) => m.index);
  assert.equal(sites.length, 4);
  for (const i of [sites[0], sites[1], sites[3]]) {
    const tail = main.slice(i, i + 900);
    assert.ok(
      tail.includes('storePrimarySaveError()') && tail.includes('lastSaveError'),
      tail.slice(0, 200),
    );
    assert.ok(tail.indexOf('ok: false') < tail.indexOf('ok: true'), 'отказ раньше успеха');
  }
  const tailSeg = main.slice(
    main.indexOf('function diagErrorLogTail()'),
    main.indexOf('function diagErrorLogTail()') + 700,
  );
  assert.ok(tailSeg.includes('readTailSync') && tailSeg.includes('64 * 1024'));
  assert.ok(!tailSeg.includes("readFileSync(errorLogPath, 'utf8')"));
  assert.ok(main.includes('lastSaveError = lastBakSaveError'));
  assert.ok(main.includes('storeBakSaveError: lastBakSaveError'));
  assert.ok(!main.includes('await writeStoreFileAsync(json, seq); lastSaveError = null'));
});

test('CT05/CT06: древний невалидный tmp чистится, свежий новее цели живёт, длинное имя пишется', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ak-atomic-'));
  try {
    const target = path.join(dir, 'store.json');
    fs.writeFileSync(target, '{"ok":1}');
    const day = 864e5;
    const oldTmp = target + '.tmp-123-1-abcdef12';
    fs.writeFileSync(oldTmp, '{invalid');
    fs.utimesSync(target, new Date(Date.now() - 40 * day), new Date(Date.now() - 40 * day));
    fs.utimesSync(oldTmp, new Date(Date.now() - 39 * day), new Date(Date.now() - 39 * day));
    AtomicWrite.pruneStaleTmpSync(fs, target);
    assert.ok(!fs.existsSync(oldTmp), 'древний tmp убран');
    // Свежий tmp новее цели — окно краша, не трогаем.
    const freshTmp = target + '.tmp-123-2-abcdef12';
    fs.writeFileSync(freshTmp, '{"v":2}');
    AtomicWrite.pruneStaleTmpSync(fs, target);
    assert.ok(fs.existsSync(freshTmp), 'свежий tmp сохранён');
    // Длинные имена: ascii 250 и кириллица (байты >200).
    for (const name of ['a'.repeat(245) + '.json', 'я'.repeat(120) + '.json']) {
      const p = path.join(dir, name);
      AtomicWrite.writeAtomicSync(fs, p, '{}');
      assert.equal(fs.readFileSync(p, 'utf8'), '{}');
    }
    const leftovers = fs
      .readdirSync(dir)
      .filter((n) => n.includes('.tmp-') && !n.startsWith('store.json'));
    assert.deepEqual(leftovers, [], 'хэш-tmp не остался после записи');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CU01-CU03: exe safeImgSrc пустой/traversal/svg, web статика цепочки медалей', () => {
  assert.equal(TankImage.safeImgSrc(''), '');
  assert.equal(TankImage.safeImgSrc(null), '');
  // П28MO28-MO03: запрещённый адрес любого вида — '' для fallback
  // медали, плашка только финальным fallback вызывающего.
  assert.equal(TankImage.safeImgSrc('assets/../../secret.png'), '');
  assert.equal(TankImage.safeImgSrc('data:image/svg+xml;utf8,<svg onload=alert(1)>'), '');
  assert.equal(TankImage.resolveTankImage({ tankId: '../../secret' }).src, TankImage.PLACEHOLDER);
  assert.ok(web.includes("cur.endsWith('/' + fb)"));
  assert.ok(web.includes('function validTankIdWeb'));
  assert.ok(!web.includes('if(fb && img.src !== fb)'), 'seeded: старое сравнение осталось');
});

test('CU04-CU09: lazy/onerror/шрифт/логотип/флаг поименно', () => {
  assert.match(
    web,
    /<h2>\$\{\(p && p\.image\)[\s\S]{0,320}?tankImg\(\{[\s\S]{0,320}?data-img-err="tank"/, // Ф31: ошибка картинки делегирована data-img-err
  ); // DH1024-EQ02: заголовок через tankImg
  const cell = exe.slice(
    exe.indexOf('function tankCellHtml'),
    exe.indexOf('function tankCellHtml') + 900,
  );
  // Ф31: lazy везде для иконок танков (П26EG-UO09), класс через imgCls.
  assert.ok(cell.includes('const lazy =') && cell.includes('loading="lazy"'));
  assert.ok(
    web.includes(
      '<img draggable="false" src="$' +
        '{t.img}" alt="" loading="lazy" decoding="async" data-img-err="hide">',
    ),
  ); // Ф31: fallback превью темы делегирован
  assert.ok(read(path.join(WEB, 'assets/fonts.css')).includes("'JetBrains Mono Fallback'"));
  assert.ok(fs.existsSync(path.join(WEB, 'assets/fonts/OFL-onest.txt')));
  assert.ok(fs.statSync(path.join(SRC, 'assets/logo-3d-104.webp')).size <= 16384);
  assert.ok(exe.includes('../assets/logo-3d-104.webp'));
  assert.ok(!exe.includes('<img src="../assets/logo-3d.webp"'), 'seeded: большой логотип в шапке');
  assert.match(exe, /<img draggable="false" class="tank-flag"[^>]*data-img-err="remove">/); // Ф31: флаг делегирован
});
