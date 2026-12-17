// Пакет 5 (п.11): юнит-тесты украшений виджета — пресеты, экспорт/импорт
// раскладки одной строкой, профили, шрифты/масштаб, CountUp, skeleton.
// Запуск: node tools/widget-layout.test.cjs
'use strict';
const assert = require('node:assert');
const L = require('../widget-layout.js');

let n = 0;
function ok(cond, msg) {
  n++;
  assert.ok(cond, msg);
}
function eq(a, b, msg) {
  n++;
  assert.deepStrictEqual(a, b, msg);
}

// --- пресеты: все валидны, средний урон всегда включён, цвета не трогаем ---
eq(
  L.PRESETS.map((p) => p.id),
  ['standard', 'compact', 'session', 'stream', 'minimum'],
  'пять пресетов',
);
for (const p of L.PRESETS) {
  const norm = L.normalizeLayout(p.layout, true);
  ok(norm.ok, 'пресет ' + p.id + ' проходит строгую валидацию: ' + norm.error);
  ok(
    p.layout.widgetRows.find((r) => r.id === 'damage').on,
    'пресет ' + p.id + ': ср. урон включён',
  );
  ok(
    p.layout.widgetColorThresholds === null,
    'пресет ' + p.id + ' несёт пороги цветов (П23BN-FU07: standard — как при установке)',
  );
  eq(L.matchPreset(p.layout), p.id, 'пресет ' + p.id + ' распознаётся как активный');
}
eq(L.presetById('stream').layout.widgetScale, 1.3, 'стрим — масштаб 130% (ПВ п.7)');
eq(L.presetById('compact').layout.view, 'mini', 'компакт — вид «Минимум»');
eq(L.presetById('нет-такого'), null, 'неизвестный пресет — null');
// Ручная правка после пресета: пресет больше не «активен», ничего не ломается.
const manual = Object.assign({}, L.presetById('session').layout, { widgetFontSize: 'large' });
eq(L.matchPreset(manual), null, 'ручная правка снимает активный пресет');
ok(L.normalizeLayout(manual, true).ok, 'ручная раскладка валидна');
// Дефолт = пресет «Обычный», свежий store — 3 колонки.
eq(
  L.defaultLayout()
    .widgetRows.filter((r) => r.on)
    .map((r) => r.id),
  ['battles', 'damage', 'winrate'],
  'свежий store — ровно 3 колонки',
);
eq(L.defaultLayout().widgetFontFamily, 'default', 'шрифт по умолчанию — как было');
eq(L.defaultLayout().widgetTextScale, 1, 'масштаб цифр по умолчанию 100%');
eq(L.defaultLayout().widgetCountUp, true, 'CountUp по умолчанию включён');

// --- экспорт -> импорт идентичен; секреты не попадают ---
const settingsWithSecrets = Object.assign({}, L.presetById('stream').layout, {
  apiKey: 'SECRET-WG-KEY',
  aiKey: 'SECRET-AI',
  geminiKey: 'SECRET-GEMINI',
  nickname: 'PlayerOne',
  widgetColorThresholds: { winrate: [70, 60, 50, 40], damage: [2200, 1800, 1400, 1000] },
});
const fromSettings = L.layoutFromSettings(settingsWithSecrets, 'session');
const exported = L.exportLayoutString(fromSettings);
ok(exported.indexOf('BLITZW1.') === 0, 'экспорт с префиксом BLITZW1.');
ok(!exported.includes('SECRET'), 'секретов в строке нет (base64 тоже не прячет их)');
const decoded = Buffer.from(exported.split('.')[1], 'base64url').toString('utf8');
ok(!decoded.includes('SECRET') && !decoded.includes('PlayerOne'), 'в payload нет ключей и ника');
ok(
  decoded.includes('widgetColorThresholds'),
  'пороги цветов входят в экспорт раскладки (П23BN-FU07)',
);
const imported = L.importLayoutString(exported);
ok(imported.ok, 'импорт своей строки проходит: ' + imported.error);
eq(imported.layout, fromSettings, 'экспорт -> импорт идентичен');
eq(L.exportLayoutString(imported.layout), exported, 'повторный экспорт — та же строка');

