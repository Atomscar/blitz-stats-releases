// diagnostics-scrub230.js — чистка секретов (вынесено из diagnostics-core2.js, фаза 25 BS: родитель 797 строк > 600).
// scrubText/scrubObject дословно, поведение не меняется; diagnostics-core2.js ре-экспортирует прежний API 1:1.
// ---------- Чистка секретов ---------- Те же правила, что redactSecrets в main.js, плюс: - UUID (сырые machine id / SMBIOS UUID) — скрыты; - ключи лицензии XXXX-XXXX-XXXX-XXXX и BS-… — скрыты; - буквальные значения живых секретов из liveSecrets — скрыты. Имя секрета — подстрокой (паттерн Sentry): auth/token/secret/password/ cookie/session/jwt/credential/api-key в любом составном имени, включая JSON-форму "имя": "значение" и заголовки x-*-api-key.
// П29QV29-QV04: прямая зависимость builder-util-runtime реально используется
// как второй детектор секретных имён полей (allowlist ниже её перекрывает).
const BuilderUtilRuntime230 = require('builder-util-runtime');
const SECRET_NAME_SRC =
  '[A-Za-z0-9_-]{0,64}(?:api[-_]?key|(?:wg|gemini|deepseek|openai|ai|anthropic|claude|openrouter|pollinations)[-_]?key|access[-_]?token|auth[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|salt|csrf|hmac|mnemonic|totp|backup[-_]?code|one[-_]?time[-_]?code|webhook|hook[-_]?url|authorization|pin|otp|application[_-]?id|client[_-]?id|(?:signing|encryption|master|ssh|licen[cs]e|activation)[-_]?key|key[-_]?(?:last4|tail|suffix)|licen[cs]e[-_]?(?:last4|tail)|recovery[-_]?code|seed[-_]?phrase|verification[-_]?code|cpu[-_]?serial|mac[-_]?address|client[-_]?assertion|nickname|player[-_]?name|account[-_]?id)[A-Za-z0-9_-]{0,64}' + // DH2114-N5: ник/account_id не уезжают в отчёт; KX05-230: author/tokenCount/hotkey — allowlist ниже
  '|application_id|apiKey|aiKey|geminiKey|licen[cs]eKey|licen[cs]e|analyticsKey|discordClientId' + // DH1406-IB01 британское licence
  // JX10-230: passphrase/passcode/csrf/hmac/mnemonic/recoveryCode и составные *Key (signing/encryption/master/ssh) — тоже секреты.
  '|passphrase|passcode|csrf|hmac|mnemonic|recovery[-_]?code' +
  '|(?:signing|encryption|master|ssh|private|secret|access|licen[cs]e|session)[-_]?key' +
  '|otp[-_]?code|pin[-_]?code|cpu[-_]?serial|mac[-_]?address|seed[-_]?phrase|verification[-_]?code' +
  // KW02-230: signature/salt/client_assertion/webhook/pin/otp/authorization.
  '|signature|salt|client[-_]?assertion|webhook|authorization|pin|otp' +
  // DH1459-IW03 + П28MS28-MS02: sid/xsrf и составные sidValue/xsrfValue (inside/consider целы: суффикс только value/token/key/secret/code).
  '|(?:sid|xsrf)(?:[-_]?(?:value|token|key|secret|code))?|magic[-_]?link|code[-_]?verifier|key[-_]?material|phone[-_]?number|passport[-_]?number|email[-_]?address' +
  // П25CX-QX09: составное *key (mykey=) — как web; hotkey/monkey/keyboard в allowlist выше.
  '|[A-Za-z0-9_-]{1,64}key' +
  // П26DR-SR03/SR06/SR07/SR09: точные имена идентификаторов и ответа.
  '|player[-_]?id|user[-_]?id|install[-_]?id|security[-_]?answer|secret[-_]?answer|logname|uid' +
  '|search|query|q|name|display[-_]?name|tag|clan[-_]?tag|(?:leader|creator|owner|commander|member|opponent|partner|captain|deputy|officer|teammate|ally|enemy|rival|friend)[-_]?id' + // П29TR29-TR02/TR03/TR04 запрос/имя/тег/ID людей текстом и JSON
  // П26DW-TH03: одноразовые code/pair — точные имена секретов.
  '|code|pair' +
  '|(?:пароль|токен|ключ|секрет|никнейм|ник|логин)(?:\\s+[а-яё]+)?|(?:api|private|licen[cs]e|secret|access|master|signing|encryption|ssh|client|app|application)[ .](?:key|token|secret)|state|nonce|sig|response|cnonce|opaque|(?:steam|wg|wargaming|telegram|discord|twitch|epic|psn|xbox|nintendo|apple|google|facebook|vk|ea|ubisoft)[-_]?id|mac|hash|guid|e[-_]?mail' +
  '|2fa|mfa|dsn|connection[-_]?string|recovery|md5|sha(?:1|224|256|384|512)|secret[-_ ]?question'; /* DH1304D16-ZDD04 словарь текст+объект */
