// Blitz Stats — тесты пакета 6г топ-виджета 2.2.7: обратный отсчёт
// автообновления от дедлайна main, а не тиками рендерера (находка
// 03:46: background throttling Chromium врал цифру после трея).
// Запуск: node --test tools/auto-refresh.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const AR = requireHere('../auto-refresh.js');
const ROOT = path.join(__dirname, '..');

const T0 = Date.parse('2026-12-12T04:00:00.000Z');

test('countdownSec: остаток от дедлайна, сон рендерера цифру не врёт', () => {
  const deadline = T0 + 60000;
  assert.equal(AR.countdownSec(deadline, T0, 60000), 60);
  assert.equal(AR.countdownSec(deadline, T0 + 13000, 60000), 47);
  // Тик через 10 минут «сна» (throttling/трей): честный 0, а не 50 с,
  // как давал декремент по одному тику.
  assert.equal(AR.countdownSec(deadline, T0 + 10 * 60000, 60000), 0);
  // Ceil: 59,2 с до дедлайна показываются как 60, ровно дедлайн — 0.
  assert.equal(AR.countdownSec(deadline, T0 + 800, 60000), 60);
  assert.equal(AR.countdownSec(deadline, deadline, 60000), 0);
  // Интервал 1 с (дефолт): остаток только 1 или 0, никогда больше.
  assert.equal(AR.countdownSec(T0 + 1000, T0, 1000), 1);
  assert.equal(AR.countdownSec(T0 + 1000, T0 + 999, 1000), 1);
  assert.equal(AR.countdownSec(T0 + 1000, T0 + 1000, 1000), 0);
});

test('countdownSec: ручной режим и неизвестный дедлайн — null', () => {
  assert.equal(AR.countdownSec(T0 + 60000, T0, 0), null);
  assert.equal(AR.countdownSec(null, T0, 60000), null);
  assert.equal(AR.countdownSec(undefined, T0, 60000), null);
  assert.equal(AR.countdownSec(Number.NaN, T0, 60000), null);
});

test('safetyDue: страховка только при просрочке строго больше 2 интервалов', () => {
  const deadline = T0 + 60000;
  assert.equal(AR.safetyDue(deadline, deadline + 60000, 60000), false);
  assert.equal(AR.safetyDue(deadline, deadline + 120000, 60000), false);
  assert.equal(AR.safetyDue(deadline, deadline + 120001, 60000), true);
  assert.equal(AR.safetyDue(deadline, deadline + 10 * 60000, 0), false);
  assert.equal(AR.safetyDue(null, T0 + 10 * 60000, 60000), false);
});

test('planNext: интервал, ручной режим, пауза лимита WG', () => {
  assert.equal(AR.planNext(T0, 1000, 0), T0 + 1000);
  assert.equal(AR.planNext(T0, 60000, 0), T0 + 60000);
  assert.equal(AR.planNext(T0, 0, 0), null);
  // Пауза позже обычного дедлайна — цикл ровно в конце паузы.
  assert.equal(AR.planNext(T0, 1000, T0 + 30000), T0 + 30000);
  // Пауза уже прошла — обычный дедлайн.
  assert.equal(AR.planNext(T0, 60000, T0 + 30000), T0 + 60000);
});

// Фейковые часы+таймеры: планировщик тестируется без реального сна.
function fakeClock(start) {
  let now = start;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout: (fn, delay) => {
      const id = ++seq;
      timers.set(id, { fn, at: now + delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    advance: (ms) => {
      const target = now + ms;
      for (;;) {
        let due = null;
        for (const [id, t] of timers) {
          if (t.at <= target && (!due || t.at < due.t.at)) due = { id, t };
        }
        if (!due) break;
        timers.delete(due.id);
        now = due.t.at;
        due.t.fn();
      }
      now = target;
    },
    // Сон ПК: время прыгнуло, таймеры срабатывают поздно одним залпом.
    sleepJump: (ms) => {
      now += ms;
      const due = [...timers.entries()].sort((a, b) => a[1].at - b[1].at);
      timers.clear();
      for (const [, t] of due) t.fn();
    },
    pending: () => timers.size,
  };
}

test('планировщик: цикл по дедлайну, следующий дедлайн до onTick', () => {
  const clock = fakeClock(T0);
  const deadlines = [];
  const ticks = [];
  let deadlineAtTick = null;
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onDeadline: (d) => deadlines.push(d),
    onTick: () => {
      ticks.push(clock.now());
      deadlineAtTick = sched.deadline();
    },
  });
  assert.equal(sched.schedule(60000, 0), T0 + 60000);
  clock.advance(59999);
  assert.equal(ticks.length, 0);
  clock.advance(1);
  assert.deepEqual(ticks, [T0 + 60000]);
  // Внутри цикла дедлайн уже следующий — отсчёт не смотрит в прошлое.
  assert.equal(deadlineAtTick, T0 + 120000);
  clock.advance(120000);
  assert.equal(ticks.length, 3);
  assert.equal(sched.deadline(), T0 + 240000);
  assert.deepEqual(deadlines, [T0 + 60000, T0 + 120000, T0 + 180000, T0 + 240000]);
});

