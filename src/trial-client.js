// КОПИЯ 10.12.2026 из ~/workspace/github-ops13/trial-antiabuse/ (trial-client.js). НЕ вызывать из renderer: renderer получает только
// готовый статус и текст. (ПТРИАЛ230: сырой email ПК не покидает, как обещает UI; сервер 2.3.0, распил порция 16: ядро
// (константы/тексты/подпись/ хранилище) — trial-client-core.js дословно; здесь остались start/check/getStatus и публичный API прежним
// (реэкспорт ===).
const crypto = require('node:crypto');
const { domainToASCII } = require('node:url'); // П26EN-VA10 IDN-домен
const sm = require('./trial-state-machine');
const { TRIAL_WORKER_URL, PUBLIC_KEY_JWK, TRIAL_UI_TEXTS, formatDaysLeft } =
  require('./trial-client-core.js');
const {
  statusText,
  verifyTrialToken,
  verifyStoredTrialToken,
  safeNow,
  defaultFingerprint,
  postTrial,
} = require('./trial-client-core.js');
const { loadStored, serverAnchor, tokenInfoOf, tombstoneResult, saveStoredSafe } =
  require('./trial-client-core.js');
const { applyTombstone, badOkAnswer, saveStored, weakExpectedResult } =
  require('./trial-client-core.js');
// П25CA-OG02: свежевыданный сервером токен судится по подписанному
// issuedAt как серверному якорю, не локальными часами: часы вперёд >3д
// раньше давали TRIAL_EXPIRED только что выданному триалу, назад >14д —
// NETWORK_ERROR, а триал на сервере уже сгорал. Локальные часы внутри
// окна токена остаются оценкой текущего момента (check старого триала).
function freshTrialNowMs(now, payload) {
  const issuedAt = payload && payload.issuedAt;
  const endsAt = payload && payload.endsAt;
  if (!Number.isFinite(issuedAt) || !Number.isFinite(endsAt)) return now;
  return now >= issuedAt - 12 * 60 * 60 * 1000 && now < endsAt ? now : issuedAt;
}
// П28JT-KE03: replay токена, выданного до tombstone (revoked/expired/
// duplicate), tombstone не снимает и триал не воскрешает; токен новее
// tombstone — честная повторная выдача сервера, она проходит. Древний
// токен (grace кончился >366 дн. назад по локальным часам) — тоже replay,
// а не свежий ответ; скос часов OG02 (±30 дн.) границу не задевает.
function staleTrialAnswer(stored, payload, now) {
  const tomb = tombstoneResult(stored);
  if (tomb && payload && Number.isFinite(payload.issuedAt)) {
    let at = null;
    try {
      at = stored.tombstone.at;
    } catch {
      at = null;
    }
    const atMs = typeof at === 'string' && /^\d+(\.\d+)?$/.test(at.trim()) ? Number(at) : at;
    const atNorm = Number.isFinite(atMs)
      ? atMs >= 1e9 && atMs < 1e11
        ? atMs * 1000
        : atMs
      : Date.parse(at);
    if (Number.isFinite(atNorm) && payload.issuedAt < atNorm) return tomb;
  }
  if (payload && Number.isFinite(payload.graceEndsAt) && payload.graceEndsAt < now - 366 * 86400000)
    return 'ancient';
  return null;
}
const isContradictoryOk = // DH1009-EL01: ok:true+не-ok причина — противоречие
  (a) =>
    a?.ok === true &&
    ![undefined, null, '', 'ok', 'active', 'trial_active', 'started', 'valid'].includes(
      typeof a.reason === 'string' ? a.reason.trim().toLowerCase() : a.reason,
    );
