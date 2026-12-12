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
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN;
}

const MIN_INTERVAL_MS = 1000; // пол интервала: чаще раза в секунду не дёргаем API
const MAX_INTERVAL_MS = 300000; // AM17: потолок — максимум селекта настроек (5 мин)
const MAX_TIMER_DELAY_MS = 2147483647; // 2^31-1: больше Node укорачивает до 1 мс
const COUNTDOWN_PAUSE_ALLOWANCE_SEC = 30; // пауза после лимита WG — 30 с

// Эффективный интервал: ручной режим (<=0/мусор) — 0, иначе не ниже
// пола. Защита в модуле, а не только в настройках: битый store с
// интервалом 1 мс не должен превращаться в цикл hammering по API.
function effectiveIntervalMs(intervalMs) {
  const iv = toNum(intervalMs);
  if (!Number.isFinite(iv) || iv <= 0) return 0;
  // AM17: битый интервал 1e15 не обещает countdown в триллион секунд.
  return Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, iv));
}

// Дедлайн следующего цикла. intervalMs <= 0 — ручной режим, дедлайна
// нет (null). pausedUntil (пауза после лимита WG) позже обычного
// дедлайна — следующий цикл ровно в конце паузы, а не «на следующем
// тике после неё»: отсчёт на кнопке тогда честно показывает паузу.
function planNext(nowMs, intervalMs, pausedUntilMs) {
  const iv = effectiveIntervalMs(intervalMs);
  if (iv <= 0) return null;
  const now = toNum(nowMs);
  if (!Number.isFinite(now)) return null;
  let next = now + iv;
  const paused = toNum(pausedUntilMs);
  if (Number.isFinite(paused) && paused > next) next = paused;
  return next;
}

// Остаток до дедлайна в целых секундах для кнопки «Обновить (N с)».
// null — показывать нечего (ручной режим или дедлайн неизвестен).
// Просроченный дедлайн — 0, а не отрицательное число и не «зависший»
// остаток: сколько бы рендерер ни спал, цифра считается от времени.
// Потолок — интервал + допуск паузы: дедлайн мог остаться от прежнего
// большого интервала (300 с при нынешних 5 с), кнопка не обещает
// ожидание, которого расписание уже не держит. Копия формулы — в
// renderer/index.html (autoRefreshCountdownSec), менять синхронно.
function countdownSec(nextAtMs, nowMs, intervalMs) {
  const iv = effectiveIntervalMs(intervalMs);
  if (iv <= 0) return null;
  const next = toNum(nextAtMs);
  const now = toNum(nowMs);
  if (!Number.isFinite(next) || !Number.isFinite(now)) return null;
  const cap = Math.ceil(iv / 1000) + COUNTDOWN_PAUSE_ALLOWANCE_SEC;
  return Math.min(cap, Math.max(0, Math.ceil((next - now) / 1000)));
}

// Страховка рендерера: дедлайн просрочен СТРОГО больше чем на два
// интервала. Один интервал просрочки — норма (цикл ещё идёт, main
// не успел разослать новый дедлайн); два — main-таймер мёртв.
function safetyDue(nextAtMs, nowMs, intervalMs) {
  const iv = effectiveIntervalMs(intervalMs);
  if (iv <= 0) return false;
  const next = toNum(nextAtMs);
  const now = toNum(nowMs);
  if (!Number.isFinite(next) || !Number.isFinite(now)) return false;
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
  const o = opts || {};
  const nowFn = typeof o.now === 'function' ? o.now : Date.now;
  const setTimeoutFn = typeof o.setTimeout === 'function' ? o.setTimeout : setTimeout;
  const clearTimeoutFn = typeof o.clearTimeout === 'function' ? o.clearTimeout : clearTimeout;
  const onTick = typeof o.onTick === 'function' ? o.onTick : () => {};
  const onDeadline = typeof o.onDeadline === 'function' ? o.onDeadline : () => {};
  const onError = typeof o.onError === 'function' ? o.onError : null;
  let timer = null;
  let deadline = null;
  let intervalMs = 0;
  let generation = 0; // защита от устаревшего таймера после перепланирования

  function reportError(err, where) {
    if (onError) {
      try {
        onError(err, where);
        return;
      } catch {
        /* обработчик ошибок сам упал — падаем в console.error ниже */
      }
    }
    try {
      console.error('[auto-refresh] ' + where + ':', err);
    } catch {
      /* даже console недоступен — расписание важнее отчёта */
    }
  }

  // Изоляция колбэка: бросок onDeadline не отменяет планирование и не
  // съедает тик, бросок onTick не выходит из таймера в main-процесс.
  function safeCall(fn, arg, where) {
    try {
      fn(arg);
    } catch (err) {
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
    timer = null;
    deadline = null;
    intervalMs = 0;
    reportError(err, 'schedule');
    safeCall(onDeadline, null, 'onDeadline');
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
        remaining = deadline - nowFn();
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
      schedule(intervalMs, 0);
      safeCall(onTick, undefined, 'onTick');
    }, delay);
    // Таймер автообновления не должен держать процесс при выходе.
    if (timer && typeof timer.unref === 'function') {
      try {
        timer.unref();
      } catch {
        /* фейковый таймер в тестах без unref — нормально */
      }
    }
  }

  // (Пере)планирование: старт, смена интервала, ручное обновление
  // (дедлайн предсказуемо сдвигается на полный интервал от клика),
  // конец паузы лимита. Возвращает новый дедлайн или null (ручной).
  // Возврат — текущее состояние после onDeadline: реентерабельный
  // stop()/schedule() внутри обработчика не оставляет вызывающего с
  // дедлайном, которого уже нет.
  function schedule(nextIntervalMs, pausedUntilMs) {
    generation++;
    const gen = generation;
    clearTimer();
    intervalMs = effectiveIntervalMs(nextIntervalMs);
    try {
      const now = nowFn();
      deadline = planNext(now, intervalMs, pausedUntilMs);
      if (intervalMs > 0 && deadline === null) {
        // Интервал есть, а дедлайна нет — часы отдали мусор.
        throw new Error('auto-refresh: часы вернули некорректное время');
      }
      if (deadline !== null) arm(gen, deadline - now);
    } catch (err) {
      return failSchedule(err);
    }
    safeCall(onDeadline, deadline, 'onDeadline');
    return deadline;
  }

  function stop() {
    generation++;
    clearTimer();
    deadline = null;
    intervalMs = 0; // пара deadline/interval не остаётся рассинхроненной
    safeCall(onDeadline, null, 'onDeadline');
  }

  return {
    schedule,
    stop,
    deadline: () => deadline,
    intervalMs: () => intervalMs,
    timer: () => timer,
  };
}

module.exports = {
  planNext,
  countdownSec,
  safetyDue,
  createScheduler,
  effectiveIntervalMs,
  MIN_INTERVAL_MS,
  MAX_INTERVAL_MS,
  MAX_TIMER_DELAY_MS,
  COUNTDOWN_PAUSE_ALLOWANCE_SEC,
};
