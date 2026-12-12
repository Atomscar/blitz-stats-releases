// autostart.js — автозапуск с Windows (2.2.7, пакет 6д, находка
// 04:06). Три дефекта, которые чинит этот модуль вместе с main.js
// и installer.nsi:
//
// 1) Portable писал в HKCU Run мёртвый путь: приложение работает из
//    %TEMP% (распаковка portable-лаунчера), process.execPath —
//    временный exe, исчезающий после выхода. Реальный путь исходного
//    portable .exe приходит двумя путями: PORTABLE_EXECUTABLE_FILE
//    (electron-builder portable) или --portable-exe=<path> (наш
//    кастомный NSIS-лаунчер portable.nsi — он эту переменную сам не
//    выставляет, поэтому пробрасывает $EXEPATH аргументом и заодно
//    форвардит --hidden). Если подсказка есть, но файл по ней не
//    существует, писать НЕЧЕГО: честный отказ вместо мёртвой записи
//    в реестре и галочки, которая врёт.
//
// 2) Слепой re-assert при каждом запуске перекрывал отключение
//    пользователем в Параметры Windows / Диспетчере задач: запись
//    Run остаётся, но ключ деактивирован (StartupApproved), а
//    приложение переписывало её молча и показывало галочку из
//    store. Теперь при запуске читается реальное состояние ОС
//    (getLoginItemSettings: openAtLogin +
//    executableWillLaunchAtLogin + launchItems) и решение принимает
//    planReconcile(): отключено в Windows — не трогаем и честно
//    показываем «отключено в Windows»; запись пропала, а путь тот
//    же — пользователь удалил её сам, тоже не воскрешаем; путь
//    реально изменился (переезд portable, переустановка в другую
//    папку, устаревшая запись в launchItems) — переписываем один
//    раз на новый путь. Явный тогл в приложении — всегда запись:
//    это прямое согласие пользователя, оно старше отключения в
//    Windows (если Windows всё равно держит деактивацию, UI после
//    перечитывания честно покажет «отключено в Windows»).
//
// 3) Деинсталлятор не удалял запись HKCU Run — чинится в
//    installer.nsi (Uninstall удаляет значения Run и
//    Explorer\StartupApproved\Run для всех имён ниже, HKCU/HKU/HKLM).
//    RUN_VALUE_NAMES здесь — единый список имён значения реестра:
//    Electron строит имя как `electron.app.<app name>`, в упакованном
//    приложении app name = productName «Blitz Stats», в dev —
//    name из package.json «blitz-stats»; голые варианты — на всякий
//    случай ручных/старых записей. Юнит-тест следит grep-гейтом,
//    что installer.nsi удаляет каждое имя из этого списка.
//
// Чистый модуль без Electron: env/argv/exists/состояние ОС
// инжектятся, тестируется в обычном node (tools/autostart.test.cjs).

const AUTOSTART_ARGS = ['--hidden'];

const RUN_VALUE_NAMES = [
  'electron.app.Blitz Stats',
  'electron.app.blitz-stats',
  'Blitz Stats',
  'blitz-stats',
];

// Путь exe из подсказки (env/аргумент): только непустая строка без
// кавычек и управляющих символов, заканчивающаяся на .exe. Кавычки
// по краям снимаем (лаунчеры любят их добавлять).
function cleanExePath(value) {
  if (typeof value !== 'string') return null;
  let p = value.trim();
  if (p.length >= 2 && p.startsWith('"') && p.endsWith('"')) {
    p = p.slice(1, -1).trim();
  }
  if (!p || p.length > 1024) return null;
  for (let i = 0; i < p.length; i++) {
    const code = p.charCodeAt(i);
    if (code < 32 || p[i] === '"') return null;
  }
  if (!/\.exe$/i.test(p)) return null;
  return p;
}

// Подсказка portable: env electron-builder старше аргумента нашего
// лаунчера (если оба заданы, env — официальный канал).
function portableHint(env, argv) {
  const fromEnv = cleanExePath(env ? env.PORTABLE_EXECUTABLE_FILE : null);
  if (fromEnv) return { path: fromEnv, source: 'portable-env' };
  const args = Array.isArray(argv) ? argv : [];
  for (const a of args) {
    if (typeof a === 'string' && a.startsWith('--portable-exe=')) {
      const fromArg = cleanExePath(a.slice('--portable-exe='.length));
      if (fromArg) return { path: fromArg, source: 'portable-arg' };
    }
  }
  return null;
}

// Какой exe писать в автозапуск. Возвращает { path, source, hint }:
// path=null — писать нельзя (portable-подсказка есть, но файла по
// ней нет: мёртвую запись не создаём). hint нужен для ВЫКЛЮЧЕНИЯ:
// удалять запись надо по тому же пути, даже если файл уже переехал.
function resolveExePath(opts) {
  const o = opts || {};
  const hint = portableHint(o.env, o.argv);
  if (hint) {
    const exists = typeof o.exists === 'function' ? o.exists : () => true;
    let ok = false;
    try {
      ok = !!exists(hint.path);
    } catch (_e) {
      ok = false;
    }
    if (ok) return { path: hint.path, source: hint.source, hint: hint.path };
    return { path: null, source: 'portable-missing', hint: hint.path };
  }
  const execPath = typeof o.execPath === 'string' && o.execPath ? o.execPath : null;
  return { path: execPath, source: 'exec', hint: null };
}

// Пути Windows сравниваем без регистра и с едиными слешами.
function samePath(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const norm = (p) => p.trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  return norm(a) === norm(b);
}

