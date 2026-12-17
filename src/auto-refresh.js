// auto-refresh.js — расписание автообновления статистики (2.2.7,
// пакет 6г, находка 03:46). Раньше обратный отсчёт на кнопке
// «Обновить» считал ТИКИ 1-секундного setInterval в рендерере:
// Chromium душит таймеры скрытого/перекрытого окна (главное окно в
// трее, виджет под fullscreen-игрой) вплоть до ~1 раза в минуту, и
// после часа в трее кнопка показывала «(47 с)» при интервале 60 с,
// хотя данные обновлялись каждую минуту. Плюс рендерер сам дёргал
// refresh(false) по истечении своего счётчика — два хозяина
// расписания, цифра и факт расходились.
//
// Теперь хозяин расписания один — main-процесс: планировщик хранит
// дедлайн следующего цикла (nextAutoRefreshAt, epoch ms), UI считает
// остаток от дедлайна и текущего времени, а не декрементом. Тик
// рендерера может опаздывать сколько угодно (throttling, сон) —
// первая же перерисовка после пробуждения покажет верную цифру.
// Рендерер-триггер обновления убран; осталась только страховка:
// дедлайн просрочен больше чем на 2 интервала — main-таймер мёртв,
// рендерер просит одно обновление (main при этом перепланирует
// дедлайн, страховка сама себя гасит).
//
// Чистый модуль без Electron: время и таймеры инжектятся, тестируется
// в обычном node (tools/auto-refresh.test.cjs). Рендерер не может
// require() этот файл (sandbox), поэтому формула отсчёта продублирована
// в renderer/index.html (autoRefreshCountdownSec) — юнит-тест следит
// grep-гейтом, что обе копии на месте и декремента не осталось.
// Number(null) === 0: без этой проверки отсутствующий дедлайн
// превращался бы в эпоху (1970) — отсчёт 0 и вечная страховка.
//
// ПАР 2.2.9 (deep-analysis 12 Dec 2026 12:06): колбэки изолированы
// try/catch + onError (бросок onTick/onDeadline не убивает main и не
// съедает тик), задержка таймера режется на хопы <= 2^31-1 (Node
// превращает большую задержку в 1 мс — шторм тиков в лимит WG), пол
// интервала 1000 мс в самом модуле, stop сбрасывает intervalMs, сбой
// планирования = deadline null + onDeadline(null), у countdownSec
// потолок интервал + допуск паузы (устаревший дедлайн не обещает
// 300 с при интервале 5 с).
function toNum(v) {
  // HM32-230: каноническая числовая строка из синка — то же число
  // (как интервал/pausedUntil); мусор/bool/null — NaN, не эпоха.
  if (typeof v === 'string' && /^[+]?\d+([.,]\d+)?([eE][+-]?\d+)?$/.test(v.trim()))
    return Number(v.trim().replace(',', '.')); /* DH2146D16-ZJG09 десятичная запятая синка */
  if (typeof v === 'bigint')
    return v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : Number.NaN;
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN;
}
// HM28-230: epoch ms за 2100 — битые часы, не дедлайн: MAX_VALUE давал
// deadline=MAX, delay 0 и петлю тиков (hammering API).
const MAX_EPOCH_MS = Date.UTC(2100, 0, 1);

const MIN_INTERVAL_MS = 1000; // пол интервала: чаще раза в секунду не дёргаем API
const MAX_INTERVAL_MS = 300000; // AM17: потолок — максимум селекта настроек (5 мин)
const MAX_TIMER_DELAY_MS = 2147483647; // 2^31-1: больше Node укорачивает до 1 мс
const COUNTDOWN_PAUSE_ALLOWANCE_SEC = 30; // пауза после лимита WG — 30 с

