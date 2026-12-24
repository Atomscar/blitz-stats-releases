// Blitz Stats — горячие клавиши виджета (Electron globalShortcut,
// ПХОТ229: Command на Windows/Linux — платформенный отказ; дубль id и

const DEFAULT_ACCELERATOR = 'CommandOrControl+Shift+B';
// Пакет 4б (п.17): смена вида виджета без мыши. DH1519-JC01:
// Ctrl+Alt+V — ряд ввода AltGr, дефолт Ctrl+Shift+V.
const DEFAULT_VIEW_ACCELERATOR = 'CommandOrControl+Shift+V';

// Канонические модификаторы Electron и их синонимы (ключи — нижний регистр:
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
const MODIFIER_ORDER = ['CommandOrControl', 'Command', 'Alt', 'AltGr', 'Shift', 'Super'];
const STRONG_MODIFIERS = ['CommandOrControl', 'Command', 'Super', 'AltGr'];

// Именованные клавиши: синоним (нижний регистр) -> каноническая форма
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
  underscore: '_', // П28NF28-NF08: IntlRo/OEM_102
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
const PUNCTUATION_KEYS = [',', '.', '/', ';', "'", '[', ']', '`', '-', '=', '\\', '_']; // П28NF28-NF08

function canonicalKey(part) {
  if (/^[a-z0-9]$/i.test(part)) return part.toUpperCase();
  if (/^f(?:[1-9]|1[0-9]|2[0-4])$/i.test(part)) return part.toUpperCase();
  if (/^num[0-9]$/i.test(part)) return part.toLowerCase();
  if (PUNCTUATION_KEYS.indexOf(part) !== -1) return part;
  // DE-230: constructor/__proto__ — не значения из Object.prototype.
  const lower = part.toLowerCase();
  return Object.hasOwn(KEY_ALIASES, lower) ? KEY_ALIASES[lower] : null;
}

// Каноническая форма: модификаторы дедуплицированы и отсортированы,
function normalizeAccelerator(acc) {
  if (typeof acc !== 'string') return '';
  if (acc.length > 512) acc = acc.slice(0, 512); // HP12-230: кап эха
  const parts = acc
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return '';
  const key = canonicalKey(parts[parts.length - 1]) || parts[parts.length - 1];
  const mods = [];
  const unknown = [];
  parts.slice(0, -1).forEach((p) => {
    const lower = p.toLowerCase();
    const m = Object.hasOwn(MODIFIER_ALIASES, lower) ? MODIFIER_ALIASES[lower] : null;
    if (m) {
      if (mods.indexOf(m) === -1) mods.push(m);
    } else if (unknown.indexOf(p) === -1) {
      unknown.push(p);
    }
  });
  mods.sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
  return unknown.concat(mods, [key]).join('+');
}

// ПDH0759-WD03: физический ключ комбинации — AltGr на Windows равен
// Ctrl+Alt, поэтому дедуп загрузки/импорта и регистрация обязаны
// сравнивать этот ключ, а не точную строку акселератора.
function physicalAcceleratorKey(acc, platform) {
  const n = normalizeAccelerator(acc);
  if (!n) return '';
  // П28MF28-MF04: на darwin Super и CommandOrControl — та же клавиша
  // Command, физический ключ сворачивает все три в Command (дубль
  // Command+Super / CommandOrControl+Super не живёт отдельной строкой);
  // на win32 AltGr равен Ctrl+Alt, дубль Ctrl внутри сворачивает
  // normalizeAccelerator. Без платформы — прежнее поведение (win-цель).
  if (platform === 'darwin')
    return normalizeAccelerator(n.replace(/(^|\+)(?:Super|CommandOrControl)(?=\+)/g, '$1Command'));
  // Ф31-ZLV06: на linux AltGr — отдельный модификатор, не Ctrl+Alt;
  // слияние только win32 и без платформы (win-цель, прежнее поведение).
  if (platform === 'linux') return n;
  return normalizeAccelerator(n.replace(/(^|\+)AltGr(?=\+)/, '$1CommandOrControl+Alt'));
}

