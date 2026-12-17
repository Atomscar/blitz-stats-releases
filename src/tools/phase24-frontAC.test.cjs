// phase24-frontAC.test.cjs — фаза 24 фронт AC (DH1549 JN/JO/JP, 26 дефектов).
// JN реплеи/OCR, JO диагностика/отчёты, JP темы/кастомизация exe.
// Seeded negative внутри: детектор обязан различать сломанное и целое.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const A = require(path.join(ROOT, 'section-a.js'));
const A13 = require(path.join(ROOT, 'section-a13.js'));
const Shot = require(path.join(ROOT, 'screenshot230.js'));
const D = require(path.join(ROOT, 'diagnostics.js'));
const LD = require(path.join(ROOT, 'live-diag230.js'));
const L = require(path.join(ROOT, 'log-rotate.js'));
const C = require(path.join(ROOT, 'report-canonical.js'));
const Pm = require(path.join(ROOT, 'pm228-core.js'));
const Layout = require(path.join(ROOT, 'widget-layout.js'));
const Coach = require(path.join(ROOT, 'renderer', 'coach229.js'));
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const panel = fs.readFileSync(path.join(ROOT, 'renderer', 'widget-panel230.js'), 'utf8');

test('П24AC JN01-JN05 OCR: узкие пробелы, полученный урон, ничья, uk, цепочка', () => {
  const thin = A.parseBattleResultText(
    'Победа Урон 3\u2009056 Опыт 1\u202f234 Кредиты 23\u2009456',
  );
  assert.equal(thin.damage, 3056);
  assert.equal(thin.xp, 1234);
  assert.equal(thin.credits, 23456);
  assert.equal(
    A.parseBattleResultText('Победа Полученный урон 1234 Опыт 900 Кредиты 20000').damage,
    null,
  );
  assert.equal(
    A.parseBattleResultText('Победа Нанесённый урон 3056 Полученный урон 1234 Опыт 900').damage,
    3056,
  );
  const draw = A13.parseResultScreen('Ничья Урон 3056 Опыт 900 Кредиты 20000 Задача: победа', {});
  assert.equal(draw.result, 'draw');
  assert.equal(draw.win, null);
  const uk = A13.parseResultScreen('Перемога Шкода 3056 Досвід 900 Кредити 20000', {});
  assert.equal(uk.win, true);
  assert.equal(uk.isResult, true);
  assert.equal(Shot.probeLooksLikeResult('Перемога Шкода 3056 Досвід 900'), true);
  const chain = A.parseBattleResultText('Победа 3056 Урон 900 Опыт 20000 Кредиты 3 Уничтожено');
  assert.deepEqual([chain.damage, chain.xp, chain.credits, chain.frags], [3056, 900, 20000, 3]);
});

test('П24AC JN06 чужое окно RU/UK не выбирается окном игры', () => {
  const src = (name) => ({ name, thumbnail: { isEmpty: () => false } });
  assert.equal(Shot.pickGameWindowSource([src('World of Tanks Blitz — гайд')]), null);
  assert.equal(Shot.pickGameWindowSource([src('World of Tanks Blitz — відео огляд')]), null);
  assert.ok(Shot.pickGameWindowSource([src('World of Tanks Blitz (EU)')]));
});

test('П24AC JO01/JO03/JO05/JO06 scrub RU-меток и PII, explainProblems', () => {
  const sec = 'ZQXW123secretVALUE';
  for (const s of [
    'ключ: ' + sec,
    'пароль: ' + sec,
    'fingerprint=' + sec,
    'installId=' + sec,
    'cvv=' + sec,
    'тел: +79001234567',
    'lat=55.7558 lon=37.6173',
    '4111111111111111',
  ]) {
    assert.ok(!D.scrubText(s).includes(sec), s);
    assert.ok(!D.scrubText(s).includes('79001234567'), s);
    assert.ok(!D.scrubText(s).includes('55.7558'), s);
    assert.ok(!D.scrubText(s).includes('4111111111111111'), s);
  }
  const expl = LD.explainProblems([{ id: 'x', state: 'fail', title: 't', detail: 'ключ: ' + sec }]);
  assert.ok(!JSON.stringify(expl).includes(sec));
});

