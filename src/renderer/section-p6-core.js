// section-p6-core.js — 2.3.0, распил renderer/section-p6.js (813
// строк) ради ratchet ≤600: общие строгие хелперы и чистые модели
// №119 сравнение/топ танков, №120 календарь, №121 recap вынесены
// дословно, без изменения поведения. UMD как родитель: в браузере
// грузится ПЕРЕД section-p6.js (root.SectionP6Core), в Node
// родитель требует его сам и реэкспортирует прежний API SectionP6
// (===); safeStr/num/intNum/capInt/trunc/strOr — внутренние для
// пары модулей, в публичный API не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./section-p6-core2.js'));
  else root.SectionP6Core = factory(root.SectionP6Core2);
})(typeof self !== 'undefined' ? self : this, (makeCore2) => {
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
          (r[2] === 'int' &&
            Math.round(va) === Math.round(vb) &&
            Math.sign(ea - eb) * Math.round(Math.abs(ea - eb)) === 0) ||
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
  // Пакет L дедуп: безопасная ссылка в буфер — канон здесь
  // (ПDH0609D16-WD07); section-p6/keyboard230/section-p6-main делегируют.
  function isSafeCopyLink(linkURL) {
    // ПDH0609D16-WD07 креды в URL и заголовки mailto в буфер не предлагаются
    if (typeof linkURL !== 'string' || linkURL.length > 2048) return false;
    const s = linkURL.trim();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие в URL запрещены намеренно
    if (!/^(https?:\/\/|mailto:)[^\s\u0000-\u001f\u007f]+$/i.test(s)) return false;
    try {
      const u = new URL(s);
      if (u.username || u.password) return false;
      const isSecretParam230 = (k) => {
        const n = String(k)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        if (
          [
            'monkey',
            'hockey',
            'keyboard',
            'hotkey',
            'hotkeys',
            'author',
            'authors',
            'compass',
            'tokencount',
            'licenseplate',
            'barcode',
            'zipcode',
          ].includes(n)
        )
          return false;
        return (
          /token|secret|password|passwd|passphrase|credential|private|bearer|oauth|authorization|cookie|webhook|magiclink|passwordreset|resetpassword|onetimecode|codeverifier|clientassertion|securityanswer|securityquestion|recovery|backupcode|twofactor|2fa|csrf|hmac|vault|keystore|jwt|hwid|licen[cs]e|applicationid|clientid|apikey|accesskey|sessionkey|authcode|seedphrase|mnemonic|keymaterial|keyvalue|connectionstring|connectionuri|databaseurl|databaseuri/.test(
            n,
          ) ||
          [
            'pair',
            'paircode',
            'pairingcode',
            'reset',
            'verify',
            'confirm',
            'invite',
            'invitecode',
            'activation',
            'magic',
            'code',
            'state',
            'session',
            'sessionid',
            'auth',
            'key',
            'signature',
            'sig',
            'otp',
            'pin',
            'pincode',
            'otpcode',
            'passcode',
            'securitycode',
            'verificationcode',
            'totp',
            'mfa',
            'dsn',
            'sid',
            'xsrf',
            'salt',
            'seed',
          ].includes(n) ||
          n.startsWith('auth') ||
          n.startsWith('session') ||
          n.endsWith('sessionid') ||
          ['jsessionid', 'phpsessid', 'sessid'].includes(n) ||
          n.startsWith('otp') ||
          (n.length > 3 && n.endsWith('key'))
        );
      }; /* DH1119D16-ZBO01 составные секретные имена той же широты, что экспорт пакета */
      const decodeDeep230 = (v) => {
        let s = String(v);
        for (let i = 0; i < 3; i++) {
          try {
            const n = decodeURIComponent(s.replace(/\+/g, ' '));
            if (n === s) break;
            s = n;
          } catch (_e) {
            break;
          }
        }
        return s;
      }; /* ПDH0144D17-ZLW05 двойное кодирование имени или значения секрет не прячет */
      const hasSecretPath230 = (rawPath) => {
        const segs = decodeDeep230(rawPath)
          .split(/[/?#&;]+/)
          .filter(Boolean);
        for (let i = 0; i + 1 < segs.length; i++) {
          const seg = segs[i].split('=')[0];
          if (
            isSecretParam230(seg) ||
            [
              'reset',
              'verify',
              'confirm',
              'invite',
              'activate',
              'activation',
              'magic',
              'pair',
              'auth',
              'token',
              'secret',
              'session',
              'code',
              'otp',
              'recovery',
            ].includes(
              String(seg)
                .toLowerCase()
                .replace(/[^a-z0-9]/g, ''),
            )
          )
            return true;
        }
        return false;
      }; /* ПDH0144D17-ZLW04 секретный сегмент пути со следующим значением в буфер не предлагается */
      const hasSecretParam230 = (raw) => {
        if (!raw) return false;
        try {
          for (const [k, v] of new URLSearchParams(String(raw).replace(/;/g, '&')).entries()) {
            if (isSecretParam230(decodeDeep230(k))) return true;
            const dv = decodeDeep230(v);
            if (
              dv &&
              (hasSecretPath230(dv) ||
                (dv.includes('=') && hasSecretParam230(dv.slice(dv.indexOf('?') + 1))))
            )
              return true;
          }
        } catch (_e2) {
          return true;
        }
        return false;
      }; /* ПDH0144D17-ZLW05 вложенный секретный путь или параметр в значении перехода тоже отклоняется */
      if (
        hasSecretParam230(u.search.slice(1)) ||
        hasSecretParam230(u.hash.slice(1)) ||
        hasSecretPath230(u.hash.slice(1))
      )
        return false; /* DH1049D16-ZBH03 + ПDH0144D17-ZLW05 секрет в query/fragment, включая фрагмент-путь, в буфер не предлагается */
      let pathDec230 = u.pathname;
      try {
        pathDec230 = decodeURIComponent(pathDec230);
      } catch (_e2) {
        return false;
      }
      if (
        hasSecretParam230(pathDec230.split(';').slice(1).join('&')) ||
        hasSecretParam230(
          pathDec230
            .split('/')
            .filter((seg) => seg.includes('='))
            .join('&'),
        ) ||
        hasSecretPath230(pathDec230)
      )
        return false; /* ПDH0144D17-ZLW04 обычный секретный сегмент пути со значением */
      if (u.protocol === 'mailto:') {
        let dec230 = s;
        for (let i230 = 0; i230 < 3; i230++) {
          try {
            const nxt230 = decodeURIComponent(dec230);
            if (nxt230 === dec230) break;
            dec230 = nxt230;
          } catch (_e2) {
            return false;
          }
        }
        if (u.search || /[?\r\n]/.test(dec230.slice(7)) || /%(0a|0d|3f|26)/i.test(s)) return false;
      } /* DH1049D16-ZBH04 закодированные заголовки mailto отклоняются */
      return true;
    } catch (_e) {
      return false;
    }
  }
  // П23P6S232: №120 календарь и №121 recap — section-p6-core2.js
  // (распил под 600), зависимости поименно, API и поведение прежние.
  const core2 = makeCore2({
    num,
    capNum,
    capInt,
    wn8Num,
    trunc,
    strOr,
    pctOf,
    fmtInt,
    topTanksModel,
  });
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
    calendarModel: core2.calendarModel,
    recapModel: core2.recapModel,
    WEEKDAYS_RU: core2.WEEKDAYS_RU,
    isSafeCopyLink: isSafeCopyLink,
  };
});
