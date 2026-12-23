// ota-decisions230.js — решения OTA и allowlist канала (вынесено из
// ota-max230.js, фаза 25 BS: родитель 884 строки > лимита 600).
// Чистый модуль без Electron и сети: allowlist хоста установщика,
// связь версии с ассетом, сообщения rollout/fallback, честный
// прогресс, фазы событий autoUpdater, гейт кнопки «Обновить»,
// ремонт после неудачной установки, матрица старого store,
// сравнение версий. API ota-max230.js ре-экспортирует эти имена 1:1.
// П29OR29-OR03/OR04: sanitizeReason не слабее основного scrub
// (diagnostics-scrub230 уже в build.files) — делегируем ему первым.
const { scrubText } = require('./diagnostics-scrub230.js');
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}

// ---------- Allowlist канала ----------
// Единственный канал — GitHub Atomscar/blitz-stats-releases.
// Только https, без credentials и нестандартного порта: скомпро-
// метированный/подменённый latest.yml не должен увести установщик
// на чужой хост ни дельтой, ни полной загрузкой, ни ручной ссылкой.
function channelSegments(pathname) {
  return pathname
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    });
}
function isAllowedChannelDownloadUrl(url) {
  try {
    if (typeof url !== 'string' || !url) return false;
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (u.search || u.hash) return false;
    const segments = channelSegments(u.pathname);
    if (
      segments.some((seg) => seg === '..' || seg === '.' || seg.includes('\\') || seg.includes('/'))
    )
      return false; // KZ09: %2f в сегменте — traversal, не имя
    const file = segments[segments.length - 1] || '';
    // IX27/MS07/П28OR28-OR04: только BlitzStats-Setup/Portable-<версия>.exe каноничного регистра префикса (как channelAssetMatchesVersion), не любой .exe тега и не 404-имя в нижнем регистре.
    if (
      !/^BlitzStats-(?:Setup|Portable)-\d+\.\d+\.\d+(?:[-.][A-Za-z0-9]+)*\.[eE][xX][eE]$/.test(file)
    )
      return false;
    // AT13-230: владелец/репозиторий без регистра (как GitHub); остальной путь строгий.
    const ownerRepoOk =
      segments[0] != null &&
      segments[0].toLowerCase() === 'atomscar' &&
      segments[1] != null &&
      segments[1].toLowerCase() === 'blitz-stats-releases';
    if (u.hostname === 'github.com') {
      return (
        segments.length === 6 &&
        ownerRepoOk &&
        segments[2] === 'releases' &&
        segments[3] === 'download' &&
        !!segments[4]
      );
    }
    if (u.hostname === 'raw.githubusercontent.com') {
      // KZ04-230: raw — только main и файл в корне репозитория канала,
      // не произвольная ветка/путь с .exe.
      return segments.length === 4 && ownerRepoOk && segments[2] === 'main';
    }
    return false;
  } catch (_e) {
    return false;
  }
}

// AT01-230: версия канала связана с ассетом: Frankenstein-yml
// (version 2.3.1 + установщик 2.2.9) проходил allowlist и подпись.
// Fail closed: файл ровно BlitzStats-Setup-<version>.exe, тег v<version>.
const STRICT_VERSION_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
function channelAssetMatchesVersion(url, version) {
  try {
    // П27HL-YI13: v-префикс версии — как compareVersions (срезает ^v):
    // сохранённый баннер старого store с 'v2.3.1' не ложный mismatch.
    if (typeof version !== 'string') return false;
    const verRaw = version.trim().replace(/^v/, '');
    if (!STRICT_VERSION_RE.test(verRaw)) return false; // ПDH1306D16-ZDC04 build-метаданные валидны как в compareVersions, мусор после + не проходит
    const ver = verRaw.split('+')[0];
    // biome-ignore format: DH0729D16-WS02 грамматика установщика X.Y.Z[-(alpha|beta|rc).N], капы 65535, компактно (лимит строк)
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:alpha|beta|rc)\.(0|[1-9]\d*))?$/.test(ver) || ver.split(/[-.]/).filter((x) => /^\d+$/.test(x)).some((n) => Number(n) > 65535)) return false;
    if (!isAllowedChannelDownloadUrl(url)) return false;
    const segments = channelSegments(new URL(url).pathname);
    const assetName = segments[segments.length - 1];
    // П23BO-FV01: префикс обязателен — файл ровно «.exe» суффиксом
    // совпадал, но установщиком канала не является.
    if (!assetName.startsWith('BlitzStats-Setup-' + ver)) return false;
    const assetSuffix = assetName.slice(('BlitzStats-Setup-' + ver).length);
    // HO04-230: суффикс арки сверяется с аркой клиента; нейтральный
    // .exe и своя арка проходят, чужая (arm64 на x64) — отказ.
    // П24AT-LH11: расширение без регистра (.EXE принимает allowlist и
    // дельта) — сверка версии не режет живой ассет релиза.
    if (!['.exe', '-' + process.arch + '.exe'].includes(assetSuffix.toLowerCase())) return false; // DH2144-S06
    if (new URL(url).hostname === 'github.com' && segments[4] !== 'v' + ver) return false;
    return true;
  } catch (_e) {
    return false;
  }
}

