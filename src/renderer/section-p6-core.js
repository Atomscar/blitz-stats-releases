// section-p6-core.js — 2.3.0, распил renderer/section-p6.js (813
// строк) ради ratchet ≤600: общие строгие хелперы и чистые модели
// №119 сравнение/топ танков, №120 календарь, №121 recap вынесены
// дословно, без изменения поведения. UMD как родитель: в браузере
// грузится ПЕРЕД section-p6.js (root.SectionP6Core), в Node
// родитель требует его сам и реэкспортирует прежний API SectionP6
// (===); safeStr/num/intNum/capInt/trunc/strOr — внутренние для
// пары модулей, в публичный API не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SectionP6Core = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function scrubShareSecret230(v) {
    return String(v == null ? '' : v)
      .replace(
        /(?:[\u00ad\u061c\u061d\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|[\ufe00-\ufe0f])/g,
        '',
      )
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      )
      .replace(
        /(?<![\p{L}\d_-])((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|код(?:\s+активации)?|токен|секрет|пароль|api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code)["']?\s*(?:[:=]|->|=>|\s+(?:is|это)\s+|\s+))(?!(?:required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|не|нет|требуется|скрыто)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
        '$1[скрыто]',
      );
  } /* DH2229D16-ZJV02 секрет в нике/танке не едет в compare/recap */
  // HD17-230: бросающий toString не роняет SVG; control/bidi вырезаются.
  function safeStr(v) {
    try {
      return scrubShareSecret230(String(v == null ? '' : v)).replace(
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
        '',
      );
    } catch (_e) {
      return '';
    }
  }
  function esc(v) {
    return safeStr(v)
      .replace(
        /(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */,
        '',
      ) // П25CM-PR08
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : '')) // ПDH2354D15-RZ02
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;'); // П28JF класс
  }
  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  }
  // ПBB-230: счётчики (бои/победы/тоталы) целые; 100,6 боя не бывает.
  function intNum(v) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
  }
  // QC1732: кап WN8 0..20000, как формула; отрицательных нет.
  function wn8Num(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20000 ? v : null;
  }
  // EW20-230: kapy per-boj.
  const capNum = (v, max) => (num(v) != null && v <= max ? v : null);
  const capInt = (v, max) => (intNum(v) != null && v <= max ? v : null);
  // FE05: '049' и 49 — один танк: числовая строка нормализуется в int.
  const idOrNull = (v) => {
    if (Number.isSafeInteger(v) && v > 0) return v;
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
      const n = Number(v.trim());
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
    // П26DN-SI02: нечисловая строка — не id: вычитание в тай-брейке
    // давало NaN, и порядок равных строк зависел от входа.
    return null;
  };
  // Обрезка по кодовым точкам: slice по code units оставлял
  // одинокий high surrogate на конце имени с эмодзи.
  function trunc(v, n) {
    return [...safeStr(v)].slice(0, n).join('');
  }
  const strOr = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback); // HD10
  function pctOf(part, whole) {
    const p = intNum(part);
    const w = intNum(whole);
    if (p == null || !w || p > w) return null;
    const v = Number((20000n * BigInt(p) + BigInt(w)) / (2n * BigInt(w))) / 100; // ПDH0346D16-UN01
    return p < w && v >= 100 ? 99.99 : p > 0 && v <= 0 ? 0.01 : v; // П25BY-OB04 края FP04
  }
  // П23AB-BR05: локаль UI из <html lang> (index ставит при смене языка);
  // в Node/тестах document нет — прежний ru-RU, поведение не меняется.
  function uiLoc() {
    const l = String(
      (typeof document !== 'undefined' &&
        document.documentElement &&
        document.documentElement.lang) ||
        'ru',
    )
      .trim()
      .toLowerCase()
      .split(/[-_]/)[0]; // ZDF01 канон BCP47
    return l.indexOf('en') === 0
      ? 'en-US'
      : l.indexOf('uk') === 0 || l.indexOf('ua') === 0
        ? 'uk-UA'
        : 'ru-RU';
  }
  function decSep() {
    return uiLoc() === 'en-US' ? '.' : ',';
  }
  function fmtInt(v) {
    const n = num(v);
    if (n == null || n < 0.5) return n == null ? '—' : n > 0 ? '<1' : '0'; // П28OQ28-OQ04
    const r = Math.round(n); // П23J-AZ: огромное — «—», не выдуманный счётчик
    return r > Number.MAX_SAFE_INTEGER ? '—' : (r === 0 ? 0 : r).toLocaleString(uiLoc());
  }
  function fmtPct(v) {
    const n = num(v);
    if (n == null || n > 100) return '—';
    let t = (() => {
      const m = /^(\d+)(?:\.(\d+))?$/.exec(String(n));
      if (!m) return n.toFixed(2);
      const frac = (m[2] || '') + '000';
      let cents = Number(m[1]) * 100 + Number(frac.slice(0, 2));
      if (frac[2] >= '5') cents += 1;
      return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
    })(); // П27FA-VQ05: десятичное half-up, как графики UR05; края не врут
    if (n < 100 && t === '100.00') t = '99.99';
    if (n > 0 && t === '0.00') t = '<0.01'; // П26DJ-RY04
    return t.replace('.', decSep()) + '%';
  }
  // ---------- №119: сравнение игроков ----------
  function careerSide(c, nickname) {
    const x = c || {};
    const battles = capInt(x.regularBattles, 1000000);
    const winsRawZFO = capInt(x.wins, 1000000);
    const lossesZFO = capInt(x.losses, 1000000);
    const drawsZFO = capInt(x.draws, 1000000);
    const outcomeBadZFO =
      battles != null &&
      winsRawZFO != null &&
      ((lossesZFO != null && winsRawZFO + lossesZFO > battles) ||
        (drawsZFO != null && winsRawZFO + drawsZFO > battles) ||
        (lossesZFO != null &&
          drawsZFO != null &&
          winsRawZFO + lossesZFO + drawsZFO >
            battles)); /* DH1706D16-ZFO06 исходы сверх боёв — карантин */
    const wins = outcomeBadZFO ? null : winsRawZFO;
    return {
      // ПЛОК2-230: обрезка ника по кодовым точкам (lone surrogate).
      nickname: trunc(strOr(nickname, strOr(x.nickname, 'Игрок')), 32),
      battles: battles,
      wins: wins != null && battles != null && wins <= battles ? wins : null,
      winrate: outcomeBadZFO ? null : pctOf(x.wins, battles) /* DH1706D16-ZFO06 */,
      avgDamage: // HD05-230: 0 урона за бои — факт, не «—»
        battles &&
        capInt(x.damageDealt, Math.max(20000 * battles, 50000)) /* DH1326D16-ZDI02 */ != null
          ? Math.round(x.damageDealt / battles)
          : null,
      // П27GO-WU06: точные средние для дельты/победителя; округление
      // выше — только для печати значения.
      avgDamageExact:
        battles &&
        capInt(x.damageDealt, Math.max(20000 * battles, 50000)) /* DH1326D16-ZDI02 */ != null
          ? x.damageDealt / battles
          : null,
      wn8: wn8Num(x.wn8),
      // П26DZ-TQ07: покрытие WN8 валидируется, мусор — неизвестно.
      wn8Coverage: (() => {
        const c = x.wn8Coverage && typeof x.wn8Coverage === 'object' ? x.wn8Coverage : null;
        if (!c) return null;
        const cov = capInt(c.coverageBattles, 1000000);
        const tot = capInt(c.totalBattles, 1000000);
        const pct =
          typeof c.coveragePct === 'number' &&
          Number.isFinite(c.coveragePct) &&
          c.coveragePct >= 0 &&
          c.coveragePct <= 100
            ? c.coveragePct
            : null;
        // П27GO-WU01: заявленный процент сверяется со счётчиками
        // (производитель округляет до десятой с краевыми 99,9/0,1 —
        // допуск 0,11); несогласованное покрытие — неизвестно, а
        // хранится пересчитанный процент с одним знаком (WU05).
        if (
          cov == null ||
          tot == null ||
          tot <= 0 ||
          cov > tot ||
          pct == null ||
          !(battles > 0) ||
          tot > battles
        )
          return null; /* DH1144D16-ZBZ03 покрытие сверх боёв карьеры — противоречие */
        const exactPct = (100 * cov) / tot;
        if (Math.abs(pct - exactPct) > 0.11) return null;
        let normPct = Math.round(exactPct * 10) / 10;
        if (cov < tot && normPct >= 100) normPct = 99.9;
        if (cov > 0 && normPct <= 0) normPct = 0.1;
        return { coverageBattles: cov, totalBattles: tot, coveragePct: normPct };
      })(),
      survival: pctOf(x.survived, battles),
      // HD14-230: выстрелы ограничены боями (<=1000/бой), 1e12 — мусор.
      // ПLZ2-230: 0/неизвестные бои — точность не факт, как винрейт.
      accuracy: battles && capInt(x.shots, 1000 * battles) != null ? pctOf(x.hits, x.shots) : null,
      // П23BF-FB01: знаменатель точности — выстрелы; выборка для winner.
      shots:
        battles && capInt(x.shots, 1000 * battles) != null && pctOf(x.hits, x.shots) != null
          ? x.shots
          : null,
      avgXp: battles && capInt(x.xp, 10000 * battles) != null ? Math.round(x.xp / battles) : null,
      avgXpExact: battles && capInt(x.xp, 10000 * battles) != null ? x.xp / battles : null, // П27GO-WU06
    };
  }
  const COMPARE_ROWS = [
    ['winrate', 'Винрейт', 'pct'],
    ['battles', 'Бои', 'int'],
    ['wins', 'Победы', 'int'],
    ['avgDamage', 'Средний урон', 'int'],
    ['wn8', 'WN8', 'int'],
    ['survival', 'Выживаемость', 'pct'],
    ['accuracy', 'Точность', 'pct'],
    ['avgXp', 'Средний опыт', 'int'],
  ];
  function compareModel(me, opp, meNick, oppNick) {
    const a = careerSide(me, meNick);
    const b = careerSide(opp, oppNick);
    const rows = COMPARE_ROWS.map((r) => {
      const va = a[r[0]];
      const vb = b[r[0]];
      const both = va != null && vb != null;
      // П27GO-WU06: дельта и победитель средних — от точных средних,
      // не от округлённых для печати (1000,6 против 1000,4 — дельта
      // 0,2, не +1).
      const exactOf = (side, v) =>
        (r[0] === 'avgDamage' || r[0] === 'avgXp') && side[r[0] + 'Exact'] != null
          ? side[r[0] + 'Exact']
          : v;
      const ea = exactOf(a, va);
      const eb = exactOf(b, vb);
      return {
        key: r[0],
        label: r[1],
        kind: r[2],
        me: va,
        opp: vb,
        delta: both
          ? (Math.sign(ea - eb) * Math.round(Math.abs(ea - eb) * 100)) / 100
          : null /* половина от нуля */,
        // DH2304-AP10: победы при разном числе боёв — справочная строка.
        // DH0929-DR01: winner только при достаточной выборке обеих сторон
        // (как сравнение танков): 1 бой 100% не бьёт 39071 бой.
        winner:
          !both ||
          ea === eb ||
          // П29RK29-RK06 (остаток WU06): равные печатаемые целые и дельта,
          // округляющаяся в ничто, — видимая ничья без ✓ по невидимой дроби.
          (r[2] === 'int' && Math.round(va) === Math.round(vb) && Math.sign(ea - eb) * Math.round(Math.abs(ea - eb)) === 0) ||
          r[0] === 'battles' ||
          (r[0] === 'wins' && a.battles !== b.battles) ||
          // П23BF-FB01: точность — winner только при >=300 выстрелов с обеих
          // сторон (30 боёв при 10 выстрелах — не выборка точности).
          (r[0] === 'accuracy' && !(a.shots >= 300 && b.shots >= 300)) ||
          // П26DZ-TQ07: WN8-победитель только при покрытии обеих сторон.
          (r[0] === 'wn8' &&
            !(
              a.wn8Coverage &&
              b.wn8Coverage &&
              a.wn8Coverage.coverageBattles >= 30 &&
              b.wn8Coverage.coverageBattles >= 30 &&
              a.wn8Coverage.coveragePct >= 50 &&
              b.wn8Coverage.coveragePct >= 50
            )) ||
          !(a.battles >= 30 && b.battles >= 30)
            ? null
            : ea > eb
              ? 'me'
              : 'opp',
      };
    });
    return {
      me: a,
      opp: b,
      rows: rows,
      // DH0929-DR01: малая выборка названа честно, цифры показаны как есть.
      smallSample: !(a.battles >= 30 && b.battles >= 30),
      // DH1609-JZ05: неизвестные бои/выстрелы не называются «меньше
      // 30/300» — подпись не выдумывает причину подавления победителя.
      smallSampleNote:
        a.battles >= 30 && b.battles >= 30
          ? a.accuracy == null ||
            b.accuracy == null ||
            a.shots == null ||
            b.shots == null /* DH1144D16-ZBZ04 отсутствие точности названо, не молчание */
            ? 'Точность: число выстрелов одной из сторон неизвестно — лучшее значение по точности не объявляется.'
            : !(a.shots >= 300 && b.shots >= 300)
              ? 'Точность: мало выстрелов (меньше 300 у одной из сторон) — лучшее значение по точности не объявляется.'
              : ''
          : a.battles == null || b.battles == null
            ? 'Выборка не подтверждена: число боёв одной из сторон неизвестно — лучшее значение не объявляется.'
            : 'Малая выборка: меньше 30 боёв у одной из сторон — лучшее значение не объявляется.',
      wn8Note:
        a.wn8 == null || b.wn8 == null
          ? 'WN8 показан, только когда эталонные средние загружены и по танкам хватает данных; иначе честное «—».'
          : a.wn8Coverage && b.wn8Coverage
            ? 'WN8 — по эталонным средним; покрытие: вы ' +
              fmtInt(a.wn8Coverage.coverageBattles) + // П27GO-WU05 группировка тысяч
              ' из ' +
              fmtInt(a.wn8Coverage.totalBattles) +
              ' ' +
              (Math.abs(a.wn8Coverage.totalBattles) % 10 === 1 &&
              Math.abs(a.wn8Coverage.totalBattles) % 100 !== 11
                ? 'боя'
                : 'боёв') +
              ' (' +
              String(a.wn8Coverage.coveragePct).replace('.', decSep()) +
              '%), соперник ' +
              fmtInt(b.wn8Coverage.coverageBattles) +
              ' из ' +
              fmtInt(b.wn8Coverage.totalBattles) +
              ' ' +
              (Math.abs(b.wn8Coverage.totalBattles) % 10 === 1 &&
              Math.abs(b.wn8Coverage.totalBattles) % 100 !== 11
                ? 'боя'
                : 'боёв') +
              ' (' +
              String(b.wn8Coverage.coveragePct).replace('.', decSep()) +
              '%). Победитель по WN8 — только при покрытии от 30 боёв и 50% с обеих сторон.'
            : 'WN8 — по эталонным средним; покрытие одной из сторон неизвестно — лучшее значение по WN8 не объявляется.', // П26DZ-TQ07
    };
  }
  // П28JS-KD07: готовый винрейт возможен при целых победах с точностью
  // своей записи (99,999% при 100 боях невозможен), иначе null.
  function readyWrJS(v, battles) {
    if (capNum(v, 100) == null || !(capInt(battles, 1000000) > 0)) return null;
    const w = Math.min(battles, Math.max(0, Math.round((v * battles) / 100)));
    const decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(v));
    const dec = decM230
      ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0))
      : 10; /* DH1926D16-ZHL02 */
    const tol = 0.5 * 10 ** -dec + 1e-9;
    return Math.abs(v - (100 * w) / battles) <= tol || v === pctOf(w, battles) ? v : null;
  }
  function topTanksModel(rows, limit) {
    // ПCX3-230: дубль tankId — одна строка (с большим числом боёв).
    const byTank = new Map();
    const topConflictUU = new Set(); // ПDH0409D16-UU07 конфликтный дубль при равных боях — карантин целиком, как KM01
    for (const t of Array.isArray(rows) ? rows : []) {
      if (!t || !(capInt(t.battles, 1000000) > 0)) continue;
      const normId = idOrNull(t.tankId) ?? idOrNull(t.tank_id) ?? idOrNull(t.id); // П29PF29-PF09
      if (normId == null) continue; // П28JS-KD06: строка без валидного id — не танк топа
      const k = String(normId);
      if (topConflictUU.has(k)) continue;
      const prev = byTank.get(k);
      if (prev && t.battles === prev.battles) {
        const knownUU = (x) => [
          intNum(x.wins) != null && x.wins <= x.battles ? x.wins : null,
          pctOf(x.wins, x.battles) ?? readyWrJS(x.winrate, x.battles),
          capInt(
            x.damageTotal != null ? x.damageTotal : x.damage,
            Math.max(20000 * x.battles, 50000),
          ),
          capNum(x.avgDamage, Math.max(20000, 50000 / x.battles)),
          typeof x.name === 'string' && x.name.trim() ? x.name.trim().toLowerCase() : null,
        ];
        const kaUU = knownUU(prev);
        const kbUU = knownUU(t);
        const clashUU =
          [0, 2, 4].some((i) => kaUU[i] != null && kbUU[i] != null && kaUU[i] !== kbUU[i]) ||
          (kaUU[1] != null &&
            kbUU[1] != null &&
            Math.round(kaUU[1] * 100) !== Math.round(kbUU[1] * 100)) ||
          (kaUU[3] != null && kbUU[3] != null && Math.round(kaUU[3]) !== Math.round(kbUU[3])) ||
          (kaUU[2] != null &&
            kbUU[3] != null &&
            Math.round(kaUU[2] / t.battles) !== Math.round(kbUU[3])) ||
          (kbUU[2] != null &&
            kaUU[3] != null &&
            Math.round(kbUU[2] / t.battles) !== Math.round(kaUU[3]));
        if (clashUU) {
          byTank.delete(k);
          topConflictUU.add(k);
          continue;
        }
      }
      if (!prev) byTank.set(k, t);
      else {
        // HD09-230: дубль дополняет пустые поля основной строки
        // (имя/средний урон), а не теряется целиком.
        const main = t.battles > prev.battles ? t : prev;
        const extra = main === t ? prev : t;
        const merged = Object.assign({}, extra, main);
        if (!strOr(main.name, '')) merged.name = extra.name;
        // ПLZ1-230: числитель и знаменатель — одна строка: победы и
        // суммарный урон дубля не делятся на бои основной строки.
        // Средний урон (на бой) дополняется, если у основной он
        // отсутствует или невалиден по капу.
        merged.wins = main.wins;
        // DH1609-JZ10: победы основной строки невозможны/отсутствуют,
        // а у дубля валидны — винрейт дополняется долей дубля (не
        // числителем на чужой знаменатель), как имя и средний урон.
        // П28JS-KD07: готовый винрейт сверяется с боями своей строки;
        // доля дубля (JZ10) помечена и с чужими боями не сверяется.
        merged.winrateFromDupJS =
          pctOf(main.wins, main.battles) == null && pctOf(extra.wins, extra.battles) != null;
        merged.winrate = merged.winrateFromDupJS
          ? pctOf(extra.wins, extra.battles)
          : pctOf(main.wins, main.battles) == null
            ? readyWrJS(main.winrate, main.battles) != null
              ? main.winrate
              : readyWrJS(extra.winrate, extra.battles)
            : main.winrate;
        merged.damageTotal = main.damageTotal;
        merged.damage = main.damage;
        if (capNum(main.avgDamage, Math.max(20000, 50000 / main.battles)) == null) {
          // ПDH0409D16-UU06 пол капа 50000
          const extraDmg = extra.damageTotal != null ? extra.damageTotal : extra.damage;
          merged.avgDamage =
            capNum(extra.avgDamage, Math.max(20000, 50000 / extra.battles)) != null
              ? extra.avgDamage
              : capInt(extraDmg, Math.max(20000 * extra.battles, 50000)) != null
                ? extraDmg / extra.battles
                : extra.avgDamage;
        }
        byTank.set(k, merged);
      }
    }
    const list = [...byTank.values()]
      .map((t) => {
        // DH2349D16-ZKP10: сортировка по точной доле побед, не по
        // округлённому показу винрейта (60004/100000 выше 60001/100000).
        const wrExactZKP =
          pctOf(t.wins, t.battles) != null
            ? [intNum(t.wins), intNum(t.battles)]
            : null; /* DH2349D16-ZKP10 */
        const tankId = idOrNull(t.tankId) ?? idOrNull(t.tank_id) ?? idOrNull(t.id); // ПDH0409D16-UU06 вывод id первой валидной формой, как дедуп PF09
        const dmg = t.damageTotal != null ? t.damageTotal : t.damage;
        return {
          tankId: tankId, // EW21-230: name-obiekt nie staje sie [object Object]
          name: trunc(strOr(t.name, 'Танк' + (tankId != null ? ' ' + tankId : '')), 48),
          battles: t.battles,
          winrate:
            pctOf(t.wins, t.battles) != null
              ? pctOf(t.wins, t.battles)
              : t.winrateFromDupJS
                ? capNum(t.winrate, 100)
                : readyWrJS(t.winrate, t.battles), // П28JS-KD07
          // DH1609-JZ10: средний урон топа целый и из готового поля
          // дубля (1000,6 рядом с целочисленными строками не печатается).
          avgDamage:
            capInt(dmg, Math.max(20000 * t.battles, 50000)) != null // ПDH0409D16-UU06 пол капа 50000, как web TO01
              ? Math.round(dmg / t.battles)
              : capNum(t.avgDamage, Math.max(20000, 50000 / t.battles)) != null
                ? Math.round(t.avgDamage)
                : null,
          _wrExactZKP: wrExactZKP,
        };
      })
      // DH2129-P11: тай-брейк равных по tankId/имени; null-винрейт ниже
      // любого известного, не равен честному 0%.
      .sort((x, y) => {
        if (y.battles !== x.battles) return y.battles - x.battles;
        // DH2349D16-ZKP10: точные дроби сравниваются перекрёстно.
        const ex = x._wrExactZKP;
        const ey = y._wrExactZKP;
        if (ex && ey) {
          const d = BigInt(ey[0]) * BigInt(ex[1]) - BigInt(ex[0]) * BigInt(ey[1]);
          if (d !== 0n) return d > 0n ? 1 : -1;
        } else if (ex || ey) {
          const vx = ex ? ex[0] / ex[1] : x.winrate == null ? -1 : x.winrate / 100;
          const vy = ey ? ey[0] / ey[1] : y.winrate == null ? -1 : y.winrate / 100;
          if (vy !== vx) return vy - vx;
        } else {
          const d = (y.winrate == null ? -1 : y.winrate) - (x.winrate == null ? -1 : x.winrate);
          if (d) return d;
        }
        return (
          (x.tankId ?? 1e18) - (y.tankId ?? 1e18) ||
          String(x.name).localeCompare(String(y.name), 'ru', { numeric: true })
        );
      })
      .map((r) => {
        delete r._wrExactZKP;
        return r;
      }); /* DH2349D16-ZKP10 ключ сортировки наружу не отдаётся */
    // ПBB-230: limit=-1 не режет последний, limit=0 — пусто, а не 5.
    // CQ22: limit ulamkowy/bool normalizowany jawnie (floor, bool=brak).
    const lim =
      limit == null
        ? 5
        : typeof limit === 'number' && Number.isFinite(limit)
          ? Math.max(0, Math.floor(limit))
          : 0;
    return list.slice(0, lim);
  }
  // ---------- №120: календарь / тепловая карта ----------
  const WEEKDAYS_RU = [
    'понедельник',
    'вторник',
    'среда',
    'четверг',
    'пятница',
    'суббота',
    'воскресенье',
  ];
  // П27HE-YE01: один строгий календарь для валидации, сдвига и дня
  // недели: год меньше 100 — явная установка (Date.UTC(99,..) дал бы
  // 1999), результат сдвига насыщается на границах YYYY-MM-DD, а не
  // печатает '00-1-12-31' у года 0000.
  function utcDay(y, mo, da) {
    const d = new Date(Date.UTC(2000, mo - 1, da));
    d.setUTCFullYear(y);
    return d;
  }
  function dayKeyValid(s) {
    if (typeof s !== 'string') return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    const d = utcDay(+m[1], +m[2], +m[3]);
    return (
      d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
    );
  }
  function shiftDay(s, delta) {
    const p = s.split('-');
    const d = utcDay(+p[0], +p[1], +p[2]);
    d.setUTCDate(d.getUTCDate() + delta);
    const y = d.getUTCFullYear();
    if (Number.isNaN(y) || y < 0) return '0000-01-01';
    if (y > 9999) return '9999-12-31';
    return (
      String(y).padStart(4, '0') +
      '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getUTCDate()).padStart(2, '0')
    );
  }
  function calendarModel(days, todayStr, spanDays) {
    let span = Math.min(182, Math.max(7, Math.round(spanDays) || 84));
    if (!dayKeyValid(todayStr)) return { available: false, note: 'Нет сегодняшней даты.' };
    // П27HE-YE01: окно не уходит раньше 0000-01-01 — ячейки до него не
    // представимы как YYYY-MM-DD и не дублируются насыщением shiftDay.
    const tp = todayStr.split('-');
    const maxSpan =
      Math.floor(
        (utcDay(+tp[0], +tp[1], +tp[2]).getTime() - utcDay(0, 1, 1).getTime()) / 86400000,
      ) + 1;
    if (span > maxSpan) span = Math.max(1, maxSpan);
    const byDate = {};
    // П27HI-ZB06: период между снимками (spanDays/start–end) — не бои
    // дня начала: хранится отдельно, ячейки покрытых дней помечены
    // period, в итоги по дням недели и playedDays не приписывается.
    const periods = [];
    const periodSeen = new Set();
    let invalidDays = 0;
    const invalidDatesZJX =
      new Set(); /* DH2239D16-ZJX05 агрегат дублей сверх капа дня — недостоверная дата */
    const spanStart = shiftDay(todayStr, -(span - 1)); // HD16-230
    // DH-K8: скан входа ограничен последними 2000 записями (окно ≤182 дн.).
    (Array.isArray(days) ? days.slice(-2000) : []).forEach((d) => {
      if (!d || !dayKeyValid(d.date)) return;
      const pStart = dayKeyValid(d.startDate) ? d.startDate : d.date;
      const ordOf = (x) => {
        const q = x.split('-');
        return Math.round(utcDay(+q[0], +q[1], +q[2]).getTime() / 86400000);
      };
      // П28JO-ZY01: без капа 366; конец периода не дальше сегодня.
      const spanIn =
        Number.isInteger(d.spanDays) && d.spanDays > 1
          ? Math.min(d.spanDays, Math.max(1, ordOf(todayStr) - ordOf(pStart) + 1))
          : 1;
      let pEnd = dayKeyValid(d.endDate) && d.endDate >= pStart ? d.endDate : null;
      if (!pEnd && spanIn > 1) pEnd = d.date > pStart ? d.date : shiftDay(pStart, spanIn - 1);
      const pDays = pEnd ? ordOf(pEnd) - ordOf(pStart) + 1 : 1;
      const isPeriod = pDays > 1;
      if (isPeriod) {
        if (pEnd < spanStart || pStart > todayStr) return; // период вне окна
      } else if (d.date < spanStart || d.date > todayStr) return; // вне окна — не invalid
      // ПAA7-230: дробные бои/победы — битые данные, не округляем.
      // ПLZ3-230: явный снимок 0 боёв/0 побед — валидный пустой
      // день, а не битые данные.
      // ПAL-CX04: явный ноль попадает в byDate и отличим от отсутствия
      // снимка; реальный день того же числа ноль перекрывает.
      if (d.battles === 0 && d.wins === 0) {
        if (isPeriod) {
          const zKey = pStart + '|' + pEnd + '|0|0';
          if (!periodSeen.has(zKey)) {
            periodSeen.add(zKey);
            periods.push({
              startDate: pStart,
              endDate: pEnd,
              periodDays: pDays,
              battles: 0,
              wins: 0,
              winrate: null,
              avgDamage: null,
              wn8: null,
              explicitZero: true,
            });
          }
          return;
        }
        if (!byDate[d.date])
          byDate[d.date] = {
            date: d.date,
            battles: 0,
            wins: 0,
            winrate: null,
            avgDamage: null,
            wn8: null,
            explicitZero: true,
          };
        return;
      }
      const b =
        capInt(d.battles, 1000 * pDays) > 0
          ? d.battles
          : null; /* DH2239D16-ZJX05 кап 1000 боёв на день периода, как web HC08, не плоские 100000 */
      const w = Number.isInteger(d.wins) && d.wins >= 0 ? d.wins : null;
      const winsMissingZJX =
        d.wins === undefined ||
        d.wins ===
          null; /* DH2239D16-ZJX04 неизвестные победы не гасят известные бои/винрейт, как web и график */
      const wrFieldZJX =
        typeof d.winrate === 'number' &&
        Number.isFinite(d.winrate) &&
        d.winrate >= 0 &&
        d.winrate <= 100
          ? d.winrate
          : null;
      if (!b || (w == null && !winsMissingZJX) || (w != null && w > b)) {
        invalidDays++;
        return;
      }
      if (!isPeriod && invalidDatesZJX.has(d.date)) return;
      if (isPeriod) {
        const pKey = pStart + '|' + pEnd + '|' + b + '|' + w;
        if (!periodSeen.has(pKey)) {
          periodSeen.add(pKey);
          periods.push({
            startDate: pStart,
            endDate: pEnd,
            periodDays: pDays,
            battles: b,
            wins: w,
            winrate: w != null ? pctOf(w, b) : wrFieldZJX /* DH2239D16-ZJX04 */,
            avgDamage: capNum(d.avgDamage, 20000),
            wn8: wn8Num(d.wn8),
          });
        }
        return;
      }
      const prev = byDate[d.date] && !byDate[d.date].explicitZero ? byDate[d.date] : null;
      if (!prev) {
        byDate[d.date] = {
          date: d.date,
          battles: b,
          wins: w,
          winrate: w != null ? pctOf(w, b) : wrFieldZJX /* DH2239D16-ZJX04 */,
          avgDamage: capNum(d.avgDamage, 20000), // EW22-230
          wn8: wn8Num(d.wn8),
        };
        return;
      }
      // CQ20: dokladny duplikat dnia nie podwaja.
      if (
        prev.battles === b &&
        prev.wins === w &&
        prev.wn8 === wn8Num(d.wn8) &&
        prev.avgDamage === capNum(d.avgDamage, 20000)
      )
        return;
      // ПAA7-230: дубль даты суммируется, а не затирает бои дня;
      // средние — взвешенно, неизвестное у одной части — null.
      const totalB = prev.battles + b;
      if (totalB > 1000) {
        delete byDate[d.date];
        invalidDatesZJX.add(d.date);
        invalidDays++;
        return;
      } /* DH2239D16-ZJX05 */
      const weighted = (a, c) =>
        a != null && c != null
          ? (() => {
              const m = (a * prev.battles + c * b) / totalB;
              return m > 0 && Math.round(m) === 0 ? m : Math.round(m);
            })()
          : null; /* DH2239D16-ZJX06 малое ненулевое среднее не ложный ноль, как UY08 */
      prev.avgDamage = weighted(prev.avgDamage, capNum(d.avgDamage, 20000));
      prev.wn8 = weighted(prev.wn8, wn8Num(d.wn8));
      const wrNewZJX = w != null ? pctOf(w, b) : wrFieldZJX;
      prev.winrate =
        prev.wins != null && w != null
          ? pctOf(prev.wins + w, totalB)
          : prev.winrate != null && wrNewZJX != null
            ? Math.round(((prev.winrate * prev.battles + wrNewZJX * b) / totalB) * 100) / 100
            : null; /* DH2239D16-ZJX04 слияние с неизвестными победами — винрейт по знаменателям частей */
      prev.battles = totalB;
      prev.wins = prev.wins != null && w != null ? prev.wins + w : null;
    });
    const cells = [];
    // ПBJ7-230: дни недели по языку интерфейса через Intl (WEEKDAYS_RU —
    // fallback, если Intl недоступен).
    const weekdayNames = (() => {
      try {
        const locRaw = String(
          (typeof document !== 'undefined' && document.documentElement.lang) || 'ru',
        )
          .trim()
          .toLowerCase()
          .split(/[-_]/)[0];
        const loc =
          locRaw === 'en' ? 'en-US' : locRaw === 'uk' || locRaw === 'ua' ? 'uk-UA' : 'ru-RU'; // ZDF01
        const fmt = new Intl.DateTimeFormat(loc, { weekday: 'long' });
        // 2024-01-01 — понедельник.
        return [0, 1, 2, 3, 4, 5, 6].map((i) => fmt.format(new Date(2024, 0, 1 + i)));
      } catch (_e) {
        return WEEKDAYS_RU;
      }
    })();
    const weekday = weekdayNames.map((name, i) => ({
      index: i,
      name: name,
      battles: 0,
      wins: 0,
      days: 0,
      winrate: null,
    }));
    let totalBattles = 0;
    let totalWins = 0;
    let playedDays = 0;
    // П27HI-ZB06: бои периода — в общий итог один раз и отдельной
    // строкой periodBattles, не в день недели и не в playedDays;
    // покрытые ячейки помечены period с полным интервалом.
    // П28JO-ZY03: период шире окна (начало до окна или конец после
    // сегодня) в итог окна не входит — отдельной строкой
    // widePeriodBattles «бои за весь период»; покрытые дни окна
    // итерируются только по пересечению с окном (без висяка на
    // периоде в тысячи дней).
    let periodBattles = 0;
    let periodWins = 0;
    let wrWinsZJX = 0;
    let wrDenomZJX = 0;
    let winsUnknownZJX = false; /* DH2239D16-ZJX04 знаменатель винрейта — известная часть */
    let widePeriodBattles = 0;
    let periodCoveredDays = 0;
    let overlappedPeriodsWE = 0;
    const periodByDate = {};
    const periodsZJX = periods.filter(
      (per) =>
        !(
          per.explicitZero /* DH2239D16-ZJX01 явный нулевой период не гасит реальный день/период внутри */ &&
          (Object.values(byDate).some(
            (e) => e && e.battles > 0 && e.date >= per.startDate && e.date <= per.endDate,
          ) ||
            periods.some(
              (o) =>
                o !== per &&
                o.battles > 0 &&
                o.startDate <= per.endDate &&
                per.startDate <= o.endDate,
            ))
        ),
    );
    const keptPeriodsWE = (() => {
      const sorted = periodsZJX
        .slice()
        .sort((a, b) =>
          a.startDate < b.startDate
            ? -1
            : a.startDate > b.startDate
              ? 1
              : a.endDate > b.endDate
                ? -1
                : a.endDate < b.endDate
                  ? 1
                  : b.battles - a.battles || b.wins - a.wins,
        );
      const kept = [];
      let lastEnd = '';
      for (const per of sorted) {
        if (lastEnd && per.startDate <= lastEnd) {
          overlappedPeriodsWE++;
          continue;
        }
        kept.push(per);
        lastEnd = per.endDate;
      }
      return kept;
    })();
    keptPeriodsWE.forEach((per) => {
      if (per.startDate < spanStart || per.endDate > todayStr) {
        widePeriodBattles += per.battles;
      } else {
        periodBattles += per.battles;
        periodWins += per.wins || 0;
        if (per.wins != null) {
          wrWinsZJX += per.wins;
          wrDenomZJX += per.battles;
        } else if (per.winrate != null && per.battles > 0) {
          wrWinsZJX += (per.winrate / 100) * per.battles;
          wrDenomZJX += per.battles;
          winsUnknownZJX = true;
        } else if (per.battles > 0) winsUnknownZJX = true;
      }
      const from = per.startDate < spanStart ? spanStart : per.startDate;
      const to = per.endDate > todayStr ? todayStr : per.endDate;
      for (let cd = from; cd <= to; cd = shiftDay(cd, 1)) {
        if (!periodByDate[cd]) periodCoveredDays++;
        periodByDate[cd] = per;
      }
    });
    totalBattles += periodBattles;
    totalWins += periodWins;
    for (let i = span - 1; i >= 0; i--) {
      const date = shiftDay(todayStr, -i);
      let data = byDate[date] || null;
      const per = periodByDate[date] || null;
      if (per && !data) {
        data = {
          date: date,
          battles: per.battles,
          wins: per.wins,
          winrate: per.winrate,
          avgDamage: per.avgDamage,
          wn8: per.wn8,
          explicitZero: !!per.explicitZero,
          period: true,
          periodDays: per.periodDays,
          periodStart: per.startDate,
          periodEnd: per.endDate,
        };
      } else if (per && data) {
        // День внутри периода с собственной записью: бои дня не
        // двоятся с периодом в дне недели — ячейка помечена, а
        // дневной итог ниже пропускается как приписанный.
        data = Object.assign({}, data, {
          period: true,
          periodDays: per.periodDays,
          periodStart: per.startDate,
          periodEnd: per.endDate,
          periodBattles: per.battles,
          periodWins: per.wins,
          periodWinrate: per.winrate /* DH2239D16-ZJX03 подпись периода — числа периода */,
        });
      }
      cells.push({ date: date, data: data });
      if (data && data.battles > 0 && !data.period) {
        playedDays++;
        totalBattles += data.battles;
        totalWins += data.wins || 0;
        if (data.wins != null) {
          wrWinsZJX += data.wins;
          wrDenomZJX += data.battles;
        } else if (data.winrate != null) {
          wrWinsZJX += (data.winrate / 100) * data.battles;
          wrDenomZJX += data.battles;
          winsUnknownZJX = true;
        } else winsUnknownZJX = true;
        const p = date.split('-');
        const wd = (utcDay(+p[0], +p[1], +p[2]).getUTCDay() + 6) % 7;
        weekday[wd].battles += data.battles;
        weekday[wd].wins += data.wins || 0;
        if (data.wins != null) {
          weekday[wd].wrWinsZJX = (weekday[wd].wrWinsZJX || 0) + data.wins;
          weekday[wd].wrDenomZJX = (weekday[wd].wrDenomZJX || 0) + data.battles;
        } else if (data.winrate != null) {
          weekday[wd].wrWinsZJX =
            (weekday[wd].wrWinsZJX || 0) + (data.winrate / 100) * data.battles;
          weekday[wd].wrDenomZJX = (weekday[wd].wrDenomZJX || 0) + data.battles;
        }
        weekday[wd].days++;
      }
    }
    weekday.forEach((w) => {
      w.winrate = w.wrDenomZJX
        ? Math.min(100, Math.max(0, Math.round((w.wrWinsZJX / w.wrDenomZJX) * 10000) / 100))
        : null; /* DH2239D16-ZJX04 */
      if (w.winrate != null && w.wrWinsZJX < w.wrDenomZJX && w.winrate >= 100) w.winrate = 99.99;
      if (w.winrate != null && w.wrWinsZJX > 0 && w.winrate <= 0) w.winrate = 0.01;
    });
    const enough = weekday.filter((w) => w.battles >= 10 && w.winrate != null);
    let best = null;
    let worst = null;
    if (enough.length >= 2) {
      // П27FA-VQ01: лучший/худший день — по точной дроби wins/battles
      // (перекрёстное умножение), округлённый winrate только для печати.
      const sorted = enough
        .slice()
        .sort(
          (x, y) =>
            (y.wrWinsZJX || 0) * (x.wrDenomZJX || 0) - (x.wrWinsZJX || 0) * (y.wrDenomZJX || 0) ||
            y.battles - x.battles,
        ); /* DH2239D16-ZJX04 точная дробь известной части */
      best = sorted[0];
      worst = sorted[sorted.length - 1];
      if (
        (best.wrWinsZJX || 0) * (worst.wrDenomZJX || 0) ===
        (worst.wrWinsZJX || 0) * (best.wrDenomZJX || 0)
      ) {
        best = null;
        worst = null;
      } else {
        // ПDH0304D16-UB03: точная ничья на одном краю — край честно null,
        // как при полной ничьей, а не день с большим числом боёв.
        const second = sorted[1];
        const preLast = sorted[sorted.length - 2];
        if (
          second &&
          (best.wrWinsZJX || 0) * (second.wrDenomZJX || 0) ===
            (second.wrWinsZJX || 0) * (best.wrDenomZJX || 0)
        )
          best = null;
        if (
          preLast &&
          (worst.wrWinsZJX || 0) * (preLast.wrDenomZJX || 0) ===
            (preLast.wrWinsZJX || 0) * (worst.wrDenomZJX || 0)
        )
          worst = null;
      }
    }
    weekday.forEach((w) => {
      delete w.wrWinsZJX;
      delete w.wrDenomZJX;
    }); /* DH2239D16-ZJX04 служебные знаменатели наружу не едут */
    return {
      available: cells.some((c) => c.data),
      spanDays: span,
      cells: cells,
      weekday: weekday,
      bestWeekday: best,
      worstWeekday: worst,
      playedDays: playedDays,
      periodBattles: periodBattles,
      widePeriodBattles: widePeriodBattles, // П28JO-ZY03
      periodDays: periodCoveredDays,
      totalBattles: totalBattles,
      winrate: !winsUnknownZJX
        ? pctOf(totalWins, totalBattles)
        : wrDenomZJX
          ? (() => {
              let v = Math.round((wrWinsZJX / wrDenomZJX) * 10000) / 100;
              if (wrWinsZJX < wrDenomZJX && v >= 100) v = 99.99;
              if (wrWinsZJX > 0 && v <= 0) v = 0.01;
              return v;
            })()
          : null /* DH2239D16-ZJX04 */,
      invalidDays: invalidDays,
      overlappedPeriods: overlappedPeriodsWE, // ПDH0609D16-WE01
      note:
        'Пустая ячейка — нет снимка за день, а не ноль боёв; явный снимок с нулём подписан «0 боёв». Штриховая ячейка — период между снимками: бои за весь период, по дням неизвестно, в итоги по дням недели не приписываются.' +
        (overlappedPeriodsWE > 0
          ? ' Перекрывающихся периодов не включено в итог повторно: ' +
            overlappedPeriodsWE +
            ', чтобы не двоить бои.'
          : '') +
        (widePeriodBattles > 0
          ? ' Период шире окна: боёв за весь период ' +
            fmtInt(widePeriodBattles) + // ПDH0546D16-VY03 нота календаря с группировкой тысяч
            ', в итог окна не включены.'
          : '') +
        ' WN8 дня не считается: снимки не хранят засвет и фраги по дням.',
    };
  }
  // ---------- №121: recap «Мой путь» ----------
  function recapModel(input) {
    const i = input || {};
    const c = i.career || {};
    const battles = capInt(c.regularBattles, 1000000);
    const created = num(i.createdAt != null ? i.createdAt : c.createdAt);
    const now = num(i.now) || Date.now();
    let years = null;
    // EW23-230: createdAt=1s (1970) to nie lata w grze; Blitz od 2014.
    // ПDH0214D16-TM05: сек/мс одним порогом 1e12; годы по годовщинам.
    const createdMsTM = created && created > 0 ? (created < 1e12 ? created * 1000 : created) : null;
    if (createdMsTM && createdMsTM >= 1388534400000 && createdMsTM <= now) {
      const cD = new Date(createdMsTM);
      let wholeTM = new Date(now).getUTCFullYear() - cD.getUTCFullYear();
      // biome-ignore format: компактно (ratchet строк модуля)
      const annivTM = (yy) => Date.UTC(yy, cD.getUTCMonth(), cD.getUTCDate(), cD.getUTCHours(), cD.getUTCMinutes(), cD.getUTCSeconds(), cD.getUTCMilliseconds());
      if (annivTM(cD.getUTCFullYear() + wholeTM) > now) wholeTM -= 1;
      const prevTM = annivTM(cD.getUTCFullYear() + wholeTM);
      // biome-ignore format: компактно (ratchet строк модуля)
      const y = Math.floor((wholeTM + (now - prevTM) / (annivTM(cD.getUTCFullYear() + wholeTM + 1) - prevTM)) * 10) / 10;
      // П28KY28-LB09: молодой аккаунт — честное «<0.1», не голый 0 лет;
      // создан ровно сейчас — тот же край, не «—» вперемешку с 0.
      years = y > 30 ? null : y === 0 ? '<0.1' : y;
    }
    const top = topTanksModel(i.topTanks, 1)[0] || null;
    const hist = (Array.isArray(i.battleHistory) ? i.battleHistory : []).filter(
      (e) => e && e.battles === 1 && capInt(e.damage, 30000) != null,
    );
    const bestBattle = hist.length ? hist.reduce((m, e) => (e.damage > m.damage ? e : m)) : null;
    const medals = i.medals && typeof i.medals === 'object' ? i.medals : null;
    const mOwned = medals ? capInt(medals.owned != null ? medals.owned : medals.got, 100000) : null;
    const mTotal = medals ? capInt(medals.total, 100000) : null;
    return {
      nickname: trunc(strOr(i.nickname, strOr(c.nickname, 'Игрок')), 32),
      periodLabel: trunc(strOr(i.periodLabel, 'за всё время (официальные данные)'), 80),
      empty: !battles,
      yearsInGame: years,
      battles: battles,
      winrate: pctOf(c.wins, battles),
      totalDamage: battles
        ? capInt(c.damageDealt, Math.max(20000 * battles, 50000)) /* DH1326D16-ZDI02 */
        : null,
      avgDamage:
        battles &&
        capInt(c.damageDealt, Math.max(20000 * battles, 50000)) /* DH1326D16-ZDI02 */ != null
          ? Math.round(c.damageDealt / battles)
          : null,
      frags: battles ? capInt(c.frags, Math.max(7 * battles, 14)) : null, // DH0109D17-ZLO03
      medalsOwned: mOwned != null && mTotal != null && mOwned > mTotal ? null : mOwned, // EW23-230
      medalsTotal: mTotal,
      bestTank: top,
      bestBattle: bestBattle
        ? {
            damage: bestBattle.damage,
            tank: trunc(strOr(bestBattle.tank, ''), 48) || null,
            // HD15-230: at — только строка/конечное число, не объект.
            at:
              typeof bestBattle.at === 'string'
                ? trunc(bestBattle.at, 64) || null
                : num(bestBattle.at),
          }
        : null,
      recordDamage: capInt(c.recordDamage, 30000),
      note:
        years == null
          ? 'Дата создания аккаунта сервером не отдана в текущих данных — «лет в игре» честно «—».'
          : '',
    };
  }
  return {
    safeStr: safeStr,
    esc: esc,
    num: num,
    intNum: intNum,
    capInt: capInt,
    trunc: trunc,
    strOr: strOr,
    fmtInt: fmtInt,
    uiLoc: uiLoc,
    fmtPct: fmtPct,
    compareModel: compareModel,
    topTanksModel: topTanksModel,
    calendarModel: calendarModel,
    recapModel: recapModel,
    WEEKDAYS_RU: WEEKDAYS_RU,
  };
});
