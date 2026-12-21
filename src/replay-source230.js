// Blitz Stats 2.3.0, пакет «Реплеи: откуда брать, где хранятся,
// вотчер на максимуме скорости».
//
// Откуда брать бои:
//  1) вотчер папки реплеев игры (section-a12-watch.js) — папка либо
//     находится автоопределением по кандидатам Windows ниже, либо
//     выбирается вручную в настройках (диалог папки / путь текстом);
//  2) импорт файлов кнопкой (диалог, multiSelect);
//  3) drag-and-drop файлов и папок в окно (collectReplayPaths).
// Где хранятся: лента store.replayFeed (окно 600, со stream) +
// локальный архив store.replayArchive (все бои компактными записями,
// без молчаливых потерь) + карантин store.replayQuarantine (битые /
// без battle_results.dat — с причиной и хэшем, не тишина).
// Дедуп: arenaId первичен, затем SHA-256 содержимого файла, затем
// ts+tankId. Повторный импорт того же файла/копии не плодит записей.
const {
  safeGet,
  scrubSecretText,
  safeSlice,
  validTs,
  canonArena,
  canonHash,
  canonTankId,
  safeReplayBaseName,
  validIntIn,
  candidateReplayDirs,
  detectReplayDir,
  MAX_DROP_FILES,
  MAX_DROP_DEPTH,
  MAX_DROP_SCAN,
  MAX_REPLAY_FILE_BYTES,
  normalizeWinReplayPath,
  replayPathHasAds,
  collectReplayPathsAsync,
  canonReplayPathKey,
} = require('./replay-source-core230.js');
// ---------- drag-and-drop / импорт путей ----------
// Пути от пользователя (drop, диалог): файлы .wotbreplay берутся как
// есть, папки разворачиваются рекурсивно (глубина и число файлов —
// капы от случайного дропа корня диска), остальное честно ignored.
function collectReplayPaths(paths, fs) {
  const files = []; // DH0949D16-ZAI03 кандидаты {x,mtime}: при капе — новейшие
  const seen = new Set();
  let ignored = 0;
  // IY18-230 + DH0904-DB05: общий canonReplayPathKey с async-сканом.
  const canonKey = canonReplayPathKey;
  const push = (x, st) => {
    const key = canonKey(x);
    if (seen.has(key)) return;
    seen.add(key);
    const mt =
      st && typeof st.mtimeMs === 'number' && Number.isFinite(st.mtimeMs)
        ? st.mtimeMs
        : st && st.mtime instanceof Date
          ? st.mtime.getTime()
          : 0;
    files.push({ x, mt });
  };
  let scanned = 0;
  let truncatedDirs = 0; // П23S-BD08: обрезанные по глубине поддеревья — отдельным счётом
  const walk = (rawX, depth, isTop) => {
    const x = normalizeWinReplayPath(rawX);
    // IY18-230: после капа дальше не сканируем (нет лишних stat).
    // Фронт C-230: и бюджет сканирования — папка из 50000 чужих
    // файлов не держит импорт минутами ради нуля реплеев.
    if (scanned >= MAX_DROP_SCAN) {
      ignored++;
      return;
    }
    scanned++;
    let st = null;
    try {
      // ФF-230: symlink/junction-папка не разворачивается наружу
      // перетащенного дерева (zip-slip класс для drop-импорта);
      // явный файл-ссылка пользователя остаётся допустимым.
      const lst = typeof fs.lstatSync === 'function' ? fs.lstatSync(x) : null;
      st = fs.statSync(x);
      if (
        lst &&
        typeof lst.isSymbolicLink === 'function' &&
        lst.isSymbolicLink() &&
        !isTop // П25CS-QH09: вложенная ссылка любого типа, как async; верхний уровень — выбор пользователя
      ) {
        ignored++;
        return;
      }
      // IY19-230: бросающие геттеры isDirectory/isFile — ignored, не throw.
      const isDir = st && typeof st.isDirectory === 'function' ? st.isDirectory() : false;
      if (isDir) {
        if (depth > MAX_DROP_DEPTH) {
          ignored++;
          truncatedDirs++;
          return;
        }
        let names = [];
        try {
          names = fs.readdirSync(x);
        } catch (_e) {
          ignored++;
          return;
        }
        const list = Array.isArray(names) ? names : [];
        for (let i = 0; i < list.length; i++) {
          if (scanned >= MAX_DROP_SCAN) {
            ignored += list.length - i;
            break;
          }
          const name = typeof list[i] === 'string' ? list[i] : safeGet(list[i], 'name');
          if (
            typeof name !== 'string' ||
            !name ||
            name === '.' ||
            name === '..' ||
            /[\\/]/.test(name)
          ) {
            // JR26
            ignored++;
            continue;
          }
          walk(String(x).replace(/[\\/]+$/, '') + '/' + name, depth + 1);
        }
        return;
      }
      const isFile = st && typeof st.isFile === 'function' ? st.isFile() : false;
      // ФF-230: размер по stat до чтения — гигабайтный файл не едет
      // в RAM ради отказа парсера на 64 МБ; FIFO/device isFile=false.
      const sizeRaw = safeGet(st, 'size');
      const sizeOk =
        typeof sizeRaw === 'number' &&
        Number.isFinite(sizeRaw) &&
        sizeRaw >= 0 &&
        sizeRaw <= MAX_REPLAY_FILE_BYTES;
      if (
        isFile &&
        sizeOk &&
        !replayPathHasAds(x) &&
        String(x).toLowerCase().endsWith('.wotbreplay')
      )
        push(x, st);
      else ignored++;
    } catch (_e) {
      ignored++;
    }
  };
  const topList = Array.isArray(paths) ? paths : [];
  const topLenRaw = safeGet(topList, 'length');
  const topLen = Number.isSafeInteger(topLenRaw) && topLenRaw > 0 ? topLenRaw : 0;
  const seenTop = new Set();
  for (let ti = 0; ti < topLen; ti++) {
    const x = safeGet(topList, ti);
    if (typeof x === 'string' && x) {
      // Дубли верхнего уровня не едят бюджет скана и не голодают уникальный файл.
      const topKey = canonKey(normalizeWinReplayPath(x));
      if (seenTop.has(topKey)) {
        ignored++;
        continue;
      }
      seenTop.add(topKey);
      walk(x, 0, true);
    } else ignored++;
  }
  // DH0949D16-ZAI03: сверх капа остаются новейшие по mtime (как вотчер),
  // отброшенные старые названы в ignored; равный mtime — по имени.
  let outFiles = files.map((f) => f.x);
  if (files.length > MAX_DROP_FILES) {
    const sorted = files
      .slice()
      .sort((a, b) => b.mt - a.mt || (a.x < b.x ? -1 : a.x > b.x ? 1 : 0));
    ignored += sorted.length - MAX_DROP_FILES;
    outFiles = sorted.slice(0, MAX_DROP_FILES).map((f) => f.x);
  }
  return { files: outFiles, ignored, truncatedDirs };
}
// ---------- идентичность боя и хэш ----------
function contentHash(buffer) {
  // SHA-256 содержимого файла: переименованная копия того же реплея
  // не плодит второй бой даже без arenaId. Враждебный тип — null, не сырой throw.
  if (!(typeof buffer === 'string' || Buffer.isBuffer(buffer) || buffer instanceof Uint8Array))
    return null;
  const crypto = require('node:crypto');
  return crypto.createHash('sha256').update(buffer).digest('hex');
}
/* DH2034D16-ZIK06: регион — часть идентичности боя архива, как в
   аналитике (arenaId+владелец+регион); com каноничен в na. */
