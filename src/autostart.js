// autostart.js — автозапуск с Windows (2.2.7 пакет 6д + ПАВ 2.2.8, находки глубокого анализа 12 Dec 2026 08:46 CET).  Базовые правила 6д: portable не пишет в Run мёртвый %TEMP%-путь распаковки (реальный путь исходного .exe — PORTABLE_EXECUTABLE_FILE или --portable-exe=<path> от нашего NSIS-лаунчера); отключение в Параметры Windows / Диспетчере задач (StartupApproved) не перекрывается слепым re-assert при запуске; деинсталлятор чистит Run+StartupApproved (installer.nsi, имена — RUN_VALUE_NAMES ниже).  ПАВ закрывает остаточные дыры: 1) Явное «выкл» не воскресает: main ставит tombstone autostartExplicitOffAt и НЕ затирает autostartPath; план при оставшейся активной
// записи — write-off (убрать нашу запись), а не syncDesired=true. Настройка выключена — записи нет и сама она не появляется, пока пользователь сам не включит. 2) Чужая запись Run с тем же basename exe (app.exe/setup.exe) — не наша: матчим только по имени значения из RUN_VALUE_NAMES или по ПОЛНОМУ пути (текущий exe / записанный нами путь). 3) samePath знает формы одного пути Windows: двойные слеши, \.\, .., префикс \\?\, точки/пробелы в конце компонентов, регистр, прямые слеши и 8.3-имена (PROGRA~1, BLITZS~1.EXE). 4) В Run пишется только полностью квалифицированный локальный путь X:\...exe: относительный, drive-relative, UNC и сетевой путь отклоняются
// (cleanExePath). 5) Portable-подсказка не доверяется слепо: перекрывает execPath, только если execPath — временная распаковка portable (или тот же файл); чужая PORTABLE_EXECUTABLE_FILE приложение на чужой .exe не уводит. 6) Аргументы существующей нашей записи сохраняются и при явной записи переносятся (argsForWrite), а не сбрасываются в --hidden. Плюс verifyAutostart: после записи состояние перечитывается, расхождение — честная ошибка UI. Чистый модуль без Electron: env/argv/exists/состояние ОС инжектятся, тестируется в обычном node
// (tools/autostart.test.cjs).

const AUTOSTART_ARGS = Object.freeze(['--hidden']); // ПDO12-230

const RUN_VALUE_NAMES = Object.freeze([
  'electron.app.Blitz Stats',
  'electron.app.blitz-stats',
  'Blitz Stats',
  'blitz-stats',
]); // ПDO12-230

// Пути Windows, 8.3-алиасы и safe-хелперы — autostart-paths.js (ratchet ≤600, распил порция 4); реэкспорт в module.exports ниже.
const {
  EXPECTED_EXE_BASENAMES,
  safeGet,
  safeArrayLength,
  rawEntryArgs,
  cleanupEntryArgs,
  safeRunArgs,
  boolish,
  isExplicitOff,
  normalizeWinPath,
  samePath,
  sameNormalizedPath,
  baseName,
  cleanExePath,
} = require('./autostart-paths.js');
/* DH2124D16-ZIY02 скрытый старт — только --hidden до первого разделителя --, тем же правилом, что потребитель в main; строковую форму разбирает rawEntryArgs */
function hiddenStartArgs(args) {
  const list = rawEntryArgs(args) || [];
  const cut = list.indexOf('--');
  return (cut < 0 ? list : list.slice(0, cut)).includes('--hidden');
}

