// integrity-core7.js — текст отчёта о ремонте (распил порция 6 integrity.js, 2.3.0): дословно, API прежний (===).
const crypto = require('node:crypto');
const path = require('node:path');
const Core2 = require('./integrity-core2.js');
const { bytesWord } = require('./delta-blockmap-core230.js'); // П28OH28
const { ASAR_REL, isAsarEntryPath, isSafeRelPath, isInsideDir } = Core2;
const { lstatSafe, hasSymlinkComponent, sha256FileRange, foldRelPath } = Core2;
// Группа E 2.3.0: свежесть манифеста, cleanReportLine и подпись
// манифеста переехали сюда из core5/core6 (лимиты строк ≤550),
// дословно; core5/core6 реэкспортируют те же ссылки (===).
// Срок/монотонность манифеста (TUF-стиль): проверяется только заявленное
// манифестом и известное вызывающему. Старый манифест без sequence/expiresAt
// не наказывается; откат sequence — отказ (replay старого манифеста).
function checkManifestFreshness(manifest, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const m = manifest && typeof manifest === 'object' ? manifest : {};
  const issues = [];
  try {
    if (o.appVersion && String(m.version || '') !== String(o.appVersion)) {
      issues.push('manifest-version-mismatch');
    }
    // JU23-230: now в epoch-секундах — тот же момент, что и в мс;
    // generatedAt из будущего и бросающие getter'ы — fail-closed.
    const now =
      o.now == null
        ? Date.now()
        : typeof o.now === 'number'
          ? o.now >= 1e9 && o.now < 1e11
            ? o.now * 1000
            : o.now
          : Date.parse(String(o.now));
    // KX14: явно заданное битое now — unknown всегда, даже без дат манифеста.
    if (o.now != null && !Number.isFinite(now)) issues.push('manifest-freshness-unknown');
    if (m.generatedAt != null) {
      // KL17-230: generatedAt=123 (число) — не дата, freshness unknown.
      const gen = typeof m.generatedAt === 'string' ? Date.parse(m.generatedAt) : NaN;
      if (!Number.isFinite(gen)) {
        issues.push('manifest-freshness-unknown');
      } else if (gen > now + 60000) {
        issues.push('manifest-generated-in-future');
      }
    }
    if (m.expiresAt != null) {
      // ПРЕМОНТ230/KL17: битое/не-строковое expiresAt — fail-closed.
      const exp = typeof m.expiresAt === 'string' ? Date.parse(m.expiresAt) : NaN;
      if (!Number.isFinite(exp)) {
        issues.push('manifest-freshness-unknown');
      } else if (exp <= now) {
        issues.push('manifest-expired');
      }
    }
    // EQ15: битый lastSeenSequence/sequence (10.5 из повреждённого
    // store) — fail-closed, а не молчаливое отключение контроля отката.
    // IO31-230: уже видели sequence>0, а манифест без sequence — откат
    // к старому подписанному манифесту, не ok.
    const sequence = m.sequence;
    const lastSeen = o.lastSeenSequence;
    if (Number.isSafeInteger(lastSeen) && lastSeen > 0 && !Number.isSafeInteger(sequence)) {
      issues.push('manifest-sequence-missing');
    } else if (
      (sequence != null && (!Number.isSafeInteger(sequence) || sequence < 0)) ||
      (lastSeen != null && (!Number.isSafeInteger(lastSeen) || lastSeen < 0))
    ) {
      issues.push('manifest-freshness-unknown'); // ПDH1226D16-ZCN03 небезопасный sequence не отключает контроль отката молча
    } else if (
      Number.isSafeInteger(sequence) &&
      Number.isSafeInteger(lastSeen) &&
      sequence < lastSeen
    ) {
      issues.push('manifest-sequence-regressed');
    }
  } catch {
    return { ok: false, issues: ['manifest-freshness-unknown'] };
  }
  return { ok: issues.length === 0, issues };
}