// ПAN5-230: слабый отпечаток (нет хэша / <2 ядерных компонентов) EU13-230: sanityzacja komponentow jak licencja — tylko SHA-256
function sanitizedTrialComponents(fp) {
  const src = fp && fp.components && typeof fp.components === 'object' ? fp.components : null;
  if (!src) return null;
  const out = {};
  for (const k of Object.keys(src)) {
    if (k === 'diskAlt') {
      // DH0106D17-ZLN53: хэши всех дисков на сервер триала не уезжают.
      if (!Array.isArray(src.diskAlt)) return null;
    } else if (['board', 'disk', 'uuid', 'fallback'].includes(k)) {
      const v = src[k]; // KA07-230: снимок один раз, как в лицензии
      if (v == null) out[k] = null;
      // DH1804D16-ZGE01: хэш заглушки на сервер триала не уезжает.
      else if (typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v))
        out[k] = require('./fingerprint.js').isPlaceholderHash(k, v) ? null : v.toLowerCase();
      else return null;
    } else return null;
  }
  return out;
}
function isWeakFingerprint(fp) {
  if (!fp || typeof fp.fingerprint !== 'string' || !/^[0-9a-f]{64}$/i.test(fp.fingerprint))
    return true;
  if (fp.weak === true) return true;
  let comps = null;
  try {
    comps = sanitizedTrialComponents(fp);
  } catch {
    comps = null;
  }
  if (comps === null) return true;
  // DH1804D16-ZGE01: слаб — по настоящим ядрам, заглушки не ядро.
  return require('./fingerprint.js').realCoreCount(comps) < 2;
}
// Офлайн-решение по сохранённому токену (общий путь weak/bad_email/сети).
function storedOfflineResult(deps, now, stored, expectedFingerprint, detail) {
  const tomb = tombstoneResult(stored);
  if (tomb) return detail ? { ...tomb, detail } : tomb;
  // П23CM-HL01: токен сверяется только с текущим не-слабым ПК, не с stored.
  const weak = weakExpectedResult(stored, expectedFingerprint);
  if (weak) return detail ? { ...weak, detail } : weak;
  const t = verifyStoredTrialToken(
    deps,
    stored,
    expectedFingerprint,
    now,
  ); /* DH1354D16-ZDS01 эффективное время якоря */
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(t),
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    anchorLocalAt: stored.anchorLocalAt,
    serverAnswer: null,
  });
  return {
    ...ev,
    ...statusText(ev.state, ev.daysLeft, ev.detail) /* П28NW28-NW01 */,
    ...(detail ? { detail } : {}),
  };
}

// П26EN-VA10: международный домен канонизируется в punycode —
// проверка, дедуп старта и хэш почты видят один адрес в обеих
// формах, а не «опечатку» для IDN и второй триал для punycode.
function canonicalEmail(email) {
  // П29RL29-RL07 (остаток QL03): почта из почтового клиента в угловых
  // скобках (<user@example.com> или «Имя <user@example.com>») — тот же
  // адрес и тот же хэш триала, а не опечатка.
  const rawRL = String(email || '')
    .trim()
    .normalize('NFKC'); // DH1529D16-ZET04 полноширинная local-часть/@/скобки — тот же адрес и хэш, что ASCII
  const angleRL = /^[^<>@]*<([^<>\s]+)>$/.exec(rawRL);
  const s = (angleRL ? angleRL[1] : rawRL).trim().normalize('NFC').toLowerCase(); // П30UX05 EAI: composed/decomposed — один хэш
  const at = s.indexOf('@');
  if (at <= 0 || at !== s.lastIndexOf('@')) return s;
  const ascii = domainToASCII(s.slice(at + 1).replace(/\.$/, '')); // П28NK28 (NK05): FQDN-точка — тот же адрес/хэш
  if (!ascii) return s;
  // П29OZ29 (OZ03): алиасы одной почты — один хэш триала: +tag
  // отрезается у всех доменов, точки в local-части и googlemail —
  // только у Gmail, где они гарантированно тот же ящик (у прочих
  // провайдеров точки могут различать ящики).
  let local = s.slice(0, at).split('+')[0];
  let domain = ascii;
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  // ПDH1249D16-ZDA01 + DH1804D16-ZGE10: yahoo-алиас через дефис —
  // только точный список настоящих доменов Yahoo, как gmail и как
  // normEmail воркера лицензии; yahoo.evil.com — чужой домен.
  if (['yahoo.com', 'ymail.com', 'rocketmail.com'].includes(domain)) local = local.split('-')[0];
  return local + '@' + domain;
}
// ПDK2-230 (DK22): email по меткам, а не «что-то@что-то.что-то»:
function isValidEmail(email) {
  // ПDH0024D16-SG02/SG04: синтаксис судится по сырому адресу (точки
  // Gmail по краям/«..» — опечатка, канон их прятал), длина — по адресу
  // внутри угловых скобок, а не по имени отправителя; сырьё капится от мегабайта.
  if (typeof email !== 'string' || email.length < 3 || email.length > 4096) return false;
  const rawTrim = email.trim();
  const angle = /^[^<>@]*<([^<>\s]+)>$/.exec(rawTrim);
  const rawAddr = angle ? angle[1] : rawTrim;
  if (rawAddr.length > 254) return false;
  const rawAt = rawAddr.indexOf('@');
  if (rawAt > 0 && rawAt === rawAddr.lastIndexOf('@')) {
    const rawLocal = rawAddr.slice(0, rawAt);
    const rawBase = rawLocal.split('+')[0];
    if (
      rawLocal.length > 64 ||
      !rawBase ||
      rawBase.startsWith('.') ||
      rawBase.endsWith('.') ||
      rawLocal.includes('..') ||
      rawLocal.startsWith('.') ||
      rawLocal.endsWith('.')
    )
      return false;
  }
  const canon = canonicalEmail(email);
  if (canon.length > 254) return false;
  const at = canon.indexOf('@');
  if (at <= 0 || at !== canon.lastIndexOf('@')) return false;
  const local = canon.slice(0, at);
  const domain = canon.slice(at + 1);
  if (Buffer.byteLength(local, 'utf8') > 64) return false; // П30UX05 лимит local — 64 октета
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+$/u.test(local)) return false; // П30UX05 unicode local (EAI): на сервер уходит только хэш
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label)) return false;
  }
  return /^(?:[A-Za-z]{2,}|xn--[A-Za-z0-9-]+)$/i.test(labels[labels.length - 1]);
}