test('планировщик: интервал 1 с — цикл каждую секунду, без дублей', () => {
  const clock = fakeClock(T0);
  let ticks = 0;
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onTick: () => ticks++,
  });
  sched.schedule(1000, 0);
  clock.advance(10000);
  assert.equal(ticks, 10);
  assert.equal(clock.pending(), 1);
  assert.equal(sched.deadline(), T0 + 11000);
});

test('планировщик: ручное обновление сдвигает дедлайн на полный интервал', () => {
  const clock = fakeClock(T0);
  const ticks = [];
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onTick: () => ticks.push(clock.now()),
  });
  sched.schedule(60000, 0);
  clock.advance(47000); // оставалось 13 с
  // Клик «Обновить» — main перепланирует: дедлайн от клика, не от старта.
  assert.equal(sched.schedule(60000, 0), T0 + 47000 + 60000);
  clock.advance(13000); // старый дедлайн прошёл — цикла нет
  assert.equal(ticks.length, 0);
  clock.advance(47000);
  assert.deepEqual(ticks, [T0 + 107000]);
});

test('планировщик: смена интервала и ручной режим', () => {
  const clock = fakeClock(T0);
  let ticks = 0;
  const deadlines = [];
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onDeadline: (d) => deadlines.push(d),
    onTick: () => ticks++,
  });
  sched.schedule(1000, 0);
  clock.advance(3000);
  assert.equal(ticks, 3);
  sched.schedule(120000, 0); // пользователь выбрал 2 минуты
  assert.equal(sched.deadline(), T0 + 3000 + 120000);
  clock.advance(60000);
  assert.equal(ticks, 3);
  sched.schedule(0, 0); // вручную: таймера и дедлайна нет
  assert.equal(sched.deadline(), null);
  assert.equal(clock.pending(), 0);
  clock.advance(600000);
  assert.equal(ticks, 3);
  sched.schedule(5000, 0); // обратно на авто
  clock.advance(5000);
  assert.equal(ticks, 4);
  assert.ok(deadlines.includes(null), 'ручной режим рассылает дедлайн null');
});

test('планировщик: сон ПК — один цикл после пробуждения, без догоняющей серии', () => {
  const clock = fakeClock(T0);
  const ticks = [];
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onTick: () => ticks.push(clock.now()),
  });
  sched.schedule(60000, 0);
  clock.sleepJump(60 * 60000); // час сна при интервале 1 мин
  assert.equal(ticks.length, 1);
  assert.equal(sched.deadline(), T0 + 61 * 60000);
  clock.advance(60000);
  assert.equal(ticks.length, 2);
});

test('планировщик: пауза лимита WG сдвигает дедлайн на конец паузы', () => {
  const clock = fakeClock(T0);
  let ticks = 0;
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onTick: () => ticks++,
  });
  // Интервал 1 с, но пауза 30 с: первый цикл через 30 с, дальше по 1 с.
  assert.equal(sched.schedule(1000, T0 + 30000), T0 + 30000);
  clock.advance(29999);
  assert.equal(ticks, 0);
  clock.advance(1);
  assert.equal(ticks, 1);
  clock.advance(3000);
  assert.equal(ticks, 4);
});

test('планировщик: упавший onTick не ломает расписание и не выходит из таймера', () => {
  // ПАР 2.2.9: раньше бросок onTick выходил из таймера в main
  // (uncaught), теперь изолирован try/catch + onError.
  const clock = fakeClock(T0);
  let calls = 0;
  const errors = [];
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onError: (err, where) => errors.push(where + ':' + err.message),
    onTick: () => {
      calls++;
      if (calls === 1) throw new Error('цикл упал');
    },
  });
  sched.schedule(5000, 0);
  clock.advance(5000); // не бросает
  assert.deepEqual(errors, ['onTick:цикл упал']);
  // Следующий дедлайн был выставлен до onTick — расписание живо.
  assert.equal(sched.deadline(), T0 + 10000);
  clock.advance(5000);
  assert.equal(calls, 2);
});