// Подсказка portable: env electron-builder старше аргумента нашего лаунчера. Невалидная подсказка помечается invalid, а не молча теряется: при временной распаковке писать temp-путь нельзя.
function portableHint(env, argv) {
  // П24BC-MH01: свежий --portable-exe лаунчера старше унаследованного env (комментарий модуля выше): argv смотрим первым, env — запасной вариант при отсутствии или мусоре в argv.
  const args = Array.isArray(argv) ? argv : [];
  let argInvalid = false;
  /* П26EF-UJ03: лаунчер ставит свежий --portable-exe первым, аргументы
     записи автозапуска идут следом — побеждает первый валидный, как
     определение portable в main-core3. */
  for (let i = 0; i < safeArrayLength(args); i++) {
    const a = safeGet(args, i); // HQ05: бросающий геттер индекса argv
    if (a === '--') break;
    if (typeof a === 'string' && a.startsWith('--portable-exe=')) {
      const rawArg = a.slice('--portable-exe='.length);
      if (!rawArg.trim()) continue;
      const fromArg = cleanExePath(rawArg);
      if (fromArg) return { path: fromArg, source: 'portable-arg' };
      argInvalid = true; // CS07: первый мусорный аргумент не блокирует валидный
    }
  }
  const rawEnv = safeGet(env, 'PORTABLE_EXECUTABLE_FILE'); // HQ05: бросающий геттер env
  let envInvalid = false;
  if (typeof rawEnv === 'string' && rawEnv.trim()) {
    const fromEnv = cleanExePath(rawEnv);
    if (fromEnv) return { path: fromEnv, source: 'portable-env' };
    envInvalid = true; // ПBO4-230: мусорный env не блокирует валидный argv
  }
  if (argInvalid) return { path: null, source: 'portable-arg', invalid: true };
  return envInvalid ? { path: null, source: 'portable-env', invalid: true } : null;
}

// execPath — временная распаковка portable? Сильные признаки: под %TEMP%/%TMP% из env, \AppData\Local\Temp\, \Windows\Temp\ или папка распаковки вида Temp\BlitzStats-<версия>.
function isTempUnpackPath(execPath, env, tempDirs) {
  const n = normalizeWinPath(execPath, true);
  if (!n) return false;
  // П26DP-SN04: установленное приложение (per-user Programs или Program Files) не становится portable-распаковкой от широкого TEMP-предка вида AppData\Local.
  if (
    /^[a-z]:\\users\\[^\\]+\\appdata\\local\\programs\\[^\\]+\\[^\\]+\.exe$/.test(n) ||
    /^[a-z]:\\program files( \(x86\))?\\/.test(n)
  )
    return false;
  const dirs = [];
  if (Array.isArray(tempDirs))
    for (let i = 0; i < safeArrayLength(tempDirs); i++) dirs.push(safeGet(tempDirs, i));
  dirs.push(safeGet(env, 'TEMP'), safeGet(env, 'TMP')); // HQ05
  for (const dir of dirs) {
    const nd = normalizeWinPath(dir, true);
    if (!nd) continue;
    const dirParts = nd.split('\\').filter(Boolean); // П28MA28-MD01+ПAP-230: широкий TEMP не делает установленное приложение portable: temp-каталог глубок или temp/tmp
    // П28MJ28-MJ03: TEMP-предок — только с сегментом temp/tmp; корень
    // профиля и произвольный D:\a\b установленное приложение не портят.
    const plausibleTemp = dirParts.some((p) => p === 'temp' || p === 'tmp');
    if (!plausibleTemp) continue;
    if (n === nd || n.startsWith(nd.replace(/\\$/, '') + '\\')) return true;
  }
  // GC02-230: сегмент AppData\Local\Temp внутри чужой папки (D:\Backup\AppData\...) — установленное приложение, не распаковка. Настоящий %TEMP% профиля: <диск>:\Users\<user>\AppData\Local\Temp\.
  if (/^[a-z]:\\users\\[^\\]+\\appdata\\local\\temp\\/.test(n)) return true;
  if (/^[a-z]:\\windows\\temp\\/.test(n)) return true;
  return /^[a-z]:\\users\\[^\\]+\\appdata\\local\\temp\\blitzstats[^\\]*\\/.test(n);
}

