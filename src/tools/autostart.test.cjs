// Blitz Stats — тесты пакета 6д топ-виджета 2.2.7: автозапуск
// (находка 04:06). Portable не пишет мёртвый %TEMP%-путь, отключение
// в Windows не перекрывается слепым re-assert при запуске,
// деинсталлятор чистит запись Run.
// Запуск: node --test tools/autostart.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const A = requireHere('../autostart.js');
const ROOT = path.join(__dirname, '..');
const REPO = path.join(ROOT, '..');

const INSTALLED = 'C:\\Program Files\\Blitz Stats\\Blitz Stats.exe';
const TEMP_EXE = 'C:\\Users\\u\\AppData\\Local\\Temp\\BlitzStats-2.2.7\\Blitz Stats.exe';
const PORTABLE = 'D:\\Games\\Blitz Stats.exe';

// --- мок реестра Windows (семантика Electron get/setLoginItemSettings) ---
// run: { path, args } | null; deactivated: ключ StartupApproved
// (отключено в Параметры Windows / Диспетчере задач). set(true)
// деактивацию НЕ снимает — худший случай, UI обязан показать честно.
function fakeWindows() {
  const reg = { run: null, deactivated: false, setCalls: [] };
  return {
    reg,
    get(exePath) {
      const same = reg.run && A.samePath(reg.run.path, exePath);
      return {
        openAtLogin: !!(same && JSON.stringify(reg.run.args) === JSON.stringify(A.AUTOSTART_ARGS)),
        executableWillLaunchAtLogin: !!(same && !reg.deactivated),
        launchItems: reg.run
          ? [{ name: 'electron.app.Blitz Stats', path: reg.run.path, args: reg.run.args, scope: 'user', enabled: !reg.deactivated }]
          : [],
      };
    },
    set(opts) {
      reg.setCalls.push(opts);
      if (opts.openAtLogin) reg.run = { path: opts.path, args: opts.args };
      else { reg.run = null; reg.deactivated = false; }
    },
  };
}

// Реплика reconcileAutostart() из main.js поверх мока.
function reconcile(win, desired, exePath, recordedPath) {
  const plan = A.planReconcile({ desired, os: win.get(exePath), exePath, recordedPath });
  if (plan.action !== 'none') {
    win.set({ openAtLogin: plan.action === 'write-on', path: exePath, args: A.AUTOSTART_ARGS });
  }
  return plan;
}

test('portable: PORTABLE_EXECUTABLE_FILE старше temp-execPath', () => {
  const r = A.resolveExePath({
    env: { PORTABLE_EXECUTABLE_FILE: PORTABLE },
    argv: [],
    execPath: TEMP_EXE,
    exists: () => true,
  });
  assert.equal(r.path, PORTABLE);
  assert.equal(r.source, 'portable-env');
});

test('portable: --portable-exe= от кастомного NSIS-лаунчера', () => {
  const r = A.resolveExePath({
    env: {},
    argv: ['Blitz Stats.exe', '--portable-exe=' + PORTABLE, '--hidden'],
    execPath: TEMP_EXE,
    exists: () => true,
  });
  assert.equal(r.path, PORTABLE);
  assert.equal(r.source, 'portable-arg');
});

test('portable: файла по подсказке нет — писать нечего, не temp', () => {
  const r = A.resolveExePath({
    env: { PORTABLE_EXECUTABLE_FILE: PORTABLE },
    argv: [],
    execPath: TEMP_EXE,
    exists: () => false,
  });
  assert.equal(r.path, null);
  assert.equal(r.source, 'portable-missing');
  assert.equal(r.hint, PORTABLE); // для выключения/удаления записи
});

test('установленная версия: обычный execPath; мусор в подсказке игнорируется', () => {
  assert.equal(
    A.resolveExePath({ env: {}, argv: [], execPath: INSTALLED, exists: () => true }).path,
    INSTALLED,
  );
  for (const bad of ['', '  ', 'not-an-exe', 'C:\\x\\evil.exe" --inject', 42, null]) {
    const r = A.resolveExePath({
      env: { PORTABLE_EXECUTABLE_FILE: bad },
      argv: [],
      execPath: INSTALLED,
      exists: () => true,
    });
    assert.equal(r.path, INSTALLED, JSON.stringify(bad));
  }
  // Кавычки по краям от лаунчера снимаются.
  assert.equal(A.cleanExePath('"' + PORTABLE + '"'), PORTABLE);
});