const SECRET_VALUE_RE = new RegExp(
  '["\']?(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["\']?(?:\\s*[:=;|,]|\\s+-|\\s+is\\b|\\s*->|\\s*=>|\\s*[\\[(]|\\t)|(?:code|pair)["\']?(?:\\s+is\\b|\\s+-|\\t|\\s*[\\[(]))(' +
    SECRET_NAME_SRC +
    // JH05-230: таб/стрелка/скобка — тоже разделители; JH04: хвост значения после ,; не остаётся.
    ')["\']?(?:\\s*(?:=>|->)\\s*|\\s*[:=;|]\\s*|\\s+-\\s+|\\s+is\\s+|\\s*[\\[(]\\s*|\\t+\\s*)(?!(?:\\[)?скрыто)("[^"]*"|\'[^\']*\'|[^\\s"\'}\\]&]+)', // П28KG28-KO05 & — разделитель query; П28KJ28-KR02 => раньше одиночного =
  'gi',
);
const SECRET_ENCODED_RE = new RegExp(
  `(?<![w-])(?!(?:author|token[_-]?count|hotkeys?)%(?:25)*3[da])((?:${SECRET_NAME_SRC}|auth|hwid|key))%(?:25)*3[da][^\\s&"']+`,
  'gi',
); // IU08-230 + KX05-230
const SECRET_XML_RE = // XML paired/self-closing/nested, allowlist жив
  /<(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)(?:\s|\/?>))([A-Za-z0-9_-]{0,64}(?:api[-_]?key|token|secret|password|passwd|cookie|session|auth|bearer|credential|jwt|private|pin|otp|csrf|signature|hwid|licen[cs]e)[A-Za-z0-9_-]{0,64})(?:\s+[\w:.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*(?:\/>|>[^<]*<\/\1\s*>|>[\s\S]{0,8192}?<\/\1\s*>|>)/gi;
const HEADER_SECRET_RE =
  /\b([\w-]*(?:(?:set-)?cookie|proxy-authorization|www-authenticate|authorization)[\w-]*)\s*:\s*[^\r\n]+(?:\r?\n[ \t]+[^\r\n]+)*/gi; // KX05-230 + GH03-230 + П26DR-SR08: складка заголовка целиком
const HEX32_RE = /[0-9a-f]{32,}/gi; // GM09: хвост 40-hex не остаётся
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const BEARER_RE = /(Bearer(?:\s*[:=]\s*|\s+))(?!(?:\[)?скрыто)[^\s"',;&}]+/gi; // IS03 + KX05-230
const EMAIL_RE =
  /[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}.-]{1,255}\.[\p{L}]{2,24}/gu; /* DH2106D16-ZIR05 юникод-почта */
const LICENSE_KEY_RE =
  /(?<![A-Z0-9])[A-Z0-9]{4}(?:(?:[-_.][ \t\r\n]*|[ \t\r\n]+)[A-Z0-9]{4}){3,4}(?![A-Z0-9])/gi; // П29RL29-RL02 (остаток QL01) двойные пробелы и дефис+перенос+отступ между группами — тот же ключ, что принимает ввод // П25CU-QM01 + П28JT-KE06: граница не \b — форма с подчёркиваниями BS_AAAA_… тоже скрывается
const BARE_LICENSE_KEY_RE =
  /\bBS[A-Z0-9]{20}\b|\b[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{16}\b|\b(?:BS)?(?=[A-Z0-9]{18,}\b)(?=.*\d)[A-Z0-9]{18,}\b/gi; // П29QL29-QL01 legacy без разделителей (алфавит ключа, 16) // П26DW-TH01 + П28JT-KE06: голая BS-форма без единой цифры (алфавит ключа в основном буквенный) тоже скрывается
const BS_KEY_RE =
  /\bBS[-_][A-Za-z0-9_-]{8,}\b|\bBS(?:[-_.][ \t\r\n]*|[ \t\r\n]+)(?:[A-Z0-9]{4}(?:[-_.][ \t\r\n]*|[ \t\r\n]+)){4}[A-Z0-9]{4}\b/gi; // П29RL29-RL02 BS двойными пробелами/переносами с отступом — тот же ключ // П28JT-KE06 подчёркивания — тот же ключ
// Голые ключи без подписи (класс форматов gitleaks, свой код): старый/ ротированный ключ, токен из стектрейса, webhook с токеном в пути.
const BARE_SECRET_RES = [
  /\bsk_live_[A-Za-z0-9]{8,}/g,
  /\bglpat-[A-Za-z0-9_-]{8,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}/g,
  /AIza[0-9A-Za-z_-]{16,}/g,
  /\bsk-(?:or-v1-)?[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/g, // П25CF-OX02 единый список голых форм
  /\bgithub_pat_[A-Za-z0-9_]{16,}/g,
  /\bnpm_[A-Za-z0-9]{16,}/g,
  /\bpypi-[A-Za-z0-9_-]{16,}/g,
  /\b\d{6,12}:AA[A-Za-z0-9_-]{16,}/g,
  /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]{10,}/g,
  /https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/g,
  /\b(?:[0-9A-Fa-f]{2}[:-]){5,}[0-9A-Fa-f]{2}\b/g, // DH1459-IW04: colon-hex цепочка от 6 пар целиком
  /\b[0-9A-Fa-f]{4}(?:\.[0-9A-Fa-f]{4}){2}\b/g /* DH2106D16-ZIR05 точечный MAC */,
];
// Имя пользователя — весь сегмент пути, включая пробелы внутри. DH0854-CT01: разделитель — ПРОБЕГ слешей (экранированный JSON C:\\Users\\<имя>), корни профиля не только Users
// (перенаправленный профиль D:/Profiles/<имя>/AppData, Documents and Settings), а также сегмент перед AppData при любом корне.
const WIN_USER_RE =
  /(^|[\\/\s"'(])((?:Users|Profiles|Documents and Settings)[\\/]+)[^\\/\r\n"']+/gi; // GM08: и относительный Users\\
const APPDATA_USER_RE = /([\\/]+)[^\\/\r\n"']+([\\/]+AppData(?=[\\/]|$))/gi;
const HOME_USER_RE = /(\/home\/)[^/\r\n"':]+/g;
const SECRET_KEY_NAME_RE = new RegExp(
  `^(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)$)(?:${SECRET_NAME_SRC})$`,
  'i',
); // KX05-230
function secretKeyName230(k) {
  if (
    /^(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)$/i.test(
      k,
    )
  )
    return false;
  return SECRET_KEY_NAME_RE.test(k) || BuilderUtilRuntime230.isSensitiveFieldName(k);
}
// ПСЕКР230: голые key/auth в query и serial/machineId/hwid в объектах.
const BARE_QUERY_SECRET_RE = /([?&](?:key|auth|api[-_]?key|access[-_]?token)=)[^&\s"']+/gi;
const BARE_NAME_SECRET_RE =
  /\b(key|auth|hwid|session|jwt|credential|sid|xsrf)(?:\s*(?:=>|->)\s*|\s*[:=;|]\s*|\s+-\s+|\s+is\s+|\s*[[(]\s*|\t+\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"'\]}]+)/gi; // П28KJ28-KR02
// Пакет 2: сырой HWID/machine-id в тексте (лог/стек) — значение после имени вырезается, даже без UUID/hex-формы; обычная фраза без
// id-подобного значения не трогается.
const HWID_VALUE_RE =
  /\b(hwid|machine[-_]?id|device[-_]?id|serial(?:num(?:ber)?)?|board[-_]?serial|disk[-_]?serial|device[-_]?serial|uuid|checksum|fingerprint|install[-_]?id|guid)(\s*[:=]?\s*)(?!(?:\[)?скрыто)([A-Za-z0-9][A-Za-z0-9_-]{7,})/gi; // ПDH0009D16-SF07: текстовая форма не слабее объектной (DEVICE_KEY_NAME_RE) // serial/uuid в тексте — как DEVICE_KEY_NAME_RE в scrubObject, иначе серийник утекал в лог/отчёт
// П27FP-XH04/XH06: персональные поля объекта по имени ключа — паритет
// текстовых подписей (телефон/дата рождения/координаты/адрес/имя/клан/MAC
// не уезжают в отчёт ни числом, ни строкой, на любой глубине).
const PERSONAL_KEY_NAME_RE =
  // П27HL-YI06: объектная форма не слабее текстовой — username/login/
  // nickname/displayName/accountId/mobileNumber/cvv и родственные
  // имена полей режутся так же, как username=/phone=/cvv в тексте.
  /^(?:phone|mobile|cellphone|telephone|tel|dateOfBirth|date_of_birth|dob|birthDate|birth_date|birthday|lat|lon|lng|latitude|longitude|address|pesel|passport|snils|inn|ssn|socialSecurityNumber|social_security_number|taxId|tax_id|geoLocation|geo_location|location|motherMaidenName|mother_maiden_name|securityQuestion|security_question|firstName|lastName|fullName|clanTag|clan_name|clanName|clan|coords|coordinates|macAddress|mac_address|username|user_name|userName|login|logname|nickname|nick_name|nick|playerName|player_name|displayName|display_name|accountId|account_id|playerId|player_id|userId|user_id|mobileNumber|mobile_number|cellNumber|telephoneNumber|phoneNumber|phone_number|cvv|cvc|mail|e-mail|e_mail|mailAddress|mail_address|user|owner|loginName|login_name|realName|real_name)$|(?:phone|mobileNumber|pesel|passport|snils|dateOfBirth|birthDate|firstName|lastName|clanTag|clanName|macAddress|address|username|nickname|displayName|email|ssid|latitude|longitude)/i; // П29PV29-PV14 // П28KJ28-KR03 почта/хэш почты по имени ключа, любая глубина
const DEVICE_KEY_NAME_RE =
  // П29PV29-PV13: составные серийники/UUID/keyId — объект не слабее текста.
  /^(?:serial|serialNum|serialNumber|machineId|machine_id|hwid|hwidHash|uuid|boardSerial|diskSerial|ip|ipv4|ipv6|hostname|hostName|computerName|deviceName|device_name|pcName|pc_name|machineName|machine_name|workstation|netbios|motherboard|computer_name|host_name|pcname|fingerprint|checksum|deviceId|device_id|installId|install_id|machineGuid|hardwareId|hardware_id|guid|hash|checksum|hardwareSerial|cpuId|deviceUuid|machineUuid|machineUUID|keyId|accessKeyId|device|computer|machine)$/i; // П25CL-PP01 // DH1629-KN01
// П28LX28-MA03: объектные поля не слабее текстовых (clanId числом, serialNo/device*, analytics/diag install id, refresh/private/mac/host/account/player/postalCode, *Code, провайдеры) — точные имена, счётчики целы.
const LX_OBJECT_KEY_RE =
  /^(?:state|nonce|sig|tag|clanTag|clan_tag|name|search|query|q|display_name|leader_id|creator_id|owner_id|commander_id|member_id|opponent_id|partner_id|captain_id|deputy_id|officer_id|teammate_id|ally_id|enemy_id|rival_id|friend_id|leaderId|creatorId|ownerId|commanderId|memberId|opponentId|partnerId|captainId|deputyId|officerId|teammateId|allyId|enemyId|rivalId|friendId|clanId|clan_id|serialNo|serial_no|deviceSerial|device_serial|deviceFingerprint|device_fingerprint|analyticsId|analytics_id|diagInstallId|diag_install_id|aiInstallId|ai_install_id|rolloutSeedId|rollout_seed_id|seedId|seed_id|refresh|access|private|mac|host|account|player|postalCode|postal_code|zipCode|zip_code|keyMaterial|key_material|phpSessId|deepseek|gemini|openai|anthropic|claude|openrouter|pollinations|(?:invite|activation|device|reset|pairing|mfa|login|security|verification|access|auth|otp|pin|backup|recovery|confirmation|magic|session)[-_]?code)$/i;

// П23CB: percent-форма только ASCII-букв/цифр/разделителей имени секрета.
function pctAscii230(m, h) {
  const ch = String.fromCharCode(parseInt(h, 16));
  return /[A-Za-z0-9_=%:\\/-]/.test(ch) ? ch : m; // П25CX-QX05: %5C/%2F — разделители пути профиля
}

// ПDA1046D15-YN01: диакритика и невидимки-заполнители в имени секрета
// (tokén, token+CGJ, to<U+3164>ken) сворачиваются к ASCII-корню до
// NFKC, иначе NFKC компонует é раньше combining-правила; чистый
// русский текст и слова без ASCII не трогаются.
function foldDiacriticSecretNames230(s) {
  return s
    .replace(/([A-Za-z])\p{M}+/gu, '$1')
    .replace(/(?<=[A-Za-z])[\u034f\u115f\u1160\u17b4\u17b5\u2800\u3164\uffa0]+(?=[A-Za-z:=])/g, '')
    .replace(/[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff\u0100-\u017f]+/g, (w) =>
      /[A-Za-z]/.test(w) && [...w].some((ch) => ch.codePointAt(0) > 127)
        ? w.normalize('NFD').replace(/\p{M}/gu, '')
        : w,
    );
}
const SECRET_LABEL_SRC230 =
  '(?:[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|application[_-]?id|client[_-]?id|seed|otp|pin)[A-Za-z0-9_-]{0,64}|key|пароль|токен|секрет)';
// ПDA1046D15-YN02/YN03: значение-контейнер и YAML block scalar после
// метки секрета скрываются целиком, а не первым символом [ { | >.
function hideSecretContainers230(out) {
  return out
    .replace(
      new RegExp(
        '(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["\']?\\s*[:=])(' +
          SECRET_LABEL_SRC230 +
          ')(["\']?\\s*[:=]\\s*)(\\[(?:[^[\\]]|\\[[^\\]]*\\])*\\]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})',
        'gi',
      ),
      '$1$2[скрыто]',
    )
    .replace(
      new RegExp(
        '(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["\']?\\s*:)(' +
          SECRET_LABEL_SRC230 +
          ')(["\']?\\s*:\\s*)[|>]\\s*(?:\\d*[+-]?|[+-]\\d*)?[ \\t]*(?:\\r?\\n(?:[ \\t]+[^\\r\\n]*(?:\\r?\\n|$))+)',
        'gi',
      ),
      '$1$2[скрыто]\n',
    );
}
// ПDA1046D15-YN08: групповые формы карты (Amex 4-6-5, Diners 4-6-4,
// обычная 4-4-4-4) скрываются по Luhn, числа боёв/урона целы.
function hideGroupedCards230(out) {
  return out.replace(
    /\b(?:\d{4}[ ./-]\d{6}[ ./-]\d{5}|\d{4}[ ./-]\d{6}[ ./-]\d{4}|\d{4}(?:[ ./-]\d{4}){3})\b/g,
    (m) => {
      const d = m.replace(/[ ./-]/g, ''); // П28LX28-MA07 карта группами через / и . по Luhn
      let sum = 0;
      for (let i = 0; i < d.length; i += 1) {
        let x = d.charCodeAt(d.length - 1 - i) - 48;
        if (i % 2 === 1) x = x * 2 > 9 ? x * 2 - 9 : x * 2;
        sum += x;
      }
      return sum % 10 === 0 ? '[скрыто: карта]' : m;
    },
  );
}

/* DH0814D16-ZF01..ZF04/ZF06 явный разделитель и разметка метки секрета:
   пробелы вокруг :=, стрелка, markdown, таблица и XML-атрибут прячут
   значение до голых пробельных правил, иначе разделитель съедался как
   значение, а секрет оставался. Статусное слово после метки — проза
   диагностики, а не секрет, и сохраняется. */
function hideLabelledZF230(out) {
  const labelZF =
    '(?:api[ -]?key|access[ -]?token|refresh[ -]?token|private[ -]?key|seed[ -]?phrase|keystore[ -]?password|wallet[ -]?address|card[ -]?number|credit[ -]?card|bank[ -]?account|account[ -]?number|routing[ -]?number|licen[cs]e(?:[-_ ]?key)?|[A-Za-z0-9_-]{0,64}[-_](?:token|secret|password|passwd|pwd|pass|keystore|wallet|iban|card)|token|secret|password|passwd|passphrase|passcode|pwd|pass|credential|auth|cookie|session|jwt|bearer|seed|keystore|wallet|iban|card|cvv|cvc|pin|otp|mnemonic|swift|bic|response|cnonce|opaque)'; /* DH2106D16-ZIR02 Digest */
  const statusZF =
    /^(?:declined|expired|expires|empty|missing|invalid|required|started|starting|ended|failed|failure|error|errors|rejected|accepted|locked|blocked|unknown|none|null|true|false|yes|no|ok|active|inactive|valid|correct|wrong|field|fields|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|attempts|limit|expiry|reset|changed|saved|stored|entered|shown|visible|hidden|неверн.*|пуст.*|отсутствует|истёк|истек|ошибка|ошибки|отклонена|отклонён|поле|поля|началась|начался|завершена|введён|введен|скрыто)$/i;
  const valueZF =
    '(?!(?:\\[)?скрыто)("[^"]*"|\'[^\']*\'|[^\\s"\',;&}\\]|]+(?:[ ][A-Za-z0-9]{4}){0,7})';
  const keepZF = (v) => {
    const first = String(v)
      .replace(/^["']/, '')
      .split(/[\s"']+/)[0];
    return statusZF.test(first) && !/\d/.test(first);
  };
  return out
    .replace(
      new RegExp(
        '(<)(' + labelZF + ')(\\s+(?:value|val|data|content)\\s*=\\s*)("[^"]*"|\'[^\']*\')',
        'gi',
      ),
      (m, lt, label, sep, v) => (keepZF(v) ? m : lt + label + sep + '"[скрыто]"'),
    )
    .replace(
      new RegExp('(<[A-Za-z][^>]*?\\s)(' + labelZF + ')(\\s*=\\s*)("[^"]*"|\'[^\']*\')', 'gi'),
      (m, pre, label, sep, v) => (keepZF(v) ? m : pre + label + sep + '"[скрыто]"'),
    )
    .replace(
      new RegExp('\\|\\s*(\\*{0,2}' + labelZF + '\\*{0,2})\\s*\\|\\s*([^|\\r\\n]+?)\\s*\\|', 'gi'),
      (m, label, v) => (keepZF(v.trim()) ? m : '| ' + label + ' | [скрыто] |'),
    )
    .replace(
      new RegExp('(\\*\\*|__|\\*)(' + labelZF + ')(\\1)(\\s*(?:=>|->|[:=])\\s*)' + valueZF, 'gi'),
      (m, mark, label, mark2, sep, v) => (keepZF(v) ? m : mark + label + mark2 + sep + '[скрыто]'),
    )
    .replace(
      new RegExp(
        '(\\*\\*|__|\\*)(' + labelZF + ')(\\s*(?:=>|->|[:=])\\s*)(\\1)\\s*' + valueZF,
        'gi',
      ),
      (m, mark, label, sep, mark2, v) => (keepZF(v) ? m : mark + label + sep + mark2 + ' [скрыто]'),
    )
    .replace(
      new RegExp(
        '(?<![A-Za-z0-9_-])(["\']?' + labelZF + '["\']?)(\\s*(?:=>|->|[:=;|])\\s*)' + valueZF,
        'gi',
      ),
      (m, label, sep, v) => (keepZF(v) ? m : label + sep + '[скрыто]'),
    );
}

/* DH1506D16-ZEL01/ZEL02: текстовые метки устройства/личности и кодов
   прячутся одинаково exe+web+воркер: объектная форма не сильнее
   текстовой, серверный scrub не слабее клиентского. Статусное слово
   после метки — проза диагностики, сохраняется. */
function hideIdentityZEL230(out) {
  const statusZEL =
    /^(?:unknown|missing|none|null|empty|error|errors|failed|failure|invalid|required|expired|declined|неизвестно|неизвестен|неизвестна|отсутствует|пусто|пустой|ошибка|ошибки|неверн\p{L}*|ист[её]к\p{L}*|скрыто)$/iu;
  const keepZEL = (v) =>
    statusZEL.test(
      String(v)
        .replace(/^["']/, '')
        .split(/[\s"']+/)[0],
    );
  const sepZEL = String.raw`(["']?\s*(?:[:=|;]|->|=>)\s*|\s+(?:is|это)\s+)`;
  return out
    .replace(
      new RegExp(
        String.raw`(?<![\p{L}\d_-])(seed[\s_-]?phrase|mnemonic(?:[\s_-]?phrase)?|backup[\s_-]?codes?|резервн(?:ый|ые)\s+код(?:ы)?|мнемоническая\s+фраза)` +
          sepZEL +
          String.raw`(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b|invalid\b))("[^"]*"|'[^']*'|[^\r\n,;|&}]+)`,
        'giu',
      ),
      (m, label, sep, v) => (keepZEL(v) ? m : label + sep + '[скрыто]'),
    )
    .replace(
      new RegExp(
        String.raw`(?<![\p{L}\d_-])(device[\s_-]?name|computer[\s_-]?name|machine[\s_-]?name|host[\s_-]?name|hostname|workstation(?:[\s_-]?name)?|netbios(?:[\s_-]?name)?|motherboard(?:[\s_-]?(?:serial|id|name))?|pc[\s_-]?name|имя\s+(?:компьютера|устройства|хоста|пк)|название\s+(?:компьютера|устройства|хоста)|ім['’]я\s+(?:комп['’]ютера|пристрою|хоста)|(?:leader|creator|owner|commander|member|opponent|partner|captain|deputy|officer|teammate|ally|enemy|rival|friend)[\s_-]?id|clan(?:[\s_-]?(?:tag|name|id))?|search|query|q|wallet(?:[\s_-]?address)?|iban|guid|fingerprint|checksum|otp[\s_-]?code|pin[\s_-]?code|device|computer|machine|host)` +
          sepZEL +
          String.raw`(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)`,
        'giu',
      ),
      (m, label, sep, v) => (keepZEL(v) ? m : label + sep + '[скрыто]'),
    )
    .replace(
      new RegExp(
        String.raw`(?<![\p{L}\d_-])(display[\s_-]?name|full[\s_-]?name|имя|фамилия|ім['’]я|прізвище)` +
          sepZEL +
          String.raw`(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]=:]+(?:[ ]+(?![A-Za-z_][\w-]*\s*[:=])[^\s"',;&}\]=:]+){0,2})`,
        'giu',
      ),
      (m, label, sep, v) => (keepZEL(v) ? m : label + sep + '[скрыто]'),
    )
    .replace(
      new RegExp(
        String.raw`(?<![\p{L}\d_-])(first[\s_-]?name|last[\s_-]?name|name)` +
          sepZEL +
          String.raw`(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)`,
        'giu',
      ),
      (m, label, sep, v) => (keepZEL(v) ? m : label + sep + '[скрыто]'),
    );
}
const ZF_OBJECT_KEY_RE230 = {
  test: (k) =>
    /^(?:pwd|pass|seed|keystore|wallet|iban|card|cvv|cvc|swift|bic)(?:[-_]?(?:value|code|hash|id|key|token|secret|number|address|phrase|holder))?$/i.test(
      k,
    ) ||
    /^[A-Za-z0-9_-]{1,64}[-_](?:pwd|pass|seed|keystore|wallet|iban|card)(?:[-_]?(?:value|code|hash|id|key|token|secret|number|address|phrase|holder))?$/i.test(
      k,
    ) ||
    /^[A-Za-z0-9_-]{1,64}(?:Pwd|Pass|Seed|Keystore|Wallet|Iban|Card)(?:Number|Holder|Address|Phrase|Id)?$/.test(
      k,
    ) ||
    /^(?:walletAddress|cardNumber|cardHolder|creditCard|bankAccount|accountNumber|routingNumber|keystorePassword|seedPhrase)$/.test(
      k,
    ),
}; /* DH0814D16-ZF02 compass/discard не секреты */

/* DH2226D16-ZJR01..ZJR06: подписи, которые объектная форма и клиентский
   scrub уже скрывали, а текстовая/серверная — нет: webhook/hookUrl и
   privateKeyPem любым разделителем (включая пробел), ssid/wifiSsid,
   составные гео-имена и gps-пара, homeAddress/birthDate текстом,
   Digest-поля response/cnonce/opaque и пунктуационные разделители
   ~/# у подписей секретов. Статусное слово после подписи — проза
   диагностики, сохраняется. Паритет exe+web+воркер приёмника. */
function hideLabelledZJR230(out) {
  const statusZJR =
    /^(?:unknown|missing|none|null|empty|error|errors|failed|failure|invalid|required|expired|declined|accepted|rejected|locked|blocked|active|inactive|valid|correct|wrong|changed|saved|stored|entered|shown|visible|hidden|enabled|disabled|received|sent|done|complete|completed|pending|timeout|ok|true|false|yes|no|неизвестно|неизвестен|неизвестна|отсутствует|пусто|пустой|ошибка|ошибки|неверн\p{L}*|ист[её]к\p{L}*|скрыто)$/iu;
  const keepZJR = (v) =>
    statusZJR.test(
      String(v)
        .replace(/^["']/, '')
        .split(/[\s"']+/)[0]
        .replace(/[.,;]+$/, ''),
    );
  const hideZJR = (m, label, sep, v) => (keepZJR(v) ? m : label + sep + '[скрыто]');
  return out
    .replace(
      /(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted|not\b|no\b|missing\b|empty\b))([^\r\n;]+)/gi,
      hideZJR,
    ) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
    .replace(
      /(?<![A-Za-z0-9_-])((?:[A-Za-z][A-Za-z0-9_-]{0,32}[-_]?)?(?:latitude|longitude)(?:[-_]?(?:deg(?:rees)?|rad|value))?|gps[-_]?(?:lat|lon|lng)|(?:lat|lon|lng)[-_]?(?:deg(?:rees)?|rad))(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}(?:[.,]\d+)?/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])(gps)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:home|residential|postal|street|mailing)[-_ ]?address)(["']?\s*(?:[:=]|->|=>)\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\r\n;]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:wg|wargaming|ssh)[-_ ]?key|seed[-_ ]?phrase|mnemonic(?:[-_ ]?phrase)?|recovery[-_ ]?phrase|webhook(?:[-_ ]?(?:url|uri|endpoint))?|hook[-_ ]?(?:url|uri|endpoint)|private[-_ ]?key[-_ ]?pem|(?:(?:wifi|wlan|wireless)[-_ ]?)?ssid(?:[-_ ]?name)?|(?:home|residential|postal|street|mailing)[-_ ]?address|birth[-_ ]?date|date[-_ ]?of[-_ ]?birth|dob|response|cnonce|opaque)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|response|cnonce|opaque|nonce)[A-Za-z0-9_-]{0,64})(["']?\s*[~#]\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    );
}
/* DH2326D16-ZKJ02 польские подписи секретов (hasło/klucz/token
   dostępu и родственные) — как русские/английские; статусная польская
   проза без значения сохраняется. Паритет web diagnostics-web. */
function hidePolishLabelsZKJ230(out) {
  const status =
    /^(?:nieprawid\p{L}*|b\u0142\u0119d\p{L}*|brak|pust\p{L}*|wymagan\p{L}*|wygas\p{L}*|ukryt\p{L}*|nieznan\p{L}*|odrzucon\p{L}*|zablokowan\p{L}*|aktyw\p{L}*|nieaktywn\p{L}*|poprawn\p{L}*|zmienion\p{L}*|zapisany|zapisana|wpisany|wpisana|widoczn\p{L}*|nowy|nowa|stary|stara|obecny|obecna|silny|silna|s\u0142aby|s\u0142aba|kr\u00f3tki|kr\u00f3tka|d\u0142ugi|d\u0142uga|unknown|missing|empty|invalid|expired|hidden|\u0441\u043a\u0440\u044b\u0442\u043e|redacted)$/iu;
  const keep = (v) =>
    status.test(
      String(v)
        .replace(/^["']/, '')
        .split(/[\s"']+/)[0]
        .replace(/[.,;]+$/, ''),
    );
  return out.replace(
    /(?<![\p{L}\d_-])((?:has\u0142o|haslo)(?:\s+(?:dost(?:\u0119|e)pu|do\s+konta|u(?:\u017c|z)ytkownika))?|klucz(?:\s+(?:api|dost(?:\u0119|e)pu|licencji|aktywacji|prywatny|sekretny))?|token(?:\s+(?:dost(?:\u0119|e)pu|api|sesji|autoryzacji))?|kod(?:\s+(?:dost(?:\u0119|e)pu|aktywacji|licencji))?|sekret(?:\s+(?:api|dost(?:\u0119|e)pu))?|login\s+u(?:\u017c|z)ytkownika)(["']?\s*(?:[:=~#]|->|=>)\s*)(?!(?:\[)?\u0441\u043a\u0440\u044b\u0442\u043e)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
    (m, label, sep, v) => (keep(v) ? m : label + sep + '[\u0441\u043a\u0440\u044b\u0442\u043e]'),
  );
}

/* DH0106D17-ZLN01/ZLN02/ZLN04-ZLN08/ZLN26-ZLN31: контейнеры, HTML-пара
   name->value/content, multipart, пары-массивы, YAML-список, складка
   любого секретного заголовка, многословные имена, UNC/dot-пути, голые
   форматы и короткие IPv6 одним классовым проходом до generic-правил:
   generic съедал '[' как значение и секрет оставался цел. */
function hideZLN230(out) {
  const secretish = (n) =>
    /api[-_]?key|token|secret|password|passwd|passphrase|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e|seed|otp|pin|key/i.test(
      n,
    ) &&
    !/^(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)$/i.test(
      n,
    );
  const status =
    /^(?:unknown|missing|none|null|empty|error|failed|failure|invalid|required|expired|declined|unreachable|unavailable|ok|true|false|скрыто)$/i;
  // HTML/XML: имя поля в name/id, значение в value/content, любой порядок.
  out = out.replace(/<[^>]{1,1024}>/g, (tag) => {
    const nm =
      /\b(?:name|id)\s*=\s*(["'])([^"']+)\1/i.exec(tag) ||
      /\b(?:name|id)\s*=\s*([^\s>]+)/i.exec(tag);
    if (!nm || !secretish(nm[2] || nm[1])) return tag;
    return tag
      .replace(/\b(value|content)(\s*=\s*)(["'])[^"']*\3/gi, '$1$2$3[скрыто]$3')
      .replace(/\b(value|content)(\s*=\s*)(?![\s>"'])[^\s>]+/gi, '$1$2[скрыто]');
  });
  // Multipart: имя части в заголовке, значение — тело после пустой строки.
  out = out.replace(
    /(Content-Disposition:[^\r\n]*\bname\s*=\s*["']?([A-Za-z0-9_-]+)["']?[^\r\n]*(?:\r?\n[^\r\n]*)*?\r?\n\r?\n)([^\r\n]+)/gi,
    (m, pre, name) => (secretish(name) ? pre + '[скрыто]' : m),
  );
  // Пара-массив ["token", "значение"] текстом.
  out = out.replace(
    /\[\s*(["'])([A-Za-z0-9_-]+)\1\s*,\s*("[^"]*"|'[^']*'|[^\s,\]]+)\s*\]/g,
    (m, q, name) => (secretish(name) ? '[' + q + name + q + ', "[скрыто]"]' : m),
  );
  const label =
    '[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|application[_-]?id|client[_-]?id|seed|otp|pin|key)[A-Za-z0-9_-]{0,64}';
  // YAML-список под меткой секрета целиком.
  out = out.replace(
    new RegExp(
      '(^|\\n)([ \\t]*["\']?' +
        label +
        '["\']?[ \\t]*:[ \\t]*)(\\r?\\n(?:[ \\t]*-[ \\t]+[^\\r\\n]*(?:\\r?\\n|$))+)',
      'gi',
    ),
    '$1$2[скрыто]\n',
  );
  // Значение-контейнер [..]/{..} после метки: баланс со строками.
  {
    const re = new RegExp(
      '(?<![A-Za-z0-9_-])((?:["\']?' + label + '["\']?)(?:\\s*[:=]\\s*))(?=[\\[{])',
      'gi',
    );
    let res = '';
    let last = 0;
    let m;
    while ((m = re.exec(out)) !== null) {
      const start = m.index + m[0].length;
      const open = out[start];
      const close = open === '[' ? ']' : '}';
      let depth = 0;
      let quote = null;
      let i = start;
      for (; i < out.length && i - start <= 65536; i += 1) {
        const ch = out[i];
        if (quote) {
          if (ch === '\\') i += 1;
          else if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === open) depth += 1;
        else if (ch === close) {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      if (depth !== 0 || i >= out.length) continue;
      res += out.slice(last, m.index) + m[1] + '[скрыто]';
      last = i + 1;
      re.lastIndex = last;
    }
    out = res + out.slice(last);
  }
  // Складка любого секретного заголовка, не только cookie/authorization.
  out = out.replace(
    /(^|\n)([ \t]*(?!(?:author(?:[-_]?name|s)?|token[-_]?count|hotkeys?)[ \t]*:)[A-Za-z0-9-]{0,64}(?:api[-_]?key|token|secret|auth|cookie|session|credential|password|signature|bearer)[A-Za-z0-9-]{0,64}[ \t]*:[ \t]*)([^\r\n]+(?:\r?\n[ \t]+[^\r\n]+)*)/gi,
    (m, pre, head, val) => (status.test(val.trim().split(/\s+/)[0]) ? m : pre + head + '[скрыто]'),
  );
  // Многословное имя/ник: хвост не остаётся.
  out = out.replace(
    /(?<![A-Za-z0-9_-])(username|user[-_ ]?name|nickname|nick[-_ ]?name|display[-_ ]?name|full[-_ ]?name|name)(["']?\s*[:=]\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b|invalid\b))("[^"]*"|'[^']*'|[^\r\n,;|&}]+)/gi,
    (m, lab, sep, val) => {
      const v = val.trim().replace(/\s+[A-Za-z_][\w-]*\s*[:=][\s\S]*$/, '');
      return status.test(v.replace(/^["']/, '').split(/\s+/)[0]) ? m : lab + sep + '[скрыто]';
    },
  );
  // UNC прямыми слешами и dot-сегменты профиля.
  out = out
    .replace(/(\/\/[^/\s"']+\/)(Users|Profiles)\/[^/\s"']+/gi, '$1$2/[пользователь]')
    .replace(/((?:Users|Profiles)[\\/]+(?:\.{1,2}[\\/]+)+)[^\\/\s"']+/gi, '$1[пользователь]')
    .replace(
      /(^|[\s"'(])(\.{1,2}[\\/]+)[^\\/\s"']+([\\/]+AppData(?=[\\/]|$))/gi,
      '$1$2[пользователь]$3',
    );
  // Голые форматы и идентификаторы с подписью.
  out = out
    .replace(/\b(?:sbp|dckr_pat)_[A-Za-z0-9_-]{8,}/g, '[скрыто: ключ]')
    .replace(/\br8_[A-Za-z0-9_-]{16,}/g, '[скрыто: ключ]')
    .replace(/\bmfa\.[A-Za-z0-9_-]{20,}/g, '[скрыто: ключ]')
    .replace(/\b[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}\b/g, '[скрыто: ключ]')
    .replace(
      /\b(?=[A-Za-z0-9/+]*\d)(?=[A-Za-z0-9/+]*[a-z])(?=[A-Za-z0-9/+]*[A-Z])[A-Za-z0-9/+]{40}\b/g,
      '[скрыто: ключ]',
    )
    .replace(
      /\b(mac(?:[-_ ]?address)?|android[-_ ]?id|imsi|imei|vin)(["']?\s*[:=]\s*|\s+)(?!(?:\[)?скрыто)([A-Za-z0-9][A-Za-z0-9-]{5,})/gi,
      (m, lab, sep, val) => (status.test(val) ? m : lab + sep + '[скрыто]'),
    )
    .replace(
      /\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}\b/g,
      '[скрыто: vin]',
    );
  // Почта с апострофом и percent-форма в query.
  out = out
    .replace(/([A-Za-z0-9._%+'-]+)%40([A-Za-z0-9.-]+\.[A-Za-z]{2,24})/gi, '$1@$2')
    .replace(/[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто: email]');
  // Короткие IPv6 и зона интерфейса; время 12:30:45 не трогаем.
  out = out.replace(
    /(?<![0-9A-Za-z:])(::1|::|::ffff:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]{0,4}::[0-9a-f:]*[0-9a-f](?:%[A-Za-z0-9_-]+)?|[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){2,7}%[A-Za-z0-9_-]+)(?![0-9A-Za-z:])/gi,
    '[скрыто: ip]',
  );
  return out;
}

function scrubText(text, liveSecrets) {
  // GM01/GM02/GM04: fullwidth-разделители, zero-width внутри имени и экранированный JSON нормализуем до regex — иначе секрет проходит.
  // П28KG28-KO08: чистка никогда не роняет запись — бросающий
  // toString/Symbol.toPrimitive даёт placeholder, а не throw.
  // П28MI28-MI10: описание Symbol — значение, не подпись: не уезжает.
  if (typeof text === 'symbol') return '[скрыто]';
  // DH0106D17-ZLN30: liveSecrets строкой/Set — те же живые секреты;
  // нечитаемая форма — fail-closed, а не молчаливый пропуск.
  let liveList230;
  if (liveSecrets == null) liveList230 = [];
  else if (Array.isArray(liveSecrets)) liveList230 = liveSecrets;
  else if (typeof liveSecrets === 'string') liveList230 = [liveSecrets];
  else if (liveSecrets instanceof Set) liveList230 = [...liveSecrets];
  else if (typeof liveSecrets === 'object' && typeof liveSecrets[Symbol.iterator] === 'function') {
    try {
      liveList230 = [...liveSecrets].slice(0, 1000);
    } catch {
      return '[скрыто]';
    }
  } else return '[скрыто]';
  let rawText;
  try {
    rawText = text == null ? '' : String(text);
  } catch (_e) {
    return '[скрыто: нечитаемое значение]';
  }
  // П28MI28-MI07: одиночный токен длиннее 512 — blob/секрет, а не проза;
  // сворачивается до regex-цепочки, иначе скраб квадратичен на нём.
  // DH0106D17-ZLN10: pre-cap входа — цепочка base64-токенов не держит
  // main секунды; отчёт всё равно капится ниже по размеру.
  if (rawText.length > 65536) rawText = rawText.slice(0, 65536) + ' [усечено: кап входа scrub]';
  rawText = rawText.replace(/[^\s]{513,}/g, '[скрыто: длинный токен]');
  let out = foldDiacriticSecretNames230(rawText)
    // П23CB: юникод-формы имени секрета до regex — NFKC (математические/
    // circled/fullwidth/superscript), Cf/bidi/tag-символы вырезаются,
    // small-caps, числовые HTML-сущности букв, percent-форма имени
    // (двойная тоже), ≈ как разделитель, юникод-дефисы.
    .normalize('NFKC')
    .replace(
      /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|\u{e0001}|[\u{e0020}-\u{e007f}]/gu,
      '',
    )
    .replace(
      /[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ]/g,

      (ch) => 'abcdefghijklmnopqrstuvwyz'['ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ'.indexOf(ch)],
    )
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (m, n) => {
      const ch = String.fromCharCode(
        n[0] === 'x' || n[0] === 'X' ? parseInt(n.slice(1), 16) : parseInt(n, 10),
      );
      return /[A-Za-z0-9_=:-]/.test(ch) ? ch : m;
    })
    .replace(/%([0-9a-f]{2})/gi, pctAscii230)
    .replace(/%([0-9a-f]{2})/gi, pctAscii230)
    .replace(/[≈≃≅≒]/g, '=')
    .replace(
      /[\u2010-\u2012\u2015\u2212]/g,
      '-',
    ) /* DH2334D16-ZKM06 em/en dash в прозе целы; секретные правила с тире перечисляют [—–] явно */
    // GH02-230: HTML-сущность разделителя (token&#61;…) — до regex.
    .replace(/&#0*61;|&#x0*3d;|&equals;|&#0*58;|&#x0*3a;|&colon;/gi, (m) =>
      /58|3a|colon/i.test(m) ? ':' : '=',
    )
    // DH2114-N2: полноширинный ASCII (ｔｏｋｅｎ＝…) нормализуется до regex.
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    // CI01-230: юникод-пробелы вокруг разделителя -> обычный пробел до regex.
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    // JH05-230: combining mark внутри ascii-имени ключа.
    .replace(/([A-Za-z])\p{M}+(?=[A-Za-z])/gu, '$1')
    .replace(/[＝⁼₌]/g, '=') // П28OL28-OL02 гомоглифы разделителей = и : (U+02F8 и родственные) сворачиваются до правил, паритет web
    .replace(/[：\u02d0\u02d1\u02f8\ua789]/g, ':')
    // JX11-230: unicode-escape в имени ключа ("t\u006fken") — декодируем ASCII-буквы/цифры до regex, иначе секрет проходит.
    .replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => {
      const ch = String.fromCharCode(parseInt(h, 16));
      // DH1406-IB02: \u003d/\u003a — разделители, декодируем как буквы имени.
      return /[A-Za-z0-9_\-=:]/.test(ch) ? ch : m;
    })
    .replace(/\\x(3d|3a)/gi, (m, h) => (h.toLowerCase() === '3a' ? ':' : '='))
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");
  out = hideZLN230(out); /* DH0106D17-ZLN01/ZLN02 до generic */
  out = hidePolishLabelsZKJ230(out); /* DH2326D16-ZKJ02 до generic token-правил */
  // JH05-230: гомоглиф в имени ключа (кириллическая о в tоken) — нормализуется только смешанное слово с секретным корнем, чистый русский
  // текст не трогается.
  out = out.replace(
    /[A-Za-z\u0370-\u03ff\u0400-\u04ff\u0530-\u058f][A-Za-z0-9_\u0370-\u03ff\u0400-\u04ff\u0530-\u058f-]*/g,
    (word) => {
      if (!/[A-Za-z]/.test(word) || !/[\u0370-\u03ff\u0400-\u04ff\u0530-\u058f]/.test(word))
        return word;
      const map = {
        а: 'a',
        е: 'e',
        о: 'o',
        р: 'p',
        с: 'c',
        у: 'y',
        х: 'x',
        А: 'A',
        В: 'B',
        Е: 'E',
        К: 'K',
        М: 'M',
        Н: 'H',
        О: 'O',
        Р: 'P',
        С: 'C',
        Т: 'T',
        Х: 'X',
        // П23CB: греческие и армянские гомоглифы того же класса.
        α: 'a',
        ε: 'e',
        ι: 'i',
        κ: 'k',
        ν: 'v',
        ο: 'o',
        ρ: 'p',
        τ: 't',
        υ: 'u',
        χ: 'x',
        Α: 'A',
        Β: 'B',
        Ε: 'E',
        Η: 'H',
        Ι: 'I',
        Κ: 'K',
        Μ: 'M',
        Ν: 'N',
        Ο: 'O',
        Ρ: 'P',
        Τ: 'T',
        Χ: 'X',
        օ: 'o',
        ս: 'u',
        і: 'i',
        ѕ: 's',
        ј: 'j',
        һ: 'h',
        І: 'I',
        Ѕ: 'S',
        Ј: 'J', // П28NH28-NH05
      };
      const mapped = [...word].map((ch) => map[ch] || ch).join('');
      return /(token|secret|password|passwd|auth|cookie|session|credential|api|key|pin|jwt|otp|bearer|signature|csrf)/i.test(
        mapped,
      ) // П28NH28-NH05
        ? mapped
        : word;
    },
  );
  /* DH1304D16-ZDD01..ZDD05 типографские кавычки/фигурные скобки вокруг подписи, стрелка и обратный слэш как разделители, голые схемы Bearer./Bearer_/Digest, словарь 2fa/dsn/connection_string/recovery/md5/sha256/secret question, координаты парой без двоеточия и по-русски */
  out = out
    .replace(
      /(?<![A-Za-z0-9_-])([«»“”„"'`{[(]?(?:api[-_]?key|access[-_]?token|refresh[-_]?token|private[-_]?key|token|secret|password|passwd|passphrase|passcode|credential|auth|cookie|session|jwt|bearer|licen[cs]e(?:[-_]?key)?|pin|otp(?:[-_]?code)?|totp(?:[-_]?code)?|2fa(?:[-_]?code)?|mfa(?:[-_]?code)?|dsn|connection[-_]?string|recovery(?:[-_ ]?(?:code|key|phrase))?|md5|sha(?:1|224|256|384|512)|secret[-_ ]?question|security[-_ ]?question)[»“”"'`}\])]?)(\s*(?:→|->|=>|\\|[:=])\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /\b(Bearer|Basic|Digest)(?:\s*[:=]\s*|\s+|[._-])(?!(?:\[)?скрыто)(?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{4,}/gi,
      '$1 [скрыто]',
    )
    .replace(
      /(?<![\p{L}])(coords|coordinates|координаты|геокоординаты|latitude|longitude|широта|долгота)(?![\p{L}])(\s*(?:[:=]|->|=>|is)?\s*)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/giu,
      '$1$2[скрыто]',
    );
  out = out
    .replace(
      /(?<![\p{L}\d_-])((?:seed[\s_-]?phrase|recovery[\s_-]?(?:phrase|key|code)|mnemonic[\s_-]phrase|backup[\s_-]?codes?|ssh[\s_-]?key|ключ\s+восстановления|код\s+восстановления|фраза\s+восстановления|мнемоническая\s+фраза|резервн(?:ый|ые)\s+код(?:ы)?))(["']?\s*(?:[:=|;]|->|=>)\s*|\s+[—–]\s+|[—–-]|\s+(?:это|is)\s+|\s+)(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL01/ZAL02 фразовые подписи секретов целиком до конца строки на всех поверхностях */
    .replace(
      /(?<![\p{L}\d_-])(mnemonic)(["']?\s*(?:[:=|;]|->|=>)\s*|[—–-])(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL01 хвост mnemonic не остаётся */
    .replace(
      /(?<![\p{L}\d_-])(authorization)(\s*[:=|;]\s*|\s+)(bearer|basic|digest)(\s+)(?!(?:\[)?скрыто)\S+/giu,
      '$1$2$3$4[скрыто]',
    ) /* ПDH0959D16-ZAL04 хвост authorization bearer скрыт */
    .replace(
      /(?<![\p{L}\d_-])(никнейм|ник|nickname|player[\s_-]?name)(["']?\s*(?:[:=|;]|->|=>)\s*|\s+[—–]\s+|[—–-]|\s+(?:это|is)\s+|\s+)(?!(?:игрока|аккаунта|пользователя|танка|команды|клана|скрыто|\[скрыто\])(?![\p{L}\d]))[^\s"',;&}]+/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL04 ник скрыт, как в основном scrub */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)((?:парол(?:ь|я|ем|ю|е)|пассфраза|секрет(?:а|ом|у|е)?|[A-Za-z0-9_-]{0,64}(?:password|passwd|passphrase|secret)[A-Za-z0-9_-]{0,64}))(\s*[|;]\s*|\s+[—–]\s+|[—–])(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 разделители | ; и тире без пробелов у парольных подписей */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)((?:токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|логин(?:а|ом|у|е)?|[A-Za-z0-9_-]{0,64}(?:api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|private[\s_-]?key|token|auth|cookie|session|bearer|jwt|credential|authorization|login|username)[A-Za-z0-9_-]{0,64}))(\s*[|;]\s*|\s+[—–]\s+|[—–])(?!(?:\[)?скрыто)[^\s"',;&}]+/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 разделители | ; и тире без пробелов у остальных подписей */
    .replace(
      /(?<![\p{L}\d_-])((?:парол(?:ь|я|ем|ю|е)|пассфраза|секрет(?:а|ом|у|е)?))(-)(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 тире вплотную после нормализации юникод-дефисов в основном/web scrub */
    .replace(
      /(?<![\p{L}\d_-])((?:токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|логин(?:а|ом|у|е)?|никнейм|ник))(-)(?!(?:\[)?скрыто)[^\s"',;&}]+/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 русская подпись с дефисом вплотную */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)([A-Za-z0-9_-]{0,64}(?:password|passwd|passphrase|secret)[A-Za-z0-9_-]{0,64}|[A-Za-z0-9_-]{0,64}(?:api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|private[\s_-]?key|token|auth|cookie|session|bearer|jwt|credential|authorization|login|username)[A-Za-z0-9_-]{0,64})(-)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9][A-Za-z0-9_-]{5,}/giu,
      '$1$2[скрыто]',
    ); /* ПDH0959D16-ZAL03 английская подпись с дефисом и цифрой в значении, token-count цел */
  out = hideLabelledZF230(out); /* DH0814D16-ZF01..ZF04 */
  out = out.replace(
    /(?<![\p{L}\d_-])(token|secret|password|passwd|passphrase|api[-_]?key|auth|credential|bearer|cookie|session|jwt|ключ|токен|пароль|секрет|логин)([~#!?*+])(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
    '$1$2[скрыто]',
  ); /* DH2106D16-ZIR01 пунктуационный разделитель */
  out = hideIdentityZEL230(out); /* DH1506D16-ZEL01 */

  out = out
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s"']+@/gi, '$1[скрыто]@')
    .replace(
      /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*/g,
      '[скрыто: email]',
    ); /* DH2334D16-ZKM07 почта и userinfo раньше голого группового ключа: группа не съедает локальную часть почты */
  // biome-ignore format: компактная цепочка класса секретов (второй секрет, связка это/is, фразовые подписи)
  out = out
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)(\s+(?:это|is|є|це)\s+)(?!(?:\[скрыто\]|[:=](?:\s|$)|field|fields|started|starting|ended|failed|failure|error|errors|declined|api|поле|поля|началась|начался|завершена|ошибка|ошибки|неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2[скрыто]')
    .replace(/(?<![\p{L}])(private\s+key|secret\s+key|секретный\s+ключ|секретний\s+ключ|pin[-\s]?(?:к[oо]д|kod)|пин[-\s]?(?:к[oо]д|kod)|pin\s+code)(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:\[скрыто\]|[:=](?:\s|$)|field|fields|started|starting|ended|failed|failure|error|errors|declined|api|поле|поля|началась|начался|завершена|ошибка|ошибки|неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]')
    .replace(/(?<![\p{L}])(к[oо]д|code)(\s*[:=]\s*|\s+)(\d{4,12})(?!\d)/giu, '$1$2[скрыто]')
    .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця)){0,2})(\s+)(?!(?:\[скрыто\]|[:=](?:\s|$)|field|fields|started|starting|ended|failed|failure|error|errors|declined|api|поле|поля|началась|начался|завершена|ошибка|ошибки|неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об|wg|wargaming|или|и|а|но|тоже|также|либо)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2$3[скрыто]')
    .replace(/(?<![\p{L}])(логин|токен|ключ|login|username|token)((?:\s+(?:wg|wargaming|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця)){0,2})(\s+(?:это|is)\s+|\s+)(?!(?:\[скрыто\]|[:=](?:\s|$)|field|fields|started|starting|ended|failed|failure|error|errors|declined|api|поле|поля|началась|начался|завершена|ошибка|ошибки|неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об|wg|wargaming|или|и|а|но|тоже|также|либо|в|на|с|со|к|ко|у|о|об|обо|за|из|по|при|над|под|без|до|после|перед|через|верн\p{L}*|резк\p{L}*|правильн\p{L}*|[А-Яа-яЁё]+)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2$3[скрыто]') /* DH2334D16-ZKM06 предлоги/статус/кириллическое слово после ключ/токен/логин — проза, не значение */
    .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:\[скрыто\]|[:=](?:\s|$)|field|fields|started|starting|ended|failed|failure|error|errors|declined|api|поле|поля|началась|начался|завершена|ошибка|ошибки|неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]'); // ПDH0426D16-UZ02/UZ05 второй секрет и фразовые подписи не утекают
  // biome-ignore format: компактно (модуль >600 строк до JN, прирост минимален)
  // П28JN-ZX04/ZX05/ZX07: пробельная подпись персональных идентификаторов (PESEL 4405…), ssh-публичный ключ и user@host без домена, разнесённая пробелами/подчёркиваниями подпись секрета — тот же класс, что формы с [:=]; числа боёв без подписи целы.
  out = out
    .replace(/(?<![A-Za-z0-9])((?:[A-Za-z][ _]){2,}[A-Za-z])(\s*[:=]\s*|\s+)("[^"]*"|'[^']*'|[^\s"',;&}]+)/g, (m, label) => { const flat = label.replace(/[ _]/g, '').toLowerCase(); return ['apikey', 'token', 'password', 'passwd', 'passphrase', 'secret', 'auth', 'cookie', 'session', 'bearer', 'jwt', 'credential', 'privatekey', 'accesstoken', 'refreshtoken', 'licensekey', 'licencekey', 'clientsecret'].includes(flat) ? flat + '=[скрыто]' : m; })
    .replace(/\b(?:ssh-(?:ed25519|rsa|dss|ecdsa(?:-sha2-nistp\d+)?)|ecdsa-sha2-nistp\d+|sk-(?:ssh-ed25519|ecdsa-sha2-nistp\d+)@openssh\.com)\s+[A-Za-z0-9+/=]{16,}(?:\s+\S+@\S+)?/gi, '[скрыто: ключ]')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s"']+@/gi, '$1[скрыто]@') // П28KG28-KO03 userinfo целиком до email-правила: пароль@хост не съедается как email, логин не остаётся
    .replace(/(?<![\p{L}])(снилс|snils|инн|inn)(\s*[:=]?\s*)(?:\d{3}[- ]\d{3}[- ]\d{3}[- ]\d{2}|\d{10,12})/giu, '$1 [скрыто]') // П28KG28-KO04 СНИЛС/ИНН подписью, числа боёв без подписи целы
    .replace(/(?<![\p{L}])(паспорт|passport)(\s*[:=]?\s*)(?:\d{4}[\s-]*)?(?:№|no\.?|#)\s*\d{4,6}/giu, '$1 [скрыто]') // П28KG28-KO04 паспорт с № (NFKC: № -> No) целиком, номер не остаётся
    .replace(/(?<![\p{L}])(pesel|passport|паспорт|dob|date[-_ ]?of[-_ ]?birth|дата\s+рождения|phone|mobile|cellphone|telephone|tel|телефон|мобильный|сотовый)\s+(?!(?:\[)?скрыто)(\+?\d[\d\s./()-]*\d|\d+)/giu, '$1 [скрыто]')
    .replace(/(?<![\p{L}])(pesel|passport|паспорт)\s+(?!(?:\[)?скрыто)([A-Za-z]{1,3}\d[A-Za-z0-9-]{4,})/giu, '$1 [скрыто]')
    .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*/g, '[скрыто: email]');
  // П28KC28-KN06: ключ WG группами через пробел/дефис (форма ввода
  // fixApiKey: ровно 32 hex после чистки) после метки секрета
  // скрывается целиком, а не первой группой; проза без разделителя
  // и коротких hex-слов не съедается (нужен суммарный hex >= 16,
  // при разделителе [:=] метка сама доказывает секрет).
  out = out.replace(
    /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])([A-Za-z0-9_-]{0,64}(?:api[-_]?key|application[_-]?id|access[-_]?token|refresh[-_]?token|token|secret|private[-_]?key|credential|auth|licen[cs]e(?:[-_]?key)?|key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|->|=>)\s*["']?|\s+is\s+|\s+)([0-9a-fA-F]{4,32}(?:[ \t\r\n-]+[0-9a-fA-F]{4,32})+)/gi,
    (m, label, sep, val) =>
      /[:=]|->|=>|\bis\b/.test(sep) || val.replace(/[^0-9a-fA-F]/g, '').length >= 16
        ? label + '=[скрыто]'
        : m,
  );
  // biome-ignore format: компактно (модуль >600 строк, прирост минимален)
  // П29PV29-PV11..PV16: именованные сущности кавычек/скобок, pin/otp/code
  // с is/тире, составные серийники/UUID и персональные идентификаторы,
  // многострочное значение в кавычках, ?pass= и групповой IBAN — до
  // generic-правил, паритет exe/web.
  out = out
    .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/(?<![A-Za-z0-9_-])((?:[A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|api[-_]?key|auth|bearer|signature|licen[cs]e|key|pin|otp|seed)[A-Za-z0-9_-]{0,64}))(["']?\s*[:=]\s*)("[^"]*\n[^"]*"|'[^']*\n[^']*')/gi, '$1=[скрыто]')
    .replace(/\b(pin(?:\s+code)?|otp(?:\s+code)?|verification\s+code|code)(\s+is\s+|\s+-\s+|\s*[-—–]\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|\d[^\s"',;&}\]]*)/gi, '$1=[скрыто]')
    .replace(/(?<![A-Za-z0-9_-])((?:[A-Za-z0-9_-]{0,64}(?:serial|uuid|guid)[A-Za-z0-9_-]{0,64})|(?:hardware|cpu|device|machine|board|disk|system|bios|motherboard)[-_]?id|key[-_]?id|access[-_]?key[-_]?id|ssn|social[-_]?security(?:[-_]?number)?|tax[-_]?id|birthday|birth[-_]?day|geo[-_]?location|mother[-_]?maiden[-_]?name|security[-_]?question)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"';}\]&]+)/gi, '$1=[скрыто]')
    .replace(/(?<![A-Za-z0-9_-])(location)(["']?\s*(?:[:=]|->|=>)\s*)(-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+)/gi, '$1=[скрыто]')
    .replace(/([?&](?:pass|pwd|passwd|password)=)[^&\s"']+/gi, '$1[скрыто]')
    .replace(/\b[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?\b/g, (m) => m.replace(/ /g, '').length >= 15 ? '[скрыто: IBAN]' : m);
  out = hideSecretContainers230(out); // ПDA1046D15-YN02/YN03 до generic-правил
  // biome-ignore format: компактно (модуль >600 строк до LX28, прирост минимален)
  out = out
    // П28LX28-MA01/02/06/10: составные *Code одноразовых кодов (метаданные status/error/country… целы), паритет exe/web (keyMaterial/refresh/access/serialNo/PHPSESSID), голые player/account и private/провайдер — только с явным разделителем, проза и счётчики (playerCount/refreshRate) целы.
    .replace(/(?<![A-Za-z0-9_-])((?:invite|activation|device|reset|pairing|mfa|login|security|verification|access|auth|otp|pin|backup|recovery|confirmation|confirm|magic|session|enrollment|registration|unlock|one[-_]?time)[-_]?code|[A-Za-z][A-Za-z0-9]{1,40}Code|[a-z][a-z0-9]{1,40}[-_]code|key[-_]?material|serial[-_]?no|device[-_]?serial|device[-_]?fingerprint|analytics[-_]?id|diag[-_]?install[-_]?id|ai[-_]?install[-_]?id|php[-_]?sessid|refresh|access|private|deepseek|gemini|openai|anthropic|claude|openrouter|pollinations|groq|mistral|cohere|perplexity|player|account|игрок|аккаунт)(["']?\s*(?:[:=]|->|=>)\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi, (m, label) => /^(?:status|error|http|response|exit|country|language|locale|currency|region|area|dialing|calling|model|product|version|build|check|diagnostic|reason|result|event|type|category|class|mode|format|encoding|charset|color|colour|key|tank|map)[-_]?code$/i.test(label) ? m : label + '=[скрыто]')
    // П28LX28-MA05: CLI-формы пароля классом (mysql/docker/htpasswd/ssh-keygen/openssl и родственные), до generic-правил passwd.
    .replace(/\b(mysql|mariadb|mysqldump)\b([^\r\n]*?\s-p)(?=[^\s-])("[^"]*"|'[^']*'|\S+)/gi, '$1$2[скрыто]') .replace(/\b(mysql|mariadb|mysqldump)\b([^\r\n]*?\s-p\s+)(?![-\s])("[^"]*"|'[^']*'|\S+)/gi, '$1$2[скрыто]') .replace(/\b((?:docker|podman|nerdctl)\s+login\b[^\r\n]*?\s(?:-p|--password)(?:=|\s+))("[^"]*"|'[^']*'|\S+)/gi, '$1[скрыто]') .replace(/\b(htpasswd\s+-\w*n\w*\s+(?:-\w+\s+)*\S+\s+)("[^"]*"|'[^']*'|\S+)/gi, '$1[скрыто]') .replace(/\b(htpasswd\s+-\w*b\w*\s+(?:-\w+\s+)*\S+\s+\S+\s+)("[^"]*"|'[^']*'|\S+)/gi, '$1[скрыто]') .replace(/\b(ssh-keygen\b[^\r\n]*?\s-[NP]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[скрыто]') .replace(/\b(openssl\s+passwd\s+(?:-(?:apr1|1|5|6|md5|crypt|aixmd5)\s+)?)("[^"]*"|'[^']*'|\S+)/gi, '$1[скрыто]') .replace(/\b(openssl\b[^\r\n]*?\s-(?:k|pass|passin|passout|password)(?:=|\s+)(?:pass:)?)("[^"]*"|'[^']*'|\S+)/gi, '$1[скрыто]') .replace(/\b((?:redis-cli\b[^\r\n]*?\s-a|mongosh?\b[^\r\n]*?\s(?:-p|--password)|sqlcmd\b[^\r\n]*?\s-P)(?:=|\s*))("[^"]*"|'[^']*'|\S+)/gi, '$1[скрыто]')
    // П28LX28-MA04: голые форматы ключей целиком, дефисный хвост не остаётся. MA07: RU-телефон 8(…) без подписи.
    .replace(/\b(?:whsec|hf|gsk)_[A-Za-z0-9][A-Za-z0-9_-]{7,}|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9][A-Za-z0-9_-]{7,}|\bxapp-\d+-[A-Za-z0-9][A-Za-z0-9_-]{7,}/g, '[скрыто: ключ]') .replace(/(?<!\d)(?:8|7)[ -]?\(\d{3}\)[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}(?!\d)|(?<!\d)8[ -]\d{3}[ -]\d{3}[ -]\d{2}[ -]\d{2}(?!\d)/g, '[скрыто: телефон]');
  // П28LX28-MA08: base64-payload с секретом внутри скрывается по декодированию (двойной тоже), обычный длинный идентификатор цел.
  // biome-ignore format: компактно (модуль >600 строк до LX28)
  out = out.replace(/(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/][A-Za-z0-9+/_-]{19,4093}={0,2}(?![A-Za-z0-9+/=_-])/g, (cand) => {
    let cur = cand;
    for (let n = 0; n < 2; n += 1) {
      const norm = cur.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
      if (norm.length % 4 === 1) return cand;
      let dec;
      try { dec = Buffer.from(norm, 'base64').toString('utf8'); } catch { return cand; }
      if (/(?:token|password|passwd|secret|api[-_]?key|auth|credential|bearer|private[-_]?key|licen[cs]e|nickname|account[-_]?id|player|invite[-_]?code)\s*[:=]/i.test(dec)) return '[скрыто: ключ]';
      if (!/^[A-Za-z0-9+/=_-]{20,}$/.test(dec.trim())) return cand;
      cur = dec.trim();
    }
    return cand;
  });
  out = out.replace(
    /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/][A-Za-z0-9+/_-]{3,}(?:[ \t]+|\r?\n[ \t]*)[A-Za-z0-9+/_-]{4,}={0,2}(?![A-Za-z0-9+/=_-])/g,
    (cand) => {
      /* DH2106D16-ZIR04 base64, разбитый пробелом/переносом */
      const joined = cand.replace(/\s+/g, '');
      if (joined.length < 20) return cand;
      let cur = joined;
      for (let n = 0; n < 2; n += 1) {
        const norm = cur.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
        if (norm.length % 4 === 1) return cand;
        let dec;
        try {
          dec = Buffer.from(norm, 'base64').toString('utf8');
        } catch {
          return cand;
        }
        if (
          /(?:token|password|passwd|secret|api[-_]?key|auth|credential|bearer|private[-_]?key|licen[cs]e|nickname|account[-_]?id|player|invite[-_]?code)\s*[:=]/i.test(
            dec,
          )
        )
          return '[скрыто: ключ]';
        if (!/^[A-Za-z0-9+/=_-]{20,}$/.test(dec.trim())) return cand;
        cur = dec.trim();
      }
      return cand;
    },
  );
  // П26DR-SR01..SR09: заголовки авторизации целиком и пробельные
  // фразовые метки ДО общих правил, иначе generic съедает схему/первое
  // слово, а значение остаётся. Пробел без разделителя — только
  // токеноподобное значение (цифра/длина/кавычки), проза цела.
  // П27GT-WW01: схема Bearer/Basic чистится ДО правил «ключ=значение»:
  // иначе generic съедает Bearer как значение ключа (token: Bearer …),
  // а сам секрет остаётся в логе. Класс — все составные формы.
  out = out.replace(
    /\b(Bearer|Basic)(\s*[:=]\s*|\s+)(?!(?:\[)?скрыто)([^\s"',;&}\]]+)/gi,
    '$1 [скрыто]',
  );
  out = out.replace(HEADER_SECRET_RE, '$1: [скрыто]');
  // П28KJ28-KR01/KR02: значение односоставной подписи секрета с явным
  // разделителем — до конца строки (хвост фразы не уезжает в отчёт),
  // соседний ключ после , ; | & и закрывающие скобки целы; проза без
  // разделителя (token count вырос) и метаданные (tokenCount,
  // author, hotkey) не режутся. Паритет web.
  out = out.replace(
    /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?[ \t]*(?:=>|->|[:=]))([A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|salt|csrf|hmac|mnemonic|webhook|authorization|licen[cs]e|application[_-]?id|client[_-]?id|analytics[_-]?id|hwid|key|pin|otp|seed|recovery[-_]?code)(?:[-_]?(?:value|code|hash|id|key|token|secret))?)["']?[ \t]*(?:=>|->|[:=])[ \t]*(?![ \t]*(?:\[)?скрыто)(?![ \t]*(?:field|started|starting|ended|empty|missing|invalid|declined|expired|failed|failure|error|required|status)\b)(?:(?![,;|][ \t]*["']?[A-Za-z_][\w-]*["']?[ \t]*[:=]|[ \t]+["']?[A-Za-z_][\w-]*["']?[ \t]*[:=]|&[A-Za-z_][\w-]*=|[}\]])[^\r\n])+/gi, // П28OL28-OL03 пробел в lookahead: backtrack не обходит уже скрытое значение (двойная скобка)
    '$1=[скрыто]',
  );
  out = out.replace(
    /\b((?:wg|wargaming|ssh|gpg)[ -]key|access[ -]key[ -]id|(?:secret|security)[ -]answer|(?:account|player|user|install)[ -]id|serial[ -]number|playerId|userId|installId|securityAnswer|uid|logname)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"'\]}]+)/gi,
    (m, label, sep, val) =>
      /[:=]|->|=>|\bis\b/.test(sep) || /^["']/.test(val) || /\d/.test(val) || val.length >= 12
        ? label + '=[скрыто]'
        : m,
  );
  // П28MI28-MI06: бросающий элемент списка не отменяет остальные секреты.
  const live = liveList230; /* DH0106D17-ZLN30 */
  let liveLen = 0;
  try {
    liveLen = Math.min(live.length || 0, 1000);
  } catch {
    liveLen = 0;
  }
  for (let li = 0; li < liveLen; li += 1) {
    try {
      const sec = String(live[li] || '');
      // EU24-230: krotki liveSecret (>=4, np. PIN) tez scrubowany.
      if (sec && sec.length >= 4) {
        out = out.replace(
          new RegExp(sec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
          '[скрыто: ключ]',
        ); /* DH1814D16-ZGI06 регистр */
        const core230 = sec.replace(/[^A-Za-z0-9]/g, '');
        if (core230.length >= 8) {
          const flex230 = core230
            .split('')
            .map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('[\\s\\-_]*');
          out = out.replace(
            new RegExp('(?<![A-Za-z0-9])' + flex230 + '(?![A-Za-z0-9])', 'gi'),
            '[скрыто: ключ]',
          );
        } /* DH1814D16-ZGI06 группы */
        // Percent-encoded форма того же секрета в URL/логе.
        try {
          // GM07: percent-формы в любом регистре hex и двойное кодирование.
          const enc = encodeURIComponent(sec);
          // П28MI28: pct-нормализация выше уже декодировала %2F/%3D и т.п. —
          // частично декодированная форма живого секрета скрывается тоже.
          const partial = enc.replace(/%([0-9A-Fa-f]{2})/g, (m, h) => pctAscii230(m, h));
          for (const form of [enc, encodeURIComponent(enc), partial]) {
            if (form === sec) continue;
            const pat = form
              .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              .replace(
                /%([0-9A-Fa-f]{2})/g,
                (_m, h) =>
                  '%[' +
                  h[0].toLowerCase() +
                  h[0].toUpperCase() +
                  '][' +
                  h[1].toLowerCase() +
                  h[1].toUpperCase() +
                  ']',
              );
            out = out.replace(new RegExp(pat, 'g'), '[скрыто: ключ]');
          }
        } catch (_e) {
          /* не критично */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e);
        }
        const encodedFormsZMC = (sec) => {
          try {
            if (typeof sec !== 'string' || sec.length < 4 || sec.length > 4096) return [];
            const bytes = new TextEncoder().encode(sec);
            let bin = '';
            bytes.forEach((b) => {
              bin += String.fromCharCode(b);
            });
            const b64 = btoa(bin);
            const url = b64.replace(/\+/g, '-').replace(/\//g, '_');
            const dbl = btoa(b64);
            const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
            return [
              ...new Set([
                b64,
                b64.replace(/=+$/, ''),
                url,
                url.replace(/=+$/, ''),
                dbl,
                dbl.replace(/=+$/, ''),
                hex,
              ]),
            ].filter((f) => f && f !== sec && f.length >= 8);
          } catch (_e) {
            return [];
          }
        }; /* DH0204D17-ZMC05 */
        for (const f of encodedFormsZMC(sec)) {
          if (/^[0-9a-f]{8,}$/.test(f)) out = out.replace(new RegExp(f, 'gi'), '[скрыто: ключ]');
          else if (out.includes(f)) out = out.split(f).join('[скрыто: ключ]');
        } /* DH0204D17-ZMC05 base64/hex живого секрета */
      }
    } catch (_e) {
      /* элемент пропущен, остальные секреты чистятся */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  out = out.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1[скрыто]@');
  // П25DE-RM01: PEM/PGP-блок целиком до фразовых меток, иначе заголовок
  // PRIVATE KEY BLOCK съедается как метка, а тело остаётся.
  out = out.replace(
    /-----BEGIN [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----|$)/gi,
    '[скрыто: ключ]',
  );
  // DH2114-N1: CLI-формы пароля без имени секрета.
  out = out.replace(
    /\b(sshpass\s+(?:-p\s*|--password[=\s]))(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|\S+)/gi,
    '$1[скрыто]',
  );
  out = out.replace(
    /\b((?:curl|wget)\b[^\r\n]*?\s(?:-u|--user)(?:=|\s+)[^\s:'"]+:)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s'"]+)/gi,
    '$1[скрыто]',
  );
  out = out.replace(
    /\b(net\s+user\s+\S+\s+)(?![/*])(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|\S+)/gi,
    '$1[скрыто]',
  );
  out = out.replace(/\b(passwd|pwd)(\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|\S+)/gi, '$1$2[скрыто]');
  // DH2114-N6: IBAN (платёжный идентификатор) не уезжает в диагностику.
  out = out.replace(/\b[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?\b/g, (m) =>
    m.replace(/ /g, '').length >= 15 ? '[скрыто: IBAN]' : m,
  );
  // DH0854-CT01: расширенный путь \\?\C:\Users\<имя> и \\?\UNC\хост\шара\<имя>
  // нормализуем ДО UNC-правила, иначе оно съедает \\?\C: как хост/шару.
  out = out.replace(/\\{2,}\?\\+UNC\\+/gi, '\\\\').replace(/\\{2,}[?.]\\+(?=[A-Za-z]:[\\/])/g, '');
  // DH2114-N4: UNC-путь — хост, шара и сегмент пользователя скрыты.
  // DH0854-CT01: разделители — пробеги слешей (экранированный JSON).
  out = out.replace(
    /(\\\\wsl(?:\.localhost|\$)\\+[^\\\s"']+\\+home\\+)[^\\\s"']+/gi,
    '$1[пользователь]',
  ); // DH1629-KN03 WSL до UNC
  out = out.replace(
    /\\{2,}[^\\/\r\n"']+\\+[^\\/\r\n"']+\\+[^\\/\r\n"']+/g,
    '\\\\[хост]\\[шара]\\[пользователь]',
  );
  out = out.replace(
    /\b(pwd|pass)\s*[:=]\s*(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&]+)/gi,
    '$1=[скрыто]',
  );
  // П25CX-QX01..QX04/QX08: метка секрета с уточнением между меткой и
  // значением (пароль от аккаунта:, код 2FA:, otp code is, код
  // подтверждения из письма), логин/имя пользователя как метка,
  // скобочная метка и стрелка/тире, телефон mobile/тел. — тот же
  // класс, что голые метки выше; проза без разделителя и без
  // токеноподобного значения не съедается.
  out = out.replace(
    /(?<![\p{L}])(пароль|пассфраза|password|passphrase)((?:\s+(?:от|для|из|пользователя|аккаунта|входа|сети|почты|приложения|wi-?fi|учётной\s+записи|учетной\s+записи)){1,3})(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b|invalid\b))("[^"]*"|'[^']*'|[^\r\n]+)/giu,
    (m, label, qual, sep, val) =>
      /[:=]|->|=>|\bis\b/.test(sep) ||
      /^["']/.test(val) ||
      /\d/.test(val.split(/\s+/)[0]) ||
      val.split(/\s+/)[0].length >= 12
        ? label + qual + ' [скрыто]'
        : m,
  );
  out = out.replace(
    /(?<![\p{L}])(одноразовый\s+код|код\s+(?:2fa|подтверждения|доступа|проверки|верификации|безопасности)|2fa\s+code|otp(?:\s+code)?|totp(?:\s+code)?|one[- ]time\s+code|verification\s+code|код)((?:\s+(?:из|для|от|в|на)\s+[\p{L}]+|\s+(?:письма|приложения|смс|sms|почты|аккаунта))*)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?скрыто)\d{4,8}\b/giu,
    '$1$2 [скрыто]',
  );
  out = out.replace(
    /(?<![\p{L}])(username|user[-_ ]?name|login|user|логин|имя\s+пользователя|имя\s+учётной\s+записи|имя\s+учетной\s+записи)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
    '$1=[скрыто]',
  );
  // П27FP-XH01..XH08: фразовые и подписанные персональные данные
  // целиком ДО однословных generic-правил, иначе первое слово
  // съедается, а хвост (пароль-фраза, ник, адрес) уезжает в отчёт.
  // Значение-поле останавливается на , ; } ], адрес и пароль — до
  // конца строки (свободная форма с запятыми), кавычки — целиком.
  out = out.replace(
    /\b(password|passwd|pwd|passphrase|passcode)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+)(?!(?:\[)?скрыто)(?!(?:field|started|starting|ended|empty|missing|invalid|declined|expired|failed|failure|error|required|status)\b)(?:"[^"]*"|'[^']*'|[^\r\n]+)/gi,
    '$1=[скрыто]',
  );
  // П28JF-ZP10: клан целиком — тег в скобках и название после него, до следующего ключа.
  out = out.replace(
    /(?<![\p{L}])(clan[-_ ]?(?:tag|name|id)|clanTag|clanName|clan)(["']?\s*(?:[:=]|->|=>)\s*)\[[^\]\r\n]*\](?:(?!\s+[A-Za-z_][\w-]*\s*[:=])[^\r\n,;}])*/giu,
    '$1=[скрыто]',
  );
  out = out.replace(
    /(?<![\p{L}])(nickname|player[-_ ]?name|имя\s+игрока|никнейм|username|user[-_ ]?name|login|логин|имя\s+пользователя|first[-_ ]?name|last[-_ ]?name|full[-_ ]?name|date[-_ ]?of[-_ ]?birth|birth[-_ ]?date|дата\s+рождения|dob|pesel|passport|паспорт|снилс|snils|инн|inn|lat|lon|lng|latitude|longitude|широта|долгота|phone|mobile|clan[-_ ]?(?:tag|name|id)|clanTag|clanName|clan)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\r\n,;}\]]+)/giu,
    '$1=[скрыто]',
  );
  out = out.replace(
    /(?<![\p{L}])(address|адрес|coords|coordinates|координаты)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b|invalid\b))("[^"]*"|'[^']*'|[^\r\n]+)/giu,
    '$1=[скрыто]',
  );
  out = out.replace(
    /\b(mac[-_ ]?address|macAddress)(["']?\s*[:=]\s*["']?|\s+)(?!(?:\[)?скрыто)(?:[0-9A-Fa-f]{12}|(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2})/gi,
    '$1=[скрыто]',
  );
  // П27FP-XH08: голый международный телефон без подписи; версии,
  // счётчики и одиночные дельты вида «+100 200» не трогаем.
  out = out.replace(
    /\+\d{1,3}(?:[ -]\d{2,4}){2,4}\b|\+\d{1,3}[ -]?\(\d{2,4}\)(?:[ -]\d{2,4}){1,3}\b|\+\d{9,15}\b/g,
    '[скрыто: телефон]',
  );
  // П25DE-RM03: составное имя секрета с хвостом (auth-token-value,
  // my_token_value) целиком до тире-правила, иначе хвост съедался как
  // значение, а настоящее значение оставалось. Метаданные-хвосты целы.
  out = out.replace(
    /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|auth|cookie|session|credential|jwt|api[-_]?key|private[-_]?key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    (m, name, sep, val) =>
      // П27HP-ZF01: длинное составное имя с цифрой — само значение токена
      // (Obs…TokenValue_123…), а не подпись: скрывается целиком, хвост цел.
      name.length >= 24 && /\d/.test(name) && /[_-]/.test(name)
        ? '[скрыто]' + sep + val
        : /^(?:author(?:[_-]?name|s)?|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey|authorization|cookie)$/i.test(
              name,
            ) ||
            /(?:Count|Counts|Total|Length|Size|Timeout|Expiry|Policy|Method|Type|Status|Enabled|Required|Attempts|Limit)$/.test(
              name,
            ) ||
            /[-_](?:count|counts|total|length|size|timeout|expiry|policy|method|type|status|enabled|required|attempts|limit)$/i.test(
              name,
            ) ||
            (!/[:=]|->|=>|\bis\b/.test(sep) && !/[-_]/.test(name))
          ? m
          : name + '=[скрыто]',
  );
  out = out.replace(
    /[[(]\s*(token|secret|password|passwd|api[_-]?key|access[_-]?token|auth|session|cookie|credential|jwt|otp|pin)\s*[\])]\s*(?:[:=]|->|=>|-)?\s*(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    '$1=[скрыто]',
  );
  out = out.replace(
    /\b(token|secret|password|passwd|api[_-]?key|access[_-]?token|auth|session|cookie|credential|jwt)\s*(?:->|=>|-)\s*(?![A-Za-z0-9_-]*=\[скрыто\])(?!(?:count|counts|total|length|size|timeout|expiry|policy|method|type|status|enabled|required|attempts|limit)(?:\s|$))(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    '$1=[скрыто]',
  );
  // П25DI-RU06: подпись вида smtpPass/ftpPass/db_pass — секрет везде;
  // compass (строчный pass без разделителя) не трогаем, проза пробельной
  // формы без цифры/длины цела.
  out = out.replace(
    /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{1,64}(?:Pass|[_-]pass))(["']?\s*[:=]\s*["']?|\s+)(?!(?:\[)?скрыто)([^\s,"'&;}\]]+)/g,
    (m, name, sep, val) =>
      /[:=]/.test(sep) || /\d/.test(val) || val.length >= 16 ? name + '=[скрыто]' : m,
  );
  // П25CQ-PZ01/PZ02: ключ WG/Wargaming, токен доступа, sms code,
  // пин-код, ответ на секретный вопрос, голый seed — тот же класс.
  // П25CM-PS01..PS04: многословные подписи секрета целиком до конца
  // строки ДО общих правил, иначе первое слово/группа съедается, а
  // хвост ключа/фразы уезжает в отчёт. Пробельная форма без двоеточия
  // — только при форме значения секрета (группы, числовой код, фраза
  // из 3+ слов), обычная проза («ключ лицензии неверный») цела.
  out = out.replace(
    /(?<![\p{L}])(ключ\s+(?:лицензии|активации|wg|wargaming)|лицензионный\s+ключ|токен\s+доступа|код\s+активации|код\s+подтверждения|одноразовый\s+код|код\s+из\s+смс|sms\s+code|пин[-\s]код|ответ\s+на\s+секретный\s+вопрос|seed|пароль|пассфраза|activation\s+(?:code|key)|licen[cs]e\s+(?:code|key)|recovery\s+(?:code|phrase)|seed\s+phrase|mnemonic\s+phrase|backup\s+codes?|auth\s+codes?|security\s+codes?|verification\s+codes?)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b|invalid\b))("[^"]*"|'[^']*'|[^\r\n]+)/giu,
    (m, label, sep, val) => {
      if (/[:=]|->|=>|\bis\b/.test(sep) || /^["']/.test(val)) return label + ' [скрыто]';
      const v = val.trim();
      const groups = /^[A-Za-z0-9]{4}(?: [A-Za-z0-9]{4}){1,}(?:\s|$)/.test(v);
      const numericCode = /код/.test(label) && /^\d{4,8}(?:\s|$)/.test(v);
      const phrase = /phrase/.test(label) && v.split(/\s+/).length >= 3;
      const tokenLike = /\d/.test(v.split(/\s+/)[0]) || v.split(/\s+/)[0].length >= 16;
      return groups || numericCode || phrase || tokenLike ? label + ' [скрыто]' : m;
    },
  );
  // JH04/CI02-230: пароль/пассфраза-фраза целиком до конца строки.
  out = out.replace(
    /\b(password|passwd|pwd|passphrase|passcode)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+)(?!(?:\[)?скрыто)(?!(?:field|started|starting|ended|empty|missing|invalid|declined|expired|failed|failure|error|required|status)\b)(?:"[^"]*"|'[^']*'|[^\r\n]+)/gi,
    '$1=[скрыто]',
  );
  // CD-HB11: метки активационного кода/ключа лицензии — значение скрыто.
  out = out.replace(
    /(?<![A-Za-z0-9_А-Яа-яЁё])(activation\s+(?:code|key)|licen[cs]e\s+code|код\s+активации|ключ\s+(?:лицензии|активации)|лицензионный\s+ключ)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    // П25CM-PS01: пробельная форма — только токеноподобное значение,
    // проза «ключ лицензии неверный» не съедается.
    (m, label, sep, val) =>
      /[:=]|->|=>|\bis\b/.test(sep) || /^["']/.test(val) || /\d/.test(val) || val.length >= 12
        ? label + ' [скрыто]'
        : m,
  );
  // П25CA-OH03/OH05: фразовые метки секрета и коды — значение целиком до
  // конца строки (seed/mnemonic/recovery phrase: каждое слово — часть
  // секрета; backup codes/auth code не оставляют хвост групп).
  out = out.replace(
    /\b((?:seed|recovery|mnemonic)[ -]phrase|backup[ -]codes?|auth[ -]codes?|recovery[ -]codes|security[ -]codes|verification[ -]codes)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+)(?!(?:\[)?скрыто)(?:"[^"]*"|'[^']*'|[^\r\n]+)/gi,
    '$1=[скрыто]',
  );
  // П25CA-OH04: ключ пробельными группами после подписи целиком — ДО
  // общих пробельных меток, иначе license key: съедает только 1-ю группу.
  out = out.replace(
    /\b((?:[A-Za-z0-9_-]{0,64}(?:licen[cs]e|activation|key)[A-Za-z0-9_-]{0,64}|licen[cs]e\s+key|activation\s+(?:code|key))\s*[:=]\s*)[A-Z0-9]{4}(?: [A-Z0-9]{4}){3}\b/gi,
    '$1[скрыто: ключ лицензии]',
  );
  // Фаза 32: seed/mnemonic/recovery phrase прячут хвост строки
  // целиком (fail-closed, паритет web PS01), а не одно слово.
  out = out.replace(/\b((?:seed|mnemonic|recovery)[ -]phrase)\b[^\r\n]*/gi, '$1=[скрыто]');
  // Формы с пробелом в имени: license key: / api key = / application id …
  // CI02-230: кавычки с пробелами целиком (api-key: "SECRET VALUE 123").
  out = out.replace(
    /\b(?:(licen[cs]e|api|access|refresh|private|secret|session|application)[ -](key|token|id)|(seed|recovery|mnemonic)[ -](phrase|code)|(backup|one[- ]time|verification|security|auth)[ -](codes?))\b(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"'\]}]+)/gi, // GH01-230: пробельные фразовые метки
    // Фаза 32: seed/mnemonic/recovery phrase — fail-closed целиком
    // (паритет web PS01 фазы 31), статусная проза не сохраняется.
    (m, a, b, c, d, e, f, sep, val) =>
      (a ? a + ' ' + b : c ? c + ' ' + d : e + ' ' + f) + '=[скрыто]',
  );
  // KW02-230: PEM-блок приватного ключа целиком, не по строкам.
  out = out.replace(
    /-----BEGIN [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----|$)/gi, // П25CF-OX02 PEM малыми буквами тоже
    '[скрыто: ключ]',
  );
  out = out.replace(HEADER_SECRET_RE, '$1: [скрыто]');
  // DH1629-KN02/KN06/KN08: пробельная форма и разделители -/->/перевод
  // строки/скобки для имён ключей ИИ, ника, account_id и контекстных ID —
  // до generic-правил, иначе разделитель съедался как значение.
  out = out.replace(
    /\b(api[_-]?key|aiKey|geminiKey|analyticsKey|discordClientId|nickname|account[_-]?id|diagInstallId|aiInstallId|rolloutSeedId|analyticsId|hwid[-_]?hash)(["']?\s*(?:[:=;|]|->|=>)\s*|\s+-\s+|\s*\n\s*|\s*\[\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    '$1=[скрыто]',
  );
  // DH1629-KN01: IPv4/IPv6 и имя компьютера не уезжают в лог/отчёт;
  // версии 2.3.0 (3 части) и время не трогаем.
  out = out.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (m, off, str) =>
    // DH1629-KN01: четырёхчастная версия по метке (ver 2.1.10.27) — не IP.
    /(?:version|ver|версия|appVersion)["']?\s*[:=]?\s*["']?$/i.test(
      str.slice(Math.max(0, off - 24), off),
    )
      ? m
      : m.split('.').every((o) => +o <= 255)
        ? '[скрыто: ip]'
        : m,
  );
  out = out.replace(
    /\[([0-9a-f]*:[0-9a-f:]+)\]|\b[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){2,7}\b|\b[0-9a-f]{0,4}::[0-9a-f:]*[0-9a-f]\b/gi,
    (m, g1) => {
      const v = g1 || m;
      return /[a-f]/i.test(v) || v.includes('::') ? (g1 ? '[[скрыто: ip]]' : '[скрыто: ip]') : m;
    },
  );
  out = out.replace(
    /\b(host(?:name)?|computer(?:name)?)(["']?\s*[:=]\s*|\s+)(?!(?:\[)?скрыто|unreachable\b|unavailable\b|unknown\b|missing\b|expired\b|error\b|failed\b)([A-Za-z0-9][A-Za-z0-9_-]{2,})/gi,
    '$1=[скрыто]',
  );
  out = out.replace(/\b(?:DESKTOP|LAPTOP)-[A-Z0-9]{4,}\b/gi, '[скрыто: компьютер]');
  // DH1629-KN03: относительный home/<имя> и тильда ~<имя>/ — паритет web.
  out = out.replace(/(^|[\s"'(])home\/[^/\s"']+/g, '$1home/[пользователь]');
  out = out.replace(/(^|[\s"'(])~\/[^/\s"']+/g, '$1~/[пользователь]'); // ПDH0009D16-SF05
  out = out.replace(/(^|[\s"'(])~[^/\s"']+(?=\/)/g, '$1~[пользователь]');
  // ПDH0009D16-SF09: ник/логин пробельной формой (title explainProblems
  // «ник <значение>») — как ник: с разделителем.
  out = out.replace(
    /(?<![\p{L}])(никнейм|ник|логин)(\s+)(?!(?:\[)?скрыто)(\S+)/giu,
    '$1$2[скрыто]',
  );
  // GM03/CI01-230: заголовок через пробел; разделитель не съедается как значение.
  out = out.replace(
    /\b(x-[a-z0-9-]*(?:api[-_]?key|auth|token)|api[-_]?key|access[-_]?token)\s+(?![=:])[^\s"',;&]+/gi,
    '$1 [скрыто]',
  );
  // П27HL-YI03: секрет сегментом пути URL и подписанная ссылка —
  // паритет web SECRET_PATH_RE и шире: /token/, /reset/, /verify/,
  // /magic/ и родственные сегменты, параметры sig/state/nonce.
  // Действующий reset/magic-credential из лога в отчёт не уезжает.
  out = out.replace(
    /(\/(?!(?:author|token[_-]?count|hotkey)\/)[A-Za-z0-9_-]{0,64}(?:token|reset|verify|verification|magic|confirm|activate|activation|invite|password[-_]?reset|reset[-_]?password|(?:api|private|license)[_-]?key|(?:access|refresh)[_-]?token|secret|auth|cookie|bearer|jwt|pass(?:word|wd|code)|(?:security|access)[_-]?code|magic[-_]?link|key|session|hwid|otp|pin|csrf|signature|player|profile|users?|member)[A-Za-z0-9_-]{0,64}\/)[^/?#\s"']+/gi,
    '$1[скрыто]',
  );
  // ПDH0009D16-SF08: голый сегмент без схемы URL (token/<значение> в
  // начале/после пробела) — как полная URL-форма выше.
  out = out.replace(
    /(^|[\s"'(])((?:token|secret|key|auth|session|private)\/)(?!(?:\[)?скрыто)[^\s/?#"']+/gi,
    '$1$2[скрыто]',
  );
  out = out
    .replace(
      /([?&#](?:sig|signature|state|nonce|code|token|key|auth|name|search|tag|player|profile|nickname|login|username)=)[^&\s"']+/gi, // П28NH28-NH03/NH07
      '$1[скрыто]',
    )
    .replace(
      /(?<![\p{L}])(tag|clan[-_ ]?tag|тег(?:\s+клана)?)(\s*[:=]\s*)(\[[^\]]*\]|[^\s"',;&}\]]+)/giu,
      '$1$2[скрыто]',
    ); // П28NH28-NH07 тег клана
  out = out.replace(BARE_QUERY_SECRET_RE, '$1[скрыто]');
  // JX10-230: голые pin/otp — только целым словом (shipping не трогаем).
  out = out.replace(
    /\b(pin|otp)(["']?\s*[:=]\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    '$1=[скрыто]',
  );
  // ФF-230: authorization=Basic <v> — схема+значение целиком, иначе generic-правило съедало только 'Basic' и значение оставалось.
  out = out.replace(/\b(authorization\s*[:=]\s*)(?:bearer|basic|token)\s+\S+/gi, '$1[скрыто]');
  // DH1459-IW02/П25CA-OH04: групповое правило ключа — выше, до пробельных меток.
  out = out
    .replace(SECRET_XML_RE, '<$1>[скрыто]</$1>')
    .replace(SECRET_VALUE_RE, (m, name, val) =>
      /^(?:ключ|токен)(?:\s+[а-яё]+)?$/i.test(name) && /^[А-Яа-яЁё]+$/.test(val)
        ? m
        : name + '=[скрыто]',
    ); /* DH2334D16-ZKM06 «ключ: резкий скачок» — проза каталога; пароль/секрет кириллицей прячутся */
  out = out.replace(BARE_NAME_SECRET_RE, '$1=[скрыто]');
  // DH1459-IW01: запятая — разделитель только для токен-подобного
  // значения (цифра или >=20 символов): список полей цел.
  out = out.replace(
    new RegExp(
      '(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)\\s*,)(' +
        SECRET_NAME_SRC +
        '|key|auth|sid|xsrf)\\s*,\\s*(?!(?:\\[)?скрыто)(?:(?=[^\\s,;&}]*\\d)[^\\s,;&}]+|[A-Za-z0-9_-]{20,})',
      'gi',
    ),
    '$1=[скрыто]',
  );
  // DH1406-IB01: пробельная форма голых имён (token <значение>), как clean()
  // секций; allowlist счётчиков token count/counts жив.
  out = out
    .replace(
      /\b(token|password|passwd|passphrase|secret|api[_-]?key|licen[cs]e[_-]?key|licen[cs]e(?!\s+(?:code|key)\b)|session|cookie|hwid|application[_-]?id|x-api-key)\b["']?\s+(?:is\s+)?["']?(?!(?:\[)?скрыто|counts?\b|field\b|started\b|starting\b|ended\b|expired\b|failed\b|failure\b|error\b|missing\b|empty\b|invalid\b|declined\b|required\b|status\b|(?:->|=>|[-–—:=])(?:\s|$))[^\s"'\]}&;]+/gi,
      '$1=[скрыто]',
    )
    .replace(/(--(?:key|code))\s+(?!(?:\[)?скрыто)[^\s"'\]}&;]+/gi, '$1=[скрыто]'); // П28NH28-NH06
  out = out.replace(HWID_VALUE_RE, '$1$2[скрыто: id устройства]');
  out = out.replace(SECRET_ENCODED_RE, '$1%3D[скрыто]');
  out = out.replace(BEARER_RE, '$1[скрыто]');
  out = out.replace(/(Basic(?:\s*[:=]\s*|\s+))[A-Za-z0-9+/=]+/gi, '$1[скрыто]');
  for (const re of BARE_SECRET_RES) out = out.replace(re, '[скрыто: ключ]');
  out = out.replace(BS_KEY_RE, '[скрыто: ключ лицензии]'); // П25CU-QM01: BS-форма раньше групповой, пятая группа не остаётся
  out = out.replace(LICENSE_KEY_RE, '[скрыто: ключ лицензии]');
  out = out.replace(BARE_LICENSE_KEY_RE, '[скрыто: ключ лицензии]');
  out = out.replace(/\bS-\d+-\d+(?:-\d+)+\b/gi, '[скрыто: sid]'); // П24BK-NH05 Windows SID
  out = out.replace(UUID_RE, '[скрыто: id устройства]');
  out = out.replace(HEX32_RE, '[скрыто: похож на ключ]');
  out = out.replace(EMAIL_RE, '[скрыто: email]');
  out = out.replace(WIN_USER_RE, '$1$2[пользователь]');
  out = out.replace(APPDATA_USER_RE, '$1[пользователь]$2');
  out = out.replace(HOME_USER_RE, '$1[пользователь]');
  // DH1549-JO01/JO04-JO06: русские метки секретов и PII — паритет exe/web:
  // ключ/пароль/токен/секрет, fingerprint/installId/deviceId, IBAN,
  // карта по Luhn, телефон по метке, геокоординаты.
  out = out.replace(
    /(?<![\p{L}])(ключ(?:\s+api)?|пароль|токен|секрет|код\s+доступа|cvv|cvc|fingerprint|install[-_]?id|device[-_]?id|machine[-_]?id)(["']?\s*[:=]\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
    // Пробельная форма — только токеноподобное значение: «ключ неверный» проза, не секрет.
    (m, label, sep, val) =>
      /^(?:ключ|токен)$/i.test(label) &&
      /^[А-Яа-яЁё]+$/.test(
        val,
      ) /* DH2334D16-ZKM06 «ключ: резкий скачок» — проза; пароль/секрет кириллицей прячутся как раньше */
        ? m
        : /[:=]/.test(sep) || /\d/.test(val) || val.length >= 16 || /^["']/.test(val)
          ? label + '=[скрыто]'
          : m,
  );
  out = out.replace(/\b[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?\b/g, (m) =>
    m.replace(/ /g, '').length >= 15 ? '[скрыто: IBAN]' : m,
  );
  out = out.replace(/\b\d{13,19}\b/g, (m) => {
    let sum = 0;
    for (let i = 0; i < m.length; i += 1) {
      let d = m.charCodeAt(m.length - 1 - i) - 48;
      if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
      sum += d;
    }
    return sum % 10 === 0 ? '[скрыто: карта]' : m;
  });
  out = hideGroupedCards230(out); // ПDA1046D15-YN08
  out = out.replace(
    /(?<![\p{L}])(тел(?:ефон)?\.?|tel(?:ephone)?\.?|phone|mobile|cell(?:phone)?|моб(?:ильный)?|сотовый)(["']?\s*[:=]\s*|\s+)\+?[\d][\d\s()-]{6,}\d/giu, // П25CX-QX08
    '$1=[скрыто]',
  );
  out = out.replace(
    /(?<![\p{L}])(lat|lon|lng|latitude|longitude|широта|долгота)(\s*[:=]\s*)-?\d{1,3}(?:[.,]\d+)?/giu,
    '$1$2[скрыто]',
  );
  // Личные метки пробелом и короткая форма nick — тот же класс, что с [:=].
  out = out.replace(
    /(?<![A-Za-z0-9_-])(nick)(["']?\s*(?:[:=]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    '$1=[скрыто]',
  );
  out = out.replace(
    /(?<![A-Za-z0-9_-])(player[-_ ]?id|account[-_ ]?id|account|player)(\s+)(?=\d{5,}\b)\d+/gi,
    '$1$2[скрыто]',
  );
  out = out.replace(
    /(?<![\p{L}])(lat|lon|lng|latitude|longitude|широта|долгота)(\s+)-?\d{1,3}[.,]\d+/giu,
    '$1$2[скрыто]',
  );
  out = out.replace(
    /\b(serial(?:num(?:ber)?)?|serial[-_ ]?no|device[-_ ]?serial)(["']?\s*(?:[:=]|->|=>)\s*|\s+)(?!(?:\[)?скрыто)([A-Za-z0-9][A-Za-z0-9_-]{7,})/gi,
    '$1=[скрыто]',
  );
  out = out.replace(
    /(?<![\p{L}])(тег(?:\s+клана)?|clan[-_ ]?tag|tag)(\s*[:=]\s*)(?!(?:\[)?скрыто)(\[[^\]]*\]|[^\s"',;&}\]]+)/giu,
    '$1$2[скрыто]',
  );
  out = out.replace(/<@[!&]?\d{5,}>/g, '[скрыто]');
  out = hideLabelledZJR230(out); // DH2226D16-ZJR01..ZJR06
  out = hideZLN230(out); /* DH0106D17-ZLN повторный классовый проход */
  return out;
}

// Структурная чистка объекта (masteryDiag и т.п.): секретные ключи вырезаются по имени на любой глубине, строки — scrubText. Regex по
// JSON-строке вложенный access_token не ловил.
const SAFE_ERR_NAMES_ZGM = new Set(
  'Error TypeError RangeError ReferenceError SyntaxError URIError EvalError AggregateError AbortError TimeoutError DOMException RendererError IntegrityCheckError IntegrityCheckFailed IntegrityRepair IntegrityRepairFailed NotAllowedError NotFoundError QuotaExceededError SecurityError InvalidStateError NetworkError DataError EncodingError NotSupportedError UnknownError InternalError'.split(
    ' ',
  ),
); /* DH1826D16-ZGM02 */
const SAFE_ERR_CODES_ZGM = new Set(
  'EACCES EADDRINUSE ECONNABORTED ECONNREFUSED ECONNRESET EEXIST EINVAL EIO EISDIR EMFILE ENAMETOOLONG ENFILE ENOENT ENOMEM ENOSPC ENOTDIR ENOTEMPTY EPERM EPIPE EPROTO EROFS ETIMEDOUT EXDEV EDQUOT EBADF EBUSY EFSYNC ESTOREIO ABORT_ERR ERR_ABORTED ERR_ACCESS_DENIED ERR_BLOCKED_BY_CLIENT ERR_BUFFER_TOO_LARGE ERR_CANCELED ERR_CERT_AUTHORITY_INVALID ERR_CONNECTION_CLOSED ERR_CONNECTION_REFUSED ERR_CONNECTION_RESET ERR_CONNECT_TIMEOUT ERR_FILE_NOT_FOUND ERR_INTERNET_DISCONNECTED ERR_INVALID_ARGUMENT ERR_INVALID_ARG_TYPE ERR_INVALID_CHAR ERR_INVALID_URL ERR_METHOD_NOT_SUPPORTED ERR_NAME_NOT_RESOLVED ERR_NETWORK_CHANGED ERR_TIMED_OUT ERR_TOO_MANY_REDIRECTS ERR_UNKNOWN_URL_SCHEME ERR_UNSAFE_PORT ERR_UNSAFE_REDIRECT ERR_UPDATER_INVALID_RELEASE_FEED ERR_UPDATER_INVALID_VERSION ERR_UPDATER_CHANNEL_FILE_NOT_FOUND ERR_UPDATER_ASSET_NOT_FOUND ERR_UPDATER_SIGNATURE_VERIFICATION_FAILED ACCOUNT_CHANGED_QI BAD_DATA BULKHEAD_FULL CIRCUIT_OPEN EMPTY_DATA PROBE_TIMEOUT WG_META_SYSTEMIC_EMPTY WG_RATE_LIMIT_LOCAL WG_STATUS'.split(
    ' ',
  ),
); /* DH1826D16-ZGM02 */
function scrubObjectInner230(value, liveSecrets, depth, seen) {
  // П28NH28-NH10
  // JX14-230: отрицательная/NaN глубина зажимается в 0 — циклический объект не уходит в бесконечную рекурсию мимо капа.
  const d =
    typeof depth === 'number' && Number.isFinite(depth) ? Math.max(0, Math.floor(depth)) : 0;
  if (d > 8) return '[скрыто: глубина]';
  // JX13-230: Error — не {}: имя/сообщение (scrub) сохраняются.
  if (value instanceof Error) {
    const safeErrStr = (k, fallback) => {
      try {
        return String(value[k] || fallback);
      } catch {
        return fallback;
      }
    };
    const rawErrNameZGM = safeErrStr('name', 'Error').trim();
    const out = {
      name: SAFE_ERR_NAMES_ZGM.has(rawErrNameZGM) ? rawErrNameZGM : 'Error' /* DH1826D16-ZGM02 */,
      message: scrubText(safeErrStr('message', '').slice(0, 1000), liveSecrets),
    };
    let rawCode;
    try {
      rawCode = value.code;
    } catch {
      rawCode = undefined;
    }
    if (typeof rawCode === 'string' && SAFE_ERR_CODES_ZGM.has(rawCode.trim()))
      out.code = rawCode.trim(); /* DH1826D16-ZGM02 */
    else if (
      typeof rawCode === 'number' &&
      Number.isInteger(rawCode) &&
      rawCode >= 100 &&
      rawCode <= 599
    )
      out.code = String(rawCode); /* DH1826D16-ZGM02 */
    // П24M-1276: cause не перечисляется — JSON.stringify первопричину молча терял, отчёт видел только обёртку. Идём явно тем же scrubObject: кап глубины d>8 режет цикл и цепочку из
    // 100, секрет корня чистится на своём уровне. AggregateError.errors — независимые отказы одной операции, кап 20.
    let rawCause;
    try {
      rawCause = value.cause;
    } catch {
      rawCause = undefined;
    }
    if (rawCause !== undefined) out.cause = scrubObject(rawCause, liveSecrets, d + 1, seen);
    let rawErrors;
    try {
      rawErrors = value.errors;
    } catch {
      rawErrors = undefined;
    }
    if (Array.isArray(rawErrors) && rawErrors.length)
      out.errors = rawErrors.slice(0, 20).map((e) => scrubObject(e, liveSecrets, d + 1, seen));
    return out;
  }
  if (typeof value === 'string') return scrubText(value, liveSecrets);
  // П28MI28-MI05: все view/ArrayBuffer — бинарные данные, не байты по индексам и не {}.
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return '[скрыто: бинарные данные]';
  if (
    value instanceof Promise ||
    value instanceof RegExp ||
    value instanceof WeakMap ||
    value instanceof WeakSet ||
    (typeof URL !== 'undefined' && value instanceof URL) ||
    (typeof URLSearchParams !== 'undefined' && value instanceof URLSearchParams)
  )
    return '[скрыто: не объект данных]'; // П28NH28-NH11
  // ПBM17: не-JSON значения не роняют JSON.stringify отчёта.
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'boolean') return value; // П28NH28-NH02
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value != null && typeof value !== 'object') return null; // function/symbol/undefined
  if (Array.isArray(value)) {
    // KW12-230: элемент по индексу под guard'ом (slice/map вызывали getter).
    const out = [];
    let len = 0;
    let total = 0;
    try {
      total = value.length || 0;
      len = Math.min(total, 200);
    } catch {
      return '[скрыто: getter]';
    }
    for (let i = 0; i < len; i += 1) {
      let v;
      try {
        v = value[i];
      } catch {
        out.push('[скрыто: getter]');
        continue;
      }
      try {
        // GM05: пара [имя, значение] заголовка — значение секретно по имени.
        let head;
        try {
          head = Array.isArray(v) && v.length >= 2 ? v[0] : null;
        } catch {
          head = null;
        }
        if (
          typeof head === 'string' &&
          (secretKeyName230(head) ||
            ZF_OBJECT_KEY_RE230.test(head) ||
            DEVICE_KEY_NAME_RE.test(head) ||
            PERSONAL_KEY_NAME_RE.test(head) ||
            LX_OBJECT_KEY_RE.test(head) || // П28LX28-MA03
            /^(?:auth|authorization|cookie|set-cookie|key|bearer|signature|pin|otp|salt|webhook)$/i.test(
              head,
            ))
        ) {
          const rest = [];
          for (let j = 2; j < Math.min(v.length, 200); j += 1) {
            try {
              rest.push(scrubObject(v[j], liveSecrets, d + 1, seen));
            } catch {
              rest.push('[скрыто: getter]');
            }
          }
          out.push([head, '[скрыто]', ...rest]);
        } else {
          out.push(scrubObject(v, liveSecrets, d + 1, seen));
        }
      } catch {
        out.push('[скрыто: getter]');
      }
    }
    // П25DE-RM09: усечение сверх капа помечено, отчёт не выглядит полным.
    if (total > 200) out.push('[усечено: кап 200, всего ' + total + ']');
    return out;
  }
  // EU23-230: Map/Set nie znikaja po cichu w {} — scrubujemy wpisy.
  if (value instanceof Map) {
    const out = {};
    let i = 0;
    const mapTotal = value.size; // П25DE-RM09
    for (const [k, v] of value) {
      if (i++ >= 200) break;
      // П28MI28-MI08: объектный/symbol-ключ не схлопывается в [object Object]
      // и не уезжает описанием; числовой id-ключ скрыт, как поле accountId.
      const ks =
        typeof k === 'string' || typeof k === 'boolean' || typeof k === 'bigint'
          ? String(k)
          : typeof k === 'number' && !(Math.abs(k) >= 100000)
            ? String(k)
            : '[скрыто: ключ ' + i + ']';
      const keyIsSecret =
        // П24Q-1279: environmentVariables (process.report) — сырой env целиком, режется по имени до чтения.
        /^environment[_-]?variables$/i.test(ks) ||
        secretKeyName230(ks) ||
        ZF_OBJECT_KEY_RE230.test(ks) ||
        DEVICE_KEY_NAME_RE.test(ks) ||
        PERSONAL_KEY_NAME_RE.test(ks) ||
        LX_OBJECT_KEY_RE.test(ks) || // П28LX28-MA03
        /^(?:pin|otp|auth|key|bearer|signature)$/i.test(ks) ||
        /(?:secret|token(?!Count$)|password|passwd|credential)/i.test(ks) || // KX05-230: tokenCount жив
        (typeof k === 'number' && Math.abs(k) >= 100000); // П28MI28-MI08
      let val;
      try {
        val = keyIsSecret ? '[скрыто]' : scrubObject(v, liveSecrets, d + 1, seen);
      } catch {
        val = '[скрыто: getter]';
      }
      // DH0106D17-ZLN05: секрет-значение как ключ Map не уезжает дословно.
      let mapKey =
        scrubText(ks, liveSecrets) !== ks ||
        (/^[A-Za-z0-9._~+/=-]{12,}$/.test(ks) && /\d/.test(ks) && /[A-Za-z]/.test(ks))
          ? '[скрыто]'
          : ks;
      if (Object.hasOwn(out, mapKey)) mapKey = mapKey + ' #' + i; // П28MI28-MI08 без схлопывания
      Object.defineProperty(out, mapKey, {
        value: val,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    if (mapTotal > 200) out['[усечено]'] = 'кап 200, всего ' + mapTotal; // П25DE-RM09
    return out;
  }
  if (value instanceof Set) {
    const setTotal = value.size; // П25DE-RM09
    const outSet = [...value].slice(0, 200).map((v) => {
      try {
        // ПDA1046D15-YN06: голая токеноподобная строка в Set без имени
        // поля — тот же секрет, что значение секретного поля.
        if (typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._~+/=-]{11,}$/.test(v))
          return '[скрыто]';
        // DH0106D17-ZLN04: пара [имя, значение] внутри Set — как в массиве.
        if (
          Array.isArray(v) &&
          v.length >= 2 &&
          typeof v[0] === 'string' &&
          (secretKeyName230(v[0]) ||
            ZF_OBJECT_KEY_RE230.test(v[0]) ||
            DEVICE_KEY_NAME_RE.test(v[0]) ||
            PERSONAL_KEY_NAME_RE.test(v[0]) ||
            LX_OBJECT_KEY_RE.test(v[0]))
        )
          return [
            v[0],
            '[скрыто]',
            ...v.slice(2).map((x) => scrubObject(x, liveSecrets, d + 1, seen)),
          ];
        return scrubObject(v, liveSecrets, d + 1, seen);
      } catch {
        return '[скрыто: getter]';
      }
    });
    if (setTotal > 200) outSet.push('[усечено: кап 200, всего ' + setTotal + ']');
    return outSet;
  }
  if (value && typeof value === 'object') {
    const out = {};
    let keys;
    let keysTotal = 0;
    try {
      const allKeys = Object.keys(value);
      keysTotal = allKeys.length; // П25DE-RM09
      keys = allKeys.slice(0, 200);
    } catch {
      return '[скрыто: getter]';
    }
    // JH27-230: cap ключей до чтения значений (5000 ключей не сканируются).
    for (const k of keys) {
      // ПСЕКР230: секрет в самом имени ключа тоже скрывается. JX13-230: секретность ключа — ДО чтения значения: getter секрета не
      // вызывается вообще.
      const keyIsSecret =
        /^environment[_-]?variables$/i.test(k) || // П24Q-1279: сырой env не в отчёт
        secretKeyName230(k) ||
        ZF_OBJECT_KEY_RE230.test(k) ||
        DEVICE_KEY_NAME_RE.test(k) ||
        PERSONAL_KEY_NAME_RE.test(k) ||
        LX_OBJECT_KEY_RE.test(k) || // П28LX28-MA03
        /^(?:auth|authorization|accessKey|key|bearer|signature|pin|otp|passphrase|passcode|csrf|hmac|mnemonic|recoveryCode|signingKey|encryptionKey|masterKey|sshKey|code|pair)$/i.test(
          k,
        ) ||
        /(?:secret|token(?!Count$)|password|passwd|credential)/i.test(k) || // KX05-230
        scrubText(k, liveSecrets) !== k;
      // EU23-230: rzucajacy getter degraduje pole, nie caly scrub.
      let v = '[скрыто]';
      if (!keyIsSecret) {
        try {
          v = value[k];
        } catch {
          v = '[скрыто: getter]';
        }
      }
      const keyNameIsValue =
        scrubText(k, liveSecrets) !== k ||
        (/^[A-Za-z0-9._~+/=-]{12,}$/.test(k) &&
          /\d/.test(k) &&
          /[A-Za-z]/.test(k)); /* DH0106D17-ZLN05 */
      const safeKey = keyNameIsValue ? '[скрыто]' : k;
      // ПBM16: __proto__ — собственный ключ, прототип результата цел.
      Object.defineProperty(out, safeKey, {
        // DH1629-KN01: версия не IP.
        value: keyIsSecret
          ? '[скрыто]'
          : /^(?:ver|version|appVersion)$/.test(k) && /^\d+(?:\.\d+){2,3}$/.test(String(v))
            ? String(v)
            : scrubObject(v, liveSecrets, d + 1, seen),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    if (keysTotal > 200) out['[усечено]'] = 'кап 200, всего ' + keysTotal; // П25DE-RM09
    return out;
  }
  return value;
}

// П28MI28-MI04: чистка никогда не роняет запись — отозванный/бросающий
// Proxy на любом уровне даёт маркер, а не throw вызывающему.
// biome-ignore format: компактно (модуль >600 строк до NH28, прирост запрещён)
function scrubObject(value, liveSecrets, depth, seen) { // П28NH28-NH10: memo по (объект, глубина), цикл по предкам — маркер, экспоненты нет
  const st = seen || { anc: new Set(), memo: new WeakMap(), done: new WeakSet() }; const isObj = value != null && typeof value === 'object';
  // DH0106D17-ZLN09: разделяемая ссылка второй раз — маркер, иначе
  // JSON.stringify разворачивает DAG экспоненциально.
  if (isObj && (st.anc.has(value) || (st.done && st.done.has(value)))) return '[скрыто: повторная ссылка]'; if (isObj) st.anc.add(value);
  let result; try { result = scrubObjectInner230(value, liveSecrets, depth, st); } catch { result = '[скрыто: getter]'; }
  if (isObj) { st.anc.delete(value); if (!st.done) st.done = new WeakSet(); st.done.add(value); } return result;
}
// Ф38-A дедуп: scrubErr дословно из replay-stream230.js/section-a12-main.js.
function scrubErr(e) {
  let s = '';
  try {
    s = String(e && e.message ? e.message : e == null ? '' : e).slice(0, 2000);
  } catch (_e) {
    s = 'неизвестная ошибка';
  }
  return s
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(
      /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*(?:[:=]|->|=>)|\s+is\s|\s))([A-Za-z0-9_-]{0,64}(?:authorization|access[-_]?token|refresh[-_]?token|api[-_]?key|apiToken|token|secret|password|passwd|pwd|hwid|session|application[-_]?id|licen[cs]e[-_]?key|cookie|bearer|jwt|auth|key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|->|=>)\s*["']?|\s+is\s+|\s+)(?:bearer\s+)?[^\s"',;\]}]+/gi, // KX15-230
      '$1=[скрыто]',
    )
    .replace(/\bBearer\s+\S+/gi, 'Bearer [скрыто]')
    .slice(0, 500);
}
module.exports = { scrubText, scrubObject, DEVICE_KEY_NAME_RE, hideLabelledZJR230, scrubErr }; // Ф38-A дедуп hideLabelled
