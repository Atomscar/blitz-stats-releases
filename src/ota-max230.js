// ota-max230.js — 2.3.0 «OTA на максимуме» (приказ владельца
// 13.12.2026: каждая подсистема на максимум, OTA — пример).
// Чистый модуль без Electron и сети: решения OTA, которые раньше
// жили размазанными по main.js или не существовали вовсе:
//  - allowlist хоста установщика (полная загрузка гейтится так же,
//    как дельта и ручная ссылка: чужой хост из канала — отказ);
//  - строгая проверка подписи канала Ed25519 (подмена latest.yml,
//    чужая пара ключей, мусор после base64 — всё отказ, fail closed);
//  - честная семантика stagingPercentage: вне 0..100 / дробный /
//    мусор — invalid (ошибка канала), а не молчаливое «всем»
//    (electron-updater при NaN) или «никому» (при отрицательном);
//  - явное сообщение fallback дельты на полную загрузку с причиной
//    (не молча и не только в лог);
//  - честный прогресс: процент зажат в 0..100, NaN — null;
//  - фазы событий autoUpdater: update-available только в check,
//    progress/downloaded только в download (зомби-событие
//    тайм-аутнувшей проверки не переписывает состояние загрузки);
//  - гейт кнопки «Обновить»: нажатие до конца проверки ждёт её,
//    а не падает «Please check update first»;
//  - ремонт после неудачной установки и матрица старого store.
// Канал (latest.yml) этим модулем НЕ переключается: переключение —
// последним шагом релиза, после зелёного дыма и проверки на ПК.

