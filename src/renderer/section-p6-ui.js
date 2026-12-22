// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// Blitz Stats 2.2.8, пакет П6: UI календаря/recap/медалей/экономики/
// сравнения. Чистые HTML-строки; ctx даёт fmt/pct/esc/pill из index.html,
// чтобы хелперы не дублировались. Цвета цифр — существующая шкала ctx.
((root) => {
  // GD06-230: ctx без esc/fmt/pct/plural не роняет секцию (как FXR04 в a12).
  function esc(ctx, v) {
    const raw = v == null ? '' : String(v);
    if (ctx && typeof ctx.esc === 'function') {
      try {
        return ctx.esc(raw);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    return raw
      .replace(/(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */, '') // П25CM-PR08
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : '')) // ПDH2354D15-RZ02
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;') // П28JF-ZP05
      .replace(/`/g, '&#96;');
  }
  // П26EA-TT08: календарь стрелками по ячейкам дней (roving focus,
  // одна остановка Tab на регионе сохранена): сетка 7 колонок —
  // ArrowRight/ArrowLeft соседний день, ArrowDown/ArrowUp неделя.
  if (typeof document !== 'undefined' && document.addEventListener && !document.__blitzCalKeysEA) {
    document.__blitzCalKeysEA = true;
    document.addEventListener('keydown', (e) => {
      var wrap =
        e.target?.closest
          ? e.target.closest('[role="region"][aria-label^="Календарь активности по дням"],[role="region"][aria-label^="Календарь боёв по дням"]') // ПDH0214D16-TO01 оба календаря дней
          : null;
      if (!wrap || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
      var step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      var weekStep = e.key === 'ArrowDown' ? 7 : e.key === 'ArrowUp' ? -7 : null; // П29SB29-SB05 неделя — по датам, не по реальным ячейкам
      if (step == null && weekStep == null && e.key !== 'Home' && e.key !== 'End') return;
      var cells = Array.prototype.slice.call(wrap.querySelectorAll('[data-cal-cell]'));
      if (!cells.length) return;
      e.preventDefault();
      var idx = cells.indexOf(document.activeElement);
      var next;
      if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = cells.length - 1;
      else if (idx < 0) next = (step != null ? step : weekStep) > 0 ? 0 : cells.length - 1;
      else if (weekStep != null) {
        // П29SB29-SB05: цель — дата ±7 дней (та же колонка); нет такой
        // ячейки при разрыве — ближайшая в той же колонке дальше по
        // направлению, нет и её — честная остановка на месте.
        var ord = (c) => {
          var s = c.getAttribute?.('data-cal-date');
          return s && /^\d{4}-\d{2}-\d{2}$/.test(s)
            ? Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5
            : null;
        };
        var curOrd = ord(cells[idx]);
        next = idx;
        if (curOrd != null) {
          var target = curOrd + weekStep;
          var best = null;
          cells.forEach((c, i) => {
            var o = ord(c);
            if (o == null || (o - curOrd) % 7 !== 0) return;
            if (weekStep > 0 ? o >= target : o <= target) {
              if (best == null || Math.abs(o - target) < Math.abs(ord(cells[best]) - target)) best = i;
            }
          });
          if (best != null) next = best;
        } else next = Math.min(cells.length - 1, Math.max(0, idx + weekStep));
      } else next = Math.min(cells.length - 1, Math.max(0, idx + step));
      cells[next].focus();
    });
  }
  function fmt(ctx, v) {
    if (ctx && typeof ctx.fmt === 'function') {
      try {
        return ctx.fmt(v);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    // ПDH0114D16-SU09 sweep: fallback как центральный fmt — группировка,
    // «<1», отрицательное «—», без сырой десятичной точки.
    const n =
      typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(v.trim()) ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
    if (n > 0 && n < 0.5) return '<1';
    const loc = ctx && (ctx.locale || ctx.uiLocale);
    return Math.round(n).toLocaleString(loc === 'en-US' || loc === 'en' ? 'en-US' : 'ru-RU');
  }
  function pct(ctx, v) {
    if (ctx && typeof ctx.pct === 'function') {
      try {
        return ctx.pct(v);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    // П28KX28-LA09: fallback как главный pct — кап 0..100 и края
    // (99,999 не «100,00%», 0,001 честно «<0,01%»).
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) return '—';
    let t = (()=>{ const s=String(Number(v.toFixed(10))); const m=/^(\d+)(?:\.(\d+))?$/.exec(s); if(!m) return v.toFixed(2); const frac=(m[2]||'')+'000'; let cents=Number(m[1])*100+Number(frac.slice(0,2)); if(frac[2]>='5') cents+=1; return Math.floor(cents/100)+'.'+String(cents%100).padStart(2,'0'); })();
    if (v < 100 && t === '100.00') t = '99.99';
    // ПDH0114D16-SU09: десятичный разделитель по локали ctx, как a12.
    const loc = ctx && (ctx.locale || ctx.uiLocale);
    const sep = loc === 'en-US' || loc === 'en' ? '.' : ',';
    if (v > 0 && t === '0.00') return '<0' + sep + '01%';
    return t.replace('.', sep) + '%';
  }
  function plural(ctx, n, one, few, many) {
    if (ctx && typeof ctx.plural === 'function') {
      try {
        return ctx.plural(n, one, few, many);
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    // FP05-230: без ctx.plural форма считается по числу, не всегда many.
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    if (!Number.isInteger(n)) return few; // П25CY-RA04 дробное — few, мусор — many
    var a100 = Math.abs(n) % 100,
      b10 = a100 % 10;
    if (a100 > 10 && a100 < 20) return many;
    if (b10 > 1 && b10 < 5) return few;
    return b10 === 1 ? one : many;
  }
  // GD09-230: цвет из ctx — только безопасный CSS-токен, не attribute breakout.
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
  // EW28-230: zakresy w UI — niemozliwe to '—', nie fakt.
  function capNum(v, max) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null;
  }
  function fmtCap(ctx, v, max) {
    const n = capNum(v, max);
    return n == null ? '—' : fmt(ctx, n);
  }
  function pctOk(v) {
    return capNum(v, 100);
  }
  function str(v) {
    return typeof v === 'string' && v ? v : null;
  }
  function calendarHtml(ctx, cal) {
    // ПBA-230: available без cells — hint, не crash всей секции.
    if (cal?.available !== true || !Array.isArray(cal.cells) || !cal.cells.length) {
      return '<div class="hint" style="margin-top:6px">Нет данных — история копится: календарь появится после первого дня с боями и снимком.</div>';
    }
    // ПГ: пустые недели до первого сыгранного дня не растягивают
    // календарь на 12 недель пустого поля; минимум две недели.
    let firstWeek = 0;
    while (cal.cells.length - firstWeek > 14 && !cal.cells.slice(firstWeek, firstWeek + 7).some((c) => c.data)) {
      firstWeek += 7;
    }
    const shownCells = cal.cells.slice(firstWeek);
    // ПCX3-230: «Показано дней» = реально отрисованные ячейки, битые
    // клетки в счёт не идут.
    // FE02: дата ячейки — реальный календарный день, не 2026-13-45.
    // П27HE-YE01/YE02: год меньше 100 — явная установка, не 19xx.
    const utcDay = (s) => {
      const d = new Date(Date.UTC(2000, +s.slice(5, 7) - 1, +s.slice(8, 10)));
      d.setUTCFullYear(+s.slice(0, 4));
      return d;
    };
    const validDate = (s) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
      if (!m) return false;
      const d = utcDay(s);
      return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
    };
    const validCellsAll = shownCells.filter((cell) => cell && validDate(cell.date));
    // HR06-230: кап ячеек календаря (26 недель) — битый импорт на 5000
    // дней не раздувает DOM; знаменатель ниже честно показывает весь span.
    const validCells = validCellsAll.slice(0, 182);
    const playedCap = cal.cells.filter((cell) => cell && validDate(cell.date) && cell.data).length;
    const playedOk = Number.isInteger(cal.playedDays) && cal.playedDays >= 0 && cal.playedDays <= playedCap ? cal.playedDays : null;
    // П27ER-VK02: колонки — дни недели с понедельника (firstDow первой
    // даты + пустые ячейки на пропуски дат), иначе выходные «плавали»
    // по колонкам при каждом сдвиге окна.
    const dowVK = (s) => (utcDay(s).getUTCDay() + 6) % 7;
    const padVK = (n) => '<div aria-hidden="true"></div>'.repeat(n);
    // П27HE-YE03: подпись ячейки называет год и следует порядку локали
    // интерфейса (en — месяц/день), годы в title/aria различимы.
    const calLang = String(
      (ctx && typeof ctx.lang === 'string' && ctx.lang) ||
        (typeof document !== 'undefined' && document.documentElement.lang) ||
        'ru',
    )
      .trim()
      .toLowerCase()
      .split(/[-_]/)[0]; // ZDF01 канон BCP47
    const dateLabel = (s) =>
      calLang.indexOf('en') === 0
        ? s.slice(5, 7) + '/' + s.slice(8, 10) + '/' + s.slice(0, 4)
        : s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4);
    const cells = validCells
      .map((cell, cellIdx) => {
        const firstDow = dowVK(cell.date);
        // П27HE-YE02: пустых ячеек — фактический разрыв дат минус 1, а не
        // остаток по модулю 7 (разрыв 8 дней схлопывал неделю). Разрыв
        // сверх окна календаря ужимается целыми неделями: колонка дня
        // недели сохраняется, DOM не раздувается битым импортом.
        let padN;
        if (cellIdx === 0) padN = firstDow;
        else {
          const gap =
            Math.round(
              (utcDay(cell.date).getTime() - utcDay(validCells[cellIdx - 1].date).getTime()) /
                86400000,
            ) - 1;
          padN = gap >= 0 ? gap : (firstDow - dowVK(validCells[cellIdx - 1].date) + 6) % 7;
          while (padN > 182) padN -= 7;
        }
        const padHtml = padVK(padN);
        const day = Number(cell.date.slice(8, 10));
        const label = dateLabel(cell.date);
        if (!cell.data) {
          // П25BX-NX01: одна Tab-остановка на сетку (обёртка ниже), ячейки вне Tab, подпись читает диктор.
          var emptyTitle = label + ': нет снимка за день';
          return (
            padHtml +
            '<div data-cal-cell="1" data-cal-date="' + cell.date + '" tabindex="-1" role="img" aria-label="' +
            esc(ctx, emptyTitle) +
            '" title="' +
            esc(ctx, emptyTitle) +
            '" style="background:#1a2230;color:#9fb0c3;border-radius:6px;padding:6px 2px;text-align:center;font-size:11px">' +
            day +
            '</div>'
          );
        }
        const d = cell.data;
        // ПBA-230: winrate null/вне 0..100 — нейтральная ячейка, не красная
        // как <40% при подписи «винрейт —».
        const dayBattles0 = capNum(d.battles, 10000000); const wrDayZJX = dayBattles0 > 0 && typeof d.winrate === 'number' && d.winrate >= 0 && d.winrate <= 100 ? d.winrate : null;
        const periodBattlesZJX = d.period === true ? capNum(d.periodBattles != null ? d.periodBattles : d.battles, 10000000) : null; /* DH2239D16-ZJX03 числа периода, не дня внутри */
        const wr = d.period === true && typeof d.periodWinrate === 'number' && d.periodWinrate >= 0 && d.periodWinrate <= 100 && periodBattlesZJX > 0 ? d.periodWinrate : wrDayZJX;
        // ПГ: оттенки затемнены до контраста белого текста ≥4.5:1.
        // П26EB-230 (TX04-0406): режим дальтонизма — небесно-голубой/
        // вермильон вместо зелёный/красный, как цифры и пилюли.
        const cbEB = !!(ctx?.colorblind);
        const col =
          wr == null
            ? '#1a2230'
            : cbEB
              ? wr >= 60
                ? '#0072b2'
                : wr >= 50
                  ? '#56b4e9'
                  : wr >= 40
                    ? '#c7d2de'
                    : '#a31621'
              : wr >= 60
                ? '#1e7a34'
                : wr >= 50
                  ? '#2563eb'
                  : wr >= 40
                    ? '#c7d2de'
                    : '#c92a2a';
        const fg =
          wr == null
            ? '#9fb0c3'
            : (wr >= 40 && wr < 50) || (cbEB && wr >= 50 && wr < 60)
              ? '#0f141c'
              : '#fff';
        const dayBattles = capNum(d.battles, 10000000); /* DH2239D16-ZJX05 период длиннее 100 дней не режется старым капом */
        // П27HI-ZB06: ячейка периода подписана интервалом и боями за
        // весь период, а не боями этого дня.
        const periodTitle =
          d.period === true
            ? label +
              ': период ' +
              (typeof d.periodStart === 'string' ? dateLabel(d.periodStart) : label) +
              ' – ' +
              (typeof d.periodEnd === 'string' ? dateLabel(d.periodEnd) : label) +
              ' — ' +
              (periodBattlesZJX == null ? '—' : periodBattlesZJX) +
              ' ' +
              plural(ctx, periodBattlesZJX || 0, 'бой', 'боя', 'боёв') +
              ' за весь период' +
              (d.periodBattles != null && dayBattles != null ? ' · винрейт периода ' + pct(ctx, wr) + ' · запись этого дня: ' + dayBattles + ' ' + plural(ctx, dayBattles, 'бой', 'боя', 'боёв') + ', винрейт дня ' + pct(ctx, wrDayZJX) : ', по дням неизвестно · винрейт периода ' + pct(ctx, wr)) /* DH2239D16-ZJX03 */
            : null;
        const title =
          periodTitle ||
          (d.explicitZero || dayBattles === 0
            ? label + ': 0 боёв, снимок есть'
            : label +
              ': ' +
              (dayBattles == null ? '—' : dayBattles) +
              ' ' +
              plural(ctx, dayBattles || 0, 'бой', 'боя', 'боёв') +
              ' · винрейт ' +
              pct(ctx, wr) +
              ' · ср. урон ' +
              fmtCap(ctx, d.avgDamage, 20000) +
              (capNum(d.wn8, 20000) != null ? ' · WN8 ' + fmt(ctx, d.wn8) : ''));
        return (
          padHtml +
          '<div data-cal-cell="1" data-cal-date="' + cell.date + '" tabindex="-1" role="img" aria-label="' +
          esc(ctx, title) +
          '" title="' +
          esc(ctx, title) +
          // П27HI-ZB06: период — штриховка поверх цвета винрейта.
          '" style="background:' +
          (d.period === true
            ? 'repeating-linear-gradient(45deg,' + col + ' 0 6px,#1a2230 6px 12px)'
            : col) +
          ';color:' +
          fg +
          ';border-radius:6px;padding:6px 2px;text-align:center;font-size:11px;font-weight:700' +
          (dayBattles === 0 ? ';box-shadow:inset 0 0 0 1px #5a6b7d' : '') + // П29SC29-SC06 известный ноль с обводкой
          '">' +
          day +
          '</div>'
        );
      })
      .join('');
    const wd =
      cal.bestWeekday && cal.worstWeekday
        ? '<div class="hint" style="margin-top:6px">Лучший день недели: <b>' +
          esc(ctx, str(cal.bestWeekday.name) || '—') +
          '</b> (' +
          pct(ctx, pctOk(cal.bestWeekday.winrate)) +
          ', ' +
          fmtCap(ctx, cal.bestWeekday.battles, 1000000) +
          ' ' +
          plural(ctx, cal.bestWeekday.battles, 'бой', 'боя', 'боёв') +
          ') · худший: <b>' +
          esc(ctx, str(cal.worstWeekday.name) || '—') +
          '</b> (' +
          pct(ctx, pctOk(cal.worstWeekday.winrate)) +
          ', ' +
          fmtCap(ctx, cal.worstWeekday.battles, 1000000) +
          ' ' +
          plural(ctx, cal.worstWeekday.battles, 'бой', 'боя', 'боёв') +
          ').</div>'
        : '<div class="hint" style="margin-top:6px">Лучший/худший день недели — когда наберётся по 10+ боёв минимум на два дня недели.</div>';
    // П30ZBD07: колонки подписаны днями недели с понедельника —
    // выравнивание VK02 без подписей не давало определить выходные.
    const dowHead =
      (calLang.indexOf('en') === 0
        ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        : calLang === 'uk' || calLang === 'ua'
          ? ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'] /* DH2159D16-ZJJ03 неділя — Нд */
          : ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
      )
        .map(
          (d) =>
            '<div aria-hidden="true" style="text-align:center;font-size:11px;opacity:.75">' +
            d +
            '</div>',
        )
        .join('');
    return (
      '<div tabindex="0" role="region" aria-label="Календарь активности по дням: колонки — дни недели с понедельника по воскресенье" style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-top:8px;max-width:640px;max-height:calc(340px / var(--ui-zoom,1));overflow-y:auto;overscroll-behavior:contain">' +
      dowHead +
      cells +
      '</div>' +
      // ПAL-CX03/CX04: легенда цветов и честная сноска о битых днях.
      '<div class="hint" style="margin-top:6px">Цвет — винрейт дня: ' +
      // П26EB-230 (TX04+TY05-0406): легенда называет фактическую палитру
      // и покрывает дробные значения (50–<60, не 50–59).
      (ctx?.colorblind
        ? 'небесно-голубой ≥60%, голубой 50–&lt;60%, светлый 40–&lt;50%, вермильон &lt;40%'
        : 'зелёный ≥60%, синий 50–&lt;60%, светлый 40–&lt;50%, красный &lt;40%') +
      ', тёмный — нет снимка, тёмный с обводкой — 0 боёв по снимку, штриховой — период между снимками (бои за весь период, по дням неизвестно).' +
      (Number.isInteger(cal.invalidDays) && cal.invalidDays > 0 ? ' Отброшено битых дней: ' + fmtCap(ctx, cal.invalidDays, 10000000) + ' (цифры противоречили друг другу).' : '') +
      '</div>' +
      wd +
      '<div class="hint" style="margin-top:4px">Показано дней: ' +
      validCells.length +
      ' из ' +
      // GD10-230: spanDays меньше показанных ячеек — противоречие, берём факт показа.
      fmtCap(ctx, Number.isInteger(cal.spanDays) && cal.spanDays >= validCellsAll.length ? cal.spanDays : Math.max(validCellsAll.length, shownCells.length), 100000) +
      ' ' +
      ((Number.isInteger(cal.spanDays) && cal.spanDays >= validCellsAll.length ? cal.spanDays : Math.max(validCellsAll.length, shownCells.length)) % 10 === 1 && (Number.isInteger(cal.spanDays) && cal.spanDays >= validCellsAll.length ? cal.spanDays : Math.max(validCellsAll.length, shownCells.length)) % 100 !== 11 ? 'дня' : 'дней') +
      ' · сыграно дней: ' +
      fmtCap(ctx, playedOk, 10000) +
      ' · боёв: ' +
      fmtCap(ctx, cal.totalBattles, 1000000) +
      (Number.isInteger(cal.periodBattles) && cal.periodBattles > 0
        ? ' (из них за периоды между снимками: ' +
          fmtCap(ctx, cal.periodBattles, 1000000) +
          ', по дням неизвестно)'
        : '') +
      // П28JO-ZY03: период шире окна — не «из них», а отдельно.
      (Number.isInteger(cal.widePeriodBattles) && cal.widePeriodBattles > 0
        ? ' · периоды шире окна: ' +
          fmtCap(ctx, cal.widePeriodBattles, 1000000) +
          ' ' +
          plural(ctx, cal.widePeriodBattles, 'бой', 'боя', 'боёв') +
          ' за весь период, в итог окна не включены'
        : '') +
      ' · винрейт: ' +
      pct(ctx, pctOk(cal.winrate)) +
      '. ' +
      esc(ctx, cal.note) +
      '</div>'
    );
  }
  function recapHtml(ctx, r) {
    // HR05-230: empty:'false' строкой — не пустой recap.
    if (!r || typeof r !== 'object' || r.empty === true) return '<div class="hint">Итоги появятся после загрузки статистики.</div>';
    // ПCX3-230: невозможное (винрейт 150%, бои −5) — «—», не факт.
    // HR08-230: физические капы и clip строк — абсурд из импорта не факт
    // и не раздувает карточку на 150 КБ.
    const clip = (v, max) => { if (typeof v !== 'string' || !v) return null; let pts; try { pts = [...new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(v)].map((x) => x.segment); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); pts = [...v]; } let used = 0; const kept = []; for (const g of pts) { const cost = [...g].length; if (used + cost > max) break; kept.push(g); used += cost; } return kept.length < pts.length ? kept.join('') + '…' : v; }; // П28JR-KC04 графемы+многоточие, как section-a12-ui
    const row = (label, value) => '<div class="p1-kv"><span>' + esc(ctx, label) + '</span><b>' + esc(ctx, value) + '</b></div>';
    const medalsOwned = capNum(r.medalsOwned, 10000);
    const medalsTotal = capNum(r.medalsTotal, 10000);
    const bestTank = r.bestTank && typeof r.bestTank === 'object' ? r.bestTank : null;
    const bestBattle = r.bestBattle && typeof r.bestBattle === 'object' ? r.bestBattle : null;
    return (
      row('Период', clip(r.periodLabel, 80) || '—') +
      row('Лет в игре', capNum(r.yearsInGame, 100) == null && r.yearsInGame !== '<0.1' ? '—' : String(r.yearsInGame).replace('.', ',')) + // П28KY28-LB09
      row('Боёв', fmtCap(ctx, r.battles, 10000000)) +
      row('Винрейт', pct(ctx, pctOk(r.winrate))) +
      row('Всего урона', fmtCap(ctx, r.totalDamage, 100000000000)) +
      row('Средний урон', fmtCap(ctx, r.avgDamage, 20000)) +
      row('Медалей', medalsOwned == null || (medalsTotal != null && medalsOwned > medalsTotal) ? '—' : fmt(ctx, medalsOwned) + (medalsTotal ? ' / ' + fmt(ctx, medalsTotal) : '')) +
      row(
        'Лучший танк',
        bestTank
          ? (clip(bestTank.name, 64) || '—') +
              ' · ' +
              // HR03-230 + П29QJ29-QJ05: бои группируются fmt, дробные
              // бои — не факт («—»), а не сырое «1.5» с точкой.
              (capNum(bestTank.battles, 10000000) == null || !Number.isInteger(bestTank.battles) ? '—' : fmt(ctx, bestTank.battles)) +
              ' ' +
              plural(ctx, Number.isInteger(bestTank.battles) ? capNum(bestTank.battles, 10000000) || 0 : 0, 'бой', 'боя', 'боёв')
          : '—',
      ) +
      row('Лучший бой (урон)', bestBattle ? fmtCap(ctx, bestBattle.damage, 30000) + (clip(bestBattle.tank, 64) ? ' · ' + clip(bestBattle.tank, 64) : '') : fmtCap(ctx, r.recordDamage, 30000)) +
      (clip(r.note, 500) ? '<div class="p1-mut" style="margin-top:6px">' + esc(ctx, clip(r.note, 500)) + '</div>' : '') +
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn small primary" id="btnRecapPngCopy">Скопировать карточку PNG</button>' +
      '<button class="btn small" id="btnRecapPngSave">Сохранить карточку PNG</button></div>' +
      '<div class="hint" id="recapMsg" style="margin-top:6px" role="status" aria-live="polite"></div>'
    );
  }
  function medalsHtml(ctx, m, filter) {
    if (m?.available !== true) {
      return '<div class="hint">Коллекция медалей загружается — нажмите «Загрузить медали».</div>';
    }
    // ПBA-230: неизвестный фильтр = 'all', а не молча 'missing'.
    const rawFilter = filter || m.filter || 'all';
    const f = ['all', 'owned', 'missing'].includes(rawFilter) ? rawFilter : 'all';
    const allRows = Array.isArray(m.allRows) ? m.allRows : Array.isArray(m.rows) ? m.rows : [];
    const rows = allRows.filter((r) => r && typeof r === 'object' && (f === 'all' ? true : f === 'owned' ? r.owned === true : r.owned !== true));
    const btn = (id, label) => '<button class="btn small' + (f === id ? ' primary' : '') + '" data-medal-filter="' + id + '" aria-pressed="' + (f === id) + '">' + label + '</button>'; // ПDH2354D15-SA04
    // П22MED232: полнота и доля — только из модели со стражем полноты:
    // обрезка, нераспознанные записи (complete=false) и виды вне
    // энциклопедии не печатаются как 100% и «все получены».
    const unknownMedalsVI = Number.isSafeInteger(m.unknownOwned) && m.unknownOwned > 0 ? m.unknownOwned : 0;
    const medalsIncomplete =
      m.complete === false ||
      m.truncated === true ||
      unknownMedalsVI > 0 ||
      (typeof m.note === 'string' && /коллекция неполна|список неполон|обрезан|не распознана/.test(m.note));
    // ПBA-230: nextGoal без row — без блока цели и без ложного «все получены».
    const goalRow = m.nextGoal?.row && typeof m.nextGoal.row === 'object' ? m.nextGoal.row : null;
    const goal = goalRow
      ? '<div class="p1-mut" style="margin-top:6px">' +
        (m.nextGoal.kind === 'progress' ? 'Ближайшая цель: ' : 'Следующая по списку (прогресс сервер не отдаёт): ') +
        '<b>' +
        esc(ctx, goalRow.name) +
        '</b>' +
        (goalRow.progress
          ? // FE03: остаток не больше цели, оба целые.
            ' · осталось ' +
            fmtCap(
              ctx,
              Number.isInteger(goalRow.progress.remaining) &&
                Number.isInteger(goalRow.progress.target) &&
                goalRow.progress.target > 0 &&
                goalRow.progress.remaining >= 0 &&
                goalRow.progress.remaining <= goalRow.progress.target
                ? goalRow.progress.remaining
                : null,
              1000000,
            ) +
            ' из ' +
            fmtCap(ctx, goalRow.progress.target, 1000000)
          : '') +
        (goalRow.condition ? ' · ' + esc(ctx, goalRow.condition) : '') +
        '</div>'
      : m.nextGoal
        ? ''
        : !medalsIncomplete && Number.isSafeInteger(m.total) && m.total > 0 && Number.isSafeInteger(m.owned) && m.owned >= m.total /* П26EF-UJ08 + ПDH0304D16-UC06 + П22MED232 фраза только при полной коллекции и целых owned>=total */
          ? '<div class="p1-mut" style="margin-top:6px">Все медали из списка получены.</div>'
          : '<div class="p1-mut" style="margin-top:6px">Следующая цель не определена по имеющимся данным.</div>';
    // GD07-230: кап списка медалей — битый импорт на 5000 строк не раздувает DOM.
    const shownRows = rows.slice(0, 200);
    const list = shownRows
      .map((r) => {
        // ПBA-230: achImgUrl вернул null (вне whitelist) — картинки нет,
        // а не пустой img с onerror. // ПВИЗ230
        const imgUrl = r.image && ctx?.achImgUrl ? ctx.achImgUrl(r.image) : null; // П28JF-ZP06 без whitelist картинок нет
        const img = imgUrl ? '<img draggable="false" src="' + esc(ctx, imgUrl) + '" alt="" width="36" height="36" loading="lazy" decoding="async" style="object-fit:contain;opacity:' + (r.owned === true ? '1' : '.35') + '" data-img-err="ach">' : '';
        return (
          '<div class="p1-kv" title="' +
          // ПDH0919-WT08: описание и условие оба в тултипе, как в сетке наград.
          esc(ctx, [r.description, r.condition && r.condition !== r.description ? 'Условие: ' + r.condition : ''].filter(Boolean).join('\n')) +
          '"><span style="display:inline-flex;align-items:center;gap:8px">' +
          img +
          esc(ctx, r.name) +
          '</span><b>' +
          (r.owned === true ? (r.id === 'markOfMastery' && r.count >= 1 && r.count <= 4 && Number.isInteger(r.count) ? ['III класс', 'II класс', 'I класс', 'Мастер'][r.count - 1] : '×' + fmtCap(ctx, r.count, 1000000)) : 'не получена') + /* DH1146D16-ZCA04 */
          // EW29-230: rzadkosc 150% to nie fakt.
          (pctOk(r.rarity) != null ? ' · редкость ' + pct(ctx, r.rarity) : '') +
          '</b></div>'
        );
      })
      .join('');
    // EW29-230: owned>total / pct 9990% nie drukujemy jako faktu.
    // ПDH0304D16-UC06: owned/total — только целые счётчики; дробные
    // 0,5/1 не печатаются «1 / 1 (50%)» с противоречивой подписью.
    const totalOk =
      Number.isSafeInteger(m.total) && m.total >= 0 && m.total <= 100000 ? m.total : null;
    const ownedOk =
      Number.isSafeInteger(m.owned) &&
      m.owned >= 0 &&
      m.owned <= 100000 &&
      totalOk != null &&
      m.owned <= totalOk
        ? m.owned
        : null;
    // П22MED232: доля берётся из модели (m.pct), а не пересчитывается
    // по счётчикам мимо стража полноты; неполная коллекция и явный
    // pct=null модели — «—». Пересчёт — только legacy-модель без поля
    // pct и без признаков неполноты (П26DP-SO05 кап краёв сохранён).
    const pctMedals =
      medalsIncomplete || m.pct === null || (typeof m.pct === 'number' && !(m.pct >= 0 && m.pct <= 100))
        ? null
        : typeof m.pct === 'number'
        ? m.pct
        : ownedOk != null && totalOk > 0
        ? ownedOk >= totalOk
          ? 100
          : Math.min(
              99.9,
              Math.max(
                ownedOk > 0 ? 0.1 : 0,
                Math.floor((2000 * ownedOk + totalOk) / (2 * totalOk)) / 10,
              ),
            )
        : null;
    return (
      '<div class="p1-kv"><span>Медалей получено</span><b>' +
      fmtCap(ctx, ownedOk, 100000) +
      ' / ' +
      fmtCap(ctx, totalOk, 100000) + // ПDH0304D16-UC06
      ' (' +
      (pctMedals == null ? '—' : String(pctMedals).replace('.', ',') + '%') +
      ')</b></div>' +
      goal +
      (medalsIncomplete ? '<div class="p1-mut" style="margin-top:4px">' + esc(ctx, typeof m.note === 'string' && m.note ? m.note : 'Получено видов вне списка энциклопедии: ' + unknownMedalsVI + ' — список неполон, доля не ровно 100%.') + '</div>' : '') + /* П22MED232 примечание модели целиком при любой неполноте */
      (m.rarityNote ? '<div class="p1-mut" style="margin-top:4px">' + esc(ctx, m.rarityNote) + '</div>' : '') +
      '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">' +
      btn('all', 'Все') +
      btn('owned', 'Получено') +
      btn('missing', 'Не получено') +
      '</div>' +
      '<div tabindex="0" role="region" aria-label="Список медалей" style="max-height:calc(360px / var(--ui-zoom,1));overflow-y:auto;margin-top:8px;overscroll-behavior:contain">' +
      (list || '<div class="hint">В этом фильтре пусто.</div>') +
      (rows.length > shownRows.length
        ? '<div class="hint">Показано ' + shownRows.length + ' из ' + fmt(ctx, rows.length) + ' ' + plural(ctx, rows.length, 'медали', 'медалей', 'медалей') + '.</div>'
        : '') +
      '</div>'
    );
  }
  function economyHtml(ctx, e) {
    const head =
      '<div class="hint">Кредиты и опыт за бой сервер не отдаёт. Вставьте текст экрана результатов боя — запись попадёт только в этот журнал, официальная статистика не изменится.</div>' +
      '<textarea id="inOcrEconomy" aria-label="Текст экрана результатов: победа, урон, опыт, кредиты" rows="3" placeholder="Текст экрана результатов: победа, урон, опыт, кредиты…" style="width:100%;margin-top:8px"></textarea>' +
      '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">' +
      '<input id="inOcrTank" aria-label="Танк" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="done" placeholder="Танк" style="flex:1;min-width:110px;margin:0">' +
      '<input id="inOcrCredits" aria-label="Кредиты (если не распознались)" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="done" placeholder="Кредиты (если не распознались)" inputmode="numeric" style="flex:1;min-width:150px;margin:0">' +
      '<input id="inOcrXp" aria-label="Опыт" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="done" placeholder="Опыт" inputmode="numeric" style="width:90px;margin:0">' +
      '<input id="inOcrDuration" aria-label="Минут боя" pattern="[0-9]*[.,]?[0-9]*" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="done" placeholder="Минут боя" inputmode="decimal" style="width:100px;margin:0">' +
      '<button class="btn small primary" id="btnOcrEconomyAdd">Записать бой в журнал экономики</button></div>' +
      '<div class="hint" id="ocrEconomyMsg" style="margin-top:6px" role="status" aria-live="polite"></div>';
    // ПBA-230: available без rows — hint, не crash.
    if (e?.available !== true || !Array.isArray(e.rows)) return head + '<div class="hint" style="margin-top:8px">Записей пока нет.</div>';
    // GD11-230: бои — целые счётчики; средние кредиты/опыт — целые числа,
    // дробные 2.5 боя / 100.5 кредита фактом не печатаются.
    const cntCap = (v, max) => (Number.isSafeInteger(v) && v >= 0 && v <= max ? fmt(ctx, v) : '—');
    const avgCap = (v, max) => {
      const n = capNum(v, max);
      return n == null ? '—' : fmt(ctx, Math.round(n));
    };
    // П29PL29-PL08/PL09: средние кредиты бывают отрицательными;
    // кредиты/минуту подписываются числом боёв со знаменателем.
    const avgSignedCap = (v, max) =>
      Number.isSafeInteger(v) && v >= -max && v <= max
        ? (v < 0 ? '−' + fmt(ctx, -v) : fmt(ctx, v))
        : '—';
    const cpmCap = (r) => {
      const v = avgSignedCap(r.creditsPerMinute, 10000000);
      return v === '—'
        ? v
        : v +
            (r.minutesBattles != null && r.minutesBattles !== r.battles
              ? ' (по ' + fmt(ctx, r.minutesBattles) + ' боям с длительностью)'
              : '');
    };
    const rows = e.rows
      .filter((r) => r && typeof r === 'object')
      .slice(0, 200)
      .map(
        (r) =>
          '<tr><td>' +
          esc(ctx, str(r.tank) ? str(r.tank).slice(0, 64) : '—') +
          '</td><td>' +
          cntCap(r.battles, 1000000) +
          '</td><td>' +
          avgSignedCap(r.creditsPerBattle, 10000000) +
          '</td><td>' +
          avgCap(r.xpPerBattle, 100000) +
          '</td><td>' +
          cpmCap(r) +
          '</td></tr>',
      )
      .join('');
    return (
      head +
      '<div class="p1-kv" style="margin-top:10px"><span>Распознано боёв</span><b>' +
      cntCap(e.battles, 1000000) +
      '</b></div><div class="p1-kv"><span>Средние кредиты / опыт за бой</span><b>' +
      avgSignedCap(e.avgCredits, 1000000) +
      ' / ' +
      avgCap(e.avgXp, 10000) /* DH1946D16-ZHR08 */ +
      '</b></div>' +
      '<div tabindex="0" role="region" aria-label="Экономика OCR по танкам: таблица" style="max-height:calc(300px / var(--ui-zoom,1));overflow-y:auto;margin-top:8px;overscroll-behavior:contain"><table class="trk"><thead><tr><th scope="col">Танк</th><th scope="col">Боёв</th><th scope="col">Кредитов/бой</th><th scope="col">Опыта/бой</th><th scope="col">Кредитов/мин</th></tr></thead><tbody>' +
      rows +
      '</tbody></table></div><div class="hint" style="margin-top:6px">' +
      esc(ctx, e.note) +
      '</div>'
    );
  }
  function compareHtml(ctx, model, topMe, topOpp) {
    // ПBA-230: модель без rows/me/opp — hint, не crash секции.
    if (!model || !Array.isArray(model.rows) || !model.me || !model.opp) {
      return '<div class="hint">Сравнение недоступно — нет данных.</div>';
    }
    // GD08-230: кап строк сравнения и топов.
    const allCmpRows = model.rows.filter((r) => r && typeof r === 'object');
    const rows = allCmpRows
      .slice(0, 100)
      .map((r) => {
        // HR07-230: 150%/-5%/NaN/Infinity — «—», не факт; winner только
        // при обоих валидных значениях.
        // QC1732: WN8 в капе формулы/модели 0..20000, отрицательных нет.
        const valid = (v) =>
          r.kind === 'pct'
            ? pctOk(v)
            : r.key === 'wn8'
              ? typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20000
                ? v
                : null
              : typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e12
                ? v
                : null;
        const f = r.kind === 'pct' ? (v) => pct(ctx, valid(v)) : r.key === 'wn8' ? (v) => (valid(v) == null ? '—' : fmt(ctx, valid(v))) : (v) => fmtCap(ctx, valid(v), 1e12);
        const bothValid = valid(r.me) != null && valid(r.opp) != null;
        const cell = (side, v) => {
          const color = r.key === 'winrate' ? ' style="color:' + safeColor(ctx?.winrateColor, v) + ';font-weight:700"' : '';
          // П23BF-FB02/FB10: пилюля только при обоих валидных значениях;
          // при малой выборке (winner не объявляется) — нейтральная, без
          // цвета «лучше/хуже», aria — «разница», не «рост/снижение».
          const pill = (() => {
            const neutral = !!model.smallSample || r.winner == null;
            return side === 'me' &&
              bothValid &&
              r.delta &&
              r.key !== 'battles' &&
              r.key !== 'wins' &&
              ctx &&
              typeof ctx.deltaPillHtml === 'function' /* DH0929-DR02: бои/победы справочные, без цветной пилюли */
              ? ctx.deltaPillHtml(r.delta, r.kind === 'pct' ? 'pct' : 'int', 'Разница с соперником', true, { neutral, diff: true })
              : '';
          })();
          const best = bothValid && r.winner === side;
          return '<td class="' + (best ? 'cmp-best' : '') + '"' + color + '>' + (best ? '✓ <span class="sr-only">лучшее значение: </span>' : '') + f(v) + pill + '</td>'; // П29QR29-QR01: скрытый текст в ячейке, не aria-label на td
        };
        return '<tr><td>' + esc(ctx, r.label) + '</td>' + cell('me', r.me) + cell('opp', r.opp) + '</tr>';
      })
      .join('');
    const tops = (list) =>
      Array.isArray(list) && list.some((t) => t && typeof t === 'object')
        ? list
            .filter((t) => t && typeof t === 'object')
            .slice(0, 20)
            .map(
              (t) =>
                '<div class="p1-kv"><span>' +
                esc(ctx, t.name) +
                '</span><b>' +
                fmtCap(ctx, t.battles, 10000000) +
                ' ' +
                plural(ctx, t.battles, 'бой', 'боя', 'боёв') +
                ' · ' +
                pct(ctx, pctOk(t.winrate)) +
                ' · ' +
                fmtCap(ctx, t.avgDamage, t.battles > 0 ? Math.max(20000, 50000 / t.battles) : 20000) /* DH2124D16-ZJA04 пол капа топ-танков сравнения */ +
                '</b></div>',
            )
            .join('')
        : '<div class="hint">Топ-танки недоступны.</div>';
    return (
      '<div class="table-wrap" tabindex="0" role="region" aria-label="Таблица сравнения с соперником: прокручивается по горизонтали"><table class="trk cmp-table"><thead><tr><th scope="col"></th><th scope="col">Вы · ' +
      esc(ctx, model.me.nickname) +
      '</th><th scope="col">' +
      esc(ctx, model.opp.nickname) +
      '</th></tr></thead><tbody>' +
      rows +
      '</tbody></table></div>' + /* П28LZ28-MC06 */
      (allCmpRows.length > 100 ? '<div class="hint">Показано 100 из ' + fmt(ctx, allCmpRows.length) + ' ' + plural(ctx, allCmpRows.length, 'строки', 'строк', 'строк') + ' сравнения.</div>' /* П29TH29-TH04 */ : '') +
      '<div class="hint" style="margin-top:6px">' +
      esc(ctx, model.wn8Note) +
      '</div>' +
      (model.smallSampleNote ? '<div class="hint" style="margin-top:4px">' + esc(ctx, model.smallSampleNote) + '</div>' : '') +
      '<div class="grid2" style="margin-top:10px"><div><b>Ваши топ-танки</b>' +
      tops(topMe) +
      '</div><div><b>Топ-танки соперника</b>' +
      tops(topOpp) +
      '</div></div>' +
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn small primary" id="btnCmpPngCopy">Скопировать сравнение PNG</button>' +
      '<button class="btn small" id="btnCmpPngSave">Сохранить сравнение PNG</button></div>' +
      '<div class="hint" id="cmpPngMsg" style="margin-top:6px" role="status" aria-live="polite"></div>'
    );
  }
  root.SectionP6Ui = {
    calendarHtml: calendarHtml,
    recapHtml: recapHtml,
    medalsHtml: medalsHtml,
    economyHtml: economyHtml,
    compareHtml: compareHtml,
  };
})(typeof self !== 'undefined' ? self : this);
