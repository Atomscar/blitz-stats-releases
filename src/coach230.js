// coach230.js — 2.3.0 пакет П3 (тренер): п.12 анти-тильт 2.0 (план и цели сессии, перерывы), п.69 сегментация боёв по типам, п.70 честная
// значимость с поправкой Бенджамини–Хохберга (adjusted p / q-значения; reject-форма уже есть в analytics229.bhFdr — здесь не дублируем её,
// а даём q-значения и человеческие вердикты для списка сравнений). Чистые функции, UMD. Нет данных — null, выводы не выдумываются. Фронт AD: форма sessionBattles {win,damage,tank,at}, ничья, карантин
// пустых/конфликтных строк, coverage, капы невозможного, точные цели.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Coach230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Санитарные границы одного боя Blitz: рекордный урон ~12k, 50k — с большим запасом; выше — не факт, а битые данные (null, не clamp).
  const MAX_DAMAGE = 50000;
  const MIN_BASELINE = 100;
  const MAX_FRAGS = 14; // CM13 как карантин session230
  function num(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    // JJ02/JJ03: числовая строка из синка — то же число, что win:'true' (IW45); мусор/пустая/экспонента — по-прежнему null. KH19-230: десятичная запятая локали ('61,95') — то же число.
    if (typeof v === 'string' && /^[+-]?\d+(?:[.,]\d+)?$/.test(v.trim())) {
      const n = Number(v.trim().replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  function count(v) {
    const n = num(v);
    return n != null && Number.isInteger(n) && n >= 0 ? n : null;
  }
  function round(v, d) {
    if (v == null) return null;
    const k = 10 ** (d || 0);
    const r = (Math.sign(v) * Math.round(Number(Math.abs(v).toFixed(10)) * k)) / k; // П29SS29-SS03 половина от нуля, снап артефакта
    return Number.isFinite(r) ? (r === 0 ? 0 : r) : v;
  }
  function safeGet(obj, key) {
    try {
      return obj == null ? undefined : obj[key];
    } catch {
      return undefined;
    }
  }
  function isRow(r) {
    return !!r && typeof r === 'object' && !Array.isArray(r);
  }
  function damageOf(v) {
    const n = count(v);
    return n != null && n <= MAX_DAMAGE ? n : null;
  }
  // Исход боя: 'win'|'loss'|'draw'|null; 'conflict' — win и result противоречат друг другу, такой строке не верим целиком.
  function outcomeOf(r) {
    const win = safeGet(r, 'win');
    const resultRaw = safeGet(r, 'result');
    const result = typeof resultRaw === 'string' ? resultRaw.trim().toLowerCase() : null;
    // FC01: victory/defeat — тот же словарь, что trend/cusum/sprt. KH20-230: won/lost/drawn и русский словарь — известные исходы.
    const res = [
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
    ] /* DH0026D17-ZKY02 */
      .includes(result) /* DH1726D16-ZFT02 lose ниже */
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
          ] /* DH0026D17-ZKY02 */
            .includes(result)
        ? 'loss'
        : [
              'draw',
              'draws',
              'drawn',
              'ничья',
              'ничьи',
              'ничей',
              'нічия',
              'нічиї',
            ] /* DH0026D17-ZKY02 */
              .includes(result)
          ? 'draw'
          : null;
    // IW45/JJ01: win:1/'1'/'true'/' TRUE '/' False ' — тот же исход, что result/widget (trim+lowercase), как advice-facts winValue.
    const winNorm = typeof win === 'string' ? win.trim().toLowerCase() : win;
    const winBool =
      winNorm === true || winNorm === 1 || winNorm === '1' || winNorm === 'true'
        ? true
        : winNorm === false || winNorm === 0 || winNorm === '0' || winNorm === 'false'
          ? false
          : null;
    if (winBool != null && res) {
      // B23-230: канон session-core230 — ничья с win:false согласована.
      if (res === 'draw' && !winBool) return 'draw';
      if ((winBool && res !== 'win') || (!winBool && res !== 'loss')) return 'conflict';
      return res;
    }
    if (res) return res;
    if (winBool === true) return 'win';
    if (winBool === false) return 'loss';
    return null;
  }
  // Календарная валидация ISO-даты: Date.parse катит 2026-02-31 на 2026-03-03 — несуществующая дата обязана дать null, а не выдуманный
  // перерыв. DI24: не-ISO строки ('31 Feb 2026') Date.parse катит так же — принимаем только ISO, остальное null (время боя неизвестно).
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
    ) {
      // П28KY28-LB04 зона обязательна, смещение -12:00..+14:00
      return null;
    }
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (
      probe.getUTCFullYear() !== y ||
      probe.getUTCMonth() !== mo - 1 ||
      probe.getUTCDate() !== d
    ) {
      return null;
    }
    const t = Date.parse(s.trim());
    return Number.isFinite(t) ? t : null;
  }
  function epochMs(v) {
    let t = num(v);
    // FC02: epoch строкой цифр — известное время, не неизвестность.
    if (t == null && typeof v === 'string' && /^\d+$/.test(v.trim())) t = Number(v.trim());
    if (t == null && typeof v === 'string') t = parseDateStrict(v);
    if (t == null && v && typeof v === 'object') {
      const gt = safeGet(v, 'getTime');
      if (typeof gt === 'function') {
        try {
          t = num(gt.call(v));
        } catch {
          t = null;
        }
      }
    }
    if (!Number.isFinite(t) || t <= 0) return null;
    // IW46: граница s/ms непрерывна: секунды боя ~1.7e9, мс ~1.7e12; порог 1e10 не превращает 99999999999 в год 5138.
    if (t < 10000000000) t *= 1000;
    return t;
  }
  // Время боя: ts (реплеи), at (sessionBattles — живая форма wiring230), date (старые записи). Первое валидное из трёх.
  function tsOf(r) {
    for (const key of ['ts', 'at', 'date']) {
      const t = epochMs(safeGet(r, key));
      if (t != null) return t;
    }
    return null;
  }
  // Валидный бой: объект с известным исходом или валидным уроном. {}, [], {tank:'…'} и конфликтные строки боями не считаются.
  function normalizeRow(r) {
    if (!isRow(r)) return null;
    const outcome = outcomeOf(r);
    if (outcome === 'conflict') return null;
    const damage = damageOf(safeGet(r, 'damage'));
    if (outcome == null && damage == null) return null;
    return {
      outcome: outcome,
      win: outcome === 'win' ? true : outcome === 'loss' ? false : null,
      damage: damage,
      ts: tsOf(r),
    };
  }
  function normIdKey(v) {
    // HY02/26+P11: 0/'0.0'/1.5/-5 — не id; 1e21/'1e21'/строка — один бой.
    if (v == null || v === '') return null;
    if (typeof v === 'bigint') return v > 0n ? v.toString() : null;
    if (typeof v !== 'number' && typeof v !== 'string') return null;
    if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? BigInt(v).toString() : null;
    const t = v.trim();
    if (!t || /^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null; // П28NR28DH-NR03 placeholder-метка — не идентичность, как 0 (JN26)
    // JT-230 как session: '0x10' === 16, '5.' === 5.
    const hx = /^[+-]?0[xX][0-9a-fA-F]+$/.test(t) ? BigInt(t.replace(/^\+/, '')) : null;
    if (hx != null) return hx > 0n ? hx.toString() : null;
    if (/^[+-]?0*[1-9]\d*\.000$/.test(t))
      return null; /* ПDH2346D16-ZKP01 тысячная точка «10.000» неоднозначна (MF01), не 10 */
    const m = /^([+-]?\d+)(?:\.0*)?$/.exec(t);
    if (m) return BigInt(m[1]) > 0n ? BigInt(m[1]).toString() : null;
    const e = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
    if (e) {
      const fr = e[3] != null ? e[3] : e[4] || '';
      const d = ((e[2] || '') + fr).replace(/^0+/, '');
      const sh = Number(e[5]) - fr.length;
      if (!d || e[1] === '-' || sh > 10000) return null;
      if (sh >= 0) return d + '0'.repeat(sh);
      const cut = d.length + sh;
      return cut > 0 && /^0*$/.test(d.slice(cut)) ? d.slice(0, cut) : null;
    }
    if (/^[+-]?(\d+\.\d+|\.\d+)$/.test(t)) return null;
    return t;
  }
  function validRows(rows) {
    if (!Array.isArray(rows)) return [];
    const out = [];
    const seenIds = new Map();
    const conflictIds = new Set(); // П26DX-230 (TK05)
    let rowsLenZLR = 0;
    try {
      rowsLenZLR = rows.length;
    } catch {
      rowsLenZLR = 0;
    }
    for (let ri = 0; ri < rowsLenZLR; ri++) {
      /* ZLR07 бросающий length */
      const r = safeGet(rows, ri); // HY10: бросающий getter элемента — пропуск
      const n = normalizeRow(r);
      if (!n) continue;
      // CM11: один arenaId = один бой, сколько бы копий ни пришло. IW44: arenaId=0 — placeholder, а не идентичность: тогда id.
      let key = isRow(r) ? normIdKey(safeGet(r, 'arenaId')) : null;
      if (key == null && isRow(r)) key = normIdKey(safeGet(r, 'id'));
      // DI23: канонизация как session230.normId — '001' === 1 === '1'; объект/bool — не id (String({}) коллидировал у всех битых).
      if (key != null) {
        // П26DX-230 (TK05): конфликтный дубль id — карантин целиком.
        const sig = n.outcome + '|' + n.damage;
        if (conflictIds.has(key)) continue;
        if (seenIds.has(key)) {
          if (seenIds.get(key) !== sig) {
            conflictIds.add(key);
            const ix = out.findIndex((x) => x.key === key);
            if (ix >= 0) out.splice(ix, 1);
          }
          continue;
        }
        seenIds.set(key, sig);
      }
      out.push({ raw: r, row: n, key });
    }
    return out;
  }
  function pluralRu(n, one, few, many) {
    // П23J-AZ: дробное — «1,5 боя», отрицательное по модулю, bool/мусор — many.
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    if (!Number.isInteger(n)) return few;
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  // ---------- п.12: анти-тильт 2.0 — план сессии ----------
  // results — бои сессии по возрастанию времени   ({win|result, damage, ts|at|date}). goals — {battles, winrate, avgDamage} (любое поле может отсутствовать).
  // opts — {nowMs, breakAfterLosses=3, breakGapMins=10, longSessionBattles=25}. nowMs: если последний бой был давно (>= перерыва), перерыв уже сделан —
  // старая серия поражений не приказывает перерыв «сейчас».
  function sessionPlan(results, goals, opts) {
    const o = isRow(opts) ? opts : {};
    // FU03/FU04: опции вне разумных пределов — дефолт, не факт: breakGapMins=1e-9 делал серию «stale» через секунду, а breakAfterLosses=1e308 — nextCheckpointIn=1e308.
    const breakRaw = count(safeGet(o, 'breakAfterLosses'));
    const breakAfter = breakRaw != null && breakRaw >= 1 && breakRaw <= 1000 ? breakRaw : 3;
    const gapRaw = num(safeGet(o, 'breakGapMins'));
    const gapMins = gapRaw != null && gapRaw >= 1 && gapRaw <= 10080 ? gapRaw : 10;
    const longRaw = count(safeGet(o, 'longSessionBattles'));
    const longAt = longRaw != null && longRaw >= 1 && longRaw <= 10000 ? longRaw : 25;
    const nowRaw = safeGet(o, 'nowMs');
    const nowMs = epochMs(nowRaw);
    // HY05: nowMs задан, но битый ('false') — свежесть не доказана, а не «проверки свежести нет»: перерыв по старым боям не приказываем.
    const nowInvalid = nowRaw != null && nowMs == null;
    // CM12: бои из будущего не приказывают перерыв сейчас.
    const list = validRows(results)
      .map((x) => x.row)
      .filter((r) => nowMs == null || r.ts == null || r.ts <= nowMs + 5 * 60000);
    // DI22: серия и sinceBreak — по хронологии, не по порядку массива (newest-first лента давала lossStreak=0 при трёх свежих поражениях).
    // EL08-230: смешанные ts — ориентацию ленты выводим из известных меток: строго убывающие известные ts = newest-first, разворачиваем целиком (строки без ts сохраняют место относительно соседей).
    if (list.length > 1 && !list.every((r) => r.ts != null)) {
      const knownTs = list.filter((r) => r.ts != null).map((r) => r.ts);
      const desc =
        knownTs.length > 1 &&
        knownTs.every((t, i) => i === 0 || t <= knownTs[i - 1]) &&
        knownTs.some((t, i) => i > 0 && t < knownTs[i - 1]);
      if (desc) list.reverse();
    }
    if (list.length > 1 && list.every((r) => r.ts != null)) {
      list
        .map((r, i) => [r, i])
        .sort((a, b) => a[0].ts - b[0].ts || a[1] - b[1])
        .forEach(([r], i) => {
          list[i] = r;
        });
    }
    const battles = list.length;
    const known = list.filter((r) => r.outcome != null).length;
    const wins = list.filter((r) => r.outcome === 'win').length;
    // JJ05: известные ts не монотонны в порядке массива и есть строки без ts — позиция безвременных строк не доказана, серия считается
    // только по хронологии известных (невозможная серия 3 не приказывает перерыв). Монотонная лента доверяет относительному порядку.
    let streakList = list;
    if (list.length > 1 && !list.every((r) => r.ts != null)) {
      const knownRows = list.filter((r) => r.ts != null);
      const tsSeq = knownRows.map((r) => r.ts);
      const asc = tsSeq.every((t, i) => i === 0 || t >= tsSeq[i - 1]);
      const desc = tsSeq.every((t, i) => i === 0 || t <= tsSeq[i - 1]);
      if (knownRows.length > 1 && !asc && !desc) {
        streakList = knownRows.slice().sort((a, b) => a.ts - b.ts);
      }
    }
    let lossStreak = 0;
    for (let i = streakList.length - 1; i >= 0 && streakList[i].outcome === 'loss'; i--)
      lossStreak++;
    let winStreak = 0;
    for (let i = streakList.length - 1; i >= 0 && streakList[i].outcome === 'win'; i--) winStreak++;
    // Боёв без перерыва: от последнего разрыва >= gapMins до конца. Разрыв виден и через бои без ts: сравниваем соседние известные ts.
    let sinceBreak = battles;
    let prevKnown = -1;
    for (let i = 0; i < battles; i++) {
      if (list[i].ts == null) continue;
      if (prevKnown >= 0 && list[i].ts - list[prevKnown].ts >= gapMins * 60000) {
        sinceBreak = battles - i;
      }
      prevKnown = i;
    }
    // ПCG6-230: свежесть — по максимальному ts, не по последнему элементу массива (строки могут быть не отсортированы).
    const lastTs = list.reduce(
      (acc, r) => (r.ts != null && (acc == null || r.ts > acc) ? r.ts : acc),
      null,
    );
    const stale = nowMs != null && lastTs != null && nowMs - lastTs >= gapMins * 60000;
    if (stale) sinceBreak = 0;
    // DI24: nowMs задан, а времени боёв нет/битое (не-ISO дата -> null): свежесть серии не доказана — перерыв «сейчас» не приказываем.
    const freshnessUnknown = battles > 0 && (nowInvalid || (nowMs != null && lastTs == null));
    const dmg = list.map((r) => r.damage).filter((v) => v != null);
    const damageKnown = dmg.length;
    let avgRaw = null;
    dmg.forEach((v, i) => {
      avgRaw = avgRaw == null ? v : avgRaw + (v - avgRaw) / (i + 1);
    });
    const avgExact = avgRaw != null && Number.isFinite(avgRaw) ? avgRaw : null;
    const avgDamage = avgExact != null ? round(avgExact, 1) : null;
    // Ничья — известный результат: винрейт считается по всем боям.
    const winrateExact = battles && known === battles ? (100 * wins) / battles : null;
    const winrate = winrateExact != null ? round(winrateExact, 2) : null;
    const g = isRow(goals) ? goals : {};
    // Цель сравнивается по ТОЧНОМУ значению, не по округлённому показу, и не выполняется при неполном покрытии данных.
    function goal(key, current, exact, target, knownCount) {
      const t = num(target);
      if (t == null || t <= 0) return null;
      if (key === 'battles' && (!Number.isInteger(t) || t > 1000000)) return null;
      if (key === 'winrate' && t > 100) return null;
      if (key === 'avgDamage' && t > MAX_DAMAGE) return null;
      const complete = knownCount == null || knownCount === battles;
      const doneGoal = complete && exact != null && exact >= t;
      // П23BX-GR06: невыполненная цель не печатается как «60 / 60,
      // осталось 0» — показ не округляется до цели и в ноль.
      const shownCurrent =
        !doneGoal && exact != null && current != null && current >= t && exact < t
          ? Math.floor(exact * 10000) / 10000
          : current;
      const rawLeft = exact == null ? null : Math.max(0, t - exact);
      const shownLeft =
        rawLeft == null || !complete
          ? null
          : rawLeft > 0 && round(rawLeft, 2) === 0
            ? round(rawLeft, 4)
            : round(rawLeft, 2);
      return {
        key: key,
        current: shownCurrent,
        target: t,
        done: doneGoal,
        // IK21-230: неполное покрытие — left неизвестен, не 0.
        left: shownLeft,
        known: knownCount == null ? battles : knownCount,
        battles: battles,
      };
    }
    const goalList = [
      goal('battles', battles, battles, safeGet(g, 'battles'), null),
      goal('winrate', winrate, winrateExact, safeGet(g, 'winrate'), known),
      goal('avgDamage', avgDamage, avgExact, safeGet(g, 'avgDamage'), damageKnown),
    ].filter(Boolean);
    let action = 'continue';
    let reason = 'серия и темп в норме';
    if (!stale && !freshnessUnknown && lossStreak >= breakAfter) {
      action = 'break';
      reason =
        lossStreak +
        ' ' +
        pluralRu(lossStreak, 'поражение', 'поражения', 'поражений') +
        ' подряд — перерыв 5–10 минут';
    } else if (!stale && !freshnessUnknown && sinceBreak >= longAt) {
      action = 'break';
      reason =
        sinceBreak +
        ' ' +
        pluralRu(sinceBreak, 'бой', 'боя', 'боёв') +
        ' без перерыва — перерыв, потом свежая серия';
    } else if (!stale && !freshnessUnknown && goalList.length && goalList.every((x) => x.done)) {
      // IK22-230 GG18: цели вчерашней сессии выполнены — факт в goals[], но действие «заканчивай сейчас» устаревшей сессии не приказываем.
      action = 'goal-done';
      reason = 'цели сессии выполнены — можно заканчивать на хорошей ноте';
    } else if (stale && battles) {
      reason = 'последний бой был давно — перерыв уже сделан';
    }
    // Следующая контрольная точка: ближайшая из серии/длины/целей.
    let nextCheckpointIn = 0;
    if (action === 'continue') {
      const candidates = [breakAfter - lossStreak, longAt - sinceBreak];
      for (const gl of goalList) {
        if (gl.done) continue;
        candidates.push(gl.key === 'battles' ? Math.max(1, gl.target - battles) : 1);
      }
      nextCheckpointIn = Math.min(1000000, Math.max(1, Math.min.apply(null, candidates)));
    }
    return {
      battles: battles,
      wins: wins,
      known: known,
      winrate: winrate,
      avgDamage: avgDamage,
      damageKnown: damageKnown,
      damageCoverage: battles ? round(damageKnown / battles, 3) : null,
      lossStreak: lossStreak,
      winStreak: winStreak,
      sinceBreak: sinceBreak,
      goals: goalList,
      action: action,
      reason: reason,
      nextCheckpointIn: nextCheckpointIn,
    };
  }

  // ---------- п.69: сегментация боёв по типам ----------
  // Правила детерминированы и подписаны; baseline — карьерный ср. урон игрока (без него тип по урону честно не определяется -> 'unknown',
  // кроме support/anchor по ассисту/блоку относительно собственного урона). Керри важнее поддержки: большой урон+победа не маскируется ассистом.
  const TYPE_LABELS = Object.freeze({
    carry: 'Керри',
    support: 'Поддержка',
    anchor: 'Якорь (блок)',
    solid: 'Ровный бой',
    quiet: 'Тихий бой',
    collapse: 'Провал',
    unknown: 'Не определён',
  });
  const TYPE_ORDER = ['carry', 'support', 'anchor', 'solid', 'quiet', 'collapse', 'unknown'];
  function classifyBattle(row, baselineAvgDamage) {
    if (!isRow(row)) return 'unknown';
    const outcome = outcomeOf(row);
    if (outcome === 'conflict') return 'unknown';
    const dmg = damageOf(safeGet(row, 'damage'));
    const base = num(baselineAvgDamage);
    const baseOk = base != null && base >= MIN_BASELINE && base <= MAX_DAMAGE;
    const assistedRaw = safeGet(row, 'assisted');
    const blockedRaw = safeGet(row, 'blocked');
    const assisted = damageOf(assistedRaw);
    const blocked = damageOf(blockedRaw);
    // EL09-230: невозможный assisted/blocked — карантин строки, а не тихое игнорирование с классификацией по остатку.
    if ((assistedRaw != null && assisted == null) || (blockedRaw != null && blocked == null))
      return 'unknown';
    const fragsIn = safeGet(row, 'frags');
    const fragsRaw = count(fragsIn);
    const frags = fragsRaw != null && fragsRaw <= MAX_FRAGS ? fragsRaw : null;
    // FC19: невозможные frags — карантин, как assisted/blocked (EL09).
    if (fragsIn != null && frags == null) return 'unknown';
    const win = outcome === 'win';
    if (dmg != null && baseOk && dmg / base >= 1.5 && (win || (frags != null && frags >= 3))) {
      return 'carry';
    }
    if (dmg != null) {
      if (blocked != null && blocked >= Math.max(800, dmg)) return 'anchor';
      if (assisted != null && assisted >= Math.max(600, dmg * 0.6)) return 'support';
    }
    if (dmg == null || !baseOk) return 'unknown';
    const ratio = dmg / base;
    if (ratio < 0.4 && outcome === 'loss') return 'collapse';
    if (ratio < 0.7) return 'quiet';
    return 'solid';
  }
  function clusterBattles(rows, baselineAvgDamage) {
    const valid = validRows(rows);
    const by = {};
    for (const x of valid) {
      // HY14: damage/исход — из нормализованного снимка (читались один раз); classify по raw перечитывал getter и тип расходился со средним.
      const type = classifyBattle(
        {
          result: x.row.outcome,
          damage: x.row.damage,
          assisted: safeGet(x.raw, 'assisted'),
          blocked: safeGet(x.raw, 'blocked'),
          frags: safeGet(x.raw, 'frags'),
        },
        baselineAvgDamage,
      );
      const b = by[type] || {
        type: type,
        label: TYPE_LABELS[type],
        battles: 0,
        wins: 0,
        known: 0,
        damageSum: 0,
        damageKnown: 0,
      };
      by[type] = b;
      b.battles++;
      if (x.row.outcome != null) b.known++;
      if (x.row.outcome === 'win') b.wins++;
      if (x.row.damage != null) {
        b.damageSum += x.row.damage;
        b.damageKnown++;
      }
    }
    return Object.values(by)
      .map((b) => ({
        type: b.type,
        label: b.label,
        battles: b.battles,
        // Доля точная, без округления: сумма долей обязана быть 1.
        share: valid.length ? b.battles / valid.length : null,
        wins: b.wins,
        known: b.known,
        winrate: b.known ? round((100 * b.wins) / b.known, 2) : null,
        damageKnown: b.damageKnown,
        damageCoverage: b.battles ? round(b.damageKnown / b.battles, 3) : null,
        avgDamage:
          b.damageKnown && Number.isFinite(b.damageSum)
            ? round(b.damageSum / b.damageKnown, 1)
            : null,
      }))
      .sort(
        (a, b) => b.battles - a.battles || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type),
      );
  }

  // ---------- п.70: BH adjusted p (q-значения) ----------
  // Классическая процедура: q(i) = min over j>=i of (m/j * p(j)), монотонно. q НЕ округляется: округление давало q<p, q=0 и ложную значимость на
  // границе уровня. Показ округляет потребитель, сравнение — точное.
  function bhAdjusted(pvals) {
    if (!Array.isArray(pvals)) return null;
    let p;
    try {
      // CM10: sparse — не плотный список p, честный null.
      p = [];
      for (let i = 0; i < pvals.length; i++) {
        if (!(i in pvals)) return null;
        // p-значение строкой — не факт (AD-P3/GG-P04), в отличие от sync-чисел боя/целей выше.
        const pv = typeof pvals[i] === 'number' && Number.isFinite(pvals[i]) ? pvals[i] : null;
        p.push(pv === 0 ? 0 : pv); // FU21: -0 не q-значение
      }
    } catch {
      return null;
    }
    if (p.some((v) => v == null || v < 0 || v > 1)) return null;
    const m = p.length;
    if (!m) return [];
    const order = p.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const adj = new Array(m);
    let running = 1;
    for (let rank = m; rank >= 1; rank--) {
      running = Math.min(running, (order[rank - 1][0] * m) / rank);
      const qv = Math.max(order[rank - 1][0], Math.min(1, running));
      adj[order[rank - 1][1]] = qv === 0 ? 0 : qv;
    }
    return adj;
  }
  // comparisons: [{label, p}] -> те же + q + вердикт при уровне qLevel. Одно сравнение поправка не меняет — это честно видно по q == p.
  // Мусор на входе (не-массив, не-объекты, невалидный уровень) — null целиком, а не молчаливая замена/выбрасывание со сдвигом индексов.
  function significanceVerdicts(comparisons, qLevel) {
    if (!Array.isArray(comparisons)) return null;
    let q = 0.05;
    if (qLevel !== undefined) {
      const level = num(qLevel);
      if (level == null || level <= 0 || level >= 1) return null;
      q = level;
    }
    const list = [];
    let cmpLenZLR = 0;
    try {
      cmpLenZLR = comparisons.length;
    } catch {
      return null;
    }
    for (let ci2 = 0; ci2 < cmpLenZLR; ci2++) {
      /* ZLR07 */
      const c = safeGet(comparisons, ci2); // HY25: getter элемента — null, не throw
      if (!isRow(c)) return null;
      const label = safeGet(c, 'label');
      const p = safeGet(c, 'p');
      // Бросающий геттер неотличим от отсутствующего поля через safeGet; p при этом невалиден и bhAdjusted вернёт null — честный отказ. IW47: label — данные снаружи: cap + scrub секретов.
      list.push({
        label:
          typeof label === 'string'
            ? label
                // KH21-230: Basic/Bearer раньше именованного regex, иначе Authorization: съедает только схему, токен остаётся.
                .replace(
                  /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
                  '$1=[скрыто]',
                ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
                .replace(
                  /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
                  '[скрыто: ключ]',
                ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
                .replace(/\b(?:Basic|Bearer)\s+\S+/gi, '[скрыто]')
                .replace(
                  // JJ22: секрет без двоеточия ('password hunter2', 'api key abc123') — тот же секрет, что с ':'/'='.
                  /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)(?:\s*[:=]|\s))([A-Za-z0-9_-]{0,64}(?:api[_ -]?key|application[_-]?id|access[_-]?token|token|password|passwd|secret|auth|session|cookie|bearer|jwt|licen[cs]e(?:[_-]?key)?|private[_-]?key)[A-Za-z0-9_-]{0,64})(?:\s*[:=]\s*|\s+)[^\s"',;&}]+/gi, // KX08-230
                  '$1=[скрыто]',
                )
                // KH21-230: Basic/license/пароль/e-mail в label — вон.
                .replace(/(?:пароль|токен|секрет)\s*[:=]\s*\S+/gi, '[скрыто]')
                .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто]')
                .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
                .slice(0, 200)
            : null,
        p: p,
      });
    }
    const adj = bhAdjusted(list.map((c) => c.p));
    if (adj == null) return null;
    return list.map((c, i) => ({
      label: c.label,
      p: num(c.p) === 0 ? 0 : num(c.p), // IK23-230: -0 как q
      q: adj[i],
      significant: adj[i] <= q,
      verdict:
        adj[i] <= q
          ? 'значимо после поправки на множественные сравнения'
          : 'не значимо после поправки — разница может быть шумом',
    }));
  }

  return Object.freeze({
    sessionPlan: sessionPlan,
    classifyBattle: classifyBattle,
    clusterBattles: clusterBattles,
    bhAdjusted: bhAdjusted,
    significanceVerdicts: significanceVerdicts,
    // Копия наружу: внешняя запись не переподписывает кластеры, а freeze на экспорте ломал бы strict-потребителей присваиванием.
    TYPE_LABELS: Object.assign({}, TYPE_LABELS),
  });
});
