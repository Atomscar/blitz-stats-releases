// marks-tracker230.js — ПКОН1-230 + ADD-H4-230, общий модуль exe/web.
// Трекер отметок: знаки классности (Master витрина, I/II/III), окно
// последних 50 одиночных боёв журнала, профиль стиля только по своим
// боям. Честно: знак — только целое 0..4, мусор = «неизвестен», не
// ноль; порогов «до Master» не выдумываем (кандидаты — I класс);
// каждая цифра стиля с n и источником, ярлык — только от 20 боёв.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MarksTracker230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  function pluralBattlesR(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return 'боёв';
    if (!Number.isInteger(n)) return 'боя'; // П25CY-RA04
    const a = Math.abs(n) % 100,
      b = a % 10;
    if (a > 10 && a < 20) return 'боёв';
    if (b > 1 && b < 5) return 'боя';
    if (b === 1) return 'бой';
    return 'боёв';
  } // П23R-AZ10
  const arr = (v) => (Array.isArray(v) ? v : []);
  // П27FQ-XI07: снимок полей через safeGet; бросающий getter одной
  // строки помечается сентинелом и строка пропускается целиком, а не
  // роняет весь трекер в пустой fallback вызывающего.
  const GETTER_THREW = {};
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return GETTER_THREW;
    }
  }
  // DH1349-HU08 класс FP04: доля не округляется в ровно 100/0 при неполном числителе.
  const pct2 = (wins, battles) => {
    if (!(battles > 0) || wins < 0 || wins > battles) return null;
    const v =
      Number.isInteger(wins) && Number.isInteger(battles)
        ? Number((20000n * BigInt(wins) + BigInt(battles)) / (2n * BigInt(battles))) / 100
        : Math.round((10000 * wins) / battles) / 100; // П29SS29-SS01 точные сотые
    return wins < battles && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v;
  };
  const MIN_BATTLE_MS = Date.UTC(2014, 0, 1);
  // DH2129-P2 + DH1349-HU09: физические капы боя — урон 20000, фраги 7
  // (врагов в Blitz 7, как карантин/WN8); невозможное — не факт, вне среднего.
  // П30VI03: строковые урон/фраги — тот же канон цифр, что бои/победы/xp
  // (TB03/TB07): значение числом, мусор/вне капа — null, не молчаливая потеря.
  const ambig000 = (v) =>
    typeof v === 'string' &&
    /^\+?0*[1-9]\d*\.000$/.test(
      v.trim(),
    ); /* DH2026D16-ZIH07 тысячная точка «10.000» неоднозначна, как MF01 */
  const cntValVI = (v, cap) => {
    if (ambig000(v)) return null; /* DH2026D16-ZIH07 */
    const n =
      typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim())
        ? Number(v.trim())
        : v; /* DH1519D16-ZEP07 формы +100/100.0 счётчиков, как id */
    return Number.isInteger(n) && n >= 0 && n <= cap ? n : null;
  };
  const dmgValVI = (v) => cntValVI(v, 50000);
  const fragValVI = (v) => cntValVI(v, 14);
  const dmgOk = (v) => dmgValVI(v) != null; // DH2219-PV03: урон боя целый, как фраги; кап DH1709-LL01
  const fragOk = (v) => fragValVI(v) != null; // DH1519-JB08 полфрага не существует
  // DH2129-P4: строгая календарная дата ISO: 2026-02-31 не сдвигается
  // в март молча (Date.parse делает rollover), бой с такой датой — мусор.
  function battleTimeMs(at) {
    // П25BX-NZ08: секунды и строка цифр нормализуются, как в ядре
    // сессии: окно последних боёв не пустеет по журналу в секундах.
    if (typeof at === 'number')
      return fin(at) ? (at > 0 && at < 100000000000 ? at * 1000 : at) : NaN;
    if (typeof at !== 'string') return NaN;
    if (/^\+?\d+(?:\.\d+)?$/.test(at.trim())) {
      /* DH1519D16-ZEP08 строковые секунды с дробной частью — тот же момент, что числом */
      const n = Number(at.trim());
      return Number.isFinite(n) ? (n > 0 && n < 100000000000 ? n * 1000 : n) : NaN;
    }
    const dmOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(at.trim()); // ПDH0126D16-TB09 date-only — день боя, как в сессии
    if (dmOnly) {
      const chkD = new Date(Date.UTC(2000, +dmOnly[2] - 1, +dmOnly[3]));
      chkD.setUTCFullYear(+dmOnly[1]);
      return chkD.getUTCFullYear() === +dmOnly[1] &&
        chkD.getUTCMonth() === +dmOnly[2] - 1 &&
        chkD.getUTCDate() === +dmOnly[3]
        ? Date.UTC(+dmOnly[1], +dmOnly[2] - 1, +dmOnly[3])
        : NaN;
    }
    const m =
      /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?([Zz]|[+-]\d{2}:?\d{2})$/ /* DH0206D17-ZLZ08 ISO нижний регистр t/z */
        .exec(at.trim());
    // B23-230: не-ISO словесная дата не факт: Date.parse перекатывал
    // 'Feb 31 2026' в март, бой попадал в окно 50 чужой датой.
    if (!m) return NaN;
    const y = +m[1],
      mo = +m[2],
      d = +m[3];
    const chk = new Date(Date.UTC(2000, mo - 1, d));
    chk.setUTCFullYear(y);
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d)
      return NaN;
    if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) return NaN;
    /* П26EH-UR04: смещение вне -12:00..+14:00 — не момент; наивное
       время без зоны regex выше уже не принимает. */
    if (m[8] && m[8].toUpperCase() !== 'Z') {
      // DH0206D17-ZLZ08
      const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[8]);
      const mins = +off[1] * 60 + +off[2];
      if (+off[2] > 59 || mins > (m[8][0] === '+' ? 840 : 720)) return NaN;
    }
    return Date.parse(at);
  }

  function marksOf(v) {
    // DH1709-LK01: та же строгая форма, что значок/фильтр/сводка —
    // целое 0..4 или строка цифр с необязательным '+' (DH2046D16-ZIO06).
    const raw = v && typeof v === 'object' && !Array.isArray(v) ? safeGet(v, 'm') : v;
    const m =
      typeof raw === 'number'
        ? raw
        : typeof raw === 'bigint'
          ? raw >= 0n && raw <= 4n
            ? Number(raw)
            : null
          : typeof raw === 'string' &&
              /^\+?\d+(?:[.,]0+)?$/.test(
                raw.trim(),
              ) /* DH2046D16-ZIO06 + DH2146D16-ZJG06 знак 3.0/3,0 как бои 100.0 */
            ? Number(raw.trim().replace(',', '.'))
            : null;
    return Number.isInteger(m) && m >= 0 && m <= 4 ? m : null;
  }
  const canonPosIdZBM = (v) => {
    if (ambig000(v)) return null; /* DH2026D16-ZIH07 id «10.000» не танк 10 */
    if (Number.isSafeInteger(v) && v > 0) return v;
    if (typeof v !== 'string') return null;
    const t = v.trim();
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      const n = BigInt(t.replace(/^[+]/, ''));
      return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
    }
    if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
      const n = BigInt(t.replace(/\.0+$/, ''));
      return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
    }
    if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
      const n = Number(t);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    return null;
  }; // DH1109D16-ZBM02/ZBM03 формы id +123/123.0/0x7b — тот же аккаунт/танк, как канон квестов TL06
  function tankIdOf(v) {
    return canonPosIdZBM(v); // DH1109D16-ZBM03 id танка каноничен классом
  }
  function tankIdFirstValid230(row, withId) {
    /* DH1119D16-ZBQ02 первая валидная форма; id — только строки топа, в истории боев id это бой */
    if (!row || typeof row !== 'object') return null;
    let found = null;
    for (const k of withId ? ['tankId', 'tank_id', 'id'] : ['tankId', 'tank_id']) {
      let v;
      try {
        v = row[k];
      } catch {
        continue;
      }
      const id = tankIdOf(v);
      if (id != null && found != null && id !== found)
        return null; /* ПDH1246D16-ZCX11 конфликт форм id танка — карантин, не первая форма */
      if (id != null) found = id;
    }
    return found;
  }
  const tankIdConflictZCX = (row, withId) => {
    if (!row || typeof row !== 'object') return false;
    const ids = new Set();
    for (const k of withId ? ['tankId', 'tank_id', 'id'] : ['tankId', 'tank_id']) {
      let v;
      try {
        v = row[k];
      } catch {
        continue;
      }
      const id = tankIdOf(v);
      if (id != null) ids.add(id);
    }
    return ids.size > 1;
  }; /* ПDH1246D16-ZCX11 */
  // П28KF28 KN01: владелец окна/стиля — пара accountId+region
  // (com=na); legacy без меток — свои, чужая/неизвестная метка — вне.
  const canonAccKF = canonPosIdZBM; // DH1109D16-ZBM02 владелец окна отметок каноничен классом
  const canonRegKF = (v) => {
    const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return r === 'com'
      ? 'na'
      : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */
            .includes(r)
        ? r
        : null;
  };
  // П28ME28 ME01 (остаток ZK03/NK05): невидимки вне Cc/Cf вырезаются
  // из имени танка, как в нике выдачи; имя только из них — безымянное.
  const cleanNameME = (v) =>
    typeof v === 'string'
      ? v
          .replace(
            /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
            '',
          )
          .trim()
      : '';
  const ownerOfKF = (owner) => {
    if (owner == null) return null;
    const o = typeof owner === 'object' ? owner : { accountId: owner };
    const rawIds = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
      .map((k) => safeGet(o, k))
      .filter((v) => v != null && v !== ''); /* DH2026D16-ZIH08 все формы владельца */
    const idSet = new Set(rawIds.map(canonAccKF));
    const id =
      idSet.size === 1 ? [...idSet][0] : null; /* DH2026D16-ZIH08 конфликт форм — не первая */
    const rawRegs = ['region', 'ownerRegion', 'owner_region']
      .map((k) => safeGet(o, k))
      .filter((v) => v != null && v !== ''); /* DH2026D16-ZIH08 */
    const regSet = new Set(rawRegs.map(canonRegKF));
    const region = regSet.size === 1 ? [...regSet][0] : null; /* DH2026D16-ZIH08 */
    return {
      id,
      badId: rawIds.length > 0 && id == null, // ПDH1714D15-NJ07 заданный битый/конфликтный владелец
      region,
      badRegion: rawRegs.length > 0 && region == null /* DH2026D16-ZIH08 */,
    };
  };
  // ПDH1714D15-NJ06: явная чужая/битая метка владельца строки топа или
  // карты знаков — вне витрины текущего; legacy без меток — свои.
  const foreignOwnerNJ = (o, own) => {
    if (!own) return false;
    if (own.badId || own.badRegion) return true; // заданный битый регион владельца — fail-closed, как битый ID
    const rawIds = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
      .map((k) => safeGet(o, k))
      .filter(
        (v) => v != null && v !== '',
      ); /* ПDH1246D16-ZCX01 все формы владельца строки, конфликт форм — чужая строка */
    if (rawIds.some((v) => own.id == null || canonAccKF(v) !== own.id)) return true;
    const regs = ['region', 'ownerRegion', 'owner_region']
      .map((k) => safeGet(o, k))
      .filter((v) => v != null && v !== ''); /* ПDH1246D16-ZCX01 */
    return regs.some(
      (reg) => !canonRegKF(reg) || own.badRegion || (own.region && canonRegKF(reg) !== own.region),
    ); /* ПDH1246D16-ZCX01 */
  };
  // Последние 50 одиночных боёв: battles===1, wins 0/1, валидное
  // время, дубли боя (время+исход+урон+танк) схлопываются.
  function singles50(history, owner) {
    const seen = new Set();
    // П25DG-RO10: arenaId/recordId — идентичность боя, не поле ключа: точная
    // копия схлопывается, конфликтный дубль одного id исключается целиком
    // (карантин, как session230), а не становится двумя боями окна.
    const idCanonOne = (v) => {
      /* DH2026D16-ZIH08 канон одной формы id боя */
      if (typeof v === 'string' && v.trim()) {
        const t = v.trim();
        // П28OA28DH OA01/OA02: placeholder — не идентичность; 0x/0b/0o — тот же бой, что целое.
        if (/^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null;
        // biome-ignore format: компактно (лимит строк модуля)
        if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) { const n = BigInt(t.replace(/^[+-]/, '')); return t[0] !== '-' && n > 0n ? 's:' + n : null; }
        // П28ME28 ME02 (остаток XI01): десятичная/экспоненциальная форма
        // arenaId — тот же бой, что целое (канон квестов JN08); битая
        // числовая форма — не идентичность, огромный целый id — строкой.
        if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) {
          if (/[eE.]/.test(t) && t.replace(/\D/g, '').length > 15) return null;
          const n = Number(t);
          if (Number.isSafeInteger(n)) return n > 0 ? 's:' + n : null;
          if (/[eE.]/.test(t)) return null;
        }
        return 's:' + t.replace(/^\+/, '').replace(/^0+(?=\d)/, '');
      }
      if (Number.isSafeInteger(v) && v > 0) return 's:' + v;
      return null;
    };
    const idOf = (e) => {
      /* DH2026D16-ZIH08 конфликт форм id — карантин, не первая форма */
      const set = new Set(
        ['arenaId', 'arena_id', 'recordId', 'id'].map((k) => idCanonOne(e[k])).filter(Boolean),
      );
      return set.size > 1 ? 'conflict' : [...set][0] || null;
    };
    // П27FQ-XI07: снимок строки одним проходом safeGet; бросающий
    // getter ключевого поля — строка пропускается, остальные целы.
    // Прочие поля сохраняются снимком, бросающие из них опускаются.
    const CORE = [
      'battles',
      'wins',
      'at',
      'damage',
      'tank',
      'tankId',
      'tank_id',
      'xp',
      'frags',
      'arenaId',
      'arena_id',
      'recordId',
      'id',
      'accountId',
      'account_id',
      'ownerAccountId',
      'owner_account_id',
      'ownerRegion',
      'owner_region' /* ПDH1246D16-ZCX01 снимок строки несёт все формы владельца */,
      'region',
    ];
    const snapshot = (e) => {
      if (!e || typeof e !== 'object') return null;
      const out = {};
      for (const k of CORE) {
        const v = safeGet(e, k);
        if (v === GETTER_THREW) return null;
        out[k] = v;
      }
      let keys = [];
      try {
        keys = Object.keys(e);
      } catch {
        keys = [];
      }
      for (const k of keys) {
        if (k in out) continue;
        const v = safeGet(e, k);
        if (v !== GETTER_THREW) out[k] = v;
      }
      return out;
    };
    const valid = [];
    const list = arr(history);
    for (let i = 0; i < list.length; i++) {
      const e = snapshot(safeGet(list, i));
      const cntTB = (v) =>
        ambig000(v)
          ? null
          : typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim())
            ? Number(v.trim())
            : v; /* DH2026D16-ZIH07 */
      if (!e || cntTB(e.battles) !== 1 || (cntTB(e.wins) !== 0 && cntTB(e.wins) !== 1) || !e.at)
        continue;
      if (ambig000(e.tankId) || ambig000(e.tank_id))
        continue; /* DH2026D16-ZIH07 неоднозначный id танка — карантин строки */
      const outcomeBadZID =
        ['losses', 'draws'].some(
          (k) =>
            e[k] != null && e[k] !== '' && !(Number.isInteger(cntTB(e[k])) && cntTB(e[k]) >= 0),
        ) ||
        cntTB(e.wins) +
          (e.losses == null || e.losses === '' ? 0 : cntTB(e.losses)) +
          (e.draws == null || e.draws === '' ? 0 : cntTB(e.draws)) >
          1; /* DH2019D16-ZID02 wins+losses+draws>боёв — карантин окна, как цель дня */
      if (outcomeBadZID) continue;
      e.battles = cntTB(e.battles);
      e.wins = cntTB(e.wins);
      {
        /* DH2026D16-ZIH06 ничья окна — не поражение; result/win сверяются со счётчиками */
        const resRaw = typeof e.result === 'string' ? e.result.trim().toLowerCase() : null;
        const resOutcome = [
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
        ].includes(resRaw)
          ? 'win'
          : [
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
              ].includes(resRaw)
            ? 'loss'
            : ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(
                  resRaw,
                )
              ? 'draw'
              : null; /* ПDH2346D16-ZKQ02 словарь исхода целиком: ничья ru/uk — ничья, не поражение */
        const drawsCnt =
          e.draws == null || e.draws === '' ? (resOutcome === 'draw' ? 1 : 0) : cntTB(e.draws);
        const lossesCnt = e.losses == null || e.losses === '' ? 0 : cntTB(e.losses);
        if (
          (resOutcome === 'win' && (e.wins !== 1 || drawsCnt > 0 || lossesCnt > 0)) ||
          (resOutcome === 'loss' && (e.wins !== 0 || drawsCnt > 0)) ||
          (resOutcome === 'draw' && (e.wins !== 0 || lossesCnt > 0)) ||
          (e.win === true && e.wins !== 1) ||
          (e.win === false && e.wins !== 0 && resOutcome !== 'draw')
        )
          continue;
        e.draws = drawsCnt;
        e.losses = lossesCnt;
      }
      e.damage = dmgValVI(e.damage);
      e.frags = fragValVI(e.frags); // ПDH0126D16-TB09 + П30VI03 числовые строки счётчиков целиком
      const t = battleTimeMs(e.at);
      if (fin(t) && t >= MIN_BATTLE_MS && t <= Date.now() + 300000) valid.push(e); // П24BL-NK03
    }
    // Без явного владельца смешанный журнал не смешиваем: область —
    // пара первой помеченной строки (вызывающий передаёт владельца).
    let own = ownerOfKF(owner);
    if (!own) {
      // ПDH0126D16-TB01: без владельца смешанная лента аккаунт порядком не выбирает, legacy не мостит — воздержание; один аккаунт — как раньше.
      const rowIdsZCX = (e) =>
        ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
          .map((k) => canonAccKF(e[k]))
          .filter((v) => v != null); /* ПDH1246D16-ZCX01 */
      const rowRegsZCX = (e) =>
        ['region', 'ownerRegion', 'owner_region']
          .map((k) => canonRegKF(e[k]))
          .filter(Boolean); /* ПDH1246D16-ZCX01 */
      const idsTB = new Set(
        valid.flatMap(rowIdsZCX),
      ); /* ПDH1246D16-ZCX01 смешанный журнал только с ownerAccountId — воздержание */
      if (idsTB.size > 1) return [];
      const first = valid.find((e) => rowIdsZCX(e).length); /* ПDH1246D16-ZCX01 */
      if (first) {
        const regsTB = new Set(
          valid.filter((e) => rowIdsZCX(e).includes(rowIdsZCX(first)[0])).flatMap(rowRegsZCX),
        ); /* ПDH1246D16-ZCX01 */
        if (regsTB.size > 1) return [];
        own = {
          id: rowIdsZCX(first)[0],
          region: rowRegsZCX(first)[0] || null,
          badRegion: ['region', 'ownerRegion', 'owner_region'].some(
            (k) => first[k] != null && first[k] !== '' && !canonRegKF(first[k]),
          ) /* ПDH1246D16-ZCX01 */,
        };
      }
    }
    if (own && own.badId) return []; // ПDH1714D15-NJ07 fail-closed, как квесты LD03
    const scoped =
      own && own.id != null
        ? valid.filter(
            (e) => !foreignOwnerNJ(e, own),
          ) /* ПDH1246D16-ZCX01 окно/стиль тем же стражем владельца, что витрина */
        : own
          ? // П28ME28 ME03 (остаток KN01): владелец с регионом без ID —
            // область по региону (legacy без меток свои, чужая/битая
            // метка вне); битый регион владельца закрывает окно.
            valid.filter((e) => {
              if (
                ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].some(
                  (k) => e[k] != null && e[k] !== '',
                )
              )
                return false; /* ПDH1246D16-ZCX01 */
              if (own.badRegion) return false;
              return !['region', 'ownerRegion', 'owner_region'].some(
                (k) =>
                  e[k] != null &&
                  e[k] !== '' &&
                  (!canonRegKF(e[k]) || (own.region && canonRegKF(e[k]) !== own.region)),
              ); /* ПDH1246D16-ZCX01 */
            })
          : valid;
    // biome-ignore format: компактно (лимит строк модуля)
    const sigOf = (e) => [battleTimeMs(e.at), e.wins, e.damage, cleanNameME(e.tank), tankIdFirstValid230(e) /* DH1119D16-ZBQ02 sweep */, e.xp, e.frags].join('|');
    // П28OA28DH OA03/OA04: дубли id сливаются по известным полям (xp окном не используется); конфликт известного — карантин.
    // biome-ignore format: компактно (лимит строк модуля)
    const byId = new Map(), conflictIds = new Set(), merged = [], xpVal = (v) => (ambig000(v) ? null : Number.isInteger(v) && v >= 0 ? v : typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim()) ? Number(v.trim()) : null) /* DH2026D16-ZIH07 */ /* DH1519D16-ZEP07 */, xpOk = (v) => xpVal(v) != null; // ПDH0126D16-TB07
    // biome-ignore format: компактно (лимит строк модуля)
    for (const e of scoped) { const id = idOf(e), prev = id && id !== 'conflict' ? byId.get(id) : null; /* DH2026D16-ZIH08 */
      if (id === 'conflict') continue; /* DH2026D16-ZIH08 */
      if (!id) { merged.push(e); continue; } if (!prev) { const c = { ...e }; byId.set(id, c); merged.push(c); continue; }
      const tidA = tankIdFirstValid230(prev), tidB = tankIdFirstValid230(e) /* DH1119D16-ZBQ02 sweep */, nameA = cleanNameME(prev.tank), nameB = cleanNameME(e.tank);
      const bad = battleTimeMs(prev.at) !== battleTimeMs(e.at) || prev.wins !== e.wins || (dmgOk(prev.damage) && dmgOk(e.damage) && prev.damage !== e.damage) || (fragOk(prev.frags) && fragOk(e.frags) && prev.frags !== e.frags) || (tidA != null && tidB != null && tidA !== tidB) || (tidA == null && tidB == null && nameA && nameB && nameA !== nameB) || (xpOk(prev.xp) && xpOk(e.xp) && xpVal(prev.xp) !== xpVal(e.xp)); // ПDH0126D16-TB07 разный xp одного id — конфликт, не max
      if (bad) { conflictIds.add(id); continue; }
      if (!dmgOk(prev.damage) && dmgOk(e.damage)) prev.damage = e.damage; if (!fragOk(prev.frags) && fragOk(e.frags)) prev.frags = e.frags; if (tidA == null && tidB != null) prev.tankId = tidB; if (nameB && (!nameA || nameB < nameA)) prev.tank = e.tank; if (xpOk(e.xp)) prev.xp = xpVal(e.xp); else if (xpOk(prev.xp)) prev.xp = xpVal(prev.xp); }
    return (
      merged
        .filter((e) => {
          const id = idOf(e);
          if (id && conflictIds.has(id)) return false;
          const key = sigOf(e) + '|' + (id || ''); // DH1114-FK05 + П24BL-NK04
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        // П27FQ-XI06: граница окна 50 при одинаковом времени не зависит
        // от порядка входа журнала — детерминированный tie-break по
        // полной сигнатуре боя после времени.
        .sort((a, b) => {
          const dt = battleTimeMs(a.at) - battleTimeMs(b.at);
          if (dt) return dt;
          const ka = sigOf(a) + '|' + (idOf(a) || '');
          const kb = sigOf(b) + '|' + (idOf(b) || '');
          return ka < kb ? -1 : ka > kb ? 1 : 0;
        })
        .slice(-50)
        // DH2129-P2 + П23CG-HD01: невозможный урон/фраги — неизвестны
        // (null, вне среднего и покрытия), а не кламп в выдуманное
        // среднее капа; исходный журнал не мутируем.
        .map((e) => ({
          ...e,
          damage: dmgOk(e.damage) ? e.damage : null,
          frags: fragOk(e.frags) ? e.frags : null,
        }))
    );
  }

  function computeMarksTracker(topTanks, masteryByTank, history, owner) {
    const ownNJ = ownerOfKF(owner); // ПDH1714D15-NJ06 страж топа/карты
    // П27FQ-XI07/XI08: снимок полей safeGet (бросающая строка
    // пропускается целиком); имя при конфликтных дублях равного веса
    // детерминировано (минимум по кодовым единицам среди имён уровня
    // максимального числа боёв), а не порядком строк.
    const agg = new Map();
    const topList = arr(topTanks);
    for (let i = 0; i < topList.length; i++) {
      const t = safeGet(topList, i);
      if (!t || typeof t !== 'object' || t === GETTER_THREW || foreignOwnerNJ(t, ownNJ)) continue;
      const rawTankId = safeGet(t, 'tankId');
      const rawTankIdAlt = safeGet(t, 'tank_id');
      const rawTankIdAlt2 = safeGet(t, 'id'); /* DH1119D16-ZBQ02 форма id строки топа */
      const rawBattles = safeGet(t, 'battles');
      const rawMastery = safeGet(t, 'mastery');
      const rawName = safeGet(t, 'name');
      if (
        [rawTankId, rawTankIdAlt, rawTankIdAlt2, rawBattles, rawMastery, rawName].includes(
          GETTER_THREW,
        )
      )
        continue;
      const id = tankIdFirstValid230(
        { tankId: rawTankId, tank_id: rawTankIdAlt, id: rawTankIdAlt2 },
        true,
      ); /* ПDH1246D16-ZCX11 конфликт форм id строки топа — карантин */
      if (id == null) continue;
      // DH1634-KQ04: битые бои — неизвестны (null), не 0: знак не
      // обвиняется в «знак без боёв».
      // П27HQ-YK09: строгая числовая строка боёв («100») — то же
      // число, что показывает таблица техники; Мастер не выпадает
      // из витрины и знаменателя доли. Мусор по-прежнему null.
      const battlesNum =
        typeof rawBattles === 'string' &&
        /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(
          rawBattles.trim(),
        ) /* DH1519D16-ZEP07 +100/100.0 — те же бои, что 100 */
          ? Number(rawBattles.trim())
          : rawBattles;
      const battles =
        Number.isSafeInteger(battlesNum) && battlesNum >= 0 && battlesNum <= 1000000
          ? battlesNum
          : null;
      const cleanedNameME = cleanNameME(rawName); // П28ME28 ME01
      const name = cleanedNameME ? [...cleanedNameME].slice(0, 128).join('') : null; // П26DX-230 TL12
      const row = agg.get(id) || {
        tankId: id,
        battles: null,
        mastery: null,
        namesAtMax: [],
        namesAll: [],
        fromTop: true, // ПDH0024D16-SI06 строка топа, не осиротевшая карта
      };
      // COREB03-230: знак — исторический max: свежий дубль без знака и
      // старая карта не понижают уже известный Мастер/I/II/III.
      const m =
        rawMastery &&
        typeof rawMastery === 'object' &&
        !Array.isArray(rawMastery) &&
        (foreignOwnerNJ(rawMastery, ownNJ) ||
          // DH0206D17-ZLZ17: метка вложенного знака конфликтует с
          // меткой самой строки — знак не текущий, даже без owner.
          (foreignOwnerNJ(rawMastery, ownerOfKF(t)) &&
            ownerOfKF(t) &&
            (ownerOfKF(t).id != null || ownerOfKF(t).region)))
          ? null
          : marksOf(rawMastery); // чужой вложенный знак строки топа — не знак текущего
      if (m != null) row.mastery = row.mastery == null ? m : Math.max(row.mastery, m);
      if (name) row.namesAll.push(name);
      if (battles != null && (row.battles == null || battles > row.battles)) {
        row.battles = battles;
        row.namesAtMax = name ? [name] : [];
      } else if (battles != null && battles === row.battles && name) {
        row.namesAtMax.push(name);
      }
      agg.set(id, row);
    }
    const byId = new Map();
    for (const row of agg.values()) {
      const names = row.namesAtMax.length ? row.namesAtMax : row.namesAll;
      byId.set(row.tankId, {
        tankId: row.tankId,
        name: names.length ? names.slice().sort()[0] : null,
        battles: row.battles,
        mastery: row.mastery,
        fromTop: true, // ПDH0024D16-SI06
      });
    }
    const known =
      masteryByTank && typeof masteryByTank === 'object' && !Array.isArray(masteryByTank)
        ? masteryByTank
        : {}; // DH1709-LK02: массив — не карта, индексы не tankId
    let knownKeys = [];
    try {
      knownKeys = Object.keys(known);
    } catch {
      knownKeys = [];
    }
    knownKeys.forEach((k) => {
      const id = tankIdOf(k);
      const kv = safeGet(known, k); // П27FQ-XI07 бросающий getter карты
      const m = kv === GETTER_THREW || foreignOwnerNJ(kv, ownNJ) ? null : marksOf(kv); // ПDH1714D15-NJ06
      if (id == null || m == null) return;
      // DH1654-LB01: танк только из карты мастерства — бои неизвестны (null), не 0: знак не исчезает.
      const row = byId.get(id) || { tankId: id, name: null, battles: null, mastery: null };
      row.mastery = row.mastery == null ? m : Math.max(row.mastery, m);
      byId.set(id, row);
    });
    // DH2304-AQ8 + DH1114-FK03: знак без боёв невозможен — именованный
    // танк с 0 боёв не витрина, не counts и не доля; противоречие названо.
    const zeroBattleMarks = [...byId.values()].filter(
      (r) => r.battles === 0 && r.mastery > 0,
    ).length;
    const unknownBattleMarks = [...byId.values()].filter(
      (r) => r.battles == null && r.mastery > 0,
    ).length; // DH1634-KQ04 отдельный статус
    const rows = [...byId.values()].filter(
      (r) => r.battles == null || r.battles > 0 || r.mastery == null || r.mastery === 0,
    ); // FK03 unknown; П23BX-GQ07
    const counts = { master: 0, class1: 0, class2: 0, class3: 0, none: 0, unknown: 0 };
    rows.forEach((r) => {
      if (r.mastery === 4) counts.master++;
      else if (r.mastery === 3) counts.class1++;
      else if (r.mastery === 2) counts.class2++;
      else if (r.mastery === 1) counts.class3++;
      else if (r.mastery === 0) counts.none++;
      else counts.unknown++;
    });
    // DH1734-LV08 (остаток AQ8): осиротевший знак (только карта, без
    // имени и боёв) остаётся в counts/unknownBattleMarks (LB01: знак
    // не исчезает), но не в витрине, кандидатах и знаменателе доли.
    const eligible = rows.filter((r) => r.name && r.name.trim() && r.battles > 0); // П24BL-NK05 имя из пробелов — безымянный
    // Знаменатель доли: знак известен и бои известны (безымянный танк
    // с боями и танк с 0 боёв без знака — известные, HU08/GQ07).
    const eligibleKnown = rows.filter((r) => r.mastery != null && r.battles != null);
    const knownTotal = eligibleKnown.length;
    const shareMasters = rows.filter((r) => r.mastery === 4 && r.battles != null);
    // biome-ignore format: уплотнено (лимит строк модуля)
    const shareBlocked = (() => { const b = rows.some((r) => r.mastery > 0 && r.battles == null); /* DH1519D16-ZEP01 знак 0 мастером быть не может и долю не блокирует */ /* DH1146D16-ZCA03 осиротевший знак из карты — доля прочерк, как подпись */ rows.forEach((r) => { delete r.fromTop; }); return b; })(); // П28OB28DH-OB05 + ПDH0024D16-SI06: знак без боёв из топа — доля null, не 0%; служебный флаг в витрину не уходит
    const eligibleMasters = eligible.filter((r) => r.mastery === 4);
    // П29RJ29-RJ06 (остаток LV08/RG07): безымянный знак с боями учтён в
    // counts и доле, но не в витрине — назван отдельным счётчиком, а не
    // молча вне витрины (как знаки без боёв).
    const unnamedMarks = rows.filter(
      (r) => r.mastery > 0 && r.battles > 0 && !(r.name && r.name.trim()),
    ).length;
    const eligibleClass1 = eligible.filter((r) => r.mastery === 3);
    const byBattles = (a, b) =>
      (b.battles || 0) - (a.battles || 0) ||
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
      })(a.tankId, b.tankId);
    const win = singles50(history, owner);
    const dmg = win.filter((e) => dmgOk(e.damage));
    const wins = win.reduce((s, e) => s + e.wins, 0);
    const draws50 = win.reduce((s, e) => s + (e.draws || 0), 0); /* DH2026D16-ZIH06 */
    const perTank = new Map();
    // DH2304-AQ7: ряд ключуется tankId; тёзка без id (Chi-Ha Япония/Китай)
    // не сливается молча — каждый бой отдельным рядом с честной подписью.
    const AMBIGUOUS_NAMES = new Set(['Chi-Ha']);
    let ambSeq = 0;
    win.forEach((e) => {
      // П25CE-OU03: имя канонизируется обрезкой по краям, как витрина
      // Мастеров (NK05): имя из пробелов — не танк и не ряд топа, а
      // ' Chi-Ha ' — тот же тёзка с подписью «нация неизвестна».
      const name = cleanNameME(e.tank) || null; // П28ME28 ME01 невидимое имя — не ряд
      if (!name || tankIdConflictZCX(e))
        return; /* ПDH1246D16-ZCX11 бой с конфликтным id танка ряду окна не приписывается */
      const tid = tankIdFirstValid230(e) /* DH1119D16-ZBQ02 sweep */;
      const key =
        tid != null
          ? 'id:' + tid
          : AMBIGUOUS_NAMES.has(name)
            ? 'amb:' + name + ':' + ambSeq++
            : 'name:' + name;
      const label = tid == null && AMBIGUOUS_NAMES.has(name) ? name + ' (нация неизвестна)' : name;
      const r = perTank.get(key) || {
        name: label,
        tankId: tid,
        battles: 0,
        wins: 0,
        draws: 0 /* DH2026D16-ZIH06 */,
        dmgSum: 0,
        dmgN: 0,
      };
      r.battles++;
      r.wins += e.wins;
      r.draws += e.draws || 0; /* DH2026D16-ZIH06 */
      if (dmgOk(e.damage)) {
        r.dmgSum += e.damage;
        r.dmgN++;
      }
      perTank.set(key, r);
    });
    // П25CG-PB10: тёзки с известными id различимы в окне 50 — дублирующаяся
    // подпись получает id танка (нация в журнале не записана, id — факт).
    const windowTankRows = [...perTank.values()];
    const windowNameCounts = new Map(); // П26DX-230 TL10: __proto__ — обычное имя
    for (const r of windowTankRows)
      windowNameCounts.set(r.name, (windowNameCounts.get(r.name) || 0) + 1);
    for (const r of windowTankRows)
      if (windowNameCounts.get(r.name) > 1 && r.tankId != null)
        r.name = r.name + ' (id ' + r.tankId + ')';
    // biome-ignore format: компактно (лимит строк модуля)
    const [showcaseOY, nearOY, labelOY] = (() => { const sOY = eligibleMasters.slice().sort(byBattles).slice(0, 12); const nOY = eligibleClass1.slice().sort(byBattles).slice(0, 6); const cOY = new Map(); for (const rOY of eligible) cOY.set(rOY.name, (cOY.get(rOY.name) || 0) + 1); /* DH2046D16-ZIO05 неоднозначность по всем eligible, не по срезам */ return [sOY, nOY, (rOY) => cOY.get(rOY.name) > 1 ? { ...rOY, name: rOY.name + ' (id ' + rOY.tankId + ')' } : rOY]; })(); // П29OY29-OY06 тёзки витрины/кандидатов различимы id, как окно 50
    return {
      // ПDH0919-WT01: журнал сам по себе — не данные о знаках: available
      // только при известных знаках, окно 50 доступно отдельно.
      available: knownTotal > 0 || unknownBattleMarks > 0 || zeroBattleMarks > 0, // противоречие «знак при 0 боёв» само открывает блок со счётчиком
      windowAvailable: win.length > 0,
      zeroBattleMarks,
      unknownBattleMarks,
      unnamedMarks, // П29RJ29-RJ06
      counts,
      knownTotal,
      masterShare: knownTotal && !shareBlocked ? pct2(shareMasters.length, knownTotal) : null,
      showcase: showcaseOY.map(labelOY),
      nearMaster: nearOY.map(labelOY),
      nearMasterTotal: eligibleClass1.length, // П23BX-GQ06 + DH1734-LV08
      showcaseTotal: eligibleMasters.length,
      window50: {
        battles: win.length,
        wins,
        draws: draws50 /* DH2026D16-ZIH06 ничьи названы и вне знаменателя */,
        winrate: win.length - draws50 > 0 ? pct2(wins, win.length - draws50) : null,
        avgDamage: dmg.length
          ? Math.round(dmg.reduce((s, e) => s + e.damage, 0) / dmg.length)
          : null,
        damageBattles: dmg.length,
        unnamedBattles:
          win.length -
          windowTankRows.reduce(
            (s, r) => s + r.battles,
            0,
          ) /* DH1519D16-ZEP02 безымянные/конфликтные бои окна названы счётчиком, сумма по танкам сходится */,
        tanksTotal: windowTankRows.length, // П26EL-VC12 итог окна до усечения
        tanksTruncated: windowTankRows.length > 8,
        tanks: windowTankRows
          .map((r) => ({
            name: r.name,
            tankId: r.tankId,
            battles: r.battles,
            winrate:
              r.battles - r.draws > 0
                ? pct2(r.wins, r.battles - r.draws)
                : null /* DH2026D16-ZIH06 */,
            avgDamage: r.dmgN ? Math.round(r.dmgSum / r.dmgN) : null,
          }))
          .sort(
            (a, b) =>
              b.battles - a.battles ||
              (a.name < b.name ? -1 : a.name > b.name ? 1 : (a.tankId || 0) - (b.tankId || 0)),
          ) // DH1634-KQ08
          .slice(0, 8),
      },
      note:
        'Знаки — из сохранённых данных аккаунта; окно 50 — последние ' +
        'одиночные бои журнала приложения (n=' +
        win.length +
        '), не вся карьера.',
    };
  }

  function computeStyleProfile(history, owner) {
    const win = singles50(history, owner);
    const dmg = win.filter((e) => dmgOk(e.damage));
    const frags = win.filter((e) => fragOk(e.frags));
    const n = win.length;
    const decided = n - win.reduce((s, e) => s + (e.draws || 0), 0); /* DH2026D16-ZIH06 */
    const winrate =
      decided > 0
        ? pct2(
            win.reduce((s, e) => s + e.wins, 0),
            decided,
          )
        : null;
    const avgDamage = dmg.length
      ? Math.round(dmg.reduce((s, e) => s + e.damage, 0) / dmg.length)
      : null;
    let label = null;
    // DH2129-P3: ярлык только при покрытии урона >=50% боёв (и >=10):
    // один бой с уроном из 20 ярлык не решает.
    const dmgCovered = dmg.length >= 10 && dmg.length * 2 >= n;
    if (n >= 20 && dmgCovered && winrate != null && avgDamage != null) {
      const wrExactZEP =
        win.reduce((s, e) => s + e.wins, 0) * 100 >=
        55 * decided; /* DH2026D16-ZIH06 порог от решённых боёв */
      const dmgExactZEP =
        dmg.reduce((s, e) => s + e.damage, 0) >=
        1500 * dmg.length; /* DH1519D16-ZEP03 среднее 1499,5 порог 1500 не пересекает */
      label =
        wrExactZEP && dmgExactZEP
          ? 'результативный'
          : wrExactZEP
            ? 'стабильный'
            : dmgExactZEP
              ? 'уронный, победы отстают'
              : 'в поиске формы';
    }
    return {
      available: n > 0,
      n,
      winrate,
      avgDamage,
      damageN: dmg.length,
      // DH1634-KQ07: покрытие фрагов >= половины боёв, как ярлык по урону.
      avgFrags:
        frags.length && frags.length * 2 >= n
          ? Math.round((100 * frags.reduce((s, e) => s + e.frags, 0)) / frags.length) / 100
          : null,
      fragsN: frags.length,
      label,
      source:
        'журнал одиночных боёв приложения, ' +
        (n === 1 ? 'последний ' : 'последние ') + // П30VI04 «последние 21 бой», не «последний 21 бой»
        n +
        ' ' +
        pluralBattlesR(n) /* П27ES-VL03 */,
      note:
        n >= 20 && dmgCovered
          ? 'Профиль по своим боям (n=' + n + ').'
          : n >= 20
            ? 'Мало боёв с известным уроном для ярлыка стиля (урон известен по ' +
              dmg.length +
              ' из ' +
              n +
              ') — цифры только как выборка.'
            : 'Мало своих боёв для ярлыка стиля (нужно 20, есть ' +
              n +
              ') — цифры только как выборка.',
    };
  }

  return { computeMarksTracker, computeStyleProfile, singles50 };
});