// П28LE28-LE03: ЕДИНАЯ сверка подписанного канала для проверки,
// portable, уже скачанного и свежей загрузки (раньше три копии с
// разной нормализацией расходились на одном канале). Нормализация
// по сегментам: декодируется каждый сегмент отдельно (%2F внутри
// сегмента — не разделитель и не равен '/'), владелец/репозиторий
// без регистра, тег/файл точно. Query/fragment/userinfo/порт —
// mismatch, как в allowlist выше. Неполные данные — mismatch (П27FF-VX05).
function signedUrlNorm(u) {
  try {
    if (typeof u !== 'string' || !u) return null;
    const parsed = new URL(u);
    if (parsed.username || parsed.password || parsed.port) return null;
    if (parsed.search || parsed.hash) return null;
    const seg = parsed.pathname.split('/');
    const out = [];
    for (let i = 0; i < seg.length; i++) {
      let d;
      try {
        d = decodeURIComponent(seg[i]);
      } catch {
        return null;
      }
      if (d.includes('/') || d.includes('\\')) return null;
      if (i === 1 || i === 2) d = d.toLowerCase();
      out.push(encodeURIComponent(d));
    }
    return parsed.protocol.toLowerCase() + '//' + parsed.host.toLowerCase() + out.join('/');
  } catch {
    return null;
  }
}
function signedChannelMismatch(sigCheck, upd) {
  let sgRaw;
  try {
    sgRaw = sigCheck?.signed;
  } catch {
    return true;
  } /* DH2246D16-ZJZ01 бросающий геттер signed — mismatch, не throw */
  if (!sgRaw || !upd) return false;
  const sg = {
    sha512: safeGet(sgRaw, 'sha512'),
    size: safeGet(sgRaw, 'size'),
    url: safeGet(sgRaw, 'url'),
    version: safeGet(sgRaw, 'version'),
  }; /* DH2246D16-ZJZ01 снимок safeGet, как соседние решения */
  const up = {
    sha512: safeGet(upd, 'sha512'),
    size: safeGet(upd, 'size'),
    downloadUrl: safeGet(upd, 'downloadUrl'),
    version: safeGet(upd, 'version'),
  };
  if (!sg.sha512 || !sg.size || !sg.url || !up.sha512 || !up.size || !up.downloadUrl) return true;
  const a = signedUrlNorm(sg.url);
  const b = signedUrlNorm(up.downloadUrl);
  if (!a || !b) return true;
  // ПDH0246D16-TX08: единый гейт сам судит протокол/хост: одинаковый
  // чужой http-адрес в обеих копиях — mismatch, не согласие.
  // biome-ignore format: ПDH0406D16-UR05 компактно (лимит строк модуля)
  if (!isAllowedChannelDownloadUrl(sg.url) || !isAllowedChannelDownloadUrl(up.downloadUrl) || !channelAssetMatchesVersion(sg.url, sg.version) || !channelAssetMatchesVersion(up.downloadUrl, up.version)) return true; /* ПDH0406D16-UR05: Portable/чужая версия — mismatch сразу */
  // biome-ignore format: П28NL28-NL07 та же нормализация, что остальные места канала: v-префикс срезается, размер — число, мусор mismatch; компактно (лимит строк)
  return ((v) => (typeof v === 'string' ? v.trim().replace(/^v/, '').split('+')[0] : v))(sg.version) !== ((v) => (typeof v === 'string' ? v.trim().replace(/^v/, '').split('+')[0] : v))(up.version) /* ПDH1306D16-ZDC04 build-метаданные в сверке версий канала не mismatch */ || sg.sha512 !== up.sha512 || ((v) => (Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null))(sg.size) == null || ((v) => (Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null))(sg.size) !== ((v) => (Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null))(up.size) || a !== b;
}

