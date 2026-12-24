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
      loss: 'Все настройки виджета вернутся к значениям по умолчанию: вид «Основной», строки и раскладка, размер 100%, непрозрачность фона и цифр, акцент, фон, палитра и своя палитра, шрифт и масштаб текста, пороги цветов, цель, спарклайн и анимация цифр, позиция, виды для листания, автовид и пульс, иконки, tilt-free, авто-фаза, показ сессии и танка, горячие клавиши виджета, автопоказ при запуске игры и автоскрытие при выходе из игры, сквозной режим, блокировка перетаскивания, док, скрытие из захвата экрана, совет после боя, предупреждение о серии поражений, авто-компакт при запущенной игре, прилипание к краям экрана, выбранный монитор и позиция, размер и развёрнутость окна настроек виджета. Мои наборы настроек виджета будут удалены.',
      kept: 'Не тронуты: аккаунт, сессия, лицензия, ключ, остальные настройки приложения и пройденный онбординг виджета (подсказки заново не появятся).',
      confirm: 'Сбросить настройки виджета',
    },
    // П29RN29-RN01 сброс только главных настроек
    'reset-settings': {
      title: 'Сбросить настройки к значениям по умолчанию?',
      loss: 'К значениям по умолчанию вернутся: оформление (тема, схема, акцент, стиль, фон, режим для дальтоников, масштаб интерфейса), интервал обновления, уведомления и окно после боя, автодетект игры и автосессия, язык интерфейса (русский), озвучка и её скорость, конфетти, звуки и тихие часы, час автосброса сессии, поведение при закрытии и сворачивание в трей, откладывание обновления в игре и лимитное подключение, самодиагностика и OBS-оверлей, регион поиска, приглушение звука без звука (muted), число недавних боёв (100), период (все бои), режим (обычные бои), колонки таблицы техники и недавние ники; мгновенный попап по экрану результатов выключится.',
      kept: 'Не тронуты: ключи, лицензия, аккаунт, ник и регион аккаунта, сессия, история, цели и вотчлист, настройки виджета (у них отдельный сброс), согласия (возраст, отчёты, дампы, аналитика, ИИ), настройки ИИ (включение, провайдер, модель и локальный режим), автозапуск, бета-канал, аппаратное ускорение, Discord, папка реплеев и её вотчер, пройденный онбординг.',
      confirm: 'Сбросить настройки',
    },
    'reset-widget-position': {
      title: 'Вернуть виджет на место?',
      loss: 'Виджет переместится в правый верхний угол экрана; запомненная позиция будет заменена. Масштаб вернётся к 100%, сквозной режим, блокировка и док будут выключены.',
      kept: 'Не тронуты: вид и все остальные настройки виджета.', // DH1414-II03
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
      // DH1544-JL05: нейтрально до нажатия — пробный/бесплатный режим и
      // списание сброса зависят от триала и подтверждения сервера,
      // конкретика — в итоговом сообщении после деактивации.
      loss: 'Ключ будет убран с этого ПК, PRO отключится. Режим после деактивации и списание сброса привязки зависят от состояния пробного периода и подтверждения сервера — итог покажем после деактивации.',
      kept: 'Не тронуты: аккаунт, сессия, статистика и настройки.',
      confirm: 'Деактивировать',
    },
    'delete-all-data': {
      title: 'Удалить все данные приложения?',
      loss: 'Будут удалены настройки, ключи, лицензия, история боёв, сессия, логи, очереди отчётов и кэши на этом ПК. Привязка ключа (seat) и использованный триал на сервере удалением данных не сбрасываются: для переноса на другой ПК сначала нажмите «Деактивировать» на вкладке «Лицензия». Приложение закроется; восстановить данные нельзя.', // П28JQ KB03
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
      loss: 'Все записи ленты реплеев, архив и карантин реплеев в приложении будут удалены. Те же файлы можно будет импортировать заново.',
      kept: 'Не тронуты: сами файлы реплеев на диске, аккаунт, сессия и статистика.',
      confirm: 'Очистить ленту',
    },
    'delete-replay-entry': {
      title: 'Удалить запись боя из реплеев?',
      loss: 'Одна запись ленты реплеев и её запись в архиве будут удалены из приложения. Тот же файл можно будет импортировать заново.',
      kept: 'Не тронуты: сам файл реплея на диске и остальные записи.',
      confirm: 'Удалить запись',
    },
    'delete-battle-history-entry': {
      title: 'Удалить запись журнала боёв?',
      loss: 'Одна запись журнала боёв будет удалена.',
      kept: 'Не тронуты: остальные записи, сессия и статистика.',
      confirm: 'Удалить запись',
    },
    'delete-goal': {
      title: 'Удалить цель?',
      loss: 'Цель будет удалена вместе с её прогрессом.',
      kept: 'Не тронуты: остальные цели, сессия и статистика.',
      confirm: 'Удалить цель',
    },
    // ПY0624: мелкие удаления — тот же класс, что главные: одно
    // случайное нажатие не теряет запись/ключ без вопроса.
    'delete-watchlist-entry': {
      title: 'Удалить игрока из вотчлиста?',
      loss: 'Игрок будет удалён из вотчлиста; чтобы вернуть его, ник придётся найти и добавить заново.',
      kept: 'Не тронуты: остальные игроки вотчлиста, аккаунт, сессия и статистика.',
      confirm: 'Удалить из вотчлиста',
    },
    'delete-recent-nick': {
      title: 'Удалить ник из недавних?',
      loss: 'Ник будет удалён из списка недавних; чтобы вернуть его, игрока придётся найти заново поиском.',
      kept: 'Не тронуты: остальные недавние ники, аккаунт, сессия и статистика.',
      confirm: 'Удалить из недавних',
    },
    'clear-recent-nicks': {
      title: 'Очистить недавние ники?',
      loss: 'Все недавние ники будут удалены; чтобы вернуть их, игроков придётся найти заново поиском.',
      kept: 'Не тронуты: аккаунт, сессия, статистика, цели и вотчлист.',
      confirm: 'Очистить недавние',
    },
    'delete-analytics-key': {
      title: 'Удалить ключ аналитики?',
      loss: 'Ключ аналитики будет удалён с этого ПК и аналитика замолчит. Из приложения ключ не восстановить: если он нигде не сохранён, ввести его заново не получится.',
      kept: 'Не тронуты: аккаунт, сессия, статистика, лицензия и остальные ключи и настройки.',
      confirm: 'Удалить ключ аналитики',
    },
    'delete-ai-key': {
      title: 'Удалить ключ ИИ?',
      loss: 'Ключ ИИ будет удалён с этого ПК. Из приложения ключ не восстановить: если он нигде не сохранён, ввести его заново не получится. Отмена ничего не сохраняет, включая провайдера и переключатель ИИ.',
      kept: 'Не тронуты: аккаунт, сессия, статистика, лицензия и остальные ключи и настройки.',
      confirm: 'Удалить ключ ИИ',
    },
    'delete-gemini-key': {
      title: 'Удалить ключ Gemini?',
      loss: 'Ключ Gemini будет удалён с этого ПК. Из приложения ключ не восстановить: если он нигде не сохранён, ввести его заново не получится.',
      kept: 'Не тронуты: аккаунт, сессия, статистика, лицензия и остальные ключи и настройки.',
      confirm: 'Удалить ключ Gemini',
    },
    'reset-vehicle-columns': {
      title: 'Сбросить колонки техники к умолчанию?',
      loss: 'Настроенный набор колонок таблицы техники будет заменён набором по умолчанию.',
      kept: 'Не тронуты: статистика танков, сессия и остальные настройки.',
      confirm: 'Сбросить колонки',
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
      loss: 'Текущие вид, размер, масштаб и строки виджета, непрозрачность фона и цифр, акцент, палитра и своя палитра, фон, шрифт и размер текста, иконки, виды для листания, показ сессии и танка, цель, спарклайн, CountUp, пороги цветов и tilt-free будут заменены набором. Несохранённая раскладка будет потеряна.',
      kept: 'Не тронуты: мои наборы настроек, позиция виджета и остальные настройки.',
      confirm: 'Применить набор',
    },
    'apply-widget-profile': {
      title: 'Применить мой набор?',
      loss: 'Текущие вид, размер, масштаб и строки виджета, непрозрачность фона и цифр, акцент, палитра и своя палитра, фон, шрифт и размер текста, иконки, виды для листания, показ сессии и танка, цель, спарклайн, CountUp, пороги цветов и tilt-free будут заменены этим набором. Несохранённая раскладка будет потеряна.',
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
      loss: 'Настройки из файла заменят текущие настройки приложения и раскладку виджета, а также сессию и её бои, цели, цели дня и вотчлист — если они есть в файле (пустые в файле сотрут текущие).',
      kept: 'Не тронуты: ключи, лицензия, аккаунт и статистика карьеры. Файл ключей не содержит.',
      confirm: 'Импортировать настройки',
    },
    'import-stats': {
      title: 'Импортировать пакет данных?',
      loss: 'Данные из файла заменят текущие, если они есть в файле: карьеру, топ танков, историю боёв, цели, цели дня, вотчлист, ленту и архив реплеев, архивы сессий и сезонов, снимки танков и знаков, достижения, playlist, отслеживание танков и базу танков сессии, а также настройки, раскладку виджета, сессию и её бои из пакета.' /* П25DB-RE07 */,
      kept: 'Не тронуты: ключ и лицензия. Снимки по дням сливаются с историей, а не заменяют её.',
      confirm: 'Импортировать данные',
    },
    'import-license': {
      title: 'Восстановить лицензию из копии?',
      loss: 'Текущая активация на этом ПК будет заменена лицензией из файла резервной копии. Если на этом ПК сохранён ключ, он при этом перестанет храниться (если сохранённого ключа нет или прежняя лицензия тоже была импортированной — терять нечего), а доступ будет действовать только до срока офлайн-токена копии (дата — в результате импорта).', // П28JQ KB02 + П29RL29-RL05 условность названа и в подтверждении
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

  function confirmation(id, name, detail) {
    // П26EM-VF03: деталь файла до подтверждения
    // GT10: id — только строка, объект с toString не коэрсится.
    if (typeof id !== 'string' || !Object.hasOwn(CONFIRMATIONS, id)) return null;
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
    // ПEZ4-230: bidi-управление и переводы строк в имени не инжектят заголовок.
    // FXR07-230: + невидимые U+2060/U+00AD/U+200B/U+180E/U+FEFF.
    const cleanName =
      name == null
        ? ''
        : [
            ...String(name)
              .replace(
                // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются намеренно
                /(?:[\u0000-\u001f\u007f\u00ad\u061c\u061d\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|[\ufe00-\ufe0f])+|\u034f+/g, // GT06
                ' ',
              )
              .replace(/\s+/g, ' ')
              .trim(),
          ]
            .slice(0, 60)
            .join('');
    if (cleanName) out.title = base.title.replace(/\?$/, ' «' + cleanName + '»?');
    const cleanDetailRaw =
      detail == null
        ? ''
        : [
            ...String(detail)
              .replace(
                // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются намеренно
                /(?:[\u0000-\u001f\u007f\u00ad\u061c\u061d\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|[\ufe00-\ufe0f])+|\u034f+/g,
                ' ',
              )
              .replace(/\s+/g, ' ')
              .trim(),
          ].join('');
    // ПDH0234D16-TS05: длинная деталь режется серединой — аккаунт и дата
    // в хвосте peek не вытесняются длинным именем файла в начале.
    const detailPoints = [...cleanDetailRaw];
    const cleanDetail =
      detailPoints.length > 240
        ? detailPoints.slice(0, 119).join('') + '…' + detailPoints.slice(-120).join('')
        : cleanDetailRaw;
    if (cleanDetail) out.loss = base.loss + ' ' + cleanDetail;
    return out;
  }

  // Одноразовые токены: подтверждение не запоминается молча и не
  // действует на следующее действие. Отмена ничего не выполняет.
  const CONFIRM_TOKEN_TTL_MS = 60 * 60 * 1000; // ПBA-230: брошенный диалог не живёт вечно
  // FW-230: токен непредсказуем (crypto), не порядковый pd-1: угаданный
  // токен не подтверждает разрушительное действие за пользователя.
  function confirmToken(seq) {
    try {
      const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
      if (c && typeof c.randomUUID === 'function') return 'pd-' + c.randomUUID();
      if (c && typeof c.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        c.getRandomValues(bytes);
        return 'pd-' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    return (
      'pd-' +
      Date.now().toString(36) +
      '-' +
      seq.toString(36) +
      '-' +
      Math.random().toString(36).slice(2) +
      Math.random().toString(36).slice(2)
    );
  }
  // FW-230: цель-объект связывается с подтверждением (клон на момент
  // ask), а не молча теряется в null: подтверждение A не выполняет B.
  function bindTarget(target) {
    // FXR08-230: boolean-цель тоже связывается, не схлопывается в null.
    if (
      target == null ||
      typeof target === 'string' ||
      typeof target === 'number' ||
      typeof target === 'boolean' ||
      typeof target === 'bigint'
    )
      return target;
    // GT07: функция/символ — тоже цель, не null (коллизия с «без цели»).
    if (typeof target === 'symbol') return target;
    if (typeof target === 'object' || typeof target === 'function') return clone(target);
    return null;
  }
  function createConfirmGate() {
    let seq = 0;
    const pending = new Map();
    const prune = (now) => {
      for (const [token, rec] of pending) {
        if (now - rec.at > CONFIRM_TOKEN_TTL_MS) pending.delete(token);
      }
    };
    return {
      ask: (id, target) => {
        if (typeof id !== 'string' || !Object.hasOwn(CONFIRMATIONS, id)) return null;
        prune(Date.now());
        // ПBA-230: новый ask того же id гасит прежний токен — два живых
        // подтверждения одного действия (двойное выполнение) невозможны.
        for (const [token, rec] of pending) if (rec.id === id) pending.delete(token);
        seq += 1;
        const token = confirmToken(seq);
        // ПEZ4-230: токен связывает цель — подтверждение A не выполняет B.
        pending.set(token, {
          id: id,
          target: bindTarget(target),
          at: Date.now(),
        });
        return token;
      },
      resolve: (token, approved) => {
        prune(Date.now());
        if (!pending.has(token)) return { ok: false, approved: false, id: null, target: null };
        const rec = pending.get(token);
        pending.delete(token);
        return { ok: true, approved: approved === true, id: rec.id, target: rec.target };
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
    widgetCustomPalette: null, // DH1549-JP05: своя палитра сбрасывается вместе с выбором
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
    widgetSnapEdges: true,
    widgetViewHotkey: 'CommandOrControl+Shift+V', // DH1519-JC01: не ряд AltGr
    widgetQuitHotkey: 'CommandOrControl+Shift+Q', // DH2129-Q: сброс виджета восстанавливает клавишу выхода
    widgetViewsEnabled: null,
    widgetGoalShow: true,
    widgetSparkline: true,
    widgetFontFamily: 'default',
    widgetTextScale: 1,
    widgetCountUp: true,
    widgetProfiles: [],
    widgetColorThresholds: null,
    widgetGridCell: null, // П25CL-PN03 сброс очищает точку сетки
  };
  // Виджетные поля вне settings: вид и позиция.
  const WIDGET_STORE_DEFAULTS = {
    widgetView: 'main',
    widgetPos: null,
    widgetPosByDisplay: {},
    widgetSettingsBounds: null,
  }; // П29QE29-QE06 геометрия окна настроек сбрасывается

  // П29RN29-RN01: дефолты главных настроек = свежий store (main.js);
  // ключи/лицензия/аккаунт/виджет/согласия/служебное сюда не входят.
  // biome-ignore format: компактно (лимит 600 строк модуля)
  const APP_SETTINGS_DEFAULTS = {
    theme: 'emblem', uiTheme: 'premium', prevDarkUiTheme: 'premium', accent: 'orange',
    uiStyle: 'classic', colorScheme: 'dark', colorblind: false, bgFxVariant: 'off',
    animatedBg: false, refreshIntervalMs: 1000, notifyAfterBattle: true, notifyUpdate: true,
    battlePopups: true, popupTemplate: 'always', popupPosition: 'bottom-right',
    popupDurationSec: 6, popupModel: true, popupAdvice: true, ocrResultPopup: false,
    autoDetectGame: true, autoSessionOnGameLaunch: true, language: 'ru',
    speechEnabled: false, speechRate: 1, uiZoom: 1, confetti: true, soundTheme: 'off',
    soundVolume: 100, soundQuietHours: false, soundQuietFrom: 23, soundQuietTo: 8,
    sessionAutoResetHour: 6, closeBehavior: 'exit', minimizeToTray: false,
    updateDeferDuringGame: true, updateMeteredConnection: false,
    diagnosticsEnabled: true, obsOverlayEnabled: false, searchRegion: null, sound: 'off',
  };
  function clone(v, seen) {
    // ПEZ4-230: circular/BigInt в чужом поле store не роняют сброс
    // (JSON-клон бросал); циклы сохраняются как циклы.
    // FXR06-230: функция не разделяется по ссылке с чужим store —
    // обёртка с клонированными собственными полями.
    if (typeof v === 'function') {
      const wrapped = function (...args) {
        return v.apply(this, args);
      };
      for (const k of Object.keys(v)) {
        try {
          wrapped[k] = clone(v[k], seen);
        } catch (_e) {
          wrapped[k] = null;
        }
      }
      return wrapped;
    }
    if (v == null || typeof v !== 'object') return v;
    const map = seen || new WeakMap();
    if (map.has(v)) return map.get(v);
    if (v instanceof Date) return new Date(v.getTime());
    // FXR06-230: RegExp клонируется как RegExp, не {}.
    if (v instanceof RegExp) {
      const re = new RegExp(v.source, v.flags);
      re.lastIndex = v.lastIndex;
      map.set(v, re);
      return re;
    }
    if (typeof ArrayBuffer !== 'undefined' && v instanceof ArrayBuffer) return v.slice(0);
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(v)) {
      return v instanceof DataView
        ? new DataView(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))
        : new v.constructor(v);
    }
    // FW-230: Map/Set клонируются как Map/Set, а не пустой объект.
    if (v instanceof Map) {
      const outMap = new Map();
      map.set(v, outMap);
      for (const [k, val] of v) {
        try {
          outMap.set(clone(k, map), clone(val, map));
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return outMap;
    }
    if (v instanceof Set) {
      const outSet = new Set();
      map.set(v, outSet);
      for (const val of v) {
        try {
          outSet.add(clone(val, map));
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return outSet;
    }
    // GT08: прототип сохраняется (Error/класс не становятся {}),
    // собственные поля — по дескрипторам (message у Error не enumerable).
    const out = Array.isArray(v) ? [] : Object.create(Object.getPrototypeOf(v));
    map.set(v, out);
    for (const k of Reflect.ownKeys(v)) {
      if (Array.isArray(v) && k === 'length') continue;
      let cloned = null;
      let enumerable = true;
      try {
        const desc = Object.getOwnPropertyDescriptor(v, k);
        enumerable = !desc || desc.enumerable;
        cloned = clone(desc && 'value' in desc ? desc.value : v[k], map);
      } catch (_e) {
        cloned = null;
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
      // FW-230: '__proto__' — собственное поле, не смена прототипа.
      Object.defineProperty(out, k, {
        value: cloned,
        enumerable,
        writable: true,
        configurable: true,
      });
    }
    return out;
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
    // GT09: store — только plain-объект; Map/Set/класс не проходят guard.
    const proto =
      store && typeof store === 'object' && !Array.isArray(store)
        ? Object.getPrototypeOf(store)
        : undefined;
    const next = clone(proto === Object.prototype || proto === null ? store : {});
    if (
      !next.settings ||
      typeof next.settings !== 'object' ||
      Array.isArray(next.settings) ||
      (Object.getPrototypeOf(next.settings) !== Object.prototype &&
        Object.getPrototypeOf(next.settings) !== null)
    ) {
      next.settings = {};
    }
    const defaults = widgetDefaults();
    // HH07-230: онбординг сбросом не воскрешается (подсказки не
    // появятся снова молча), мёртвые widgetHoverDim* не возвращаются.
    const resetKeys = Object.keys(defaults).filter((k) => k !== 'widgetOnboarded');
    for (const k of resetKeys) next.settings[k] = defaults[k];
    delete next.settings.widgetHoverDim;
    delete next.settings.widgetHoverDimLevel;
    const storeDefaults = widgetStoreDefaults();
    for (const k of Object.keys(storeDefaults)) next[k] = storeDefaults[k];
    return { store: next, resetKeys: resetKeys, resetStoreKeys: Object.keys(storeDefaults) };
  }

  // П29RN29-RN01: чистый сброс только главных настроек; остальной
  // store (аккаунт/сессия/история/лицензия) и прочие settings целы.
  // biome-ignore format: компактно (лимит 600 строк модуля)
  function resetAppSettings(store) {
    const proto = store && typeof store === 'object' && !Array.isArray(store) ? Object.getPrototypeOf(store) : undefined;
    const next = clone(proto === Object.prototype || proto === null ? store : {});
    if (!next.settings || typeof next.settings !== 'object' || Array.isArray(next.settings) || (Object.getPrototypeOf(next.settings) !== Object.prototype && Object.getPrototypeOf(next.settings) !== null)) next.settings = {};
    const resetKeys = Object.keys(APP_SETTINGS_DEFAULTS);
    for (const k of resetKeys) next.settings[k] = clone(APP_SETTINGS_DEFAULTS[k]);
    next.muted = false; next.recentN = 100; next.period = 'all'; next.mode = 'regular'; next.customPeriod = null; // ПDH0306D16-UD06 предпочтения вне settings тоже к дефолтам
    next.vehiclesColumns = null; next.settings.recentNicknames = []; next.recentNicks = []; /* DH1749D16-ZGC01 настоящий список недавних exe — верхний recentNicks, чистится тем же сбросом, что обещает диалог */
    return { store: next, resetKeys: resetKeys.concat(['muted', 'recentN', 'period', 'mode', 'customPeriod', 'vehiclesColumns', 'recentNicknames', 'recentNicks']) }; /* DH1749D16-ZGC01 */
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
  deepFreeze(APP_SETTINGS_DEFAULTS);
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
    APP_SETTINGS_DEFAULTS: APP_SETTINGS_DEFAULTS,
    resetAppSettings: resetAppSettings,
  };
});
