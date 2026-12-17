// ipc-parity-co230.test.cjs — П23CO-HT02..HT09: гейт паритета IPC.
// preload (invoke) = ipc-specs (валидатор) = обработчики main/wiring:
// канал без спецификации или с другой арностью обработчика роняет тест,
// а не кнопку покупателя. Seeded negative — подсаженный канал/арность
// обязаны находиться тем же детектором.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { IPC_SPECS } = require('../ipc-specs.js');
const {
  TOAST_CHANNELS,
  WIDGET_CHANNELS,
  WIDGET_SETTINGS_CHANNELS,
  channelAllowedForWindow,
} = require('../main-core4-230.js'); // П28LF28-LF01: паритет allowlist окон

const ROOT = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');

// Каналы invoke из preload: invokeWithTimeout('канал', ...) в одну и
// несколько строк.
function preloadChannels(source) {
  return new Set([...source.matchAll(/invokeWithTimeout\(\s*'([a-z0-9-]+)'/g)].map((m) => m[1]));
}
// Обработчики: ipcMain.handle / d.ipcMain.handle / registerChannel с
// параметрами (event, ...args). Арность = число параметров минус event.
function handlerArity(sources) {
  const out = new Map();
  const re =
    /(?:ipcMain|d\.ipcMain)\.handle\('([a-z0-9-]+)'\s*,\s*(?:async\s*)?\(([^)]*)\)|registerChannel\('([a-z0-9-]+)'\s*,\s*(?:async\s*)?\(([^)]*)\)/g;
  for (const source of sources) {
    for (const m of source.matchAll(re)) {
      const channel = m[1] || m[3];
      const params = (m[2] || m[4] || '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      out.set(channel, Math.max(0, params.length - 1));
    }
  }
  return out;
}
function specArgs(channel) {
  const entry = IPC_SPECS[channel];
  if (!entry) return null;
  return Array.isArray(entry) ? entry : entry.args;
}
function parityProblems(preload, handlers) {
  const problems = [];
  for (const channel of preload) {
    if (!specArgs(channel)) problems.push(channel + ': нет спецификации валидатора');
  }
  for (const [channel, arity] of handlers) {
    const args = specArgs(channel);
    if (!args) problems.push(channel + ': обработчик без спецификации');
    else if (arity !== args.length)
      /* П26EE-UH03: исключение scout-battle убрано вместе с каналом */
      problems.push(channel + ': арность обработчика ' + arity + ' != спецификации ' + args.length);
  }
  for (const channel of Object.keys(IPC_SPECS)) {
    const entry = IPC_SPECS[channel];
    const isPush = !Array.isArray(entry) && entry.direction === 'push';
    if (!isPush && !handlers.has(channel))
      problems.push(channel + ': спецификация без обработчика');
    if (!isPush && !preload.has(channel))
      problems.push(channel + ': спецификация без preload-вызова');
  }
  return problems;
}

test('П23CO: паритет preload = спецификация = обработчик по всем каналам', () => {
  const preload = preloadChannels(read('preload.js'));
  const handlers = handlerArity(
    fs
      .readdirSync(ROOT)
      .filter((name) => name.endsWith('.js'))
      .map((name) => read(name)),
  );
  assert.ok(preload.size >= 130, 'каналов preload подозрительно мало: ' + preload.size);
  assert.deepEqual(parityProblems(preload, handlers), []);
});

test('П23CO seeded negative: подсаженный канал и арность находятся', () => {
  const preload = preloadChannels(read('preload.js'));
  const handlers = handlerArity([read('main.js'), read('wiring230.js')]);
  const seededPreload = new Set(preload);
  seededPreload.add('seeded-no-spec-channel');
  assert.ok(
    parityProblems(seededPreload, handlers).some((p) => p.includes('seeded-no-spec-channel')),
    'подсаженный канал без спецификации не найден',
  );
  const seededHandlers = new Map(handlers);
  seededHandlers.set('export-png', 1);
  assert.ok(
    parityProblems(preload, seededHandlers).some((p) => p.startsWith('export-png:')),
    'подсаженная арность export-png не найдена',
  );
});

// П28LF28-LF01: канал, заведённый для плашки/тоста, обязан быть
// разрешён своему окну, иначе обёртка IPC в main режет вызов с
// forbidden-window до обработчика (так умер move-widget-by из
// П28KU28-KW02: preload+спецификация+обработчик были, allowlist —
// нет). Класс: widget/toast-имя канала => allowlist своего окна;
// записи allowlist без preload-вызова — мёртвые, тоже проблема.
// П28MS28-MS08: widget-layout — канал панели настроек/главного окна
// (профили/импорт раскладки), плашке сознательно закрыт; эвристика по
// имени обязана знать это исключение, а не требовать канал плашке.
const WIDGET_NAME_NOT_PLAQUE = new Set(['widget-layout']);
function windowAllowlistProblems(preload, sets, allowedFor) {
  const problems = [];
  for (const channel of preload) {
    if (
      channel.includes('widget') &&
      !WIDGET_NAME_NOT_PLAQUE.has(channel) &&
      !allowedFor(channel, 'widget')
    )
      problems.push(channel + ': widget-канал не разрешён окну виджета');
    if (channel.includes('toast') && !allowedFor(channel, 'toast'))
      problems.push(channel + ': toast-канал не разрешён окну тоста');
  }
  for (const [kind, set] of Object.entries(sets)) {
    for (const channel of set) {
      if (!preload.has(channel)) problems.push(channel + ': мёртвая запись allowlist окна ' + kind);
    }
  }
  return problems;
}
const WINDOW_SETS = {
  widget: WIDGET_CHANNELS,
  toast: TOAST_CHANNELS,
  'widget-settings': WIDGET_SETTINGS_CHANNELS,
};

test('П28LF28-LF01: widget/toast-каналы разрешены своим окнам, allowlist без мёртвых записей', () => {
  const preload = preloadChannels(read('preload.js'));
  assert.deepEqual(windowAllowlistProblems(preload, WINDOW_SETS, channelAllowedForWindow), []);
  assert.equal(channelAllowedForWindow('move-widget-by', 'widget'), true);
  // Чужим окнам канал плашки не открывается: настройки и тост — нет.
  assert.equal(channelAllowedForWindow('move-widget-by', 'widget-settings'), false);
  assert.equal(channelAllowedForWindow('move-widget-by', 'toast'), false);
  // П28MS28-MS08: исключение эвристики честно закрыто плашке и открыто панели.
  assert.equal(channelAllowedForWindow('widget-layout', 'widget'), false);
  assert.equal(channelAllowedForWindow('widget-layout', 'widget-settings'), true);
});

test('П28LF28-LF01 seeded negative: подсаженный widget-канал и мёртвая запись находятся', () => {
  const preload = preloadChannels(read('preload.js'));
  const seededPreload = new Set(preload);
  seededPreload.add('seeded-widget-channel');
  assert.ok(
    windowAllowlistProblems(seededPreload, WINDOW_SETS, channelAllowedForWindow).some((p) =>
      p.includes('seeded-widget-channel'),
    ),
    'подсаженный widget-канал без allowlist не найден',
  );
  const seededSets = {
    ...WINDOW_SETS,
    widget: new Set([...WIDGET_CHANNELS, 'seeded-dead-channel']),
  };
  assert.ok(
    windowAllowlistProblems(preload, seededSets, channelAllowedForWindow).some((p) =>
      p.includes('seeded-dead-channel'),
    ),
    'подсаженная мёртвая запись allowlist не найдена',
  );
});
