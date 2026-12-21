// diag-sections230.js — 2.3.0 интеграция самодиагностики: честные секции каждой подсистемы поверх существующих 19 проверок (health-checks230/diagnostics.js). Чистые функции без Electron и сети: состояние инжектом от main, только allowlist-поля; значения ключей, сырой HWID, email и пути в detail не попадают никогда, свободный текст режется clean().
// Каждая секция: {status, detail, action}; status null — мнения нет (detail честно «не доказано»). mergeVerdict только ухудшает базовый статус. Распил: хелперы/clean/mergeVerdict — diag-sections-core230.js дословно; здесь секции, API прежний (===).
const {
  isObj,
  snap,
  countOrNull,
  countAlarm,
  dateOrNull,
  fmtDate,
  clean,
  mergeVerdict,
  updateSection,
  integritySection,
} = require('./diag-sections-core230.js');
// JH15/JH16-230: «в будущем» судим по сырому значению, а не по dateOrNull: тот капит диапазон <2100 и 2999 год превращал в null, из-за чего будущий ack/захват выглядел просто отсутствующим и секция оставалась ok/подтверждённой. Допуск 5 мин на расхождение
// часов; непарсящееся — не будущее (его честно назовёт fmtDate=null).
function isFutureAt(v) {
  let t = null;
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) t = v < 4102444800 ? v * 1000 : v;
  else if (typeof v === 'string' && v.trim()) {
    const parsed = Date.parse(v.trim());
    t = Number.isNaN(parsed) ? null : parsed;
  }
  return t != null && t > Date.now() + 5 * 60000;
}
// LJ06-230: доказательство старше 30 дней или без даты — не свежее подтверждение.
const EVIDENCE_MAX_AGE_MS = 30 * 24 * 3600000;
function evidenceStale(v) {
  const d = dateOrNull(v);
  return !d || Date.now() - d.getTime() > EVIDENCE_MAX_AGE_MS;
}
// 1. Скриншоты приложения и OCR: тумблер, последний захват успех/причина, OCR реально читал или не доказано.
function screenshotSection(s) {
  if (!isObj(s)) {
    return {
      status: null,
      detail: 'Скриншоты/OCR: состояние не передано — работоспособность не доказана.',
      action: '',
    };
  }
  s = snap(s, ['enabled', 'lastCaptureAt', 'lastCaptureOk', 'message', 'ocrRead', 'ocrReadAt']);
  // IF05-230: skip — только явное enabled===false; отсутствие поля не доказательство выключения и не прячет захват/OCR ниже.
  if (s.enabled === false) {
    return {
      status: 'skip',
      detail: 'Скриншоты и OCR выключены тумблером — захватов нет.',
      action: 'Включите «Попап по экрану результатов» в настройках, если нужен OCR сессии.',
    };
  }
  const toggleUnknown = s.enabled !== true;
  const parts = [
    toggleUnknown ? 'Состояние тумблера скриншотов не доказано.' : 'Скриншоты включены тумблером.',
  ];
  let status = toggleUnknown ? 'warn' : 'ok';
  let action = toggleUnknown
    ? 'Проверьте настройку «Попап по экрану результатов»: состояние тумблера не передано.'
    : '';
  // JH16-230: даты захвата/OCR из будущего — не доказательство ok.
  if (isFutureAt(s.lastCaptureAt) || isFutureAt(s.ocrReadAt)) {
    status = 'warn';
    parts.push('Время захвата/OCR в будущем — свежесть не доказана.');
    action = 'Проверьте системное время; следующий захват проверится сам.';
  }
  const capAt = fmtDate(s.lastCaptureAt);
  if (s.lastCaptureOk === true) {
    parts.push('Последний захват: успех' + (capAt ? ' (' + capAt + ')' : '') + '.');
    if (evidenceStale(s.lastCaptureAt)) {
      if (status === 'ok') status = 'warn';
      parts.push('Захват устарел или без даты — свежесть скриншота не доказана.');
      if (!action) action = 'Сыграйте бой до экрана результатов: захват и OCR проверятся сами.';
    }
  } else if (s.lastCaptureOk === false) {
    status = 'warn';
    const reason = clean(s.message, 140);
    parts.push(
      'Последний захват: не удался' +
        (capAt ? ' (' + capAt + ')' : '') +
        (reason ? ' — ' + reason : '') +
        '.',
    );
    action =
      'Проверьте, что игра не в эксклюзивном полноэкранном режиме, и экран результатов виден целиком.';
  } else {
    status = 'warn';
    parts.push('Захватов ещё не было — скриншот не доказан.');
    action = 'Сыграйте бой до экрана результатов: захват и OCR проверятся сами.';
  }
  if (s.ocrRead === true) {
    const at = fmtDate(s.ocrReadAt);
    parts.push('OCR читал экран результатов' + (at ? ' (' + at + ')' : '') + '.');
    if (evidenceStale(s.ocrReadAt)) {
      if (status === 'ok') status = 'warn';
      parts.push('OCR устарел или без даты — свежесть распознавания не доказана.');
      if (!action) action = 'Сыграйте бой до экрана результатов: OCR проверится сам.';
    }
  } else {
    // IX05: ocrRead не true (в т.ч. отсутствует) — OCR не доказан.
    if (status === 'ok') status = 'warn';
    parts.push('OCR экран результатов ещё не читал — не доказано.');
    if (!action) action = 'Сыграйте бой до экрана результатов: OCR проверится сам.';
  }
  return { status, detail: parts.join(' '), action };
}
// CG05-230 + DH1009-EL05: вердикт ключа/триала своими именами, не маскируется под не начатый триал.
const LICENCE_HARD_DIAG = {
  frozen: 'План: ключ временно заморожен, PRO отключён — напишите продавцу.',
  bound_to_other_pc:
    'План: ключ привязан к другому ПК, PRO отключён — деактивируйте ключ на старом ПК и активируйте на новом; продавец нужен, только если старый ПК недоступен.',
  unknown_key: 'План: сохранённый ключ сервер не знает, PRO отключён.',
  not_active: 'План: ключ сейчас не активен, PRO отключён.',
  already_revoked: 'План: ключ уже аннулирован продавцом, PRO отключён.',
  bad_key_checksum: 'План: сохранённый ключ с опечаткой, PRO отключён.',
  unknown_status: 'План: статус ключа на сервере не распознан, PRO отключён.',
  unknown_plan: 'План: тариф ключа на сервере не распознан, PRO отключён.',
  email_verification_required: 'План: ключу нужна проверка email, PRO отключён.',
  resets_exhausted: 'План: бесплатные сбросы привязки ключа закончились, PRO отключён.',
  trial_expired: 'План: пробный период закончился, PRO отключён.',
  deactivated:
    'План: ключ деактивирован на этом ПК, PRO отключён — активируйте тот же ключ заново.',
  already_deactivated:
    'План: ключ уже деактивирован, PRO отключён — активируйте тот же ключ заново.',
}; // П26EL-VB08
const licenceHardDiag230 = (v) =>
  typeof v === 'string' && Object.hasOwn(LICENCE_HARD_DIAG, v) ? LICENCE_HARD_DIAG[v] : null; // DH0814D16-ZD03 constructor/__proto__ — не жёсткая причина
