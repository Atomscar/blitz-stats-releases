// trial-state-machine-core.js — ядро state-машины триала Blitz Stats
// (распил trial-state-machine.js 728 строк, 2.3.0): вынесено дословно —
// константы триала (3 дня, офлайн-grace 2 дня), evaluateTrial с
// серверным якорем времени (откат часов триал не продлевает и истёкший
// не воскрешает), кап endsAt по issuedAt и событийный transition
// (терминальные состояния локально не воскресают). Чистая логика без
// I/O. Родитель trial-state-machine.js (JSON-контракт доступа
// buildAccessContract/validateAccessContract) реэкспортирует отсюда
// константы/STATES/evaluateTrial/transition теми же ссылками (===),
// API родителя прежний.

// КОПИЯ 10.12.2026 из ~/workspace/github-ops13/trial-antiabuse/ (trial-state-machine.js).
// В живом дереве — без правок логики; wiring — в hwid-license.js.
// Blitz Stats — state-машина пробного периода (3 дня), чистая логика, без I/O.
// Использование: main-процесс .exe вызывает evaluateTrial() при запуске,
// после каждой онлайн-проверки и раз в сутки по таймеру. Renderer получает
// только готовый статус и текст (см. trial-state-machine.md) — решения здесь.
//
// Числа (единый источник для триала; расходятся с платной лицензией
// намеренно — см. trial-state-machine.md § «Почему grace триала — 2 дня,
// а лицензии — 14»):
//   TRIAL_DAYS = 3 — длина пробного периода (задание пользователя).
//   TRIAL_OFFLINE_GRACE_DAYS = 2 — офлайн-льгота ПОСЛЕ конца триала:
//     если последняя успешная проверка была до конца триала, а потом
//     интернет пропал, Pro работает ещё до 2 дней. Это льгота для
//     честного пользователя, у которого умер интернет на 3-й день, —
//     НЕ продление триала: онлайн сервер заканчивает триал ровно в endsAt.
//   WARN_AFTER_DAYS = 1 — предупреждение «триал скоро закончится»
//     с последнего дня триала (когда остался <= 1 день).
//   CLOCK_SKEW: часы переведены назад — триал не продлевается:
//     эффективное now = max(now, lastServerTime), где lastServerTime —
//     серверное время последней успешной проверки.
//
// Состояния:
//   NO_TRIAL | TRIAL_ACTIVE | TRIAL_GRACE | TRIAL_EXPIRED |
//   TRIAL_DENIED_DUPLICATE | TRIAL_REVOKED | NETWORK_ERROR
//
// Правила:
//  - Ответ сервера — высший приоритет: expired / revoked / duplicate
//    вступают в силу СРАЗУ при онлайн-ответе, grace их не покрывает.
//  - Нет сети — НЕ блокировка до конца токена: подписанный Ed25519-токен
//    с endsAt — доказательство триала без сервера; после endsAt —
//    ещё до 2 дней grace (см. выше), потом TRIAL_EXPIRED (Free-режим,
//    данные не теряются, Pro возвращается только покупкой).
//  - Поддельный/просроченный токен офлайн — NO_TRIAL, а не grace:
//    grace даётся только валидному токену, выданному сервером.
//  - Триал нельзя «перезапустить» локально: удаление файлов/переустановка
//    не создаёт новый триал — сервер помнит HWID и email (см. trial-server).

const TRIAL_DAYS = 3;
const TRIAL_OFFLINE_GRACE_DAYS = 2;
const WARN_AFTER_DAYS = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

const STATES = Object.freeze([
  'NO_TRIAL',
  'TRIAL_ACTIVE',
  'TRIAL_GRACE',
  'TRIAL_EXPIRED',
  'TRIAL_DENIED_DUPLICATE',
  'TRIAL_REVOKED',
  'NETWORK_ERROR',
]);

/**
 * evaluateTrial({ now, token, lastSuccessfulCheckAt, lastServerTime, serverAnswer })
 *   now — ms (системные часы); token — null | { validSignature, endsAt, graceEndsAt };
 *   lastSuccessfulCheckAt — ms последней успешной онлайн-проверки (или null);
 *   lastServerTime — серверное время, увиденное при последней проверке (или null);
 *   serverAnswer — null (нет ответа) | { ok:true, endsAt } | { ok:false, reason }.
 * reason сервера: 'expired' | 'revoked' | 'duplicate_hwid' | 'duplicate_email' |
 *   'no_trial' | 'rate_limited' | 'weak_fingerprint'.
 * Возвращает { state, daysLeft, warn, clockSkew, detail, proAllowed }.
 * daysLeft — дней триала осталось (может быть дробным; null, когда неприменимо).
 * proAllowed — разрешены ли Pro-функции в этом состоянии (единственное место,
 * где это решается: UI только читает флаг).
 */