// HI26-230: одна запись отчёта/детали = одна строка: перевод строки
// в версии/пути/причине не подделывает следующую строку «FAKE ok».
function cleanReportLine(v) {
  let text;
  try {
    text = String(v == null ? '' : v);
  } catch {
    text = '';
  }
  // IO30-230/KX13: bidi/форматные и U+2028/U+2029 тоже вон из отчёта.
  // KL03b-230: имя/issue в detail капается, 5000 символов не едут в UI/отчёт.
  // DH1404D16-ZDV09: кап по кодовым точкам, одинокие суррогаты вон —
  // обрезка не разрезает суррогатную пару на границе лимита.
  return [...text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ')]
    .filter((ch) => {
      const cp = ch.codePointAt(0);
      return cp < 0xd800 || cp > 0xdfff;
    })
    .slice(0, 120)
    .join('');
}
function signManifest(bytes, privateKeyPem) {
  const key =
    privateKeyPem instanceof crypto.KeyObject && privateKeyPem.type === 'private'
      ? privateKeyPem
      : crypto.createPrivateKey(privateKeyPem); /* DH2246D16-ZJZ04 sweep форм ключа */
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('ключ подписи не Ed25519');
  return crypto.sign(null, Buffer.from(bytes), key).toString('base64');
}
function verifyManifestSignature(bytes, signatureB64, publicKeyPem) {
  // JU31-230: не-строка/бросающий toString подписи или ключа — отказ, не throw.
  if (!publicKeyPem) return { ok: false, reason: 'no-key' };
  if (typeof signatureB64 !== 'string' || !signatureB64.trim())
    return { ok: false, reason: 'no-signature' };
  try {
    // DZ07/DZ14: канонический base64 без мусора и только Ed25519
    // (RSA-подпись раньше проходила через verify с null-алгоритмом).
    const sigText = signatureB64.trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(sigText) || sigText.length % 4 !== 0) {
      return { ok: false, reason: 'bad-signature' };
    }
    const sigBuf = Buffer.from(sigText, 'base64');
    if (sigBuf.length !== 64 || sigBuf.toString('base64') !== sigText) {
      return { ok: false, reason: 'bad-signature' };
    }
    const key =
      publicKeyPem instanceof crypto.KeyObject && publicKeyPem.type === 'public'
        ? publicKeyPem
        : crypto.createPublicKey(publicKeyPem); /* DH2246D16-ZJZ04 sweep форм ключа */
    if (key.asymmetricKeyType !== 'ed25519') return { ok: false, reason: 'bad-key-type' };
    const ok = crypto.verify(null, Buffer.from(bytes), key, sigBuf);
    return { ok, reason: ok ? null : 'bad-signature' };
  } catch (e) {
    let message = '';
    try {
      message = String((e && e.message) || e);
    } catch {
      message = 'verify-error';
    }
    return { ok: false, reason: 'verify-error', message };
  }
}
// Стабильный текст для отчёта ассистенту: что бито, что докачано, итог.
// Без путей пользователя, ключей и личных данных — только относительные
// пути файлов приложения и статусы.
function repairReportText(info) {
  const i = info && typeof info === 'object' ? info : {};
  // JU26-230: bad:'banana'/бросающие getter'ы — строка отчёта, не throw.
  const get = (k) => {
    try {
      return i[k];
    } catch {
      return undefined;
    }
  };
  // KS17-230: список режется для печати, но счётчик — настоящий
  // (150 битых не «(100)»), хвост честно назван «и ещё N».
  const asList = (v) => {
    if (!Array.isArray(v)) return { items: [], total: 0 };
    let total = 0;
    try {
      total = v.length;
    } catch {
      total = 0;
    }
    let items = [];
    try {
      items = v.slice(0, 100);
    } catch {
      items = [];
    }
    return {
      items,
      total: Number.isSafeInteger(total) && total >= items.length ? total : items.length,
    };
  };
  const more = (l) => (l.total > l.items.length ? ' и ещё ' + (l.total - l.items.length) : '');
  const badL = asList(get('bad'));
  const extraL = asList(get('extra'));
  const downloadedL = asList(get('downloaded'));
  const appliedL = asList(get('applied'));
  const bad = badL.items;
  const extra = extraL.items;
  const downloaded = downloadedL.items;
  const applied = appliedL.items;
  const downloadedBytesRaw = get('downloadedBytes');
  const stagedCountRaw = get('stagedCount');
  const lines = [
    'Целостность файлов Blitz Stats ' +
      cleanReportLine(get('version')) +
      ': ' +
      cleanReportLine(get('outcome')),
  ];
  if (bad.length) {
    lines.push(
      'Битые/пропавшие (' +
        badL.total +
        '): ' +
        bad
          .map(
            (b) =>
              cleanReportLine(b && typeof b === 'object' ? safeReportField(b, 'path') : null) +
              ' [' +
              cleanReportLine(b && typeof b === 'object' ? safeReportField(b, 'reason') : null) +
              ']',
          )
          .join(', ') +
        more(badL),
    );
  }
  if (extra.length)
    lines.push(
      'Лишние файлы (' +
        extraL.total +
        '): ' +
        extra.slice(0, 5).map(cleanReportLine).join(', ') +
        (extraL.total > 5 ? ' и ещё ' + (extraL.total - 5) : ''),
    ); // ПК-230: сводка числом, не спам списком
  if (downloaded.length) {
    lines.push(
      'Докачано целевым ремонтом (' +
        downloadedL.total +
        ', ' +
        // KS17-230: байты — целое >=0 в разумных границах, не -5.5/1e21.
        (Number.isSafeInteger(downloadedBytesRaw) &&
        downloadedBytesRaw >= 0 &&
        downloadedBytesRaw <= 1000000000000000
          ? downloadedBytesRaw
          : 0) +
        ' ' +
        bytesWord(
          Number.isSafeInteger(downloadedBytesRaw) &&
            downloadedBytesRaw >= 0 &&
            downloadedBytesRaw <= 1000000000000000
            ? downloadedBytesRaw
            : 0,
        ) +
        '): ' + // П28OH28
        downloaded.map(cleanReportLine).join(', ') +
        more(downloadedL),
    );
  }
  if (applied.length)
    lines.push('Заменено сразу: ' + applied.map(cleanReportLine).join(', ') + more(appliedL));
  if (Number.isSafeInteger(stagedCountRaw) && stagedCountRaw > 0 && stagedCountRaw <= 1000000)
    // KS17-230: не 1e+21
    lines.push('Ждёт применения при перезапуске файлов: ' + stagedCountRaw);
  const errorText = get('error');
  if (errorText) lines.push('Ошибка: ' + cleanReportLine(errorText).slice(0, 500));
  // EQ10: абсолютные пути (C:\Users\<имя>\..., /home/<имя>/..., UNC)
  // из error/путей в отчёт не попадают — обещание комментария выше.
  return (
    lines
      .join('\n')
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
        '$1=[скрыто]',
      ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
      // KX03-230: блок PEM целиком, не построчно.
      .replace(
        /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,
        '<redacted>',
      )
      // KX02-230: escaped-JSON {\"password\":\"alpha beta\"}.
      .replace(
        /\\"([a-z0-9_-]*(?:token|secret|password|passwd|passphrase|cookie|session|credential|api[_-]?key|application[_-]?id|private[_-]?key|auth)[a-z0-9_-]*)\\"\s*:\s*\\"(?:\\.|[^"\\])*\\"/gi,
        '\\"$1\\":\\"<redacted>\\"',
      )
      // KX04-230: подписанный query sig=/signature=/X-Amz-Signature=.
      .replace(
        /\b(sig|signature|x-amz-signature|awsaccesskeyid)\s*[:=]\s*[^\s"',;&}]+/gi,
        '$1=<redacted>',
      )
      // KS16-230: весь заголовок Authorization (Digest с response=…)
      // целиком, а не первый токен после схемы.
      .replace(/\bauthorization\s*[:=][^\n]*/gi, 'authorization=<redacted>')
      // KA27-230: email, quoted-секрет целиком и голый ключ — вон.
      .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '<redacted>')
      // KS16-230: ключ может быть в кавычках (JSON), разделитель — или
      // 'is'; quoted-значение режется целиком, хвост пароля не остаётся.
      .replace(
        /(["']?\b(?!(?:author|token[_-]?count|hotkey)["']?\s*(?:[:=]|\bis\b))[a-z0-9_-]{0,64}?(?:token|secret|password|passwd|passphrase|cookie|session|bearer|jwt|credential|key|pwd|pass|auth|api[_-]?key|application[_-]?id|access[_-]?token|private[_-]?key|response)[a-z0-9_-]{0,64}["']?\s*(?:[:=]|\bis\b)\s*)("[^"]*"|'[^']*')/gi, // KX12-230
        '$1"<redacted>"',
      )
      // FW16-230: userinfo URL и секрет-формы в отчёт не попадают.
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1<redacted>@')
      // JU27-230: cookie/Basic/голый лицензионный ключ — тоже секрет.
      .replace(/\b(?:Basic|Bearer)\s+\S+/gi, '<redacted>')
      .replace(/\bBS-[A-Z0-9]{2,}(?:-[A-Z0-9]{2,})*\b/gi, '<redacted>') // KA27-230
      .replace(
        /(["']?\b(?!(?:author|token[_-]?count|hotkey)["']?\s*[:=])[a-z0-9_-]{0,64}?(?:token|secret|password|passwd|passphrase|cookie|session|bearer|jwt|credential|licen[cs]e(?:[_-]?key)?|key|pwd|pass|auth|api[_-]?key|application[_-]?id|private[_-]?key|client[_-]?id)[a-z0-9_-]{0,64}["']?\s*[:=]\s*["']?)[^\s"',;&}]+/gi,
        '$1<redacted>',
      )
      // IO30-230: "password is …", spaced-имена, JWT.
      // KS16-230: форма «ключ значение» (api_key SYNTH…) — тоже секрет.
      .replace(
        /\b(application[\s_-]?id|api[\s_-]?key|access[\s_-]?token|token|password|passwd|passphrase|secret|pwd|account[\s_-]?id)\b\s*(?:[:=]|\bis\b)\s*[^\s"',;&}]+/gi,
        '$1=<redacted>',
      )
      .replace(
        /\b(application\s+id|api\s+key|access\s+token|account\s+id)\s+(?:"[^"]*"|'[^']*'|[^\s"',;&}]+)/gi,
        '$1 <redacted>',
      )
      .replace(
        /\b(api[_-]?key|application[_-]?id|access[_-]?token|auth[_-]?token|private[_-]?key|licen[cs]e[_-]?key|password|passwd|passphrase|secret|token|pwd|credential)\s+(?!(?:is|was)\b)(?:"[^"]*"|'[^']*'|[^\s"',;&}]+)/gi,
        '$1 <redacted>',
      )
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '<redacted>')
      // HI04-230: прямой слэш в C:/Users/<имя> — тот же путь с именем.
      .replace(/[A-Za-z]:[\\/][^\s'"]+/g, '<path>')
      .replace(/\\\\[^\s'"]+/g, '<path>')
      .replace(/(^|[\s'"])\/(?:home|Users)\/[^\s'"]+/g, '$1<path>')
      // KS16-230: относительный Users\<имя>\… / home/<имя>/… — имя
      // пользователя не остаётся в отчёте.
      .replace(/\b(Users|home)([\\/])[^\\/\s'"]+/gi, '$1$2<redacted>')
  );
}
function safeReportField(o, k) {
  try {
    return o[k];
  } catch {
    return null;
  }
}
// Ремонт гейтов LU-MF (2.3.0): предвалидация applyRepair вынесена из
// integrity-core3.js (628 > 600) дословно; поведение и ошибки прежние,
// мутаций здесь нет — только проверка путей/staging/целей до ремонта.
async function validateRepairPlan(paths, manifest, stagingDir, appDir) {
  // 1) Предвалидация ВСЕХ путей и staging-файлов до любой мутации:
  // битый второй файл не должен оставлять первый уже заменённым.
  const seenFold = new Set(); // KG14: A.txt/a.txt — один файл на Windows
  for (const rel of paths) {
    if (seenFold.has(foldRelPath(rel))) throw new Error('repair: дублирующийся путь ' + rel);
    seenFold.add(foldRelPath(rel));
    if (!isSafeRelPath(rel)) throw new Error('repair: небезопасный путь ' + rel);
    if (!Object.hasOwn(manifest.files || {}, rel)) {
      throw new Error('repair: файла нет в манифесте: ' + rel);
    }
    if (rel === ASAR_REL) continue; // контейнер пересобирается из записей
    const from = path.join(stagingDir, rel);
    const st = lstatSafe(from);
    if (!st || !st.isFile() || st.isSymbolicLink()) {
      throw new Error('repair: нет staging-файла ' + rel);
    }
    if (hasSymlinkComponent(stagingDir, path.dirname(from))) {
      throw new Error('repair: staging-путь проходит через симлинк: ' + rel);
    }
    const want = manifest.files[rel];
    if (st.size !== want.size || (await sha256FileRange(from)) !== want.sha256) {
      throw new Error('repair: staging-файл ' + rel + ' не совпал с манифестом');
    }
  }
  const asarPaths = paths.filter(isAsarEntryPath);
  const outsidePaths = paths.filter((p) => !isAsarEntryPath(p) && p !== ASAR_REL);
  // HI20-230: цель — каталог (или родительский компонент — файл):
  // staged-план такую замену не применит никогда, это честная ошибка
  // до мутаций, а не staged-«успех». ПИНТЕГ-E2E230: симлинк-цель или
  // путь через junction — тоже отказ до мутаций (как в
  // applyStagedPlan/swap), а не тихая замена ссылки: поставленных
  // симлинков не бывает, это подмена.
  const targetRels = outsidePaths.concat(
    paths.indexOf(ASAR_REL) !== -1 || asarPaths.length ? [ASAR_REL] : [],
  );
  for (const rel of targetRels) {
    const to = path.join(appDir, rel);
    const st = lstatSafe(to);
    if (hasSymlinkComponent(appDir, to)) {
      throw new Error('repair: цель замены — симлинк/junction или путь через него: ' + rel);
    }
    if (st && st.isDirectory()) {
      throw new Error('repair: цель замены — каталог, а не файл: ' + rel);
    }
    let parent = path.dirname(to);
    const appRoot = path.resolve(appDir);
    while (parent !== appRoot && isInsideDir(appRoot, parent)) {
      const pst = lstatSafe(parent);
      if (pst && !pst.isDirectory()) {
        throw new Error('repair: родительский путь цели — не каталог: ' + rel);
      }
      parent = path.dirname(parent);
    }
  }
  return { asarPaths, outsidePaths };
}
module.exports = {
  repairReportText,
  safeReportField,
  checkManifestFreshness,
  cleanReportLine,
  signManifest,
  verifyManifestSignature,
  validateRepairPlan,
};
