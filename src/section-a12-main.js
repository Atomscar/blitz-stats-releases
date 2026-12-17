// Blitz Stats 2.2.8, П7 А12: тонкая проводка в main (watcher папки реплеев, автосброс сессии с архивом, состояние для UI). Логика цифр — в section-a12.js; здесь только владелец watcher'а и доступ к store через deps. main.js не растёт.

const A12 = require('./section-a12.js');
const A4 = require('./section-a4.js'); // ПCY07-230: stripSecrets для ленты
const { strictIsoMs, strictCount } = require('./strict-num230.js');

function feedId(v) {
  // DH1504-IY05: одна канонизация arena id во всех путях ленты: '007', 7 и ' 7 ' — один бой; 0 и отрицательные — не идентичность.
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === 'string' && v) {
    // GR03-230: bidi/control в id — вырезаются, не едут в рендерер.
    const clean = [...v.replace(/[\p{Cc}\p{Cf}]/gu, '')].slice(0, 128).join('').trim();
    if (!clean) return null;
    if (/^\d+$/.test(clean)) {
      const canon = clean.replace(/^0+/, '');
      // DH1549-JN08: строка id до 19 цифр — идентичность без safe-integer.
      return canon && canon.length <= 19 ? canon : null;
    }
    return clean;
  }
  return null;
}
function cutCodePoints(v, max) {
  return [...v].slice(0, max).join('');
}
function feedTs(o) {
  // EW12-230: epoch w sekundach -> ms; daleka przyszlosc to nie ts boju.
  const capFuture = (t) => (t > 0 && t <= Date.now() + 864e5 ? t : null);
  if (typeof o.ts === 'number' && Number.isFinite(o.ts) && o.ts > 0)
    return capFuture(o.ts < 1e11 ? o.ts * 1000 : o.ts);
  // GR01-230: только строгая ISO-дата; «Feb 31 2026» не перекатывается.
  const t = strictIsoMs(o.date);
  return t != null ? capFuture(t) : null;
}
function cleanStr(v, max) {
  if (typeof v !== 'string') return null;
  const clean = cutCodePoints(v.replace(/[\p{Cc}\p{Cf}]/gu, ''), max || 128);
  return clean || null;
}
// JG24-230: капы damage/xp/credits/hitpoints выше реальных значений спецрежимов (45000/25000) — факт не теряется как null.
function capInt(v, max) {
  const n = strictCount(v);
  return n != null && n <= max ? n : null;
}
// DH0224D17-ZMD09 sweep: кредиты боя подписанные.
function capSignedInt(v, max) {
  return Number.isSafeInteger(v) && v >= -max && v <= max ? v : null;
}
// JG28-230: секрет из ошибки в лог не едет, длина капается.
function scrubLog(e) {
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
// ПКАТЧ230: проглоченная ошибка считается в диагностике main
// (__blitzNoteSwallowed), а не молчит; бросающий hook не роняет код.
function noteSwallowed(e) {
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_hookErr) {
    return undefined;
  }
  return undefined;
}
function safeField(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    return undefined;
  }
}
function idOrNull(v) {
  const n = strictCount(v);
  if (n != null && n > 0) return n;
  if (typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v)))
    return Number(v);
  return null;
}

