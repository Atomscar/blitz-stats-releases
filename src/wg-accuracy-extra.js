const Ids = require('./wg-accuracy-ids.js'); // HT17-21: canonical/diff/rollback там (ratchet)
const { num, counter, replayDedupKey, dataAgeBadge } = require('./wg-accuracy-extra-core230.js'); // headroom: ядро перед родителем
const Vehicle = require('./wg-accuracy-vehicle.js'); // Ф39-B: vehicle тянет num/counter из extra-core, цикла нет
const SESSION_IDLE_MS = 30 * 60 * 1000; // п.91: таймаут сессии 30 мин
const WG_ID_BATCH = 100; // п.89: WG принимает до 100 id в одном запросе
const epochMs29 = (v) => {
  const n = num(v);
  return n != null && n >= 1e9 && n < 1e11 ? n * 1000 : n;
}; // П29QS29: epoch-секунды парных полей — тот же момент, что мс
function statNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function canonId(v) {
  // DH0109D17-ZLO04: WG account_id — 32-битный, выше 2147483647 не аккаунт
  // (тот же кап, что samplingPlan KB08b), в пакет запроса не едет.
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 && v <= 2147483647 ? v : null;
  if (typeof v === 'string' && /^\+?\d+(\.(?:0|00|0{4,}))?$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
  }
  return null;
}
function chunkIds(ids, size) {
  const n = Number.isSafeInteger(size) && size > 0 ? Math.min(WG_ID_BATCH, size) : WG_ID_BATCH;
  const list = Array.from(
    new Set((Array.isArray(ids) ? ids : []).map((x) => canonId(x)).filter((x) => x != null)),
  );
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
function sessionIdleState(session, lastBattleAtMs, nowMs) {
  if (nowMs != null && !(epochMs29(nowMs) > 0)) {
    return { idle: false, idleMs: null, clockSkew: false, label: null };
  }
  if (
    nowMs != null &&
    (epochMs29(nowMs) < Date.UTC(2010, 0, 1) || epochMs29(nowMs) > Date.UTC(2100, 0, 1))
  ) {
    return {
      idle: false,
      idleMs: null,
      clockSkew: true,
      label: 'время из будущего — проверьте часы',
    };
  }
  const now = epochMs29(nowMs) > 0 ? epochMs29(nowMs) : Date.now();
  const last = epochMs29(lastBattleAtMs);
  const startedRaw = session ? session.startedAt : null;
  const started =
    typeof startedRaw === 'number' && Number.isFinite(startedRaw)
      ? startedRaw < 1e11
        ? startedRaw * 1000
        : startedRaw
      : typeof startedRaw === 'string' && /^\d+(\.\d+)?$/.test(startedRaw.trim())
        ? epochMs29(Number(startedRaw.trim()))
        : startedRaw
          ? Date.parse(startedRaw)
          : null;
  // П23AV-EA03: верхняя граница — будущий lastBattleTime не маскирует
  // валидный старт (допуск skew 60 с, как ниже).
  const plausible = (v) =>
    v != null && v >= Date.UTC(2010, 0, 1) && now - v <= 366 * 86400000 && v <= now + 60000;
  const ref = plausible(last) ? last : plausible(started) ? started : null;
  if (ref == null) {
    const future = last != null && last > now + 60000;
    return {
      idle: false,
      idleMs: null,
      clockSkew: future,
      label: future ? 'время последнего боя из будущего — проверьте часы' : null,
    };
  }
  if (ref > now) {
    const skewMs = ref - now;
    return {
      idle: false,
      idleMs: skewMs <= 60000 ? 0 : null,
      clockSkew: true,
      label: skewMs <= 60000 ? null : 'время последнего боя из будущего — проверьте часы',
    };
  }
  const idleMs = now - ref;
  const idle = idleMs >= SESSION_IDLE_MS;
  return {
    idle: idle,
    idleMs: idleMs,
    clockSkew: false,
    label: idle ? 'пауза больше 30 мин — сессия ждёт следующего боя' : null,
  };
}
function sessionVsCareer(session, career) {
  if (!session || !career || typeof session !== 'object' || typeof career !== 'object') return null;
  // DH0206D17-ZLZ14: метки владельца обеих сторон сверяются парой
  // id+region: сессия чужого аккаунта с карьерой текущего не сравнивается.
  if (Ids.foreignOwnerRow(session, career) || Ids.foreignOwnerRow(career, session)) {
    const labeledZLZ = (o) =>
      [
        'accountId',
        'account_id',
        'ownerAccountId',
        'owner_account_id',
        'region',
        'ownerRegion',
        'owner_region',
      ].some((k) => {
        const v = Ids.safeField(o, k);
        return v != null && v !== '';
      });
    if (labeledZLZ(session) && labeledZLZ(career)) return null;
  }
  // DH0206D17-ZLZ14: снимок полей один раз — бросающий геттер не роняет дельты.
  const snapZLZ = (o, keys) => Object.fromEntries(keys.map((k) => [k, Ids.safeField(o, k)]));
  session = snapZLZ(session, ['battles', 'winrate', 'avgDamage', 'wins', 'damage']);
  career = snapZLZ(career, [
    'regularBattles',
    'battles',
    'winrate',
    'avgDamage',
    'wins',
    'damageDealt',
    'damage',
  ]);
  const battles =
    Number.isSafeInteger(session.battles) && session.battles > 0 && session.battles <= 10000000
      ? session.battles
      : null; // HT08: 1e12 боёв сессии — не факт
  if (battles == null) return null;
  const pct = (v) => {
    const n = statNum(v);
    return n != null && n >= 0 && n <= 100 ? n : null;
  };
  const dmg = (v, b) => {
    const n = statNum(v);
    return n != null && n >= 0 && b > 0 && n <= Math.max(20000, 50000 / b)
      ? n
      : null; /* DH0029D17-ZLC02 среднее одного боя до 50000 */
  };
  // IT04-230: без боёв карьеры дельты — не факт. ПАИ15-230: прод-карьера
  // (main getState) несёт regularBattles, а не battles — знаменатель
  // винрейта именно regular; totalBattles (с рейтинговыми) не подставляем.
  const careerBattlesRaw = career.regularBattles != null ? career.regularBattles : career.battles;
  const careerBattles =
    Number.isSafeInteger(careerBattlesRaw) && careerBattlesRaw > 0 && careerBattlesRaw <= 10000000
      ? careerBattlesRaw
      : null;
  const sWr = pct(session.winrate);
  const cWr = pct(career.winrate);
  const sDmg = dmg(session.avgDamage, battles);
  const cDmg = dmg(career.avgDamage, careerBattles);
  // KB04-230: сессия больше карьеры — невозможная пара, дельты не факт;
  // KB04b-230: винрейт достижим целыми победами (Ids.wrReachable).
  const pairOk = careerBattles != null && battles <= careerBattles;
  const wrOk = pairOk && Ids.wrReachable(sWr, battles) && Ids.wrReachable(cWr, careerBattles);
  const cntOk = (v, hi) => {
    const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
    return Number.isSafeInteger(n) && n >= 0 && n <= hi ? n : null;
  }; // ПDH0759D16-YB01 + DH0109D17-ZLO05 строковый счётчик — тот же факт
  const sWins = cntOk(session.wins, battles);
  const cWins = careerBattles != null ? cntOk(career.wins, careerBattles) : null;
  const sDmgTotal = cntOk(session.damage, battles * 50000);
  const cDmgTotalRaw = career.damageDealt != null ? career.damageDealt : career.damage;
  const cDmgTotal =
    careerBattles != null
      ? cntOk(cDmgTotalRaw, Math.max(careerBattles * 20000, 50000))
      : null; /* DH0029D17-ZLC02 */
  const exactWrDelta =
    pairOk && sWins != null && cWins != null
      ? Number(
          (() => {
            const n =
              10000n * (BigInt(sWins) * BigInt(careerBattles) - BigInt(cWins) * BigInt(battles));
            const d = BigInt(battles) * BigInt(careerBattles);
            const q = n / d;
            const r = n % d;
            const absR = r < 0n ? -r : r;
            return absR * 2n >= d ? q + (n < 0n ? -1n : 1n) : q;
          })(),
        ) / 100
      : null; // ПDH0759D16-YB01 винрейт BigInt сотыми одним округлением
  const exactDmgDelta =
    pairOk && sDmgTotal != null && cDmgTotal != null
      ? Math.round(sDmgTotal / battles - cDmgTotal / careerBattles) || 0
      : null; // ПDH0759D16-YB01 дельта урона из точных итогов целым
  return {
    battles,
    winrate: sWr,
    careerWinrate: cWr,
    // DH0109D17-ZLO05: присутствующие невозможные точные победы (11 при 10
    // боях) — противоречие, дельта честно null, не цифра из округлённых полей.
    winrateDeltaPct:
      (session.wins != null && sWins == null) || (career.wins != null && cWins == null)
        ? null
        : exactWrDelta != null
          ? exactWrDelta
          : wrOk
            ? +(sWr - cWr).toFixed(2) || 0
            : null, // П24BC-MJ07: два знака, как pct вокруг
    avgDamage: sDmg,
    careerAvgDamage: cDmg,
    avgDamageDelta:
      (session.damage != null && sDmgTotal == null) || (cDmgTotalRaw != null && cDmgTotal == null)
        ? null // DH0109D17-ZLO05 тот же класс для точного урона
        : exactDmgDelta != null
          ? exactDmgDelta
          : pairOk && sDmg != null && cDmg != null
            ? +(sDmg - cDmg).toFixed(3) || 0
            : null,
  };
}
function sessionSnapshot(session, career, nowMs) {
  if (!session || typeof session !== 'object') return null;
  const now =
    epochMs29(nowMs) > 0 && epochMs29(nowMs) <= 8640000000000000 ? epochMs29(nowMs) : Date.now();
  const st = session.startedAt;
  const stMs = // П29QS29: epoch-строка секунд и ISO с зоной — старт; наивное время и мусор — нет
    typeof st === 'string' && st.trim().length <= 64
      ? /^\d+(\.\d+)?$/.test(st.trim())
        ? epochMs29(Number(st.trim()))
        : /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:[Zz]|[+-]\d{2}:?\d{2}))?$/ /* DH0206D17-ZLZ08 */
              .test(st.trim()) && normalizeDate(st.trim().slice(0, 10))
          ? Date.parse(st.trim().replace(' ', 'T'))
          : null
      : Number.isFinite(st)
        ? epochMs29(st)
        : null;
  // HT13/14: победы без боёв — неизвестно, не факт.
  const winsOk = (w, b) => (w == null || b == null || w > b ? null : w);
  const battlesCap = (v) => (counter(v) != null && counter(v) <= 10000000 ? counter(v) : null);
  const baseBattles = battlesCap(session.baseBattles);
  const dmgRaw = counter(session.baseDamage);
  const careerBattles = career ? battlesCap(career.regularBattles) : null;
  return {
    // DH1158D22-ZMR01 снимок несёт владельца сессии/карьеры: страж
    // счётчиков сравнивает только снимок доказанно того же аккаунта.
    accountId:
      canonId(session.accountId != null ? session.accountId : session.account_id) ??
      canonId(career ? (career.accountId != null ? career.accountId : career.account_id) : null),
    region: (() => {
      const r = String((session.region != null ? session.region : career && career.region) || '')
        .trim()
        .toLowerCase()
        .replace(/^com$/, 'na');
      return ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
    })(),
    at: new Date(now).toISOString(),
    startedAt: stMs != null && stMs >= Date.UTC(2010, 0, 1) && stMs <= now + 300000 ? st : '',
    gameDay: normalizeDate(session.gameDay) || '',
    baseBattles: baseBattles,
    baseWins: winsOk(counter(session.baseWins), baseBattles),
    baseDamage:
      dmgRaw != null &&
      baseBattles != null &&
      dmgRaw <= Math.max(baseBattles * 20000, baseBattles > 0 ? 50000 : 0)
        ? dmgRaw
        : null /* DH0029D17-ZLC02 */,
    careerBattles: careerBattles,
    careerWins: career ? winsOk(counter(career.wins), careerBattles) : null,
  };
}
function sessionCounterGuard(snapshot, career) {
  if (!snapshot || !career) return { ok: true, reason: null };
  // DH1158D22-ZMR01: снимок без метки владельца или чужой снимок с
  // карьерой текущего аккаунта не сравнивается — ложный откат
  // счётчиков меньшему аккаунту не показывается.
  const snapLabeled = [
    'accountId',
    'account_id',
    'ownerAccountId',
    'owner_account_id',
    'region',
    'ownerRegion',
    'owner_region',
  ].some((k) => {
    const v = Ids.safeField(snapshot, k);
    return v != null && v !== '';
  });
  if (!snapLabeled || Ids.foreignOwnerRow(snapshot, career)) return { ok: true, reason: null };
  const garbage = (obj, fields) => fields.some((f) => obj[f] != null && counter(obj[f]) == null);
  const impossible = (b, w, d) =>
    (b != null && b > 10000000) ||
    (b != null && w != null && w > b) ||
    (b != null && d != null && d > Math.max(b * 20000, b > 0 ? 50000 : 0)); /* DH0029D17-ZLC02 */
  const sb = counter(snapshot.baseBattles);
  const sw = counter(snapshot.baseWins);
  const sd = counter(snapshot.baseDamage);
  const cb = counter(career.regularBattles);
  const cw = counter(career.wins);
  const cd = counter(career.damageDealt);
  // HT15: победы/урон без боёв — неполный снимок, не ok.
  const orphan =
    (sw != null && sb == null) ||
    (sd != null && sb == null) ||
    (cw != null && cb == null) ||
    (cd != null && cb == null);
  if (
    orphan ||
    garbage(snapshot, ['baseBattles', 'baseWins', 'baseDamage']) ||
    garbage(career, ['regularBattles', 'wins', 'damageDealt']) ||
    impossible(sb, sw, sd) ||
    impossible(cb, cw, cd)
  ) {
    return { ok: false, reason: 'snapshot-invalid' };
  }
  const rolled = (base, cur) => base != null && cur != null && cur < base;
  if (rolled(sb, cb) || rolled(sw, cw) || rolled(sd, cd)) {
    return { ok: false, reason: 'counter-rollback' };
  }
  return { ok: true, reason: null };
}
function normalizeDate(value) {
  if (typeof value !== 'string') return null;
  const m = value
    .trim()
    .match(
      /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:[Zz]|([+-])(\d{2})(?::?(\d{2}))?)?)?$/ /* DH0206D17-ZLZ08 */,
    );
  if (!m || m[4] != null) return null; // П29QS29: дата-только; время/зона не отбрасываются молча в чужой день
  if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) {
    return null;
  }
  // CI28: offset зоны вне +-14:00 / минут >59 — не дата.
  if (m[8] != null && (+m[8] > 14 || (m[9] != null && +m[9] > 59))) return null;
  if (m[8] != null && +m[8] === 14 && m[9] != null && +m[9] > 0) return null;
  if (m[7] === '-' && (+m[8] > 12 || (+m[8] === 12 && m[9] != null && +m[9] > 0))) return null;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  const dt = new Date(Date.UTC(2000, mo - 1, d));
  dt.setUTCFullYear(y);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return m[1] + '-' + m[2] + '-' + m[3];
}
function shiftDate(dateStr, days) {
  const base = normalizeDate(dateStr);
  // Абсурдный сдвиг (1e15 дней) — мусор входа: честный null, не '0NaN-NaN-NaN'. Представимый диапазон YYYY-MM-DD: 0000..9999;
  // сдвиг за его край насыщается на границе, а не форматирует отрицательный год мусором ('00-1-12-31').
  if (!base || !Number.isSafeInteger(days) || Math.abs(days) > 3652500) return null;
  const p = base.split('-');
  const dt = new Date(Date.UTC(2000, +p[1] - 1, +p[2]));
  // setUTCFullYear: год 99 не превращается в 1999, как в конструкторе Date.
  dt.setUTCFullYear(+p[0]);
  dt.setUTCDate(dt.getUTCDate() + days);
  const y = dt.getUTCFullYear();
  if (y < 0) return '0000-01-01';
  if (y > 9999) return '9999-12-31';
  const pad = (v) => String(v).padStart(2, '0');
  return String(y).padStart(4, '0') + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
}
function periodBounds(snapshots, days, todayStr) {
  const today = normalizeDate(todayStr);
  if (!today || !Number.isSafeInteger(days) || days < 0) return null;
  const list = (Array.isArray(snapshots) ? snapshots : [])
    .map((s) => (s && typeof s === 'object' ? { snap: s, date: normalizeDate(s.date) } : null))
    .filter((x) => x?.date)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (!list.length) return null;
  // П28LY28-MB01: снимок exe — начало игрового дня, период из `days`
  // дней включая сегодня начинается с today-(days-1), как база
  // periodDelta в том же payload; today-days — семантика конца дня web
  // и называла границу на день раньше при том же exact=true.
  const target = shiftDate(today, days >= 1 ? -(days - 1) : 0);
  if (!target) return null; // huge days: границы периода не существует
  let from = null;
  // DH0029D17-ZLC07: дубли одной даты решает содержимое, не порядок входа:
  // снимок начала дня важнее конца дня, среди начал — консервативно тот,
  // чьё первое наблюдение позже/битое (exact не заявляется по удачной копии).
  const rankZLC = (item) => {
    const first = item.snap.firstAt;
    const ms =
      first == null || first === ''
        ? null
        : typeof first === 'number' ||
            (typeof first === 'string' && /^\d+(\.\d+)?$/.test(first.trim()))
          ? epochMs29(first)
          : Date.parse(first);
    const tz = item.snap.tzOffsetMin;
    const late =
      first != null &&
      first !== '' &&
      (!Number.isFinite(ms) ||
        !Number.isInteger(tz) ||
        tz < -720 ||
        tz > 840 ||
        ms < Date.parse(item.date + 'T05:00:00Z') - tz * 60000 ||
        ms > Date.parse(item.date + 'T06:00:00Z') - tz * 60000);
    return [
      item.snap.kind === 'start' ? 1 : 0,
      late ? 1 : 0,
      Number.isFinite(ms) ? ms : 0,
      String(item.snap.kind || ''),
    ];
  };
  for (const item of list) {
    if (item.date > target) continue;
    if (!from || item.date > from.date) {
      from = item;
      continue;
    }
    if (item.date === from.date) {
      const a = rankZLC(item);
      const b = rankZLC(from);
      for (let i = 0; i < a.length; i++) {
        if (a[i] === b[i]) continue;
        if (a[i] > b[i]) from = item;
        break;
      }
    }
  }
  if (!from) return null;
  // exact — как periodDelta: только снимок начала дня на границе и
  // первое наблюдение в первый час игрового дня, legacy/позднее — нет.
  const firstRaw = from.snap.firstAt; // П29QS29: битое firstAt — время неизвестно, exact не заявляется
  const firstMs =
    firstRaw == null || firstRaw === ''
      ? null
      : typeof firstRaw === 'number' ||
          (typeof firstRaw === 'string' && /^\d+(\.\d+)?$/.test(firstRaw.trim()))
        ? epochMs29(firstRaw)
        : Date.parse(firstRaw);
  // DH1006D16-ZAP02: окно первого наблюдения 05:00–06:00 — по поясу
  // снимка с обеими границами, как lateFirstOf в periodDelta, а не по
  // локальному времени текущей машины без нижней границы.
  const tzFirstZAP = from.snap.tzOffsetMin;
  const lateFirst =
    firstRaw != null &&
    firstRaw !== '' &&
    (!Number.isFinite(firstMs) ||
      !Number.isInteger(tzFirstZAP) ||
      tzFirstZAP < -720 ||
      tzFirstZAP > 840 ||
      firstMs < Date.parse(from.date + 'T05:00:00Z') - tzFirstZAP * 60000 ||
      firstMs > Date.parse(from.date + 'T06:00:00Z') - tzFirstZAP * 60000);
  return {
    fromDate: from.date,
    toDate: today,
    exact: from.date === target && from.snap.kind === 'start' && !lateFirst,
  };
}
function encyclopediaInvalidation(prev, next) {
  if (!prev || !next) return { invalidate: false, reason: null };
  // IT31-230: gameVersion-объект — явный invalid, не вечный game_version.
  const gvOk = (v) =>
    v == null ||
    (typeof v === 'string' && v.trim() !== '') ||
    (typeof v === 'number' && Number.isFinite(v));
  if (!gvOk(prev.gameVersion) || !gvOk(next.gameVersion))
    return { invalidate: true, reason: 'game_version_invalid' };
  // DH0029D17-ZLC08: версия числом 2.3 и строкой «2.3» — одна версия,
  // как маркер tanksUpdatedAt рядом; две строки сравниваются дословно
  // («2.10» не сливается с «2.1»).
  const gvCanonZLC = (v) =>
    typeof v === 'number' && Number.isFinite(v)
      ? String(v)
      : typeof v === 'string'
        ? v.trim()
        : null;
  const gvPrevZLC = gvCanonZLC(prev.gameVersion);
  const gvNextZLC = gvCanonZLC(next.gameVersion);
  if (gvPrevZLC && gvNextZLC && gvPrevZLC !== gvNextZLC) {
    return { invalidate: true, reason: 'game_version' };
  }
  // ПET3-230 (ET15): маркер-объект — не "[object Object]": свежесть не доказать.
  const marker = (v) =>
    v == null
      ? null
      : typeof v === 'number' && Number.isFinite(v)
        ? String(v)
        : typeof v === 'string' && v.trim()
          ? v.trim()
          : 'invalid-marker';
  const a = marker(prev.tanksUpdatedAt);
  const b = marker(next.tanksUpdatedAt);
  if (a === 'invalid-marker' || b === 'invalid-marker') {
    return { invalidate: true, reason: 'tanks_updated_at_invalid' };
  }
  if (a != null && b != null && a !== b) {
    return { invalidate: true, reason: 'tanks_updated_at' };
  }
  // Поле исчезло из info — свежесть кэша больше не доказать: инвалидация, иначе энциклопедия stale навсегда.
  if (a != null && b == null) return { invalidate: true, reason: 'tanks_updated_at_missing' };
  if (gvPrevZLC && !gvNextZLC) {
    return {
      invalidate: true,
      reason: 'game_version_missing',
    }; /* DH0029D17-ZLC08 версия 0 — присутствующая, не отсутствующая */
  }
  // Поле появилось при пустом prev: кэш строился без маркера свежести, его актуальность не доказать — инвалидация, как при исчезновении.
  if (!gvPrevZLC && gvNextZLC) {
    return { invalidate: true, reason: 'game_version_appeared' }; /* DH0029D17-ZLC08 */
  }
  if (a == null && b != null) return { invalidate: true, reason: 'tanks_updated_at_appeared' };
  return { invalidate: false, reason: null };
}
function samplingPlan(input) {
  const o = input || {};
  // Только валидные id: KB08-230 канонизация как chunkIds ('+7'=7);
  // KB08b-230: id выше 32-битного WG account_id — не аккаунт.
  const ids = Array.from(
    new Set(
      (Array.isArray(o.accountIds) ? o.accountIds : [])
        .map((x) => canonId(x))
        .filter((x) => x != null && x <= 2147483647),
    ),
  );
  const batches = chunkIds(ids, WG_ID_BATCH);
  const minBattles = counter(o.minBattlesPerTank);
  return {
    accounts: ids.length,
    batches: batches,
    requests: batches.length,
    // Явный 0 — выбор вызывающего, не повод молча подставить 100.
    minBattlesPerTank: minBattles != null ? minBattles : 100,
    note: 'фундамент: живые запросы с ключом — только в П8 (№155)',
  };
}
function parseTournamentTeams(data, accountId) {
  const raw = data?.data ? data.data : null;
  // FJ03-230: data-массив не привязан к accountId — сумма не утверждается
  // (команды парсятся для отображения, tournamentBattles честно null).
  const arrayShape = Array.isArray(raw);
  // HT24: accountId-объект не превращается в ключ '[object Object]'.
  const accId = canonId(accountId);
  let accList = [];
  if (!arrayShape && raw && typeof raw === 'object' && accId != null) {
    // IT07-230: ключ '007'/'+7' — тот же аккаунт. DH1749D16-ZGD03:
    // все канонические дубли ключа сливаются, пустой дубль не
    // заслоняет непустой, порядок ключей итог не решает.
    for (const k of Object.keys(raw)) {
      if (canonId(k) === accId && Array.isArray(raw[k])) accList = accList.concat(raw[k]);
    }
  }
  const list = arrayShape ? raw : accList;
  // FJ02-230: отброшенные не-объекты делают сумму неполной.
  const dropped = list.some((t) => !t || typeof t !== 'object' || Array.isArray(t));
  const teams = list
    // KB12-230: массив-элемент — не команда (сумма неполна: dropped).
    .filter((t) => t && typeof t === 'object' && !Array.isArray(t))
    .map((t) => {
      const teamId = counter(t.team_id != null ? t.team_id : t.id);
      return {
        teamId: teamId != null && teamId > 0 ? teamId : null,
        // DM23-230: имя — только строка с cap без Cf, не объект.
        // HT25: имя из одних пробелов — null, не '   '.
        name:
          typeof t.name === 'string'
            ? [
                ...t.name.replace(
                  /<[!]--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|<![^>]*>?/g,
                  ' ',
                ) /* DH1304D16-ZDC06 только тегоподобное, хвост <3 цел */,
              ]
                .filter(
                  (ch) =>
                    !/\p{Cf}/u.test(ch) &&
                    ch.codePointAt(0) >= 32 &&
                    !(ch.codePointAt(0) >= 127 && ch.codePointAt(0) <= 159),
                )
                .slice(0, 128)
                .join('')
                .trim()
                // IT08-230: имя из одних combining — невидимое.
                .replace(/^\p{M}+$/u, '') || null
            : null,
        // GJ06/HT26: lifetime-кап; победы без боёв — не факт.
        battles: counter(t.battles) <= 10000000 ? counter(t.battles) : null,
        wins:
          counter(t.battles) != null &&
          counter(t.battles) <= 10000000 &&
          counter(t.wins) <= 10000000
            ? counter(t.wins)
            : null,
      };
    });
  // ПТОЧ2-230: неполные/невозможные данные — tournamentBattles null,
  // не частичная сумма из мусора: battles=-5, wins>battles и дубль
  // team_id (суммировался дважды) раньше давали число.
  const seen = new Set();
  const seenTeamSig =
    new Map(); /* DH1749D16-ZGD03 одинаковая команда из дублей ключа — одна, конфликт фактов — неполнота ниже */
  for (let i = teams.length - 1; i >= 0; i--) {
    const t = teams[i];
    if (t.teamId == null) continue;
    const sig = JSON.stringify([t.name, t.battles, t.wins]);
    if (seenTeamSig.has(t.teamId) && seenTeamSig.get(t.teamId) === sig) teams.splice(i, 1);
    else if (!seenTeamSig.has(t.teamId)) seenTeamSig.set(t.teamId, sig);
  }
  let complete =
    (teams.length > 0 ||
      (accId != null &&
        !arrayShape &&
        raw &&
        typeof raw === 'object' &&
        Object.keys(raw).some(
          (k) => canonId(k) === accId && Array.isArray(raw[k]) && raw[k].length === 0,
        ))) &&
    !dropped &&
    !arrayShape; // П25CJ-PI03: явный пустой список команд = честные 0, не null
  for (const t of teams) {
    if (
      t.teamId == null ||
      t.battles == null ||
      t.wins == null ||
      t.wins > t.battles ||
      seen.has(t.teamId)
    ) {
      complete = false;
      break;
    }
    seen.add(t.teamId);
  }
  const total = complete ? teams.reduce((s, t) => s + t.battles, 0) : null;
  return {
    teams: teams,
    // Сумма за safe integer — не точное число, а честный null.
    tournamentBattles: total != null && total <= 10000000 ? total : null,
  };
}
function battleLifeTimeView(input) {
  const o = input || {};
  const total = statNum(o.careerBattleTime);
  const battles = statNum(o.careerBattles);
  // Только counter > 0: total=-100/battles=-2 раньше давали avgSec=50
  // available, sessionAvg=-30/0 — тоже available.
  const hasToken = o.hasToken === true; // строка 'false' — не токен
  // Среднее время боя: 1..3600 c с запасом; 0.4 c и 1e21 — не данные.
  const plausibleAvg = (v) => v != null && v >= 1 && v <= 3600;
  if (
    hasToken &&
    total != null &&
    Number.isSafeInteger(
      total,
    ) /* DH0029D17-ZLC09 счётчик секунд API целый, дробная сумма — не факт */ &&
    total > 0 &&
    battles != null &&
    Number.isSafeInteger(battles) &&
    battles > 0 &&
    battles <= 10000000 // IT24 lifetime-кап
  ) {
    // FV10: правдоподобие по сырому среднему: 3600.4/0.6 округлением
    // не становятся 3600/1 available.
    const avgSec = Math.round(total / battles);
    if (plausibleAvg(total / battles)) {
      return {
        available: true,
        source: 'token',
        avgSec,
        label: 'среднее время боя — из приватных данных аккаунта',
      };
    }
  }
  const sesAvg = statNum(o.sessionAvgBattleTime);
  if (plausibleAvg(sesAvg) && Math.round(sesAvg) >= 1) {
    return {
      available: true,
      source: 'session',
      // FJ15-230: целые секунды как token-путь; при живом токене подпись
      // не утверждает, что карьерное даёт «только вход».
      avgSec: Math.round(sesAvg),
      label: hasToken
        ? 'среднее время боя — по сессии (карьерное API не назвало)'
        : 'среднее время боя — по сессии (карьерное время даёт только вход через аккаунт)',
    };
  }
  return {
    available: false,
    source: 'none',
    avgSec: null,
    // Токен есть, но среднее не названо/округлилось в 0 — подпись не
    // врёт про отсутствующий вход.
    label: hasToken
      ? 'среднее время боя API не назвало, хотя вход через аккаунт есть'
      : 'время жизни в бою API без входа через аккаунт не публикует',
  };
}
function streakKind(e) {
  // П29RH29-RH04: агрегат из одних побед/поражений/ничьих — точный исход, как celebrate NH06; смешанный агрегат серию рвёт.
  if (e && counter(e.battles) > 1) {
    const bA = counter(e.battles);
    if (
      counter(e.wins) === bA &&
      (e.losses == null || counter(e.losses) === 0) &&
      (e.draws == null || counter(e.draws) === 0)
    )
      return 'win';
    if (
      counter(e.losses) === bA &&
      (e.wins == null || counter(e.wins) === 0) &&
      (e.draws == null || counter(e.draws) === 0)
    )
      return 'loss';
    if (
      counter(e.draws) === bA &&
      (e.wins == null || counter(e.wins) === 0) &&
      (e.losses == null || counter(e.losses) === 0)
    )
      return 'draw';
    return null;
  }
  if (!e || counter(e.battles) !== 1) return null; // битая запись рвёт серию
  const w = counter(e.wins);
  const l = counter(e.losses);
  const d = counter(e.draws);
  if (
    (e.wins != null && w == null) ||
    (e.losses != null && l == null) ||
    (e.draws != null && d == null)
  ) {
    return null;
  }
  // Противоречие счётчиков (wins=1 и losses=1 при одном бое) — неизвестно,
  // не «победа» по первому попавшемуся полю.
  if ((w || 0) + (l || 0) + (d || 0) > 1) return null;
  // GJ03: result регистронезависим и без пробелов, как quests/trend.
  const resultNorm = typeof e.result === 'string' ? e.result.trim().toLowerCase() : null;
  let kind = null;
  if (w === 1) kind = 'win';
  else if (l === 1) kind = 'loss';
  else if (d === 1 || resultNorm === 'draw') kind = 'draw';
  // ПCV24-230: нули без явной единицы — неизвестно симметрично:
  // wins:0 не доказывает поражение (мог быть draw/неполный счётчик),
  // losses:0 не доказывает победу, все нули — не draw.
  // DM22-230: victory/defeat — те же исходы, что знают trend/quests.
  const flagMap = { win: 'win', victory: 'win', loss: 'loss', defeat: 'loss', draw: 'draw' };
  const flagKind =
    (resultNorm && Object.hasOwn(flagMap, resultNorm) ? flagMap[resultNorm] : null) ||
    (e.win === true ? 'win' : e.win === false ? 'loss' : null);
  if (kind && flagKind && kind !== flagKind) return null;
  // ПАИ6: флаг исхода противоречит явному нулю своего счётчика
  // (win=true при wins=0) — запись битая, серия не утверждается.
  if (flagKind === 'win' && w === 0) return null;
  if (flagKind === 'loss' && l === 0) return null;
  if (flagKind === 'draw' && d === 0) return null;
  return kind || flagKind;
}
// Код WG — целый токен (или токен с суффиксом _...), а не подстрока:
// NOT_MAINTENANCE_MODE — не техработы, ACCOUNT_ID_LIST_LIMIT_EXCEEDED —
// не rate-limit.
function hasWgCode(msg, codes) {
  const tokens = String(msg || '')
    .toUpperCase()
    .split(/[^A-Z0-9_]+/)
    .filter(Boolean);
  // Только точный токен: INVALID_FIELD_X — не INVALID_FIELD.
  if (!Array.isArray(codes)) return false; // IT29
  return codes.some(
    (c) =>
      typeof c === 'string' &&
      (tokens.includes(c) ||
        (c === 'REQUEST_LIMIT_EXCEEDED' &&
          tokens.some((t) => /^REQUEST_LIMIT_EXCEEDED(_[A-Z0-9]+)+$/.test(t)))),
  );
}
const WG_AUTH_CODES = [
  'INVALID_APPLICATION_ID',
  'APPLICATION_ID_NOT_SPECIFIED',
  'INVALID_ACCESS_TOKEN',
  'ACCESS_TOKEN_EXPIRED',
  'ACCESS_TOKEN_INVALID',
  'AUTHENTICATION',
  'UNAUTHORIZED',
];
module.exports = {
  tankBattleDiff: Ids.tankBattleDiff,
  canonicalEntries: Ids.canonicalEntries,
  hasTankRollback: Ids.hasTankRollback,
  SESSION_IDLE_MS,
  WG_ID_BATCH,
  num,
  counter,
  chunkIds,
  canonId,
  sessionIdleState,
  sessionVsCareer,
  sessionSnapshot,
  sessionCounterGuard,
  periodBounds,
  shiftDate,
  normalizeDate,
  encyclopediaInvalidation,
  samplingPlan,
  parseTournamentTeams,
  battleLifeTimeView,
  streakKind,
  hasWgCode,
  WG_AUTH_CODES,
  replayDedupKey,
  dataAgeBadge,
  // Совместимость после выноса в wg-accuracy-vehicle.js (те же ссылки ===).
  parseVehicleProfile: Vehicle.parseVehicleProfile,
  vehicleProfileFields: Vehicle.vehicleProfileFields,
};