test('grep-гейты: дедлайн в main/state, декремента в рендерере нет', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  // ПAN-234: отсчёт/баннер свежести вынесены из inline в
  // renderer/freshness-paint234.js — grep-гейты смотрят оба настоящих
  // источника рендерера поименно, утверждения не ослаблены.
  const renderer =
    fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8') +
    '\n' +
    fs.readFileSync(path.join(ROOT, 'renderer', 'freshness-paint234.js'), 'utf8');
  const preload = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

  // Модуль подключён и упакован (урок 2.2.6 №1).
  assert.ok(main.includes("require('./auto-refresh.js')"), 'main требует auto-refresh.js');
  assert.ok(pkg.build.files.includes('auto-refresh.js'), 'auto-refresh.js в build.files');

  // Дедлайн отдаётся в state и лёгким событием; preload его пробрасывает.
  assert.ok(main.includes('nextAutoRefreshAt: nextAutoRefreshAt'), 'дедлайн в getState');
  assert.ok(main.includes("'auto-refresh-deadline'"), 'лёгкое событие дедлайна в main');
  assert.ok(preload.includes('onAutoRefreshDeadline'), 'preload пробрасывает дедлайн');

  // Тикового декремента не осталось; отсчёт — от дедлайна, есть
  // visibilitychange и страховка >2 интервалов.
  assert.ok(!renderer.includes('countdown--'), 'нет countdown--');
  assert.ok(!renderer.includes('countdown -='), 'нет countdown -=');
  assert.ok(renderer.includes('Math.ceil((deadline -'), 'отсчёт рендерера считается от дедлайна');
  /* DH2146D16-ZJG07: потолок countdown (интервал+30) синхронен. */
  assert.ok(
    renderer.includes('Math.min(Math.ceil(ivMs / 1000) + 30,'),
    'потолок countdown в рендерере — копия auto-refresh.js',
  );
  assert.ok(renderer.includes('now - deadline > 2 * ivMs'), 'страховка >2 интервалов');
  assert.ok(
    renderer.includes(
      "document.addEventListener('visibilitychange', ()=>{ if(document.hidden) return; paintCountdown();",
    ),
    'visibilitychange перекрашивает отсчёт',
  );
  // Рендерер-триггер по истечении счётчика убран: refresh(false) в
  // рендерере только внутри paintCountdown (страховка).
  // ПAN-234: biome-формат модуля разрывает цепочку window.blitz /
  // .refresh(false) по строкам — счёт тем же поименным regex.
  const refreshFalse = (renderer.match(/window\.blitz\s*\.refresh\(false\)/g) || []).length;
  // П23CK: второй именованный вызов — online-обработчик BZ02 (сеть
  // вернулась), не таймерный триггер; гейт считает оба поименно.
  assert.equal(refreshFalse, 2, 'refresh(false) в рендерере: страховка + online BZ02');
  assert.ok(renderer.includes("window.addEventListener('online'"), 'online-обработчик на месте');

  // backgroundThrottling:false — у виджетного окна обязательно
  // (П23CK: счёт устарел — попап/карточка тоже без троттлинга таймеров;
  // гейт проверяет наличие именно в виджете ниже, а не общее число).
  const bt = main.split('backgroundThrottling: false').length - 1;
  assert.ok(bt >= 1, 'backgroundThrottling:false есть');
  const widgetStart = main.indexOf('function createWidgetWindow()');
  const settingsStart = main.indexOf('function createWidgetSettingsWindow()');
  const btAt = main.indexOf('backgroundThrottling: false');
  assert.ok(
    widgetStart >= 0 && btAt > widgetStart && btAt < settingsStart,
    'backgroundThrottling:false внутри createWidgetWindow',
  );
});

// --- ПАР 2.2.9: остаточные дефекты deep-analysis 12 Dec 12:06 ---
test('ПАР: бросок onDeadline не съедает тик и не отменяет планирование', () => {
  const clock = fakeClock(T0);
  let ticks = 0;
  let calls = 0;
  const errors = [];
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onError: (_err, where) => errors.push(where),
    onTick: () => ticks++,
    onDeadline: () => {
      calls++;
      if (calls > 1) throw new Error('broadcast exploded');
    },
  });
  assert.equal(sched.schedule(5000, 0), T0 + 5000);
  clock.advance(5000); // onDeadline бросил при перепланировании
  assert.equal(ticks, 1, 'тик не съеден броском onDeadline');
  assert.equal(sched.deadline(), T0 + 10000);
  assert.deepEqual(errors, ['onDeadline']);

  const clock2 = fakeClock(T0);
  const sched2 = AR.createScheduler({
    now: clock2.now,
    setTimeout: clock2.setTimeout,
    clearTimeout: clock2.clearTimeout,
    onError: () => {},
    onTick: () => {},
    onDeadline: () => {
      throw new Error('broadcast exploded');
    },
  });
  assert.equal(sched2.schedule(5000, 0), T0 + 5000);
  assert.equal(clock2.pending(), 1, 'таймер взведён несмотря на бросок onDeadline');
});

