// Blitz Stats 2.2.8, пакет П7 (А12 п.135–151): UI разбора боя,
// сессии и реплеев. Чистые HTML-строки; ctx даёт fmt/pct/esc и
// существующие цвета цифр (winrateColor/damageColor) — шкала та же,
// перекраски нет. Нет данных — «—», брендов чужих модов в UI нет.
((root) => {
  function esc(ctx, v) {
    return ctx.esc(v == null ? '' : v);
  }
  function val(ctx, v) {
    return v == null ? '—' : ctx.fmt(v);
  }
  // ПBC1-230: данные из IPC/store после импорта/миграции не гарантированы:
  // null/не-объект — пустой объект, а не краш всей карточки.
  function obj(v) {
    return v && typeof v === 'object' ? v : {};
  }
  // Процент вне 0–100 (150% винрейта, −5% выживаемости) — не факт, а «—».
  function pctVal(v) {
    const n =
      typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : null;
    return n != null && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  }
  function pctHtml(ctx, v) {
    const n = pctVal(v);
    return n == null ? '—' : ctx.pct(n);
  }
  function winColor(ctx, v) {
    return typeof ctx.winrateColor === 'function' ? ctx.winrateColor(pctVal(v)) : 'inherit';
  }
  function dmgColor(ctx, v) {
    return typeof ctx.damageColor === 'function' ? ctx.damageColor(v) : 'inherit';
  }
  function countersHtml(ctx, a12) {
    const c = obj(obj(a12).counters);
    const last = obj(c.last);
    const ses = obj(c.session);
    return (
      '<div style="display:flex;gap:14px;flex-wrap:wrap">' +
      '<span>Последний бой: урон <b>' +
      val(ctx, last.damage) +
      '</b> · ассист <b>' +
      val(ctx, last.assisted) +
      '</b> · блок <b>' +
      val(ctx, last.blocked) +
      '</b></span>' +
      '<span>Сессия: урон <b>' +
      val(ctx, ses.damage) +
      '</b> · ассист <b>' +
      val(ctx, ses.assisted) +
      '</b> · блок <b>' +
      val(ctx, ses.blocked) +
      '</b></span></div>' +
      '<div class="hint" style="margin-top:4px">Источник: ' +
      esc(ctx, c.source || '—') +
      '. ' +
      esc(ctx, c.note || '') +
      '</div>'
    );
  }
  function rosterHtml(ctx, battle) {
    if (!battle || typeof battle !== 'object') {
      return '<div class="hint">Состав боя появится после импорта реплея .wotbreplay.</div>';
    }
    const teamHtml = (rawTeam) => {
      const t = obj(rawTeam);
      // ПРЕНД-H230: team/knownCount/фазы/серия — через esc/val, не сырыми в HTML.
      return (
        '<div style="flex:1;min-width:240px"><b>Команда ' +
        esc(ctx, t.team == null ? '—' : t.team) +
        '</b>' +
        (pctVal(t.avgWinrate) != null
          ? ' · средний винрейт известных: <span style="color:' +
            winColor(ctx, t.avgWinrate) +
            ';font-weight:700">' +
            pctHtml(ctx, t.avgWinrate) +
            '</span> (' +
            val(ctx, t.knownCount) +
            ')'
          : ' · винрейт игроков —') +
        '<div style="max-height:260px;overflow-y:auto;margin-top:6px">' +
        (Array.isArray(t.players) ? t.players : [])
          .map((rawPlayer) => {
            const p = obj(rawPlayer);
            return (
              '<div style="display:flex;gap:8px;justify-content:space-between;padding:2px 0">' +
              '<span>' +
              (p.clanTag ? '[' + esc(ctx, p.clanTag) + '] ' : '') +
              esc(ctx, p.nickname || '—') +
              '</span><span>' +
              esc(ctx, p.tankName || (p.tankId ? 'танк #' + p.tankId : '—')) +
              '</span><span style="color:' +
              winColor(ctx, p.apiWinrate) +
              ';font-weight:700">' +
              pctHtml(ctx, p.apiWinrate) +
              '</span><span>' +
              val(ctx, p.apiBattles) +
              '</span><span style="color:' +
              dmgColor(ctx, p.apiAvgDamage) +
              ';font-weight:700">' +
              val(ctx, p.apiAvgDamage) +
              '</span></div>'
            );
          })
          .join('') +
        '</div></div>'
      );
    };
    return (
      '<div class="hint">' +
      esc(ctx, battle.map || 'Карта —') +
      ' · ' +
      esc(ctx, battle.mode || 'режим —') +
      ' · урон ' +
      val(ctx, battle.damage) +
      ' · ассист ' +
      val(ctx, battle.assisted) +
      ' · блок ' +
      val(ctx, battle.blocked) +
      ' · кредиты ' +
      val(ctx, battle.credits) +
      ' · опыт ' +
      val(ctx, battle.xp) +
      '</div>' +
      '<div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:8px">' +
      (Array.isArray(battle.teams) ? battle.teams : []).map(teamHtml).join('') +
      '</div>'
    );
  }
  function sessionHtml(ctx, a12) {
    const root = obj(a12);
    const s = obj(root.summary);
    const st = obj(root.streaks);
    const rec = obj(root.records);
    const rows = [
      ['Бои', val(ctx, s.battles)],
      ['Победы', val(ctx, s.wins)],
      ['Винрейт', pctHtml(ctx, s.winrate)],
      ['Ср. урон', val(ctx, s.avgDamage)],
      ['Ср. опыт', val(ctx, s.avgXp)],
      ['Фраги за бой', s.avgFrags == null ? '—' : esc(ctx, String(s.avgFrags).replace('.', ','))],
      [
        'Засвет за бой',
        s.avgSpotted == null ? '—' : esc(ctx, String(s.avgSpotted).replace('.', ',')),
      ],
      ['Сбитие захвата', val(ctx, s.droppedCapture)],
      ['Выживаемость', pctHtml(ctx, s.survival)],
    ];
    return (
      '<div style="display:flex;gap:14px;flex-wrap:wrap">' +
      rows.map((r) => '<span>' + r[0] + ': <b>' + r[1] + '</b></span>').join('') +
      '</div>' +
      '<div class="hint" style="margin-top:6px">Серия: ' +
      (typeof st.n === 'number' &&
      Number.isFinite(st.n) &&
      st.n > 0 &&
      (st.kind === 'W' || st.kind === 'L')
        ? (st.kind === 'W' ? 'побед ' : 'поражений ') + val(ctx, st.n) + ' подряд'
        : '—') +
      ' · лучшая победная ' +
      val(ctx, st.bestWin) +
      ' · рекорды сессии: урон ' +
      val(ctx, rec.maxDamage) +
      ', опыт ' +
      val(ctx, rec.maxXp) +
      ', фраги ' +
      val(ctx, rec.maxFrags) +
      '</div>' +
      (st.tiltText
        ? '<div class="hint" style="color:#ffb454">' + esc(ctx, st.tiltText) + '</div>'
        : '')
    );
  }
  function historyHtml(ctx, a12) {
    const root = obj(a12);
    const days = (Array.isArray(root.history) ? root.history : []).slice(0, 14);
    const phases = Array.isArray(root.phases) ? root.phases : [];
    if (!days.length) return '<div class="hint">История по дням появится после первых боёв.</div>';
    return (
      '<div style="max-height:220px;overflow-y:auto">' +
      days
        .map((rawDay) => {
          const d = obj(rawDay);
          return (
            '<div style="display:flex;gap:12px;justify-content:space-between;padding:2px 0"><span>' +
            esc(ctx, d.date) +
            '</span><span>' +
            val(ctx, d.battles) +
            ' боёв</span><span style="color:' +
            winColor(ctx, d.winrate) +
            ';font-weight:700">' +
            pctHtml(ctx, d.winrate) +
            '</span><span>ср. урон ' +
            val(ctx, d.avgDamage) +
            '</span></div>'
          );
        })
        .join('') +
      '</div>' +
      (phases.length
        ? '<div class="hint" style="margin-top:6px">Фазы по 10 боёв: ' +
          phases
            .map((rawPhase) => {
              const p = obj(rawPhase);
              return val(ctx, p.from) + '–' + val(ctx, p.to) + ': ' + pctHtml(ctx, p.winrate);
            })
            .join(' · ') +
          '</div>'
        : '')
    );
  }
  function a12Html(ctx, a12) {
    if (!a12 || typeof a12 !== 'object')
      return '<div class="hint">Разбор боя и сессии загружается.</div>';
    const comb = obj(a12.combined);
    const fc = obj(a12.forecast);
    const clan = obj(a12.clan);
    const hitlog = a12.hitlog && typeof a12.hitlog === 'object' ? a12.hitlog : null;
    return (
      '<div class="card"><h2 style="margin-top:0">🎯 Разбор боя и сессии</h2>' +
      countersHtml(ctx, a12) +
      '<div style="margin-top:12px"><b>Состав последнего боя из реплея</b>' +
      rosterHtml(ctx, a12.lastBattle) +
      '</div>' +
      (hitlog
        ? '<div class="hint" style="margin-top:8px">Хитлог боя: выстрелы ' +
          val(ctx, hitlog.shots) +
          ' · попадания ' +
          val(ctx, hitlog.hits) +
          ' · пробития ' +
          val(ctx, hitlog.penetrations) +
          '. ' +
          esc(ctx, hitlog.note) +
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
      esc(ctx, comb.note || '') +
      '</div>' +
      '<div class="hint">Прогноз до боя: ' +
      (fc.available
        ? esc(ctx, fc.tankName || 'танк') +
          ' — ожидаемый урон ' +
          val(ctx, fc.expectedDamage) +
          ', ассист ' +
          val(ctx, fc.expectedAssisted) +
          '. ' +
          esc(ctx, fc.note)
        : esc(ctx, fc.note || '—')) +
      '</div>' +
      '<div class="hint">Клан-тег: ' +
      (clan.tag ? '[' + esc(ctx, clan.tag) + '] (' + esc(ctx, clan.source) + ')' : '—') +
      ' · Папка реплеев: ' +
      esc(ctx, obj(a12.watcher).message || '—') +
      '</div>' +
      '</div>'
    );
  }
  root.SectionA12Ui = { a12Html: a12Html, rosterHtml: rosterHtml, sessionHtml: sessionHtml };
})(typeof self !== 'undefined' ? self : this);