// startTrial(email, deps) → {state, daysLeft, proAllowed, title, subtitle, detail}. ПDK2-230 (DK06): in-flight — на пару (email, deps), а
// не глобальный: HM01-230: общее поколение start/check на storage: поздний ok
const trialGenByStorage = new WeakMap();
let trialGenFallback = 0;
function bumpTrialGen(deps) {
  const key =
    deps.storage && (typeof deps.storage === 'object' || typeof deps.storage === 'function')
      ? deps.storage
      : null;
  let gen;
  if (key) {
    gen = (trialGenByStorage.get(key) || 0) + 1;
    trialGenByStorage.set(key, gen);
  } else gen = ++trialGenFallback;
  return () => (key ? trialGenByStorage.get(key) !== gen : gen !== trialGenFallback);
}
const startTrialInFlight = new Map();
const depsIds = new WeakMap();
let depsSeq = 0;
function depField(deps, k) {
  try {
    return deps[k];
  } catch {
    return undefined;
  }
}
function jwkKeyPart(deps) {
  const jwk = depField(deps, 'publicKeyJwk');
  if (typeof jwk === 'string') return jwk;
  try {
    return JSON.stringify(jwk || null);
  } catch {
    return 'circular:' + depsKeyPart(jwk); // HM08-230: circular JWK — не throw
  }
}
function depsKeyPart(v) {
  if (!v || (typeof v !== 'object' && typeof v !== 'function')) return 'none';
  if (!depsIds.has(v)) depsIds.set(v, ++depsSeq);
  return String(depsIds.get(v));
}
async function startTrial(email, deps = {}) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KA14-230
  // CJ11/DH2249-AL05: двойной старт того же email — один запрос; идентичности storage/getFingerprint в ключ не входят (обход дедупа).
  const key = [
    canonicalEmail(email), // П26EN-VA10
    depsKeyPart(depField(deps, 'fetchImpl')),
    // EU16-230: inny Worker/JWK to inny start, nie wynik pierwszego. GC20-230: отсутствие workerUrl == явный дефолтный Worker.
    String(depField(deps, 'workerUrl') || TRIAL_WORKER_URL).replace(/\/+$/, ''),
    jwkKeyPart(deps),
  ].join('|');
  // П25BZ-OE06: дедуп — один запрос, но результат применяется в
  // хранилище каждого участника: второй вызывающий не получает
  // активный триал при пустом своём хранилище.
  const existing = startTrialInFlight.get(key);
  if (existing) {
    if (!existing.participants.includes(deps)) existing.participants.push(deps);
    // П27FG-VY10: результат участника — свой, а не первого: активный
    // триал возвращается только тому, в чьё хранилище токен реально
    // записан (отпечаток подошёл). Чужой ПК получает честную сетевую
    // ошибку, а не Pro по токену другого железа.
    return existing.run.then((r) => {
      if (!r || r.proAllowed !== true) return r;
      // DH1354D16-ZDS02: активный результат — только участнику, в чьё
      // хранилище записан именно выданный токен и он валиден для его ПК;
      // старый чужой/битый токен в хранилище владельцем не делает.
      if (existing.issuedTo && existing.issuedTo.has(deps)) return r;
      return {
        state: 'NETWORK_ERROR',
        daysLeft: null,
        warn: false,
        clockSkew: false,
        detail: 'trial_bound_to_other_pc',
        proAllowed: false,
        ...statusText('NETWORK_ERROR', null),
      };
    });
  }
  const participants = [deps];
  const issuedTo = new Set(); /* DH1354D16-ZDS02 */
  const run = startTrialInner(email, deps, participants, issuedTo).finally(() => {
    if (startTrialInFlight.get(key)?.run === run) startTrialInFlight.delete(key);
  });
  startTrialInFlight.set(key, { run, participants, issuedTo });
  return run;
}
async function startTrialInner(email, deps = {}, participants = [deps], issuedTo = new Set()) {
  // П25BZ-OE06
  const stale = bumpTrialGen(deps);
  // CJ26: пустой/битый email отклоняется локально, без хэша пустой строки.
  const emailNorm = String(email || '').trim();
  if (!isValidEmail(emailNorm)) {
    // ПAN31-230: опечатка в email при старте не гасит уже активный
    try {
      const nowBad = safeNow(deps);
      const offline = storedOfflineResult(deps, nowBad, loadStored(deps), null, 'bad_email');
      if (
        offline.proAllowed ||
        offline.state === 'TRIAL_REVOKED' ||
        offline.state === 'TRIAL_EXPIRED'
      )
        return { ...offline, serverReason: 'bad_email' };
    } catch (e) {
      /* нет сохранённого триала — обычный отказ ниже */
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    return {
      state: 'NO_TRIAL',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'bad_email',
      proAllowed: false,
      title: 'Проверьте адрес почты',
      subtitle: 'Похоже, в адресе опечатка. Исправьте его и попробуйте ещё раз.',
      serverReason: 'bad_email',
    };
  }
  const now = safeNow(deps);
  const fp = await defaultFingerprint(deps);
  if (isWeakFingerprint(fp)) {
    const stored = loadStored(deps);
    const offline = storedOfflineResult(deps, now, stored, null, 'weak_fingerprint');
    if (
      offline.proAllowed ||
      offline.state === 'TRIAL_REVOKED' ||
      offline.state === 'TRIAL_EXPIRED'
    )
      return { ...offline, serverReason: 'weak_fingerprint' };
    return {
      state: 'NO_TRIAL',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'weak_fingerprint',
      proAllowed: false,
      title: TRIAL_UI_TEXTS.weakFingerprintTitle,
      subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
      serverReason: 'weak_fingerprint',
    };
  }
  let answer = null;
  let networkOk = true;
  try {
    // ПТРИАЛ230/ПСЕКР230: как обещает UI — на сервер уходит только
    // П26DX-230 TK10-0326: медленный scrypt с доменной солью вместо голого
    // SHA-256 — словарный перебор адресов на сервере на порядки дороже.
    const emailHash = crypto
      .scryptSync(
        canonicalEmail(email), // П26EN-VA10
        'blitz-stats-trial-email-v2',
        32,
        { N: 16384, r: 8, p: 1 },
      )
      .toString('hex');
    answer = await postTrial(deps, {
      action: 'start',
      emailHash,
      fingerprint: fp.fingerprint,
      components: sanitizedTrialComponents(fp),
    });
  } catch {
    networkOk = false;
  }
  if (stale()) return storedOfflineResult(deps, now, loadStored(deps), fp, 'superseded');
  if (!networkOk || !answer) {
    const stored = loadStored(deps);
    const tomb = tombstoneResult(stored);
    if (tomb) return { ...tomb, detail: 'network_error_start' };
    const t = verifyStoredTrialToken(deps, stored, fp, now); /* DH1354D16-ZDS01 */
    const ev = sm.evaluateTrial({
      now,
      token: tokenInfoOf(t),
      lastSuccessfulCheckAt: stored.lastCheckAt,
      lastServerTime: stored.lastServerTime,
      anchorLocalAt: stored.anchorLocalAt,
      serverAnswer: null,
    });
    const text = statusText(ev.state, ev.daysLeft, ev.detail) /* П28NW28-NW01 */;
    return { ...ev, ...text, detail: 'network_error_start' };
  }
  if (answer.ok === true && !isContradictoryOk(answer)) {
    // Сначала подпись и форма, только потом сохранение: битый ok:true
    const t = verifyTrialToken(answer.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, fp, now, {
      allowFutureIssued: true,
    });
    if (!t.valid) return badOkAnswer(deps, now, loadStored(deps), fp); // П23CM-HL01: текущий ПК явно
    // ПAN5-230: ok:true с уже прошедшим endsAt токен не сохраняет и
    if (t.payload.endsAt <= t.payload.issuedAt) {
      // П25CA-OG02: свежий токен — по issuedAt, не локальным часам
      const tomb = tombstoneResult(loadStored(deps));
      if (tomb) return tomb;
      return {
        state: 'TRIAL_EXPIRED',
        daysLeft: 0,
        warn: false,
        clockSkew: false,
        detail: 'check_ok_past_ends',
        proAllowed: false,
        ...statusText('TRIAL_EXPIRED', 0),
      };
    }
    const staleAns = staleTrialAnswer(loadStored(deps), t.payload, now); // П28JT-KE03
    if (staleAns === 'ancient') return badOkAnswer(deps, now, loadStored(deps), fp);
    if (staleAns) return staleAns;
    const anchor = serverAnchor(loadStored(deps), t.payload);
    // П25BZ-OE06: токен пишется каждому участнику дедупа после сверки
    // с его отпечатком; чужому ПК токен в хранилище не кладётся.
    let saved = false;
    const seenStorages = new Set();
    for (const pDeps of participants) {
      const storageId = depField(pDeps, 'storage');
      if (storageId && typeof storageId === 'object') {
        if (seenStorages.has(storageId)) continue;
        seenStorages.add(storageId);
      }
      let pFp = fp;
      if (pDeps !== deps) {
        try {
          pFp = await defaultFingerprint(pDeps);
        } catch {
          pFp = null;
        }
        if (
          !pFp ||
          !verifyTrialToken(answer.token, pDeps.publicKeyJwk || PUBLIC_KEY_JWK, pFp, now, {
            allowFutureIssued: true,
          }).valid
        )
          continue;
      }
      if (staleTrialAnswer(loadStored(pDeps), t.payload, now)) continue; // П28JT-KE03
      const okSave = await saveStoredSafe(pDeps, {
        trialToken: answer.token,
        trialTombstone: null,
        trialFingerprint: (pFp && pFp.fingerprint) || fp.fingerprint || null,
        trialLastCheckAt: freshTrialNowMs(now, t.payload), // П25CT-QI02 штамп в серверной шкале токена, не сырыми часами ПК
        trialLastServerTime: serverAnchor(loadStored(pDeps), t.payload),
        trialAnchorLocalAt: now,
      });
      if (pDeps === deps) saved = okSave;
      // DH1354D16-ZDS02: участник — владелец только при равенстве
      // сохранённого токена выданному и валидности для его отпечатка.
      try {
        if (
          loadStored(pDeps).token === answer.token &&
          verifyTrialToken(answer.token, pDeps.publicKeyJwk || PUBLIC_KEY_JWK, pFp, now, {
            allowFutureIssued: true,
          }).valid
        )
          issuedTo.add(pDeps);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* не владелец */
      }
    }
    const ev = sm.evaluateTrial({
      now: freshTrialNowMs(now, t.payload), // П25CA-OG02
      token: tokenInfoOf(t),
      lastSuccessfulCheckAt: freshTrialNowMs(now, t.payload), // П25CT-QI02
      lastServerTime: anchor,
      anchorLocalAt: freshTrialNowMs(now, t.payload), // П25CA-OG02: локальный момент якоря в той же шкале, что now
      serverAnswer: { ok: true, endsAt: t.payload.endsAt },
    });
    const text = statusText(ev.state, ev.daysLeft, ev.detail) /* П28NW28-NW01 */;
    return { ...ev, ...text, ...(saved ? {} : { storageError: true }) };
  }
  // Сервер отказал (дубликат / плохой email / слабый отпечаток):
  const reasonMap = {
    duplicate_hwid: 'duplicate_hwid',
    duplicate_email: 'duplicate_email',
    already_used: 'duplicate_hwid', // ПBJ3-230: сервер не раскрывает email/железо
    bad_email: 'no_trial',
    weak_fingerprint: 'weak_fingerprint',
    rate_limited: 'rate_limited',
    revoked: 'revoked',
    expired: 'expired',
    // П26EN-VA12: старт знает те же жёсткие причины, что проверка
    // триала, а не называет их сетевой ошибкой.
    hardware_changed: 'hardware_changed',
    no_trial: 'no_trial',
    turnstile_failed: 'turnstile_failed', // ПDH1149D16-ZCD04
    server_not_configured: 'server_not_configured', // ПDH1149D16-ZCD04
    unknown_status: 'unknown_status', // ПDH1149D16-ZCD07
  };
  // П25BZ-OE06: отказ сервера — тоже каждому участнику дедупа.
  // П26EN-VA12: жёсткий список старта — как проверки (hardware_changed
  // и no_trial пишут tombstone).
  for (const pDeps of participants) await applyTombstone(pDeps, answer.reason, now, true);
  const storedRefusal = loadStored(deps);
  // ПAN5-230: bad_email/weak_fingerprint — не вердикт о существующем
  if (answer.reason === 'bad_email' || answer.reason === 'weak_fingerprint') {
    const offline = storedOfflineResult(deps, now, storedRefusal, fp, answer.reason);
    if (offline.proAllowed) {
      const note =
        answer.reason === 'bad_email'
          ? {
              title: 'Проверьте адрес почты',
              subtitle: 'Похоже, в адресе опечатка. Исправьте его и попробуйте ещё раз.',
            }
          : {
              title: TRIAL_UI_TEXTS.weakFingerprintTitle,
              subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
            };
      return { ...offline, ...note, serverReason: answer.reason };
    }
  }
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(
      verifyStoredTrialToken(
        deps,
        storedRefusal,
        fp && fp.components ? fp : storedRefusal.fingerprint,
        now,
      ) /* DH1354D16-ZDS01; П25CT-QI08 сверка по компонентам 2 из 3 */,
    ),
    lastSuccessfulCheckAt: storedRefusal.lastCheckAt,
    lastServerTime: storedRefusal.lastServerTime,
    anchorLocalAt: storedRefusal.anchorLocalAt,
    serverAnswer: { ok: false, reason: reasonMap[answer.reason] || 'unknown' },
  });
  // bad_email — это не «нет триала», а ошибка ввода: честно называем её.
  const text =
    answer.reason === 'bad_email'
      ? {
          title: 'Проверьте адрес почты',
          subtitle: 'Похоже, в адресе опечатка. Исправьте его и попробуйте ещё раз.',
        }
      : answer.reason === 'weak_fingerprint'
        ? {
            title: TRIAL_UI_TEXTS.weakFingerprintTitle,
            subtitle: TRIAL_UI_TEXTS.weakFingerprintSubtitle,
          }
        : statusText(ev.state, ev.daysLeft, answer.reason); // П28NK28 (NK04)
  return { ...ev, ...text, serverReason: answer.reason };
}

