// Blitz Stats 2.2.8, пакет ПЭК: экономика аккаунта (запрос
// пользователя 12 Dec 2026 09:05 CET «после ввода API-ключа добавлять
// экономику»). Единый чистый модуль main+renderer.
//
// ЧТО РЕАЛЬНО ОТДАЁТ WG API (проверено без ключа пользователя: по
// документации полей account/info и коду приложения):
// - обычным application_id БЕЗ входа через WG ID отдаются только
//   публичные счётчики опыта: statistics.all.xp / max_xp аккаунта и
//   all.xp по танкам (tanks/stats). Кредитов/золота там нет;
// - баланс кредитов, золото и свободный опыт лежат в private.*
//   (private.credits / private.gold / private.free_xp, рядом
//   private.is_premium, private.premium_expires_at,
//   private.battle_life_time) — это приватные поля: без access_token
//   входа через WG ID сервер их не отдаёт, а запрос private.* без
//   токена отклоняется (урок 2.1.7: INVALID_FIELDS на весь ответ).
//   Поэтому баланс в этой версии НЕ запрашивается и НЕ показывается:
//   выдуманной цифры нет, в UI честная подпись. Включение после
//   живой проверки с токеном — список 2.2.9;
// - кредиты/золото ЗА БОЙ и по танку API не публикует вообще
//   (ни обычным ключом, ни с токеном такого поля нет).
//
// Откуда экономика здесь: реплеи .wotbreplay (кредиты/опыт/свободный
// опыт/длительность за бой — валовые, ремонт и снаряды в реплее не
// учитываются, «чистая прибыль» не считается), журнал ручного
// ввода/OCR (П6, помечен источником, официальную статистику не
// мутирует и с реплеями НЕ суммируется — один бой мог попасть в оба
// источника) и снимки опыта (xp в снимке; старые снимки без xp дают
// честное «нет данных», а не ноль). Тренировочная комната в
// экономику не входит: там нет экономики боя.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pek228 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Таблица доступности полей: доказательство для отчёта и UI. access: 'key' — обычный application_id; 'token' — только вход через WG ID (access_token); 'none' — API не публикует.
  const API_FIELDS = [
    { field: 'statistics.all.xp (опыт аккаунта)', access: 'key' },
    { field: 'statistics.all.max_xp (рекорд опыта)', access: 'key' },
    { field: 'tanks/stats all.xp (опыт по танку)', access: 'key' },
    { field: 'private.credits (баланс кредитов)', access: 'token' },
    { field: 'private.gold (баланс золота)', access: 'token' },
    { field: 'private.free_xp (свободный опыт)', access: 'token' },
    { field: 'private.is_premium / premium_expires_at', access: 'token' },
    { field: 'private.battle_life_time (время в боях)', access: 'token' },
    { field: 'кредиты/золото за бой и по танку', access: 'none' },
  ];

  const BALANCE_NOTE =
    'Баланс кредитов, золота и свободного опыта обычным ключом не ' +
    'отдаётся: это приватные поля аккаунта, для них нужен вход через ' +
    'WG ID. Цифру не выдумываем — ниже только заработанное по реплеям ' +
    'и журналу.';
  const EMPTY_NOTE =
    'Нет данных: включите запись реплеев в игре и сыграйте бой — или ' +
    'запишите бой в журнал ниже. Нулей вместо данных не показываем.';
  const GROSS_NOTE =
    'Кредиты валовые: ремонт и снаряды в реплее не учитываются, ' + 'чистая прибыль не считается.';

  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  // ПBA-230: одна строгая валидация цифр для реплеев и журнала — только конечное неотрицательное число (не bool/[]/строка/минус).
  function strictNum(v) {
    return isNum(v) && v >= 0 ? v : null;
  }
  // FW-230: кредиты/опыт — целые счётчики; дробное значение — битые данные (null) одинаково в реплеях, агрегате и журнале, а не «бой засчитан, кредиты потеряны» в одном месте и 10.5 в
  // другом.
  function strictCount(v) {
    return Number.isSafeInteger(v) && v >= 0 ? v : null;
  }
  // ПDH0846-BY03: физические капы одного боя как у парсера реплея/журнала.
  const CAP_CREDITS = 10000000;
  const CAP_XP = 1000000;
  const CAP_FREE_XP = 1000000;
  const capped = (v, cap) => {
    const n = strictCount(v);
    return n != null && n <= cap ? n : null;
  };
  // DH0224D17-ZMD09 sweep: кредиты боя подписанные (убыток — факт).
  const cappedSigned = (v, cap) => (Number.isSafeInteger(v) && v >= -cap && v <= cap ? v : null);
  // ПDH0846-BY07: общая нормализация исхода (регистр/русские подписи).
  function normResult(v) {
    if (typeof v !== 'string') return null;
    const r = v.trim().toLowerCase().replace(/ё/g, 'е');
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
      ] /* DH0026D17-ZKY02 */
        .includes(r)
    )
      return 'win';
    if (['loss', 'lose', 'lost', 'defeat', 'поражение', 'проиграл'].includes(r)) return 'loss';
    if (['draw', 'tie', 'ничья'].includes(r)) return 'draw';
    return null;
  }
  // ПDH0846-BY11: малая ненулевая ставка не округляется в 0.
  const rate = (v) =>
    v == null || !Number.isFinite(v)
      ? null
      : v === 0
        ? 0
        : v >= 10
          ? Math.round(v)
          : Math.max(0.1, Math.round(v * 10) / 10);
  // П26EJ-UW01: процент сотыми не округляется в ровно 100 при
  // поражении и в ровно 0 при победе (класс FP04/GR08).
  const pctEdge2 = (part, whole) => {
    if (!(whole > 0) || part == null || part < 0 || part > whole) return null;
    const v =
      Number.isInteger(part) && Number.isInteger(whole)
        ? Number((20000n * BigInt(part) + BigInt(whole)) / (2n * BigInt(whole))) / 100
        : +((100 * part) / whole).toFixed(2); // П29SS29-SS01 точные сотые
    return part < whole && v >= 100 ? 99.99 : part > 0 && v <= 0 ? 0.01 : v;
  };
  // FW-230: '049' и 49 — один танк (канонический id для группировки).
  function canonTankId(v) {
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    return Number.isSafeInteger(v) && v > 0 ? v : null;
  }
  function tsOf(e) {
    // GT11: ts в секундах нормализуется в мс (как gun-marks). CO-07-230: ts=1/эпоха до 2000 — не бой экономики 1970 года.
    if (isNum(e.ts) && e.ts > 0) {
      const t = e.ts < 100000000000 ? e.ts * 1000 : e.ts;
      return t >= Date.UTC(2000, 0, 1) ? t : null;
    }
    // B23-230: дата — только строгий ISO с реальным календарём: 'Feb 31 2026' Date.parse перекатывал в март, бой экономики попадал в чужой день/сессию.
    const raw = typeof e.date === 'string' && e.date ? e.date : e.at;
    if (typeof raw !== 'string') return null;
    const m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
        raw.trim(),
      );
    if (!m) return null;
    const probe = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
    probe.setUTCFullYear(+m[1]);
    if (
      probe.getUTCFullYear() !== +m[1] ||
      probe.getUTCMonth() !== +m[2] - 1 ||
      probe.getUTCDate() !== +m[3] ||
      (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) ||
      (m[4] != null && !m[7]) || // П28KY28-LB02 наивное время боя — не момент
      (m[7] &&
        m[7] !== 'Z' &&
        (+m[7].slice(-2) > 59 ||
          +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720)))
    )
      return null;
    const t = Date.parse(raw.trim());
    return Number.isFinite(t) ? t : null;
  }

  // Одна запись экономики из реплея ленты store.replayFeed. null — запись не экономика (тренировка/мусор без цифр).
  function replayEntry(r) {
    if (!r || typeof r !== 'object') return null;
    // ПBA-230: тренировка опознаётся и по roomType, и по mode (trim/case). ПEZ5-230: тренировка и по-английски, и не только с начала строки ('Комната: тренировочная').
    const isTraining = (v) =>
      typeof v === 'string' &&
      /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(v);
    const strOr = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback); // GT15
    if (isTraining(r.roomType) || isTraining(r.mode)) return null;
    const credits = cappedSigned(r.credits, CAP_CREDITS);
    const xp = capped(r.xp, CAP_XP);
    const freeXp = capped(r.freeXp, CAP_FREE_XP);
    // FW-230: бой только со свободным опытом — тоже экономика.
    if (credits == null && xp == null && freeXp == null) return null;
    const dur = strictNum(r.durationSecs);
    const tankId = canonTankId(r.tankId);
    return {
      ts: tsOf(r),
      tankId: tankId,
      tank: strOr(r.tankName, strOr(r.tank, tankId != null ? 'Танк ' + tankId : 'Без танка')),
      mode: strOr(r.roomType, strOr(r.mode, 'Режим не указан')),
      result: normResult(r.result),
      credits: credits,
      xp: xp,
      freeXp: freeXp,
      durationMin: dur != null && dur > 0 ? dur / 60 : null,
      source: 'replay',
    };
  }

  // Агрегат набора боёв. Средние — только по боям, где поле реально есть (знаменатель честный); нет поля ни в одном бою — null («—»).
  function aggregate(entries) {
    // ПРЕНД-H230: null/мусор в журнале не роняет агрегат и не считается боем; цифры — только строгие неотрицательные числа. ПCX4-230: пустой объект {} — не бой; бой несёт хоть одну
    // цифру/исход.
    const list = (Array.isArray(entries) ? entries : []).filter(
      (e) =>
        e &&
        typeof e === 'object' &&
        !Array.isArray(e) &&
        (cappedSigned(e.credits, CAP_CREDITS) != null ||
          strictCount(e.xp) != null ||
          strictCount(e.freeXp) != null ||
          strictNum(e.durationMin) != null ||
          normResult(e.result) != null),
    );
    const strict = strictNum;
    // CQ16: liczniki calkowite; CQ15: min. czas dla cpm.
    let credits = 0;
    let creditsN = 0;
    let xp = 0;
    let xpN = 0;
    let freeXp = 0;
    let freeXpN = 0;
    let timedCredits = 0;
    let minutes = 0;
    let wins = 0;
    let resultsN = 0;
    // GT13: сумма выше MAX_SAFE_INTEGER — null («—»), не неточная цифра; длительность боя вне 0.5..180 мин в creditsPerMinute не входит.
    const overflow = { credits: false, xp: false, freeXp: false, timed: false };
    const addSafe = (sum, v, key) => {
      if (sum > Number.MAX_SAFE_INTEGER - v) {
        overflow[key] = true;
        return sum;
      }
      return sum + v;
    };
    const timedOk = (e) => {
      const d = strict(e.durationMin);
      return d != null && d >= 0.5 && d <= 180;
    };
    let creditsMean = 0;
    let xpMean = 0;
    for (const e of list) {
      const ec = cappedSigned(e.credits, CAP_CREDITS);
      const ex = capped(e.xp, CAP_XP);
      const ef = capped(e.freeXp, CAP_FREE_XP);
      const ed = strict(e.durationMin);
      if (ec != null) {
        credits = addSafe(credits, ec, 'credits');
        creditsN++;
        creditsMean += (ec - creditsMean) / creditsN;
        if (timedOk(e)) {
          timedCredits = addSafe(timedCredits, ec, 'timed');
          minutes += ed;
        }
      }
      if (ex != null) {
        xp = addSafe(xp, ex, 'xp');
        xpN++;
        xpMean += (ex - xpMean) / xpN;
      }
      if (ef != null) {
        freeXp = addSafe(freeXp, ef, 'freeXp');
        freeXpN++;
      }
      const nr = normResult(e.result);
      if (nr) {
        resultsN++;
        if (nr === 'win') wins++;
      }
    }
    return {
      battles: list.length,
      credits: creditsN && !overflow.credits ? credits : null,
      creditsBattles: creditsN,
      creditsPerBattle: creditsN ? rate(overflow.credits ? creditsMean : credits / creditsN) : null,
      creditsPerMinute: minutes > 0 && !overflow.timed ? rate(timedCredits / minutes) : null,
      timedBattles: list.filter((e) => cappedSigned(e.credits, CAP_CREDITS) != null && timedOk(e))
        .length,
      xpBattles: xpN,
      freeXpBattles: freeXpN,
      xp: xpN && !overflow.xp ? xp : null,
      xpPerBattle: xpN ? rate(overflow.xp ? xpMean : xp / xpN) : null,
      freeXp: freeXpN && !overflow.freeXp ? freeXp : null,
      winrate: pctEdge2(wins, resultsN), // П26EJ-UW01
    };
  }

  function groupRows(entries, keyOf, labelOf) {
    // ПBA-230: Map — ключи 'constructor'/'__proto__' не роняют карточку.
    const by = new Map();
    for (const e of entries) {
      const k = keyOf(e);
      if (!by.has(k)) by.set(k, { label: labelOf(e), list: [] });
      by.get(k).list.push(e);
    }
    return [...by.values()]
      .map((g) => Object.assign({ label: g.label }, aggregate(g.list)))
      .sort((a, b) => {
        // ПDH0846-BY08: неизвестное не ниже честного нуля, но ниже положительного.
        const av = a.creditsPerBattle;
        const bv = b.creditsPerBattle;
        if (av == null && bv == null) return b.battles - a.battles;
        if (av == null) return bv === 0 ? -1 : 1;
        if (bv == null) return av === 0 ? 1 : -1;
        return bv - av || b.battles - a.battles;
      });
  }

  // Опыт по снимкам: дельта xp между снимком на/перед датой fromDate и текущей карьерой. Снимок без xp (старый формат) или карьера без xp — честный null; отрицательная дельта —
  // противоречие, не clamp.
  function validDateStr(v) {
    // ПBA-230: реальная календарная дата, не '2026-13-40'.
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }
  const fmtDayRu230 = (v) =>
    validDateStr(v) ? v.slice(8, 10) + '.' + v.slice(5, 7) + '.' + v.slice(0, 4) : '—'; // ПDH0546D16-VY02 дата-день русским форматом, не сырым ISO
  function snapshotXp(snapshots, career, fromDate) {
    const raw = (Array.isArray(snapshots) ? snapshots : []).filter(
      // GT12: xp/бои — целые счётчики, дробное не печатается.
      (s) => s && validDateStr(s.date) && strictCount(s.xp) != null,
    );
    // ПEZ5-230: дубли одной даты с разными цифрами — противоречие, результат не зависит от порядка входа; одинаковые дубли сливаются.
    const byDate = new Map();
    for (const s of raw) {
      const prev = byDate.get(s.date);
      if (!prev) {
        byDate.set(s.date, {
          date: s.date,
          xp: s.xp,
          regularBattles: strictCount(s.regularBattles),
          contradiction: false,
        });
      } else {
        if (prev.xp !== s.xp) prev.contradiction = true;
        const rb = strictCount(s.regularBattles);
        if (rb != null && prev.regularBattles != null && rb !== prev.regularBattles)
          prev.contradiction = true;
        if (prev.regularBattles == null) prev.regularBattles = rb;
      }
    }
    const list = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const curXp = career ? strictCount(career.xp) : null;
    const curBattles = career ? strictCount(career.regularBattles) : null;
    if (!list.length || curXp == null || curBattles == null) return null;
    const from = validDateStr(fromDate) ? fromDate : null;
    let base = null;
    for (const s of list) if (!from || s.date <= from) base = s;
    if (!base) return null;
    if (base.contradiction) return { contradiction: true, fromDate: base.date };
    const xpDelta = curXp - base.xp;
    // ПBA-230: снимок без regularBattles — база боёв неизвестна (null), xpPerBattle не считается от всей карьеры под видом периода.
    const baseBattles = strictCount(base.regularBattles);
    const battlesDelta = baseBattles == null ? null : curBattles - baseBattles;
    if (
      xpDelta < 0 ||
      (battlesDelta != null && battlesDelta < 0) ||
      (xpDelta > 0 && battlesDelta === 0)
    ) {
      // ПDH0846-BY05
      return { contradiction: true, fromDate: base.date };
    }
    return {
      fromDate: base.date,
      battles: battlesDelta,
      xp: xpDelta,
      xpPerBattle:
        battlesDelta != null && battlesDelta > 0 ? Math.round(xpDelta / battlesDelta) : null,
    };
  }

  // Главная модель. opts: {replays, journal, sessionStartedAt (ms), today (игровой день 'YYYY-MM-DD'), gameDayFn(ms)->date, snapshots, career, weekFromDate}. Вход не мутируется.
  function economyModel(opts) {
    const o = opts || {};
    const nowMs0 = isNum(o.now) ? o.now : Date.now();
    const entries = (Array.isArray(o.replays) ? o.replays : [])
      .map(replayEntry)
      // ПDH0846-BY04: будущий реплей не входит ни в какие итоги (5 мин skew часов).
      .filter((e) => e && (e.ts == null || e.ts <= nowMs0 + 300000))
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const journal = Array.isArray(o.journal) ? o.journal : [];
    // ПBA-230: null-прототип — source '__proto__'/'constructor' считается обычной записью; цифры журнала строгие, как у реплеев.
    const journalBySource = Object.create(null);
    let journalCredits = 0;
    let journalCreditsN = 0;
    let journalOverflow = false;
    const seenJournalIds = new Set(); // GT14: дубль id — одна запись
    for (const e of journal) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
      // ПDH0846-BY06: чтение журнала — те же правила, что запись p6: тренировка/будущее/капы/дедуп без id по содержанию.
      const isTrainingJ = (v) =>
        typeof v === 'string' &&
        /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(
          v,
        );
      if (isTrainingJ(e.mode) || isTrainingJ(e.roomType)) continue;
      // QC1605-1222: момент журнала — та же строгая tsOf, что бои реплеев: несуществующая/словесная/наивная дата и битый ts не перекатываются сырым Date.parse в итог, запись отклоняется; без даты — legacy-запись считается.
      const rawAt = [e.at, e.date].find((v) => typeof v === 'string' && v.trim()) || null;
      const atMs = rawAt ? tsOf({ date: rawAt }) : typeof e.ts === 'number' ? tsOf(e) : null;
      if ((rawAt || typeof e.ts === 'number') && atMs == null) continue;
      if (atMs != null && atMs > nowMs0 + 300000) continue;
      if (e.credits != null && cappedSigned(e.credits, 10000000) == null) continue;
      if (e.xp != null && capped(e.xp, 100000) == null) continue;
      if (e.freeXp != null && capped(e.freeXp, 100000) == null) continue;
      const jid =
        (typeof e.id === 'string' && e.id) || typeof e.id === 'number'
          ? typeof e.id + ':' + e.id
          : 'c:' +
            JSON.stringify([
              e.credits ?? null,
              e.xp ?? null,
              e.freeXp ?? null,
              e.at ?? e.date ?? e.ts ?? null,
              e.tank ?? e.tankName ?? null,
              e.mode ?? null,
              e.source ?? null,
              normResult(e.result),
            ]);
      if (seenJournalIds.has(jid)) continue;
      seenJournalIds.add(jid);
      const jc = cappedSigned(e.credits, 10000000);
      if (jc == null && capped(e.xp, 100000) == null && capped(e.freeXp, 100000) == null) continue;
      const src = typeof e.source === 'string' && e.source ? e.source : 'manual-entry';
      journalBySource[src] = (journalBySource[src] || 0) + 1;
      if (jc != null) {
        if (journalCredits > Number.MAX_SAFE_INTEGER - jc) journalOverflow = true;
        else journalCredits += jc;
        journalCreditsN++;
      }
    }
    const sessionFrom = isNum(o.sessionStartedAt) ? o.sessionStartedAt : null;
    // ПBA-230: реплей из будущего (часы/копия) в текущую сессию не входит.
    const nowMs = isNum(o.now) ? o.now : Date.now();
    const sessionEntries =
      sessionFrom == null
        ? []
        : entries.filter((e) => e.ts != null && e.ts >= sessionFrom && e.ts <= nowMs);
    const dayEntries =
      o.today && typeof o.gameDayFn === 'function'
        ? entries.filter((e) => {
            if (e.ts == null) return false;
            try {
              return o.gameDayFn(e.ts) === o.today;
            } catch (_err) {
              return false; // ПEZ5-230: бросающий gameDayFn не роняет экономику
            }
          })
        : [];
    const all = aggregate(entries);
    return {
      available: entries.length > 0,
      balanceNote: BALANCE_NOTE,
      emptyNote: EMPTY_NOTE,
      grossNote: GROSS_NOTE,
      apiFields: API_FIELDS,
      all: all,
      session: Object.assign(aggregate(sessionEntries), {
        hasSession: sessionFrom != null,
      }),
      day: aggregate(dayEntries),
      byTank: groupRows(
        entries,
        (e) => (canonTankId(e.tankId) != null ? 'id:' + canonTankId(e.tankId) : 'name:' + e.tank),
        (e) => e.tank,
      ),
      byMode: groupRows(
        entries,
        (e) =>
          String(e.mode || '')
            .trim()
            .toLowerCase(), // ПDH0846-BY08 регистр режима
        (e) => String(e.mode || '').trim(),
      ),
      journal: {
        battles: Object.keys(journalBySource).reduce((s, k) => s + journalBySource[k], 0),
        bySource: journalBySource,
        credits: journalCreditsN && !journalOverflow ? journalCredits : null,
        note:
          'Журнал (ручной ввод/OCR) считается отдельно и с реплеями не ' +
          'суммируется: один бой мог попасть в оба источника. ' +
          'Официальную статистику журнал не меняет.',
      },
      snapshotXpWeek: snapshotXp(o.snapshots, o.career, o.weekFromDate || null),
    };
  }

  const SOURCE_LABELS = {
    replay: 'реплеи',
    'manual-entry': 'введено вручную',
    'ocr-screenshot': 'распознано со скриншота',
    'ocr-auto-preliminary': 'OCR экрана результатов (предварительно)',
  };

  function kv(ctx, label, value) {
    return (
      '<div class="p1-kv"><span>' +
      ctx.esc(label) +
      '</span><b style="font-variant-numeric:tabular-nums">' +
      value +
      '</b></div>'
    );
  }
  // П29PL29-PL01: кредиты бывают отрицательными — знаковый формат, общий fmt счётчиков не трогаем.
  const fmtSigned = (ctx, v) =>
    typeof v === 'number' && Number.isFinite(v) && v < 0 ? '−' + ctx.fmt(-v) : ctx.fmt(v);
  function aggLine(ctx, a) {
    if (!a?.battles) return 'нет боёв с данными';
    const parts = [
      ctx.fmt(a.battles) + ' ' + ctx.plural(a.battles, 'бой', 'боя', 'боёв'),
      'кредиты ' + fmtSigned(ctx, a.credits),
      fmtSigned(ctx, a.creditsPerBattle) + '/бой',
    ];
    if (a.creditsPerMinute != null) parts.push(fmtSigned(ctx, a.creditsPerMinute) + '/мин');
    // ПDH0846-BY02: среднее называет знаменатель покрытия.
    if (a.creditsBattles != null && a.creditsBattles < a.battles)
      parts.push('кредиты известны по ' + ctx.fmt(a.creditsBattles) + ' из ' + ctx.fmt(a.battles)); // ПDH0546D16-VY03 группировка тысяч
    if (a.xpBattles != null && a.xpBattles < a.battles)
      parts.push('опыт известен по ' + ctx.fmt(a.xpBattles) + ' из ' + ctx.fmt(a.battles)); // ПDH0546D16-VY03
    parts.push('опыт ' + ctx.fmt(a.xp) + ' (' + ctx.fmt(a.xpPerBattle) + '/бой)');
    if (a.freeXp != null) parts.push('своб. опыт ' + ctx.fmt(a.freeXp));
    return parts.join(' · ');
  }
  function rowsTable(ctx, title, rows) {
    if (!Array.isArray(rows) || !rows.length) return '';
    const body = rows
      .slice(0, 12)
      .map(
        (r) =>
          '<tr><td>' +
          ctx.esc(r.label) +
          '</td><td>' +
          ctx.fmt(r.battles) +
          '</td><td>' +
          fmtSigned(ctx, r.credits) +
          '</td><td>' +
          fmtSigned(ctx, r.creditsPerBattle) +
          '</td><td>' +
          fmtSigned(ctx, r.creditsPerMinute) +
          '</td><td>' +
          ctx.fmt(r.xpPerBattle) +
          '</td></tr>',
      )
      .join('');
    return (
      '<div style="margin-top:10px"><b>' +
      ctx.esc(title) +
      '</b></div>' +
      '<div tabindex="0" role="region" aria-label="' +
      ctx.esc(title) +
      '" style="max-height:calc(300px / var(--ui-zoom,1));overflow-y:auto;margin-top:6px;overscroll-behavior:contain">' +
      '<table class="trk" style="font-variant-numeric:tabular-nums"><thead><tr><th scope="col">' +
      ctx.esc(title === 'По танкам (реплеи)' ? 'Танк' : 'Режим') +
      '</th><th scope="col">Боёв</th><th scope="col">Кредиты</th><th scope="col">Кр./бой</th><th scope="col">Кр./мин</th><th scope="col">Опыт/бой</th></tr></thead><tbody>' +
      body +
      '</tbody></table></div>' +
      // ПBA-230: обрезка до 12 строк честно подписана.
      (rows.length > 12
        ? '<div class="hint" style="margin-top:4px">Показано 12 из ' +
          ctx.fmt(rows.length) + // ПDH0546D16-VY03
          ' — остальные ниже по кредитам за бой.</div>'
        : '')
    );
  }

  // HTML карточки «Экономика аккаунта». journalHtml — существующая форма/таблица журнала П6 (один дом, без дубля карточек).
  function economyHtml(ctx, m, journalHtml) {
    const head = '<div class="hint">' + ctx.esc(BALANCE_NOTE) + '</div>';
    const journal =
      '<div style="margin-top:14px"><b>Журнал боя (вручную / OCR)</b></div>' +
      (journalHtml || '<div class="hint">Журнал недоступен.</div>');
    if (!m?.available) {
      const snap =
        m?.snapshotXpWeek && !m.snapshotXpWeek.contradiction
          ? kv(
              ctx,
              'Опыт по снимкам с ' + fmtDayRu230(m.snapshotXpWeek.fromDate), // ПDH0546D16-VY02
              ctx.fmt(m.snapshotXpWeek.xp) +
                ' за ' +
                ctx.fmt(m.snapshotXpWeek.battles) +
                ' ' +
                ctx.plural(m.snapshotXpWeek.battles, 'бой', 'боя', 'боёв') /* П23R-AZ10 */,
            )
          : '';
      return (
        head +
        '<div class="hint" style="margin-top:8px">' +
        ctx.esc(EMPTY_NOTE) +
        '</div>' +
        snap +
        journal
      );
    }
    const journalLine = m.journal?.battles
      ? kv(
          ctx,
          'Журнал отдельно (не суммируется с реплеями)',
          ctx.fmt(m.journal.battles) + ' зап. · кредиты ' + ctx.fmt(m.journal.credits),
        )
      : '';
    const snap = m.snapshotXpWeek
      ? m.snapshotXpWeek.contradiction
        ? '<div class="hint" style="margin-top:6px">Снимки опыта расходятся с карьерой — цифра скрыта, а не подогнана.</div>'
        : kv(
            ctx,
            'Опыт по снимкам с ' + fmtDayRu230(m.snapshotXpWeek.fromDate), // ПDH0546D16-VY02
            ctx.fmt(m.snapshotXpWeek.xp) +
              ' (' +
              ctx.fmt(m.snapshotXpWeek.xpPerBattle) +
              '/бой, ' +
              ctx.fmt(m.snapshotXpWeek.battles) +
              ' ' +
              ctx.plural(m.snapshotXpWeek.battles, 'бой', 'боя', 'боёв') +
              ')' /* П23R-AZ10 */,
          )
      : '';
    return (
      head +
      kv(ctx, 'Сессия (реплеи с начала сессии)', ctx.esc(aggLine(ctx, m.session))) +
      kv(ctx, 'Сегодня, игровой день (реплеи)', ctx.esc(aggLine(ctx, m.day))) +
      kv(ctx, 'Все импортированные реплеи', ctx.esc(aggLine(ctx, m.all))) +
      journalLine +
      snap +
      rowsTable(ctx, 'По танкам (реплеи)', m.byTank) +
      rowsTable(ctx, 'По режимам (реплеи)', m.byMode) +
      '<div class="hint" style="margin-top:8px">' +
      ctx.esc(GROSS_NOTE) +
      ' ' +
      ctx.esc(m.journal?.note || '') +
      '</div>' +
      journal
    );
  }

  for (const f of API_FIELDS) Object.freeze(f);
  Object.freeze(API_FIELDS);
  Object.freeze(SOURCE_LABELS);
  return {
    API_FIELDS: API_FIELDS,
    BALANCE_NOTE: BALANCE_NOTE,
    EMPTY_NOTE: EMPTY_NOTE,
    GROSS_NOTE: GROSS_NOTE,
    SOURCE_LABELS: SOURCE_LABELS,
    replayEntry: replayEntry,
    aggregate: aggregate,
    snapshotXp: snapshotXp,
    economyModel: economyModel,
    economyHtml: economyHtml,
  };
});
