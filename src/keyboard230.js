// Клавиатурный слой и контекстное меню (фаза 23, фронт L; proof
// test-deep-0740-keyboard-230). Меню приложения осознанно null
// (Menu.setApplicationMenu(null) в main.js) — акселераторы ролей
// Electron мертвы, поэтому F5/Ctrl+R, контекстное меню главного окна
// и поиск по странице живут здесь, а не в меню. Чистый модуль без
// require('electron'): Menu и webContents передаются снаружи,
// тестируется в Node на фейках.
//
// Объём по окнам (kind из hardenWebContents):
// - local-main / local-settings: контекстное меню (копировать/вставить/
//   выделить всё + «Найти на странице» + «Обновить данные»), F5/Ctrl+R
//   обновляют данные тем же путём, что кнопка «Обновить» (onRefresh),
//   а не перезагружают рендерер с потерей состояния;
// - wg-auth: контекстное меню редактирования, F5/Ctrl+R — честная
//   перезагрузка страницы входа по явному нажатию, Ctrl+Plus/minus/0 —
//   зум webContents (у локальных окон зум свой, CSS, в рендерере —
//   двойной зум не делаем);
// - local (виджет/тост/скрытые окна): ничего — у виджета своё меню
//   рендерера, тост и скрытые окна не интерактивны.

const FIND_MAX_CHARS = 200;
// DH1029D16-ZAX08: кап по кодовым точкам — суррогатная пара не режется.
function capFindText230(text) {
  return [...String(text)].slice(0, FIND_MAX_CHARS).join('');
}
// DH1029D16-ZAX03: последний requestId поиска по окну; устаревший
// found-in-page прежнего запроса счётчик не перезаписывает.
const lastFindRequestId230 = new WeakMap();
const Resilience230 = require('./resilience230.js'); // DH0944D16-ZAC01, уже в build.files

// DH1534-JF01: печать с callback результата: отказ принтера виден
// пользователю через deps.onPrintResult, отмена пользователем — не
// ошибка. Все три пути печати (Ctrl+P, fallback Ctrl+S, меню) — сюда.
const printInFlightSK07 = new WeakSet(); // SK07 один активный запрос печати на окно
const PRINT_TIMEOUT_MS_SK07 = 180000; // SK07 конечный исход ожидания callback
function printWithResult(wc, d) {
  if (!wc || typeof wc.print !== 'function') return false;
  if (printInFlightSK07.has(wc)) return 'busy'; // SK07 повторный Ctrl+P/меню не плодит диалоги
  const note = d && typeof d.note === 'function' ? d.note : () => {};
  printInFlightSK07.add(wc);
  let printDoneSK07 = false;
  // DH1034D16-ZAZ06: таймер не объявляет отказ при живом диалоге и
  // занятость не снимает — только настоящий callback завершает печать;
  // результат доставляется микрозадачей после снятия занятости, чтобы
  // обработчик мог сразу начать следующую печать.
  let printTimerSK07 = null;
  let printArmsZIL02 = 0; /* DH2034D16-ZIL02 потолок перевзводов watchdog */
  const armPrintTimerZAZ = () => {
    printTimerSK07 = setTimeout(() => {
      if (printDoneSK07) return;
      printArmsZIL02 += 1;
      let wcDeadZIL02 = false;
      try {
        wcDeadZIL02 = typeof wc.isDestroyed === 'function' && wc.isDestroyed();
      } catch {
        wcDeadZIL02 = true;
      }
      if (wcDeadZIL02 || printArmsZIL02 >= 2) {
        /* DH2034D16-ZIL02: callback потерян (окно закрыто/диалог умер) —
           занятость снимается, note не спамится вечно, замыкание не
           держит wc; поздний callback исход не переписывает. */
        printDoneSK07 = true;
        printInFlightSK07.delete(wc);
        note(new Error('печать: результат не получен, ожидание завершено'));
        if (typeof d?.onPrintResult === 'function') {
          queueMicrotask(() => {
            try {
              d.onPrintResult(false, 'print-timeout', false);
            } catch (e) {
              note(e);
            }
          });
        }
        return;
      }
      note(
        new Error(
          'печать: диалог всё ещё открыт спустя ' +
            PRINT_TIMEOUT_MS_SK07 / 1000 +
            ' с, ждём настоящий результат',
        ),
      );
      armPrintTimerZAZ();
    }, PRINT_TIMEOUT_MS_SK07);
    if (printTimerSK07.unref) printTimerSK07.unref();
  };
  armPrintTimerZAZ();
  try {
    wc.print({ silent: false, printBackground: true }, (success, failureReason) => {
      if (printDoneSK07) return; // SK07 поздний callback после таймаута исход не переписывает
      printDoneSK07 = true;
      clearTimeout(printTimerSK07);
      printInFlightSK07.delete(wc);
      const reason = typeof failureReason === 'string' ? failureReason : '';
      const cancelled = /cancel/i.test(reason);
      if (!success && !cancelled)
        note(new Error('печать не удалась: ' + (reason || 'принтер недоступен')));
      if (typeof d?.onPrintResult === 'function') {
        queueMicrotask(() => {
          try {
            d.onPrintResult(!!success, reason, cancelled);
          } catch (e) {
            note(e);
          }
        });
      }
    });
  } catch (e) {
    if (!printDoneSK07) {
      printDoneSK07 = true;
      clearTimeout(printTimerSK07);
      printInFlightSK07.delete(wc);
    }
    note(e);
    if (typeof d?.onPrintResult === 'function') {
      try {
        d.onPrintResult(false, String((e && e.message) || e), false);
      } catch (e2) {
        note(e2);
      }
    }
    return false;
  }
  return true;
}
// П24V-1292: видимая кнопка «Печать / PDF» в экспорте статистики —
// тот же путь с callback, что Ctrl+P/меню (класс JF01), но результат
// возвращается рендереру промисом: успех, отмена пользователем или
// причина отказа честно показываются рядом с кнопкой.
function printPage(wc, note) {
  return new Promise((resolve) => {
    const started = printWithResult(wc, {
      note,
      onPrintResult: (success, reason, cancelled) =>
        resolve({
          ok: !!success,
          cancelled: !!cancelled,
          reason: reason || '',
        }),
    });
    if (started === 'busy')
      resolve({ ok: false, cancelled: false, reason: 'print-in-flight' }); // SK07 честный отказ повторной печати
    else if (!started) resolve({ ok: false, cancelled: false, reason: 'print-unavailable' });
  });
}
const ZOOM_LEVEL_MIN = -3;
const ZOOM_LEVEL_MAX = 3;

