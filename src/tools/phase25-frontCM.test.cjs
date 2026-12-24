// Фаза 25, фронт CM: ремонт DH2206 PQ/PR/PS, exe-поверхности.
// Свежие дефолты без переключателей; входы отличны от proof.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const idx = read('renderer/index.html');

test('parse-гейт inline exe', () => {
  const scripts = [
    ...idx.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  assert.ok(scripts.length > 0);
  for (const s of scripts) new vm.Script(s);
});

test('PS01-PS04 scrub: хвост секрета не уезжает, проза цела', () => {
  const { scrubText } = require(path.join(ROOT, 'diagnostics-scrub230.js'));
  for (const t of [
    'ключ активации WXYZ-1234-ABCD-5678 хвост',
    'лицензионный ключ QWER TYUI ASDF GHJK',
    'пассфраза: alpha bravo charlie',
    'mnemonic phrase one two three four',
    'backup codes ZXCV BNML KJHG FDSA',
    'код из смс 445566',
  ]) {
    const out = scrubText(t);
    assert.ok(!/WXYZ|QWER|TYUI|bravo|charlie|three|ZXCV|445566/.test(out), t + ' -> ' + out);
  }
  assert.strictEqual(
    scrubText('ключ лицензии неверный, введите другой'),
    'ключ лицензии неверный, введите другой',
  );
  assert.strictEqual(scrubText('seed phrase not set'), 'seed phrase=[скрыто]'); // фаза32: fail-closed, паритет web PS01
  assert.strictEqual(scrubText('пароль неверный'), 'пароль неверный');
});

test('PS05/PS06 единый класс локального пути', () => {
  const core = require(path.join(ROOT, 'ipc-validate-core230.js'));
  const ipc = require(path.join(ROOT, 'ipc-validate.js'));
  assert.strictEqual(core.licensePathError('D:\\keys\\my.blitz-license'), null);
  assert.ok(core.licensePathError('D:\\NUL.blitz-license'));
  assert.ok(core.licensePathError('D:\\a\\..\\b.blitz-license'));
  assert.ok(core.licensePathError('D:\\a\\x.blitz-license:ads'));
  assert.strictEqual(core.replayPathError('D:\\games\\replays'), null);
  assert.strictEqual(core.replayPathError('C:\\'), null);
  assert.ok(core.replayPathError('replays\\x.wotbreplay'));
  assert.ok(core.replayPathError('D:\\COM1\\x.wotbreplay'));
  assert.strictEqual(
    ipc.validateIpcPayload('import-replays-paths', [['D:\\games\\replays\\a.wotbreplay']]).ok,
    true,
  );
});

test('PQ доступность: кольцо, coarse, data-tip, меню, строки, сортировка', () => {
  assert.ok(idx.includes('.toggle button.on:focus-visible{outline-color:var(--on-accent)}'));
  assert.ok(idx.includes('.w-set-row button{min-height:44px'));
  assert.ok(idx.includes('input:not([type=checkbox]):not([type=radio]),select{min-height:44px}'));
  const tips = [
    ...idx.matchAll(/<(span|div|b|td|th|li|p|h2|h3)\b[^>]*data-tip="[^"]*"[^>]*>/g),
  ].filter((m) => !m[0].includes('tabindex') && !m[0].includes('aria-label'));
  assert.strictEqual(tips.length, 0);
  assert.ok(idx.includes("menu.addEventListener('focusin'"));
  assert.ok(idx.includes("announceLive(lbl + ' — строка '"));
  assert.ok(idx.includes('aria-label="Сортировать по показателю'));
  const panel = read('renderer/widget-panel230.js');
  assert.ok(panel.includes('aria-disabled="$' + '{ri === 0}"'));
  assert.ok(panel.includes('aria-disabled="$' + '{ri === rarr.length - 1}"'));
});

test('PR01/PR04/PR05/PR08 числа, время, dec2, bidi', () => {
  const grab = (re) => idx.match(re)[0];
  // biome-ignore lint/correctness/noUnusedVariables: S читает eval-сегмент uiLocale
  const S = { settings: { language: 'ru' } };
  // biome-ignore lint/security/noGlobalEval: сегмент собственного кода в тесте
  const uiLocale = eval(
    '(' + grab(/function uiLocale\(\)\{[^\n]+/).replace('function uiLocale', 'function') + '\n)',
  );
  // biome-ignore lint/security/noGlobalEval: сегмент собственного кода в тесте
  const numOr0 = eval(
    '(' + grab(/function numOr0\(v\)\{[^\n]+/).replace('function numOr0', 'function') + '\n)',
  );
  // biome-ignore lint/security/noGlobalEval: сегмент собственного кода в тесте
  const plural = eval(
    '(' +
      grab(/function plural\(n, one, few, many\)\{[^\n]+/).replace('function plural', 'function') +
      '\n)',
  );
  const relSrc = idx.slice(
    idx.indexOf('function relAgoText230'),
    idx.indexOf('\n}\n', idx.indexOf('function relAgoText230')) + 3,
  );
  // biome-ignore lint/security/noGlobalEval: сегмент собственного кода в тесте
  const relAgoText230 = eval(relSrc + ';relAgoText230');
  assert.strictEqual(numOr0('1\u00a0234\u202f567,5'), 1234567.5);
  assert.strictEqual(numOr0('2 00'), 0);
  assert.strictEqual(numOr0('мусор'), 0);
  assert.strictEqual(relAgoText230(60e3), '1 минуту назад');
  assert.strictEqual(relAgoText230(90 * 60e3), '1 час 30 минут назад');
  assert.strictEqual(relAgoText230(47 * 36e5), '47 часов назад');
  assert.strictEqual(relAgoText230(50 * 36e5), '2 дня 2 часа назад');
  assert.strictEqual(relAgoText230(5 * 864e5), '5 дней назад');
  assert.ok(!idx.includes("kind === 'dec2' ? Math.abs(r).toFixed(2)"));
  assert.ok(idx.includes('fmtDec230(Math.abs(r), 2)'));
  assert.ok(idx.includes('<bdi>${esc((S.clan.tag'));
  assert.ok(idx.includes('escHtml')); // Ф31: форма ушла в ядро
  assert.strictEqual(typeof uiLocale, 'function');
  assert.strictEqual(typeof plural, 'function');
});

test('PR02/PR06 сортировка с локалью и evoPct по языку', () => {
  assert.ok(!read('product-aggregates230.js').includes('nameOf(a).localeCompare(nameOf(b))'));
  const core3 = read('renderer/p1-features-core3.js');
  assert.ok(!core3.includes("localeCompare(String(y.nickname || '')))"));
  const core2 = require(path.join(ROOT, 'renderer/p1-features-core2.js'));
  const pts = [
    { date: '2026-12-01', winrate: 61.95, battles: 10 },
    { date: '2026-12-02', winrate: 62.5, battles: 12 },
  ];
  const en = core2.evolutionSvg(pts, { lang: 'en' });
  const ru = core2.evolutionSvg(pts, { lang: 'ru' });
  assert.ok(en.includes('61.95%'), 'en точка');
  assert.ok(ru.includes('61,95%'), 'ru запятая');
});

test('PR03 диалоги main через словарь ru/en/uk', () => {
  const main = read('main.js');
  const dialogs = (main.match(/dialog\.showMessageBox/g) || []).length;
  const localized = (main.match(/trU\(/g) || []).length;
  assert.ok(dialogs > 0 && localized >= dialogs, dialogs + '/' + localized);
  const { I18N } = require(path.join(ROOT, 'section-a-i18n230.js'));
  for (const lang of ['ru', 'en', 'uk']) {
    const keys = Object.keys(I18N[lang]).filter((k) => k.startsWith('dialog.'));
    assert.ok(keys.length >= 50, lang + ' ' + keys.length);
  }
  assert.notStrictEqual(I18N.en['dialog.closeQ'], I18N.ru['dialog.closeQ']);
  assert.notStrictEqual(I18N.uk['dialog.closeQ'], I18N.ru['dialog.closeQ']);
  assert.ok(!main.includes("message: 'Закрыть Blitz Stats?'"));
});