// Версия в канале новее, но electron-updater её не предложил из-за
// поэтапного rollout: честный текст вместо «у вас последняя версия».
function stagedRolloutMessage(version, pct) {
  // KZ02-230: версия/процент — allowlist-формы, без инъекций в текст.
  // ПDH1109D15-ZA01: allowlist — полный semver (STRICT_VERSION_RE, как
  // channelAssetMatchesVersion): поэтапная beta 2.3.1-beta.2 называется
  // поименно с процентом, а не общим текстом; v-префикс срезается.
  const rawV = typeof version === 'string' ? version.trim().replace(/^v/, '') : '';
  const v =
    rawV.length <= 64 && STRICT_VERSION_RE.test(rawV)
      ? rawV
      : null; /* DH2246D16-ZJZ03 кап 64, как deltaFallbackMessage */
  const p = Number.isInteger(pct) && pct >= 0 && pct <= 100 ? pct : null;
  if (v == null || p == null) {
    return 'Новая версия выходит поэтапно и пока недоступна для этого компьютера. Она появится сама, когда подойдёт очередь.';
  }
  if (p === 100) {
    return (
      'Новая версия ' +
      v +
      ' пока недоступна для этого компьютера: канал её не предложил (поэтапный выпуск или предварительная версия в стабильном канале). Она появится сама, когда станет доступна.'
    );
  }
  return (
    'Новая версия ' +
    v +
    ' выходит поэтапно (сейчас для ' +
    p +
    '% компьютеров) и пока недоступна для этого компьютера. Она появится сама, когда подойдёт очередь.'
  );
}

// ---------- Честный прогресс ----------
// Процент из electron-updater/дельты зажимается в 0..100; NaN,
// Infinity и не-числа — null (полоса без процента честнее
// выдуманных 50% или ширины 150%).
function clampProgressPercent(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return null;
  // KZ12: 99.6 — ещё не 100: floor ниже 100, 100 только при >=100.
  return pct >= 100 ? 100 : Math.max(pct > 0 ? 1 : 0, Math.floor(pct)); // П23UP234 ненулевой ход не ноль
}

