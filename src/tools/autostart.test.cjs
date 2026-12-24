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
          ? [
              {
                name: 'electron.app.Blitz Stats',
                path: reg.run.path,
                args: reg.run.args,
                scope: 'user',
                enabled: !reg.deactivated,
              },
            ]
          : [],
      };
    },
    set(opts) {
      reg.setCalls.push(opts);
      if (opts.openAtLogin) reg.run = { path: opts.path, args: opts.args };
      else {
        reg.run = null;
        reg.deactivated = false;
      }
    },
  };
}

// Реплика reconcileAutostart() из main.js поверх мока.
function reconcile(win, desired, exePath, recordedPath, explicitOff) {
  const os = win.get(exePath);
  const plan = A.planReconcile({ desired, explicitOff, os, exePath, recordedPath });
  if (plan.action !== 'none') {
    win.set({
      openAtLogin: plan.action === 'write-on',
      path: exePath,
      args: A.argsForWrite(os, exePath, recordedPath),
    });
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

test('запись удалена извне, путь тот же: не воскресаем, честное off', () => {
  const win = fakeWindows(); // записи нет, а мы её раньше писали по этому пути
  const plan = reconcile(win, true, INSTALLED, INSTALLED);
  assert.equal(plan.action, 'none');
  // ПАВ: не «отключено в Windows» (деактивации нет), а честное off.
  assert.equal(plan.state, 'off');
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

test('ПАВ: активная запись с чужими аргументами не переписывается каждый запуск', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: ['--my-flag'] });
  win.reg.setCalls.length = 0;
  for (let launch = 0; launch < 3; launch++) {
    const plan = reconcile(win, true, INSTALLED, INSTALLED);
    assert.equal(plan.action, 'none');
    // Видимый старт без --hidden называется честно on-visible.
    assert.equal(plan.state, 'on-visible');
    assert.equal(plan.reason, 'args-preserved-visible');
  }
  assert.equal(win.reg.setCalls.length, 0, 'реестр каждый старт не трогаем');
  assert.deepEqual(win.reg.run.args, ['--my-flag'], 'аргументы пользователя сохранены');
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

test('ПАВ: включено в Windows при выключенной настройке: не воскресает, запись убирается', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.setCalls.length = 0;
  const plan = reconcile(win, false, INSTALLED, null);
  assert.equal(plan.action, 'write-off');
  assert.equal(plan.state, 'off');
  assert.equal(plan.syncDesired, null, 'настройка молча не включается обратно');
  assert.equal(win.reg.run, null, 'нашей записи не осталось');
  // Следующий запуск: тихо, записи нет и сама не появляется.
  const again = reconcile(win, false, INSTALLED, INSTALLED, true);
  assert.equal(again.action, 'none');
  assert.equal(again.state, 'off');
  assert.equal(win.reg.run, null);
});

test('явный тогл после отключения в Windows: пишем, состояние честно перечитано', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.deactivated = true;
  // Пользователь сам поставил галочку в приложении — это согласие.
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  const plan = A.planReconcile({
    desired: true,
    os: win.get(INSTALLED),
    exePath: INSTALLED,
    recordedPath: INSTALLED,
  });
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
  // Две честные формы одного удаления: литеральные DeleteRegValue в
  // Uninstall (канал) или макросы UnDeleteRunOurs/UnDeleteRunValueOurs
  // (desktop, ПDT4/ПME1-230: удаляется только значение, указывающее на
  // этот INSTDIR, — чужая установка автозапуск не теряет). В обеих
  // формах каждое имя из RUN_VALUE_NAMES обязано чиститься в обоих
  // ключах (Run + StartupApproved) и в HKCU/HKLM/HKU.
  const macroForm = nsi.includes('!macro UnDeleteRunOurs');
  if (macroForm) {
    const valueMacro = nsi.slice(
      nsi.indexOf('!macro UnDeleteRunValueOurs'),
      nsi.indexOf('!macro UnDeleteRunOurs'),
    );
    for (const key of ['CurrentVersion\\Run', 'CurrentVersion\\Explorer\\StartupApproved\\Run']) {
      const needle =
        'DeleteRegValue $' +
        '{ROOTKEY} "$' +
        '{PREFIX}Software\\Microsoft\\Windows\\' +
        key +
        '" "$' +
        '{VALUENAME}"';
      assert.ok(valueMacro.includes(needle), 'нет в UnDeleteRunValueOurs: ' + needle);
    }
    const oursMacro = nsi.slice(
      nsi.indexOf('!macro UnDeleteRunOurs'),
      nsi.indexOf('!macro UnCheckProtocolOurs'),
    );
    for (const name of A.RUN_VALUE_NAMES) {
      const nsiName = name.replace('Blitz Stats', '$' + '{APPNAME}');
      assert.ok(
        oursMacro.includes(
          '!insertmacro UnDeleteRunValueOurs $' + '{ROOTKEY} "$' + '{PREFIX}" "' + nsiName + '"',
        ),
        'имя не в UnDeleteRunOurs: ' + nsiName,
      );
    }
    assert.ok(uninstall.includes('!insertmacro UnDeleteRunOurs HKCU ""'), 'HKCU чистка');
    assert.ok(uninstall.includes('!insertmacro UnDeleteRunOurs HKLM ""'), 'HKLM чистка');
    assert.ok(
      uninstall.includes('!insertmacro UnDeleteRunOurs HKU "$UninstHive\\"'),
      'HKU чистка по кустам',
    );
  } else {
    for (const name of A.RUN_VALUE_NAMES) {
      const nsiName = name.replace('Blitz Stats', '$' + '{APPNAME}');
      for (const key of ['CurrentVersion\\Run', 'CurrentVersion\\Explorer\\StartupApproved\\Run']) {
        const needle =
          'DeleteRegValue HKCU "Software\\Microsoft\\Windows\\' + key + '" "' + nsiName + '"';
        assert.ok(uninstall.includes(needle), 'нет в Uninstall: ' + needle);
      }
    }
    assert.ok(uninstall.includes('DeleteRegValue HKLM'), 'HKLM чистка');
    assert.ok(uninstall.includes('DeleteRegValue HKU "$UninstHive\\'), 'HKU чистка по кустам');
  }
  // Повышенный деинсталлятор: кусты других пользователей (HKU).
  assert.ok(uninstall.includes('EnumRegKey $UninstHive HKU'), 'HKU-обход кустов');
});

test('portable.nsi: пробрасывает --portable-exe=$EXEPATH и командную строку', () => {
  const nsi = readRepo('portable.nsi');
  assert.ok(nsi.includes('--portable-exe="$EXEPATH"'), 'реальный путь portable exe');
  assert.ok(nsi.includes('$' + '{GetParameters}'), 'форвард --hidden из автозапуска');
});

test('main.js: нет слепого re-assert, есть reconcile и честное состояние в UI', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(!main.includes('re-assert the login item each launch'), 'слепой re-assert убран');
  assert.ok(main.includes('reconcileAutostart();'), 'reconcile при запуске');
  assert.ok(
    main.includes("require('./autostart.js')") || main.includes("lazyRequire('./autostart.js')"),
    'модуль подключён',
  );
  assert.ok(main.includes('autostartState: autostartUiState()'), 'состояние уходит в UI');
  assert.ok(main.includes('executableWillLaunchAtLogin'), 'деактивация в Windows проверяется');
  // Фронт B 2в: подсказка автозапуска — в widget-panel230.js.
  const renderer =
    fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8') +
    fs.readFileSync(path.join(ROOT, 'renderer', 'widget-panel230.js'), 'utf8');
  assert.ok(renderer.includes('disabled-in-windows'), 'рендерер показывает отключение в Windows');
  assert.ok(renderer.includes('Автозапуск отключён в Windows'), 'честная подсказка пользователю');
  assert.ok(
    main.includes('portable-missing'),
    'пропавший portable-файл — честное состояние, не галочка',
  );
  assert.ok(main.includes('autostartExplicitOffAt'), 'ПАВ: tombstone явного выключения');
  assert.ok(main.includes('verifyAutostart'), 'ПАВ: верификация после записи в Run');
  assert.ok(main.includes('argsForWrite'), 'ПАВ: аргументы записи сохраняются');
  assert.ok(!main.includes('autostartPath = desired ?'), 'ПАВ: путь при выкл не затирается в null');
  assert.ok(renderer.includes('write-failed'), 'ПАВ: честная ошибка записи в UI');
  assert.ok(renderer.includes('portable-missing'), 'подсказка про пропавший portable-файл');
});

