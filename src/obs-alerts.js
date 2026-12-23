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
function pluralKnownBattlesR(n) {
  // П23CO-HS01: «из 1 известного боя», «из 2/5/11 известных боёв», «из 21 известного боя».
  return pluralBattlesR(n) === 'бой' ? 'известного боя' : 'известных боёв';
}
// obs-alerts.js — 2.3.0: чистая часть OBS-оверлея (п.21 алерты
// рекордов/серий: resultConflict, battleIdKey, streamAlerts,
// freshAlerts), вынесено из obs-overlay.js ради ratchet ≤600 строк
// (пятая порция распила grandfathered-модулей). Без состояния;
// obs-overlay.js реэкспортирует streamAlerts/freshAlerts, публичный
// API obs-overlay не изменился. Нет данных — null и «—», не 0.
const {
  isObj,
  cleanText,
  fmtInt,
  capped,
  cappedCount,
  normalizeResult,
  parseWinBool,
  safeGet,
} = require('./obs-card.js');
const cryptoZKF = require('node:crypto'); /* DH2310D16-ZKF03 хэш полного ключа сессии */
// серия от 3, веха every-10, бой от +50% к карьерному среднему) ---------- CT01/CT02-230: любой конфликт win/result (включая draw) — неизвестно.
function resultConflict(win, resultRaw) {
  const result = normalizeResult(resultRaw);
  const w = parseWinBool(win); // IJ02-230: win:'false' — конфликт, не игнор
  if (w == null || !result) return false;
  return w ? result !== 'win' : result !== 'loss';
}
// IJ03-230: идентичность боя — только строка/конечное число; объект id
// не сворачивается в '[object Object]' и бои не дедуплицирует.
function fnvHashZBL(raw) {
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}
function battleIdKey(v) {
  if (typeof v === 'number' && Number.isFinite(v))
    return Number.isInteger(v)
      ? BigInt(v).toString()
      : String(v); /* DH2310D16-ZKF05 1e21 числом и десятичной строкой — один ключ */
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || t.length > 256) return null; // JB09-230: длинный id — не идентичность
  const radix = /^([+-]?)0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.exec(t);
  if (radix) {
    const n = BigInt(t.replace(/^[+-]/, ''));
    return (radix[1] === '-' && n !== 0n ? '-' : '') + n.toString(); // DH1109D16-ZBL01 0x-форма — тот же бой
  }
  if (/^[+-]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) return BigInt(t.replace(/\.0+$/, '')).toString(); // DH1109D16-ZBL01 42='042'='42.0'='+42', как тосты WM06
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
    const n = Number(t);
    if (Number.isFinite(n))
      return Number.isInteger(n)
        ? BigInt(n).toString()
        : String(n); /* DH2310D16-ZKF05 экспонента большого целого канонична десятично */ // DH1109D16-ZBL01 десятичная/экспоненциальная форма того же id
  }
  return t;
}
function streamAlerts(results, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  // IJ11a-230: кап скана — последние 10000 записей сессии; IJ04a:
  // снимок полей через safeGet, каждое поле читается один раз.
  // JB06-230: без slice — бросающий getter элемента не роняет весь
  // streamAlerts; идём по индексам хвоста через safeGet.
  const total = Array.isArray(results) ? results.length : 0;
  const truncated = total > 10000; // JB07-230: хвост — не вся сессия
  const mapped = [];
  for (let i = Math.max(0, total - 10000); i < total; i++) {
    const r = safeGet(results, i);
    if (!isObj(r)) continue;
    const dmg = capped(safeGet(r, 'damage'), 49999); // GL04-230
    const result = normalizeResult(safeGet(r, 'result'));
    const winRaw = safeGet(r, 'win');
    const winBool = parseWinBool(winRaw);
    const idKey = battleIdKey(safeGet(r, 'id'));
    const atRaw = safeGet(r, 'at');
    const tankName = safeGet(r, 'tankName');
    const tankAlt = safeGet(r, 'tank');
    mapped.push({
      id: idKey,
      win: resultConflict(winRaw, result)
        ? null
        : winBool === true || result === 'win'
          ? true
          : winBool === false || result === 'loss'
            ? false
            : result === 'draw'
              ? 'draw'
              : null,
      // CT05-230: дробный урон — битые данные, не рекорд.
      damage: dmg != null && Number.isInteger(dmg) ? dmg : null,
      frags: cappedCount(safeGet(r, 'frags'), 14) /* DH2310D16-ZKF07 единый кап фрагов 14 */,
      // CT04-230: не-строка tankName не блокирует fallback tank.
      tank:
        cleanText(typeof tankName === 'string' ? tankName : '', 40) ||
        cleanText(typeof tankAlt === 'string' ? tankAlt : '', 40),
      // JB09-230: at капится до hashOf (1M символов не хэшируем целиком).
      at:
        atRaw instanceof Date &&
        Number.isFinite(
          atRaw.getTime(),
        ) /* DH2310D16-ZKF06 Date-форма входит в ключ, как в хронологию */
          ? String(atRaw.getTime())
          : typeof atRaw === 'string' || typeof atRaw === 'number'
            ? String(atRaw).length <= 256
              ? String(atRaw)
              : String(atRaw).slice(0, 256) +
                ':' +
                String(atRaw).length +
                ':' +
                fnvHashZBL(String(atRaw)) // DH1109D16-ZBL08 хвост длинного at различает ключ, не режется молча
            : idKey || '',
      atRaw,
    });
  }
  // DG25-230: копии одного боя по id — один бой, не серия побед.
  // JB08-230: коррекция того же id (last-wins) заменяет прежнюю запись
  // на её месте, а не теряется молча (рекорд считался по старому урону).
  const deduped = [];
  const posById = new Map();
  for (const r of mapped) {
    if (r.id == null) {
      deduped.push(r);
    } else if (posById.has(r.id)) {
      deduped[posById.get(r.id)] = r;
    } else {
      posById.set(r.id, deduped.length);
      deduped.push(r);
    }
  }
  // DG26-230: хронология по at, а не порядок массива из хранилища: последний бой и рекорд определяются временем. Без валидной метки запись держит позицию соседей
  // (stable).
  // LB05: ISO-дата, которой нет в календаре (2026-02-31), — битая
  // запись: Date.parse роллил её в март и она выигрывала хронологию.
  const isImpossibleIsoDate = (v) => {
    if (typeof v !== 'string') return false;
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(v.trim());
    if (!iso) return false;
    const probe = new Date(Date.UTC(2000, +iso[2] - 1, +iso[3]));
    probe.setUTCFullYear(+iso[1]);
    return !(
      probe.getUTCFullYear() === +iso[1] &&
      probe.getUTCMonth() === +iso[2] - 1 &&
      probe.getUTCDate() === +iso[3] &&
      (iso[4] == null || (+iso[4] <= 23 && +iso[5] <= 59 && (iso[6] == null || +iso[6] <= 59)))
    );
  };
  const parseAtMs = (v) => {
    // GL14-230: epoch в секундах — секунды, не 1970 год в миллисекундах (тот же порог 1e11, что wiring230 для ts реплеев).
    // JB10-230: потолок 2100 — абсурдный at не делает бой вечным
    // последним; такая запись держит позицию соседей как без метки.
    const epoch = (n) => {
      if (!(n > 0) || !Number.isFinite(n)) return null;
      const ms = n < 100000000000 ? n * 1000 : n;
      return ms <= 4102444800000 ? ms : null;
    };
    if (typeof v === 'number') return epoch(v);
    if (v instanceof Date) return epoch(v.getTime());
    if (typeof v === 'string' && v.trim() && v.length <= 256) {
      if (/^\d+(\.\d+)?$/.test(v.trim())) return epoch(Number(v));
      if (isImpossibleIsoDate(v)) return null; // LB05
      const t = Date.parse(v);
      return Number.isFinite(t) && t > 0 && t <= 4102444800000 ? t : null;
    }
    return null;
  };
  // LB05: запись с невозможной датой не наследует время соседа (carry)
  // и не становится «последним боем» — исключается из хронологии.
  const keyed = deduped
    .filter((r) => !isImpossibleIsoDate(r.atRaw))
    .filter((r) => {
      const t = parseAtMs(r.atRaw);
      return t == null || t <= Date.now() + 300000;
    }) // MAXR2-V03: бой из будущего не последний
    .map((r, i) => ({ r, i, t: parseAtMs(r.atRaw) }));
  let carry = null;
  for (const k of keyed) {
    if (k.t != null) carry = k.t;
    else k.t = carry;
  }
  const firstTimed = keyed.find((k) => k.t != null);
  for (const k of keyed) if (k.t == null) k.t = firstTimed ? firstTimed.t : 0;
  const rows = keyed.sort((a, b) => a.t - b.t || a.i - b.i).map((k) => k.r);
  // GL23-230: ключ алерта — сессия (opts.sessionKey, AF11) + идентичность ПОСЛЕДНЕГО боя, а не отпечаток всего списка: backfill старого боя не воскрешает уже показанный
  // рекорд. Без id/at — значения последнего боя (FB08: коррекция старого урона ключ не меняет).
  const hashOf = fnvHashZBL;
  const sessionKey = safeGet(o, 'sessionKey');
  // JB09-230: sessionKey капится до hashOf.
  // EX06-230 (остаток V04): конечное число sessionKey — та же сессия,
  // что его строковая форма; молчаливый игнор склеивал ключи алертов
  // разных сессий и дедуп страницы съедал алерт новой сессии.
  const sessionScope =
    typeof sessionKey === 'string' && sessionKey
      ? cryptoZKF.createHash('sha256').update(sessionKey).digest('hex').slice(0, 16) +
        ':' /* DH2310D16-ZKF03 середина длинного ключа не теряется */
      : typeof sessionKey === 'number' && Number.isFinite(sessionKey)
        ? hashOf(String(sessionKey)) + ':'
        : '';
  // Неизвестный результат не выкидываем: рвёт серию, считается в вехе.
  if (!rows.length) return [];
  const last = rows[rows.length - 1];
  const lastKey =
    sessionScope +
    hashOf(
      last.id != null
        ? 'id:' + last.id
        : last.at
          ? 'at:' + last.at
          : 'v:' + [last.win, last.damage, last.frags, last.tank].join(','),
    );
  const prev = rows.slice(0, -1);
  const alerts = [];
  const prevMaxDmg = prev.reduce(
    (m, r) => (r.damage != null && (m == null || r.damage > m) ? r.damage : m),
    null,
  );
  // EH22-230: rekord po prevMax=0 to tez rekord (jak fragi).
  // EX05-230 (остаток JB07): история отрезана капом 10000 — рекорд по
  // хвосту не «рекорд сессии»: прежний максимум мог быть в отрезанной
  // части. Как milestone, рекордные алерты при truncated не объявляем.
  if (!truncated && last.damage != null && prevMaxDmg != null && last.damage > prevMaxDmg) {
    alerts.push({
      key: 'record-damage@' + lastKey + ':' + last.damage,
      type: 'record',
      priority: 90,
      title: 'Рекорд сессии по урону!',
      text:
        fmtInt(last.damage) +
        (last.tank ? ' на ' + last.tank : '') +
        ' (прежний максимум ' +
        fmtInt(prevMaxDmg) +
        ')',
      value: Math.round(last.damage),
    });
  }
  const prevMaxFrags = prev.reduce(
    (m, r) => (r.frags != null && (m == null || r.frags > m) ? r.frags : m),
    null,
  );
  if (
    !truncated &&
    last.frags != null &&
    prevMaxFrags != null &&
    last.frags > prevMaxFrags &&
    last.frags >= 3
  ) {
    alerts.push({
      key: 'record-frags@' + lastKey + ':' + last.frags,
      type: 'record',
      priority: 85,
      title: 'Рекорд сессии по фрагам!',
      text: Math.round(last.frags) + (last.tank ? ' на ' + last.tank : ''),
      value: Math.round(last.frags),
    });
  }
  let streak = 0;
  for (let i = rows.length - 1; i >= 0 && rows[i].win === true; i--) streak++;
  // EX05-230: серия во весь хвост при отрезанной истории — длина
  // неизвестна (могла начаться до капа), точное число не объявляем.
  if (streak >= 3 && !(truncated && streak >= rows.length)) {
    alerts.push({
      // Длина в ключе: рост 3->4 — новый алерт, дедуп его не съедает.
      key: 'winstreak@' + lastKey + ':' + streak,
      type: 'winstreak',
      priority: 70,
      title: 'Серия побед: ' + fmtInt(streak) + ' подряд!' /* DH0906D16-ZU08 sweep */,
      text: last.tank ? 'Последний бой — ' + last.tank : 'Форма держится',
      value: streak,
    });
  }
  const careerAvg = capped(safeGet(o, 'careerAvgDamage'), 30000);
  if (
    last.damage != null &&
    careerAvg != null &&
    careerAvg >= 10 /* DH2310D16-ZKF04 среднее ниже физического пола 10 — отсутствующее */ &&
    last.damage >= careerAvg * 1.5 &&
    !alerts.some((a) => a.type === 'record')
  ) {
    alerts.push({
      key: 'big-battle@' + lastKey + ':' + last.damage,
      type: 'big-battle',
      priority: 60,
      title: 'Сильный бой!',
      text:
        fmtInt(last.damage) +
        ' урона — на ' +
        Math.round((last.damage / careerAvg - 1) * 100) +
        '% выше среднего по карьере',
      value: Math.round(last.damage),
    });
  }
  // JB07-230: после капа скана rows.length — длина хвоста, не сессии:
  // milestone по ней спамил каждый бой и подписывал хвост сессией.
  if (!truncated && rows.length % 10 === 0) {
    const wins = rows.filter((r) => r.win === true).length;
    const known = rows.filter((r) => r.win != null).length;
    // GL15-230: неизвестный исход в знаменателе не прячем: 9W+? — не 100%.
    alerts.push({
      key: 'milestone@' + lastKey + ':' + rows.length,
      type: 'milestone',
      priority: 40,
      title:
        'Сессия: ' +
        fmtInt(rows.length) +
        ' ' +
        pluralBattlesR(rows.length) /* DH0906D16-ZU08 веха с разделителем */,
      text:
        known === rows.length
          ? // ПDH0346D16-UN06: десятые точным half-up с краевой
            // честностью: 199/200 — «99,5%», не «100%»; 1/1000 — «0,1%», не «0%».
            'Винрейт ' +
            (() => {
              let tenths = Number((2000n * BigInt(wins) + BigInt(known)) / (2n * BigInt(known)));
              if (wins < known && tenths >= 1000) tenths = 999;
              if (wins > 0 && tenths <= 0) tenths = 1;
              return (
                (tenths % 10 === 0
                  ? String(tenths / 10)
                  : (tenths / 10).toFixed(1).replace('.', ',')) + '%'
              );
            })()
          : known > 0
            ? 'Побед ' + fmtInt(wins) + ' из ' + fmtInt(known) + ' ' + pluralKnownBattlesR(known)
            : 'Исходы боёв неизвестны', // DH1109D16-ZBL06 веха без известных исходов не пишет «0 из 0»
      value: rows.length,
    });
  }
  return alerts.sort((a, b) => b.priority - a.priority);
}
// Новые алерты поверх уже показанных (seenKeys — массив ключей).
function freshAlerts(alerts, seenKeys) {
  // LB04: ключ нормализуется в строку: 1 и '1' — один алерт.
  // JB11b-230: ключ 0 — валидный ключ; объект-ключ — не ключ
  // (алерты генерируются со строковыми ключами, объект — битый импорт,
  // на стрим не попадает, а не дедуплицируется по JSON).
  const normKey = (key) => {
    if (typeof key === 'string') return key !== '' ? 's:' + key : null;
    if (typeof key === 'number' && Number.isFinite(key)) return 's:' + String(key);
    return null;
  };
  // EH26-230: seenKeys-string — один ключ; IJ08b-230: Set тоже seen.
  const seen = new Set();
  // LB03: бросающий итератор seen — пустой seen, не throw наружу.
  try {
    if (seenKeys instanceof Set)
      for (const k of seenKeys) {
        const nk = normKey(k);
        if (nk) seen.add(nk);
      }
    else if (Array.isArray(seenKeys))
      for (const k of seenKeys) {
        const nk = normKey(k);
        if (nk) seen.add(nk);
      }
    else if (typeof seenKeys === 'string' && seenKeys) seen.add('s:' + seenKeys);
    // ZDN03: одиночное число — тот же один ключ, что строка (ключ 0/1).
    else if (typeof seenKeys === 'number') {
      const nk = normKey(seenKeys);
      if (nk) seen.add(nk);
    }
  } catch (_e) {
    seen.clear();
  }
  // CT06-230: дубли внутри батча дедуплицируются; IJ04b: getter key.
  const out = [];
  // JB11-230: кап скана 10000; ключ 0 — ключ, объект-ключ — не ключ.
  if (Array.isArray(alerts))
    for (let i = 0; i < Math.min(alerts.length, 10000); i++) {
      const a = safeGet(alerts, i);
      const key = a && typeof a === 'object' ? safeGet(a, 'key') : null;
      const nk = normKey(key);
      if (!nk || seen.has(nk)) continue;
      seen.add(nk);
      out.push(a);
    }
  return out;
}

// JB19-230: экспорты заморожены, как ipc-модули.
module.exports = Object.freeze({
  resultConflict,
  battleIdKey,
  streamAlerts,
  freshAlerts,
});