// ---------- Fallback дельты: явное уведомление ----------
// Причина дельты может нести URL/пути/токены из ошибок сети —
// пользователю они не нужны и небезопасны в UI/скриншотах.
function sanitizeReason(reason) {
  let text = '';
  try {
    text = String(reason == null ? '' : reason);
  } catch {
    text = '';
  }
  // KZ05: Cf (ZWSP и т.п.) убираем ДО scrub: tok<ZWSP>en= не должен
  // обходить паттерн ключа и оставлять секрет в тексте.
  text = text.replace(/\p{Cf}/gu, '');
  // П29OR29-OR03/OR04: кодированные разделители, гомоглифы, CLI-пароли,
  // SAS sig, голый xapp и телефон без '+' скрывает основной scrub.
  text = scrubText(text);
  // П28ND28-ND03: PEM/PGP-блок, IBAN и карта по Luhn — как основной scrub, до меток.
  // biome-ignore format: компактно (лимит строк модуля)
  text = text.replace(/-----BEGIN [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----|$)/gi, '[скрыто: ключ]');
  // biome-ignore format: компактно (лимит строк модуля)
  text = text.replace(/\b[A-Za-z]{2}\d{2}(?:[ -]?[A-Za-z0-9]{4}){2,7}(?:[ -]?[A-Za-z0-9]{1,3})?\b/g, (m) => (m.replace(/[ -]/g, '').length >= 15 ? '[скрыто: IBAN]' : m));
  // biome-ignore format: компактно (лимит строк модуля)
  text = text.replace(/\b(?:\d{4}[ ./-]\d{6}[ ./-]\d{5}|\d{4}[ ./-]\d{6}[ ./-]\d{4}|\d{4}(?:[ ./-]\d{4}){3}|\d{13,19})\b/g, (m) => { const d = m.replace(/[ ./-]/g, ''); let s = 0; for (let i = 0; i < d.length; i++) { let x = d.charCodeAt(d.length - 1 - i) - 48; if (i % 2) x = x * 2 > 9 ? x * 2 - 9 : x * 2; s += x; } return s % 10 === 0 ? '[скрыто: карта]' : m; });
  // П28LW28-LZ02: многословный пароль после метки — фраза целиком до конца строки, в кавычках только кавычки.
  // biome-ignore format: компактно (лимит строк модуля)
  text = text.replace(/(?<![\p{L}])(password|passwd|passphrase|пароль)(["']?\s*[:=]\s*|\s+(?:is|was|это)\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\r\n]*)/giu, '$1=[скрыто]'); /* DH2019D16-ZIF02 */
  text = text.replace(/https?:\/\/\S+/gi, 'адрес канала');
  // DH1719-LP02: заголовок Cookie/Set-Cookie скрывается целиком до
  // конца строки — вторая пара после ';' не протекает в UI/журнал.
  text = text.replace(/\b(?:Set-)?Cookie\s*[:=][^\r\n]*/gi, 'Cookie [скрыто]');
  // П27HL-YI02: Cookie-пара без двоеточия ('Cookie abc=def; other=ghi')
  // — тот же заголовок: прячется до конца строки; проза 'Cookie policy'
  // без пары ключ=значение первым токеном цела.
  text = text.replace(/\b(?:Set-)?Cookie\s+(?=[^\s=;]+=[^\s;])[^\r\n]*/gi, 'Cookie [скрыто]');
  // П28KI28-KQ06: известные session-cookie пары без заголовка Cookie
  // (connect.sid/PHPSESSID/JSESSIONID/ASP.NET_SessionId/sessionid/sid)
  // — точным именем, чтобы consider=/residency= прозу не резать.
  text = text.replace(
    /(?<![A-Za-z0-9_.-])(connect\.sid|PHPSESSID|JSESSIONID|ASP\.NET_SessionId|sessionid|sid)(["']?\s*[:=]\s*)(?!(?:\[)?скрыто)(?:"[^"]*"|'[^']*'|[^\s"',;&}<\]]+)/gi /* DH2019D16-ZIF02 */,
    '$1=[скрыто]',
  );
  // П27HL-YI02: голые токены известных форматов без метки (тот же
  // класс, что BARE_SECRET_RES основного scrub): ghp_/github_pat_ и
  // родственные не уезжают в UI и журнал попыток.
  text = text.replace(
    /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{8,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|sk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{8,}|AIza[0-9A-Za-z_-]{16,}|npm_[A-Za-z0-9]{16,}|pypi-[A-Za-z0-9_-]{16,}|\d{6,12}:AA[A-Za-z0-9_-]{16,})/g,
    '[скрыто]',
  );
  // KZ06: Authorization: Basic <base64> — значение после схемы, не
  // само слово Basic (иначе credential остаётся).
  // DH1009-EM04: любая схема Authorization (Token/Digest/…) вычищается
  // целиком с параметрами, не только Basic/Bearer.
  text = text.replace(
    /\bAuthorization\s*[:=]\s*[^\s,;]+(?:\s+(?:[A-Za-z][\w-]*=(?:"[^"]*"|[^\s,;]+)(?:\s*,\s*[A-Za-z][\w-]*=(?:"[^"]*"|[^\s,;]+))*|[^\s,;]+))?/gi,
    'Authorization [скрыто]',
  );
  // Bearer раньше основного паттерна: иначе Authorization: Bearer <v>
  // съедает только слово Bearer, а значение остаётся.
  text = text.replace(/\bBearer(?:\s*[:=]\s*|\s+)\S+/gi, 'Bearer [скрыто]');
  text = text.replace(/\bBasic(?:\s*[:=]\s*|\s+)\S+/gi, 'Basic [скрыто]'); // П25CS-QG09: голый credential
  // KX26-230: тот же KX-образец, что в остальных scrubber-ах
  // (ai-max-core230/diagnostics-core2): префикс/суффикс вокруг термина
  // — mySessionId/userAuth/xCookieValue/myBearer не протекают в
  // TEXT/JSON/OBJ/XML формах; author/tokenCount/hotkey/keyboard/
  // keybind/monkey — allowlist, легитимные значения живут.
  text = text.replace(
    /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?(?:\s*[:=]|>))([A-Za-z0-9_-]{0,64}(?:api[_-]?key|application[_-]?id|access[_-]?token|auth[_-]?token|private[_-]?key|secret[_-]?key|license[_-]?key|hwid|token|password|passwd|secret|auth|bearer|cookie|session|jwt|credential|key)[A-Za-z0-9_-]{0,64})(?:["']?\s*[:=＝：]\s*|>)(?!(?:\[)?скрыто)(?:"[^"]*"|'[^']*'|[^\s"',;&}<\]]+)/gi /* DH2019D16-ZIF02 метка основного scrub повторно не обрабатывается */,
    '$1=[скрыто]',
  );
  // П26DZ-TR01: одноразовые коды точным именем (otp/pin не режут
  // shipping/spinner), как общая очистка PZ02.
  text = text.replace(
    /(?<![A-Za-z0-9_-])(otp|pin|one[_-]?time[_-]?(?:code|password)|sms[_-]?code|verification[_-]?code)(["']?\s*[:=]\s*|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    (m, label, _sep, val) =>
      /[:=]/.test(_sep) || /\d/.test(val) || val.length >= 12 || /^["']/.test(val)
        ? label + '=[скрыто]'
        : m,
  );
  // DH1549-JO02: русские метки секрета в журнале обновления — как EN.
  // П26DN-SH02: связка «это» между меткой и значением — та же форма
  // секрета, что «пароль значение»: значение прячется и без цифры.
  text = text.replace(
    /(?<![\p{L}])(ключ(?:\s+api)?|пароль|токен|секрет|код\s+доступа|код\s+подтверждения|пин[- ]?код|одноразовый\s+код|смс[- ]?код|cvv|cvc|fingerprint|install[-_]?id|device[-_]?id)(["']?\s*[:=]\s*|\s+это\s+|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
    (m, label, _sep, val) =>
      /[:=]|это/.test(_sep) || /\d/.test(val) || val.length >= 16 || /^["']/.test(val)
        ? label + '=[скрыто]'
        : m,
  );
  // П24AZ-MA11/П26DN-SH02/П28KI28-KQ06: EN-метки без «=», связка is/was и
  // двухсловные «… key» — с предохранителем от обычных слов, как русские выше.
  text = text.replace(
    /(?<![A-Za-z0-9_-])(password|passwd|secret|token|(?:api|access|private|license|signing|encryption|session|auth|master|secret)[ _-]?key|access[_-]?token)(\s*[:=]\s*|\s+(?:is|was)\s+|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    (m, label, _sep, val) =>
      /[:=]/.test(_sep) ||
      /\b(?:is|was)\b/.test(_sep) ||
      /\d/.test(val) ||
      val.length >= 16 ||
      /^["']/.test(val)
        ? label + '=[скрыто]'
        : m,
  );
  // П24BM-NM04: BS-ключ, почта и путь с именем пользователя — как очистка отчётов.
  // П27HT-YP08/П27FP-XH08: голый международный телефон; версии и проценты не режутся.
  text = text.replace(
    /\+\d{1,3}(?:[ -]\d{2,4}){2,4}\b|\+\d{1,3}[ -]?\(\d{2,4}\)(?:[ -]\d{2,4}){1,3}\b|\+\d{9,15}\b/g,
    '[скрыто: телефон]',
  );
  // П27HV-YP08: телефон с меткой без '+' — тот же класс, что основной
  // scrub (тел./phone/mobile); голые числа статистики не режутся.
  text = text.replace(
    /(?<![\p{L}])(тел(?:ефон)?\.?|tel(?:ephone)?\.?|phone|mobile|cell(?:phone)?|моб(?:ильный)?|сотовый)(["']?\s*[:=]\s*|\s+)\+?[\d][\d\s()-]{6,}\d/giu,
    '$1=[скрыто]',
  );
  text = text.replace(/\bBS(?:-[A-Za-z0-9]{4}){5}\b/gi, '[скрыто]');
  text = text.replace(
    /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}\b/g,
    '[скрыто]',
  );
  // П26DN-SH01: полные пути с пробелом в сегменте (имя и фамилия
  // пользователя) скрываются целиком ДО относительной замены
  // Users/home: та резала путь до первого пробела, и хвост с
  // фамилией протекал в журнал обновления и отчёты.
  // П28LW28-LZ02: все формы пути — прямой слеш, %VAR%/$VAR/${VAR}, тильда, относительный AppData\… и ./ ../
  text = text.replace(/[A-Za-z]:[\\/][^\s'"]+(?: [^\s'"]*[\\/][^\s'"]*)*/g, 'локальный файл');
  text = text.replace(/\\\\[^\s'"]+(?: [^\s'"]*\\[^\s'"]*)*/g, 'локальный файл');
  // biome-ignore format: компактно (лимит строк модуля)
  text = text.replace(/(?:%[A-Za-z_][A-Za-z0-9_]*%|\$\{[A-Za-z_][A-Za-z0-9_]*\}|\$[A-Za-z_][A-Za-z0-9_]*)(?:[\\/][^\s'"]+(?: [^\s'"]*[\\/][^\s'"]*)*)?/g, 'локальный файл');
  // biome-ignore format: компактно (лимит строк модуля)
  text = text.replace(/(?<![\w~])~[A-Za-z0-9._-]*(?:[\\/][^\s'"]+(?: [^\s'"]*[\\/][^\s'"]*)*)/g, 'локальный файл');
  // biome-ignore format: компактно (лимит строк модуля)
  text = text.replace(/(?<![\w\\/.-])(?:\.{1,2}[\\/])?(?:[A-Za-z0-9_.-]+\\)+[A-Za-z0-9_.-]+/g, 'локальный файл');
  text = text.replace(/(?<![\w/.-])\.{1,2}\/[^\s'"]+(?: [^\s'"]*\/[^\s'"]*)*/g, 'локальный файл');
  text = text.replace(
    /\/(?:home|Users|tmp|var|etc|usr|opt|root)(?:\/[^\s'"]*(?: [^\s'"]*\/[^\s'"]*)*)?/g,
    'локальный файл',
  );
  text = text.replace(
    /\b(?:Users|home)[\\/][^\s'"]+(?: [^\s'"]*[\\/][^\s'"]*)*/g,
    'локальный файл',
  );
  // П25CX-QX07: IP из detail не хранится в журнале обновления и не
  // отдаётся в отчёт (основной scrub маскирует — паритет); четырёх-
  // частная версия по метке — не IP.
  text = text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (m, off, str) =>
    /(?:version|ver|версия|appVersion)["']?\s*[:=]?\s*["']?$/i.test(
      str.slice(Math.max(0, off - 24), off),
    )
      ? m
      : m.split('.').every((o) => +o <= 255)
        ? '[скрыто: ip]'
        : m,
  );
  text = text.replace(
    /\[([0-9a-f]*:[0-9a-f:]+)\]|\b[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){2,7}\b|\b[0-9a-f]{0,4}::[0-9a-f:]*[0-9a-f]\b/gi,
    (m, g1) => {
      const v = g1 || m;
      return /[a-f]/i.test(v) || v.includes('::') ? (g1 ? '[[скрыто: ip]]' : '[скрыто: ip]') : m;
    },
  );
  // KZ05-230: JWT. Пути с пробелом в сегменте — выше, до относительной
  // замены Users/home (П26DN-SH01).
  text = text.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[скрыто]');
  text = text.replace(
    /(?<!\[)(\[скрыто(?:: [^\]]+)?)\]\]+/g,
    '$1]',
  ); /* DH2019D16-ZIF02 двойная закрывающая скобка метки — одна, [[скрыто: ip]] цела */
  text = text
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // KZ11: режем по code point, не по UTF-16 — без одинокого суррогата.
  if ([...text].length > 140) text = [...text].slice(0, 137).join('') + '…';
  return text;
}
function deltaFallbackMessage(input) {
  const o =
    input && (typeof input === 'object' || typeof input === 'function')
      ? input
      : {}; /* DH2246D16-ZJZ02 функция-носитель полей, как GK05 */
  const reason = sanitizeReason(safeGet(o, 'reason')) || 'причина не указана';
  // IX29: version/sizeText — allowlist-формы, без newline/URL инъекций.
  const versionRaw = safeGet(o, 'version');
  // П26DZ-TR06: prerelease/build-версия называется, размер — с капом.
  // П28LW28-LZ08: STRICT_VERSION_RE канала — ведущие нули не факт, v срезается.
  const versionText = typeof versionRaw === 'string' ? versionRaw.trim().replace(/^v/, '') : '';
  // biome-ignore format: компактно (лимит строк модуля)
  const version = versionText.length <= 64 && STRICT_VERSION_RE.test(versionText) ? ' ' + versionText : '';
  const sizeRaw = safeGet(o, 'sizeText');
  // П31ZLK06: все формы собственного formatBytes (0 Б, <1 Б, ТБ) не
  // теряются; латинские единицы и точка нормализуются в русские.
  const sizeTextZLK = typeof sizeRaw === 'string' ? sizeRaw.trim() : '';
  const sizeMatch = /^(<)?(\d+(?:[.,]\d+)?)\s*(ТБ|TB|ГБ|GB|МБ|MB|КБ|KB|байт|Б|B)?$/i.exec(
    sizeTextZLK,
  );
  const sizeValue = sizeMatch ? Number(sizeMatch[2].replace(',', '.')) : NaN;
  const sizeUnitRaw = sizeMatch?.[3] ? sizeMatch[3].toLowerCase() : '';
  const sizeUnit = { tb: 'тб', gb: 'гб', mb: 'мб', kb: 'кб', b: 'б' }[sizeUnitRaw] || sizeUnitRaw;
  const sizeCapMb =
    sizeUnit === 'тб'
      ? 0.01
      : sizeUnit === 'гб'
        ? 10
        : sizeUnit === 'кб'
          ? 10485760
          : sizeUnit === 'байт' || sizeUnit === 'б'
            ? 10737418240
            : 10240;
  const sizeUnitRu =
    { тб: 'ТБ', гб: 'ГБ', мб: 'МБ', кб: 'КБ', б: 'Б', байт: 'байт' }[sizeUnit] || '';
  const size =
    sizeMatch &&
    Number.isFinite(sizeValue) &&
    sizeValue >= 0 &&
    sizeValue <= sizeCapMb &&
    (!sizeMatch[1] || (sizeValue === 1 && sizeUnit === 'б'))
      ? ' (' +
        (sizeMatch[1] || '') +
        sizeMatch[2].replace('.', ',') +
        (sizeUnitRu ? ' ' + sizeUnitRu : '') +
        ')'
      : '';
  return (
    'Быстрая загрузка обновления не удалась: ' +
    reason +
    // П28LW28-LZ10: точка причины и точка шаблона не двоятся.
    (/[.!?…]$/.test(reason) ? ' Скачиваю обновление' : '. Скачиваю обновление') +
    version +
    ' полностью' +
    size +
    '…'
  );
}
// ---------- Фазы событий autoUpdater ----------
// События electron-updater не несут id операции; привязка — к
// активной фазе. update-available/not-available принадлежат только
// проверке, download-progress/update-downloaded — только загрузке,
// error — любой активной операции. Вне операции — зомби, игнор.
const EVENT_PHASE = {
  'update-available': 'check',
  'update-not-available': 'check',
  'download-progress': 'download',
  'update-downloaded': 'download',
};
function otaEventAccept(event, activeKind) {
  if (!activeKind) return false;
  if (event === 'error') return activeKind === 'check' || activeKind === 'download';
  return Object.hasOwn(EVENT_PHASE, event) && EVENT_PHASE[event] === activeKind;
}
// ---------- Гейт «Обновить» до конца проверки ----------
// Нажатие во время проверки ждёт её конца (та же in-flight
// проверка), а не стартует downloadUpdate() без подтверждённого
// в этой сессии обновления («Please check update first», 2.2.0).
function downloadGateDecision(input) {
  const o =
    input && (typeof input === 'object' || typeof input === 'function')
      ? input
      : {}; /* DH2246D16-ZJZ02 функция-носитель полей, как GK05 */
  // IX30: только boolean true; строка "false" — не правда.
  if (safeGet(o, 'checkInFlight') === true) return { action: 'wait-check' };
  if (safeGet(o, 'hasUpdate') !== true) return { action: 'need-check' };
  return { action: 'proceed' };
}