test('свежий store/дефолты: автозапуск выключен, записи нет — ничего не пишем', () => {
  const win = fakeWindows();
  const plan = reconcile(win, false, INSTALLED, null);
  assert.equal(plan.action, 'none');
  assert.equal(plan.state, 'off');
  assert.equal(win.reg.setCalls.length, 0);
});

test('отключено в Windows: запуск НЕ переписывает запись, состояние честное', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.deactivated = true; // пользователь отключил в Параметрах Windows
  win.reg.setCalls.length = 0;
  for (let launch = 0; launch < 3; launch++) {
    const plan = reconcile(win, true, INSTALLED, INSTALLED);
    assert.equal(plan.action, 'none');
    assert.equal(plan.state, 'disabled-in-windows');
    assert.equal(plan.reason, 'deactivated-in-windows');
  }
  assert.equal(win.reg.setCalls.length, 0, 'setLoginItemSettings при запуске не вызван');
  assert.equal(win.reg.deactivated, true, 'выбор пользователя в Windows не тронут');
});

test('запись удалена извне, путь тот же: не воскресаем', () => {
  const win = fakeWindows(); // записи нет, а мы её раньше писали по этому пути
  const plan = reconcile(win, true, INSTALLED, INSTALLED);
  assert.equal(plan.action, 'none');
  assert.equal(plan.state, 'disabled-in-windows');
  assert.equal(plan.reason, 'entry-removed-externally');
  assert.equal(win.reg.setCalls.length, 0);
});

test('переезд portable: путь изменился — одна запись на новый путь', () => {
  const win = fakeWindows();
  const moved = 'E:\\Portable\\Blitz Stats.exe';
  const plan = reconcile(win, true, moved, PORTABLE);
  assert.equal(plan.action, 'write-on');
  assert.equal(plan.reason, 'path-moved');
  assert.equal(win.reg.run.path, moved);
  // Следующий запуск: всё на месте, больше не пишем.
  const again = reconcile(win, true, moved, moved);
  assert.equal(again.action, 'none');
  assert.equal(again.state, 'on');
  assert.equal(win.reg.setCalls.length, 1);
});

test('устаревшая активная запись по старому пути чинится, деактивированная — нет', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: PORTABLE, args: A.AUTOSTART_ARGS });
  const plan = reconcile(win, true, INSTALLED, null);
  assert.equal(plan.action, 'write-on');
  assert.equal(win.reg.run.path, INSTALLED);

  const win2 = fakeWindows();
  win2.set({ openAtLogin: true, path: PORTABLE, args: A.AUTOSTART_ARGS });
  win2.reg.deactivated = true; // отключил в Windows ещё по старому пути
  win2.reg.setCalls.length = 0;
  const plan2 = reconcile(win2, true, INSTALLED, null);
  assert.equal(plan2.action, 'none');
  assert.equal(plan2.state, 'disabled-in-windows');
  assert.equal(win2.reg.setCalls.length, 0);
});

test('legacy: настройка включена старой версией, пути нет — один assert', () => {
  const win = fakeWindows();
  const plan = reconcile(win, true, INSTALLED, null);
  assert.equal(plan.action, 'write-on');
  assert.equal(plan.reason, 'legacy-first-assert');
  assert.equal(win.reg.run.path, INSTALLED);
  assert.deepEqual(win.reg.run.args, ['--hidden']);
});

test('legacy с отключением в Windows: assert не перекрывает деактивацию', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.deactivated = true;
  win.reg.setCalls.length = 0;
  const plan = reconcile(win, true, INSTALLED, null); // recordedPath ещё нет
  assert.equal(plan.action, 'none');
  assert.equal(plan.state, 'disabled-in-windows');
  assert.equal(win.reg.setCalls.length, 0);
});

test('активная запись с чужими аргументами: нормализуем в --hidden', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: [] });
  const plan = reconcile(win, true, INSTALLED, INSTALLED);
  assert.equal(plan.action, 'write-on');
  assert.equal(plan.reason, 'args-differ');
  assert.deepEqual(win.reg.run.args, ['--hidden']);
});

test('настройка выключена, деактивированный остаток: уборка одной записью', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.deactivated = true;
  win.reg.setCalls.length = 0;
  const plan = reconcile(win, false, INSTALLED, null);
  assert.equal(plan.action, 'write-off');
  assert.equal(plan.state, 'off');
  assert.equal(win.reg.run, null);
});

test('включено в Windows при выключенной настройке: UI и store подтягиваются', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.setCalls.length = 0;
  const plan = reconcile(win, false, INSTALLED, null);
  assert.equal(plan.action, 'none');
  assert.equal(plan.state, 'on');
  assert.equal(plan.syncDesired, true);
  assert.equal(win.reg.setCalls.length, 0);
});

