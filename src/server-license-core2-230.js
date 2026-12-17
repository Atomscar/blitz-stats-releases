// server-license-core2-230.js — 2.3.0, распил server-license-v2.js
// (600 строк, существующее ядро 574 — запаса под ratchet ≤600 нет):
// экспорт/импорт резервной копии лицензии (.blitz-license, п.90)
// вынесены дословно, без изменения поведения; родитель
// реэкспортирует exportLicenseFile/importLicenseFile прежними (===).
// SENSITIVE в minify-stage.js, как родитель и первое ядро: токен
// лицензии не читаем в asar.
const AtomicWrite = require('./atomic-write.js'); // 2.2.7 (пакет 5а): экспорт лицензии пишется атомарно
const Core = require('./server-license-core.js');
const { PUBLIC_KEY_JWK, DAY_MS, daysLeftUntil, b64urlToBuffer, sanitizeServerTime } = Core;
const { hasDuplicateJsonKeys, verifyOfflineToken, tokenMatchesPc, isWeakFp } = Core;

// KZ15/KZ16: deps снимаем один раз в try — бросающий getter
// publicKeyJwk/fs/fingerprint даёт кодированный отказ, не throw наружу.
function snapshotDeps(deps) {
  try {
    if (!deps || typeof deps !== 'object') return null;
    return {
      fs: deps.fs,
      publicKeyJwk: deps.publicKeyJwk,
      fingerprint: deps.fingerprint,
      serverAnchorMs: deps.serverAnchorMs,
      licenseLastServerTime: deps.licenseLastServerTime,
    }; // П25CA-OG05
  } catch (_e) {
    return null;
  }
}