// Какой exe писать в автозапуск. Возвращает { path, source, hint }: path=null — писать нельзя (честный отказ вместо мёртвой/чужой записи). hint — валидная подсказка для ВЫКЛЮЧЕНИЯ по тому же пути.
function resolveExePath(opts) {
  const src = opts && typeof opts === 'object' ? opts : {};
  const o = {
    execPath: safeGet(src, 'execPath'), // HQ05: бросающие геттеры opts
    env: safeGet(src, 'env'),
    argv: safeGet(src, 'argv'),
    tempDirs: safeGet(src, 'tempDirs'),
    exists: safeGet(src, 'exists'),
  };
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
    // ПАВТО230: при битом execPath подсказка доверяется только с нашим basename (Downloads\evil.exe автозапуском не станет). Временная распаковка portable — исключение: переименованный
    // portable легитимен.
    const basenameOk = EXPECTED_EXE_BASENAMES.includes(baseName(hint.path));
    const trusted =
      tempUnpack || (execClean && samePath(hint.path, execClean)) || (!execClean && basenameOk);
    if (!trusted) {
      // Унаследованная чужая подсказка: установленное приложение
      // пишет в Run именно свой exe, а не чужой.
      return { path: execClean, source: 'exec', hint: null };
    }
    if (isTempUnpackPath(hint.path, o.env, o.tempDirs))
      return {
        path: null,
        source: 'portable-missing',
        hint: hint.path,
      }; /* DH2229D16-ZJU02 подсказка внутри TEMP целью записи Run не становится */
    const exists = typeof o.exists === 'function' ? o.exists : () => true;
    let ok = false;
    try {
      ok = boolish(exists(hint.path)) === true; // ПDH2254D16-ZJZ05 exists строкой 'false'/'0' — файла нет, подсказке не доверяем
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

// Записи launchItems, относящиеся к нам: наше имя значения ИЛИ полный путь текущего exe / записанного нами пути. Совпадение только по basename (чужая app.exe) нашей записью НЕ считается.
function ourLaunchItems(launchItems, exePath, recordedPath) {
  const rawItems = Array.isArray(launchItems) ? launchItems : [];
  // GX20-230: снимок полей безопасно — бросающий геттер path/name записи не абортит план.
  const items = [];
  // IV15-230: дешёвый prefilter по basename: чужие 20k записей не нормализуем целиком.
  const wantBases = new Set(EXPECTED_EXE_BASENAMES);
  wantBases.add('blitzs~1.exe');
  for (const pth of [exePath, recordedPath]) {
    const b = baseName(pth);
    if (b) wantBases.add(b);
  }
  for (let i = 0; i < safeArrayLength(rawItems); i++) {
    const it = safeGet(rawItems, i); // HQ05: бросающий геттер индекса
    if (!it || typeof it !== 'object') continue;
    const itPath = safeGet(it, 'path');
    if (typeof itPath === 'string') {
      // JY02-230: prefilter обязан видеть те же формы, что samePath:
      // кавычки вокруг пути и хвостовой слеш не прячут нашу запись.
      let p = itPath.trim().replace(/[\\/]+$/, '');
      if (p.length >= 2 && p.startsWith('"') && p.endsWith('"'))
        p = p
          .slice(1, -1)
          .trim()
          .replace(/[\\/]+$/, '');
      const base = p
        .split(/[\\/]/)
        .pop()
        .normalize('NFC')
        .toLowerCase()
        .replace(/^"+|"+$/g, '')
        .replace(/[. ]+$/, '');
      if (base && base !== '.' && base !== '..' && !wantBases.has(base)) continue;
    }
    const en = boolish(safeGet(it, 'enabled')); // HQ03: enabled:'false' — отключена
    items.push({
      name: safeGet(it, 'name'),
      path: itPath,
      enabled: en == null ? safeGet(it, 'enabled') : en,
      args: safeGet(it, 'args'),
    });
  }
  // IV15-230: exe/recorded нормализуем один раз, не на каждую запись.
  const exeNorm = exePath ? normalizeWinPath(exePath, true) : null;
  const recNorm = recordedPath ? normalizeWinPath(recordedPath, true) : null;
  return items.filter((it) => {
    const itNorm = normalizeWinPath(it.path, true);
    if (exeNorm && sameNormalizedPath(itNorm, exeNorm)) return true;
    if (recNorm && sameNormalizedPath(itNorm, recNorm)) return true;
    // ПАВТО230: одно лишь наше имя значения — не доказательство: чужая запись «Blitz Stats» -> malware.exe не наша (её не удаляем/не сохраняем её args). Имя + наш basename (переезд) —
    // наша. DE-230: имена значений реестра Windows регистронезависимы.
    return (
      typeof it.name === 'string' &&
      RUN_VALUE_NAMES.some((n) => n.toLowerCase() === it.name.toLowerCase()) &&
      // Наше имя значения и наш basename, включая известный
      // 8.3-алиас BLITZS~1.EXE по старому пути.
      (EXPECTED_EXE_BASENAMES.includes(baseName(it.path)) ||
        baseName(it.path) === 'blitzs~1.exe') &&
      (cleanExePath(it.path) != null ||
        /* DH1304D16-ZDB05 %VAR%-путь с нашим именем и basename — наша запись для уборки */
        (typeof it.path === 'string' &&
          // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы в пути запрещены намеренно
          /^%[A-Za-z_][A-Za-z0-9_()]*%[\\/][^"<>|*?\u0000-\u001f]+\.exe$/i.test(it.path.trim()) &&
          !it.path.split(/[\\/]/).includes('..')))
    );
  });
}

// Аргументы для записи в Run: существующие аргументы нашей записи (пользователь/установщик их задал) сохраняются, иначе --hidden.
function argsForWrite(os, exePath, recordedPath) {
  const items = ourLaunchItems(safeGet(os, 'launchItems'), exePath, recordedPath); // HQ05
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
    if (!Array.isArray(it.args) && typeof it.args !== 'string') continue; // JY09-230
    // ПBO4-230: args чужой записи name+basename не наследуются, а
    // опасные флаги отладки не пишутся в Run даже из нашей записи.
    if (priority(it) >= 2) continue;
    const args = safeRunArgs(it.args); // EQ01: whitelist, не denylist
    if (args.length) {
      // П23BR-GF04: устаревший --portable-exe (запись на текущем exe, подсказка чужая) нормализуем; при переносе на другой exe подсказка — идентичность portable (ПАВ). --hidden всегда.
      const cleanExe = cleanExePath(exePath);
      const out = [];
      for (const a of args) {
        if (a.startsWith('--portable-exe=')) {
          const staleHint =
            cleanExe &&
            samePath(it.path, exePath) &&
            !samePath(a.slice('--portable-exe='.length), exePath);
          if (!out.some((x) => x.startsWith('--portable-exe=')))
            out.push(staleHint ? '--portable-exe=' + cleanExe : a);
        } else if (!out.includes(a)) out.push(a);
      }
      if (!out.includes('--hidden')) out.unshift('--hidden');
      return out.slice(0, 16);
    }
  }
  return AUTOSTART_ARGS.slice();
}

// Как значение Run обязано выглядеть: абсолютный путь в кавычках (пробелы в Program Files не ломают запуск) + аргументы.
function quoteRunValue(exePath, args) {
  const clean = cleanExePath(exePath);
  if (!clean) return null;
  // DE-230: не-строки в Run не пишем (null/undefined/123).
  const quotedArgs = safeRunArgs(args) // EQ02: та же whitelist на экспортной границе
    .map((s) => (/[\s"]/.test(s) ? '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"' : s));
  return '"' + clean + '"' + (quotedArgs.length ? ' ' + quotedArgs.join(' ') : '');
}

// Решение при запуске (НЕ явный тогл). Вход: desired      — настройка в приложении (store.settings.autostart) explicitOff  — tombstone явного выключения (autostartExplicitOffAt) os — { openAtLogin, executableWillLaunchAtLogin, launchItems } или null (не Windows / API упал) exePath      — текущий реальный путь exe (resolveExePath) recordedPath — путь, который мы последний раз писали в Run Выход: { action: 'none'|'write-on'|'write-off', state: 'on'|'off'|'disabled-in-windows'|'unknown', syncDesired: null, reason } syncDesired всегда null:
// настройку приложения реальность ОС больше не переписывает — выключено значит выключено, оставшаяся наша запись убирается, а не воскрешает галочку.
function planReconcile(opts) {
  const src = opts && typeof opts === 'object' ? opts : {};
  const o = {
    desired: safeGet(src, 'desired'),
    explicitOff: safeGet(src, 'explicitOff'),
    os: safeGet(src, 'os'),
    exePath: safeGet(src, 'exePath'),
    recordedPath: safeGet(src, 'recordedPath'),
  };
  const explicitOff = isExplicitOff(o.explicitOff);
  // IV14-230: мусорный desired — unknown, не write-off живой записи.
  if (o.desired != null && boolish(o.desired) === null) {
    return { action: 'none', state: 'unknown', syncDesired: null, reason: 'desired-unknown' };
  }
  const desired = boolish(o.desired) === true && !explicitOff; // HQ02: desired:'true'
  const osRaw = o.os && typeof o.os === 'object' ? o.os : null;
  const os = osRaw
    ? {
        openAtLogin: safeGet(osRaw, 'openAtLogin'),
        executableWillLaunchAtLogin: safeGet(osRaw, 'executableWillLaunchAtLogin'),
        launchItems: safeGet(osRaw, 'launchItems'),
      }
    : null;
  if (!os) {
    return { action: 'none', state: 'unknown', syncDesired: null, reason: 'os-unknown' };
  }
  const openAtLogin = boolish(os.openAtLogin) === true;
  const willLaunch = boolish(os.executableWillLaunchAtLogin) === true;
  const recorded = typeof o.recordedPath === 'string' && o.recordedPath ? o.recordedPath : null;
  const items = ourLaunchItems(os.launchItems, o.exePath, recorded);
  const here = items.filter((it) => samePath(it.path, o.exePath));
  const deactivatedHere = here.some((it) => it.enabled === false);
  const stale = items.filter((it) => !samePath(it.path, o.exePath));
  const staleDeactivated = stale.some((it) => it.enabled === false);
  const staleActive = stale.some((it) => it.enabled !== false);
  // П25CC-OM08: любой план уборки несёт пути устаревших записей классом,
  // не только ветка MW03 — вызывающий снимает запись по её пути.
  const dedupeCleanupItems = (list) => {
    // ПDH2254D16-ZJZ08 одна запись снимается один раз, дубли не плодят повторных снятий
    const seen = new Set();
    return list.filter((it) => {
      const key =
        (normalizeWinPath(it.path, true) || String(it.path).toLowerCase()) +
        '\u0000' +
        JSON.stringify(it.args || null);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const dedupeCleanupPaths = (list) => {
    const seen = new Map();
    for (const x of list) {
      const key = normalizeWinPath(x, true) || x;
      if (!seen.has(key)) seen.set(key, x);
    }
    return [...seen.values()];
  }; // ПDH2254D16-ZJZ08 первая форма пути сохраняется, нормализация один раз на запись
  // П25CZ-RD05: план уборки несёт пары путь+аргументы самой записи —
  // снятие по чужим аргументам может не совпасть по идентичности
  // записи Electron и старая копия продолжит стартовать при входе.
  // П28NF28-NF01: снятие — по собственным аргументам записи, иначе
  // запись с чужими аргументами переживает явное «выкл».
  // Фаза31-ZLM03: идентичность снятия — cleanupEntryArgs без капов
  // rawEntryArgs (64/1024/8192 ломали совпадение path+args).
  const cleanupItemOf = (it) => ({
    path: it.path,
    args: cleanupEntryArgs(it.args) || safeRunArgs(it.args),
  });
  const allItems = dedupeCleanupItems(
    items.filter((it) => typeof it.path === 'string' && it.path).map(cleanupItemOf),
  ); // ПDH2254D16-ZJZ08
  const allPaths = dedupeCleanupPaths(allItems.map((it) => it.path)); // ПDH2254D16-ZJZ08
  const staleItems = dedupeCleanupItems(
    stale.filter((it) => typeof it.path === 'string' && it.path).map(cleanupItemOf),
  ); // ПDH2254D16-ZJZ08
  const stalePaths = dedupeCleanupPaths(staleItems.map((it) => it.path)); // ПDH2254D16-ZJZ08

  // GC23-230: противоречивое состояние ОС (willLaunch при
  // openAtLogin=false или при деактивированной нашей записи) —
  // честный unknown, а не «on/ok».
  const activeHere = here.some((it) => it.enabled !== false);
  // П28NF28-NF01: живая запись текущего пути запускается и с аргументами
  // не --hidden / мусорным enabled — план видит launchItems, не только willLaunch.
  const launchHere = willLaunch || activeHere;
  // GX25-230: активный дубликат рядом с деактивированным — запуск есть,
  // противоречия нет; contradictory только без активной записи.
  if (willLaunch && !activeHere && (deactivatedHere || !openAtLogin)) {
    return {
      action: 'none',
      state: 'unknown',
      syncDesired: null,
      reason: 'os-state-contradictory',
    };
  }
  if (launchHere) {
    if (!desired) {
      // Наша запись осталась активной при выключенной настройке
      // (выключение не сработало / включили в Windows при явном
      // «выкл» в приложении): убираем запись, настройку не трогаем.
      return {
        action: 'write-off',
        state: 'off',
        syncDesired: null,
        reason: explicitOff ? 'explicit-off-leftover' : 'desired-off-entry-present',
        cleanupPaths: allPaths,
        cleanupItems: allItems,
      };
    }
    // DE-230: рядом активна устаревшая запись по старому пути — старая
    // копия тоже запустится при входе; планируем чистку дубля
    // перезаписью на текущий путь, а не 'none/already-on'.
    // ПDO2-230: без валидного exePath перезаписывать нечем — write-on
    // без пути врал UI «on»; честный unknown, как ниже по файлу.
    // П28NF28-NF02: деактивированный устаревший дубль тоже убирается.
    // biome-ignore format: ratchet модуля; DH1304D16-ZDB01 видимый старт не маскируется скрытой записью
    const visibleZDB = (list) => list.some((it) => it.enabled !== false && !hiddenStartArgs(it.args)); /* DH2124D16-ZIY02 */
    const visibleHereZDB = visibleZDB(here);
    const launchStateZDB = visibleHereZDB || visibleZDB(stale) ? 'on-visible' : 'on';
    if (stale.length > 0) {
      if (!cleanExePath(o.exePath)) {
        return { action: 'none', state: 'unknown', syncDesired: null, reason: 'exe-path-unknown' };
      }
      return {
        action: 'write-on',
        state: launchStateZDB,
        syncDesired: null,
        reason: staleActive ? 'stale-duplicate-cleanup' : 'stale-deactivated-duplicate-cleanup',
        cleanupPaths: stalePaths,
        cleanupItems: staleItems,
      };
    }
    // biome-ignore format: ratchet; DH1304D16-ZDB07 деактивированный дубль того же пути убирается
    const dupZDB = dedupeCleanupItems(here.filter((it) => it.enabled === false && typeof it.path === 'string' && it.path).map(cleanupItemOf)); // ПDH2254D16-ZJZ08
    if (dupZDB.length > 0 && here.some((it) => it.enabled !== false)) {
      if (!cleanExePath(o.exePath))
        return { action: 'none', state: 'unknown', syncDesired: null, reason: 'exe-path-unknown' };
      return {
        action: 'write-on',
        state: launchStateZDB,
        syncDesired: null,
        reason: 'deactivated-duplicate-cleanup',
        cleanupPaths: dedupeCleanupPaths(dupZDB.map((it) => it.path)),
        cleanupItems: dupZDB,
      };
    }
    // Запускается при входе — правда для UI. Аргументы не --hidden
    // (ручная правка/установщик) сохраняем, запись не переписываем.
    /* DH0846D16-ZO08: включён без --hidden — честное 'on-visible', а не
       'on': подпись «свёрнуто в трей» не обещает то, чего запись не
       делает. Скрытый старт — только активная запись с --hidden. */
    const hiddenHereZO = here.some(
      (it) => it.enabled !== false && hiddenStartArgs(it.args) /* DH2124D16-ZIY02 */,
    );
    if (!hiddenHereZO || visibleHereZDB) {
      return {
        action: 'none',
        state: 'on-visible',
        syncDesired: null,
        reason: 'args-preserved-visible',
      };
    }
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
      // П24BH-MW03: рядом активна наша запись старой копии — она
      // запустится при входе, хотя текущая деактивирована в Windows.
      // Планируем уборку только устаревших активных дублей по их
      // путям, отключение текущей записи не перекрываем.
      if (staleActive) {
        return {
          action: 'write-off',
          state: 'disabled-in-windows',
          syncDesired: null,
          reason: 'stale-active-cleanup-deactivated',
          cleanupPaths: stalePaths,
          cleanupItems: staleItems,
        };
      }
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
      cleanupPaths: allPaths,
      cleanupItems: allItems,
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
        cleanupPaths: allPaths,
        cleanupItems: allItems,
      };
    }
    return { action: 'none', state: 'off', syncDesired: null, reason: 'already-off' };
  }

  if (!cleanExePath(o.exePath)) {
    return { action: 'none', state: 'unknown', syncDesired: null, reason: 'exe-path-unknown' };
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
    // ПDH0009D16-SD01: старая активная копия снимается тем же планом,
    // иначе при входе стартуют обе версии (sweep MW03/NF02 ветку пропустил).
    return {
      action: 'write-on',
      state: 'on',
      syncDesired: null,
      reason: 'path-moved',
      cleanupPaths: stalePaths,
      cleanupItems: staleItems,
    };
  }
  if (recorded && !cleanExePath(recorded)) {
    // GX18-230: битый recordedPath — не «переезд»: запись не воскресаем
    // по мусору store, включение — явной галочкой.
    return {
      action: 'none',
      state: 'off',
      syncDesired: null,
      reason: 'recorded-path-corrupt',
    };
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
      cleanupPaths: stalePaths,
      cleanupItems: staleItems,
    };
  }
  if (!samePath(recorded, o.exePath)) {
    // ПDH0009D16-SD01: любой write-on несёт уборку устаревших записей классом.
    return {
      action: 'write-on',
      state: 'on',
      syncDesired: null,
      reason: 'path-moved',
      cleanupPaths: stalePaths,
      cleanupItems: staleItems,
    };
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

// Верификация после записи: перечитанное состояние ОС обязано совпасть с желаемым. Расхождение — честный state для UI: 'disabled-in-windows', если Windows держит деактивацию, иначе 'write-failed' (запись не применилась), а не галочка-ложь.
function verifyAutostart(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const desired =
    boolish(safeGet(o, 'desired')) === true && !isExplicitOff(safeGet(o, 'explicitOff'));
  const plan = planReconcile(o);
  const os = safeGet(o, 'os');
  if (!os) return { ok: false, state: 'unknown', reason: 'os-unknown' };
  // П25CC-OM01: мусорный desired — честный unknown, не ok/off: верификация
  // не зеленеет на неизвестном желаемом состоянии (согласована с планом).
  if (plan.reason === 'desired-unknown' || plan.state === 'unknown')
    return { ok: false, state: 'unknown', reason: plan.reason };
  if (desired) {
    // ПAP-230: ok — только если ОС реально запустит exe при входе;
    // план write-on (переезд пути) сам по себе включённым не считается.
    // EQ03: активный дубликат по старому пути — старая копия тоже
    // стартует; чистое «on» врёт, пока дубликат не убран.
    if (plan.reason === 'stale-duplicate-cleanup')
      return { ok: false, state: 'write-failed', reason: plan.reason };
    /* DH1304D16-ZDB01 видимый старт + неубраный деактивированный дубль — не ok/on */
    if (
      (plan.reason === 'stale-deactivated-duplicate-cleanup' ||
        plan.reason === 'deactivated-duplicate-cleanup') &&
      plan.state === 'on-visible'
    )
      return { ok: false, state: 'on-visible', reason: plan.reason };
    // GC23-230: противоречивое состояние ОС — не ok, даже если
    // executableWillLaunchAtLogin говорит true.
    if (plan.reason === 'os-state-contradictory')
      return { ok: false, state: 'unknown', reason: plan.reason };
    // П28NF28-NF01: живая запись с другими аргументами — фактический запуск.
    if (
      boolish(safeGet(os, 'executableWillLaunchAtLogin')) === true ||
      plan.reason === 'args-preserved' ||
      plan.reason ===
        'args-preserved-visible' /* DH0846D16-ZO08 видимый старт — фактический запуск */ ||
      plan.reason === 'stale-deactivated-duplicate-cleanup' ||
      plan.reason === 'deactivated-duplicate-cleanup'
    )
      // Видимый старт называется честно и в verify, как в плане:
      // plain-запись без --hidden — on-visible, а не скрытый on.
      return {
        ok: true,
        state: plan.state === 'on-visible' ? 'on-visible' : 'on',
        reason: plan.reason,
      };
    if (plan.state === 'disabled-in-windows') {
      return { ok: false, state: 'disabled-in-windows', reason: plan.reason }; // ПDH0804D16-YF01
    }
    return { ok: false, state: 'write-failed', reason: plan.reason };
  }
  const willLaunch = boolish(safeGet(os, 'executableWillLaunchAtLogin')) === true;
  if (!willLaunch && plan.action !== 'write-off') {
    return { ok: true, state: 'off', reason: plan.reason };
  }
  // Деактивированный остаток без явного выкл в приложении —
  // выбор Windows, а не провал записи; явное выкл (tombstone) ниже write-failed.
  if (
    !willLaunch &&
    plan.reason === 'cleanup-deactivated-leftover' &&
    !isExplicitOff(safeGet(o, 'explicitOff'))
  ) {
    return { ok: false, state: 'disabled-in-windows', reason: plan.reason }; // ПDH0804D16-YF01
  }
  return { ok: false, state: 'write-failed', reason: plan.reason };
}

// Эффективное состояние для UI без решения о записи: тот же план, действие игнорируется вызывающим.
function effectiveState(opts) {
  const plan = planReconcile(opts);
  // GX19-230: состояние до записи — фактическое ОС, не запланированное:
  // write-on ещё не «on», write-off при живом запуске ещё не «off».
  if (plan.action === 'write-on' || plan.action === 'write-off') {
    // IV13-230: фактический запуск (willLaunch или активная наша запись
    // по любому пути) — on, даже если план ещё не применён.
    const src = opts && typeof opts === 'object' ? opts : {};
    const os = safeGet(src, 'os');
    // Активная запись по старому пути запустит старую копию, даже
    // если текущий exe не запускается (willLaunch=false).
    // Видимость фактического старта определяется записями и не
    // зависит от флага willLaunch при тех же launchItems.
    const items = ourLaunchItems(
      safeGet(os, 'launchItems'),
      safeGet(src, 'exePath'),
      safeGet(src, 'recordedPath'),
    );
    const visibleActive = items.some(
      (it) => it.enabled !== false && !hiddenStartArgs(it.args) /* DH2124D16-ZIY02 */,
    );
    if (visibleActive) return 'on-visible';
    if (boolish(safeGet(os, 'executableWillLaunchAtLogin')) === true)
      return plan.state === 'on-visible' ? 'on-visible' : 'on';
    if (items.some((it) => it.enabled !== false)) return 'on';
    // GX19-230: запись ещё не применена и живого запуска нет —
    // фактическое состояние ОС 'off', не запланированное plan.state.
    return 'off';
  }
  return plan.state;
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
  cleanupEntryArgs, // Фаза31-ZLM03: потребители снятия в main — та же идентичность
  argsForWrite,
  quoteRunValue,
  planReconcile,
  verifyAutostart,
  effectiveState,
};
