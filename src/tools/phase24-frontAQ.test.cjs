// phase24-frontAQ.test.cjs — фаза 24, фронт AQ: ремонт DH1649
// KX/KY/KZ (16 дефектов). Значения известные, выдуманные;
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
const toast = read(path.join(ROOT, 'renderer/toast.html'));
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

test('KX01/KX02: автозапуск не перебазирует трекинг сессии, час 00–04 сбрасывает', () => {
  const onLaunch = main.slice(
    main.indexOf('onLaunch: (ev) => {'),
    main.indexOf('onExit: (ev) => {'),
  );
  assert.ok(onLaunch.includes('store.tracking') && onLaunch.includes('sameSessionTracking'));
  const start = main.slice(main.indexOf('async function startTracking(opts) {'));
  assert.ok(start.slice(0, start.indexOf('fetchTankStats')).includes('store.tracking'));
  assert.ok(main.includes('startTracking({ force: true })')); // явный сброс
  assert.ok(main.includes('if (!startedValid && sessDay === today) return false;'));
});

test('KX03/KX06: агрегат попапа суммирует бои и before первого, сброс привязан к сессии', () => {
  assert.ok(!/battles:\s*pendingCount > 1 \? pendingCount/.test(toast));
  assert.ok(toast.includes('sesWinrateBefore: prevQ'));
  assert.ok(toast.includes('tank: pendingCount > 1 ? null : d.tank'));
  assert.ok(webUi.includes('resetSesArmedNow()') && webUi.includes('wResetArmedNow()'));
  assert.ok(webUi.includes('S.session&&S.session.startedAt'));
});

test('KX04/KX05: web не выдумывает поражения/ничьи, серия знает словарь исхода', () => {
  assert.ok(webBlitz.includes('!winsUnknown &&\n    lossesDelta != null'));
  const core = require(path.join(ROOT, 'main-core230.js'));
  assert.equal(core.sessionStreak([{ result: 'loss', win: true }]).kind, null);
  assert.equal(core.sessionStreak([{ result: 'WIN' }, { result: 'victory' }]).kind, 'W');
  assert.equal(core.sessionStreak([{ result: 'draw', win: false }, { result: 'draw' }]).kind, 'D');
  assert.equal(core.sessionStreak([{ result: 'defeat' }, { win: false }]).kind, 'L');
});

test('KY01: занятость через aria-disabled, присваиваний disabled=true нет', () => {
  for (const ui of [exeUi, webUi]) {
    assert.ok((ui.match(/\.disabled\s*=\s*true/g) || []).length <= 1); // Ф31: только пропуск онбординга web
    assert.ok(ui.includes('function setAriaDisabled(el, v)'));
    assert.ok(ui.includes('closest(\'[aria-disabled="true"]\')'));
  }
  // Поведение хелпера на фейковом элементе: фокус не трогается.
  const seg = exeUi.slice(
    exeUi.indexOf('function setAriaDisabled'),
    exeUi.indexOf('function announceLive'),
  );
  const attrs = {};
  const el = {
    disabled: true,
    setAttribute: (k, v) => {
      attrs[k] = v;
    },
    getAttribute: (k) => attrs[k] ?? null,
    removeAttribute: (k) => {
      delete attrs[k];
    },
  };
  const fn = new Function('document', seg + '\nreturn { setAriaDisabled, isAriaDisabled };');
  const h = fn({ addEventListener: () => {} });
  h.setAriaDisabled(el, true);
  assert.equal(attrs['aria-disabled'], 'true');
  assert.equal(h.isAriaDisabled(el), true);
  h.setAriaDisabled(el, false);
  assert.equal(attrs['aria-disabled'], 'false');
});

