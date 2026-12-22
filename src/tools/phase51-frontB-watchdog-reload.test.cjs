// phase51-frontB-watchdog-reload.test.cjs — фаза 51, фронт B.
// Buyer #40: сторож 20 с показал «Приложение не загрузилось», кнопка
// «Обновить окно» (btnReloadAppWatch230) — клик без эффекта, inventory
// dead=1, в логе «навигация заблокирована (local-main)»: кнопка делает
// location.reload() собственного file:// renderer, а guardNavigation
// в main блокировал любую навигацию локальных окон.
// Ремонт классом: isSelfReloadNavigation разрешает только reload того
// же файла renderer главного фрейма с тем же query; seeded-кейсы ниже —
// внешний URL/другой файл/смена mode/подфрейм по-прежнему блокируются.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Policy = require('../permission-policy230.js');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');

const rendererUrl = (file) => 'file://' + path.join(SRC, 'renderer', file).replace(/\\/g, '/');
const FULL = rendererUrl('index.html') + '?mode=full';

test('watchdog reload: свой renderer того же файла+query разрешён (кнопка не dead)', () => {
  assert.equal(typeof Policy.isSelfReloadNavigation, 'function');
  // Точный reload главного окна, как location.reload() сторожа.
  assert.equal(Policy.isSelfReloadNavigation('local-main', FULL, FULL), true);
  // Reload после pushState #tab=... и hash-only skip-link.
  assert.equal(Policy.isSelfReloadNavigation('local-main', FULL + '#tab=session', FULL), true);
  assert.equal(
    Policy.isSelfReloadNavigation('local-main', FULL + '#appPanel', FULL + '#tab=main'),
    true,
  );
  // Тот же класс в остальных локальных окнах: виджет, настройки, тост.
  const widget = rendererUrl('index.html') + '?mode=widget';
  assert.equal(Policy.isSelfReloadNavigation('local', widget, widget), true);
  const settings = rendererUrl('index.html') + '?mode=widget-settings';
  assert.equal(Policy.isSelfReloadNavigation('local-settings', settings, settings), true);
  const toast = rendererUrl('toast.html');
  assert.equal(Policy.isSelfReloadNavigation('local', toast, toast), true);
  // Закодированная точка в имени того же файла — тот же файл.
  assert.equal(
    Policy.isSelfReloadNavigation('local-main', FULL.replace('index.html', 'index%2ehtml'), FULL),
    true,
  );
});

test('seeded: внешняя и чужая навигация по-прежнему блокируется (красный)', () => {
  const blocked = [
    // Внешние URL, включая настоящую ссылку кабинета разработчика.
    ['local-main', 'https://developers.wargaming.net/applications', FULL],
    ['local-main', 'https://example.com/', FULL],
    ['local-main', 'http://127.0.0.1:8080/', FULL],
    // Другой файл того же renderer — не reload.
    ['local-main', rendererUrl('toast.html'), FULL],
    // Смена mode/query навигацией запрещена.
    ['local-main', rendererUrl('index.html') + '?mode=widget', FULL],
    ['local-main', rendererUrl('index.html'), FULL],
    // Чужие локальные файлы и выход из каталога renderer.
    ['local-main', 'file:///etc/passwd', FULL],
    ['local-main', rendererUrl('index.html').replace('renderer/index.html', 'main.js'), FULL],
    ['local-main', rendererUrl('index.html').replace('index.html', '%2e%2e%2fmain.js'), FULL],
    // Окно входа WG этим путём не расширяется.
    ['wg-auth', FULL, FULL],
    // Не-file схемы и пустой текущий URL — fail-closed.
    ['local-main', 'data:text/html,<script>1</script>', FULL],
    ['local-main', 'javascript:alert(1)', FULL],
    ['local-main', FULL, ''],
    ['local-main', FULL, null],
    ['local-main', null, FULL],
  ];
  for (const [kind, target, current] of blocked) {
    assert.equal(
      Policy.isSelfReloadNavigation(kind, target, current),
      false,
      `${kind} ${target} от ${current}`,
    );
  }
});

test('проводка: guardNavigation пропускает self-reload до preventDefault, подфрейм — нет', () => {
  const guardStart = main.indexOf('const guardNavigation');
  assert.ok(guardStart >= 0);
  const guard = main.slice(guardStart, guardStart + 1600);
  const selfAt = guard.indexOf('PermissionPolicy230.isSelfReloadNavigation(kind, url,');
  const denyAt = guard.indexOf('e.preventDefault()');
  assert.ok(selfAt >= 0, 'guard консультируется с предикатом self-reload');
  assert.ok(denyAt > selfAt, 'пропуск своего reload стоит до блокировки');
  assert.ok(guard.includes("typeof wc.getURL === 'function' ? wc.getURL() : ''"));
  assert.ok(guard.includes('isMainFrame !== false'), 'подфрейм не наследует пропуск');
  assert.ok(main.includes("wc.on('will-navigate', guardNavigation)"));
  assert.ok(main.includes("wc.on('will-redirect', guardNavigation)"));
  assert.ok(
    main.includes(
      "wc.on('will-frame-navigate', (details) => guardNavigation(details, details?.url, details?.isInPlace, details?.isMainFrame))",
    ),
  );
  // Обе кнопки «Обновить окно» (сторож и ошибка загрузки) — location.reload.
  // 22 Dec 2026 (Ф55E): кнопка сторожа живёт в renderer/early230.js.
  const earlyJs = fs.readFileSync(path.join(SRC, 'renderer', 'early230.js'), 'utf8');
  assert.ok(earlyJs.includes('btnReloadAppWatch230'));
  assert.ok(indexHtml.includes('<script src="early230.js"></script>'));
  assert.ok(indexHtml.includes('btnReloadApp'));
  assert.ok((indexHtml.match(/location\.reload\(\)/g) || []).length >= 2);
  // Модуль с предикатом уже в пакете (build.files), новый require не нужен.
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('permission-policy230.js'));
});
