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
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      // ПBB-230: только десятичная запись; '0x7d0' — не 2000 урона.
      const text = v.trim().replace(',', '.');
      if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text)) return null;
      const n = Number(text);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  function tsOf(r) {
    let t = num(r && r.ts);
    if (t == null && r && r.date) t = Date.parse(r.date);
    if (!Number.isFinite(t) || t <= 0) return null;
    // Unix-секунды (1.7e9) не должны молча становиться 1970 годом.
    if (t < 100000000000) t *= 1000;
    return t;
  }
  function dedupeRows(rows) {
    const seen = new Set();
    return (Array.isArray(rows) ? rows : []).filter((r) => {
      if (!r || typeof r !== 'object') return false;
      const id = r.arenaId == null || r.arenaId === '' ? null : String(r.arenaId);
      if (!id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  function cleanFeed(feed) {
    return dedupeRows(feed).filter((r) => tsOf(r) != null);
  }
  function sorted(feed, desc) {
    return cleanFeed(feed)
      .slice()
      .sort((a, b) => (desc ? tsOf(b) - tsOf(a) : tsOf(a) - tsOf(b)));
  }
  function round1(v) {
    return v == null ? null : Math.round(v * 10) / 10;
  }
  function aggregate(rows, deduped) {
    // ПРЕЗ-230: deduped — строки уже прошли cleanFeed/dedupe у вызывающего
    // (подмножество чистой ленты): повторный dedupe на каждый агрегат
    // стоил дороже самих сумм.
    const list = deduped ? rows : dedupeRows(rows);
    let wins = 0;
    let losses = 0;
    let draws = 0;
    const sums = { damage: 0, frags: 0, xp: 0, credits: 0 };
    const counts = { damage: 0, frags: 0, xp: 0, credits: 0 };
    let shots = 0;
    let hits = 0;
    let shotsInvalid = false;
    let survived = 0;
    let survivedN = 0;
    let duration = 0;
    let durationDamage = 0;
    let durationN = 0;
    for (const r of list) {
      if (r.result === 'win') wins++;
      else if (r.result === 'loss') losses++;
      else if (r.result === 'draw') draws++;
      for (const key of ['damage', 'frags', 'xp', 'credits']) {
        const v = num(r[key]);
        // ПBB-230: счётчики боя целые; 2,5 фрага — битые данные, не среднее.
        if (v != null && Number.isInteger(v) && (key === 'credits' || v >= 0)) {
          sums[key] += v;
          counts[key]++;
        }
      }
      const sh = num(r.shots);
      const hi = num(r.hits);
      const shOk = sh != null && Number.isInteger(sh) && sh >= 0;
      const hiOk = hi != null && Number.isInteger(hi) && hi >= 0;
      if (shOk && hiOk && hi > sh) shotsInvalid = true;
      if (shOk) {
        shots += sh;
        if (hiOk && hi <= sh) hits += hi;
      }
      if (typeof r.survived === 'boolean') {
        survivedN++;
        if (r.survived) survived++;
      }
      const dur = num(r.durationSecs);
      const dmg = num(r.damage);
      if (dur != null && dur > 0 && dmg != null && Number.isInteger(dmg) && dmg >= 0) {
        duration += dur;
        durationDamage += dmg;
        durationN++;
      }
    }
    const b = list.length;
    const known = wins + losses + draws;
    const avg = (key, digits) =>
      counts[key]
        ? digits
          ? round1(sums[key] / counts[key])
          : Math.round(sums[key] / counts[key])
        : null;
    return {
      battles: b,
      wins,
      losses,
      draws,
      unknownResults: b - known,
      knownResults: known,
      winrate: known ? round1((100 * wins) / known) : null,
      avgDamage: avg('damage'),
      avgFrags: avg('frags', 1),
      avgXp: avg('xp'),
      avgCredits: avg('credits'),
      accuracy: shots && !shotsInvalid ? round1((100 * hits) / shots) : null,
      survival: survivedN ? round1((100 * survived) / survivedN) : null,
      avgDurationSecs: durationN ? Math.round(duration / durationN) : null,
      damagePerMin: durationN && duration > 0 ? Math.round((durationDamage / duration) * 60) : null,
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
      const resultRu =
        { win: 'победа выиграл', loss: 'поражение проиграл', draw: 'ничья' }[r.result] || '';
      // ПBB-230: токен исхода матчится по полю исхода, а не подстрокой
      // всей строки: 'win' не находит карту Winter у поражения.
      const resultWords = [r.result].concat(resultRu.split(' ')).filter(Boolean);
      const resultTokens = [
        'win',
        'loss',
        'draw',
        'победа',
        'выиграл',
        'поражение',
        'проиграл',
        'ничья',
      ];
      const hay = [r.map, r.mode, r.roomType, r.tankName]
        .concat((Array.isArray(r.players) ? r.players : []).map((p) => p && (p.nickname || p.name)))
        .join(' ')
        .toLowerCase();
      // Префикс слова исхода ('побед', 'win') — тоже поиск по исходу;
      // 'winter' префиксом не является и ищется по карте как раньше.
      return tokens.every((t) =>
        t.length >= 2 && resultTokens.some((w) => w.startsWith(t))
          ? resultWords.some((w) => w.startsWith(t))
          : hay.includes(t),
      );
    });
    const key = { damage: 'damage', xp: 'xp', credits: 'credits', frags: 'frags' }[o.sort];
    if (key)
      rows = rows
        .slice()
        .sort(
          (a, b) =>
            (num(b[key]) == null ? -Infinity : num(b[key])) -
            (num(a[key]) == null ? -Infinity : num(a[key])),
        );
    const limit = Math.max(1, Math.min(200, Number(o.limit) || 50));
    return { rows: rows.slice(0, limit), total: rows.length, summary: aggregate(rows, true) };
  }
  function groupStats(feed, keyFn, minBattles, clean) {
    const map = new Map();
    for (const r of clean ? feed : cleanFeed(feed)) {
      const k = keyFn(r);
      if (k == null || k === '') continue;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    }
    return [...map.entries()]
      .map(([key, rows]) => Object.assign({ key }, aggregate(rows, true)))
      .filter((r) => r.battles >= (minBattles || 1))
      .sort((a, b) => b.battles - a.battles || (b.winrate || 0) - (a.winrate || 0));
  }
  function mapsModesClasses(feed, typeByTank) {
    const typeOf = (r) =>
      r.tankType || (typeByTank && (typeByTank[r.tankId] || typeByTank[String(r.tankId)])) || null;
    const clean = cleanFeed(feed);
    const combos = groupStats(
      clean,
      (r) =>
        r.map && r.mode && typeOf(r)
          ? r.map + ' · ' + r.mode + ' · ' + (TYPE_LABELS[typeOf(r)] || typeOf(r))
          : null,
      2,
      true,
    ).slice(0, 12);
    // Усадка к 50% (приор 20 боёв): 5/5 не бьёт 90/100 сырым винрейтом.
    const rankedMaps = groupStats(clean, (r) => r.map, 5, true)
      .filter((m) => m.knownResults >= 5)
      .map((m) =>
        Object.assign({}, m, {
          winrateShrunk: round1((100 * (m.wins + 10)) / (m.knownResults + 20)),
        }),
      )
      .sort((a, b) => b.winrateShrunk - a.winrateShrunk || b.knownResults - a.knownResults);
    return {
      maps: groupStats(clean, (r) => r.map, 1, true).slice(0, 12),
      modes: groupStats(clean, (r) => r.mode, 1, true).slice(0, 12),
      classes: groupStats(
        clean,
        (r) => {
          const t = typeOf(r);
          return t ? TYPE_LABELS[t] || t : null;
        },
        1,
        true,
      ),
      combos,
      bestMap: rankedMaps[0] || null,
      worstMap:
        rankedMaps.length > 1
          ? rankedMaps
              .slice()
              .reverse()
              .find((m) => m.key !== rankedMaps[0].key) || null
          : null,
    };
  }
  function periodVsCareer(feed, career, now) {
    const t = Number(now) || Date.now();
    const rows = cleanFeed(feed);
    const rawWr = career ? num(career.winrate) : null;
    const careerWr = rawWr != null && rawWr >= 0 && rawWr <= 100 ? rawWr : null;
    const rawDmg = career ? num(career.avgDamage) : null;
    const careerDmg = rawDmg != null && rawDmg >= 0 ? rawDmg : null;
    const past = rows.filter((r) => tsOf(r) <= t + 300000);
    return [7, 30, 90, 0].map((days) => {
      const part = days ? past.filter((r) => tsOf(r) >= t - days * 86400000) : past;
      const s = aggregate(part, true);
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
            bestDamage: (() => {
              // ПBB-230: Math.max(...300k) — RangeError по стеку.
              let best = null;
              for (const r of rows) {
                const v = num(r.damage);
                if (v != null && Number.isInteger(v) && v >= 0 && (best == null || v > best))
                  best = v;
              }
              return best;
            })(),
          },
          aggregate(rows, true),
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
  function styleTilt(feed, nowMs) {
    const asc = sorted(feed, false);
    const s = aggregate(asc, true);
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
    // ПРЕЗ-230: нужна только длина последней сессии — хвостовой скан
    // по разрыву >3ч вместо полного sessionArchive с агрегатами.
    let latestSessionBattles = 0;
    for (let i = asc.length - 1; i >= 0; i--) {
      if (i < asc.length - 1 && tsOf(asc[i + 1]) - tsOf(asc[i]) > 3 * 3600000) break;
      latestSessionBattles++;
    }
    const late = [];
    const early = [];
    // Поздние бои сессии — индекс >=10 внутри своей сессии (усталость/тильт).
    let idx = 0;
    for (let i = 0; i < asc.length; i++) {
      if (i && tsOf(asc[i]) - tsOf(asc[i - 1]) > 3 * 3600000) idx = 0;
      (idx >= 10 ? late : early).push(asc[i]);
      idx++;
    }
    let supportSum = 0;
    let supportDamage = 0;
    let supportN = 0;
    for (const r of asc) {
      const dmg = num(r.damage);
      const assisted = num(r.assisted);
      const blocked = num(r.blocked);
      if (dmg != null && dmg >= 0 && (assisted != null || blocked != null)) {
        supportDamage += dmg;
        supportSum += Math.max(0, assisted || 0) + Math.max(0, blocked || 0);
        supportN++;
      }
    }
    const support = supportN && supportDamage > 0 ? Math.min(10, supportSum / supportDamage) : null;
    const st = streaks(asc);
    const al = aggregate(afterLoss, true);
    const aw = aggregate(afterWin, true);
    const lateS = aggregate(late, true);
    const earlyS = aggregate(early, true);
    let tilt = 0;
    const reasons = [];
    const now = num(nowMs) != null ? num(nowMs) : Date.now();
    const stale = now - tsOf(asc[asc.length - 1]) > 24 * 3600000;
    if (!stale && st.currentLoss >= 3) {
      tilt += 35;
      reasons.push('серия поражений: ' + st.currentLoss);
    }
    if (
      !stale &&
      al.knownResults >= 5 &&
      aw.knownResults >= 5 &&
      al.winrate != null &&
      aw.winrate != null &&
      aw.winrate - al.winrate >= 10
    ) {
      tilt += 25;
      reasons.push('после поражения винрейт ниже на ' + round1(aw.winrate - al.winrate) + '%');
    }
    if (
      !stale &&
      lateS.knownResults >= 5 &&
      earlyS.knownResults >= 5 &&
      lateS.winrate != null &&
      earlyS.winrate != null &&
      earlyS.winrate - lateS.winrate >= 8
    ) {
      tilt += 25;
      reasons.push('поздние бои сессии слабее ранних');
    }
    if (!stale && latestSessionBattles >= 25) {
      tilt += 15;
      reasons.push('длинная текущая сессия: ' + latestSessionBattles + ' боёв');
    }
    const style =
      s.damagePerMin != null && s.damagePerMin >= 900
        ? 'Агрессивный темп'
        : support != null && support >= 0.35
          ? 'Командная поддержка'
          : s.survival != null && s.survival >= 50
            ? 'Осторожный, доживает до конца'
            : 'Сбалансированный';
    return {
      enough: true,
      battles: asc.length,
      summary: s,
      style,
      supportRatio: support == null ? null : round1(support * 100),
      streaks: st,
      afterLoss: al,
      afterWin: aw,
      lateSession: lateS,
      earlySession: earlyS,
      tiltRisk: Math.min(100, tilt),
      tiltReasons: reasons,
      stale,
      advice: stale
        ? 'Последний реплей старше суток: текущий тильт по старой серии не считаем.'
        : tilt >= 50
          ? 'Риск тильта высокий: перерыв 15–20 минут честнее следующего боя.'
          : tilt >= 25
            ? 'Есть признаки тильта: проверь последние бои перед продолжением.'
            : 'Признаков тильта по реплеям не видно.',
    };
  }
  function findNick(payload, names) {
    // Точная граница 05 <len> <ник UTF-8>: подстрока внутри чужого ника
    // (Play внутри PlayerX) владельцем не считается.
    for (const name of names) {
      if (!name) continue;
      let bytes;
      try {
        bytes = Array.from(new TextEncoder().encode(name));
      } catch {
        bytes = [];
        const encoded = unescape(encodeURIComponent(name));
        for (let i = 0; i < encoded.length; i++) bytes.push(encoded.charCodeAt(i) & 0xff);
      }
      if (!bytes.length || bytes.length > 255) continue;
      outer: for (let i = 0; i + 2 + bytes.length <= payload.length; i++) {
        if (payload[i] !== 5 || payload[i + 1] !== bytes.length) continue;
        for (let j = 0; j < bytes.length; j++) {
          if (payload[i + 2 + j] !== bytes[j]) continue outer;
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
    const deadEntities = new Set();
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
      // ПBB-230: отрицательное/нечисловое время пакета — мусор,
      // startAt=-5 и события до старта не выдумываем.
      if (!Number.isFinite(t) || t < 0) {
        off += 12 + len;
        continue;
      }
      if (t > endAt && t < 3600) endAt = t;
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
        if (prop === 3 && !deadEntities.has(entity)) {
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
          // ПBB-230: одна машина умирает один раз; ХП после смерти
          // (500 после 0) — не воскрешение и не вторая смерть.
          if (hp === 0) deadEntities.add(entity);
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
      // ПBB-230: урезание таймлайна раскрыто, потребитель не думает,
      // что видит весь бой.
      timelineTotal: timeline.length,
      timelineTruncated: timeline.length > 300,
      heatmap: { size: gridSize, bound, grids, points: points.length },
      note: 'Позиции врагов — только наблюдаемые в засвете; выстрелы по пакетам не восстанавливаются.',
    };
  }
  function battleCard(entry, feed) {
    if (!entry) return null;
    // ПBB-230: счётчики целые неотрицательные; неизвестное — null,
    // а не 0, невозможное (пробитий больше попаданий) — null, не clamp.
    const counter = (v) => {
      const n = num(v);
      return n != null && Number.isInteger(n) && n >= 0 ? n : null;
    };
    const nonNeg = (v) => {
      const n = num(v);
      return n != null && n >= 0 ? n : null;
    };
    const shots = counter(entry.shots);
    const hits = counter(entry.hits);
    const pens = counter(entry.penetrations);
    const dmg = counter(entry.damage);
    const sameTank = cleanFeed(feed).filter((r) => String(r.tankId) === String(entry.tankId));
    const selfIdx = sameTank.findIndex(
      (r) =>
        r === entry ||
        (entry.arenaId != null &&
          entry.arenaId !== '' &&
          String(r.arenaId) === String(entry.arenaId)) ||
        (tsOf(r) === tsOf(entry) &&
          num(r.damage) === num(entry.damage) &&
          r.result === entry.result),
    );
    if (selfIdx >= 0) sameTank.splice(selfIdx, 1);
    const mine = aggregate(sameTank);
    return {
      entry,
      hitlog: {
        shots,
        hits,
        penetrations: pens,
        frags: counter(entry.frags),
        damage: dmg,
        accuracy: shots && hits != null && hits <= shots ? round1((100 * hits) / shots) : null,
        penRate: hits && pens != null && pens <= hits ? round1((100 * pens) / hits) : null,
        damagePerPen: pens && dmg != null ? Math.round(dmg / pens) : null,
        blocked: nonNeg(entry.blocked),
        assisted: nonNeg(entry.assisted),
      },
      timeline: entry.stream && entry.stream.timeline ? entry.stream.timeline : [],
      heatmap: entry.stream ? entry.stream.heatmap : null,
      streamNote: entry.stream
        ? entry.stream.note
        : 'Поток боя появится после повторного импорта реплея.',
      tankAverage: mine,
      damageDelta: mine.avgDamage != null && dmg != null ? dmg - mine.avgDamage : null,
      teams: [1, 2].map((team) => ({
        team,
        players: (Array.isArray(entry.players) ? entry.players : [])
          .filter((p) => p.team === team)
          .slice()
          .sort(
            (a, b) =>
              (num(b.damage) == null ? -Infinity : num(b.damage)) -
              (num(a.damage) == null ? -Infinity : num(a.damage)),
          ),
      })),
    };
  }
  // ПСКАЛ3-230: аналитика ленты кэшируется по идентичности ленты +
  // сигнатуре (длина/суммы/крайние бои) и опциям: getState считает её
  // каждый broadcast, лента меняется только при импорте. now
  // округляется до минуты (периоды/тильт не зависят от секунд).
  const analyticsCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function feedSig(feed) {
    // ПBB-230: сигнатура по полям, которые аналитика реально читает.
    // Раньше мутация result win->loss / map A->B при тех же damage/ts
    // попадала в кэш и отдавала устаревшие цифры. Два независимых
    // 32-битных хэша по всем читаемым полям каждой строки.
    // ПРЕЗ-230 (U06): микс напрямую по значениям, без массива+join+
    // String на каждую строку и каждого игрока (9000 join на ленту
    // 600×14 стоили дороже самой аналитики). Чувствительность к тем
    // же полям сохранена; тип значения тоже различается.
    let h1 = 2166136261;
    let h2 = 5381;
    const mixCode = (c) => {
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2, 33) ^ c;
    };
    const mixVal = (v) => {
      if (v == null) {
        mixCode(0);
        return;
      }
      if (typeof v === 'number') {
        // Целые и дробные: младшие/старшие биты + масштаб для дробей.
        mixCode(1);
        mixCode(v | 0);
        mixCode(Math.floor(v / 4294967296) | 0);
        if (!Number.isInteger(v)) mixCode(Math.round((v - Math.floor(v)) * 1e9));
        return;
      }
      const str = typeof v === 'string' ? v : String(v);
      mixCode(2);
      for (let i = 0; i < str.length; i++) mixCode(str.charCodeAt(i));
      mixCode(3);
    };
    for (const r of feed) {
      if (!r || typeof r !== 'object') {
        mixCode(4);
        continue;
      }
      mixVal(r.arenaId);
      mixVal(r.ts);
      mixVal(r.date);
      mixVal(r.result);
      mixVal(r.map);
      mixVal(r.mode);
      mixVal(r.roomType);
      mixVal(r.tankId);
      mixVal(r.tankName);
      mixVal(r.tankType);
      mixVal(r.damage);
      mixVal(r.frags);
      mixVal(r.xp);
      mixVal(r.credits);
      mixVal(r.shots);
      mixVal(r.hits);
      mixVal(r.penetrations);
      mixVal(r.survived);
      mixVal(r.durationSecs);
      mixVal(r.assisted);
      mixVal(r.blocked);
      mixVal(r.stream?.timeline ? r.stream.timeline.length : null);
      mixVal(r.stream?.heatmap ? r.stream.heatmap.points : null);
      if (Array.isArray(r.players)) {
        mixCode(5);
        for (const pl of r.players) {
          mixVal(pl?.nickname || pl?.name);
          mixVal(pl?.team);
          mixVal(pl?.damage);
        }
      }
      mixCode(6);
    }
    return feed.length + '|' + (h1 >>> 0) + '|' + (h2 >>> 0);
  }
  function analytics(feed, opts) {
    const o = opts || {};
    let cacheKey = null;
    if (analyticsCache && Array.isArray(feed) && feed.length) {
      cacheKey =
        feedSig(feed) +
        '|' +
        (o.query || '') +
        '|' +
        (o.career
          ? [
              o.career.regularBattles,
              o.career.wins,
              o.career.damageDealt,
              // ПBB-230: periodVsCareer читает именно winrate/avgDamage.
              o.career.winrate,
              o.career.avgDamage,
            ].join(',')
          : '') +
        '|' +
        (o.typeByTank
          ? Object.entries(o.typeByTank)
              .map((e) => String(e[0]) + '=' + String(e[1]))
              .sort()
              .join(',')
          : '') +
        '|' +
        Math.floor((o.now || Date.now()) / 60000);
      const hit = analyticsCache.get(feed);
      if (hit && hit.key === cacheKey) return hit.result;
    }
    const rows = sorted(feed, true);
    const result = {
      total: rows.length,
      summary: aggregate(rows, true),
      history: searchHistory(rows, o.query || '', { limit: 50 }),
      mapsModesClasses: mapsModesClasses(rows, o.typeByTank),
      periods: periodVsCareer(rows, o.career, o.now),
      archive: sessionArchive(rows),
      styleTilt: styleTilt(rows, o.now),
      latestCard: rows.length ? battleCard(rows[0], rows) : null,
    };
    if (cacheKey) analyticsCache.set(feed, { key: cacheKey, result: result });
    return result;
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