// Человекочитаемый вид комбинации для UI: 'CommandOrControl+Shift+B'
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
    .map(
      (p) =>
        (Object.hasOwn(DISPLAY_MODIFIERS, p) ? DISPLAY_MODIFIERS[p] : null) ||
        (Object.hasOwn(DISPLAY_KEYS, p) ? DISPLAY_KEYS[p] : null) ||
        // JW02-230: подпись — не сырой ввод: ESC/bidi/control из
        // неизвестной части не эхоятся в UI/лог (log injection).
        p.replace(/^num([0-9])$/, 'Num $1').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '?'),
    )
    .join(' + ');
}

function noteSwallowed(e) {
  // ПDH2254D16-ZJZ01 бросающий hook не роняет обработчик
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_hookErr) {
    return undefined;
  }
  return undefined;
}
function platformOf(platform) {
  if (typeof platform === 'string' && platform) return platform;
  try {
    // HP09-230: бросающий геттер platform — текущая платформа.
    if (platform && typeof platform === 'object' && typeof platform.platform === 'string')
      return platform.platform;
  } catch (_e) {
    noteSwallowed(_e); // ПDH2254D16-ZJZ01
  }
  return typeof process !== 'undefined' && process.platform ? process.platform : '';
}

// Честная валидация с причиной для UI (не молчаливый отказ).
function validateAccelerator(acc, platform) {
  // HP12-230: огромный акселератор — короткий отказ без эха мегабайта.
  if (typeof acc === 'string' && acc.length > 128)
    return {
      ok: false,
      accelerator: acc.slice(0, 128),
      reason: 'invalid',
      message:
        'Комбинация слишком длинная — нужна клавиша с Ctrl: из букв с Ctrl+Shift разрешены только Ctrl+Shift+B, Ctrl+Shift+V и Ctrl+Shift+Q (переставляются между действиями), также F13–F24 и медиа-клавиши без Ctrl',
    };
  const n = normalizeAccelerator(acc);
  if (!n) {
    return {
      ok: false,
      accelerator: '',
      reason: 'invalid',
      message:
        'Комбинация пустая — нажмите клавиши: из букв с Ctrl+Shift разрешены только Ctrl+Shift+B, Ctrl+Shift+V и Ctrl+Shift+Q (переставляются между действиями), также F13–F24 и медиа-клавиши без Ctrl',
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
        ' не поддерживается — нужна клавиша с Ctrl: из букв с Ctrl+Shift разрешены только Ctrl+Shift+B, Ctrl+Shift+V и Ctrl+Shift+Q (переставляются между действиями), также F13–F24 и медиа-клавиши без Ctrl',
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
        ' не работает — используйте Ctrl: из букв с Ctrl+Shift разрешены только Ctrl+Shift+B, Ctrl+Shift+V и Ctrl+Shift+Q (переставляются между действиями), также F13–F24 и медиа-клавиши без Ctrl',
    };
  }
  // ПZ7-230: глобальная клавиша не крадёт системные/редакторские сочетания:
  const onlyCtrl =
    mods.length === 1 &&
    (mods[0] === 'CommandOrControl' || (plat === 'darwin' && mods[0] === 'Command')); // ПDH2254D16-ZJZ06 darwin Command — та же физическая клавиша, резерв не обходится написанием
  // AU01/AU02: Ctrl+Tab/Space/цифры/запятая/Backspace/Delete/стрелки/
  // DE-230: все Ctrl+буква (B/I/U/E/J/M/Q/G — редактор/браузер) и цифры.
  const reservedCtrl = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('').concat([
    'Tab',
    'Space',
    ',',
    'Backspace',
    'Delete',
    'Left',
    'Right',
    'Up', // П27FB-VS04: Ctrl+Up/Down — абзацы редактора, как Left/Right слова
    'Down',
    'PageUp',
    'PageDown',
    '-',
    '=',
    'Plus', // EF04-230: Ctrl+Plus — зум браузера/редактора
    // FM01-230: Ctrl+Esc (Пуск), Ctrl+F4 (закрыть вкладку/окно),
    'Escape',
    'F2', // Закладка редакторов — глобально не красть
    'F3', // Следующее вхождение поиска редакторов и браузеров
    'F4',
    'F6', // Панели/фокус редакторов и браузеров
    'F7',
    'F8',
    'F9',
    'F12', // JW01-230: Ctrl+F12 — devtools/отладка в браузерах и IDE
    'F10',
    'F11', // DH1006D16-ZAN03 Ctrl+F10 меню, Ctrl+F11 полный экран — не красть глобально
    '.',
    '/',
    'numadd',
    'numsub', // IV11: emoji-панель/комментарий/зум numpad
    'nummult',
    'numdiv',
    'numdec' /* DH1806D16-ZGE02 весь нумпад-ряд как numadd/numsub */,
    'Home',
    'End',
    'Insert',
    'Enter',
    // П25CZ-RD01: редакторские/браузерные сочетания с одним Ctrl —
    // F5 (жёсткая перезагрузка), обратная кавычка (терминал), скобки,
    // точка с запятой, апостроф и обратная косая черта (вся пунктуация).
    'F5',
    '`',
    '[',
    ']',
    ';',
    "'",
    '\\',
    '_', // П28NF28-NF08: Ctrl+_ — отмена в редакторах; Ctrl+Shift+_ свободна
    'num0',
    'num1',
    'num2',
    'num3',
    'num4',
    'num5',
    'num6',
    'num7',
    'num8',
    'num9', // ПDH0804D16-YF03 Ctrl+num0 масштаб, Ctrl+num1..8 вкладки браузера
  ]);
  // DE-230: Windows-сочетания Win+… (Game Bar, snap, буфер, панель
  const reservedSuper =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' /* П23BR-GF05: Win+B/J/Y тоже системные — весь алфавит */
      .split('')
      .concat([
        'Tab',
        'Space',
        'Left',
        'Right',
        'Up',
        'Down',
        'Home',
        'PrintScreen',
        'Pause',
        'Escape',
        ',',
        '.',
        ';',
        '+',
        'Plus', // EF04-230: Win+Plus — лупа Windows (Magnifier)
        '=', // DH0624-VH01: Win+= — та же лупа, что Win+Plus
        'numadd', // DH0624-VH01: Win+Num+ — зум лупы с нумпада
        'numsub', // DH0624-VH01: Win+Num- — зум лупы с нумпада
        '-',
        '/',
        'Enter', // HP06-230: Win+Enter — Narrator
        'F1', // HP06-230: Win+F1 — справка Windows
        'F4', // П23BP234: Win+Ctrl+F4 закрывает виртуальный рабочий стол Windows при любом составе модификаторов (QC 12:54)
      ]);
  // GI06: Alt/AltGr+Tab/Escape — переключатель окон при любом модификаторе.
  const altSystem =
    (mods.includes('Alt') || mods.includes('AltGr')) &&
    // JW01-230: Alt+F4 закрывает окно и с Ctrl/Shift в придачу.
    ['Tab', 'Escape', 'F4', 'Space', 'Enter'].includes(
      key,
    ); /* DH1006D16-ZAN02 Alt+Space/Enter системны и с Ctrl */
  // Ф31-ZLV06: AltGr равен Ctrl+Alt только не на linux.
  const altGrAsCtrlAltZLV = mods.includes('AltGr') && plat !== 'linux';
  const ctrlAltDel =
    (((mods.includes('CommandOrControl') || (plat === 'darwin' && mods.includes('Command'))) &&
      mods.includes('Alt')) ||
      altGrAsCtrlAltZLV) && // ПDH2254D16-ZJZ06
    key === 'Delete';
  // Ctrl+Alt+стрелки — поворот экрана Intel,
  // Ctrl+Alt+End/Home — RDP (аналог Ctrl+Alt+Del/панель подключения);
  // AltGr физически тот же Ctrl+Alt, Pause уже systemKey выше.
  const ctrlAltNamed =
    (((mods.includes('CommandOrControl') || (plat === 'darwin' && mods.includes('Command'))) &&
      mods.includes('Alt')) ||
      altGrAsCtrlAltZLV) && // ПDH2254D16-ZJZ06; Ф31-ZLV06 linux AltGr+Shift+F5 не VT
    (['Up', 'Down', 'Left', 'Right', 'End', 'Home'].includes(key) ||
      (plat === 'linux' && ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'Backspace'].includes(key))); // ПDH2254D16-ZJZ07 linux VT-переключение и Ctrl+Alt+Backspace зарезервированы
  // DH1519-JC01: AltGr и Ctrl+Alt с буквой/цифрой/пунктуацией — ряд
  // ввода символов европейских раскладок, глобальная клавиша крала бы
  // ввод везде. F-клавиши и именованные клавиши не затронуты.
  // П28KM28-KR03 (отменяет П25CC-OM06): Ctrl+Alt+Shift физически та же
  // комбинация, что AltGr+Shift (четвёртый уровень раскладок) —
  // валидация согласована с physicalAcceleratorKey, обе reserved.
  const altGrRow =
    (mods.includes('AltGr') ||
      ((mods.includes('CommandOrControl') || (plat === 'darwin' && mods.includes('Command'))) &&
        mods.includes('Alt'))) && // ПDH2254D16-ZJZ06
    (/^[A-Z0-9]$/.test(key) || PUNCTUATION_KEYS.includes(key) || key === 'Plus');
  if (altGrRow) {
    return {
      ok: false,
      accelerator: n,
      reason: 'reserved',
      message:
        'Комбинация ' +
        formatAccelerator(n) +
        ' совпадает с рядом ввода AltGr (Ctrl+Alt) — на европейских раскладках так вводятся символы, глобальная клавиша сломала бы ввод везде. Выберите: из букв с Ctrl+Shift разрешены только Ctrl+Shift+B, Ctrl+Shift+V и Ctrl+Shift+Q (переставляются между действиями), также F13–F24 и медиа-клавиши без Ctrl',
    };
  }
  // AU03: системные сочетания не перестают быть системными от лишнего
  const ctrlShift =
    mods.length === 2 &&
    (mods[0] === 'CommandOrControl' || (plat === 'darwin' && mods[0] === 'Command')) &&
    mods[1] === 'Shift'; // ПDH2254D16-ZJZ06 Command+Shift+3/4/5/T — скриншоты/вкладка macOS
  // П24BC-MH02: системные клавиши (скриншот/пауза/справка/индикаторы)
  // зарезервированы с любыми модификаторами — глобальный хоткей крал
  // бы их у всех программ.
  const systemKey = ['PrintScreen', 'Pause', 'ScrollLock', 'CapsLock', 'NumLock', 'F1'].includes(
    key,
  );
  if (
    systemKey ||
    (onlyCtrl && reservedCtrl.includes(key)) ||
    // GI06/FM02/EF05: Win-сочетание системно и с Shift/Alt/Ctrl.
    (mods.includes('Super') && reservedSuper.includes(key)) ||
    altSystem ||
    ctrlAltDel ||
    ctrlAltNamed || // ПDH0804D16-YF02
    // FM02-230: Ctrl+Shift+Tab — предыдущая вкладка; Ctrl+Shift+Plus/=
    // HP07-230: Ctrl+Shift+Home/End/Insert/Enter — редакторские.
    (ctrlShift &&
      // IV11: Ctrl+Shift+W/I/C — закрыть окно/devtools/копирование терминала.
      [
        'Escape',
        'T',
        'N',
        'W',
        'I',
        'C',
        // ПDH0759-WD02 (фронты FL/FN): Ctrl+Shift+P/O/H/D — приватное
        // окно, закладки, история и закладки всех вкладок браузера;
        // глобальная клавиша крала бы их везде, как T/N/W выше.
        'P',
        'O',
        'H',
        'D',
        // П27HC-XQ04: Ctrl+Shift+R/F/A — жёсткая перезагрузка, поиск
        // по файлам в редакторах, поиск вкладок браузера.
        'R',
        'F',
        'A',
        // П27IQ-ZI05: Ctrl+Shift+S/Z/K/E — «сохранить как», повтор отмены,
        // ссылка/поиск и файлы в редакторах/IDE; тот же резерв, что P/O/H/D.
        'S',
        'Z',
        'K',
        'E',
        // П28MJ28-MJ02: Ctrl+Shift+G/M — найти предыдущее и адаптивная
        // вёрстка/микрофон, Ctrl+Shift+цифры — заголовки/вкладки/макросы
        // редакторов; тот же резерв, что S/Z/K/E. Дефолты B/V/Q целы.
        'G',
        'M',
        'X', // ПDH0804D16-YF03 расширения VS Code
        'L', // ПDH0804D16-YF03 список Word
        'U', // Ф31-ZLV04 Ctrl+Shift+U — ввод Unicode GTK
        'Y', // Ф31-ZLV04 Ctrl+Shift+Y — повтор в редакторах
        '0',
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        // JW01-230: J — консоль devtools; Left/Right/PageUp/PageDown/
        // Backspace/Space — редакторские/вкладочные (выделение слова,
        // перенос вкладки, удаление слова, подсказка параметров).
        // Ctrl+Shift+Space этим отменяет прежнее AU01-разрешение.
        'J',
        'Left',
        'Right',
        'Up', // П27FB-VS04: Ctrl+Shift+Up/Down — выделение абзаца
        'Down',
        'PageUp',
        'PageDown',
        'Backspace',
        'Space',
        'Delete',
        'Tab',
        'Plus',
        '=',
        'Home',
        'End',
        'Insert',
        'Enter',
        // П26DJ-RX02: та же пунктуация и F-клавиши, что у одного Ctrl
        // (RD01): Ctrl+Shift+F5/F12/`/[/-/… — браузер/терминал/вкладки.
        'F2',
        'F3',
        'F4',
        'F5',
        'F6', // Каретка/поля/обновление связей редакторов
        'F7',
        'F8', // Следующая ошибка/точка останова редакторов и IDE
        'F9',
        'F10',
        'F11', // DH1006D16-ZAN03 sweep: Shift не отменяет класс меню/полного экрана
        'F12',
        '`',
        '[',
        ']',
        ';',
        "'",
        '\\',
        ',',
        '.',
        '/',
        '-',
        '_' /* DH2124D16-ZIZ01 та же физическая клавиша, что Ctrl+Shift+- */,
        'numadd',
        'numsub',
        'nummult',
        'numdiv',
        'numdec' /* DH1806D16-ZGE02 */,
        'num0',
        'num1',
        'num2',
        'num3',
        'num4',
        'num5',
        'num6',
        'num7',
        'num8',
        'num9', // ПDH0804D16-YF03 нумпад-цифры как верхний ряд
      ].includes(key)) ||
    // Ф31-ZLV05: darwin Command+Shift+Q — выход из системы macOS
    // (CommandOrControl на darwin та же клавиша Command); win32 Q — дефолт выхода цел.
    (plat === 'darwin' && ctrlShift && key === 'Q') ||
    // IV12-230 + П28MF28-MF04: физически дублированные модификаторы:
    // Alt+AltGr везде; win32 AltGr уже равен Ctrl+Alt, поэтому
    // CommandOrControl+AltGr — второй Ctrl в одной комбинации;
    // darwin Super — та же клавиша Command, пары с Command и с
    // CommandOrControl (на darwin это Command) дублируют её.
    (mods.includes('Alt') && mods.includes('AltGr')) ||
    (plat === 'win32' && mods.includes('CommandOrControl') && mods.includes('AltGr')) ||
    (plat === 'darwin' && mods.includes('Command') && mods.includes('CommandOrControl')) ||
    (plat === 'darwin' &&
      mods.includes('Super') &&
      (mods.includes('Command') || mods.includes('CommandOrControl')))
  ) {
    return {
      ok: false,
      accelerator: n,
      reason: 'reserved',
      message:
        'Комбинация ' +
        formatAccelerator(n) +
        // П23HK234 (QC 04:09): подсказка не зацикливает — при уже
        // нажатом Shift не советует добавить Shift; честно называет
        // весь разрешённый набор букв: только три дефолта, остальные
        // буквы с Ctrl+Shift зарезервированы поименно выше.
        ' зарезервирована системой и другими программами (копирование, вставка, блокировка экрана и т.п.) — глобальная клавиша сломала бы её везде. Из букв с Ctrl+Shift разрешены только Ctrl+Shift+B, Ctrl+Shift+V и Ctrl+Shift+Q (их можно переставить между действиями); также доступны F13–F24 и медиа-клавиши без Ctrl',
    };
  }
  // AU04: медиа/громкость без модификаторов не перехватывают ввод и
  const mediaKeys = [
    'MediaPlayPause',
    'MediaNextTrack',
    'MediaPreviousTrack',
    'MediaStop',
    'VolumeUp',
    'VolumeDown',
    'VolumeMute',
  ];
  // DE-230: Shift/Alt+медиа ввод не перехватывает — тоже разрешено.
  if (mediaKeys.includes(key) && mods.every((m) => m === 'Shift' || m === 'Alt')) {
    return { ok: true, accelerator: n };
  }
  /* DH2124D16-ZIZ08 медиа с сильным модификатором (Ctrl/Win/AltGr/Cmd) глобально не крадётся: исключение AU04 было для голой/Shift/Alt медиа, а не для перехвата громкости у всех программ */
  if (mediaKeys.includes(key)) {
    return {
      ok: false,
      accelerator: n,
      reason: 'reserved',
      message:
        'Комбинация ' +
        formatAccelerator(n) +
        ' с медиа-клавишей и Ctrl/Win глобально перехватывала бы громкость и воспроизведение у всех программ — используйте медиа-клавишу без Ctrl/Win или одну из разрешённых букв Ctrl+Shift+B, Ctrl+Shift+V, Ctrl+Shift+Q',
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

function isValidAccelerator(acc, platform) {
  return validateAccelerator(acc, platform).ok;
}

// Захват из KeyboardEvent — hotkeys-capture.js (ratchet ≤600).
const { acceleratorFromKeyEvent } = require('./hotkeys-capture.js').createHotkeyCapture({
  normalizeAccelerator,
  validateAccelerator,
  formatAccelerator,
  platformOf,
});

// Регистрация — hotkeys-register.js (ratchet ≤600).
const { registerHotkeys, unregisterHotkeys, unregisterAllHotkeys, defaultHotkeyDefs } =
  require('./hotkeys-register.js').createHotkeyRegister({
    normalizeAccelerator,
    validateAccelerator,
    formatAccelerator,
    physicalAcceleratorKey,
    DEFAULT_ACCELERATOR,
    DEFAULT_VIEW_ACCELERATOR,
  });

module.exports = {
  DEFAULT_ACCELERATOR: DEFAULT_ACCELERATOR,
  DEFAULT_VIEW_ACCELERATOR: DEFAULT_VIEW_ACCELERATOR,
  normalizeAccelerator: normalizeAccelerator,
  physicalAcceleratorKey: physicalAcceleratorKey,
  formatAccelerator: formatAccelerator,
  validateAccelerator: validateAccelerator,
  isValidAccelerator: isValidAccelerator,
  acceleratorFromKeyEvent: acceleratorFromKeyEvent,
  registerHotkeys: registerHotkeys,
  unregisterHotkeys: unregisterHotkeys,
  unregisterAllHotkeys: unregisterAllHotkeys,
  defaultHotkeyDefs: defaultHotkeyDefs,
};
