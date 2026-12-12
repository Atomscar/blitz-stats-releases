// Blitz Stats 2.2.8, пакет ПЭК: экономика аккаунта (запрос
// пользователя 12 Dec 2026 09:05 CET «после ввода API-ключа добавлять
// экономику»). Единый чистый модуль main+renderer.
//
// ЧТО РЕАЛЬНО ОТДАЁТ WG API (проверено без ключа пользователя: по
// документации полей account/info и коду приложения):
// - обычным application_id БЕЗ входа через WG ID отдаются только
//   публичные счётчики опыта: statistics.all.xp / max_xp аккаунта и
//   all.xp по танкам (tanks/stats). Кредитов/золота там нет;
// - баланс кредитов, золото и свободный опыт лежат в private.*
//   (private.credits / private.gold / private.free_xp, рядом
//   private.is_premium, private.premium_expires_at,
//   private.battle_life_time) — это приватные поля: без access_token
//   входа через WG ID сервер их не отдаёт, а запрос private.* без
//   токена отклоняется (урок 2.1.7: INVALID_FIELDS на весь ответ).
//   Поэтому баланс в этой версии НЕ запрашивается и НЕ показывается:
//   выдуманной цифры нет, в UI честная подпись. Включение после
//   живой проверки с токеном — список 2.2.9;
// - кредиты/золото ЗА БОЙ и по танку API не публикует вообще
//   (ни обычным ключом, ни с токеном такого поля нет).
//
// Откуда экономика здесь: реплеи .wotbreplay (кредиты/опыт/свободный
// опыт/длительность за бой — валовые, ремонт и снаряды в реплее не
// учитываются, «чистая прибыль» не считается), журнал ручного
// ввода/OCR (П6, помечен источником, официальную статистику не
// мутирует и с реплеями НЕ суммируется — один бой мог попасть в оба
// источника) и снимки опыта (xp в снимке; старые снимки без xp дают
// честное «нет данных», а не ноль). Тренировочная комната в
// экономику не входит: там нет экономики боя.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pek228 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Таблица доступности полей: доказательство для отчёта и UI.
  // access: 'key' — обычный application_id; 'token' — только вход
  // через WG ID (access_token); 'none' — API не публикует.
  const API_FIELDS = [
    { field: 'statistics.all.xp (опыт аккаунта)', access: 'key' },
    { field: 'statistics.all.max_xp (рекорд опыта)', access: 'key' },
    { field: 'tanks/stats all.xp (опыт по танку)', access: 'key' },
    { field: 'private.credits (баланс кредитов)', access: 'token' },
    { field: 'private.gold (баланс золота)', access: 'token' },
    { field: 'private.free_xp (свободный опыт)', access: 'token' },
    { field: 'private.is_premium / premium_expires_at', access: 'token' },
    { field: 'private.battle_life_time (время в боях)', access: 'token' },
    { field: 'кредиты/золото за бой и по танку', access: 'none' },
  ];

  const BALANCE_NOTE =
    'Баланс кредитов, золота и свободного опыта обычным ключом не ' +
    'отдаётся: это приватные поля аккаунта, для них нужен вход через ' +
    'WG ID. Цифру не выдумываем — ниже только заработанное по реплеям ' +
    'и журналу.';
  const EMPTY_NOTE =
    'Нет данных: включите запись реплеев в игре и сыграйте бой — или ' +
    'запишите бой в журнал ниже. Нулей вместо данных не показываем.';
  const GROSS_NOTE =
    'Кредиты валовые: ремонт и снаряды в реплее не учитываются, ' + 'чистая прибыль не считается.';

  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  // ПBA-230: одна строгая валидация цифр для реплеев и журнала —
  // только конечное неотрицательное число (не bool/[]/строка/минус).
  function strictNum(v) {
    return isNum(v) && v >= 0 ? v : null;
  }
  function tsOf(e) {
    if (isNum(e.ts) && e.ts > 0) return e.ts;
    const t = Date.parse(e.date || e.at || '');
    return Number.isFinite(t) ? t : null;
  }

  // Одна запись экономики из реплея ленты store.replayFeed.
  // null — запись не экономика (тренировка/мусор без цифр).
  function replayEntry(r) {
    if (!r || typeof r !== 'object') return null;
    // ПBA-230: тренировка опознаётся и по roomType, и по mode (trim/case).
    const isTraining = (v) =>
      String(v || '')
        .trim()
        .toLowerCase()
        .indexOf('тренировоч') === 0;
    if (isTraining(r.roomType) || isTraining(r.mode)) return null;
    const credits = strictNum(r.credits);
    const xp = strictNum(r.xp);
    if (credits == null && xp == null) return null;
    const dur = strictNum(r.durationSecs);
    return {
      ts: tsOf(r),
      tankId: r.tankId != null ? r.tankId : null,
      tank: r.tankName || r.tank || (r.tankId != null ? 'Танк ' + r.tankId : 'Без танка'),
      mode: r.roomType || r.mode || 'Режим не указан',
      result: r.result || null,
      credits: credits,
      xp: xp,
      freeXp: strictNum(r.freeXp),
      durationMin: dur != null && dur > 0 ? dur / 60 : null,
      source: 'replay',
    };
  }

  // Агрегат набора боёв. Средние — только по боям, где поле реально
  // есть (знаменатель честный); нет поля ни в одном бою — null («—»).
  function aggregate(entries) {
    // ПРЕНД-H230: null/мусор в журнале не роняет агрегат и не считается боем;
    // цифры — только строгие неотрицательные числа.
    const list = (Array.isArray(entries) ? entries : []).filter(
      (e) => e && typeof e === 'object' && !Array.isArray(e),
    );
    const strict = strictNum;
    let credits = 0;
    let creditsN = 0;
    let xp = 0;
    let xpN = 0;
    let freeXp = 0;
    let freeXpN = 0;
    let timedCredits = 0;
    let minutes = 0;
    let wins = 0;
    let resultsN = 0;
    for (const e of list) {
      const ec = strict(e.credits);
      const ex = strict(e.xp);
      const ef = strict(e.freeXp);
      const ed = strict(e.durationMin);
      if (ec != null) {
        credits += ec;
        creditsN++;
        if (ed != null && ed > 0) {
          timedCredits += ec;
          minutes += ed;
        }
      }
      if (ex != null) {
        xp += ex;
        xpN++;
      }
      if (ef != null) {
        freeXp += ef;
        freeXpN++;
      }
      if (e.result === 'win' || e.result === 'loss' || e.result === 'draw') {
        resultsN++;
        if (e.result === 'win') wins++;
      }
    }
    return {
      battles: list.length,
      credits: creditsN ? credits : null,
      creditsBattles: creditsN,
      creditsPerBattle: creditsN ? Math.round(credits / creditsN) : null,
      creditsPerMinute: minutes > 0 ? Math.round(timedCredits / minutes) : null,
      timedBattles: list.filter((e) => strict(e.credits) != null && strict(e.durationMin) > 0)
        .length,
      xp: xpN ? xp : null,
      xpPerBattle: xpN ? Math.round(xp / xpN) : null,
      freeXp: freeXpN ? freeXp : null,
      winrate: resultsN ? +((100 * wins) / resultsN).toFixed(2) : null,
    };
  }

  function groupRows(entries, keyOf, labelOf) {
    // ПBA-230: Map — ключи 'constructor'/'__proto__' не роняют карточку.
    const by = new Map();
    for (const e of entries) {
      const k = keyOf(e);
      if (!by.has(k)) by.set(k, { label: labelOf(e), list: [] });
      by.get(k).list.push(e);
    }
    return [...by.values()]
      .map((g) => Object.assign({ label: g.label }, aggregate(g.list)))
      .sort(
        (a, b) => (b.creditsPerBattle || 0) - (a.creditsPerBattle || 0) || b.battles - a.battles,
      );
  }

  // Опыт по снимкам: дельта xp между снимком на/перед датой fromDate
  // и текущей карьерой. Снимок без xp (старый формат) или карьера без
  // xp — честный null; отрицательная дельта — противоречие, не clamp.
  function validDateStr(v) {
    // ПBA-230: реальная календарная дата, не '2026-13-40'.
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }
  function snapshotXp(snapshots, career, fromDate) {
    const list = (Array.isArray(snapshots) ? snapshots : [])
      .filter((s) => s && validDateStr(s.date) && strictNum(s.xp) != null)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const curXp = career ? strictNum(career.xp) : null;
    const curBattles = career ? strictNum(career.regularBattles) : null;
    if (!list.length || curXp == null || curBattles == null) return null;
    const from = validDateStr(fromDate) ? fromDate : null;
    let base = null;
    for (const s of list) if (!from || s.date <= from) base = s;
    if (!base) return null;
    const xpDelta = curXp - base.xp;
    // ПBA-230: снимок без regularBattles — база боёв неизвестна (null),
    // xpPerBattle не считается от всей карьеры под видом периода.
    const baseBattles = strictNum(base.regularBattles);
    const battlesDelta = baseBattles == null ? null : curBattles - baseBattles;
    if (xpDelta < 0 || (battlesDelta != null && battlesDelta < 0)) {
      return { contradiction: true, fromDate: base.date };
    }
    return {
      fromDate: base.date,
      battles: battlesDelta,
      xp: xpDelta,
      xpPerBattle:
        battlesDelta != null && battlesDelta > 0 ? Math.round(xpDelta / battlesDelta) : null,
    };
  }

  // Главная модель. opts: {replays, journal, sessionStartedAt (ms),
  // today (игровой день 'YYYY-MM-DD'), gameDayFn(ms)->date, snapshots,
  // career, weekFromDate}. Вход не мутируется.
  function economyModel(opts) {
    const o = opts || {};
    const entries = (Array.isArray(o.replays) ? o.replays : [])
      .map(replayEntry)
      .filter(Boolean)
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const journal = Array.isArray(o.journal) ? o.journal : [];
    // ПBA-230: null-прототип — source '__proto__'/'constructor' считается
    // обычной записью; цифры журнала строгие, как у реплеев.
    const journalBySource = Object.create(null);
    let journalCredits = 0;
    let journalCreditsN = 0;
    for (const e of journal) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
      const jc = strictNum(e.credits);
      if (jc == null && strictNum(e.xp) == null) continue;
      const src = typeof e.source === 'string' && e.source ? e.source : 'manual-entry';
      journalBySource[src] = (journalBySource[src] || 0) + 1;
      if (jc != null) {
        journalCredits += jc;
        journalCreditsN++;
      }
    }
    const sessionFrom = isNum(o.sessionStartedAt) ? o.sessionStartedAt : null;
    // ПBA-230: реплей из будущего (часы/копия) в текущую сессию не входит.
    const nowMs = isNum(o.now) ? o.now : Date.now();
    const sessionEntries =
      sessionFrom == null
        ? []
        : entries.filter((e) => e.ts != null && e.ts >= sessionFrom && e.ts <= nowMs);
    const dayEntries =
      o.today && typeof o.gameDayFn === 'function'
        ? entries.filter((e) => e.ts != null && o.gameDayFn(e.ts) === o.today)
        : [];
    const all = aggregate(entries);
    return {
      available: entries.length > 0,
      balanceNote: BALANCE_NOTE,
      emptyNote: EMPTY_NOTE,
      grossNote: GROSS_NOTE,
      apiFields: API_FIELDS,
      all: all,
      session: Object.assign(aggregate(sessionEntries), {
        hasSession: sessionFrom != null,
      }),
      day: aggregate(dayEntries),
      byTank: groupRows(
        entries,
        (e) => (e.tankId != null ? 'id:' + e.tankId : 'name:' + e.tank),
        (e) => e.tank,
      ),
      byMode: groupRows(
        entries,
        (e) => e.mode,
        (e) => e.mode,
      ),
      journal: {
        battles: Object.keys(journalBySource).reduce((s, k) => s + journalBySource[k], 0),
        bySource: journalBySource,
        credits: journalCreditsN ? journalCredits : null,
        note:
          'Журнал (ручной ввод/OCR) считается отдельно и с реплеями не ' +
          'суммируется: один бой мог попасть в оба источника. ' +
          'Официальную статистику журнал не меняет.',
      },
      snapshotXpWeek: snapshotXp(o.snapshots, o.career, o.weekFromDate || null),
    };
  }

  const SOURCE_LABELS = {
    replay: 'реплеи',
    'manual-entry': 'введено вручную',
    'ocr-screenshot': 'распознано со скриншота',
    'ocr-auto-preliminary': 'OCR экрана результатов (предварительно)',
  };

  function kv(ctx, label, value) {
    return (
      '<div class="p1-kv"><span>' +
      ctx.esc(label) +
      '</span><b style="font-variant-numeric:tabular-nums">' +
      value +
      '</b></div>'
    );
  }
  function aggLine(ctx, a) {
    if (!a || !a.battles) return 'нет боёв с данными';
    const parts = [
      ctx.fmt(a.battles) + ' ' + ctx.plural(a.battles, 'бой', 'боя', 'боёв'),
      'кредиты ' + ctx.fmt(a.credits),
      ctx.fmt(a.creditsPerBattle) + '/бой',
    ];
    if (a.creditsPerMinute != null) parts.push(ctx.fmt(a.creditsPerMinute) + '/мин');
    parts.push('опыт ' + ctx.fmt(a.xp) + ' (' + ctx.fmt(a.xpPerBattle) + '/бой)');
    if (a.freeXp != null) parts.push('своб. опыт ' + ctx.fmt(a.freeXp));
    return parts.join(' · ');
  }
  function rowsTable(ctx, title, rows) {
    if (!Array.isArray(rows) || !rows.length) return '';
    const body = rows
      .slice(0, 12)
      .map(
        (r) =>
          '<tr><td>' +
          ctx.esc(r.label) +
          '</td><td>' +
          ctx.fmt(r.battles) +
          '</td><td>' +
          ctx.fmt(r.credits) +
          '</td><td>' +
          ctx.fmt(r.creditsPerBattle) +
          '</td><td>' +
          ctx.fmt(r.creditsPerMinute) +
          '</td><td>' +
          ctx.fmt(r.xpPerBattle) +
          '</td></tr>',
      )
      .join('');
    return (
      '<div style="margin-top:10px"><b>' +
      ctx.esc(title) +
      '</b></div>' +
      '<div style="max-height:300px;overflow-y:auto;margin-top:6px">' +
      '<table class="trk" style="font-variant-numeric:tabular-nums"><thead><tr><th>' +
      ctx.esc(title === 'По танкам (реплеи)' ? 'Танк' : 'Режим') +
      '</th><th>Боёв</th><th>Кредиты</th><th>Кр./бой</th><th>Кр./мин</th><th>Опыт/бой</th></tr></thead><tbody>' +
      body +
      '</tbody></table></div>' +
      // ПBA-230: обрезка до 12 строк честно подписана.
      (rows.length > 12
        ? '<div class="hint" style="margin-top:4px">Показано 12 из ' +
          rows.length +
          ' — остальные ниже по кредитам за бой.</div>'
        : '')
    );
  }

  // HTML карточки «Экономика аккаунта». journalHtml — существующая
  // форма/таблица журнала П6 (один дом, без дубля карточек).
  function economyHtml(ctx, m, journalHtml) {
    const head = '<div class="hint">' + ctx.esc(BALANCE_NOTE) + '</div>';
    const journal =
      '<div style="margin-top:14px"><b>Журнал боя (вручную / OCR)</b></div>' +
      (journalHtml || '<div class="hint">Журнал недоступен.</div>');
    if (!m || !m.available) {
      const snap =
        m && m.snapshotXpWeek && !m.snapshotXpWeek.contradiction
          ? kv(
              ctx,
              'Опыт по снимкам с ' + m.snapshotXpWeek.fromDate,
              ctx.fmt(m.snapshotXpWeek.xp) + ' за ' + ctx.fmt(m.snapshotXpWeek.battles) + ' боёв',
            )
          : '';
      return (
        head +
        '<div class="hint" style="margin-top:8px">' +
        ctx.esc(EMPTY_NOTE) +
        '</div>' +
        snap +
        journal
      );
    }
    const journalLine = m.journal?.battles
      ? kv(
          ctx,
          'Журнал отдельно (не суммируется с реплеями)',
          ctx.fmt(m.journal.battles) + ' зап. · кредиты ' + ctx.fmt(m.journal.credits),
        )
      : '';
    const snap = m.snapshotXpWeek
      ? m.snapshotXpWeek.contradiction
        ? '<div class="hint" style="margin-top:6px">Снимки опыта расходятся с карьерой — цифра скрыта, а не подогнана.</div>'
        : kv(
            ctx,
            'Опыт по снимкам с ' + m.snapshotXpWeek.fromDate,
            ctx.fmt(m.snapshotXpWeek.xp) +
              ' (' +
              ctx.fmt(m.snapshotXpWeek.xpPerBattle) +
              '/бой, ' +
              ctx.fmt(m.snapshotXpWeek.battles) +
              ' боёв)',
          )
      : '';
    return (
      head +
      kv(ctx, 'Сессия (реплеи с начала сессии)', ctx.esc(aggLine(ctx, m.session))) +
      kv(ctx, 'Сегодня, игровой день (реплеи)', ctx.esc(aggLine(ctx, m.day))) +
      kv(ctx, 'Все импортированные реплеи', ctx.esc(aggLine(ctx, m.all))) +
      journalLine +
      snap +
      rowsTable(ctx, 'По танкам (реплеи)', m.byTank) +
      rowsTable(ctx, 'По режимам (реплеи)', m.byMode) +
      '<div class="hint" style="margin-top:8px">' +
      ctx.esc(GROSS_NOTE) +
      ' ' +
      ctx.esc(m.journal?.note || '') +
      '</div>' +
      journal
    );
  }

  for (const f of API_FIELDS) Object.freeze(f);
  Object.freeze(API_FIELDS);
  Object.freeze(SOURCE_LABELS);
  return {
    API_FIELDS: API_FIELDS,
    BALANCE_NOTE: BALANCE_NOTE,
    EMPTY_NOTE: EMPTY_NOTE,
    GROSS_NOTE: GROSS_NOTE,
    SOURCE_LABELS: SOURCE_LABELS,
    replayEntry: replayEntry,
    aggregate: aggregate,
    snapshotXp: snapshotXp,
    economyModel: economyModel,
    economyHtml: economyHtml,
  };
});