// --- битая строка отклонена, текущие настройки не трогаются ---
const before = L.layoutFromSettings(L.presetById('compact').layout, 'mini');
for (const bad of [
  '',
  '   ',
  'привет',
  'BLITZW1.',
  'BLITZW1.abc',
  'BLITZW1.abc.00000000',
  exported.slice(0, -3),
  exported.replace(/.$/, exported.endsWith('0') ? '1' : '0'),
  exported.replace('BLITZW1.', 'BLITZW2.'),
  'BLITZW1.' + 'A'.repeat(9000) + '.00000000',
  null,
  42,
]) {
  const r = L.importLayoutString(bad);
  ok(!r.ok && r.layout === null && r.error, 'битая строка отклонена: ' + String(bad).slice(0, 24));
}
eq(before, L.layoutFromSettings(L.presetById('compact').layout, 'mini'), 'текущая раскладка цела');
// Подделанный payload с верной чексуммой, но чужим ключом/значением — отказ.
function forge(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'BLITZW1.' + payload + '.' + ('0000000' + h.toString(16)).slice(-8);
}
ok(!L.importLayoutString(forge({ v: 1, layout: { apiKey: 'x' } })).ok, 'чужой ключ — отказ');
ok(
  !L.importLayoutString(forge({ v: 1, layout: { widgetOpacity: 5 } })).ok,
  'значение вне диапазона — отказ',
);
ok(
  !L.importLayoutString(forge({ v: 1, layout: { widgetFontFamily: 'comic-sans' } })).ok,
  'шрифт не из OFL-списка — отказ',
);
ok(!L.importLayoutString(forge({ v: 2, layout: {} })).ok, 'чужая версия — отказ');
ok(
  !L.importLayoutString(
    forge({
      v: 1,
      layout: {
        widgetRows: [
          { id: 'damage', on: true, sep: false },
          { id: 'damage', on: true, sep: false },
        ],
      },
    }),
  ).ok,
  'дубль строки — отказ',
);
// ПВИД2-229: частичная раскладка в strict-импорте — отказ целиком,
// а не молчаливый сброс остальных ключей в дефолт.
const partial = L.importLayoutString(forge({ v: 1, layout: { view: 'session' } }));
ok(!partial.ok && partial.layout === null, 'частичная раскладка — отказ (ПВИД2-229)');
ok(!L.normalizeLayout({ view: 'mini' }, true).ok, 'strict без всех ключей — отказ');
// ПВ п.8а: ср. урон в импорте отключается, как остальные (полная раскладка).
const dmgOffLayout = L.defaultLayout();
dmgOffLayout.widgetRows = dmgOffLayout.widgetRows.map((r) =>
  r.id === 'damage' ? { id: r.id, on: false, sep: false } : r,
);
const dmgOff = L.importLayoutString(forge({ v: 1, layout: dmgOffLayout }));
ok(
  dmgOff.ok && !dmgOff.layout.widgetRows.find((r) => r.id === 'damage').on,
  'ср. урон выключается (ПВ п.8а)',
);

// --- профили: сохранение, переключение, переименование, удаление ---
let profiles = [];
let r = L.addProfile(profiles, '  Мой   стрим ', L.presetById('stream').layout, 'id1');
ok(r.ok, 'профиль создан');
profiles = r.profiles;
eq(profiles[0].name, 'Мой стрим', 'имя нормализовано');
ok(!L.addProfile(profiles, 'мой стрим', {}, 'id2').ok, 'дубль имени (без регистра) — отказ');
ok(!L.addProfile(profiles, '   ', {}, 'id2').ok, 'пустое имя — отказ');
ok(!L.addProfile(profiles, 'x'.repeat(33), {}, 'id2').ok, 'длинное имя — отказ');
r = L.addProfile(profiles, 'Сессия', L.presetById('session').layout, 'id2');
ok(r.ok, 'второй профиль создан');
profiles = r.profiles;
eq(
  L.matchProfile(profiles, L.presetById('stream').layout),
  'id1',
  'активный профиль по совпадению',
);
eq(
  L.matchProfile(profiles, L.presetById('compact').layout),
  null,
  'чужая раскладка — нет активного',
);
r = L.renameProfile(profiles, 'id2', 'Вечерняя сессия');
ok(r.ok && r.profiles[1].name === 'Вечерняя сессия', 'переименование работает');
profiles = r.profiles;
ok(!L.renameProfile(profiles, 'id2', 'Мой стрим').ok, 'переименование в дубль — отказ');
ok(!L.renameProfile(profiles, 'нет', 'Имя').ok, 'переименование несуществующего — отказ');
r = L.updateProfile(profiles, 'id1', L.presetById('compact').layout);
ok(r.ok, 'обновление профиля текущей раскладкой');
profiles = r.profiles;
eq(L.matchProfile(profiles, L.presetById('compact').layout), 'id1', 'обновлённый профиль активен');
r = L.removeProfile(profiles, 'id1');
ok(r.ok && r.profiles.length === 1, 'удаление работает');
profiles = r.profiles;
ok(!L.removeProfile(profiles, 'id1').ok, 'повторное удаление — честный отказ');
// Мусор в store чинится, а не роняет: битые профили отбрасываются.
eq(L.normalizeProfiles('мусор'), [], 'не-массив профилей — пусто');
eq(
  L.normalizeProfiles([{ id: 'a', name: 'A', layout: {} }, { name: 'без id' }, null]).length,
  1,
  'битые профили отброшены',
);
const many = Array.from({ length: 20 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, layout: {} }));
eq(L.normalizeProfiles(many).length, L.MAX_PROFILES, 'потолок профилей');

