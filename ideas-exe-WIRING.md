> **SUPERSEDED (12.12.2026, ПCD10-230):** идеи подключены в 2.2.6+;
> discord-rpc уже в dependencies, ocr-scout — сознательно отключённый
> скелет (риск бана по правилам честной игры; живой OCR составов перед
> боем не делать). Номера строк ниже устарели.

# Blitz Stats (.exe) — подключение идей 2.2.5: WIRING

> ✅ **ПОДКЛЮЧЕНО в 2.2.6 (10 Dec 2026 ~19:00 CET)** — все 10 модулей
> вживлены в `main.js` / `preload.js` / `renderer/index.html`, тесты
> 18/18 ×3, живой прогон под xvfb зелёный. Детали — в разделе
> «Подключение в живом дереве (2.2.6)» отчёта
> `~/workspace/blitz-stats-ideas-exe-report-2026-12-10.md`.
> План ниже остаётся как документация архитектуры (номера строк
> main.js/index.html — на 10 Dec 2026 ~15:00 CET, v2.2.5; фактические
> строки wiring — в отчёте).

> ⚠️ **Координатор сейчас правит `main.js` и `renderer/index.html` (баги 2.2.5).**
> Поэтому `main.js` и `index.html` в этом заходе НЕ тронуты.
> Все новые фичи — отдельные модули в `src-build/`, готовые к подключению.
> Этот файл — точная инструкция, куда вставить `require`, IPC и UI.
> Номера строк — по `main.js`/`index.html` на 10 Dec 2026 (~15:00 CET, v2.2.5).

Новые модули (все `node --check` чистые, self-test 18/18 × 3 запуска):

| Модуль | Идея | Статус |
|---|---|---|
| `discord-rpc.js` | №3 Discord Rich Presence | готов (нужен `npm i discord-rpc` + Client ID владельца) |
| `hotkeys.js` | №4 Горячие клавиши виджета | готов |
| `game-detect.js` | №5 Автодетект запущенной игры | готов |
| `ocr-scout.js` | №2 OCR-скаут состава боя | **каркас** (нет OCR-движка, см. ниже) |
| `quests.js` | №13 Свои достижения/квесты | готов |
| `trend.js` | №14 Тренд-аналитика формы | готов |
| `tank-compare.js` | №15 Сравнение танков лоб в лоб | готов |
| `speech.js` | №20 Озвучка «Умного разбора» | готов (renderer) |
| `farm.js` | №24 частично (опыт за бой; кредиты — нет) | готов |
| `tools/ideas-exe-selftest.js` | самотест всех модулей | `node tools/ideas-exe-selftest.js` |

---

## 0. Общее: require (main.js, строки 19–30)

Рядом с существующими `require` (`celebrate.js` — стр. 19, `TankSpecs` — стр. 22,
`ReplayParser` — стр. 23) добавить:

```js
const DiscordRPC = require('./discord-rpc.js');   // №3
const Hotkeys = require('./hotkeys.js');           // №4
const GameDetect = require('./game-detect.js');    // №5
const OcrScout = require('./ocr-scout.js');        // №2 (каркас)
const Quests = require('./quests.js');             // №13
const Trend = require('./trend.js');               // №14
const TankCompare = require('./tank-compare.js');  // №15
const Farm = require('./farm.js');                 // №24 (опыт)
```

`speech.js` — НЕ в main: это renderer-модуль (Web Speech API есть только
в окне Chromium). Подключать в `index.html` как `<script src="speech.js">`
или через `preload.js` (см. §8).

Новые настройки в `store.settings` (объект `store`, `main.js` стр. 480–481,
дефолты — в той же строке, где `notifyAfterBattle: true, battlePopups: true`):

```js
discordEnabled: false, discordClientId: '',
widgetHotkey: 'CommandOrControl+Shift+B',
autoDetectGame: true, autoSessionOnGameLaunch: true,
speechEnabled: false, speechRate: 1,
questsUnlocked: {},   // {questId: ISO-дата}
```

