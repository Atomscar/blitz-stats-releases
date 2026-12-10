// Blitz Stats — горячие клавиши виджета (идея №4).
// Electron globalShortcut: системная комбинация показывает/прячет виджет,
// даже когда игра на весь экран. По умолчанию Ctrl+Shift+B (редкая,
// с игрой и оверлеями почти не пересекается). Переназначается в настройках.
// Конфликт с занятой комбинацией показывается честно, а не молча:
// register() возвращает {ok:false, reason:'conflict'|'invalid'|'register-failed'}.
// Модуль ничего не знает про окна — ему передают globalShortcut и колбэки.
'use strict';

const DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+B';

// Допустимые модификаторы и клавиши Electron (упрощённый белый список).
const MODIFIERS = [
  'CommandOrControl',
  'CmdOrCtrl',
  'Command',
  'Cmd',
  'Control',
  'Ctrl',
  'Alt',
  'Option',
  'Shift',
  'Meta',
  'Super',
];
const KEY_RE =
  /^(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space|Tab|Enter|Return|Escape|Esc|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|Plus|Minus|Equal|Comma|Period|Slash|Backslash|Semicolon|Quote|Backquote|BracketLeft|BracketRight|Num0|Num1|Num2|Num3|Num4|Num5|Num6|Num7|Num8|Num9|NumAdd|NumSubtract|NumMultiply|NumDivide|NumDecimal|PrintScreen|ScrollLock|Pause|CapsLock)$/;

function normalizeAccelerator(acc) {
  if (typeof acc !== 'string') return '';
  return acc
    .split('+')
    .map(function (p) {
      return p.trim();
    })
    .filter(Boolean)
    .map(function (p) {
      if (/^ctrl$/i.test(p)) return 'CommandOrControl';
      if (/^cmd$/i.test(p)) return 'CommandOrControl';
      if (/^alt$/i.test(p)) return 'Alt';
      if (/^shift$/i.test(p)) return 'Shift';
      if (/^meta$/i.test(p)) return 'Meta';
      if (/^super$/i.test(p)) return 'Super';
      if (/^space$/i.test(p)) return 'Space';
      if (/^esc$/i.test(p)) return 'Escape';
      if (/^enter$/i.test(p)) return 'Enter';
      if (/^[a-z0-9]$/i.test(p)) return p.toUpperCase();
      if (/^f\d{1,2}$/i.test(p)) return p.toUpperCase();
      return p;
    })
    .join('+');
}

function isValidAccelerator(acc) {
  const n = normalizeAccelerator(acc);
  if (!n) return false;
  const parts = n.split('+');
  if (parts.length < 2) return false; // одна клавиша без модификатора — нельзя (перехватит игру)
  const key = parts[parts.length - 1];
  for (let i = 0; i < parts.length - 1; i++) if (MODIFIERS.indexOf(parts[i]) < 0) return false;
  return KEY_RE.test(key);
}

// defs: [{id, accelerator, action}] — action вызывается при нажатии.
// globalShortcut — electron.globalShortcut (или мок для тестов).
function registerHotkeys(globalShortcut, defs) {
  const results = {};
  (defs || []).forEach(function (d) {
    const acc = normalizeAccelerator(d.accelerator || '');
    if (!isValidAccelerator(acc)) {
      results[d.id] = { ok: false, reason: 'invalid', accelerator: acc };
      return;
    }
    try {
      if (globalShortcut.isRegistered(acc)) {
        results[d.id] = {
          ok: false,
          reason: 'conflict',
          accelerator: acc,
          message: 'Комбинация ' + acc + ' уже занята другим приложением или самой Blitz Stats',
        };
        return;
      }
      const ok = globalShortcut.register(acc, d.action);
      results[d.id] = ok
        ? { ok: true, accelerator: acc }
        : {
            ok: false,
            reason: 'register-failed',
            accelerator: acc,
            message: 'Electron не смог зарегистрировать ' + acc + ' (занята системой)',
          };
    } catch (e) {
      results[d.id] = {
        ok: false,
        reason: 'register-failed',
        accelerator: acc,
        message: String((e && e.message) || e),
      };
    }
  });
  return results;
}

function unregisterHotkeys(globalShortcut, accelerators) {
  (accelerators || []).forEach(function (acc) {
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

// Стандартный набор для Blitz Stats: показать/скрыть виджет.
function defaultHotkeyDefs(settings, actions) {
  settings = settings || {};
  const acc = settings.widgetHotkey || DEFAULT_ACCELERATOR;
  return [{ id: 'toggle-widget', accelerator: acc, action: actions.toggleWidget }];
}

module.exports = {
  DEFAULT_ACCELERATOR: DEFAULT_ACCELERATOR,
  normalizeAccelerator: normalizeAccelerator,
  isValidAccelerator: isValidAccelerator,
  registerHotkeys: registerHotkeys,
  unregisterHotkeys: unregisterHotkeys,
  unregisterAllHotkeys: unregisterAllHotkeys,
  defaultHotkeyDefs: defaultHotkeyDefs,
};
