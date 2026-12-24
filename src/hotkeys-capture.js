// hotkeys-capture.js — захват комбинации из KeyboardEvent, вынесено
// из hotkeys.js (ratchet ≤600): фабрика с инъекцией зависимостей,
// API hotkeys.js не меняется.
// LB07: бросающий диагностический hook не роняет обработчики.
function noteSwallowed(e) {
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_hookErr) {
    return undefined;
  }
  return undefined;
}
// Пакет L дедуп: инъекция deps общая для capture/register (LB06/LB07).
function depHelpers(deps) {
  let d = {};
  try {
    d = deps && typeof deps === 'object' ? deps : {};
  } catch (e) {
    noteSwallowed(e);
  }
  const depFn = (name, fallback) => {
    try {
      return typeof d[name] === 'function' ? d[name] : fallback;
    } catch (e) {
      noteSwallowed(e);
      return fallback;
    }
  };
  const depStr = (name, fallback) => {
    try {
      return typeof d[name] === 'string' && d[name] ? d[name] : fallback;
    } catch (e) {
      noteSwallowed(e);
      return fallback;
    }
  };
  return { d, depFn, depStr };
}
function createHotkeyCapture(deps) {
  const { depFn } = depHelpers(deps); // LB06
  const normalizeAccelerator = depFn('normalizeAccelerator', (a) =>
    typeof a === 'string' ? a.trim() : '',
  );
  const validateAccelerator = depFn('validateAccelerator', () => ({
    ok: false,
    reason: 'invalid',
    message: 'Комбинация не поддерживается — выберите клавишу с Ctrl',
  }));
  const formatAccelerator = depFn('formatAccelerator', (a) => (typeof a === 'string' ? a : ''));
  const platformOf = depFn('platformOf', (platform) =>
    typeof platform === 'string' && platform
      ? platform
      : typeof process !== 'undefined' && process.platform
        ? process.platform
        : '',
  );
  // Захват из KeyboardEvent по e.code. ev: {code, key, ctrlKey, altKey,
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
    NumpadComma: 'numdec', // П28NF28-NF08: европейский нумпад — та же клавиша
    IntlRo: '_', // П28NF28-NF08: JP/BR Ro — Electron-ключ '_' (OEM_102)
  };
  'Space Escape Enter Tab Backspace Delete Insert Home End PageUp PageDown CapsLock PrintScreen ScrollLock Pause NumLock MediaPlayPause MediaNextTrack MediaPreviousTrack MediaStop VolumeUp VolumeDown VolumeMute'
    .split(' ')
    .forEach((k) => {
      CODE_KEYS[k] = k;
    });
  const MODIFIER_CODES =
    'ControlLeft ControlRight AltLeft AltRight ShiftLeft ShiftRight MetaLeft MetaRight OSLeft OSRight Fn FnLock' /* П28NF28-NF08: легаси-код Firefox; Ф31-ZLV03 Fn ноутбука — модификатор, pending */
      .split(' ');

  function keyFromCode(code) {
    if (!code) return null;
    let m = /^Key([A-Z])$/.exec(code);
    if (m) return m[1];
    m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
    if (m) return code.indexOf('Numpad') === 0 ? 'num' + m[1] : m[1];
    if (/^F(?:[1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    return Object.hasOwn(CODE_KEYS, code) ? CODE_KEYS[code] : null;
  }

  function layoutSymbolFor(code, layoutMap) {
    if (!layoutMap || !code) return '';
    // GI07: бросающий layoutMap.get — нет подписи.
    try {
      const v = typeof layoutMap.get === 'function' ? layoutMap.get(code) : layoutMap[code];
      return typeof v === 'string' ? v : '';
    } catch (_e) {
      noteSwallowed(_e);
      return '';
    }
  }

  function acceleratorFromKeyEvent(ev, layoutMap, platform) {
    ev = ev && typeof ev === 'object' ? ev : {};
    // HP08/HP09-230: модификатор — только строго true ('false' из синка
    const field = (k) => {
      try {
        return ev[k];
      } catch (_e) {
        noteSwallowed(_e);
        return undefined;
      }
    };
    const code = field('code');
    // Ф31-ZLV01/ZLV02: автоповтор удержания и IME-композиция — не новая
    // комбинация (повтор с отпущенным Shift перезаписывал записанное,
    // композиция в ядре принималась при фильтре в рендерере): pending.
    if (field('repeat') === true || field('isComposing') === true || field('keyCode') === 229) {
      return { ok: false, pending: true, accelerator: '', display: '' };
    }
    if (typeof code !== 'string') {
      return {
        ok: false,
        reason: 'invalid',
        accelerator: '',
        display: '',
        message: 'Эта клавиша не поддерживается — выберите букву, цифру или F1–F24 с Ctrl',
      };
    } // IV12: code-массив не коэрсится
    const mods = [];
    // AltGr на Windows = Ctrl+Alt; ряд ввода букв/цифр отклонит валидатор (JC01).
    if (field('altGraph') === true) {
      mods.push('AltGr');
    } else {
      if (field('ctrlKey') === true) mods.push('CommandOrControl');
      if (field('altKey') === true) mods.push('Alt');
    }
    if (field('shiftKey') === true) mods.push('Shift');
    // AU05: на macOS meta — это Cmd (Command), а не Super/Win.
    if (field('metaKey') === true)
      mods.push(platformOf(platform) === 'darwin' ? 'Command' : 'Super');
    if (!code || MODIFIER_CODES.indexOf(code) !== -1) {
      return {
        ok: false,
        pending: true,
        accelerator: '',
        display: mods.length
          ? formatAccelerator(mods.concat(['B']).join('+')).slice(0, -1) + '…'
          : '',
      };
    }
    const key = keyFromCode(code);
    if (!key) {
      return {
        ok: false,
        reason: 'invalid',
        accelerator: '',
        display: '',
        message: 'Эта клавиша не поддерживается — выберите букву, цифру или F1–F24 с Ctrl',
      };
    }
    const acc = normalizeAccelerator(mods.concat([key]).join('+'));
    const v = validateAccelerator(acc, platform);
    const symbol = layoutSymbolFor(code, layoutMap);
    // JA29-230: control/format/пробельный символ подписи не попадает
    // в display; один графемный символ (включая суррогатную пару).
    const symbolOk =
      symbol && [...symbol].length === 1 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]/u.test(symbol);
    const upper = symbolOk ? symbol.toUpperCase() : '';
    const layoutSymbol = upper && [...upper].length === 1 && upper !== key ? upper : '';
    const display =
      formatAccelerator(acc) + (layoutSymbol ? ' (клавиша ' + layoutSymbol + ')' : '');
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

  return { acceleratorFromKeyEvent };
}
module.exports = { createHotkeyCapture, noteSwallowed, depHelpers }; // пакет L: общие помощники для register
