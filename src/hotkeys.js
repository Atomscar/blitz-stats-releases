// Blitz Stats — горячие клавиши виджета (идея №4).
// Electron globalShortcut: системная комбинация показывает/прячет виджет,
// даже когда игра на весь экран. По умолчанию Ctrl+Shift+B (редкая,
// с игрой и оверлеями почти не пересекается). Переназначается в настройках.
// Конфликт с занятой комбинацией показывается честно, а не молча:
// register() возвращает {ok:false, reason:'conflict'|'invalid'|'register-failed'}.
// Модуль ничего не знает про окна — ему передают globalShortcut и колбэки.
'use strict';

const DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+B';
// Пакет 4б (п.17): смена вида виджета без мыши. Ctrl+Alt+V — не
// пересекается с Ctrl+Shift+B и редко занята игрой/оверлеями.
const DEFAULT_VIEW_ACCELERATOR = 'CommandOrControl+Alt+V';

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
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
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

// Человекочитаемый вид комбинации для UI: 'CommandOrControl+Shift+B'
// -> 'Ctrl + Shift + B'. На Windows CommandOrControl — это Ctrl.
const DISPLAY_MODIFIERS = {
  CommandOrControl: 'Ctrl',
  CmdOrCtrl: 'Ctrl',
  Command: 'Ctrl',
  Cmd: 'Ctrl',
  Control: 'Ctrl',
  Ctrl: 'Ctrl',
  Alt: 'Alt',
  Shift: 'Shift',
  Meta: 'Win',
  Super: 'Win',
};
function formatAccelerator(acc) {
  const n = normalizeAccelerator(acc);
  if (!n) return '';
  return n
    .split('+')
    .map((p) => DISPLAY_MODIFIERS[p] || p)
    .join(' + ');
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
// opts.owned — акселераторы, которые сейчас зарегистрированы НАМИ:
// своя регистрация — не конфликт (см. ниже).
function registerHotkeys(globalShortcut, defs, opts) {
  const results = {};
  // 2.2.7: свои регистрации, которых нет в новых defs, снимаем сразу
  // (смена клавиши: старая не должна оставаться зарегистрированной).
  const owned = opts && Array.isArray(opts.owned) ? opts.owned.map(normalizeAccelerator) : [];
  const newAccs = (defs || []).map((d) => normalizeAccelerator(d.accelerator || ''));
  owned.forEach((acc) => {
    if (acc && newAccs.indexOf(acc) === -1) {
      try {
        globalShortcut.unregister(acc);
      } catch (e) {
        /* ignore */
      }
    }
  });
  const seenHere = new Set();
  (defs || []).forEach((d) => {
    const acc = normalizeAccelerator(d.accelerator || '');
    // Пакет 4б (п.17): две наши клавиши на одной комбинации — честный
    // внутренний конфликт. Вторую НЕ регистрируем и НЕ снимаем первую
    // (раньше owned-логика сняла бы регистрацию первой клавиши).
    if (acc && seenHere.has(acc)) {
      results[d.id] = {
        ok: false,
        reason: 'conflict-internal',
        accelerator: acc,
        message:
          'Комбинация ' +
          formatAccelerator(acc) +
          ' уже назначена другой горячей клавише Blitz Stats — выберите другую',
      };
      return;
    }
    if (acc) seenHere.add(acc);
    if (!isValidAccelerator(acc)) {
      results[d.id] = { ok: false, reason: 'invalid', accelerator: acc };
      return;
    }
    // 2.2.7: своя регистрация — не конфликт. Без этого пересохранение
    // той же комбинации всегда отвечало «уже занята» — её же и держит
    // само приложение (applyWidgetHotkey зовётся после каждого
    // saveSettings). Снимаем свою регистрацию перед проверкой: если
    // после этого комбинация всё ещё занята — её держит другой.
    try {
      if (owned.indexOf(acc) !== -1) {
        try {
          globalShortcut.unregister(acc);
        } catch (e) {
          /* ignore */
        }
      }
      if (globalShortcut.isRegistered(acc)) {
        results[d.id] = {
          ok: false,
          reason: 'conflict',
          accelerator: acc,
          message: 'Комбинация ' + formatAccelerator(acc) + ' уже занята другим приложением',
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
            message:
              'Electron не смог зарегистрировать ' + formatAccelerator(acc) + ' (занята системой)',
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
  isValidAccelerator: isValidAccelerator,
  registerHotkeys: registerHotkeys,
  unregisterHotkeys: unregisterHotkeys,
  unregisterAllHotkeys: unregisterAllHotkeys,
  defaultHotkeyDefs: defaultHotkeyDefs,
};