// Ф31-ZLV07/ZLV08: бросающий геттер любого внешнего объекта (input,
// payload, result, deps) — отсутствующее значение, не бросок наружу.
function safeReadZLV(obj, key, fallback) {
  try {
    return obj ? obj[key] : fallback;
  } catch (_e) {
    try {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    } catch (_h) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_h); /* hook */
    }
    return fallback;
  }
}
function keyAction(input, refreshKey) {
  if (!input || safeReadZLV(input, 'type', null) !== 'keyDown') return null;
  const snapZLV = {};
  for (const f of ['key', 'code', 'control', 'alt', 'shift', 'meta', 'isAutoRepeat'])
    snapZLV[f] = safeReadZLV(input, f, undefined);
  input = snapZLV;
  const key = typeof input.key === 'string' ? input.key : '';
  const code = typeof input.code === 'string' ? input.code : '';
  /* DH2124D16-ZIZ05 строгие boolean как захват HP08: не-boolean модификатор/автоповтор (строка 'false'/'true' от не-Electron источника) — не действие, а не ложная печать/обновление */
  for (const flag of ['control', 'alt', 'shift', 'meta', 'isAutoRepeat'])
    if (input[flag] !== undefined && typeof input[flag] !== 'boolean') return null;
  // П26DP-SN01: meta на Windows — клавиша Win, не Ctrl: Win+R/P/S —
  // системные сочетания, приложение поверх них не действует.
  if (input.meta === true) return null;
  const ctrl = input.control === true;
  // П26DP-SN02: автоповтор удержания — не новое нажатие для печати,
  // сохранения и обновления (зум повторяться может, он ниже).
  const autoRepeat = input.isAutoRepeat === true;
  const rk = typeof refreshKey === 'string' && refreshKey ? refreshKey : 'F5';
  // П26DJ-RX01: Alt/Shift/Ctrl+F5 — чужие сочетания (системные/жёсткая
  // перезагрузка), не наше обновление; Ctrl+Shift+… — тоже не наши.
  if (!autoRepeat && !ctrl && !input.alt && !input.shift && (key === rk || code === rk))
    return 'refresh';
  // code, а не key: в русской раскладке Ctrl+R даёт key «к».
  if (
    !autoRepeat &&
    ctrl &&
    !input.alt &&
    !input.shift &&
    (code === 'KeyR' || key === 'r' || key === 'R')
  ) {
    return 'refresh';
  }
  // П27FB-VS06: Ctrl++ / Ctrl+_ (Shift+Equal/Minus) — тот же зум, что
  // в главном окне; гард Shift остаётся у обновления/печати/сохранения.
  if (
    ctrl &&
    !input.alt &&
    (code === 'Equal' || code === 'NumpadAdd' || key === '+' || key === '=')
  ) {
    return 'zoom-in';
  }
  if (
    ctrl &&
    !input.alt &&
    (code === 'Minus' || code === 'NumpadSubtract' || key === '-' || key === '_')
  ) {
    return 'zoom-out';
  }
  if (
    ctrl &&
    !input.alt &&
    !input.shift &&
    (code === 'Digit0' || code === 'Numpad0' || key === '0')
  ) {
    return 'zoom-reset';
  }
  // DH1449-IS01: меню приложения null — Ctrl+P/Ctrl+S живут здесь,
  // иначе print CSS недостижим, а сохранение страницы мертво.
  if (
    !autoRepeat &&
    ctrl &&
    !input.alt &&
    !input.shift &&
    (code === 'KeyP' || key === 'p' || key === 'P')
  )
    return 'print';
  if (
    !autoRepeat &&
    ctrl &&
    !input.alt &&
    !input.shift &&
    (code === 'KeyS' || key === 's' || key === 'S')
  )
    return 'save-page';
  return null;
}