test('package.json: autostart.js в build.files (урок 2.2.6 №1)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('autostart.js'));
});

// --- ПАВ 2.2.8: остаточные дыры анализа 08:46 CET ---
// Свежий store/дефолты первой фазой выше; здесь существующий профиль:
// явное выкл, чужие записи, формы пути, подсказки, аргументы.

test('ПАВ: явное выкл + оставшаяся активная запись — уборка, не воскрешение', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  win.reg.setCalls.length = 0;
  // Выключение в приложении молча не применилось в реестре.
  const plan = reconcile(win, false, INSTALLED, INSTALLED, true);
  assert.equal(plan.action, 'write-off');
  assert.equal(plan.reason, 'explicit-off-leftover');
  assert.equal(plan.syncDesired, null);
  assert.equal(win.reg.run, null);
  for (let launch = 0; launch < 3; launch++) {
    assert.equal(reconcile(win, false, INSTALLED, INSTALLED, true).action, 'none');
  }
  assert.equal(win.reg.run, null, 'после перезапусков запись сама не появляется');
});

test('ПАВ: tombstone старше desired=true из битого/импортированного store', () => {
  const win = fakeWindows();
  win.set({ openAtLogin: true, path: INSTALLED, args: A.AUTOSTART_ARGS });
  const plan = reconcile(win, true, INSTALLED, INSTALLED, true);
  assert.equal(plan.action, 'write-off');
  assert.equal(win.reg.run, null);
});

