// tools/win-smoke-test/test-widget.js
// Дымовой тест установленной Windows-сборки Blitz Stats на РЕАЛЬНОЙ Windows
// (GitHub Actions windows-latest). Запускает установленный .exe с хуком
// BLITZ_TEST_WIDGET_EMPTY=1: приложение само ставит фейковое состояние
// (пустая сессия, 0 боёв) и меряет 18 комбинаций виджета
// (compact/medium/wide x small/medium/large x tanks/session), пишет
// строки [EMPTY] в stdout и скриншоты в C:\tmp\widget-empty.
// Ключ Wargaming НЕ нужен, секретов нет.
// Использование: node test-widget.js  (требуется @playwright/test)
//   BLITZ_EXE — путь к установленному exe (по умолчанию Program Files)
//   BLITZ_ARGS — доп. аргументы запуска (для локальной проверки:
//     путь к каталогу приложения при запуске через electron-бинарь)
//   BLITZ_OUT — куда писать widget-empty-results.json и driver.log
// Выход: 0 — все 18 комбинаций без наложений; 1 — иначе.
//
// ИСТОРИЯ ПАДЕНИЙ (почему драйвер устроен именно так):
//   №1 (2.2.3): хука BLITZ_TEST_WIDGET_EMPTY в релизе НЕ было — драйвер
//     ждал полные 180 с и падал с 0 комбинаций. Исправлено двумя рубежами:
//     pre-flight в workflow (строка хука в установленном app.asar ДО
//     запуска) + здесь: если за HOOK_WAIT_MS нет НИ ОДНОЙ строки [EMPTY]
//     — диагностика reason=hook-missing и выход, а не ожидание вслепую.
//   №2: неверный путь установки — NSIS 32-битный, реальный путь
//     C:\Program Files (x86)\Blitz Stats\Blitz Stats.exe (а не
//     C:\Program Files\...). Исправлено: проверяются ОБА кандидата,
//     workflow логирует содержимое обеих папок до выбора.
//   №3: ожидание окна без диагностики. Исправлено: firstWindow с
//     таймаутом 30 с (ready-to-show), каждый шаг пишется в driver.log
//     с меткой времени — в артефактах видно, на каком шаге всё встало.
const { _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const CANDIDATES = [
  'C:\\Program Files\\Blitz Stats\\Blitz Stats.exe',
  // 32-битный NSIS-установщик: $PROGRAMFILES на 64-битной Windows
  // раскрывается в "Program Files (x86)" — реальное место установки.
  'C:\\Program Files (x86)\\Blitz Stats\\Blitz Stats.exe',
];
const EXE = process.env.BLITZ_EXE || CANDIDATES.find((p) => fs.existsSync(p)) || CANDIDATES[0];
const OUT = process.env.BLITZ_OUT || path.join(process.cwd(), 'win-smoke-results');
fs.mkdirSync(OUT, { recursive: true });

// Лог каждого шага — и в stdout (лог job в Actions), и в driver.log
// (артефакт: видно, на каком шаге остановился прогон).
const LOG_FILE = path.join(OUT, 'driver.log');
const T0 = Date.now();
function step(msg) {
  const line = `[${((Date.now() - T0) / 1000).toFixed(1)}s] ${msg}`;
  console.log('[WIN-SMOKE] ' + line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch (_e) {
    /* лог не критичен */
  }
}

// Хук отрабатывает 18 комбинаций за ~40-60 с на Linux и дольше на
// медленном раннере. Но если за HOOK_WAIT_MS не пришло НИ ОДНОЙ строки
// [EMPTY], хук в этой сборке отсутствует (или приложение не стартовало
// нормально) — дальше ждать бессмысленно, диагностируем и выходим.
const HOOK_WAIT_MS = Number(process.env.BLITZ_HOOK_WAIT_MS || 60000);
const TOTAL_WAIT_MS = Number(process.env.BLITZ_TOTAL_WAIT_MS || 180000);

(async () => {
  const startedAt = Date.now();
  let app = null;
  let reason = '';
  let exited = false;
  let results = [];
  let buf = '';
  try {
    step('start: exe=' + EXE + ' hookWaitMs=' + HOOK_WAIT_MS + ' totalWaitMs=' + TOTAL_WAIT_MS);
    if (!fs.existsSync(EXE)) {
      reason = 'exe-not-found';
      step('FAIL: exe not found: ' + EXE + ' (candidates: ' + CANDIDATES.join(' ; ') + ')');
      process.exitCode = 1;
      return;
    }
    step('exe found, launching with BLITZ_TEST_WIDGET_EMPTY=1');
    app = await electron.launch({
      executablePath: EXE,
      // 2.2.6 smoke #11: на Windows-раннерах Chromium без этих флагов
      // виснет при инициализации (DevTools так и не поднимается);
      // то же самое Playwright делает сам на Linux (--no-sandbox).
      // Только для дыма — shipped приложение не меняется.
      args: [
        '--no-sandbox',
        '--disable-gpu',
        ...(process.env.BLITZ_ARGS ? process.env.BLITZ_ARGS.split(' ').filter(Boolean) : []),
      ],
      env: { ...process.env, BLITZ_TEST_WIDGET_EMPTY: '1', ELECTRON_ENABLE_LOGGING: '1' },
    });
    const child = app.process();
    if (child && child.stdout)
      child.stdout.on('data', (d) => {
        buf += d.toString();
        process.stdout.write(d);
      });
    if (child && child.stderr)
      child.stderr.on('data', (d) => {
        process.stderr.write(d);
      });

    // 1) Приложение реально стартовало? Первое окно должно появиться
    // (ready-to-show): 30 с, дальше — диагностика, а не молчание.
    try {
      const win = await app.firstWindow({ timeout: 30000 });
      step('main window appeared (title=' + (await win.title().catch(() => '?')) + ')');
    } catch (e) {
      reason = 'no-window';
      step('FAIL: no window in 30s (app did not start?): ' + ((e && e.message) || e));
      try {
        fs.writeFileSync(
          path.join(OUT, 'widget-empty-results.json'),
          JSON.stringify({ exe: EXE, reason, combos: 0, expectedCombos: 18 }, null, 2),
        );
      } catch (_e2) {
        /* ignore */
      }
      process.exitCode = 1;
      return;
    }

    // 2) Ждём строки [EMPTY]: либо все 18, либо ранняя диагностика.
    const parse = () => {
      const out = [];
      for (const line of buf.split(/\r?\n/)) {
        const m = line.match(/\[EMPTY\] (\S+)\/(\S+)\/(\S+) (\{.*\})/);
        if (m) {
          try {
            out.push({ size: m[1], font: m[2], view: m[3], ...JSON.parse(m[4]) });
          } catch (_e) {
            /* bad json */
          }
        }
      }
      return out;
    };
    const deadline = Date.now() + TOTAL_WAIT_MS;
    let hookSeen = false;
    let lastLogged = 0;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      results = parse();
      if (results.length > 0) hookSeen = true;
      if (results.length !== lastLogged && results.length > 0) {
        step('hook progress: ' + results.length + '/18 combos');
        lastLogged = results.length;
      }
      if (results.length >= 18) break;
      if (!hookSeen && Date.now() - startedAt > HOOK_WAIT_MS) {
        reason = 'hook-missing';
        step(
          'FAIL: no [EMPTY] output in ' +
            Math.round((Date.now() - startedAt) / 1000) +
            's — ' +
            'hook BLITZ_TEST_WIDGET_EMPTY is NOT in this build (2.2.3 has no such hook; need 2.2.4+). ' +
            'App is running normally and will never quit by itself.',
        );
        try {
          fs.writeFileSync(
            path.join(OUT, 'widget-empty-results.json'),
            JSON.stringify(
              { exe: EXE, reason, combos: results.length, expectedCombos: 18 },
              null,
              2,
            ),
          );
        } catch (_e2) {
          /* ignore */
        }
        process.exitCode = 1;
        return;
      }
      // Приложение закрылось само раньше времени — дальше ждать нечего.
      try {
        const wins = await Promise.race([
          app.windows(),
          new Promise((r) => setTimeout(() => r(null), 1000)),
        ]);
        if (wins && wins.length === 0) break;
      } catch (_e) {
        break;
      }
    }
    results = parse();
    step('hook finished: combos=' + results.length + '/18 hookSeen=' + hookSeen);
    if (results.length >= 18) {
      // Хук отработал все комбинации; дожидаемся самозакрытия (до 30 с).
      // Хук вызывает app.quit() сразу после последней строки [EMPTY],
      // поэтому к этому месту процесс может быть УЖЕ закрыт — тогда
      // waitForEvent('close') никогда не сработает (гонка). Сначала
      // проверяем exitCode процесса, и только потом ждём событие.
      const proc = (() => {
        try {
          return app.process();
        } catch (_e) {
          return null;
        }
      })();
      if (proc === null) {
        // app.process() бросает исключение, когда приложение уже закрыто
        // (внутреннее соединение Playwright разорвано) — значит, оно
        // уже вышло само.
        exited = true;
        step('app already exited before close-wait (process() unavailable)');
      } else if (proc.exitCode !== null) {
        exited = true;
        step('app already exited before close-wait (exitCode=' + proc.exitCode + ')');
      } else {
        try {
          await Promise.race([
            app.waitForEvent('close', { timeout: 30000 }).then(() => {
              exited = true;
            }),
            new Promise((r) => setTimeout(r, 30000)),
          ]);
        } catch (_e) {
          /* keep exited=false */
        }
      }
      step('app self-exit: ' + exited);
    }
    const bad = results.filter(
      (r) =>
        r.stripOverflow ||
        (r.overlaps && r.overlaps.length) ||
        (r.items || []).some((i) => i.overflow),
    );
    const report = {
      exe: EXE,
      reason: reason || undefined,
      exitedByItself: exited,
      combos: results.length,
      expectedCombos: 18,
      bad,
      all: results.map((r) => ({
        size: r.size,
        font: r.font,
        view: r.view,
        stripOverflow: r.stripOverflow,
        overlaps: r.overlaps,
      })),
    };
    fs.writeFileSync(path.join(OUT, 'widget-empty-results.json'), JSON.stringify(report, null, 2));
    step('verdict: combos=' + results.length + ' bad=' + bad.length + ' exited=' + exited);
    if (!hookSeen) {
      step('FAIL: hook never produced output');
      process.exitCode = 1;
      return;
    }
    if (results.length !== 18 || bad.length) {
      step('FAIL: combos/bad mismatch');
      process.exitCode = 1;
      return;
    }
    if (!exited) step('note: app did not quit by itself, closing it');
    step('PASS');
    process.exitCode = 0;
  } catch (e) {
    reason = reason || 'driver-error';
    step('FAIL: driver error: ' + ((e && e.stack) || e));
    try {
      fs.writeFileSync(
        path.join(OUT, 'widget-empty-results.json'),
        JSON.stringify({ exe: EXE, reason, combos: results.length, expectedCombos: 18 }, null, 2),
      );
    } catch (_e2) {
      /* ignore */
    }
    process.exitCode = 1;
  } finally {
    // Закрываем приложение, если оно само не вышло; app.close() тоже
    // может зависнуть — ограничиваем его 15 с и в крайнем случае
    // убиваем процесс, чтобы Node точно завершился с вердиктом.
    if (app) {
      try {
        await Promise.race([app.close(), new Promise((r) => setTimeout(r, 15000))]);
      } catch (_e) {
        /* already closed */
      }
      try {
        const p = app.process();
        if (p && !p.killed && p.exitCode === null) p.kill();
      } catch (_e) {
        /* already gone */
      }
    }
    step('driver done, exit=' + (process.exitCode || 0));
    process.exit(process.exitCode || 0);
  }
})();