// --- шрифты и масштаб цифр ---
eq(
  L.FONT_FAMILIES.map((f) => f[0]),
  ['default', 'onest', 'manrope', 'jetbrains', 'russo'] /* П25BU-NW02 дубль Inter убран */,
  'только встроенные OFL-шрифты',
);
eq(L.TEXT_SCALES, [0.9, 1, 1.1, 1.25], 'масштаб цифр — фиксированные шаги');
eq(
  L.normalizeLayout({ widgetTextScale: 1.13 }, false).layout.widgetScale,
  1.1,
  'масштаб цифр сворачивается в масштаб плашки (ПВ п.7)',
);
ok(
  !L.normalizeLayout({ widgetTextScale: 2 }, true).ok,
  'строгий импорт: масштаб 200% цифр — отказ',
);

// --- CountUp: финальное значение точное, промежуточные внутри отрезка ---
eq(L.countUpText('61,95%', '62,04%', 1), '62,04%', 'финал — точная строка');
eq(L.countUpText('61,95%', '62,04%', 0), '61,95%', 'старт — старое значение');
eq(L.countUpText('1 841', '1 856', 1), '1 856', 'финал с пробелом тысяч точен');
eq(L.countUpText('В3', 'В4', 0.5), 'В4', 'серия не анимируется — сразу финал');
eq(L.countUpText('2:34', '2:40', 0.5), '2:40', 'время жизни не анимируется');
eq(L.countUpText('—', '61,95%', 0.5), '61,95%', 'из «—» не анимируем');
for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
  const mid = L.parseCountValue(L.countUpText('61,95%', '62,04%', t));
  ok(mid.value >= 61.95 && mid.value <= 62.04, 'промежуточное внутри отрезка t=' + t);
  const midDown = L.parseCountValue(L.countUpText('62,04%', '61,95%', t));
  ok(midDown.value >= 61.95 && midDown.value <= 62.04, 'вниз — тоже внутри отрезка t=' + t);
}
ok(L.shouldCountUp({ enabled: true, fromText: '61,95%', toText: '62,04%' }), 'CountUp разрешён');
ok(
  !L.shouldCountUp({ enabled: false, fromText: '61,95%', toText: '62,04%' }),
  'выключатель работает',
);
ok(
  !L.shouldCountUp({ enabled: true, reducedMotion: true, fromText: '61,95%', toText: '62,04%' }),
  'reduced-motion отключает',
);
ok(
  !L.shouldCountUp({ enabled: true, settingsPreview: true, fromText: '61,95%', toText: '62,04%' }),
  'превью настроек не анимируется',
);
ok(
  !L.shouldCountUp({ enabled: true, fromText: '61,95%', toText: '61,95%' }),
  'без изменения — нет анимации',
);
eq(L.formatCountValue(39071, 0, ''), '39 071', 'группировка тысяч пробелом');

// --- skeleton: только честная загрузка, не пустая сессия ---
ok(
  L.shouldShowSkeleton({ hasAccount: true, hasCareer: false, loading: true }),
  'загрузка без карьеры — skeleton',
);
ok(
  L.shouldShowSkeleton({
    hasAccount: true,
    hasCareer: false,
    loading: false,
    hasGoodData: false,
    hasError: false,
  }),
  'первый запуск без данных и ошибки — skeleton',
);
ok(
  !L.shouldShowSkeleton({ hasAccount: true, hasCareer: true, loading: true }),
  'карьера есть (пустая сессия «Ожидание боёв...») — без skeleton',
);
ok(
  !L.shouldShowSkeleton({ hasAccount: true, hasCareer: false, loading: false, hasError: true }),
  'ошибка загрузки — не skeleton, а честное состояние',
);
ok(
  !L.shouldShowSkeleton({ hasAccount: false, hasCareer: false, loading: true }),
  'нет аккаунта — не skeleton',
);