/** Экспорт резервной копии лицензии (.blitz-license, п.90). */
// П25CA-OG05: экспорт/импорт судятся тем же эффективным временем, что
// licenseState: max(локальные часы, серверный якорь из deps, подписанный
// iat токена). Отстающие часы ПК живой по якорю токен не убивают;
// просроченный по якорю/часам по-прежнему отказ, подпись не ослабевает.
function tokenEffectiveNowMs(deps, token) {
  let iat = 0;
  try {
    const payload = JSON.parse(b64urlToBuffer(String(token || '').split('.')[0]).toString('utf8'));
    // П28MH28 (MH03): iat в epoch-секундах — тот же момент, что в мс,
    // как в verifyOfflineToken (VY07), до всех сравнений.
    const iatMs =
      Number.isFinite(payload.iat) && payload.iat >= 1e9 && payload.iat < 1e11
        ? payload.iat * 1000
        : payload.iat;
    if (Number.isFinite(iatMs) && iatMs >= Date.UTC(2020, 0, 1) && iatMs <= Date.UTC(2100, 0, 1))
      iat = iatMs;
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    /* битый токен отклонит verifyOfflineToken */
  }
  // П26EL-VB06: якорь капится +12ч, как состояние лицензии (UB01):
  // отравленный якорь 2099 не убивает экспорт/импорт живой копии.
  const anchorCap = Date.now() + 12 * 60 * 60 * 1000;
  return Math.max(
    Date.now(),
    Math.min(sanitizeServerTime(deps && deps.serverAnchorMs) || 0, anchorCap),
    Math.min(sanitizeServerTime(deps && deps.licenseLastServerTime) || 0, anchorCap),
    // П28MH28 (MH02): подписанный iat сам себя не удостоверяет из
    // будущего: вклад iat капится локальными часами, скос +12ч даёт
    // только verifyOfflineToken один раз. Независимый серверный
    // якорь выше по-прежнему поднимает эффективное время (OG05).
    Math.min(iat, Date.now()),
  );
}
function exportLicenseFile(depsIn, filePath, _keyId, token) {
  const deps = snapshotDeps(depsIn);
  if (!deps) {
    return { ok: false, reason: 'bad_deps', message: 'Не удалось записать файл резервной копии.' };
  }
  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'no_token', message: 'Нет токена лицензии для экспорта.' };
  }
  // ПAN3-230: мусор вместо токена не экспортируем как «резервную копию»:
  // с ключом в deps — полная проверка подписи, без него — хотя бы форма
  // (payload-объект с exp/fingerprint и подпись Ed25519 64 байта).
  // DZ13: без ключа в deps проверяем встроенным PUBLIC_KEY_JWK, а не
  // формой — неподписанная подделка в резервную копию не пишется.
  const effNow = tokenEffectiveNowMs(deps, token); // П25CA-OG05
  const verified = verifyOfflineToken(token, deps.publicKeyJwk || PUBLIC_KEY_JWK, effNow);
  if (!verified.valid) {
    return { ok: false, reason: 'bad_token', message: 'Токен лицензии повреждён или просрочен.' };
  }
  // П25CE-OS08: слабый отпечаток текущего ПК — не «чужой ПК»:
  // компьютер временно не определён, честная причина и перезапуск.
  /* DH0126D17-ZLS10: экспорт без отпечатка отказывает той же причиной,
     что импорт: проверка «токен чужого ПК» не зависит от того, забыл
     ли вызывающий fingerprint. */
  if (isWeakFp(deps.fingerprint)) {
    return {
      ok: false,
      reason: 'weak_fingerprint',
      message:
        'Не удалось определить этот компьютер. Перезапустите приложение и повторите экспорт.',
    };
  }
  // KZ19: fingerprint задан, а токен выдан другому ПК — отказ уже при
  // экспорте, а не ложная «резервная копия», которую импорт отвергнет.
  if (!tokenMatchesPc(verified.payload, deps.fingerprint)) {
    return {
      ok: false,
      reason: 'bound_to_other_pc',
      message: 'Эта резервная копия выдана другому компьютеру.',
    };
  }
  if (!deps || !deps.fs || typeof deps.fs.writeFileSync !== 'function') {
    return {
      ok: false,
      reason: 'write_failed',
      message: 'Не удалось записать файл резервной копии.',
    };
  }
  // CJ17: keyId — из подписанного токена, не из аргумента вызывающего.
  let tokenKeyId = null;
  try {
    tokenKeyId = JSON.parse(b64urlToBuffer(token.split('.')[0]).toString('utf8')).keyId || null;
  } catch (e) {
    tokenKeyId = null;
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  const payload = {
    format: 'blitz-license-v1',
    app: 'Blitz Stats',
    // EU12-230: keyId tylko z tokenu, nigdy z argumentu callera (CJ17).
    keyId: typeof tokenKeyId === 'string' && tokenKeyId ? tokenKeyId : null,
    token: token || null, // подписанный офлайн-токен; сам ключ в файл НЕ пишется
    exportedAt: new Date(effNow).toISOString(), // П25CA-OG05: дата экспорта по эффективному времени
    note: 'Резервная копия лицензии. Сам ключ здесь НЕ хранится — при потере ключа запросите повторную отправку на email покупки (страница «Не пришёл ключ»).',
  };
  // ПАТ 2.2.8: stale tmp прежнего прерванного экспорта в папке
  // пользователя чистим точечно (только tmp этого файла, чужие
  // файлы не трогаем); новый экспорт его всё равно supersede'ит.
  try {
    AtomicWrite.pruneStaleTmpSync(deps.fs, filePath, { onlyOwn: true });
  } catch (e) {
    /* чистка tmp best-effort */ if (globalThis.__blitzNoteSwallowed)
      globalThis.__blitzNoteSwallowed(e);
  }
  // 2.2.7 (пакет 5а): атомарно (tmp+fsync+rename) — обрезанный файл
  // резервной лицензии при падении посреди записи невозможен.
  try {
    AtomicWrite.writeAtomicSync(deps.fs, filePath, JSON.stringify(payload, null, 2));
  } catch (_e) {
    return {
      ok: false,
      reason: 'write_failed',
      message: 'Не удалось записать файл резервной копии.',
    };
  }
  // П24BI-NB08: срок токена копии называется в результате; при близком
  // истечении — явное предупреждение обновить копию после онлайн-проверки.
  const tokenExpiresAt =
    verified.payload &&
    Number.isFinite(verified.payload.exp) &&
    verified.payload.exp >= Date.UTC(2020, 0, 1) &&
    verified.payload.exp <= Date.UTC(2100, 0, 1)
      ? verified.payload.exp
      : null; // ПDH1646D16-ZFH02 срок копии вне диапазона не обещается
  const expText = tokenExpiresAt
    ? new Date(tokenExpiresAt).toLocaleDateString('ru-RU') +
      ' в ' +
      new Date(tokenExpiresAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) // DH1529D16-ZET07 время, не только дата: срок в час не читается как конец дня
    : null; // П27FA-VQ06: локальная дата, как срок ключа
  const soon = tokenExpiresAt != null && tokenExpiresAt - effNow < 48 * 3600000;
  return {
    ok: true,
    filePath,
    tokenExpiresAt,
    warning: soon
      ? 'Токен в копии истекает ' +
        expText +
        ' — после онлайн-проверки лицензии сохраните копию заново.'
      : null,
    message: expText
      ? 'Резервная копия лицензии сохранена. Копия действует до ' +
        expText +
        ' (срок офлайн-токена).'
      : 'Резервная копия лицензии сохранена.',
  };
}