Все новые `saveSettings`-поля проходят через существующий
`ipcMain.handle('save-settings', ...)` (`main.js` стр. 9511) — отдельные
обработчики не нужны, только чтение из `store.settings` в местах ниже.
В `getState()` (`main.js` стр. 2072) добавить в объект `settings:` те же
поля (рядом с `notifyAfterBattle`/`battlePopups`, стр. ~2094) и новые
секции `quests`, `trend`, `farm` — см. §§5–7, 9.

---

## 1. №3 Discord Rich Presence — `discord-rpc.js`

**Зависимость (один раз, в `src-build/`):** `npm install discord-rpc`
(бесплатная библиотека, MIT). Без неё модуль честно возвращает
`{ok:false, reason:'not-installed'}` — приложение не падает.

**Регистрация приложения — делает ВЛАДЕЛЕЦ руками, не код:**
инструкция — в `DISCORD_SETUP` внутри модуля:
1. https://discord.com/developers/applications → New Application «Blitz Stats».
2. Скопировать Application ID (= Client ID).
3. Rich Presence → Art Assets → загрузить логотип с ключом `blitz_logo`
   (до 300 ассетов бесплатно).
4. Client ID вставить в настройки Blitz Stats, включить Rich Presence.
5. Discord должен быть запущен на том же ПК.

**Подключение в main.js** — после `createMainWindow()` / инициализации store
(любое место после того, как `store.settings` загружен, напр. рядом с
созданием трея, стр. ~1646):

```js
const discordPresence = DiscordRPC.createDiscordPresence({
  log: (m) => console.log(m),
  getEnabled: () => !!store.settings.discordEnabled,
  getClientId: () => store.settings.discordClientId || '',
});
discordPresence.start(); // при старте; при смене настроек — stop()+start()
```

**Обновление статуса** — в `broadcast()` (`main.js` стр. 2173), после
`refreshTrayMenu()`:

```js
if (store.settings.discordEnabled) discordPresence.update({
  nickname: store.settings.nickname,
  tankName: currentSessionTankName(), // имя танка текущей сессии, если есть
  session: sessionStats(),
  startedAt: store.session && store.session.startedAt,
});
```

**Выключение** — в `app.on('before-quit')` / `quitting`: `discordPresence.stop()`.

**UI (index.html):** в шаблон настроек (`return \`<h2>⚙ Настройки</h2>...\``,
стр. ~1772) — карточка «Discord»: чекбокс `discordEnabled`, поле
`discordClientId`, текст статуса из `discordPresence.status()`
(нужен IPC `discord-status` → `ipcMain.handle`, рядом с остальными
`ipcMain.handle` в конце main.js, стр. ~9588–9662) и кнопка «Как настроить»
с текстом `DISCORD_SETUP`.

---

## 2. №4 Горячие клавиши виджета — `hotkeys.js`

Electron `globalShortcut` (уже доступен в main). По умолчанию
`Ctrl+Shift+B` (`DEFAULT_ACCELERATOR`).

**Подключение в main.js** — после создания окон (напр. после `setWidgetMode`
определён, стр. 5381) и при старте приложения:

```js
const { globalShortcut } = require('electron'); // добавить в деструктуризацию стр. 15
function applyWidgetHotkey() {
  Hotkeys.unregisterAllHotkeys(globalShortcut);
  const res = Hotkeys.registerHotkeys(globalShortcut, Hotkeys.defaultHotkeyDefs(store.settings, {
    toggleWidget: () => setWidgetMode(!widgetMode),
  }));
  hotkeyStatus = res['toggle-widget']; // показать в настройках
}
applyWidgetHotkey(); // при старте
```