// Эффективный интервал: ручной режим (<=0/мусор) — 0, иначе не ниже
// пола. Защита в модуле, а не только в настройках: битый store с
// интервалом 1 мс не должен превращаться в цикл hammering по API.
function effectiveIntervalMs(intervalMs) {
  // GW03-230: интервал-строка из синка ('5000') — тот же интервал,
  // как pausedUntil-строка в planNext; мусорная строка — ручной режим.
  const iv = toNum(intervalMs); /* DH2146D16-ZJG09 единый канон интервала */
  if (!Number.isFinite(iv) || iv <= 0) return 0;
  // AM17: битый интервал 1e15 не обещает countdown в триллион секунд.
  return Math.round(Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, iv)));
}

// Дедлайн следующего цикла. intervalMs <= 0 — ручной режим, дедлайна
// нет (null). pausedUntil (пауза после лимита WG) позже обычного
// дедлайна — следующий цикл ровно в конце паузы, а не «на следующем
// тике после неё»: отсчёт на кнопке тогда честно показывает паузу.
function epochMsWA(v) {
  const n = toNum(v);
  return Number.isFinite(n) && n > 0 && n < 1e11 ? n * 1000 : n;
} // ПDH0559D16-WA03 epoch-секунды — тот же момент, не 1970
function planNext(nowMs, intervalMs, pausedUntilMs) {
  const iv = effectiveIntervalMs(intervalMs);
  if (iv <= 0) return null;
  const now = epochMsWA(nowMs);
  if (!Number.isFinite(now) || now < 0 || now > MAX_EPOCH_MS) return null;
  let next = now + iv;
  // EF31-230: pausedUntil строкой из синка ('1060000') — каноническое
  // число, пауза WG не теряется; мусорная строка паузой не является.
  // FM08-230: '+1060000' и '1.06e6' — та же каноническая пауза из синка.
  const paused = epochMsWA(pausedUntilMs); // ПDH0559D16-WA03
  // ПBQ1-230: пауза капится now+MAX_INTERVAL+30с — откат часов или
  // битая пауза (1e15) не убивает автообновление на годы.
  const pauseCap =
    now +
    MAX_INTERVAL_MS +
    COUNTDOWN_PAUSE_ALLOWANCE_SEC *
      1000; /* реальная пауза WG законна до максимума; DH2146D16-ZJG07 капит только обещание отсчёта */
  if (Number.isFinite(paused) && paused > next) next = Math.min(paused, pauseCap);
  return Math.round(next);
}

// Остаток до дедлайна в целых секундах для кнопки «Обновить (N с)».
// null — показывать нечего (ручной режим или дедлайн неизвестен).
// Просроченный дедлайн — 0, а не отрицательное число и не «зависший»
// остаток: сколько бы рендерер ни спал, цифра считается от времени.
// Потолок — MAX_INTERVAL + допуск паузы (П23CK-HI02): законная пауза
// лимита WG до 330 с при интервале 5 с показывается честно и убывает,
// а не застревает на «интервал + 30». Устаревший дедлайн прежнего
// интервала ограничен тем же максимумом расписания planNext. Копия — в
// renderer/index.html (autoRefreshCountdownSec), менять синхронно.
function countdownSec(nextAtMs, nowMs, intervalMs) {
  const iv = effectiveIntervalMs(intervalMs);
  if (iv <= 0) return null;
  const next = epochMsWA(nextAtMs); // ПDH0559D16-WA03
  const now = epochMsWA(nowMs);
  if (!Number.isFinite(next) || !Number.isFinite(now) || now < 0 || next < 0 || now > MAX_EPOCH_MS)
    return null; /* DH2146D16-ZJG08 битые часы — честный null, как planNext */
  const cap =
    Math.ceil(iv / 1000) +
    COUNTDOWN_PAUSE_ALLOWANCE_SEC; /* DH2146D16-ZJG07 кап от выбранного интервала, не от максимума */
  return Math.min(cap, Math.max(0, Math.ceil((next - now) / 1000)));
}