test('KY02–KY06: раскрытия, светлая тема, язык, coarse 44px, тосты вне live/inert', () => {
  for (const ui of [exeUi, webUi]) {
    assert.ok(
      ui.includes(
        'id="btnShowSessionTanks" aria-expanded="false" aria-controls="sessionTanksBody"', // Ф31: id тела
      ),
    );
    assert.ok(ui.includes('id="btnCmpClose" title="Закрыть сравнение')); // Ф31: подпись называет действие
    assert.ok(!ui.includes('id="toastRoot" aria-live'));
    assert.ok(/#toastRoot.*el\.inert = open/.test(ui)); // Ф31: тосты под модалкой inert
    const coarseAt = ui.lastIndexOf('@media (pointer:coarse)');
    const coarse = ui.slice(coarseAt, coarseAt + 6000); // Ф31: сенсорный блок последний
    assert.ok(
      coarse.includes('.toast-close') &&
        coarse.includes('.w-row button') &&
        coarse.includes('.veh-cols label'),
    );
  }
  assert.ok(webUi.includes('body[data-scheme="light"] #tooltip b{color:#9a3412}'));
  const langBtns = webUi.match(/<button[^>]*data-lang="[^"]*"[^>]*>/g) || [];
  assert.equal(langBtns.length, 6);
  assert.ok(langBtns.every((b) => b.includes('aria-pressed') && /\slang=/.test(b)));
  assert.ok(!/id="diagDot"[^>]*padding:2px 4px/.test(webUi));
});

test('KZ01: экспортная чистка скрывает percent/fullwidth/entity, обычное цело', () => {
  const a4 = require(path.join(ROOT, 'section-a4.js'));
  const p1 = require(path.join(WEB, 'p1-features.js'));
  assert.ok(!String(a4.stripSecrets('https://x.test/?api%4bey=FAKEVAL123')).includes('FAKEVAL123'));
  assert.ok(!String(a4.stripSecrets('ＡＰＩＫＥＹ=FAKEVAL123')).includes('FAKEVAL123'));
  assert.ok(
    !String(p1.stripBundleSecrets('https://x.test/?application%5Fid=FAKEVAL123')).includes(
      'FAKEVAL123',
    ),
  );
  assert.ok(!String(p1.stripBundleSecrets('apiKey&#61;FAKEVAL123')).includes('FAKEVAL123'));
  assert.equal(a4.stripSecrets('скидка 100%41 и ＦＵＬＬ текст'), 'скидка 100%41 и ＦＵＬＬ текст');
  assert.equal(
    p1.stripBundleSecrets('обычная заметка без секретов'),
    'обычная заметка без секретов',
  );
});

test('KZ02–KZ04: CSV getter, skipped widgetPosByDisplay, localStrip', () => {
  const pm = require(path.join(ROOT, 'pm228.js'));
  const rows = [['a']];
  Object.defineProperty(rows, '1', {
    get() {
      throw new Error('y');
    },
  });
  rows.length = 2;
  assert.ok(pm.buildCsv(rows).includes('"a"'));
  const a4 = require(path.join(ROOT, 'section-a4.js'));
  const bad = a4.applySettingsBackup(
    {},
    a4.parseSettingsBackup(
      JSON.stringify({
        kind: 'blitz-stats-settings-backup',
        version: 1,
        settings: {},
        widgetLayout: { widgetPosByDisplay: { d1: { x: 'bad', y: 1 } } },
      }),
    ),
  );
  assert.ok(bad.skipped.some((s) => String(s.field).includes('widgetPosByDisplay')));
  assert.ok(webBlitz.includes('DH1649-KZ04'));
  assert.ok(webBlitz.includes('DH1649-KZ02'));
});

test('seeded negative: детекторы различают неисправленные формы', () => {
  assert.ok(/\.disabled\s*=\s*true/.test('btn.disabled=true;'));
  assert.ok(/id="toastRoot" aria-live/.test('<div id="toastRoot" aria-live="polite"></div>'));
  const core = require(path.join(ROOT, 'main-core230.js'));
  assert.notEqual(core.sessionStreak([{ win: true }, { win: true }]).kind, 'L');
});
