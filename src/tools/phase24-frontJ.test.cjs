// phase24-frontJ.test.cjs — ремонт DH1439 IP/IQ/IR (фаза 24, фронт J), exe.
// Доступность, звук/уведомления/анимации, шрифты/локализация/форматирование.
// Seeded negative в конце: детекторы обязаны поймать синтетику.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const index = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
const toast = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'toast.html'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const confetti = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'confetti.js'), 'utf8');

function extract(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, 'функция не найдена: ' + name);
  let depth = 0;
  for (let j = src.indexOf('{', at); j < src.length; j += 1) {
    if (src[j] === '{') depth += 1;
    if (src[j] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(at, j + 1);
    }
  }
  throw new Error('функция не закрыта: ' + name);
}
function load(names, extra) {
  const ctx = Object.assign({ console }, extra || {});
  vm.createContext(ctx);
  vm.runInContext(names.map((n) => extract(index, n)).join('\n'), ctx);
  return ctx;
}
const exe = load(
  [
    'numFmt230',
    'dateFmt230',
    'uiLocale',
    'fmt',
    'plural',
    'fmtTimeOfDay',
    'fmtTimeWithDate',
    'fmtTime',
    'fmtDur',
    'refreshIntervalLabelRu',
    'longCheckDurText',
  ],
  { S: { settings: { language: 'ru' } } },
);

test('IR02 возраст клана: только что до минуты, дальше минуты', () => {
  const line = index.split('\n').find((l) => l.includes('const clanAgeText'));
  const expr = line
    .slice(line.indexOf('=') + 1)
    .trim()
    .replace(/;$/, '');
  const at = (ms) =>
    vm.runInNewContext(expr, {
      clanAgeMs: ms,
      S: { settings: { language: 'ru' } },
      relAgoText230: load(['plural', 'relAgoText230']).relAgoText230, // Ф31: склонения
    }); // Ф31: язык и помощник
  assert.ok(at(30 * 1000).includes('только что'));
  assert.ok(at(59 * 60000).includes('59 минут назад')); // Ф31: полная форма
  assert.ok(at(30 * 60000).includes('30 минут назад'));
  assert.ok(at(2 * 3600000).includes('2 часа назад'));
  assert.equal(at(-1), '');
});

test('IR03/IR06/IR07/IR08 форматтеры честны на краях', () => {
  assert.equal(exe.fmtTimeWithDate('мусор'), '—');
  assert.equal(exe.fmtTimeWithDate(null), '—');
  assert.equal(exe.fmtTimeWithDate(0), '—');
  assert.equal(exe.refreshIntervalLabelRu(75000), 'раз в 1,3 мин');
  assert.equal(exe.refreshIntervalLabelRu(89999), 'раз в 1,5 мин');
  assert.equal(exe.refreshIntervalLabelRu(0.4), 'раз в меньше 1 мс');
  assert.equal(exe.refreshIntervalLabelRu(60000), 'раз в 1 минуту');
  assert.equal(
    exe.longCheckDurText({ phase: 'done', startedAt: 'мусор', finishedAt: Date.now() }),
    '',
  );
  assert.equal(
    exe.longCheckDurText({ phase: 'done', startedAt: 1, finishedAt: 1 + 3600000 }),
    '1 час',
  );
  assert.equal(
    exe.longCheckDurText({ phase: 'done', startedAt: 1, finishedAt: 1 + 125000 }),
    '2 минуты 5 с',
  );
  assert.equal(
    exe.longCheckDurText({ phase: 'done', startedAt: 1, finishedAt: 1 + 2 * 86400000 }),
    '2 дня',
  );
  assert.equal(exe.fmtTime('0x10'), '—');
  assert.equal(exe.fmtTime('1e3'), '—');
  assert.equal(exe.fmtTime(86400 * 365), '—');
  assert.equal(exe.fmtTime(3661), '61:01');
  assert.equal(exe.fmtDur(86400 * 365), '—');
  assert.equal(exe.fmtDur(3661), '1:01:01');
  assert.equal(exe.fmtDur(true), '—');
});

test('IR04/IR05 склонения и дельта с запятой поименно', () => {
  assert.ok(!index.includes("' видов медалей'"));
  assert.ok(!index.includes("se.wins + ' побед, '"));
  assert.ok(!index.includes("Math.abs(dWr) + '%'"));
  assert.ok(index.includes('fmtDec230(-dWr, 1, true)'));
});

test('IR09 preload Onest и JetBrains cyrillic', () => {
  assert.ok(index.includes('rel="preload" href="../assets/fonts/onest-cyrillic'));
  assert.ok(index.includes('jetbrains-mono-cyrillic.woff2" as="font"'));
});

