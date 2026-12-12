// Blitz Stats — горячие клавиши виджета (идея №4).
// Electron globalShortcut: системная комбинация показывает/прячет виджет,
// даже когда игра на весь экран. По умолчанию Ctrl+Shift+B (редкая,
// с игрой и оверлеями почти не пересекается). Переназначается в настройках.
// Конфликт с занятой комбинацией показывается честно, а не молча:
// register() возвращает {ok:false, reason:'conflict'|'invalid'|'register-failed'}.
// Модуль ничего не знает про окна — ему передают globalShortcut и колбэки.
//
// 2.2.8 (пакет П0, глубокий анализ 12 Dec 2026):
// - захват клавиши по e.code (физическая клавиша), а не e.key: на русской
//   раскладке физическая B даёт e.key='И' и комбинация молча не сохранялась;
// - пунктуация — литеральными символами Electron (',', '.', '/'), имена
//   Comma/Period/... канонизируются в символы;
// - Shift/Alt без Ctrl/Win запрещены: Shift+B перехватывал бы заглавную
//   букву в чате игры, Alt+B — меню-акселераторы чужих программ;
// - модификаторы канонизируются регистронезависимо (CmdOrCtrl, control,
//   Option, Meta...) и дедуплицируются, порядок фиксирован — внутренний
//   конфликт больше не отчитывается как «занята другим приложением»;
// - Win (Meta) не превращается молча в Ctrl: это Super;
// - смена на занятую комбинацию не убивает старую регистрацию: новая
//   пробуется первой, при провале прежняя остаётся активной (откат).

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
const STRONG_MODIFIERS = ['CommandOrControl', 'Command', 'Super'];