**Смена комбинации** — в `save-settings` (стр. 9511): после сохранения
`store.settings.widgetHotkey` вызвать `applyWidgetHotkey()` заново.
Если `res.ok === false` — в UI настроек показать `res.message`
(«Комбинация уже занята…» / «неверная комбинация»), а не молчать.
Валидация: `Hotkeys.isValidAccelerator(acc)` — одна клавиша без
модификатора запрещена (перехватила бы игру).

**Выключение** — `app.on('will-quit')`: `Hotkeys.unregisterAllHotkeys(globalShortcut)`.

**UI (index.html):** в настройках виджета (карточка рядом со строкой
«Размер и прозрачность запоминаются…», стр. ~1739): поле ввода комбинации
+ строка статуса (зарегистрирована / конфликт / неверна).

---

## 3. №5 Автодетект запущенной игры — `game-detect.js`

Только чтение списка процессов (`tasklist /FO CSV /NH`), игра не трогается.

**Подключение в main.js** — при старте приложения (после загрузки store):

```js
const gameWatcher = GameDetect.createGameWatcher({
  pollMs: 5000,
  onLaunch: (ev) => {
    if (!store.settings.autoDetectGame) return;
    if (store.settings.autoSessionOnGameLaunch) startTracking(); // стр. 3250
    // пометка: сессия начата автоматически, а не вручную
  },
  onExit: (ev) => {
    if (!store.settings.autoDetectGame) return;
    // ev.durationMin — сколько длилась игра; показать «Итоги сессии»:
    showSessionSummaryPopup(sessionStats(), ev); // попап как battlePopups, стр. 5365
  },
});
gameWatcher.start();
```

`startTracking()` — стр. 3250 (уже есть). Итоги при выходе — через тот же
механизм попапов, что `notifyAfterBattle` (стр. 4732) / `battlePopups`
(стр. 5365): маленький попап «Итоги сессии: N боёв, X% WR, Y ср. урона».

**Точность имён процессов:** `KNOWN_NAMES` в модуле —
`wotblitz.exe` (Steam), `blitz.exe`, `wotblitz_uwp.exe` (MS Store) +
эвристика «blitz» в имени. При первом запуске вотчер пишет найденное имя
в лог — проверить на реальном ПК пользователя и при необходимости
дополнить список.

**UI:** в настройках — чекбокс «Начинать сессию автоматически при запуске
игры» (`autoDetectGame`, по умолчанию вкл.).

---

## 4. №2 OCR-скаут состава боя — `ocr-scout.js` (КАРКАС)

**Статус: каркас, не готовый сканер.** Готово: геометрия ростера 7×7
(`rosterGeometry`), чистка ников, точное сопоставление (только exact-match,
дубликаты — воздержаться), агрегаты команд (`teamStrength`), конвейер
`scanBattleScreenshot()`. **Не хватает: OCR-движка.** В Electron нет
встроенного OCR. Варианты (на выбор координатора, оба бесплатны):
- `npm install tesseract.js` (MIT) + `tesseract.js` скачает traineddata
  (~30 МБ) при первом запуске — чистый JS, без внешних .exe;
- внешний `tesseract.exe` (Apache 2.0) рядом с приложением.
Модуль принимает движок как функцию `ocr(imagePath, geometry) -> {names[14]}` —
подключить одной строкой, когда зависимость появится. Без движка
`scanBattleScreenshot()` честно возвращает `{ok:false, reason:'ocr-not-installed'}`
с инструкцией, а не врёт.

**Подключение в main.js** — новые IPC рядом с остальными (конец main.js,
стр. ~9588–9662):

```js
ipcMain.handle('scout-battle', async (e, imagePath) => OcrScout.scanBattleScreenshot({
  imagePath,
  width: 1920, height: 1080,
  ocr: ocrEngine, // undefined, пока нет tesseract.js
  lookup: (nick) => exactNicknameLookup(nick), // WG account/list type=exact + сверка
  fetchStats: async (ids) => fetchPlayersStats(ids), // account/info + tanks/stats, кэш
}));
ipcMain.handle('scout-pick-image', async () => { // dialog.showOpenDialog, PNG/JPG
  const r = await dialog.showOpenDialog(mainWin, { filters: [{ name: 'Скриншоты', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
  return r.canceled ? null : r.filePaths[0];
});
```

