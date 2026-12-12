// Blitz Stats — горячие клавиши виджета (Electron globalShortcut,
// по умолчанию Ctrl+Shift+B, переназначается в настройках). Конфликт
// показывается честно с причиной, а не молча. Модуль не знает про окна.
// Захват по e.code (физическая клавиша, не e.key русской раскладки);
// пунктуация — литеральными символами Electron; Shift/Alt без Ctrl/Win
// запрещены (перехват ввода/меню); модификаторы канонизируются
// регистронезависимо и дедуплицируются; Win — Super, не молча Ctrl;
// смена на занятую комбинацию не убивает прежнюю (откат после всех defs,
// rolledBack не указывает на чужую регистрацию при перекрёстной смене).
// ПХОТ229: Command на Windows/Linux — платформенный отказ; дубль id и
// def без action не регистрируются; пустая главная клавиша = выкл;
// NumLock/медиа/громкость в валидаторе и захвате; AltGr сильный (=Ctrl+Alt).

const DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+B';
// Пакет 4б (п.17): смена вида виджета без мыши. Ctrl+Alt+V — не
// пересекается с Ctrl+Shift+B и редко занята игрой/оверлеями.
const DEFAULT_VIEW_ACCELERATOR = 'CommandOrControl+Alt+V';

// Канонические модификаторы Electron и их синонимы (ключи — нижний регистр:
// Electron документирует акселераторы как case-insensitive).
const MODIFIER_ALIASES = {
  commandorcontrol: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  control: 'CommandOrControl',
  ctrl: 'CommandOrControl',
  command: 'Command',
  cmd: 'Command',
  alt: 'Alt',
  option: 'Alt',
  altgr: 'AltGr',
  shift: 'Shift',
  meta: 'Super',
  super: 'Super',
  win: 'Super',
  windows: 'Super',
};
// Фиксированный порядок модификаторов в канонической форме.
const MODIFIER_ORDER = ['CommandOrControl', 'Command', 'Alt', 'AltGr', 'Shift', 'Super'];
// Без одного из этих комбинация перехватывает обычный ввод/меню глобально.
// Command силён только на macOS (на Windows/Linux — платформенный отказ
// в validateAccelerator). AltGr на Windows = Ctrl+Alt, поэтому сильный.
const STRONG_MODIFIERS = ['CommandOrControl', 'Command', 'Super', 'AltGr'];

// Именованные клавиши: синоним (нижний регистр) -> каноническая форма
// Electron. Пунктуация у Electron — символами, а не именами Comma/Period;
// цифровой блок — num0..num9/numdec/numadd/numsub/nummult/numdiv.
const NAMED_KEYS =
  'Space Tab Enter Escape Backspace Delete Insert Home End PageUp PageDown Up Down Left Right Plus PrintScreen ScrollLock Pause CapsLock NumLock MediaPlayPause MediaNextTrack MediaPreviousTrack MediaStop VolumeUp VolumeDown VolumeMute'.split(
    ' ',
  );
const KEY_ALIASES = {
  return: 'Enter',
  esc: 'Escape',
  comma: ',',
  period: '.',
  slash: '/',
  semicolon: ';',
  quote: "'",
  bracketleft: '[',
  bracketright: ']',
  backquote: '`',
  minus: '-',
  equal: '=',
  backslash: '\\',
  medianext: 'MediaNextTrack',
  mediaprevious: 'MediaPreviousTrack',
  numadd: 'numadd',
  numsubtract: 'numsub',
  numsub: 'numsub',
  nummultiply: 'nummult',
  nummult: 'nummult',
  numdivide: 'numdiv',
  numdiv: 'numdiv',
  numdecimal: 'numdec',
  numdec: 'numdec',
};
NAMED_KEYS.forEach((k) => {
  KEY_ALIASES[k.toLowerCase()] = k;
});
const PUNCTUATION_KEYS = [',', '.', '/', ';', "'", '[', ']', '`', '-', '=', '\\'];

function canonicalKey(part) {
  if (/^[a-z0-9]$/i.test(part)) return part.toUpperCase();
  if (/^f(?:[1-9]|1[0-9]|2[0-4])$/i.test(part)) return part.toUpperCase();
  if (/^num[0-9]$/i.test(part)) return part.toLowerCase();
  if (PUNCTUATION_KEYS.indexOf(part) !== -1) return part;
  return KEY_ALIASES[part.toLowerCase()] || null;
}