test('ПАВ: чужая app.exe не блокирует и не воскрешает (коллизия basename)', () => {
  const exe = 'D:\\Games\\app.exe';
  for (const enabled of [false, true]) {
    const plan = A.planReconcile({
      desired: true,
      recordedPath: exe,
      exePath: exe,
      os: {
        openAtLogin: false,
        executableWillLaunchAtLogin: false,
        launchItems: [{ name: 'OtherApp', path: 'C:\\Other\\app.exe', enabled }],
      },
    });
    assert.equal(plan.action, 'none');
    assert.equal(plan.state, 'off', 'enabled=' + enabled);
    assert.equal(plan.reason, 'entry-removed-externally');
  }
  const ours = A.ourLaunchItems(
    [
      { name: 'OtherApp', path: 'C:\\Other\\app.exe', enabled: true },
      { name: 'MyShortcut', path: exe, enabled: true },
      { name: 'electron.app.Blitz Stats', path: 'E:\\Old\\Blitz Stats.exe', enabled: true },
    ],
    exe,
    exe,
  );
  assert.equal(ours.length, 2, 'полный путь и наше имя — наши, basename — нет');
});

test('ПАВ: чужая запись при выключенной настройке не трогается', () => {
  const plan = A.planReconcile({
    desired: false,
    explicitOff: true,
    recordedPath: INSTALLED,
    exePath: INSTALLED,
    os: {
      openAtLogin: false,
      executableWillLaunchAtLogin: false,
      launchItems: [{ name: 'OtherApp', path: 'C:\\Other\\Blitz Stats.exe', enabled: true }],
    },
  });
  assert.equal(plan.action, 'none');
  assert.equal(plan.state, 'off');
});

