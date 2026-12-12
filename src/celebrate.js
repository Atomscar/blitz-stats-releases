// Blitz Stats — celebrate.js (конфетти-события).
// Канонический источник логики конфетти для сайта и приложения.
// Чистый vanilla JS, ноль зависимостей, без DOM внутри чистых функций:
//   - сайт: логика вшита в web-blitz.js (обфусцированный бандл), библиотека —
//     вендорный confetti.min.js (canvas-confetti 1.9.3, ISC);
//   - приложение: этот файл подключается напрямую — src-build/celebrate.js,
//     main-процесс решает «стрелять или нет», рендерер только исполняет залп.
// Правила (из задания пользователя, 10.12.2026; 10.12.2026 ~15:50 —
// конфетти ОБЯЗАТЕЛЬНО при победе и сериях побед, с настройкой вкл/выкл):
//   - залп ТОЛЬКО при новом событии: победа в бою, серия побед (3/5/10),
//     рекорд урона, новый Мастер, закрытие цели, новая медаль; ОДИН раз
//     за событие;
//   - дедупликация — по ключу события в store.celebrated (переживает
//     перезагрузку и автообновление каждые 5 сек);
//   - prefers-reduced-motion — конфетти нет вообще (событие при этом
//     помечается отпразднованным молча: момент уже прошёл);
//   - в виджете (?mode=widget) залпа нет — виджет это узкая плашка;
//   - цвета — золото + фирменные цвета Blitz Stats;
//   - библиотека canvas-confetti — ноль зависимостей, ISC (не MIT!),
//     dist/confetti.browser.js — 24 906 байт, вендорно, без CDN.
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BlitzCelebrate = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  var BLITZ_CONFETTI_COLORS = ['#ffb347', '#ff7a1a', '#ffd700', '#f5f8fc', '#e85d04'];
  var CELEBRATION_KINDS = ['win', 'streak', 'record', 'master', 'goal', 'achievement'];
  var MAX_CELEBRATED_KEYS = 300;

  // AF18: ключ события обязан существовать: null/undefined/'' раньше
  // claim'или 'win:null' и стреляли залпом без идентичности боя.
  function validEventKey(kind, key) {
    if (CELEBRATION_KINDS.indexOf(kind) < 0) return false;
    if (typeof key === 'number') return Number.isFinite(key);
    return typeof key === 'string' && key.trim().length > 0 && key.length <= 256;
  }
  function eventKey(kind, key) {
    return kind + ':' + String(key);
  }

  function isCelebrated(celebrated, kind, key) {
    return !!(validEventKey(kind, key) && celebrated && celebrated[eventKey(kind, key)]);
  }

  // Вехи (цель/Мастер/медаль) не вытесняются: цели перепроверяются
  // после каждого боя, и вытесненный ключ давал повторный залп за ту
  // же цель после 300 побед (ПДЕДУП230). Вытесняются только частые
  // win/record/streak, старые первыми.
  var MILESTONE_KINDS = { goal: true, master: true, achievement: true };
  function trimCelebrated(celebrated, protectKey) {
    // AF16: кап жёсткий и для вех (400 goal росли без предела), но
    // только что записанный ключ не вытесняем сам собой: сначала старые
    // частые, затем старые вехи, protectKey — никогда.
    var keys = Object.keys(celebrated);
    var excess = keys.length - MAX_CELEBRATED_KEYS;
    if (excess <= 0) return;
    var i;
    for (i = 0; i < keys.length && excess > 0; i++) {
      if (keys[i] === protectKey) continue;
      if (MILESTONE_KINDS[keys[i].split(':')[0]]) continue;
      delete celebrated[keys[i]];
      excess--;
    }
    for (i = 0; i < keys.length && excess > 0; i++) {
      if (keys[i] === protectKey || !(keys[i] in celebrated)) continue;
      delete celebrated[keys[i]];
      excess--;
    }
  }

  // Помечает событие отпразднованным. Возвращает true, если событие новое
  // (его надо отпраздновать), false — если уже было. Обрезка — не больше
  // MAX_CELEBRATED_KEYS ключей, старые не копятся.
  function claimCelebration(celebrated, kind, key, nowIso) {
    if (!celebrated || typeof celebrated !== 'object' || !validEventKey(kind, key)) return false;
    var k = eventKey(kind, key);
    if (celebrated[k]) return false;
    celebrated[k] = nowIso || new Date().toISOString();
    trimCelebrated(celebrated, k);
    return celebrated[k] ? true : false;
  }

  // Молча пометить событие (без залпа): уже наступивший момент, который
  // праздновать поздно/не нужно — например, цель была закрыта ещё до
  // создания, или у пользователя reduced-motion.
  function markCelebratedSilent(celebrated, kind, key, nowIso) {
    if (!celebrated || typeof celebrated !== 'object' || !validEventKey(kind, key)) return;
    var k = eventKey(kind, key);
    if (!celebrated[k]) celebrated[k] = nowIso || new Date().toISOString();
    trimCelebrated(celebrated, k);
  }

  function reducedMotionOn(matchMediaFn) {
    try {
      var mm = matchMediaFn || (typeof window !== 'undefined' && window.matchMedia);
      return !!(mm && mm('(prefers-reduced-motion: reduce)').matches);
    } catch (_e) {
      return false;
    }
  }

  // Залпы по видам событий (AF18: суммарно win+record+streak+goal за
  // один бой <= 300 частиц). Цвета добавляет вызывающий код.
  // win — компактный центральный (победа бывает часто, не перегружаем);
  // streak — большой центральный + два боковых (редкая веха 3/5/10);
  // record — большой центральный + два боковых; master — золотая «звезда»;
  // goal — боковые пушки; achievement — компактный центральный.
  function burstsFor(kind) {
    if (kind === 'win') return [{ particleCount: 50, spread: 90, origin: { y: 0.6 } }];
    if (kind === 'streak')
      return [
        { particleCount: 60, spread: 100, origin: { y: 0.6 } },
        { particleCount: 20, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 20, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'record')
      return [
        { particleCount: 60, spread: 100, origin: { y: 0.6 } },
        { particleCount: 20, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 20, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'master')
      return [
        { particleCount: 60, spread: 80, origin: { y: 0.5 }, shapes: ['star'], scalar: 1.1 },
        { particleCount: 30, spread: 120, origin: { y: 0.5 }, shapes: ['star'], scalar: 0.8 },
      ];
    if (kind === 'goal')
      return [
        { particleCount: 25, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 25, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'achievement') return [{ particleCount: 50, spread: 90, origin: { y: 0.6 } }];
    return [{ particleCount: 40, spread: 70, origin: { y: 0.6 } }];
  }

  // Чистая проверка целей: какие цели закрыты прямо сейчас.
  // ПДЕДУП230: значение — по метрике цели, как goalCurrentValue в
  // main. Раньше любая цель сравнивалась со средним уроном карьеры:
  // цель winrate=65 при avgDamage=1841 «закрывалась» сразу. Второй
  // аргумент — число (средний урон, только для метрики avgDamage)
  // или объект карьеры {winrate, survival, hitRate, totalBattles,
  // avgDamage}. Явный g.current — приоритет. Неизвестная метрика без
  // current — не событие: сравнивать не с чем, честно молчим.
  function strictGoalNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
    return null;
  }
  function goalCompletionEvents(goals, career) {
    var out = [];
    var seenGoal = {};
    (Array.isArray(goals) ? goals : []).forEach((g) => {
      if (!g || !g.id || seenGoal[String(g.id)]) return;
      seenGoal[String(g.id)] = true;
      var target = strictGoalNum(g.target);
      if (target == null || target <= 0) return;
      var cur = g.current != null ? strictGoalNum(g.current) : null;
      if (cur == null && g.current == null) {
        var metric = g.metric || 'avgDamage';
        if (typeof career === 'number') {
          cur = metric === 'avgDamage' ? strictGoalNum(career) : null;
        } else if (career && typeof career === 'object') {
          if (metric === 'winrate') cur = strictGoalNum(career.winrate);
          else if (metric === 'survival') cur = strictGoalNum(career.survival);
          else if (metric === 'accuracy')
            cur = strictGoalNum(career.hitRate != null ? career.hitRate : career.accuracy);
          else if (metric === 'battles')
            cur = strictGoalNum(career.totalBattles != null ? career.totalBattles : career.battles);
          else if (metric === 'avgDamage') cur = strictGoalNum(career.avgDamage);
        }
      }
      if (cur != null && cur >= target) out.push({ id: g.id, title: g.title || 'Цель' });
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
    var seenTank = {};
    (Array.isArray(rows) ? rows : []).forEach((r) => {
      if (!r || r.mastery !== 4) return;
      var id = strictGoalNum(r.tankId != null ? r.tankId : r.tank_id);
      if (id == null || !Number.isInteger(id) || id <= 0 || seenTank[id]) return;
      seenTank[id] = true;
      var prev = prevMasteryByTank && prevMasteryByTank[id];
      if (prev == null) return;
      var prevM = strictGoalNum(typeof prev === 'object' ? prev.m : prev);
      if (prevM != null && Number.isInteger(prevM) && prevM >= 0 && prevM < 4) {
        out.push({ tankId: id, name: r.name || 'Танк ' + id });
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
    var prev = {};
    prevItems.forEach((x) => {
      if (x && x.id != null) prev[String(x.id)] = true;
    });
    var out = [];
    var seenNext = {};
    (Array.isArray(nextItems) ? nextItems : []).forEach((x) => {
      // AF17: дубли во входе — одно событие, не два залпа.
      if (x && x.id != null && !prev[String(x.id)] && !seenNext[String(x.id)]) {
        seenNext[String(x.id)] = true;
        out.push({ id: x.id, name: x.name || String(x.id) });
      }
    });
    return out;
  }

  // Чистая проверка серии побед: сколько побед подряд в хвосте журнала.
  // Запись считается победой, только если это одиночный бой (battles===1)
  // с wins===1; агрегаты (battles>1) и поражения обрывают серию — порядок
  // боёв внутри агрегата неизвестен, честно не додумываем. Возвращает n.
  // Вехи для залпа — 3, 5, 10 (проверяет вызывающий код).
  function currentWinStreak(history) {
    var n = 0;
    if (!Array.isArray(history)) return 0;
    // ПДЕДУП230: дубли одного боя (тот же at/id) — один бой, а не
    // серия из трёх копий.
    var seen = {};
    for (var i = history.length - 1; i >= 0; i--) {
      var e = history[i];
      // AF17: result=loss/draw при wins=1 — конфликт, серия не считается.
      if (!e || e.battles !== 1 || e.wins !== 1 || e.result === 'loss' || e.result === 'draw')
        break;
      var identity = e.id != null ? 'id:' + e.id : e.at != null ? 'at:' + e.at : null;
      if (identity) {
        if (seen[identity]) continue;
        seen[identity] = true;
      }
      n++;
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
    var celebrated = deps.celebrated;
    if (CELEBRATION_KINDS.indexOf(kind) < 0) return { ok: false, reason: 'bad-kind' };
    if (!validEventKey(kind, key)) return { ok: false, reason: 'bad-key' };
    if (!celebrated || typeof celebrated !== 'object') return { ok: false, reason: 'no-store' };
    // 2.2.5: настройка «Конфетти» (по умолчанию вкл). Выключенное конфетти
    // не мешает статистике: событие не claim'ится, тост/уведомление — как обычно.
    if (deps.enabled === false) return { ok: false, reason: 'disabled' };
    if (reducedMotionOn(deps.matchMediaFn)) {
      markCelebratedSilent(celebrated, kind, key, deps.nowIso);
      if (typeof deps.save === 'function') {
        try {
          deps.save();
        } catch (_e) {
          /* сохранение праздника best-effort: сбой записи не ломает показ */
        }
      }
      return { ok: false, reason: 'reduced-motion' };
    }
    if (deps.isWidget) return { ok: false, reason: 'widget' };
    var hasLocal = typeof deps.confettiFn === 'function';
    var hasEmit = typeof deps.emit === 'function';
    if (!hasLocal && !hasEmit) return { ok: false, reason: 'no-lib' };
    if (isCelebrated(celebrated, kind, key)) return { ok: false, reason: 'duplicate' };
    var bursts = burstsFor(kind);
    var detail = {
      kind: kind,
      key: String(key),
      label: label || '',
      bursts: bursts,
      colors: BLITZ_CONFETTI_COLORS.slice(),
    };
    // ПДЕДУП230: один канал доставки (confettiFn+emit вместе давали два
    // залпа) и claim только ПОСЛЕ успешной доставки: упавший emit/
    // confetti раньше claim'ил событие и рапортил fired без залпа.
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
            deps.confettiFn(opts);
          };
          // Первый залп синхронно: его падение — честная ошибка без
          // claim; остальные разнесены по времени, как раньше.
          if (i === 0) fire();
          else
            setTimeout(() => {
              try {
                fire();
              } catch (_e) {
                /* отложенный показ best-effort */
              }
            }, i * 180);
        });
      } else {
        deps.emit(detail);
      }
    } catch (_e) {
      return { ok: false, reason: 'error' };
    }
    claimCelebration(celebrated, kind, key, deps.nowIso);
    if (typeof deps.save === 'function') {
      try {
        deps.save();
      } catch (_e) {
        /* сохранение праздника best-effort: сбой записи не ломает показ */
      }
    }
    if (Array.isArray(deps.calls))
      deps.calls.push({
        kind: kind,
        key: String(key),
        at: deps.nowIso || new Date().toISOString(),
      });
    if (typeof window !== 'undefined' && window.dispatchEvent) {
      try {
        window.dispatchEvent(new CustomEvent('blitz-celebrate', { detail: detail }));
      } catch (_e) {
        /* событие праздника best-effort: нет слушателя — не ошибка */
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
  };
});
