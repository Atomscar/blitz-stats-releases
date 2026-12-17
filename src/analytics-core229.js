// analytics-core229.js — 2.3.0, распил порция 12: общие строгие
// хелперы (safeGet/safeGetStrict/safeIndex/outcomeOf/rowOutcome/
// strictNum/normIdKey/battleIdKey/parseDateStrict, GETTER_THROW) и
// п.66–68 (байесовская усадка, Glicko-2, CUSUM) вынесены дословно из
// analytics229.js (871 строка) ради ratchet ≤600, без изменения
// поведения. UMD как родитель: в браузере грузится ПЕРЕД
// analytics229.js (root.AnalyticsCore229), в Node analytics229.js
// требует его сам и реэкспортирует bayesShrinkRate/glicko2/
// cusumWinShift (===); хелперы — внутренние для пары модулей, в
// публичный API analytics229 не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AnalyticsCore229 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // ---- 2.2.9 п.66–68: байесовская усадка, Glicko-2, CUSUM ----
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  }
  // ПDI1-230: бросающий getter неотличим от отсутствующего поля через
  const GETTER_THROW = Symbol('getter-throw');
  function safeGetStrict(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return GETTER_THROW;
    }
  }
  // HM15-230: бросающий getter элемента массива — sentinel, не throw.
  function safeIndex(a, i) {
    try {
      return a[i];
    } catch {
      return GETTER_THROW;
    }
  }
  // HM10/HM11-230: нормализация исхода; win/result-конфликт — карантин.
  function outcomeOf(v) {
    const t = typeof v === 'string' ? v.trim().toLowerCase() : v;
    // JB11-230: словарь bool как quests/celebrate (true/1/yes/on/да/вкл).
    if (
      t === true ||
      t === 1 ||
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
        'true',
        '1',
        'yes',
        'on',
        'да',
        'вкл',
      ] /* DH0026D17-ZKY02 */
        .includes(t)
    )
      return 1;
    // IJ05-230 (остаток ET01): русские формы канона stats230 —
    // «победа»/«поражение»/«ничья» тот же исход, не карантин.
    if (
      t === false ||
      t === 0 ||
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
        'false',
        '0',
        'no',
        'off',
        'нет',
      ] /* DH0026D17-ZKY02 */
        .includes(t)
    )
      return 0;
    return ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(t)
      ? 0.5
      : null; /* DH0026D17-ZKY02 */
  }
  function rowOutcome(r) {
    if (!r || typeof r !== 'object') return outcomeOf(r);
    const winRaw = safeGetStrict(r, 'win');
    const resRaw = safeGetStrict(r, 'result');
    if (winRaw === GETTER_THROW || resRaw === GETTER_THROW) return GETTER_THROW;
    const a = outcomeOf(winRaw);
    const b = outcomeOf(resRaw);
    // B23-230: канон session-core230 — ничья с win:false согласована.
    if (b === 0.5 && a === 0) return 0.5;
    if (a != null && b != null && a !== b) return null; // конфликт — карантин
    return a != null ? a : b;
  }
  function strictNum(v) {
    // ПФАЗ230/ПЧИС230: строка/bool/null/массив — не число (Number('50')
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  // JN08-230: десятичная запись канонизируется точно (BigInt-масштаб):
  // '1e3' === 1000 === '1000.0', '15e-1' === '1.5', без float-округления.
  function canonDecimal(t) {
    const m = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(t);
    if (!m) return null;
    const frac = m[3] != null ? m[3] : m[4] || '';
    const digits = ((m[2] || '') + frac).replace(/^0+/, '');
    if (!digits) return '0';
    const exp = (m[5] ? +m[5] : 0) - frac.length;
    if (!Number.isFinite(exp) || Math.abs(exp) > 10000) return t;
    const sign = m[1] === '-' ? '-' : '';
    if (exp >= 0) return sign + digits + '0'.repeat(exp);
    const cut = digits.length + exp;
    if (cut <= 0) {
      const f = ('0'.repeat(-cut) + digits).replace(/0+$/, '');
      return f ? sign + '0.' + f : '0';
    }
    const f = digits.slice(cut).replace(/0+$/, '');
    return sign + digits.slice(0, cut) + (f ? '.' + f : '');
  }
  // EL11-230: канонический ключ боя как coach230.normIdKey ('001'===1).
  function normIdKey(v) {
    // LB06: ключ не длиннее 64: 100k цифр и '1e10000' не раздувают
    // Set-ключи CUSUM; сверх капа — детерминированный hash канонической
    // формы (равные представления дают тот же ключ, длина ограничена).
    const capKey = (k) => {
      if (typeof k !== 'string') return null;
      if (k.length <= 64) return k;
      let h1 = 0xcbf29ce484222325n;
      let h2 = 5381n;
      for (let i = 0; i < k.length; i++) {
        const c = BigInt(k.charCodeAt(i));
        h1 = ((h1 ^ c) * 0x100000001b3n) & 0xffffffffffffffffn;
        h2 = ((h2 * 33n) ^ c) & 0xffffffffffffffffn;
      }
      return 'h:' + h1.toString(16) + ':' + h2.toString(16);
    };
    if (v == null || v === '') return null;
    if (typeof v === 'bigint') return v > 0n ? capKey(v.toString()) : null; // JN26: id<=0 — placeholder
    if (typeof v !== 'number' && typeof v !== 'string') return null;
    if (typeof v === 'number') {
      if (!Number.isFinite(v) || v <= 0) return null;
      return capKey(Number.isInteger(v) ? BigInt(v).toString() : canonDecimal(String(v)));
    }
    const t = v.trim();
    if (!t) return null;
    // JN26-230: placeholder-идентичность не блокирует fallback на id.
    if (/^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null;
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      const n = BigInt(t.replace(/^[+]/, ''));
      return n > 0n ? capKey(n.toString()) : null;
    } // DH1109D16-ZBL01 0x-форма id боя — тот же бой в аналитике
    if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; /* Ф31-ZLJ01 «10.000» не 10 */
    const dec = canonDecimal(t);
    if (dec != null) return dec === '0' || dec[0] === '-' ? null : capKey(dec);
    return capKey(t);
  }
  function battleIdKey(r) {
    if (!r || typeof r !== 'object') return null;
    // П28NP28-NP06: все четыре формы идентичности, как stats230:
    // arenaId/arena_id/recordId/id; recordId — своё пространство.
    // HM13-230: ''/мусор одной формы не блокирует fallback на следующую.
    for (const k of ['arenaId', 'arena_id', 'recordId', 'id']) {
      const v = safeGetStrict(r, k);
      if (v === GETTER_THROW) return GETTER_THROW;
      const key = normIdKey(v);
      if (key != null) return k === 'recordId' ? 'record:' + key : key;
    }
    return null;
  }
  // EL12-230: строгая ISO-дата как coach230.parseDateStrict —
  function parseDateStrict(s) {
    const m = s
      .trim()
      .match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?$/,
      );
    if (!m) return null;
    const y = +m[1];
    const mo = +m[2];
    const d = +m[3];
    const hh = m[4] == null ? 0 : +m[4];
    const mi = m[5] == null ? 0 : +m[5];
    const ss = m[6] == null ? 0 : +m[6];
    if (
      mo < 1 ||
      mo > 12 ||
      d < 1 ||
      d > 31 ||
      hh > 23 ||
      mi > 59 ||
      ss > 59 ||
      (m[7] &&
        m[7] !== 'Z' &&
        (+m[7].slice(-2) > 59 ||
          +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720)))
    )
      return null; // П28KY28-LB04 зона обязательна, смещение -12:00..+14:00
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d)
      return null;
    const t = Date.parse(s.trim());
    return Number.isFinite(t) ? t : null;
  }
  // п.66: усадка винрейта к априорному уровню — 3/3 побед не «100%»,
  function bayesShrinkRate(wins, battles, opts) {
    const w = strictNum(wins);
    const b = strictNum(battles);
    const o = opts || {};
    // EL13-230: бросающий getter — null, а не тихий дефолт.
    const priorRateRaw = safeGetStrict(o, 'priorRate');
    const priorWeightRaw = safeGetStrict(o, 'priorWeight');
    if (priorRateRaw === GETTER_THROW || priorWeightRaw === GETTER_THROW) return null;
    const priorRate = priorRateRaw == null ? 0.5 : strictNum(priorRateRaw);
    const priorWeight = priorWeightRaw == null ? 30 : strictNum(priorWeightRaw);
    if (w == null || b == null || priorRate == null || priorWeight == null) return null;
    if (
      b <= 0 ||
      w < 0 ||
      w > b ||
      // ПАГ6-230: счётчики — safe-integer в разумном пределе:
      !Number.isSafeInteger(w) ||
      !Number.isSafeInteger(b) ||
      b > 1e9 ||
      priorRate < 0 ||
      priorRate > 1 ||
      priorWeight < 0 ||
      priorWeight > 1e6
    )
      return null;
    if (b + priorWeight === 0) return null;
    const rate = (w + priorRate * priorWeight) / (b + priorWeight);
    return {
      rate: rate,
      ratePct: rate * 100,
      wins: w,
      battles: b,
      priorRate: priorRate,
      priorWeight: priorWeight,
    };
  }
  // п.67: Glicko-2 (Glickman), один рейтинговый период.
  function glicko2(player, games, tau) {
    const p = player || {};
    // EL13-230: бросающий getter vol/rating/rd — null, не дефолт.
    const ratingRaw = safeGetStrict(p, 'rating');
    const rdRaw = safeGetStrict(p, 'rd');
    const volRaw = safeGetStrict(p, 'vol');
    if ([ratingRaw, rdRaw, volRaw].includes(GETTER_THROW)) return null;
    const rating = strictNum(ratingRaw);
    const rd = strictNum(rdRaw);
    const vol = volRaw == null ? 0.06 : strictNum(volRaw);
    const t = tau == null ? 0.5 : strictNum(tau);
    if (rating == null || rd == null || vol == null || t == null) return null;
    if (
      rd <= 0 ||
      rd > 350 ||
      vol <= 0 ||
      vol > 1 ||
      t <= 0 ||
      t > 2 ||
      Math.abs(rating) > 10000 ||
      !Array.isArray(games) ||
      games.length > 100000 // IK26-230
    )
      return null;
    const SCALE = 173.7178;
    const mu = (rating - 1500) / SCALE;
    const phi = rd / SCALE;
    const clean = [];
    for (let gi = 0; gi < games.length; gi++) {
      const g = safeIndex(games, gi);
      if (!g || g === GETTER_THROW) return null;
      const gr = strictNum(safeGet(g, 'rating'));
      const grd = strictNum(safeGet(g, 'rd'));
      const score = strictNum(safeGet(g, 'score'));
      if (
        gr == null ||
        grd == null ||
        score == null ||
        grd <= 0 ||
        grd > 350 ||
        Math.abs(gr) > 10000
      )
        return null;
      if (score !== 0 && score !== 0.5 && score !== 1) return null;
      clean.push({ mu: (gr - 1500) / SCALE, phi: grd / SCALE, score: score });
    }
    if (!clean.length) {
      const phiNew = Math.sqrt(phi * phi + vol * vol);
      return { rating: rating, rd: Math.min(350, phiNew * SCALE), vol: vol, games: 0 };
    }
    const gPhi = (ph) => 1 / Math.sqrt(1 + (3 * ph * ph) / (Math.PI * Math.PI));
    let vInv = 0;
    let deltaSum = 0;
    for (const g of clean) {
      // JN09-230: стабильный logistic — при рейтинге ±10000 e округлялся
      // в ровно 1, e*(1-e)=0 и vInv=0 давал null на валидном входе.
      // q=1-e считается напрямую, без потери хвоста.
      const x = gPhi(g.phi) * (mu - g.mu);
      const ex = Math.exp(-Math.abs(x));
      const e = x >= 0 ? 1 / (1 + ex) : ex / (1 + ex);
      const q = x >= 0 ? ex / (1 + ex) : 1 / (1 + ex);
      const gp = gPhi(g.phi);
      vInv += gp * gp * e * q;
      deltaSum += gp * (g.score === 1 ? q : g.score === 0 ? -e : 0.5 - e);
    }
    if (!(vInv > 0)) return null;
    const v = 1 / vInv;
    const delta = v * deltaSum;
    // Новая волатильность: итерация Illinois (шаг 5 алгоритма Glickman).
    // JN10-230: log(vol*vol) при vol=1e-300 underflow в log(0)=-Infinity.
    const a = 2 * Math.log(vol);
    const f = (x) => {
      const ex = Math.exp(x);
      const num = ex * (delta * delta - phi * phi - v - ex);
      const den = 2 * (phi * phi + v + ex) * (phi * phi + v + ex);
      return num / den - (x - a) / (t * t);
    };
    let A = a;
    let B;
    if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
    else {
      let k = 1;
      while (f(a - k * t) < 0 && k < 100) k += 1;
      B = a - k * t;
    }
    let fA = f(A);
    let fB = f(B);
    for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i += 1) {
      const C = A + ((A - B) * fA) / (fB - fA);
      const fC = f(C);
      if (fC * fB <= 0) {
        A = B;
        fA = fB;
      } else {
        fA = fA / 2;
      }
      B = C;
      fB = fC;
    }
    let volNew = Math.exp(A / 2);
    if (volNew === 0) volNew = vol; // JN10: subnormal vol не округляется в отказ
    if (!Number.isFinite(volNew) || volNew <= 0) return null;
    if (volNew > 1) volNew = 1; // П28MY28-MY11: насыщение капом входа, как рейтинг/RD (LB02/JN09)
    const phiStar = Math.sqrt(phi * phi + volNew * volNew);
    const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
    const muNew = mu + phiNew * phiNew * deltaSum;
    // LB02: рейтинг выхода насыщается ±10000 (кап входа), иначе
    // следующий период отвергал собственный результат (как RD JN09).
    const outRating = Math.max(-10000, Math.min(10000, muNew * SCALE + 1500));
    // JN09: RD выхода не выше капа входа 350, иначе следующий период
    // отверг бы собственный результат как невалидный.
    const outRd = Math.min(350, phiNew * SCALE);
    if (!Number.isFinite(outRating) || !Number.isFinite(outRd)) return null;
    return { rating: outRating, rd: outRd, vol: volNew, games: clean.length };
  }
  // п.68: двухсторонний CUSUM сдвига винрейта от baseline.
  function cusumWinShift(results, opts) {
    // HM20-230: кап входа как mannKendall (100k), не 200k синхронно.
    if (!Array.isArray(results) || results.length > 100000) return null;
    const o = opts || {};
    const baselineRaw = safeGetStrict(o, 'baseline');
    const driftRaw = safeGetStrict(o, 'drift');
    const thresholdRaw = safeGetStrict(o, 'threshold');
    const nowRaw = safeGetStrict(o, 'now'); // П28MY28-MY02: бросающий now — null, как baseline
    if ([baselineRaw, driftRaw, thresholdRaw, nowRaw].includes(GETTER_THROW)) return null;
    // П28LY28-MB04: now в epoch-секундах нормализуется как метки боёв,
    // ноль/отрицательный — Date.now(), не карантин всех боёв.
    const nowNum = nowRaw != null ? strictNum(nowRaw) : null;
    const nowMs =
      nowNum != null && nowNum > 0 ? (nowNum < 100000000000 ? nowNum * 1000 : nowNum) : Date.now();
    const baseline = baselineRaw == null ? 0.5 : strictNum(baselineRaw);
    const drift = driftRaw == null ? 0.1 : strictNum(driftRaw);
    const threshold = thresholdRaw == null ? 2 : strictNum(thresholdRaw);
    if (baseline == null || drift == null || threshold == null) return null;
    if (baseline <= 0 || baseline >= 1 || drift < 0 || drift >= 0.5 || threshold <= 0) return null;
    // Объекты с ts сортируем хронологически: порядок импорта/ленты
    const rows = [];
    let tsQuarantined = 0;
    for (let i = 0; i < results.length; i++) {
      const r = safeIndex(results, i);
      if (r === GETTER_THROW) return null;
      let x = null;
      let draw = false;
      let ts = null;
      if (r && typeof r === 'object') {
        // HM12-230: бросающий getter win/result — null целиком (strict),
        // result не маскирует битый win. DI06: ничья в знаменателе.
        const oc = rowOutcome(r);
        if (oc === GETTER_THROW) return null;
        draw = oc === 0.5;
        x = oc;
        // EL12-230: строковая дата — только строгий ISO; присутствующая,
        let tsPresent = false;
        // JN07-230: date — та же метка, что читает sprtTilt; лента
        // newest-first с date хронологически обратна массиву.
        for (const key of ['ts', 'at', 'date']) {
          const tRaw = safeGetStrict(r, key);
          if (tRaw === GETTER_THROW) return null;
          if (tRaw == null || (typeof tRaw === 'string' && !tRaw.trim())) continue;
          tsPresent = true;
          const tNum = strictNum(tRaw);
          // CM15: секунды и мс в одной ленте — приводим к мс.
          const tStrNum =
            tNum == null && typeof tRaw === 'string' && /^\d+(\.\d+)?$/.test(tRaw.trim())
              ? Number(tRaw.trim())
              : tNum;
          const cand =
            tStrNum != null
              ? tStrNum > 0
                ? tStrNum < 100000000000
                  ? tStrNum * 1000
                  : tStrNum
                : null
              : typeof tRaw === 'string'
                ? parseDateStrict(tRaw)
                : null;
          // HM19-230: первая присутствующая метка решает: битый ts не
          // маскируется валидным at (карантин EL12 не обходится).
          ts = cand;
          break;
        }
        // П26DQ-SU07: бой из далёкого будущего — карантин, как у
        // тренера: допуск на рассинхрон часов сутки, не год 2999.
        if (tsPresent && ts != null && ts > nowMs + 86400000) ts = null;
        if (tsPresent && ts == null) {
          x = null;
          draw = false;
          tsQuarantined++;
        }
      } else {
        x = outcomeOf(r);
        draw = x === 0.5;
      }
      rows.push({ x: x, draw: draw, ts: ts, i: i, idKey: battleIdKey(r) });
    }
    // EL11-230: копии одного arenaId/id — один бой, не серия.
    // JB13-230: побеждает самый ранний дубль по ts (как sprt после
    // сортировки), а не первый по порядку входа.
    const bestById = new Map();
    // П26DX-230 (TK05): конфликтный дубль id исключается целиком.
    const conflictIdKeys = new Set();
    const outcomeById = new Map();
    for (const row of rows) {
      if (row.idKey == null || row.x == null || row.idKey === GETTER_THROW) continue;
      if (outcomeById.has(row.idKey) && outcomeById.get(row.idKey) !== row.x)
        conflictIdKeys.add(row.idKey);
      else outcomeById.set(row.idKey, row.x);
    }
    for (const row of rows) {
      if (row.idKey === GETTER_THROW) return null;
      if (row.idKey == null || row.x == null) continue;
      if (conflictIdKeys.has(row.idKey)) {
        row.x = null;
        continue;
      }
      const best = bestById.get(row.idKey);
      const rowTs = row.ts == null ? Infinity : row.ts;
      const bestTs = !best || best.ts == null ? Infinity : best.ts;
      if (!best || rowTs < bestTs) bestById.set(row.idKey, row);
    }
    for (const row of rows)
      if (row.idKey != null && row.x != null && bestById.get(row.idKey) !== row) row.x = null;
    // ПАГ6-230: сортируем только когда метка есть у всех учтённых
    const countedRows = rows.filter((r) => r.x != null);
    if (countedRows.length && countedRows.every((r) => r.ts != null))
      rows.sort((a, b) => (a.ts == null ? 0 : a.ts) - (b.ts == null ? 0 : b.ts) || a.i - b.i);
    else if (countedRows.length > 1) {
      // DH1404D16-ZDT02: частично датированная лента newest-first
      // обращается, как в SPRT: известный бой без метки направление
      // сдвига не меняет.
      const known = countedRows.filter((r) => r.ts != null).map((r) => r.ts);
      const desc =
        known.length > 1 &&
        known.every((t, i) => i === 0 || t <= known[i - 1]) &&
        known.some((t, i) => i > 0 && t < known[i - 1]);
      if (desc) rows.reverse();
    }
    let sPlus = 0;
    let sMinus = 0;
    let counted = 0;
    let skipped = 0;
    let lastAlarm = null;
    for (const row of rows) {
      if (row.x == null) {
        skipped += 1;
        continue;
      }
      counted += 1;
      if (row.draw) continue; // DI06: в знаменателе, без сдвига CUSUM
      sPlus = Math.max(0, sPlus + (row.x - baseline - drift));
      sMinus = Math.min(0, sMinus + (row.x - baseline + drift));
      if (sPlus >= threshold || sMinus <= -threshold) {
        // Restart после сигнала: древний alarm не выдаём за текущий,
        lastAlarm = {
          alarm: true,
          direction: sPlus >= threshold ? 'up' : 'down',
          index: counted - 1,
          countedAtAlarm: counted,
          sPlus: sPlus,
          sMinus: sMinus,
        };
        sPlus = 0;
        sMinus = 0;
      }
    }
    // HM11-230: все строки в конфликте — counted:0 объектом; битая
    if (!counted)
      return rows.length && !tsQuarantined
        ? {
            alarm: false,
            direction: null,
            index: null,
            ageBattles: null,
            counted: 0,
            skipped: skipped,
            sPlus: 0,
            sMinus: 0,
          }
        : null;
    if (lastAlarm)
      return {
        alarm: true,
        direction: lastAlarm.direction,
        index: lastAlarm.index,
        ageBattles: counted - lastAlarm.countedAtAlarm,
        counted: counted,
        skipped: skipped,
        // ПАГ6-230: sPlus/sMinus — текущее состояние после alarm,
        sPlus: sPlus,
        sMinus: sMinus,
        sPlusAtAlarm: lastAlarm.sPlus,
        sMinusAtAlarm: lastAlarm.sMinus,
      };
    return {
      alarm: false,
      direction: null,
      index: null,
      ageBattles: null,
      counted: counted,
      skipped: skipped,
      sPlus: sPlus,
      sMinus: sMinus,
    };
  }
  // DH1404D16-ZDT09: дублирующиеся ключи объекта — конфликт значений,
  // честный null, а не последнее значение по порядку в тексте.
  function hasDuplicateJsonKeys(text) {
    const stack = [];
    let i = 0;
    const top = () => stack[stack.length - 1];
    const valueDone = () => {
      if (top()) top().state = 'comma';
    };
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (i >= text.length) break;
      const ch = text[i];
      if (ch === '{') {
        stack.push({ obj: true, keys: new Set(), state: 'key' });
        i++;
      } else if (ch === '[') {
        stack.push({ obj: false, state: 'value' });
        i++;
      } else if (ch === '}' || ch === ']') {
        stack.pop();
        i++;
        valueDone();
      } else if (ch === ',') {
        if (top()) top().state = top().obj ? 'key' : 'value';
        i++;
      } else if (ch === ':') {
        if (top()) top().state = 'value';
        i++;
      } else if (ch === '"') {
        const start = i;
        i++;
        let str = null;
        while (i < text.length) {
          if (text[i] === '\\') i += 2;
          else if (text[i] === '"') {
            i++;
            try {
              str = JSON.parse(text.slice(start, i));
            } catch (_e) {
              return false;
            }
            break;
          } else i++;
        }
        if (str === null) return false;
        if (top() && top().obj && top().state === 'key') {
          if (top().keys.has(str)) return true;
          top().keys.add(str);
          top().state = 'colon';
        } else valueDone();
      } else {
        while (i < text.length && !/[,\]}\s]/.test(text[i])) i++;
        valueDone();
      }
    }
    return false;
  }
  return Object.freeze({
    safeGet,
    GETTER_THROW,
    safeGetStrict,
    safeIndex,
    outcomeOf,
    rowOutcome,
    strictNum,
    normIdKey,
    battleIdKey,
    parseDateStrict,
    bayesShrinkRate,
    glicko2,
    cusumWinShift,
    hasDuplicateJsonKeys,
  });
});
