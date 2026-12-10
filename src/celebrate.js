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
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.BlitzCelebrate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var BLITZ_CONFETTI_COLORS = ['#ffb347', '#ff7a1a', '#ffd700', '#f5f8fc', '#e85d04'];
  var CELEBRATION_KINDS = ['win', 'streak', 'record', 'master', 'goal', 'achievement'];
  var MAX_CELEBRATED_KEYS = 300;

  function eventKey(kind, key) {
    return kind + ':' + String(key);
  }

  function isCelebrated(celebrated, kind, key) {
    return !!(celebrated && celebrated[eventKey(kind, key)]);
  }

  // Помечает событие отпразднованным. Возвращает true, если событие новое
  // (его надо отпраздновать), false — если уже было. Обрезка — не больше
  // MAX_CELEBRATED_KEYS ключей, старые не копятся.
  function claimCelebration(celebrated, kind, key, nowIso) {
    if (!celebrated || typeof celebrated !== 'object') return false;
    var k = eventKey(kind, key);
    if (celebrated[k]) return false;
    celebrated[k] = nowIso || new Date().toISOString();
    var keys = Object.keys(celebrated);
    if (keys.length > MAX_CELEBRATED_KEYS) {
      keys.slice(0, keys.length - MAX_CELEBRATED_KEYS).forEach(function (x) {
        delete celebrated[x];
      });
    }
    return true;
  }

  // Молча пометить событие (без залпа): уже наступивший момент, который
  // праздновать поздно/не нужно — например, цель была закрыта ещё до
  // создания, или у пользователя reduced-motion.
  function markCelebratedSilent(celebrated, kind, key, nowIso) {
    if (!celebrated || typeof celebrated !== 'object') return;
    var k = eventKey(kind, key);
    if (!celebrated[k]) celebrated[k] = nowIso || new Date().toISOString();
  }

  function reducedMotionOn(matchMediaFn) {
    try {
      var mm = matchMediaFn || (typeof window !== 'undefined' && window.matchMedia);
      return !!(mm && mm('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  // Залпы по видам событий. Цвета добавляет вызывающий код.
  // win — компактный центральный (победа бывает часто, не перегружаем);
  // streak — большой центральный + два боковых (редкая веха 3/5/10);
  // record — большой центральный + два боковых; master — золотая «звезда»;
  // goal — боковые пушки; achievement — компактный центральный.
  function burstsFor(kind) {
    if (kind === 'win') return [{ particleCount: 80, spread: 90, origin: { y: 0.6 } }];
    if (kind === 'streak')
      return [
        { particleCount: 120, spread: 100, origin: { y: 0.6 } },
        { particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'record')
      return [
        { particleCount: 120, spread: 100, origin: { y: 0.6 } },
        { particleCount: 60, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 60, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'master')
      return [
        { particleCount: 90, spread: 80, origin: { y: 0.5 }, shapes: ['star'], scalar: 1.1 },
        { particleCount: 50, spread: 120, origin: { y: 0.5 }, shapes: ['star'], scalar: 0.8 },
      ];
    if (kind === 'goal')
      return [
        { particleCount: 70, angle: 60, spread: 60, origin: { x: 0, y: 0.7 } },
        { particleCount: 70, angle: 120, spread: 60, origin: { x: 1, y: 0.7 } },
      ];
    if (kind === 'achievement') return [{ particleCount: 80, spread: 90, origin: { y: 0.6 } }];
    return [{ particleCount: 60, spread: 70, origin: { y: 0.6 } }];
  }

  // Чистая проверка целей: какие цели закрыты прямо сейчас.
  // effective current — как в рендере: g.current, иначе средний урон карьеры.
  function goalCompletionEvents(goals, careerAvgDamage) {
    var out = [];
    (goals || []).forEach(function (g) {
      if (!g || !g.id || !(g.target > 0)) return;
      var cur = g.current != null ? Number(g.current) : Number(careerAvgDamage);
      if (Number.isFinite(cur) && cur >= Number(g.target))
        out.push({ id: g.id, title: g.title || 'Цель' });
    });
    return out;
  }

  // Чистая проверка Мастеров: танк стал Мастером (4) только если раньше
  // у него был знак ниже (1–3). Танк, впервые увиденный сразу Мастером,
  // НЕ считается новым: неизвестно, когда знак получен — честно молчим.
  function newMasterEvents(prevMasteryByTank, rows) {
    var out = [];
    (rows || []).forEach(function (r) {
      if (!r || Number(r.mastery) !== 4) return;
      var id = Number(r.tankId != null ? r.tankId : r.tank_id);
      if (!Number.isFinite(id)) return;
      var prev = prevMasteryByTank && prevMasteryByTank[id];
      if (prev && Number(prev.m) > 0 && Number(prev.m) < 4) {
        out.push({ tankId: id, name: r.name || 'Танк ' + id });
      }
    });
    return out;
  }

  // Чистая проверка медалей: id, которых не было в прошлом снимке.
  // Первый снимок (prev пуст) — не событие: все медали pre-existing.
  function newAchievementEvents(prevItems, nextItems) {
    if (!prevItems || !prevItems.length) return [];
    var prev = {};
    prevItems.forEach(function (x) {
      if (x && x.id != null) prev[String(x.id)] = true;
    });
    var out = [];
    (nextItems || []).forEach(function (x) {
      if (x && x.id != null && !prev[String(x.id)])
        out.push({ id: x.id, name: x.name || String(x.id) });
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
    for (var i = history.length - 1; i >= 0; i--) {
      var e = history[i];
      if (!e || Number(e.battles) !== 1 || Number(e.wins) !== 1) break;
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
    // 2.2.5: настройка «Конфетти» (по умолчанию вкл). Выключенное конфетти
    // не мешает статистике: событие не claim'ится, тост/уведомление — как обычно.
    if (deps.enabled === false) return { ok: false, reason: 'disabled' };
    if (reducedMotionOn(deps.matchMediaFn)) {
      markCelebratedSilent(celebrated, kind, key, deps.nowIso);
      if (typeof deps.save === 'function') {
        try {
          deps.save();
        } catch (e) {}
      }
      return { ok: false, reason: 'reduced-motion' };
    }
    if (deps.isWidget) return { ok: false, reason: 'widget' };
    var hasLocal = typeof deps.confettiFn === 'function';
    var hasEmit = typeof deps.emit === 'function';
    if (!hasLocal && !hasEmit) return { ok: false, reason: 'no-lib' };
    if (!claimCelebration(celebrated, kind, key, deps.nowIso))
      return { ok: false, reason: 'duplicate' };
    if (typeof deps.save === 'function') {
      try {
        deps.save();
      } catch (e) {}
    }
    var bursts = burstsFor(kind);
    var detail = {
      kind: kind,
      key: String(key),
      label: label || '',
      bursts: bursts,
      colors: BLITZ_CONFETTI_COLORS.slice(),
    };
    if (hasLocal) {
      try {
        bursts.forEach(function (b, i) {
          setTimeout(function () {
            try {
              var opts = {
                colors: BLITZ_CONFETTI_COLORS.slice(),
                disableForReducedMotion: true,
                zIndex: 99999,
              };
              Object.keys(b).forEach(function (k) {
                opts[k] = b[k];
              });
              deps.confettiFn(opts);
            } catch (e) {}
          }, i * 180);
        });
      } catch (e) {
        return { ok: false, reason: 'error' };
      }
    }
    if (hasEmit) {
      try {
        deps.emit(detail);
      } catch (e) {}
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
      } catch (e) {}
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
