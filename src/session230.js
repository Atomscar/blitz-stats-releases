// session230.js — 2.3.0 пакеты П2/П3: п.7 сводка сессии из реплеев одним
// объектом, п.8 сверка API↔реплей, п.42 экономика сессии и честность
// цифр, п.110 карантин аномальных боёв с причиной.
// Чистые функции, UMD (main require + renderer global). Нет данных —
// null и coverage, а не 0: отсутствие поля не равно нулю.
// Чистое ядро (хелперы и п.110 карантин) — session-core230.js
// (распил порция 13): в браузере грузится перед этим файлом
// (root.SessionCore230), в Node подключается require ниже;
// battleAnomalies/quarantineBattles реэкспортируются прежним API
// (===), REASONS — копия, как раньше.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./session-core230.js'));
  else root.Session230 = factory(root.SessionCore230);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const {
    num,
    count,
    pctExact,
    round,
    rowsOf,
    safeGet,
    normId,
    outcomeOf,
    REASONS,
    battleAnomalies,
    quarantineBattles,
  } = Core;
  // ---------- п.7 + п.42: сводка сессии одним объектом ----------
  const SUM_FIELDS =
    'damage frags xp baseXp freeXp credits assisted blocked shots hits penetrations'.split(' ');
  const EXPENSE_FIELDS = ['creditsSpent', 'consumablesCost', 'repairCost', 'ammoCost'];
  function fieldStat(rows, key, allowNegative) {
    let sum = 0;
    let known = 0;
    let poisoned = false;
    for (const r of rows) {
      const raw = num(safeGet(r, key));
      // CM03: unsafe счётчик не суммируется в выдуманный итог.
      if (raw != null && Number.isInteger(raw) && !Number.isSafeInteger(raw)) poisoned = true;
      const v =
        raw != null && Number.isSafeInteger(raw) && (allowNegative || raw >= 0) ? raw : null;
      if (v == null) continue;
      if (!Number.isSafeInteger(sum + v)) poisoned = true;
      sum += v;
      known++;
    }
    const finite = Number.isFinite(sum) && !poisoned;
    return {
      total: known && finite ? sum : null,
      avg: known && finite ? round(sum / known, 1) : null,
      known,
      coverage: rows.length ? round(known / rows.length, 3) : null,
    };
  }
  // ППЕРФ230: ключи снимка — константа модуля, не split на вызов.
  const SNAP_KEYS =
    'result win damage frags xp baseXp freeXp credits assisted blocked shots hits penetrations survived durationSecs tankId tank_id arenaId id map mode roomType roomTypeId ts at date hitpointsLeft hitpointsMax accuracy creditsSpent consumablesCost repairCost ammoCost mastery masteryDegree tankName spotted accountId account_id ownerAccountId owner_account_id region ownerRegion owner_region arena_id recordId capture droppedCapture capturePoints dropped_capture_points damageReceived losses draws battleTime winSurvived medals damage_dealt survived_battles' /* ПDH2346D16-ZKP04 алиасы урона/выживания в снимке сводки */ /* ПDH0806D16-ZB01 снимок сводки несёт все поля конфликта дубля карантина, ZB07 winSurvived */
      .split(' ');
  function replaySessionSummary(rows, opts) {
    // HY15: снимок полей один раз — getter не подменяет damage между
    // карантином и суммами.
    const snapped = rowsOf(rows).map((r) => {
      const o = {};
      for (const k of SNAP_KEYS) {
        const v = safeGet(r, k);
        if (v !== undefined) o[k] = v;
      }
      if (o.damage == null && o.damage_dealt != null)
        o.damage =
          o.damage_dealt; /* ПDH2346D16-ZKP04 damage_dealt — тот же урон, что damage детекта танка */
      else if (o.damage != null && o.damage_dealt != null && num(o.damage) !== num(o.damage_dealt))
        o.damage =
          null; /* ПDH2346D16-ZKP03/ZKP04 конфликт форм — урон неизвестен, не первая форма */
      return o;
    });
    // Фронт C-230: тренировка — не бой сессии/экономики и не карантин.
    const isTraining = (r) =>
      num(safeGet(r, 'roomTypeId')) === 2 || // DA12-230: '2' строкой — та же тренировка
      (typeof r.roomType === 'string' &&
        /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(
          r.roomType,
        )) ||
      (typeof r.mode === 'string' &&
        /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(
          r.mode,
        ));
    const KNOWN_ROOM_IDS_RV = new Set([0, 1, 2, 4, 5, 7, 8, 22, 23, 24, 25, 26, 54]);
    const isUnknownRoomRV = (r) => {
      const rawRoom = safeGet(r, 'roomTypeId');
      const id = num(rawRoom);
      return (
        (rawRoom != null && rawRoom !== '' && id == null) ||
        (id != null &&
          !KNOWN_ROOM_IDS_RV.has(
            id,
          )) /* ПDH0126D16-TB04 заданный битый roomTypeId — неизвестная комната */ ||
        (typeof r.roomType === 'string' && /^Тип \d+$/.test(r.roomType.trim()))
      );
    }; // П29RV29-RV01 неизвестная комната — не обычный бой (PY10 sweep)
    // RI02-0026: opts.accountId — только свой аккаунт (канон
    // ownAccountFeed: без метки — legacy свои, чужая метка — не в
    // цифрах и не в карантине; битый accountId закрывает ленту).
    // opts.sinceMs — граница начала сессии: сводка сессии не тянет
    // бои до неё. Без opts поведение прежнее (вся переданная лента).
    // П28JH-ZR04: канон accountId — normId карантина ('111.0'/'+111'/
    // '1.11e2'/BigInt — свой), только цифровая идентичность.
    const canonAcc = (v) => {
      const n = normId(v);
      return n != null && /^\d+$/.test(n) ? 'n:' + n : null;
    };
    const accOfZEE = (r) => {
      const set = new Set(
        ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
          .map((k) => canonAcc(safeGet(r, k)))
          .filter(Boolean),
      );
      return set.size > 1 ? 'conflict' : [...set][0] || null;
    }; // все формы владельца одним каноном, конфликт — не факт идентичности
    const identOfZFD = (r) => {
      const set = new Set(
        ['arenaId', 'arena_id', 'recordId', 'id'].map((k) => normId(safeGet(r, k))).filter(Boolean),
      );
      return set.size > 1 ? 'conflict' : [...set][0] || null;
    }; // все формы идентичности боя одним каноном
    // П26EK-UZ03: область — пара accountId+region (opts.region или
    // регион первого своего боя; legacy без региона матчится как раньше).
    const canonRegion = (v) => {
      const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
      return r === 'com'
        ? 'na'
        : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */
              .includes(r)
          ? r
          : null;
    };
    const ownAccRaw =
      opts && typeof opts === 'object'
        ? (['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
            .map((k) => safeGet(opts, k))
            .find((v) => v != null && v !== '') ?? null)
        : null;
    const ownAccConflictZEE = !!(
      opts &&
      typeof opts === 'object' &&
      new Set(
        ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
          .map((k) => canonAcc(safeGet(opts, k)))
          .filter(Boolean),
      ).size > 1
    ); // конфликт форм владельца области
    const ownAcc = ownAccConflictZEE
      ? null
      : ownAccRaw == null || ownAccRaw === ''
        ? undefined
        : canonAcc(ownAccRaw); /* DH1429D16-ZEE06 конфликт форм владельца области закрывает ленту */
    const sinceMsRaw = opts && typeof opts === 'object' ? safeGet(opts, 'sinceMs') : null;
    /* biome-ignore format: компактно (длинный модуль, ratchet) */ const sinceMsNum = num(sinceMsRaw) ?? (typeof sinceMsRaw === 'bigint' && sinceMsRaw <= 9007199254740991n && sinceMsRaw >= -9007199254740991n ? Number(sinceMsRaw) : sinceMsRaw instanceof Date ? +sinceMsRaw : null); // ПDH1746D15-NR06 числовая строка/BigInt/Date — та же граница (DA05/MF01 через num)
    /* biome-ignore format: компактно (длинный модуль, ratchet) */ const sinceMs = Number.isFinite(sinceMsNum) ? (sinceMsNum > 0 && sinceMsNum < 100000000000 ? sinceMsNum * 1000 : sinceMsNum) /* ПDH0126D16-TB10 граница в секундах — тот же момент */ : sinceMsRaw == null || (typeof sinceMsRaw === 'string' && !sinceMsRaw.trim()) ? null : Infinity; // ПDH1746D15-NR06 заданный мусор — воздержание (scope=session, пусто), не вся лента
    const ownRegionRaw =
      opts && typeof opts === 'object'
        ? (['region', 'ownerRegion', 'owner_region']
            .map((k) => safeGet(opts, k))
            .find((v) => v != null && !(typeof v === 'string' && v.trim() === '')) ?? null)
        : null;
    const ownRegionConflictZFD = !!(
      opts &&
      typeof opts === 'object' &&
      new Set(
        ['region', 'ownerRegion', 'owner_region']
          .map((k) => canonRegion(safeGet(opts, k)))
          .filter(Boolean),
      ).size > 1
    );
    const regRawOfZFD = (r) =>
      ['region', 'ownerRegion', 'owner_region']
        .map((k) => safeGet(r, k))
        .find((v) => v != null && !(typeof v === 'string' && v.trim() === '')) ?? null;
    const regCanonOfZFD = (r) => {
      const set = new Set(
        ['region', 'ownerRegion', 'owner_region']
          .map((k) => canonRegion(safeGet(r, k)))
          .filter(Boolean),
      );
      return set.size > 1 ? 'conflict' : [...set][0] || null;
    };
    // П28JH-ZR03: заданный неизвестный регион — не отсутствие региона.
    const regionGiven = (v) => v != null && !(typeof v === 'string' && v.trim() === '');
    let ownRegion = canonRegion(ownRegionRaw);
    // П27HK-YH04: без явного региона смешанная лента одного ID в двух
    // регионах регион порядком строк не выбирает: чужие регионы
    // исключаются все (честное воздержание), один регион ленты — он.
    let ambiguousRegion = ownRegionConflictZFD || (regionGiven(ownRegionRaw) && ownRegion == null);
    if (ownRegion == null && !ambiguousRegion && ownAcc != null) {
      const regions = new Set();
      for (const r of snapped) {
        if (accOfZEE(r) !== ownAcc) continue; /* DH1429D16-ZEE06 */
        const rr = regCanonOfZFD(r);
        if (rr) regions.add(rr);
      }
      if (regions.size === 1) ownRegion = [...regions][0];
      else if (regions.size > 1) ambiguousRegion = true;
    }
    const feedAccountsLT = new Set(
      snapped.map((r) => accOfZEE(r)).filter((x) => x && x !== 'conflict'),
    ); /* DH1429D16-ZEE06 */
    const ambiguousLegacyAccountLT =
      ownAcc != null && [...feedAccountsLT].some((a) => a !== ownAcc); // П28MC28-MF02 чужой в ленте без своего — legacy тоже неоднозначен // П28LT28-LW08 legacy без accountId при двух аккаунтах ленты неоднозначен — воздержание, как регион
    let excludedForeign = 0;
    let excludedBeforeSession = 0;
    let excludedUnknownTime = 0;
    // П29PN29-PN03: дубль исключённого боя по id (без id — точный
    // снимок полей) не двоит excluded-счётчики, а назван в duplicates,
    // как повторный импорт включённых боёв (карантин).
    let excludedDuplicates = 0;
    const seenExcluded = new Set();
    const countExcluded = (kind, r) => {
      const id = identOfZFD(r);
      // ПDH0409D16-UV01: дедуп исключённых ключуется владельцем и
      // регионом, не только arenaId: один arenaId чужих аккаунтов —
      // разные бои учёта изоляции, а не дубль одного.
      const accKey = accOfZEE(r) || 'legacy'; /* DH1429D16-ZEE06 */
      const regRaw = regRawOfZFD(r);
      const regKey =
        canonRegion(regRaw) ||
        (regRaw != null && !(typeof regRaw === 'string' && regRaw.trim() === '')
          ? 'bad:' + String(regRaw).trim().toLowerCase()
          : 'legacy');
      const key =
        kind + '|' + accKey + '|' + regKey + '|' + (id ? 'id:' + id : 'exact:' + JSON.stringify(r));
      if (seenExcluded.has(key)) {
        excludedDuplicates++;
        return false;
      }
      seenExcluded.add(key);
      return true;
    };
    // П26DM-230 SE01: один канон времени боя для границы сессии и
    // карантина: ts/at/date числом, строкой цифр, BigInt, Date и
    // строгим ISO; секунды нормализуются, как в карантине (at/date),
    // ts в секундах — как раньше граница (карантин его всё равно метит).
    const battleTimeMs = (r) => {
      for (const k of ['ts', 'at', 'date']) {
        const raw = safeGet(r, k);
        if (raw == null || raw === '') continue;
        let t = null;
        let dm = null;
        let dateOnly = false; // П27FO-XG05 дата без времени — день, не момент
        if (typeof raw === 'number' && Number.isFinite(raw)) t = raw;
        else if (typeof raw === 'bigint' && raw <= 9007199254740991n && raw >= -9007199254740991n)
          t = Number(raw);
        else if (raw && typeof raw === 'object' && typeof safeGet(raw, 'getTime') === 'function') {
          try {
            t = raw.getTime();
          } catch {
            t = null;
          }
        } else if (typeof raw === 'string' && /^\d+(?:\.0*)?$/.test(raw.trim()))
          t = Number(raw.trim());
        else if (typeof raw === 'string') {
          const str = raw.trim();
          dm =
            /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
              str,
            );
          if (!dm) continue;
          const probe = new Date(Date.UTC(2000, +dm[2] - 1, +dm[3]));
          probe.setUTCFullYear(+dm[1]);
          const calOk =
            probe.getUTCFullYear() === +dm[1] &&
            probe.getUTCMonth() === +dm[2] - 1 &&
            probe.getUTCDate() === +dm[3];
          const timeOk =
            dm[4] == null || (+dm[4] <= 23 && +dm[5] <= 59 && (dm[6] == null || +dm[6] <= 59));
          const offFA = dm[7] && dm[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(dm[7]) : null; // П27FA-VQ04 зона обязательна, смещение -12:00..+14:00
          if (
            !calOk ||
            !timeOk ||
            (offFA &&
              (+offFA[2] > 59 || +offFA[1] * 60 + +offFA[2] > (dm[7][0] === '+' ? 840 : 720)))
          )
            continue;
          t = Date.parse(str);
          dateOnly = dm[4] == null;
        }
        if (!Number.isFinite(t) || t <= 0) continue;
        // ПDH0409D16-UV03: дата без времени — локальный календарный
        // день процесса, не UTC-полночь: окно дня для границы сессии.
        let dayStart = null;
        let dayEnd = null;
        if (dateOnly && dm) {
          dayStart = new Date(+dm[1], +dm[2] - 1, +dm[3]).getTime();
          dayEnd = new Date(+dm[1], +dm[2] - 1, +dm[3] + 1).getTime();
        }
        return { ms: t < 100000000000 ? t * 1000 : t, dateOnly, dayStart, dayEnd };
      }
      return null;
    };
    const scoped = snapped.filter((r) => {
      // П28KH28-KP02: заданный, но битый accountId закрывает ленту
      // целиком (legacy без метки не свой), как обещает комментарий выше.
      if (ownAcc === null) {
        if (countExcluded('foreign', r)) excludedForeign++;
        return false;
      }
      if (ownAcc !== undefined) {
        const aGiven = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].some(
          (k) => {
            const v = safeGet(r, k);
            return v != null && v !== '';
          },
        );
        if (!(!aGiven && !ambiguousLegacyAccountLT) && accOfZEE(r) !== ownAcc) {
          /* DH1429D16-ZEE06 */ // П28LT28-LW08
          if (countExcluded('foreign', r)) excludedForeign++;
          return false;
        }
      }
      // П28KH28-KP03: область — пара целиком: заданный регион фильтрует
      // и без accountId, неизвестный регион области — воздержание (ZR03).
      if (ownAcc !== undefined || regionGiven(ownRegionRaw)) {
        const rowRegionRaw = regRawOfZFD(r);
        const rowRegion = regCanonOfZFD(r);
        // П28JH-ZR03: неизвестная метка ('us'/123) — не legacy, чужая область.
        // ПDH0409D16-UV02: при неоднозначном регионе legacy-бой без
        // региона тоже воздержание: он мог быть любого из регионов
        // ленты, как legacy без accountId при двух аккаунтах.
        if (
          (regionGiven(rowRegionRaw) && (rowRegion == null || rowRegion === 'conflict')) ||
          ambiguousRegion ||
          (ownRegion != null && rowRegion != null && rowRegion !== ownRegion)
        ) {
          if (countExcluded('foreign', r)) excludedForeign++;
          return false;
        }
      }
      if (sinceMs != null) {
        const bt = battleTimeMs(r);
        if (bt == null) {
          if (countExcluded('unknownTime', r)) excludedUnknownTime++; // П26DM-230 SE01: без доказуемого времени — вне сессии, но не «до сессии»
          return false;
        }
        // П27FO-XG05: бой только с датой, чей календарный день
        // пересекается с границей сессии, мог быть после неё —
        // время неизвестно, а не «до сессии» по полуночи UTC.
        // День целиком до границы — excludedBeforeSession, целиком
        // после начала сессии — бой сессии, как раньше.
        // ПDH0409D16-UV03: граница внутри локального дня боя — время
        // неизвестно; день целиком после границы — бой сессии, день
        // целиком до границы — excludedBeforeSession ниже.
        if (bt.dateOnly && bt.dayStart != null) {
          if (sinceMs > bt.dayStart && sinceMs < bt.dayEnd) {
            if (countExcluded('unknownTime', r)) excludedUnknownTime++;
            return false;
          }
          if (sinceMs <= bt.dayStart) return true;
        }
        if (bt.ms < sinceMs) {
          if (countExcluded('before', r)) excludedBeforeSession++;
          return false;
        }
      }
      return true;
    });
    // П26DM-230 SE02: тренировки считаются внутри области аккаунта и
    // сессии, как остальные исключения, — сумма не двоится.
    const idOfJZ = (r) => identOfZFD(r); // П28JZ-KK01 спор обычный/тренировка решает карантин, не фильтр
    const trainIdsJZ = new Set(scoped.filter(isTraining).map(idOfJZ).filter(Boolean));
    const normalIdsJZ = new Set(
      scoped
        .filter((r) => !isTraining(r))
        .map(idOfJZ)
        .filter(Boolean),
    );
    const disputedJZ = (r) => {
      const id = idOfJZ(r);
      return !!id && trainIdsJZ.has(id) && normalIdsJZ.has(id);
    };
    const q = quarantineBattles(
      scoped.filter((r) => (!isTraining(r) && !isUnknownRoomRV(r)) || disputedJZ(r)),
      opts,
    ); // П29RV29-RV01
    const list = q.clean.filter((r) => !isTraining(r) && !isUnknownRoomRV(r));
    const excludedUnknownRoom = scoped.filter(
      (r) =>
        !isTraining(r) && isUnknownRoomRV(r) && !disputedJZ(r) && countExcluded('unknownRoom', r),
    ).length; // П29RV29-RV01
    /* biome-ignore format: компактно (длинный модуль) */ const excludedTraining = scoped.filter((r) => isTraining(r) && !disputedJZ(r) && countExcluded('training', r)).length + q.clean.filter(isTraining).length; // П29PN29-PN03 дубли тренировок — в duplicates
    let wins = 0;
    let losses = 0;
    let draws = 0;
    let survived = 0;
    let survivedKnown = 0;
    let duration = 0;
    let durationKnown = 0;
    const byTank = new Map();
    let unknownTankBattles = 0; // П25CD-OQ08 бои без известного танка
    for (const r of list) {
      const result = outcomeOf(r);
      if (result === 'win') wins++;
      else if (result === 'loss') losses++;
      else if (result === 'draw') draws++;
      const survivedRaw = safeGet(r, 'survived');
      const survivedAltZKP = safeGet(
        r,
        'survived_battles',
      ); /* ПDH2346D16-ZKP04 survived_battles — то же выживание */
      const survValZKP = (v) =>
        typeof v === 'boolean' ? (v ? 1 : 0) : count(v) === 0 || count(v) === 1 ? count(v) : null;
      const survA = survValZKP(survivedRaw);
      const survB = survValZKP(survivedAltZKP);
      if (
        (survivedRaw == null || survA != null) &&
        (survivedAltZKP == null || survB != null) &&
        (survA == null || survB == null || survA === survB) &&
        (survA != null || survB != null)
      ) {
        survivedKnown++;
        if (survA === 1 || survB === 1) survived++;
      }
      const dur = num(safeGet(r, 'durationSecs'));
      if (dur != null && dur > 0) {
        duration += dur;
        durationKnown++;
      }
      // ПET1-230 (ET02): tankId строкой цифр — тот же танк (normId).
      const tidNormA = normId(safeGet(r, 'tankId'));
      const tidNormB = normId(safeGet(r, 'tank_id'));
      const tidNorm =
        tidNormA && tidNormB && tidNormA !== tidNormB
          ? null
          : tidNormA ||
            tidNormB; /* DH1429D16-ZEE04 конфликт форм id — неизвестный танк, tank_id — тот же танк */
      const tidNum = tidNorm != null && /^\d+$/.test(tidNorm) ? Number(tidNorm) : null;
      const tid = tidNum != null && Number.isSafeInteger(tidNum) && tidNum > 0 ? tidNum : null;
      if (tid != null) {
        const t = byTank.get(tid) || { tankId: tid, battles: 0, wins: 0, known: 0 };
        t.battles++;
        if (result === 'win') t.wins++;
        if (result === 'win' || result === 'loss' || result === 'draw') t.known++;
        byTank.set(tid, t);
      } else unknownTankBattles++; // П25CD-OQ08 не молча мимо таблицы
    }
    const fields = {};
    for (const k of SUM_FIELDS) fields[k] = fieldStat(list, k, k === 'credits');
    // п.42 экономика: чистая прибыль — только при полном покрытии расходов.
    // Реплей даёт валовые кредиты; расходники/ремонт есть не всегда, и
    // подставлять 0 вместо «неизвестно» — врать о прибыли.
    let expenses = null;
    let expensesKnown = 0;
    for (const r of list) {
      let rowSum = 0;
      let rowComplete = true;
      for (const k of EXPENSE_FIELDS) {
        const v = count(safeGet(r, k));
        if (v == null) {
          rowComplete = false;
          break;
        }
        rowSum += v;
      }
      if (
        rowComplete &&
        Number.isSafeInteger(rowSum) &&
        Number.isSafeInteger((expenses || 0) + rowSum)
      ) {
        expenses = (expenses || 0) + rowSum;
        expensesKnown++;
      }
    }
    const gross = fields.credits.total;
    // ПJK-230 (JK20): бои в карантине — экономика сессии неполна,
    // даже если по чистым боям расходы известны все: net по части
    // сессии не называется complete.
    const fullEconomy =
      q.quarantined.length === 0 &&
      list.length > 0 &&
      expenses != null &&
      gross != null &&
      Number.isSafeInteger(gross) &&
      Number.isSafeInteger(expenses) &&
      Number.isSafeInteger(gross - expenses) &&
      expensesKnown === list.length &&
      fields.credits.known === list.length;
    const knownResults = wins + losses + draws;
    return {
      battles: list.length,
      excludedTraining,
      excludedUnknownRoom, // П29RV29-RV01
      excludedForeign,
      excludedBeforeSession,
      excludedUnknownTime,
      scope: sinceMs != null ? 'session' : 'feed',
      wins,
      losses,
      draws,
      knownResults,
      unknownResults: list.length - knownResults,
      // DH1719-LQ02: как byTank (JR05) — исход известен не по всем
      // боям, общий винрейт «—», не 100% по известному подмножеству.
      winrate: knownResults && knownResults === list.length ? pctExact(wins, knownResults) : null,
      survival:
        survivedKnown && survivedKnown === list.length ? pctExact(survived, survivedKnown) : null, // CM04 exact half-up; П24BI-MZ06 частичное покрытие — null, как винрейт
      survivedKnown,
      avgDurationSecs:
        durationKnown && durationKnown === list.length && Number.isFinite(duration)
          ? round(duration / durationKnown, 1)
          : null, // П24BI-MZ06
      fields,
      // Удобные алиасы главных цифр сессии (п.7): ассист/блок/кредиты/опыт.
      assist: fields.assisted,
      block: fields.blocked,
      economy: {
        grossCredits: gross,
        avgGrossCredits: fields.credits.avg,
        expenses,
        expensesKnown,
        netCredits: fullEconomy ? gross - expenses : null,
        netPerBattle: fullEconomy ? round((gross - expenses) / list.length, 1) : null,
        complete: fullEconomy,
        note: fullEconomy
          ? null
          : q.quarantined.length
            ? 'часть боёв в карантине — экономика сессии неполна, чистая прибыль не считается'
            : 'расходы известны не по всем боям — чистая прибыль не считается',
      },
      byTank: [...byTank.values()]
        .map((t) =>
          Object.assign(t, {
            // DH1554-JR05: исход известен не по всем боям — винрейт «—», не 100% по части.
            winrate: t.known && t.known === t.battles ? pctExact(t.wins, t.known) : null,
          }),
        )
        .sort(
          (a, b) =>
            b.battles - a.battles ||
            ((x, y) => {
              const s = (v) => {
                const t =
                  typeof v === 'bigint'
                    ? v.toString()
                    : typeof v === 'number' && Number.isInteger(v)
                      ? BigInt(v).toString()
                      : typeof v === 'string'
                        ? v.trim()
                        : '';
                return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
              };
              const sx = s(x),
                sy = s(y);
              return sx === sy
                ? 0
                : !sx
                  ? 1
                  : !sy
                    ? -1
                    : sx.length !== sy.length
                      ? sx.length - sy.length
                      : sx < sy
                        ? -1
                        : 1;
            })(a.tankId, b.tankId),
        ), // CM06
      quarantined: q.quarantined.map((x) => ({
        arenaId: x.arenaId,
        reasons: x.reasons.map((r) => r.code),
        reasonText: x.reasons.map((r) => r.reason).join('; '),
      })),
      duplicates: q.duplicates + excludedDuplicates, // П29PN29-PN03
      // П25CD-OQ08: сумма byTank плюс неизвестные равна battles,
      // частичность таблицы видна потребителю как покрытие.
      unknownTankBattles,
      byTankCoverage: {
        known: list.length - unknownTankBattles,
        total: list.length,
        complete: unknownTankBattles === 0,
      },
    };
  }
  // ---------- п.8: сверка API ↔ реплей ----------
  // api — дельта сессии из API {battles, wins, damage, xp} (суммы) и/или
  // masteryByTank {tankId: mark}; replay — сводка replaySessionSummary
  // и/или replayMastery {tankId: mark}. Отсутствие поля с любой стороны —
  // «неизвестно», а не противоречие. Допуск damage/xp — относительный.
  function apiVsReplay(api, replay, opts) {
    const a = {};
    if (api && typeof api === 'object')
      for (const k of ['battles', 'wins', 'damage', 'xp', 'masteryByTank']) a[k] = safeGet(api, k);
    // CM09: неполный объект summary не роняет сверку.
    // FU10: бросающий getter fields — битое поле, не throw.
    const replayFields = replay && typeof replay === 'object' ? safeGet(replay, 'fields') : null;
    // JT-230: summary без fields — всё равно summary (damage/xp
    // неизвестны), а не лента боёв с выдуманными «5 vs 0».
    const summaryLike =
      replay &&
      typeof replay === 'object' &&
      !Array.isArray(replay) &&
      ['battles', 'wins', 'losses', 'draws', 'knownResults', 'unknownResults'].some(
        (k) => safeGet(replay, k) != null,
      );
    const isSummary = (replayFields && typeof replayFields === 'object') || summaryLike;
    const quarantinedRaw = isSummary ? safeGet(replay, 'quarantined') : null;
    const s = isSummary
      ? {
          // DI21: отсутствующее поле summary — неизвестно (null),
          // а не 0: иначе ложное противоречие «5 vs 0».
          battles: count(safeGet(replay, 'battles')),
          wins: count(safeGet(replay, 'wins')),
          losses: count(safeGet(replay, 'losses')),
          draws: count(safeGet(replay, 'draws')),
          knownResults: count(safeGet(replay, 'knownResults')),
          unknownResults: count(safeGet(replay, 'unknownResults')),
          // ПJK-230 (JK11): quarantined не-массив — битое поле
          // (unknown ниже), а не молчаливый 0 карантина.
          quarantined: Array.isArray(quarantinedRaw) ? quarantinedRaw : [],
          quarantinedInvalid: quarantinedRaw != null && !Array.isArray(quarantinedRaw),
          fields: {
            damage:
              (replayFields && typeof replayFields === 'object'
                ? safeGet(replayFields, 'damage')
                : null) || {},
            xp:
              (replayFields && typeof replayFields === 'object'
                ? safeGet(replayFields, 'xp')
                : null) || {},
          },
        }
      : replaySessionSummary(replay, opts);
    const tolRaw = opts ? num(safeGet(opts, 'relTolerance')) : null;
    const tol = tolRaw != null && tolRaw >= 0 && tolRaw <= 1 ? tolRaw : 0.02;
    const contradictions = [];
    const unknown = [];
    // GG13: невозможный счётчик API (дробный) — противоречие, не ok:true.
    for (const k of ['battles', 'wins', 'damage', 'xp'])
      if (a[k] != null && count(a[k]) == null)
        contradictions.push({
          field: k,
          api: typeof a[k] === 'number' ? a[k] : null,
          replay: null,
          diff: null,
          severity: 'high',
          reason: 'invalid-count',
        });
    function cmp(field, apiVal, replayVal, exact) {
      const av = count(apiVal);
      // DI20: сторона реплея валидируется так же, как API: мусорная
      // строка total — unknown, а не ok с diff=NaN.
      const rv = count(replayVal);
      if (av == null || rv == null) {
        unknown.push(field);
        return;
      }
      const diff = av - rv;
      const bad = exact ? diff !== 0 : Math.abs(diff) > Math.max(1, Math.abs(av) * tol);
      if (bad) {
        contradictions.push({
          field,
          api: av,
          replay: rv,
          diff,
          severity: exact ? 'high' : 'medium',
        });
      }
    }
    const apiBattles = count(a.battles);
    const apiWins = count(a.wins);
    // ID20-230: невозможная сводка реплея (wins > battles) — противоречие,
    // а не ok:true при совпадении остальных полей.
    if (s.battles != null && s.wins != null && s.wins > s.battles) {
      contradictions.push({
        field: 'wins',
        api: apiWins,
        replay: s.wins,
        diff: s.wins - s.battles,
        severity: 'high',
        reason: 'replay-wins>battles',
      });
    }
    if (s.battles != null && s.unknownResults != null && s.unknownResults > s.battles) {
      contradictions.push({
        field: 'unknownResults',
        api: null,
        replay: s.unknownResults,
        diff: s.unknownResults - s.battles,
        severity: 'high',
        reason: 'replay-unknown>battles',
      });
    }
    // ПJK-230 (JK08-JK11): внутренняя согласованность summary целиком,
    // не только wins/unknown по отдельности: wins+unknown, сумма
    // исходов, known+unknown и fields.*.known не могут превышать
    // battles; битый quarantined — unknown, а не 0.
    const summaryBad = (field, replayVal, reason) =>
      contradictions.push({
        field,
        api: null,
        replay: replayVal,
        diff: s.battles != null ? replayVal - s.battles : null,
        severity: 'high',
        reason,
      });
    if (s.battles != null) {
      // JT-230: каждый исход сам по себе не больше battles/known, а
      // known+unknown обязаны сходиться с battles ровно, не «меньше».
      for (const k of ['losses', 'draws'])
        if (s[k] != null && s[k] > s.battles) summaryBad(k, s[k], 'replay-' + k + '>battles');
      if (s.knownResults != null)
        for (const k of ['wins', 'losses', 'draws'])
          if (s[k] != null && s[k] > s.knownResults)
            summaryBad(k, s[k], 'replay-' + k + '>knownResults');
      if (
        s.knownResults != null &&
        s.unknownResults != null &&
        s.knownResults + s.unknownResults < s.battles
      )
        summaryBad(
          'knownResults',
          s.knownResults + s.unknownResults,
          'replay-known+unknown<battles',
        );
      if (s.wins != null && s.unknownResults != null && s.wins + s.unknownResults > s.battles)
        summaryBad('wins', s.wins + s.unknownResults, 'replay-wins+unknown>battles');
      const outcomeSum = [s.wins, s.losses, s.draws]
        .filter((v) => v != null)
        .reduce((acc, v) => acc + v, 0);
      const outcomeParts = [s.wins, s.losses, s.draws].filter((v) => v != null).length;
      if (outcomeParts > 1 && outcomeSum > s.battles)
        summaryBad('knownResults', outcomeSum, 'replay-outcomes>battles');
      if (s.knownResults != null && s.knownResults > s.battles)
        summaryBad('knownResults', s.knownResults, 'replay-known>battles');
      if (
        s.knownResults != null &&
        s.unknownResults != null &&
        s.knownResults + s.unknownResults > s.battles
      )
        summaryBad(
          'knownResults',
          s.knownResults + s.unknownResults,
          'replay-known+unknown>battles',
        );
      if (
        outcomeParts >= 1 &&
        s.knownResults != null &&
        (s.knownResults < outcomeSum ||
          (outcomeSum === s.battles && s.knownResults !== outcomeSum) ||
          (outcomeParts === 3 && s.knownResults !== outcomeSum)) &&
        outcomeSum <= s.battles
      )
        summaryBad(
          'knownResults',
          s.knownResults,
          'replay-known!=outcomes',
        ); /* ПDH2009D16-ZIA05 частичная сумма исходов сверяется с knownResults */
      if (outcomeSum === s.battles && s.unknownResults != null && s.unknownResults !== 0)
        summaryBad(
          'unknownResults',
          s.unknownResults,
          'replay-unknown!=0-outcomes-full',
        ); /* ПDH2009D16-ZIA05 */
      for (const k of ['damage', 'xp']) {
        const known = count(safeGet(s.fields[k], 'known'));
        if (known != null && known > s.battles) summaryBad(k, known, 'replay-fields-known>battles');
      }
    }
    if (s.quarantinedInvalid && !unknown.includes('quarantined')) unknown.push('quarantined');
    const winsImpossible = apiBattles != null && apiWins != null && apiWins > apiBattles;
    if (winsImpossible) {
      contradictions.push({
        field: 'wins',
        api: apiWins,
        replay: s.wins,
        diff: apiWins - apiBattles,
        severity: 'high',
        reason: 'wins>battles',
      });
    }
    // HY21: ноль боёв по обе стороны — известное ноль, не unknown.
    const qBlocked = s.quarantined.length > 0 || !!s.quarantinedInvalid;
    const zeroBoth = apiBattles === 0 && s.battles === 0 && !qBlocked;
    cmp('battles', a.battles, qBlocked ? null : s.battles, true);
    cmp(
      'wins',
      winsImpossible ? null : a.wins,
      zeroBoth ||
        (s.battles > 0 &&
          !qBlocked &&
          (s.unknownResults === 0 ||
            s.knownResults === s.battles ||
            ([s.wins, s.losses, s.draws].every((v) => v != null) &&
              s.wins + s.losses + s.draws === s.battles)))
        ? s.wins
        : null, // П29RH29-RH06 исходы известны по сумме/knownResults, не только unknownResults===0
      true,
    );
    cmp(
      'damage',
      a.damage,
      zeroBoth
        ? 0
        : s.battles > 0 && safeGet(s.fields.damage, 'known') === s.battles && !qBlocked
          ? safeGet(s.fields.damage, 'total')
          : null,
      false,
    );
    cmp(
      'xp',
      a.xp,
      zeroBoth
        ? 0
        : s.battles > 0 && safeGet(s.fields.xp, 'known') === s.battles && !qBlocked
          ? safeGet(s.fields.xp, 'total')
          : null,
      false,
    );
    // HY20: массив — не карта tankId (индексы не танки).
    const apiMarks =
      a.masteryByTank && typeof a.masteryByTank === 'object' && !Array.isArray(a.masteryByTank)
        ? a.masteryByTank
        : null;
    const repMarksRaw = opts ? safeGet(opts, 'replayMastery') : null;
    const repMarks =
      repMarksRaw && typeof repMarksRaw === 'object' && !Array.isArray(repMarksRaw)
        ? repMarksRaw
        : null;
    if (apiMarks || repMarks) {
      // FU09: tankId '001' — тот же танк, что 1: ключи канонизируются,
      // а не исчезают молча из сверки. Дубли после канонизации с
      // разными знаками — unknown.
      const normMarks = (marks) => {
        const out = new Map();
        let conflict = false;
        let hardConflict = false; // JT-230: дубль канонизации с разными знаками
        if (!marks) return { map: out, conflict, hardConflict };
        let keys = [];
        try {
          keys = Object.keys(marks);
        } catch {
          return { map: out, conflict: true, hardConflict };
        }
        for (const k of keys) {
          const nk = normId(k);
          const tid = nk != null && /^\d+$/.test(nk) ? count(Number(nk)) : null;
          if (!tid) {
            conflict = true;
            continue;
          }
          const rawV = safeGet(marks, k);
          const v = rawV && typeof rawV === 'object' ? safeGet(rawV, 'm') : rawV; // DH1504-IY02 store-форма {m,at} — тот же знак
          if (out.has(tid) && out.get(tid) !== v) {
            conflict = true;
            hardConflict = true;
          } else out.set(tid, v);
        }
        return { map: out, conflict, hardConflict };
      };
      const apiNorm = normMarks(apiMarks);
      const repNorm = normMarks(repMarks);
      const allIds = new Set([...apiNorm.map.keys(), ...repNorm.map.keys()]);
      let masteryUnknown = apiNorm.conflict || repNorm.conflict;
      // JT-230: конфликт канонизации знаков — противоречие, не ok:true
      // с api-gap/unknown: какой знак настоящий, из данных не следует.
      if (apiNorm.hardConflict || repNorm.hardConflict)
        contradictions.push({
          field: 'mastery',
          tankId: null,
          api: null,
          replay: null,
          diff: null,
          severity: 'high',
          reason: 'mastery-key-conflict',
        });
      for (const tid of allIds) {
        if (!apiNorm.map.has(tid) || !repNorm.map.has(tid)) masteryUnknown = true;
        const av = count(apiNorm.map.get(tid));
        const rv = count(repNorm.map.get(tid));
        if (
          (apiNorm.map.has(tid) && apiNorm.map.get(tid) != null && (av == null || av > 4)) ||
          (repNorm.map.has(tid) && repNorm.map.get(tid) != null && (rv == null || rv > 4))
        )
          contradictions.push({
            field: 'mastery',
            tankId: tid,
            api: av,
            replay: rv,
            diff: null,
            severity: 'high',
            reason: 'mastery-invalid',
          }); // П28OS28-OS05 знак вне 0-4 — противоречие, не unknown
        if (av == null || rv == null || av > 4 || rv > 4) {
          if (apiNorm.map.has(tid) && repNorm.map.has(tid)) masteryUnknown = true;
          continue;
        }
        // API-ноль при реплейном знаке — известная дыра API, не «игрок врёт»:
        // помечаем отдельно, чтобы диагностика не пугала ложной тревогой.
        if (av !== rv) {
          contradictions.push({
            field: 'mastery',
            tankId: tid,
            api: av,
            replay: rv,
            diff: av - rv,
            severity: av === 0 && rv > 0 ? 'api-gap' : 'high',
          });
        }
      }
      if (masteryUnknown && !unknown.includes('mastery')) unknown.push('mastery');
    }
    return {
      ok: contradictions.every((c) => c.severity === 'api-gap'),
      contradictions,
      unknown,
      replayBattles: s.battles,
      quarantined: s.quarantined.length,
    };
  }
  return {
    battleAnomalies,
    quarantineBattles,
    replaySessionSummary,
    apiVsReplay,
    REASONS: Object.assign({}, REASONS),
  }; // CM20
});
