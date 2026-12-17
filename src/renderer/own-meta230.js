// Blitz Stats 2.3.0, ADD-H4: мета по СВОИМ боям, не чужая.
// Каждая цифра несёт n (число боёв выборки) и источник; при малой
// выборке честное «—» вместо процента. Чистый модуль без DOM.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OwnMeta230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  var MIN_N = 30; // меньше 30 боёв — процент не показываем
  var SOURCE = 'свои бои, официальная статистика аккаунта';

  // DH1609-JZ02: строгие типы как в соседних модулях — бои/победы
  // только целые числа (не строка «100», не true, не 100,5), средний
  // урон только число в физическом капе 20000 за бой.
  function intOrNull(v, max) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : null;
  }
  function dmgOrNull(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20000 ? v : null;
  }
  function pctOrNull(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
  }
  // П28ON28DH-ON01 класс HZ28: бросающий getter строки/опций — поле
  // неизвестно (строка dropped), а не throw всего расчёта.
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  }
  // П28KX28-LA01 класс KD07: готовый винрейт возможен при целых
  // победах с точностью своей записи, иначе null (как readyWrJS).
  function readyWr230(v, battles) {
    if (pctOrNull(v) == null || !Number.isInteger(battles) || battles <= 0 || battles > 1e6)
      return null;
    var w = Math.min(battles, Math.max(0, Math.round((v * battles) / 100)));
    var decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(v));
    var dec = decM230
      ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0))
      : 10; /* DH1926D16-ZHL02 */
    return Math.abs(v - (100 * w) / battles) <= 0.5 * 10 ** -dec + 1e-9 ? v : null;
  }
  // DH1609-JZ03: 49 и «049» — один танк (канонизация как FE05).
  function tankKey(r) {
    var found = [];
    for (var k of ['tankId', 'tank_id', 'id']) {
      /* DH1419D16-ZDW02 битая форма не прячет валидную, конфликт форм — карантин */
      var id = safeGet(r, k);
      if (Number.isSafeInteger(id) && id > 0) found.push(id);
      else if (typeof id === 'string' && /^\d+$/.test(id.trim())) {
        var n = Number(id.trim());
        if (Number.isSafeInteger(n) && n > 0) found.push(n);
      }
    }
    var uniq = [...new Set(found)];
    return uniq.length > 1 ? 'conflict' : uniq.length === 1 ? 'id:' + uniq[0] : null;
  }
  // DH1734-LX04: тип канонизируется до группировки — регистр и
  // известные алиасы классов не двоят группу одного класса.
  function canonType(v) {
    if (typeof v !== 'string' || !v.trim()) return null;
    var k = v
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '');
    var alias = {
      heavytank: 'heavy',
      mediumtank: 'medium',
      lighttank: 'light',
      tankdestroyer: 'atspg',
      atspg: 'atspg',
      spg: 'spg',
    };
    // П25BN-NR03: только собственные ключи алиасов — 'constructor' строка, не функция.
    return Object.hasOwn(alias, k) ? alias[k] : k;
  }
  function normRow(r) {
    var battles = intOrNull(safeGet(r, 'battles'), 1000000);
    if (!battles) return null;
    var wins = intOrNull(safeGet(r, 'wins'), 1000000);
    var tier = intOrNull(safeGet(r, 'tier'), 11);
    var key = tankKey(r);
    if (key === 'conflict') return null; // DH1419D16-ZDW02 бои не приписываются угаданному танку
    var name = safeGet(r, 'name');
    var nation = safeGet(r, 'nation');
    return {
      key: key,
      tankId: key ? Number(key.slice(3)) : null,
      name: typeof name === 'string' && name.trim() ? name.trim() : null,
      tier: tier != null && tier >= 1 ? tier : null,
      type: canonType(safeGet(r, 'type')),
      nation: typeof nation === 'string' && nation.trim() ? nation.trim().toLowerCase() : null,
      battles: battles,
      // Победы больше боёв невозможны: неизвестны, а не процент >100.
      wins: wins != null && wins <= battles ? wins : null,
      avgDamage: dmgOrNull(safeGet(r, 'avgDamage')),
      winrate: pctOrNull(safeGet(r, 'winrate')),
    };
  }
  // rows: [{name,tier,type,battles,wins,avgDamage}] — свои танки аккаунта.
  function ownMeta(rows, opts) {
    var byTank = new Map();
    var anon = 0;
    // ПDH0949-YB07: битые/вне капа строки считаются, а не исчезают молча.
    var dropped = 0;
    (Array.isArray(rows) ? rows : []).forEach((r) => {
      if (!r || typeof r !== 'object') {
        dropped++;
        return;
      }
      var row = normRow(r);
      if (!row) {
        dropped++;
        return;
      }
      // DH1609-JZ03: дубль танка — одна строка (с большим числом
      // боёв), выборка и топ не удваиваются. Отсутствующие поля
      // дополняются дублем только при равном числе боёв: числитель
      // чужого знаменателя фактом не становится.
      // DH1734-LX03: аноним без id ключуется нормализованным именем+
      // уровнем+типом+нацией — точный дубль не удваивает выборку;
      // без имени различить строки нельзя, каждая своя.
      var k =
        row.key ||
        (row.name
          ? 'anon:' +
            row.name.trim().replace(/\s+/g, ' ').toLowerCase() +
            '|' +
            (row.tier == null ? '' : row.tier) +
            '|' +
            (row.type || '') +
            '|' +
            (row.nation || '')
          : 'row:' + anon++);
      var prev = byTank.get(k);
      if (!prev) {
        byTank.set(k, row);
        return;
      }
      var main = row.battles > prev.battles ? row : prev;
      var extra = main === row ? prev : row;
      var merged = Object.assign({}, main);
      if (extra.battles === main.battles) {
        // П28ON28DH-ON02 класс KM01: конфликт равных боёв — цифра
        // неизвестна (null) в любом порядке входа, не первая строка;
        // конфликт помечается, третий дубль его не «чинит».
        for (var f of ['name', 'tier', 'type', 'nation', 'wins', 'avgDamage', 'winrate']) {
          if (prev[f + 'Conflict'] || row[f + 'Conflict']) {
            merged[f] = null;
            merged[f + 'Conflict'] = true;
          } else if (main[f] == null) merged[f] = extra[f];
          else if (extra[f] != null && extra[f] !== main[f]) {
            merged[f] = null;
            merged[f + 'Conflict'] = true;
          }
        }
        if (merged.winsConflict) {
          merged.winrate = null;
          merged.winrateConflict = true;
        }
      } else {
        if (!merged.name) merged.name = extra.name;
        if (merged.tier == null) merged.tier = extra.tier;
        if (!merged.type) merged.type = extra.type;
      }
      byTank.set(k, merged);
    });
    var list = [...byTank.values()];
    var total = list.reduce((s, r) => s + r.battles, 0);
    if (!total)
      return {
        ok: false,
        n: 0,
        source: SOURCE,
        reason: 'нет своих боёв в данных',
        topTanks: [],
        topTanksTotal: 0,
        topTanksTruncated: false,
        byTier: [],
        byTierTruncated: false,
        byTierRest: { groups: 0, n: 0 },
        byType: [],
        byTypeTruncated: false,
        byTypeRest: { groups: 0, n: 0 },
        truncated: false,
        dropped: dropped,
        droppedRows: dropped,
        scopeLabel: 'знаменатель карьеры неизвестен — доля не показывается',
      };
    // ПAL-CV06: знаменатель доли — все обычные бои карьеры, а не сумма
    // переданной выборки (топ-6 давал завышенную долю). Без известного
    // знаменателя доля честно null («—»), а не цифра от выборки.
    var denomIn = intOrNull(safeGet(opts, 'totalBattles'), 10000000);
    var denom = denomIn && denomIn >= total ? denomIn : null;
    // FP04-230: доля без предокругления — pct рендера сам честен на краях
    // (40/100000 не превращается в ровно 0 до печати).
    var share = (n) => (denom ? (n / denom) * 100 : null);
    function group(keyFn, labelFn, unknownLabel) {
      var by = Object.create(null); // П25BN-NR03: '__proto__'/'constructor' — обычные ключи групп
      list.forEach((r) => {
        var k = keyFn(r);
        // ПDH0949-YB06: бои без уровня/класса — названная группа
        // «без уровня»/«без класса», суммы сходятся с n.
        if (k == null || k === '') k = '__unknown__';
        var g = by[k];
        if (!g)
          g = by[k] = {
            key: k,
            label: k === '__unknown__' ? unknownLabel : labelFn(k),
            battles: 0,
            wins: 0,
            winsKnown: true,
            dmg: 0,
            dmgKnown: true,
          };
        g.battles += r.battles;
        // DH1609-JZ01: отсутствующие победы/урон — не ноль вклада при
        // боях в знаменателе, а неизвестная цифра группы («—»).
        if (r.wins == null) g.winsKnown = false;
        else g.wins += r.wins;
        if (r.avgDamage == null) g.dmgKnown = false;
        else g.dmg += r.avgDamage * r.battles;
      });
      return (
        Object.keys(by)
          .map((k) => {
            var g = by[k];
            var enough = g.battles >= MIN_N;
            return {
              key: g.key,
              label: g.label,
              n: g.battles,
              sharePct: share(g.battles),
              winrate: enough && g.winsKnown ? (g.wins / g.battles) * 100 : null, // FP04-230: без предокругления (29999/30000 не ровно 100)
              avgDamage: enough && g.dmgKnown ? Math.round(g.dmg / g.battles) : null,
              source: SOURCE,
            };
          })
          // DH1609-JZ03: ничья по боям — детерминированный тай-брейк по
          // ключу, срез до пяти не зависит от порядка входа.
          .sort(
            (a, b) =>
              b.n - a.n ||
              String(a.key).localeCompare(String(b.key), 'ru', {
                numeric: true,
              }) /* П28LA28-LG06 уровни 2 раньше 10 */,
          )
      );
    }
    // DH1734-LX01: винрейт топа выводится из wins/battles при известных
    // победах (как группа); готовый winrate — только фолбэк при
    // неизвестных победах, противоречие счётчикам не печатается.
    var rowWinrate = (r) =>
      r.wins != null ? (r.wins / r.battles) * 100 : readyWr230(r.winrate, r.battles); // П28KX28-LA01
    var top = list
      .slice()
      .sort(
        (a, b) =>
          b.battles - a.battles ||
          (a.tankId ?? 1e18) - (b.tankId ?? 1e18) ||
          String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true }),
      )
      .slice(0, 5)
      .map((r) => ({
        name: r.name || 'Танк ' + (r.tankId != null ? r.tankId : '—'),
        n: r.battles,
        sharePct: share(r.battles),
        winrate: r.battles >= MIN_N ? rowWinrate(r) : null,
        source: SOURCE,
      }));
    // DH1734-LX02: срез групп до пяти честно помечен — флаг усечения
    // и остаток (число групп и боёв), суммы сходятся с n.
    var tierAll = group(
      (r) => (r.tier != null ? String(r.tier) : null),
      (k) => k + ' ур.',
      'без уровня',
    );
    var typeAll = group(
      (r) => r.type,
      (k) => k,
      'без класса',
    );
    var restOf = (all) => ({
      groups: Math.max(0, all.length - 5),
      n: all.slice(5).reduce((s, g) => s + g.n, 0),
    });
    return {
      ok: true,
      n: total,
      totalBattles: denom,
      // ПDH0949-YB03: без знаменателя подпись вызывающего не побеждает
      // честную — доля не показывается, и шапка обязана это называть.
      scopeLabel: !denom
        ? 'знаменатель карьеры неизвестен — доля не показывается'
        : typeof safeGet(opts, 'scopeLabel') === 'string' && safeGet(opts, 'scopeLabel')
          ? safeGet(opts, 'scopeLabel')
          : 'доля от всех обычных боёв карьеры',
      dropped: dropped,
      droppedRows: dropped,
      source: SOURCE,
      minN: MIN_N,
      topTanks: top,
      topTanksTotal: list.length, // П26EL-VC09 топ-5 с итогом
      topTanksTruncated: list.length > top.length,
      byTier: tierAll.slice(0, 5),
      byTierTruncated: tierAll.length > 5,
      byTierRest: restOf(tierAll),
      byType: typeAll.slice(0, 5),
      byTypeTruncated: typeAll.length > 5,
      byTypeRest: restOf(typeAll),
      truncated: tierAll.length > 5 || typeAll.length > 5 || list.length > top.length,
    };
  }
  return { ownMeta: ownMeta, MIN_N: MIN_N, SOURCE: SOURCE };
});
