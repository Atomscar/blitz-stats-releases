// autostart.js — автозапуск с Windows (2.2.7 пакет 6д + ПАВ 2.2.8,
// находки глубокого анализа 12 Dec 2026 08:46 CET).
//
// Базовые правила 6д: portable не пишет в Run мёртвый %TEMP%-путь
// распаковки (реальный путь исходного .exe — PORTABLE_EXECUTABLE_FILE
// или --portable-exe=<path> от нашего NSIS-лаунчера); отключение в
// Параметры Windows / Диспетчере задач (StartupApproved) не
// перекрывается слепым re-assert при запуске; деинсталлятор чистит
// Run+StartupApproved (installer.nsi, имена — RUN_VALUE_NAMES ниже).
//
// ПАВ закрывает остаточные дыры:
// 1) Явное «выкл» не воскресает: main ставит tombstone
//    autostartExplicitOffAt и НЕ затирает autostartPath; план при
//    оставшейся активной записи — write-off (убрать нашу запись),
//    а не syncDesired=true. Настройка выключена — записи нет и сама
//    она не появляется, пока пользователь сам не включит.
// 2) Чужая запись Run с тем же basename exe (app.exe/setup.exe) —
//    не наша: матчим только по имени значения из RUN_VALUE_NAMES
//    или по ПОЛНОМУ пути (текущий exe / записанный нами путь).
// 3) samePath знает формы одного пути Windows: двойные слеши, \.\,
//    .., префикс \\?\, точки/пробелы в конце компонентов, регистр,
//    прямые слеши и 8.3-имена (PROGRA~1, BLITZS~1.EXE).
// 4) В Run пишется только полностью квалифицированный локальный
//    путь X:\...exe: относительный, drive-relative, UNC и сетевой
//    путь отклоняются (cleanExePath).
// 5) Portable-подсказка не доверяется слепо: она перекрывает
//    execPath, только если execPath — временная распаковка
//    portable (или подсказка указывает на тот же файл). Унаследованная
//    чужая PORTABLE_EXECUTABLE_FILE установленное приложение на
//    чужой .exe не уводит.
// 6) Аргументы существующей нашей записи сохраняются: активная
//    запись с аргументами не --hidden не переписывается каждый
//    запуск, а при явной записи (тогл/переезд) прежние аргументы
//    переносятся (argsForWrite), а не сбрасываются в --hidden.
// Плюс verifyAutostart: после записи состояние перечитывается и
// расхождение с желаемым — честная ошибка UI, а не галочка-ложь.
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

// Имена exe, которые мы сами выпускаем: подсказка с таким basename
// правдоподобна, с любым другим — только при временной распаковке.
const EXPECTED_EXE_BASENAMES = ['blitz stats.exe', 'blitz-stats.exe'];

// Известные 8.3-алиасы системных папок: генерировать их из длинного
// имени нельзя (PROGRA~1 vs PROGRA~2 зависят от порядка создания).
const KNOWN_83 = {
  'progra~1': 'program files',
  'progra~2': 'program files (x86)',
  'docume~1': 'documents and settings',
};

function stripOuterQuotes(p) {
  const t = p.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).trim();
  return t;
}

