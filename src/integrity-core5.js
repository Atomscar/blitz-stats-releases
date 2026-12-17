// integrity-core5.js — проверка установки по манифесту (распил порция 4
// integrity.js, 2.3.0): свежесть/verifyInstall/деталь дословно, API прежний (===).
const path = require('node:path');
const Core2 = require('./integrity-core2.js');
const { checkManifestFreshness, cleanReportLine } = require('./integrity-core7.js'); // группа E: лимит строк
const { ASAR_REL, ASAR_PREFIX, isAsarEntryPath, isSafeRelPath, foldRelPath } = Core2; // DH1404D16-ZDV04
const { lstatSafe, readAsarIndex, sha256FileRange } = Core2;
const walkInstallDir = (...a) => require('./integrity.js').walkInstallDir(...a);
const parseManifest = (b) => require('./integrity.js').parseManifest(b);
const verifyManifestSignature = (...a) => require('./integrity.js').verifyManifestSignature(...a);
const MANIFEST_REL = 'resources/integrity-manifest.json';
const MANIFEST_SIG_REL = 'resources/integrity-manifest.json.sig';
// Файлы вне манифеста (заморожен; наружу родитель отдаёт копию).
// biome-ignore format: компактно (лимит строк); .blitz-stats-install пишет NSIS после манифеста (П25CS-QG01)
const MANIFEST_EXEMPT = Object.freeze([MANIFEST_REL, MANIFEST_SIG_REL, 'Uninstall.exe', '.blitz-stats-install', '.blitz-stats-staging', '.blitz-stats-backup']); // П25CW-QS01 собственные маркеры NSIS после падения не чужие файлы
// Ключевые файлы: проверяются первыми при каждом запуске (порядок проверки).
const KEY_FILES = Object.freeze([
  'Blitz Stats.exe',
  ASAR_REL,
  ASAR_PREFIX + 'main.js',
  ASAR_PREFIX + 'preload.js',
  ASAR_PREFIX + 'diagnostics.js',
  ASAR_PREFIX + 'integrity.js',
  ASAR_PREFIX + 'package.json',
  ASAR_PREFIX + 'renderer/index.html',
  'resources/app-update.yml',
]);
// ---------- Проверка установки по манифесту ----------
// mode 'key' — только ключевые файлы (быстрая проверка при запуске);
// mode 'full' — все файлы манифеста + поиск лишних файлов.
// Порядок всегда: ключевые первыми, остальные по алфавиту.
// onProgress({done, total, path}) — для прогресса ручной кнопки.
// Проверка фоновая: между файлами отдаём event loop (setImmediate),
// запуск приложения не блокируется.
async function verifyInstall(opts) {
  const o = opts || {};
  const appDir = o.appDir;
  const manifest = o.manifest || { files: {} };
  // IO25/IO26-230: манифест вызывающего не мутируем (frozen тоже
  // работает); битый files — пустой список и честный fail ниже.
  let manifestFiles = {};
  let manifestVersion = '';
  try {
    if (manifest.files && typeof manifest.files === 'object' && !Array.isArray(manifest.files))
      manifestFiles = manifest.files;
  } catch (_e) {
    manifestFiles = {};
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  try {
    manifestVersion = manifest.version || '';
  } catch (_e) {
    manifestVersion = '';
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  const mode = o.mode === 'key' ? 'key' : 'full';
  let allPaths = [];
  try {
    allPaths = Object.keys(manifestFiles);
  } catch (_e) {
    allPaths = [];
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  const keyPaths = KEY_FILES.filter((p) => {
    try {
      return Object.hasOwn(manifestFiles, p);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return false;
    }
  });
  // Пустой манифест и key-режим без единого ключевого файла не имеют
  // права быть зелёными: проверено ноль — целостность не подтверждена.
  let issues = [];
  try {
    issues = checkManifestFreshness(manifest, o).issues;
  } catch (_e) {
    issues = ['manifest-freshness-unknown'];
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  if (!allPaths.length) issues.push('empty-manifest');
  else if (mode === 'key' && !keyPaths.length) issues.push('no-key-files');
  // DH0106D17-ZLN03: манифест обязан покрывать все ключевые файлы
  // (staged-подмножество asar помечено partialManifest вызывающим).
  if (o.partialManifest !== true && KEY_FILES.some((p) => !allPaths.includes(p)))
    issues.push('missing-key-files');
  const rest = allPaths.filter((p) => keyPaths.indexOf(p) === -1).sort();
  const ordered = mode === 'key' ? keyPaths : keyPaths.concat(rest);
  const signature = o.manifestBytes
    ? verifyManifestSignature(o.manifestBytes, o.signatureB64, o.publicKeyPem)
    : { ok: false, reason: 'no-manifest-bytes' };
  // KA18-230: объект манифеста обязан совпадать с подписанными
  // байтами (версия + файлы), иначе подпись от другого манифеста.
  if (o.manifestBytes) {
    try {
      const signed = parseManifest(o.manifestBytes);
      const signedPaths = Object.keys(signed.files).sort();
      const objectPaths = allPaths.slice().sort();
      // П25CL-PP03: свежесть (sequence/expiresAt/generatedAt) связана с подписанными байтами.
      const same =
        signed.version === manifestVersion &&
        (signed.sequence ?? null) === (manifest.sequence ?? null) &&
        (signed.expiresAt ?? null) === (manifest.expiresAt ?? null) &&
        (signed.generatedAt ?? null) === (manifest.generatedAt ?? null) &&
        signedPaths.length === objectPaths.length &&
        signedPaths.every((rel, i) => {
          if (rel !== objectPaths[i]) return false;
          const want = manifestFiles[rel] || {};
          return want.size === signed.files[rel].size && want.sha256 === signed.files[rel].sha256;
        });
      if (!same) issues.push('manifest-object-bytes-mismatch');
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      issues.push('manifest-object-bytes-mismatch');
    }
  }
  const bad = [];
  let asarEntryMap230 = null; /* DH0106D17-ZLN52 индекс вместо find по кругу */
  let asarIndex = null;
  let asarIndexError = null;
  const getAsarIndex = async () => {
    if (asarIndex || asarIndexError) return asarIndex;
    try {
      asarIndex = await readAsarIndex(path.join(appDir, ASAR_REL));
    } catch (e) {
      asarIndexError = e;
    }
    return asarIndex;
  };
  let done = 0;
  for (const rel of ordered) {
    // ПBM08: null-запись манифеста — bad, а не TypeError.
    // IO27-230: бросающий getter записи — bad:unreadable, не throw.
    let want = {};
    let actual = null;
    let reason = null;
    try {
      const rawWant = manifestFiles[rel];
      const rawObj = rawWant && typeof rawWant === 'object' ? rawWant : {};
      // want.size/sha256 тоже могут быть getter'ами — снимаем значения
      // в обычный объект здесь, дальше getter'ов нет.
      want = { size: rawObj.size, sha256: rawObj.sha256 };
    } catch (_e) {
      reason = 'unreadable';
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    try {
      if (reason) throw new Error('unreadable-manifest-entry');
      // JU20-230: '../outside/evil.txt' в манифесте не читается вне
      // appDir даже при совпадающем хэше — путь небезопасен сам по себе.
      if (!isSafeRelPath(rel)) reason = 'unsafe-path';
      else if (isAsarEntryPath(rel)) {
        const idx = await getAsarIndex();
        if (!idx) reason = 'missing';
        else {
          if (!asarEntryMap230)
            asarEntryMap230 = new Map(idx.entries.map((e) => [ASAR_PREFIX + e.path, e]));
          const entry = asarEntryMap230.get(rel);
          if (!entry || entry.unpacked) reason = 'missing';
          else if (entry.size !== want.size) reason = 'mismatch';
          else {
            actual = await sha256FileRange(
              path.join(appDir, ASAR_REL),
              idx.dataStart + entry.offset,
              entry.size,
            );
          }
        }
      } else {
        const full = path.join(appDir, rel);
        const st = lstatSafe(full);
        // Симлинк/junction вместо поставляемого файла: хэш цели мог
        // бы сойтись, но файл установки подменён ссылкой наружу.
        if (st && st.isSymbolicLink()) reason = 'symlink';
        else if (!st || !st.isFile()) reason = 'missing';
        else if (st.size !== want.size) reason = 'mismatch';
        else actual = await sha256FileRange(full);
      }
    } catch (_e) {
      reason = 'unreadable';
    }
    if (!reason && actual !== want.sha256) reason = 'mismatch';
    if (reason) bad.push({ path: rel, reason, expected: want.sha256, actual });
    done += 1;
    if (typeof o.onProgress === 'function') {
      try {
        o.onProgress({ done, total: ordered.length, path: rel });
      } catch (_e) {
        /* прогресс не должен ронять проверку */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
      }
    }
    if (done % 16 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  // Лишние файлы: в каталоге установки / в asar, но не в манифесте
  // (кроме exempt). Пользовательские данные сюда не попадают: они в
  // userData. Временные файлы ремонта (*.blitz-repair-tmp) — свои.
  const extra = [];
  const extraSeenFold = new Set(); // DH1404D16-ZDV04 лишний путь называется один раз
  const pushExtra = (rel) => {
    const k = foldRelPath(rel);
    if (!extraSeenFold.has(k)) {
      extraSeenFold.add(k);
      extra.push(rel);
    }
  };
  if (mode === 'full') {
    const known = new Set(allPaths.concat(MANIFEST_EXEMPT));
    for (const rel of walkInstallDir(appDir)) {
      // HI21-230: собственные остатки ремонта (tmp/bak с непредсказуемым
      // суффиксом и plain bak staged-плана) — не extra навсегда.
      // KA19-230: tmp/bak освобождаются только для известных файлов
      // манифеста; evil.dll.blitz-repair-tmp-<hex> — лишний файл.
      const repairBase = rel.replace(/\.blitz-repair-(?:tmp|bak)(?:-[0-9a-f]{16})?$/, '');
      // Marker результата NSIS: имя содержит attemptId, в манифест не
      // входит и не является чужим файлом; форма строго валидируется.
      const updateMarker =
        /^\.blitz-update-result-[A-Za-z0-9][A-Za-z0-9_-]{7,63}\.json(?:\.tmp)?$/.test(rel); // П25CS-QG02: tmp того же маркера
      if (!known.has(rel) && !updateMarker && !(repairBase !== rel && known.has(repairBase)))
        pushExtra(rel); // DH1404D16-ZDV04
    }
    const idx = await getAsarIndex();
    if (idx) {
      for (const e of idx.entries) {
        // KA20-230: unpacked-призрак вне манифеста — extra, не невидимка.
        const rel = e.unpacked ? 'resources/app.asar.unpacked/' + e.path : ASAR_PREFIX + e.path;
        if (!known.has(rel)) pushExtra(rel); // DH1404D16-ZDV04
      }
    }
    extra.sort();
  }
  // Контейнер app.asar отличается от поставленного, но каждая запись
  // внутри совпадает с манифестом и лишних/пропавших нет: это
  // пересобранный при ремонте asar (другая раскладка), а не порча.
  // Честное предупреждение вместо вечного провала; битая запись при
  // этом всё равно называется поименно выше.
  let containerDiffers = false;
  const containerBadAt = bad.findIndex((b) => b.path === ASAR_REL);
  if (
    containerBadAt !== -1 &&
    bad[containerBadAt].reason === 'mismatch' &&
    bad.length === 1 &&
    !extra.some(isAsarEntryPath)
  ) {
    if (mode === 'full')
      containerDiffers = allPaths.some(isAsarEntryPath); // DH1404D16-ZDV03 пустой набор записей — не доказательство
    else {
      // EQ12: key-режим записи asar не проверял — сверяем их явно,
      // иначе пересобранный при ремонте asar вечно красный на старте,
      // а битая запись пряталась бы за containerDiffers.
      const idx = await getAsarIndex();
      const entryPaths = allPaths.filter(isAsarEntryPath);
      let entriesOk = !!idx && entryPaths.length > 0;
      if (entriesOk) {
        const known = new Set(allPaths);
        for (const e of idx.entries) {
          const rel = e.unpacked ? 'resources/app.asar.unpacked/' + e.path : ASAR_PREFIX + e.path;
          if (!known.has(rel)) entriesOk = false; // KA20-230
        }
      }
      if (entriesOk) {
        for (const rel of entryPaths) {
          let want = {};
          try {
            want = manifestFiles[rel] || {};
          } catch (_e) {
            entriesOk = false;
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            break;
          }
          if (!asarEntryMap230)
            asarEntryMap230 = new Map(idx.entries.map((e) => [ASAR_PREFIX + e.path, e]));
          const entry = asarEntryMap230.get(rel); /* DH0106D17-ZLN52 */
          if (!entry || entry.unpacked || entry.size !== want.size) {
            entriesOk = false;
            break;
          }
          const actual = await sha256FileRange(
            path.join(appDir, ASAR_REL),
            idx.dataStart + entry.offset,
            entry.size,
          ).catch(() => null);
          if (actual !== want.sha256) {
            entriesOk = false;
            break;
          }
        }
      }
      containerDiffers = entriesOk;
    }
    if (containerDiffers) bad.splice(containerBadAt, 1);
  }
  return {
    // ПРЕМОНТ230: лишние файлы (evil.dll) роняют ok, а не только warn.
    ok: signature.ok && bad.length === 0 && issues.length === 0 && extra.length === 0,
    issues,
    containerDiffers,
    mode,
    version: manifestVersion,
    signature,
    total: allPaths.length,
    checked: ordered.length,
    bad,
    extra,
    checkedAt: new Date().toISOString(),
  };
}
function integrityDetailInner(result) {
  if (!result) return { status: 'skip', detail: 'Проверка целостности ещё не выполнялась.' };
  // DH0106D17-ZLN48: чужой mode и древняя/будущая дата — не ok.
  if (result.mode !== 'key' && result.mode !== 'full')
    return { status: 'fail', detail: 'Целостность не подтверждена: режим проверки не доказан.' };
  const checkedAtMs230 = Date.parse(result.checkedAt);
  if (
    !Number.isFinite(checkedAtMs230) ||
    checkedAtMs230 > Date.now() + 5 * 60000 ||
    Date.now() - checkedAtMs230 > 30 * 86400000
  )
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: проверка устарела или без даты.',
    };
  // ПРЕМОНТ230: нет объекта signature — подпись не подтверждена, не ok.
  // KL03-230: signature.ok='false' (строка) — не подпись.
  if (!result.signature || result.signature.ok !== true) {
    const why =
      !result.signature || result.signature.reason === 'no-signature'
        ? 'подпись манифеста отсутствует'
        : result.signature.reason === 'no-key'
          ? 'публичный ключ подписи не настроен'
          : 'подпись манифеста не сходится — манифест повреждён или подменён';
    return { status: 'fail', detail: 'Целостность не подтверждена: ' + why + '.' };
  }
  // IO29-230: issues/bad/extra не-массив — битый результат, fail,
  // а не TypeError на .map/.includes-семантике строки.
  if (
    (result.issues != null && !Array.isArray(result.issues)) ||
    (result.bad != null && !Array.isArray(result.bad)) ||
    (result.extra != null && !Array.isArray(result.extra))
  ) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: результат проверки повреждён.',
    };
  }
  const issues = result.issues || [];
  // JU25-230: checked>total и нецелые счётчики — повреждённый
  // результат, а не «проверено 10 из 5, всё цело».
  if (
    !Number.isInteger(result.total) ||
    !Number.isInteger(result.checked) ||
    result.total < 0 ||
    result.checked < 0 ||
    result.checked > result.total
  ) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: результат проверки повреждён.',
    };
  }
  // KL02-230: checked<total вне mode='key' — неполная проверка не ok.
  if (result.mode !== 'key' && result.checked < result.total) {
    return {
      status: 'fail',
      detail:
        'Целостность не подтверждена: проверено ' +
        result.checked +
        ' из ' +
        result.total +
        ' файлов.',
    };
  }
  if (issues.includes('empty-manifest') || !result.total || !result.checked) {
    return {
      status: 'fail',
      detail:
        'Целостность не подтверждена: манифест пуст или проверка не охватила ни одного файла.',
    };
  }
  if (issues.includes('no-key-files')) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: в манифесте нет ключевых файлов для быстрой проверки.',
    };
  }
  if (issues.includes('manifest-expired')) {
    return { status: 'fail', detail: 'Целостность не подтверждена: срок манифеста истёк.' };
  }
  if (issues.includes('manifest-version-mismatch')) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: манифест от другой версии приложения.',
    };
  }
  if (issues.includes('manifest-sequence-regressed')) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: манифест старше уже виденного (откат).',
    };
  }
  // ПAP-230: любое оставшееся issue (свежесть неизвестна и пр.) —
  // не ok: зелёный статус при неподтверждённой свежести врёт.
  if (issues.length) {
    return {
      status: 'fail',
      detail:
        'Целостность не подтверждена: манифест не прошёл проверку (' +
        issues.slice(0, 5).map(cleanReportLine).join(', ') +
        ').',
    };
  }
  if (result.bad && result.bad.length) {
    const names = result.bad.slice(0, 5).map((b) => cleanReportLine(b && b.path));
    const more = result.bad.length > 5 ? ' и ещё ' + (result.bad.length - 5) : '';
    return {
      status: 'fail',
      detail:
        'Повреждено или отсутствует файлов: ' +
        result.bad.length +
        ' из ' +
        result.total +
        ' (' +
        names.join(', ') +
        more +
        '). Нажмите «Проверить целостность» и восстановите файлы.',
    };
  }
  // ПAP-230: лишние файлы не прячутся за containerDiffers — ветка
  // extra ниже называет их поименно и упоминает контейнер.
  if (result.containerDiffers && !(result.extra && result.extra.length)) {
    return {
      status: 'warn',
      detail:
        // CD-HB09: key-режим называет проверенные ключевые, не все файлы.
        result.mode === 'key' && result.checked < result.total
          ? 'Проверены ключевые файлы: ' +
            result.checked +
            ' из ' +
            result.total +
            ' в манифесте — ключевые совпадают, но контейнер app.asar отличается от поставленного ' +
            '(пересобран при восстановлении).'
          : 'Все ' +
            result.total +
            ' файлов совпадают с манифестом, но контейнер app.asar отличается от поставленного ' +
            '(пересобран при восстановлении) — содержимое целое.',
    };
  }
  if (result.extra && result.extra.length) {
    // ПР п.9: известные остатки прошлых версий (установщик поверх
    // не чистил каталог) называются честно и отдельно от чужих
    // файлов; установщик 2.2.8 удаляет их перед копированием.
    let legacy = [];
    try {
      const Pr228 = require('./pr228.js');
      legacy = result.extra.filter((rel) => Pr228.isKnownLegacyExtra(rel));
    } catch (_e) {
      /* классификация best-effort */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
    if (legacy.length === result.extra.length && result.ok === false) {
      // DH0106D17-ZLN48: явный ok:false не превращается в ok.
      return {
        status: 'warn',
        detail:
          'Проверка целостности завершилась не зелёно; в каталоге только остатки прошлых версий: ' +
          legacy.length +
          '.',
      };
    }
    if (legacy.length === result.extra.length) {
      // ПК-230: только известные остатки прошлых версий (в т.ч.
      // locales/*.pak Electron) — не жёлтая тревога и без спама
      // списком: сводка числом, файлы не используются.
      return {
        status: 'ok',
        detail:
          // CD-HB09: key-режим не утверждает про все файлы.
          (result.mode === 'key' && result.checked < result.total
            ? 'Проверены ключевые файлы: ' +
              result.checked +
              ' из ' +
              result.total +
              ' в манифесте — ключевые совпадают. Остатков прошлых версий в каталоге: '
            : 'Все ' +
              result.total +
              ' файлов приложения совпадают с манифестом. Остатков прошлых версий в каталоге: ') +
          legacy.length +
          ' (не используются, уберутся при следующем обновлении).',
      };
    }
    const foreign = result.extra.filter((rel) => !legacy.includes(rel));
    return {
      status: 'warn',
      detail:
        // CD-HB09: key-режим называет проверенные ключевые, не все файлы.
        (result.mode === 'key' && result.checked < result.total
          ? 'Проверены ключевые файлы: ' +
            result.checked +
            ' из ' +
            result.total +
            ' в манифесте — ключевые на месте и совпадают, но в каталоге приложения есть лишние файлы: '
          : 'Все ' +
            result.total +
            ' файлов приложения на месте и совпадают, но в каталоге приложения есть лишние файлы: ') +
        foreign.slice(0, 5).map(cleanReportLine).join(', ') +
        (foreign.length > 5 ? ' и ещё ' + (foreign.length - 5) : '') +
        (legacy.length ? '. Остатков прошлых версий отдельно: ' + legacy.length : '') +
        '.' +
        (result.containerDiffers
          ? ' Контейнер app.asar при этом отличается от поставленного (пересобран при восстановлении).'
          : ''),
    };
  }
  // ПAP-230 + EQ14: ok=false ИЛИ ok отсутствует (нет вердикта) без
  // названной причины — не зелёный статус.
  if (result.ok !== true) {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: проверка завершилась с ошибкой.',
    };
  }
  if (result.mode === 'key' && result.checked < result.total) {
    // Быстрая проверка не обещает полную: названы именно ключевые.
    return {
      status: 'ok',
      detail:
        'Проверены ключевые файлы: ' +
        result.checked +
        ' из ' +
        result.total +
        ' в манифесте — ключевые на месте, хэши и подпись манифеста сходятся. ' +
        'Полная проверка — кнопкой «Проверить целостность».',
    };
  }
  return {
    status: 'ok',
    detail:
      'Проверено файлов: ' +
      result.checked +
      ' из ' +
      result.total +
      ' — все на месте, хэши и подпись манифеста сходятся.',
  };
}