test('явный тогл после отключения в Windows: пишем, состояние честно перечитано', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.deactivated = true;
  // Пользователь сам поставил галочку в приложении — это согласие.
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  const plan = A.planReconcile({ desired: true, os: win.get(INSTALLED), exePath: INSTALLED, recordedPath: INSTALLED });
  // Windows держит деактивацию — показываем «отключено в Windows»,
  // а не врём галочкой.
  assert.equal(plan.state, 'disabled-in-windows');
  // Явное выключение чистит запись полностью.
  win.set({ openAtLogin: false, path: INSTALLED, args: A.AUTOSTART_ARGS });
  assert.equal(win.reg.run, null);
  assert.equal(win.reg.deactivated, false);
});

test('не Windows / API недоступен: ничего не трогаем, состояние unknown', () => {
  const plan = A.planReconcile({ desired: true, os: null, exePath: INSTALLED, recordedPath: null });
  assert.equal(plan.action, 'none');
  assert.equal(plan.state, 'unknown');
});

test('samePath: регистр и слеши Windows не считаются переездом', () => {
  assert.equal(A.samePath('c:\\program files\\blitz stats\\blitz stats.exe', INSTALLED), true);
  assert.equal(A.samePath('C:/Program Files/Blitz Stats/Blitz Stats.exe', INSTALLED), true);
  assert.equal(A.samePath(PORTABLE, INSTALLED), false);
});

// --- статика: деинсталлятор и portable-лаунчер ---

function readRepo(file) {
  const p = path.join(REPO, file);
  assert.ok(fs.existsSync(p), file + ' должен существовать рядом с деревом приложения');
  return fs.readFileSync(p, 'utf8');
}

test('installer.nsi: Uninstall удаляет Run и StartupApproved для всех имён', () => {
  const nsi = readRepo('installer.nsi');
  const uninstall = nsi.slice(nsi.indexOf('Section "Uninstall"'));
  assert.ok(uninstall.length > 0, 'секция Uninstall найдена');
  for (const name of A.RUN_VALUE_NAMES) {
    const nsiName = name.replace('Blitz Stats', '${APPNAME}');
    for (const key of ['CurrentVersion\\Run', 'CurrentVersion\\Explorer\\StartupApproved\\Run']) {
      const needle = 'DeleteRegValue HKCU "Software\\Microsoft\\Windows\\' + key + '" "' + nsiName + '"';
      assert.ok(uninstall.includes(needle), 'нет в Uninstall: ' + needle);
    }
  }
  // Повышенный деинсталлятор: кусты других пользователей (HKU) и HKLM.
  assert.ok(uninstall.includes('EnumRegKey $UninstHive HKU'), 'HKU-обход кустов');
  assert.ok(uninstall.includes('DeleteRegValue HKLM'), 'HKLM чистка');
  assert.ok(uninstall.includes('DeleteRegValue HKU "$UninstHive\\'), 'HKU чистка по кустам');
});

test('portable.nsi: пробрасывает --portable-exe=$EXEPATH и командную строку', () => {
  const nsi = readRepo('portable.nsi');
  assert.ok(nsi.includes('--portable-exe="$EXEPATH"'), 'реальный путь portable exe');
  assert.ok(nsi.includes('${GetParameters}'), 'форвард --hidden из автозапуска');
});

test('main.js: нет слепого re-assert, есть reconcile и честное состояние в UI', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(!main.includes('re-assert the login item each launch'), 'слепой re-assert убран');
  assert.ok(main.includes('reconcileAutostart();'), 'reconcile при запуске');
  assert.ok(main.includes("require('./autostart.js')"), 'модуль подключён');
  assert.ok(main.includes('autostartState: autostartUiState()'), 'состояние уходит в UI');
  assert.ok(main.includes('executableWillLaunchAtLogin'), 'деактивация в Windows проверяется');
  const renderer = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  assert.ok(renderer.includes('disabled-in-windows'), 'рендерер показывает отключение в Windows');
  assert.ok(renderer.includes('Автозапуск отключён в Windows'), 'честная подсказка пользователю');
  assert.ok(main.includes('portable-missing'), 'пропавший portable-файл — честное состояние, не галочка');
  assert.ok(renderer.includes('portable-missing'), 'подсказка про пропавший portable-файл');
});

test('package.json: autostart.js в build.files (урок 2.2.6 №1)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('autostart.js'));
});