// ---------- Ремонт после неудачной установки ----------
// Отката-даунгрейда нет и не обещаем: installer.nsi запрещает
// установку поверх более новой версии (схема store/лицензии новее
// установщика). Ремонт — повторный запуск проверенного файла,
// перекачка или ручная установка поверх; откат канала — действие
// владельца в CI (fix-forward), не кнопка в приложении.
function repairDecision(input) {
  const o =
    input && (typeof input === 'object' || typeof input === 'function')
      ? input
      : {}; /* DH2246D16-ZJZ02 функция-носитель полей, как GK05 */
  const installFailed = safeGet(o, 'installFailed') === true;
  const hasUpdate = safeGet(o, 'hasUpdate') === true;
  const downloadedVerified = safeGet(o, 'downloadedVerified') === true;
  if (!installFailed) return { action: 'none', message: '' };
  // ZDE03: повторный запуск — только файл доказанно новее текущей;
  // известная версия не новее (та же/понижение) не запускается по кругу.
  const downloadedRaw = safeGet(o, 'downloadedVersion');
  const installVersion = downloadedRaw; /* DH1726D16-ZFS05 previous — не версия файла */
  const currentVersion = safeGet(o, 'currentVersion');
  const staleFile = !(
    typeof installVersion === 'string' &&
    typeof currentVersion === 'string' &&
    compareVersions(installVersion, currentVersion) > 0
  ); /* DH1429D16-ZED03 новизна файла обязана быть доказана парой валидных версий: отсутствие/не-строка/мусор — не retry вслепую */
  if (downloadedVerified && !staleFile) {
    // ПDH0759D16-YD06 проверенный файл сам даёт retry-install, баннер канала не нужен
    return {
      action: 'retry-install',
      message:
        'Установщик обновления уже скачан и проверен — нажмите «Обновить» ещё раз, перекачивать не нужно.',
    };
  }
  if (hasUpdate) {
    return {
      action: 'redownload',
      message:
        'Установка обновления не удалась. Нажмите «Обновить» — установщик скачается и проверится заново.',
    };
  }
  return {
    action: 'manual',
    message:
      'Установка обновления не удалась, а в канале сейчас нет доступной версии. Скачайте установщик вручную — он поставится поверх текущей версии, ключ и настройки сохранятся.',
  };
}