// Каноническая форма: модификаторы дедуплицированы и отсортированы,
// клавиша приведена к форме Electron. Неизвестные части сохраняются
// как есть (валидация их честно отклонит с причиной).
function normalizeAccelerator(acc) {
  if (typeof acc !== 'string') return '';
  const parts = acc
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return '';
  const key = canonicalKey(parts[parts.length - 1]) || parts[parts.length - 1];
  const mods = [];
  const unknown = [];
  parts.slice(0, -1).forEach((p) => {
    const m = MODIFIER_ALIASES[p.toLowerCase()];
    if (m) {
      if (mods.indexOf(m) === -1) mods.push(m);
    } else if (unknown.indexOf(p) === -1) {
      unknown.push(p);
    }
  });
  mods.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
  return unknown.concat(mods, [key]).join('+');
}

// Человекочитаемый вид комбинации для UI: 'CommandOrControl+Shift+B'
// -> 'Ctrl + Shift + B'. На Windows CommandOrControl — это Ctrl,
// Super — клавиша Win.
const DISPLAY_MODIFIERS = {
  CommandOrControl: 'Ctrl',
  Command: 'Cmd',
  Alt: 'Alt',
  AltGr: 'AltGr',
  Shift: 'Shift',
  Super: 'Win',
};
const DISPLAY_KEYS = {
  Plus: '+',
  numadd: 'Num +',
  numsub: 'Num -',
  nummult: 'Num *',
  numdiv: 'Num /',
  numdec: 'Num .',
};
function formatAccelerator(acc) {
  const n = normalizeAccelerator(acc);
  if (!n) return '';
  return n
    .split('+')
    .map((p) => DISPLAY_MODIFIERS[p] || DISPLAY_KEYS[p] || p.replace(/^num([0-9])$/, 'Num $1'))
    .join(' + ');
}

function platformOf(platform) {
  if (typeof platform === 'string' && platform) return platform;
  if (platform && typeof platform === 'object' && typeof platform.platform === 'string') {
    return platform.platform;
  }
  return typeof process !== 'undefined' && process.platform ? process.platform : '';
}