/** П30UL07: резервная копия тем же декодером, что пакет/настройки: UTF-8/16/32 по BOM и без BOM (ASCII-паттерн JSON), cp1251 при невалидном UTF-8. Строка от mock-fs — как есть. */
function decodeLicenseText(raw) {
  if (typeof raw === 'string') return raw.replace(/^\uFEFF+/, '');
  const b = raw instanceof Uint8Array ? raw : new Uint8Array(raw || []);
  const utf32 = (le, from) => {
    if ((b.length - from) % 4 !== 0) throw new Error('truncated utf-32');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let out = '';
    for (let i = from; i + 4 <= b.length; i += 4) {
      const cp = dv.getUint32(i, le);
      out +=
        cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\uFFFD';
    }
    return out;
  };
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xfe && b[2] === 0x00 && b[3] === 0x00)
    return utf32(true, 4);
  if (b.length >= 4 && b[0] === 0x00 && b[1] === 0x00 && b[2] === 0xfe && b[3] === 0xff)
    return utf32(false, 4);
  if (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)))
    return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be')
      .decode(b)
      .replace(/^\uFEFF+/, '');
  let le = 0,
    be = 0,
    le32 = 0,
    be32 = 0;
  const pr = (c) => c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127);
  for (let i = 0; i < Math.min(64, Math.floor(b.length / 2)); i++) {
    const x = b[2 * i],
      y = b[2 * i + 1];
    if (y === 0 && pr(x)) le++;
    if (x === 0 && pr(y)) be++;
  }
  for (let i = 0; i < Math.min(32, Math.floor(b.length / 4)); i++) {
    const a = b[4 * i],
      c = b[4 * i + 1],
      d = b[4 * i + 2],
      e = b[4 * i + 3];
    if (pr(a) && c === 0 && d === 0 && e === 0) le32++;
    if (a === 0 && c === 0 && d === 0 && pr(e)) be32++;
  }
  if (le32 >= 3 && le32 > be32) return utf32(true, 0);
  if (be32 >= 3 && be32 > le32) return utf32(false, 0);
  if (le >= 3 && le > be * 4) return new TextDecoder('utf-16le').decode(b);
  if (be >= 3 && be > le * 4) return new TextDecoder('utf-16be').decode(b);
  const noBomWB =
    b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b; // ПDH0559D16-WB05 UTF-8 BOM поверх cp1251-тела
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(noBomWB).replace(/^\uFEFF+/, '');
  } catch (_e) {
    let validZY = 0;
    let badZY = 0;
    for (let i = 0; i < noBomWB.length; ) {
      const c = noBomWB[i];
      if (c < 128) {
        i++;
        continue;
      }
      const lenZY =
        c >= 194 && c <= 223 ? 2 : c >= 224 && c <= 239 ? 3 : c >= 240 && c <= 244 ? 4 : 0;
      let okZY = lenZY > 0 && i + lenZY <= noBomWB.length;
      if (okZY) for (let j = 1; j < lenZY; j++) if ((noBomWB[i + j] & 192) !== 128) okZY = false;
      if (okZY) {
        validZY++;
        i += lenZY;
      } else {
        badZY++;
        i++;
      }
    }
    if (validZY >= 1 && badZY <= validZY)
      /* DH1859D16-ZGZ08 */
      throw new Error(
        'Файл импорта повреждён: битый UTF-8, а не windows-1251 — пересохраните файл в UTF-8.',
      );
    return new TextDecoder('windows-1251').decode(
      noBomWB,
    ); /* ПDH0929D16-ZY07 sweep декодера лицензии */
  }
}
/** Импорт .blitz-license: возвращает токен (проверяется при запуске). */
function importLicenseFile(depsIn, filePath) {
  const deps = snapshotDeps(depsIn);
  if (!deps || !deps.fs) {
    return { ok: false, reason: 'bad_file', message: 'Не удалось прочитать файл резервной копии.' };
  }
  let data;
  try {
    // CJ18: лимит размера до чтения/парсинга.
    const st = deps.fs.statSync(filePath);
    // KZ17: не-обычный файл (FIFO/устройство) — отказ ДО чтения:
    // readFileSync на настоящем FIFO блокирует навсегда.
    if (
      !st ||
      (typeof st.isFile === 'function' && !st.isFile()) ||
      !Number.isFinite(st.size) ||
      st.size > 65536
    ) {
      return { ok: false, reason: 'bad_file', message: 'Файл резервной копии слишком большой.' };
    }
    // П30UL07 + KZ18: копия пересохранённая Блокнотом (UTF-16 «Unicode» и др.) — та же лицензия, общий декодер импорта.
    const text = decodeLicenseText(deps.fs.readFileSync(filePath));
    // ПJL-230 (JL13): дубли JSON-ключей — не last-wins импорт.
    if (typeof text !== 'string' || text.length > 65536 || hasDuplicateJsonKeys(text)) {
      // KA30-230: фактический размер, не stat
      return {
        ok: false,
        reason: 'bad_file',
        message: 'Не удалось прочитать файл резервной копии.',
      };
    }
    data = JSON.parse(text);
  } catch (_e) {
    return { ok: false, reason: 'bad_file', message: 'Не удалось прочитать файл резервной копии.' };
  }
  const effNow = tokenEffectiveNowMs(deps, data && data.token); // П25CA-OG05
  if (
    !data ||
    typeof data !== 'object' ||
    /* DH0126D17-ZLS09: поля файла копии — allowlist формата v1: лишние
       key/email в импортируемой копии отклоняются, штатная цела. */
    Object.keys(data).some(
      (k) => !['format', 'app', 'keyId', 'token', 'exportedAt', 'note'].includes(k),
    ) ||
    data.format !== 'blitz-license-v1' ||
    (data.app !== undefined && data.app !== 'Blitz Stats') ||
    (data.exportedAt !== undefined &&
      // GX23-230: exportedAt — только ISO-строка; число 0 Date.parse
      // молча превращал в год 2000 и импорт проходил.
      (typeof data.exportedAt !== 'string' ||
        // KO07a-230: строгая ISO-форма, не locale-дата Date.parse.
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/ /* П29QL29-QL08 время и зона обязательны */
          .test(data.exportedAt) ||
        // ПMC7-230: календарь без переката (31.02 не 03.03) и время
        // в границах, как validCheckedAt в diagnostics-core4.
        !(() => {
          const m =
            /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/.exec(
              data.exportedAt,
            );
          if (!m) return false;
          const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
          return (
            d.getUTCFullYear() === +m[1] &&
            d.getUTCMonth() === +m[2] - 1 &&
            d.getUTCDate() === +m[3] &&
            (m[4] == null || (+m[4] <= 23 && +m[5] <= 59 && (m[6] == null || +m[6] <= 59))) &&
            !(
              m[7] &&
              m[7] !== 'Z' &&
              (+m[7].slice(-2) > 59 ||
                +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720))
            ) // П28KY28-LB класс: exportedAt бэкапа только с зоной -12:00..+14:00
          );
        })() ||
        !Number.isFinite(Date.parse(data.exportedAt)) ||
        Date.parse(data.exportedAt) < Date.UTC(2020, 0, 1) ||
        // GC24-230: экспорт из далёкого будущего — подделка/битые часы.
        Date.parse(data.exportedAt) > effNow + DAY_MS)) || // П25CA-OG05
    !data.token ||
    typeof data.token !== 'string' ||
    data.token.length > 8192
  ) {
    return {
      ok: false,
      reason: 'bad_file',
      message: 'Это не файл резервной копии лицензии Blitz Stats.',
    };
  }
  const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK, effNow); // П25CA-OG05
  if (!v.valid)
    return { ok: false, reason: v.reason, message: 'Токен в файле повреждён или просрочен.' };
  // П25CE-OS08: слабый отпечаток — weak_fingerprint с подсказкой
  // перезапуска, а не bound_to_other_pc про чужую копию.
  if (isWeakFp(deps.fingerprint)) {
    return {
      ok: false,
      reason: 'weak_fingerprint',
      message: 'Не удалось определить этот компьютер. Перезапустите приложение и повторите импорт.',
    };
  }
  // Токен — не bearer: импорт только на тот ПК, которому выдан (deps.fingerprint).
  if (!tokenMatchesPc(v.payload, deps.fingerprint)) {
    return {
      ok: false,
      reason: 'bound_to_other_pc',
      message: 'Эта резервная копия выдана другому компьютеру.',
    };
  }
  const keyExpiresAt =
    v.payload.expiresAt !== undefined && v.payload.expiresAt !== null ? v.payload.expiresAt : null;
  // ПЛИЦ2-230: импорт истёкшего ключа — не ok, токен не сохраняем.
  if (keyExpiresAt !== null && effNow > keyExpiresAt) {
    return {
      ok: false,
      reason: 'expired',
      message: 'Срок действия ключа из резервной копии истёк.',
    };
  }
  return {
    ok: true,
    token: data.token,
    // ПAN3-230: keyId — из подписанного токена, не из поля файла.
    keyId: v.payload.keyId || null,
    plan: v.payload.plan,
    // KO07b-230: expiresAt — срок КЛЮЧА; exp офлайн-токена — отдельно.
    expiresAt: keyExpiresAt,
    tokenExpiresAt: v.payload.exp,
    keyExpiresAt,
    daysLeft: daysLeftUntil(keyExpiresAt, effNow),
  };
}

module.exports = { exportLicenseFile, importLicenseFile };