// checkTrial(deps): онлайн — сервер, офлайн — подписанный токен + grace. EU15-230: generacja per storage — rownolegly check na innym
// storage EX17: параллельные checkTrial с теми же deps — один запрос
const checkTrialInFlight = new Map();
async function checkTrial(deps = {}) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KA14-230
  // EB02: стартовая проверка без локального триала не ходит в сеть и
  if (deps.startup === true) {
    const stored = loadStored(deps);
    if (!stored.token && !stored.tombstone)
      return {
        state: 'NO_TRIAL',
        daysLeft: null,
        warn: false,
        clockSkew: false,
        detail: 'never_checked',
        proAllowed: false,
        ...statusText('NO_TRIAL', null),
        offline: true,
      };
  }
  const key = [
    depsKeyPart(depField(deps, 'storage')),
    depsKeyPart(depField(deps, 'fetchImpl')),
    depsKeyPart(depField(deps, 'getFingerprint')),
    // ПJL-230 (JL09): отсутствие workerUrl == явный дефолтный Worker (как GC20 в startTrial) — параллельные check дедупятся.
    String(depField(deps, 'workerUrl') || TRIAL_WORKER_URL).replace(/\/+$/, ''),
    jwkKeyPart(deps),
    deps.startup === true ? 'startup' : 'manual',
  ].join('|');
  if (checkTrialInFlight.has(key)) return checkTrialInFlight.get(key);
  const run = checkTrialInner(deps).finally(() => {
    if (checkTrialInFlight.get(key) === run) checkTrialInFlight.delete(key);
  });
  checkTrialInFlight.set(key, run);
  return run;
}
async function checkTrialInner(deps = {}) {
  // CJ10: поколение — старый ответ не перезаписывает новый вердикт.
  const stale = bumpTrialGen(deps);
  const now = safeNow(deps);
  const stored = loadStored(deps);
  // EB02: автоматическая проверка при старте не отправляет HWID+
  if (!stored.token && !stored.tombstone && deps.startup === true) {
    return {
      state: 'NO_TRIAL',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'never_checked',
      proAllowed: false,
      ...statusText('NO_TRIAL', null),
      offline: true,
    };
  }
  const fp = await defaultFingerprint(deps);
  // ПAN5-230: слабый отпечаток — офлайн-решение без отправки пустого HWID.
  if (isWeakFingerprint(fp)) {
    // KA13-230: текущий ПК не опознан — сохранённый fingerprint сам по себе Pro не даёт (tombstone при этом сохраняется).
    const tomb = tombstoneResult(stored);
    if (tomb) return { ...tomb, offline: true };
    return {
      state: 'NETWORK_ERROR',
      daysLeft: null,
      warn: false,
      clockSkew: false,
      detail: 'weak_fingerprint',
      proAllowed: false,
      offline: true,
      ...statusText('NETWORK_ERROR', null, 'weak_fingerprint'),
    };
  }
  let answer = null;
  let networkOk = true;
  try {
    answer = await postTrial(deps, {
      action: 'check',
      fingerprint: fp.fingerprint,
      components: sanitizedTrialComponents(fp),
    });
  } catch {
    networkOk = false;
  }
  // HM01-230: пока ждали сеть, start мог записать revoked-tombstone —
  if (stale())
    return {
      ...storedOfflineResult(deps, now, loadStored(deps), fp, 'superseded'),
      offline: false,
    };
  const verified = verifyStoredTrialToken(
    deps,
    stored,
    fp,
    now,
  ); /* DH1354D16-ZDS01; П23CM-HL01 только текущий ПК */
  const tokenInfo = tokenInfoOf(verified);

  if (!networkOk || !answer) {
    const tomb = tombstoneResult(stored);
    if (tomb) return { ...tomb, offline: true };
    const ev = sm.evaluateTrial({
      now,
      token: tokenInfo,
      lastSuccessfulCheckAt: stored.lastCheckAt,
      lastServerTime: stored.lastServerTime,
      anchorLocalAt: stored.anchorLocalAt,
      serverAnswer: null,
    });
    const text = statusText(ev.state, ev.daysLeft, ev.detail) /* П28NW28-NW01 */;
    return { ...ev, ...text, offline: true };
  }
  if (answer.ok === true && !isContradictoryOk(answer)) {
    const t = verifyTrialToken(answer.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, fp, now, {
      allowFutureIssued: true,
    });
    if (!t.valid) return { ...badOkAnswer(deps, now, stored, fp), offline: false }; // П23CM-HL01
    // ПAN5-230: ok:true с прошедшим endsAt не сохраняет токен и не
    if (t.payload.endsAt <= t.payload.issuedAt) {
      // П25CA-OG02: свежий токен — по issuedAt, не локальным часам
      const tomb = tombstoneResult(stored);
      if (tomb) return { ...tomb, offline: false };
      return {
        state: 'TRIAL_EXPIRED',
        daysLeft: 0,
        warn: false,
        clockSkew: false,
        detail: 'check_ok_past_ends',
        proAllowed: false,
        ...statusText('TRIAL_EXPIRED', 0),
        offline: false,
      };
    }
    const staleAns = staleTrialAnswer(stored, t.payload, now); // П28JT-KE03
    if (staleAns === 'ancient') return { ...badOkAnswer(deps, now, stored, fp), offline: false };
    if (staleAns) return { ...staleAns, offline: false };
    const anchor = serverAnchor(stored, t.payload);
    let saved = true;
    if (!stale())
      saved = await saveStoredSafe(deps, {
        trialToken: answer.token,
        trialTombstone: null,
        trialFingerprint: fp.fingerprint || null,
        trialLastCheckAt: freshTrialNowMs(now, t.payload), // П25CT-QI02 штамп в серверной шкале токена, не сырыми часами ПК
        trialLastServerTime: anchor,
        trialAnchorLocalAt: now,
      });
    const ev = sm.evaluateTrial({
      now: freshTrialNowMs(now, t.payload), // П25CA-OG02
      token: tokenInfoOf(t),
      lastSuccessfulCheckAt: freshTrialNowMs(now, t.payload), // П25CT-QI02
      lastServerTime: anchor,
      anchorLocalAt: freshTrialNowMs(now, t.payload), // П25CA-OG02: локальный момент якоря в той же шкале, что now
      serverAnswer: { ok: true, endsAt: t.payload.endsAt },
    });
    const text = statusText(ev.state, ev.daysLeft, ev.detail) /* П28NW28-NW01 */;
    return { ...ev, ...text, offline: false, ...(saved ? {} : { storageError: true }) };
  }
  // П28JT-KE05: weak_fingerprint/bad_email в check — не вердикт о живом
  // триале (как AN31 в start): подписанный живой токен сохраняет Pro и
  // честный заголовок, а не «Пробный период не начат».
  if (answer.reason === 'weak_fingerprint' || answer.reason === 'bad_email') {
    const offline = storedOfflineResult(deps, now, stored, fp, answer.reason);
    if (
      offline.proAllowed ||
      offline.state === 'TRIAL_REVOKED' ||
      offline.state === 'TRIAL_EXPIRED'
    )
      return { ...offline, offline: false, serverReason: answer.reason };
  }
  // ПТРИАЛ230: серверный revoked/expired — tombstone + удаление токена,
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfo,
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    anchorLocalAt:
      stored.anchorLocalAt /* DH1354D16-ZDS01 отказная ветка тем же якорем, что остальные */,
    serverAnswer: { ok: false, reason: answer.reason },
  });
  if (!stale()) await applyTombstone(deps, answer.reason, now, true);
  const text = statusText(ev.state, ev.daysLeft, answer.reason); // П28NK28 (NK04)
  return { ...ev, ...text, offline: false, serverReason: answer.reason };
}