// --- ПВИД2-229: боевые строки, честный strict, мусор не «стандарт» ---
eq(L.ROW_IDS.length, 14, 'единый список строк — 14, с боевыми');
eq(L.defaultLayout().widgetRows.length, 14, 'дефолтные строки — 14');
const battleOn = L.defaultLayout();
battleOn.widgetRows = battleOn.widgetRows.map((r) =>
  r.id === 'battleDamage' || r.id === 'battleAssist' ? { id: r.id, on: true, sep: true } : r,
);
const battleRound = L.importLayoutString(L.exportLayoutString(battleOn));
ok(
  battleRound.ok &&
    battleRound.layout.widgetRows.some((r) => r.id === 'battleDamage' && r.on) &&
    battleRound.layout.widgetRows.some((r) => r.id === 'battleAssist' && r.on),
  'экспорт/импорт не теряет включённые боевые строки',
);
ok(
  L.layoutFromSettings({ widgetRows: battleOn.widgetRows }, 'main').widgetRows.some(
    (r) => r.id === 'battleDamage' && r.on,
  ),
  'layoutFromSettings сохраняет боевые строки',
);
// Legacy-экспорт до ПВИД2-229: 11 строк без боевых — принимается,
// боевые добираются выключенными; частичные обычные строки — отказ.
const legacyLayout = L.defaultLayout();
legacyLayout.widgetRows = legacyLayout.widgetRows.filter(
  (r) => ['battleDamage', 'battleAssist', 'battleBlocked'].indexOf(r.id) < 0,
);
const legacy = L.importLayoutString(forge({ v: 1, layout: legacyLayout }));
ok(legacy.ok && legacy.layout.widgetRows.length === 14, 'legacy-экспорт 11 строк принимается');
const partialRows = L.defaultLayout();
partialRows.widgetRows = [{ id: 'damage', on: true, sep: false }];
ok(!L.normalizeLayout(partialRows, true).ok, 'strict частичные строки — отказ');
eq(L.matchPreset(null), null, 'matchPreset(null) не стандарт');
eq(L.matchPreset({ widgetScale: 'x' }), null, 'matchPreset(мусор) не стандарт');
eq(
  L.matchProfile([{ id: 'p1', name: 'A', layout: {} }], null),
  null,
  'matchProfile(null) не совпадает',
);
ok(
  !L.addProfile([{ id: 'p1', name: 'A', layout: {} }], 'B', {}, 'p1').ok,
  'addProfile дубль id — отказ',
);
ok(!L.addProfile([], 'B', {}, 'x'.repeat(65)).ok, 'addProfile id>64 — отказ');
ok(L.addProfile([], 'B', {}, 'x'.repeat(64)).ok, 'addProfile id=64 — можно');
eq(L.foldSizeControls(null, 'medium', 'medium', 1), 1, 'fold scale=null -> 1');
eq(L.foldSizeControls('', 'medium', 'medium', 1), 1, 'fold scale="" -> 1');
eq(L.foldSizeControls(1, 'medium', 'medium', null), 1, 'fold textScale=null не сжимает');
ok(
  !L.normalizeLayout(Object.assign(L.defaultLayout(), { widgetTextScale: '1.1' }), true).ok,
  'strict textScale строкой — отказ',
);
const presetCopy = L.presetById('compact');
presetCopy.layout.widgetScale = 1.99;
presetCopy.layout.widgetRows[0].on = false;
eq(
  L.presetById('compact').layout.widgetScale,
  0.9,
  'presetById отдаёт копию, пресет цел (BQ06: пол 90%)',
);
eq(L.cleanProfileName('A\u202EB'), null, 'имя профиля с bidi-override — отказ');
eq(L.cleanProfileName('A\u200BB'), null, 'имя профиля с zero-width — отказ');
eq(L.formatCountValue(NaN, 2, '%'), '—', 'formatCountValue NaN — честное «—»');
ok(!L.formatCountValue(1, 101, '').includes('NaN'), 'formatCountValue decimals>100 без throw');
const migGuard = L.migrateSizeControls({
  widgetScale: 1.3,
  widgetSizeControlsMigratedPv228: 'true',
});
ok(
  migGuard.migrated === false && migGuard.settings.widgetScale === 1.3,
  'guard-строка миграции не повторяется',
);

// ПМУТ230 W1/W4/W6: границы ровно на пороге.
eq(L.foldSizeControls(2, 'wide', 'large', 1.25), 2, 'W1: масштаб упирается в 2, не в 1.5');
eq(L.cleanProfileName('x'.repeat(32)), 'x'.repeat(32), 'W4: имя ровно 32 валидно');
eq(L.cleanProfileName('x'.repeat(33)), null, 'W4: имя 33 — отказ');
eq(
  L.normalizeLayout({ widgetOpacity: 0.55 }).layout.widgetOpacity,
  0.55,
  'W6: opacity округляется до 0.01, не до 0.1',
);
// ПФАЗ230: formatCountValue на экспоненте — «—», не «1e+308,undefined».
eq(L.formatCountValue(1e308, 6, '%'), '—', 'formatCountValue 1e308 — честное «—»');
eq(L.formatCountValue(61.95, 2, '%'), '61,95%', 'formatCountValue обычный процент цел');

console.log('widget-layout: ' + n + '/' + n + ' PASS');
