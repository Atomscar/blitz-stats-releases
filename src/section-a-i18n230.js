// section-a-i18n230.js — словарь i18n №17 (из section-a.js, фаза 25 BS); section-a.js ре-экспортирует 1:1.
// biome-ignore-all format: словарь, новые ключи компактно группами (лимит строк модуля)
'use strict';
// №17: i18n-фундамент (RU по умолчанию); нет ключа в EN/UK — русский, нет языка — ru.
const I18N = {
  ru: {
    'tab.main': 'Статистика',
    'tab.session': 'Сессия',
    'widget.sessionTanks': 'Танки сессии', // П29OQ29-OQ01 aria-label переводится
    'tab.vehicles': 'Техника',
    'tab.progress': 'Прогресс',
  },
  en: {
    'tab.main': 'Stats',
    'tab.session': 'Session',
    'widget.sessionTanks': 'Session tanks', // П29OQ29-OQ01
    'tab.vehicles': 'Vehicles',
    'tab.progress': 'Progress',
  },
  uk: {
    'tab.main': 'Статистика',
    'tab.session': 'Сесія',
    'widget.sessionTanks': 'Танки сесії', // П29OQ29-OQ01
    'tab.vehicles': 'Техніка',
    'tab.progress': 'Прогрес',
  },
};
// ПBJ6-230: паритет словарей desktop/web — один набор ключей (hdr/games/settings/card/tray/attr).
Object.assign(I18N.ru, {
  // П29PS29-PS03/PS04/PS06: диалоги, меню и подсказки шапки.
  'dialog.saveStats': 'Сохранить статистику', 'dialog.saveReplaySelection': 'Сохранить выборку реплеев', 'dialog.saveImageStats': 'Сохранить картинку со статистикой', 'dialog.importReplays': 'Импорт реплеев .wotbreplay',
  'dialog.replayFilter': 'Реплеи World of Tanks Blitz', 'dialog.replayFolder': 'Папка реплеев World of Tanks Blitz', 'dialog.importBundle': 'Импорт пакета Blitz Stats', 'dialog.exportData': 'Экспорт данных (JSON, без ключей)',
  'dialog.saveCardPdf': 'Сохранить карточку как PDF', 'dialog.exportSettings': 'Экспорт настроек (без ключей)', 'dialog.importSettings': 'Импорт настроек Blitz Stats', 'dialog.importBundleTitle': 'Импортировать пакет данных?', 'dialog.importSettingsTitle': 'Импортировать настройки?', 'dialog.importSettingsDetail': 'Настройки из файла заменят текущие настройки и раскладку виджета, а также сессию и её бои, цели, цели дня и вотчлист — если они есть в файле (пустые в файле сотрут текущие). Не тронуты: ключи, лицензия, аккаунт и статистика карьеры.', 'dialog.importSettingsBtn': 'Импортировать настройки',
  'dialog.importDataBtn': 'Импортировать данные', 'dialog.importReplaceDetail': 'Данные из файла заменят текущие, если они есть в файле. Не тронуты: ключ и лицензия.', 'dialog.importFile': 'Файл: {name}', 'dialog.importExported': ', экспортирован {date}',
  'dialog.importNoDate': ', дата экспорта не указана', 'dialog.importAccount': ', аккаунт {name}', 'dialog.importPeekFail': ' (не удалось прочитать дату и аккаунт — импорт проверит файл).', 'menu.copySelection': 'Копировать выделенное',
  'menu.cut': 'Вырезать', 'menu.copy': 'Копировать', 'menu.paste': 'Вставить', 'menu.selectAll': 'Выделить всё',
  'menu.copyImage': 'Копировать картинку', 'menu.copyLink': 'Копировать адрес ссылки', 'menu.saveImage': 'Сохранить картинку…', 'menu.copyPageStats': 'Копировать статистику экрана', 'menu.undo': 'Отменить',
  'menu.redo': 'Повторить', 'menu.findPage': 'Найти на странице (Ctrl+F)', 'menu.refreshData': 'Обновить данные (F5)', 'menu.print': 'Печать (Ctrl+P)',
  'tip.widget': '<b>Виджет</b><br>Компактная плашка поверх игры: винрейт и урон сессии. Включается и выключается горячей клавишей из настроек.',
  'tip.whatsNew': '<b>Что нового</b><br>Список изменений текущей версии и история версий приложения.',
  'tip.settings': 'Настройки — ключ API, ИИ-разбор, виджет, тема, лицензия',
  'tip.tabMain': '<b>Вкладка «Статистика»</b><br>Карьера, динамика, сравнение, топ танков и достижения — за выбранный период.',
  'tip.tabSession': '<b>Вкладка «Сессия»</b><br>Бои с начала сессии: число боёв, победы, винрейт и средний урон сессии, танки сессии, история боёв и цели на день.',
  'tip.tabVehicles': '<b>Вкладка «Техника»</b><br>Статистика по каждому вашему танку. Фильтры по нации, уровню и классу.',
  'tip.tabProgress': '<b>Вкладка «Прогресс»</b><br>Эволюция, оценка эффективности, коуч, сравнение, медали и реплеи.',
  'tip.tabGames': '<b>Вкладка «Игры»</b><br>Викторина и случайный танк — развлечения отдельно от статистики.',
  'tab.games': 'Игры', // П23A-230: desktop-вкладка — викторина/миксер, рейтингов в ней нет
  'hdr.changeAccount': 'Сменить аккаунт',
  'hdr.widget': 'Виджет',
  'hdr.whatsNew': 'Что нового',
  'hdr.commands': '⌘ Команды',
  'hdr.settings': 'Настройки',
  'hdr.sound': 'Звук',
  'hdr.refresh': 'Обновить',
  'hdr.mainSections': 'Основные разделы',
  'hdr.language': 'Язык интерфейса',
  'hdr.soundQuiet': 'Тихие часы: звуки сейчас молчат',
  'hdr.soundOff': 'Звуки сейчас не воспроизводятся',
  'hdr.soundOn': 'Звуки сейчас воспроизводятся',
  'hdr.refreshManual': 'вручную',
  'hdr.refreshSec': 'с',
  'hdr.offline': 'нет сети',
  'hdr.diagFail': 'есть проблема',
  'hdr.diagWarn': 'есть предупреждение',
  'hdr.diagOk': 'всё хорошо',
  'hdr.diagUnavailable': 'диагностика недоступна',
  'hdr.diagOpen': 'открыть вкладку «Диагностика» в настройках',
  'hdr.diagTitleFail': 'есть проблема — откройте Настройки → Диагностика',
  'hdr.diagTitleWarn': 'есть предупреждение — откройте Настройки → Диагностика',
  'hdr.diagTip': '<b>Самодиагностика</b><br>Зелёная точка — все проверки в порядке, жёлтая — предупреждение, красная — проблема. Нажмите, чтобы открыть вкладку «Диагностика» в настройках.',
  'update.dismiss': 'Скрыть до следующей версии',
  'update.portableBanner': 'Портативная версия: обновление устанавливается вручную — скачайте установщик.',
  'games.title': 'Игры и рейтинги',
  'games.subtitle':
    'Сезон, тир-лист, достижения, форма, сравнение танков и активность — всё из ваших данных и открытых источников. Ничего не выдумывается: где данных нет, там честно написано.',
  'games.season': 'Сезонный рейтинг',
  'games.tierlist': 'Тир-лист танков сообщества',
  'games.achievements': 'Достижения Blitz Stats',
  'games.trend': 'Форма: тренд за 7 дней',
  'games.compare': 'Сравнение танков лоб в лоб',
  'games.heatmap': 'Тепловая карта активности',
  'games.patches': 'Баффы и нерфы танков',
  'games.push': 'Уведомления о новых версиях',
  'games.loading': 'Загружаю…',
  'games.needAccount': 'Войдите в аккаунт, чтобы увидеть этот раздел: нужен ключ Wargaming API.',
  'settings.tabAppearance': 'Оформление',
  'settings.tabWidget': 'Виджет: клавиши',
  'settings.tabKeys': 'Ключи',
  'settings.tabOther': 'Остальное',
  'settings.tabLicense': 'Лицензия',
  'settings.tabDiagnostics': 'Диагностика',
  'card.forecast': 'Прогноз топ-танков',
  'card.season': 'Сезонный рейтинг',
  'card.quests': 'Квесты Blitz Stats',
  'card.compare': 'Сравнение танков лоб в лоб',
  'settings.language': 'Язык интерфейса',
  'settings.languageHint':
    'Переведены вкладки и ключевые заголовки; остальной интерфейс пока на русском.',
  'games.quiz': '🎲 Угадай танк',
  'games.quizBody':
    'Викторина «Угадай танк» и миксер уже живут во вкладке «Прогресс»: угадать танк по типу, уровню и вашим цифрам из 4 вариантов, миксер — случайный танк на сегодня. Данные — из файлов игры.',
  'games.quizGo': 'Перейти во вкладку «Прогресс»',
  'quiz.title': '🎲 Викторина и миксер',
  'quiz.guessBtn': '🎲 Угадай танк',
  'quiz.mixerBtn': '🔀 Случайный танк',
  'quiz.hint':
    'Угадай танк по типу, уровню и вашим цифрам на нём; миксер — случайный танк на сегодня, выбор стабилен весь день.',
  'quiz.correct': 'Верно!',
  'quiz.wrong': 'Не угадали.',
  'quiz.answer': 'Ответ',
  'quiz.playToday': 'Играй сегодня',
  'quiz.needTopQuiz': 'Сначала загрузите топ танков — викторина играет по вашим танкам.',
  'quiz.needTopMixer': 'Сначала загрузите топ танков — миксер выбирает из ваших танков.',
  'quiz.notEnough': 'Недостаточно данных для викторины.',
  'quiz.moduleMissing': 'Викторина недоступна — модуль викторины не загрузился.',
  'games.api': '🔌 Публичный API + MCP',
  'games.apiBody':
    'План готов: публичный API только для чтения открытых данных, без ключа игрока и без его снимков. Сервер не строится сейчас — сначала стабильность.',
  'games.tts': '🔊 Озвучка «Умного разбора»',
  'games.ttsBody':
    'Кнопка «Прослушать разбор» появляется рядом с кнопкой «Разобрать аккаунт и сессию» на вкладке «Сессия» — разбор озвучивается голосом через бесплатный Web Speech API, без сервера и ключа. Голос зависит от системы, поэтому это опция, а не замена текста.',
  'i18n.partialHint':
    'Переведены вкладки и ключевые заголовки; остальной интерфейс пока на русском.',
  'attr.homeTip': 'Главная — вкладка «Статистика»',
  'attr.commandsTitle': 'Команды (Ctrl+K)',
  'tray.show': 'Показать Blitz Stats',
  'tray.widget': 'Показать виджет', // П25CW-QR04 действие, не существительное
  'tray.hideWidget': 'Скрыть виджет и открыть главное окно',
  'tray.resetWidget': 'Сбросить позицию и размер виджета, показать его и скрыть главное окно',
  'tray.widgetSettings': 'Настройки виджета',
  'tray.refresh': 'Обновить данные',
  'tray.refreshNoAccount': 'Обновить данные (аккаунт не выбран)', // П27HC-XQ02
  'tray.refreshTrialExpired': 'Обновить данные (пробный период закончился)', // П27HC-XQ02
  'tray.refreshNoKey': 'Обновить данные (ключ API не введён)', /* DH0846D16-ZO04 */
  'tray.refreshFailed': 'Blitz Stats: обновление не удалось', /* DH0846D16-ZO04 */
  'tray.refreshFailedBody': 'Данные не обновлены. Откройте приложение, чтобы увидеть причину.', /* DH0846D16-ZO04 */
  'tray.nextView': 'Следующий вид виджета',
  'tray.nextDisplay': 'На другой монитор',
  'tray.nextViewHidden': 'Следующий вид виджета (виджет скрыт)', // П25CW-QR04
  'tray.nextDisplayHidden': 'На другой монитор (виджет скрыт)',
  'tray.nextDisplaySingle': 'На другой монитор (один монитор)',
  'tray.tiltFree': 'Tilt-free — скрыть винрейт и серию',
  'tray.autostart': 'Запускать с Windows (свёрнуто в трей)',
  'tray.autostartVisible': 'Запускать с Windows (видимым окном: запись без --hidden)', /* DH0846D16-ZO08 */
  'tray.autostartDisabled': 'Запускать с Windows (отключено в Windows)',
  'tray.autostartUnknown': 'Запускать с Windows (состояние не удалось прочитать)',
  'tray.autostartPortableMissing': 'Запускать с Windows (файл portable не найден)',
  'tray.autostartWriteFailed': 'Запускать с Windows (не удалось изменить)',
  'tray.autostartPathInvalid': 'Запускать с Windows (путь недоступен)',
  'tray.autostartOffDesired': 'Отменить запуск с Windows', // П27HC-XQ01
  'tray.closeWindow': 'Закрытие окна (X)',
  'tray.toTray': 'Сворачивать в трей',
  'tray.exitApp': 'Выходить из приложения',
  'tray.ask': 'Спрашивать каждый раз',
  'tray.checkUpdates': 'Проверить обновления',
  'welcome.subtitle': 'Статистика World of Tanks Blitz — найдите игрока, чтобы начать', 'welcome.wgVariant': 'Вариант 1 — Войти через Wargaming', 'welcome.apiVariant': 'Вариант 2 — Войти по API-ключу / найти по нику', 'welcome.apiKey': 'API-ключ Wargaming', 'welcome.saveKey': 'Сохранить ключ', 'welcome.checkKey': 'Проверить без сохранения', 'welcome.keyless': 'Смотреть без ключа', 'welcome.searchNick': 'Поиск по нику', 'welcome.searchClan': 'Поиск по клану', 'welcome.find': 'Найти', 'welcome.findClan': 'Найти клан', 'welcome.byId': 'Загрузить по ID', 'welcome.loadStats': 'Загрузить статистику', 'welcome.nickPlaceholder': 'Ник игрока', 'welcome.clanPlaceholder': 'Название или тег клана', // П29RX29-RX11 экран входа переводится
  'tray.quit': 'Выйти',
  'celeb.win': '🎉 Победа!',
  'celeb.streak': '🔥 Серия побед!',
  'celeb.record': '🎉 Новый рекорд!',
  'celeb.master': '🏆 Новый Мастер!',
  'celeb.goal': '🎯 Цель закрыта!',
  'celeb.achievement': '🥇 Новая медаль!',
  'celeb.more': '(+ещё {n} праздн.)', // ПDH0426D16-VB10
  'notify.close': 'Закрыть уведомление',
  'whatsNew.inVersion': 'Что нового в', // П25CG-PC02/PC03
  'whatsNew.version': 'Версия', // П25CG-PC02/PC03
  'whatsNew.list': 'Что нового: список изменений', // П25CG-PC02/PC03
  'common.close': 'Закрыть', // П25CG-PC02/PC03
  'common.ok': 'Понятно', // П25CG-PC02/PC03
  'a11y.skipToStats': 'Перейти к статистике', // П25CG-PC02/PC03
  'delta.up': 'рост', // П25CG-PC02/PC03
  'delta.down': 'снижение', // П25CG-PC02/PC03
  'delta.diff': 'разница', // П25CG-PC02/PC03
  'notify.replayImportTitle': 'Blitz Stats — импорт реплеев',
  'notify.replayImportBody': 'Добавлено: {added}, пропущено: {skipped}, ошибок: {failed}',
  'notify.licenseExcess': 'Файлов лицензии больше, чем обрабатывается за раз: отложено на следующий запуск: {deferred}, не поместилось в очередь: {dropped}. Отложенные обработаются при следующих запусках.',
  'tray.noAccount': 'аккаунт не выбран',
  'tray.wins': 'побед',
  'tray.loading': 'статистика загружается',
  'jump.session': 'Сессия',
  'jump.sessionDesc': 'Открыть сессию Blitz Stats',
  'jump.widgetDesc': 'Показать виджет Blitz Stats',
  'update.available': 'Доступна версия {version}',
  'update.portableDetail':
    'Портативная версия не обновляется сама — откройте окно приложения и нажмите «Скачать установщик».',
  'update.detail': 'Откройте окно приложения и нажмите «Обновить и перезапустить».',
  'update.checkFailed':
    'Не удалось проверить обновления — проверьте соединение и попробуйте ещё раз.', // П24BC-MH06
  'notify.achievement': '🏆 Новое достижение Blitz Stats',
  'notify.andMore': '…и ещё {n}',
  'notify.sessionTitle': 'Blitz Stats — итоги сессии',
  'notify.sessionBody':
    'Игра закрыта ({dur}). Сессия: {battles} {battlesWord}, {wr}% WR, {dmg} ср. урона',
  'notify.widgetStays':
    '. Виджет остался на экране (авто-скрытие выключено в настройках виджета): скрыть — меню трея «Скрыть виджет и открыть главное окно» или горячая клавиша виджета',
  'notify.updateTitle': 'Blitz Stats — доступна новая версия {version}',
  'notify.updateBody': 'Нажмите «Обновить и перезапустить» в приложении, когда будет удобно.',
  'notify.battleDone': 'Blitz Stats — бой окончен',
  'notify.victory': 'Победа',
  'notify.defeat': 'Поражение',
  'notify.damage': 'Урон',
  'notify.record': ' · 🏆 Новый рекорд урона за бой!',
  'notify.battlesBody': '{battles} {battlesWord} · {wins} {winsWord} · урон {damage}',
  'dialog.gpuTitle': 'Blitz Stats — проблема с графикой',
  'dialog.gpuMsg': 'Графический драйвер несколько раз уронил окно приложения.',
  'dialog.gpuDetail':
    'Перезапустить без аппаратного ускорения? Картинка может стать чуть медленнее, зато окно перестанет быть белым. Вернуть ускорение можно в Настройки → Остальное.',
  'dialog.gpuRestart': 'Перезапустить без ускорения',
  'dialog.keepAsIs': 'Оставить как есть',
  'dialog.crashTitle': 'Blitz Stats — окно перестало отвечать',
  'dialog.crashOom': 'не хватило памяти',
  'dialog.crashRender': 'сбой рендера',
  'dialog.crashMsg': 'Окно приложения завершилось ({reason}).',
  'dialog.crashDetail':
    'Нажмите «Перезагрузить окно», чтобы восстановить интерфейс. Данные сохранены.',
  'dialog.reloadWindow': 'Перезагрузить окно',
  'dialog.extLinkTitle': 'Внешняя ссылка',
  'dialog.extLinkMsg': 'Blitz Stats не открывает внешние страницы из окна входа.',
  'dialog.extLinkDetailHost':
    'Ссылка вела на {host}. Если это соцвход или восстановление пароля, откройте сайт Wargaming в обычном браузере и завершите действие там, затем вернитесь к входу здесь.',
  'dialog.extLinkDetailBlocked':
    'Ссылка заблокирована. Завершите действие на сайте Wargaming в обычном браузере, затем вернитесь к входу здесь.',
  'dialog.extLinkSuppressed': '(Ещё {count} таких ссылок подавлено.)',
  'dialog.printTitle': 'Печать',
  'dialog.printMsg': 'Не удалось напечатать страницу',
  'dialog.printDetail': 'Проверьте принтер и службу печати Windows.',
  'dialog.printReason': ' Причина: ',
  'dialog.savePageTitle': 'Сохранить страницу',
  'dialog.dialogOpenMsg': 'Диалог уже открыт',
  'dialog.dialogOpenDetail':
    'Завершите или отмените уже открытый диалог сохранения и попробуйте ещё раз.',
  'dialog.savePageFailMsg': 'Не удалось сохранить страницу',
  'dialog.updateFailTitle': 'Blitz Stats — обновление не установилось',
  'dialog.updateFailMsg': 'Не удалось запустить установщик обновления',
  'dialog.updateFailLog': ' Подробности — в журнале обновлений (updater.log).',
  'dialog.downloadManual': 'Скачать установщик вручную',
  'dialog.openLog': 'Открыть журнал обновлений',
  'dialog.later': 'Позже',
  'dialog.updateRepair':
    'Скачайте установщик вручную и запустите его поверх — настройки сохранятся.',
  'dialog.closeAppTitle': 'Blitz Stats — закройте приложение',
  'dialog.closeAppMsg':
    'Установщик обновления уже запущен. Закройте приложение (трей → «Выйти»), чтобы установка продолжилась.',
  'dialog.loadFailTitle': 'Blitz Stats — не удалось загрузить окно',
  'dialog.loadFailMsg':
    'Не удалось загрузить интерфейс приложения ({desc}). Перезапустите приложение; если ошибка повторяется — переустановите Blitz Stats.',
  'dialog.errorWord': 'ошибка',
  'dialog.restart': 'Перезапустить',
  'dialog.closeQ': 'Закрыть Blitz Stats?',
  'dialog.closeDetail':
    '«В трей» — приложение останется запущенным, виджет и уведомления продолжат работать.',
  'dialog.toTray': 'В трей',
  'dialog.closeDetailNoTray':
    'Значок в трее недоступен, поэтому свернуть приложение в трей нельзя: окно можно только закрыть с выходом или оставить открытым.', // П27HC-XQ03
  'dialog.trayGone':
    'Значок в трее исчез, пока был открыт диалог, поэтому свернуть в трей не получилось. Окно осталось открытым, выбор не запомнился.', // ПDH1109D15-YY04
  'dialog.cancel': 'Отмена',
  'dialog.remember': 'Запомнить выбор',
  'dialog.hangTitle': 'Blitz Stats — окно зависло',
  'dialog.hangMsg': 'Окно приложения несколько раз перестало отвечать.',
  'dialog.hangDetail': 'Перезапустите Blitz Stats. Данные сохранены.',
  'dialog.widgetFailTitle': 'Blitz Stats — виджет не загрузился',
  'dialog.widgetFailMsg': 'Не удалось загрузить виджет ({desc}). Откроется полное окно приложения.',
  'dialog.openFull': 'Открыть полное окно',
  'dialog.closeAppBtn': 'Закрыть приложение',
  'dialog.safeTitle': 'Blitz Stats — безопасный режим',
  'dialog.safeMsg': 'Приложение несколько раз падало при запуске.',
  'dialog.safeDetail':
    'Включён безопасный режим: программный рендер вместо аппаратного ускорения, сырые функции временно отключены, проверка целостности файлов запущена в фоне. Статистика и настройки не пострадали. Если падения повторятся, переустановите приложение поверх — настройки сохранятся.',
  'dialog.noWriteTitle': 'Blitz Stats — нет записи в папку приложения',
  'dialog.noWriteMsg':
    'Приложение не может записать служебный файл защиты от повторных падений ({desc}).',
  'dialog.noWriteDetail':
    'Проверьте место на диске и права на папку приложения, не блокирует ли запись антивирус. Без записи автоматический безопасный режим при повторных падениях не включится.',
  'dialog.deleteAllBtn': 'Удалить все данные', 'dialog.deleteAllQ': 'Удалить все данные приложения?', 'dialog.deleteAllDetail': 'Будут безвозвратно удалены настройки, ключи, лицензия, история боёв, снимки, логи и очереди этого приложения, затем приложение закроется. Это действие нельзя отменить.', 'dialog.deleteAllCancelled': 'Удаление отменено.', /* П29TI29-TI04 */
  'dialog.resetSessionBtn': 'Сбросить сессию',
  'dialog.resetSessionQ': 'Сбросить текущую сессию?',
  'dialog.resetSessionDetail':
    'Отсчёт сессии начнётся заново. Будут потеряны: бои, победы и урон текущей сессии, история боёв сессии, последний бой и его разбор, танки сессии начнут отсчёт заново. Не тронуты: карьера, аккаунт, снимки по дням, настройки и лицензия.',
  'dialog.importLicenseQ': 'Импортировать лицензию из файла?',
  'dialog.importLicenseDetail':
    'Текущая лицензия на этом ПК будет заменена резервной копией из файла; сохранённый ключ перестанет храниться, доступ — только до срока офлайн-токена копии:\n', // П28JQ KB02
  'dialog.importBtn': 'Импортировать',
  'dialog.gpuOffMsg': 'Аппаратное ускорение будет отключено после перезапуска.',
  'dialog.gpuOnMsg': 'Аппаратное ускорение будет включено после перезапуска.',
  'dialog.restartNow': 'Перезапустить сейчас',
});
Object.assign(I18N.en, {
  // П29PS29-PS03/PS04/PS06: диалоги, меню и подсказки шапки.
  'dialog.saveStats': 'Save statistics', 'dialog.saveReplaySelection': 'Save replay selection', 'dialog.saveImageStats': 'Save statistics image', 'dialog.importReplays': 'Import .wotbreplay replays',
  'dialog.replayFilter': 'World of Tanks Blitz replays', 'dialog.replayFolder': 'World of Tanks Blitz replay folder', 'dialog.importBundle': 'Import Blitz Stats bundle', 'dialog.exportData': 'Export data (JSON, no keys)',
  'dialog.saveCardPdf': 'Save card as PDF', 'dialog.exportSettings': 'Export settings (no keys)', 'dialog.importSettings': 'Import Blitz Stats settings', 'dialog.importBundleTitle': 'Import the data bundle?', 'dialog.importSettingsTitle': 'Import settings?', 'dialog.importSettingsDetail': 'Settings from the file will replace current settings and widget layout, plus session and its battles, goals, daily goals and watchlist where present in the file (empty sections clear current ones). Untouched: keys, licence, account and career statistics.', 'dialog.importSettingsBtn': 'Import settings',
  'dialog.importDataBtn': 'Import data', 'dialog.importReplaceDetail': 'Data from the file will replace current data where present. Untouched: key and licence.', 'dialog.importFile': 'File: {name}', 'dialog.importExported': ', exported {date}',
  'dialog.importNoDate': ', export date not specified', 'dialog.importAccount': ', account {name}', 'dialog.importPeekFail': ' (could not read date and account — import will validate the file).', 'menu.copySelection': 'Copy selection',
  'menu.cut': 'Cut', 'menu.copy': 'Copy', 'menu.paste': 'Paste', 'menu.selectAll': 'Select all',
  'menu.copyImage': 'Copy image', 'menu.copyLink': 'Copy link address', 'menu.saveImage': 'Save image…', 'menu.copyPageStats': 'Copy screen statistics', 'menu.undo': 'Undo',
  'menu.redo': 'Redo', 'menu.findPage': 'Find on page (Ctrl+F)', 'menu.refreshData': 'Refresh data (F5)', 'menu.print': 'Print (Ctrl+P)',
  'tip.widget': '<b>Widget</b><br>Compact overlay over the game: session winrate and damage. Toggled by the hotkey from settings.',
  'tip.whatsNew': '<b>What is new</b><br>Changes in this version and app version history.',
  'tip.settings': 'Settings — API key, AI review, widget, theme, licence',
  'tip.tabMain': '<b>Stats tab</b><br>Career, trends, comparison, top tanks and achievements for the selected period.',
  'tip.tabSession': '<b>Session tab</b><br>Battles since the session start: count, wins, winrate and average damage, session tanks, battle history and daily goals.',
  'tip.tabVehicles': '<b>Vehicles tab</b><br>Statistics for each of your tanks. Filters by nation, tier and class.',
  'tip.tabProgress': '<b>Progress tab</b><br>Evolution, efficiency rating, coach, comparison, medals and replays.',
  'tip.tabGames': '<b>Games tab</b><br>Quiz and random tank — entertainment separate from statistics.',
  'tab.games': 'Games',
  'hdr.changeAccount': 'Switch account',
  'hdr.widget': 'Widget',
  'hdr.whatsNew': "What's new",
  'hdr.commands': '⌘ Commands',
  'hdr.settings': 'Settings',
  'hdr.sound': 'Sound',
  'hdr.refresh': 'Refresh',
  'hdr.mainSections': 'Main sections',
  'hdr.language': 'Interface language',
  'hdr.soundQuiet': 'Quiet hours: sounds are currently silent',
  'hdr.soundOff': 'Sounds are currently off',
  'hdr.soundOn': 'Sounds are currently on',
  'hdr.refreshManual': 'manual',
  'hdr.refreshSec': 's',
  'hdr.offline': 'no network',
  'hdr.diagFail': 'there is a problem',
  'hdr.diagWarn': 'there is a warning',
  'hdr.diagOk': 'all good',
  'hdr.diagUnavailable': 'diagnostics unavailable',
  'hdr.diagOpen': 'open the Diagnostics tab in settings',
  'hdr.diagTitleFail': 'there is a problem — open Settings → Diagnostics',
  'hdr.diagTitleWarn': 'there is a warning — open Settings → Diagnostics',
  'hdr.diagTip': '<b>Self-diagnostics</b><br>Green dot — all checks pass, yellow — warning, red — problem. Click to open the Diagnostics tab in settings.',
  'update.dismiss': 'Hide until the next version',
  'update.portableBanner': 'Portable version: the update is installed manually — download the installer.',
  'games.title': 'Games & Rankings',
  'games.subtitle':
    'Season, tier list, achievements, form, tank comparison and activity — all from your data and open sources. Nothing is made up: where there is no data, it says so honestly.',
  'games.season': 'Season rating',
  'games.tierlist': 'Community tank tier list',
  'games.achievements': 'Blitz Stats achievements',
  'games.trend': 'Form: 7-day trend',
  'games.compare': 'Head-to-head tank comparison',
  'games.heatmap': 'Activity heatmap',
  'games.patches': 'Tank buffs and nerfs',
  'games.push': 'New version notifications',
  'games.loading': 'Loading…',
  'games.needAccount': 'Sign in to see this section: a Wargaming API key is needed.',
  'settings.tabAppearance': 'Appearance',
  'settings.tabWidget': 'Widget: hotkeys',
  'settings.tabKeys': 'Keys',
  'settings.tabOther': 'Other',
  'settings.tabLicense': 'License',
  'settings.tabDiagnostics': 'Diagnostics',
  'card.forecast': 'Top tank forecast',
  'card.season': 'Season rating',
  'card.quests': 'Blitz Stats quests',
  'card.compare': 'Head-to-head tank comparison',
  'settings.language': 'Interface language',
  'settings.languageHint':
    'Tabs and key headings are translated; the rest of the interface is still in Russian.',
  'games.quiz': '🎲 Guess the tank',
  'games.quizBody':
    'The Guess the Tank quiz and the mixer already live in the Progress tab: guess a tank by its type, tier and your numbers from 4 options; the mixer is a random tank for today. Data comes from game files.',
  'games.quizGo': 'Go to the Progress tab',
  'quiz.title': '🎲 Quiz and mixer',
  'quiz.guessBtn': '🎲 Guess the tank',
  'quiz.mixerBtn': '🔀 Random tank',
  'quiz.hint':
    'Guess the tank by its type, tier and your numbers on it; the mixer is a random tank for today, stable all day.',
  'quiz.correct': 'Correct!',
  'quiz.wrong': 'Not this time.',
  'quiz.answer': 'Answer',
  'quiz.playToday': 'Play today',
  'quiz.needTopQuiz': 'Load your top tanks first — the quiz plays with your tanks.',
  'quiz.needTopMixer': 'Load your top tanks first — the mixer picks from your tanks.',
  'quiz.notEnough': 'Not enough data for the quiz.',
  'quiz.moduleMissing': 'Quiz unavailable — the quiz module did not load.',
  'games.api': '🔌 Public API + MCP',
  'games.apiBody':
    'The plan is ready: a public read-only API for open data, without player keys or snapshots. The server is not being built yet — stability first.',
  'games.tts': '🔊 Smart analysis voiceover',
  'games.ttsBody':
    'The Listen button appears next to Analyze account and session in the Session tab — the analysis is read aloud via the free Web Speech API, no server or key. The voice depends on your system, so it is an option, not a text replacement.',
  'i18n.partialHint':
    'Tabs and key headings are translated; the rest of the interface is still in Russian.',
  'attr.homeTip': 'Home — Stats tab',
  'attr.commandsTitle': 'Commands (Ctrl+K)',
  'tray.show': 'Show Blitz Stats',
  'tray.widget': 'Show widget', // П25CW-QR04
  'tray.hideWidget': 'Hide widget and open main window',
  'tray.resetWidget': 'Reset widget position and size, show it and hide the main window',
  'tray.widgetSettings': 'Widget settings',
  'tray.refresh': 'Refresh data',
  'tray.refreshNoAccount': 'Refresh data (no account selected)', // П27HC-XQ02
  'tray.refreshTrialExpired': 'Refresh data (trial ended)', // П27HC-XQ02
  'tray.refreshNoKey': 'Refresh data (no API key entered)', /* DH0846D16-ZO04 */
  'tray.refreshFailed': 'Blitz Stats: refresh failed', /* DH0846D16-ZO04 */
  'tray.refreshFailedBody': 'Data was not refreshed. Open the app to see the reason.', /* DH0846D16-ZO04 */
  'tray.nextView': 'Next widget view',
  'tray.nextDisplay': 'Move to another display',
  'tray.nextViewHidden': 'Next widget view (widget hidden)', // П25CW-QR04
  'tray.nextDisplayHidden': 'Move to another display (widget hidden)',
  'tray.nextDisplaySingle': 'Move to another display (single display)',
  'tray.tiltFree': 'Tilt-free — hide winrate and streak',
  'tray.autostart': 'Start with Windows (minimized to tray)',
  'tray.autostartVisible': 'Start with Windows (visible window: entry has no --hidden)', /* DH0846D16-ZO08 */
  'tray.autostartDisabled': 'Start with Windows (disabled in Windows)',
  'tray.autostartUnknown': 'Start with Windows (state could not be read)',
  'tray.autostartPortableMissing': 'Start with Windows (portable file not found)',
  'tray.autostartWriteFailed': 'Start with Windows (could not change)',
  'tray.autostartPathInvalid': 'Start with Windows (path unavailable)',
  'tray.autostartOffDesired': 'Cancel start with Windows', // П27HC-XQ01
  'tray.closeWindow': 'Window close (X)',
  'tray.toTray': 'Minimize to tray',
  'tray.exitApp': 'Exit the app',
  'tray.ask': 'Ask every time',
  'tray.checkUpdates': 'Check for updates',
  'welcome.subtitle': 'World of Tanks Blitz statistics — find a player to start', 'welcome.wgVariant': 'Option 1 — Sign in with Wargaming', 'welcome.apiVariant': 'Option 2 — Sign in with an API key / find by nickname', 'welcome.apiKey': 'Wargaming API key', 'welcome.saveKey': 'Save key', 'welcome.checkKey': 'Check without saving', 'welcome.keyless': 'View without a key', 'welcome.searchNick': 'Search by nickname', 'welcome.searchClan': 'Search by clan', 'welcome.find': 'Find', 'welcome.findClan': 'Find clan', 'welcome.byId': 'Load by ID', 'welcome.loadStats': 'Load statistics', 'welcome.nickPlaceholder': 'Player nickname', 'welcome.clanPlaceholder': 'Clan name or tag', // П29RX29-RX11
  'tray.quit': 'Quit',
  'celeb.win': '🎉 Victory!',
  'celeb.streak': '🔥 Winning streak!',
  'celeb.record': '🎉 New record!',
  'celeb.master': '🏆 New Master!',
  'celeb.goal': '🎯 Goal complete!',
  'celeb.achievement': '🥇 New medal!',
  'celeb.more': '(+{n} more celebrations)', // ПDH0426D16-VB10
  'notify.close': 'Close notification',
  'whatsNew.inVersion': "What's new in", // П25CG-PC02/PC03
  'whatsNew.version': 'Version', // П25CG-PC02/PC03
  'whatsNew.list': "What's new: list of changes", // П25CG-PC02/PC03
  'common.close': 'Close', // П25CG-PC02/PC03
  'common.ok': 'Got it', // П25CG-PC02/PC03
  'a11y.skipToStats': 'Skip to statistics', // П25CG-PC02/PC03
  'delta.up': 'increase', // П25CG-PC02/PC03
  'delta.down': 'decrease', // П25CG-PC02/PC03
  'delta.diff': 'difference', // П25CG-PC02/PC03
  'notify.replayImportTitle': 'Blitz Stats — replay import',
  'notify.replayImportBody': 'Added: {added}, skipped: {skipped}, errors: {failed}',
  'notify.licenseExcess': 'More license files than are processed at once: deferred to the next launch: {deferred}, did not fit the queue: {dropped}. Deferred files will be processed on the next launches.',
  'tray.noAccount': 'no account selected',
  'tray.wins': 'wins',
  'tray.loading': 'stats are loading',
  'jump.session': 'Session',
  'jump.sessionDesc': 'Open the Blitz Stats session',
  'jump.widgetDesc': 'Show the Blitz Stats widget',
  'update.available': 'Version {version} is available',
  'update.portableDetail':
    'The portable version does not update itself — open the app window and click “Download installer”.',
  'update.detail': 'Open the app window and click “Update and restart”.',
  'update.checkFailed': 'Could not check for updates — check your connection and try again.', // П24BC-MH06
  'notify.achievement': '🏆 New Blitz Stats achievement',
  'notify.andMore': '…and {n} more',
  'notify.sessionTitle': 'Blitz Stats — session summary',
  'notify.sessionBody':
    'Game closed ({dur}). Session: {battles} {battlesWord}, {wr}% WR, {dmg} avg damage',
  'notify.widgetStays':
    '. The widget stayed on screen (auto-hide is off in widget settings): hide it via the tray menu “Hide widget and open main window” or the widget hotkey',
  'notify.updateTitle': 'Blitz Stats — new version {version} available',
  'notify.updateBody': 'Click “Update and restart” in the app when convenient.',
  'notify.battleDone': 'Blitz Stats — battle finished',
  'notify.victory': 'Victory',
  'notify.defeat': 'Defeat',
  'notify.damage': 'Damage',
  'notify.record': ' · 🏆 New damage record for a battle!',
  'notify.battlesBody': '{battles} {battlesWord} · {wins} {winsWord} · damage {damage}',
  'dialog.gpuTitle': 'Blitz Stats — graphics problem',
  'dialog.gpuMsg': 'The graphics driver crashed the app window several times.',
  'dialog.gpuDetail':
    'Restart without hardware acceleration? Rendering may get a bit slower, but the window will stop turning white. You can re-enable acceleration in Settings → Other.',
  'dialog.gpuRestart': 'Restart without acceleration',
  'dialog.keepAsIs': 'Keep as is',
  'dialog.crashTitle': 'Blitz Stats — window stopped responding',
  'dialog.crashOom': 'out of memory',
  'dialog.crashRender': 'render crash',
  'dialog.crashMsg': 'The app window terminated ({reason}).',
  'dialog.crashDetail': 'Click “Reload window” to restore the interface. Your data is saved.',
  'dialog.reloadWindow': 'Reload window',
  'dialog.extLinkTitle': 'External link',
  'dialog.extLinkMsg': 'Blitz Stats does not open external pages from the sign-in window.',
  'dialog.extLinkDetailHost':
    'The link pointed to {host}. If this is social sign-in or password recovery, open the Wargaming website in a regular browser, finish there, then return to sign-in here.',
  'dialog.extLinkDetailBlocked':
    'The link was blocked. Finish on the Wargaming website in a regular browser, then return to sign-in here.',
  'dialog.extLinkSuppressed': '({count} more such links were suppressed.)',
  'dialog.printTitle': 'Print',
  'dialog.printMsg': 'Could not print the page',
  'dialog.printDetail': 'Check the printer and the Windows print service.',
  'dialog.printReason': ' Reason: ',
  'dialog.savePageTitle': 'Save page',
  'dialog.dialogOpenMsg': 'A dialog is already open',
  'dialog.dialogOpenDetail': 'Finish or cancel the already open save dialog and try again.',
  'dialog.savePageFailMsg': 'Could not save the page',
  'dialog.updateFailTitle': 'Blitz Stats — update did not install',
  'dialog.updateFailMsg': 'Could not launch the update installer',
  'dialog.updateFailLog': ' Details are in the update log (updater.log).',
  'dialog.downloadManual': 'Download installer manually',
  'dialog.openLog': 'Open update log',
  'dialog.later': 'Later',
  'dialog.updateRepair':
    'Download the installer manually and run it over the current install — settings are kept.',
  'dialog.closeAppTitle': 'Blitz Stats — close the app',
  'dialog.closeAppMsg':
    'The update installer is already running. Close the app (tray → “Quit”) so installation can continue.',
  'dialog.loadFailTitle': 'Blitz Stats — could not load the window',
  'dialog.loadFailMsg':
    'Could not load the app interface ({desc}). Restart the app; if the error repeats, reinstall Blitz Stats.',
  'dialog.errorWord': 'error',
  'dialog.restart': 'Restart',
  'dialog.closeQ': 'Close Blitz Stats?',
  'dialog.closeDetail':
    '“To tray” keeps the app running; the widget and notifications keep working.',
  'dialog.toTray': 'To tray',
  'dialog.closeDetailNoTray':
    'The tray icon is unavailable, so the app cannot be minimized to the tray: you can only quit or keep the window open.', // П27HC-XQ03
  'dialog.trayGone':
    'The tray icon disappeared while the dialog was open, so minimizing to the tray did not happen. The window stayed open and the choice was not remembered.', // ПDH1109D15-YY04
  'dialog.cancel': 'Cancel',
  'dialog.remember': 'Remember choice',
  'dialog.hangTitle': 'Blitz Stats — window froze',
  'dialog.hangMsg': 'The app window stopped responding several times.',
  'dialog.hangDetail': 'Restart Blitz Stats. Your data is saved.',
  'dialog.widgetFailTitle': 'Blitz Stats — widget did not load',
  'dialog.widgetFailMsg': 'Could not load the widget ({desc}). The full app window will open.',
  'dialog.openFull': 'Open full window',
  'dialog.closeAppBtn': 'Close app',
  'dialog.safeTitle': 'Blitz Stats — safe mode',
  'dialog.safeMsg': 'The app crashed on startup several times.',
  'dialog.safeDetail':
    'Safe mode is on: software rendering instead of hardware acceleration, raw features are temporarily off, file integrity check runs in the background. Stats and settings are intact. If crashes repeat, reinstall over the current install — settings are kept.',
  'dialog.noWriteTitle': 'Blitz Stats — cannot write to the app folder',
  'dialog.noWriteMsg': 'The app cannot write the crash-protection service file ({desc}).',
  'dialog.noWriteDetail':
    'Check disk space and permissions for the app folder, and whether antivirus blocks writing. Without writing, automatic safe mode after repeated crashes will not engage.',
  'dialog.deleteAllBtn': 'Delete all data', 'dialog.deleteAllQ': 'Delete all app data?', 'dialog.deleteAllDetail': 'Settings, keys, license, battle history, snapshots, logs and queues of this app will be permanently deleted, then the app will close. This cannot be undone.', 'dialog.deleteAllCancelled': 'Deletion cancelled.', /* П29TI29-TI04 */
  'dialog.resetSessionBtn': 'Reset session',
  'dialog.resetSessionQ': 'Reset the current session?',
  'dialog.resetSessionDetail':
    'Session counting starts over. Lost: battles, wins and damage of the current session, session battle history, the last battle and its analysis; session tanks restart counting. Untouched: career, account, daily snapshots, settings and license.',
  'dialog.importLicenseQ': 'Import license from file?',
  'dialog.importLicenseDetail':
    'The current license on this PC will be replaced by the backup from the file; the saved key will no longer be stored and access lasts only until the backup offline token expires:\n', // П28JQ KB02
  'dialog.importBtn': 'Import',
  'dialog.gpuOffMsg': 'Hardware acceleration will be disabled after restart.',
  'dialog.gpuOnMsg': 'Hardware acceleration will be enabled after restart.',
  'dialog.restartNow': 'Restart now',
});
Object.assign(I18N.uk, {
  // П29PS29-PS03/PS04/PS06: диалоги, меню и подсказки шапки.
  'dialog.saveStats': 'Зберегти статистику', 'dialog.saveReplaySelection': 'Зберегти добірку реплеїв', 'dialog.saveImageStats': 'Зберегти картинку зі статистикою', 'dialog.importReplays': 'Імпорт реплеїв .wotbreplay',
  'dialog.replayFilter': 'Реплеї World of Tanks Blitz', 'dialog.replayFolder': 'Папка реплеїв World of Tanks Blitz', 'dialog.importBundle': 'Імпорт пакета Blitz Stats', 'dialog.exportData': 'Експорт даних (JSON, без ключів)',
  'dialog.saveCardPdf': 'Зберегти картку як PDF', 'dialog.exportSettings': 'Експорт налаштувань (без ключів)', 'dialog.importSettings': 'Імпорт налаштувань Blitz Stats', 'dialog.importBundleTitle': 'Імпортувати пакет даних?', 'dialog.importSettingsTitle': 'Імпортувати налаштування?', 'dialog.importSettingsDetail': 'Налаштування з файла замінять поточні налаштування й розкладку віджета, а також сесію та її бої, цілі, цілі дня й вотчліст — якщо вони є у файлі (порожні у файлі зітруть поточні). Не зачеплено: ключі, ліцензію, акаунт і статистику кар’єри.', 'dialog.importSettingsBtn': 'Імпортувати налаштування',
  'dialog.importDataBtn': 'Імпортувати дані', 'dialog.importReplaceDetail': 'Дані з файла замінять поточні, якщо вони є у файлі. Не зачеплено: ключ і ліцензію.', 'dialog.importFile': 'Файл: {name}', 'dialog.importExported': ', експортовано {date}',
  'dialog.importNoDate': ', дату експорту не вказано', 'dialog.importAccount': ', акаунт {name}', 'dialog.importPeekFail': ' (не вдалося прочитати дату й акаунт — імпорт перевірить файл).', 'menu.copySelection': 'Копіювати виділене',
  'menu.cut': 'Вирізати', 'menu.copy': 'Копіювати', 'menu.paste': 'Вставити', 'menu.selectAll': 'Виділити все',
  'menu.copyImage': 'Копіювати картинку', 'menu.copyLink': 'Копіювати адресу посилання', 'menu.saveImage': 'Зберегти картинку…', 'menu.copyPageStats': 'Копіювати статистику екрана', 'menu.undo': 'Скасувати',
  'menu.redo': 'Повторити', 'menu.findPage': 'Знайти на сторінці (Ctrl+F)', 'menu.refreshData': 'Оновити дані (F5)', 'menu.print': 'Друк (Ctrl+P)',
  'tip.widget': '<b>Віджет</b><br>Компактна плашка поверх гри: вінрейт і шкода сесії. Вмикається і вимикається гарячою клавішею з налаштувань.',
  'tip.whatsNew': '<b>Що нового</b><br>Список змін цієї версії та історія версій застосунку.',
  'tip.settings': 'Налаштування — ключ API, ШІ-розбір, віджет, тема, ліцензія',
  'tip.tabMain': '<b>Вкладка «Статистика»</b><br>Кар’єра, динаміка, порівняння, топ танків і досягнення — за вибраний період.',
  'tip.tabSession': '<b>Вкладка «Сесія»</b><br>Бої від початку сесії: кількість боїв, перемоги, вінрейт і середня шкода сесії, танки сесії, історія боїв і цілі на день.',
  'tip.tabVehicles': '<b>Вкладка «Техніка»</b><br>Статистика по кожному вашому танку. Фільтри за нацією, рівнем і класом.',
  'tip.tabProgress': '<b>Вкладка «Прогрес»</b><br>Еволюція, оцінка ефективності, коуч, порівняння, медалі та реплеї.',
  'tip.tabGames': '<b>Вкладка «Ігри»</b><br>Вікторина та випадковий танк — розваги окремо від статистики.',
  'tab.games': 'Ігри',
  'hdr.changeAccount': 'Змінити акаунт',
  'hdr.widget': 'Віджет',
  'hdr.whatsNew': 'Що нового',
  'hdr.commands': '⌘ Команди',
  'hdr.settings': 'Налаштування',
  'hdr.sound': 'Звук',
  'hdr.refresh': 'Оновити',
  'hdr.mainSections': 'Основні розділи',
  'hdr.language': 'Мова інтерфейсу',
  'hdr.soundQuiet': 'Тихі години: звуки зараз мовчать',
  'hdr.soundOff': 'Звуки зараз не відтворюються',
  'hdr.soundOn': 'Звуки зараз відтворюються',
  'hdr.refreshManual': 'вручну',
  'hdr.refreshSec': 'с',
  'hdr.offline': 'немає мережі',
  'hdr.diagFail': 'є проблема',
  'hdr.diagWarn': 'є попередження',
  'hdr.diagOk': 'усе добре',
  'hdr.diagUnavailable': 'діагностика недоступна',
  'hdr.diagOpen': 'відкрити вкладку «Діагностика» в налаштуваннях',
  'hdr.diagTitleFail': 'є проблема — відкрийте Налаштування → Діагностика',
  'hdr.diagTitleWarn': 'є попередження — відкрийте Налаштування → Діагностика',
  'hdr.diagTip': '<b>Самодіагностика</b><br>Зелена точка — усі перевірки в порядку, жовта — попередження, червона — проблема. Натисніть, щоб відкрити вкладку «Діагностика» в налаштуваннях.',
  'update.dismiss': 'Сховати до наступної версії',
  'update.portableBanner': 'Портативна версія: оновлення встановлюється вручну — завантажте інсталятор.',
  'games.title': 'Ігри та рейтинги',
  'games.subtitle':
    'Сезон, тір-лист, досягнення, форма, порівняння танків і активність — усе з ваших даних і відкритих джерел. Нічого не вигадується: де даних немає, там чесно написано.',
  'games.season': 'Сезонний рейтинг',
  'games.tierlist': 'Тір-лист танків спільноти',
  'games.achievements': 'Досягнення Blitz Stats',
  'games.trend': 'Форма: тренд за 7 днів',
  'games.compare': 'Порівняння танків віч-на-віч',
  'games.heatmap': 'Теплова карта активності',
  'games.patches': 'Бафи та нерфи танків',
  'games.push': 'Сповіщення про нові версії',
  'games.loading': 'Завантажую…',
  'games.needAccount': 'Увійдіть в акаунт, щоб побачити цей розділ: потрібен ключ Wargaming API.',
  'settings.tabAppearance': 'Оформлення',
  'settings.tabWidget': 'Віджет: клавіші',
  'settings.tabKeys': 'Ключі',
  'settings.tabOther': 'Інше',
  'settings.tabLicense': 'Ліцензія',
  'settings.tabDiagnostics': 'Діагностика',
  'card.forecast': 'Прогноз топ-танків',
  'card.season': 'Сезонний рейтинг',
  'card.quests': 'Квести Blitz Stats',
  'card.compare': 'Порівняння танків віч-на-віч',
  'settings.language': 'Мова інтерфейсу',
  'settings.languageHint':
    'Перекладено вкладки та ключові заголовки; решта інтерфейсу поки російською.',
  'games.quiz': '🎲 Вгадай танк',
  'games.quizBody':
    'Вікторина «Вгадай танк» і міксер уже живуть у вкладці «Прогрес»: вгадати танк за типом, рівнем і вашими цифрами з 4 варіантів, міксер — випадковий танк на сьогодні. Дані — з файлів гри.',
  'games.quizGo': 'Перейти у вкладку «Прогрес»',
  'quiz.title': '🎲 Вікторина і міксер',
  'quiz.guessBtn': '🎲 Вгадай танк',
  'quiz.mixerBtn': '🔀 Випадковий танк',
  'quiz.hint':
    'Вгадай танк за типом, рівнем і вашими цифрами на ньому; міксер — випадковий танк на сьогодні, вибір стабільний весь день.',
  'quiz.correct': 'Вірно!',
  'quiz.wrong': 'Не вгадали.',
  'quiz.answer': 'Відповідь',
  'quiz.playToday': 'Грай сьогодні',
  'quiz.needTopQuiz': 'Спочатку завантажте топ танків — вікторина грає за вашими танками.',
  'quiz.needTopMixer': 'Спочатку завантажте топ танків — міксер обирає з ваших танків.',
  'quiz.notEnough': 'Недостатньо даних для вікторини.',
  'quiz.moduleMissing': 'Вікторина недоступна — модуль вікторини не завантажився.',
  'games.api': '🔌 Публічний API + MCP',
  'games.apiBody':
    'План готовий: публічний API лише для читання відкритих даних, без ключа гравця та його знімків. Сервер зараз не будується — спочатку стабільність.',
  'games.tts': '🔊 Озвучка «Розумного розбору»',
  'games.ttsBody':
    'Кнопка «Прослухати розбір» з’являється поруч із кнопкою «Розібрати акаунт і сесію» у вкладці «Сесія» — розбір озвучується голосом через безкоштовний Web Speech API, без сервера та ключа. Голос залежить від системи, тому це опція, а не заміна тексту.',
  'i18n.partialHint': 'Перекладено вкладки та ключові заголовки; решта інтерфейсу поки російською.',
  'attr.homeTip': 'Головна — вкладка «Статистика»',
  'attr.commandsTitle': 'Команди (Ctrl+K)',
  'tray.show': 'Показати Blitz Stats',
  'tray.widget': 'Показати віджет', // П25CW-QR04
  'tray.hideWidget': 'Сховати віджет і відкрити головне вікно',
  'tray.resetWidget': 'Скинути позицію і розмір віджета, показати його і сховати головне вікно',
  'tray.widgetSettings': 'Налаштування віджета',
  'tray.refresh': 'Оновити дані',
  'tray.refreshNoAccount': 'Оновити дані (акаунт не вибрано)', // П27HC-XQ02
  'tray.refreshTrialExpired': 'Оновити дані (пробний період закінчився)', // П27HC-XQ02
  'tray.refreshNoKey': 'Оновити дані (ключ API не введено)', /* DH0846D16-ZO04 */
  'tray.refreshFailed': 'Blitz Stats: оновлення не вдалося', /* DH0846D16-ZO04 */
  'tray.refreshFailedBody': 'Дані не оновлено. Відкрийте застосунок, щоб побачити причину.', /* DH0846D16-ZO04 */
  'tray.nextView': 'Наступний вигляд віджета',
  'tray.nextDisplay': 'На інший монітор',
  'tray.nextViewHidden': 'Наступний вигляд віджета (віджет приховано)', // П25CW-QR04
  'tray.nextDisplayHidden': 'На інший монітор (віджет приховано)',
  'tray.nextDisplaySingle': 'На інший монітор (один монітор)',
  'tray.tiltFree': 'Tilt-free — сховати вінрейт і серію',
  'tray.autostart': 'Запускати з Windows (згорнуто в трей)',
  'tray.autostartVisible': 'Запускати з Windows (видимим вікном: запис без --hidden)', /* DH0846D16-ZO08 */
  'tray.autostartDisabled': 'Запускати з Windows (вимкнено у Windows)',
  'tray.autostartUnknown': 'Запускати з Windows (стан не вдалося прочитати)',
  'tray.autostartPortableMissing': 'Запускати з Windows (файл portable не знайдено)',
  'tray.autostartWriteFailed': 'Запускати з Windows (не вдалося змінити)',
  'tray.autostartPathInvalid': 'Запускати з Windows (шлях недоступний)',
  'tray.autostartOffDesired': 'Скасувати запуск із Windows', // П27HC-XQ01
  'tray.closeWindow': 'Закриття вікна (X)',
  'tray.toTray': 'Згортати в трей',
  'tray.exitApp': 'Виходити із застосунку',
  'tray.ask': 'Питати щоразу',
  'tray.checkUpdates': 'Перевірити оновлення',
  'welcome.subtitle': 'Статистика World of Tanks Blitz — знайдіть гравця, щоб почати', 'welcome.wgVariant': 'Варіант 1 — Увійти через Wargaming', 'welcome.apiVariant': 'Варіант 2 — Увійти за API-ключем / знайти за ніком', 'welcome.apiKey': 'API-ключ Wargaming', 'welcome.saveKey': 'Зберегти ключ', 'welcome.checkKey': 'Перевірити без збереження', 'welcome.keyless': 'Дивитися без ключа', 'welcome.searchNick': 'Пошук за ніком', 'welcome.searchClan': 'Пошук за кланом', 'welcome.find': 'Знайти', 'welcome.findClan': 'Знайти клан', 'welcome.byId': 'Завантажити за ID', 'welcome.loadStats': 'Завантажити статистику', 'welcome.nickPlaceholder': 'Нік гравця', 'welcome.clanPlaceholder': 'Назва або тег клану', // П29RX29-RX11
  'tray.quit': 'Вийти',
  'celeb.win': '🎉 Перемога!',
  'celeb.streak': '🔥 Серія перемог!',
  'celeb.record': '🎉 Новий рекорд!',
  'celeb.master': '🏆 Новий Майстер!',
  'celeb.goal': '🎯 Ціль закрито!',
  'celeb.achievement': '🥇 Нова медаль!',
  'celeb.more': '(+ще {n} святк.)', // ПDH0426D16-VB10
  'notify.close': 'Закрити сповіщення',
  'whatsNew.inVersion': 'Що нового у', // П25CG-PC02/PC03
  'whatsNew.version': 'Версія', // П25CG-PC02/PC03
  'whatsNew.list': 'Що нового: список змін', // П25CG-PC02/PC03
  'common.close': 'Закрити', // П25CG-PC02/PC03
  'common.ok': 'Зрозуміло', // П25CG-PC02/PC03
  'a11y.skipToStats': 'Перейти до статистики', // П25CG-PC02/PC03
  'delta.up': 'зростання', // П25CG-PC02/PC03
  'delta.down': 'зниження', // П25CG-PC02/PC03
  'delta.diff': 'різниця', // П25CG-PC02/PC03
  'notify.replayImportTitle': 'Blitz Stats — імпорт реплеїв',
  'notify.replayImportBody': 'Додано: {added}, пропущено: {skipped}, помилок: {failed}',
  'notify.licenseExcess': 'Файлів ліцензії більше, ніж обробляється за раз: відкладено на наступний запуск: {deferred}, не вмістилося в чергу: {dropped}. Відкладені обробляться під час наступних запусків.',
  'tray.noAccount': 'акаунт не вибрано',
  'tray.wins': 'перемог',
  'tray.loading': 'статистика завантажується',
  'jump.session': 'Сесія',
  'jump.sessionDesc': 'Відкрити сесію Blitz Stats',
  'jump.widgetDesc': 'Показати віджет Blitz Stats',
  'update.available': 'Доступна версія {version}',
  'update.portableDetail':
    'Портативна версія не оновлюється сама — відкрийте вікно застосунку і натисніть «Завантажити інсталятор».',
  'update.detail': 'Відкрийте вікно застосунку і натисніть «Оновити та перезапустити».',
  'update.checkFailed': 'Не вдалося перевірити оновлення — перевірте з’єднання і спробуйте ще раз.', // П24BC-MH06
  'notify.achievement': '🏆 Нове досягнення Blitz Stats',
  'notify.andMore': '…і ще {n}',
  'notify.sessionTitle': 'Blitz Stats — підсумки сесії',
  'notify.sessionBody':
    'Гру закрито ({dur}). Сесія: {battles} {battlesWord}, {wr}% WR, {dmg} сер. шкоди',
  'notify.widgetStays':
    '. Віджет залишився на екрані (авто-приховування вимкнено в налаштуваннях віджета): сховати — меню трея «Сховати віджет і відкрити головне вікно» або гаряча клавіша віджета',
  'notify.updateTitle': 'Blitz Stats — доступна нова версія {version}',
  'notify.updateBody': 'Натисніть «Оновити та перезапустити» у застосунку, коли буде зручно.',
  'notify.battleDone': 'Blitz Stats — бій завершено',
  'notify.victory': 'Перемога',
  'notify.defeat': 'Поразка',
  'notify.damage': 'Шкода',
  'notify.record': ' · 🏆 Новий рекорд шкоди за бій!',
  'notify.battlesBody': '{battles} {battlesWord} · {wins} {winsWord} · шкода {damage}',
  'dialog.gpuTitle': 'Blitz Stats — проблема з графікою',
  'dialog.gpuMsg': 'Графічний драйвер кілька разів уронив вікно застосунку.',
  'dialog.gpuDetail':
    'Перезапустити без апаратного прискорення? Картинка може стати трохи повільнішою, зате вікно перестане бути білим. Повернути прискорення можна в Налаштування → Інше.',
  'dialog.gpuRestart': 'Перезапустити без прискорення',
  'dialog.keepAsIs': 'Залишити як є',
  'dialog.crashTitle': 'Blitz Stats — вікно перестало відповідати',
  'dialog.crashOom': 'не вистачило пам’яті',
  'dialog.crashRender': 'збій рендеру',
  'dialog.crashMsg': 'Вікно застосунку завершилося ({reason}).',
  'dialog.crashDetail':
    'Натисніть «Перезавантажити вікно», щоб відновити інтерфейс. Дані збережено.',
  'dialog.reloadWindow': 'Перезавантажити вікно',
  'dialog.extLinkTitle': 'Зовнішнє посилання',
  'dialog.extLinkMsg': 'Blitz Stats не відкриває зовнішні сторінки з вікна входу.',
  'dialog.extLinkDetailHost':
    'Посилання вело на {host}. Якщо це соцвхід або відновлення пароля, відкрийте сайт Wargaming у звичайному браузері, завершіть дію там, потім поверніться до входу тут.',
  'dialog.extLinkDetailBlocked':
    'Посилання заблоковано. Завершіть дію на сайті Wargaming у звичайному браузері, потім поверніться до входу тут.',
  'dialog.extLinkSuppressed': '(Ще {count} таких посилань придушено.)',
  'dialog.printTitle': 'Друк',
  'dialog.printMsg': 'Не вдалося надрукувати сторінку',
  'dialog.printDetail': 'Перевірте принтер і службу друку Windows.',
  'dialog.printReason': ' Причина: ',
  'dialog.savePageTitle': 'Зберегти сторінку',
  'dialog.dialogOpenMsg': 'Діалог уже відкрито',
  'dialog.dialogOpenDetail':
    'Завершіть або скасуйте вже відкритий діалог збереження і спробуйте ще раз.',
  'dialog.savePageFailMsg': 'Не вдалося зберегти сторінку',
  'dialog.updateFailTitle': 'Blitz Stats — оновлення не встановилося',
  'dialog.updateFailMsg': 'Не вдалося запустити інсталятор оновлення',
  'dialog.updateFailLog': ' Подробиці — у журналі оновлень (updater.log).',
  'dialog.downloadManual': 'Завантажити інсталятор вручну',
  'dialog.openLog': 'Відкрити журнал оновлень',
  'dialog.later': 'Пізніше',
  'dialog.updateRepair':
    'Завантажте інсталятор вручну і запустіть його поверх — налаштування збережуться.',
  'dialog.closeAppTitle': 'Blitz Stats — закрийте застосунок',
  'dialog.closeAppMsg':
    'Інсталятор оновлення вже запущено. Закрийте застосунок (трей → «Вийти»), щоб встановлення продовжилося.',
  'dialog.loadFailTitle': 'Blitz Stats — не вдалося завантажити вікно',
  'dialog.loadFailMsg':
    'Не вдалося завантажити інтерфейс застосунку ({desc}). Перезапустіть застосунок; якщо помилка повторюється — перевстановіть Blitz Stats.',
  'dialog.errorWord': 'помилка',
  'dialog.restart': 'Перезапустити',
  'dialog.closeQ': 'Закрити Blitz Stats?',
  'dialog.closeDetail':
    '«В трей» — застосунок залишиться запущеним, віджет і сповіщення продовжать працювати.',
  'dialog.toTray': 'В трей',
  'dialog.closeDetailNoTray':
    'Значок у треї недоступний, тому згорнути застосунок у трей не можна: вікно можна лише закрити з виходом або залишити відкритим.', // П27HC-XQ03
  'dialog.trayGone':
    'Значок у треї зник, поки був відкритий діалог, тому згорнути в трей не вийшло. Вікно залишилося відкритим, вибір не запам’ятався.', // ПDH1109D15-YY04
  'dialog.cancel': 'Скасувати',
  'dialog.remember': 'Запам’ятати вибір',
  'dialog.hangTitle': 'Blitz Stats — вікно зависло',
  'dialog.hangMsg': 'Вікно застосунку кілька разів перестало відповідати.',
  'dialog.hangDetail': 'Перезапустіть Blitz Stats. Дані збережено.',
  'dialog.widgetFailTitle': 'Blitz Stats — віджет не завантажився',
  'dialog.widgetFailMsg':
    'Не вдалося завантажити віджет ({desc}). Відкриється повне вікно застосунку.',
  'dialog.openFull': 'Відкрити повне вікно',
  'dialog.closeAppBtn': 'Закрити застосунок',
  'dialog.safeTitle': 'Blitz Stats — безпечний режим',
  'dialog.safeMsg': 'Застосунок кілька разів падав під час запуску.',
  'dialog.safeDetail':
    'Увімкнено безпечний режим: програмний рендер замість апаратного прискорення, сирі функції тимчасово вимкнено, перевірка цілісності файлів запущена у фоні. Статистика і налаштування не постраждали. Якщо падіння повторяться, перевстановіть застосунок поверх — налаштування збережуться.',
  'dialog.noWriteTitle': 'Blitz Stats — немає запису в теку застосунку',
  'dialog.noWriteMsg':
    'Застосунок не може записати службовий файл захисту від повторних падінь ({desc}).',
  'dialog.noWriteDetail':
    'Перевірте місце на диску і права на теку застосунку, чи не блокує запис антивірус. Без запису автоматичний безпечний режим за повторних падінь не увімкнеться.',
  'dialog.deleteAllBtn': 'Видалити всі дані', 'dialog.deleteAllQ': 'Видалити всі дані застосунку?', 'dialog.deleteAllDetail': 'Налаштування, ключі, ліцензію, історію боїв, знімки, логи й черги цього застосунку буде безповоротно видалено, потім застосунок закриється. Це не можна скасувати.', 'dialog.deleteAllCancelled': 'Видалення скасовано.', /* П29TI29-TI04 */
  'dialog.resetSessionBtn': 'Скинути сесію',
  'dialog.resetSessionQ': 'Скинути поточну сесію?',
  'dialog.resetSessionDetail':
    'Відлік сесії почнеться заново. Будуть втрачені: бої, перемоги і шкода поточної сесії, історія боїв сесії, останній бій і його розбір, танки сесії почнуть відлік заново. Не зачеплені: кар’єра, акаунт, знімки за днями, налаштування і ліцензія.',
  'dialog.importLicenseQ': 'Імпортувати ліцензію з файлу?',
  'dialog.importLicenseDetail':
    'Поточна ліцензія на цьому ПК буде замінена резервною копією з файлу; збережений ключ більше не зберігатиметься, доступ — лише до строку офлайн-токена копії:\n', // П28JQ KB02
  'dialog.importBtn': 'Імпортувати',
  'dialog.gpuOffMsg': 'Апаратне прискорення буде вимкнено після перезапуску.',
  'dialog.gpuOnMsg': 'Апаратне прискорення буде увімкнено після перезапуску.',
  'dialog.restartNow': 'Перезапустити зараз',
});

// П21DROP: drop-словарь трёх языков — в section-a-i18n2-230.js.
require('./section-a-i18n2-230.js').applyDropI18n(I18N);

module.exports = { I18N };