// ---------- Матрица старого store ----------
// updateAvailable прошлой сессии: мусор/не новее/чужой хост — clear до
// первого окна; новее + свой хост — keep, установка только после свежей
// проверки этой сессии (checkForUpdates перед downloadUpdate).
function oldStoreUpdateDecision(input) {
  const o =
    input && (typeof input === 'object' || typeof input === 'function')
      ? input
      : {}; /* DH2246D16-ZJZ02 функция-носитель полей, как GK05 */
  const upd = safeGet(o, 'updateAvailable');
  if (!upd || (typeof upd !== 'object' && typeof upd !== 'function') || Array.isArray(upd)) {
    /* DH2246D16-ZJZ02 */ return { action: 'clear', reason: 'no-update' };
  }
  // IX31: version/downloadUrl читаются ровно один раз (snapshot).
  const version = safeGet(upd, 'version');
  const downloadUrl = safeGet(upd, 'downloadUrl');
  if (typeof version !== 'string' || !version) {
    return { action: 'clear', reason: 'bad-version' };
  }
  let newer = false;
  try {
    const compare = safeGet(o, 'compare');
    const currentVersion = safeGet(o, 'currentVersion');
    newer =
      typeof compare === 'function' &&
      typeof currentVersion === 'string' &&
      compare(version, currentVersion) > 0;
  } catch (_e) {
    newer = false;
  }
  if (!newer) return { action: 'clear', reason: 'not-newer' };
  if (downloadUrl == null || downloadUrl === '') {
    return { action: 'keep-unchecked', reason: 'no-url' };
  }
  if (!isAllowedChannelDownloadUrl(downloadUrl)) {
    return { action: 'clear', reason: 'foreign-host' };
  }
  // П23BO-FV01 (остаток AT01): сохранённый баннер сверяется с ассетом,
  // как манифест канала: 2.3.1 со ссылкой на установщик 2.2.9 (или
  // файл «.exe») — не обновление, а понижение/мусор, сбрасываем.
  if (!channelAssetMatchesVersion(downloadUrl, version)) {
    return { action: 'clear', reason: 'asset-version-mismatch' };
  }
  return { action: 'keep-unchecked', reason: 'needs-session-check' };
}