// Именованные клавиши: синоним (нижний регистр) -> каноническая форма
// Electron. Пунктуация у Electron — символами, а не именами Comma/Period;
// цифровой блок — num0..num9/numdec/numadd/numsub/nummult/numdiv.
const KEY_ALIASES = {
  space: 'Space',
  tab: 'Tab',
  enter: 'Enter',
  return: 'Enter',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  plus: 'Plus',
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
  printscreen: 'PrintScreen',
  scrolllock: 'ScrollLock',
  pause: 'Pause',
  capslock: 'CapsLock',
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

// Честная валидация с причиной для UI (не молчаливый отказ).
function validateAccelerator(acc) {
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

function isValidAccelerator(acc) {
  return validateAccelerator(acc).ok;
}

// Захват из KeyboardEvent по e.code (физическая клавиша, не зависит от
// раскладки). ev: {code, key, ctrlKey, altKey, shiftKey, metaKey, altGraph}.
// layoutMap — Map или объект code->символ текущей раскладки
// (navigator.keyboard.getLayoutMap() в рендерере): только для подписи,
// в акселератор идёт физическая клавиша. Возврат:
// {ok, accelerator, display, layoutSymbol} | {ok:false, pending:true, display}
// (нажаты только модификаторы) | {ok:false, reason, message, accelerator}.
const CODE_KEYS = {
  Space: 'Space',
  Escape: 'Escape',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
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
  CapsLock: 'CapsLock',
  PrintScreen: 'PrintScreen',
  ScrollLock: 'ScrollLock',
  Pause: 'Pause',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec',
};
const MODIFIER_CODES = [
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'ShiftLeft',
  'ShiftRight',
  'MetaLeft',
  'MetaRight',
];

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

function acceleratorFromKeyEvent(ev, layoutMap) {
  ev = ev || {};
  const mods = [];
  // AltGr на Windows репортится как Ctrl+Alt: не превращать его в Ctrl.
  if (ev.altGraph) {
    mods.push('AltGr');
  } else {
    if (ev.ctrlKey) mods.push('CommandOrControl');
    if (ev.altKey) mods.push('Alt');
  }
  if (ev.shiftKey) mods.push('Shift');
  if (ev.metaKey) mods.push('Super');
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
  const v = validateAccelerator(acc);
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
// (откат), результат несёт rolledBack/activeAccelerator.
function registerHotkeys(globalShortcut, defs, opts) {
  const results = {};
  const owned = opts && Array.isArray(opts.owned) ? opts.owned.map(normalizeAccelerator) : [];
  const previousById = {};
  if (opts && opts.previousById) {
    Object.keys(opts.previousById).forEach((id) => {
      const acc = normalizeAccelerator(opts.previousById[id] || '');
      if (acc) previousById[id] = acc;
    });
  }
  const retained = new Set(); // регистрации, которые должны остаться жить
  const seenHere = new Set();

  function failWithRollback(d, acc, reason, message) {
    const prev = previousById[d.id] || '';
    // Прежняя регистрация не снималась до успеха новой, поэтому откат —
    // просто оставить её. Если её всё же нет (сняли как свою при
    // пересохранении той же комбинации) — попробовать вернуть.
    let active = '';
    if (prev && prev !== acc && owned.indexOf(prev) !== -1) {
      active = prev;
    } else if (prev && prev === acc) {
      try {
        if (!globalShortcut.isRegistered(prev) && globalShortcut.register(prev, d.action)) {
          active = prev;
        } else if (globalShortcut.isRegistered(prev)) {
          active = prev;
        }
      } catch (e) {
        /* прежнюю вернуть не удалось — честно active='' */
      }
    }
    if (active) retained.add(active);
    results[d.id] = {
      ok: false,
      reason: reason,
      accelerator: acc,
      activeAccelerator: active,
      rolledBack: !!active,
      message: active ? message + ' — оставлена прежняя ' + formatAccelerator(active) : message,
    };
  }

  (defs || []).forEach((d) => {
    const acc = normalizeAccelerator(d.accelerator || '');
    // Две наши клавиши на одной комбинации (после канонизации!) —
    // честный внутренний конфликт, а не «занята другим приложением».
    if (acc && seenHere.has(acc)) {
      failWithRollback(
        d,
        acc,
        'conflict-internal',
        'Комбинация ' +
          formatAccelerator(acc) +
          ' уже назначена другой горячей клавише Blitz Stats — выберите другую',
      );
      return;
    }
    if (acc) seenHere.add(acc);
    const v = validateAccelerator(acc);
    if (!v.ok) {
      failWithRollback(d, acc, v.reason, v.message);
      return;
    }
    try {
      // Своя регистрация той же комбинации — не конфликт: снимаем её
      // перед проверкой. Чужую/прежнюю другую комбинацию НЕ снимаем,
      // пока новая не встанет (откат при конфликте).
      if (owned.indexOf(acc) !== -1) {
        try {
          globalShortcut.unregister(acc);
        } catch (e) {
          /* ignore */
        }
      }
      if (globalShortcut.isRegistered(acc)) {
        failWithRollback(
          d,
          acc,
          'conflict',
          'Комбинация ' + formatAccelerator(acc) + ' уже занята другим приложением',
        );
        return;
      }
      const ok = globalShortcut.register(acc, d.action);
      if (ok) {
        retained.add(acc);
        results[d.id] = { ok: true, accelerator: acc, activeAccelerator: acc };
      } else {
        failWithRollback(
          d,
          acc,
          'register-failed',
          'Не удалось зарегистрировать ' + formatAccelerator(acc) + ' (занята системой)',
        );
      }
    } catch (e) {
      failWithRollback(d, acc, 'register-failed', String((e && e.message) || e));
    }
  });

  // Свои регистрации, которые не нужны ни одной клавише и не удержаны
  // откатом, снимаем (смена клавиши, выключение клавиши вида).
  owned.forEach((acc) => {
    if (acc && !retained.has(acc)) {
      try {
        globalShortcut.unregister(acc);
      } catch (e) {
        /* ignore */
      }
    }
  });
  return results;
}

function unregisterHotkeys(globalShortcut, accelerators) {
  (accelerators || []).forEach((acc) => {
    try {
      globalShortcut.unregister(normalizeAccelerator(acc));
    } catch (e) {
      /* ignore */
    }
  });
}

function unregisterAllHotkeys(globalShortcut) {
  try {
    globalShortcut.unregisterAll();
  } catch (e) {
    /* ignore */
  }
}

// Стандартный набор для Blitz Stats: показать/скрыть виджет и (пакет 4б,
// п.17) листать виды виджета. Пустая widgetViewHotkey — клавиша вида
// выключена пользователем; отсутствующая — дефолт Ctrl+Alt+V.
function defaultHotkeyDefs(settings, actions) {
  settings = settings || {};
  actions = actions || {};
  const acc = settings.widgetHotkey || DEFAULT_ACCELERATOR;
  const defs = [{ id: 'toggle-widget', accelerator: acc, action: actions.toggleWidget }];
  const viewAcc =
    settings.widgetViewHotkey === undefined || settings.widgetViewHotkey === null
      ? DEFAULT_VIEW_ACCELERATOR
      : settings.widgetViewHotkey;
  if (viewAcc && actions.cycleWidgetView) {
    defs.push({ id: 'cycle-widget-view', accelerator: viewAcc, action: actions.cycleWidgetView });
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
