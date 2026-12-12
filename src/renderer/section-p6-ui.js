// Blitz Stats 2.2.8, пакет П6: UI календаря/recap/медалей/экономики/
// сравнения. Чистые HTML-строки; ctx даёт fmt/pct/esc/pill из index.html,
// чтобы хелперы не дублировались. Цвета цифр — существующая шкала ctx.
((root) => {
  function esc(ctx, v) {
    return ctx.esc(v == null ? '' : v);
  }
  function calendarHtml(ctx, cal) {
    // ПBA-230: available без cells — hint, не crash всей секции.
    if (!cal?.available || !Array.isArray(cal.cells) || !cal.cells.length) {
      return '<div class="hint" style="margin-top:6px">Нет данных — история копится: календарь появится после первого дня с боями и снимком.</div>';
    }
    // ПГ: пустые недели до первого сыгранного дня не растягивают
    // календарь на 12 недель пустого поля; минимум две недели.
    let firstWeek = 0;
    while (
      cal.cells.length - firstWeek > 14 &&
      !cal.cells.slice(firstWeek, firstWeek + 7).some((c) => c.data)
    ) {
      firstWeek += 7;
    }
    const shownCells = cal.cells.slice(firstWeek);
    const cells = shownCells
      .filter((cell) => cell && typeof cell.date === 'string' && cell.date.length >= 10)
      .map((cell) => {
        const day = Number(cell.date.slice(8, 10));
        const label = cell.date.slice(8, 10) + '.' + cell.date.slice(5, 7);
        if (!cell.data) {
          return (
            '<div title="' +
            label +
            ': нет снимка за день" style="background:#1a2230;color:#9fb0c3;border-radius:6px;padding:6px 2px;text-align:center;font-size:11px">' +
            day +
            '</div>'
          );
        }
        const d = cell.data;
        // ПBA-230: winrate null/вне 0..100 — нейтральная ячейка, не красная
        // как <40% при подписи «винрейт —».
        const wr =
          typeof d.winrate === 'number' && d.winrate >= 0 && d.winrate <= 100 ? d.winrate : null;
        // ПГ: оттенки затемнены до контраста белого текста ≥4.5:1.
        const col =
          wr == null
            ? '#1a2230'
            : wr >= 60
              ? '#1e7a34'
              : wr >= 50
                ? '#2563eb'
                : wr >= 40
                  ? '#c7d2de'
                  : '#c92a2a';
        const fg = wr == null ? '#9fb0c3' : wr >= 40 && wr < 50 ? '#0f141c' : '#fff';
        const title =
          label +
          ': ' +
          d.battles +
          ' ' +
          ctx.plural(d.battles, 'бой', 'боя', 'боёв') +
          ' · винрейт ' +
          ctx.pct(d.winrate) +
          ' · ср. урон ' +
          (d.avgDamage != null ? ctx.fmt(d.avgDamage) : '—') +
          (d.wn8 != null ? ' · WN8 ' + ctx.fmt(d.wn8) : '');
        return (
          '<div title="' +
          esc(ctx, title) +
          '" style="background:' +
          col +
          ';color:' +
          fg +
          ';border-radius:6px;padding:6px 2px;text-align:center;font-size:11px;font-weight:700">' +
          day +
          '</div>'
        );
      })
      .join('');
    const wd =
      cal.bestWeekday && cal.worstWeekday
        ? '<div class="hint" style="margin-top:6px">Лучший день недели: <b>' +
          esc(ctx, cal.bestWeekday.name) +
          '</b> (' +
          ctx.pct(cal.bestWeekday.winrate) +
          ', ' +
          cal.bestWeekday.battles +
          ' боёв) · худший: <b>' +
          esc(ctx, cal.worstWeekday.name) +
          '</b> (' +
          ctx.pct(cal.worstWeekday.winrate) +
          ', ' +
          cal.worstWeekday.battles +
          ' боёв).</div>'
        : '<div class="hint" style="margin-top:6px">Лучший/худший день недели — когда наберётся по 10+ боёв минимум на два дня недели.</div>';
    return (
      '<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-top:8px;max-width:640px;max-height:340px;overflow-y:auto">' +
      cells +
      '</div>' +
      wd +
      '<div class="hint" style="margin-top:4px">Показано дней: ' +
      shownCells.length +
      ' из ' +
      (cal.spanDays != null ? cal.spanDays : shownCells.length) +
      ' дней · сыграно дней: ' +
      cal.playedDays +
      ' · боёв: ' +
      ctx.fmt(cal.totalBattles) +
      ' · винрейт: ' +
      ctx.pct(cal.winrate) +
      '. ' +
      esc(ctx, cal.note) +
      '</div>'
    );
  }
  function recapHtml(ctx, r) {
    if (!r || r.empty) return '<div class="hint">Итоги появятся после загрузки статистики.</div>';
    const row = (label, value) =>
      '<div class="p1-kv"><span>' + esc(ctx, label) + '</span><b>' + esc(ctx, value) + '</b></div>';
    return (
      row('Период', r.periodLabel) +
      row('Лет в игре', r.yearsInGame == null ? '—' : String(r.yearsInGame).replace('.', ',')) +
      row('Боёв', ctx.fmt(r.battles)) +
      row('Винрейт', ctx.pct(r.winrate)) +
      row('Всего урона', ctx.fmt(r.totalDamage)) +
      row('Средний урон', ctx.fmt(r.avgDamage)) +
      row(
        'Медалей',
        r.medalsOwned == null
          ? '—'
          : ctx.fmt(r.medalsOwned) + (r.medalsTotal ? ' / ' + ctx.fmt(r.medalsTotal) : ''),
      ) +
      row(
        'Лучший танк',
        r.bestTank ? r.bestTank.name + ' · ' + ctx.fmt(r.bestTank.battles) + ' боёв' : '—',
      ) +
      row(
        'Лучший бой (урон)',
        r.bestBattle
          ? ctx.fmt(r.bestBattle.damage) + (r.bestBattle.tank ? ' · ' + r.bestBattle.tank : '')
          : ctx.fmt(r.recordDamage),
      ) +
      (r.note ? '<div class="p1-mut" style="margin-top:6px">' + esc(ctx, r.note) + '</div>' : '') +
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn small primary" id="btnRecapPngCopy">Скопировать карточку PNG</button>' +
      '<button class="btn small" id="btnRecapPngSave">Сохранить карточку PNG</button></div>' +
      '<div class="hint" id="recapMsg" style="margin-top:6px"></div>'
    );
  }
  function medalsHtml(ctx, m, filter) {
    if (!m?.available) {
      return '<div class="hint">Коллекция медалей загружается — нажмите «Загрузить медали».</div>';
    }
    // ПBA-230: неизвестный фильтр = 'all', а не молча 'missing'.
    const rawFilter = filter || m.filter || 'all';
    const f = ['all', 'owned', 'missing'].includes(rawFilter) ? rawFilter : 'all';
    const allRows = Array.isArray(m.allRows) ? m.allRows : Array.isArray(m.rows) ? m.rows : [];
    const rows = allRows.filter(
      (r) =>
        r && typeof r === 'object' && (f === 'all' ? true : f === 'owned' ? r.owned : !r.owned),
    );
    const btn = (id, label) =>
      '<button class="btn small' +
      (f === id ? ' primary' : '') +
      '" data-medal-filter="' +
      id +
      '">' +
      label +
      '</button>';
    // ПBA-230: nextGoal без row — без блока цели и без ложного «все получены».
    const goalRow = m.nextGoal?.row && typeof m.nextGoal.row === 'object' ? m.nextGoal.row : null;
    const goal = goalRow
      ? '<div class="p1-mut" style="margin-top:6px">' +
        (m.nextGoal.kind === 'progress'
          ? 'Ближайшая цель: '
          : 'Следующая по списку (прогресс сервер не отдаёт): ') +
        '<b>' +
        esc(ctx, goalRow.name) +
        '</b>' +
        (goalRow.progress
          ? ' · осталось ' +
            ctx.fmt(goalRow.progress.remaining) +
            ' из ' +
            ctx.fmt(goalRow.progress.target)
          : '') +
        (goalRow.condition ? ' · ' + esc(ctx, goalRow.condition) : '') +
        '</div>'
      : m.nextGoal
        ? ''
        : '<div class="p1-mut" style="margin-top:6px">Все медали из списка получены.</div>';
    const list = rows
      .map((r) => {
        // ПBA-230: achImgUrl вернул null (вне whitelist) — картинки нет,
        // а не <img src=""> с onerror.
        const imgUrl = r.image ? (ctx.achImgUrl ? ctx.achImgUrl(r.image) : r.image) : null;
        const img = imgUrl
          ? '<img src="' +
            esc(ctx, imgUrl) +
            '" alt="" width="36" height="36" style="object-fit:contain;opacity:' +
            (r.owned ? '1' : '.35') +
            '" onerror="achImgErr(this)">'
          : '';
        return (
          '<div class="p1-kv" title="' +
          esc(ctx, r.description || r.condition || '') +
          '"><span style="display:inline-flex;align-items:center;gap:8px">' +
          img +
          esc(ctx, r.name) +
          '</span><b>' +
          (r.owned ? '×' + ctx.fmt(r.count) : 'не получена') +
          (r.rarity != null ? ' · редкость ' + ctx.pct(r.rarity) : '') +
          '</b></div>'
        );
      })
      .join('');
    return (
      '<div class="p1-kv"><span>Медалей получено</span><b>' +
      ctx.fmt(m.owned) +
      ' / ' +
      ctx.fmt(m.total) +
      ' (' +
      (m.pct == null ? '—' : String(m.pct).replace('.', ',') + '%') +
      ')</b></div>' +
      goal +
      (m.rarityNote
        ? '<div class="p1-mut" style="margin-top:4px">' + esc(ctx, m.rarityNote) + '</div>'
        : '') +
      '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">' +
      btn('all', 'Все') +
      btn('owned', 'Получено') +
      btn('missing', 'Не получено') +
      '</div>' +
      '<div style="max-height:360px;overflow-y:auto;margin-top:8px">' +
      (list || '<div class="hint">В этом фильтре пусто.</div>') +
      '</div>'
    );
  }
  function economyHtml(ctx, e) {
    const head =
      '<div class="hint">Кредиты и опыт за бой сервер не отдаёт. Вставьте текст экрана результатов боя — запись попадёт только в этот журнал, официальная статистика не изменится.</div>' +
      '<textarea id="inOcrEconomy" rows="3" placeholder="Текст экрана результатов: победа, урон, опыт, кредиты…" style="width:100%;margin-top:8px"></textarea>' +
      '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">' +
      '<input id="inOcrTank" placeholder="Танк" style="flex:1;min-width:110px;margin:0">' +
      '<input id="inOcrCredits" placeholder="Кредиты (если не распознались)" inputmode="numeric" style="flex:1;min-width:150px;margin:0">' +
      '<input id="inOcrXp" placeholder="Опыт" inputmode="numeric" style="width:90px;margin:0">' +
      '<input id="inOcrDuration" placeholder="Минут боя" inputmode="decimal" style="width:100px;margin:0">' +
      '<button class="btn small primary" id="btnOcrEconomyAdd">Записать бой в журнал экономики</button></div>' +
      '<div class="hint" id="ocrEconomyMsg" style="margin-top:6px"></div>';
    // ПBA-230: available без rows — hint, не crash.
    if (!e?.available || !Array.isArray(e.rows))
      return head + '<div class="hint" style="margin-top:8px">Записей пока нет.</div>';
    const rows = e.rows
      .filter((r) => r && typeof r === 'object')
      .map(
        (r) =>
          '<tr><td>' +
          esc(ctx, r.tank) +
          '</td><td>' +
          ctx.fmt(r.battles) +
          '</td><td>' +
          ctx.fmt(r.creditsPerBattle) +
          '</td><td>' +
          ctx.fmt(r.xpPerBattle) +
          '</td><td>' +
          ctx.fmt(r.creditsPerMinute) +
          '</td></tr>',
      )
      .join('');
    return (
      head +
      '<div class="p1-kv" style="margin-top:10px"><span>Распознано боёв</span><b>' +
      ctx.fmt(e.battles) +
      '</b></div><div class="p1-kv"><span>Средние кредиты / опыт за бой</span><b>' +
      ctx.fmt(e.avgCredits) +
      ' / ' +
      ctx.fmt(e.avgXp) +
      '</b></div>' +
      '<div style="max-height:300px;overflow-y:auto;margin-top:8px"><table class="trk"><thead><tr><th>Танк</th><th>Боёв</th><th>Кредитов/бой</th><th>Опыта/бой</th><th>Кредитов/мин</th></tr></thead><tbody>' +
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
    const rows = model.rows
      .filter((r) => r && typeof r === 'object')
      .map((r) => {
        const f = r.kind === 'pct' ? ctx.pct : ctx.fmt;
        const cell = (side, v) => {
          const color =
            r.key === 'winrate' ? ' style="color:' + ctx.winrateColor(v) + ';font-weight:700"' : '';
          const pill =
            side === 'me' && r.delta
              ? ctx.deltaPillHtml(
                  r.delta,
                  r.kind === 'pct' ? 'pct' : 'int',
                  'Разница с соперником',
                  true,
                )
              : '';
          return (
            '<td class="' +
            (r.winner === side ? 'cmp-best' : '') +
            '"' +
            color +
            '>' +
            f(v) +
            pill +
            '</td>'
          );
        };
        return (
          '<tr><td>' + esc(ctx, r.label) + '</td>' + cell('me', r.me) + cell('opp', r.opp) + '</tr>'
        );
      })
      .join('');
    const tops = (list) =>
      list?.length
        ? list
            .map(
              (t) =>
                '<div class="p1-kv"><span>' +
                esc(ctx, t.name) +
                '</span><b>' +
                ctx.fmt(t.battles) +
                ' боёв · ' +
                ctx.pct(t.winrate) +
                ' · ' +
                ctx.fmt(t.avgDamage) +
                '</b></div>',
            )
            .join('')
        : '<div class="hint">Топ-танки недоступны.</div>';
    return (
      '<table class="trk cmp-table"><thead><tr><th></th><th>Вы · ' +
      esc(ctx, model.me.nickname) +
      '</th><th>' +
      esc(ctx, model.opp.nickname) +
      '</th></tr></thead><tbody>' +
      rows +
      '</tbody></table>' +
      '<div class="hint" style="margin-top:6px">' +
      esc(ctx, model.wn8Note) +
      '</div>' +
      '<div class="grid2" style="margin-top:10px"><div><b>Ваши топ-танки</b>' +
      tops(topMe) +
      '</div><div><b>Топ-танки соперника</b>' +
      tops(topOpp) +
      '</div></div>' +
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn small primary" id="btnCmpPngCopy">Скопировать сравнение PNG</button>' +
      '<button class="btn small" id="btnCmpPngSave">Сохранить сравнение PNG</button></div>' +
      '<div class="hint" id="cmpPngMsg" style="margin-top:6px"></div>'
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
