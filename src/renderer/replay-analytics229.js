// Blitz Stats 2.2.9: реплеи максимум — чистый модуль без DOM.
// Поток data.wotreplay (фрейминг доказан на корпусе 113 файлов):
// заголовок до '\n', далее пакеты u32 длина + u32 тип + f32 время +
// payload. Используем только доказанное: тип 17 старт, тип 10 позиции
// (entity, x/y/z на смещениях 12/16/20), тип 7 свойство 3 = ХП,
// тип 5 длинные пакеты создания машины содержат ник (05 <len> ник).
// Враги видны только в засвете — тепловая карта честно подписана
// «наблюдаемые позиции». Выстрелы по пакетам не выдумываем: хитлог —
// из итогов боя (выстрелы/попадания/пробития), таймлайн — старт,
// падения ХП и смерти. Всё остальное — агрегаты ленты реплеев.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReplayAnalytics229 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const TYPE_LABELS = {
    heavyTank: 'ТТ',
    mediumTank: 'СТ',
    lightTank: 'ЛТ',
    'AT-SPG': 'ПТ-САУ',
    SPG: 'САУ',
  };
  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function tsOf(r) {
    const t = num(r && r.ts) || (r && r.date ? Date.parse(r.date) : NaN);
    return Number.isFinite(t) && t > 0 ? t : null;
  }
  function cleanFeed(feed) {
    return (Array.isArray(feed) ? feed : []).filter(
      (r) => r && typeof r === 'object' && tsOf(r) != null,
    );
  }
  function sorted(feed, desc) {
    return cleanFeed(feed)
      .slice()
      .sort((a, b) => (desc ? tsOf(b) - tsOf(a) : tsOf(a) - tsOf(b)));
  }
  function round1(v) {
    return v == null ? null : Math.round(v * 10) / 10;
  }
  function aggregate(rows) {
    const list = Array.isArray(rows) ? rows : [];
    let wins = 0;
    let draws = 0;
    let damage = 0;
    let frags = 0;
    let xp = 0;
    let credits = 0;
    let creditsN = 0;
    let shots = 0;
    let hits = 0;
    let survived = 0;
    let survivedN = 0;
    let duration = 0;
    let durationN = 0;
    for (const r of list) {
      if (r.result === 'win') wins++;
      else if (r.result === 'draw') draws++;
      damage += num(r.damage) || 0;
      frags += num(r.frags) || 0;
      xp += num(r.xp) || 0;
      if (num(r.credits) != null) {
        credits += num(r.credits);
        creditsN++;
      }
      shots += num(r.shots) || 0;
      hits += Math.min(num(r.hits) || 0, num(r.shots) || 0);
      if (typeof r.survived === 'boolean') {
        survivedN++;
        if (r.survived) survived++;
      }
      if (num(r.durationSecs) > 0) {
        duration += num(r.durationSecs);
        durationN++;
      }
    }
    const b = list.length;
    return {
      battles: b,
      wins,
      draws,
      losses: b - wins - draws,
      winrate: b ? round1((100 * wins) / b) : null,
      avgDamage: b ? Math.round(damage / b) : null,
      avgFrags: b ? round1(frags / b) : null,
      avgXp: b ? Math.round(xp / b) : null,
      avgCredits: creditsN ? Math.round(credits / creditsN) : null,
      accuracy: shots ? round1((100 * hits) / shots) : null,
      survival: survivedN ? round1((100 * survived) / survivedN) : null,
      avgDurationSecs: durationN ? Math.round(duration / durationN) : null,
      damagePerMin: durationN && duration > 0 ? Math.round((damage / duration) * 60) : null,
    };
  }
  function searchHistory(feed, query, opts) {
    const o = opts || {};
    const tokens = String(query || '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    let rows = sorted(feed, true).filter((r) => {
      if (o.map && r.map !== o.map) return false;
      if (o.mode && r.mode !== o.mode) return false;
      if (o.result && r.result !== o.result) return false;
      if (o.tankId != null && String(r.tankId) !== String(o.tankId)) return false;
      if (!tokens.length) return true;
      const hay = [r.map, r.mode, r.roomType, r.tankName, r.result]
        .concat((Array.isArray(r.players) ? r.players : []).map((p) => p && (p.nickname || p.name)))
        .join(' ')
        .toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    const key = { damage: 'damage', xp: 'xp', credits: 'credits', frags: 'frags' }[o.sort];
    if (key) rows = rows.slice().sort((a, b) => (num(b[key]) || 0) - (num(a[key]) || 0));
    const limit = Math.max(1, Math.min(200, Number(o.limit) || 50));
    return { rows: rows.slice(0, limit), total: rows.length, summary: aggregate(rows) };
  }
  function groupStats(feed, keyFn, minBattles) {
    const map = new Map();
    for (const r of cleanFeed(feed)) {
      const k = keyFn(r);
      if (k == null || k === '') continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    }
    return [...map.entries()]
      .map(([key, rows]) => Object.assign({ key }, aggregate(rows)))
      .filter((r) => r.battles >= (minBattles || 1))
      .sort((a, b) => b.battles - a.battles || (b.winrate || 0) - (a.winrate || 0));
  }
  function mapsModesClasses(feed, typeByTank) {
    const typeOf = (r) =>
      r.tankType || (typeByTank && (typeByTank[r.tankId] || typeByTank[String(r.tankId)])) || null;
    const combos = groupStats(
      feed,
      (r) =>
        r.map && r.mode && typeOf(r)
          ? r.map + ' · ' + r.mode + ' · ' + (TYPE_LABELS[typeOf(r)] || typeOf(r))
          : null,
      2,
    ).slice(0, 12);
    return {
      maps: groupStats(feed, (r) => r.map).slice(0, 12),
      modes: groupStats(feed, (r) => r.mode).slice(0, 12),
      classes: groupStats(feed, (r) => {
        const t = typeOf(r);
        return t ? TYPE_LABELS[t] || t : null;
      }),
      combos,
      bestMap:
        groupStats(feed, (r) => r.map, 5)
          .slice()
          .sort((a, b) => (b.winrate || 0) - (a.winrate || 0))[0] || null,
      worstMap:
        groupStats(feed, (r) => r.map, 5)
          .slice()
          .sort((a, b) => (a.winrate || 0) - (b.winrate || 0))[0] || null,
    };
  }
  function periodVsCareer(feed, career, now) {
    const t = Number(now) || Date.now();
    const rows = cleanFeed(feed);
    const careerWr = career ? num(career.winrate) : null;
    const careerDmg = career ? num(career.avgDamage) : null;
    return [7, 30, 90, 0].map((days) => {
      const part = days ? rows.filter((r) => tsOf(r) >= t - days * 86400000) : rows;
      const s = aggregate(part);
      return Object.assign(
        {
          days: days || null,
          label: days ? days + ' дн.' : 'Все реплеи',
          winrateDelta: s.winrate != null && careerWr != null ? round1(s.winrate - careerWr) : null,
          avgDamageDelta: s.avgDamage != null && careerDmg != null ? s.avgDamage - careerDmg : null,
          enough: s.battles >= 20,
        },
        s,
      );
    });
  }
  function sessionArchive(feed, gapMs) {
    const gap = Number(gapMs) > 0 ? Number(gapMs) : 3 * 3600000;
    const asc = sorted(feed, false);
    const sessions = [];
    let cur = [];
    for (const r of asc) {
      if (cur.length && tsOf(r) - tsOf(cur[cur.length - 1]) > gap) {
        sessions.push(cur);
        cur = [];
      }
      cur.push(r);
    }
    if (cur.length) sessions.push(cur);
    return sessions
      .map((rows) =>
        Object.assign(
          {
            startedAt: tsOf(rows[0]),
            endedAt: tsOf(rows[rows.length - 1]),
            tanks: [...new Set(rows.map((r) => r.tankName).filter(Boolean))].slice(0, 6),
            bestDamage: Math.max(...rows.map((r) => num(r.damage) || 0)),
          },
          aggregate(rows),
        ),
      )
      .reverse()
      .slice(0, 30);
  }
  function streaks(asc) {
    let bestWin = 0;
    let bestLoss = 0;
    let curWin = 0;
    let curLoss = 0;
    for (const r of asc) {
      curWin = r.result === 'win' ? curWin + 1 : 0;
      curLoss = r.result === 'loss' ? curLoss + 1 : 0;
      bestWin = Math.max(bestWin, curWin);
      bestLoss = Math.max(bestLoss, curLoss);
    }
    return { bestWin, bestLoss, currentWin: curWin, currentLoss: curLoss };
  }
  function styleTilt(feed) {
    const asc = sorted(feed, false);
    const s = aggregate(asc);
    if (asc.length < 10) {
      return {
        enough: false,
        battles: asc.length,
        note: 'Профиль стиля появится после 10 импортированных реплеев.',
        summary: s,
      };
    }
    const afterLoss = [];
    const afterWin = [];
    for (let i = 1; i < asc.length; i++) {
      if (asc[i - 1].result === 'loss') afterLoss.push(asc[i]);
      else if (asc[i - 1].result === 'win') afterWin.push(asc[i]);
    }
    const sessions = sessionArchive(asc);
    const late = [];
    const early = [];
    // Поздние бои сессии — индекс >=10 внутри своей сессии (усталость/тильт).
    let idx = 0;
    for (let i = 0; i < asc.length; i++) {
      if (i && tsOf(asc[i]) - tsOf(asc[i - 1]) > 3 * 3600000) idx = 0;
      (idx >= 10 ? late : early).push(asc[i]);
      idx++;
    }
    const support =
      asc.reduce((a, r) => a + (num(r.assisted) || 0) + (num(r.blocked) || 0), 0) /
      Math.max(
        1,
        asc.reduce((a, r) => a + (num(r.damage) || 0), 0),
      );
    const st = streaks(asc);
    const al = aggregate(afterLoss);
    const aw = aggregate(afterWin);
    const lateS = aggregate(late);
    const earlyS = aggregate(early);
    let tilt = 0;
    const reasons = [];
    if (st.currentLoss >= 3) {
      tilt += 35;
      reasons.push('серия поражений: ' + st.currentLoss);
    }
    if (al.winrate != null && aw.winrate != null && aw.winrate - al.winrate >= 10) {
      tilt += 25;
      reasons.push('после поражения винрейт ниже на ' + round1(aw.winrate - al.winrate) + '%');
    }
    if (lateS.winrate != null && earlyS.winrate != null && earlyS.winrate - lateS.winrate >= 8) {
      tilt += 25;
      reasons.push('поздние бои сессии слабее ранних');
    }
    if (sessions[0] && sessions[0].battles >= 25) {
      tilt += 15;
      reasons.push('длинная текущая сессия: ' + sessions[0].battles + ' боёв');
    }
    const style =
      s.damagePerMin != null && s.damagePerMin >= 900
        ? 'Агрессивный темп'
        : support >= 0.35
          ? 'Командная поддержка'
          : s.survival != null && s.survival >= 50
            ? 'Осторожный, доживает до конца'
            : 'Сбалансированный';
    return {
      enough: true,
      battles: asc.length,
      summary: s,
      style,
      supportRatio: round1(support * 100),
      streaks: st,
      afterLoss: al,
      afterWin: aw,
      lateSession: lateS,
      earlySession: earlyS,
      tiltRisk: Math.min(100, tilt),
      tiltReasons: reasons,
      advice:
        tilt >= 50
          ? 'Риск тильта высокий: перерыв 15–20 минут честнее следующего боя.'
          : tilt >= 25
            ? 'Есть признаки тильта: проверь последние бои перед продолжением.'
            : 'Признаков тильта по реплеям не видно.',
    };
  }
  function findNick(payload, names) {
    for (const name of names) {
      if (!name) continue;
      const bytes = [];
      for (let i = 0; i < name.length; i++) bytes.push(name.charCodeAt(i) & 0xff);
      outer: for (let i = 0; i + bytes.length <= payload.length; i++) {
        for (let j = 0; j < bytes.length; j++) {
          if (payload[i + j] !== bytes[j]) continue outer;
        }
        return name;
      }
    }
    return null;
  }
  function parseStream(input, players, ownerName) {
    const d = input instanceof Uint8Array ? input : new Uint8Array(input || []);
    if (d.length < 64) return null;
    let off = -1;
    for (let i = 12; i < Math.min(d.length, 256); i++) {
      if (d[i] === 10) {
        off = i + 1;
        break;
      }
    }
    if (off < 0) return null;
    const view = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const teamByNick = {};
    const names = [];
    for (const p of Array.isArray(players) ? players : []) {
      const n = p && (p.nickname || p.name);
      if (n) {
        names.push(n);
        teamByNick[n] = p.team || null;
      }
    }
    if (ownerName && !names.includes(ownerName)) names.push(ownerName);
    const nickByEntity = {};
    const hpByEntity = {};
    const lastPosAt = {};
    const points = [];
    const timeline = [];
    let startAt = null;
    let endAt = 0;
    let packets = 0;
    let ownerEntity = null;
    while (off + 12 <= d.length && packets < 2000000) {
      const len = view.getUint32(off, true);
      const type = view.getUint32(off + 4, true);
      const t = view.getFloat32(off + 8, true);
      if (len > 1048576 || off + 12 + len > d.length) break;
      const pOff = off + 12;
      packets++;
      if (Number.isFinite(t) && t > endAt && t < 3600) endAt = t;
      if (type === 17 && startAt == null) {
        startAt = t;
        timeline.push({ t: round1(t), kind: 'start', label: 'Старт боя' });
      } else if (type === 5 && len > 100) {
        const entity = view.getUint32(pOff, true);
        if (!nickByEntity[entity]) {
          const nick = findNick(d.subarray(pOff, pOff + len), names);
          if (nick) {
            nickByEntity[entity] = nick;
            if (nick === ownerName) ownerEntity = entity;
          }
        }
      } else if (type === 10 && len >= 24) {
        const entity = view.getUint32(pOff, true);
        const x = view.getFloat32(pOff + 12, true);
        const z = view.getFloat32(pOff + 20, true);
        if (
          Number.isFinite(x) &&
          Number.isFinite(z) &&
          Math.abs(x) < 2000 &&
          Math.abs(z) < 2000 &&
          (lastPosAt[entity] == null || t - lastPosAt[entity] >= 1)
        ) {
          lastPosAt[entity] = t;
          points.push({ entity, x, z, t });
        }
      } else if (type === 7 && len >= 14) {
        const entity = view.getUint32(pOff, true);
        const prop = view.getUint32(pOff + 4, true);
        if (prop === 3) {
          const hp = view.getUint16(pOff + 12, true);
          const prev = hpByEntity[entity];
          if (prev != null && hp < prev) {
            const nick = nickByEntity[entity] || null;
            timeline.push({
              t: round1(t),
              kind: hp === 0 ? 'death' : 'hp',
              entity,
              nick,
              team: nick ? teamByNick[nick] || null : null,
              hpFrom: prev,
              hpTo: hp,
              damage: prev - hp,
              mine: entity === ownerEntity,
              label:
                hp === 0
                  ? 'Смерть: ' + (nick || 'машина')
                  : (entity === ownerEntity
                      ? 'Получен урон '
                      : 'Потеря ХП: ' + (nick || 'машина') + ' −') +
                    (prev - hp),
            });
          }
          hpByEntity[entity] = hp;
        }
      }
      off += 12 + len;
    }
    if (!packets) return null;
    const gridSize = 16;
    const grids = {
      mine: new Array(gridSize * gridSize).fill(0),
      allies: new Array(gridSize * gridSize).fill(0),
      enemies: new Array(gridSize * gridSize).fill(0),
      observed: new Array(gridSize * gridSize).fill(0),
    };
    let bound = 300;
    for (const p of points) bound = Math.max(bound, Math.abs(p.x), Math.abs(p.z));
    bound = Math.min(800, Math.ceil(bound / 50) * 50);
    const ownerTeam = ownerName ? teamByNick[ownerName] : null;
    for (const p of points) {
      const gx = Math.max(
        0,
        Math.min(gridSize - 1, Math.floor(((p.x + bound) / (2 * bound)) * gridSize)),
      );
      const gz = Math.max(
        0,
        Math.min(gridSize - 1, Math.floor(((p.z + bound) / (2 * bound)) * gridSize)),
      );
      const cell = gz * gridSize + gx;
      grids.observed[cell]++;
      const nick = nickByEntity[p.entity];
      if (p.entity === ownerEntity) grids.mine[cell]++;
      else if (nick && ownerTeam && teamByNick[nick] === ownerTeam) grids.allies[cell]++;
      else if (nick && ownerTeam && teamByNick[nick]) grids.enemies[cell]++;
    }
    timeline.sort((a, b) => a.t - b.t);
    return {
      packets,
      startAt: startAt == null ? null : round1(startAt),
      durationSecs: round1(endAt),
      ownerEntity,
      entities: Object.keys(nickByEntity).length,
      deaths: timeline.filter((e) => e.kind === 'death').length,
      timeline: timeline.slice(0, 300),
      heatmap: { size: gridSize, bound, grids, points: points.length },
      note: 'Позиции врагов — только наблюдаемые в засвете; выстрелы по пакетам не восстанавливаются.',
    };
  }
  function battleCard(entry, feed) {
    if (!entry) return null;
    const shots = num(entry.shots);
    const hits = num(entry.hits);
    const pens = num(entry.penetrations);
    const mine = aggregate(
      cleanFeed(feed).filter((r) => String(r.tankId) === String(entry.tankId)),
    );
    return {
      entry,
      hitlog: {
        shots,
        hits,
        penetrations: pens,
        frags: num(entry.frags) || 0,
        damage: num(entry.damage) || 0,
        accuracy: shots ? round1((100 * Math.min(hits || 0, shots)) / shots) : null,
        penRate: hits ? round1((100 * Math.min(pens || 0, hits)) / hits) : null,
        damagePerPen: pens ? Math.round((num(entry.damage) || 0) / pens) : null,
        blocked: num(entry.blocked),
        assisted: num(entry.assisted),
      },
      timeline: entry.stream && entry.stream.timeline ? entry.stream.timeline : [],
      heatmap: entry.stream ? entry.stream.heatmap : null,
      streamNote: entry.stream
        ? entry.stream.note
        : 'Поток боя появится после повторного импорта реплея.',
      tankAverage: mine,
      damageDelta: mine.avgDamage != null ? (num(entry.damage) || 0) - mine.avgDamage : null,
      teams: [1, 2].map((team) => ({
        team,
        players: (Array.isArray(entry.players) ? entry.players : [])
          .filter((p) => p.team === team)
          .slice()
          .sort((a, b) => (num(b.damage) || 0) - (num(a.damage) || 0)),
      })),
    };
  }
  function analytics(feed, opts) {
    const o = opts || {};
    const rows = sorted(feed, true);
    return {
      total: rows.length,
      summary: aggregate(rows),
      history: searchHistory(rows, o.query || '', { limit: 50 }),
      mapsModesClasses: mapsModesClasses(rows, o.typeByTank),
      periods: periodVsCareer(rows, o.career, o.now),
      archive: sessionArchive(rows),
      styleTilt: styleTilt(rows),
      latestCard: rows.length ? battleCard(rows[0], rows) : null,
    };
  }
  return {
    aggregate,
    searchHistory,
    groupStats,
    mapsModesClasses,
    periodVsCareer,
    sessionArchive,
    styleTilt,
    parseStream,
    battleCard,
    analytics,
    TYPE_LABELS,
  };
});
