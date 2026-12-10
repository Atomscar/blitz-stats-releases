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
//   BLITZ_OUT — куда писать widget-empty-results.json
// Выход: 0 — все 18 комбинаций без наложений; 1 — иначе.
//
// ВАЖНО (прогон №3, 10 Dec 2026): хук BLITZ_TEST_WIDGET_EMPTY появился
// в исходниках ПОСЛЕ сборки 2.2.3 (asar 2.2.3 от 01:32 UTC не содержит
// этой строки вообще). Поэтому 2.2.3 с этим env просто запускается как
// обычное GUI-приложение и никогда не закрывается — драйвер ждал полные
// 180 с и падал с 0 комбинаций. Этот тест требует сборку С хуком
// (2.2.4+). Драйвер теперь не ждёт 180 с молча, а диагностирует
// отсутствие хука за ~60 с и честно пишет причину в отчёт.
const { _electron: electron } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const CANDIDATES = [
  'C:\\Program Files\\Blitz Stats\\Blitz Stats.exe',
  // 32-битный NSIS-установщик: $PROGRAMFILES на 64-битной Windows
  // раскрывается в "Program Files (x86)" — реальное место установки.
  'C:\\Program Files (x86)\\Blitz Stats\\Blitz Stats.exe',
];
const EXE = process.env.BLITZ_EXE || CANDIDATES.find((p) => fs.existsSync(p)) || CANDIDATES[0];
const OUT = process.env.BLITZ_OUT || path.join(process.cwd(), 'win-smoke-results');
fs.mkdirSync(OUT, { recursive: true });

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
    if (!fs.existsSync(EXE)) {
      reason = 'exe-not-found';
      console.log('[WIN-SMOKE] FAIL: exe not found: ' + EXE);
      process.exitCode = 1;
      return;
    }
    console.log('[WIN-SMOKE] launching ' + EXE);
    app = await electron.launch({
      executablePath: EXE,
      args: process.env.BLITZ_ARGS ? process.env.BLITZ_ARGS.split(' ').filter(Boolean) : undefined,
      env: { ...process.env, BLITZ_TEST_WIDGET_EMPTY: '1' },
    });
    const child = app.process();
    if (child && child.stdout) child.stdout.on('data', (d) => { buf += d.toString(); process.stdout.write(d); });
    if (child && child.stderr) child.stderr.on('data', (d) => { process.stderr.write(d); });

    // 1) Приложение реально стартовало? Первое окно должно появиться.
    try {
      await app.firstWindow({ timeout: 30000 });
      console.log('[WIN-SMOKE] main window appeared');
    } catch (e) {
      reason = 'no-window';
      console.log('[WIN-SMOKE] FAIL: no window in 30s (app did not start?): ' + (e && e.message || e));
      try { fs.writeFileSync(path.join(OUT, 'widget-empty-results.json'), JSON.stringify({ exe: EXE, reason, combos: 0, expectedCombos: 18 }, null, 2)); } catch (e2) { /* ignore */ }
      process.exitCode = 1;
      return;
    }

    // 2) Ждём строки [EMPTY]: либо все 18, либо ранняя диагностика.
    const parse = () => {
      const out = [];
      for (const line of buf.split(/\r?\n/)) {
        const m = line.match(/\[EMPTY\] (\S+)\/(\S+)\/(\S+) (\{.*\})/);
        if (m) {
          try { out.push({ size: m[1], font: m[2], view: m[3], ...JSON.parse(m[4]) }); } catch (e) { /* bad json */ }
        }
      }
      return out;
    };
    const deadline = Date.now() + TOTAL_WAIT_MS;
    let hookSeen = false;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      results = parse();
      if (results.length > 0) hookSeen = true;
      if (results.length >= 18) break;
      if (!hookSeen && Date.now() - startedAt > HOOK_WAIT_MS) {
        reason = 'hook-missing';
        console.log('[WIN-SMOKE] FAIL: no [EMPTY] output in ' + Math.round((Date.now() - startedAt) / 1000) + 's — '
          + 'hook BLITZ_TEST_WIDGET_EMPTY is NOT in this build (2.2.3 has no such hook; need 2.2.4+). '
          + 'App is running normally and will never quit by itself.');
        try { fs.writeFileSync(path.join(OUT, 'widget-empty-results.json'), JSON.stringify({ exe: EXE, reason, combos: results.length, expectedCombos: 18 }, null, 2)); } catch (e2) { /* ignore */ }
        process.exitCode = 1;
        return;
      }
      // Приложение закрылось само раньше времени — дальше ждать нечего.
      try {
        const wins = await Promise.race([app.windows(), new Promise((r) => setTimeout(() => r(null), 1000))]);
        if (wins && wins.length === 0) break;
      } catch (e) { break; }
    }
    results = parse();
    if (results.length >= 18) {
      // Хук отработал все комбинации; дожидаемся самозакрытия (до 30 с).
      try {
        await Promise.race([
          app.waitForEvent('close', { timeout: 30000 }).then(() => { exited = true; }),
          new Promise((r) => setTimeout(r, 30000)),
        ]);
      } catch (e) { /* keep exited=false */ }
    }
    const bad = results.filter((r) => r.stripOverflow || (r.overlaps && r.overlaps.length)
      || (r.items || []).some((i) => i.overflow));
    const report = {
      exe: EXE,
      reason: reason || undefined,
      exitedByItself: exited,
      combos: results.length,
      expectedCombos: 18,
      bad,
      all: results.map((r) => ({ size: r.size, font: r.font, view: r.view, stripOverflow: r.stripOverflow, overlaps: r.overlaps })),
    };
    fs.writeFileSync(path.join(OUT, 'widget-empty-results.json'), JSON.stringify(report, null, 2));
    console.log('[WIN-SMOKE] combos=' + results.length + ' bad=' + bad.length + ' exited=' + exited);
    if (!hookSeen) { console.log('[WIN-SMOKE] FAIL'); process.exitCode = 1; return; }
    if (results.length !== 18 || bad.length) { console.log('[WIN-SMOKE] FAIL'); process.exitCode = 1; return; }
    if (!exited) console.log('[WIN-SMOKE] note: app did not quit by itself, closing it');
    console.log('[WIN-SMOKE] PASS');
    process.exitCode = 0;
  } catch (e) {
    reason = reason || 'driver-error';
    console.log('[WIN-SMOKE] FAIL: driver error: ' + (e && e.stack || e));
    try {
      fs.writeFileSync(path.join(OUT, 'widget-empty-results.json'), JSON.stringify({ exe: EXE, reason, combos: results.length, expectedCombos: 18 }, null, 2));
    } catch (e2) { /* ignore */ }
    process.exitCode = 1;
  } finally {
    // Закрываем приложение, если оно само не вышло; app.close() тоже
    // может зависнуть — ограничиваем его 15 с и в крайнем случае
    // убиваем процесс, чтобы Node точно завершился с вердиктом.
    if (app) {
      try {
        await Promise.race([app.close(), new Promise((r) => setTimeout(r, 15000))]);
      } catch (e) { /* already closed */ }
      try {
        const p = app.process();
        if (p && !p.killed && p.exitCode === null) p.kill();
      } catch (e) { /* already gone */ }
    }
    process.exit(process.exitCode || 0);
  }
})();