// Шаблон контекстного меню: только безопасные роли редактирования.
// Внешних ссылок нет (политика «всё наше»: адреса не открываем),
// inspect/devtools нет, reload рендерера нет — вместо него честное
// «Обновить данные» тем же путём, что кнопка «Обновить».
function isSafeCopyLink(linkURL) {
  // ПDH0609D16-WD07 креды в URL и заголовки mailto в буфер не предлагаются
  if (typeof linkURL !== 'string' || linkURL.length > 2048) return false;
  const s = linkURL.trim();
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие в URL запрещены намеренно
  if (!/^(https?:\/\/|mailto:)[^\s\u0000-\u001f\u007f]+$/i.test(s)) return false;
  try {
    const u = new URL(s);
    if (u.username || u.password) return false;
    const isSecretParam230 = (k) => {
      const n = String(k)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      if (
        [
          'monkey',
          'hockey',
          'keyboard',
          'hotkey',
          'hotkeys',
          'author',
          'authors',
          'compass',
          'tokencount',
          'licenseplate',
          'barcode',
          'zipcode',
        ].includes(n)
      )
        return false;
      return (
        /token|secret|password|passwd|passphrase|credential|private|bearer|oauth|authorization|cookie|webhook|magiclink|passwordreset|resetpassword|onetimecode|codeverifier|clientassertion|securityanswer|securityquestion|recovery|backupcode|twofactor|2fa|csrf|hmac|vault|keystore|jwt|hwid|licen[cs]e|applicationid|clientid|apikey|accesskey|sessionkey|authcode|seedphrase|mnemonic|keymaterial|keyvalue|connectionstring|connectionuri|databaseurl|databaseuri/.test(
          n,
        ) ||
        [
          'pair',
          'paircode',
          'pairingcode',
          'reset',
          'verify',
          'confirm',
          'invite',
          'invitecode',
          'activation',
          'magic',
          'code',
          'state',
          'session',
          'sessionid',
          'auth',
          'key',
          'signature',
          'sig',
          'otp',
          'pin',
          'pincode',
          'otpcode',
          'passcode',
          'securitycode',
          'verificationcode',
          'totp',
          'mfa',
          'dsn',
          'sid',
          'xsrf',
          'salt',
          'seed',
        ].includes(n) ||
        n.startsWith('auth') ||
        n.startsWith('session') ||
        n.endsWith('sessionid') ||
        ['jsessionid', 'phpsessid', 'sessid'].includes(n) ||
        n.startsWith('otp') ||
        (n.length > 3 && n.endsWith('key'))
      );
    }; /* DH1119D16-ZBO01 составные секретные имена той же широты, что экспорт пакета */
    const decodeDeep230 = (v) => {
      let s = String(v);
      for (let i = 0; i < 3; i++) {
        try {
          const n = decodeURIComponent(s.replace(/\+/g, ' '));
          if (n === s) break;
          s = n;
        } catch (_e) {
          break;
        }
      }
      return s;
    }; /* ПDH0144D17-ZLW05 двойное кодирование имени или значения секрет не прячет */
    const hasSecretPath230 = (rawPath) => {
      const segs = decodeDeep230(rawPath)
        .split(/[/?#&;]+/)
        .filter(Boolean);
      for (let i = 0; i + 1 < segs.length; i++) {
        const seg = segs[i].split('=')[0];
        if (
          isSecretParam230(seg) ||
          [
            'reset',
            'verify',
            'confirm',
            'invite',
            'activate',
            'activation',
            'magic',
            'pair',
            'auth',
            'token',
            'secret',
            'session',
            'code',
            'otp',
            'recovery',
          ].includes(
            String(seg)
              .toLowerCase()
              .replace(/[^a-z0-9]/g, ''),
          )
        )
          return true;
      }
      return false;
    }; /* ПDH0144D17-ZLW04 секретный сегмент пути со следующим значением в буфер не предлагается */
    const hasSecretParam230 = (raw) => {
      if (!raw) return false;
      try {
        for (const [k, v] of new URLSearchParams(String(raw).replace(/;/g, '&')).entries()) {
          if (isSecretParam230(decodeDeep230(k))) return true;
          const dv = decodeDeep230(v);
          if (
            dv &&
            (hasSecretPath230(dv) ||
              (dv.includes('=') && hasSecretParam230(dv.slice(dv.indexOf('?') + 1))))
          )
            return true;
        }
      } catch (_e2) {
        return true;
      }
      return false;
    }; /* ПDH0144D17-ZLW05 вложенный секретный путь или параметр в значении перехода тоже отклоняется */
    if (
      hasSecretParam230(u.search.slice(1)) ||
      hasSecretParam230(u.hash.slice(1)) ||
      hasSecretPath230(u.hash.slice(1))
    )
      return false; /* DH1049D16-ZBH03 + ПDH0144D17-ZLW05 секрет в query/fragment, включая фрагмент-путь, в буфер не предлагается */
    // Секретный параметр в path (matrix ;jsessionid= и сегмент key=value) — тоже не в буфер.
    let pathDec230 = u.pathname;
    try {
      pathDec230 = decodeURIComponent(pathDec230);
    } catch (_e2) {
      return false;
    }
    const matrix230 = pathDec230.split(';').slice(1).join('&');
    const eqSeg230 = pathDec230
      .split('/')
      .filter((seg) => seg.includes('='))
      .join('&');
    if (hasSecretParam230(matrix230) || hasSecretParam230(eqSeg230) || hasSecretPath230(pathDec230))
      return false; /* ПDH0144D17-ZLW04 обычный секретный сегмент пути со значением */
    if (u.protocol === 'mailto:') {
      let dec230 = s;
      for (let i230 = 0; i230 < 3; i230++) {
        try {
          const nxt230 = decodeURIComponent(dec230);
          if (nxt230 === dec230) break;
          dec230 = nxt230;
        } catch (_e2) {
          return false;
        }
      }
      if (u.search || /[?\r\n]/.test(dec230.slice(7)) || /%(0a|0d|3f|26)/i.test(s)) return false;
    } /* DH1049D16-ZBH04 закодированные заголовки mailto отклоняются */
    return true;
  } catch (_e) {
    return false;
  }
}
function contextMenuTemplate(params, opts) {
  /* DH2124D16-ZIZ04 бросающие геттеры params/opts и tr не роняют меню: читаем безопасно, деградация к русским подписям и пустым флагам */
  const safeReadZIZ = (obj, key, fallback) => {
    try {
      return obj ? obj[key] : fallback;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return fallback;
    }
  };
  const rawP = params || {};
  const rawO = opts || {};
  const p = {
    isEditable: safeReadZIZ(rawP, 'isEditable', false),
    selectionText: safeReadZIZ(rawP, 'selectionText', ''),
    linkURL: safeReadZIZ(rawP, 'linkURL', null),
    editFlags: safeReadZIZ(rawP, 'editFlags', null),
  };
  const o = {
    tr: safeReadZIZ(rawO, 'tr', null),
    onCopyLink: safeReadZIZ(rawO, 'onCopyLink', null),
    onCopy: safeReadZIZ(rawO, 'onCopy', null) /* ПDH0144D17-ZLW06 */,
    onCut: safeReadZIZ(rawO, 'onCut', null) /* ПDH0144D17-ZLW06 */,
    onFind: safeReadZIZ(rawO, 'onFind', null),
    onRefresh: safeReadZIZ(rawO, 'onRefresh', null),
    onPrint: safeReadZIZ(rawO, 'onPrint', null),
  };
  const L = (k, ru) => {
    // Ф31-ZLV12: подпись — только непустая строка с капом 200 кодовых
    // точек и без control/bidi; не-строка/5000 символов — русская подпись.
    try {
      const v = typeof o.tr === 'function' ? o.tr(k) : null;
      return typeof v === 'string' && v.trim()
        ? [...v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')].slice(0, 200).join('') || ru
        : ru;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return ru;
    } /* DH2124D16-ZIZ04 */
  }; // П29PS29-PS04
  // Ф31-ZLV12: бросающий click пункта меню изолирован, не наружу шаблона.
  const safeClickZLV = (fn) => () => {
    try {
      fn();
    } catch (_e) {
      try {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      } catch (_h) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_h); /* hook */
      }
    }
  };
  const rawFlags = p.editFlags && typeof p.editFlags === 'object' ? p.editFlags : {};
  const flags = {};
  for (const fk of ['canUndo', 'canRedo', 'canCut', 'canCopy', 'canPaste', 'canSelectAll'])
    flags[fk] = safeReadZIZ(rawFlags, fk, undefined);
  const hasSelection = typeof p.selectionText === 'string' && p.selectionText.trim().length > 0; // DH1449-IS06: пробелы вне поля — не выделение
  const hasEditableSelection = typeof p.selectionText === 'string' && p.selectionText.length > 0; // DH1029D16-ZAX04 в поле пробелы — законный текст
  const items = [];
  if (p.isEditable === true) {
    // ПDH0609D16-WD06 строгий boolean, паритет p6
    items.push(
      {
        label: L('menu.undo', 'Отменить'),
        role: 'undo',
        enabled: flags.canUndo === true /* Ф31-ZLV09 строгий boolean */,
      },
      { label: L('menu.redo', 'Повторить'), role: 'redo', enabled: flags.canRedo === true },
      { type: 'separator' },
      {
        label: L('menu.cut', 'Вырезать'),
        id: 'cut' /* ПDH0144D17-ZLW06 не нативная роль: вырезание отмечается в реестре поколений */,
        click: safeClickZLV(() => {
          if (typeof o.onCut === 'function') o.onCut();
        }),
        enabled: flags.canCut === true && hasEditableSelection,
      },
      {
        label: L('menu.copy', 'Копировать'),
        id: 'copy' /* ПDH0144D17-ZLW06 не нативная роль: копирование отмечается в реестре поколений */,
        click: safeClickZLV(() => {
          if (typeof o.onCopy === 'function') o.onCopy();
        }),
        enabled: flags.canCopy === true && hasEditableSelection,
      },
      { label: L('menu.paste', 'Вставить'), role: 'paste', enabled: flags.canPaste === true },
      { type: 'separator' },
      {
        label: L('menu.selectAll', 'Выделить всё'),
        role: 'selectAll',
        enabled: flags.canSelectAll === true,
      },
    );
  } else {
    if (hasSelection) {
      items.push({
        label: L('menu.copy', 'Копировать'),
        id: 'copy' /* ПDH0144D17-ZLW06 не нативная роль: копирование отмечается в реестре поколений */,
        click: safeClickZLV(() => {
          if (typeof o.onCopy === 'function') o.onCopy();
        }),
        enabled: flags.canCopy === true,
      });
      items.push({ type: 'separator' });
    }
    items.push({
      label: L('menu.selectAll', 'Выделить всё'),
      role: 'selectAll',
      enabled: flags.canSelectAll === true,
    });
  }
  // П29QT29-QT01: окна без p6-пунктов (настройки/WG-вход) копируют
  // адрес ссылки тем же пунктом; в главном окне пункт даёт p6-модель.
  if (typeof o.onCopyLink === 'function' && isSafeCopyLink(p.linkURL)) {
    const linkURL = p.linkURL.trim();
    items.push({
      label: L('menu.copyLink', 'Копировать адрес ссылки'),
      click: safeClickZLV(() => o.onCopyLink(linkURL)),
    });
  }
  if (typeof o.onFind === 'function') {
    items.push({ type: 'separator' });
    items.push({
      label: L('menu.findPage', 'Найти на странице (Ctrl+F)'),
      click: safeClickZLV(() => o.onFind()),
    });
  }
  if (typeof o.onRefresh === 'function') {
    if (typeof o.onFind !== 'function') items.push({ type: 'separator' });
    items.push({
      label: L('menu.refreshData', 'Обновить данные (F5)'),
      click: safeClickZLV(() => o.onRefresh()),
    });
  }
  // DH1449-IS01: печать достижима и правым кликом, не только Ctrl+P.
  if (typeof o.onPrint === 'function')
    items.push({
      label: L('menu.print', 'Печать (Ctrl+P)'),
      click: safeClickZLV(() => o.onPrint()),
    });
  return items;
}

// Поиск по странице из рендерера (панель Ctrl+F): текст капится,
// флаги — строгие boolean, stop честно снимает подсветку.
function handleFind(wc, payload) {
  if (!wc || typeof safeReadZLV(wc, 'findInPage', null) !== 'function') {
    return { ok: false, reason: 'no-window', message: 'Окно недоступно.' };
  }
  const rawPZLV =
    payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
  if (!rawPZLV) return { ok: false, reason: 'bad-payload', message: 'Некорректный запрос поиска.' };
  // Ф31-ZLV08: снимок payload безопасным чтением один раз.
  const p = {
    stop: safeReadZLV(rawPZLV, 'stop', undefined),
    text: safeReadZLV(rawPZLV, 'text', undefined),
    forward: safeReadZLV(rawPZLV, 'forward', undefined),
    findNext: safeReadZLV(rawPZLV, 'findNext', undefined),
  };
  const stopFindZIZ = () => {
    try {
      const sf = safeReadZLV(wc, 'stopFindInPage', null);
      if (typeof sf === 'function') sf.call(wc, 'clearSelection');
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    } /* DH2124D16-ZIZ06 бросающий stop не выходит наружу */
  };
  if (p.stop === true) {
    lastFindRequestId230.delete(wc);
    stopFindZIZ();
    return { ok: true, stopped: true };
  }
  const text = typeof p.text === 'string' ? capFindText230(p.text) : '';
  if (!text) {
    lastFindRequestId230.delete(wc);
    stopFindZIZ();
    return { ok: true, stopped: true };
  }
  let requestId;
  try {
    requestId = safeReadZLV(wc, 'findInPage', null).call(wc, text, {
      /* DH2124D16-ZIZ06 forward строгий: только true/отсутствие — вперёд, false и строка 'false' — назад, прочий мусор не трактуется как вперёд молча */
      forward: p.forward === undefined || p.forward === true,
      findNext: p.findNext === true,
      matchCase: false,
    });
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return {
      ok: false,
      reason: 'find-failed',
      message: 'Поиск по странице недоступен.',
    }; /* DH2124D16-ZIZ06 честный отказ вместо броска */
  }
  // Ф31-ZLV08: NaN/Infinity requestId не сохраняется (NaN !== NaN глушил
  // счётчик навсегда) и честно возвращается null.
  const validIdZLV = typeof requestId === 'number' && Number.isFinite(requestId);
  if (validIdZLV) lastFindRequestId230.set(wc, requestId);
  else lastFindRequestId230.delete(wc);
  return { ok: true, requestId: validIdZLV ? requestId : null };
}

function isHandledKind(kind) {
  return kind === 'local-main' || kind === 'local-settings' || kind === 'wg-auth';
}

function refreshWindow(wc, kind, deps) {
  const d = deps || {};
  const note = typeof d.note === 'function' ? d.note : () => {};
  try {
    if (kind === 'wg-auth') {
      if (wc && typeof wc.reload === 'function') wc.reload();
      return;
    }
    if (typeof d.onRefresh === 'function') {
      const r = d.onRefresh();
      if (r && typeof r.catch === 'function') r.catch((e) => note(e));
    }
  } catch (e) {
    note(e);
  }
}

// Регистрация — в main.js (hardenWebContents): before-input-event,
// context-menu и found-in-page видны поименно там, логика — здесь.
function handleInput(wc, kind, event, input, deps) {
  const rawDZLV = deps || {};
  const d = {
    note: safeReadZLV(rawDZLV, 'note', null),
    capturing: safeReadZLV(rawDZLV, 'capturing', undefined),
    refreshKey: safeReadZLV(rawDZLV, 'refreshKey', undefined),
    onRefresh: safeReadZLV(rawDZLV, 'onRefresh', null),
    onSavePage: safeReadZLV(rawDZLV, 'onSavePage', null),
    onPrintResult: safeReadZLV(rawDZLV, 'onPrintResult', null),
  }; /* Ф31-ZLV07 */
  const note = typeof d.note === 'function' ? d.note : () => {};
  if (!wc || !isHandledKind(kind)) return false;
  // П26EA-TT02: захват комбинации в настройках — локальные F5/Ctrl+R/P/S
  // main не действуют, клавиши уходят полю захвата (как глобальные DS02).
  let capturingHotkey;
  try {
    capturingHotkey = typeof d.capturing === 'function' ? d.capturing() : d.capturing;
  } catch (e) {
    note(e);
    return false;
  } /* DH2124D16-ZIZ04 бросающий capturing не роняет клавиши и не крадёт захват */
  if (capturingHotkey === true) return false;
  const action = keyAction(input, d.refreshKey);
  if (!action) return false;
  // Зум локальных окон — CSS-зум рендерера (50–200% с запоминанием),
  // main его не перехватывает, иначе двойной масштаб.
  // DH1449-IS01: печать/сохранение — только локальные окна (не WG-вход).
  if ((action === 'print' || action === 'save-page') && kind === 'wg-auth') return false;
  if (action !== 'refresh' && action !== 'print' && action !== 'save-page' && kind !== 'wg-auth')
    return false;
  try {
    const pdZLV = event ? safeReadZLV(event, 'preventDefault', null) : null;
    if (typeof pdZLV === 'function') pdZLV.call(event);
  } catch (e) {
    note(e);
  } /* Ф31-ZLV07 */
  try {
    if (action === 'refresh') refreshWindow(wc, kind, d);
    else if (action === 'print') {
      printWithResult(wc, d); // DH1534-JF01
    } else if (action === 'save-page') {
      // Честное сохранение существующим путём main (диалог+savePage);
      // без него — диалог печати, где доступна печать в PDF, не тишина.
      if (typeof d.onSavePage === 'function') {
        const r = d.onSavePage(wc);
        if (r && typeof r.catch === 'function') r.catch((e) => note(e));
      } else printWithResult(wc, d); // DH1534-JF01
    } else if (action === 'zoom-reset') wc.setZoomLevel(0);
    else {
      const curRaw = typeof wc.getZoomLevel === 'function' ? wc.getZoomLevel() : 0;
      const cur =
        typeof curRaw === 'number' && Number.isFinite(curRaw)
          ? curRaw
          : 0; /* DH2124D16-ZIZ07 неконечный уровень — 0 до шага, NaN в webContents не пишется */
      const next = cur + (action === 'zoom-in' ? 0.5 : -0.5);
      wc.setZoomLevel(Math.max(ZOOM_LEVEL_MIN, Math.min(ZOOM_LEVEL_MAX, next)));
    }
  } catch (e) {
    note(e);
  }
  return true;
}

function popupContextMenu(wc, kind, params, deps) {
  const d = deps || {};
  const note = typeof d.note === 'function' ? d.note : () => {};
  if (!wc || !isHandledKind(kind)) return false;
  let capturingHotkey;
  try {
    capturingHotkey = typeof d.capturing === 'function' ? d.capturing() : d.capturing;
  } catch (e) {
    note(e);
    return false;
  } /* DH1119D16-ZBP02 меню молчит при захвате, как handleInput; DH2124D16-ZIZ04 бросающий capturing меню не роняет */
  if (capturingHotkey === true) return false; /* DH1119D16-ZBP02 */
  if (!d.Menu || typeof d.Menu.buildFromTemplate !== 'function') return false;
  const isLocal = kind !== 'wg-auth';
  try {
    const noteNativeMenuCopy230 = () => {
      /* ПDH0144D17-ZLW06 нативное меню отмечается в реестре main, поздняя программная запись его молча не затирает */
      try {
        const sel230 =
          params && typeof params.selectionText === 'string' ? params.selectionText : '';
        if (sel230) Resilience230.noteExternalCopy230(sel230);
        else Resilience230.noteExternalUnknownCopy230();
      } catch (e) {
        note(e);
      }
    };
    const template = contextMenuTemplate(params, {
      tr: typeof d.tr === 'function' ? d.tr : null, // П29PS29-PS04
      onCopy: () => {
        try {
          if (typeof wc.copy === 'function') wc.copy();
        } finally {
          noteNativeMenuCopy230();
        }
      } /* ПDH0144D17-ZLW06 */,
      onCut: () => {
        try {
          if (typeof wc.cut === 'function') wc.cut();
        } finally {
          noteNativeMenuCopy230();
        }
      } /* ПDH0144D17-ZLW06 */,
      onFind: isLocal
        ? () => {
            // Фиксированная строка без пользовательских данных:
            // панель поиска живёт в рендерере (keyboard230-view.js).
            const r = wc.executeJavaScript('window.__blitzFindOpen && window.__blitzFindOpen()');
            if (r && typeof r.catch === 'function') r.catch((e) => note(e));
          }
        : null,
      onRefresh: isLocal ? () => refreshWindow(wc, kind, d) : null,
      onPrint: isLocal && typeof wc.print === 'function' ? () => printWithResult(wc, d) : null, // DH1449-IS01 + DH1534-JF01
      onCopyLink:
        !d.extraContextItems && d.clipboard && typeof d.clipboard.writeText === 'function'
          ? (linkURL) => {
              const failCopyLink = (e) => {
                note(e);
                try {
                  const win =
                    typeof wc.getOwnerBrowserWindow === 'function'
                      ? wc.getOwnerBrowserWindow()
                      : null;
                  const msg = {
                    type: 'error',
                    title: 'Blitz Stats',
                    message:
                      'Не удалось скопировать адрес ссылки — буфер обмена не принял данные. Попробуйте ещё раз.',
                  };
                  const shown =
                    d.dialog && typeof d.dialog.showMessageBox === 'function'
                      ? typeof d.messageBoxGuard === 'function'
                        ? d.messageBoxGuard(() =>
                            d.dialog.showMessageBox(win && !win.isDestroyed?.() ? win : null, msg),
                          )
                        : d.dialog.showMessageBox(win, msg)
                      : null;
                  if (shown && typeof shown.catch === 'function') shown.catch((e2) => note(e2));
                } catch (e2) {
                  note(e2);
                }
              }; /* ПDH0509D16-VP01 отказ виден диалогом, как в главном окне */
              try {
                if (!isSafeCopyLink(linkURL)) throw new Error('copy-link: unsafe linkURL'); // ПDH0609D16-WD07
                Resilience230.writeClipboard230(d.clipboard, 'text', linkURL).catch(failCopyLink); // DH0944D16-ZAC01 дедлайн+реестр
              } catch (e) {
                failCopyLink(e);
              }
            }
          : null, // П29QT29-QT01
    });
    // П23AV-EB01: пункты p6 (картинка/статистика экрана) — в то же
    // единственное меню, дубли редактирования отфильтрованы.
    if (typeof d.extraContextItems === 'function') {
      try {
        const extra = d.extraContextItems(params) || [];
        const editIds = ['cut', 'paste', 'select-all', 'copy-selection'];
        const rest = extra.filter((it) => it && !editIds.includes(it.id));
        if (rest.length) template.push({ type: 'separator' }, ...rest);
      } catch (e) {
        note(e);
      }
    }
    const menu = d.Menu.buildFromTemplate(template);
    const win = typeof wc.getOwnerBrowserWindow === 'function' ? wc.getOwnerBrowserWindow() : null;
    // DH1029D16-ZAX06: меню у фокуса/каретки (Shift+F10), не у указателя;
    // координаты события клампятся в контент окна.
    const popupOpts = win ? { window: win } : {};
    const px =
      params && typeof params.x === 'number' && Number.isFinite(params.x) ? params.x : null;
    const py =
      params && typeof params.y === 'number' && Number.isFinite(params.y) ? params.y : null;
    if (px !== null && py !== null) {
      let maxX = px;
      let maxY = py;
      try {
        const size = win && typeof win.getContentSize === 'function' ? win.getContentSize() : null;
        if (Array.isArray(size) && size[0] > 0 && size[1] > 0) {
          maxX = size[0] - 1;
          maxY = size[1] - 1;
        }
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* размер недоступен — координаты как есть */
      }
      popupOpts.x = Math.max(0, Math.min(maxX, Math.round(px)));
      popupOpts.y = Math.max(0, Math.min(maxY, Math.round(py)));
    }
    menu.popup(popupOpts);
    return true;
  } catch (e) {
    note(e);
    return false;
  }
}

// Счётчик совпадений — обратно в панель поиска; только числа,
// текст запроса в executeJavaScript не попадает.
function reportFound(wc, kind, result, deps) {
  const noteRawZLV = deps ? safeReadZLV(deps, 'note', null) : null;
  const note = typeof noteRawZLV === 'function' ? noteRawZLV : () => {};
  if (!wc || (kind !== 'local-main' && kind !== 'local-settings')) return false;
  // DH1029D16-ZAX03: только результат последнего запроса этого окна.
  // Ф31-ZLV08: снимок result безопасным чтением, id только конечный.
  const ridRawZLV = result ? safeReadZLV(result, 'requestId', null) : null;
  const resultRequestId =
    typeof ridRawZLV === 'number' && Number.isFinite(ridRawZLV) ? ridRawZLV : null;
  if (resultRequestId === null || lastFindRequestId230.get(wc) !== resultRequestId) return false;
  try {
    const totalRaw = Number(result ? safeReadZLV(result, 'matches', null) : null);
    const total = Number.isFinite(totalRaw) ? Math.max(0, Math.floor(totalRaw)) : 0;
    const activeRaw = Number(result ? safeReadZLV(result, 'activeMatchOrdinal', null) : null);
    const active = Math.min(
      total,
      Number.isFinite(activeRaw) ? Math.max(0, Math.floor(activeRaw)) : 0,
    ); /* DH2124D16-ZIZ06 счётчик не врёт: active не больше total, неконечные числа — 0 */
    const r = wc.executeJavaScript(
      'window.__blitzFindResult && window.__blitzFindResult(' +
        active +
        ',' +
        total +
        ',' +
        resultRequestId +
        ')',
    );
    if (r && typeof r.catch === 'function') r.catch((e) => note(e));
    return true;
  } catch (e) {
    note(e);
    return false;
  }
}

module.exports = {
  keyAction,
  contextMenuTemplate,
  isSafeCopyLink,
  handleFind,
  handleInput,
  popupContextMenu,
  reportFound,
  refreshWindow,
  printWithResult, // DH1534-JF01
  printPage, // П24V-1292
  FIND_MAX_CHARS,
  capFindText230,
};
