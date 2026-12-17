// main-core230.test.cjs — распил main.js порция 1 (2.3.0,
// 13 Dec 2026): чистые функции/константы дословно в main-core230.js
// (543 строки), main 18495 -> 17968, cap ratchet снижен до факта.
// Известные значения ниже сняты с исходного main.js до выноса
// (golden до/после идентичен). Свежий store не нужен: модуль без
// Electron-состояния и замыканий на store.
// Запуск: node --test tools/main-core230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const M = require('../main-core230.js');
const ROOT = path.join(__dirname, '..');

test('main-core230: текст — safeFilePart/escapeHtmlText/plural', () => {
  assert.equal(M.safeFilePart('a/b c', 'x'), 'a-b-c');
  assert.equal(M.safeFilePart('', 'export'), 'export');
  assert.equal(M.safeFilePart(null, 'fb'), 'fb');
  assert.equal(M.escapeHtmlText('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  assert.deepEqual(
    [1, 2, 5, 11, 21, 101].map((n) => M.plural(n, 'бой', 'боя', 'боёв')),
    ['бой', 'боя', 'боёв', 'боёв', 'бой', 'бой'],
  );
});

test('main-core230: медали и константы окна/виджета', () => {
  // Ремонт gates/unit 13 Dec 2026: каталог вырос 91 -> 134 (own-иконки
  // и wg-этапы медалей, факт владельца); единый источник —
  // medals-catalog230.js, main-core230 реэкспортирует тот же объект,
  // каждый путь — существующий локальный файл, сети в каталоге нет.
  assert.equal(Object.keys(M.ACH_IMG_FALLBACK).length, 134);
  assert.equal(M.ACH_IMG_FALLBACK, require('../medals-catalog230.js').ACH_IMG_FALLBACK);
  for (const local of Object.values(M.ACH_IMG_FALLBACK)) {
    assert.ok(!/^https?:\/\//.test(local), 'сетевой путь в каталоге медалей: ' + local);
    assert.ok(
      fs.existsSync(path.join(ROOT, local.replace(/^\.\.\//, ''))),
      'нет файла медали: ' + local,
    );
  }
  assert.equal(
    M.ACH_IMG_FALLBACK.markOfMastery,
    '../assets/offline/achievements/wikia/markOfMastery.webp',
  );
  assert.deepEqual([M.FULL_W, M.FULL_H, M.WIDGET_H], [1120, 780, 48]);
  assert.deepEqual(M.WIDGET_SIZES, { compact: 360, medium: 440, wide: 560 });
  assert.equal(M.DAY_MS, 86400000);
});

test('main-core230: геометрия виджета и рестарт-лимит', () => {
  assert.equal(M.clampWidgetScale(0.1), 0.9); // UX 13 Dec: пол 90%
  assert.equal(M.clampWidgetScale(3), 2);
  assert.equal(M.clampWidgetScale(null), 1);
  assert.deepEqual(M.scaledWidgetSize(360, 48, 2), { w: 720, h: 96 });
  assert.deepEqual(M.widgetRestartDecision([], 1000000), {
    allow: true,
    delayMs: 1000,
    recent: 0,
  });
  assert.equal(M.widgetRestartDecision([999000, 999100, 999200], 1000000).allow, false);
  assert.deepEqual(M.sessionStreak([{ win: true }, { win: false }, { win: false }]), {
    kind: 'L',
    n: 2,
  });
  assert.ok(M.WIDGET_ROW_IDS.length > 0);
  assert.equal(M.defaultWidgetRows().length, M.WIDGET_ROW_IDS.length);
});

test('main-core230: игровой день 05:00 и сдвиги дат', () => {
  assert.equal(M.gameDayStr(new Date(2026, 11, 13, 4, 0).getTime()), '2026-12-12');
  assert.equal(M.gameDayStr(new Date(2026, 11, 13, 6, 0).getTime()), '2026-12-13');
  assert.equal(M.gameDayStr('junk'), '');
  assert.equal(M.gameDayShift('2026-12-13', 1), '2026-12-14');
  assert.equal(M.gameDayShift('2026-02-31', 1), '');
  assert.equal(M.gameDayShift('2026-01-01', -1), '2025-12-31');
});

test('main-core230: store — isStoreLike/assignStoreSafe/migrateStore', () => {
  // CV05/CV06/EI06-230: пустой primary не побеждает хороший .bak.
  assert.equal(M.isStoreLike({ settings: {} }), false);
  assert.equal(M.isStoreLike({ settings: {}, account: {}, career: {} }), false);
  assert.equal(M.isStoreLike({ account: {}, career: {}, topTanks: [] }), false);
  assert.equal(M.isStoreLike({ schemaVersion: 1, settings: {} }), false);
  // П24BB-MF03: известная настройка с пустым значением сама не store.
  assert.equal(M.isStoreLike({ settings: { nickname: '' } }), false);
  assert.equal(M.isStoreLike({ settings: { nickname: 'A' } }), true);
  assert.equal(M.isStoreLike({ account: { nickname: 'A' }, career: {}, topTanks: [] }), true);
  // Канон web (isStoreLike): слабый раздел сам не store, но с >=3
  // известными ключами схемы — store.
  assert.equal(M.isStoreLike({ tracking: { foo: 1 } }), false);
  assert.equal(M.isStoreLike({ tracking: { foo: 1 }, career: {}, topTanks: [] }), true);
  assert.equal(M.isStoreLike({}), false);
  assert.equal(M.isStoreLike([]), false);
  const tgt = { settings: { a: 1, b: 2 } };
  M.assignStoreSafe(
    tgt,
    JSON.parse('{"__proto__":{"polluted":1},"settings":{"b":3},"mode":"regular"}'),
  );
  assert.deepEqual(tgt, { settings: { a: 1, b: 3 }, mode: 'regular' });
  assert.equal({}.polluted, undefined);
  const mig = M.migrateStore({
    schemaVersion: 0,
    settings: { widgetStats: { winrate: false }, theme: 'metal_plate' },
  });
  assert.equal(mig.schemaVersion, M.STORE_SCHEMA_VERSION);
  assert.equal(mig.settings.theme, 'emblem');
  assert.equal(mig.settings.widgetRows.find((r) => r.id === 'winrate').on, false);
  assert.equal(M.migrateStore({ schemaVersion: 99, settings: {} }).schemaVersion, 99);
});

test('main-core230: ошибки WG — сообщение и классификация', () => {
  assert.match(
    M.wgApiErrorMessage({ error: { message: 'REQUEST_LIMIT_EXCEEDED', code: 407 } }, 'x'),
    /ограничило запросы/,
  );
  assert.match(
    M.wgApiErrorMessage(
      { error: { message: 'INVALID_APPLICATION_ID', code: 407, field: 'application_id' } },
      'x',
    ),
    /ключ/i,
  );
  assert.equal(
    M.classifyApiError(null, { error: { message: 'REQUEST_LIMIT_EXCEEDED' } }),
    'rate-limit',
  );
  assert.equal(M.classifyApiError(new Error('HTTP 503'), null), 'api-down');
  assert.equal(M.classifyApiError(new Error('ENOTFOUND api'), null), 'no-network');
  assert.equal(M.mapApiErrorKindToNew('no-network'), 'network');
  assert.equal(M.apiErrorNewKind({ kind: 'bad-key' }), 'auth');
  assert.deepEqual(M.STATS_RETRY_DELAYS_MS, [1000, 4000, 16000]);
  const j = M.jitteredDelay(1000);
  assert.ok(j >= 700 && j <= 1300);
});

test('main-core230: регистрация — build.files/asar/startup/catch, main требует модуль', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('main-core230.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('main-core230.js'), 'нет в asar-ordering.txt');
  const Startup = require('../startup230.js');
  assert.ok(Startup.ASAR_ORDERING.includes('main-core230.js'), 'нет в startup230');
  assert.equal(Startup.renderAsarOrdering(), ordering, 'asar-списки разошлись');
  const catchBase = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBase.files['main-core230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(main.includes("require('./main-core230.js')"), 'main не требует модуль');
  const lines = fs.readFileSync(path.join(ROOT, 'main-core230.js'), 'utf8').split('\n').length - 1;
  assert.ok(lines <= capFor('main-core230.js', 600), 'модуль сверх cap: ' + lines); // фаза32
});

test('BJ/CX/DN/DVnum-230: renderer plural самодостаточна без numOr0, EZ31 pct-ring reduced-motion', () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
  const src = html.match(/function plural\(n, one, few, many\)\{[^}]+\}/)[0];
  assert.ok(!src.includes('numOr0'), 'plural зависит от numOr0: extracted-контекст упадёт');
  const plural = require('node:vm').runInNewContext(
    '(' + src.replace('function plural', 'function') + ')',
  );
  const f = (n) => plural(n, 'бой', 'боя', 'боёв');
  assert.deepEqual([1, 2, 5, 11, 21, 111].map(f), ['бой', 'боя', 'боёв', 'боёв', 'бой', 'боёв']);
  assert.equal(f('2'), 'боя');
  assert.equal(f(true), 'боёв');
  assert.equal(f(Number.NaN), 'боёв');
  assert.equal(f(null), 'боёв');
  // EZ31: анимация кольца только с классом ring-anim — reduced-motion
  // гасит именно её, форма селектора ушла, поведение то же.
  assert.match(
    html,
    /@media \(prefers-reduced-motion: reduce\)\{\.pct-ring-val\.ring-anim\{animation:none\}\}/,
  );
  const fx = fs.readFileSync(path.join(ROOT, 'renderer/3d-effects.css'), 'utf8');
  const reduced = fx.slice(fx.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /\.pct-ring-val/);
});
