// DH1619-KF02: refcount участников дедупа одинаковых GET (net-fetch.js).
// Транспорт принадлежит не первому вызывающему, а всем участникам:
// abort/таймаут участника завершает только его промис, общий запрос
// отменяется, лишь когда участников не осталось. Отдельный модуль —
// ratchet net-fetch.js ≤600 строк.
const { abortedError, timeoutError } = require('./net-fetch-helpers.js');

function joinInflight(entry, timeout, signal) {
  entry.participants += 1;
  let done = false;
  return new Promise((resolve, reject) => {
    let timer = null;
    const leave = () => {
      if (done) return false;
      done = true;
      if (timer) clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function')
        signal.removeEventListener('abort', onAbort);
      entry.participants -= 1;
      if (entry.participants <= 0 && !entry.settled) {
        // П25CV-QP03: запись мёртвая и удаляется из карты ДО abort —
        // новый вызывающий того же URL не присоединяется к отменённому
        // транспорту (abort и таймаут участника — один путь leave).
        entry.dead = true;
        if (typeof entry.onDead === 'function') entry.onDead();
        entry.controller.abort();
      }
      return true;
    };
    const onAbort = () => {
      if (leave()) reject(abortedError());
    };
    timer = setTimeout(
      () => {
        if (leave()) reject(timeoutError());
      },
      Math.min(timeout, 2147483647),
    );
    if (timer && typeof timer.unref === 'function') timer.unref();
    if (signal && typeof signal.addEventListener === 'function')
      signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (v) => {
        if (leave()) resolve(v);
      },
      (e) => {
        if (leave()) reject(e);
      },
    );
    if (signal && signal.aborted) onAbort();
  });
}

// Добавочный транспорт для присоединившегося с бюджетом дольше остатка
// общего запроса регистрируется в отдельной карте того же ключа:
// следующие длинные участники делят его (refcount joinInflight), а не
// плодят каждый свой транспорт и слот rate-gate.
function startInflight(map, key, timeout, start) {
  const controller = new AbortController();
  const promise = start(controller.signal);
  const fresh = {
    promise,
    deadlineAt: Date.now() + timeout,
    controller,
    participants: 0,
    settled: false,
  };
  fresh.onDead = () => {
    if (map.get(key) === fresh) map.delete(key);
  };
  map.set(key, fresh);
  const cleanup = () => {
    fresh.settled = true;
    if (map.get(key) === fresh) map.delete(key);
  };
  promise.then(cleanup, cleanup);
  return fresh;
}
function joinExtraInflight(map, key, timeout, signal, start) {
  const entry = map.get(key);
  if (entry && !entry.dead && Date.now() + timeout <= entry.deadlineAt + 50)
    return joinInflight(entry, timeout, signal);
  return joinInflight(startInflight(map, key, timeout, start), timeout, signal);
}

function joinLiveExtra(map, key, timeout, signal) {
  const entry = map.get(key);
  return entry && !entry.dead && !entry.settled && Date.now() + timeout <= entry.deadlineAt + 50
    ? joinInflight(entry, timeout, signal)
    : null;
} // ПDH1149D16-ZCF03 живой добавочный транспорт переиспользуется новым вызывающим
module.exports = { joinInflight, startInflight, joinExtraInflight, joinLiveExtra }; // ПDH1149D16-ZCF03