function evaluateTrialInner(input) {
  // CJ21: null/мусор — не throw.
  if (!input || typeof input !== 'object') input = {};
  // Битое время (NaN/Infinity/строка из повреждённого store) — никогда не Pro:
  // невозможное честно называем сетевой ошибкой, а не активным триалом.
  if (input.now !== undefined && input.now !== null && !Number.isFinite(input.now)) {
    return {
      state: 'NETWORK_ERROR',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'bad_now',
      proAllowed: false,
    };
  }
  const rawNow = Number.isFinite(input.now) ? input.now : Date.now();
  // EX03: время до эпохи/2020 — битый вход, не активный триал.
  if (rawNow < Date.UTC(2020, 0, 1)) {
    return {
      state: 'NETWORK_ERROR',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'bad_now',
      proAllowed: false,
    };
  }
  let lastServerTime = Number.isFinite(input.lastServerTime) ? input.lastServerTime : null;
  // EX02: отравленный якорь (+10 лет в store) не убивает валидный
  // триал навсегда, но легитимный откат часов (хоть на неделю после
  // конца триала) якорь обязан держать. Поэтому яд — только якорь
  // далеко за окном токена (endsAt+30д) при локальных часах ещё
  // внутри триала; без токена — якорь дальше 400 дней в будущем.
  const tokenEndsAt =
    input.token && Number.isFinite(input.token.endsAt) ? input.token.endsAt : null;
  // GC16-230: якорь далеко за grace при локальных часах внутри
  // триала — яд, а не доказательство истечения (порог был endsAt+30д).
  if (
    lastServerTime !== null &&
    (tokenEndsAt !== null
      ? lastServerTime > tokenEndsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS + 12 * 60 * 60 * 1000 &&
        // KA10-230: и внутри grace-окна отравленный якорь (+100д) легитимную льготу не убивает.
        rawNow <= tokenEndsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS
      : // KO02-230: и при часах до issuedAt отравленный якорь — яд,
        // а не доказательство истечения (триал не сжигаем навсегда).
        lastServerTime - rawNow > 400 * DAY_MS)
  ) {
    lastServerTime = null;
  }
  if (lastServerTime !== null && lastServerTime < Date.UTC(2020, 0, 1)) {
    lastServerTime = null;
  }
  const token = input.token || null;
  let ans = input.serverAnswer || null;
  // GX02-230: reason нормализуется (регистр/пробелы), а ok:true с
  // жёсткой причиной (revoked/expired/...) — отказ, не активный триал.
  if (ans && typeof ans === 'object') {
    const reason = typeof ans.reason === 'string' ? ans.reason.trim().toLowerCase() : ans.reason;
    const hard = [
      'revoked',
      'expired',
      'duplicate_hwid',
      'duplicate_email',
      'already_used',
      'no_trial',
      'weak_fingerprint',
      'hardware_changed', // П25CL-PO06
    ].includes(reason);
    // KO16b-230: ok:true с мусорной причиной — не активация.
    const okReason = [undefined, null, '', 'ok', 'active', 'trial_active', 'started', 'valid'];
    ans = hard
      ? { ok: false, reason }
      : ans.ok === true && !okReason.includes(reason)
        ? { ok: false, reason: 'unknown_reason' }
        : { ...ans, reason };
  }
  // CJ21: ok:'true' (строка) с жёстким reason — вердикт отказа, не обход.
  if (ans && ans.ok !== true && ans.ok !== false) {
    ans =
      ans.reason === 'revoked' ||
      ans.reason === 'expired' ||
      ans.reason === 'duplicate_hwid' ||
      ans.reason === 'duplicate_email' ||
      ans.reason === 'already_used' ||
      ans.reason === 'no_trial' ||
      ans.reason === 'hardware_changed' // П25CL-PO06
        ? { ok: false, reason: ans.reason }
        : null;
  }

  // Часы назад: эффективное время не может быть раньше последнего
  // серверного времени — иначе перевод часов назад продлевал бы триал.
  const clockSkew = lastServerTime !== null && rawNow < lastServerTime;
  // Эффективное время: не раньше серверного якоря и с учётом реально
  // прошедшего времени от локального момента якоря — иначе откат часов
  // замораживал бы триал на issuedAt и растягивал его офлайн.
  let now = rawNow;
  if (lastServerTime !== null) {
    // П25CA-OG02: пара якорь+локальный момент якоря кодирует скос часов
    // ПК в момент серверного ответа; эффективное время — якорь плюс
    // реально прошедшее локальное время, а не max с сырыми часами
    // (часы вперёд на 30д иначе убивали только что выданный триал уже в
    // getStatus). Без anchorLocalAt прежний max с якорем.
    now = Math.max(now, lastServerTime);
    // EX02: anchorLocalAt=0/мусор не сдвигает now на десятилетия: локальный момент якоря
    // обязан быть правдоподобным и близким к серверному времени якоря.
    if (
      Number.isFinite(input.anchorLocalAt) &&
      input.anchorLocalAt >= Date.UTC(2020, 0, 1) &&
      Math.abs(input.anchorLocalAt - lastServerTime) <=
        90 * DAY_MS /* П25CA-OG02: скос часов ПК до 90д переживается якорем */
    ) {
      now = lastServerTime + Math.max(0, rawNow - input.anchorLocalAt); // П25CA-OG02
      // GX10-230: откат часов далеко назад от локального якоря не
      // замораживает триал на полной длине: допуск скоса (12 ч) считается
      // израсходованным, эффективное время сдвигается от якоря.
      if (rawNow < input.anchorLocalAt - 12 * 60 * 60 * 1000) {
        /* П26EC-UB06: штраф за откат равен величине отката (кап — конец
           триала), а не фиксированные 12 ч: повторный откат не
           замораживает остаток. В grace якорь дальше не толкаем. */
        // П26EN-VA07: штраф — только откат ниже серверного якоря.
        // Положительный скос anchorLocalAt относительно lastServerTime
        // (часы ПК были впереди и исправлены, либо якорь отравлен
        // будущим) — не мнимый откат на величину скоса: он активный
        // триал не сжигает. Откат при anchor≈lastServer штрафуется
        // как раньше (EL VB04: lastServer-rawNow).
        const rollbackMs = Math.max(0, lastServerTime - rawNow);
        // П26EL-VB04: до конца триала штраф не капится его концом —
        // иначе большой откат обменивал остаток на офлайн-льготу Pro.
        // Якорь уже в grace дальше не толкаем: льгота не сгорает от отката и не продлевается.
        now =
          tokenEndsAt !== null && lastServerTime >= tokenEndsAt
            ? Math.max(now, lastServerTime)
            : Math.max(now, lastServerTime + rollbackMs);
      }
      // П27FG-VY02: зеркало VA07 — часы ПК отставали при якоре
      // (anchorLocalAt раньше серверного) и потом исправлены: сырые
      // часы снова согласуются с серверной шкалой (не раньше якоря
      // минус скос) и лежат внутри окна токена, а elapsed от старого
      // локального якоря мнимо сжигает триал за концом окна.
      // Эффективное время тогда — по исправленным часам, но не
      // раньше серверного якоря: якорь в grace/за окном по-прежнему
      // решает, воскрешения истёкшего нет.
      const graceEndsAtRaw =
        input.token && Number.isFinite(input.token.graceEndsAt)
          ? input.token.graceEndsAt
          : tokenEndsAt !== null
            ? tokenEndsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS
            : null;
      if (
        tokenEndsAt !== null &&
        graceEndsAtRaw !== null &&
        input.anchorLocalAt < lastServerTime - 12 * 60 * 60 * 1000 &&
        rawNow >= lastServerTime - 12 * 60 * 60 * 1000 &&
        rawNow <= graceEndsAtRaw + 12 * 60 * 60 * 1000 &&
        now > tokenEndsAt &&
        rawNow < tokenEndsAt
      ) {
        now = Math.max(rawNow, Math.min(lastServerTime, tokenEndsAt - 1));
        if (lastServerTime >= tokenEndsAt) now = Math.max(rawNow, lastServerTime);
      }
    }
  }

  // methods36-A D1: токен, выданный в будущем (>12ч skew от
  // эффективного now), Pro не даёт — ни онлайн, ни офлайн. Раньше
  // проверялась только длина триала, issuedAt+2д давал TRIAL_ACTIVE.
  const tokenFromFuture =
    token && Number.isFinite(token.issuedAt) && token.issuedAt > now + 12 * 60 * 60 * 1000;
  const out = (state, daysLeft, warn, detail, proAllowed) => ({
    state,
    daysLeft,
    warn,
    clockSkew,
    detail,
    proAllowed,
  });

  // 1. Явный ответ сервера — высший приоритет.
  // Исключение: rate_limited — это не вердикт о триале, а «попробуй
  // позже». При валидном токене падаем в офлайн-ветку по токену
  // (пользователя не выкидывает из Pro на минуту из-за лимита);
  // без токена — NETWORK_ERROR, а не NO_TRIAL.
  // П24BI-NB02: неизвестная/turnstile-причина — не вердикт о триале,
  // как rate_limited: офлайн-ветка по живому подписанному токену.
  const HARD_TRIAL_REASONS = [
    'revoked',
    'expired',
    'duplicate_hwid',
    'already_used',
    'duplicate_email',
    'no_trial',
    'weak_fingerprint',
    'hardware_changed', // П25CL-PO06 жёсткий вердикт сервера, не сеть
  ];
  if (ans && ans.ok === false && !HARD_TRIAL_REASONS.includes(ans.reason)) {
    // ПAN4-230: validSignature — строго boolean true, строка 'false' не Pro.
    // EX07: невалидный токен (из будущего/битый grace/без issuedAt) —
    // как отсутствие токена: NETWORK_ERROR, а не NO_TRIAL.
    // GC17-230: отсутствие graceEndsAt — как офлайн: grace по
    // умолчанию endsAt+2д, rate_limited не хуже отсутствия ответа.
    const graceOk =
      token &&
      Number.isFinite(token.endsAt) &&
      (token.graceEndsAt === undefined ||
        token.graceEndsAt === null ||
        (Number.isFinite(token.graceEndsAt) &&
          token.graceEndsAt >= token.endsAt &&
          token.graceEndsAt <=
            token.endsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS + 12 * 60 * 60 * 1000));
    const tokenUsable =
      token &&
      token.validSignature === true &&
      !tokenFromFuture &&
      cappedEndsAt(token) !== null &&
      graceOk;
    if (tokenUsable) ans = null;
    else
      return out(
        'NETWORK_ERROR',
        null,
        false,
        ['rate_limited', 'turnstile_failed', 'server_not_configured', 'unknown_status'].includes(
          ans.reason,
        )
          ? ans.reason
          : 'unknown_reason', // ПDH1149D16-ZCD04/ZCD07 известная причина не называется сетью
        false,
      ); // П24BI-NB02
  }
  if (ans && ans.ok === false) {
    switch (ans.reason) {
      case 'revoked':
        return out('TRIAL_REVOKED', 0, false, 'revoked', false);
      case 'expired':
        return out('TRIAL_EXPIRED', 0, false, 'expired', false);
      case 'duplicate_hwid':
        return out('TRIAL_DENIED_DUPLICATE', 0, false, 'duplicate_hwid', false);
      case 'already_used':
      case 'duplicate_email':
        return out('TRIAL_DENIED_DUPLICATE', 0, false, 'duplicate_email', false);
      case 'no_trial':
        return out('NO_TRIAL', null, false, 'no_trial', false);
      case 'weak_fingerprint':
        return out('NO_TRIAL', null, false, 'weak_fingerprint', false);
      case 'hardware_changed': // П25CL-PO06
        return out('TRIAL_DENIED_DUPLICATE', 0, false, 'hardware_changed', false);
      default:
        return out('NETWORK_ERROR', null, false, 'unknown_reason', false);
    }
  }
  if (ans && ans.ok === true) {
    // ПТРИАЛ230: ok:true без валидного подписанного токена — не доказательство
    // триала: неподписанный endsAt из ответа Pro не даёт.
    if (token?.validSignature !== true) {
      return out('NETWORK_ERROR', null, false, 'ok_without_valid_token', false);
    }
    if (tokenFromFuture) return out('NETWORK_ERROR', null, false, 'token_from_future', false);
    const endsAt = cappedEndsAt(token);
    if (endsAt === null) return out('NETWORK_ERROR', null, false, 'ok_without_ends', false);
    // EX01: grace валидируется и онлайн, как офлайн: +10 лет — не Pro.
    // GX11-230: отсутствующий graceEndsAt онлайн — как офлайн (дефолт
    // endsAt+2д, GC17), а не token_bad_grace; присутствующий битый — отказ.
    if (
      token.graceEndsAt !== undefined &&
      token.graceEndsAt !== null &&
      (!Number.isFinite(token.graceEndsAt) ||
        token.graceEndsAt < endsAt ||
        token.graceEndsAt > endsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS + 12 * 60 * 60 * 1000)
    ) {
      return out('NETWORK_ERROR', null, false, 'token_bad_grace', false);
    }
    if (endsAt <= now) return out('TRIAL_EXPIRED', 0, false, 'check_ok_past_ends', false);
    const daysLeft = (endsAt - now) / DAY_MS;
    return out('TRIAL_ACTIVE', daysLeft, daysLeft <= WARN_AFTER_DAYS, 'check_ok', true);
  }

  // 2. Нет ответа сервера — офлайн-ветка по подписанному токену.
  if (token?.validSignature !== true) {
    // Токена нет или подпись не сошлась: grace не даём. Если когда-то
    // была успешная проверка, но токен потерян/подделан — это не триал.
    return out('NO_TRIAL', null, false, token ? 'token_invalid' : 'never_checked', false);
  }
  if (tokenFromFuture) return out('NO_TRIAL', null, false, 'token_from_future', false);
  const endsAt = cappedEndsAt(token);
  if (!Number.isFinite(endsAt)) {
    return out('NO_TRIAL', null, false, 'token_no_expiry', false);
  }
  // ПТРИАЛ230: grace дольше 2 дней (+12ч skew) — невалидный токен
  // целиком, а не обрезанный: graceEndsAt через 10 лет Pro не даёт.
  const graceCap = endsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS + 12 * 60 * 60 * 1000;
  if (Number.isFinite(token.graceEndsAt) && token.graceEndsAt > graceCap) {
    return out('NO_TRIAL', null, false, 'token_bad_grace', false);
  }
  // KA11-230: присутствующий мусорный graceEndsAt — битый токен, как
  // онлайн; дефолт только при отсутствии поля (GC17).
  if (
    token.graceEndsAt !== undefined &&
    token.graceEndsAt !== null &&
    !Number.isFinite(token.graceEndsAt)
  ) {
    return out('NO_TRIAL', null, false, 'token_bad_grace', false);
  }
  const graceEndsAt = Number.isFinite(token.graceEndsAt)
    ? token.graceEndsAt
    : endsAt + TRIAL_OFFLINE_GRACE_DAYS * DAY_MS;
  if (graceEndsAt < endsAt) {
    return out('NO_TRIAL', null, false, 'token_bad_grace', false);
  }
  if (now < endsAt) {
    const daysLeft = (endsAt - now) / DAY_MS;
    return out('TRIAL_ACTIVE', daysLeft, daysLeft <= WARN_AFTER_DAYS, 'offline_token_valid', true);
  }
  if (now < graceEndsAt) {
    // ПJL-230 (JL05): grace — только если успешная проверка была ДО
    // конца триала (контракт модуля выше). Явный null/мусор/проверка
    // не раньше endsAt — льготы нет. Поле не передано (undefined,
    // легаси-вызовы) — прежнее поведение по токену.
    const lastCheck = input.lastSuccessfulCheckAt;
    if (
      lastCheck !== undefined &&
      !(
        Number.isFinite(lastCheck) &&
        lastCheck >= token.issuedAt - 90 * DAY_MS && // П25CT-QI02 штамп старых версий сырыми часами: постоянный скос до 90д (как якорь OG02) не ломает grace
        lastCheck < endsAt
      )
    ) {
      return out('TRIAL_EXPIRED', 0, false, 'grace_without_successful_check', false);
    }
    // Льгота: интернет пропал до конца триала, токен честный, сервер
    // недоступен — Pro живёт до graceEndsAt, потом честно заканчивается.
    // NB: grace НЕ продлевает триал онлайн — при первой же проверке
    // сервер скажет expired, и это состояние закончится сразу.
    const daysLeft = 0;
    return out('TRIAL_GRACE', daysLeft, true, 'offline_grace_after_trial', true);
  }
  return out('TRIAL_EXPIRED', 0, false, 'trial_and_grace_over', false);
}