function baseName(p) {
  if (typeof p !== 'string') return '';
  const parts = p.replace(/\//g, '\\').split('\\');
  return (parts[parts.length - 1] || '').toLowerCase();
}

// Записи launchItems, относящиеся к нам: имя значения из нашего
// списка или exe с тем же именем файла, что текущий.
function ourLaunchItems(launchItems, exePath) {
  const items = Array.isArray(launchItems) ? launchItems : [];
  const exeBase = baseName(exePath);
  return items.filter((it) => {
    if (!it || typeof it !== 'object') return false;
    if (RUN_VALUE_NAMES.includes(it.name)) return true;
    return !!exeBase && baseName(it.path) === exeBase;
  });
}

// Решение при запуске (НЕ явный тогл). Вход:
//   desired      — настройка в приложении (store.settings.autostart)
//   os           — { openAtLogin, executableWillLaunchAtLogin,
//                    launchItems } или null (не Windows / API упал)
//   exePath      — текущий реальный путь exe (resolveExePath)
//   recordedPath — путь, который мы последний раз успешно писали
//                  (store.settings.autostartPath), или null (legacy)
// Выход: { action: 'none'|'write-on'|'write-off',
//          state: 'on'|'off'|'disabled-in-windows'|'unknown',
//          syncDesired: true|false|null, reason }
// state — то, что честно показывает UI; syncDesired — подтянуть
// настройку приложения к реальности Windows, когда пользователь
// включил автозапуск там, а не в приложении.
function planReconcile(opts) {
  const o = opts || {};
  const desired = o.desired === true;
  const os = o.os && typeof o.os === 'object' ? o.os : null;
  if (!os) {
    return { action: 'none', state: 'unknown', syncDesired: null, reason: 'os-unknown' };
  }
  const openAtLogin = os.openAtLogin === true;
  const willLaunch = os.executableWillLaunchAtLogin === true;
  const items = ourLaunchItems(os.launchItems, o.exePath);
  const deactivatedHere = items.some((it) => it.enabled === false && samePath(it.path, o.exePath));
  const stale = items.filter((it) => !samePath(it.path, o.exePath));
  const staleDeactivated = stale.some((it) => it.enabled === false);

  if (willLaunch) {
    // Реально запускается при входе — это и есть правда для UI.
    if (openAtLogin) {
      return {
        action: 'none',
        state: 'on',
        syncDesired: desired ? null : true,
        reason: 'already-on',
      };
    }
    // Запись есть и активна, но с другими аргументами (старая
    // версия без --hidden). Нормализуем аргументы одной записью —
    // это не воскрешение отключённого: оно и так включено.
    return {
      action: desired ? 'write-on' : 'none',
      state: 'on',
      syncDesired: desired ? null : true,
      reason: 'args-differ',
    };
  }

  // Не запускается при входе.
  if (openAtLogin || deactivatedHere) {
    // Запись есть, но деактивирована в Windows — выбор пользователя
    // в ОС старше настройки приложения: молча НЕ переписываем.
    if (desired) {
      return {
        action: 'none',
        state: 'disabled-in-windows',
        syncDesired: null,
        reason: 'deactivated-in-windows',
      };
    }
    // Настройка выключена, а деактивированный остаток висит —
    // прибираемся одной записью выключения (запуск и так запрещён,
    // волю пользователя это не перекрывает).
    return {
      action: 'write-off',
      state: 'off',
      syncDesired: null,
      reason: 'cleanup-deactivated-leftover',
    };
  }

  // Записи для текущего пути нет вообще.
  if (!desired) {
    return { action: 'none', state: 'off', syncDesired: null, reason: 'already-off' };
  }
  if (staleDeactivated) {
    // Старая запись по прежнему пути была отключена в Windows —
    // переезд приложения не отменяет этот выбор.
    return {
      action: 'none',
      state: 'disabled-in-windows',
      syncDesired: null,
      reason: 'stale-entry-deactivated-in-windows',
    };
  }
  const recorded = typeof o.recordedPath === 'string' && o.recordedPath ? o.recordedPath : null;
  if (stale.length > 0) {
    // Активная запись по старому пути: приложение переехало —
    // переписываем на текущий путь один раз.
    return { action: 'write-on', state: 'on', syncDesired: null, reason: 'path-moved' };
  }
  if (!recorded) {
    // Legacy: настройка включена старой версией, путь мы ещё не
    // записывали. Один assert при первом запуске новой версии
    // (деактивированная запись сюда не попадает — она выше).
    return { action: 'write-on', state: 'on', syncDesired: null, reason: 'legacy-first-assert' };
  }
  if (!samePath(recorded, o.exePath)) {
    return { action: 'write-on', state: 'on', syncDesired: null, reason: 'path-moved' };
  }
  // Путь тот же, записи нет: пользователь удалил её сам (реестр /
  // сторонний менеджер автозагрузки). Не воскресаем против воли.
  return {
    action: 'none',
    state: 'disabled-in-windows',
    syncDesired: null,
    reason: 'entry-removed-externally',
  };
}

// Эффективное состояние для UI без решения о записи: тот же план,
// действие игнорируется вызывающим.
function effectiveState(opts) {
  return planReconcile(opts).state;
}

module.exports = {
  AUTOSTART_ARGS,
  RUN_VALUE_NAMES,
  cleanExePath,
  portableHint,
  resolveExePath,
  samePath,
  ourLaunchItems,
  planReconcile,
  effectiveState,
};