// П25BW-NO01: нормализованная лента кэшируется по идентичности исходного
// массива + дешёвому отпечатку содержимого (длина/суммы/первая-последняя
// запись): state() на каждый broadcast не пересчитывает stripSecrets
// по 600 боям × 14 игроков, а изменение ленты отпечаток видит.
const normalizeFeedCache = new WeakMap();
function feedFingerprint(feed) {
  let sum = feed.length;
  for (const r of feed) {
    if (!r || typeof r !== 'object') {
      sum += 7;
      continue;
    }
    sum +=
      (Number(r.id) || 0) +
      (Number(r.arenaId) || 0) +
      (Number(r.damage) || 0) +
      (Number(r.accountId) || 0) * 1000003 + // П25DE-RL02 аккаунт в отпечатке кэша
      (Number(r.frags) || 0) * 9176 +
      (Number(r.ts) || 0) / 1000 +
      (Array.isArray(r.players) ? r.players.length : 0);
  }
  return sum;
}
function normalizeFeed(feed) {
  if (!Array.isArray(feed) || !feed.length) return normalizeFeedUncached(feed);
  const fp = feedFingerprint(feed);
  const hit = normalizeFeedCache.get(feed);
  if (hit && hit.fp === fp && hit.first === feed[0] && hit.last === feed[feed.length - 1])
    return hit.out;
  const out = normalizeFeedUncached(feed);
  normalizeFeedCache.set(feed, { fp, first: feed[0], last: feed[feed.length - 1], out });
  return out;
}
function normalizeFeedUncached(feed) {
  // GR02/GR03-230: белый список полей с типами — неизвестные вложенные
  // поля и объект-accountId в рендерер не проходят; дубли id — одна запись.
  const seenIds = new Set();
  const out = [];
  for (const r of Array.isArray(feed) ? feed.slice(0, 5000) : []) {
    const o = A4.stripSecrets(r && typeof r === 'object' && !Array.isArray(r) ? r : {});
    const src = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    const id =
      feedId(src.id) != null
        ? feedId(src.id)
        : feedId(src.arenaId) != null
          ? feedId(src.arenaId)
          : src.id != null || src.arenaId != null
            ? ''
            : null;
    if (id !== null && id !== '') {
      // П25DE-RL02: ключ дедупа с аккаунтом — один arena id двух
      // аккаунтов не схлопывается, точный дубль одного — по-прежнему один.
      const acctRaw = idOrNull(src.accountId);
      const dedupKey = String(id) + '|' + (acctRaw == null ? '' : String(acctRaw));
      if (seenIds.has(dedupKey)) continue;
      seenIds.add(dedupKey);
    }
    const row = {
      id,
      arenaId: feedId(src.arenaId),
      ts: feedTs(src),
      date: strictIsoMs(src.date) != null ? src.date : null,
      map: cleanStr(src.map),
      mode: cleanStr(src.mode),
      roomType: cleanStr(src.roomType),
      roomTypeId: capInt(src.roomTypeId, 1000),
      result: ['win', 'loss', 'draw'].includes(src.result) ? src.result : null,
      tankId: idOrNull(src.tankId),
      tankName: cleanStr(src.tankName),
      tank: cleanStr(src.tank),
      name: cleanStr(src.name),
      tankType: cleanStr(src.tankType, 32),
      tier: capInt(src.tier, 11), // UP-H1-230: I-XI (Update 2.0), 12+ — null
      accountId: idOrNull(src.accountId),
      damage: capInt(src.damage, 100000),
      assisted: capInt(src.assisted, 100000),
      blocked: capInt(src.blocked, 100000),
      frags: capInt(src.frags, 14), // П25DE-RL03 единый кап боя
      xp: capInt(src.xp, 100000),
      baseXp: capInt(src.baseXp, 100000),
      freeXp: capInt(src.freeXp, 100000),
      credits: capSignedInt(src.credits, 10000000),
      shots: capInt(src.shots, 1000),
      hits: capInt(src.hits, 1000),
      penetrations: capInt(src.penetrations, 1000),
      splashes: capInt(src.splashes, 1000),
      durationSecs: capInt(src.durationSecs, 3600),
      survived: typeof src.survived === 'boolean' ? src.survived : null,
      platoon: idOrNull(src.platoon),
      platoonSize: capInt(src.platoonSize, 7),
      victoryPointsEarned: capInt(src.victoryPointsEarned, 1000),
      victoryPointsSeized: capInt(src.victoryPointsSeized, 1000),
      hitpointsLeft: capInt(src.hitpointsLeft, 100000),
      players: (Array.isArray(src.players) ? src.players.slice(0, 100) : [])
        .filter((pl) => pl && typeof pl === 'object' && !Array.isArray(pl))
        .map((pl) => {
          const q = A4.stripSecrets(pl);
          const nick = cleanStr(q.nickname) || cleanStr(q.name);
          return {
            accountId: idOrNull(q.accountId),
            nickname: nick || (q.nickname != null || q.name != null ? '' : null),
            name: nick,
            clanTag: cleanStr(q.clanTag, 32),
            team: q.team === 1 || q.team === 2 ? q.team : null,
            tankId: idOrNull(q.tankId),
            tankName: cleanStr(q.tankName),
            platoonId: idOrNull(q.platoonId),
            rank: capInt(q.rank, 14),
            damage: capInt(q.damage, 100000),
            assisted: capInt(q.assisted, 100000),
            blocked: capInt(q.blocked, 100000),
            frags: capInt(q.frags, 14),
            xp: capInt(q.xp, 100000),
            credits: capSignedInt(q.credits, 10000000),
            shots: capInt(q.shots, 1000),
            hits: capInt(q.hits, 1000),
          };
        }),
    };
    // BX10-230: запись без единого содержательного поля после белого
    // списка ({x:1}, null, строка) — не бой: пустая строка давала
    // фантомный lastBattle «реплей» из одних null в state().
    const hasContent = Object.entries(row).some(([k, v]) =>
      k === 'players' ? v.length > 0 : v !== null && v !== '',
    );
    if (!hasContent) continue;
    // JG23-230: без валидного id дубли по содержимому — одна запись;
    // разные бои без id (другие цифры/ts) не схлопываются.
    if (id === null || id === '') {
      const key = 'noid:' + JSON.stringify(row);
      if (seenIds.has(key)) continue;
      seenIds.add(key);
    }
    out.push(row);
  }
  return out;
}