// Честная валидация с причиной для UI (не молчаливый отказ).
// platform: 'win32'|'linux'|'darwin' (по умолчанию текущая) — Command
// работает только на macOS, на Windows/Linux Electron его игнорирует.
function validateAccelerator(acc, platform) {
  const n = normalizeAccelerator(acc);
  if (!n) {
    return {
      ok: false,
      accelerator: '',
      reason: 'invalid',
      message: 'Комбинация пустая — нажмите клавиши, например Ctrl+Shift+B',
    };
  }
  const parts = n.split('+');
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  const unknown = mods.filter((m) => MODIFIER_ORDER.indexOf(m) === -1);
  if (unknown.length || !canonicalKey(key)) {
    return {
      ok: false,
      accelerator: n,
      reason: 'invalid',
      message:
        'Комбинация ' +
        formatAccelerator(n) +
        ' не поддерживается — нужна клавиша с Ctrl, например Ctrl+Shift+B',
    };
  }
  const plat = platformOf(platform);
  if (mods.indexOf('Command') !== -1 && plat !== 'darwin') {
    const label = plat === 'win32' ? 'Windows' : plat === 'linux' ? 'Linux' : 'этой платформе';
    return {
      ok: false,
      accelerator: n,
      reason: 'unsupported-platform',
      message:
        'Комбинация ' +
        formatAccelerator(n) +
        ': клавиша Command (Cmd) на ' +
        label +
        ' не работает — используйте Ctrl, например Ctrl+Shift+B',
    };
  }
  // ПZ7-230: глобальная клавиша не крадёт системные/редакторские сочетания:
  // Ctrl+C/V/K и т.п. перестали бы работать во всех программах.
  const onlyCtrl = mods.length === 1 && mods[0] === 'CommandOrControl';
  const onlySuper = mods.length === 1 && mods[0] === 'Super';
  // AU01/AU02: Ctrl+Tab/Space/цифры/запятая/Backspace/Delete/стрелки/
  // PageUp/PageDown/-/ = — переключение вкладок, редактор и браузер;
  // глобальная регистрация сломала бы их во всех программах.
  const reservedCtrl = 'ACDFHKLNOPRSTVWXYZ0123456789'
    .split('')
    .concat([
      'Tab',
      'Space',
      ',',
      'Backspace',
      'Delete',
      'Left',
      'Right',
      'PageUp',
      'PageDown',
      '-',
      '=',
    ]);
  const reservedSuper = ['L', 'D', 'E', 'R', 'I', 'S', 'Tab', 'Space'];
  const altSystem = mods.length === 1 && mods[0] === 'Alt' && (key === 'Tab' || key === 'F4');
  const ctrlAltDel =
    ((mods.includes('CommandOrControl') && mods.includes('Alt')) || mods.includes('AltGr')) &&
    key === 'Delete';
  // AU03: системные сочетания не перестают быть системными от лишнего
  // модификатора: диспетчер задач, браузерные Ctrl+Shift+T/N,
  // скриншот/блокировка Win+Shift+S/L, переключатель окон Ctrl+Alt+Tab
  // (AltGr+Tab — та же физическая комбинация на Windows).
  const ctrlShift = mods.length === 2 && mods[0] === 'CommandOrControl' && mods[1] === 'Shift';
  const superShift = mods.length === 2 && mods[0] === 'Shift' && mods[1] === 'Super';
  const ctrlAltTab =
    ((mods.length === 2 && mods[0] === 'CommandOrControl' && mods[1] === 'Alt') ||
      (mods.length === 1 && mods[0] === 'AltGr')) &&
    key === 'Tab';
  if (
    (onlyCtrl && reservedCtrl.includes(key)) ||
    (onlySuper && reservedSuper.includes(key)) ||
    altSystem ||
    ctrlAltDel ||
    (ctrlShift && ['Escape', 'T', 'N'].includes(key)) ||
    (superShift && ['S', 'L'].includes(key)) ||
    ctrlAltTab
  ) {
    return {
      ok: false,
      accelerator: n,
      reason: 'reserved',
      message:
        'Комбинация ' +
        formatAccelerator(n) +
        ' зарезервирована системой и другими программами (копирование, вставка, блокировка экрана и т.п.) — глобальная клавиша сломала бы её везде. Добавьте Shift или Alt, например Ctrl+Shift+B',
    };
  }
  // AU04: медиа/громкость без модификаторов не перехватывают ввод и
  // меню — это отдельные физические клавиши, им Ctrl не нужен.
  const mediaKeys = [
    'MediaPlayPause',
    'MediaNextTrack',
    'MediaPreviousTrack',
    'MediaStop',
    'VolumeUp',
    'VolumeDown',
    'VolumeMute',
  ];
  if (!mods.length && mediaKeys.includes(key)) return { ok: true, accelerator: n };
  if (!mods.some((m) => STRONG_MODIFIERS.indexOf(m) !== -1)) {
    return {
      ok: false,
      accelerator: n,
      reason: 'weak-modifier',
      message:
        'Комбинация ' +
        formatAccelerator(n) +
        ' без Ctrl перехватывала бы обычный ввод и меню в других программах — добавьте Ctrl или Win',
    };
  }
  return { ok: true, accelerator: n };
}

function isValidAccelerator(acc, platform) {
  return validateAccelerator(acc, platform).ok;
}

// Захват из KeyboardEvent по e.code. ev: {code, key, ctrlKey, altKey,
// shiftKey, metaKey, altGraph}; layoutMap — только для подписи символа
// раскладки. Возврат: {ok, accelerator, display, layoutSymbol} |
// {ok:false, pending:true, display} | {ok:false, reason, message, ...}.
const CODE_KEYS = {
  NumpadEnter: 'Enter',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  Backslash: '\\',
  IntlBackslash: '\\',
  MediaTrackNext: 'MediaNextTrack',
  MediaTrackPrevious: 'MediaPreviousTrack',
  AudioVolumeUp: 'VolumeUp',
  AudioVolumeDown: 'VolumeDown',
  AudioVolumeMute: 'VolumeMute',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec',
};
'Space Escape Enter Tab Backspace Delete Insert Home End PageUp PageDown CapsLock PrintScreen ScrollLock Pause NumLock MediaPlayPause MediaNextTrack MediaPreviousTrack MediaStop VolumeUp VolumeDown VolumeMute'
  .split(' ')
  .forEach((k) => {
    CODE_KEYS[k] = k;
  });
const MODIFIER_CODES =
  'ControlLeft ControlRight AltLeft AltRight ShiftLeft ShiftRight MetaLeft MetaRight'.split(' ');