const crypto = require('node:crypto');
const {
  isAllowedChannelDownloadUrl,
  channelAssetMatchesVersion,
  stagedRolloutMessage,
  clampProgressPercent,
  sanitizeReason,
  deltaFallbackMessage,
  otaEventAccept,
  downloadGateDecision,
  repairDecision,
  oldStoreUpdateDecision,
  installerLaunchArgs,
  otaPlatformGate,
  compareVersions,
  signedChannelMismatch,
} = require('./ota-decisions230.js');
// 2.3.1: arg-preserving fallback запуска установщика (PowerShell
// Start-Process -Verb RunAs) — отдельный маленький модуль, потому что
// ota-decisions230.js уже за лимитом 600 строк.
const {
  buildPowerShellInstallerLaunch,
  classifyPowerShellInstallerLaunch,
} = require('./ota-launch231.js');
// AT03b-230: детерминированные ошибки (404/403/sha512/подпись/staging)
// не повторяются; повторяются сеть/таймаут/408/429/5xx.
function downloadErrorRetryable(error) {
  let probe = '';
  try {
    const code = typeof error?.code === 'string' ? error.code : '';
    // П23BO-FV03: статус — из структурированных полей, числовая
    // строка тоже статус; голые числа в message («403 bytes») — нет.
    const rawStatus = error?.statusCode ?? error?.status ?? error?.code;
    const httpCodeMatch =
      typeof code === 'string' ? code.trim().match(/^HTTP_ERROR_(\d{3})$/) : null;
    const status =
      typeof rawStatus === 'number' && Number.isInteger(rawStatus)
        ? rawStatus
        : typeof rawStatus === 'string' && /^\d{3}$/.test(rawStatus.trim())
          ? Number(rawStatus.trim())
          : httpCodeMatch
            ? Number(httpCodeMatch[1]) // ПDH0626D16-XE06 HTTP_ERROR_<статус> — структурированный статус
            : null;
    probe = [code, status != null ? 'HTTP ' + status : '', String(error?.message || error || '')]
      .filter(Boolean)
      .join(' ');
  } catch (_e) {
    probe = '';
  }
  // П24AT-LH10: структурированный HTTP-статус старше слов сообщения:
  // 503 со словом signature в тексте — транзиентная авария, повтор есть.
  const structuredStatus = (() => {
    try {
      const raw = error?.statusCode ?? error?.status ?? error?.code;
      if (typeof raw === 'number' && Number.isInteger(raw)) return raw;
      if (typeof raw === 'string' && /^\d{3}$/.test(raw.trim())) return Number(raw.trim());
      const hm =
        typeof error?.code === 'string' ? error.code.trim().match(/^HTTP_ERROR_(\d{3})$/) : null;
      if (hm) return Number(hm[1]); // ПDH0626D16-XE06
      const mm = String(error?.message || error || '').match(/\bHTTP_ERROR_(\d{3})\b/);
      if (mm) return Number(mm[1]);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      /* статус не читается — решает текст ниже */
    }
    return null;
  })();
  const structuredCodeYD = (() => {
    try {
      return typeof error?.code === 'string' ? error.code.trim().toUpperCase() : '';
    } catch (_e) {
      return '';
    }
  })(); // ПDH0759D16-YD07 + ПDH2254D16-ZKA07 бросающий геттер code не роняет сырым throw
  /* DH1144D16-ZBX04: конфликт структурированных сигналов — терминальный старше транзиентного: ERR_UPDATER_* при 503 и HTTP 404 при ECONNRESET не повторяются; слова сообщения по-прежнему младше обоих. */
  if (/^ERR_UPDATER_[A-Z_]+$/.test(structuredCodeYD)) return false;
  for (const rawSt of [
    (() => {
      try {
        return error?.statusCode;
      } catch (_e) {
        return null;
      }
    })(),
    (() => {
      try {
        return error?.status;
      } catch (_e) {
        return null;
      }
    })(),
    (() => {
      try {
        return error?.code;
      } catch (_e) {
        return null;
      }
    })(),
  ]) {
    // ПDH2254D16-ZKA07
    const stZBX =
      typeof rawSt === 'number' && Number.isInteger(rawSt)
        ? rawSt
        : typeof rawSt === 'string' && /^\d{3}$/.test(rawSt.trim())
          ? Number(rawSt.trim())
          : typeof rawSt === 'string' && /^HTTP_ERROR_(\d{3})$/i.test(rawSt.trim())
            ? Number(rawSt.trim().slice(-3))
            : null;
    if (stZBX != null && stZBX >= 100 && stZBX < 400)
      return false; /* DH0026D17-ZKZ08 редирект детерминирован; П31ZLK02 1xx/2xx — успех/инфо, названные ошибкой, повтор не лечит */
    if (
      stZBX != null &&
      stZBX >= 400 &&
      stZBX < 500 &&
      stZBX !== 408 &&
      stZBX !== 425 &&
      stZBX !== 429
    )
      return false;
  }
  if (
    [
      'ECONNRESET',
      'ETIMEDOUT',
      'ECONNREFUSED',
      'ECONNABORTED',
      'EAI_AGAIN',
      'ENOTFOUND',
      'EPIPE',
      'ENETUNREACH',
      'EHOSTUNREACH',
      'ERR_NETWORK',
      'ERR_INTERNET_DISCONNECTED',
      'ERR_CONNECTION_RESET',
      'ERR_CONNECTION_CLOSED',
      'ERR_TIMED_OUT',
      'UND_ERR_CONNECT_TIMEOUT',
      'UND_ERR_SOCKET',
    ].includes(structuredCodeYD)
  )
    return true; // ПDH0759D16-YD07 ENOSPC/signature в тексте сетевой код не отменяют
  // П26DZ-TR08: локальные детерминированные ошибки старше статуса
  // (полный диск/битый сертификат повтор не лечит); слова про подпись
  // ниже по-прежнему младше статуса (П24AT-LH10).
  if (
    /\bENOSPC\b|\bEDQUOT\b|\bENOTDIR\b|\bEACCES\b|\bEPERM\b|\bEROFS\b|\bELOOP\b|\bEISDIR\b|\bENAMETOOLONG\b|\bEFBIG\b|\bEINVAL\b|\bENOTEMPTY\b|\bEEXIST\b|ERR_TOO_MANY_REDIRECTS|ERR_INVALID_URL|ERR_FILE_NOT_FOUND|ERR_ACCESS_DENIED|ERR_UNSAFE_REDIRECT|ERR_BLOCKED_BY_CLIENT|ERR_UNKNOWN_URL_SCHEME|ERR_UNSAFE_PORT|ERR_INVALID_ARGUMENT|ERR_METHOD_NOT_SUPPORTED|ERR_CERT|CERT_[A-Z_]+|UNABLE_TO_VERIFY|DEPTH_ZERO_SELF_SIGNED|SELF_SIGNED_CERT|ERR_TLS|ERR_SSL|certificate has expired|unable to verify the first certificate|unable to get local issuer certificate|does not match certificate'?s altnames|hostname.*altnames|self signed certificate|self-signed certificate|certificate.*(?:expired|revoked|invalid)|no space left|not enough space|disk (?:is )?full|quota exceeded|too many redirects|not a directory|не хватает места|нет места на диске|диск заполнен/i.test(
      probe,
    )
  ) {
    return false;
  }
  if (structuredStatus != null && structuredStatus >= 100 && structuredStatus < 400)
    return false; /* DH0026D17-ZKZ08; П31ZLK02 HTTP_ERROR_2xx в тексте — тот же детерминированный статус */
  if (structuredStatus != null && structuredStatus >= 400)
    return (
      structuredStatus === 408 ||
      structuredStatus === 425 || // П24AT-LH09: Too Early — сервер просит повторить позже
      structuredStatus === 429 ||
      structuredStatus >= 500
    );
  // П24AZ-MA10: текстовый HTTP-статус старше слов сообщения, как
  // структурированный: «HTTP 503 signature…» — транзиентная авария.
  const textStatus = probe.match(
    /(?:HTTP(?:\/\d+(?:\.\d+)?)?|status(?:\s+code)?)\s*[:=]?\s*(\d{3})(?!\d)/i,
  ); // П27HL-YI12: HTTP/1.1 404 — тот же терминальный статус
  if (textStatus && Number(textStatus[1]) >= 100 && Number(textStatus[1]) < 400)
    return false; /* DH0026D17-ZKZ08; П31ZLK02 текстовый HTTP 2xx не повторяется */
  if (textStatus && Number(textStatus[1]) >= 400) {
    const ts = Number(textStatus[1]);
    return ts === 408 || ts === 425 || ts === 429 || ts >= 500;
  }
  const phraseStatusZIF =
    probe.match(
      /\b(400\s+Bad Request|401\s+Unauthorized|403\s+Forbidden|404\s+Not Found|405\s+Method Not Allowed|406\s+Not Acceptable|407\s+Proxy Authentication Required|408\s+Request Timeout|409\s+Conflict|410\s+Gone|411\s+Length Required|412\s+Precondition Failed|413\s+(?:Payload Too Large|Request Entity Too Large)|414\s+(?:URI Too Long|Request-URI Too Long)|415\s+Unsupported Media Type|416\s+(?:Range Not Satisfiable|Requested Range Not Satisfiable)|417\s+Expectation Failed|418\s+I'm a teapot|421\s+Misdirected Request|422\s+Unprocessable (?:Entity|Content)|423\s+Locked|424\s+Failed Dependency|425\s+Too Early|426\s+Upgrade Required|428\s+Precondition Required|429\s+Too Many Requests|431\s+Request Header Fields Too Large|451\s+Unavailable For Legal Reasons|500\s+Internal Server Error|502\s+Bad Gateway|503\s+Service Unavailable|504\s+Gateway Timeout)\b/i,
    ) ||
    probe.match(
      /\(([45]\d\d)\)\s*[.!]?\s*$/,
    ); /* DH2019D16-ZIF01 голая статусная фраза/код в скобках в конце — тот же статус, голые байты нет */
  if (phraseStatusZIF) {
    const ps = Number(phraseStatusZIF[1].slice(0, 3));
    return ps === 408 || ps === 425 || ps === 429 || ps >= 500;
  }
  // П28LK28-LN04: структурированные коды electron-updater
  // (ERR_UPDATER_*: канал/ассет не найден, версия/данные канала
  // невалидны, нет checksum, подпись, провайдер не поддержан) —
  // детерминированные, повтор их не лечит. Сетевые ошибки updater
  // таких кодов не носят. Структурированный/текстовый HTTP-статус
  // выше по-прежнему старше (П24AT-LH10).
  if (/\bERR_UPDATER_[A-Z_]+\b/.test(probe)) return false;
  if (
    /sha512|checksum|целостн|подпис|signature|stagingPercentage|вне GitHub-канала|без адреса установщика|не совпал.*канал/i.test(
      probe,
    )
  ) {
    return false;
  }
  // DH1009-EM02: терминальные 4xx (кроме 408/429) не повторяются —
  // удалённый ассет (410) и плохой запрос (400/422) повтором не лечатся.
  // DH1459-IX05: детерминированные локальные/сертификатные ошибки
  // повтором не лечатся (полный диск, права, битый сертификат).
  const statusMatch = probe.match(
    /(?:HTTP(?:\/\d+(?:\.\d+)?)?|status(?:\s+code)?)\s*[:=]?\s*(\d{3})(?!\d)/i,
  ); // П27HL-YI12
  const statusCode = statusMatch ? Number(statusMatch[1]) : null;
  if (statusCode != null && statusCode >= 100 && statusCode < 400)
    return false; /* DH0026D17-ZKZ08; П31ZLK02 */
  if (statusCode != null && statusCode >= 400 && statusCode < 500)
    return statusCode === 408 || statusCode === 425 || statusCode === 429; // П24AT-LH09
  const msgRawZFG = (() => {
    try {
      return error?.message;
    } catch (_e) {
      return null;
    }
  })();
  return (
    structuredCodeYD !== '' ||
    structuredStatus != null ||
    (typeof msgRawZFG === 'string' && msgRawZFG.trim() !== '') ||
    (typeof error === 'string' && error.trim() !== '')
  ); // ПDH1646D16-ZFG04 пустая неизвестная ошибка не повторяется
}