function canonRegion230(v) {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(t) ? t : null; // П21REG ru — свой регион
}
function regionOfRec230(rec) {
  return (
    canonRegion230(safeGet(rec, 'region')) ||
    canonRegion230(safeGet(rec, 'ownerRegion')) ||
    canonRegion230(safeGet(rec, 'owner_region'))
  );
}
function battleKeys(rec) {
  // Все ключи идентичности записи: совпадение любого = тот же бой.
  // IY20/IY21-230: поля читаются один раз; arena '0123' канонична,
  // hash в верхнем регистре — тот же ключ, ts=Infinity ключа не даёт.
  const keys = [];
  if (!rec || typeof rec !== 'object') return keys;
  const arenaRaw = safeGet(rec, 'arenaId');
  // JR20: arenaId=0/мусор не блокирует валидный id.
  const arena = canonArena(arenaRaw) || canonArena(safeGet(rec, 'id'));
  // DH1504-IY06: accountId — часть идентичности боя: тот же arenaId
  // чужого аккаунта не блокирует свой реплей того же боя.
  const account = canonArena(safeGet(rec, 'accountId'));
  const region = regionOfRec230(rec); /* DH2034D16-ZIK06 */
  const regSuffix = region ? '|reg|' + region : '';
  if (arena) keys.push('arena|' + arena + (account ? '|acc|' + account : '') + regSuffix);
  const hash = canonHash(safeGet(rec, 'hash'));
  if (hash)
    keys.push(
      'sha|' + hash + (account ? '|acc|' + account : '') + regSuffix,
    ); /* П26EF-UK06 хэш ограничен аккаунтом */
  const ts = validTs(safeGet(rec, 'ts'));
  const tankRaw = safeGet(rec, 'tankId');
  const tank = canonTankId(tankRaw); // П28MU28-MU03
  if (ts != null && tank) keys.push('ts|' + ts + '|' + tank); // JR21: точная мс
  if (!arena && ts == null && account && tank) {
    // DH0949D16-ZAI05: бой без arenaId и ts — слабый ключ по содержимому
    // результатов; перезиповка того же боя не двоится, другой счётчик — другой бой.
    const cnt = ['damage', 'frags', 'xp', 'baseXp', 'credits'].map((k) => {
      const v = safeGet(rec, k);
      return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? String(v) : '';
    });
    if (cnt.some((v) => v !== '')) keys.push('weak|' + account + '|' + tank + '|' + cnt.join(','));
  }
  return keys;
}
// Компактная запись архива: всё для истории/сессий/знаков, без
// stream-таймлайна и полного состава (они живут в ленте на 600).
function archiveRecord(result) {
  const res = result && typeof result === 'object' ? result : {};
  const entryRaw = safeGet(res, 'entry');
  const stubRaw = entryRaw == null ? safeGet(res, 'stub') : null;
  const e =
    entryRaw && typeof entryRaw === 'object'
      ? entryRaw
      : stubRaw && typeof stubRaw === 'object'
        ? stubRaw
        : {};
  // IY22/IY24-230: каждое поле — один snapshot и валидация типа/
  // диапазона; ts=1e20, damage=-500, result-объект фактом не станут.
  const arenaRaw = safeGet(e, 'arenaId');
  const ts = validTs(safeGet(e, 'ts'));
  const accountRaw = safeGet(e, 'accountId');
  const tankRaw = safeGet(e, 'tankId');
  const tankNameRaw = safeGet(e, 'tankName');
  const mapRaw = safeGet(e, 'map');
  const roomTypeRaw = safeGet(e, 'roomType');
  const resultRaw = safeGet(e, 'result');
  const nameRaw = safeGet(res, 'name');
  const fileNameRaw = nameRaw == null ? safeGet(e, 'fileName') : nameRaw;
  const strOrNull = (v, max) =>
    typeof v === 'string' && v ? safeSlice(scrubSecretText(v.slice(0, 1024)), max) : null;
  return {
    arenaId: canonArena(arenaRaw) || canonArena(safeGet(e, 'id')),
    hash: canonHash(safeGet(res, 'hash')) || canonHash(safeGet(e, 'hash')),
    ts,
    date: ts != null ? new Date(ts).toISOString() : null,
    accountId: canonArena(accountRaw),
    region:
      regionOfRec230(e) /* DH2034D16-ZIK06 архив хранит канонический регион, экспорт его несёт */,
    tankId: canonTankId(tankRaw), // П28MU28-MU03 один кап всех форм
    tankName: strOrNull(tankNameRaw, 128),
    map: strOrNull(mapRaw, 128),
    roomTypeId: validIntIn(safeGet(e, 'roomTypeId'), 0, 1000),
    roomType: strOrNull(roomTypeRaw, 64),
    result:
      typeof resultRaw === 'string'
        ? canonResultEF(safeSlice(scrubSecretText(resultRaw.slice(0, 256)), 32))
        : '', // JR18 + П26EF-UK05
    // П25CD-OP08: капы архива — физические капы одного боя (как
    // карточка/карантин), невозможные счётчики не хранятся фактом.
    damage: validIntIn(safeGet(e, 'damage'), 0, 50000),
    frags: validIntIn(safeGet(e, 'frags'), 0, 14),
    xp: validIntIn(safeGet(e, 'xp'), 0, 100000),
    baseXp: validIntIn(safeGet(e, 'baseXp'), 0, 100000),
    credits: validIntIn(safeGet(e, 'credits'), -10000000, 10000000), // DH0224D17-ZMD09 убыточный бой — факт, не null
    masteryDegree: validIntIn(safeGet(e, 'masteryDegree'), 1, 4),
    resultsMissing: safeGet(e, 'resultsMissing') === true,
    fileName: safeReplayBaseName(fileNameRaw), // П28MU28-MU04 без пути
  };
}
// Слияние в архив без потерь и дублей. Никакого капа с молчаливым
// отрезанием: архив растёт компактными записями (~0,5 КБ/бой). П28MU28-MU02: словарь исходов закрыт.
function canonResultEF(v) {
  const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (
    [
      'win',
      'wins',
      'won',
      'victory',
      'победа',
      'победы',
      'побед',
      'победил',
      'выиграл',
      'перемога',
      'перемоги',
      'перемог',
      'виграв',
    ].includes(t) /* DH0026D17-ZKY02 словарь исхода ядра */
  )
    return 'win';
  if (
    [
      'loss',
      'losses',
      'defeat',
      'lost',
      'lose',
      'поражение',
      'поражения',
      'поражений',
      'проиграл',
      'поразка',
      'поразки',
      'поразок',
      'програв',
    ].includes(t) /* DH0026D17-ZKY02 */
  )
    return 'loss';
  if (
    ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(t) ||
    t === 'tie'
  )
    return 'draw'; /* DH0026D17-ZKY02 */ /* DH2326D16-ZKL04 */
  return t === 'unknown' ? 'unknown' : '';
}
function mergeArchive(existing, results) {
  const archive = [];
  const byKey = new Map(); // П29PY07: ключ — список индексов, сверка со всеми кандидатами
  const byArena = new Map(); // DH1504-IY06: legacy-записи без accountId
  const byHash = new Map(); // П29PY08: хэш без аккаунта матчится с хэшем с аккаунтом
  const register = (rec, i) => {
    const addIdx = (map, k) => {
      const arr = map.get(k);
      if (!arr) map.set(k, [i]);
      else if (!arr.includes(i)) arr.push(i);
    };
    for (const k of battleKeys(rec)) addIdx(byKey, k);
    if (rec.arenaId) addIdx(byArena, rec.arenaId);
    if (rec.hash) addIdx(byHash, rec.hash);
  };
  // JR22/JR24: существующий архив канонизируется (чужие поля/секреты
  // не переживают слияние) и дедупится внутри себя, первый побеждает.
  // Фронт C-230: совпадение ts+танк — слабый ключ: разные arenaId или
  // разные accountId при том же ts — разные бои, а не дубль.
  // П25CD-OP07: слабый ключ ts+танк не сливает разные бои и когда
  // arenaId есть только у одного: известные счётчики/исход обязаны
  // совпадать, конфликт — другой бой, а не дубль.
  const weakHitBlocked = (oldRec, newRec) =>
    (oldRec.arenaId && newRec.arenaId && oldRec.arenaId !== newRec.arenaId) ||
    (oldRec.accountId && newRec.accountId && oldRec.accountId !== newRec.accountId) ||
    (oldRec.region && newRec.region && oldRec.region !== newRec.region) /* DH2034D16-ZIK06 */ ||
    ['damage', 'frags', 'xp', 'credits'].some(
      (k) => oldRec[k] != null && newRec[k] != null && oldRec[k] !== newRec[k],
    ) ||
    (!!oldRec.result &&
      !!newRec.result &&
      canonResultEF(oldRec.result) !== canonResultEF(newRec.result)); /* П26EF-UK05 */
  const findHit = (rec) => {
    const keys = battleKeys(rec);
    for (const k of keys) {
      for (const idx of byKey.get(k) || []) {
        if ((k.startsWith('ts|') || k.startsWith('weak|')) && weakHitBlocked(archive[idx], rec))
          continue; /* DH0949D16-ZAI05 */
        return idx;
      }
    }
    // DH1504-IY06 + П29PY08: legacy без accountId — тот же бой, что с
    // аккаунтом (по arena и по хэшу); разные известные аккаунты — не дубль.
    const legacyHit = (idxs) => {
      for (const idx of idxs || [])
        if (
          (!archive[idx].accountId || !rec.accountId || archive[idx].accountId === rec.accountId) &&
          (!archive[idx].region || !rec.region || archive[idx].region === rec.region)
        )
          /* DH2034D16-ZIK06 legacy без региона мостится только с совместимой копией */
          return idx;
      return null;
    };
    if (rec.arenaId) {
      const hit = legacyHit(byArena.get(rec.arenaId));
      if (hit != null) return hit;
    }
    if (rec.hash) {
      const hit = legacyHit(byHash.get(rec.hash));
      if (hit != null) return hit;
    }
    return null;
  };
  const fillMissing = (oldRec, newRec) => {
    const merged = { ...oldRec, ...newRec };
    for (const k of Object.keys(merged)) {
      if ((merged[k] == null || merged[k] === '') && oldRec[k] != null && oldRec[k] !== '') {
        merged[k] = oldRec[k];
      }
    }
    if (merged.ts != null && validTs(merged.ts) != null) {
      merged.date = new Date(merged.ts).toISOString();
    }
    return merged;
  };
  const existingList = Array.isArray(existing) ? existing : [];
  const existingLenRaw = safeGet(existingList, 'length');
  const existingLen =
    Number.isSafeInteger(existingLenRaw) && existingLenRaw > 0 ? existingLenRaw : 0;
  for (let ei = 0; ei < existingLen; ei++) {
    const raw = safeGet(existingList, ei);
    if (!raw || typeof raw !== 'object') continue;
    const hashRaw = safeGet(raw, 'hash');
    const rec = archiveRecord({ entry: raw, hash: hashRaw, name: safeGet(raw, 'fileName') });
    if (!battleKeys(rec).length && !rec.arenaId && !rec.hash)
      continue; /* DH2310D16-ZKG09 существующий архив — тот же гейт ключей, что новые записи */
    const hitIdx = findHit(rec);
    if (hitIdx != null) {
      // Дубль существующего архива не выбрасывает известную запись:
      // legacy без аккаунта и известная копия того же боя сливаются с
      // приоритетом записи с аккаунтом, иначе чужой импорт усыновит бой.
      const hit = archive[hitIdx];
      const hashConflict = hit.hash && rec.hash && hit.hash !== rec.hash;
      if (!hashConflict) {
        archive[hitIdx] =
          hit.accountId && !rec.accountId ? fillMissing(rec, hit) : fillMissing(hit, rec);
        register(archive[hitIdx], hitIdx);
      }
      continue;
    }
    register(rec, archive.length);
    archive.push(rec);
  }
  let added = 0;
  let skipped = 0;
  let upgraded = 0;
  const addedKeySets = []; // П23CG-HD05: счёт после капа по ключам боя (запись могут заменить дублем)
  const addedRefs = []; /* П26EF-UK07 добавленное считается по самой записи */
  const upgradedKeySets = [];
  // IY23-230: апгрейд не теряет известные поля (hash/ts/tankId) и
  // регистрирует свои ключи для остальных записей того же batch.
  const resultsList = Array.isArray(results) ? results : [];
  const resultsLenRaw = safeGet(resultsList, 'length');
  const resultsLen = Number.isSafeInteger(resultsLenRaw) && resultsLenRaw > 0 ? resultsLenRaw : 0;
  for (let ri = 0; ri < resultsLen; ri++) {
    const result = safeGet(resultsList, ri);
    const rec = archiveRecord(result);
    const keys = battleKeys(rec);
    if (!keys.length) {
      skipped++;
      continue;
    }
    const hitIdx = findHit(rec);
    if (hitIdx != null) {
      // JR23: тот же arena, другой хэш — конфликт содержимого:
      // поля чужой копии не подмешиваются (апгрейд заглушки — ниже).
      const hashConflict = archive[hitIdx].hash && rec.hash && archive[hitIdx].hash !== rec.hash;
      if (hashConflict && !(archive[hitIdx].resultsMissing && !rec.resultsMissing)) {
        skipped++;
      } else if (archive[hitIdx].resultsMissing && !rec.resultsMissing) {
        archive[hitIdx] = fillMissing(archive[hitIdx], rec);
        register(archive[hitIdx], hitIdx);
        upgraded++;
        upgradedKeySets.push(battleKeys(archive[hitIdx]));
      } else {
        archive[hitIdx] = fillMissing(rec, archive[hitIdx]);
        register(archive[hitIdx], hitIdx);
        skipped++;
      }
      continue;
    }
    register(rec, archive.length);
    archive.push(rec);
    added++;
    addedKeySets.push(keys);
    addedRefs.push(rec);
  }
  archive.sort((a, b) => (validTs(b.ts) || 0) - (validTs(a.ts) || 0));
  // DH0514-AV4: кап архива 5000 новейших боёв — без капа архив один
  // съедал лимит store 8 МБ и двойную сериализацию каждой записи.
  // DH0949D16-ZAI02: кап 5000 — на аккаунт, чужие бои свои не вытесняют;
  // жёсткий потолок 20000 защищает store от флуда многими аккаунтами.
  const perAccCount = {};
  const cappedArchive = archive
    .filter((r) => {
      const acc = r.accountId || '?';
      perAccCount[acc] = (perAccCount[acc] || 0) + 1;
      return perAccCount[acc] <= 5000;
    })
    .slice(0, 20000);
  // П23CG-HD05: added/upgraded — только записи, реально оставшиеся
  // после капа 5000 (как BT03 в ленте, остаток на поверхности архива).
  const keptKeys = new Set();
  for (const r of cappedArchive) for (const k of battleKeys(r)) keptKeys.add(k);
  added = addedKeySets.filter(
    (ks, i) =>
      cappedArchive.includes(addedRefs[i]) ||
      ks.some((k) => (k.startsWith('arena|') || k.startsWith('sha|')) && keptKeys.has(k)),
  ).length; /* П26EF-UK07 слабый ts-ключ чужой записи не засчитывает */
  upgraded = upgradedKeySets.filter((ks) => ks.some((k) => keptKeys.has(k))).length;
  return { archive: cappedArchive, added, skipped, upgraded };
}
// Группировка архива по игровым дням (сессиям): ключ — дата боя.
function archiveByDay(archive, timeZone) {
  const out = Object.create(null);
  // IY25/ID04-230: битый ts не бросает; день — ИГРОВОЙ (граница 05:00,
  // как dayKey/gameDayStr), локальный или явный timeZone, не календарный.
  let fmt = null;
  // JR28: явно заданная битая зона — честный throw, не тихий локальный день.
  if (typeof timeZone === 'string' && timeZone) {
    const fmtOpts = { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' };
    try {
      fmt = new Intl.DateTimeFormat('en-CA', { ...fmtOpts, hour: '2-digit', hourCycle: 'h23' });
    } catch (_e) {
      // Честный throw без эха враждебной строки зоны в текст ошибки.
      throw new RangeError('Недопустимая часовая зона');
    }
  }
  const archiveList = Array.isArray(archive) ? archive : [];
  const archiveLenRaw = safeGet(archiveList, 'length');
  const archiveLen = Number.isSafeInteger(archiveLenRaw) && archiveLenRaw > 0 ? archiveLenRaw : 0;
  for (let ai = 0; ai < archiveLen; ai++) {
    const rec = safeGet(archiveList, ai);
    if (!rec || typeof rec !== 'object') continue;
    const ts = validTs(safeGet(rec, 'ts'));
    if (ts == null) continue;
    const d = new Date(ts);
    let day;
    if (fmt) {
      // DH1504-IY03: граница 05:00 — в настенном времени зоны, а не
      // абсолютный сдвиг ts-5ч: в дни перехода часов абсолютный сдвиг
      // относил бой не к тому игровому дню.
      const parts = fmt.formatToParts(new Date(ts));
      const get = (t) => parts.find((x) => x.type === t)?.value || '00';
      let gy = +get('year');
      let gm = +get('month');
      let gd = +get('day');
      if (+get('hour') % 24 < 5) {
        const prev = new Date(Date.UTC(gy, gm - 1, gd - 1));
        gy = prev.getUTCFullYear();
        gm = prev.getUTCMonth() + 1;
        gd = prev.getUTCDate();
      }
      day =
        String(gy).padStart(4, '0') +
        '-' +
        String(gm).padStart(2, '0') +
        '-' +
        String(gd).padStart(2, '0');
    } else {
      d.setHours(d.getHours() - 5); // ID04-230: игровой день, как dayKey
      day =
        String(d.getFullYear()).padStart(4, '0') +
        '-' +
        String(d.getMonth() + 1).padStart(2, '0') +
        '-' +
        String(d.getDate()).padStart(2, '0');
    }
    if (!out[day]) out[day] = [];
    out[day].push(rec);
  }
  return out;
}
// ---------- карантин битых / неполных ----------
const MAX_QUARANTINE = 500;
const quarantineCanonCache = new WeakMap();
function recordQuarantine(existing, item, reason) {
  // IY27-230: null/мусор в списке не бросает; секрет в имени и
  // причине скрабится до записи в store.
  const rawExisting = [];
  if (Array.isArray(existing)) {
    const len = safeGet(existing, 'length');
    const n = Number.isSafeInteger(len) && len > 0 ? Math.min(len, 20000) : 0;
    for (let i = 0; i < n; i++) rawExisting.push(safeGet(existing, i));
  } /* DH2306D16-ZKD07 геттер индекса */
  const rawList = rawExisting
    .filter((q) => q && typeof q === 'object')
    .map((q) => {
      const cachedQ = quarantineCanonCache.get(q);
      if (
        cachedQ &&
        cachedQ.rawName === safeGet(q, 'name') &&
        cachedQ.rawHash === safeGet(q, 'hash') &&
        cachedQ.rawArena === safeGet(q, 'arenaId') &&
        cachedQ.rawAccount === safeGet(q, 'accountId') &&
        cachedQ.rawReason === safeGet(q, 'reason') &&
        cachedQ.rawAt === safeGet(q, 'at')
      )
        return cachedQ.rec;
      /* DH2306D16-ZKD07 legacy-запись целиком до известных полей: причина скрабится, arena/account канонизируются, лишнее не переживает запись */
      const atRaw = safeGet(q, 'at');
      const at =
        typeof atRaw === 'string' && atRaw.length <= 64 && !Number.isNaN(Date.parse(atRaw))
          ? atRaw
          : validTs(atRaw) != null
            ? new Date(validTs(atRaw)).toISOString()
            : null;
      const reasonQ = safeGet(q, 'reason');
      const canonQ = {
        name: safeReplayBaseName(safeGet(q, 'name')) || 'без имени',
        hash: canonHash(safeGet(q, 'hash')),
        arenaId:
          canonArena(safeGet(q, 'arenaId')) ||
          '' /* DH2306D16-ZKD07 объект-arenaId не переживает, пустая строка вместо null-объекта */,
        accountId: canonArena(safeGet(q, 'accountId')),
        reason: safeSlice(
          scrubSecretText(
            (typeof reasonQ === 'string' && reasonQ
              ? reasonQ
              : 'не удалось разобрать реплей'
            ).slice(0, 1024),
          ),
          300,
        ),
        at,
      };
      quarantineCanonCache.set(q, {
        rec: canonQ,
        rawName: safeGet(q, 'name'),
        rawHash: safeGet(q, 'hash'),
        rawArena: safeGet(q, 'arenaId'),
        rawAccount: safeGet(q, 'accountId'),
        rawReason: safeGet(q, 'reason'),
        rawAt: safeGet(q, 'at'),
      });
      // Возвращённая запись — вход следующего вызова: кэш и по ней самой.
      quarantineCanonCache.set(canonQ, {
        rec: canonQ,
        rawName: canonQ.name,
        rawHash: canonQ.hash,
        rawArena: canonQ.arenaId,
        rawAccount: canonQ.accountId,
        rawReason: canonQ.reason,
        rawAt: canonQ.at,
      });
      return canonQ;
    });
  // DH1814-MQ08: legacy-дубли одного хэша (и безхэшевые одного имени)
  // схлопываются при записи, недостающие поля добираются из дублей.
  const list = [];
  const seenQ = new Map();
  for (const q of rawList) {
    // rawList уже каноничен: повторная канонизация каждой записи не нужна.
    const k = (q.hash ? 'h:' + q.hash : 'n:' + q.name) + '|acc|' + (q.accountId || '');
    if (!seenQ.has(k)) {
      seenQ.set(k, list.length);
      list.push(q);
    } else {
      const first = list[seenQ.get(k)];
      if (!first.arenaId && q.arenaId) list[seenQ.get(k)] = { ...first, arenaId: q.arenaId };
    }
  }
  const it = item && typeof item === 'object' ? item : {};
  const hash = canonHash(safeGet(it, 'hash'));
  const nameRaw = safeGet(it, 'name');
  const name = safeReplayBaseName(nameRaw) || 'без имени'; // П28MU28-MU04
  const stubRaw = safeGet(it, 'stub');
  const stubArena =
    stubRaw && typeof stubRaw === 'object' ? canonArena(safeGet(stubRaw, 'arenaId')) : null;
  const itemAcc =
    stubRaw && typeof stubRaw === 'object'
      ? canonArena(safeGet(stubRaw, 'accountId'))
      : canonArena(safeGet(it, 'accountId'));
  const idx = list.findIndex(
    (q) =>
      (q.accountId || null) === (itemAcc || null) &&
      ((hash && q.hash === hash) ||
        // DH1814-MQ08: по имени матчим только безхэшевую прежнюю запись —
        // запись с хэшем и arenaId чужим файлом того же имени не затираем.
        (!hash && !q.hash && q.name === name)),
  );
  const reasonRaw = typeof reason === 'string' && reason ? reason : 'не удалось разобрать реплей';
  const rec = {
    name,
    hash,
    arenaId: stubArena,
    accountId:
      stubRaw && typeof stubRaw === 'object'
        ? canonArena(safeGet(stubRaw, 'accountId'))
        : canonArena(
            safeGet(it, 'accountId'),
          ) /* DH0949D16-ZAI02 владелец карантина для капа по аккаунтам */,
    reason: safeSlice(scrubSecretText(reasonRaw.slice(0, 1024)), 300),
    at: new Date().toISOString(),
  };
  if (idx >= 0) {
    // Повтор того же хэша не теряет уже известный arenaId/имя.
    if (!rec.arenaId && safeGet(list[idx], 'arenaId')) rec.arenaId = safeGet(list[idx], 'arenaId');
    if (rec.name === 'без имени' && safeGet(list[idx], 'name'))
      rec.name = safeGet(list[idx], 'name');
    // П25BU-NV05: обновлённая запись — в конец перед капом, иначе кап
    // срезает именно только что встреченный битый реплей.
    list.splice(idx, 1);
    list.push(rec);
  } else list.push(rec);
  // DH0949D16-ZAI02: кап карантина — на аккаунт (неизвестный владелец —
  // свой бакет), чужие битые файлы свои записи не вытесняют; потолок x4.
  const qCounts = {};
  const qKept = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const acc = list[i].accountId || '?';
    qCounts[acc] = (qCounts[acc] || 0) + 1;
    if (qCounts[acc] <= MAX_QUARANTINE) qKept.push(list[i]);
  }
  const keptChron = qKept.reverse();
  const ceiling = MAX_QUARANTINE * 4;
  if (keptChron.length <= ceiling) return keptChron;
  const byAcc = new Map();
  for (const q of keptChron) {
    const acc = q.accountId || '?';
    if (!byAcc.has(acc)) byAcc.set(acc, []);
    byAcc.get(acc).push(q);
  } /* DH2306D16-ZKD08 потолок делится справедливо по аккаунтам, старейший не стирается целиком */
  const quota = Math.max(1, Math.floor(ceiling / byAcc.size));
  const chosen = new Set();
  for (const rows of byAcc.values()) for (const q of rows.slice(-quota)) chosen.add(q);
  if (chosen.size > ceiling) {
    const newest = keptChron.slice(-ceiling);
    return newest;
  }
  for (let i = keptChron.length - 1; i >= 0 && chosen.size < ceiling; i--) chosen.add(keptChron[i]);
  return keptChron.filter((q) => chosen.has(q)); /* DH2306D16-ZKD08 */
}
// Классификация ошибки парсинга для вотчера: файл ещё пишется игрой
// (обрезанный ZIP / нет EOCD / нет battle_results) — retry имеет
// смысл; битый навсегда (не ZIP, чужие опкоды) — карантин после
// попыток, а не вечный retry.
function classifyParseError(message) {
  let m = '';
  try {
    m = typeof message === 'string' ? message : String(message || '');
  } catch (_e) {
    return 'broken';
  }
  // IY26-230: «не является ZIP» — битый навсегда, не maybe-writing;
  // обрезанный/недописанный ZIP и нет результатов — retry имеет смысл.
  if (/not-a-replay|не является ZIP|bad-pickle|bad-protobuf|запрещ/i.test(m))
    return 'broken'; /* DH2306D16-ZKD09 обрезанный protobuf внутри целого ZIP бит навсегда, не maybe-writing */
  if (
    /EOCD|обрезан|нет battle_results|вне файла|вне архива|unexpected end|end of file|truncated|incomplete/i.test(
      m,
    )
  ) {
    // JR27
    return 'maybe-writing';
  }
  return 'broken';
}
// Meta-заглушка боя без battle_results.dat (13/113 корпуса: игра не
// дописала результаты). Бой не теряется: arenaId/танк/карта/время из
// meta.json попадают в архив с честным resultsMissing, файл — в
// карантин с причиной.
async function metaStub(buffer, name, Parser) {
  try {
    if (!Parser || typeof Parser.readZip !== 'function') return null;
    const files = await Parser.readZip(buffer, {
      only: ['meta.json'],
      caps: { 'meta.json': 1024 * 1024 }, // П25CS-QH07: кап основного импорта
    });
    if (!files || typeof files.has !== 'function' || !files.has('meta.json')) return null;
    if (files.get('meta.json').length > 1024 * 1024) return null; // П25CS-QH07
    const meta = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(files.get('meta.json')),
    ); // П29PY01 битый UTF-8 meta — не заглушка с replacement-именами
    if (!meta || typeof meta !== 'object') return null;
    // IY28-230: arena 0, dbid-объект, NaN roomType и ts на границе
    // sec/ms не превращаются в факты вида '[object Object]'/1e14.
    const arena = canonArena(safeGet(meta, 'arenaUniqueId'));
    if (!arena) return null;
    const tsNum = safeGet(meta, 'battleStartTime');
    let ts = null;
    if (typeof tsNum === 'number' && Number.isFinite(tsNum) && tsNum > 0) {
      ts = validTs(tsNum >= 1e11 ? tsNum : tsNum * 1000);
    }
    const tankNameRaw = safeGet(meta, 'playerVehicleName');
    const mapRaw = safeGet(meta, 'mapName');
    // DH1634-KO06: tankId/mapId/playerName из meta теми же капами, что
    // sanitizeMeta полного импорта; карта — именем через Parser.mapName.
    const tankIdRaw = safeGet(meta, 'tankId');
    const mapIdRaw = safeGet(meta, 'mapId');
    const tankId = canonTankId(tankIdRaw); // П28MU28-MU03
    const mapId =
      typeof mapIdRaw === 'number' &&
      Number.isInteger(mapIdRaw) &&
      mapIdRaw >= 0 &&
      mapIdRaw <= 100000
        ? mapIdRaw
        : null;
    const cleanMeta = (v) =>
      typeof v === 'string' && v ? safeSlice(scrubSecretText(v.slice(0, 1024)), 128) : null;
    return {
      arenaId: arena,
      id: arena,
      ts,
      accountId: canonArena(safeGet(meta, 'dbid')),
      tankId,
      playerName: cleanMeta(safeGet(meta, 'playerName')),
      mapId,
      tankName: cleanMeta(
        typeof Parser.prettifyVehicleName === 'function'
          ? Parser.prettifyVehicleName(tankNameRaw)
          : tankNameRaw,
      ) /* DH2306D16-ZKD02 результат prettify тоже скрабится */,
      map:
        cleanMeta(typeof Parser.mapName === 'function' ? Parser.mapName(mapId, mapRaw) : null) ||
        cleanMeta(mapRaw) /* DH2306D16-ZKD02 */,
      roomTypeId: validIntIn(safeGet(meta, 'arenaBonusType'), 0, 1000),
      resultsMissing: true,
      fileName: safeReplayBaseName(name), // П28MU28-MU04
    };
  } catch (_e) {
    return null;
  }
}
// ---------- параллельный импорт ----------
// Пул с ограниченной конкуренцией: inflate/CRC уходят в threadpool
// Node (async zlib + native crc32 в парсере), JS-парсинг потока —
// на главном потоке; конкуренция 4 измерена быстрее 1 и 8 на корпусе.
// Порядок результатов сохраняется (детерминированный дедуп/слияние).
async function parseBatch(items, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const list = Array.isArray(items) ? items : [];
  const parse = safeGet(o, 'parse');
  if (typeof parse !== 'function') throw new Error('parseBatch: нужен parse(item)');
  // IY29-230: concurrency='x'/NaN — дефолт 4, а не массив с дырами.
  const concRaw = safeGet(o, 'concurrency');
  const concurrency =
    typeof concRaw === 'number' && Number.isFinite(concRaw)
      ? Math.max(1, Math.min(8, Math.floor(concRaw)))
      : 4;
  const listLenRaw = safeGet(list, 'length');
  const listLen = Number.isSafeInteger(listLenRaw) && listLenRaw > 0 ? listLenRaw : 0;
  const results = new Array(listLen);
  let next = 0;
  const worker = async () => {
    while (next < listLen) {
      const i = next++;
      // JR29: один битый файл не роняет пачку; ошибка — в его слоте.
      try {
        results[i] = await parse(safeGet(list, i));
      } catch (e) {
        const msgRaw = safeGet(e, 'message');
        let msgText = '';
        try {
          msgText = String(msgRaw || e || '');
        } catch (_e2) {
          msgText = '';
        }
        const error = safeSlice(scrubSecretText(msgText.slice(0, 1024)), 300);
        results[i] = { ok: false, error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, listLen || 1) }, worker));
  return results;
}
module.exports = {
  candidateReplayDirs,
  detectReplayDir,
  collectReplayPaths,
  collectReplayPathsAsync,
  normalizeWinReplayPath,
  replayPathHasAds,
  MAX_DROP_DEPTH,
  contentHash,
  battleKeys,
  archiveRecord,
  mergeArchive,
  archiveByDay,
  recordQuarantine,
  classifyParseError,
  metaStub,
  parseBatch,
  MAX_DROP_FILES,
  scrubSecretText,
  safeReplayBaseName,
  canonTankId,
};
