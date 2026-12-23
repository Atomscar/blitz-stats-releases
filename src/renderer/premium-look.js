// Blitz Stats — Premium Look 1.0.2 (пункты 25–30). Общий модуль сайта (blitz-stats-web/premium-look.js) и .exe
// (blitz-stats-exe-v2/src-build/renderer/premium-look.js): структура и API одинаковы. Распил 2.3.0: разделы 25–27 — premium-look-core.js
// (грузится перед этим файлом, в Node — require ниже), здесь 28a–28d. UMD: браузер (window.PremiumLook) + Node (module.exports, для тестов).
// Лицензии: - Иконки Lucide 1.89.0 — ISC (см. vendor/lucide-LICENSE.txt и THIRD-PARTY-NOTICES.md). Из 29 вендоренных иконок 7 — производные от
//   Feather (MIT, Cole Bemis): check, clipboard, command, download, moon, search, x. Атрибуция — в THIRD-PARTY-NOTICES.md и на экране
//   «О программе» / в настройках («Остальное»). - game-icons.net (CC BY 3.0) и Kenney UI Pack (CC0) НЕ используются:
//   свои SVG классов танков точнее повторяют игру, а Kenney — растровый набор, чуждый чистому интерфейсу статистики (см. README, п. 26).
// - uisfx НЕ используется: текущий синтез уже без файлов и работает; здесь только семантический слой поверх него (см. SEMANTIC_CUES).
// - html-to-image / html2canvas НЕ используются: PNG-карточка остаётся canvas-рендером P2 (см. README, п. 29).
// - Hover-звук НЕ делается — запрет зафиксирован (см. README, п. 27/28). Секретов в файле нет.
((global, Core) => {
  var VERSION = '1.0.2';
  // ---- 28a. Silent success: тосты/плашки только для ошибок ---- В приложении нет отдельного тоста — есть одна строка updateMsg
  // (блок .notice). Успех теперь НЕ показывается: само состояние интерфейса (сохранённое значение, сменившаяся тема, обновлённые
  // цифры) — подтверждение. Ошибки и «загружаю…» показываются как раньше. Классификатор — по тексту, чтобы не переписывать ~30 мест присвоения
  // updateMsg: сначала отсекаются ошибки и загрузка, потом — успех. ПРЕНД-C8: отрицания успеха — ошибки, а не silent success:
  // «не включено», «не сохранено», «Обновлено, но ключ не сохранён» обязаны показываться пользователю.
  var ERROR_MARKERS = (
    'не удалось|ошибк|не загрузи|не сохрани|отменено|не включ|не сохран|не сброш|не обновл|' +
    'не загруж|не смен|не выключ|не примен|не деактив|не нача|не пройден|заблокирован|' +
    'не применён|не применен'
  ).split('|');
  var SUCCESS_MARKERS = (
    'обновлен|обновлена|обновлено|обновлены|сохранён|сохранена|сохранено|сохранены|сохранен|' +
    'сменён|сменена|сменено|сменен|включён|включена|включено|включен|выключен|выключена|' +
    'выключено|сброшена|сброшен|сброшено|загружен|загружена|загружено|загружены|вышли из|' +
    'деактивирована|применён|применена|данные обновлены|ключ сохранён|ключ изменён'
  ).split('|');
  // ПАW6-230: частичный успех и побочный эффект показываются пользователю.
  var SIDE_EFFECT_MARKERS = (
    'не заверш|данные старые|старые данные|сессия сброш|сброшена сессия|частично|потерян|' +
    'потеряна|потеряно|предупрежден|однако|не всё|не все|сброшен|обновляйте|найдите|введите|' +
    'нажмите|прежний|требуется перезапуск|перезапуск|не полностью|не было сохранено|' +
    'не сохранено|загружено 0|0 танков|ни одного танка|истёк|истек|истекает|перезапустите|' +
    'перезапустить|требуется действие|внимание|закончил|закончилась|не удал|недоступ|' +
    'недействител|запрещ|устаревш|могут быть|0 из |будет |будут |завтра|' +
    // JC6-230: успех с побочным эффектом не прячется.
    'не найден|не найдена|требуется|отсутству|не изменил|без изменений|откат|' +
    'пустая|пустой|пустое|пустые|не работает|ничего не|недоступн|' +
    'не отправл|не синхронизир|только локально|без облака|в облако не|' + // DH1419D16-ZDY04 частичный успех без облачной копии не прячется
    'вчера|позавчера|в прошлом году|прошлогодн|на прошлой неделе|в прошлом месяце'
  ) // DH1419D16-ZDY04 устаревший успех не прячется, как «N назад»
    .split('|');
  function isSilentSuccess(msg) {
    if (!msg || typeof msg !== 'string') return false;
    var m = msg.toLowerCase();
    var has = (list) => list.some((marker) => m.indexOf(marker) !== -1);
    if (has(ERROR_MARKERS) || has(SIDE_EFFECT_MARKERS)) return false;
    // KU08-230: «обновлено: 0 боёв» и «обновлены 3 дня назад» — не тихий успех.
    if (/(^|\D)0\s*(боёв|боев|боя|танков|записей|медалей)/.test(m)) return false;
    if (/(^|[\s,;])назад([\s,;.!]|$)/.test(m)) return false;
    if (/(^|[\s,;])но\s/.test(m)) return false; // «обновлено, но сессия сброшена»
    // ER08: отрицание перед маркером успеха — ошибка, не silent success: «не были обновлены», «не был сохранён», «не вышли», «необновлено».
    if (
      /(^|[\s,;])не\s+(был[а-я]*\s+)?[а-я]*(обновл|сохран|включ|выключ|загруж|смен|сброш|примен|деактив|нача|вышл|заверш)/.test(
        m,
      )
    )
      return false;
    if (/(^|[\s,;])не(обновл|сохран|включ|выключ|загруж|смен|сброш|примен)/.test(m)) return false;
    return has(SUCCESS_MARKERS);
  }
  // ---- 28b. Дельта-подсветка изменившихся чисел ---- render() полностью пересоздаёт DOM, поэтому сравнение — по порядку
  // элементов .val: снимок текстов до перерисовки, подсветка после. Подсвечиваются только ИЗМЕНИВШИЕСЯ значения; при первой загрузке (снимка нет) ничего не мигает.
  function noteSwallowed(e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  function valKey(el) {
    try {
      if (el && typeof el.getAttribute === 'function') {
        var k = el.getAttribute('data-flash-key');
        if (k) return k;
      }
      if (el?.id) return '#' + el.id;
    } catch (_e) {
      /* нет DOM */ noteSwallowed(_e);
    }
    return null;
  }
  function snapshotVals(doc) {
    var out = [];
    try {
      var nodes = doc.querySelectorAll('.val');
      // HN19-230: кап снимка — 100k узлов не уезжают в память/рендер.
      var snapLimit = Math.min(nodes.length, 10000);
      for (var i = 0; i < snapLimit; i++) {
        try {
          out.push({ k: valKey(nodes[i]), t: nodes[i].textContent });
        } catch (_e2) {
          /* битый узел пропущен (ПCU-230) */ noteSwallowed(_e2);
        }
      }
    } catch (_e) {
      /* нет DOM — тесты/Node */ noteSwallowed(_e);
    }
    return out;
  }
  function flashChanged(doc, prev) {
    if (!prev?.length) return 0;
    var n = 0;
    try {
      var nodes = doc.querySelectorAll('.val');
      // ПРЕНД-C8: сравнение по ключу элемента, а не по позиции — вставка в начало не мигает всем. Без ключей — мультисет текстов:
      // неизменённые значения не мигают, мигает только новое/изменённое. HN20-230: мультисеты на Map-счётчиках — O(n), не indexOf+splice O(n^2).
      var prevByKey = new Map(); // key -> {counts:Map,total}
      var prevTexts = new Map();
      var prevUnkeyedCount = 0;
      var bump = (map, text) => map.set(text, (map.get(text) || 0) + 1);
      prev.slice(0, 10000).forEach((entry) => {
        // JC7-230: тот же кап, что snapshotVals
        if (entry && typeof entry === 'object') {
          // FE23: дубль ключа — мультисет текстов, не перезапись.
          if (entry.k) {
            var bucket0 = prevByKey.get(entry.k);
            if (!bucket0) {
              bucket0 = { counts: new Map(), total: 0 };
              prevByKey.set(entry.k, bucket0);
            }
            bump(bucket0.counts, entry.t);
            bucket0.total++;
          } else {
            prevUnkeyedCount++;
          }
          // CK23-230: безключевой узел сравнивается только с прежними безключевыми текстами; новый безключевой элемент при только
          // ключевых прежних — не «изменение», не мигает.
          if (!entry.k) bump(prevTexts, entry.t);
        } else {
          bump(prevTexts, entry);
          prevUnkeyedCount++;
        }
      });
      var flashNodes = []; // П26DU-TB03: сначала собрать изменившиеся
      for (var i = 0; i < Math.min(nodes.length, 10000); i++) {
        // JC7-230 ПАW6-230: один битый узел не блокирует подсветку остальных.
        try {
          var key = valKey(nodes[i]);
          var text = nodes[i].textContent;
          var changed = false;
          if (key && prevByKey.has(key)) {
            var bucket = prevByKey.get(key);
            var cnt = bucket.counts.get(text) || 0;
            if (cnt > 0) {
              bucket.counts.set(text, cnt - 1);
              bucket.total--;
            } else changed = bucket.total > 0;
          } else if (key) {
            // CK23: новый ключевой элемент не мигает.
            changed = false;
          } else {
            // GE15/CK23-230: элемент без ключа — мультисет прежних безключевых текстов; прежних безключевых нет — элемент новый.
            var cnt2 = prevTexts.get(text) || 0;
            if (cnt2 === 0) changed = prevUnkeyedCount > 0;
            else prevTexts.set(text, cnt2 - 1);
          }
          if (changed) flashNodes.push(nodes[i]);
        } catch (_e2) {
          /* узел пропущен, остальные подсвечиваются */ noteSwallowed(_e2);
        }
      }
      // П26DU-TB03: класс снимается со всех узлов, layout читается один раз, класс добавляется всем — повторная вспышка перезапускается
      // (DH1734-LW12) без принудительного layout на каждый узел.
      if (flashNodes.length) {
        for (var j = 0; j < flashNodes.length; j++) {
          try {
            flashNodes[j].classList.remove('delta-flash');
          } catch (_e3) {
            noteSwallowed(_e3);
          }
        }
        try {
          void flashNodes[0].offsetWidth;
        } catch (_e3) {
          noteSwallowed(_e3);
        }
        for (var k = 0; k < flashNodes.length; k++) {
          try {
            flashNodes[k].classList.add('delta-flash');
            n++;
          } catch (_e3) {
            noteSwallowed(_e3);
          }
        }
      }
    } catch (_e) {
      /* нет DOM */ noteSwallowed(_e);
    }
    return n;
  }
  // ---- 28c. View Transitions при смене периода ---- Только смена периода (один вызов); остальное — существующая анимация
  // view-anim агента анимаций, её не трогаем. Fallback — обычный вызов. При prefers-reduced-motion — тоже обычный вызов, без перехода.
  var vtQueue = null; // HN37-230: async fn сериализуются, не гоняются
  function bumpSwallowed() {
    if (typeof window !== 'undefined' && window.__swallowedErrors != null)
      window.__swallowedErrors += 1;
  }
  function withViewTransition(fn) {
    // ПРЕНД-C8: fn выполняется ровно один раз — fallback в catch не
    // зовёт её повторно, если она уже бросала (load() дважды).
    function execute() {
      var called = false;
      function run() {
        if (called) return null;
        called = true;
        var r = fn();
        // ПBU-230: async-ошибка fn не становится unhandledRejection —
        // она видна в счётчике и консоли, а не исчезает молча.
        if (r && typeof r.catch === 'function') {
          r.catch((err) => {
            bumpSwallowed();
            if (typeof console !== 'undefined' && console.error)
              console.error('[withViewTransition]', err);
          });
          return r;
        }
        return null;
      }
      // ПАW6-230: без VT / при reduced-motion ошибка fn пробрасывается,
      // а не глотается — load() не падает по-тихому.
      var hasVt = false;
      var reduced = false;
      try {
        hasVt = typeof document !== 'undefined' && !!document.startViewTransition;
        reduced =
          typeof window !== 'undefined' &&
          !!window.matchMedia &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch (_e0) {
        hasVt = false;
      }
      if (!hasVt || reduced) {
        return { started: false, promise: run() };
      }
      // GE16-230: fn выполняется синхронно и в VT-пути — синхронный throw
      // пробрасывается вызывающему, как без VT, а не глотается в
      // updateCallbackDone (браузер зовёт callback асинхронно). Переход
      // стартует после обновления DOM (crossfade того же состояния).
      var promise = run();
      // П29QH29-QH01: переход стартует после завершения fn/load, а не до
      // неё: снимок перехода — уже новое состояние периода, очередь HN37
      // держит следующий вызов до settle этого promise.
      var startVtQH = () => {
        try {
          var vt = document.startViewTransition(() => {});
          // ПАW6-230: catch на всех трёх промисах VT, включая
          // updateCallbackDone — иначе unhandled rejection.
          ['ready', 'finished', 'updateCallbackDone'].forEach((name) => {
            if (vt?.[name] && typeof vt[name].catch === 'function')
              vt[name].catch(() => {
                bumpSwallowed();
              });
          });
          return true;
        } catch (_e) {
          // GE16-230: fn уже выполнена; VT не стартовал — обновление всё
          // равно сделано, честный false без повторного fn.
          void _e;
          return false;
        }
      };
      if (promise && typeof promise.then === 'function') {
        promise.then(startVtQH, startVtQH);
        return { started: true, promise: promise };
      }
      return { started: startVtQH(), promise: promise };
    }
    function setQueue(p) {
      vtQueue = p;
      const clearQueue = () => {
        if (vtQueue === p) vtQueue = null;
      };
      p.then(clearQueue, clearQueue); // ППЕРФ230: очередь отпускается и при rejection
      return p;
    }
    function track(promise) {
      if (!promise || typeof promise.then !== 'function') return;
      // Очередь отпускается по завершении fn; зависший promise не
      // блокирует смену периода навсегда (предел 15 с).
      var settled = Promise.resolve(promise).then(
        () => undefined,
        () => undefined,
      );
      // П28MP28-MP04: 15-с предел снимается при раннем settle fn —
      // иначе каждая смена периода оставляет живой таймер и замыкание.
      var timer = null;
      var timed =
        typeof setTimeout === 'function'
          ? Promise.race([
              settled,
              new Promise((resolve) => {
                timer = setTimeout(resolve, 15000);
                if (timer && typeof timer.unref === 'function') timer.unref();
              }),
            ])
          : settled;
      settled.then(() => {
        if (timer != null && typeof clearTimeout === 'function') clearTimeout(timer);
        timer = null;
      });
      setQueue(timed);
    }
    if (vtQueue) {
      // HN37-230: второй вызов ждёт первый async, порядок сохраняется.
      // JC8-230: в очереди возвращаем Promise, а не true: синхронный
      // throw fn позже виден ожидающему, а не прячется за «успехом».
      // Внутренний catch — чтобы игнорирующий вызывающий не получил
      // unhandledRejection (ошибка всё равно в счётчике и консоли).
      var queued = vtQueue.then(() => {
        var res = execute();
        track(res.promise);
        return res.promise;
      });
      queued.catch((err) => {
        bumpSwallowed();
        if (typeof console !== 'undefined' && console.error)
          console.error('[withViewTransition]', err);
      });
      setQueue(
        queued.then(
          () => undefined,
          () => undefined,
        ),
      );
      return queued;
    }
    var result = execute();
    track(result.promise);
    // П29QH29-QH01: async fn — вызывающий получает {started, promise} и
    // может дождаться загрузки+перехода; sync fn — прежний boolean.
    return result.promise ? result : result.started;
  }
  // ---- 28d. Ctrl+K — командная палитра ----
  // Список команд — данные; выполнение — в index.html (runPremiumCommand),
  // потому что команды зовут load()/window.blitz той стороны.
  // Команды, которых нет на стороне (нет аккаунта / нет PNG), фильтруются при показе по полю needs.
  var COMMANDS = (
    'refresh|Обновить статистику|Живые данные сервера|account\n' +
    'new-session|Новая сессия|Сбросить счётчик сессии|account\n' +
    'go-main|Перейти: Статистика|Главная вкладка|account\n' +
    'go-vehicles|Перейти: Техника|Статистика по танкам|account\n' +
    'go-session|Перейти: Сессия|Бои сессии и история|account\n' +
    'go-progress|Перейти: Прогресс|Прогресс, цели и рекорды|account\n' +
    'go-games|Перейти: Игры и рейтинги|Игры, рейтинги и достижения|account\n' +
    'settings|Открыть настройки|Тема, звук, ключи\n' +
    'colorblind|Режим для дальтоников: вкл/выкл|Палитра Okabe–Ito\n' +
    'scheme|Схема: тёмная / светлая|Переключить схему\n' +
    'copy-nick|Скопировать ник|Ник текущего аккаунта|account\n' +
    'export-png|Скачать PNG-карточку|Статистика картинкой|account\n' +
    'whats-new|Что нового|История версий\nsearch|Найти игрока|По нику или клану'
  )
    .split('\n')
    .map((line) => {
      var parts = line.split('|');
      var cmd = { id: parts[0], title: parts[1], hint: parts[2] };
      if (parts[3]) cmd.needs = parts[3];
      return Object.freeze(cmd);
    });
  Object.freeze(COMMANDS); // ER09
  // П23BP234 (QC 13:39): палитра на языке интерфейса. Названия и
  // подсказки — словари en/uk, русский остаётся запасным для поиска.
  var COMMAND_I18N = {
    en: {
      refresh: ['Refresh statistics', 'Live server data'],
      'new-session': ['New session', 'Reset the session counter'],
      'go-main': ['Go to: Statistics', 'Main tab'],
      'go-vehicles': ['Go to: Vehicles', 'Per-tank statistics'],
      'go-session': ['Go to: Session', 'Session battles and history'],
      'go-progress': ['Go to: Progress', 'Progress, goals and records'],
      'go-games': ['Go to: Games and ratings', 'Games, ratings and achievements'],
      settings: ['Open settings', 'Theme, sound, keys'],
      colorblind: ['Colorblind mode: on/off', 'Okabe-Ito palette'],
      scheme: ['Theme: dark / light', 'Switch the color theme'],
      'copy-nick': ['Copy nickname', 'Current account nickname'],
      'export-png': ['Download PNG card', 'Statistics as an image'],
      'whats-new': ["What's new", 'Version history'],
      search: ['Find player', 'By nickname or clan'],
    },
    uk: {
      refresh: ['Оновити статистику', 'Живі дані сервера'],
      'new-session': ['Нова сесія', 'Скинути лічильник сесії'],
      'go-main': ['Перейти: Статистика', 'Головна вкладка'],
      'go-vehicles': ['Перейти: Техніка', 'Статистика по танках'],
      'go-session': ['Перейти: Сесія', 'Бої сесії та історія'],
      'go-progress': ['Перейти: Прогрес', 'Прогрес, цілі та рекорди'],
      'go-games': ['Перейти: Ігри та рейтинги', 'Ігри, рейтинги та досягнення'],
      settings: ['Відкрити налаштування', 'Тема, звук, ключі'],
      colorblind: ['Режим для дальтоніків: вкл/викл', 'Палітра Okabe-Ito'],
      scheme: ['Тема: темна / світла', 'Перемкнути тему'],
      'copy-nick': ['Скопіювати нік', 'Нік поточного акаунта'],
      'export-png': ['Завантажити PNG-картку', 'Статистика картинкою'],
      'whats-new': ['Що нового', 'Історія версій'],
      search: ['Знайти гравця', 'За ніком або кланом'],
    },
  }; /* П23BP234 словарь палитры en/uk, компактно под cap модуля */
  function commandLang(lang) {
    var l = String(lang == null ? '' : lang)
      .trim()
      .toLowerCase()
      .split(/[-_]/)[0];
    if (l === 'ua') l = 'uk';
    return l === 'en' || l === 'uk' ? l : 'ru';
  }
  function localizeCommand(c, lang) {
    var dict = COMMAND_I18N[commandLang(lang)];
    var pair = dict && dict[c.id];
    if (!pair) return c;
    var out = { id: c.id, title: pair[0], hint: pair[1] };
    if (c.needs) out.needs = c.needs;
    return Object.freeze(out);
  }
  function filterCommands(q, hasAccount, lang) {
    // ПРЕНД-C8: q любого типа не крашит; поиск также по id команды.
    // Мёртвое поле keys убрано: реальных хоткеев у команд нет, палитра
    // открывается Ctrl+K — выдумывать сочетания нельзя.
    var foldCmdVZ = (s) =>
      String(s == null ? '' : s)
        .replace(
          /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
          '',
        )
        .replace(/ß/g, 'ss')
        .replace(/[æÆ]/g, 'ae')
        .replace(/[œŒ]/g, 'oe')
        .replace(/[øØ]/g, 'o')
        .replace(/[łŁ]/g, 'l')
        .replace(/[đĐðÐ]/g, 'd')
        .replace(/[þÞ]/g, 'th')
        .normalize('NFD')
        .replace(/([A-Za-z0-9_])[\u0300-\u036f]+/g, '$1')
        .replace(/([А-Яа-яЁёІіЇїЄєҐґ])[\u0300\u0301]+/g, '$1')
        .normalize('NFC')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(
          /[аеорсхувкмнт]/g,
          (ch) =>
            ({
              а: 'a',
              е: 'e',
              о: 'o',
              р: 'p',
              с: 'c',
              х: 'x',
              у: 'y',
              в: 'b',
              к: 'k',
              м: 'm',
              н: 'h',
              т: 't',
            })[ch],
        ); /* ПDH0544D16-VZ09 невидимки и диакритика складываются, как в поиске техники */
    var query = '';
    try {
      query = foldCmdVZ(q).trim();
    } catch (_e) {
      query = ''; // ПАW6-230: бросающий toString у q — пустой запрос, не краш
    }
    // EK04-230: краевая пунктуация токенов и чужая раскладка (yfcnhjqrb =
    // настройки), как поиск техники; токен проходит любым из вариантов.
    // Фаза 38: раскладка EN->RU строками-парами (порядок ключей тот же).
    var LAYOUT = Object.fromEntries(
      [..."qwertyuiop[]asdfghjkl;'zxcvbnm,."].map((k, i) => [
        k,
        'йцукенгшщзхъфывапролджэячсмитьбю'[i],
      ]),
    );
    var LAYOUT_REV = {};
    Object.keys(LAYOUT).forEach((k) => {
      LAYOUT_REV[LAYOUT[k]] = k;
    });
    var remap = (w, map) =>
      w
        .split('')
        .map((ch) => map[ch] || ch)
        .join('');
    var tokens = query
      .split(/\s+/)
      .map((w) => w.replace(/^[^0-9a-zа-яіїєґ]+|[^0-9a-zа-яіїєґ]+$/g, '')) /* ПDH0544D16-VZ09 */
      .filter(Boolean);
    // П30UM07: падежные формы названий команд (технику/сессию/настройку/
    // обновление) — лёгкий стеммер окончаний, токен проходит и основой.
    var stemUM = (w) => {
      /* DH0709D16-WR01: токен уже прошёл складку омоглифов VZ09
         (т→t, е→e, х→x, н→h, к→k, у→y), поэтому окончания сравниваются
         и в исходной, и в сложенной форме, в том же порядке длины:
         «технику»/«обновление» основу образуют, а не пустой список. */
      var endsRawUM = [
        'ления',
        'лению',
        'лением',
        'ление',
        'иями',
        'ения',
        'ению',
        'ением',
        'ение',
        'ями',
        'ами',
        'ого',
        'его',
        'ому',
        'ему',
        'аю',
        'яю',
        'ую',
        'юю',
        'ию',
        'ью',
        'ов',
        'ев',
        'ам',
        'ям',
        'ах',
        'ях',
        'ек',
        'ок',
        'ть',
        'ти',
        'а',
        'я',
        'у',
        'ю',
        'е',
        'и',
        'о',
        'ы',
        'й',
      ];
      var endsUM = [];
      endsRawUM.forEach((eUM) => {
        endsUM.push(eUM);
        var foldedUM = foldCmdVZ(eUM);
        if (foldedUM !== eUM) endsUM.push(foldedUM);
      });
      for (var iUM = 0; iUM < endsUM.length; iUM++) {
        if (w.length - endsUM[iUM].length >= 4 && w.endsWith(endsUM[iUM]))
          return w.slice(0, w.length - endsUM[iUM].length);
      }
      return w;
    };
    if (query && !tokens.length)
      return []; /* П23CMDK232 запрос только из пунктуации честно пуст, а не все команды */
    var lang234 = commandLang(lang);
    return COMMANDS.filter((c) => {
      if (c.needs === 'account' && hasAccount !== true) return false; // ПCU-230
      if (!tokens.length) return true;
      var hay = foldCmdVZ(
        c.id +
          ' ' +
          c.title +
          ' ' +
          c.hint +
          ' ' +
          (COMMAND_I18N.en[c.id] || []).join(' ') +
          ' ' +
          (COMMAND_I18N.uk[c.id] || []).join(' '),
      ); /* ПDH0544D16-VZ09 + П23BP234 поиск по трём языкам */
      return tokens.every((w) =>
        [w, remap(w, LAYOUT), remap(w, LAYOUT_REV)].some(
          (v) =>
            hay.indexOf(foldCmdVZ(v)) !== -1 ||
            hay.indexOf(foldCmdVZ(stemUM(v))) !==
              -1 /* ПDH0544D16-VZ09 варианты раскладки той же складкой */,
        ),
      );
    }).map((c) => localizeCommand(c, lang234)); // П23BP234 подписи на языке интерфейса
  }
  var api = {
    VERSION,
    OKABE: Core.OKABE,
    CB: Core.CB,
    cbColors: Core.cbColors,
    colorblindOn: Core.colorblindOn,
    luminance: Core.luminance,
    contrast: Core.contrast,
    cbBand: Core.cbBand,
    cbScale: Core.cbScale,
    cbWinrate: Core.cbWinrate,
    LUCIDE: Core.LUCIDE,
    get FEATHER_DERIVED() {
      return Core.FEATHER_DERIVED;
    },
    lucide: Core.lucide,
    SEMANTIC_CUES: Core.SEMANTIC_CUES,
    cueKind: Core.cueKind,
    isSilentSuccess,
    snapshotVals,
    flashChanged,
    withViewTransition,
    COMMANDS,
    filterCommands,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PremiumLook = api;
})(
  typeof window !== 'undefined' ? window : globalThis,
  typeof module !== 'undefined' && module.exports && typeof require === 'function'
    ? require('./premium-look-core.js')
    : (typeof window !== 'undefined' ? window : globalThis).PremiumLookCore,
);