// Каноническая форма пути Windows для сравнения/записи: единые
// слеши, схлопнутые разделители, разрешённые . и .., срезанный
// префикс \\?\ (и \\.\), обрезанные точки/пробелы в конце
// компонентов (Windows их игнорирует). UNC сохраняет ведущие \\.
// Возвращает null для не-строк/пустых. Регистр сохраняется, если
// не попросили lower.
function normalizeWinPath(value, lower) {
  if (typeof value !== 'string') return null;
  let p = stripOuterQuotes(value).replace(/\//g, '\\');
  if (!p) return null;
  let unc = false;
  if (/^\\\\\?\\unc\\/i.test(p)) {
    p = '\\\\' + p.slice(8);
    unc = true;
  } else if (/^\\\\[?.]\\/.test(p)) {
    p = p.slice(4); // \\?\C:\... или \\.\C:\... — тот же локальный путь
  } else if (p.startsWith('\\\\')) {
    unc = true;
  }
  const drive = /^[A-Za-z]:/.test(p) ? p.slice(0, 2) : null;
  const rest = drive ? p.slice(2) : p;
  // ПAP-230: укоренённость — часть пути: C:foo (drive-relative),
  // \foo (root-relative) и foo (relative) — разные пути, не C:\foo.
  const rooted = drive ? rest.startsWith('\\') : p.startsWith('\\');
  const parts = [];
  for (const raw of rest.split('\\')) {
    if (raw === '' || raw === '.') continue;
    if (raw === '..') {
      // .. не поднимается выше корня диска и выше \\server\share.
      const floor = unc ? 2 : 0;
      if (parts.length > floor) parts.pop();
      continue;
    }
    const comp = raw.replace(/[. ]+$/, '');
    if (comp) parts.push(lower ? comp.toLowerCase() : comp);
  }
  if (!drive && !unc && parts.length === 0) return null;
  const head = drive
    ? (lower ? drive.toLowerCase() : drive) + (rooted ? '\\' : '')
    : unc
      ? '\\\\'
      : rooted
        ? '\\'
        : '';
  const joined = head + parts.join('\\');
  return joined || null;
}

// Кандидат 8.3-имени длинного компонента: пробелы/точки убираются,
// база режется до 6 символов + ~1, расширение — до 3. Только ~1:
// ~2+ означает коллизию с другим файлом, без WinAPI не разрешить.
function short83Candidate(component) {
  const dot = component.lastIndexOf('.');
  const base = dot > 0 ? component.slice(0, dot) : component;
  const ext = dot > 0 ? component.slice(dot + 1) : '';
  const cleanBase = base.replace(/[\s.+,[\];=]/g, '').toUpperCase();
  if (cleanBase.length <= 8 && base === cleanBase.toLowerCase()) return null;
  if (cleanBase.length < 7) return null;
  const cleanExt = ext
    .replace(/[\s.+,[\];=]/g, '')
    .toUpperCase()
    .slice(0, 3);
  return (cleanBase.slice(0, 6) + '~1' + (cleanExt ? '.' + cleanExt : '')).toLowerCase();
}

function is83Component(component) {
  return /^[^.]{1,6}~\d+(\.[^.]{1,3})?$/.test(component);
}

function componentEquals(a, b) {
  if (a === b) return true;
  for (const [short, long] of [
    [a, b],
    [b, a],
  ]) {
    if (!is83Component(short)) continue;
    if (KNOWN_83[short] === long) return true;
    if (short.endsWith('~1') || /~1\./.test(short)) {
      // ПАВТО230: 8.3-алиас неоднозначен при длинном имени с тем же
      // 6-символьным префиксом (BLITZS~1 = и «Blitz Stats», и
      // «Blitz Stats Old»): без WinAPI матчим только короткие имена
      // и известные системные папки (KNOWN_83 выше), иначе fail-closed.
      const dot = long.lastIndexOf('.');
      const longBase = (dot > 0 ? long.slice(0, dot) : long).replace(/[\s.+,[\];=]/g, '');
      if (longBase.length <= 10 && short83Candidate(long) === short) return true;
    }
  }
  return false;
}

// Один и тот же файл Windows во всех его формах записи.
function samePath(a, b) {
  const na = normalizeWinPath(a, true);
  const nb = normalizeWinPath(b, true);
  if (!na || !nb) return false;
  // ПAP-230: префикс (диск/UNC/укоренённость) сравнивается отдельно:
  // split+filter терял ведущий слеш и равнял relative с absolute.
  const splitPrefix = (n) => {
    const m = /^([a-z]:\\|[a-z]:|\\\\|\\)/.exec(n);
    const prefix = m ? m[1] : '';
    return { prefix, parts: n.slice(prefix.length).split('\\').filter(Boolean) };
  };
  const sa = splitPrefix(na);
  const sb = splitPrefix(nb);
  if (sa.prefix !== sb.prefix) return false;
  if (sa.parts.length !== sb.parts.length) return false;
  return sa.parts.every((comp, i) => componentEquals(comp, sb.parts[i]));
}

function baseName(p) {
  const n = normalizeWinPath(p, true);
  if (!n) return '';
  const parts = n.split('\\').filter(Boolean);
  return parts[parts.length - 1] || '';
}

// Путь, который разрешено писать в Run: только полностью
// квалифицированный локальный X:\...exe. Относительный,
// drive-relative (C:foo), корневой (\foo), UNC (\\server\share),
// %VAR%-пути и мусор с кавычками/управляющими символами/вайлдкардами
// отклоняются. Возвращает канонический путь (слеши, ./.. разрешены).
function cleanExePath(value) {
  if (typeof value !== 'string') return null;
  const raw = stripOuterQuotes(value);
  if (!raw || raw.length > 1024) return null;
  const body = raw.startsWith('\\\\?\\') ? raw.slice(4) : raw;
  for (let i = 0; i < body.length; i++) {
    const code = body.charCodeAt(i);
    if (code < 32 || body[i] === '"' || '<>|*?'.includes(body[i])) return null;
  }
  // UNC и device-пути, кроме \\?\X:\, в автозапуск не пишем.
  const local = /^\\\\\?\\([A-Za-z]:[\\/].*)$/.exec(raw);
  const candidate = local ? local[1] : raw;
  if (candidate.startsWith('\\\\')) return null;
  if (!/^[A-Za-z]:[\\/]/.test(candidate)) return null;
  if (candidate.slice(2).includes(':')) return null; // ADS/второй диск
  if (/%[^%\\]+%/.test(candidate)) return null; // ПАВТО230: %VAR% в Run не пишем
  const normalized = normalizeWinPath(candidate, false);
  if (!normalized || !/^[A-Za-z]:\\/.test(normalized)) return null;
  if (!/\.exe$/i.test(normalized)) return null;
  const base = baseName(normalized).replace(/\.exe$/, '');
  if (['con', 'prn', 'aux', 'nul'].includes(base) || /^(com|lpt)[1-9]$/.test(base)) return null;
  return normalized;
}

// Подсказка portable: env electron-builder старше аргумента нашего
// лаунчера. Невалидная подсказка помечается invalid, а не молча
// теряется: при временной распаковке писать temp-путь нельзя.
function portableHint(env, argv) {
  const rawEnv = env ? env.PORTABLE_EXECUTABLE_FILE : null;
  if (typeof rawEnv === 'string' && rawEnv.trim()) {
    const fromEnv = cleanExePath(rawEnv);
    return fromEnv
      ? { path: fromEnv, source: 'portable-env' }
      : { path: null, source: 'portable-env', invalid: true };
  }
  const args = Array.isArray(argv) ? argv : [];
  for (const a of args) {
    if (typeof a === 'string' && a.startsWith('--portable-exe=')) {
      const rawArg = a.slice('--portable-exe='.length);
      if (!rawArg.trim()) continue;
      const fromArg = cleanExePath(rawArg);
      return fromArg
        ? { path: fromArg, source: 'portable-arg' }
        : { path: null, source: 'portable-arg', invalid: true };
    }
  }
  return null;
}

// execPath — временная распаковка portable? Сильные признаки:
// под %TEMP%/%TMP% из env, \AppData\Local\Temp\, \Windows\Temp\
// или папка распаковки вида Temp\BlitzStats-<версия>.
function isTempUnpackPath(execPath, env, tempDirs) {
  const n = normalizeWinPath(execPath, true);
  if (!n) return false;
  const dirs = [];
  if (Array.isArray(tempDirs)) dirs.push(...tempDirs);
  if (env) dirs.push(env.TEMP, env.TMP);
  for (const dir of dirs) {
    const nd = normalizeWinPath(dir, true);
    if (!nd) continue;
    // ПAP-230: широкий TEMP (корень диска, C:\Program Files) не
    // делает установленное приложение portable-распаковкой: temp-
    // каталог обязан быть глубоким или называться temp/tmp.
    const dirParts = nd.split('\\').filter(Boolean);
    const dirBase = dirParts[dirParts.length - 1] || '';
    const plausibleTemp =
      dirParts.length >= 3 || (dirParts.length === 2 && /^(temp|tmp)$/.test(dirBase));
    if (!plausibleTemp) continue;
    if (n === nd || n.startsWith(nd.replace(/\\$/, '') + '\\')) return true;
  }
  if (n.includes('\\appdata\\local\\temp\\')) return true;
  if (n.includes('\\windows\\temp\\')) return true;
  return /\\temp\\blitzstats[^\\]*\\/.test(n);
}

// Какой exe писать в автозапуск. Возвращает { path, source, hint }:
// path=null — писать нельзя (честный отказ вместо мёртвой/чужой
// записи). hint — валидная подсказка для ВЫКЛЮЧЕНИЯ по тому же пути.
function resolveExePath(opts) {
  const o = opts || {};
  const execClean = cleanExePath(o.execPath);
  const hint = portableHint(o.env, o.argv);
  const tempUnpack = isTempUnpackPath(o.execPath, o.env, o.tempDirs);
  if (hint?.invalid) {
    // Мусорная подсказка: установленное приложение её игнорирует,
    // portable из temp без валидной подсказки писать нечего.
    if (tempUnpack) return { path: null, source: 'portable-invalid', hint: null };
    return execClean
      ? { path: execClean, source: 'exec', hint: null }
      : { path: null, source: 'exec-invalid', hint: null };
  }
  if (hint) {
    // ПАВТО230: при битом execPath подсказка доверяется только с нашим
    // basename (Downloads\evil.exe автозапуском не станет). Временная
    // распаковка portable — исключение: переименованный portable легитимен.
    const basenameOk = EXPECTED_EXE_BASENAMES.includes(baseName(hint.path));
    const trusted =
      tempUnpack || (execClean && samePath(hint.path, execClean)) || (!execClean && basenameOk);
    if (!trusted) {
      // Унаследованная чужая подсказка: установленное приложение
      // пишет в Run именно свой exe, а не чужой.
      return { path: execClean, source: 'exec', hint: null };
    }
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
  if (tempUnpack) {
    // Portable без подсказки: temp-путь умрёт после выхода.
    return { path: null, source: 'portable-hint-missing', hint: null };
  }
  return execClean
    ? { path: execClean, source: 'exec', hint: null }
    : { path: null, source: 'exec-invalid', hint: null };
}

// Записи launchItems, относящиеся к нам: наше имя значения ИЛИ
// полный путь текущего exe / записанного нами пути. Совпадение
// только по basename (чужая app.exe) нашей записью НЕ считается.
function ourLaunchItems(launchItems, exePath, recordedPath) {
  const items = Array.isArray(launchItems) ? launchItems : [];
  return items.filter((it) => {
    if (!it || typeof it !== 'object') return false;
    if (exePath && samePath(it.path, exePath)) return true;
    if (recordedPath && samePath(it.path, recordedPath)) return true;
    // ПАВТО230: одно лишь наше имя значения — не доказательство: чужая
    // запись «Blitz Stats» -> malware.exe не наша (её не удаляем/не
    // сохраняем её args). Имя + наш basename (переезд) — наша.
    return RUN_VALUE_NAMES.includes(it.name) && EXPECTED_EXE_BASENAMES.includes(baseName(it.path));
  });
}

// Аргументы для записи в Run: существующие аргументы нашей записи
// (пользователь/установщик их задал) сохраняются, иначе --hidden.
function argsForWrite(os, exePath, recordedPath) {
  const items = ourLaunchItems(os?.launchItems, exePath, recordedPath);
  // ПAP-230: аргументы берём от записи текущего exe, а не от первой
  // попавшейся устаревшей по старому пути.
  const priority = (it) =>
    exePath && samePath(it.path, exePath)
      ? 0
      : recordedPath && samePath(it.path, recordedPath)
        ? 1
        : 2;
  const ordered = items.slice().sort((a, b) => priority(a) - priority(b));
  for (const it of ordered) {
    if (!Array.isArray(it.args)) continue;
    const args = it.args.filter(
      (a) =>
        typeof a === 'string' &&
        a.trim() !== '' &&
        a.length <= 512 &&
        ![...a].some((ch) => ch.charCodeAt(0) < 32),
    );
    // ПАВТО230 + ПAP-230: пустые/пробельные args не теряют --hidden.
    if (args.length) return args.slice(0, 16);
  }
  return AUTOSTART_ARGS.slice();
}

// Как значение Run обязано выглядеть: абсолютный путь в кавычках
// (пробелы в Program Files не ломают запуск) + аргументы.
function quoteRunValue(exePath, args) {
  const clean = cleanExePath(exePath);
  if (!clean) return null;
  const quotedArgs = (Array.isArray(args) ? args : []).map((a) => {
    const s = String(a);
    return /[\s"]/.test(s) ? '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"' : s;
  });
  return '"' + clean + '"' + (quotedArgs.length ? ' ' + quotedArgs.join(' ') : '');
}

// Решение при запуске (НЕ явный тогл). Вход:
//   desired      — настройка в приложении (store.settings.autostart)
//   explicitOff  — tombstone явного выключения (autostartExplicitOffAt)
//   os           — { openAtLogin, executableWillLaunchAtLogin,
//                    launchItems } или null (не Windows / API упал)
//   exePath      — текущий реальный путь exe (resolveExePath)
//   recordedPath — путь, который мы последний раз писали в Run
// Выход: { action: 'none'|'write-on'|'write-off',
//          state: 'on'|'off'|'disabled-in-windows'|'unknown',
//          syncDesired: null, reason }
// syncDesired всегда null: настройку приложения реальность ОС
// больше не переписывает — выключено значит выключено, оставшаяся
// наша запись убирается, а не воскрешает галочку.
function planReconcile(opts) {
  const o = opts || {};
  const explicitOff = o.explicitOff === true;
  const desired = o.desired === true && !explicitOff;
  const os = o.os && typeof o.os === 'object' ? o.os : null;
  if (!os) {
    return { action: 'none', state: 'unknown', syncDesired: null, reason: 'os-unknown' };
  }
  const openAtLogin = os.openAtLogin === true;
  const willLaunch = os.executableWillLaunchAtLogin === true;
  const recorded = typeof o.recordedPath === 'string' && o.recordedPath ? o.recordedPath : null;
  const items = ourLaunchItems(os.launchItems, o.exePath, recorded);
  const here = items.filter((it) => samePath(it.path, o.exePath));
  const deactivatedHere = here.some((it) => it.enabled === false);
  const stale = items.filter((it) => !samePath(it.path, o.exePath));
  const staleDeactivated = stale.some((it) => it.enabled === false);
  const staleActive = stale.some((it) => it.enabled !== false);

  if (willLaunch) {
    if (!desired) {
      // Наша запись осталась активной при выключенной настройке
      // (выключение не сработало / включили в Windows при явном
      // «выкл» в приложении): убираем запись, настройку не трогаем.
      return {
        action: 'write-off',
        state: 'off',
        syncDesired: null,
        reason: explicitOff ? 'explicit-off-leftover' : 'desired-off-entry-present',
      };
    }
    // Запускается при входе — правда для UI. Аргументы не --hidden
    // (ручная правка/установщик) сохраняем, запись не переписываем.
    return {
      action: 'none',
      state: 'on',
      syncDesired: null,
      reason: openAtLogin ? 'already-on' : 'args-preserved',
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
    return {
      action: 'write-off',
      state: 'off',
      syncDesired: null,
      reason: 'cleanup-deactivated-leftover',
    };
  }

  if (!desired) {
    // Устаревшая наша запись по старому пути при выключенной
    // настройке всё равно запустила бы старую копию — убираем.
    // Чужие записи сюда не попадают (матчинг по полному пути/имени).
    if (stale.length > 0) {
      return {
        action: 'write-off',
        state: 'off',
        syncDesired: null,
        reason: 'cleanup-stale-leftover',
      };
    }
    return { action: 'none', state: 'off', syncDesired: null, reason: 'already-off' };
  }

  if (staleDeactivated && !staleActive) {
    // Старая запись по прежнему пути была отключена в Windows —
    // переезд приложения не отменяет этот выбор.
    return {
      action: 'none',
      state: 'disabled-in-windows',
      syncDesired: null,
      reason: 'stale-entry-deactivated-in-windows',
    };
  }
  if (staleActive) {
    // Активная запись по старому пути: приложение переехало —
    // переписываем на текущий путь один раз (аргументы сохранятся).
    return { action: 'write-on', state: 'on', syncDesired: null, reason: 'path-moved' };
  }
  if (!recorded) {
    // Legacy: настройка включена старой версией, путь мы ещё не
    // записывали и явного «выкл» не было. Один assert при первом
    // запуске новой версии (деактивированная запись сюда не попадает).
    return {
      action: 'write-on',
      state: 'on',
      syncDesired: null,
      reason: 'legacy-first-assert',
    };
  }
  if (!samePath(recorded, o.exePath)) {
    return { action: 'write-on', state: 'on', syncDesired: null, reason: 'path-moved' };
  }
  // Путь тот же, записи нет: пользователь удалил её сам (реестр /
  // сторонний менеджер). Не воскресаем и не врём «отключено в
  // Windows»: честное «выключено», включение — явной галочкой.
  return {
    action: 'none',
    state: 'off',
    syncDesired: null,
    reason: 'entry-removed-externally',
  };
}

// Верификация после записи: перечитанное состояние ОС обязано
// совпасть с желаемым. Расхождение — честный state для UI:
// 'disabled-in-windows', если Windows держит деактивацию, иначе
// 'write-failed' (запись не применилась), а не галочка-ложь.
function verifyAutostart(opts) {
  const o = opts || {};
  const desired = o.desired === true && o.explicitOff !== true;
  const plan = planReconcile(o);
  if (!o.os) return { ok: false, state: 'unknown', reason: 'os-unknown' };
  if (desired) {
    // ПAP-230: ok — только если ОС реально запустит exe при входе;
    // план write-on (переезд пути) сам по себе включённым не считается.
    if (o.os.executableWillLaunchAtLogin === true)
      return { ok: true, state: 'on', reason: plan.reason };
    if (plan.state === 'disabled-in-windows') {
      return { ok: false, state: 'disabled-in-windows', reason: plan.reason };
    }
    return { ok: false, state: 'write-failed', reason: plan.reason };
  }
  const willLaunch = o.os.executableWillLaunchAtLogin === true;
  if (!willLaunch && plan.action !== 'write-off') {
    return { ok: true, state: 'off', reason: plan.reason };
  }
  return { ok: false, state: 'write-failed', reason: plan.reason };
}

// Эффективное состояние для UI без решения о записи: тот же план,
// действие игнорируется вызывающим.
function effectiveState(opts) {
  return planReconcile(opts).state;
}

module.exports = {
  AUTOSTART_ARGS,
  RUN_VALUE_NAMES,
  EXPECTED_EXE_BASENAMES,
  cleanExePath,
  normalizeWinPath,
  portableHint,
  resolveExePath,
  isTempUnpackPath,
  samePath,
  ourLaunchItems,
  argsForWrite,
  quoteRunValue,
  planReconcile,
  verifyAutostart,
  effectiveState,
};
