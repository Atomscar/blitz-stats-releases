// Blitz Stats 2.2.8, пакет ПД: подтверждения разрушительных действий
// и сброс настроек виджета.
//
// Жалоба 12 Dec 2026 08:27 CET: «Сбросить сессию» в виджете сбросила
// сессию сразу, без подтверждения. Двухшаговые «Точно сбросить?»
// (вкладка сессии, меню виджета, удаление профиля) не называли потерю
// и срабатывали вторым случайным кликом по той же точке; остальные
// разрушительные действия (деактивация, смена аккаунта, очистка ленты,
// импорт с перезаписью и т.д.) подтверждения не имели вовсе.
//
// Этот модуль — единый чистый слой main+renderer:
//  - CONFIRMATIONS: каждое разрушительное действие с текстом потери
//    («что будет потеряно») и нетронутого («что не тронуто»);
//  - createConfirmGate: подтверждение нельзя запомнить молча —
//    каждый ask() требует свежего явного ответа, токен одноразовый,
//    второй ответ по тому же токену игнорируется;
//  - WIDGET_DEFAULTS: дефолты настроек виджета = свежий store
//    (main.js собирает начальный store из этих же значений, второго
//    списка дефолтов в коде нет);
//  - resetWidgetSettings: сброс только виджетных настроек и
//    виджетных полей store; аккаунт, сессия, лицензия, ключ и
//    остальные настройки приложения не трогаются поименно.
// Опасная кнопка НЕ под Enter: фокус по умолчанию на «Отмена»
// (DEFAULT_FOCUS), Enter без явного перехода на опасную кнопку
// означает отмену. Esc и клик мимо — тоже отмена.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pd228 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const DEFAULT_FOCUS = 'cancel'; // Enter по умолчанию = «Отмена»
  const CANCEL_LABEL = 'Отмена';

  // Тексты: title — действие, loss — что именно будет потеряно,
  // kept — что не тронуто, confirm — подпись опасной кнопки
  // (называет действие, а не «Да»/«ОК»).
  const CONFIRMATIONS = {
    'reset-session': {
      title: 'Сбросить сессию?',
      loss: 'Будут потеряны: бои, победы и урон текущей сессии, история боёв сессии, последний бой и его разбор, танки сессии начнут отсчёт заново.',
      kept: 'Не тронуты: карьера, аккаунт, снимки по дням, настройки и лицензия.',
      confirm: 'Сбросить сессию',
    },
    'reset-widget-settings': {
      title: 'Сбросить настройки виджета?',
      loss: 'Все настройки виджета вернутся к значениям по умолчанию: вид «Основной», строки и раскладка, размер 100%, непрозрачность фона и цифр, акцент, фон, позиция, виды для листания, автовид и пульс, горячие клавиши виджета. Мои наборы настроек виджета будут удалены.',
      kept: 'Не тронуты: аккаунт, сессия, лицензия, ключ и остальные настройки приложения.',
      confirm: 'Сбросить настройки виджета',
    },
    'reset-widget-position': {
      title: 'Вернуть виджет на место?',
      loss: 'Виджет переместится в правый верхний угол экрана; запомненная позиция будет заменена.',
      kept: 'Не тронуты: вид, размер и все остальные настройки виджета.',
      confirm: 'Вернуть на место',
    },
    'clear-account': {
      title: 'Сменить аккаунт?',
      loss: 'Текущий аккаунт будет отключён: сессия, отслеживание танков и парная сессия начнут отсчёт заново для нового аккаунта.',
      kept: 'Не тронуты: ключ, лицензия, настройки и сохранённая история прежнего аккаунта.',
      confirm: 'Сменить аккаунт',
    },
    'switch-account': {
      title: 'Переключиться на другой аккаунт?',
      loss: 'Сессия, отслеживание танков и парная сессия текущего аккаунта будут сброшены; статистика покажется для выбранного аккаунта.',
      kept: 'Не тронуты: ключ, лицензия, настройки и сохранённая история обоих аккаунтов.',
      confirm: 'Переключиться',
    },
    'change-api-key': {
      title: 'Заменить ключ?',
      loss: 'Если ключ другой или поле пустое: текущий аккаунт, сессия, история боёв и снимки будут сброшены, вход через Wargaming отключится. Игрока нужно будет найти заново.',
      kept: 'Не тронуты: лицензия и остальные настройки приложения. Тот же ключ ничего не сбросит.',
      confirm: 'Сохранить ключ',
    },
    'deactivate-license': {
      title: 'Деактивировать лицензию?',
      loss: 'Ключ будет убран с этого ПК, приложение вернётся в пробный режим. Деактивация тратит один бесплатный сброс привязки.',
      kept: 'Не тронуты: аккаунт, сессия, статистика и настройки.',
      confirm: 'Деактивировать',
    },
    'delete-all-data': {
      title: 'Удалить все данные приложения?',
      loss: 'Будут удалены настройки, ключи, лицензия, история боёв, сессия, логи, очереди отчётов и кэши на этом ПК. Приложение закроется; восстановить данные нельзя.',
      kept: 'Не тронуты: сама программа и её ярлыки — её можно запустить заново с чистого листа.',
      confirm: 'Удалить всё',
    },
    'wg-logout': {
      title: 'Выйти из входа через Wargaming?',
      loss: 'Токен входа будет удалён с этого ПК и на сервере, текущий аккаунт отключится, отслеживание и парная сессия сбросятся. История, сессия, снимки и цели прежнего аккаунта будут очищены.',
      kept: 'Не тронуты: ключ, лицензия и настройки.',
      confirm: 'Выйти',
    },
    'clear-replays': {
      title: 'Очистить ленту реплеев?',
      loss: 'Все записи ленты реплеев в приложении будут удалены.',
      kept: 'Не тронуты: сами файлы реплеев на диске, аккаунт, сессия и статистика.',
      confirm: 'Очистить ленту',
    },
    'delete-goal': {
      title: 'Удалить цель?',
      loss: 'Цель будет удалена вместе с её прогрессом.',
      kept: 'Не тронуты: остальные цели, сессия и статистика.',
      confirm: 'Удалить цель',
    },
    'duo-reset': {
      title: 'Сбросить парную сессию?',
      loss: 'Отсчёт парной сессии начнётся заново с текущего момента; накопленные бои и урон обоих игроков в этой сессии будут потеряны.',
      kept: 'Не тронуты: напарник, обычная сессия и карьера.',
      confirm: 'Сбросить парную сессию',
    },
    'duo-stop': {
      title: 'Остановить парную сессию?',
      loss: 'Парная сессия и её накопленный отсчёт будут удалены.',
      kept: 'Не тронуты: обычная сессия, карьера и аккаунт.',
      confirm: 'Остановить',
    },
    'apply-widget-preset': {
      title: 'Применить готовый набор?',
      loss: 'Текущие вид, масштаб и строки виджета будут заменены набором. Несохранённая раскладка будет потеряна.',
      kept: 'Не тронуты: мои наборы настроек, позиция виджета и остальные настройки.',
      confirm: 'Применить набор',
    },
    'apply-widget-profile': {
      title: 'Применить мой набор?',
      loss: 'Текущие вид, масштаб и строки виджета будут заменены этим набором. Несохранённая раскладка будет потеряна.',
      kept: 'Не тронуты: сами наборы, позиция виджета и остальные настройки.',
      confirm: 'Применить набор',
    },
    'update-widget-profile': {
      title: 'Обновить набор текущей раскладкой?',
      loss: 'Сохранённая раскладка этого набора будет перезаписана текущей; прежняя версия набора будет потеряна.',
      kept: 'Не тронуты: остальные наборы и текущие настройки виджета.',
      confirm: 'Перезаписать набор',
    },
    'delete-widget-profile': {
      title: 'Удалить мой набор?',
      loss: 'Набор настроек виджета будет удалён без возможности восстановления.',
      kept: 'Не тронуты: текущие настройки виджета и остальные наборы.',
      confirm: 'Удалить набор',
    },
    'import-widget-layout': {
      title: 'Импортировать раскладку виджета?',
      loss: 'Текущие вид, масштаб, строки и остальные настройки раскладки будут заменены импортируемыми.',
      kept: 'Не тронуты: мои наборы настроек, аккаунт, сессия и лицензия.',
      confirm: 'Импортировать',
    },
    'import-settings': {
      title: 'Импортировать настройки?',
      loss: 'Настройки из файла заменят текущие настройки приложения и раскладку виджета.',
      kept: 'Не тронуты: ключи, лицензия, аккаунт, сессия и статистика. Файл ключей не содержит.',
      confirm: 'Импортировать настройки',
    },
    'import-stats': {
      title: 'Импортировать пакет данных?',
      loss: 'Данные из файла заменят текущие: карьеру, топ танков, историю боёв, цели, вотчлист и ленту реплеев, если они есть в файле.',
      kept: 'Не тронуты: ключ, лицензия и настройки. Снимки по дням сливаются с историей, а не заменяют её.',
      confirm: 'Импортировать данные',
    },
    'import-license': {
      title: 'Восстановить лицензию из копии?',
      loss: 'Текущая активация на этом ПК будет заменена лицензией из файла резервной копии.',
      kept: 'Не тронуты: аккаунт, сессия, статистика и настройки.',
      confirm: 'Восстановить лицензию',
    },
    'repair-integrity': {
      title: 'Восстановить повреждённые файлы?',
      loss: 'Повреждённые и недостающие файлы приложения будут докачаны и перезаписаны.',
      kept: 'Не тронуты: аккаунт, сессия, статистика, настройки и лицензия.',
      confirm: 'Восстановить файлы',
    },
    'apply-staged-repair': {
      title: 'Перезапустить и применить восстановление?',
      loss: 'Приложение сейчас закроется и перезапустится; подготовленные файлы заменят текущие.',
      kept: 'Не тронуты: аккаунт, сессия, статистика, настройки и лицензия.',
      confirm: 'Перезапустить',
    },
    'install-update': {
      title: 'Установить обновление?',
      loss: 'Обновление будет скачано, приложение закроется и перезапустится уже новой версией.',
      kept: 'Не тронуты: аккаунт, сессия, статистика, настройки и лицензия.',
      confirm: 'Обновить сейчас',
    },
  };

  function confirmation(id, name) {
    if (!Object.hasOwn(CONFIRMATIONS, id)) return null;
    const base = CONFIRMATIONS[id];
    const out = {
      id: id,
      title: base.title,
      loss: base.loss,
      kept: base.kept,
      confirm: base.confirm,
      cancel: CANCEL_LABEL,
      defaultFocus: DEFAULT_FOCUS,
    };
    // ПBA-230: trim и обрезка по code point — пара суrogатов emoji не режется,
    // имя из одних пробелов не даёт пустых «   ».
    const cleanName = name == null ? '' : [...String(name).trim()].slice(0, 60).join('');
    if (cleanName) out.title = base.title.replace(/\?$/, ' «' + cleanName + '»?');
    return out;
  }

  // Одноразовые токены: подтверждение не запоминается молча и не
  // действует на следующее действие. Отмена ничего не выполняет.
  const CONFIRM_TOKEN_TTL_MS = 60 * 60 * 1000; // ПBA-230: брошенный диалог не живёт вечно
  function createConfirmGate() {
    let seq = 0;
    const pending = new Map();
    const prune = (now) => {
      for (const [token, rec] of pending) {
        if (now - rec.at > CONFIRM_TOKEN_TTL_MS) pending.delete(token);
      }
    };
    return {
      ask: (id) => {
        if (!Object.hasOwn(CONFIRMATIONS, id)) return null;
        prune(Date.now());
        // ПBA-230: новый ask того же id гасит прежний токен — два живых
        // подтверждения одного действия (двойное выполнение) невозможны.
        for (const [token, rec] of pending) if (rec.id === id) pending.delete(token);
        seq += 1;
        const token = 'pd-' + seq;
        pending.set(token, { id: id, at: Date.now() });
        return token;
      },
      resolve: (token, approved) => {
        prune(Date.now());
        if (!pending.has(token)) return { ok: false, approved: false, id: null };
        const id = pending.get(token).id;
        pending.delete(token);
        return { ok: true, approved: approved === true, id: id };
      },
      pendingCount: () => {
        prune(Date.now());
        return pending.size;
      },
    };
  }

  // Дефолты виджета = свежий store. main.js собирает начальный store
  // из widgetDefaults(); нормализация (строки/виды) добирает null
  // теми же значениями, что у свежего профиля.
  const WIDGET_DEFAULTS = {
    widgetSize: 'medium',
    widgetOpacity: 0.92,
    widgetStatsOpacity: 1,
    widgetStats: { winrate: true, damage: true, battles: true, survival: false },
    widgetFontSize: 'medium',
    widgetAccent: '',
    widgetPalette: '', // ПBA-230: реальная настройка палитры, сброс обязан её сбрасывать
    widgetBg: 'dark',
    widgetShowSession: true,
    widgetShowTank: true,
    widgetHotkey: 'CommandOrControl+Shift+B',
    widgetScale: 1,
    widgetLocked: false,
    widgetRows: null,
    widgetIcons: false,
    widgetTiltFree: false,
    widgetOnboarded: false,
    widgetAutoPhase: false,
    widgetDisplay: '',
    widgetContentProtection: false,
    widgetDocked: false,
    widgetClickThrough: false,
    widgetAutoShow: true,
    widgetAutoHide: true,
    widgetPulse: true,
    widgetAiAdvice: true,
    widgetTiltWarning: true,
    widgetAutoCompact: true,
    widgetHoverDim: false,
    widgetHoverDimLevel: 0.6,
    widgetSnapEdges: true,
    widgetViewHotkey: 'CommandOrControl+Alt+V',
    widgetViewsEnabled: null,
    widgetGoalShow: true,
    widgetSparkline: true,
    widgetFontFamily: 'default',
    widgetTextScale: 1,
    widgetCountUp: true,
    widgetProfiles: [],
    widgetColorThresholds: null,
  };
  // Виджетные поля вне settings: вид и позиция.
  const WIDGET_STORE_DEFAULTS = { widgetView: 'main', widgetPos: null, widgetPosByDisplay: {} };

  function clone(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
  }
  function widgetDefaults() {
    return clone(WIDGET_DEFAULTS);
  }
  function widgetStoreDefaults() {
    return clone(WIDGET_STORE_DEFAULTS);
  }

  // Чистый сброс: входной store не мутируется. Guard-флаги миграций
  // (dedupeMigrated228 и т.п.) не являются настройками пользователя и
  // сохраняются, чтобы одноразовые миграции не откатили дефолты.
  function resetWidgetSettings(store) {
    const next = clone(store && typeof store === 'object' && !Array.isArray(store) ? store : {});
    if (!next.settings || typeof next.settings !== 'object' || Array.isArray(next.settings)) {
      next.settings = {};
    }
    const defaults = widgetDefaults();
    const resetKeys = Object.keys(defaults);
    for (const k of resetKeys) next.settings[k] = defaults[k];
    const storeDefaults = widgetStoreDefaults();
    for (const k of Object.keys(storeDefaults)) next[k] = storeDefaults[k];
    return { store: next, resetKeys: resetKeys, resetStoreKeys: Object.keys(storeDefaults) };
  }

  // ПBA-230: экспорты заморожены — внешняя мутация не меняет будущие сбросы.
  const deepFreeze = (v) => {
    if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) deepFreeze(v[k]);
      Object.freeze(v);
    }
    return v;
  };
  deepFreeze(CONFIRMATIONS);
  deepFreeze(WIDGET_DEFAULTS);
  deepFreeze(WIDGET_STORE_DEFAULTS);
  return {
    CONFIRMATIONS: CONFIRMATIONS,
    confirmation: confirmation,
    createConfirmGate: createConfirmGate,
    DEFAULT_FOCUS: DEFAULT_FOCUS,
    CANCEL_LABEL: CANCEL_LABEL,
    WIDGET_DEFAULTS: WIDGET_DEFAULTS,
    WIDGET_STORE_DEFAULTS: WIDGET_STORE_DEFAULTS,
    widgetDefaults: widgetDefaults,
    widgetStoreDefaults: widgetStoreDefaults,
    resetWidgetSettings: resetWidgetSettings,
  };
});