// Страховка рендерера: дедлайн просрочен СТРОГО больше чем на два
// интервала. Один интервал просрочки — норма (цикл ещё идёт, main
// не успел разослать новый дедлайн); два — main-таймер мёртв.
function safetyDue(nextAtMs, nowMs, intervalMs) {
  const iv = effectiveIntervalMs(intervalMs);
  if (iv <= 0) return false;
  const next = epochMsWA(nextAtMs); // ПDH0559D16-WA03
  const now = epochMsWA(nowMs);
  if (!Number.isFinite(next) || !Number.isFinite(now) || now < 0 || next < 0)
    return false; /* DH2146D16-ZJG08 */
  // ПBQ1-230: дедлайн неправдоподобно далеко в будущем — расписание битое.
  if (next - now > MAX_INTERVAL_MS + COUNTDOWN_PAUSE_ALLOWANCE_SEC * 1000 + 2 * iv) return true;
  return now - next > 2 * iv;
}

// Планировщик одного таймера-дедлайна (setTimeout-цепочка, не
// setInterval): каждый цикл планируется от момента срабатывания,
// поэтому сон ПК / долгая пауза не дают «догоняющей» серии циклов —
// после пробуждения один цикл и новый дедлайн от пробуждения.
// onDeadline(nextAt|null) зовётся при каждом (пере)планировании —
// main рассылает дедлайн окнам лёгким событием, без полного state.
// onTick() — сам цикл обновления; следующий дедлайн выставлен ДО
// onTick, поэтому долгий/упавший цикл не сдвигает расписание и
// отсчёт никогда не смотрит в прошлое дольше одного цикла.
// onError(err, where) — куда сообщать об изолированных бросках
// колбэков и сбоях планирования; без него ошибка пишется в
// console.error, но наружу из таймера не выходит никогда.
function createScheduler(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  // GW04-230: бросающий геттер opts — отсутствующая опция, не бросок.
  const opt = (k) => {
    try {
      return o[k];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return undefined;
    }
  };
  const fnOpt = (k, fb) => {
    const v = opt(k);
    return typeof v === 'function' ? v : fb;
  };
  const nowFn = fnOpt('now', Date.now);
  const setTimeoutFn = fnOpt('setTimeout', setTimeout);
  const clearTimeoutFn = fnOpt('clearTimeout', clearTimeout);
  const rawOnTick = opt('onTick');
  const onTick = typeof rawOnTick === 'function' ? rawOnTick : () => {};
  // HM30-230: onTick задан, но не функция — расписание не обещает
  // refresh, которого никогда не будет (false-green).
  const onTickInvalid = rawOnTick !== undefined && typeof rawOnTick !== 'function';
  const onDeadline = fnOpt('onDeadline', () => {});
  const onError = fnOpt('onError', null);
  let timer = null;
  let deadline = null;
  let intervalMs = 0;
  let generation = 0; // защита от устаревшего таймера после перепланирования
  // EF30-230: реентерабельный schedule() из onDeadline коалесцируется:
  // тот же интервал/пауза — no-op, другой — один отложенный вызов
  // после уведомления, а не рекурсия до RangeError.
  let tickActive = false; // HM29-230: async onTick не накладывается
  let tickEpoch = 0; // П25CV-QP04: stop инвалидирует зависший тик прежнего расписания
  let tickCoalesced = 0; // JO06-230: сколько тиков съел зависший onTick
  let tickHangReported = false;
  let notifyingDeadline = false;
  let pendingSchedule = null;
  let lastPausedKey = '';
  function notifyDeadline() {
    if (notifyingDeadline) return;
    notifyingDeadline = true;
    const sent = deadline;
    try {
      safeCall(onDeadline, deadline, 'onDeadline');
    } finally {
      notifyingDeadline = false;
    }
    if (pendingSchedule) {
      const p = pendingSchedule;
      pendingSchedule = null;
      schedule(p[0], p[1]);
    } else if (deadline !== sent) {
      // GW02-230: stop() внутри onDeadline поменял дедлайн, а его
      // notifyDeadline был подавлен флагом — UI обязан получить null,
      // а не висеть со старым отсчётом.
      notifyDeadline();
    }
  }

  function reportError(err, where) {
    if (onError) {
      try {
        const r = onError(err, where);
        // GW01-230: async onError — его отклонение тоже не unhandled.
        if (r && typeof r.then === 'function') {
          let settled = false;
          r.then(null, (e) => {
            if (settled) return;
            settled = true;
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          });
        }
        return;
      } catch (e) {
        /* обработчик ошибок сам упал — падаем в console.error ниже */ if (
          globalThis.__blitzNoteSwallowed
        )
          globalThis.__blitzNoteSwallowed(e);
      }
    }
    try {
      console.error('[auto-refresh] ' + where + ':', err);
    } catch (e) {
      /* даже console недоступен — расписание важнее отчёта */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(e);
    }
  }

  // Изоляция колбэка: бросок onDeadline не отменяет планирование и не
  // съедает тик, бросок onTick не выходит из таймера в main-процесс.
  function safeCall(fn, arg, where) {
    // HM29-230: долгий async-цикл коалесцирует следующие тики —
    // следующий дедлайн уже выставлен, refresh не накладывается.
    if (where === 'onTick' && tickActive) {
      // JO06-230: зависший async onTick раньше молча коалесцировал
      // тики вечно при живом дедлайне (ложное «всё хорошо»). После
      // двух съеденных тиков честно сообщаем об зависании (один раз
      // на эпизод); сериализация HM29 сохраняется — наложения нет.
      tickCoalesced += 1;
      if (tickCoalesced >= 2 && !tickHangReported) {
        tickHangReported = true;
        reportError(
          new Error('auto-refresh: onTick завис (пропущено тиков: ' + tickCoalesced + ')'),
          'onTick-hang',
        );
        /* DH2034D16-ZIL01: после порога зависания — новая эпоха: зависший
           тик больше не коалесцирует расписание вечно, следующий дедлайн
           реально запускает цикл; позднее завершение старого тика флаг
           новой эпохи не трогает (myTickEpoch). Сериализация HM29 внутри
           эпохи сохранена. */
        tickEpoch++;
        tickActive = false;
        tickCoalesced = 0;
        tickHangReported = false;
      }
      return;
    }
    const myTickEpoch = tickEpoch;
    if (where === 'onTick') {
      tickActive = true;
      tickCoalesced = 0;
      tickHangReported = false;
    }
    try {
      const r = fn(arg);
      // GW01/HM31-230: once-guard — повторные reject чужого thenable
      // не плодят onError, первый обрабатывается сразу.
      if (r && typeof r.then === 'function') {
        let settled = false;
        const done = (err) => {
          if (settled) return;
          settled = true;
          // П25CV-QP04: позднее завершение тика прежней эпохи не трогает флаг новой.
          if (where === 'onTick' && myTickEpoch === tickEpoch) {
            tickActive = false;
            tickCoalesced = 0;
            tickHangReported = false;
          }
          if (err) reportError(err, where);
        };
        r.then(
          () => done(null),
          (err) => done(err || new Error('auto-refresh: tick rejected')),
        );
      } else if (where === 'onTick' && myTickEpoch === tickEpoch) tickActive = false;
    } catch (err) {
      if (where === 'onTick' && myTickEpoch === tickEpoch) {
        tickActive = false;
        tickCoalesced = 0;
        tickHangReported = false;
      }
      reportError(err, where);
    }
  }

  function clearTimer() {
    if (timer !== null) {
      try {
        clearTimeoutFn(timer);
      } catch (err) {
        // Таймер мог уже сработать; если нет — его убьёт generation.
        reportError(err, 'clearTimeout');
      }
      timer = null;
    }
  }

  // Сбой планирования (часы/таймер бросили): честное состояние —
  // дедлайна нет, интервала нет, UI узнаёт null и не показывает
  // устаревший дедлайн из прошлого. Возвращаем текущее состояние:
  // обработчик onDeadline мог реентерабельно перепланировать.
  function failSchedule(err) {
    // FM06-230: сбой после взвода таймера не оставляет живой таймер при
    // deadline=null — поколение инвалидирует его, clearTimeout снимает.
    generation++;
    const armed = timer;
    timer = null;
    if (armed !== null) {
      try {
        clearTimeoutFn(armed);
      } catch (clearErr) {
        reportError(clearErr, 'clearTimeout');
      }
    }
    deadline = null;
    intervalMs = 0;
    reportError(err, 'schedule');
    notifyDeadline();
    return deadline;
  }

  // Взвод таймера хопами: задержка больше 2^31-1 (пауза на 30 дней)
  // режется на куски, по срабатывании хопа остаток перевзводится без
  // тика и без нового onDeadline — дедлайн тот же.
  function arm(gen, delayMs) {
    const delay = Math.min(Math.max(0, delayMs), MAX_TIMER_DELAY_MS);
    const isHop = delayMs > MAX_TIMER_DELAY_MS;
    timer = setTimeoutFn(() => {
      if (gen !== generation) return; // перепланировали — этот таймер мёртв
      timer = null;
      let remaining;
      try {
        // ПDO13-230: часы вернули null/''/false — deadline - null давал
        // остаток в дни и тик терялся. Не-число = NaN (ветка BQ03 ниже).
        remaining = deadline - epochMsWA(nowFn());
      } catch (err) {
        // AM16: одноразовый сбой часов при сработавшем таймере не касует
        // тик и расписание: таймер сработал — срок настал. На хопе
        // (дедлайн заведомо дальше) перевзводимся без тика.
        reportError(err, 'clock');
        if (!isHop) {
          remaining = 0;
        } else {
          try {
            arm(gen, delayMs);
          } catch (armErr) {
            failSchedule(armErr);
          }
          return;
        }
      }
      if (!Number.isFinite(remaining)) {
        // ПBQ2-230: часы вернули NaN (не бросили) — как сбой AM16:
        // срок настал, тик + перевзвод; на хопе перевзвод без тика.
        reportError(new Error('auto-refresh: часы вернули NaN'), 'clock');
        if (isHop) {
          try {
            arm(gen, delayMs);
          } catch (armErr) {
            failSchedule(armErr);
          }
          return;
        }
        remaining = 0;
      }
      // П23R-BB02: остаток больше интервала + допуска паузы при сработавшем
      // монотонном таймере — часы ушли назад (или смена пояса на запад):
      // тик сразу, а не молчание на величину отката. Хоп не трогаем.
      if (!isHop && remaining > intervalMs + COUNTDOWN_PAUSE_ALLOWANCE_SEC * 1000 + 1000)
        remaining = 0;
      if (remaining > 0) {
        // Хоп или часы ушли назад: дедлайн ещё впереди, перевзвод.
        try {
          arm(gen, remaining);
        } catch (err) {
          failSchedule(err);
        }
        return;
      }
      // Следующий дедлайн — до цикла: расписание не зависит от того,
      // сколько цикл займёт и упадёт ли он. Бросок onDeadline внутри
      // schedule изолирован и тик не съедает.
      const genBefore = generation;
      schedule(intervalMs, 0);
      // ПBQ2-230: stop()/перепланирование из onDeadline подавляет тик —
      // generation ушёл дальше, чем одно перепланирование schedule().
      if (generation !== genBefore + 1) return;
      safeCall(onTick, undefined, 'onTick');
    }, delay);
    // Таймер автообновления не должен держать процесс при выходе.
    // FM06-230: доступ к timer.unref внутри try — бросающий геттер
    // фейкового таймера не превращает успешный взвод в failSchedule.
    try {
      if (timer && typeof timer.unref === 'function') timer.unref();
    } catch (e) {
      /* фейковый таймер в тестах без unref — нормально */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(e);
    }
  }

  // (Пере)планирование: старт, смена интервала, ручное обновление
  // (дедлайн предсказуемо сдвигается на полный интервал от клика),
  // конец паузы лимита. Возвращает новый дедлайн или null (ручной).
  // Возврат — текущее состояние после onDeadline: реентерабельный
  // stop()/schedule() внутри обработчика не оставляет вызывающего с
  // дедлайном, которого уже нет.
  // JO07-230: pausedUntil=Object.create(null) — String() бросает.
  const pausedKeyOf = (v) => {
    try {
      return String(v ?? '');
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return '<unprintable>';
    }
  };
  function schedule(nextIntervalMs, pausedUntilMs) {
    if (notifyingDeadline) {
      const pausedKey = pausedKeyOf(pausedUntilMs);
      // FM07-230: коалесценция только без отложенного вызова. Если
      // pending уже есть, последний вызов побеждает, даже когда он
      // равен текущему интервалу (schedule(60000) затем schedule(5000)
      // при текущем 5000 — итог 5000, а не отложенные 60000).
      if (
        !pendingSchedule &&
        effectiveIntervalMs(nextIntervalMs) === intervalMs &&
        pausedKey === lastPausedKey
      )
        return deadline;
      pendingSchedule = [nextIntervalMs, pausedUntilMs];
      return deadline;
    }
    lastPausedKey = pausedKeyOf(pausedUntilMs);
    generation++;
    const gen = generation;
    clearTimer();
    const prevIntervalMs = intervalMs;
    intervalMs = effectiveIntervalMs(nextIntervalMs);
    if (intervalMs !== prevIntervalMs && prevIntervalMs !== 0) {
      /* DH0729D16-WU04: смена интервала — новое расписание: зависший
         тик прежнего не коалесцирует будущие, как stop/ручной режим.
         Тот же интервал (внутреннее перепланирование тика)
         сериализацию внутри эпохи сохраняет. */
      tickEpoch++;
      tickActive = false;
      tickCoalesced = 0;
      tickHangReported = false;
    }
    if (intervalMs === 0) {
      // П25CV-QP04: ручной режим — как stop для зависшего тика.
      tickEpoch++;
      tickActive = false;
      tickCoalesced = 0;
      tickHangReported = false;
    }
    if (onTickInvalid && intervalMs > 0)
      return failSchedule(new Error('auto-refresh: onTick не функция'));
    try {
      let now = epochMsWA(nowFn());
      if (!Number.isFinite(now) && intervalMs > 0) {
        // ПBQ2-230: часы отдали NaN — расписание живёт от реального
        // времени, а не умирает (бросок часов — прежний failSchedule).
        reportError(new Error('auto-refresh: часы вернули NaN'), 'clock');
        now = Date.now();
      }
      deadline = planNext(now, intervalMs, pausedUntilMs);
      if (intervalMs > 0 && deadline === null) {
        // Интервал есть, а дедлайна нет — часы отдали мусор.
        throw new Error('auto-refresh: часы вернули некорректное время');
      }
      if (deadline !== null) arm(gen, deadline - now);
    } catch (err) {
      return failSchedule(err);
    }
    notifyDeadline();
    return deadline;
  }

  function stop() {
    generation++;
    // П25CV-QP04: сон/блокировка — зависший onTick прежнего расписания
    // не душит новое после пробуждения; сериализация внутри эпохи цела.
    tickEpoch++;
    tickActive = false;
    tickCoalesced = 0;
    tickHangReported = false;
    clearTimer();
    deadline = null;
    intervalMs = 0; // пара deadline/interval не остаётся рассинхроненной
    pendingSchedule = null;
    lastPausedKey = '';
    notifyDeadline();
  }

  return {
    schedule,
    stop,
    deadline: () => deadline,
    intervalMs: () => intervalMs,
    timer: () => timer,
  };
}

module.exports = Object.freeze({
  planNext,
  countdownSec,
  safetyDue,
  createScheduler,
  effectiveIntervalMs,
  MIN_INTERVAL_MS,
  MAX_INTERVAL_MS,
  MAX_TIMER_DELAY_MS,
  COUNTDOWN_PAUSE_ALLOWANCE_SEC,
});
