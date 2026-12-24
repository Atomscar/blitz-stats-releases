// Blitz Stats 2.2.8, пакет П7 (А12 п.135–151): UI разбора боя,
// сессии и реплеев. Чистые HTML-строки; ctx даёт fmt/pct/esc и
// существующие цвета цифр (winrateColor/damageColor) — шкала та же,
// перекраски нет. Нет данных — «—», брендов чужих модов в UI нет.
((root) => {
  function esc(ctx, v) {
    // FXR04-230: ctx без esc/fmt/pct не роняет карточку — свои fallback'и.
    const raw = v == null ? '' : String(v);
    if (ctx && typeof ctx.esc === 'function') {
      try {
        return ctx.esc(raw);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    return raw
      .replace(
        /(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */,
        '',
      ) // П25CM-PR08
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : '')) // ПDH2354D15-RZ02
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;') // П28JF-ZP05
      .replace(/`/g, '&#96;');
  }
  function fmt(ctx, v) {
    if (ctx && typeof ctx.fmt === 'function') {
      try {
        return ctx.fmt(v);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    // ПDH0114D16-SU02: fallback равен центральному fmt — группировка
    // тысяч, локаль, малое ненулевое «<1», отрицательное «—», без
    // сырой десятичной точки в русском интерфейсе.
    const n = typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(v.trim()) ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
    if (n > 0 && n < 0.5) return '<1';
    const loc = decSep(ctx) === '.' ? 'en-US' : 'ru-RU';
    return Math.round(n).toLocaleString(loc);
  }
  // ПDH0114D16-SU02: десятичный half-up по строковой форме (1.025 -> 1,03),
  // не float-умножение; хвост нулей срезается как раньше, малое — «<0,01».
  function dec2(ctx, v) {
    const sep = decSep(ctx);
    if (v > 0 && v < 0.005) return '<0' + sep + '01';
    if (v < 0 && v > -0.005)
      return '>-0' + sep + '01'; /* DH2006D16-ZHX01 sweep: знак симметрично */
    const s = String(Number(Math.abs(v).toFixed(10))); // float-артефакт деления — не цифра
    const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return String((Math.sign(v) * Math.round(Math.abs(v) * 100)) / 100).replace('.', sep);
    const frac = (m[2] || '') + '000';
    let cents = Number(m[1]) * 100 + Number(frac.slice(0, 2));
    if (frac[2] >= '5') cents += 1;
    const t = Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
    return (v < 0 ? '-' : '') + t.replace('.', sep); // П29SS29-SS04 два знака всегда, хвостовой ноль не теряется
  }
  function val(ctx, v, max) {
    // CQ26: ujemne/absurdalne liczby to nie fakt.
    const cap = max == null ? 1e9 : max;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= cap ? fmt(ctx, v) : '—';
  }
  // FXR03-230: счётчики целочисленные, дробные бои/победы — не факт.
  function cnt(ctx, v, max) {
    const cap = max == null ? 1e9 : max;
    return Number.isSafeInteger(v) && v >= 0 && v <= cap ? fmt(ctx, v) : '—';
  }
  // П23AY-EF01: русская плюрализация по сырому числу (1 бой/2 боя/5 боёв).
  function pluralRu(n, one, few, many) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    if (!Number.isInteger(n)) return few; // П25CY-RA04 дробное — few, мусор — many
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  function str(v) {
    return typeof v === 'string' && v ? v : null;
  }
  // GD05-230: длинные строки из импорта не растягивают карточку.
  function clip(v, max) {
    const t = str(v);
    if (!t) return null;
    // ПDH0859-WP07: режем по графемам — флаг/ZWJ/combining не делятся.
    let pts;
    try {
      pts = [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(t)].map(
        (x) => x.segment,
      );
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      pts = [...t];
    }
    let used = 0;
    const kept = [];
    for (const g of pts) {
      const cost = [...g].length;
      if (used + cost > max) break;
      kept.push(g);
      used += cost;
    }
    return kept.length < pts.length ? kept.join('') + '…' : t;
  }
  // GD02-230: дата истории — реальный календарный день, не 2026-13-45.
  function validDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof v === 'string' ? v : '');
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return (
      d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
    );
  }
  function decSep(ctx) {
    // П29PD29-PD04: десятичный разделитель по локали интерфейса, как
    // центральные форматтеры exe (en — точка, ru/uk — запятая).
    const loc =
      (ctx && (ctx.locale || ctx.uiLocale)) || (typeof uiLocale === 'function' ? uiLocale() : '');
    return loc === 'en-US' || loc === 'en' ? '.' : ',';
  }
  function perBattle(ctx, v) {
    // FXR03-230: фрагов/засвета за бой не больше команды соперника (7).
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 7 ? dec2(ctx, v) : '—';
  }
  // ПBC1-230: данные из IPC/store после импорта/миграции не гарантированы:
  // null/не-объект — пустой объект, а не краш всей карточки.
  function obj(v) {
    return v && typeof v === 'object' ? v : {};
  }
  // Процент вне 0–100 (150% винрейта, −5% выживаемости) — не факт, а «—».
  function pctVal(v) {
    // HR10-230: только десятичная запись; '0x10'/'1e2' не винрейт.
    const n =
      typeof v === 'number'
        ? v
        : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())
          ? Number(v.trim())
          : null;
    return n != null && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  }
  // HR12-230: бросающий getter поля не вываливает всю карточку.
  function safeGet(o, key) {
    try {
      return o && typeof o === 'object' ? o[key] : undefined;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return undefined;
    }
  }
  function pctHtml(ctx, v) {
    const n = pctVal(v);
    if (n == null) return '—';
    if (ctx && typeof ctx.pct === 'function') {
      try {
        return ctx.pct(n);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    // ПDH0304D16-UC04: fallback капит край, как центральный pct и
    // section-p6-ui: 99,999 — «99,99%», не фабрикованные «100,00%».
    const t = dec2(ctx, n);
    const sep = decSep(ctx);
    if (n < 100 && t === '100' + sep + '00') return '99' + sep + '99%';
    if (n > 0 && t === '0' + sep + '00') return '<0' + sep + '01%';
    return t + '%'; // П29PD29-PD04 + ПDH0114D16-SU02 half-up
  }
  function safeColor(fn, arg) {
    if (typeof fn !== 'function') return 'inherit';
    try {
      const c = fn(arg);
      return typeof c === 'string' && /^[#a-zA-Z0-9(),.%\s-]+$/.test(c) ? c : 'inherit';
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return 'inherit';
    }
  }
  function winColor(ctx, v) {
    return safeColor(ctx?.winrateColor, pctVal(v));
  }
  function dmgColor(ctx, v) {
    return safeColor(ctx?.damageColor, v);
  }
  function countersHtml(ctx, a12) {
    const c = obj(safeGet(obj(a12), 'counters'));
    const last = obj(c.last);
    const ses = obj(c.session);
    return (
      '<div style="display:flex;gap:14px;flex-wrap:wrap">' +
      '<span>Последний бой: урон <b>' +
      val(ctx, last.damage, 30000) +
      '</b> · ассист <b>' +
      val(ctx, last.assisted, 30000) +
      '</b> · блок <b>' +
      val(ctx, last.blocked, 30000) +
      '</b>' +
      (last.assisted == null && last.blocked == null
        ? ' <span class="hint">(ассист и блок — только из реплея, API их не отдаёт)</span>'
        : '') +
      '</span>' +
      '<span>Сессия: урон <b>' +
      val(ctx, ses.damage) +
      '</b> · ассист <b>' +
      val(ctx, ses.assisted) +
      '</b> · блок <b>' +
      val(ctx, ses.blocked) +
      '</b></span></div>' +
      '<div class="hint" style="margin-top:4px">Источник: ' +
      esc(ctx, clip(c.source, 300) || '—') +
      '. ' +
      esc(ctx, clip(c.note, 500) || '') +
      '</div>'
    );
  }
  function rosterHtml(ctx, battle) {
    if (!battle || typeof battle !== 'object') {
      return '<div class="hint">Состав боя появится после импорта реплея .wotbreplay: включите слежение за папкой реплеев в настройках (по умолчанию выключено — нужно ваше согласие) или импортируйте файл вручную на вкладке «Сессия».</div>';
    }
    const teamHtml = (rawTeam) => {
      const t = obj(rawTeam);
      // ПРЕНД-H230: team/knownCount/фазы/серия — через esc/val, не сырыми в HTML.
      return (
        '<div style="flex:1;min-width:240px"><b>Команда ' +
        esc(ctx, t.team === 1 || t.team === 2 ? t.team : '—') +
        '</b>' +
        (pctVal(t.avgWinrate) != null
          ? ' · средний винрейт известных: <span style="color:' +
            winColor(ctx, t.avgWinrate) +
            ';font-weight:700">' +
            pctHtml(ctx, t.avgWinrate) +
            '</span> (' +
            // FE01: известных не больше, чем игроков в списке.
            val(
              ctx,
              Number.isInteger(t.knownCount) &&
                t.knownCount >= 0 &&
                t.knownCount <= (Array.isArray(t.players) ? t.players.length : 0)
                ? t.knownCount
                : null,
              100,
            ) +
            ')'
          : ' · винрейт игроков —') +
        '<div tabindex="0" role="region" aria-label="Состав команды: список игроков" style="max-height:calc(260px / var(--ui-zoom,1));overflow-y:auto;margin-top:6px;overscroll-behavior:contain">' +
        // FXR02-230: кап состава (команда 7, с запасом 30) — битый
        // импорт на 5000 игроков не раздувает DOM на мегабайт.
        (Array.isArray(t.players) ? t.players.slice(0, 30) : [])
          .map((rawPlayer) => {
            const p = obj(rawPlayer);
            return (
              '<div style="display:flex;gap:8px;justify-content:space-between;padding:2px 0">' +
              '<span>' +
              (clip(p.clanTag, 16) ? '[' + esc(ctx, clip(p.clanTag, 16)) + '] ' : '') +
              esc(ctx, clip(p.nickname, 64) || '—') +
              '</span><span>' +
              // EW27-230: tankId-obiekt nie daje [object Object].
              esc(
                ctx,
                clip(p.tankName, 64) ||
                  ((typeof p.tankId === 'number' &&
                    Number.isSafeInteger(p.tankId) &&
                    p.tankId > 0) ||
                  (typeof p.tankId === 'string' && p.tankId)
                    ? 'танк #' + p.tankId
                    : '—'),
              ) +
              '</span><span style="color:' +
              winColor(ctx, p.apiWinrate) +
              ';font-weight:700">' +
              pctHtml(ctx, p.apiWinrate) +
              '</span><span>' +
              cnt(ctx, p.apiBattles, 1000000) +
              '</span><span style="color:' +
              dmgColor(ctx, p.apiAvgDamage) +
              ';font-weight:700">' +
              val(ctx, p.apiAvgDamage, 20000) +
              '</span></div>'
            );
          })
          .join('') +
        (Array.isArray(t.players) && t.players.length > 30
          ? '<div class="hint">Показано 30 из ' +
            cnt(ctx, t.players.length, 1000000) +
            ' ' +
            pluralRu(t.players.length, 'игрока', 'игроков', 'игроков') +
            '.</div>' // FP05-230: группировка и склонение
          : '') +
        '</div></div>'
      );
    };
    return (
      '<div class="hint">' +
      esc(ctx, clip(battle.map, 64) || 'Карта —') +
      ' · ' +
      esc(ctx, clip(battle.mode, 64) || 'режим —') +
      ' · урон ' +
      val(ctx, battle.damage, 30000) +
      ' · ассист ' +
      val(ctx, battle.assisted, 30000) +
      ' · блок ' +
      val(ctx, battle.blocked, 30000) +
      ' · кредиты ' +
      val(ctx, battle.credits, 10000000) +
      ' · опыт ' +
      val(ctx, battle.xp, 20000) +
      '</div>' +
      '<div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:8px">' +
      (Array.isArray(battle.teams) ? battle.teams.slice(0, 4) : []).map(teamHtml).join('') +
      '</div>' +
      // GD04-230: пятая и далее команды не режутся молча.
      (Array.isArray(battle.teams) && battle.teams.length > 4
        ? '<div class="hint">Показано 4 из ' +
          battle.teams.length +
          ' ' +
          pluralRu(battle.teams.length, 'команды', 'команд', 'команд') +
          '.</div>'
        : '')
    );
  }
  function sessionHtml(ctx, a12) {
    const root = obj(a12);
    const s = obj(root.summary);
    const st = obj(root.streaks);
    const rec = obj(root.records);
    // EW26-230: wins > battles to nie fakt.
    // FXR01/FXR03-230: бои/победы — целые счётчики; при 0/битых боях
    // производные (винрейт, средние, выживаемость) не печатаются фактом.
    const battlesOk =
      Number.isSafeInteger(s.battles) && s.battles >= 0 && s.battles <= 1000000 ? s.battles : null;
    const winsOk =
      battlesOk != null && Number.isSafeInteger(s.wins) && s.wins >= 0 && s.wins <= battlesOk
        ? s.wins
        : null;
    const hasBattles = battlesOk != null && battlesOk > 0;
    // GD01-230: винрейт обязан сходиться с wins/battles (допуск на
    // округление хранения); расхождение — «—», не факт.
    const wrConsistent =
      winsOk == null ||
      !hasBattles ||
      pctVal(s.winrate) == null ||
      Math.abs(pctVal(s.winrate) - (100 * winsOk) / battlesOk) <= 0.6;
    const rows = [
      ['Бои', cnt(ctx, battlesOk, 1000000)],
      ['Победы', cnt(ctx, winsOk, 1000000)],
      [
        'Винрейт',
        !hasBattles || (winsOk == null && s.wins != null) || !wrConsistent
          ? '—'
          : pctHtml(ctx, s.winrate),
      ],
      ['Ср. урон', hasBattles ? val(ctx, s.avgDamage, 20000) : '—'],
      ['Ср. опыт', hasBattles ? val(ctx, s.avgXp, 10000) : '—'],
      ['Фраги за бой', hasBattles ? perBattle(ctx, s.avgFrags) : '—'],
      ['Засвет за бой', hasBattles ? perBattle(ctx, s.avgSpotted) : '—'],
      ['Сбитие захвата', hasBattles ? val(ctx, s.droppedCapture, 100) : '—'],
      ['Выживаемость', hasBattles ? pctHtml(ctx, s.survival) : '—'],
    ];
    // FE01: серия не длиннее сессии/побед/поражений и лучшей серии.
    const bestWinOk =
      Number.isInteger(st.bestWin) &&
      st.bestWin >= 0 &&
      (battlesOk == null || st.bestWin <= battlesOk) &&
      (winsOk == null || st.bestWin <= winsOk)
        ? st.bestWin
        : null;
    const streakCap =
      st.kind === 'W'
        ? Math.min(
            battlesOk == null ? Infinity : battlesOk,
            winsOk == null ? Infinity : winsOk,
            bestWinOk == null ? Infinity : bestWinOk,
          )
        : battlesOk != null && winsOk != null
          ? battlesOk - winsOk
          : battlesOk == null
            ? Infinity
            : battlesOk;
    const streakOk =
      Number.isInteger(st.n) &&
      st.n > 0 &&
      st.n <= streakCap &&
      (st.kind === 'W' || st.kind === 'L' || st.kind === 'D' || st.kind === 'N'); // AH234
    return (
      '<div style="display:flex;gap:14px;flex-wrap:wrap">' +
      rows.map((r) => '<span>' + r[0] + ': <b>' + r[1] + '</b></span>').join('') +
      '</div>' +
      '<div class="hint" style="margin-top:6px">Серия: ' +
      (streakOk
        ? st.kind === 'N'
          ? 'без побед ' + val(ctx, st.n) + ' ' + pluralRu(st.n, 'бой', 'боя', 'боёв') + ' подряд'
          : (st.kind === 'W' ? 'побед ' : st.kind === 'L' ? 'поражений ' : 'ничьих ') +
            val(ctx, st.n) +
            ' подряд'
        : '—') +
      ' · лучшая победная ' +
      val(ctx, bestWinOk) +
      ' · рекорды сессии: урон ' +
      val(ctx, rec.maxDamage, 30000) +
      ', опыт ' +
      val(ctx, rec.maxXp, 20000) +
      ', фраги ' +
      val(ctx, rec.maxFrags, 7) +
      '</div>' +
      (clip(st.tiltText, 500)
        ? '<div class="hint" style="color:var(--warn-ink)">' +
          esc(ctx, clip(st.tiltText, 500)) +
          '</div>'
        : '')
    );
  }
  function historyHtml(ctx, a12) {
    const root = obj(a12);
    const allDays = Array.isArray(root.history) ? root.history : [];
    const days = allDays.slice(0, 14);
    // FXR02-230: кап фаз — 5000 фаз не раздувают карточку.
    const allPhases = Array.isArray(root.phases) ? root.phases : [];
    const phases = allPhases.slice(0, 100);
    if (!days.length)
      return '<div class="hint">История по дням пока пуста: бои ещё не записаны в журнал — сыграйте бой при запущенном приложении, и день появится здесь.</div>';
    return (
      '<div tabindex="0" role="region" aria-label="История по дням: список" style="max-height:calc(220px / var(--ui-zoom,1));overflow-y:auto;overscroll-behavior:contain">' +
      days
        .map((rawDay) => {
          const d = obj(rawDay);
          return (
            '<div style="display:flex;gap:12px;justify-content:space-between;padding:2px 0"><span>' +
            esc(ctx, !validDate(d.date) ? '—' : d.date.split('-').reverse().join('.')) + // П28JR-KC05 русская дата, не ISO
            '</span><span>' +
            cnt(ctx, d.battles, 100000) +
            ' ' +
            pluralRu(d.battles, 'бой', 'боя', 'боёв') +
            '</span><span style="color:' +
            winColor(ctx, d.winrate) +
            ';font-weight:700">' +
            (Number.isSafeInteger(d.battles) && d.battles > 0 ? pctHtml(ctx, d.winrate) : '—') +
            '</span><span>ср. урон ' +
            (Number.isSafeInteger(d.battles) && d.battles > 0
              ? val(ctx, d.avgDamage, 20000)
              : '—') +
            '</span></div>'
          );
        })
        .join('') +
      '</div>' +
      (allDays.length > days.length
        ? '<div class="hint" style="margin-top:4px">Показано ' +
          fmt(ctx, days.length) + // П30XM06 группировка показанных дней
          ' из ' +
          fmt(ctx, allDays.length) + // П28JR-KC07 группировка
          ' ' +
          pluralRu(allDays.length, 'дня', 'дней', 'дней') + // П28JR-KC01 родительный после «из»
          '.</div>'
        : '') +
      (phases.length
        ? '<div class="hint" style="margin-top:6px">Фазы по 10 боёв: ' +
          phases
            .map((rawPhase) => {
              const p = obj(rawPhase);
              // GD03-230: диапазон from>to / дробный — не факт, фаза «—».
              const rangeOk =
                Number.isSafeInteger(p.from) &&
                Number.isSafeInteger(p.to) &&
                p.from >= 1 &&
                p.to >= p.from;
              return rangeOk
                ? cnt(ctx, p.from) + '–' + cnt(ctx, p.to) + ': ' + pctHtml(ctx, p.winrate)
                : '—';
            })
            .join(' · ') +
          (allPhases.length > phases.length
            ? ' · показано ' +
              fmt(ctx, phases.length) + // П30XM06 группировка фаз
              ' из ' +
              fmt(ctx, allPhases.length) +
              ' ' +
              pluralRu(allPhases.length, 'фазы', 'фаз', 'фаз')
            : '') +
          '</div>'
        : '')
    );
  }
  function a12Html(ctx, a12) {
    if (!a12 || typeof a12 !== 'object')
      return '<div class="hint">Разбор боя и сессии загружается.</div>';
    const comb = obj(safeGet(a12, 'combined'));
    const fc = obj(safeGet(a12, 'forecast'));
    const clan = obj(safeGet(a12, 'clan'));
    const rawHitlog = safeGet(a12, 'hitlog');
    const hitlog = rawHitlog && typeof rawHitlog === 'object' ? rawHitlog : null;
    return (
      '<div class="card"><h2 style="margin-top:0">🎯 Разбор боя и сессии</h2>' +
      countersHtml(ctx, a12) +
      '<div style="margin-top:12px"><b>Состав последнего боя из реплея</b>' +
      rosterHtml(ctx, safeGet(a12, 'lastBattle')) +
      '</div>' +
      (hitlog
        ? '<div class="hint" style="margin-top:8px">Хитлог боя: выстрелы ' +
          val(ctx, hitlog.shots) +
          ' · попадания ' +
          val(ctx, hitlog.hits) +
          ' · пробития ' +
          val(ctx, hitlog.penetrations) +
          '. ' +
          esc(ctx, clip(hitlog.note, 500) || '') +
          '</div>'
        : '') +
      '<div style="margin-top:12px"><b>Итоги сессии</b>' +
      sessionHtml(ctx, a12) +
      '</div>' +
      '<div style="margin-top:12px"><b>История по дням</b>' +
      historyHtml(ctx, a12) +
      '</div>' +
      '<div class="hint" style="margin-top:10px">Комбинированный урон по реплеям: средний ' +
      val(ctx, comb.avgCombined) +
      ' · лучший ' +
      val(ctx, obj(comb.best).combined) +
      '. ' +
      esc(ctx, clip(comb.note, 500) || '') +
      '</div>' +
      '<div class="hint">Прогноз до боя: ' +
      (fc.available === true
        ? esc(ctx, clip(fc.tankName, 64) || 'танк') +
          ' — ожидаемый урон ' +
          val(ctx, fc.expectedDamage) +
          ', ассист ' +
          val(ctx, fc.expectedAssisted) +
          '. ' +
          esc(ctx, clip(fc.note, 500) || '')
        : esc(ctx, clip(fc.note, 500) || '—')) +
      '</div>' +
      '<div class="hint">Клан-тег: ' +
      (clip(clan.tag, 32)
        ? '[' + esc(ctx, clip(clan.tag, 32)) + '] (' + esc(ctx, clip(clan.source, 64) || '—') + ')'
        : '— (' +
          esc(
            ctx,
            clip(clan.note, 200) ||
              'источник клан-тега недоступен: API аккаунта тег не отдаёт, реплея нет',
          ) +
          ')') +
      ' · Папка реплеев: ' +
      esc(ctx, clip(obj(safeGet(a12, 'watcher')).message, 500) || '—') +
      '</div>' +
      '</div>'
    );
  }
  root.SectionA12Ui = { a12Html: a12Html, rosterHtml: rosterHtml, sessionHtml: sessionHtml };
})(typeof self !== 'undefined' ? self : this);