// ---------- Подпись канала Ed25519 ----------
// Формат .sig — одна строка base64 + перевод строки (tools/
// sign-latest-yml.js). Строго: после trim только канонический
// base64 ровно 64 байт подписи. Buffer.from(..., 'base64') молча
// игнорирует мусор после подписи — такой файл каналом не является.
function verifyChannelSignatureText(text, signatureB64, publicKeyPem) {
  if (!publicKeyPem) return { ok: false, reason: 'no-key' };
  // IX26: пустой/отсутствующий yml — отказ, не подпись пустоты.
  if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'empty-text' };
  const sigText = typeof signatureB64 === 'string' ? signatureB64.trim() : '';
  if (!sigText) return { ok: false, reason: 'empty-signature' };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(sigText) || sigText.length % 4 !== 0) {
    return { ok: false, reason: 'bad-signature-format' };
  }
  let signature;
  try {
    signature = Buffer.from(sigText, 'base64');
  } catch (_e) {
    return { ok: false, reason: 'bad-signature-format' };
  }
  if (signature.length !== 64 || signature.toString('base64') !== sigText) {
    return { ok: false, reason: 'bad-signature-format' };
  }
  try {
    const key =
      publicKeyPem instanceof crypto.KeyObject && publicKeyPem.type === 'public'
        ? publicKeyPem
        : crypto.createPublicKey(
            publicKeyPem,
          ); /* DH2246D16-ZJZ04 публичный KeyObject — та же форма ключа, что PEM */
    // KZ08: подпись канала — только Ed25519; RSA-512 тоже 64 байта,
    // но факторизуем и контрактом канала не является.
    if (key.asymmetricKeyType !== 'ed25519') return { ok: false, reason: 'bad-key-type' };
    const ok = crypto.verify(null, Buffer.from(text, 'utf8'), key, signature);
    return { ok, reason: ok ? null : 'bad-signature' };
  } catch (e) {
    return { ok: false, reason: 'verify-error', message: String(e?.message ? e.message : e) };
  }
}

// ---------- stagingPercentage: честная семантика ----------
// Валиден только целый процент 0..100; всё остальное — invalid:
// проверка честно падает, «у вас последняя версия» не говорится.
const decodeYamlQuotedZKZ = (v /* DH0026D17-ZKZ01 YAML-escape значения, как js-yaml */) =>
  v.length >= 2 && v[0] === '"' && v.endsWith('"')
    ? v
        .slice(1, -1)
        .replace(/\\(U[0-9a-fA-F]{8}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_a, esc) => {
          if (esc[0] === 'U' || esc[0] === 'u' || esc[0] === 'x') {
            const cp = Number.parseInt(esc.slice(1), 16);
            return cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
              ? String.fromCodePoint(cp)
              : '\uFFFD';
          }
          return (
            {
              n: '\n',
              t: '\t',
              r: '\r',
              0: '\0',
              _: '\u00a0',
              N: '\u0085',
              a: '\x07',
              b: '\b',
              f: '\f',
              v: '\x0b',
              e: '\x1b',
              ' ': ' ',
            }[esc] ?? esc
          );
        })
    : v.length >= 2 && v[0] === "'" && v.endsWith("'")
      ? v.slice(1, -1).replace(/''/g, "'")
      : v;