// JU26-230: бросающие getter'ы результата — fail, не throw в UI.
function integrityDetail(result) {
  try {
    return integrityDetailInner(result);
  } catch {
    return {
      status: 'fail',
      detail: 'Целостность не подтверждена: результат проверки повреждён.',
    };
  }
}
async function verifyStagedAsar(applyRoot, manifest) {
  const files = Object.create(null);
  // KA25-230: манифест без files — пустой список, не TypeError.
  const manifestFiles =
    manifest && manifest.files && typeof manifest.files === 'object' ? manifest.files : {};
  for (const [rel, f] of Object.entries(manifestFiles)) {
    if (isAsarEntryPath(rel)) files[rel] = f;
  }
  // KX06-230: пустой asar-поднабор — staged asar не проверен, не ok.
  if (!Object.keys(files).length)
    return { ok: false, bad: [], extra: [], reason: 'no-asar-entries' };
  const result = await verifyInstall({
    appDir: applyRoot,
    manifest: { version: manifest && manifest.version, files },
    mode: 'full',
    partialManifest: true /* DH0106D17-ZLN03 staged-подмножество */,
  });
  // signature здесь не проверяем (манифест уже проверен вызывающим),
  // extra вне asar в applyRoot — staged exe/dll, они законны.
  const bad = result.bad;
  // DH0106D17-ZLN14: unpacked-призрак вне манифеста — extra staged.
  const extraAsar = result.extra.filter(
    (rel) => isAsarEntryPath(rel) || rel.startsWith('resources/app.asar.unpacked/'),
  );
  return { ok: bad.length === 0 && extraAsar.length === 0, bad, extra: extraAsar };
}

module.exports = {
  verifyStagedAsar,
  MANIFEST_REL,
  MANIFEST_SIG_REL,
  MANIFEST_EXEMPT,
  KEY_FILES,
  checkManifestFreshness,
  verifyInstall,
  integrityDetail,
  cleanReportLine,
};