function createA12(deps) {
  const d = deps || {};
  const log = typeof d.log === 'function' ? d.log : () => {};
  // EW11-230: store=null/rzucajacy getStore = честный отказ, nie throw.
  const safeStore = () => {
    try {
      const st = typeof d.getStore === 'function' ? d.getStore() : null;
      return st && typeof st === 'object' ? st : null;
    } catch (_e) {
      return null;
    }
  };
  const watcher = A12.createReplayWatcher({
    fs: d.fs,
    log,
    // ПСКАЛ4-230: seenSig персистится в store — рестарт приложения не
    // импортирует всю папку реплеев заново.
    seenStore: {
      load: (dir) => {
        const store = safeStore();
        if (!store) return {};
        const all =
          store.replaySeenSig &&
          typeof store.replaySeenSig === 'object' &&
          !Array.isArray(store.replaySeenSig)
            ? store.replaySeenSig
            : {};
        // GR04-230: только собственный ключ (__proto__ не читается из прототипа).
        const saved = Object.hasOwn(all, dir) ? all[dir] : null;
        return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
      },
      save: (dir, map) => {
        const store = safeStore();
        if (!store) return;
        // GR04/GR05-230: массив заменяется объектом; __proto__/constructor
        // пишутся собственным ключом через defineProperty, не в прототип.
        if (
          !store.replaySeenSig ||
          typeof store.replaySeenSig !== 'object' ||
          Array.isArray(store.replaySeenSig)
        )
          store.replaySeenSig = {};
        // П23U-BG03: LRU папок в store — текущая самая свежая, старых
        // не больше 9, суммарно не больше 100000 записей; текущая
        // папка прунингом не удаляется (иначе повторный импорт).
        if (Object.hasOwn(store.replaySeenSig, dir)) delete store.replaySeenSig[dir];
        Object.defineProperty(store.replaySeenSig, dir, {
          value: map,
          enumerable: true,
          configurable: true,
          writable: true,
        });
        const seenDirs = Object.keys(store.replaySeenSig);
        let seenTotal = 0;
        for (const dk of seenDirs) {
          const dm = store.replaySeenSig[dk];
          seenTotal += dm && typeof dm === 'object' ? Object.keys(dm).length : 0;
        }
        for (const dk of seenDirs) {
          if (dk === dir) continue;
          if (Object.keys(store.replaySeenSig).length <= 10 && seenTotal <= 100000) break;
          const dm = store.replaySeenSig[dk];
          seenTotal -= dm && typeof dm === 'object' ? Object.keys(dm).length : 0;
          delete store.replaySeenSig[dk];
        }
        if (typeof d.saveStore === 'function') d.saveStore();
      },
    },
    onFiles: async (names) => {
      // ПCY15-230: без importReplays файлы не помечаются seen.
      if (typeof d.importReplays !== 'function') return { failed: names.slice() };
      // ПМ 07:46: read/parse-fail — в retry вотчера, не молча
      const store = safeStore();
      if (!store) return { failed: names.slice() };
      const cfg = A12.normalizeA12Settings(store.settings);
      // ПCG1-230: выключили во время дебаунса — файлы НЕ seen, а retry:
      // иначе бои теряются навсегда.
      if (!cfg.replayWatch || !cfg.replayDir) return { failed: names.slice() };
      const failed = [];
      // ПСКАЛ4-230: файлы читаются по одному в процессе импорта
      // (async-генератор), а не все буферы пачки в RAM разом.
      const items = (async function* () {
        for (const name of names) {
          try {
            // ПВОТЧ230: traversal-имя (../secret.wotbreplay) не читается вне
            // папки реплеев: только basename, resolved-путь внутри replayDir.
            const base = typeof name === 'string' ? d.path.basename(name) : '';
            const dirResolved = d.path.resolve(cfg.replayDir);
            const full = base ? d.path.resolve(dirResolved, base) : '';
            // ПCY16-230: symlink наружу папки не читается.
            let realOk = true;
            if (full && d.fs && typeof d.fs.realpathSync === 'function') {
              try {
                const realDir = d.fs.realpathSync(dirResolved);
                const realFull = d.fs.realpathSync(full);
                realOk = realFull === realDir || realFull.startsWith(realDir + d.path.sep);
              } catch (_e) {
                realOk = false;
              }
            }
            if (
              !base ||
              base !== name ||
              !base.toLowerCase().endsWith('.wotbreplay') ||
              !realOk ||
              !(full === dirResolved || full.startsWith(dirResolved + d.path.sep))
            ) {
              log('[replay-watch] отклонено имя вне папки реплеев: ' + String(name));
              failed.push(name);
              continue;
            }
            // DH2219-PT01: кап 64 МБ до чтения (stat) и по фактической
            // длине после — как путь-импортёр; большой/битый файл вотчера
            // целиком в память main не уезжает.
            const st = d.fs.promises?.stat ? await d.fs.promises.stat(full) : d.fs.statSync(full);
            if (
              !st ||
              (typeof st.isFile === 'function' && !st.isFile()) ||
              st.size > 64 * 1024 * 1024
            )
              throw new Error('replay too large/not file');
            // П23S-BD04: чтение асинхронно — медленный диск не вешает main.
            const buffer = d.fs.promises?.readFile
              ? await d.fs.promises.readFile(full)
              : d.fs.readFileSync(full);
            if (!buffer || buffer.length > 64 * 1024 * 1024)
              throw new Error('replay too large/not file');
            yield { name: base, buffer, path: full }; // ДОЗАП-СТРИМ230: путь для дозаполнения stream после рестарта
          } catch (e) {
            log('[replay-watch] read failed ' + name + ': ' + scrubLog(e));
            failed.push(name);
          }
        }
      })();
      if (typeof d.importReplays === 'function') {
        try {
          const r = await d.importReplays(items);
          if (r && Array.isArray(r.failedNames)) failed.push(...r.failedNames);
          if (r && (r.added || r.failed))
            log(
              '[replay-watch] импорт: +' +
                (r.added || 0) +
                ', пропущено дублей ' +
                (r.skipped || 0) +
                ', не разобрано ' +
                (r.failed || 0),
            );
        } catch (e) {
          log('[replay-watch] import: ' + scrubLog(e));
          failed.push(...names);
        }
      }
      return { failed };
    },
  });

  function syncWatcher() {
    const store = safeStore();
    if (!store) return watcher.stop();
    const cfg = A12.normalizeA12Settings(store.settings);
    if (!cfg.replayWatch) return watcher.stop();
    return watcher.start(cfg.replayDir);
  }

  // п.142: автосброс в настраиваемый час (дефолт 06:00). Архив боёв
  // пишется отдельно от счётчика; официальный счёт не трогаем —
  // новая сессия стартует от текущей карьеры через deps.resetSession.
  function maybeAutoReset(nowMs) {
    const store = safeStore();
    if (!store || !store.session || !store.career) return false;
    if (!A12.autoResetDue(store.settings, store.session, nowMs)) return false;
    let summary = null;
    try {
      summary = typeof d.sessionStats === 'function' ? d.sessionStats() : null;
    } catch (e) {
      log('[a12] sessionStats: ' + scrubLog(e));
    } // GR06-230
    const battlesCapture = Array.isArray(store.sessionBattles)
      ? store.sessionBattles.slice()
      : store.sessionBattles;
    const startedAtCapture = safeField(store.session, 'startedAt');
    // ПDJ4-230: снимок для отката — throw save не оставляет сессию
    // сброшенной с архивом только в памяти; retry повторит целиком.
    // JG25-230: cycle-safe clone (JSON на circular возвращал alias).
    // JG26-230: снимок ВСЕГО store — частичный resetSession, мутирующий
    // поле вне списка отката, тоже откатывается целиком.
    const cloneDeep = (v, seen, budget) => {
      if (!v || typeof v !== 'object') return v;
      if (v instanceof Date) return new Date(v.getTime());
      if (seen.has(v)) return seen.get(v);
      if (budget.n-- <= 0) return v;
      const out = Array.isArray(v) ? [] : {};
      seen.set(v, out);
      for (const k of Object.keys(v).slice(0, 10000)) {
        try {
          out[k] = cloneDeep(v[k], seen, budget);
        } catch (_e) {
          out[k] = undefined;
        }
      }
      return out;
    };
    const rollback = {};
    const rollbackKeys = Object.keys(store).slice(0, 1000);
    for (const k of rollbackKeys) {
      try {
        rollback[k] = cloneDeep(store[k], new WeakMap(), { n: 200000 });
      } catch (_e) {
        rollback[k] = store[k];
      }
    }
    try {
      if (typeof d.resetSession === 'function') d.resetSession();
      const arch = A12.archiveSession(store.sessionArchive, summary, battlesCapture, nowMs);
      if (arch.archived) {
        const last = arch.archive[arch.archive.length - 1];
        if (last && (typeof startedAtCapture === 'string' || typeof startedAtCapture === 'number'))
          last.startedAt = startedAtCapture;
        store.sessionArchive = arch.archive;
      }
      d.saveStore();
      log('[a12] автосброс сессии по часу, архив: ' + (arch.archived ? 'да' : 'пустая сессия'));
      return true;
    } catch (e) {
      // JG26-230: добавленные ключи убираются, все снимковые — назад.
      for (const k of Object.keys(store)) {
        if (!Object.hasOwn(rollback, k)) {
          try {
            delete store[k];
          } catch (_e) {
            store[k] = undefined;
          }
        }
      }
      for (const k of rollbackKeys) {
        try {
          store[k] = rollback[k];
        } catch (_e) {
          // read-only поле store — откат остальных не останавливаем,
          // но проглоченная ошибка учитывается в диагностике.
          noteSwallowed(_e);
        }
      }
      log('[a12] автосброс откачен, save не удался: ' + scrubLog(e));
      return false;
    }
  }

  function applySettings(s) {
    if (!s || typeof s !== 'object') return;
    const store = safeStore();
    if (!store) return;
    const before = A12.normalizeA12Settings(store.settings);
    const merged = { ...before };
    for (const key of Object.keys(A12.A12_DEFAULTS)) {
      if (s[key] !== undefined) merged[key] = s[key];
    }
    // AO34: невалидный пресет игнорируется целиком — попапы не
    // включаются обратно через дефолтный standard.
    const presetValid =
      s.popupPreset === undefined || A12.POPUP_PRESETS.some((p) => p.id === s.popupPreset);
    if (!presetValid) merged.popupPreset = before.popupPreset;
    // ПCG1-230: невалидное значение не сбрасывает настройку в дефолт —
    // сохраняется предыдущее (час автосброса, режим, тоггл, папка).
    if (
      s.sessionAutoResetHour !== undefined &&
      !(
        typeof s.sessionAutoResetHour === 'number' &&
        Number.isFinite(s.sessionAutoResetHour) &&
        s.sessionAutoResetHour >= 0 &&
        s.sessionAutoResetHour <= 23
      )
    )
      merged.sessionAutoResetHour = before.sessionAutoResetHour;
    delete merged.sessionModes; // MAXE3-230: мёртвое поле не сохраняется
    if (s.replayWatch !== undefined && typeof s.replayWatch !== 'boolean')
      merged.replayWatch = before.replayWatch;
    if (s.replayDir !== undefined && typeof s.replayDir !== 'string')
      merged.replayDir = before.replayDir;
    const cfg = A12.normalizeA12Settings(merged);
    if (!store.settings || typeof store.settings !== 'object' || Array.isArray(store.settings))
      store.settings = {};
    Object.assign(store.settings, cfg);
    delete store.settings.sessionModes; // MAXE3-230: миграция удаления из старого store
    if (s.popupPreset !== undefined && presetValid) {
      const preset = A12.popupPresetById(cfg.popupPreset);
      store.settings.popupTemplate = preset.template;
      store.settings.popupDurationSec = preset.durationSec;
      store.settings.battlePopups = preset.template !== 'off';
    }
    if (cfg.replayWatch !== before.replayWatch || cfg.replayDir !== before.replayDir) syncWatcher();
  }

  function state(coreStats) {
    const store = safeStore() || {};
    const core = coreStats || {};
    // JG27/JG29-230: бросающий getter поля store/core — поле отсутствует,
    // state() не propaguje.
    const feed = normalizeFeed(safeField(store, 'replayFeed'));
    // ПА12-СТЕЙТ230: «я» — только по настоящему accountId; без него
    // String(undefined)===String(undefined) находил первого чужого игрока
    // и его клан-тег показывался как свой.
    // AO17: «я» — аккаунт владельца из store, а не accountId реплея:
    // реплей друга не делает его клан своим.
    const account = safeField(store, 'account');
    const accountIdRaw = safeField(account, 'account_id');
    const myId =
      typeof accountIdRaw === 'number' || typeof accountIdRaw === 'string'
        ? String(accountIdRaw).trim()
        : '';
    // П25DE-RL01: последний бой для клан-тега — из своей ленты, не чужой.
    const ownFeed = myId
      ? feed.filter((r) => r.accountId == null || String(r.accountId) === myId)
      : feed;
    const last = ownFeed.length
      ? ownFeed.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0))[0]
      : null;
    const me =
      last && Array.isArray(last.players) && myId && myId !== 'undefined' && myId !== 'null'
        ? last.players.find(
            (p) =>
              (typeof p.accountId === 'number' || typeof p.accountId === 'string') &&
              String(p.accountId).trim() === myId,
          )
        : null;
    const tracking = safeField(core, 'tracking');
    const trackingRows = safeField(tracking, 'rows');
    const sessionTankRows = Array.isArray(trackingRows) ? trackingRows : [];
    const topTanks = safeField(store, 'topTanks');
    const forecastTank = (Array.isArray(topTanks) && topTanks[0]) || null;
    const storeSession = safeField(store, 'session');
    let watcherStatus = null;
    try {
      watcherStatus = watcher.status();
    } catch (_e) {
      watcherStatus = null;
    }
    return A12.a12State({
      settings: safeField(store, 'settings'),
      watcherStatus,
      replayFeed: feed,
      accountId: myId || null, // П25DE-RL01 фильтр ленты в a12State
      session: (() => {
        // GR07-230: throw sessionStats не роняет state()
        try {
          return typeof d.sessionStats === 'function' ? d.sessionStats() : null;
        } catch (e) {
          log('[a12] sessionStats: ' + scrubLog(e));
          return null;
        }
      })(),
      sessionBattles: safeField(store, 'sessionBattles'),
      battleHistory: safeField(store, 'battleHistory'),
      apiLastBattle: safeField(store, 'lastBattle'),
      sessionStartedAt: storeSession
        ? new Date(safeField(storeSession, 'startedAt')).getTime()
        : null,
      sessionArchive: safeField(store, 'sessionArchive'),
      sessionTankRows,
      careerTankRows: topTanks,
      forecastTank,
      clan: {
        apiClanTag:
          safeField(safeField(store, 'career'), 'clanTag') ||
          safeField(safeField(store, 'account'), 'clanTag') ||
          null,
        replayClanTag: me && typeof me.clanTag === 'string' && me.clanTag ? me.clanTag : null,
      },
      apiById: {},
    });
  }

  return { syncWatcher, stopWatcher: () => watcher.stop(), maybeAutoReset, applySettings, state };
}

module.exports = { createA12, normalizeFeed };