/** getStatus(deps) — локальное решение без сети (для UI между проверками). */
function getStatus(deps = {}) {
  deps = deps && typeof deps === 'object' ? deps : {}; // KA14-230
  const now = safeNow(deps);
  const stored = loadStored(deps);
  const weakExpected = weakExpectedResult(stored, deps.expectedFingerprint); // DH1009-EL02
  if (weakExpected) return weakExpected;
  // High-water ratchet: якорь продвигается за реально прошедшим временем
  if (stored.lastServerTime !== null && stored.anchorLocalAt !== null) {
    // ПAN5-230: ratchet с капом — мгновенный скачок часов за пределы
    const anchorToken = verifyTrialToken(
      stored.token,
      deps.publicKeyJwk || PUBLIC_KEY_JWK,
      deps.expectedFingerprint || stored.fingerprint,
      stored.lastServerTime,
    );
    // GC15-230: без валидного токена якорь не продвигается вовсе:
    const cap = anchorToken.valid
      ? anchorToken.payload.graceEndsAt + 12 * 60 * 60 * 1000
      : stored.lastServerTime;
    const rollbackMs = stored.anchorLocalAt - now;
    const endsAtAnchor =
      anchorToken.valid && Number.isFinite(anchorToken.payload.endsAt)
        ? anchorToken.payload.endsAt
        : null;
    /* П26EC-UB06: откат >12 ч продвигает и сохраняет якорь на величину
       отката (кап — конец триала/grace), локальный момент якоря
       переставляется на откаченные часы: реальное время дальше
       двигает eff, заморозки остатка нет. */
    // П27FG-VY01: штраф за откат не капится концом триала (как
    // evaluateTrial VB04): кап ровно endsAt обменивал остаток на
    // офлайн-льготу. Верхняя граница — cap (grace+скос) в eff ниже;
    // якорь уже в grace откат дальше не толкает.
    const effRaw =
      rollbackMs > 12 * 60 * 60 * 1000 && anchorToken.valid
        ? endsAtAnchor !== null && stored.lastServerTime >= endsAtAnchor
          ? stored.lastServerTime + 12 * 60 * 60 * 1000
          : stored.lastServerTime + rollbackMs
        : stored.lastServerTime + Math.max(0, now - stored.anchorLocalAt);
    // AN34: скачок часов далеко за cap (grace+скос) — не реальное
    const eff =
      rollbackMs > 12 * 60 * 60 * 1000
        ? Math.min(effRaw, cap)
        : effRaw > cap + 12 * 60 * 60 * 1000
          ? stored.lastServerTime
          : Math.min(effRaw, cap);
    if (eff - stored.lastServerTime > 5 * 60 * 1000) {
      try {
        const r = saveStored(deps, { trialLastServerTime: eff, trialAnchorLocalAt: now });
        if (r && typeof r.catch === 'function')
          r.catch((e) => {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          });
      } catch (e) {
        /* CJ14: storage best-effort в getStatus */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(e);
      }
      stored.lastServerTime = eff;
      stored.anchorLocalAt = now;
    }
  }
  const tomb = tombstoneResult(stored);
  if (tomb) return tomb;
  // DH2249-AL11: токен по max(часы ПК, серверный якорь); якорь доверяется только при валидном по нему токене (ratchet выше).
  let nowEff = now;
  if (stored.lastServerTime !== null && stored.lastServerTime > now) {
    const anchorCheck = verifyTrialToken(
      stored.token,
      deps.publicKeyJwk || PUBLIC_KEY_JWK,
      deps.expectedFingerprint || stored.fingerprint,
      stored.lastServerTime,
    );
    if (anchorCheck.valid) nowEff = stored.lastServerTime;
  }
  // ПAN5-230: токен сверяется с текущим ПК (expectedFingerprint),
  const verified = verifyTrialToken(
    stored.token,
    deps.publicKeyJwk || PUBLIC_KEY_JWK,
    deps.expectedFingerprint || stored.fingerprint,
    nowEff,
  );
  const ev = sm.evaluateTrial({
    now,
    token: tokenInfoOf(verified),
    lastSuccessfulCheckAt: stored.lastCheckAt,
    lastServerTime: stored.lastServerTime,
    anchorLocalAt: stored.anchorLocalAt,
    serverAnswer: null,
  });
  return { ...ev, ...statusText(ev.state, ev.daysLeft, ev.detail) /* П28NW28-NW01 */ };
}

module.exports = Object.freeze({
  TRIAL_WORKER_URL,
  TRIAL_UI_TEXTS,
  formatDaysLeft,
  statusText,
  verifyTrialToken,
  startTrial,
  checkTrial,
  isValidEmail, // П29QL29-QL04 единый арбитр почты main+клиент
  getStatus,
});