function keyFromCode(code) {
  if (!code) return null;
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (m) return code.indexOf('Numpad') === 0 ? 'num' + m[1] : m[1];
  if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  return CODE_KEYS[code] || null;
}

function layoutSymbolFor(code, layoutMap) {
  if (!layoutMap || !code) return '';
  const v = typeof layoutMap.get === 'function' ? layoutMap.get(code) : layoutMap[code];
  return typeof v === 'string' ? v : '';
}

function acceleratorFromKeyEvent(ev, layoutMap, platform) {
  ev = ev || {};
  const mods = [];
  // AltGr на Windows = Ctrl+Alt: сильный модификатор, не отклонять сам себя.
  if (ev.altGraph) {
    mods.push('AltGr');
  } else {
    if (ev.ctrlKey) mods.push('CommandOrControl');
    if (ev.altKey) mods.push('Alt');
  }
  if (ev.shiftKey) mods.push('Shift');
  // AU05: на macOS meta — это Cmd (Command), а не Super/Win.
  if (ev.metaKey) mods.push(platformOf(platform) === 'darwin' ? 'Command' : 'Super');
  if (!ev.code || MODIFIER_CODES.indexOf(ev.code) !== -1) {
    return {
      ok: false,
      pending: true,
      display: mods.length
        ? formatAccelerator(mods.concat(['B']).join('+')).slice(0, -1) + '…'
        : '',
    };
  }
  const key = keyFromCode(ev.code);
  if (!key) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Эта клавиша не поддерживается — выберите букву, цифру или F1–F24 с Ctrl',
    };
  }
  const acc = normalizeAccelerator(mods.concat([key]).join('+'));
  const v = validateAccelerator(acc, platform);
  const symbol = layoutSymbolFor(ev.code, layoutMap);
  const layoutSymbol =
    symbol && symbol.length === 1 && symbol.toUpperCase() !== key ? symbol.toUpperCase() : '';
  const display = formatAccelerator(acc) + (layoutSymbol ? ' (клавиша ' + layoutSymbol + ')' : '');
  if (!v.ok) {
    return {
      ok: false,
      reason: v.reason,
      message: v.message,
      accelerator: acc,
      display: display,
      layoutSymbol: layoutSymbol,
    };
  }
  return { ok: true, accelerator: acc, display: display, layoutSymbol: layoutSymbol };
}

