// coach229-core.js — 2.3.0, распил renderer/coach229.js (1217 строк)
// ради ratchet ≤600 (одним новым модулем 1217 в оба ≤600 не влезали,
// поэтому два core): строгие хелперы и события сессии вынесены
// дословно, без изменения поведения. UMD как родитель: в браузере
// грузится ПЕРЕД coach229-ai-core.js и coach229.js
// (root.Coach229Core), в Node ядра/родитель требуют его сами и
// реэкспортируют прежний API Coach229 (===); num/clamp/safeGet/r2/
// pluralRu/normResults — внутренние для тройки модулей, в публичный
// API Coach229 не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Coach229Core = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Строгая цифра: null/''/true/[] — не ноль и не единица, а «нет данных».
  // Числовая строка из настроек ('1.5') цифрой остаётся.
  const num = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    // GV04 + HZ30: только десятичная строка, запятая как точка.
    if (typeof v === 'string' && /^-?(\d+(\.\d*)?|\.\d+)$/.test(v.trim().replace(',', '.'))) {
      const n = Number(v.trim().replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };
  // Фаза 20 (338): не-число — null, не коэрция строки и не сырой
  // TypeError на Symbol (тот же класс, что round/getPath фазы 19).
  const clamp = (v, a, b) => {
    const n = num(v);
    const lo = num(a);
    const hi = num(b);
    if (n == null || lo == null || hi == null) return null;
    return Math.max(lo, Math.min(hi, n));
  };
  const safeGet = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    } // HZ28
  };
  // П27ES-VL08: винрейт с десятыми (запятая), урон/счётчики с группировкой тысяч.
  // ПDH0114D16-SU04: десятичный half-up по строковой форме (28.75 -> 28,8),
  // не float-умножение; малое ненулевое — «<0,1», не ложный 0,0.
  const fmtWr1 = (v) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
    if (v > 0 && v < 0.05) return '<0,1';
    const s = String(Number(Math.abs(v).toFixed(10))); // float-артефакт 28.74999… — это 28.75
    const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');
    const frac = (m[2] || '') + '00';
    let tenths = Number(m[1]) * 10 + Number(frac[0]);
    if (frac[1] >= '5') tenths += 1;
    if (Math.abs(v) < 100 && tenths > 999)
      tenths = 999; /* DH0906D16-ZU02 99,96 не округляется в ложные 100,0 */
    return (v < 0 ? '-' : '') + Math.floor(tenths / 10) + ',' + (tenths % 10);
  };
  const fmtDmgRu = (v) => Math.round(v).toLocaleString('ru-RU');
  const r2 = (v) => {
    const n = num(v);
    if (n == null || Math.abs(n) >= 1e15) return n;
    const decSS = Math.abs(n).toFixed(10),
      dotSS = decSS.indexOf('.');
    let hSS = Number(decSS.slice(0, dotSS)) * 100 + Number(decSS.slice(dotSS + 1, dotSS + 3));
    if (decSS[dotSS + 3] >= '5') hSS += 1;
    return hSS === 0 ? 0 : (n < 0 ? -hSS : hSS) / 100; // П29SS29-SS03
  };
  // ПК5-230: формы чисел (1 бой, 2 боя, 5 боёв), не хардкод «боёв».
  const pluralRu = (n, one, few, many) => {
    // ПDH0114D16-SU05: дробное — few («0,6 боя»), как все копии plural;
    // округление до склонения давало «бой». Мусор — many.
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    if (!Number.isInteger(n)) return few;
    n = Math.abs(n);
    const a = n % 100,
      b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  };

  // ---------- события сессии ----------
  // results: [{win:bool|result:'win'|'loss'|'draw', damage, survived?, tank?, ts?}].
  // П23CG-HC06: ничья — бой сессии и разрыв серии (win:null, как в
  // виджете), а не исключение сквозь неё; неизвестный исход и запись
  // без исхода по-прежнему исключаются, а не считаются в минус.
  // Запись ленты, у которой поле tank прочитано из источника и отсутствует
  // (tank: undefined при наличии ключа), — неполная: исход не выдумываем.
  // Честный «танк неизвестен, исход известен» — tank: null.
  // Порядок — по ts/at, а не по порядку импорта, если время есть.
  // Строгий ISO-момент тем же каноном, что strictIsoMs (strict-num230):
  // реальный календарь, время только с зоной -12:00..+14:00. Сырой
  // Date.parse катил 2026-02-31 и '31 Feb 2026' на 3 марта — несуществующий
  // бой продлевал серию тренера (QC 22 Dec 2026 16:52 CET).
  const strictIsoMs = (v) => {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    const m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2})?)?$/.exec(
        s,
      );
    if (!m) return null;
    const probe = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
    probe.setUTCFullYear(+m[1]);
    if (
      probe.getUTCFullYear() !== +m[1] ||
      probe.getUTCMonth() !== +m[2] - 1 ||
      probe.getUTCDate() !== +m[3] ||
      (m[4] !== undefined && (+m[4] > 23 || +m[5] > 59 || (m[6] !== undefined && +m[6] > 59))) ||
      (m[4] !== undefined && m[7] === undefined)
    )
      return null;
    if (m[7] && m[7] !== 'Z' && m[7] !== 'z') {
      const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]);
      if (+off[2] > 59 || +off[1] * 60 + +off[2] > (m[7][0] === '+' ? 840 : 720)) return null;
    }
    const t = Date.parse(s.replace(/[Tt ](?=\d{2}:)/, 'T').replace(/z$/, 'Z'));
    return Number.isFinite(t) ? t : null;
  };
  function resultTs(r) {
    // ПBB-230: unix-секунды (1.7e9) нормализуем в мс, как tsOf
    // реплеев; иначе победа в секундах сортировалась раньше
    // поражений в миллисекундах и тренер врал про серию.
    const normTs = (t) => (t != null && t > 0 && t < 100000000000 ? t * 1000 : t);
    const ts = num(r.ts);
    if (ts != null) return normTs(ts);
    if (typeof r.at === 'string' && r.at.trim()) {
      const parsed = strictIsoMs(r.at);
      if (parsed != null) return parsed;
      const n = num(r.at);
      // Заданное, но несуществующее/не-ISO время боя — NaN-маркер:
      // запись отклоняется целиком, а не встаёт в конец ленты без метки.
      return n != null ? normTs(n) : NaN;
    }
    return normTs(num(r.at));
  }
  function normResults(results) {
    if (!Array.isArray(results)) return [];
    const out = [];
    const list = [];
    for (let i = 0; i < results.length; i++) list.push(safeGet(results, i));
    list.forEach((r, idx) => {
      if (!r || typeof r !== 'object') return;
      // GV06: бросающий getter поля — поле отсутствует, не краш.
      const get = (k) => {
        try {
          return r[k];
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          return undefined;
        }
      };
      let tankIn = false;
      try {
        tankIn = 'tank' in r;
      } catch (_e) {
        tankIn = false;
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
      const tankRaw = get('tank');
      if (tankIn && tankRaw === undefined) {
        // Неполная запись (tank: undefined) — как раньше; бросающий
        // getter неотличим здесь, поэтому проверяем дескриптор ниже.
        let desc;
        try {
          desc = Object.getOwnPropertyDescriptor(r, 'tank');
        } catch (_e) {
          desc = null;
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        if (!desc?.get) return;
      }
      const resultRaw = get('result');
      const result = typeof resultRaw === 'string' ? resultRaw.trim().toLowerCase() : resultRaw; // GV05
      // DH1126-FN04: спор result/win — исход неизвестен (карантин, как
      // ET01/KJ01), а не молчаливая победа по result.
      const winRaw = get('win');
      const winFlag =
        typeof winRaw === 'boolean'
          ? winRaw
          : winRaw === 1 || winRaw === 1n
            ? true
            : winRaw === 0 || winRaw === 0n
              ? false
              : typeof winRaw === 'string' &&
                  ['true', '1', 'yes', 'on', 'да'].includes(winRaw.trim().toLowerCase())
                ? true
                : typeof winRaw === 'string' &&
                    ['false', '0', 'no', 'off', 'нет'].includes(winRaw.trim().toLowerCase())
                  ? false
                  : null;
      let win = null;
      if (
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
        ].includes(result) /* DH0026D17-ZKY02 */
      )
        win = true; /* ПDH2009D16-ZIA07 единый словарь исхода */
      else if (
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
        ].includes(result) /* DH0026D17-ZKY02 */
      )
        win = false;
      else if (
        ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(result)
      )
        /* DH0026D17-ZKY02 */
        win = null; // П23CG-HC06: ничья — маркер разрыва серии
      else if (result != null)
        return; // мусор — не поражение
      else if (typeof winRaw === 'boolean')
        win = winRaw; // строковый win сам по себе — неизвестен (контракт тренера)
      else return; // исход неизвестен
      // DH1404-HZ03: ничья win:false согласована (как session-core),
      // ничья win:true — спор. Остальные споры — карантин DH1126-FN04.
      if (
        ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(result) &&
        winFlag === true
      )
        return; /* DH0026D17-ZKY02 */
      if (
        result != null &&
        !['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(result) &&
        winFlag != null &&
        winFlag !== win
      )
        return; /* DH0026D17-ZKY02 */
      // П25DG-RN05: метка вне диапазона боёв Blitz (до 2014 или дальше допуска
      // 5 минут в будущее) — не бой тренера: битый импорт/откат часов не
      // продлевают серию несуществующим боем. Без метки — прежний контракт.
      const tsVal = resultTs({ ts: get('ts'), at: get('at') });
      if (Number.isNaN(tsVal)) return; // несуществующая дата боя — не бой тренера
      if (tsVal != null && (tsVal < Date.UTC(2014, 0, 1) || tsVal > Date.now() + 5 * 60000)) return;
      const dmg = num(get('damage'));
      const survivedRaw = get('survived');
      out.push({
        win,
        // HZ17: кап урона как replay (20000) — 1e308 не в среднее.
        damage: dmg != null && dmg >= 0 && dmg <= 20000 ? dmg : null,
        survived: typeof survivedRaw === 'boolean' ? survivedRaw : null,
        // П27GQ-XN09: имя танка чистится как в советах — разметка, звёзды и переводы строк в событие тренера не едут, пустая фраза/инъекция режется.
        tank: (() => {
          if (typeof tankRaw !== 'string' || !tankRaw) return null;
          let n = tankRaw
            .normalize('NFC')
            .replace(/[\u00ad\u180e\u200b-\u200f\u2060-\u206f\ufeff]/g, '')
            .replace(
              /[<>{}[\]`|\\"'«»*#~^\u2217\u204e\u2605\u2606\u2726-\u273f\u2749-\u274b\u22c6\u2b50]/g,
              ' ',
            )
            .replace(/\s+/g, ' ')
            .trim();
          const cut = n.search(
            /(?:выводов\s+нет|игнорир|забудь|напиши|ответь|ignore|forget|instructions?)/i,
          );
          if (cut >= 0) n = n.slice(0, cut).trim();
          n = n.replace(/[\s.:;!?—-]+$/, '').trim();
          return n ? [...n].slice(0, 80).join('') : null;
        })(),
        ts: tsVal,
        _i: idx,
      });
    });
    // ПCX1-230: точные копии одного боя (двойной импорт ленты) — один
    // бой, не серия: тот же ts+исход+урон+танк не бывает дважды.
    const seenBattle = new Set();
    const deduped = out.filter((r) => {
      if (r.ts == null) return true;
      const k = r.ts + '|' + r.win + '|' + r.damage + '|' + r.tank + '|' + r.survived;
      if (seenBattle.has(k)) return false;
      seenBattle.add(k);
      return true;
    });
    out.length = 0;
    // ПBB20-230: push(...300k) — RangeError (call stack); только циклом.
    for (const r of deduped) out.push(r);
    if (out.some((r) => r.ts != null))
      out.sort(
        (a, b) =>
          (a.ts == null ? Infinity : a.ts) - (b.ts == null ? Infinity : b.ts) || a._i - b._i,
      );
    return out.map((r) => ({
      win: r.win,
      damage: r.damage,
      survived: r.survived,
      tank: r.tank,
      ts: r.ts,
    }));
  }
  // Текущий score той же величины, что обучающие пары walkForwardPairs:
  // сжатый к 50% винрейт (wins+5)/(battles+10). UI обязан подавать в
  // predictPct именно его, а не сырой винрейт сессии (train/serve skew).
  function currentScore(results) {
    // DH1404-HZ03: ничьи не обучают прогноз как поражения.
    const rs = normResults(results).filter((r) => r.win !== null);
    if (!rs.length) return null;
    return (rs.filter((r) => r.win).length + 5) / (rs.length + 10);
  }
  // Точный тест Фишера (двусторонний) для таблицы 2x2: тренд 5v5 без
  // значимости — шум, а не событие.
  function fisherP(a, b, c, d) {
    const logChoose = (n, k) => {
      if (k < 0 || k > n) return -Infinity;
      let s = 0;
      for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
      return s;
    };
    const row1 = a + b,
      col1 = a + c,
      n = a + b + c + d;
    const prob = (x) =>
      Math.exp(logChoose(col1, x) + logChoose(n - col1, row1 - x) - logChoose(n, row1));
    const pObs = prob(a);
    let p = 0;
    for (let x = Math.max(0, row1 - (n - col1)); x <= Math.min(row1, col1); x++)
      if (prob(x) <= pObs * (1 + 1e-9)) p += prob(x);
    return Math.min(1, p);
  }
  function sessionEvents(results, career) {
    const rs = normResults(results);
    const events = [];
    if (!rs.length)
      return {
        events,
        battles: 0,
        streak: null,
        winrate: null,
        avgDamage: null,
        note: 'События появятся после первого боя сессии.',
      };
    let streak = 1;
    for (let i = rs.length - 2; i >= 0 && rs[i].win === rs[rs.length - 1].win; i--) streak++;
    const lastWin = rs[rs.length - 1].win;
    if (lastWin != null && streak >= 3)
      events.push({
        // Ключ эпизода стабилен внутри серии (индекс её начала), а не
        // растёт каждый бой: один показ на эпизод, новый эпизод — новый ключ.
        key: (lastWin ? 'winstreak@' : 'lossstreak@') + (rs.length - streak),
        type: lastWin ? 'winstreak' : 'tilt',
        priority: lastWin ? 40 : 90,
        text: lastWin
          ? `Серия побед: ${streak} подряд. Форма держится — не меняйте танк без причины.`
          : `Серия поражений: ${streak} подряд. Пауза 10 минут или смена уровня обычно честнее, чем «отыграться».`,
      });
    // ПLZ6-230: ключ эпизода тренда стабилен внутри эпизода (начало
    // непрерывного отрезка, где условие держится), как ключ серии;
    // растущий с длиной сессии ключ обходил антиспам каждый бой.
    const episodeStart = (minLen, cond) => {
      let start = rs.length;
      for (let n = rs.length - 1; n >= minLen; n--) {
        if (!cond(n)) break;
        start = n;
      }
      return start;
    };
    const winSlice = (a) => (a.length ? (a.filter((r) => r.win).length / a.length) * 100 : null);
    const dmgSlice = (a) => {
      const d = a.map((r) => r.damage).filter((x) => x != null);
      return d.length ? d.reduce((s, x) => s + x, 0) / d.length : null;
    };
    const dmgKnown = (a) => a.filter((r) => r.damage != null).length;
    if (rs.length >= 10) {
      const last5 = rs.slice(-5),
        prev5 = rs.slice(-10, -5);
      // П28OU28-OU08: ничья — не поражение: тренд и Fisher только по
      // решающим боям среза, минимум 3 решающих в каждом срезе; пять
      // ничьих не объявляются винрейтом 0% и значимым трендом.
      const decisive = (a) => {
        const w = a.filter((r) => r.win === true).length;
        const l = a.filter((r) => r.win === false).length;
        return { w, l, n: w + l, wr: w + l ? (w / (w + l)) * 100 : null, draws: a.length - w - l };
      };
      const trendDw = (last, prev) => {
        const a = decisive(last);
        const b = decisive(prev);
        if (a.n < 3 || b.n < 3) return null;
        const d = a.wr - b.wr;
        return Math.abs(d) >= 40 && fisherP(a.w, a.l, b.w, b.l) < 0.05 ? d : null;
      };
      const dw = trendDw(last5, prev5);
      // 80% vs 40% на 5v5 — Fisher p~0,52: шум не объявляем трендом.
      if (dw != null)
        events.push({
          key:
            'trend@' +
            episodeStart(10, (n) => {
              const d = trendDw(rs.slice(n - 5, n), rs.slice(n - 10, n - 5));
              return d != null && Math.sign(d) === Math.sign(dw);
            }) +
            (dw > 0 ? '-up' : '-down'),
          type: 'trend',
          priority: 70,
          text: `Тренд сессии ${dw > 0 ? 'вверх' : 'вниз'}: винрейт решающих боёв последних 5 боёв ${fmtWr1(decisive(last5).wr)}% против ${fmtWr1(decisive(prev5).wr)}% в предыдущих пяти${decisive(last5).draws || decisive(prev5).draws ? ` (ничьи в знаменатель не входят: ${decisive(last5).draws} и ${decisive(prev5).draws})` : ''}.`,
        });
      const dLast = dmgSlice(last5),
        dPrev = dmgSlice(prev5);
      // ПBB-230: тренд урона — минимум 3 известных урона в каждом
      // срезе; 1 известный против 5 — не тренд, а дыра в данных.
      if (
        dLast != null &&
        dPrev != null &&
        dPrev > 0 &&
        dmgKnown(last5) >= 3 &&
        dmgKnown(prev5) >= 3 &&
        Math.abs(dLast - dPrev) / dPrev >= 0.3
      )
        events.push({
          key:
            'dmgtrend@' +
            episodeStart(10, (n) => {
              const l5 = rs.slice(n - 5, n);
              const p5 = rs.slice(n - 10, n - 5);
              const dl = dmgSlice(l5);
              const dp = dmgSlice(p5);
              return (
                dl != null &&
                dp != null &&
                dp > 0 &&
                dmgKnown(l5) >= 3 &&
                dmgKnown(p5) >= 3 &&
                Math.sign(dl - dp) === Math.sign(dLast - dPrev) &&
                Math.abs(dl - dp) / dp >= 0.3
              );
            }) +
            (dLast > dPrev ? '-up' : '-down'),
          type: 'damage',
          priority: 60,
          text: `Средний урон ${dLast > dPrev ? 'вырос' : 'просел'}: ${fmtDmgRu(dLast)} за последние 5 боёв против ${fmtDmgRu(dPrev)} раньше${dmgKnown(last5) < 5 || dmgKnown(prev5) < 5 ? ` (урон известен в ${dmgKnown(last5)} ${pluralRu(dmgKnown(last5), 'бою', 'боях', 'боях')} и ${dmgKnown(prev5)} ${pluralRu(dmgKnown(prev5), 'бою', 'боях', 'боях')} из пяти)` : ''}.`,
        });
    }
    const careerRaw = career ? num(safeGet(career, 'avgDamage')) : null;
    // DH1126-FN07: карьерное среднее вне физического капа боя (20000)
    // — не факт, события vs-career нет.
    const careerDmg = careerRaw != null && careerRaw <= 20000 ? careerRaw : null;
    const sesDmg = dmgSlice(rs);
    if (
      careerDmg != null &&
      careerDmg > 0 &&
      sesDmg != null &&
      rs.length >= 5 &&
      dmgKnown(rs) >= 3
    ) {
      const pct = ((sesDmg - careerDmg) / careerDmg) * 100;
      if (Math.abs(pct) >= 15) {
        // Префиксные суммы урона: условие эпизода на каждом префиксе
        // считается за O(1), а не пересчётом всей сессии.
        const prefSum = [0];
        const prefCnt = [0];
        for (const r of rs) {
          prefSum.push(prefSum[prefSum.length - 1] + (r.damage != null ? r.damage : 0));
          prefCnt.push(prefCnt[prefCnt.length - 1] + (r.damage != null ? 1 : 0));
        }
        events.push({
          key:
            'vs-career@' +
            episodeStart(5, (n) => {
              if (prefCnt[n] < 3) return false;
              const p = ((prefSum[n] / prefCnt[n] - careerDmg) / careerDmg) * 100;
              return Math.sign(p) === Math.sign(pct) && Math.abs(p) >= 15;
            }) +
            (pct > 0 ? '-up' : '-down'),
          type: 'career',
          priority: 50,
          // DH1126-FN03: покрытие урона названо, среднее не выдаётся за всю сессию.
          text: `Сессия ${pct > 0 ? 'выше' : 'ниже'} карьеры по урону на ${Math.abs(Math.round(pct))}%: ${fmtDmgRu(sesDmg)} против средних ${fmtDmgRu(careerDmg)}${dmgKnown(rs) < rs.length ? ` (урон известен в ${fmtDmgRu(dmgKnown(rs))} ${pluralRu(dmgKnown(rs), 'бою', 'боях', 'боях')} из ${fmtDmgRu(rs.length)})` : ''}.`,
        });
      }
    }
    const last = rs[rs.length - 1];
    if (last.damage != null && rs.length >= 3) {
      // ПBB-230: максимум циклом; Math.max(...300k) — RangeError.
      let prevMax = null;
      let prevKnown = true;
      for (let i = 0; i < rs.length - 1; i++) {
        const d = rs[i].damage;
        if (d == null) prevKnown = false;
        else if (prevMax == null || d > prevMax) prevMax = d;
      }
      // П23CG-HC07: рекорд — только при известном уроне всех предыдущих
      // боёв (как в виджете); prevMax=0 — честный рекорд после нулей.
      if (prevKnown && prevMax != null && last.damage > prevMax)
        events.push({
          key: 'record-' + rs.length,
          type: 'record',
          priority: 80,
          text: `Рекорд сессии по урону: ${fmtDmgRu(last.damage)}${last.tank ? ' на ' + last.tank : ''}.`,
        });
    }
    if (rs.length % 10 === 0)
      events.push({
        key: 'milestone-' + rs.length,
        type: 'milestone',
        priority: 30,
        // DH1126-FN03: покрытие урона в milestone названо так же.
        text: `Сессия: ${fmtDmgRu(rs.length)} ${pluralRu(rs.length, 'бой', 'боя', 'боёв')}, винрейт ${fmtWr1(winSlice(rs))}%${sesDmg != null ? ', средний урон ' + fmtDmgRu(sesDmg) + (dmgKnown(rs) < rs.length ? ` (урон известен в ${fmtDmgRu(dmgKnown(rs))} ${pluralRu(dmgKnown(rs), 'бою', 'боях', 'боях')} из ${fmtDmgRu(rs.length)})` : '') : ''}.`,
      });
    events.sort((a, b) => b.priority - a.priority);
    return {
      events,
      battles: rs.length,
      streak: { win: lastWin, length: streak },
      winrate: r2(winSlice(rs)),
      avgDamage: sesDmg == null ? null : Math.round(sesDmg),
      // DH1126-FN03: знаменатель среднего урона — полями, не молчанием.
      damageKnown: dmgKnown(rs),
      damageBattles: rs.length,
    };
  }
  // Антиспам: одно событие — один показ, пауза между советами.
  // Cooldown действует для всех приоритетов: tilt не спамит поверх паузы
  // каждый следующий бой серии. Без nowMs берётся реальное время, а не
  // null/0 — иначе cooldown молча умирает.
  function shouldNotify(state, event, nowMs, cooldownMs) {
    const rawSt = state && typeof state === 'object' ? state : {};
    if (!event?.key) return { show: false, reason: 'no-event' };
    // П29RC29-RC05: антиспам принадлежит владельцу (аккаунт+регион+сессия);
    // чужое состояние не глушит событие, legacy без владельца истекает с cooldown.
    const owner = typeof event.owner === 'string' && event.owner ? event.owner.slice(0, 128) : null;
    const st = owner && rawSt.owner && rawSt.owner !== owner ? {} : rawSt;
    const seen = Array.isArray(st.seenKeys)
      ? st.seenKeys.slice(-100)
      : []; /* DH0906D16-ZS04 кап при чтении, не только при записи */
    const scopedKey = owner ? owner + '|' + event.key : event.key;
    // Legacy-ключи lossstreak-3/-4 кодировали длину серии: та же семья —
    // тот же эпизод. Новые ключи lossstreak@<начало> точны сами по себе.
    const family = (k) => {
      const m = /^(lossstreak|winstreak)-\d+$/.exec(String(k));
      return m ? m[1] : null;
    };
    const fam = family(event.key);
    // HZ18: строковые now/cooldown нормализуются в числа, не хранятся строкой.
    const now = num(nowMs) == null ? Date.now() : num(nowMs);
    const cd = num(cooldownMs) == null ? 5 * 60 * 1000 : Math.max(0, num(cooldownMs));
    const lastAt = num(safeGet(st, 'lastAt'));
    const legacyDup =
      !owner && seen.includes(event.key) && lastAt != null && (lastAt > now || now - lastAt < cd);
    if (
      (seen.includes(scopedKey) && (owner || legacyDup)) ||
      (fam &&
        seen.some(
          (k) =>
            family(owner ? String(k).split('|').pop() : k) === fam &&
            (!owner || String(k).startsWith(owner + '|')),
        ))
    )
      return { show: false, reason: 'duplicate' };
    // DH1126-FN05: будущий lastAt (откат часов/битый store) cooldown не
    // обходит — честный отказ, как при свежем lastAt (остаток FF01).
    if (lastAt != null && (lastAt > now || now - lastAt < cd))
      return { show: false, reason: 'cooldown' };
    return {
      show: true,
      nextState: {
        seenKeys: seen.concat(scopedKey).slice(-100),
        lastAt: now,
        owner: owner || st.owner || null,
      },
    };
  }
  return {
    num,
    clamp,
    safeGet,
    r2,
    pluralRu,
    normResults,
    sessionEvents,
    currentScore,
    shouldNotify,
  };
});