// ---------- Тихая установка ----------
// installer.nsi по --updated ставит SetSilent silent, --force-run —
// перезапуск после установки; дубли режут installLaunched и NSIS mutex.
// ПDIFFC1-230: Linux/macOS-сборки нет, latest-linux.yml — archived-
// заглушка, а не копия Windows latest.yml с Setup.exe. OTA на
// не-Windows честно отключён до реальной сборки под платформу;
// тестовый фид (BLITZ_TEST_FEED_URL) — единственное исключение.
function otaPlatformGate(platform, testFeed) {
  // П24BM-NM08: тестовый фид — только валидный адрес тестового канала,
  // строка «0»/«false» и голый true OTA вне Windows не включают.
  let testFeedOk = false;
  if (typeof testFeed === 'string') {
    try {
      const u = new URL(testFeed);
      testFeedOk =
        (u.protocol === 'https:' || u.protocol === 'http:') &&
        !u.username &&
        !u.password &&
        (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]'); // ПDH1306D16-ZDC03 тестовый фид — только loopback без учётных данных, как дельта и пропуск подписи
    } catch {
      testFeedOk = false;
    }
  }
  if (platform === 'win32' || testFeedOk) return { enabled: true };
  return {
    enabled: false,
    reason: 'platform-no-build',
    message:
      'Автообновление доступно только в Windows-версии: сборки для этой платформы пока нет, канал не запрашивается.',
  };
}

