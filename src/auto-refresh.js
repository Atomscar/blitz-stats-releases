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
function toNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN;
}

// Дедлайн следующего цикла. intervalMs <= 0 — ручной режим, дедлайна
// нет (null). pausedUntil (пауза после лимита WG) позже обычного
// дедлайна — следующий цикл ровно в конце паузы, а не «на следующем
// тике после неё»: отсчёт на кнопке тогда честно показывает паузу.
function planNext(nowMs, intervalMs, pausedUntilMs) {
  const iv = toNum(intervalMs);
  if (!Number.isFinite(iv) || iv <= 0) return null;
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
function countdownSec(nextAtMs, nowMs, intervalMs) {
  const iv = toNum(intervalMs);
  if (!Number.isFinite(iv) || iv <= 0) return null;
  const next = toNum(nextAtMs);
  const now = toNum(nowMs);
  if (!Number.isFinite(next) || !Number.isFinite(now)) return null;
  return Math.max(0, Math.ceil((next - now) / 1000));
}

// Страховка рендерера: дедлайн просрочен СТРОГО больше чем на два
// интервала. Один интервал просрочки — норма (цикл ещё идёт, main
// не успел разослать новый дедлайн); два — main-таймер мёртв.
function safetyDue(nextAtMs, nowMs, intervalMs) {
  const iv = toNum(intervalMs);
  if (!Number.isFinite(iv) || iv <= 0) return false;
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
function createScheduler(opts) {
  const o = opts || {};
  const nowFn = typeof o.now === 'function' ? o.now : Date.now;
  const setTimeoutFn = typeof o.setTimeout === 'function' ? o.setTimeout : setTimeout;
  const clearTimeoutFn = typeof o.clearTimeout === 'function' ? o.clearTimeout : clearTimeout;
  const onTick = typeof o.onTick === 'function' ? o.onTick : () => {};
  const onDeadline = typeof o.onDeadline === 'function' ? o.onDeadline : () => {};
  let timer = null;
  let deadline = null;
  let intervalMs = 0;
  let generation = 0; // защита от устаревшего таймера после перепланирования

  function clearTimer() {
    if (timer !== null) {
      try {
        clearTimeoutFn(timer);
      } catch {
        /* таймер уже сработал — чистить нечего */
      }
      timer = null;
    }
  }

  // (Пере)планирование: старт, смена интервала, ручное обновление
  // (дедлайн предсказуемо сдвигается на полный интервал от клика),
  // конец паузы лимита. Возвращает новый дедлайн или null (ручной).
  function schedule(nextIntervalMs, pausedUntilMs) {
    generation++;
    const gen = generation;
    clearTimer();
    intervalMs = toNum(nextIntervalMs) || 0;
    deadline = planNext(nowFn(), intervalMs, pausedUntilMs);
    if (deadline !== null) {
      const delay = Math.max(0, deadline - nowFn());
      timer = setTimeoutFn(() => {
        if (gen !== generation) return; // перепланировали — этот таймер мёртв
        timer = null;
        // Следующий дедлайн — до цикла: расписание не зависит от того,
        // сколько цикл займёт и упадёт ли он.
        schedule(intervalMs, 0);
        onTick();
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
    onDeadline(deadline);
    return deadline;
  }

  function stop() {
    generation++;
    clearTimer();
    deadline = null;
    onDeadline(null);
  }

  return {
    schedule,
    stop,
    deadline: () => deadline,
    intervalMs: () => intervalMs,
    timer: () => timer,
  };
}

module.exports = { planNext, countdownSec, safetyDue, createScheduler };