test('ПАВ: samePath знает формы одного пути Windows', () => {
  for (const variant of [
    'C:\\\\Program Files\\\\Blitz Stats\\\\Blitz Stats.exe',
    'C:\\Program Files\\Blitz Stats\\.\\Blitz Stats.exe',
    '\\\\?\\C:\\Program Files\\Blitz Stats\\Blitz Stats.exe',
    'C:\\Program Files\\Blitz Stats.\\Blitz Stats.exe',
    'C:\\PROGRA~1\\BLITZS~1\\BLITZS~1.EXE',
    'c:/program files/blitz stats/blitz stats.exe',
    '"C:\\Program Files\\Blitz Stats\\Blitz Stats.exe"',
    'C:\\Program Files\\Other\\..\\Blitz Stats\\Blitz Stats.exe',
    'C:\\Program Files \\Blitz Stats\\Blitz Stats.exe ',
  ]) {
    assert.equal(A.samePath(variant, INSTALLED), true, variant);
  }
  assert.equal(A.samePath('C:\\PROGRA~2\\Blitz Stats\\Blitz Stats.exe', INSTALLED), false);
  assert.equal(A.samePath('D:\\Program Files\\Blitz Stats\\Blitz Stats.exe', INSTALLED), false);
  assert.equal(A.samePath('C:\\Program Files\\Blitz Stats\\Other.exe', INSTALLED), false);
});

test('ПАВ: cleanExePath — только абсолютный локальный путь', () => {
  for (const bad of [
    'Blitz Stats.exe',
    '.\\Blitz Stats.exe',
    'C:Blitz Stats.exe',
    '\\Blitz Stats.exe',
    '\\\\server\\share\\Blitz Stats.exe',
    '\\\\?\\UNC\\server\\share\\Blitz Stats.exe',
    '%TEMP%\\Blitz Stats.exe',
    'C:\\Apps\\*.exe',
    'C:\\Apps\\Blitz Stats.exe:ads',
    'C:\\Apps\\CON.exe',
    'C:\\Apps\\Blitz Stats.dll',
  ]) {
    assert.equal(A.cleanExePath(bad), null, bad);
  }
  assert.equal(A.cleanExePath('C:/Apps/./Blitz Stats.exe'), 'C:\\Apps\\Blitz Stats.exe');
  assert.equal(A.cleanExePath('\\\\?\\C:\\Program Files\\Blitz Stats\\Blitz Stats.exe'), INSTALLED);
});

test('ПАВ: значение Run — абсолютный закавыченный путь именно этого exe', () => {
  assert.equal(
    A.quoteRunValue(INSTALLED, ['--hidden']),
    '"C:\\Program Files\\Blitz Stats\\Blitz Stats.exe" --hidden',
  );
  assert.equal(A.quoteRunValue('Blitz Stats.exe', []), null);
  assert.equal(A.quoteRunValue('\\\\server\\share\\Blitz Stats.exe', []), null);
});

test('ПАВ: чужая portable-подсказка не уводит установленное приложение', () => {
  for (const hintPath of ['C:\\Tools\\anything.exe', 'D:\\Games\\Blitz Stats.exe']) {
    const r = A.resolveExePath({
      env: { PORTABLE_EXECUTABLE_FILE: hintPath },
      argv: [],
      execPath: INSTALLED,
      exists: () => true,
    });
    assert.equal(r.path, INSTALLED, hintPath);
    assert.equal(r.source, 'exec');
  }
  // Та же подсказка при временной распаковке — легитимный portable.
  const ok = A.resolveExePath({
    env: { PORTABLE_EXECUTABLE_FILE: 'D:\\Games\\app.exe' },
    argv: [],
    execPath: TEMP_EXE,
    exists: () => true,
  });
  assert.equal(ok.path, 'D:\\Games\\app.exe', 'переименованный portable из temp');
});

