// Blitz Stats 2.2.8, пакет П6 (№119–123, 132–134): чистые модели
// Честность цифр: невозможное/отсутствующее — null («—» в UI), без
// clamp вместо честности; производные пересчитываются из тоталов.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SectionP6 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  }
  // ПBB-230: счётчики (бои/победы/тоталы) целые; 100,6 боя не бывает.
  function intNum(v) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
  }
  // WN8 бывает отрицательным — это честная цифра, а не «—».
  function wn8Num(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  // Обрезка по кодовым точкам: slice по code units оставлял
  // одинокий high surrogate на конце имени с эмодзи.
  function trunc(v, n) {
    return [...String(v)].slice(0, n).join('');
  }
  function pctOf(part, whole) {
    const p = intNum(part);
    const w = intNum(whole);
    if (p == null || !w || p > w) return null;
    return Math.round((10000 * p) / w) / 100;
  }
  function fmtInt(v) {
    const n = num(v);
    return n == null ? '—' : Math.round(n).toLocaleString('ru-RU');
  }
  function fmtPct(v) {
    const n = num(v);
    return n == null || n > 100 ? '—' : n.toFixed(2).replace('.', ',') + '%';
  }
  // ---------- №119: сравнение игроков ----------
  function careerSide(c, nickname) {
    const x = c || {};
    const battles = intNum(x.regularBattles);
    return {
      // ПЛОК2-230: обрезка ника по кодовым точкам (lone surrogate).
      nickname: trunc(nickname || x.nickname || 'Игрок', 32),
      battles: battles,
      wins: intNum(x.wins),
      winrate: pctOf(x.wins, battles),
      avgDamage:
        battles && intNum(x.damageDealt) != null ? Math.round(x.damageDealt / battles) : null,
      wn8: wn8Num(x.wn8),
      survival: pctOf(x.survived, battles),
      accuracy: pctOf(x.hits, x.shots),
      avgXp: battles && intNum(x.xp) != null ? Math.round(x.xp / battles) : null,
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
      return {
        key: r[0],
        label: r[1],
        kind: r[2],
        me: va,
        opp: vb,
        delta: both ? Math.round((va - vb) * 100) / 100 : null,
        winner: !both || va === vb ? null : va > vb ? 'me' : 'opp',
      };
    });
    return {
      me: a,
      opp: b,
      rows: rows,
      wn8Note:
        a.wn8 == null || b.wn8 == null
          ? 'WN8 показан, только когда эталонные средние загружены и по танкам хватает данных; иначе честное «—».'
          : 'WN8 — по эталонным средним, одинаковая база для обоих.',
    };
  }
  function topTanksModel(rows, limit) {
    const list = (Array.isArray(rows) ? rows : [])
      .filter((t) => t && intNum(t.battles) > 0)
      .map((t) => ({
        tankId: t.tankId != null ? t.tankId : t.tank_id,
        name: trunc(t.name || 'Танк ' + (t.tankId != null ? t.tankId : t.tank_id), 48),
        battles: t.battles,
        winrate: pctOf(t.wins, t.battles),
        avgDamage:
          intNum(t.damageTotal != null ? t.damageTotal : t.damage) != null
            ? Math.round((t.damageTotal != null ? t.damageTotal : t.damage) / t.battles)
            : num(t.avgDamage),
      }))
      .sort((x, y) => y.battles - x.battles);
    // ПBB-230: limit=-1 не режет последний, limit=0 — пусто, а не 5.
    const lim =
      limit == null
        ? 5
        : Number.isFinite(Number(limit))
          ? Math.max(0, Math.floor(Number(limit)))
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
  function dayKeyValid(s) {
    if (typeof s !== 'string') return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return (
      d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
    );
  }
  function shiftDay(s, delta) {
    const p = s.split('-');
    const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + delta));
    return (
      d.getUTCFullYear() +
      '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') +
      '-' +
      String(d.getUTCDate()).padStart(2, '0')
    );
  }
  function calendarModel(days, todayStr, spanDays) {
    const span = Math.min(182, Math.max(7, Math.round(spanDays) || 84));
    if (!dayKeyValid(todayStr)) return { available: false, note: 'Нет сегодняшней даты.' };
    const byDate = {};
    let invalidDays = 0;
    (Array.isArray(days) ? days : []).forEach((d) => {
      if (!d || !dayKeyValid(d.date)) return;
      // ПAA7-230: дробные бои/победы — битые данные, не округляем.
      const b = Number.isInteger(d.battles) && d.battles > 0 ? d.battles : null;
      const w = Number.isInteger(d.wins) && d.wins >= 0 ? d.wins : null;
      if (!b || w == null || w > b) {
        invalidDays++;
        return;
      }
      const prev = byDate[d.date];
      if (!prev) {
        byDate[d.date] = {
          date: d.date,
          battles: b,
          wins: w,
          winrate: pctOf(w, b),
          avgDamage: num(d.avgDamage),
          wn8: wn8Num(d.wn8),
        };
        return;
      }
      // ПAA7-230: дубль даты суммируется, а не затирает бои дня;
      // средние — взвешенно, неизвестное у одной части — null.
      const totalB = prev.battles + b;
      const weighted = (a, c) =>
        a != null && c != null ? Math.round((a * prev.battles + c * b) / totalB) : null;
      prev.avgDamage = weighted(prev.avgDamage, num(d.avgDamage));
      prev.wn8 = weighted(prev.wn8, wn8Num(d.wn8));
      prev.battles = totalB;
      prev.wins += w;
      prev.winrate = pctOf(prev.wins, prev.battles);
    });
    const cells = [];
    const weekday = WEEKDAYS_RU.map((name, i) => ({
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
    for (let i = span - 1; i >= 0; i--) {
      const date = shiftDay(todayStr, -i);
      const data = byDate[date] || null;
      cells.push({ date: date, data: data });
      if (data) {
        playedDays++;
        totalBattles += data.battles;
        totalWins += data.wins;
        const p = date.split('-');
        const wd = (new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay() + 6) % 7;
        weekday[wd].battles += data.battles;
        weekday[wd].wins += data.wins;
        weekday[wd].days++;
      }
    }
    weekday.forEach((w) => {
      w.winrate = pctOf(w.wins, w.battles);
    });
    const enough = weekday.filter((w) => w.battles >= 10 && w.winrate != null);
    let best = null;
    let worst = null;
    if (enough.length >= 2) {
      const sorted = enough.slice().sort((x, y) => y.winrate - x.winrate);
      best = sorted[0];
      worst = sorted[sorted.length - 1];
      if (best.winrate === worst.winrate) {
        best = null;
        worst = null;
      }
    }
    return {
      available: playedDays > 0,
      spanDays: span,
      cells: cells,
      weekday: weekday,
      bestWeekday: best,
      worstWeekday: worst,
      playedDays: playedDays,
      totalBattles: totalBattles,
      winrate: pctOf(totalWins, totalBattles),
      invalidDays: invalidDays,
      note: 'Пустая ячейка — нет снимка за день, а не ноль боёв. WN8 дня не считается: снимки не хранят засвет и фраги по дням.',
    };
  }
  // ---------- №121: recap «Мой путь» ----------
  function recapModel(input) {
    const i = input || {};
    const c = i.career || {};
    const battles = intNum(c.regularBattles);
    const created = num(i.createdAt != null ? i.createdAt : c.createdAt);
    const now = num(i.now) || Date.now();
    let years = null;
    if (created && created * 1000 < now) {
      years = Math.round(((now - created * 1000) / (365.25 * 86400000)) * 10) / 10;
    }
    const top = topTanksModel(i.topTanks, 1)[0] || null;
    const hist = (Array.isArray(i.battleHistory) ? i.battleHistory : []).filter(
      (e) => e && e.battles === 1 && num(e.damage) != null,
    );
    const bestBattle = hist.length ? hist.reduce((m, e) => (e.damage > m.damage ? e : m)) : null;
    const medals = i.medals && typeof i.medals === 'object' ? i.medals : null;
    return {
      nickname: trunc(i.nickname || c.nickname || 'Игрок', 32),
      periodLabel: trunc(i.periodLabel || 'за всё время (официальные данные)', 80),
      empty: !battles,
      yearsInGame: years,
      battles: battles,
      winrate: pctOf(c.wins, battles),
      totalDamage: intNum(c.damageDealt),
      avgDamage:
        battles && intNum(c.damageDealt) != null ? Math.round(c.damageDealt / battles) : null,
      frags: intNum(c.frags),
      medalsOwned: medals ? intNum(medals.owned != null ? medals.owned : medals.got) : null,
      medalsTotal: medals ? intNum(medals.total) : null,
      bestTank: top,
      bestBattle: bestBattle
        ? {
            damage: bestBattle.damage,
            tank: trunc(bestBattle.tank || '', 48) || null,
            at: bestBattle.at || null,
          }
        : null,
      recordDamage: intNum(c.recordDamage),
      note:
        years == null
          ? 'Дата создания аккаунта сервером не отдана в текущих данных — «лет в игре» честно «—».'
          : '',
    };
  }
  // ---------- №123: коллекция медалей ----------
  function medalsModel(all, owned, filter) {
    const list = Array.isArray(all) ? all : [];
    const own = owned && typeof owned === 'object' ? owned : {};
    if (!list.length) return { available: false, note: 'Список всех медалей не загружен.' };
    // ПBB-230: дубль id — одна медаль, а не две; count целый >=1.
    const seenIds = new Set();
    const rows = list
      .filter((a) => {
        if (!a || (a.achievement_id == null && a.id == null)) return false;
        const id = String(a.achievement_id != null ? a.achievement_id : a.id);
        if (seenIds.has(id)) return false;
        seenIds.add(id);
        return true;
      })
      .map((a) => {
        const id = String(a.achievement_id != null ? a.achievement_id : a.id);
        const count = intNum(own[id]) || 0;
        const cur = num(a.progressCurrent);
        const target = num(a.progressTarget);
        return {
          id: id,
          name: trunc(a.name || id, 80),
          description: trunc(a.description || '', 300),
          condition: trunc(a.condition || '', 300),
          section: String(a.section || 'other'),
          // ПBB-230: только https:/data:image; javascript: в src не идёт.
          image:
            typeof a.image === 'string' &&
            (/^https:\/\/[^\s"'<>]+$/i.test(a.image.trim()) ||
              /^data:image\/(png|jpe?g|gif|webp);[^\s"'<>]+$/i.test(a.image.trim()))
              ? a.image.trim()
              : null,
          order: typeof a.order === 'number' && Number.isFinite(a.order) ? a.order : 999,
          count: count,
          owned: count > 0,
          rarity: num(a.rarity) != null && a.rarity <= 100 ? a.rarity : null,
          progress:
            cur != null && target > 0 && cur <= target
              ? { current: cur, target: target, remaining: target - cur }
              : null,
        };
      })
      .sort((x, y) => x.order - y.order || x.name.localeCompare(y.name, 'ru'));
    const ownedCount = rows.filter((r) => r.owned).length;
    const missing = rows.filter((r) => !r.owned);
    const withProgress = missing
      .filter((r) => r.progress)
      .sort(
        (x, y) =>
          x.progress.remaining / x.progress.target - y.progress.remaining / y.progress.target,
      );
    const nextGoal = withProgress[0]
      ? { row: withProgress[0], kind: 'progress' }
      : missing[0]
        ? { row: missing[0], kind: 'next-in-list' }
        : null;
    const f = filter === 'owned' || filter === 'missing' ? filter : 'all';
    return {
      available: true,
      total: rows.length,
      owned: ownedCount,
      got: ownedCount,
      missing: missing.length,
      pct: rows.length ? Math.round((1000 * ownedCount) / rows.length) / 10 : null,
      filter: f,
      rows: f === 'all' ? rows : rows.filter((r) => (f === 'owned' ? r.owned : !r.owned)),
      allRows: rows,
      nextGoal: nextGoal,
      rarityNote: rows.some((r) => r.rarity != null)
        ? ''
        : 'Редкость медалей сервер не публикует — процент не выдумывается.',
    };
  }
  // ---------- №122: OCR-экономика ----------
  function validateEconomyEntry(input, parsed, nowIso) {
    const i = input || {};
    const p = parsed || {};
    const credits = num(i.credits != null ? i.credits : p.credits);
    const xp = num(i.xp != null ? i.xp : p.xp);
    if (credits == null && xp == null) {
      return {
        ok: false,
        reason: 'no-numbers',
        message:
          'Не распознаны кредиты и опыт — вставьте текст экрана результатов или введите цифры вручную.',
      };
    }
    if (credits != null && (!Number.isInteger(credits) || credits > 1000000))
      return {
        ok: false,
        reason: 'credits-range',
        message: 'Кредиты вне разумного диапазона (0–1 000 000).',
      };
    if (xp != null && (!Number.isInteger(xp) || xp > 10000))
      return { ok: false, reason: 'xp-range', message: 'Опыт вне разумного диапазона (0–10 000).' };
    // ПBB-230: урон боя тоже в разумном диапазоне, а не 999 999 999.
    if (p.damage != null && !(Number.isInteger(p.damage) && p.damage >= 0 && p.damage <= 20000))
      return {
        ok: false,
        reason: 'damage-range',
        message: 'Урон вне разумного диапазона (0–20 000).',
      };
    const durationMin = num(i.durationMin);
    if (durationMin != null && (durationMin <= 0 || durationMin > 60)) {
      return {
        ok: false,
        reason: 'duration-range',
        message: 'Длительность боя — от 0 до 60 минут.',
      };
    }
    const fromText = typeof i.text === 'string' && i.text.trim().length > 0;
    return {
      ok: true,
      entry: {
        at: nowIso || new Date().toISOString(),
        tank: trunc(String(i.tank || '').trim(), 48) || null,
        credits: credits,
        xp: xp,
        damage: intNum(p.damage),
        win: typeof p.win === 'boolean' ? p.win : null,
        durationMin: durationMin,
        source: fromText ? 'ocr-screenshot' : 'manual-entry',
        note: fromText ? 'Распознано со скриншота' : 'Введено вручную',
      },
    };
  }
  function economyModel(entries) {
    const list = (Array.isArray(entries) ? entries : []).filter(
      (e) => e && (num(e.credits) != null || num(e.xp) != null),
    );
    // ПBB-230: танк '__proto__'/'constructor' не загрязняет прототип.
    const byTank = Object.create(null);
    let creditsSum = 0;
    let creditsN = 0;
    let xpSum = 0;
    let xpN = 0;
    list.forEach((e) => {
      const key = e.tank || 'Без танка';
      if (!byTank[key])
        byTank[key] = {
          tank: key,
          battles: 0,
          credits: 0,
          creditsN: 0,
          xp: 0,
          xpN: 0,
          minutes: 0,
          minutesN: 0,
        };
      const r = byTank[key];
      r.battles++;
      if (num(e.credits) != null) {
        r.credits += e.credits;
        r.creditsN++;
        creditsSum += e.credits;
        creditsN++;
        if (num(e.durationMin) > 0) {
          r.minutes += e.durationMin;
          r.minutesN++;
        }
      }
      if (num(e.xp) != null) {
        r.xp += e.xp;
        r.xpN++;
        xpSum += e.xp;
        xpN++;
      }
    });
    const rows = Object.values(byTank)
      .map((r) => ({
        tank: r.tank,
        battles: r.battles,
        // ПРЕНД-H230: «за бой» честен только при полном покрытии; битая/
        // неполная запись — null («—»), не среднее по валидным при battles=N.
        creditsPerBattle:
          r.creditsN && r.creditsN === r.battles ? Math.round(r.credits / r.creditsN) : null,
        xpPerBattle: r.xpN && r.xpN === r.battles ? Math.round(r.xp / r.xpN) : null,
        creditsBattles: r.creditsN,
        xpBattles: r.xpN,
        creditsPerMinute: null,
        _creditsWithMinutes: 0,
        _minutes: r.minutes,
      }))
      .sort((x, y) => (y.creditsPerBattle || 0) - (x.creditsPerBattle || 0));
    // Честный числитель кредитов/минуту: только бои с длительностью.
    const cpm = Object.create(null);
    list.forEach((e) => {
      // ПBB-230: длительность короче 30 секунд — не бой; кредиты/
      // минуту из 0,001 минуты не выдумываем.
      if (num(e.credits) != null && num(e.durationMin) >= 0.5 && e.durationMin <= 60) {
        const key = e.tank || 'Без танка';
        cpm[key] = cpm[key] || { credits: 0, minutes: 0 };
        cpm[key].credits += e.credits;
        cpm[key].minutes += e.durationMin;
      }
    });
    rows.forEach((r) => {
      const c = cpm[r.tank];
      const cpmValue = c && c.minutes > 0 ? Math.round(c.credits / c.minutes) : null;
      r.creditsPerMinute = cpmValue != null && cpmValue <= 1000000 ? cpmValue : null;
      delete r._creditsWithMinutes;
      delete r._minutes;
    });
    return {
      available: list.length > 0,
      battles: list.length,
      avgCredits: creditsN && creditsN === list.length ? Math.round(creditsSum / creditsN) : null,
      avgXp: xpN && xpN === list.length ? Math.round(xpSum / xpN) : null,
      creditsBattles: creditsN,
      xpBattles: xpN,
      rows: rows,
      note: 'Только распознанные/введённые бои; официальная статистика не меняется. Кредитов/минуту — лишь где известна длительность.',
    };
  }
  // ---------- №133: свой спарклайн временного ряда ----------
  function sparklineModel(values, width, height) {
    // ПAA5-230: явно заданные битые размеры — недоступно, а не
    // сегменты с отрицательными координатами.
    const badSize = (v) =>
      v != null && !(typeof v === 'number' && Number.isFinite(v) && v > 6 && v <= 10000);
    if (badSize(width) || badSize(height))
      return { available: false, segments: [], min: null, max: null };
    const w = width || 220;
    const h = height || 44;
    const pad = 3;
    const vals = (Array.isArray(values) ? values : []).map((v) =>
      typeof v === 'number' && Number.isFinite(v) ? v : null,
    );
    const present = vals.filter((v) => v != null);
    // ПГ: одна точка — доступна как точка (сегмент из одной пары),
    // а не «нет графика»; 0 точек — честно недоступна.
    if (present.length < 1) return { available: false, segments: [], min: null, max: null };
    const min = Math.min.apply(null, present);
    const max = Math.max.apply(null, present);
    // ПAA5-230: плоская серия 1e308 и диапазон [-1e308,1e308]
    // переполняли (v-min)/(max-min) в NaN; считаем в половинках,
    // плоская — честный центр.
    const ratio = (v) => (min === max ? 0.5 : (v / 2 - min / 2) / (max / 2 - min / 2));
    const segments = [];
    let cur = [];
    vals.forEach((v, idx) => {
      if (v == null) {
        if (cur.length) segments.push(cur);
        cur = [];
        return;
      }
      const x = vals.length === 1 ? w / 2 : pad + ((w - pad * 2) * idx) / (vals.length - 1);
      const y = pad + (h - pad * 2) * (1 - ratio(v));
      cur.push(Math.round(x * 10) / 10 + ',' + Math.round(y * 10) / 10);
    });
    if (cur.length) segments.push(cur);
    return {
      available: true,
      width: w,
      height: h,
      min: Math.min.apply(null, present),
      max: Math.max.apply(null, present),
      segments: segments.map((s) => s.join(' ')),
    };
  }
  // ---------- №134: контекстное меню (модель, без Electron) ----------
  function contextMenuModel(params, isDev) {
    const p = params || {};
    const items = [];
    const selection = String(p.selectionText || '').trim();
    if (selection) items.push({ id: 'copy-selection', label: 'Копировать выделенное' });
    if (p.isEditable) {
      items.push({ id: 'cut', label: 'Вырезать' });
      items.push({ id: 'paste', label: 'Вставить' });
      items.push({ id: 'select-all', label: 'Выделить всё' });
    }
    if (p.mediaType === 'image' && p.srcURL) {
      items.push({ id: 'copy-image', label: 'Копировать картинку' });
      items.push({ id: 'save-image', label: 'Сохранить картинку…' });
    }
    if (!items.length) items.push({ id: 'copy-page-stats', label: 'Копировать статистику экрана' });
    if (isDev) items.push({ id: 'inspect', label: 'Inspect (dev)' });
    return items;
  }
  // ---------- №132: валидация русского совета шлюза ----------
  function validateRussianAdvice(text, promptText) {
    const t = String(text || '').trim();
    if (t.length < 20 || t.length > 2000) return { ok: false, reason: 'length' };
    if (t.indexOf('*') >= 0 || t.indexOf('#') >= 0 || t.indexOf('`') >= 0)
      return { ok: false, reason: 'markup' };
    // ПBB-230: _курсив_ и ~~зачёркнуто~~ — тоже разметка.
    if (/_[^_\s][^_]*_|~~[^~]+~~/.test(t)) return { ok: false, reason: 'markup' };
    // ПАИК230: URL/домены/HTML в совете — выдумка, не совет.
    // ПBB-230: 'example . com' с пробелами — тот же домен.
    const squeezed = t.replace(/\s*\.\s*/g, '.').replace(/\s*:\s*\/\s*\//g, '://');
    if (
      /https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|ru|example|io|dev|gg|xyz|site|online|info|biz|me|tv)\b/i.test(
        squeezed,
      )
    )
      return { ok: false, reason: 'url' };
    if (/<\/?[a-z][^>]*>/i.test(t)) return { ok: false, reason: 'html' };
    const letters = t.replace(/[^A-Za-zА-Яа-яЁё]/g, '');
    if (!letters.length) return { ok: false, reason: 'no-letters' };
    const cyr = (t.match(/[А-Яа-яЁё]/g) || []).length;
    if (cyr / letters.length < 0.6) return { ok: false, reason: 'not-russian' };
    // Числа сверяются с промптом, когда он передан (коуч шлюза):
    // выдуманные 9999/99% не проходят. Формат тысяч «1 841» — одно
    // число. Малые целые 0–10 — счёт пунктов/боёв. Без промпта —
    // хотя бы неправдоподобный винрейт выше 75% отклоняется.
    var numRe = /-?\d{1,3}(?:[  ]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?/g;
    var nums = [];
    var m;
    while ((m = numRe.exec(t))) {
      nums.push({
        raw: m[0],
        value: Number(m[0].replace(/[  ]/g, '').replace(',', '.')),
        pct: t.charAt(m.index + m[0].length) === '%',
      });
    }
    if (typeof promptText === 'string' && promptText) {
      var allowed = {};
      var pm;
      var promptRe = /-?\d{1,3}(?:[  ]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?/g;
      while ((pm = promptRe.exec(promptText))) {
        var pv = Number(pm[0].replace(/[  ]/g, '').replace(',', '.'));
        allowed[pv] = true;
        allowed[Math.round(pv)] = true;
        if (pv >= 0 && pv <= 100) allowed[+(100 - pv).toFixed(2)] = true;
      }
      for (var i = 0; i < nums.length; i++) {
        var v = nums[i].value;
        if (Number.isInteger(v) && v >= 0 && v <= 10) continue;
        if (allowed[v]) continue;
        return { ok: false, reason: 'invented-number:' + nums[i].raw };
      }
    } else {
      for (var j = 0; j < nums.length; j++) {
        if (nums[j].pct && nums[j].value > 75)
          return { ok: false, reason: 'implausible-percent:' + nums[j].raw };
      }
    }
    return { ok: true, text: t };
  }
  // ---------- PNG-карточки (SVG, рендер существующим путём П4) ----------
  function cardSvg(title, subtitle, lines) {
    // ПBB-230: битые строки (null/не-массив) пропускаем, а не падаем.
    const rows = (Array.isArray(lines) ? lines : [])
      .filter((l) => Array.isArray(l))
      .slice(0, 8)
      .map((l, idx) => {
        const y = 168 + idx * 34;
        return (
          '<text x="48" y="' +
          y +
          '" fill="#9fb0c3" font-size="20">' +
          esc(l[0]) +
          '</text>' +
          '<text x="752" y="' +
          y +
          '" fill="#ffffff" font-size="22" font-weight="700" text-anchor="end">' +
          esc(l[1]) +
          '</text>'
        );
      })
      .join('');
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">' +
      '<rect width="800" height="450" fill="#141c28"/>' +
      '<text x="48" y="56" fill="#f5a623" font-size="20" font-weight="700">Blitz Stats</text>' +
      '<text x="48" y="102" fill="#ffffff" font-size="32" font-weight="700">' +
      esc(title) +
      '</text>' +
      '<text x="48" y="132" fill="#9fb0c3" font-size="18">' +
      esc(subtitle) +
      '</text>' +
      rows +
      '</svg>'
    );
  }
  function compareSvg(model) {
    const m = model && typeof model === 'object' ? model : compareModel({}, {});
    const me = m.me && typeof m.me === 'object' ? m.me : {};
    const opp = m.opp && typeof m.opp === 'object' ? m.opp : {};
    const fmtSigned = (v) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ru-RU') : '—';
    return cardSvg(
      (me.nickname || 'Игрок') + ' vs ' + (opp.nickname || 'Игрок'),
      'Сравнение игроков · официальные данные',
      (Array.isArray(m.rows) ? m.rows : [])
        .filter((r) => r && typeof r === 'object')
        .slice(0, 7)
        .map((r) => {
          // WN8 отрицательный печатается честно, fmtInt его резал в «—».
          const f = r.kind === 'pct' ? fmtPct : r.key === 'wn8' ? fmtSigned : fmtInt;
          return [r.label, f(r.me) + '  ·  ' + f(r.opp)];
        }),
    );
  }
  function recapSvg(model) {
    const m = model && typeof model === 'object' ? model : recapModel({});
    return cardSvg('Мой путь · ' + (m.nickname || 'Игрок'), m.periodLabel || '', [
      ['Лет в игре', m.yearsInGame == null ? '—' : String(m.yearsInGame).replace('.', ',')],
      ['Боёв', fmtInt(m.battles)],
      ['Винрейт', fmtPct(m.winrate)],
      ['Всего урона', fmtInt(m.totalDamage)],
      ['Средний урон', fmtInt(m.avgDamage)],
      [
        'Медалей',
        m.medalsOwned == null
          ? '—'
          : fmtInt(m.medalsOwned) + (m.medalsTotal ? ' / ' + fmtInt(m.medalsTotal) : ''),
      ],
      [
        'Лучший танк',
        m.bestTank
          ? (m.bestTank.name || 'Танк') + ' · ' + fmtInt(m.bestTank.battles) + ' боёв'
          : '—',
      ],
      ['Лучший бой (урон)', m.bestBattle ? fmtInt(m.bestBattle.damage) : fmtInt(m.recordDamage)],
    ]);
  }
  return {
    esc: esc,
    fmtInt: fmtInt,
    fmtPct: fmtPct,
    compareModel: compareModel,
    topTanksModel: topTanksModel,
    calendarModel: calendarModel,
    recapModel: recapModel,
    medalsModel: medalsModel,
    validateEconomyEntry: validateEconomyEntry,
    economyModel: economyModel,
    sparklineModel: sparklineModel,
    contextMenuModel: contextMenuModel,
    validateRussianAdvice: validateRussianAdvice,
    compareSvg: compareSvg,
    recapSvg: recapSvg,
    WEEKDAYS_RU: WEEKDAYS_RU,
  };
});