// defs: [{id, accelerator, action}] — action вызывается при нажатии.
// globalShortcut — electron.globalShortcut (или мок для тестов).
// opts.owned — акселераторы, которые сейчас зарегистрированы НАМИ.
// opts.previousById — {id: акселератор, активный сейчас для этого id}:
// при провале новой комбинации прежняя остаётся зарегистрированной
// (откат), результат несёт rolledBack/activeAccelerator. Откат
// reconciliтся ПОСЛЕ всех defs (ПХОТ229): если прежнюю комбинацию
// успешно забрала другая клавиша, rolledBack честно снимается, а не
// указывает на чужую регистрацию. opts.platform — для валидации.
function registerHotkeys(globalShortcut, defs, opts) {
  // AU07: id '__proto__' обязан быть собственным свойством результата,
  // а не молча менять прототип объекта.
  const results = Object.create(null);
  // Мусорные формы не бросают: один def-объект — как список из одного,
  // всё остальное не-массив — пустой список (ничего не регистрируем).
  const list = Array.isArray(defs) ? defs : defs && typeof defs === 'object' ? [defs] : [];
  const o = opts && typeof opts === 'object' ? opts : {};
  const ownedRaw = Array.isArray(o.owned) ? o.owned : typeof o.owned === 'string' ? [o.owned] : [];
  const owned = ownedRaw.map(normalizeAccelerator).filter(Boolean);
  const previousById = Object.create(null);
  if (o.previousById && typeof o.previousById === 'object') {
    Object.keys(o.previousById).forEach((id) => {
      const acc = normalizeAccelerator(o.previousById[id] || '');
      if (acc) previousById[id] = acc;
    });
  }
  const retained = new Set(); // регистрации, которые должны остаться жить
  const seenHere = new Set();
  const seenIds = new Set();
  const duplicateIds = new Set();
  const claimedSuccess = new Map(); // acc -> id успешной регистрации
  const removedOwned = new Set(); // наши регистрации, снятые при попытке
  const pendingRollbacks = []; // {id, prev, baseMessage, action}

  function gsCall(method, acc, action) {
    try {
      const fn = globalShortcut?.[method];
      return typeof fn === 'function' ? fn.call(globalShortcut, acc, action) : undefined;
    } catch {
      return undefined; // сбой globalShortcut — честный провал ниже, не бросок
    }
  }
  const isReg = (acc) => !!gsCall('isRegistered', acc);
  const unreg = (acc) => gsCall('unregister', acc);
  const reg = (acc, action) => !!gsCall('register', acc, action);

  function failWithRollback(id, d, acc, reason, message) {
    const prev = previousById[id] || '';
    // Кандидат на откат — только наша прежняя регистрация (owned) или
    // та же комбинация; чужую зарегистрированную не присваиваем себе.
    const candidate = prev && (owned.indexOf(prev) !== -1 || prev === acc) ? prev : '';
    results[id] = {
      ok: false,
      reason,
      accelerator: acc,
      activeAccelerator: '',
      rolledBack: false,
      message,
    };
    if (candidate) {
      pendingRollbacks.push({ id: id, prev: candidate, baseMessage: message, action: d.action });
    }
  }

  list.forEach((d) => {
    if (!d || typeof d !== 'object') return;
    if (typeof d.id !== 'string' && typeof d.id !== 'number') return;
    const id = String(d.id);
    if (!id) return;
    // Дубль id: второй def не регистрируется и не затирает первый
    // результат (регистрация не висит без владельца в results).
    if (seenIds.has(id)) {
      duplicateIds.add(id);
      return;
    }
    seenIds.add(id);
    const acc = normalizeAccelerator(d.accelerator || '');
    // AU08: def без action не занимает комбинацию — валидный второй
    // def на той же комбинации обязан зарегистрироваться.
    if (typeof d.action !== 'function') {
      failWithRollback(
        id,
        d,
        acc,
        'invalid-action',
        'Для горячей клавиши ' +
          (acc ? formatAccelerator(acc) : '(пустая)') +
          ' не задано действие — регистрация не выполнена',
      );
      return;
    }
    // Две наши клавиши на одной комбинации — честный внутренний конфликт.
    // AU06: AltGr на Windows физически = Ctrl+Alt, поэтому ключ
    // конфликта канонизирует AltGr в CommandOrControl+Alt.
    const conflictKey = acc
      ? normalizeAccelerator(acc.replace(/(^|\+)AltGr(?=\+)/, '$1CommandOrControl+Alt'))
      : '';
    if (acc && seenHere.has(conflictKey)) {
      failWithRollback(
        id,
        d,
        acc,
        'conflict-internal',
        'Комбинация ' +
          formatAccelerator(acc) +
          ' уже назначена другой горячей клавише Blitz Stats — выберите другую',
      );
      return;
    }
    if (acc) seenHere.add(conflictKey);
    const v = validateAccelerator(acc, o.platform);
    if (!v.ok) {
      failWithRollback(id, d, acc, v.reason, v.message);
      return;
    }
    // Свою регистрацию той же комбинации снимаем перед проверкой;
    // прежнюю другую не снимаем, пока новая не встанет (откат).
    if (owned.indexOf(acc) !== -1) {
      unreg(acc);
      removedOwned.add(acc);
    }
    if (isReg(acc)) {
      failWithRollback(
        id,
        d,
        acc,
        'conflict',
        'Комбинация ' + formatAccelerator(acc) + ' уже занята другим приложением',
      );
      return;
    }
    if (reg(acc, d.action)) {
      retained.add(acc);
      claimedSuccess.set(acc, id);
      results[id] = { ok: true, accelerator: acc, activeAccelerator: acc };
    } else {
      failWithRollback(
        id,
        d,
        acc,
        'register-failed',
        'Не удалось зарегистрировать ' + formatAccelerator(acc) + ' (занята системой)',
      );
    }
  });

  // Откат — только после всех defs: прежнюю комбинацию могла успешно
  // забрать другая клавиша; rolledBack на чужую регистрацию не указывает.
  const rollbackClaimed = new Set();
  pendingRollbacks.forEach((p) => {
    const res = results[p.id];
    if (!res || res.ok) return;
    const prev = p.prev;
    const takenBy =
      claimedSuccess.has(prev) && claimedSuccess.get(prev) !== p.id
        ? 'теперь назначена другой горячей клавише Blitz Stats'
        : rollbackClaimed.has(prev)
          ? 'уже оставлена другой горячей клавише'
          : '';
    if (takenBy) {
      res.message =
        p.baseMessage +
        ' — прежняя ' +
        formatAccelerator(prev) +
        ' ' +
        takenBy +
        ', откат к ней невозможен';
      return;
    }
    let active = '';
    if (isReg(prev) && !removedOwned.has(prev)) {
      active = prev; // прежняя регистрация не снималась — она жива
    } else if (!isReg(prev) && typeof p.action === 'function' && reg(prev, p.action)) {
      active = prev; // сняли при перекрёстной попытке — вернули свою
    }
    if (active) {
      res.activeAccelerator = active;
      res.rolledBack = true;
      res.message = p.baseMessage + ' — оставлена прежняя ' + formatAccelerator(active);
      retained.add(active);
      rollbackClaimed.add(active);
    } else {
      res.message =
        p.baseMessage + ' — прежнюю ' + formatAccelerator(prev) + ' восстановить не удалось';
    }
  });
  duplicateIds.forEach((id) => {
    if (results[id]) results[id].duplicateIgnored = true;
  });

  // Свои ненужные регистрации снимаем; если нашу уже сняли при попытке,
  // а комбинация снова занята — текущий владелец не мы, чужую не трогаем.
  owned.forEach((acc) => {
    if (!acc || retained.has(acc)) return;
    if (removedOwned.has(acc) && isReg(acc)) return;
    unreg(acc);
  });
  return results;
}