test('ПАР: hop-rearm при задержке > 2^31-1, пол интервала 1000 мс', () => {
  const clock = fakeClock(T0);
  let ticks = 0;
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onTick: () => ticks++,
  });
  // ПBQ1-230: пауза 30 дней капится now+MAX_INTERVAL+30с (откат часов/
  // битая пауза не убивает автообновление); тик — в капированный дедлайн.
  const capped = T0 + AR.MAX_INTERVAL_MS + 30000;
  assert.equal(sched.schedule(5000, T0 + 30 * 86400000), capped);
  assert.equal(sched.deadline(), capped, 'дедлайн капирован');
  assert.equal(clock.pending(), 1, 'таймер взведён');
  clock.advance(AR.MAX_INTERVAL_MS + 30000);
  assert.equal(ticks, 1, 'тик ровно в капированный дедлайн');

  const clock2 = fakeClock(T0);
  let ticks2 = 0;
  const sched2 = AR.createScheduler({
    now: clock2.now,
    setTimeout: clock2.setTimeout,
    clearTimeout: clock2.clearTimeout,
    onTick: () => ticks2++,
  });
  assert.equal(sched2.schedule(1, 0), T0 + 1000, 'интервал 1 мс поднят до пола 1000');
  assert.equal(sched2.intervalMs(), 1000);
  clock2.advance(999);
  assert.equal(ticks2, 0);
  clock2.advance(1);
  assert.equal(ticks2, 1);
  assert.equal(AR.planNext(T0, 1, 0), T0 + 1000);
});

test('ПАР: stop сбрасывает intervalMs, сбой планирования — deadline null + уведомление', () => {
  const clock = fakeClock(T0);
  const sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onTick: () => {},
  });
  sched.schedule(5000, 0);
  sched.stop();
  assert.equal(sched.intervalMs(), 0);
  assert.equal(sched.deadline(), null);

  // Часы бросили при перепланировании: устаревший дедлайн не остаётся.
  let broken = false;
  const seen = [];
  const sched2 = AR.createScheduler({
    now: () => {
      if (broken) throw new Error('clock');
      return clock.now();
    },
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onError: () => {},
    onTick: () => {},
    onDeadline: (d) => seen.push(d),
  });
  sched2.schedule(5000, 0);
  broken = true;
  assert.equal(sched2.schedule(5000, 0), null);
  assert.equal(sched2.deadline(), null);
  assert.equal(seen[seen.length - 1], null);

  // setTimeout бросил: без броска наружу, UI узнаёт deadline null.
  const seen3 = [];
  const sched3 = AR.createScheduler({
    now: () => T0,
    setTimeout: () => {
      throw new Error('no timers');
    },
    clearTimeout: () => {},
    onError: () => {},
    onTick: () => {},
    onDeadline: (d) => seen3.push(d),
  });
  assert.equal(sched3.schedule(5000, 0), null);
  assert.deepEqual(seen3, [null]);
  assert.equal(sched3.intervalMs(), 0);
});

test('ПАР: реентерабельный stop в onDeadline, потолок countdownSec', () => {
  const clock = fakeClock(T0);
  let sched;
  sched = AR.createScheduler({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onTick: () => {},
    onDeadline: (d) => {
      if (d !== null) sched.stop();
    },
  });
  const returned = sched.schedule(5000, 0);
  assert.equal(returned, sched.deadline(), 'возврат schedule совпадает с реальностью');
  assert.equal(clock.pending(), 0);
  /* DH2146D16-ZJG07: потолок отсчёта — выбранный интервал+30 с
     паузы, а не максимум селекта 300+30 при интервале 5 с. */
  assert.equal(AR.countdownSec(T0 + 300000, T0, 5000), 35);
  assert.equal(AR.countdownSec(T0 + 999000, T0, 5000), 35);
  assert.equal(AR.countdownSec(T0 + 999000, T0, 300000), 330, 'при интервале 5 мин кап 330 честен');
  assert.equal(AR.countdownSec(T0 + 30000, T0, 1000), 30, 'пауза 30 с при интервале 1 с честна');
});