`exactNicknameLookup`: `account/list` с `type=exact`, затем сверка
`nickname.toLowerCase() === nick.toLowerCase()` и единственность —
иначе `null` (модуль сам воздержится).

**UI (index.html + preload.js):** кнопка «Сканировать бой» (вкладка
«Сессия» или «Статистика», рядом с сессией): выбрать скриншот →
таблица 14 строк (ник, винрейт, ср. урон, статус: доверено / не распознано /
точного совпадения нет) + сила команд («своя команда сильнее» и т.п.).
В `preload.js` добавить `scoutBattle: (p) => ipcRenderer.invoke('scout-battle', p)`
и `scoutPickImage: () => ipcRenderer.invoke('scout-pick-image')`
(рядом с остальными, напр. после `recordBattle`).

**Правила безопасности (не нарушать):** только скриншот, выбранный игроком.
Никакого автозахвата экрана, оверлея поверх игры, чтения памяти/файлов игры.
BlitzPredict (https://blitzpredict.info/) делает ровно так же: ручной
скриншот, локальный OCR, только точные совпадения.

---

## 5. №13 Свои достижения/квесты — `quests.js`

Свои значки, НЕ знаки классности WG. 14 квестов: бои 100/1000/10000/25000,
100/500 боёв на одном танке, серии 5/10 побед, урон 5000/10000 за бой,
7 фрагов, 30 боёв за сессию, выживаемость 60%+, точность 85%+.

**Подключение в main.js:**

```js
// После каждого обновления статистики — в broadcast() (стр. 2173) или
// в applyBattleRecords() (стр. 2377):
const questData = { career: store.career, topTanks: store.topTanks, sessionBattles: store.sessionBattles, maxBattleDamage: store.maxBattleDamage };
const fresh = Quests.newlyUnlocked(questData, store.settings.questsUnlocked || {});
fresh.forEach((id) => { store.settings.questsUnlocked[id] = new Date().toISOString(); });
if (fresh.length) { saveStore(); showQuestPopup(fresh); } // попап как battlePopups
```

**В `getState()` (стр. 2072):** добавить `quests: Quests.evaluateQuests(questData, store.settings.questsUnlocked || {})`.

**UI (index.html):** новая вкладка «Квесты» в `tabnav` (стр. 1305) или
секция на вкладке «Статистика»: сетка значков (иконка ◆/▣/▲/✦/★/●/◐/◎,
название, прогресс `progress/target`, дата открытия). Стиль — свой,
без иконок знаков WG.

---

## 6. №14 Тренд-аналитика формы — `trend.js`

Стрелка ▲/▼/► за 7 дней рядом с винрейтом. Минимум 20 боёв, иначе
«мало данных». Источник: `store.snapshots` (`recordSnapshot`, стр. 1798:
`{date, regularBattles, wins, damageDealt}`); запасной путь — пополам
по `sessionBattles`.

**Подключение в main.js — в `getState()` (стр. 2072):**

```js
trend: Trend.computeTrend({ snapshots: store.snapshots, sessionBattles: store.sessionBattles }),
```

**UI (index.html):** рядом с винрейтом и средним уроном в шапке статистики:
`trend.text` («▲ +1,2 п.п. — форма растёт») или `trend.message`
(«Мало данных: нужно минимум 20 боёв за 7 дней»). Цвет стрелки:
▲ зелёный, ▼ красный, ► нейтральный. Никаких графиков не требуется
в первой версии (мини-график последних сессий — позже, данные уже есть).

---

## 7. №15 Сравнение танков лоб в лоб — `tank-compare.js`

ТТХ — только из `tank-specs.js` (уже подключён, стр. 22; 724 танка,
BlitzKit game files 11.22.0.1379, базовые значения). Средние по серверу —
из `blitzkit-averages.json` (уже в `src-build/`; адаптер `blitzkitAverage`
внутри модуля: `mu.d/mu.b` — ср. урон, `mu.w/mu.b` — винрейт).
Статистика игрока — из `tanks/stats` (уже есть в `topTanks`/per-tank).

**Подключение в main.js** — новый IPC рядом с `get-tank-profile`
(конец main.js, стр. ~9588–9662):

```js
ipcMain.handle('compare-tanks', async (e, aId, bId) => TankCompare.compareTanks(aId, bId, {
  specs: TankSpecs,
  averages: require('./blitzkit-averages.json'),
  statsA: perTankStats(aId), // из уже загруженных tanks/stats (topTanks/vehiclesView)
  statsB: perTankStats(bId),
  names: tankNameMap, // FALLBACK_TANK_META / encyclopedia/vehicles
}));
```

`perTankStats(tankId)` — найти в уже загруженных данных танков
(`store.topTanks` / `vehiclesView`); если танка нет в данных — `null`,
модуль покажет «нет данных», а не ноль.

**UI (index.html + preload.js):** вкладка/карточка «Сравнение танков»:
два селекта танков + таблица строк (`rows`: группа ТТХ / Моя статистика /
Средние по серверу; колонки A/B, подсветка `better: 'a'|'b'|'tie'`).
Под таблицей — `attribution` из модуля. В `preload.js`:
`compareTanks: (a, b) => ipcRenderer.invoke('compare-tanks', a, b)`.

---

## 8. №20 Озвучка «Умного разбора» — `speech.js` (renderer)

Web Speech API, бесплатно, без ключа. Модуль — UMD, подключается
**в `index.html`** (не в main): `<script src="speech.js"></script>`
рядом с остальными скриптами, или через `preload.js` (только
`contextBridge`, без `fs` — см. шапку `preload.js`).

**UI (index.html):** кнопка «🔊 Прослушать разбор» рядом с текстом
«Умного разбора» (карточка «🧠 Умный разбор после боя», `main.js`
стр. 3010 генерирует её HTML; текст разбора — `store.aiSessionAnalysis.text`
/ `store.aiAccountAnalysis.text`, стр. 4104/4163):

```js
// в обработчике кнопки (renderer):
const r = BlitzSpeech.speak(S.aiSessionAnalysis.text, { rate: S.settings.speechRate || 1 });
if (!r.ok) showToast(r.message); // напр. «русских голосов в системе нет»
```

Кнопка «Стоп» — `BlitzSpeech.stop()`. Настройка `speechEnabled` /
`speechRate` — в настройках ИИ (карточка рядом с `inAiProvider`,
`index.html` стр. 2152). Текст перед озвучкой чистится
(`stripForSpeech`: без `*`, `#`, markdown) — звёздочек в голосе нет.
Если русского голоса нет — `speak()` возвращает `{ok:true, russianVoice:false}`,
UI честно пишет «озвучено системным голосом (русского нет)».

---

## 9. №24 частично — фарм по опыту — `farm.js`

Кредиты за бой API не отдаёт (см. «Проверки» ниже) — модуль считает
только средний опыт за бой (`xp / battles` из `tanks/stats.all`).

**Подключение в main.js — в `getState()` (стр. 2072) или отдельным IPC:**

```js
farm: {
  note: Farm.FARM_NOTE,
  topByXp: Farm.rankFarmTanks(perTankStatsList, 20), // топ танков по опыту за бой
  credits: Farm.creditsPerBattle(), // всегда {ok:false} — честный отказ в UI
},
```

**UI:** в карточке танка / вкладке «Техника»: «Средний опыт за бой: N»
+ подпись `FARM_NOTE` («зависит от премиума и бустеров — API их не
разделяет»). Кредиты НЕ показывать нигде — нет данных.

---

## 10. Что НЕ подключать сейчас (отложено, см. отчёт)

- №6 публичный API + MCP, №7 сезонный лидерборд, №8 3D-броня (только ссылка,
  шаблон URL BlitzKit не проверен — не гадать), №9 сборки, №10 баффы/нерфы,
  №11 «Угадай танк», №12 тир-лист, №16 тепловая карта года, №17 Web Push,
  №18 Open Graph, №19 мультиязычность, №21 виджет-обои (WorkerW) —
  это зона сайта/других агентов или низкий приоритет; в .exe не входят.
- №1 оконные винрейты, №22 Overwolf, №23 журнал боёв, №24 кредиты —
  см. «Проверки» ниже.

---

## Проверки 1/22/23/24 (10 Dec 2026, без ключа пользователя, только документация)

### №1 Оконные винрейты 30/90/365 из API WG — ❌ ЗАКРЫТА (полей в API нет)

- В игре — да: обновление 11.17 от 11.02.2026 добавило винрейты за 30/90/365
  дней в профиле («Statistics now show stats for last 30, 90, and 365 days» —
  https://wot-blitz.fandom.com/wiki/Game_Updates ;
  https://ranksurge.games/blogs/news/wot-blitz-stats-explained ;
  https://joinkult.gg/games/world-of-tanks-blitz/patches/world-of-tanks-blitz-update-7f8b022c).
- В публичном API — нет. Полный список полей `wotb/account/info`
  (структура `AccountInfo`, зеркало официальной документации):
  `statistics` содержит только `all`, `clan`, `rating` (рейтинговые бои) —
  никаких окон 30/90/365:
  https://pkg.go.dev/github.com/IceflowRE/go-wargaming/v4/wargaming/wotb
  (строки AccountInfo: `All` — battles/wins/losses/xp/damage_dealt…;
  `Rating` — battles/wins/mm_rating/current_season…).
  То же подтверждает тип `AccountStatistics` в `wotblitz@1.3.2`:
  https://app.unpkg.com/wotblitz@1.3.2/files/wotblitz.d.ts
  (spotted, max_xp, wins, losses, battles, damage_dealt, xp… — окон нет).
  Официальная справка метода:
  https://developers.wargaming.net/reference/all/wotb/account/info/
- Вывод: окна считаются только клиентом игры. Периоды 30/90/365 остаются
  на ежедневных снэпшотах (серверных + локальных). Перепроверить при
  следующем крупном обновлении API (если WG добавит поля — один запрос
  `account/info` с ключом пользователя покажет их сразу).

### №22 Overwolf — ❌ НЕ СТРОИТЬ (исследовано, отдельный продукт)

- Overwolf требует одобрения идеи приложения ДО разработки, иначе
  приложение считается non-compliant:
  https://dev.overwolf.com/ow-native/getting-started/guidelines-and-requirements/
- Запрещено: приложения только для себя; телеметрия/WebSocket/bridge-приложения
  (ценность должна быть в самом десктоп-приложении, а не во внешнем сайте);
  приложения без полноценного десктоп-окна (один оверлей — нельзя);
  приложения НЕ полностью на ow-native/ow-electron.
- Обязательно: монетизация инструментами Overwolf («Non-monetized apps
  won't be approved») — конфликтует с правилом пользователя «всё бесплатно,
  $0, без вложений». Сторонняя монетизация запрещена.
- Оверлеи: нельзя закрывать UI игры и показывать их во время активного боя —
  только на экранах загрузки и после боя:
  https://dev-staging-secondary.overwolf.com/ow-electron/guides/game-compliance/overview/
  (это, кстати, подтверждает легальность OCR-скаута именно на загрузке).
- Отдельно: нужно соблюдение ToS самой игры; одобрение издателя может
  потребоваться отдельно. В Blitz на OverwolfDB всего 1 приложение (BUFF).
- Вывод: Blitz Stats как Overwolf-приложение — это отдельный продукт
  (переписывание на ow-electron + одобрение + обязательная монетизация),
  не часть 2.2.5. Не строить. Пересмотреть только если пользователь
  захочет отдельный продукт и согласится с монетизацией Overwolf.

### №23 Журнал боёв с картами — ✅ ДЕЛАТЬ, но через реплеи + OCR (логов нет)

- API WG карт не отдаёт — подтверждено полями `account/info` и
  `tanks/stats` (см. №1/№24): ни `map`, ни `arena` там нет.
- Лог-файлов с итогами боёв у Blitz на Windows НЕТ (в отличие от PC WoT,
  где есть dossier + battle-файлы:
  https://www.wotnumbers.com/ug/9/ — это про PC WoT, не Blitz).
  Поиск не нашёл ни одного документированного лога Blitz с результатами боя.
- ✅ Честный путь №1 — реплеи `.wotbreplay` (уже есть в проекте!):
  `src-build/replay-parser.js` (порт wotbreplay-parser, MIT) уже парсит
  `meta.json` (mapId/mapName) и `battle_results.dat` (победитель, урон,
  фраги, опыт, КРЕДИТЫ за бой, игроки). Реплей — файл, который игра сама
  записывает для игрока (если в настройках игры включены реплеи);
  чтение своих файлов — не чтение памяти и не внедрение.
  В `main.js` уже есть `store.replayFeed` и импорт реплеев (стр. ~3801–3831).
  Осталось: автовыбор папки реплеев (Steam/MS Store) + автоимпорт новых
  файлов + журнал «карта → винрейт/урон» из `replayFeed` (данные уже есть).
- ✅ Честный путь №2 — OCR послебоевого экрана (тот же движок, что №2):
  игрок сам делает скриншот итогов боя, OCR читает карту/танк/урон/результат.
- ❌ Запрещено: чтение памяти процесса, DLL-инъекции, моды в файлы игры,
  парсинг игровых ассетов (как Tankopedia-экстрактор — отсеяно в идеях).
- Вывод: журнал боёв — делать на базе существующего `replay-parser.js`
  + OCR как запасной путь. Карты НЕ выдумывать: нет реплея/скриншота —
  боя нет в журнале.

### №24 Фарм-эффективность (кредиты/опыт за бой) — ◐ ЧАСТИЧНО (опыт — да, кредиты — нет)

- Доказательства — полный список полей `wotb` (см. №1):
  https://pkg.go.dev/github.com/IceflowRE/go-wargaming/v4/wargaming/wotb
  - `tanks/stats` (`AccountTankstats.All` / `TanksStats.All`): battles,
    wins, losses, damage_dealt, damage_received, frags, shots, hits,
    survived_battles, xp (суммарный опыт), max_xp. **Поля credits — нет.**
  - `account/info` (`AccountInfo.Statistics.All`): те же поля + `xp`.
  - `account/info` (`Private`): `credits` — это ТЕКУЩИЙ БАЛАНС аккаунта,
    требует `access_token` (приватные данные); `gold`, `free_xp` — тоже
    балансы, не заработок за бой.
  - Тип `AccountStatistics` в `wotblitz.d.ts` подтверждает тот же набор
    (xp есть, credits нет):
    https://app.unpkg.com/wotblitz@1.3.2/files/wotblitz.d.ts
- Вывод:
  - ✅ Средний опыт за бой = `xp / battles` — считается, модуль `farm.js`
    готов (`xpPerBattle`, `rankFarmTanks`), подпись про премиум/бустеры обязательна.
  - ❌ Средние кредиты за бой из API — невозможны, не выдумывать.
  - ✅ Бонус: кредиты за КОНКРЕТНЫЙ бой есть в реплеях
    (`battle_results.dat` — см. №23 и `replay-parser.js`): фарм по кредитам
    можно считать из журнала реплеев, когда он заработает, а не из API.