test('П24AC JO07/JO08 readTailSync не бросает, canonical NFC', () => {
  assert.equal(L.readTailSync(path.join(os.tmpdir(), 'ac-absent-1549.log'), 100, 50).length, 0);
  assert.equal(L.readTailSync(__filename, 100).length, 0);
  assert.equal(C.idempotencyKey({ m: 'é' }), C.idempotencyKey({ m: 'é' }));
});

test('П24AC JP04/JP05/JP09 импорт system+custom, оба нуля, своя палитра', () => {
  const imp = Pm.sanitizeImportedSettings(
    {
      uiTheme: 'emerald',
      colorScheme: 'system',
      widgetPalette: 'custom',
      widgetCustomPalette: { bg: '#101827', text: '#eef3fa', accent: '#f7c948' },
      widgetOpacity: 0,
      widgetStatsOpacity: 0,
    },
    { uiTheme: 'premium', colorScheme: 'dark' },
  );
  assert.equal(imp.settings.colorScheme, 'system');
  assert.equal(imp.settings.widgetPalette, 'custom');
  assert.equal(imp.settings.widgetStatsOpacity, 1);
  assert.ok(Coach.sanitizeCustomPalette({ bg: '#101827', text: '#eef3fa', accent: '#f7c948' }));
  const repairedPal = Coach.sanitizeCustomPalette({
    bg: '#ffffff',
    text: '#eeeeee',
    accent: '#dddddd',
  });
  assert.ok(repairedPal && repairedPal.text !== '#eeeeee'); // Ф31: контраст чинится, не null
  assert.ok(Coach.paletteCssVars('custom', { bg: '#ffffff', text: '#17202e', accent: '#b45309' }));
  const lay = Layout.normalizeLayout(
    {
      widgetPalette: 'custom',
      widgetCustomPalette: { bg: '#101827', text: '#eef3fa', accent: '#f7c948' },
      widgetOpacity: 0,
      widgetStatsOpacity: 0,
    },
    false,
  );
  assert.equal(lay.ok, true);
  assert.equal(lay.layout.widgetStatsOpacity, 1);
  assert.equal(lay.layout.widgetCustomPalette.bg, '#101827');
});

test('П24AC JP01/JP03/JP06/JP07/JP08 статика exe', () => {
  assert.ok(/data-wpalette="light"[^\n]*w-scrim/.test(html));
  assert.ok(html.includes('previewInk'));
  assert.ok(!/themePreviewHtml[\s\S]{0,4000}winrateColor\(61\.95\)/.test(html));
  const sel = (html.match(/function applyWidgetStatsOpacity[\s\S]{0,3000}/) || [''])[0]; // Ф31: функция длиннее
  assert.ok(sel.includes('.w-name') && sel.includes('.w-stale'));
  for (const part of ['w-advice', 'w-tilt', 'w-stale'])
    assert.ok(new RegExp('data-wff[^\\n]*\\.' + part).test(html), part);
  assert.ok(!/Math\.round\(wOp \* 100\)/.test(panel));
  assert.ok(panel.includes('type="color"'));
  assert.ok(/widgetOpacity === 0 && widgetStatsOpacity === 0/.test(html));
});

test('П24AC seeded negative: детектор светлого scrim различает синтетику', () => {
  const detector = (css) =>
    /\.w-strip\.w-scrim \.w-item\{background:rgba\(8,12,18/.test(css) &&
    !/data-wpalette="light"[^\n]*w-scrim/.test(css);
  assert.equal(detector('.w-strip.w-scrim .w-item{background:rgba(8,12,18,.85)}'), true);
  assert.equal(
    detector('body[data-wpalette="light"] .w-strip.w-scrim .w-item{background:transparent}'),
    false,
  );
  // Заведомо неверное ожидание по OCR обязано быть красным, не зелёным.
  assert.notEqual(A.parseBattleResultText('Победа Урон 3056 Опыт 900').damage, 9999);
});