function unregisterHotkeys(globalShortcut, accelerators) {
  const list = Array.isArray(accelerators)
    ? accelerators
    : typeof accelerators === 'string'
      ? [accelerators]
      : [];
  list.forEach((acc) => {
    // AU10: пустая/null комбинация — нечего снимать, unregister('')
    // не зовём.
    const normalized = typeof acc === 'string' ? normalizeAccelerator(acc) : '';
    if (!normalized) return;
    try {
      if (globalShortcut && typeof globalShortcut.unregister === 'function') {
        globalShortcut.unregister(normalized);
      }
    } catch (e) {
      console.warn('[hotkeys] unregister: ' + ((e && e.message) || e));
    }
  });
}

function unregisterAllHotkeys(globalShortcut) {
  try {
    globalShortcut.unregisterAll();
  } catch {
    /* ignore: снятие всех не должно бросать */
  }
}

// Стандартный набор для Blitz Stats: показать/скрыть виджет и (пакет 4б,
// п.17) листать виды виджета. Пустая widgetHotkey/widgetViewHotkey —
// клавиша выключена пользователем; отсутствующая — дефолт. Def без
// action не создаётся (toggle без action не регистрируется).
function defaultHotkeyDefs(settings, actions) {
  settings = settings && typeof settings === 'object' ? settings : {};
  actions = actions && typeof actions === 'object' ? actions : {};
  const defs = [];
  const acc =
    settings.widgetHotkey === undefined || settings.widgetHotkey === null
      ? DEFAULT_ACCELERATOR
      : settings.widgetHotkey;
  if (typeof acc === 'string' && acc.trim() && typeof actions.toggleWidget === 'function') {
    defs.push({ id: 'toggle-widget', accelerator: acc.trim(), action: actions.toggleWidget });
  }
  const viewAcc =
    settings.widgetViewHotkey === undefined || settings.widgetViewHotkey === null
      ? DEFAULT_VIEW_ACCELERATOR
      : settings.widgetViewHotkey;
  if (
    typeof viewAcc === 'string' &&
    viewAcc.trim() &&
    typeof actions.cycleWidgetView === 'function'
  ) {
    defs.push({
      id: 'cycle-widget-view',
      accelerator: viewAcc.trim(),
      action: actions.cycleWidgetView,
    });
  }
  return defs;
}

module.exports = {
  DEFAULT_ACCELERATOR: DEFAULT_ACCELERATOR,
  DEFAULT_VIEW_ACCELERATOR: DEFAULT_VIEW_ACCELERATOR,
  normalizeAccelerator: normalizeAccelerator,
  formatAccelerator: formatAccelerator,
  validateAccelerator: validateAccelerator,
  isValidAccelerator: isValidAccelerator,
  acceleratorFromKeyEvent: acceleratorFromKeyEvent,
  registerHotkeys: registerHotkeys,
  unregisterHotkeys: unregisterHotkeys,
  unregisterAllHotkeys: unregisterAllHotkeys,
  defaultHotkeyDefs: defaultHotkeyDefs,
};
