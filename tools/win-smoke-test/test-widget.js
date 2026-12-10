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

(async () => {
  if (!fs.existsSync(EXE)) {
    console.log('[WIN-SMOKE] FAIL: exe not found: ' + EXE);
    process.exit(1);
  }
  console.log('[WIN-SMOKE] launching ' + EXE);
  const app = await electron.launch({
    executablePath: EXE,
    args: process.env.BLITZ_ARGS ? process.env.BLITZ_ARGS.split(' ').filter(Boolean) : undefined,
    env: { ...process.env, BLITZ_TEST_WIDGET_EMPTY: '1' },
  });
  const child = app.process();
  let buf = '';
  if (child && child.stdout) child.stdout.on('data', (d) => { buf += d.toString(); process.stdout.write(d); });
  if (child && child.stderr) child.stderr.on('data', (d) => { process.stderr.write(d); });

  // Хук сам вызывает app.quit() после 18 комбинаций (~40-60 c).
  // ВАЖНО: у Playwright waitForEvent по умолчанию таймаут 30 c, а хук
  // на медленном раннере работает дольше — без явного таймаута
  // waitForEvent бросает Timeout 30000ms и роняет скрипт ДО вердикта
  // (это и случилось в прогоне №2). Поэтому: явный таймаут 180 c,
  // а любой отказ ожидания ловим и всё равно парсим [EMPTY]-строки
  // и выдаём вердикт, а не падаем.
  let exited = false;
  try {
    exited = await Promise.race([
      app.waitForEvent('close', { timeout: 180000 }).then(() => true),
      new Promise((r) => setTimeout(() => r(false), 180000)),
    ]);
  } catch (e) {
    console.log('[WIN-SMOKE] wait close failed: ' + (e && e.message || e));
    exited = false;
  }

  const results = [];
  for (const line of buf.split(/\r?\n/)) {
    const m = line.match(/\[EMPTY\] (\S+)\/(\S+)\/(\S+) (\{.*\})/);
    if (m) {
      try { results.push({ size: m[1], font: m[2], view: m[3], ...JSON.parse(m[4]) }); } catch (e) { /* bad json */ }
    }
  }
  const bad = results.filter((r) => r.stripOverflow || (r.overlaps && r.overlaps.length)
    || (r.items || []).some((i) => i.overflow));
  const report = {
    exe: EXE,
    exitedByItself: exited,
    combos: results.length,
    expectedCombos: 18,
    bad,
    all: results.map((r) => ({ size: r.size, font: r.font, view: r.view, stripOverflow: r.stripOverflow, overlaps: r.overlaps })),
  };
  fs.writeFileSync(path.join(OUT, 'widget-empty-results.json'), JSON.stringify(report, null, 2));
  console.log('[WIN-SMOKE] combos=' + results.length + ' bad=' + bad.length + ' exited=' + exited);
  // Закрываем приложение, если оно само не вышло; app.close() тоже
  // может зависнуть — ограничиваем его 15 c и в крайнем случае
  // убиваем процесс, чтобы Node точно завершился с вердиктом.
  try {
    await Promise.race([app.close(), new Promise((r) => setTimeout(r, 15000))]);
  } catch (e) { /* already closed */ }
  try {
    const p = app.process();
    if (p && !p.killed && p.exitCode === null) p.kill();
  } catch (e) { /* already gone */ }
  if (!exited || results.length !== 18 || bad.length) {
    console.log('[WIN-SMOKE] FAIL');
    process.exit(1);
  }
  console.log('[WIN-SMOKE] PASS');
  process.exit(0);
})();