// Событийная обёртка для main-процесса: какой переход совершить по событию.
// Возвращает новый state; чистая функция, состояние хранит вызывающий код.
// Кап endsAt по issuedAt: триал длиннее TRIAL_DAYS (+12ч skew) невозможен.
function cappedEndsAt(token) {
  if (!token || !Number.isFinite(token.endsAt)) return null;
  // ПAN4-230: без issuedAt длину триала не проверить — endsAt через
  // 10 лет без даты выдачи Pro не даёт.
  if (!Number.isFinite(token.issuedAt)) return null;
  if (token.issuedAt < Date.UTC(2020, 0, 1)) return null; // EX03
  const cap = token.issuedAt + TRIAL_DAYS * DAY_MS + 12 * 60 * 60 * 1000;
  if (token.endsAt > cap) return null;
  if (token.endsAt <= token.issuedAt) return null;
  return token.endsAt;
}

function transition(state, event) {
  // methods36-D M15a/b + M12a: одна модель с evaluateTrial.
  // TRIAL_EXPIRED/TRIAL_REVOKED/TRIAL_DENIED_DUPLICATE не воскресают
  // локальными событиями (раньше EXPIRED -CHECK_NO_TRIAL-> NO_TRIAL
  // -TRIAL_STARTED-> ACTIVE, и PURCHASED давал тот же путь).
  // TRIAL_GRACE и NETWORK_ERROR достижимы: CHECK_OFFLINE из активного
  // триала — офлайн-льгота, без триала — сетевая ошибка; итог по
  // токену по-прежнему решает evaluateTrial(), это событийная модель.
  if (!STATES.includes(state)) return 'NETWORK_ERROR';
  if (state === 'TRIAL_REVOKED' || state === 'TRIAL_DENIED_DUPLICATE') return state;
  if (state === 'TRIAL_EXPIRED') {
    if (event === 'CHECK_REVOKED') return 'TRIAL_REVOKED';
    if (event === 'CHECK_DUPLICATE') return 'TRIAL_DENIED_DUPLICATE';
    return state; // включая CHECK_NO_TRIAL/PURCHASED/TRIAL_STARTED/CHECK_OK
  }
  switch (event) {
    case 'TRIAL_STARTED':
      // KO09a-230: сервер выдал токен — активен и из NETWORK_ERROR
      // (успешный старт после сетевой ошибки); grace не продлеваем.
      return state === 'NO_TRIAL' || state === 'NETWORK_ERROR' ? 'TRIAL_ACTIVE' : state;
    case 'CHECK_OK':
      // ПJL-230 (JL06): серверное подтверждение без начатого триала
      // триал не создаёт — старт только TRIAL_STARTED из NO_TRIAL.
      // KA09-230: NETWORK_ERROR (офлайн из NO_TRIAL) триал не создаёт.
      return state === 'NO_TRIAL' || state === 'NETWORK_ERROR' ? state : 'TRIAL_ACTIVE';
    case 'CHECK_EXPIRED':
    case 'GRACE_EXPIRED':
      // ПJL-230 (JL06): не начатый триал нельзя «истечь» — иначе
      // NO_TRIAL сжигался навсегда без единого дня триала (KA09: и
      // через NETWORK_ERROR тоже).
      return state === 'NO_TRIAL' || state === 'NETWORK_ERROR' ? state : 'TRIAL_EXPIRED';
    case 'CHECK_REVOKED':
      // KO09b-230: не начатый триал нельзя отозвать терминально.
      return state === 'NO_TRIAL' || state === 'NETWORK_ERROR' ? state : 'TRIAL_REVOKED';
    case 'CHECK_DUPLICATE':
      return state === 'NO_TRIAL' || state === 'NETWORK_ERROR' ? state : 'TRIAL_DENIED_DUPLICATE';
    case 'CHECK_NO_TRIAL':
      // П24BM-NM05: активный/льготный триал локальным событием отсутствия
      // триала не сбрасывается в NO_TRIAL — иначе старт воскрешал триал.
      return state === 'TRIAL_ACTIVE' || state === 'TRIAL_GRACE' ? state : 'NO_TRIAL';
    case 'CHECK_OFFLINE':
      if (state === 'TRIAL_ACTIVE' || state === 'TRIAL_GRACE') return 'TRIAL_GRACE';
      return 'NETWORK_ERROR';
    case 'PURCHASED':
      // EX06: покупка без начатого триала не сжигает триал навсегда:
      // после возврата/удаления лицензии триал ещё можно начать.
      // Активный/grace триал покупка закрывает терминально.
      if (state === 'NO_TRIAL' || state === 'NETWORK_ERROR') return state;
      return 'TRIAL_EXPIRED';
    default:
      return state;
  }
}