test('ПАВ: невалидная подсказка и portable без подсказки не пишут мусор', () => {
  const rel = A.resolveExePath({
    env: { PORTABLE_EXECUTABLE_FILE: 'Blitz Stats.exe' },
    argv: [],
    execPath: INSTALLED,
    exists: () => true,
  });
  assert.equal(rel.path, INSTALLED);
  const relTemp = A.resolveExePath({
    env: { PORTABLE_EXECUTABLE_FILE: '\\\\server\\share\\Blitz Stats.exe' },
    argv: [],
    execPath: TEMP_EXE,
    exists: () => true,
  });
  assert.equal(relTemp.path, null);
  assert.equal(relTemp.source, 'portable-invalid');
  const noHint = A.resolveExePath({ env: {}, argv: [], execPath: TEMP_EXE, exists: () => true });
  assert.equal(noHint.path, null, 'temp-путь распаковки в Run не пишем');
  assert.equal(noHint.source, 'portable-hint-missing');
  const uncExec = A.resolveExePath({
    env: {},
    argv: [],
    execPath: '\\\\server\\share\\Blitz Stats.exe',
    exists: () => true,
  });
  assert.equal(uncExec.path, null);
  assert.equal(uncExec.source, 'exec-invalid');
});

test('ПАВ: аргументы переносятся при переезде, а не сбрасываются', () => {
  const win = fakeWindows();
  // EQ01: переносятся только известные флаги приложения (whitelist);
  // произвольные --my-flag/--lang в Run больше не пишутся.
  win.set({
    openAtLogin: true,
    path: PORTABLE,
    args: ['--hidden', '--portable-exe=' + PORTABLE, '--my-flag'],
  });
  const plan = reconcile(win, true, INSTALLED, PORTABLE);
  assert.equal(plan.action, 'write-on');
  assert.equal(plan.reason, 'path-moved');
  assert.equal(win.reg.run.path, INSTALLED);
  assert.deepEqual(win.reg.run.args, ['--hidden', '--portable-exe=' + PORTABLE]);
});

test('ПАВ: верификация после записи ловит расхождение с реестром', () => {
  const stillOn = {
    openAtLogin: true,
    executableWillLaunchAtLogin: true,
    launchItems: [{ name: 'electron.app.Blitz Stats', path: INSTALLED, enabled: true }],
  };
  const offVerdict = A.verifyAutostart({
    desired: false,
    explicitOff: true,
    os: stillOn,
    exePath: INSTALLED,
    recordedPath: INSTALLED,
  });
  assert.equal(offVerdict.ok, false);
  assert.equal(offVerdict.state, 'write-failed');
  const onVerdict = A.verifyAutostart({
    desired: true,
    os: { openAtLogin: false, executableWillLaunchAtLogin: false, launchItems: [] },
    exePath: INSTALLED,
    recordedPath: INSTALLED,
  });
  assert.equal(onVerdict.ok, false);
  assert.equal(onVerdict.state, 'write-failed');
  const okVerdict = A.verifyAutostart({
    desired: true,
    os: stillOn,
    exePath: INSTALLED,
    recordedPath: INSTALLED,
  });
  assert.deepEqual([okVerdict.ok, okVerdict.state], [true, 'on-visible']);
});

test('ПАВ: импорт настроек автозапуск и tombstone не меняет (consent ПМ)', () => {
  const pm = requireHere('../pm228.js');
  const cur = { autostart: false, autostartPath: INSTALLED, autostartExplicitOffAt: 123 };
  const r = pm.sanitizeImportedSettings(
    { autostart: true, autostartPath: 'C:\\Evil\\x.exe', autostartExplicitOffAt: null },
    cur,
  );
  assert.equal(r.settings.autostart, false);
  assert.equal(r.settings.autostartPath, INSTALLED);
  assert.equal(r.settings.autostartExplicitOffAt, 123);
});
