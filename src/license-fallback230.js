'use strict';
// П28JQ (ПDA1226D15-KB01/KB02/KB04): бюджет локального fallback на
// отпечаток ПК, а не на ключ. Раньше якорь grace жил только в
// licenseTombstone одного ключа: ротация самодельных legacy-ключей
// офлайн давала каждый раз свежие 14 дней Pro. Здесь чистые функции:
// якорь первого локального fallback этого ПК (2 из 3 компонентов,
// как привязка HWID) наследуется любым следующим legacy-ключом.
// Бюджет снимает только подтверждение сервера (активация/импорт
// токена/подтверждённая отвязка) — см. main.js. Только SHA-256 хэши
// компонентов, сырых серийников здесь нет.
// П28LI28 (LL05/LL08): якорь и прежний срок судятся единым строгим
// разбором ядра (оба модуля уже в build.files), не своим Date.parse.
const { parseServerTsMs } = require('./server-license-core.js');
const Fingerprint = require('./fingerprint.js'); /* DH1804D16-ZGE02 канон заглушек, модуль уже в build.files */
const GRACE_MS = 14 * 24 * 3600000;
const SKEW_MS = 12 * 3600000;

function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
function isHash(v) {
  return typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v);
}
function cleanComponents(c) {
  if (!c || typeof c !== 'object') return null;
  const out = {};
  for (const n of ['board', 'disk', 'uuid']) {
    const v = safeGet(c, n);
    // DH1804D16-ZGE02: хэш заглушки — не якорь бюджета офлайн-льготы.
    out[n] = isHash(v) && !Fingerprint.isPlaceholderHash(n, v) ? v.toLowerCase() : null;
  }
  const alt = safeGet(c, 'diskAlt');
  if (Array.isArray(alt)) {
    const clean = [];
    const altLenRaw = safeGet(alt, 'length');
    const altLen =
      Number.isSafeInteger(altLenRaw) && altLenRaw > 0
        ? Math.min(altLenRaw, 1024)
        : 0; /* DH2306D16-ZKE04 скан diskAlt ограничен 1024, как safeComponents */
    for (let i = 0; i < altLen && clean.length < 8; i++) {
      const h = safeGet(alt, i);
      if (isHash(h) && !Fingerprint.isPlaceholderHash('disk', h)) {
        const low = h.toLowerCase();
        if (!clean.includes(low)) clean.push(low);
      }
    } /* DH2306D16-ZKE04 */
    if (clean.length >= 1) out.diskAlt = clean;
  }
  // DH1804D16-ZGE02: якорь — только >=2 настоящих ядер (board+diskAlt
  // без primary тоже два ядра, как matchFingerprints).
  return Fingerprint.realCoreCount(out) >= 2 ? out : null;
}
function diskSet(c) {
  const s = new Set();
  if (c.disk) s.add(c.disk);
  if (Array.isArray(c.diskAlt))
    for (const h of c.diskAlt.slice(0, 8))
      s.add(h); /* DH2306D16-ZKE04 cleanComponents уже капит 8 */
  return s;
}
// Сколько ядерных компонентов совпало (disk считается и по diskAlt).
// П28MH28 (MH01): один уникальный хэш в двух слотах голосует один раз,
// как в matchFingerprints/tokenMatchesPc: board=uuid=H — одно
// совпадение, бюджет чужого ПК по одному хэшу не наследуется.
function coreMatchCount(a, b) {
  const ca = cleanComponents(a);
  const cb = cleanComponents(b);
  if (!ca || !cb) return 0;
  const matched = new Set();
  if (ca.board && ca.board === cb.board) matched.add(ca.board);
  if (ca.uuid && ca.uuid === cb.uuid) matched.add(ca.uuid);
  const da = diskSet(ca);
  for (const h of diskSet(cb)) {
    if (da.has(h) && !matched.has(h)) {
      matched.add(h);
      break;
    }
  }
  return matched.size;
}
function parseAnchorMs(v, nowMs) {
  // П28LI28 (LL05): наивное время, локальная дата и перекат 24:00 —
  // не якорь; epoch-секунды/числовая строка — тот же момент, что мс.
  const ms = parseServerTsMs(v);
  if (!Number.isFinite(ms)) return null;
  if (ms < Date.UTC(2020, 0, 1) || ms > nowMs + SKEW_MS) return null;
  return ms;
}
// Якорь бюджета для этого ПК или null (чужой ПК/битая запись — нет якоря,
// но и свежей льготы битая запись не обещает: вызывающий пишет бюджет
// заново от текущей активации).
const ROLLBACK_HORIZON_MS = 366 * 24 * 3600000; // П30UX01 откат часов в пределах года — не яд
function rawBudgetAnchorMs(budget, components) {
  if (!budget || typeof budget !== 'object') return null;
  if (coreMatchCount(safeGet(budget, 'components'), components) < 2) return null;
  const ms = parseServerTsMs(safeGet(budget, 'firstActivatedAt'));
  return Number.isFinite(ms) && ms >= 1577836800000 && ms <= 4102444800000 ? ms : null; // 2020..2100
}
function budgetAnchorMs(budget, components, nowMs) {
  const nowParsedB = parseServerTsMs(nowMs); // ПDH0024D16-SG05 класс nowMs
  const now = Number.isFinite(nowParsedB) ? nowParsedB : Date.now();
  const raw = rawBudgetAnchorMs(budget, components);
  // П30UX01: якорь «из будущего» в горизонте отката возвращается как
  // есть — вызывающий обязан не давать свежую льготу, а не считать
  // бюджет отсутствующим; далёкое будущее — отравленная запись.
  return raw !== null && raw <= now + ROLLBACK_HORIZON_MS ? raw : null;
}
// Слияние: тот же ПК — самый ранний якорь побеждает (ротация ключей и
// деактивация без сервера бюджет не двигают); другой ПК — новая запись.
function mergeBudget(existing, components, firstActivatedAtMs, nowMs) {
  const nowParsedM = parseServerTsMs(nowMs); // ПDH0024D16-SG05 класс nowMs
  const now = Number.isFinite(nowParsedM) ? nowParsedM : Date.now();
  const clean = cleanComponents(components);
  if (!clean) return existing && typeof existing === 'object' ? existing : null;
  const own = parseAnchorMs(firstActivatedAtMs, now);
  const prev = budgetAnchorMs(existing, clean, now);
  // П30UX01: при откате часов прежний якорь из будущего побеждает
  // откаченный own — самый ранний по календарю здесь ложь часов.
  const anchor = prev !== null && (prev > now + SKEW_MS || own === null || prev < own) ? prev : own;
  if (anchor === null) return existing && typeof existing === 'object' ? existing : null;
  return { components: clean, firstActivatedAt: new Date(anchor).toISOString() };
}
// KB04: фактический остаток офлайн-grace от якоря, а не потолок
// «до 14 дней» при наследованном якоре возрастом 13,9 дня.
function graceRemainingText(anchorMs, nowMs) {
  // П29QS29: якорь и now секундами/строкой/ISO — тот же момент, что мс.
  const nowParsed = parseServerTsMs(nowMs);
  const now = Number.isFinite(nowParsed) ? nowParsed : Date.now();
  const anchorParsed = parseServerTsMs(anchorMs);
  // ПDH0024D16-SG07: битый/абсурдный якорь — честный «остаток
  // неизвестен», потолок льготы не выдаётся за обещание остатка.
  if (!Number.isFinite(anchorParsed) || anchorParsed < Date.UTC(2020, 0, 1) || anchorParsed > now)
    return 'без подтверждения сервера остаток неизвестен'; /* DH1839D16-ZGQ06 будущий якорь сам льготы не даёт (offlineGraceAllowsLocalBinding) и остаток не обещает */
  anchorMs = anchorParsed;
  // Остаток в тексте капится GRACE_MS — не сверх потолка льготы.
  const left = Math.min(anchorMs + GRACE_MS - now, GRACE_MS);
  if (left <= 0) return 'без подтверждения сервера срок уже исчерпан';
  // 232: подпись не обещает больше фактического остатка — округление
  // вниз, меньше часа называется честно, не «примерно 1 ч.».
  const hours = Math.floor(left / 3600000);
  if (hours < 1) return 'без подтверждения сервера осталось меньше часа';
  // П28OK28 (OK06): сутки и больше — днями, как formatDaysLeft триала;
  // ровно 24 ч. остатка — «1 дн.», а не «24 ч.».
  if (hours < 24) return 'без подтверждения сервера осталось примерно ' + hours + ' ч.';
  return 'без подтверждения сервера осталось примерно ' + Math.floor(left / 86400000) + ' дн.';
}
// KB02: результат импорта называет срок токена копии и потерю
// сохранённого ключа; токен короче прежнего доступа — явное
// предупреждение, а не тихая замена бессрочного ключа копией на часы.
function importResultText(tokenExpiresAt, prev) {
  const expParsed = parseServerTsMs(tokenExpiresAt); // П28LI28 (LL08)
  const expMs =
    Number.isFinite(expParsed) &&
    expParsed >= Date.UTC(2020, 0, 1) &&
    expParsed <= Date.UTC(2100, 0, 1)
      ? expParsed
      : null; // ПDH1646D16-ZFH02 диапазон срока как cleanExpiresAt
  const expText = expMs
    ? new Date(expMs).toLocaleDateString('ru-RU') +
      ' в ' +
      new Date(expMs).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : null; // ПDH1646D16-ZFH01 время, как экспорт копии
  let text =
    'Лицензия восстановлена из резервной копии' +
    (expText ? ': доступ действует до ' + expText + ' (срок офлайн-токена копии)' : '') +
    '. Серверная проверка и отвязка для импортированной лицензии без ключа недоступны.';
  const hadKey =
    safeGet(prev, 'hadKey') === true; /* DH2306D16-ZKE02 строковый bool не факт замены */
  if (hadKey) {
    text +=
      safeGet(prev, 'hadImported') === true /* DH2306D16-ZKE02 */
        ? ' Прежняя импортированная лицензия заменена этой копией.'
        : ' Сохранённый на этом ПК ключ заменён копией и больше не хранится —' +
          ' если письмо с ключом потеряно, напишите продавцу.';
    const prevExpRaw = safeGet(prev, 'expiresAt'); /* DH2306D16-ZKE03 геттер prev */
    // П28LI28 (LL08): прежний срок ISO-строкой/секундами — тот же
    // момент, что числом; предупреждение не теряется по формату.
    const prevExp = parseServerTsMs(prevExpRaw);
    const prevPerpetual = prevExpRaw === null || prevExpRaw === undefined;
    // П28NK28 (NK02) + П28OK28 (OK05): прежний срок битый — не дата,
    // 0/отрицательный или до 2020 (поле есть, значение мусор): не
    // бессрочный и не длиннее, но замена ключа копией не тихая.
    const prevBroken =
      !prevPerpetual &&
      (!Number.isFinite(prevExp) ||
        prevExp < Date.UTC(2020, 0, 1) ||
        prevExp > Date.UTC(2100, 0, 1)); // ПDH1646D16-ZFH02
    if (expMs && prevBroken) {
      text +=
        ' Внимание: срок прежнего доступа не удалось прочитать, а копия действует только до ' +
        expText +
        ' — после этой даты полный доступ закончится без онлайн-активации ключа.';
    } else if (expMs && (prevPerpetual || (Number.isFinite(prevExp) && prevExp > expMs))) {
      text +=
        ' Внимание: срок токена копии короче прежнего доступа — после ' +
        expText +
        ' полный доступ закончится без онлайн-активации ключа.';
    }
  }
  return text;
}
module.exports = {
  GRACE_MS,
  cleanComponents,
  coreMatchCount,
  budgetAnchorMs,
  mergeBudget,
  graceRemainingText,
  importResultText,
};