// ПDV6-230: бросающие геттеры входа не роняют контракт CJ21
// («null/мусор — не throw»): неопределённость никогда не даёт Pro.
function evaluateTrial(input) {
  try {
    return evaluateTrialInner(input);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return {
      state: 'NETWORK_ERROR',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'input_unreadable',
      proAllowed: false,
    };
  }
}

const TRIAL_UI_TEXTS = Object.freeze({
  startTitle: 'Попробуйте Pro бесплатно — 3 дня',
  startSubtitle:
    'Полный доступ ко всем Pro-функциям на 3 дня. Карта не нужна, оплата не списывается.',
  startEmailLabel: 'Электронная почта',
  startEmailHint:
    'Один пробный период — на один компьютер и одну почту. Почта нужна, чтобы триал нельзя было перезапустить с другого адреса.',
  startButton: 'Начать пробный период',
  startPrivacyShort:
    'Отправляются только хэши: отпечаток компьютера — SHA-256, адрес почты — медленный хэш scrypt с солью на вашем компьютере; адрес открытым текстом не отправляется. Сырые серийные номера, MAC-адрес, имя компьютера и имя пользователя не отправляются. Подробнее — в Политике конфиденциальности.',
  activeTitle: (daysLeft) => `Pro · пробный период — осталось ${formatDaysLeft(daysLeft)}`,
  activeSubtitle:
    'Все Pro-функции включены. После окончания триала приложение вернётся в бесплатный режим — данные и настройки останутся.',
  activeWarnTitle: (daysLeft) =>
    `Pro · пробный период заканчивается — осталось ${formatDaysLeft(daysLeft)}`,
  activeWarnSubtitle:
    'Успейте оценить Pro. Купить можно в любой момент — триал не продлевается автоматически и ничего не списывает.',
  graceTitle: 'Pro · пробный период закончился, но интернет недоступен',
  graceSubtitle:
    'Даём ещё до 2 дней Pro, пока нет связи с сервером. Подключитесь к интернету — триал уже закончился, и Pro перейдёт в бесплатный режим.',
  expiredTitle: 'Пробный период закончился',
  expiredSubtitle:
    'Спасибо, что попробовали Pro! Бесплатные функции работают как раньше, а Pro-функции — живое обновление статистики, сессия и виджет — закрыты до покупки.', // П23BN-FT05: советы ИИ лицензией не гейтятся, текст их закрытие не обещает
  buyButton: 'Купить Pro',
  duplicateTitle: 'Пробный период уже был использован',
  hardwareTitle: 'Пробный период закрыт из-за смены железа',
  hardwareSubtitle:
    'Сервер увидел другое железо, чем при старте пробного периода, поэтому Pro по триалу закрыт. Если это ваш компьютер после замены компонентов — напишите в поддержку, указав почту триала.', // П28NW28-NW01
  duplicateSubtitle:
    'На этом компьютере или с этой почтой пробный период уже брали. Один компьютер и одна почта — один пробный период, переустановка приложения его не обнуляет.',
  revokedTitle: 'Пробный период аннулирован',
  revokedSubtitle:
    'Если вы считаете это ошибкой — напишите в поддержку, указав адрес почты, с которой начинали триал.',
  noTrialTitle: 'Пробный период не начат',
  noTrialSubtitle: 'Начните бесплатный пробный период на 3 дня или купите Pro сразу.',
  networkTitle: 'Не удалось проверить пробный период',
  rateTitle: 'Слишком много попыток',
  networkSubtitle:
    'Проверьте интернет — приложение повторит проверку автоматически. Ваши данные на месте.',
  rateSubtitle: 'Подождите минуту и попробуйте ещё раз. Ваши данные на месте.', // П28NK28 (NK04)
  turnstileTitle: 'Проверка безопасности не пройдена',
  turnstileSubtitle:
    'Сервер пробного периода отклонил проверку безопасности. Попробуйте ещё раз; пробный период при этом не сгорает.',
  serverNotConfiguredTitle: 'Сервер пробного периода временно недоступен',
  serverNotConfiguredSubtitle:
    'Попробуйте позже; пробный период при этом не сгорает. Если повторяется — напишите в поддержку.', // ПDH1149D16-ZCD04
  unknownStatusTitle: 'Статус пробного периода на сервере не распознан',
  unknownStatusSubtitle: 'Напишите в поддержку, указав адрес почты, с которой начинали триал.', // ПDH1149D16-ZCD07
  weakFingerprintTitle: 'Не удалось определить компьютер',
  weakFingerprintSubtitle:
    'Триал привязывается к компьютеру, а его не удалось опознать. Перезапустите приложение; если не помогло — напишите в поддержку.',
});
function pluralRu(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
function formatDaysLeft(daysLeft) {
  // П28LI28 (LL07): неизвестный/абсурдный остаток срок не обещает; П28NK28 (NK01): ceil капится TRIAL_DAYS.
  if (!Number.isFinite(daysLeft) || daysLeft > TRIAL_DAYS + 0.5) return '—';
  if (daysLeft <= 0) return '0 дней';
  // 232: подпись не обещает больше фактического остатка — округление
  // вниз: 2,5 дня — «2 дня», не «3 дня»; меньше часа — честно
  // «меньше часа», не выдуманный «1 час».
  if (daysLeft >= 1) {
    const d = Math.min(Math.floor(daysLeft), TRIAL_DAYS); // NK01: скос +11ч не обещает 4-й день
    return `${d} ${pluralRu(d, 'день', 'дня', 'дней')}`;
  }
  const hours = Math.floor(daysLeft * 24);
  if (hours < 1) return 'меньше часа';
  return `${hours} ${pluralRu(hours, 'час', 'часа', 'часов')}`;
}
function statusText(state, daysLeft, detail) {
  // П28NK28 (NK04): detail различает rate_limited и сеть
  switch (state) {
    case 'TRIAL_ACTIVE':
      // П28LI28 (LL07): остаток неизвестен/абсурден — заголовок без срока.
      if (!Number.isFinite(daysLeft) || daysLeft > TRIAL_DAYS + 0.5)
        return { title: 'Pro · пробный период активен', subtitle: TRIAL_UI_TEXTS.activeSubtitle };
      return daysLeft <= WARN_AFTER_DAYS
        ? {
            title: TRIAL_UI_TEXTS.activeWarnTitle(daysLeft),
            subtitle: TRIAL_UI_TEXTS.activeWarnSubtitle,
          }
        : { title: TRIAL_UI_TEXTS.activeTitle(daysLeft), subtitle: TRIAL_UI_TEXTS.activeSubtitle };
    case 'TRIAL_GRACE':
      return { title: TRIAL_UI_TEXTS.graceTitle, subtitle: TRIAL_UI_TEXTS.graceSubtitle };
    case 'TRIAL_EXPIRED':
      return { title: TRIAL_UI_TEXTS.expiredTitle, subtitle: TRIAL_UI_TEXTS.expiredSubtitle };
    case 'TRIAL_DENIED_DUPLICATE': // П28NW28-NW01 смена железа — своим именем, не дубликатом
      return detail === 'hardware_changed'
        ? { title: TRIAL_UI_TEXTS.hardwareTitle, subtitle: TRIAL_UI_TEXTS.hardwareSubtitle }
        : { title: TRIAL_UI_TEXTS.duplicateTitle, subtitle: TRIAL_UI_TEXTS.duplicateSubtitle };
    case 'TRIAL_REVOKED':
      return { title: TRIAL_UI_TEXTS.revokedTitle, subtitle: TRIAL_UI_TEXTS.revokedSubtitle };
    case 'NETWORK_ERROR':
      if (detail === 'weak_fingerprint')
        return {
          title: TRIAL_UI_TEXTS.weakFingerprintTitle,
          subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
        };
      if (detail === 'turnstile_failed')
        return { title: TRIAL_UI_TEXTS.turnstileTitle, subtitle: TRIAL_UI_TEXTS.turnstileSubtitle };
      if (detail === 'server_not_configured')
        return {
          title: TRIAL_UI_TEXTS.serverNotConfiguredTitle,
          subtitle: TRIAL_UI_TEXTS.serverNotConfiguredSubtitle,
        };
      if (detail === 'unknown_status')
        return {
          title: TRIAL_UI_TEXTS.unknownStatusTitle,
          subtitle: TRIAL_UI_TEXTS.unknownStatusSubtitle,
        }; // ПDH1149D16-ZCD04/ZCD07
      return detail === 'rate_limited'
        ? { title: TRIAL_UI_TEXTS.rateTitle, subtitle: TRIAL_UI_TEXTS.rateSubtitle }
        : { title: TRIAL_UI_TEXTS.networkTitle, subtitle: TRIAL_UI_TEXTS.networkSubtitle }; // NK04: лимит — ожидание, а не «проверьте интернет»
    case 'NO_TRIAL':
      // П29OZ29 (OZ09): weak_fingerprint без токена — ПК не опознан,
      // а не «триал не начат» (остаток KE05).
      return detail === 'weak_fingerprint'
        ? {
            title: TRIAL_UI_TEXTS.weakFingerprintTitle,
            subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
          }
        : { title: TRIAL_UI_TEXTS.noTrialTitle, subtitle: TRIAL_UI_TEXTS.noTrialSubtitle };
    default:
      // KO18-230: неизвестное состояние — не «триал не начат».
      return { title: TRIAL_UI_TEXTS.networkTitle, subtitle: TRIAL_UI_TEXTS.networkSubtitle };
  }
}

module.exports = {
  TRIAL_UI_TEXTS,
  formatDaysLeft,
  statusText,
  TRIAL_DAYS,
  TRIAL_OFFLINE_GRACE_DAYS,
  WARN_AFTER_DAYS,
  DAY_MS,
  STATES,
  evaluateTrial,
  transition,
};