function trialLicenceVerdict(lic) {
  // П28NH28-NH12 поля только через snap, бросающий getter не роняет вердикт
  if (!isObj(lic)) return null;
  lic = snap(lic, [
    'keyExpired',
    'revokedCheck',
    'trialState',
    'trialExpired',
    'keySaved',
    'trialDetail',
  ]); // П28NW28-NW02
  if (lic.keyExpired === true) return ['fail', 'Срок ключа истёк — продлите его у продавца.'];
  if (licenceHardDiag230(lic.revokedCheck)) return ['fail', licenceHardDiag230(lic.revokedCheck)];
  // П29RL29-RL01 (остаток IF02): свежий store main отдаёт NO_TRIAL +
  // trialExpired=true штатно (trialExpired = !trialProAllowed) — это
  // «триал ещё не начат и доступен», не противоречие и не warn.
  if (lic.trialState === 'NO_TRIAL' && lic.keySaved === true)
    return [
      'warn',
      'Пробный период ещё не начат, но при сохранённом ключе он не начнётся — решите вопрос с ключом или деактивируйте его.',
    ]; // DH1529D16-ZET03
  if (lic.trialState === 'NO_TRIAL')
    return ['ok', 'Пробный период ещё не начат — 3 дня полного доступа доступны бесплатно.'];
  if (lic.trialState === 'TRIAL_REVOKED')
    return ['fail', 'Пробный период отозван — активируйте приложение ключом.'];
  if (lic.trialState === 'TRIAL_DENIED_DUPLICATE')
    return ['fail', 'Пробный период уже использовался — активируйте приложение ключом.'];
  if (lic.trialState === 'TRIAL_ACTIVE' && lic.keySaved === true)
    return [
      'warn',
      'Пробный период активен, но при сохранённом ключе Pro по триалу не работает — решите вопрос с ключом или деактивируйте его.',
    ]; // П28NW28-NW02
  if (lic.trialState === 'TRIAL_GRACE' && lic.keySaved === true)
    return [
      'warn',
      'Пробный период закончился, но при сохранённом ключе Pro по льготному окну триала не работает — решите вопрос с ключом или деактивируйте его.',
    ]; // DH1529D16-ZET03
  if (lic.trialState === 'TRIAL_GRACE')
    return [
      'warn',
      'Пробный период закончился, действует льготное окно — Pro ещё работает до 2 дней, пока нет связи с сервером.',
    ];
  if (lic.trialState === 'NETWORK_ERROR')
    return [
      'warn',
      lic.trialDetail === 'weak_fingerprint'
        ? 'Не удалось определить компьютер для пробного периода — перезапустите приложение, это не конец триала.'
        : lic.trialDetail === 'rate_limited'
          ? 'Слишком много попыток проверки пробного периода — подождите минуту, это не конец триала.'
          : lic.trialDetail === 'turnstile_failed'
            ? 'Проверка безопасности пробного периода не пройдена — попробуйте ещё раз, это не конец триала.'
            : lic.trialDetail === 'server_not_configured'
              ? 'Сервер пробного периода временно недоступен — попробуйте позже, это не конец триала.'
              : lic.trialDetail === 'unknown_status'
                ? 'Статус пробного периода на сервере не распознан — напишите в поддержку, это не конец триала.'
                : 'Не удалось проверить пробный период — нет связи с сервером, это не конец триала.',
    ];
  if (
    lic.trialState === 'TRIAL_EXPIRED' ||
    (lic.trialExpired === true && lic.trialState !== 'TRIAL_ACTIVE')
  )
    return ['fail', 'Пробный период закончился — активируйте приложение ключом.'];
  return null;
}
// 3. Ключ и привязка: план/срок/2-из-3/seat/деактивация/revoke/офлайн-токен; без значения ключа и сырого HWID.
function licenceSection(lic) {
  if (!isObj(lic))
    return {
      status: null,
      detail: 'Лицензия: состояние не передано — план и привязка не доказаны.',
      action: '',
    };
  // biome-ignore format: компактно (лимит модуля 600 строк)
  lic = snap(lic, ['revoked', 'revokedCheck', 'activated', 'keyDaysLeft', 'keyExpired', 'hwidPending', 'hwidBound', 'hwidMismatch', 'resetsLeft', 'seatUsed', 'seatLimit', 'trialExpired', 'trialDaysLeft', 'trialRemainingText', 'trialState', 'trialDetail', 'keySaved', 'licenseRemaining', 'offlineGraceUntil', 'lastOnlineCheckAt']); // DH1406-IB06 + DH1529D16-ZET08
  const parts = [];
  let status = null;
  let action = '';
  const revoked = lic.revoked === true || lic.revokedCheck === 'revoked';
  if (revoked) {
    status = 'fail';
    parts.push('План: сохранённый ключ отозван (revoke), PRO отключён.');
    action =
      'Если у вас есть другой, текущий ключ — введите его на вкладке «Лицензия»; нет текущего — обратитесь к продавцу.';
  } else if (licenceHardDiag230(lic.revokedCheck)) {
    // DH1009-EL05: жёсткая причина по ключу — до веток триала/PRO.
    status = 'fail';
    parts.push(licenceHardDiag230(lic.revokedCheck));
    action =
      'Откройте вкладку «Лицензия»: проверьте ключ или напишите продавцу — после решения приложение проверит ключ само.';
  } else if (lic.activated === true) {
    parts.push('План: PRO.');
    const days = countOrNull(lic.keyDaysLeft);
    if (days === 0 && lic.keyExpired !== true) {
      if (status == null) status = 'warn';
      parts.push('Срок ключа: 0 дн. — ключ на грани истечения.');
      if (!action) action = 'Продлите ключ у продавца.';
    }
    if (days != null && days > 3660) {
      // IF06-230: срок ключа дольше 10 лет — неправдоподобно, не факт.
      if (status == null) status = 'warn';
      parts.push('Срок ключа: значение неправдоподобно (' + days + ' дн.) — срок не доказан.');
      if (!action) action = 'Проверьте ключ на вкладке «Лицензия»: срок проверится по сети.';
    }
    if (lic.keyExpired === true) {
      status = 'fail';
      parts.push('Срок ключа истёк.');
      action = 'Продлите ключ у продавца и активируйте заново.';
    } else if (days != null && days <= 3660) parts.push('Срок ключа: осталось ' + days + ' дн.');
    else if (
      // CG06-230: бессрочный ключ (licenseRemaining.kind='perpetual')
      // называется бессрочным, а не «срок не доказан».
      (() => {
        try {
          return lic.licenseRemaining && lic.licenseRemaining.kind === 'perpetual';
        } catch (_e) {
          return false;
        }
      })()
    )
      parts.push('Срок ключа: бессрочно.');
    else parts.push('Срок ключа: не доказан.');
    if (lic.hwidBound === true && lic.hwidMismatch === true) {
      // JH13-230: bound и mismatch одновременно — противоречие, не null.
      if (status == null) status = 'warn';
      parts.push('Привязка к железу (2 из 3): противоречивые данные (совпала и не совпала).');
      if (!action) action = 'Откройте вкладку «Лицензия» и переактивируйте ключ на этом ПК.';
    } else if (lic.hwidPending === true && lic.hwidMismatch === true) {
      // DH1406-IB08: pending не прячет mismatch.
      if (status == null) status = 'warn';
      parts.push(
        'Привязка к железу (2 из 3): противоречивые данные — ещё проверяется и одновременно не совпала на этом ПК.',
      );
      if (!action) action = 'Откройте вкладку «Лицензия» и переактивируйте ключ на этом ПК.';
    } else if (lic.hwidPending === true) {
      parts.push('Привязка к железу (2 из 3): ещё проверяется.');
      if (status == null) status = 'warn'; // DH1709-LL06 pending у PRO — warn
    } else if (lic.hwidBound === true) {
      parts.push('Привязка к железу (2 из 3): совпала на этом ПК.');
    } else if (lic.hwidMismatch === true) {
      parts.push('Привязка к железу (2 из 3): не совпала на этом ПК.');
      if (status == null) status = 'warn';
      action = 'Откройте вкладку «Лицензия» и переактивируйте ключ на этом ПК.';
    } else {
      // Legacy-привязка/нет поля: честная фраза без ложного warn.
      parts.push('Привязка к железу (2 из 3): не доказана.');
    }
    const resets = countOrNull(lic.resetsLeft);
    if (resets != null && resets > 2) {
      // DH1634-KP05: квота 2/12мес
      if (status == null) status = 'warn';
      parts.push(
        'Сбросов привязки: значение неправдоподобно (' + resets + ') — остаток не доказан.',
      );
      if (!action) action = 'Проверьте ключ на вкладке «Лицензия»: сбросы проверятся по сети.';
    } else if (resets != null) parts.push('Сбросов привязки осталось: ' + resets + '.');
    const seatUsed = countOrNull(lic.seatUsed);
    const seatLimit = countOrNull(lic.seatLimit);
    // DH1634-KP01: сервер seat по контракту не сообщает — строки нет,
    // а не вечное «не доказано»/warn у здорового PRO.
    if (seatUsed != null && seatLimit != null)
      parts.push('Seat: занято ' + seatUsed + ' из ' + seatLimit + '.');
    if (seatLimit === 0) {
      // IF06-230: активированный PRO с лимитом seat 0 неправдоподобен.
      if (status == null) status = 'warn';
      parts.push('Seat: лимит 0 при активированном PRO неправдоподобен — seat не доказан.');
      if (!action) action = 'Проверьте ключ на вкладке «Лицензия»: seat проверится по сети.';
    }
    if (seatUsed != null && seatLimit != null && seatUsed > seatLimit) {
      if (status == null) status = 'warn';
      parts.push('Seat превышен: активаций больше лимита ключа.');
      if (!action) action = 'Деактивируйте ключ на лишнем ПК или обратитесь к продавцу.';
    }
    parts.push('Деактивация на этом ПК доступна.');
  } else if (lic.keyExpired === true) {
    // CG05-230: истёкший ключ не маскируется под закончившийся триал.
    status = 'fail';
    parts.push('План: срок действия ключа истёк, PRO отключён.');
    action = 'Продлите ключ у продавца и активируйте заново на вкладке «Лицензия».';
  } else if (lic.hwidPending === true) {
    // DH1634-KP02 до триала
    parts.push(
      'План: привязка ключа к железу (2 из 3) ещё проверяется — PRO появится сам после расчёта отпечатка.',
    );
    action = 'Подождите несколько секунд: проверка привязки завершится сама.';
  } else if (lic.hwidMismatch === true) {
    // DH1634-KP03 не триал
    status = 'warn';
    parts.push('План: привязка ключа к железу (2 из 3) не совпала на этом ПК, PRO отключён.');
    action = 'Откройте вкладку «Лицензия» и переактивируйте ключ на этом ПК.';
  } else if (lic.trialState === 'NO_TRIAL' && lic.keySaved === true) {
    // DH1529D16-ZET03 сохранённый ключ закрывает триал гейтом main
    status = 'warn';
    parts.push(
      'План: пробный период ещё не начат, но при сохранённом ключе он не начнётся и не сгорит.',
    );
    action = 'Откройте вкладку «Лицензия»: проверьте сохранённый ключ или деактивируйте его.';
  } else if (lic.trialState === 'NO_TRIAL') {
    // П29RL29-RL01 штатная пара свежего store, не warn
    // CG05-230: не начатый триал — не fail «закончился»: он доступен.
    parts.push('План: пробный период ещё не начат и доступен бесплатно.');
    action = 'Начните пробный период или активируйте ключ на вкладке «Лицензия».';
  } else if (lic.trialState === 'TRIAL_REVOKED') {
    status = 'fail';
    parts.push('План: пробный период отозван, PRO отключён.');
    action = 'Активируйте приложение ключом на вкладке «Лицензия».';
  } else if (lic.trialState === 'TRIAL_DENIED_DUPLICATE') {
    status = 'fail';
    parts.push('План: пробный период на этом ПК или почте уже использовался.');
    action = 'Активируйте приложение ключом на вкладке «Лицензия».';
  } else if (lic.trialState === 'TRIAL_ACTIVE') {
    // П28NW28-NW02 активный триал не «закончился»: trialExpired из main = Pro по триалу закрыт
    const d = countOrNull(lic.trialDaysLeft);
    if (lic.keySaved === true || d === 0 || (d != null && d > 3)) status = 'warn'; // П28NW28-NW02 неправдоподобный остаток активного триала — warn, как IF06
    const remTextZET =
      typeof lic.trialRemainingText === 'string' &&
      /^(?:—|0 дней|меньше часа|\d{1,3} (?:день|дня|дней|час|часа|часов))$/.test(
        lic.trialRemainingText,
      )
        ? lic.trialRemainingText
        : null; /* DH2334D16-ZKM04 только формат formatDaysLeft, свободный текст не печатается; DH1529D16-ZET08 часы, не ceil-дни */
    parts.push(
      'План: пробный период активен' +
        (d != null && d > 3
          ? ', остаток неправдоподобен (' + d + ' дн.) — срок не доказан.'
          : remTextZET
            ? ', осталось ' + remTextZET + '.'
            : d != null && d <= 3
              ? ', осталось ' + d + ' дн.'
              : ', срок не доказан.') +
        (lic.keySaved === true
          ? ' При сохранённом ключе Pro по триалу не работает — решите вопрос с ключом или деактивируйте его.'
          : ''),
    );
    action =
      lic.keySaved === true
        ? 'Откройте вкладку «Лицензия»: проверьте сохранённый ключ или деактивируйте его.'
        : '';
  } else if (lic.trialState === 'TRIAL_GRACE' && lic.keySaved === true) {
    status = 'warn';
    parts.push(
      'План: пробный период закончился, но при сохранённом ключе Pro по льготному окну триала не работает.',
    );
    action = 'Откройте вкладку «Лицензия»: проверьте сохранённый ключ или деактивируйте его.';
  } // DH1529D16-ZET03
  else if (lic.trialState === 'TRIAL_GRACE') {
    status = 'warn';
    parts.push(
      'План: пробный период закончился, действует льготное окно — Pro ещё работает до 2 дней, пока нет связи с сервером.',
    );
    action =
      'Подключитесь к интернету: после проверки приложение перейдёт в бесплатный режим, или активируйте ключ на вкладке «Лицензия».';
  } else if (lic.trialState === 'NETWORK_ERROR') {
    status = 'warn';
    parts.push(
      lic.trialDetail === 'weak_fingerprint'
        ? 'План: не удалось определить компьютер для пробного периода, это не конец триала.'
        : lic.trialDetail === 'rate_limited'
          ? 'План: слишком много попыток проверки пробного периода, это не конец триала.'
          : lic.trialDetail === 'turnstile_failed'
            ? 'План: проверка безопасности пробного периода не пройдена, это не конец триала.'
            : lic.trialDetail === 'server_not_configured'
              ? 'План: сервер пробного периода временно недоступен, это не конец триала.'
              : lic.trialDetail === 'unknown_status'
                ? 'План: статус пробного периода на сервере не распознан, это не конец триала.'
                : 'План: не удалось проверить пробный период — нет связи с сервером, это не конец триала.',
    );
    action =
      lic.trialDetail === 'weak_fingerprint'
        ? 'Перезапустите приложение и откройте вкладку «Лицензия».'
        : lic.trialDetail === 'rate_limited'
          ? 'Подождите минуту и откройте вкладку «Лицензия».'
          : lic.trialDetail === 'unknown_status'
            ? 'Напишите в поддержку, указав адрес почты, с которой начинали триал.'
            : 'Проверьте интернет и откройте вкладку «Лицензия»: состояние пробного периода проверится по сети.';
  } else if (lic.trialState === 'TRIAL_EXPIRED' || lic.trialExpired === true) {
    status = 'fail';
    parts.push('План: пробный период закончился.');
    action = 'Активируйте приложение ключом на вкладке «Лицензия».';
  } else {
    const days = countOrNull(lic.trialDaysLeft);
    if (days != null && days > 3) {
      // IF06-230: триал трёхдневный; 999 дн. — неправдоподобно.
      status = 'warn';
      parts.push('Пробный период: остаток неправдоподобен (' + days + ' дн.) — срок не доказан.');
      action = 'Откройте вкладку «Лицензия»: срок пробного периода проверится по сети.';
    }
    if (days === 0) {
      // IX12: trial 0 дней — не нейтральный факт.
      status = 'warn';
      parts.push('Пробный период: осталось 0 дн.');
      action = 'Активируйте приложение ключом на вкладке «Лицензия».';
    }
    parts.push(
      'План: пробный' +
        (days != null && days <= 3 ? ', осталось ' + days + ' дн.' : ', срок не доказан.'),
    );
    parts.push('Привязка и seat появятся после активации ключа.');
  }
  // DH1406-IB06: устаревшая онлайн-проверка ключа — warn, не молчание.
  const onlineCheckDate = dateOrNull(lic.lastOnlineCheckAt);
  // DH0106D17-ZLN40: будущая онлайн-проверка не якорит офлайн-grace.
  const onlineFuture230 = onlineCheckDate && onlineCheckDate.getTime() > Date.now() + 5 * 60000;
  if (onlineFuture230) {
    if (status == null) status = 'warn';
    parts.push('Онлайн-проверка ключа датирована будущим — актуальность PRO не доказана.');
    if (!action) action = 'Проверьте интернет: ключ проверится сам.';
  }
  if (lic.activated === true && (!onlineCheckDate || evidenceStale(lic.lastOnlineCheckAt))) {
    // DH1709-LL06
    if (status == null) status = 'warn';
    parts.push(
      onlineCheckDate
        ? 'Онлайн-проверка ключа устарела — актуальность PRO давно не доказана.'
        : 'Онлайн-проверка ключа не доказана — проверки ещё не было.',
    ); // DH1709-LL06
    if (!action) action = 'Проверьте интернет: ключ проверится сам.';
  }
  const graceDate = dateOrNull(lic.offlineGraceUntil);
  const grace = graceDate ? graceDate.toLocaleString('ru-RU') : null;
  const graceLimit =
    (onlineCheckDate && !onlineFuture230 ? onlineCheckDate.getTime() : Date.now()) +
    14 * 864e5 +
    12 * 3600000; // DH1634-KP05 grace 14д; DH0106D17-ZLN40
  if (grace && graceDate.getTime() > graceLimit) {
    if (status == null) status = 'warn';
    parts.push('Офлайн-токен: срок неправдоподобен — конец grace не доказан.');
    if (!action) action = 'Проверьте интернет: ключ проверится сам.';
  } else if (grace && graceDate.getTime() < Date.now()) {
    if (status == null) status = 'warn';
    parts.push('Офлайн-токен истёк ' + grace + ' — нужна проверка ключа по сети.');
    if (!action) action = 'Проверьте интернет: ключ проверится сам.';
  } else if (grace) parts.push('Офлайн-токен действует до ' + grace + '.');
  else if (lic.activated === true) parts.push('Срок офлайн-токена не доказан.');
  if (!revoked && lic.revokedCheck === 'unavailable') {
    parts.push('Проверка отзыва (revoke) недоступна — нет сети или сервер не ответил.');
    if (status == null) status = 'warn';
    if (!action) action = 'Проверьте интернет: проверка ключа повторится сама.';
  } else if (!revoked && lic.activated === true && lic.revokedCheck === 'ok') {
    parts.push('Проверка отзыва (revoke): ключ не отозван.');
  } else if (!revoked && lic.revokedCheck === 'pending') {
    parts.push('Проверка отзыва (revoke): проверка ещё идёт — подождите несколько секунд.'); // DH1634-KP04
  } else if (
    !revoked &&
    lic.revokedCheck != null &&
    !['ok', 'unavailable', 'revoked', 'pending'].includes(lic.revokedCheck) &&
    !licenceHardDiag230(lic.revokedCheck)
  ) {
    // LJ09-230: мусорный revokedCheck — не молчание: проверка отзыва не доказана.
    parts.push('Проверка отзыва (revoke): результат неправдоподобен — не доказано.');
    if (status == null) status = 'warn';
    if (!action) action = 'Проверьте интернет: проверка ключа повторится сама.';
  } else if (!revoked && lic.activated === true && lic.revokedCheck == null) {
    parts.push('Проверка отзыва (revoke): не доказана — проверки ещё не было.');
    if (status == null) status = 'warn';
    if (!action) action = 'Проверьте интернет: проверка ключа повторится сама.';
  } // DH1709-LL06
  return { status, detail: parts.join(' '), action };
}
// 4. Качество живых данных Wargaming и снапшотов: официальный
// источник, дата снапшота, невозможные числа, чужой игрок в кэше, соблюдение интервала.
function dataSection(s, nowMs) {
  if (!isObj(s)) {
    return {
      status: null,
      detail: 'Качество данных: состояние не передано — источник и свежесть не доказаны.',
      action: '',
    };
  }
  s = snap(s, [
    'sourceOfficial',
    'snapshotAt',
    'impossibleCount',
    'foreignCache',
    'refreshIntervalMs',
    'lastRefreshAt',
  ]);
  const parts = [];
  let status = null;
  let action = '';
  if (s.sourceOfficial === true) parts.push('Источник: официальный API Wargaming.');
  else if (s.sourceOfficial === false) {
    status = 'warn';
    parts.push('Источник данных не официальный — цифры могут расходиться с игрой.');
    action = 'Проверьте ключ Wargaming: живая статистика должна идти из официального API.';
  } else parts.push('Источник данных не доказан.');
  const snapDate = dateOrNull(s.snapshotAt);
  const snapAt = snapDate ? snapDate.toLocaleString('ru-RU') : null;
  const nowForSnap = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (snapDate && snapDate.getTime() > nowForSnap + 5 * 60000) {
    if (status == null) status = 'warn';
    parts.push('Дата снапшота в будущем (' + snapAt + ') — свежесть не доказана.');
  } else if (snapDate && nowForSnap - snapDate.getTime() > 48 * 3600000) {
    // JH14-230: снапшот старше 48 ч — устаревший, не нейтральный факт.
    if (status == null) status = 'warn';
    parts.push('Последний снапшот устарел: ' + snapAt + '.');
    if (!action) action = 'Обновите статистику: снапшот должен обновляться ежедневно.';
  } else {
    parts.push(snapAt ? 'Последний снапшот: ' + snapAt + '.' : 'Дата снапшота не доказана.');
  }
  const impossible = countOrNull(s.impossibleCount);
  if (countAlarm(s.impossibleCount)) {
    status = 'fail';
    parts.push('Невозможных чисел: больше 1000000 — тревога, данные не показаны как верные.');
    action = 'Обновите статистику; если числа не сойдутся снова — пришлите отчёт из диагностики.';
  } else if (impossible != null) {
    parts.push(
      impossible === 0
        ? 'Невозможных чисел не найдено.'
        : 'Невозможных чисел найдено: ' + impossible + ' (скрыты, не показаны как верные).',
    );
    if (impossible > 0) {
      status = 'fail';
      action = 'Обновите статистику; если числа не сойдутся снова — пришлите отчёт из диагностики.';
    }
  } else if (s.impossibleCount != null) {
    // LJ07-230: impossibleCount строкой ('5') не исчезает молча, как
    // badCount в integrity (JH16): значение неправдоподобно.
    if (status == null) status = 'warn';
    parts.push('Невозможных чисел: значение неправдоподобно — качество данных не доказано.');
    if (!action) action = 'Обновите статистику; если числа не сойдутся снова — пришлите отчёт.';
  } else {
    // IF07-230: отсутствующий счётчик называется, а не опускается.
    parts.push('Невозможных чисел: проверка не доказана.');
  }
  if (s.foreignCache === true) {
    status = 'fail';
    parts.push('В кэше найден чужой игрок — его данные не используются.');
    action = 'Проверьте выбранный аккаунт и обновите статистику.';
  } else if (s.foreignCache === false) {
    parts.push('Чужого игрока в кэше нет.');
  } else parts.push('Проверка чужого игрока в кэше не доказана.');
  // LJ09-230: интервал — не счётчик с капом 1e6: час (3600000 мс)
  // валиден; подпись честная и для <1 с (400 мс, не «0 с»).
  const interval =
    Number.isInteger(s.refreshIntervalMs) &&
    s.refreshIntervalMs > 0 &&
    s.refreshIntervalMs <= 86400000
      ? s.refreshIntervalMs
      : null;
  const intervalLabel =
    interval == null
      ? ''
      : interval < 1000
        ? interval + ' мс'
        : String(interval / 1000).replace('.', ',') + ' с'; // П25CL-PP07 точная подпись
  const lastAt = dateOrNull(s.lastRefreshAt);
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (interval != null && interval > 0 && lastAt) {
    const ageMs = now - lastAt.getTime();
    // Допуск: три интервала или минута — паузы игры/фона не поломка.
    const limit = Math.max(interval * 3, 60000);
    if (ageMs >= 0 && ageMs <= limit) {
      parts.push('Интервал обновления соблюдается (' + intervalLabel + ').');
    } else if (ageMs > limit) {
      if (status == null) status = 'warn';
      parts.push(
        'Обновление отстаёт от интервала ' +
          intervalLabel +
          ': последнее ' +
          fmtDate(s.lastRefreshAt) +
          '.',
      );
      if (!action) action = 'Проверьте интернет и ключ; обновление повторится само.';
    } else {
      // IX08: refresh из будущего — не соблюдение интервала.
      if (status == null) status = 'warn';
      parts.push('Время последнего обновления в будущем — соблюдение интервала не доказано.');
    }
  } else {
    parts.push('Соблюдение интервала обновления не доказано.');
  }
  return { status, detail: parts.join(' '), action };
}
// 6+7. Приёмник отчётов и тумблер отправки: выкл = ноль сетевых
// попыток включая очередь; доставка — только ack id, 404 не зелёный
// (вердикт здоровья считает pr228, здесь — ack/очередь/тумблер).
function reportSection(s) {
  if (!isObj(s)) {
    return {
      status: null,
      detail: 'Отправка отчётов: состояние не передано — доставка не доказана.',
      action: '',
    };
  }
  // IF01-230: summary очереди (коррупция/потери/dirty) доходит до секции.
  s = snap(s, [
    'queued',
    'enabled',
    'lastAckId',
    'lastAckAt',
    'corruptOnLoad',
    'droppedOnLoad',
    'droppedEvicted',
    'dirty',
  ]);
  const queued = countOrNull(s.queued);
  const losses = [];
  if (s.corruptOnLoad === true)
    losses.push('Файл очереди отчётов повреждён при загрузке — часть отчётов потеряна.');
  for (const [v, label] of [
    [s.droppedOnLoad, 'при загрузке очереди'],
    [s.droppedEvicted, 'при переполнении очереди'],
  ]) {
    const n = countOrNull(v);
    if (n > 0) losses.push('Отчётов потеряно ' + label + ': отброшено ' + n + '.');
    else if (v != null && n == null)
      losses.push('Число отброшенных отчётов ' + label + ' неправдоподобно — потери не доказаны.');
  }
  if (s.dirty === true) losses.push('Очередь отчётов не сохранена на диск — возможна потеря.');
  // IF05-230: skip — только явный false без потерь; отсутствие enabled
  // не «выключено тумблером» и не прячет ack/очередь/потери.
  if (s.enabled === false && !losses.length) {
    return {
      status: 'skip',
      detail:
        'Отправка отчётов выключена тумблером: сетевых попыток нет, очередь не отправляется' +
        (queued != null ? ' (в очереди: ' + queued + ')' : '') +
        '.',
      action: 'Включите отправку отчётов в настройках, если хотите, чтобы отчёты доходили.',
    };
  }
  const parts = [
    s.enabled === true
      ? 'Отправка отчётов включена.'
      : s.enabled === false
        ? 'Отправка отчётов выключена тумблером, но очередь повреждена или теряла отчёты.'
        : 'Состояние тумблера отправки отчётов не доказано.',
  ];
  let status = losses.length || s.enabled !== true ? 'warn' : null;
  let action = losses.length
    ? 'Проверьте интернет и приёмник отчётов; потерянные отчёты не восстановить, новые уйдут сами.'
    : s.enabled !== true
      ? 'Проверьте настройку отправки отчётов в настройках.'
      : '';
  parts.push(...losses);
  const ackId =
    typeof s.lastAckId === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(s.lastAckId)
      ? s.lastAckId
      : null;
  // JH15-230: ack из будущего доставку не подтверждает.
  const ackFuture = isFutureAt(s.lastAckAt);
  const ackAt = ackFuture ? null : fmtDate(s.lastAckAt);
  if (ackFuture) {
    if (status == null) status = 'warn';
    parts.push('Время последнего ack в будущем — доставка не доказана.');
    if (!action) action = 'Проверьте системное время и интернет: отчёты уйдут сами.';
  } else if ((ackId || ackAt) && evidenceStale(s.lastAckAt)) {
    // LJ06-230: ack 2020 года — не свежая подтверждённая доставка.
    if (status == null) status = 'warn';
    parts.push(
      'Последний ack устарел или без даты' +
        (ackAt ? ' (' + ackAt + ')' : '') +
        ' — свежая доставка не доказана.',
    );
    if (!action) action = 'Проверьте интернет: отчёты уйдут сами, когда приёмник ответит.';
  } else if (s.lastAckId != null && s.lastAckId !== '' && !ackId) {
    // DH1406-IB09: мусорный ack id свежей датой не подтверждается.
    if (status == null) status = 'warn';
    parts.push('Идентификатор ack неправдоподобен — доставка не доказана.');
    if (!action) action = 'Проверьте интернет: отчёты уйдут сами, когда приёмник ответит.';
  } else if (ackId) {
    parts.push(
      'Последняя подтверждённая доставка: ack ' + ackId + (ackAt ? ' (' + ackAt + ')' : '') + '.',
    );
  } else if (ackAt) {
    parts.push('Доставка подтверждена приёмником (' + ackAt + '), ack id не сохранён.');
  } else if (s.lastAckAt != null) {
    // IX06: мусорный lastAckAt — не подтверждение доставки.
    parts.push('Время последнего ack неправдоподобно — доставка не доказана.');
  } else {
    parts.push('Подтверждённой доставки (ack) ещё не было — доставка не доказана.');
  }
  if (countAlarm(s.queued)) {
    status = 'warn';
    parts.push('В очереди ждут отправки: больше 1000000 — тревога очереди отчётов.');
    action = 'Проверьте интернет и приёмник отчётов: очередь не должна расти без предела.';
  } else if (queued != null && queued > 0) {
    if (status == null) status = 'warn';
    parts.push('В очереди ждут отправки: ' + queued + '.');
    if (!action) action = 'Проверьте интернет: очередь уйдёт сама, когда приёмник ответит.';
  } else if (queued === 0) parts.push('Очередь отчётов пуста.');
  else if (s.queued != null) {
    // LJ07-230: queued строкой ('7') не исчезает молча.
    if (status == null) status = 'warn';
    parts.push('Число отчётов в очереди неправдоподобно — очередь не доказана.');
    if (!action) action = 'Проверьте интернет: очередь уйдёт сама, когда приёмник ответит.';
  } else parts.push('Очередь отчётов: число в очереди не доказано.'); // IF07-230
  return { status, detail: parts.join(' '), action };
}
module.exports = {
  mergeVerdict,
  screenshotSection,
  integritySection,
  licenceSection,
  trialLicenceVerdict,
  dataSection,
  updateSection,
  reportSection,
  cleanSectionText: clean,
};
