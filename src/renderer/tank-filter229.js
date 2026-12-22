// Blitz Stats 2.2.9 (ПФТ + знаки + gun-marks): чистый модуль без DOM.
// Фильтр танков кнопками: уровни I–XI, нации, классы, роли, знаки
// классности. Комбинируемый (внутри группы — ИЛИ, между группами — И),
// выбор переживает перерендер/обновление 1 с: состояние живёт вне DOM,
// выбранный танк в сравнении/Tankopedia никогда не сбрасывается фильтром
// (keepSelected). Роли — наша честная классификация по классу и базовым
// ТТХ (скорость/альфа), НЕ официальные роли Update 2.0: в интерфейсе
// подписано «роль по ТТХ (оценка)». Знаки: 1=III, 2=II, 3=I, 4=Мастер —
// иконками из комплекта, для всех танков. Gun-marks трекер: окно
// последних 50 боёв на танке из реплеев, средний боевой XP, выпадающий
// (самый старый) бой и нужный XP; официальный процент отметок не выдумывается.
// Распил 2.3.0: константы/фильтр — tank-filter229-core.js, здесь gun-marks и API.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./tank-filter229-core.js'));
  else root.TankFilter229 = factory(root.TankFilter229Core);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const {
    ROMAN,
    TIERS,
    MAX_TIER,
    TIER_XI_TANKS,
    NATIONS,
    TYPES,
    ROLES,
    MASTERY,
    masteryInfo,
    roleOf,
    emptyFilter,
    normalizeFilter,
    toggleFilter,
    isActive,
    matches,
    applyFilter,
    keepSelected,
    strictNum,
    safeGet,
    escName,
    strictTier,
  } = Core;
  // Gun-marks трекер по реплеям одного танка. battles: [{xp|baseXp, ts|date}]
  // в любом порядке. Окно — последние 50 боёв с известным боевым XP.
  // neededNextXp: XP следующего боя, чтобы средний окна не упал после
  // выпадения самого старого боя окна (null — окно ещё не полное).
  function pluralBattles(n) {
    // П23J-AZ: дробное — «боя», отрицательное по модулю, bool/мусор — «боёв».
    if (typeof n !== 'number' || !Number.isFinite(n)) return 'боёв';
    if (!Number.isInteger(n)) return 'боя';
    const d = Math.abs(n) % 10,
      h = Math.abs(n) % 100;
    return d === 1 && h !== 11 ? 'бой' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'боя' : 'боёв';
  }
  // Отметки считаются только по случайным соло-боям: roomTypeId=1 и без взвода.
  function gunMarkEligibleBattle(b) {
    if (!b || typeof b !== 'object') return false;
    // ПBC2-230: roomTypeId=true — не random (Number(true)=1 врал);
    // platoon='0' из store/JSON — соло, бой не исключаем.
    const roomTypeId = safeGet(b, 'roomTypeId');
    const platoon = safeGet(b, 'platoon');
    const cntCanon = (v) =>
      typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim())
        ? Number(v.trim())
        : strictNum(v); /* DH2349D16-ZKP12 '+1'/'+0' — канон счётчиков */ /* DH2349D16-ZKP12 */
    if (roomTypeId != null && cntCanon(roomTypeId) !== 1) return false;
    if (platoon != null && platoon !== false && cntCanon(platoon) !== 0) return false;
    if (platoon === false || (platoon != null && cntCanon(platoon) === 0))
      return true; /* DH0949D16-ZAI01 явное соло platoon=0 сильнее legacy platoonSize, посчитанного по нулям */
    let platoonSizeRaw;
    try {
      platoonSizeRaw = b.platoonSize;
    } catch {
      return false; // П27FQ-XI07-класс: бросающий getter — взвод неизвестен
    }
    const platoonSize =
      typeof platoonSizeRaw === 'string' &&
      /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(platoonSizeRaw.trim())
        ? Number(platoonSizeRaw.trim())
        : strictNum(platoonSizeRaw); /* DH2349D16-ZKP12 */
    if (platoonSize != null && platoonSize > 1) return false;
    // П23AB-BT02 + П27FQ-XI04: platoonSize записан явно, но не число
    // (null — автор реплея не найден; 'x'/{} /true/'' — мусор) — взвод
    // неизвестен, бой не считается случайным соло для gun-marks, как
    // мусорный platoon выше. Legacy-записи без поля (undefined) не трогаем.
    if (platoonSizeRaw !== undefined && platoonSize == null) return false;
    if (platoonSize != null && (!Number.isInteger(platoonSize) || platoonSize < 0)) return false;
    return true;
  }
  // П27FQ-XI01/XI03: точная строковая идентичность id. Цифровая строка
  // канонизируется trim+ведущими нулями ('007'/' 7 '/7 — один бой, как
  // singles50 трекера знаков); id выше safe-integer строкой не
  // округляется через Number и не сливает разные танки/бои, а число
  // выше safe-integer уже округлено источником — не факт идентичности.
  function canonBattleId(v) {
    if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
    if (typeof v === 'string') {
      const t = v.trim();
      if (!t) return null;
      if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; /* Ф31-ZLJ01 «10.000» карантин */
      return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t;
    }
    return null;
  }
  function canonTankId(v) {
    /* DH2206D16-ZJK01 канон id как TankSpecs.get */
    if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? String(v) : null;
    if (typeof v === 'bigint') return v > 0n && v <= 9007199254740991n ? v.toString() : null;
    if (typeof v === 'string') {
      const t = v.trim();
      if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
        const b = BigInt(t.replace(/^[+]/, ''));
        return b > 0n && b <= 9007199254740991n ? b.toString() : null;
      }
      const m = /^[+]?(\d+)(?:\.(?:0|00|0{4,}))?$/.exec(t);
      if (m) {
        const c = m[1].replace(/^0+(?=\d)/, '');
        return c === '0' || !Number.isSafeInteger(Number(c)) ? null : c;
      }
      if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
        const n = Number(t);
        return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
      }
    }
    return null;
  }
  // Числовое значение id, когда оно точно; огромный id отдаётся точной
  // строкой, а не округлённым числом чужого танка.
  function tankIdOfRecordZGA(r) {
    const ids = [
      canonTankId(safeGet(r, 'tankId')),
      canonTankId(safeGet(r, 'tank_id')),
    ] /* id записи реплея — бой, не танк */
      .filter((x) => x != null);
    const uniq = [...new Set(ids)];
    return uniq.length === 1 ? uniq[0] : null;
  }
  function tankIdValue(idStr) {
    // DH1746D16-ZGA04 формы id реплея, конфликт — карантин
    const n = Number(idStr);
    return Number.isSafeInteger(n) ? n : idStr;
  }
  const strictDateMs = (s) => {
    // П27FQ-XI05: время без зоны — не момент (как трекер знаков
    // UR04), зона обязательна при времени; date-only допустим.
    const m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
        s.trim(),
      );
    if (!m) return NaN;
    const chk = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
    chk.setUTCFullYear(+m[1]);
    if (
      chk.getUTCFullYear() !== +m[1] ||
      chk.getUTCMonth() !== +m[2] - 1 ||
      chk.getUTCDate() !== +m[3]
    )
      return NaN;
    if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) return NaN;
    if (m[7] && m[7] !== 'Z') {
      const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]);
      const mins = +off[1] * 60 + +off[2];
      if (+off[2] > 59 || mins > (m[7][0] === '+' ? 840 : 720)) return NaN;
    }
    return Date.parse(s);
  };
  function gunMarksWindow(battles, windowSize) {
    const size = Number.isInteger(windowSize) && windowSize > 0 ? windowSize : 50;
    // II11/12/19/20-230: снимок полей через safeGet (бросающий getter
    // baseXp / toString arenaId не throw); идентичность — только
    // строка/число; сортировка ДО дедупа с детерминированным
    // tie-break (ts, arenaId, xp) — результат не зависит от порядка
    // входа, дубликат arenaId берётся самый ранний.
    const mapped = [];
    if (Array.isArray(battles))
      for (let i = 0; i < battles.length; i++) {
        const b = safeGet(battles, i);
        if (!gunMarkEligibleBattle(b)) continue;
        // DH2349D16-ZKP01: битая форма алиаса не прячет валидную,
        // конфликт двух валидных форм — карантин, не молчаливый выбор.
        const xpCanon = (v) => {
          const n =
            typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim())
              ? Number(v.trim())
              : typeof v === 'bigint'
                ? Number(v)
                : strictNum(v);
          return Number.isInteger(n) && n >= 0 && n <= 5000 ? n : null;
        }; /* DH2349D16-ZKP01 */
        const xpForms = [xpCanon(safeGet(b, 'baseXp')), xpCanon(safeGet(b, 'xp'))].filter(
          (x) => x != null,
        );
        if (!xpForms.length || new Set(xpForms).size > 1) continue;
        const xp = xpForms[0];
        // DH2349D16-ZKP02: arena_id — та же идентичность, что arenaId/id;
        // конфликт форм идентичности — карантин боя.
        const aidForms = [
          canonBattleId(safeGet(b, 'arenaId')),
          canonBattleId(safeGet(b, 'arena_id')),
          canonBattleId(safeGet(b, 'id')),
        ].filter((x) => x != null); /* DH2349D16-ZKP02 */
        if (new Set(aidForms).size > 1) continue;
        const aid = aidForms.length ? aidForms[0] : null;
        // ПEY2-230 (EY03): ts секунды->мс; будущий бой окно не отравляет.
        const tsRaw = safeGet(b, 'ts');
        const dateRaw = safeGet(b, 'date');
        // DH1519-JB07: только строгая ISO-дата с календарной проверкой;
        // словесная 'Feb 31 2026' не перекатывается в март.
        let ts =
          tsRaw != null
            ? strictNum(tsRaw)
            : typeof dateRaw === 'string'
              ? strictDateMs(dateRaw)
              : NaN;
        if (Number.isFinite(ts) && ts > 0 && ts < 100000000000) ts *= 1000;
        // GT20 + DH1519-JB07: ts=0 без arenaId — не факт боя; П28KB28-KM04: до эпохи Blitz (2014, как трекер знаков) — вне окна.
        if (!Number.isFinite(ts) || ts < Date.UTC(2014, 0, 1) || ts > Date.now() + 300000) continue;
        mapped.push({
          xp,
          ts,
          aid,
          coarseDay:
            tsRaw == null &&
            typeof dateRaw === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(dateRaw.trim()),
        }); /* DH1326D16-ZDI03 date-only — день, не момент */
      }
    // П28OB28DH-OB06: цифровой arenaId сравнивается численно
    // (длина+лексикографика точной строки), не лексикографически:
    // 10 новее 3 при равном времени; нецифровой id — прежний порядок.
    const aidCmp = (x, y) => {
      const a = String(x || '');
      const b = String(y || '');
      if (/^\d+$/.test(a) && /^\d+$/.test(b))
        return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
      return a.localeCompare(b, 'ru', { numeric: true }); // П29SX29-SX08 sweep
    };
    mapped.sort((a, b) => a.ts - b.ts || aidCmp(a.aid, b.aid) || a.xp - b.xp);
    // П27FQ-XI02: конфликтный дубль одного arenaId (разный XP одного
    // боя) исключается целиком, как карантин singles50 RO10: какой
    // дубль настоящий — неизвестно, минимум/первый не выдумываем.
    const xpByAid = new Map();
    const conflictAids = new Set();
    for (const r of mapped) {
      if (!r.aid) continue;
      if (xpByAid.has(r.aid) && xpByAid.get(r.aid) !== r.xp) conflictAids.add(r.aid);
      else xpByAid.set(r.aid, r.xp);
    }
    const seen = new Set();
    const rows = mapped.filter((r) => {
      if (r.aid && conflictAids.has(r.aid)) return false;
      const k = r.aid
        ? 'a:' + r.aid
        : r.coarseDay
          ? null
          : r.ts > 0
            ? 'x:' + r.ts + '|' + r.xp
            : null; /* DH1326D16-ZDI03 разные бои одного дня не схлопываются */
      if (!k) return true;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const win = rows.slice(-size);
    const n = win.length;
    const sum = win.reduce((s, b) => s + b.xp, 0);
    const avgXp = n ? sum / n : null;
    const dropping = n === size ? win[0] : null;
    return {
      windowSize: size,
      battles: n,
      totalBattles: rows.length,
      full: n === size,
      avgXp: avgXp == null ? null : Math.round(avgXp * 10) / 10,
      xpSum: sum /* ПDH0544D16-VZ01 точная сумма XP окна для сортировки, округление только показ */,
      droppingXp: dropping ? dropping.xp : null,
      neededNextXp: dropping ? dropping.xp : null,
      lastXp: n ? win[n - 1].xp : null,
      note:
        (n === 1
          ? 'Простое среднее боевого XP за последний '
          : 'Простое среднее боевого XP за последние ') /* П30VI04 */ /* П29TH29-TH02 */ +
        n +
        ' ' +
        pluralBattles(n) +
        ' (случайные соло-бои из реплеев). Игра считает взвешенное среднее (свежие бои важнее), поэтому цифра — ориентир, не официальный процент: пороги WG меняются ежедневно и в реплее отсутствуют. Отметки доступны на танках IX–XI уровня при 5000+ боёв на аккаунте.',
    };
  }
  // Retention ленты: окно 50 на танк не должно резаться глобальным капом.
  // ПBC2-230: раньше глобальный cap резал по порядку ленты и целиком
  // голодал танк, чьи бои шли после первых cap записей. Теперь сначала
  // каждому танку гарантируется окно min(perTank, 50) (порядок ленты —
  // свежие первыми у вызывающего), глобальный cap режет только записи
  // сверх этого окна. Если сумма гарантированных окон больше cap,
  // лента честно превышает cap: окно важнее капа (иначе танк теряет
  // все бои для отметок), а лишнее сверх окна не хранится.
  // Лента может содержать чужие реплеи (импорт файла другого игрока):
  // окно gun-marks владельца чужие бои не отравляют. Записи без
  // accountId (старый импорт) не выбрасываем — происхождение неизвестно.
  // П25CE-OU06: accountId канонизируется численно, как tankId в этом
  // модуле: '0123', ' 123 ' и 123 — один аккаунт, свои бои не
  // выбрасываются как чужие по форме записи id.
  function canonAccountId(v) {
    if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return 'n:' + v;
    if (
      typeof v === 'string' &&
      /^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(v.trim())
    ) {
      const t = BigInt(v.trim().replace(/^[+]/, '').replace(/\.0+$/, '')).toString(); // DH1109D16-ZBM02 формы id владельца ленты — тот же аккаунт
      return t === '0' ? null : 'n:' + t;
    }
    if (
      typeof v === 'string' &&
      /^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()) &&
      v.replace(/\D/g, '').length <= 15
    ) {
      const n = Number(v.trim());
      return Number.isSafeInteger(n) && n > 0 ? 'n:' + n : null;
    }
    return null;
  }
  function ownerCanon230(r) {
    const vals = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
      .map((k) => safeGet(r, k))
      .filter((v) => v != null && v !== '');
    if (!vals.length) return null;
    const cs = vals.map(canonAccountId);
    return cs.every((c) => c != null && c === cs[0]) ? cs[0] : false;
  } /* DH1814D16-ZGH03 все формы владельца, конфликт/битая — false */
  // П21REG: владелец ленты — пара номер+регион (com=na); битая/конфликтная
  // форма региона — foreign, не legacy; без номера и региона — legacy.
  // biome-ignore format: компактно (ratchet модуля)
  function canonRegion230(v) { const t = typeof v === 'string' ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(t) ? t : null; }
  // biome-ignore format: компактно (ratchet модуля)
  function regionCanon230(r) { const vals = ['region', 'ownerRegion', 'owner_region'].map((k) => safeGet(r, k)).filter((v) => v != null && !(typeof v === 'string' && v.trim() === '')); if (!vals.length) return null; const cs = vals.map(canonRegion230); return cs.every((c) => c != null && c === cs[0]) ? cs[0] : false; }
  // biome-ignore format: компактно (ratchet модуля)
  function ownerPair230(accountId, region) { const obj = accountId && typeof accountId === 'object' ? accountId : null; const idRaw = obj ? obj.account_id ?? obj.accountId ?? obj.ownerAccountId : accountId; const regRaw = region ?? (obj ? obj.region ?? obj.ownerRegion : null); return { idRaw, own: idRaw == null || idRaw === '' ? null : canonAccountId(idRaw), region: canonRegion230(regRaw), regionBad: regRaw != null && !(typeof regRaw === 'string' && regRaw.trim() === '') && canonRegion230(regRaw) == null }; }
  // biome-ignore format: компактно (ratchet модуля)
  function replayOwnerState(r, accountId, region) { if (!r || typeof r !== 'object') return 'foreign'; const pair = ownerPair230(accountId, region); if (pair.regionBad || pair.own == null) return 'foreign'; const oc = ownerCanon230(r); const rc = regionCanon230(r); if (oc === false || rc === false) return 'foreign'; if (oc !== null && oc !== pair.own) return 'foreign'; if (rc !== null && pair.region && rc !== pair.region) return 'foreign'; return oc === null && rc === null ? 'legacy' : 'own'; }
  function ownAccountFeed(feed, accountId, region) {
    const list = Array.isArray(feed) ? feed : [];
    const pair = ownerPair230(accountId, region);
    if (pair.idRaw == null || pair.idRaw === '') return list.slice();
    // П25CG-PB03 + П21REG: битый номер/регион вызывающего — пусто, не вся лента.
    if (pair.own == null || pair.regionBad) return [];
    return list.filter((r) => replayOwnerState(r, accountId, region) !== 'foreign');
  }
  // П23AB-BT01: степени знаков из реплеев (лента+архив), максимум по танку, только своя пара.
  function replayDegreeMarks(feed, archive, accountId, region) {
    const out = {};
    const pair = ownerPair230(accountId, region);
    if (pair.idRaw == null || pair.idRaw === '') return out;
    if (pair.own == null || pair.regionBad) return out; // П21REG пара
    for (const list of [feed, archive]) {
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const r = safeGet(list, i);
        if (!r || typeof r !== 'object') continue;
        if (replayOwnerState(r, accountId, region) === 'foreign')
          continue; /* П21REG степень только своей пары, legacy своя */
        // П25CE-OU05: строковые tankId и степень знака из store — тот
        // же факт, что принимают gunMarksByTank/retainReplayFeed:
        // строгая числовая канонизация, знак I/II/III/Мастер не теряется.
        const degInfo = masteryInfo(safeGet(r, 'masteryDegree'));
        const deg = degInfo ? degInfo.value : null; // DH2209D16-ZJN02 «4.0»/«+4» — знак, как трекер/фильтр
        const k = tankIdOfRecordZGA(r); // DH1746D16-ZGA04 tank_id принимается, конфликт форм — карантин
        if (!Number.isInteger(deg) || deg < 1 || deg > 4) continue;
        if (k == null) continue;
        if (!out[k] || deg > out[k]) out[k] = deg;
      }
    }
    return out;
  }
  function retainReplayFeed(feed, perTank, globalCap) {
    const per = Number.isInteger(perTank) && perTank > 0 ? perTank : 60;
    const cap = Number.isInteger(globalCap) && globalCap > 0 ? globalCap : 600;
    // DH0949D16-ZAI02: капы считаются по аккаунтам — чужие бои не вытесняют
    // свои ни из per-tank окна, ни из общего окна ленты; жёсткий потолок
    // cap*4 защищает store от флуда многими аккаунтами.
    const counts = {};
    const tankCountsByAcc = {};
    const candidates = [];
    for (let i = 0; Array.isArray(feed) && i < feed.length; i++) {
      const r = safeGet(feed, i); /* II13-230 элементы и tankId через safeGet */
      const id =
        r && typeof r === 'object' ? tankIdOfRecordZGA(r) || '?' : null; /* DH1746D16-ZGA04 */
      if (id == null) continue;
      const ocRet = ownerCanon230(r);
      const rcRet = regionCanon230(r);
      const acc =
        ocRet === false || rcRet === false
          ? '!conflict'
          : (ocRet || '?') + '@' + (rcRet || ''); /* П21REG ведро — пара */
      const key = acc + '|' + id;
      counts[key] = (counts[key] || 0) + 1;
      if (counts[key] === 1) tankCountsByAcc[acc] = (tankCountsByAcc[acc] || 0) + 1;
      if (counts[key] <= per) candidates.push({ r, rank: counts[key], acc });
    }
    const byAcc = {};
    for (const c of candidates) {
      if (!byAcc[c.acc]) byAcc[c.acc] = [];
      byAcc[c.acc].push(c);
    }
    const keep = new Set();
    for (const acc of Object.keys(byAcc)) {
      const list = byAcc[acc];
      if (list.length <= cap) {
        for (const c of list) keep.add(c);
        continue;
      }
      let floor = Math.min(per, 50); /* П25BZ-OD07 гарантия ужимается под кап аккаунта ниже */
      const tankCount = tankCountsByAcc[acc] || 0;
      if (tankCount > 0) floor = Math.min(floor, Math.floor(cap / tankCount));
      const guaranteed = list.filter((c) => c.rank <= floor);
      let extraLeft = Math.max(0, cap - guaranteed.length);
      for (const c of list) if (c.rank <= floor) keep.add(c);
      /* DH2034D16-ZIJ02 остаток капа — по рангу внутри танка (rank=floor+1 всем), не первому танку ленты */
      const extraByRank = list.filter((c) => c.rank > floor).sort((a, b) => a.rank - b.rank);
      for (const c of extraByRank) {
        if (extraLeft <= 0) break;
        keep.add(c);
        extraLeft -= 1;
      }
    }
    const out = candidates.filter((c) => keep.has(c)).map((c) => c.r);
    return out.length > cap * 4 ? out.slice(0, cap * 4) : out;
  }
  // ПСКАЛ3-230: кэш по идентичности ленты + сигнатуре (как analytics):
  // getState не пересчитывает окна отметок каждый broadcast.
  const gunMarksCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  // U06-230: хэши строк сигнатуры между getState, кап со сбросом.
  const gunMarksStrHashCache = new Map();
  function gunMarksByTank(feed, windowSize) {
    let cacheKey = null;
    let cacheValidUntil = Infinity;
    if (gunMarksCache && Array.isArray(feed) && feed.length) {
      // ПBC2-230: сигнатура по всем полям, влияющим на результат
      // (baseXp/roomTypeId/platoon/tier/arenaId/...), а не только
      // length+sum(xp)+sum(ts): правка записи в той же ленте видна.
      // Результат отдаётся копией: мутация потребителя кэш не отравляет.
      // ПРЕЗ-230 (U06): хэш-микс вместо JSON.stringify каждой записи
      // (600 сериализаций на каждый getState). Тип различается тегом:
      // true/1 и '0'/0 не сливаются, как и с JSON.
      let h1 = 2166136261;
      let h2 = 5381;
      const mixCode = (c) => {
        h1 = Math.imul(h1 ^ c, 16777619);
        h2 = Math.imul(h2, 33) ^ c;
      };
      const strHashCache = gunMarksStrHashCache;
      // HZ04: точные биты float64 — 0/NaN/1e-10/-0 различаются.
      const f64 = new DataView(new ArrayBuffer(8));
      const mixNumExact = (v) => {
        // U06-230: целое |v|<2^53 — пара low/high различает значения
        // точно, без DataView на каждое числовое поле; float/NaN/
        // Infinity/-0 — прежние точные биты float64 (HZ04).
        if (Number.isInteger(v) && !Object.is(v, -0) && Math.abs(v) < 9007199254740992) {
          h1 = Math.imul(h1 ^ (v | 0) ^ 0x9e3779b9, 16777619);
          h2 = Math.imul(h2, 33) ^ (v | 0);
          const hi = Math.floor(v / 4294967296) | 0;
          h1 = Math.imul(h1 ^ hi, 16777619);
          h2 = Math.imul(h2, 33) ^ hi;
          return;
        }
        f64.setFloat64(0, v);
        h1 = Math.imul(h1 ^ f64.getUint32(0) ^ 0x9e3779b9, 16777619);
        h2 = Math.imul(h2, 33) ^ f64.getUint32(0);
        h1 = Math.imul(h1 ^ f64.getUint32(4), 16777619);
        h2 = Math.imul(h2, 33) ^ f64.getUint32(4);
      };
      // HD-230 (U06): mixCode инлайн — те же хэши, меньше вызовов.
      const mixVal = (v) => {
        if (v == null) {
          h1 = Math.imul(h1 ^ 0, 16777619);
          h2 = Math.imul(h2, 33) ^ 0;
          return;
        }
        if (typeof v === 'number') {
          mixNumExact(v);
          return;
        }
        // II14-230: объект с бросающим toString не сериализуем.
        const str =
          typeof v === 'string'
            ? v
            : typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint'
              ? String(v)
              : typeof v;
        let sh = strHashCache.get(str);
        if (sh === undefined) {
          sh = 2 ^ str.length;
          for (let i = 0; i < str.length; i += 2)
            sh = Math.imul(
              sh ^ (str.charCodeAt(i) | ((str.charCodeAt(i + 1) || 0) << 16)),
              16777619,
            );
          if (strHashCache.size >= 8192) strHashCache.clear();
          strHashCache.set(str, sh);
        }
        const tagged = sh ^ (typeof v === 'string' ? 0 : 5);
        h1 = Math.imul(h1 ^ tagged, 16777619);
        h2 = Math.imul(h2, 33) ^ tagged;
        h1 = Math.imul(h1 ^ 3, 16777619);
        h2 = Math.imul(h2, 33) ^ 3;
      };
      mixVal(windowSize || null);
      const nowMs = Date.now(); // U06-230: не 600 вызовов в цикле
      const numOrNull = (v) => v == null || typeof v === 'number';
      const mixNumOrNull = (v) => {
        if (v == null) mixCode(0x51ab51ab);
        else mixNumExact(v);
      };
      for (let fi = 0; fi < feed.length; fi++) {
        const r = safeGet(feed, fi); // II14-230
        if (r && typeof r === 'object') {
          // U06-230: локальные вместо snap-объекта и массива nums на
          // строку; порядок полей в хэше и safeGet-семантика те же.
          const sTankId = safeGet(r, 'tankId');
          const sTankIdAlt = safeGet(r, 'tank_id'); // DH1746D16-ZGA04 подпись кэша видит форму id
          const sTankName = safeGet(r, 'tankName');
          const sTier = safeGet(r, 'tier');
          const sTankTier = safeGet(r, 'tankTier');
          const sXp = safeGet(r, 'xp');
          const sBaseXp = safeGet(r, 'baseXp');
          const sTs = safeGet(r, 'ts');
          const sDate = safeGet(r, 'date');
          const sRoomTypeId = safeGet(r, 'roomTypeId');
          const sPlatoon = safeGet(r, 'platoon');
          const sPlatoonSize = safeGet(r, 'platoonSize');
          const sArenaId = safeGet(r, 'arenaId');
          const sId = safeGet(r, 'id');
          let rts =
            sTs != null ? strictNum(sTs) : typeof sDate === 'string' ? strictDateMs(sDate) : NaN;
          if (Number.isFinite(rts) && rts > 0 && rts < 100000000000) rts *= 1000;
          if (Number.isFinite(rts) && rts > nowMs + 300000)
            cacheValidUntil = Math.min(cacheValidUntil, rts - 300000);
          // U06-230: числовые поля — одним chain-миксом; не-число в
          // любом поле — прежний путь по одному с тегами типа.
          if (
            numOrNull(sTankId) &&
            numOrNull(sTankIdAlt) && // DH1746D16-ZGA04
            numOrNull(sTier) &&
            numOrNull(sTankTier) &&
            numOrNull(sXp) &&
            numOrNull(sBaseXp) &&
            numOrNull(sTs) &&
            numOrNull(sRoomTypeId) &&
            numOrNull(sPlatoonSize)
          ) {
            mixNumOrNull(sTankId);
            mixNumOrNull(sTankIdAlt); // DH1746D16-ZGA04
            mixNumOrNull(sTier);
            mixNumOrNull(sTankTier);
            mixNumOrNull(sXp);
            mixNumOrNull(sBaseXp);
            mixNumOrNull(sTs);
            mixNumOrNull(sRoomTypeId);
            mixNumOrNull(sPlatoonSize);
            mixVal(sTankName);
            mixVal(sDate);
            mixVal(sPlatoon);
            mixVal(sArenaId);
            mixVal(sId);
          } else {
            mixVal(sTankId);
            mixVal(sTankIdAlt); // DH1746D16-ZGA04
            mixVal(sTankName);
            mixVal(sTier);
            mixVal(sTankTier);
            mixVal(sXp);
            mixVal(sBaseXp);
            mixVal(sTs);
            mixVal(sDate);
            mixVal(sRoomTypeId);
            mixVal(sPlatoon);
            mixVal(sPlatoonSize);
            mixVal(sArenaId);
            mixVal(sId);
          }
        } else mixCode(4);
        mixCode(6);
      }
      cacheKey = feed.length + '|' + (h1 >>> 0) + '|' + (h2 >>> 0);
      const hit = gunMarksCache.get(feed);
      // GT21: кэш жив, пока будущий бой не вошёл в окно +5 мин.
      if (hit && hit.key === cacheKey && Date.now() < hit.validUntil)
        return hit.result.map((row) => Object.assign({}, row));
    }
    const byTank = {};
    for (let i = 0; Array.isArray(feed) && i < feed.length; i++) {
      const r = safeGet(feed, i); // II14-230
      if (!r || typeof r !== 'object') continue;
      // Идентичность танка точная: '001' и 1 — один танк, не два;
      // огромный id строкой не округляется в чужой (П27FQ-XI03).
      const id = tankIdOfRecordZGA(r); // DH1746D16-ZGA04
      if (id == null) continue;
      if (!byTank[id])
        byTank[id] = {
          tankId: tankIdValue(id),
          tankName: null,
          tier: null,
          tierConflict: false,
          battles: [],
        };
      byTank[id].battles.push(r);
      const tankNameRaw = safeGet(r, 'tankName');
      // П25CG-PB06: имя из одних пробелов — безымянный танк, настоящее
      // имя из поздней записи дозаполняется (как витрина Мастеров).
      // П27HQ-YK04 (класс XI08): при конфликтных именах одного танка
      // выбирается детерминированный минимум по кодовым единицам,
      // а не первое по порядку ленты — перестановка боёв имя не меняет.
      if (typeof tankNameRaw === 'string' && tankNameRaw.trim()) {
        const candName = escName(tankNameRaw.trim()); // II33-230
        if (!byTank[id].tankName || candName < byTank[id].tankName) byTank[id].tankName = candName;
      }
      // Уровень до-заполняется из поздней записи, как имя: первая запись
      // без tier не делает eligible=null навсегда.
      const tierAZGA = strictTier(safeGet(r, 'tier'));
      const tierBZGA = strictTier(safeGet(r, 'tankTier'));
      const tierConflictZGA = tierAZGA != null && tierBZGA != null && tierAZGA !== tierBZGA;
      const rowTier = tierConflictZGA ? null : (tierAZGA ?? tierBZGA);
      if (tierConflictZGA) {
        byTank[id].tier = null;
        byTank[id].tierConflict = true;
      } // DH1746D16-ZGA03 конфликт tier/tankTier одной записи
      // GT22: конфликт уровней — eligible честно null, не first-wins.
      if (rowTier != null && byTank[id].tier != null && rowTier !== byTank[id].tier) {
        byTank[id].tier = null;
        byTank[id].tierConflict = true;
      } else if (byTank[id].tier == null && !byTank[id].tierConflict) {
        byTank[id].tier = rowTier;
      }
    }
    const result = Object.values(byTank)
      .map((t) =>
        Object.assign(
          {
            tankId: t.tankId,
            tankName: t.tankName,
            tier: t.tier,
            eligible: t.tier == null ? null : t.tier >= 9 && t.tier <= 11, // UP-H1-230: eligible-окно знаков включает XI
          },
          gunMarksWindow(t.battles, windowSize),
        ),
      )
      .sort(
        (a, b) =>
          b.battles - a.battles ||
          (b.battles ? (b.xpSum || 0) / b.battles : 0) -
            (a.battles
              ? (a.xpSum || 0) / a.battles
              : 0) /* ПDH0544D16-VZ01 сортировка по точному среднему XP */ ||
          String(a.tankId).length - String(b.tankId).length ||
          (String(a.tankId) < String(b.tankId) ? -1 : String(a.tankId) > String(b.tankId) ? 1 : 0),
      ); // П27FQ-XI06-класс: порядок не решает при равенстве
    if (cacheKey)
      gunMarksCache.set(feed, {
        key: cacheKey,
        validUntil: cacheValidUntil,
        result: result.map((row) => Object.assign({}, row)),
      });
    return result;
  }
  // GT23: экспорты заморожены — внешняя мутация не ломает фильтр.
  for (const arr of [TIERS, NATIONS, TYPES, ROLES]) {
    for (const item of arr) if (item && typeof item === 'object') Object.freeze(item);
    Object.freeze(arr);
  }
  for (const v of Object.values(MASTERY)) Object.freeze(v);
  Object.freeze(MASTERY);
  Object.freeze(ROMAN);
  // biome-ignore format: компактно (ratchet модуля)
  return Object.freeze({
    ROMAN,
    TIERS,
    MAX_TIER,
    TIER_XI_TANKS,
    NATIONS,
    TYPES,
    ROLES,
    MASTERY,
    masteryInfo,
    roleOf,
    emptyFilter,
    normalizeFilter,
    toggleFilter,
    isActive,
    matches,
    applyFilter,
    keepSelected,
    gunMarksWindow,
    gunMarksByTank,
    gunMarkEligibleBattle,
    retainReplayFeed, ownAccountFeed,
    ownerCanon230 /* DH1814D16-ZGH03 */,
    canonRegion230, regionCanon230, replayOwnerState, // П21REG
    replayDegreeMarks,
  });
});
