// Blitz Stats — celebrate.js (конфетти-события). Канонический источник логики конфетти для сайта и приложения. Чистый vanilla JS, ноль зависимостей, без DOM внутри чистых функций: - сайт: логика вшита в web-blitz.js (обфусцированный бандл), библиотека —
//     вендорный confetti.min.js (canvas-confetti 1.9.3, ISC); - приложение: этот файл подключается напрямую — src-build/celebrate.js, main-процесс решает «стрелять или нет», рендерер только исполняет залп. Правила (из задания пользователя, 10.12.2026; 10.12.2026 ~15:50 —
// конфетти ОБЯЗАТЕЛЬНО при победе и сериях побед, с настройкой вкл/выкл): - залп ТОЛЬКО при новом событии: победа в бою, серия побед (3/5/10), рекорд урона, новый Мастер, закрытие цели, новая медаль; ОДИН раз
//     за событие;
//   - дедупликация — по ключу события в store.celebrated (переживает
//     перезагрузку и автообновление каждые 5 сек);
//   - prefers-reduced-motion — конфетти нет вообще (событие при этом
//     помечается отпразднованным молча: момент уже прошёл);
//   - в виджете (?mode=widget) залпа нет — виджет это узкая плашка;
//   - цвета — золото + фирменные цвета Blitz Stats;
//   - библиотека canvas-confetti — ноль зависимостей, ISC (не MIT!),
//     dist/confetti.browser.js — 24 906 байт, вендорно, без CDN.
// Распил 13 Dec 2026: константы/хелперы/ключи/claim/залпы —
// celebrate-core.js (дословно, UMD-ядро грузится перед этим файлом
// в браузере, в Node подключается require ниже); здесь остались
// цели/Мастер/медали/серия/fireCelebration, публичный API прежний,
// реэкспорт из ядра — ===.
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./celebrate-core.js'));
  else root.BlitzCelebrate = factory(root.BlitzCelebrateCore);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  var BLITZ_CONFETTI_COLORS = Core.BLITZ_CONFETTI_COLORS;
  var CELEBRATION_KINDS = Core.CELEBRATION_KINDS;
  var MAX_CELEBRATED_KEYS = Core.MAX_CELEBRATED_KEYS;
  var safeCelebrateProp = Core.safeCelebrateProp;
  var guardPromise = Core.guardPromise;
  var eachSafe = Core.eachSafe;
  var safeSave = Core.safeSave;
  var canonicalKeyPart = Core.canonicalKeyPart;
  var eventKey = Core.eventKey;
  var validEventKey = Core.validEventKey;
  var validNowIso = Core.validNowIso;
  var cleanLabel = Core.cleanLabel;
  var isCelebrated = Core.isCelebrated;
  var claimCelebration = Core.claimCelebration;
  var unclaimCelebration = Core.unclaimCelebration; // П28NH28DH NH04
  var markCelebratedSilent = Core.markCelebratedSilent;
  var reducedMotionOn = Core.reducedMotionOn;
  var burstsFor = Core.burstsFor;
  var strictGoalNum = Core.strictGoalNum;
  var canonicalIdKey = Core.canonicalIdKey;
  var canonicalJson = Core.canonicalJson;

  // FM25/JN21: синк-строки ('4' Мастер, '1' бой серии) — только Мастер/серия; цели — strictGoalNum ядра (строка не число).
  var syncNum = (v) => {
    var n = strictGoalNum(v);
    if (n != null) return n;
    if (typeof v !== 'string' || v.trim().length > 32) return null;
    if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(v.trim())) {
      var bn = BigInt(v.trim().replace(/^[+-]/, ''));
      var sn = v.trim()[0] === '-' ? -bn : bn;
      return sn <= BigInt(Number.MAX_SAFE_INTEGER) && sn >= -BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(sn)
        : null;
    } // DH1109D16-ZBM03 0x-форма id танка — тот же танк
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) return null; // DH1109D16-ZBM03 ведущий плюс id танка — тот же танк
    n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  // Чистая проверка целей: какие цели закрыты прямо сейчас. ПДЕДУП230: значение — по метрике цели, как goalCurrentValue в
  // main. Раньше любая цель сравнивалась со средним уроном карьеры:
  // цель winrate=65 при avgDamage=1841 «закрывалась» сразу. Второй
  // аргумент — число (средний урон, только для метрики avgDamage)
  // или объект карьеры {winrate, survival, hitRate, totalBattles,
  // avgDamage}. Явный валидный g.current — приоритет; мусорный/
  // строковый current (JB05-230) не блокирует карьеру — fallback на неё.
  // Неизвестная метрика — не событие: сравнивать не с чем.
  function goalCompletionEvents(goals, career) {
    var out = [];
    var seenGoal = Object.create(null);
    eachSafe(goals, (rawGoal) => {
      // FM21-230: поля цели читаются один раз безопасно — бросающий
      // геттер target/id/current/metric/title не абортит проверку.
      if (!rawGoal || typeof rawGoal !== 'object') return;
      var g = {
        id: safeCelebrateProp(rawGoal, 'id'),
        target: safeCelebrateProp(rawGoal, 'target'),
        current: safeCelebrateProp(rawGoal, 'current'),
        metric: safeCelebrateProp(rawGoal, 'metric'),
        title: safeCelebrateProp(rawGoal, 'title'),
      };
      // DF17: id=0 — валидная цель, не falsy-пропуск.
      if (
        g.id == null ||
        (typeof g.id === 'string' && !g.id.trim()) ||
        (typeof g.id === 'number' && !Number.isFinite(g.id)) || // HQ11: NaN/Infinity
        (typeof g.id !== 'string' && typeof g.id !== 'number')
      )
        return;
      var target = strictGoalNum(g.target);
      // DG37-230: невалидный первый дубль id не блокирует валидный
      // второй: seen ставится только после валидации цели.
      if (target == null || target <= 0) return;
      // GW16-230: id 1 и '01' — одна цель (канонический числовой ключ).
      var goalKey = canonicalIdKey(g.id);
      // JN18-230: seen ставится только при событии — первый дубль ниже
      // цели не блокирует второй выше (как DG37 для невалидных).
      if (seenGoal[goalKey] || goalKey.length > 253) return; // П28MW28-MW04: id длиннее лимита ключа события не claim-ится
      var cur = g.current != null ? strictGoalNum(g.current) : null;
      // П25CV-QQ11: current присутствует, но мусор — одна правда с
      // goalCurrentValue (KP10): прогресс «—», празднования нет;
      // карьера — только когда current отсутствует.
      if (g.current != null && cur == null) return;
      // EF19-230: метрика регистронезависима — 'Winrate' та же метрика.
      var metricNorm =
        typeof g.metric === 'string' && g.metric.trim()
          ? g.metric.trim().toLowerCase()
          : 'avgdamage';
      // JB06-230: неизвестная метрика — не событие даже с current:
      // опечатка 'wintrate' не закрывает цель по одному current.
      if (['winrate', 'survival', 'accuracy', 'battles', 'avgdamage'].indexOf(metricNorm) < 0)
        return;
      // CI04/EF19/GW-P10-230: процентные метрики — домен 0..100, вне
      // его target/current/карьера невозможны (не кламп, не событие).
      var pctMetric = ['winrate', 'survival', 'accuracy'].indexOf(metricNorm) >= 0;
      if (pctMetric && target > 100) return;
      // П24BH-MY01: капы создания и на праздновании: бои — целое до
      // 1e6, средний урон до 20000; невозможное цель не закрывает.
      if (metricNorm === 'battles' && (!Number.isInteger(target) || target > 1000000)) return;
      if (metricNorm === 'avgdamage' && target > 20000) return;
      if (cur == null) {
        // JB05-230: мусорный current не прячет карьеру
        var metric = metricNorm;
        if (typeof career === 'number') {
          cur = metric === 'avgdamage' ? strictGoalNum(career) : null;
        } else if (career && typeof career === 'object') {
          // GW15-230: бросающий геттер карьеры — отсутствующая метрика.
          var careerProp = (k) => safeCelebrateProp(career, k);
          // IJ13b-230: каждое поле карьеры читается один раз.
          // JN19/JN20-230: первое ВАЛИДНОЕ значение алиасов:
          // hitRate:'junk' не блокирует accuracy=90.
          var firstValid = (a, b) => {
            var v = strictGoalNum(careerProp(a));
            if (v != null) return v;
            return b ? strictGoalNum(careerProp(b)) : null;
          };
          if (metric === 'winrate') cur = firstValid('winrate');
          else if (metric === 'survival') cur = firstValid('survival');
          else if (metric === 'accuracy') cur = firstValid('hitRate', 'accuracy');
          else if (metric === 'battles') cur = firstValid('totalBattles', 'battles');
          else if (metric === 'avgdamage') cur = strictGoalNum(careerProp('avgDamage'));
        }
      }
      // KU19-230 (паритет web): дробное число боёв цель не закрывает.
      if (
        metricNorm === 'battles' &&
        cur != null &&
        (!Number.isInteger(cur) || cur < 0 || cur > 1000000)
      )
        return;
      if (metricNorm === 'avgdamage' && cur != null && (cur < 0 || cur > 20000)) return;
      if (pctMetric && cur != null && (cur < 0 || cur > 100)) return;
      if (cur != null && cur >= target) {
        seenGoal[goalKey] = true;
        out.push({ id: g.id, title: cleanLabel(g.title, 'Цель') });
      }
    });
    return out;
  }

  // Чистая проверка Мастеров: танк стал Мастером (4), если раньше у
  // него был известный знак ниже (0–3). ПДЕДУП230: известный prev m=0
  // («знака не было» из API) — валидное прошлое, первый Мастер после
  // пустого знака празднуется. Танк, впервые увиденный сразу Мастером
  // (prev нет), НЕ считается новым: неизвестно, когда знак получен.
  function newMasterEvents(prevMasteryByTank, rows) {
    var out = [];
    var seenTank = Object.create(null);
    // П28MW28-MW02: карта прошлых знаков — один ленивый скан prev на все ряды
    // (не квадрат на каждый ряд); алиасы ключа — максимум знака, как ME07.
    var prevMap = null;
    var prevMark = (id) => {
      if (!prevMap) {
        prevMap = Object.create(null);
        if (
          prevMasteryByTank &&
          typeof prevMasteryByTank === 'object' &&
          !Array.isArray(prevMasteryByTank)
        ) {
          var prevKeys = [];
          try {
            prevKeys = Object.keys(prevMasteryByTank);
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
          prevKeys.forEach((k) => {
            var kid = syncNum(String(k).trim().replace(/^\+/, ''));
            if (kid == null || !Number.isSafeInteger(kid) || kid <= 0) return;
            var pv = safeCelebrateProp(prevMasteryByTank, k);
            var pm = syncNum(pv && typeof pv === 'object' ? safeCelebrateProp(pv, 'm') : pv);
            if (pm != null && Number.isInteger(pm) && pm >= 0 && pm <= 4)
              prevMap[kid] = prevMap[kid] == null ? pm : Math.max(prevMap[kid], pm);
          });
        }
      }
      return prevMap[id] == null ? null : prevMap[id];
    };
    eachSafe(rows, (r) => {
      // FM25-230: mastery:'4' из строкового синка — тот же Мастер.
      if (!r || syncNum(safeCelebrateProp(r, 'mastery')) !== 4) return;
      /* DH1146D16-ZCA07 первая валидная форма id: битый tankId не прячет валидный tank_id/id. */
      var id = null;
      for (var idKeyZCA of ['tankId', 'tank_id', 'id']) {
        var candZCA = syncNum(safeCelebrateProp(r, idKeyZCA));
        if (candZCA != null && Number.isSafeInteger(candZCA) && candZCA > 0) {
          id = candZCA;
          break;
        }
      }
      // EF23-230: unsafe tankId округляется в чужой танк — не событие.
      if (id == null || !Number.isSafeInteger(id) || id <= 0 || seenTank[id]) return;
      seenTank[id] = true;
      var prevM = prevMark(id); // П28MW28-MW02: один скан prev на все ряды
      if (prevM != null && prevM < 4) {
        out.push({ tankId: id, name: cleanLabel(safeCelebrateProp(r, 'name'), 'Танк ' + id) });
      }
    });
    return out;
  }

  // Чистая проверка медалей: id, которых не было в прошлом снимке.
  // Первый снимок (prev пуст) — не событие: все медали pre-existing.
  function newAchievementEvents(prevItems, nextItems) {
    // ПДЕДУП230: строка/мусор на входе — не throw forEach, а «нет
    // прошлого снимка». Пустой prev по-прежнему не событие: первый
    // снимок неотличим от «медалей не было», честно молчим.
    if (!Array.isArray(prevItems) || !prevItems.length) return [];
    var prev = Object.create(null);
    // FM20-230: id-объекты сливались в '[object Object]' и медаль
    // терялась; ключ id-объекта — его JSON-содержимое, разные объекты
    // различаются, одинаковые по содержимому — одна медаль.
    var medalIdOf = (x) => {
      if (!x || typeof x !== 'object') return null;
      var id = safeCelebrateProp(x, 'id');
      // GI21: 1 и '1'/'01' — одна медаль.
      if (typeof id === 'string' && id.trim() !== '') {
        // П28ME28 ME06: известные алиасы каталога — один ключ события
        // (минимум id пары), старый снимок другим алиасом не «новая».
        var aliasME = {
          medalPoppel: 'medalPopel',
          medalLeclerc: 'medalLeClerc',
          medalTarczay: 'medalTarcay',
          avenger: 'punisher',
          sinaiLion: 'lionOfSinai',
          sinai: 'lionOfSinai',
          tankExpert0: 'expert0',
          tankExpert1: 'expert1',
          tankExpert2: 'expert2',
          tankExpert3: 'expert3',
          tankExpert4: 'expert4',
          tankExpert5: 'expert5',
          tankExpert6: 'expert6',
          tankExpert7: 'expert7',
          tankExpert8: 'expert8',
        } /* ПDH0306D16-UC02 все алиасы каталога */;
        var idLowZIU = id.trim().toLowerCase();
        if (
          idLowZIU
            .replace(
              /[авегкмнорстухαεικνορτυχ]/g,
              (c) =>
                ({
                  а: 'a',
                  в: 'b',
                  е: 'e',
                  г: 'r',
                  к: 'k',
                  м: 'm',
                  н: 'h',
                  о: 'o',
                  р: 'p',
                  с: 'c',
                  т: 't',
                  у: 'y',
                  х: 'x',
                  α: 'a',
                  ε: 'e',
                  ι: 'i',
                  κ: 'k',
                  ν: 'v',
                  ο: 'o',
                  ρ: 'p',
                  τ: 't',
                  υ: 'u',
                  χ: 'x',
                })[c],
            )
            .replace(/[^a-z0-9]/g, '')
            .indexOf('markofmastery') === 0
        )
          return null; /* DH2114D16-ZIU03 знак классности — не событие медали, как попап KP07; DH2114D16-ZIU02 регистр id один канон */
        var aliasLowZIU = {};
        Object.keys(aliasME).forEach((k) => {
          aliasLowZIU[k.toLowerCase()] = aliasME[k].toLowerCase();
        });
        return { id: id, key: canonicalIdKey(aliasLowZIU[idLowZIU] || idLowZIU) };
      }
      if (typeof id === 'number' && Number.isFinite(id)) return { id: id, key: canonicalIdKey(id) };
      if (id && typeof id === 'object') {
        try {
          var json = canonicalJson(id);
          if (typeof json === 'string' && json !== '{}') return { id: id, key: 'o:' + json };
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return null;
    };
    eachSafe(prevItems, (x) => {
      var m = medalIdOf(x);
      if (m) prev[m.key] = true;
    });
    // DG38-230: prev-снимок из мусорных строк без id — это не снимок:
    // первый настоящий снимок молчит, медали не «новые».
    if (!Object.keys(prev).length) return [];
    var out = [];
    var seenNext = Object.create(null);
    eachSafe(nextItems, (x) => {
      // AF17: дубли во входе — одно событие, не два залпа.
      var m = medalIdOf(x);
      if (m && !prev[m.key] && !seenNext[m.key]) {
        seenNext[m.key] = true;
        out.push({
          id: m.id,
          name: cleanLabel(
            safeCelebrateProp(x, 'name'),
            typeof m.id === 'object'
              ? 'Медаль'
              : cleanLabel(String(m.id).replace(/[<>&"']/g, ' '), 'Медаль'), // MAXR2-W09
          ),
        });
      }
    });
    return out;
  }

  // Серия побед в хвосте журнала. Одиночный бой — 1 победа; агрегат из
  // одних побед (wins===battles) — точный счёт, порядок не важен
  // (П28NH28DH NH06); смешанный агрегат и поражения серию обрывают.
  function currentWinStreak(history) {
    var n = 0;
    if (!Array.isArray(history)) return 0;
    // ПДЕДУП230: дубли одного боя (тот же at/id) — один бой, а не
    // серия из трёх копий.
    var seen = Object.create(null);
    for (var i = history.length - 1; i >= 0; i--) {
      var rawEntry;
      try {
        rawEntry = history[i];
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        break;
      }
      // GW15-230: поля записи — безопасный снимок (бросающий геттер
      // result/id — отсутствующее поле, не бросок из проверки серии).
      var e =
        rawEntry && typeof rawEntry === 'object'
          ? {
              result: safeCelebrateProp(rawEntry, 'result'),
              win: safeCelebrateProp(rawEntry, 'win'),
              battles: safeCelebrateProp(rawEntry, 'battles'),
              wins: safeCelebrateProp(rawEntry, 'wins'),
              id: safeCelebrateProp(rawEntry, 'id'),
              arenaId: safeCelebrateProp(rawEntry, 'arenaId'),
              at: safeCelebrateProp(rawEntry, 'at'),
              losses: safeCelebrateProp(rawEntry, 'losses'),
              draws: safeCelebrateProp(rawEntry, 'draws'), // П28NH28DH NH06 конфликт агрегата
              accountId:
                safeCelebrateProp(rawEntry, 'accountId') != null
                  ? safeCelebrateProp(rawEntry, 'accountId')
                  : safeCelebrateProp(rawEntry, 'account_id') /* DH1206D16-ZCG01 владелец боя */,
              region: safeCelebrateProp(rawEntry, 'region'),
              roomTypeId: safeCelebrateProp(rawEntry, 'roomTypeId'),
              roomType: safeCelebrateProp(rawEntry, 'roomType'),
              mode: safeCelebrateProp(rawEntry, 'mode') /* DH1749D16-ZGB01 */,
            }
          : rawEntry;
      // AF17: result=loss/draw при wins=1 — конфликт, серия не считается.
      // DF19: форма result:'victory'/'win' и win:true (журнал сессии,
      // как в quests.winStreak) тоже победа — если не противоречит
      // battles/wins; агрегат battles>1 по-прежнему обрывает серию.
      // EF22-230: result регистронезависим ('WIN' == 'win', 'LOSS' — конфликт).
      var resultNorm =
        e && typeof e.result === 'string' ? e.result.trim().toLowerCase() : e?.result;
      var roomNumC =
        e && typeof e.roomTypeId === 'number' && Number.isFinite(e.roomTypeId)
          ? e.roomTypeId
          : e &&
              typeof e.roomTypeId === 'string' &&
              /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(e.roomTypeId.trim())
            ? Number(e.roomTypeId.trim())
            : null;
      var trainReC =
        /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i;
      if (
        e &&
        (roomNumC === 2 ||
          (typeof e.roomType === 'string' && trainReC.test(e.roomType)) ||
          (typeof e.mode === 'string' && trainReC.test(e.mode)) ||
          (e.roomTypeId != null &&
            e.roomTypeId !== '' &&
            (roomNumC == null ||
              [0, 1, 2, 4, 5, 7, 8, 22, 23, 24, 25, 26, 54].indexOf(roomNumC) < 0)) ||
          (typeof e.roomType === 'string' && /^Тип \d+$/.test(e.roomType.trim())))
      )
        continue; /* DH1749D16-ZGB01 тренировка/неизвестная комната серию не образует и не рвёт */
      // GW18-230: win:'false'/'0'/'no' — явный не-выигрыш, result:'win'
      // его не перекрывает.
      var winFalse =
        e &&
        (e.win === false ||
          e.win === 0 ||
          (typeof e.win === 'string' &&
            ['false', '0', 'no', 'off', 'нет'].indexOf(e.win.trim().toLowerCase()) >= 0));
      // HQ17: win:'true'/'1'/'yes' из синка — та же победа, что win:true.
      var winTrue =
        e &&
        (e.win === true ||
          e.win === 1 ||
          (typeof e.win === 'string' &&
            ['true', '1', 'yes', 'on', 'да', 'вкл'].indexOf(e.win.trim().toLowerCase()) >= 0));
      // JN21-230: battles/wins строкой '1' из синка — тот же одиночный бой.
      var battlesNorm = e ? syncNum(e.battles) : null;
      var winsNorm = e ? syncNum(e.wins) : null;
      var lossesNorm = e ? syncNum(e.losses) : null;
      var drawsNorm = e ? syncNum(e.draws) : null;
      // П28NH28DH NH06: агрегат k/k — все бои победы, счёт точный;
      // losses/draws>0 при wins===battles — конфликт, серия рвётся.
      var allWinAggregate =
        Number.isInteger(battlesNorm) &&
        battlesNorm > 1 &&
        battlesNorm <= 10000 &&
        winsNorm === battlesNorm &&
        !(lossesNorm > 0) &&
        !(drawsNorm > 0);
      var isWin =
        e &&
        !winFalse &&
        ![
          'loss',
          'losses',
          'defeat',
          'lost',
          'lose',
          'поражение',
          'поражения',
          'поражений',
          'проиграл',
          'поразка',
          'поразки',
          'поразок',
          'програв',
        ].includes(resultNorm) &&
        !['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(
          resultNorm,
        ) /* DH0026D17-ZKY04 словарь исхода ядра */ &&
        !(lossesNorm > 0) &&
        !(drawsNorm > 0) &&
        (allWinAggregate ||
          ((e.battles == null || battlesNorm === 1) &&
            (e.wins == null || winsNorm === 1) &&
            ((battlesNorm === 1 && winsNorm === 1) ||
              [
                'win',
                'wins',
                'won',
                'victory',
                'победа',
                'победы',
                'побед',
                'победил',
                'выиграл',
                'перемога',
                'перемоги',
                'перемог',
                'виграв',
              ].includes(resultNorm) /* DH0026D17-ZKY04 */ ||
              winTrue)));
      if (!isWin) break;
      // GW18-230: id/at-объекты не сворачиваются в '[object Object]' —
      // идентичность только у строк/чисел, иначе каждый бой свой.
      // HQ13: один момент в epoch-ms / epoch-sec / ISO — один бой.
      var atMs = null;
      if (typeof e.at === 'number' && Number.isFinite(e.at) && e.at > 0)
        atMs = Math.round(e.at < 100000000000 ? e.at * 1000 : e.at);
      else if (typeof e.at === 'string' && e.at.trim()) {
        // JB14-230: '2026-02-31' Date.parse молча переносит на
        // 2026-03-03 и коллидирует с настоящим боем 3 марта —
        // несуществующая календарная дата не даёт идентичности.
        var datePart = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/.exec(e.at.trim());
        var calendarOk = true;
        if (datePart) {
          var rt = new Date(Date.UTC(+datePart[1], +datePart[2] - 1, +datePart[3]));
          calendarOk =
            rt.getUTCFullYear() === +datePart[1] &&
            rt.getUTCMonth() === +datePart[2] - 1 &&
            rt.getUTCDate() === +datePart[3];
        }
        var atNum = !calendarOk
          ? NaN
          : /^\d+(\.\d+)?$/.test(e.at.trim())
            ? +e.at.trim()
            : Date.parse(e.at);
        if (Number.isFinite(atNum) && atNum > 0)
          atMs = Math.round(atNum < 100000000000 ? atNum * 1000 : atNum);
      }
      // DH1734-LW06 (KU18-230, паритет web): бои из будущего серию не образуют.
      if (atMs != null && atMs > Date.now() + 5 * 60 * 1000) continue; // ПDH0314D16-UE07 льгота только на скос часов 5 минут, не сутки
      var usableId = (v) =>
        (typeof v === 'string' &&
          v.trim() &&
          !/^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(v.trim())) ||
        (typeof v === 'number' && Number.isFinite(v) && v > 0);
      var rawIdentity = usableId(e.arenaId) ? e.arenaId : e.id != null ? e.id : e.arenaId; // П28MW28-MW03
      // ABCD-B: непарсируемая, но непустая строка at ('t1' из синка) —
      // тоже идентичность боя: три копии одного боя не серия из трёх.
      var atStr = typeof e.at === 'string' && usableId(e.at) ? e.at.trim() : null;
      var identity = usableId(rawIdentity)
        ? 'id:' + canonicalIdKey(rawIdentity)
        : atMs != null
          ? 'at:' + atMs
          : atStr
            ? 'at-str:' + atStr
            : typeof rawIdentity === 'number' && Number.isFinite(rawIdentity)
              ? 'id:' + rawIdentity
              : null; // П28MW28-MW03 копии id=0 — один бой
      if (identity) {
        var acctRawZCG = e.accountId;
        var acctZCG =
          typeof acctRawZCG === 'number' && Number.isInteger(acctRawZCG) && acctRawZCG > 0
            ? String(acctRawZCG)
            : typeof acctRawZCG === 'string' &&
                /^\+?\d+(?:\.0*)?$/.test(acctRawZCG.trim()) &&
                !/^[+]?0*[1-9]\d*\.000$/.test(
                  acctRawZCG.trim(),
                ) /* ПDH2346D16-ZKP01 тысячная точка «10.000» неоднозначна (MF01), не 10 */ &&
                BigInt(acctRawZCG.trim().replace(/^\+/, '').replace(/\.0*$/, '')) > 0n
              ? BigInt(acctRawZCG.trim().replace(/^\+/, '').replace(/\.0*$/, '')).toString()
              : ''; /* DH1206D16-ZCG01 один arenaId разных аккаунтов — разные бои */
        var regRawZCG = typeof e.region === 'string' ? e.region.trim().toLowerCase() : '';
        var regZCG =
          regRawZCG === 'com'
            ? 'na'
            : ['eu', 'na', 'asia', 'ru'].indexOf(
                  regRawZCG,
                ) /* DH0026D17-ZKY05 регион ru — свой владелец */ >= 0
              ? regRawZCG
              : '';
        var ownersZCG = seen[identity] || [];
        if (
          ownersZCG.some(
            (o) =>
              (!o.acct || !acctZCG || o.acct === acctZCG) &&
              (!o.reg || !regZCG || o.reg === regZCG),
          )
        )
          continue;
        ownersZCG.push({ acct: acctZCG, reg: regZCG });
        seen[identity] = ownersZCG;
      }
      n += allWinAggregate ? battlesNorm : 1; // П28NH28DH NH06
    }
    return n;
  }

  // Главный вход. deps:
  //   celebrated — карта store.celebrated (мутируется),
  //   confettiFn — window.confetti (браузер) или null (main-процесс .exe),
  //   emit — для .exe: (payload) => IPC в рендерер; в браузере не нужен,
  //   matchMediaFn, isWidget, save — сохранить store после claim,
  //   calls — массив диагностики (куда пишется {kind,key,at}),
  //   nowIso — для тестов.
  // Возвращает {ok, reason}: ok | duplicate | reduced-motion | widget |
  // no-lib | error. Событие claim'ится ТОЛЬКО при реальном залпе (или
  // молча при reduced-motion); при no-lib / widget — не claim'ится.
  function fireCelebration(deps, kind, key, label) {
    deps = deps || {};
    // GI22: снимок deps безопасно — бросающий геттер не абортит залп.
    var celebrated = safeCelebrateProp(deps, 'celebrated');
    var matchMediaFn = safeCelebrateProp(deps, 'matchMediaFn');
    var nowIso = safeCelebrateProp(deps, 'nowIso');
    var saveFn = safeCelebrateProp(deps, 'save');
    var confettiFn = safeCelebrateProp(deps, 'confettiFn');
    var emitFn = safeCelebrateProp(deps, 'emit');
    var calls = safeCelebrateProp(deps, 'calls');
    if (CELEBRATION_KINDS.indexOf(kind) < 0) return { ok: false, reason: 'bad-kind' };
    if (!validEventKey(kind, key)) return { ok: false, reason: 'bad-key' };
    if (!celebrated || typeof celebrated !== 'object') return { ok: false, reason: 'no-store' };
    // П26EC-UA01: текстовый тост отделён от конфетти, как toastOnly в
    // exe main: выключенное конфетти, reduced-motion и отсутствующая
    // библиотека залпа не отменяют безопасное уведомление. Claim —
    // после доставки тоста, повтор того же события не двоится.
    var emitToastOnly = (reason) => {
      if (isCelebrated(celebrated, kind, key)) return { ok: false, reason: 'duplicate' };
      var hasWindow =
        typeof window !== 'undefined' && window && typeof window.dispatchEvent === 'function';
      if (typeof emitFn !== 'function' && !hasWindow) return null;
      // ПDH0949-YD06 (DG39-230 класс и в тост-пути): снимок до claim —
      // trim мог вытеснить старые вехи, откат возвращает их, а не только
      // снимает новый ключ.
      var toastSnapshot = {};
      var toastSnapSkipped = false;
      try {
        var toastSnapKeys = Object.keys(celebrated);
        toastSnapSkipped = toastSnapKeys.length > 2000;
        if (!toastSnapSkipped)
          toastSnapKeys.forEach((k) => {
            var snapVal = safeCelebrateProp(celebrated, k);
            if (snapVal !== undefined) toastSnapshot[k] = snapVal;
          });
      } catch (e) {
        toastSnapSkipped = true;
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      if (!claimCelebration(celebrated, kind, key, nowIso))
        return { ok: false, reason: 'no-store' };
      var toastDetail = {
        kind: kind,
        key: canonicalKeyPart(key),
        label: cleanLabel(label, ''),
        bursts: [],
        colors: BLITZ_CONFETTI_COLORS.slice(),
        toastOnly: true,
      };
      // П28LU28-LX01: откат claim общий для sync-броска и async-отказа
      // emit (паритет главного пути): отклонённый промис не unhandled и
      // не съедает событие — повтор после отказа доставляется.
      var rollbackToastClaim = () => {
        try {
          delete celebrated[eventKey(kind, key)];
        } catch (_e2) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
        }
        // ПDH0949-YD06: вернуть вытесненные trim-ом ключи снимка.
        if (!toastSnapSkipped)
          Object.keys(toastSnapshot).forEach((k) => {
            try {
              if (!Object.hasOwn(celebrated, k)) celebrated[k] = toastSnapshot[k];
            } catch (e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
            }
          });
      };
      var toastDelivery = null;
      try {
        if (typeof emitFn === 'function') toastDelivery = emitFn(toastDetail);
        else window.dispatchEvent(new CustomEvent('blitz-celebrate', { detail: toastDetail }));
        if (toastDelivery && typeof toastDelivery.then === 'function')
          toastDelivery.then(null, (e) => {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
            rollbackToastClaim();
            safeSave(saveFn);
          });
      } catch (_e) {
        rollbackToastClaim();
        return { ok: false, reason: 'error' };
      }
      safeSave(saveFn);
      return { ok: true, reason: 'toast-only', toastReason: reason };
    };
    // 2.2.5: настройка «Конфетти» (по умолчанию вкл). Выключенное конфетти
    // не мешает статистике: событие не claim'ится, тост/уведомление — как обычно.
    // DF13: выключено — не только ===false: битый store с 0/'false'/'0'
    // тоже не стреляет.
    // JN22-230: бросающий getter enabled — fail-closed, не «включено»:
    // safeCelebrateProp неотличим от отсутствующего поля.
    // ПDH0949-YD05: виджет проверяется ДО настройки конфетти — иначе
    // при выключенном конфетти виджет получал тост и съедал claim
    // главного окна.
    // FM18-230: isWidget:'false' из синка — не виджет; виджет только
    // явное true/1/'true'/'да'/'вкл'.
    // EX07-230 (остаток KU06): виджет проверяется ДО reduced-motion:
    // виджет — тишина без claim, иначе его reduced-motion claim съедал
    // событие и главное окно получало duplicate вместо празднования.
    var isWidgetRaw = safeCelebrateProp(deps, 'isWidget');
    var isWidget =
      isWidgetRaw === true ||
      isWidgetRaw === 1 ||
      (typeof isWidgetRaw === 'string' &&
        ['true', '1', 'yes', 'да', 'вкл', 'on'].indexOf(isWidgetRaw.trim().toLowerCase()) >= 0);
    if (isWidget) return { ok: false, reason: 'widget' };
    var enabled;
    try {
      enabled = deps.enabled;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return { ok: false, reason: 'disabled' };
    }
    // GI20/DF13: fail-closed — только отсутствие поля или явное вкл.
    var enabledOn =
      enabled === undefined ||
      enabled === true ||
      enabled === 1 ||
      (typeof enabled === 'string' &&
        ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].indexOf(
          enabled.trim().toLowerCase(),
        ) >= 0);
    if (!enabledOn) return emitToastOnly('disabled') || { ok: false, reason: 'disabled' };
    if (reducedMotionOn(matchMediaFn)) {
      var toastOnlyResult = emitToastOnly('reduced-motion');
      if (toastOnlyResult) return toastOnlyResult;
      markCelebratedSilent(celebrated, kind, key, nowIso);
      safeSave(saveFn);
      return { ok: false, reason: 'reduced-motion' };
    }
    var hasLocal = typeof confettiFn === 'function';
    var hasEmit = typeof emitFn === 'function';
    if (!hasLocal && !hasEmit) return emitToastOnly('no-lib') || { ok: false, reason: 'no-lib' };
    if (isCelebrated(celebrated, kind, key)) return { ok: false, reason: 'duplicate' };
    var bursts = burstsFor(kind);
    var detail = {
      kind: kind,
      key: canonicalKeyPart(key),
      label: cleanLabel(label, ''), // EF21-230: объект-label не едет в emit
      bursts: bursts,
      colors: BLITZ_CONFETTI_COLORS.slice(),
    };
    // ПДЕДУП230: один канал доставки. CI01: claim ДО залпа с верификацией
    // записи (frozen store — честный отказ без залпа, иначе повторный
    // залп); упавшая доставка откатывает claim.
    // DG39-230: снимок до claim — trim при claim мог вытеснить старые
    // вехи, и откат обязан вернуть их, а не только снять новый ключ.
    var celebratedSnapshot = {};
    // JN23-230: раздутый store (>2000 claim'ов) не сканируется ради
    // снимка; откат тогда снимает только новый ключ, чужие не трогает.
    var snapshotSkipped = false;
    try {
      var snapKeys = Object.keys(celebrated);
      snapshotSkipped = snapKeys.length > 2000;
      if (!snapshotSkipped)
        snapKeys.forEach((k) => {
          var snapVal = safeCelebrateProp(celebrated, k);
          if (snapVal !== undefined) celebratedSnapshot[k] = snapVal;
        });
    } catch (e) {
      snapshotSkipped = true;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    var rollbackClaim = () => {
      if (snapshotSkipped) {
        try {
          delete celebrated[eventKey(kind, key)];
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
        return;
      }
      // EX08-230: откат точечный — снимает только свой claim и
      // возвращает только вытесненные trim-ом ключи снимка (отсутствуют
      // сейчас). Чужие новые claim конкурентных празднований и
      // обновлённые значения снимка не трогаем: восстановление store
      // целиком сносило конкурентный рекорд, и он праздновался повторно.
      try {
        delete celebrated[eventKey(kind, key)];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      Object.keys(celebratedSnapshot).forEach((k) => {
        try {
          if (!Object.hasOwn(celebrated, k)) celebrated[k] = celebratedSnapshot[k];
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
      });
    };
    if (!claimCelebration(celebrated, kind, key, nowIso)) return { ok: false, reason: 'no-store' };
    // IJ10-230: async-откат первой доставки отменяет отложенные залпы.
    var burstsCancelled = false;
    var burstsResolved = 0; // П25CF-OV04 доставленный залп claim не откатывает
    var delivery = null;
    // П29QH29-QH07: владелец аккаунта серии залпов; отложенный залп
    // перепроверяет живого владельца, чужие залпы поверх нового аккаунта не стреляют.
    var accountOwnerQH = null;
    try {
      accountOwnerQH =
        typeof deps.accountOwner === 'function' ? deps.accountOwner() : deps.accountOwner;
    } catch (_e) {
      accountOwnerQH = null;
    }
    var burstsAtXA = Date.now();
    try {
      if (hasLocal) {
        bursts.forEach((b, i) => {
          var fire = () => {
            var opts = {
              colors: BLITZ_CONFETTI_COLORS.slice(),
              disableForReducedMotion: true,
              zIndex: 99999,
            };
            Object.keys(b).forEach((k) => {
              opts[k] = b[k];
            });
            var fireResult = confettiFn(opts); // П25CF-OV04
            if (fireResult && typeof fireResult.then === 'function')
              fireResult.then(
                () => {
                  burstsResolved++;
                },
                () => {},
              );
            else burstsResolved++;
            return fireResult;
          };
          // Первый залп синхронно: его падение — честная ошибка без
          // claim; остальные разнесены по времени, как раньше.
          if (i === 0) delivery = fire();
          else
            setTimeout(() => {
              if (burstsCancelled) return; // IJ10-230
              if (
                (typeof document !== 'undefined' && document.hidden) ||
                Date.now() - burstsAtXA > 10000
              )
                return;
              try {
                var nowOwnerQH =
                  typeof deps.accountOwner === 'function' ? deps.accountOwner() : deps.accountOwner;
                if (accountOwnerQH != null && nowOwnerQH !== accountOwnerQH) return; // П29QH29-QH07 аккаунт сменился
              } catch (_e) {
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
                return;
              }
              // ПDH0949-YD12: отложенный залп перепроверяет актуальную
              // настройку — выключение после первого залпа останавливает серию.
              try {
                var nowEnabled = deps.enabled;
                var nowOn =
                  nowEnabled === undefined ||
                  nowEnabled === true ||
                  nowEnabled === 1 ||
                  (typeof nowEnabled === 'string' &&
                    ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].indexOf(
                      nowEnabled.trim().toLowerCase(),
                    ) >= 0);
                if (!nowOn) return;
              } catch (e) {
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
                return;
              }
              try {
                guardPromise(fire()); // HQ29: отложенный rejection обработан
              } catch (e) {
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
              }
            }, i * 180);
        });
      } else {
        delivery = emitFn(detail);
      }
    } catch (_e) {
      rollbackClaim();
      return { ok: false, reason: 'error' };
    }
    // GW12/HQ08-230: async доставка отклонилась или then-геттер бросил —
    // claim откатывается, throw/unhandledRejection наружу не уходит.
    try {
      if (delivery && typeof delivery.then === 'function') {
        delivery.then(null, (e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          burstsCancelled = true; // IJ10-230
          // П25CF-OV04: откат только если ни один залп не доставлен;
          // после видимого (разрешённого) залпа поздний отказ claim цел.
          if (!burstsResolved) {
            rollbackClaim();
            safeSave(saveFn);
          }
        });
      }
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      burstsCancelled = true; // IJ10-230
      rollbackClaim();
      return { ok: false, reason: 'error' };
    }
    safeSave(saveFn);
    if (Array.isArray(calls)) {
      try {
        calls.push({
          kind: kind,
          key: canonicalKeyPart(key),
          at: validNowIso(nowIso),
        });
      } catch (_e) {
        /* CI02: диагностика best-effort, frozen calls не ломает контракт */ if (
          globalThis.__blitzNoteSwallowed
        )
          globalThis.__blitzNoteSwallowed(_e);
      }
    }
    if (typeof window !== 'undefined' && window.dispatchEvent) {
      try {
        window.dispatchEvent(new CustomEvent('blitz-celebrate', { detail: detail }));
      } catch (_e) {
        /* событие праздника best-effort: нет слушателя — не ошибка */ if (
          globalThis.__blitzNoteSwallowed
        )
          globalThis.__blitzNoteSwallowed(_e);
      }
    }
    return { ok: true, reason: 'fired' };
  }

  return {
    BLITZ_CONFETTI_COLORS: BLITZ_CONFETTI_COLORS,
    CELEBRATION_KINDS: CELEBRATION_KINDS,
    MAX_CELEBRATED_KEYS: MAX_CELEBRATED_KEYS,
    isCelebrated: isCelebrated,
    claimCelebration: claimCelebration,
    markCelebratedSilent: markCelebratedSilent,
    reducedMotionOn: reducedMotionOn,
    burstsFor: burstsFor,
    currentWinStreak: currentWinStreak,
    goalCompletionEvents: goalCompletionEvents,
    newMasterEvents: newMasterEvents,
    newAchievementEvents: newAchievementEvents,
    fireCelebration: fireCelebration,
    canonicalKeyPart: canonicalKeyPart,
    ownerCelebrationKey: Core.ownerCelebrationKey, // П21UNM232
    cleanLabel: cleanLabel,
    unclaimCelebration: unclaimCelebration, // П28NH28DH NH04
  };
});