function classifyStagingPercentage(raw) {
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) {
    return { kind: 'absent', pct: null, message: '' };
  }
  let pct = null;
  if (typeof raw === 'number') pct = raw;
  else if (typeof raw === 'string') {
    // П23BO-FV08: валидные YAML-формы — anchor (&a 50), тег (!!int 50),
    // hex/octal/binary читает и js-yaml. DH1719-LP05: underscore-формы
    // (1_00) у js-yaml — строки, не числа; '50.' — число 50.
    let v = raw.trim();
    for (let i = 0; i < 3; i++) {
      // П24AZ-MA09: тег !!str делает значение строкой, кастомный !foo
      // js-yaml отвергает — числом остаётся только !!int/!!float.
      const tag = v.match(/^(!{1,2}[A-Za-z][A-Za-z0-9_-]*)\s+/);
      if (tag && tag[1] !== '!!int' && tag[1] !== '!!float') {
        v = '';
        break;
      }
      const stripped = v.replace(/^(?:&[A-Za-z0-9_-]+|!!(?:int|float))\s+/, '');
      if (stripped === v) break;
      v = stripped.trim();
    }
    // П28ND28-ND01: !!int "50" / !!float '50.0' js-yaml читает числом —
    // кавычки после тега/якоря снимаются, как в парсере дельты и на сайте.
    v = decodeYamlQuotedZKZ(v).trim(); /* DH0026D17-ZKZ01 */
    if (/^[+-]?\d+$/.test(v)) pct = Number(v);
    // П24AT-LH08 + DH1719-LP05: паритет с js-yaml electron-updater —
    // 1e2, 50.0 и 50. это числа 100 и 50; целый результат валиден,
    // 50.5 отсечёт проверка ниже, underscore-формы не числа.
    else if (
      /^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) ||
      /^[+-]?\d+[eE][+-]?\d+$/.test(v)
    )
      pct = Number(v);
    else if (/^[+-]?0x[0-9a-fA-F]+$/.test(v)) pct = Number.parseInt(v, 16);
    else if (/^[+-]?0o[0-7]+$/.test(v))
      pct =
        Number.parseInt(v.slice(v[0] === '+' || v[0] === '-' ? 3 : 2), 8) * (v[0] === '-' ? -1 : 1);
    else if (/^[+-]?0b[01]+$/.test(v))
      pct =
        Number.parseInt(v.slice(v[0] === '+' || v[0] === '-' ? 3 : 2), 2) * (v[0] === '-' ? -1 : 1);
  }
  if (pct == null || !Number.isInteger(pct) || pct < 0 || pct > 100) {
    return {
      kind: 'invalid',
      pct: null,
      message:
        'В канале обновлений некорректный stagingPercentage (' +
        // KZ03-230: чужой toString не зовём.
        (typeof raw === 'string' || typeof raw === 'number'
          ? String(raw).slice(0, 40)
          : typeof raw) +
        ') — нужен целый процент от 0 до 100. Обновление остановлено, обратитесь к разработчику.',
    };
  }
  return { kind: 'valid', pct, message: '' };
}

