// 2.3.0: метка свежести фактов у совета в попапе после боя.
// main шлёт freshnessLabel (external-p1-230 adviceFreshness) в
// battle-toast / battle-toast-update; toast.html обязан её показать
// рядом с советом, а старый payload без метки — честное
// «время данных неизвестно», не выдуманное время.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const toastHtml = fs.readFileSync(path.join(ROOT, 'renderer', 'toast.html'), 'utf8');
const mainJs = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const P1 = require(path.join(ROOT, 'external-p1-230.js'));

// Минимальный DOM: инлайн-скрипты toast.html исполняются как есть,
// рендер читаем из innerHTML. reduced-motion включён — count-up,
// конфетти и вращение не шумят таймерами.
function loadToast() {
  const handlers = {};
  const toastEl = {
    id: 'toast',
    className: '',
    innerHTML: '',
    isConnected: true,
    classList: { add() {}, remove() {} },
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener(name, fn) {
      handlers[name] = fn;
    },
  };
  const liveEl = { textContent: '' };
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    location: { href: 'file:///toast.html' },
    document: {
      documentElement: { lang: 'ru' },
      // Попап вешает document error-ловушку — harness обязан её принять.
      addEventListener() {},
      getElementById(id) {
        if (id === 'toast') return toastEl;
        if (id === 'live') return liveEl;
        return null;
      },
    },
    matchMedia() {
      return { matches: true, addEventListener() {} };
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.addEventListener = () => {};
  sandbox.window.blitz = {
    getState: () => Promise.resolve({ settings: { language: 'ru', confetti: false } }),
    onBattleToast() {},
    onBattleToastUpdate() {},
    closeBattleToast() {},
    battleToastHover() {},
    openSessionTab() {},
    openTankCard() {},
    logRendererError() {},
  };
  vm.createContext(sandbox);
  const inline = [...toastHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(inline.length >= 2, 'инлайн-скрипты попапа найдены');
  for (const code of inline) vm.runInContext(code, sandbox);
  assert.equal(typeof sandbox.__showBattleToast, 'function');
  assert.equal(typeof sandbox.__updateBattleToast, 'function');
  return { sandbox, toastEl, handlers };
}

const BASE = {
  win: true,
  battles: 1,
  battleId: 42,
  tank: 'ИС-7',
  damage: 2500,
  frags: 2,
  xp: 850,
  durationMs: 0,
};

test('попап: известная метка «данные на 14:32» видна рядом с советом', () => {
  const { sandbox, toastEl } = loadToast();
  sandbox.__showBattleToast({
    ...BASE,
    advice: 'Держись второй линии.',
    freshnessLabel: 'данные на 14:32',
  });
  assert.ok(
    toastEl.innerHTML.includes(
      '<span class="lbl">Совет (локальный совет):</span> Держись второй линии. ' + // DH1806D16-ZGG05 источник назван
        '<span class="fresh">(данные на 14:32)</span>',
    ),
    toastEl.innerHTML,
  );
});

test('попап: battle-toast-update заменяет совет и метку того же боя', () => {
  const { sandbox, toastEl } = loadToast();
  sandbox.__showBattleToast({
    ...BASE,
    advice: 'Локальный совет.',
    freshnessLabel: 'данные на 14:30',
  });
  sandbox.__updateBattleToast({
    battleId: 42,
    advice: 'Совет шлюза.',
    freshnessLabel: 'данные на 14:32',
  });
  assert.ok(toastEl.innerHTML.includes('Совет шлюза.'));
  assert.ok(toastEl.innerHTML.includes('<span class="fresh">(данные на 14:32)</span>'));
  assert.ok(!toastEl.innerHTML.includes('14:30'));
  // Чужой бой метку не перетирает.
  sandbox.__updateBattleToast({
    battleId: 99,
    advice: 'Чужой совет.',
    freshnessLabel: 'данные на 23:59',
  });
  assert.ok(!toastEl.innerHTML.includes('Чужой совет'));
  assert.ok(toastEl.innerHTML.includes('(данные на 14:32)'));
});

test('попап: старый payload без метки — «время данных неизвестно», без выдуманного времени', () => {
  const { sandbox, toastEl } = loadToast();
  sandbox.__showBattleToast({ ...BASE, advice: 'Совет без метки.' });
  assert.ok(
    toastEl.innerHTML.includes('<span class="fresh">(время данных неизвестно)</span>'),
    toastEl.innerHTML,
  );
  assert.ok(!/\d{2}:\d{2}/.test(toastEl.innerHTML), 'время не выдумано');
});

test('попап: устаревшая метка показывается как есть', () => {
  const { sandbox, toastEl } = loadToast();
  sandbox.__showBattleToast({
    ...BASE,
    advice: 'Локальный совет по старым цифрам.',
    freshnessLabel: 'данные на 09:15 — устарели (300 мин назад)',
  });
  assert.ok(
    toastEl.innerHTML.includes(
      '<span class="fresh">(данные на 09:15 — устарели (300 мин назад))</span>',
    ),
  );
});

test('попап: мусорная/невозможная метка не печатается, честный unknown', () => {
  for (const bad of [
    'данные на 99:99',
    'данные на 24:00',
    '<script>alert(1)</script>',
    'свежо!',
    1432,
    null,
    { label: 'данные на 14:32' },
  ]) {
    const { sandbox, toastEl } = loadToast();
    sandbox.__showBattleToast({ ...BASE, advice: 'Совет.', freshnessLabel: bad });
    assert.ok(
      toastEl.innerHTML.includes('<span class="fresh">(время данных неизвестно)</span>'),
      String(bad),
    );
    assert.ok(!toastEl.innerHTML.includes('<script>alert'), String(bad));
    assert.ok(!toastEl.innerHTML.includes('99:99'), String(bad));
  }
});

test('попап: без совета метки нет (метка живёт у совета, не сама по себе)', () => {
  const { sandbox, toastEl } = loadToast();
  sandbox.__showBattleToast({ ...BASE, advice: null, freshnessLabel: 'данные на 14:32' });
  assert.ok(!toastEl.innerHTML.includes('class="fresh"'));
  assert.ok(!toastEl.innerHTML.includes('14:32'));
});

test('контракт main→попап: метка adviceFreshness на известном времени доходит до рендера', () => {
  // Известные значения: замер за 5 минут до now, окно свежести 60 мин.
  const now = new Date(2026, 11, 13, 14, 37, 0).getTime();
  const fresh = P1.adviceFreshness(now - 5 * 60000, { now, maxAgeMs: 60 * 60000 });
  assert.equal(fresh.state, 'fresh');
  assert.equal(fresh.label, 'данные на 14:32');
  const { sandbox, toastEl } = loadToast();
  sandbox.__showBattleToast({ ...BASE, advice: 'Совет.', freshnessLabel: fresh.label });
  assert.ok(toastEl.innerHTML.includes('<span class="fresh">(данные на 14:32)</span>'));
  const unknown = P1.adviceFreshness(null, { now });
  assert.equal(unknown.label, 'время данных неизвестно');
});

test('main: начальный локальный совет и апгрейд шлюза несут freshnessLabel', () => {
  // Апгрейд шлюза следом за показом (существующий путь).
  assert.ok(
    mainJs.includes(
      // DH1806D16-ZGG05: sendPush + adviceSource, метка та же.
      "sendPush(toastWin, 'battle-toast-update', { battleId: lastBattle.id, advice: checked.text, adviceSource: 'gateway', freshnessLabel: fresh.label })",
    ),
  );
  // Начальный показ: локальный совет сразу с меткой тех же фактов,
  // а не «неизвестно» до прихода шлюза.
  const show = mainJs.slice(mainJs.indexOf('function showBattleToast(data)'));
  const showBody = show.slice(0, show.indexOf('\nfunction setWidgetMode'));
  assert.ok(showBody.includes('data.freshnessLabel'), 'showBattleToast ставит метку');
  assert.ok(showBody.includes('adviceFreshnessNow(60 * 60000)'), 'та же свежесть, что у виджета');
});

test('попап: геометрия, автозакрытие, hover-пауза и reduced-motion не тронуты меткой', () => {
  // Распил main.js порция 3 (2.3.0): TOAST_W/TOAST_H дословно в main-core3-230.js.
  const core3 = fs.readFileSync(path.join(__dirname, '..', 'main-core3-230.js'), 'utf8');
  assert.ok(core3.includes('const TOAST_W = 452, TOAST_H = 292'));
  assert.ok(toastHtml.includes('max-height: min(284px, calc(100vh - 8px))')); // ПDH0126D16-TA01
  assert.ok(toastHtml.includes("toast.addEventListener('mouseenter'"));
  assert.ok(toastHtml.includes("toast.addEventListener('mouseleave'"));
  assert.ok(toastHtml.includes('function armTimer(ms)'));
  const freshCss = toastHtml.match(/\.advice \.fresh \{[^}]+\}/);
  assert.ok(freshCss, 'стиль метки есть');
  assert.ok(!/animation|transition|position:\s*(absolute|fixed)/.test(freshCss[0]));
  const media = toastHtml.slice(toastHtml.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(media.includes('#toast, #toast.win, #toast.loss { animation: none; }'));
});