function installerLaunchArgs(attemptId) {
  const args = ['--updated', '--force-run'];
  // Журнал попыток: только валидированный id, никогда путь/произвольный
  // аргумент — elevated NSIS пишет marker в фиксированный INSTDIR.
  if (typeof attemptId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(attemptId)) {
    args.push('--blitz-update-attempt=' + attemptId);
  }
  return args;
}

// Semver-сравнение с prerelease: стабильная 2.3.0 новее 2.3.0-beta.1
// (прежнее сравнение только ядра в main считало их равными — beta-
// пользователь никогда не получал стабильный релиз того же ядра, а
// баннер подавлялся как stale). Build-метаданные (+…) не сравниваются.
// AT05-230: строгая форма semver, как у electron-updater и парсера
// latest.yml: 2.3.0.1 / 2.03.0 / 2.3 — не версии (NaN, не «равна»),
// вызывающие места с >0/>=0 при NaN fail-closed. Числовые компоненты
// сравниваются по длине+лексикографически, без Number: точность
// prerelease beta.10000000000000000001 против ...02 не теряется.
function compareVersions(a, b) {
  const parse = (v) => {
    if (typeof v !== 'string') return null;
    const s = v.trim().replace(/^v/, '');
    const m = STRICT_VERSION_RE.exec(s);
    if (!m) return null;
    return { core: [m[1], m[2], m[3]], pre: m[4] ? m[4].split('.') : null };
  };
  const numCmp = (x, y) =>
    x.length !== y.length ? (x.length > y.length ? 1 : -1) : x === y ? 0 : x > y ? 1 : -1;
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return NaN;
  for (let i = 0; i < 3; i++) {
    const c = numCmp(pa.core[i], pb.core[i]);
    if (c !== 0) return c;
  }
  if (!pa.pre && !pb.pre) return 0;
  if (!pa.pre) return 1; // stable новее prerelease того же ядра
  if (!pb.pre) return -1;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    if (i >= pa.pre.length) return -1;
    if (i >= pb.pre.length) return 1;
    const xa = pa.pre[i];
    const xb = pb.pre[i];
    if (xa === xb) continue;
    const na = /^\d+$/.test(xa);
    const nb = /^\d+$/.test(xb);
    if (na && nb) return numCmp(xa, xb);
    if (na) return -1; // числовой id младше нечислового (semver)
    if (nb) return 1;
    return xa > xb ? 1 : -1;
  }
  return 0;
}

module.exports = Object.freeze({
  safeGet,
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
}); // DH0206D17-ZLY07