// stagingPercentage из текста подписанного yml: только top-level
// ключ, дубль ключа — invalid (YAML-дубль не должен молча решать,
// кому уйдёт обновление), вложенный под чужим ключом — не считается.
function stagingFromYmlText(text) {
  const lines = String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/);
  let found = null;
  let duplicates = 0;
  // DH1459-IX04: YAML-anchor скаляры (x: &a 0) для alias
  // stagingPercentage: *a — паритет парсера дельты.
  // DH0206D17-ZLY01: переопределение anchor — alias видит последнее
  // определение перед собой (семантика js-yaml), а не первое в документе:
  // реестр хранит все определения, разрешение — по позиции alias.
  const anchors = new Map();
  const noteAnchorZLY = (map, name, entry) => {
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(entry);
  };
  const anchorAtZLY = (map, name, atLine, atPos) => {
    const list = map.get(name) || [];
    let found = null;
    for (const e of list) {
      if (atPos != null ? e.pos != null && e.pos < atPos : atLine == null || e.line <= atLine)
        found = e;
    }
    return found;
  };
  lines.forEach((l, idx) => {
    const am = l.match(/^\s*[^#\n]*?:\s+&([A-Za-z0-9_-]+)\s+(\S.*?)\s*$/);
    // П24AZ-MA09: комментарий после значения anchor — не часть значения;
    // строка определения запоминается: alias до anchor js-yaml отвергает.
    if (am)
      noteAnchorZLY(anchors, am[1], {
        value: am[2].replace(/\s+#.*$/, '').trim(),
        line: idx,
      });
  });
  /* DH1906D16-ZHD01 merge/explicit staging разрешается как js-yaml и
     delta-парсер: явный ключ важнее merge, в merge-списке первый
     источник со staging побеждает, неизвестный alias — invalid. */
  let mergedValue = null;
  let mergeSeen = false;
  let mergeBad = false;
  const mapAnchors = new Map();
  const stagingInFlowMap = (text, atLine, atPos) => {
    const entries = flowStaging(text);
    const explicit = entries.filter((e) => e.kind === 'value');
    if (explicit.length > 1) return { bad: true };
    if (explicit.length === 1) return { value: explicit[0].value };
    for (const e of entries) {
      const r = resolveMergeValue(e.value, atLine == null ? null : atLine, 1, atPos);
      if (r.bad) return r;
      if (r.value != null) return r;
    }
    return { value: null };
  };
  const splitFlowItems = (text) => {
    const items = [];
    let depth = 0;
    let quote = null;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === quote && text[i - 1] !== '\\') quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') depth--;
      else if (ch === ',' && depth === 0) {
        items.push(text.slice(start, i));
        start = i + 1;
      }
    }
    items.push(text.slice(start));
    return items.map((x) => x.trim()).filter(Boolean);
  };
  const resolveMergeValue = (rawValue, atLine, depth, atPos) => {
    if ((depth || 0) > 4) return { bad: true };
    const value = String(rawValue == null ? '' : rawValue)
      .trim()
      .replace(/\s+#.*$/, '')
      .trim();
    if (!value) return { bad: true };
    if (value.startsWith('[') && value.endsWith(']')) {
      let foundMerge = null;
      for (const item of splitFlowItems(value.slice(1, -1))) {
        const r = resolveMergeValue(item, atLine, (depth || 0) + 1, atPos);
        if (r.bad) return r;
        if (foundMerge == null && r.value != null) foundMerge = r.value;
      }
      return { value: foundMerge };
    }
    if (value.startsWith('{') && value.endsWith('}')) return stagingInFlowMap(value, atLine, atPos);
    const alias = value.match(/^\*([A-Za-z0-9_-]+)$/);
    if (alias) {
      const anchor = anchorAtZLY(mapAnchors, alias[1], atLine, atPos); // ZLY02
      if (!anchor || anchor.bad) return { bad: true };
      return { value: anchor.value };
    }
    return { bad: true };
  };
  const noteMerge = (rawValue, atLine, atPos) => {
    mergeSeen = true;
    const r = resolveMergeValue(rawValue, atLine, 0, atPos);
    if (r.bad) mergeBad = true;
    else if (mergedValue == null && r.value != null) mergedValue = r.value;
  };
  const noteValue = (rawValue, atLine) => {
    duplicates++;
    let value = String(rawValue == null ? '' : rawValue).trim();
    // Комментарий вне кавычек; '#' внутри кавычек значение не режет
    // на этапе поиска комментария (IX28).
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (ch === "'" && !inDouble) inSingle = !inSingle;
      else if (ch === '"' && !inSingle) inDouble = !inDouble;
      else if (ch === '#' && !inSingle && !inDouble && i > 0 && /\s/.test(value[i - 1])) {
        value = value.slice(0, i).trim();
        break;
      }
    }
    if (
      value.length >= 2 &&
      ((value[0] === "'" && value[value.length - 1] === "'") ||
        (value[0] === '"' && value[value.length - 1] === '"'))
    ) {
      value =
        decodeYamlQuotedZKZ(
          value,
        ).trim(); /* DH0026D17-ZKZ01 escape значения декодируется, как js-yaml */
    }
    const alias = value.match(/^\*([A-Za-z0-9_-]+)$/);
    if (alias) {
      const anchor = anchorAtZLY(anchors, alias[1], atLine, null); // ZLY01
      // П24AZ-MA09: alias раньше определения anchor — битый канал (invalid
      // через пустое значение), а не разрешение предсканом.
      value = anchor ? anchor.value : '';
      value = decodeYamlQuotedZKZ(String(value).trim()).trim(); /* DH0026D17-ZKZ01 */
    }
    found = value;
  };
  // DH1719-LP04: паритет с js-yaml — таб в отступе и второй документ
  // ('---' не в начале, содержимое после '...') js-yaml отвергает:
  // гейт fail-closed invalid, а не absent/valid по второму документу.
  const nbspStagingZJZ =
    /(?:^|[{,])[ \t]*(?:(?:!!?\S+|&\S+)[ \t]+){0,2}['"]?stagingPercentage['"]?(?:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+:|[ \t]*:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]|[ \t]*:[ \t]+(?:!!?\S+|&\S+)[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF])|^[ \t]*[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+['"]?stagingPercentage|^[ \t]*\?(?:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+|[ \t]+(?:!!?\S+|&\S+)[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+)['"]?stagingPercentage|(?:^|[{,])[ \t]*<<(?:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+:|[ \t]*:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF])|^[ \t]*\"[^\"]*staging[^\"]*\"[ \t]*:[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]/m.test(
      lines.join('\n'),
    ); /* DH2246D16-ZJZ05 NBSP/юникод-пробел разделителем staging — не YAML-пробел js-yaml, invalid как таб */
  const badDoc = (() => {
    let seenContent = false;
    let ended = false;
    // П28LK28-LN03: директивы YAML (%YAML/%TAG/…) до '---' — валидный
    // документ js-yaml, а не «некорректный»; директива без '---' следом
    // или после содержимого — битый документ, как у js-yaml.
    // DH0206D17-ZLY03/ZLY04: хвост после '...' на той же строке и битые
    // директивы (%YAML 9.9, дубль %YAML/%TAG handle, лишние аргументы)
    // js-yaml отвергает целиком — гейт не доверяет такому каналу.
    let pendingDirective = false;
    let seenYamlDirective = false;
    const tagHandles = new Set();
    let minInd = Infinity;
    for (const l of lines) {
      const t0 = l.trim();
      if (!t0 || /^\s*#/.test(l) || /^%/.test(t0) || /^(?:---|\.\.\.)(?:\s|$)/.test(t0)) continue;
      minInd = Math.min(minInd, l.match(/^[ ]*/)[0].length);
    }
    if (!Number.isFinite(minInd)) minInd = 0;
    for (const l of lines) {
      if (!l.trim() || /^\s*#/.test(l)) continue;
      if (/^[ ]*\t/.test(l)) return true;
      const tr = l.trim();
      if (ended) return true;
      if (/^%/.test(tr)) {
        if (seenContent || /^[ \t]/.test(l)) return true;
        const dm = tr.match(/^%([^\s]+)(?:[ \t]+(.*))?$/);
        if (!dm) return true;
        const args = (dm[2] || '')
          .replace(/[ \t]+#.*$/, '')
          .trim()
          .split(/[ \t]+/)
          .filter(Boolean);
        if (dm[1] === 'YAML') {
          if (seenYamlDirective || args.length !== 1 || !/^1\.\d+$/.test(args[0])) return true;
          seenYamlDirective = true;
        } else if (dm[1] === 'TAG') {
          if (
            args.length !== 2 ||
            !/^!(?:[A-Za-z0-9_-]+!)?$/.test(args[0]) ||
            tagHandles.has(args[0])
          )
            return true;
          tagHandles.add(args[0]);
        }
        pendingDirective = true;
        continue;
      }
      if (/^---(?:\s|$)/.test(tr)) {
        if (seenContent) return true;
        pendingDirective = false;
        seenContent = true;
        continue;
      }
      if (pendingDirective) return true;
      if (/^\.\.\./.test(tr) && l.match(/^[ ]*/)[0].length <= minInd) {
        if (!/^\.\.\.(?:[ \t]+#.*)?[ \t]*$/.test(tr)) return true; // ZLY03
        ended = true;
        continue;
      }
      seenContent = true;
    }
    return false;
  })();
  if (badDoc || nbspStagingZJZ)
    /* DH2246D16-ZJZ05 */
    return {
      kind: 'invalid',
      pct: null,
      message:
        'В канале обновлений документ YAML задан некорректно (отступ табом или несколько документов) — обновление остановлено, обратитесь к разработчику.',
    };
  // CD-HB03: равномерно отступленный документ — валидный YAML: top-level
  // это минимальный отступ непустых строк, глубже — вложенное.
  let minIndent = Infinity;
  for (const l of lines) {
    // П28LK28-LN03: директивы и '---' стоят в колонке 0 и отступ
    // документа не задают.
    if (
      !l.trim() ||
      /^\s*#/.test(l) ||
      /^%[A-Za-z]/.test(l.trim()) ||
      /^---(?:\s|$)/.test(l.trim())
    )
      continue;
    minIndent = Math.min(minIndent, l.match(/^[ \t]*/)[0].length);
  }
  if (!Number.isFinite(minIndent)) minIndent = 0;
  // П29OR29-OR01: double-quoted ключ декодируется как js-yaml целиком
  // (\xXX/\uXXXX/\UXXXXXXXX и именованные escape), не только \u/\x:
  // "stagingPercentag\U00000065" — тот же ключ, rollout-stop виден.
  const decodeDqKey = (raw) =>
    raw.replace(/\\(U[0-9a-fA-F]{8}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_a, esc) => {
      if (esc[0] === 'U' || esc[0] === 'u' || esc[0] === 'x') {
        const cp = Number.parseInt(esc.slice(1), 16);
        return cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)
          ? String.fromCodePoint(cp)
          : '\uFFFD';
      }
      return { n: '\n', t: '\t', r: '\r', 0: '\0', _: '\u00a0', N: '\u0085' }[esc] ?? esc;
    });
  // П24AZ-MA09: flow-ключи считаются только на глубине 1 верхнего
  // mapping: вложенный stagingPercentage внутри files:[{...}] — не
  // top-level и rollout не останавливает (паритет js-yaml).
  const flowStaging = (text) => {
    const values = [];
    let depth = 0;
    let quote = null;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === quote && text[i - 1] !== '\\') quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        // Ключ в кавычках на глубине 1 тоже ключ.
        if (depth === 1) {
          // П29OR29-OR01: dq-ключ с escape в flow — тот же ключ.
          const dqk =
            ch === '"'
              ? text.slice(i).match(/^"((?:[^"\\]|\\.)*)"\s*:(?:\s+|(?=[,}]))/)
              : text.slice(i).match(/^'((?:[^']|'')*)'\s*:(?:\s+|(?=[,}]))/); // ПDH0626D16-XE02 flow без пробела — не ключ
          const qm =
            dqk &&
            (ch === '"' ? decodeDqKey(dqk[1]) : dqk[1].replace(/''/g, "'")) === 'stagingPercentage'
              ? dqk
              : null;
          if (qm) {
            const rest = text.slice(i + qm[0].length);
            const vm = rest.match(/^([^,}]+)/);
            values.push({ kind: 'value', value: vm ? vm[1] : '', pos: i }); /* DH1906D16-ZHD01 */
            i += qm[0].length + (vm ? vm[1].length : 0) - 1;
            continue;
          }
        }
        quote = ch;
        continue;
      }
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') depth--;
      else if (depth === 1 && (ch === 's' || ch === '<' || ch === '!' || ch === '&')) {
        // П26DQ-SS01: тег/якорь перед ключом (!!str stagingPercentage,
        // &a stagingPercentage) — тот же ключ js-yaml, не absent.
        const km = text
          .slice(i)
          .match(
            /^(?:(?:!!?[^\s{[\],]+|&[^\s{[\],]+)\s+){0,2}(stagingPercentage|<<)\s*:(?:\s+|(?=[,}]))/,
          ); // ПDH0626D16-XE02
        const prev = text.slice(0, i).trimEnd().slice(-1);
        if (km && (prev === '{' || prev === ',')) {
          const rest = text.slice(i + km[0].length);
          if (km[1] === '<<') {
            /* DH1906D16-ZHD01 значение merge целиком: *b, [*b, *c] или {…} */
            let depthM = 0;
            let quoteM = null;
            let endM = rest.length;
            for (let j = 0; j < rest.length; j++) {
              const chM = rest[j];
              if (quoteM) {
                if (chM === quoteM && rest[j - 1] !== '\\') quoteM = null;
                continue;
              }
              if (chM === '"' || chM === "'") quoteM = chM;
              else if (chM === '{' || chM === '[') depthM++;
              else if (chM === '}' || chM === ']') {
                if (depthM === 0) {
                  endM = j;
                  break;
                }
                depthM--;
              } else if (chM === ',' && depthM === 0) {
                endM = j;
                break;
              }
            }
            values.push({ kind: 'merge', value: rest.slice(0, endM), pos: i });
            i += km[0].length + endM - 1;
          } else {
            const vm = rest.match(/^([^,}]+)/);
            values.push({ kind: 'value', value: vm ? vm[1] : '', pos: i });
            i += km[0].length + (vm ? vm[1].length : 0) - 1;
          }
        }
      }
    }
    return values;
  };
  /* DH1906D16-ZHD01 якоря карт: flow `base: &b {stagingPercentage: 100}`
     и блочный `base: &b` + отступленная карта. */
  lines.forEach((l, idx) => {
    const flowAnchor = l.match(
      /^\s*[^#\n]*?:\s+(?:!!?[^\s]+\s+)?&([A-Za-z0-9_-]+)\s+(\{.*\})\s*(?:#.*)?$/,
    );
    if (flowAnchor) {
      const r = stagingInFlowMap(flowAnchor[2], idx, null);
      noteAnchorZLY(mapAnchors, flowAnchor[1], {
        value: r.bad ? undefined : r.value,
        line: idx,
        bad: !!r.bad,
      }); // ZLY02
      return;
    }
    const blockAnchor = l.match(/^(\s*)[^#\n]*?:\s+(?:!!?[^\s]+\s+)?&([A-Za-z0-9_-]+)\s*(?:#.*)?$/);
    if (!blockAnchor) return;
    const baseIndent = blockAnchor[1].length;
    const blockLines = [];
    for (let j = idx + 1; j < lines.length; j++) {
      if (!lines[j].trim() || /^\s*#/.test(lines[j])) continue;
      const ind = lines[j].match(/^[ ]*/)[0].length;
      if (ind <= baseIndent) break;
      blockLines.push({ ind, text: lines[j].trim() });
    }
    if (!blockLines.length) return;
    const blockMin = Math.min(...blockLines.map((x) => x.ind));
    let value = null;
    let bad = false;
    for (const bl of blockLines) {
      if (bl.ind !== blockMin) continue;
      const kv = bl.text.match(/^['"]?stagingPercentage['"]?\s*:(?:\s+((?:\S(?:.*\S)?)?)\s*|\s*)$/);
      if (kv) {
        if (value != null) bad = true;
        value = kv[1] == null ? '' : kv[1];
      }
      const mg = bl.text.match(/^<<\s*:\s+(.+)$/);
      if (mg && value == null) {
        const r = resolveMergeValue(mg[1], idx, 1);
        if (r.bad) bad = true;
        else value = r.value;
      }
    }
    noteAnchorZLY(mapAnchors, blockAnchor[2], {
      value: bad ? undefined : value,
      line: idx,
      bad,
    }); // ZLY02
  });
  // П27HL-YI01: flow-mapping после префиксов документа YAML
  // ('--- {…}', '&a {…}', '!!map {…}' и их сочетаний) — тот же
  // top-level mapping, что видит js-yaml: префиксы снимаются классом
  // до проверки '{', а не только голый '{' в начале.
  const stripFlowPrefix = (text) => {
    let rest = text;
    for (let i = 0; i < 6; i++) {
      // П28LK28-LN03: директивы %YAML/%TAG перед '--- {…}' — тот же flow.
      const m = rest.match(
        /^(?:%[A-Za-z][^\n]*(?:\r?\n|$)|---(?:[ \t]+|\r?\n)|&[^\s{[\],]+[ \t]+|!!?[^\s{[\],]+[ \t]+)/,
      );
      if (!m) break;
      rest = rest.slice(m[0].length);
    }
    return rest;
  };
  // CD-HB03: многострочный flow-mapping верхнего уровня читается целиком.
  const wholeTrimmed = stripFlowPrefix(lines.join('\n').trim());
  if (wholeTrimmed.startsWith('{')) {
    /* DH1906D16-ZHD01 якоря карт внутри flow-документа */
    for (const am of wholeTrimmed.matchAll(/&([A-Za-z0-9_-]+)\s+(\{[^{}]*\})/g)) {
      const r = stagingInFlowMap(am[2], null, am.index);
      noteAnchorZLY(mapAnchors, am[1], {
        value: r.bad ? undefined : r.value,
        line: 0,
        pos: am.index,
        bad: !!r.bad,
      }); // ZLY02
    }
    for (const entry of flowStaging(wholeTrimmed)) {
      if (entry.kind === 'merge') {
        noteMerge(entry.value, null, entry.pos);
        continue;
      }
      const flowValue = entry.value;
      // ZLY01: alias в flow — последнее определение anchor перед alias;
      // alias раньше любого определения — битый канал, как в block-форме.
      const aliasM = String(flowValue)
        .trim()
        .match(/^\*([A-Za-z0-9_-]+)$/);
      if (aliasM) {
        const at = entry.pos == null ? wholeTrimmed.length : entry.pos;
        const defs = [
          ...wholeTrimmed
            .slice(0, at)
            .matchAll(new RegExp('&' + aliasM[1] + '\\s+([^,}\\s]+)', 'g')),
        ];
        noteValue(defs.length ? defs[defs.length - 1][1] : '');
      } else noteValue(flowValue);
    }
    if (mergeBad || duplicates > 1 || found === '') {
      return {
        kind: 'invalid',
        pct: null,
        message:
          'В канале обновлений stagingPercentage задан некорректно — обновление остановлено, обратитесь к разработчику.',
      };
    }
    if (duplicates === 1) return classifyStagingPercentage(found);
    if (mergeSeen && mergedValue != null)
      return mergedValue === ''
        ? {
            kind: 'invalid',
            pct: null,
            message:
              'В канале обновлений stagingPercentage задан без значения — обновление остановлено, обратитесь к разработчику.',
          }
        : classifyStagingPercentage(mergedValue);
    return { kind: 'absent', pct: null, message: '' };
  }
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (line.match(/^[ \t]*/)[0].length > minIndent) continue;
    const trimmed = stripFlowPrefix(line.trim()); // П27HL-YI01: префиксы и построчно
    // IX28: flow-mapping {stagingPercentage: 0, ...} виден.
    if (trimmed.startsWith('{')) {
      // DH1009-EM01: merge-key в flow-форме — fail-closed invalid;
      // KZ01-230: дубль в одной строке тоже invalid. П24AZ-MA09: только
      // глубина 1, вложенные ключи top-level не считаются.
      for (const entry of flowStaging(trimmed)) {
        if (entry.kind === 'merge') noteMerge(entry.value, li); /* DH1906D16-ZHD01 */
        else noteValue(entry.value, li);
      }
      continue;
    }
    // KZ03/DH1009-EM01: explicit key и merge-key `<<: *a` могут нести
    // stagingPercentage (rollout-stop) — fail-closed invalid, не absent.
    // П26DQ-SS01: тег/якорь перед ключом его не прячет; дубль plain+tagged — invalid.
    const keyLine = trimmed.replace(
      /^(?:(?:!!?[^\s]+|&[^\s]+)\s+){1,2}(?=['"]?stagingPercentage['"]?\s*:|")/,
      '',
    ); // П29OR29-OR01: тег/якорь и перед dq-ключом с escape
    const mergeLineZHD = keyLine.match(/^<<\s*:\s*(.*)$/); /* DH1906D16-ZHD01 */
    const explMergeZHD = keyLine.match(/^\?\s+<<\s*(?::\s*(.*))?$/);
    if (mergeLineZHD || explMergeZHD) {
      let mergeRaw = mergeLineZHD ? mergeLineZHD[1] : explMergeZHD[1];
      if (mergeRaw == null || !mergeRaw.trim()) {
        const nx = li + 1 < lines.length ? lines[li + 1].trim().match(/^:\s*(.*)$/) : null;
        if (nx) {
          mergeRaw = nx[1];
          li++;
        }
      }
      noteMerge(mergeRaw == null ? '' : mergeRaw, li);
      continue;
    }
    const explStagingZHD = keyLine.match(
      /^\?\s+(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?stagingPercentage['"]?\s*(?::\s*(.*))?$/,
    ); /* DH1906D16-ZHD01 explicit-ключ со значением */
    if (explStagingZHD) {
      let explRaw = explStagingZHD[1];
      if (explRaw == null) {
        const nx = li + 1 < lines.length ? lines[li + 1].trim().match(/^:\s*(.*)$/) : null;
        if (nx) {
          explRaw = nx[1];
          li++;
        }
      }
      noteValue(explRaw == null ? '' : explRaw, li);
      continue;
    }
    // П29OR29-OR01: explicit dq-ключ с escape — то же значение, что plain.
    const explDq = keyLine.match(
      /^\?\s+(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}"((?:[^"\\]|\\.)*)"\s*(?::\s*(.*))?$/,
    );
    if (explDq && decodeDqKey(explDq[1]) === 'stagingPercentage') {
      let explRaw = explDq[2];
      if (explRaw == null) {
        const nx = li + 1 < lines.length ? lines[li + 1].trim().match(/^:\s*(.*)$/) : null;
        if (nx) {
          explRaw = nx[1];
          li++;
        }
      }
      noteValue(explRaw == null ? '' : explRaw, li);
      continue;
    }
    // KZ02: double-quoted ключ с YAML-escape ("stagingPercentag\u0065")
    // js-yaml декодирует в stagingPercentage — декодируем так же.
    const dq = keyLine.match(/^"((?:[^"\\]|\\.)*)"\s*:(?:\s+((?:\S(?:.*\S)?)?)\s*|\s*)$/); // CD-HB03
    if (dq) {
      const decoded = decodeDqKey(dq[1]); // П29OR29-OR01: включая \UXXXXXXXX
      if (decoded === 'stagingPercentage') noteValue(dq[2] == null ? '' : dq[2], li);
      continue;
    }
    // IX28: key:value без пробела — не YAML-mapping.
    const m = keyLine.match(/^['"]?stagingPercentage['"]?\s*:(?:\s+((?:\S(?:.*\S)?)?)\s*|\s*)$/); // CD-HB03
    if (!m) continue;
    // DH1459-IX04: block scalar (>- / | с цифрой на следующей
    // отступленной строке) — паритет парсера дельты.
    if (m[1] != null && /^[>|][+-]?\d?\s*(?:#.*)?$/.test(m[1].trim())) {
      const parts = [];
      while (li + 1 < lines.length) {
        const next = lines[li + 1];
        if (next.trim() && next.match(/^[ \t]*/)[0].length <= minIndent) break;
        li++;
        if (next.trim()) parts.push(next.trim());
      }
      noteValue(parts.join(' '), li);
      continue;
    }
    // П24AZ-MA09 + П28ND28-ND02: отступленный скаляр следующей строкой
    // (пустое значение, только тег/якорь или plain-продолжение «5»+«0»)
    // — то же значение, что видит js-yaml; пустые/комментарии между
    // ключом и скаляром его не отменяют, следующий top-level не съедается.
    let plainValue = m[1] == null || /^\s*#/.test(m[1]) ? '' : m[1];
    // DH0206D17-ZLY05: тег !!int/!!float без скаляра на строке ключа и
    // plain-скаляр следующей строкой js-yaml отвергает; кавычечный
    // скаляр следующей строкой валиден и читается как раньше.
    const tagOnlyZLY = plainValue
      .trim()
      .replace(/\s+#.*$/, '')
      .match(
        /^(?:(?:&[A-Za-z0-9_-]+|!!(?:int|float))\s+){0,1}!!(?:int|float)(?:\s+&[A-Za-z0-9_-]+)?$/,
      );
    if (!plainValue.trim() || !/^[[{>|'"]/.test(plainValue.trim())) {
      for (;;) {
        let j = li + 1;
        while (j < lines.length && (!lines[j].trim() || /^\s*#/.test(lines[j]))) j++;
        if (j >= lines.length || lines[j].match(/^[ \t]*/)[0].length <= minIndent) break;
        li = j;
        plainValue = plainValue.trim() ? plainValue + ' ' + lines[li].trim() : lines[li].trim();
      }
      // Block scalar заголовком следующей строки — как тот же заголовок
      // на строке ключа выше (содержимое склеено продолжением).
      plainValue = plainValue.replace(/^[>|][+-]?\d?\s+(?=\S)/, '');
      if (tagOnlyZLY) {
        const contZLY = plainValue
          .trim()
          .replace(/^(?:(?:&[A-Za-z0-9_-]+|!!(?:int|float))\s+)+/, '');
        if (contZLY && !/^['">|]/.test(contZLY)) plainValue = ''; // ZLY05 invalid
      }
    }
    noteValue(plainValue, li);
  }
  if (mergeBad) {
    return {
      kind: 'invalid',
      pct: null,
      message:
        'В канале обновлений stagingPercentage задан некорректно — обновление остановлено, обратитесь к разработчику.',
    };
  }
  if (duplicates === 0) {
    if (mergeSeen && mergedValue != null) {
      if (mergedValue === '')
        return {
          kind: 'invalid',
          pct: null,
          message:
            'В канале обновлений stagingPercentage задан без значения — обновление остановлено, обратитесь к разработчику.',
        };
      return classifyStagingPercentage(mergedValue); /* DH1906D16-ZHD01 */
    }
    return { kind: 'absent', pct: null, message: '' };
  }
  if (duplicates > 1) {
    return {
      kind: 'invalid',
      pct: null,
      message:
        'В канале обновлений stagingPercentage задан несколько раз — обновление остановлено, обратитесь к разработчику.',
    };
  }
  if (found === '') {
    return {
      kind: 'invalid',
      pct: null,
      message:
        'В канале обновлений stagingPercentage задан без значения — обновление остановлено, обратитесь к разработчику.',
    };
  }
  return classifyStagingPercentage(found);
}

module.exports = Object.freeze({
  isAllowedChannelDownloadUrl,
  channelAssetMatchesVersion,
  downloadErrorRetryable,
  verifyChannelSignatureText,
  classifyStagingPercentage,
  stagingFromYmlText,
  stagedRolloutMessage,
  clampProgressPercent,
  sanitizeReason,
  deltaFallbackMessage,
  otaEventAccept,
  downloadGateDecision,
  repairDecision,
  oldStoreUpdateDecision,
  installerLaunchArgs,
  buildPowerShellInstallerLaunch,
  classifyPowerShellInstallerLaunch,
  otaPlatformGate,
  compareVersions,
  signedChannelMismatch,
}); // DH0206D17-ZLY07 экспорты заморожены, как delta-модули (GK37-230)