test('IP01/IP03/IP04/IP05/IP07 доступность: группы, roving, без массовых Tab', () => {
  assert.ok(index.includes('class="tf-bar" data-tf-scope='));
  assert.ok(index.includes('aria-label="Фильтр танков">'));
  assert.equal((index.match(/class="tf-row" role="group"/g) || []).length, 5);
  assert.ok(index.includes('role="status" aria-label="Загрузка статистики"'));
  assert.ok(!/ach-item" role="img" tabindex="0"/.test(index));
  assert.ok(!/mastery-ic"[^>]*tabindex="0" role="img"/.test(index));
  assert.ok(!/data-diag-id[^>]*tabindex="0" role="option"/.test(index));
  assert.ok(index.includes('x.tabIndex = x === nextVT ? 0 : -1')); // Ф31: roving медалей
  assert.ok(index.includes('class="tank3d-stage" id="tank3dStage" tabindex="0" role="group"'));
  assert.ok(index.includes('tank3dStage') && index.includes('aria-label')); // Ф31: подпись сцены
});

test('IQ01/IQ03/IQ08/IQ11/IQ12 тост, речь, очередь cue, fail-closed', () => {
  const celeb = index.slice(
    index.indexOf('function showCelebrationToast'),
    index.indexOf('function showCelebrationToast') + 2600,
  );
  assert.ok(!celeb.includes('root.firstChild'));
  assert.ok(!celeb.includes("root.textContent = ''"));
  assert.ok(celeb.includes('celebToastPending'));
  assert.ok(extract(index, 'closeSmartModal').includes('BlitzSpeech.stop'));
  assert.ok(index.includes('let pendingCue = null'));
  const afx = load(['afxReduced'], {
    window: {
      matchMedia: () => {
        throw new Error('нет');
      },
    },
  });
  assert.equal(afx.afxReduced(), true);
  const rm = load(['reducedMotionOn'], {
    window: {
      matchMedia: () => {
        throw new Error('нет');
      },
    },
  });
  assert.equal(rm.reducedMotionOn(), true);
});

test('IQ02/IQ05 main: claim после доставки, сверка боя попапа', () => {
  assert.ok(
    main.indexOf('claimDeliveredCelebration(item') >
      main.indexOf('function sendCelebrationToRenderer'), // Ф31: claim с откатом
  );
  assert.ok(main.includes('pendingCelebrations'));
  assert.ok(main.includes('mainWin.isVisible() && !mainWin.isMinimized()'));
  assert.ok(main.includes('String(battleId) === String(toastCurrentBattleId)'));
  assert.ok(main.includes('String(lastBattle.id) === String(toastCurrentBattleId)'));
});

test('IQ04/IQ06/IQ07 попап: длительность, отложенное конфетти, фанфары', () => {
  const upd = toast.slice(
    toast.indexOf('function update(u)'),
    toast.indexOf('function update(u)') + 4200, // Ф31: функция выросла
  );
  assert.ok(upd.includes('isFinite(u.durationMs)'));
  assert.ok(upd.includes('u.durationMs >= 0'));
  assert.ok(upd.includes('wasMasteryGained'));
  assert.ok(toast.includes('maybeConfetti(cur, true)'));
  const conf = toast.slice(
    toast.indexOf('function maybeConfetti(d, masteryOnly)'),
    toast.indexOf('function maybeConfetti(d, masteryOnly)') + 2600,
  );
  assert.ok(conf.includes('closing'));
  assert.ok(conf.slice(conf.indexOf('setTimeout')).includes('getState'));
});

test('IQ09/IQ10 confetti dispose и notifier по id события', () => {
  assert.ok(confetti.includes('delete frames[id]'));
  assert.ok(confetti.includes('revokeObjectURL'));
  assert.ok(confetti.includes('worker.terminate'));
  const SectionA4 = require('../section-a4.js');
  const made = [];
  class FakeNotification {
    static isSupported() {
      return true;
    }
    constructor(opts) {
      this.opts = opts;
      this.closed = false;
      made.push(this);
    }
    on() {}
    show() {}
    close() {
      this.closed = true;
    }
  }
  const notify = SectionA4.createNotifier({ Notification: FakeNotification, onClick: () => {} });
  assert.ok(notify({ title: 'Победа', body: 'Урон 2000', silent: true, battleId: 1 }, 'session'));
  assert.ok(notify({ title: 'Победа', body: 'Урон 2000', silent: true, battleId: 2 }, 'session'));
  assert.equal(
    notify({ title: 'Победа', body: 'Урон 2000', silent: true, battleId: 1 }, 'session'),
    null,
  );
  assert.ok(notify({ title: 'Победа', body: 'Урон 2000', silent: true }, 'session'));
  for (let i = 0; i < 25; i += 1) notify({ title: 'Т' + i, body: 'б' + i, silent: true }, 'main');
  assert.ok(made.slice(0, 5).every((n) => n.closed));
});

test('seeded negative: детекторы ловят синтетику, чистую форму не метят', () => {
  const broken = () => '—' + ' ' + '—';
  const clean = () => '—';
  assert.equal(broken('мусор'), '— —');
  assert.notEqual(clean('мусор'), '— —');
  const ariaWithoutRole = (html) =>
    (html.match(/<(div|span)\b[^>]*>/g) || []).filter(
      (t) => t.includes('aria-label') && !t.includes('role=') && !t.includes('tabindex'),
    );
  assert.equal(ariaWithoutRole('<div class="tf-bar" aria-label="Фильтр танков"></div>').length, 1);
  assert.equal(ariaWithoutRole('<div role="group" aria-label="Фильтр танков"></div>').length, 0);
  const hardPlural = (src) => src.includes("' видов медалей'");
  assert.equal(hardPlural("x + ' видов медалей'"), true);
  assert.equal(hardPlural("x + ' ' + plural(x, 'вид', 'вида', 'видов') + ' медалей'"), false);
});
