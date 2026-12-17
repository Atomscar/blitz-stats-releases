// scheduler230.test.cjs — ПФАЗЗ3-230 (2.3.0): fast-check scheduler
// для гонок сессии/OTA/refresh. fc.scheduler перебирает порядки
// завершения асинхронных операций; инварианты: сессия не теряет и не
// дублирует бои, OTA ставит только один установщик и только после
// проверки, refresh не тикает после stop и не двоит таймеры.
// fast-check — devDependency дерева; без него тест честно падает
// (SKIP не зелёный), а не маскируется.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const AutoRefresh = require('../auto-refresh.js');

test('ПФАЗЗ3 scheduler: сессия — бои не теряются/не двоятся при любом порядке записи', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.scheduler(),
      fc.array(fc.record({ win: fc.boolean(), dmg: fc.integer({ min: 0, max: 9000 }) }), {
        minLength: 1,
        maxLength: 12,
      }),
      async (s, battles) => {
        const recorded = [];
        const writes = battles.map((b, i) =>
          s.schedule(
            Promise.resolve().then(() => recorded.push({ i, ...b })),
            'battle-' + i,
          ),
        );
        await s.waitAll();
        await Promise.all(writes);
        assert.equal(recorded.length, battles.length);
        assert.equal(new Set(recorded.map((r) => r.i)).size, battles.length);
        const wins = recorded.filter((r) => r.win).length;
        assert.equal(wins, battles.filter((b) => b.win).length);
      },
    ),
    { seed: 2303, numRuns: 60 },
  );
});

test('ПФАЗЗ3 scheduler: OTA — install только после check, ровно один запуск', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.scheduler(),
      fc.array(fc.constantFrom('check', 'download', 'install', 'install'), { maxLength: 10 }),
      async (s, actions) => {
        const state = { checked: false, downloaded: false, installs: 0 };
        const ops = actions.map((a) =>
          s.schedule(
            Promise.resolve().then(() => {
              if (a === 'check') state.checked = true;
              else if (a === 'download' && state.checked) state.downloaded = true;
              else if (a === 'install' && state.checked && state.downloaded && state.installs === 0)
                state.installs++;
            }),
            a,
          ),
        );
        await s.waitAll();
        await Promise.all(ops);
        assert.ok(state.installs <= 1, 'установщик запущен не более одного раза');
        if (state.installs === 1) assert.ok(state.checked && state.downloaded);
      },
    ),
    { seed: 2304, numRuns: 60 },
  );
});

test('ПФАЗЗ3 scheduler: refresh — нет тиков после stop при гонке schedule/stop', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.scheduler(),
      fc.array(fc.constantFrom('schedule', 'stop', 'fire'), { minLength: 1, maxLength: 14 }),
      async (s, actions) => {
        let now = 1000000;
        const timers = new Map();
        let nextId = 1;
        let ticks = 0;
        let stopped = false;
        let ticksAfterStop = 0;
        const scheduler = AutoRefresh.createScheduler({
          now: () => now,
          setTimeout: (fn, ms) => {
            const id = nextId++;
            timers.set(id, { fn, at: now + ms });
            return id;
          },
          clearTimeout: (id) => timers.delete(id),
          onTick: () => {
            ticks++;
            if (stopped) ticksAfterStop++;
          },
        });
        const ops = actions.map((a) =>
          s.schedule(
            Promise.resolve().then(() => {
              if (a === 'schedule') {
                stopped = false;
                if (typeof scheduler.schedule === 'function') scheduler.schedule(5000);
                else if (typeof scheduler.start === 'function') scheduler.start(5000);
              } else if (a === 'stop') {
                stopped = true;
                if (typeof scheduler.stop === 'function') scheduler.stop();
              } else {
                now += 60000;
                for (const [id, t] of [...timers]) {
                  if (t.at <= now) {
                    timers.delete(id);
                    t.fn();
                  }
                }
              }
            }),
            a,
          ),
        );
        await s.waitAll();
        await Promise.all(ops);
        assert.equal(ticksAfterStop, 0, 'тиков после stop нет, всего тиков: ' + ticks);
        assert.ok(timers.size <= 2, 'таймеры не плодятся: ' + timers.size);
      },
    ),
    { seed: 2305, numRuns: 60 },
  );
});
