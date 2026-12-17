// fingerprint-drift.js — weighted drift с историей, вынесено из
// fingerprint.js (ratchet ≤600): фабрика с инъекцией зависимостей,
// API fingerprint.js не меняется.
function createFingerprintDrift(deps) {
  const {
    DISK_ALT_CAP,
    HASH_RE,
    matchFingerprints,
    diskSetsIntersect,
    diskHashSet,
    isPlaceholderHash,
  } = deps; /* ПDH2346D16-ZKR01 */
  // ---------- 2.3.0 (П11, п.140): weighted drift с историей ----------
  // Советующая (advisory) оценка дрейфа железа поверх matchFingerprints:
  // решение о том же ПК по-прежнему принимает 2-of-3, drift ничего не
  // разрешает и не запрещает сам — он объясняет и предупреждает.
  // Веса: плата стабильнее диска, UUID меняется при перепрошивке BIOS,
  // fallback (MachineGuid) — самый слабый сигнал.
  const DRIFT_WEIGHTS = Object.freeze({ board: 0.4, disk: 0.35, uuid: 0.25, fallback: 0.1 });
  const DRIFT_NAMES = Object.freeze(['board', 'disk', 'uuid', 'fallback']);
  const DRIFT_HISTORY_CAP = 24;
  const DRIFT_DAY_MS = 24 * 60 * 60 * 1000;

  // JY06-230: бросающий геттер — отсутствующее значение, не throw.
  function safeField(o, k) {
    try {
      return o && typeof o === 'object' ? o[k] : undefined;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return undefined;
    }
  }
  function componentsOf(fp) {
    const c = safeField(fp, 'components');
    return c && typeof c === 'object' ? c : {};
  }
  // JY06-230: diskAlt с бросающим индексом не теряет остальные хэши.
  function safeAltHashes(alt, hashOrNull) {
    if (!Array.isArray(alt)) return null;
    const out = [];
    let len = 0;
    try {
      // JA25-230: cap скана ДО чтения элементов (реальный diskAlt
      // ≤8+1; 64 — запас на мусорные записи, не скан 5000).
      len = Math.min(alt.length >>> 0, 64);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    for (let i = 0; i < len; i++) {
      let v;
      try {
        v = alt[i];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        continue;
      }
      const h = hashOrNull(v, 'disk'); /* DH0106D17-ZLN22 */
      if (h && !out.includes(h)) out.push(h);
    }
    return out.sort().slice(0, DISK_ALT_CAP + 1);
  }

  // История отпечатков [{at, components}]: одинаковый подряд не
  // дублируется, кап по длине, сырых серийников здесь нет — только хэши.
  function appendFingerprintHistory(history, fingerprint, atMs) {
    // ПХВИД230: в истории только SHA-256 хэши (64 hex), сырые серийники
    // отбрасываются; записи из будущего не принимаются.
    // ПAN1-230: хэши в истории нормализуем в нижний регистр — смена
    // регистра не «смена железа» и не новая запись истории.
    const hashOrNull = (v, name) =>
      typeof v === 'string' &&
      /^[0-9a-f]{64}$/i.test(v) &&
      !(name && isPlaceholderHash && isPlaceholderHash(name, v)) /* DH0106D17-ZLN22 */
        ? v.toLowerCase()
        : null;
    const nowMs = Date.now();
    // JY06-230: снимок истории индекс-безопасно (бросающий геттер
    // элемента/at/components — пропуск записи, не throw).
    const rawHist = [];
    if (Array.isArray(history)) {
      let hLen = 0;
      try {
        hLen = Math.min(history.length >>> 0, 100000);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      for (let i = 0; i < hLen; i++) {
        let e;
        try {
          e = history[i];
        } catch (err) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(err);
          continue;
        }
        if (e && typeof e === 'object')
          rawHist.push({ at: safeField(e, 'at'), components: componentsOf(e) });
      }
    }
    // IV10-230: сначала валидные по времени и хвост, map только по нему.
    const validHist = rawHist.filter(
      (e) => Number.isFinite(e.at) && e.at > 0 && e.at <= nowMs + 60 * 1000 /* DH0106D17-ZLN57 */,
    );
    // IV10-230: хвост-200 quickselect'ом, без сортировки всех 50k.
    let tailHist = validHist;
    if (validHist.length > 200) {
      const arr = validHist.slice();
      const target = arr.length - 200;
      let lo = 0;
      let hi = arr.length - 1;
      while (lo < hi) {
        const pivot = arr[(lo + hi) >> 1].at;
        let i = lo;
        let j = hi;
        while (i <= j) {
          while (arr[i].at < pivot) i++;
          while (arr[j].at > pivot) j--;
          if (i <= j) {
            const t = arr[i];
            arr[i] = arr[j];
            arr[j] = t;
            i++;
            j--;
          }
        }
        if (target <= j) hi = j;
        else if (target >= i) lo = i;
        else break;
      }
      tailHist = arr.slice(target).sort((a, b) => a.at - b.at);
    }
    const list = tailHist.map((e) => {
      const c = {};
      for (const n of DRIFT_NAMES) c[n] = hashOrNull(safeField(e.components, n), n);
      // ПBR2-230: diskAlt в истории — добавление диска не событие дрейфа.
      // CS41-230: порядок diskAlt не событие — канонизируем сортировкой.
      const alt = safeAltHashes(safeField(e.components, 'diskAlt'), hashOrNull);
      if (alt) c.diskAlt = alt;
      return { at: e.at, components: c };
    });
    // DQ-F12-230: история всегда отсортирована по времени, соседние
    // одинаковые компоненты не дублируются (старая запись, вставленная
    // в середину, не ломает порядок и не плодит повтор).
    const finish = (rows) => {
      const sorted = rows.slice().sort((a, b) => a.at - b.at);
      const out = [];
      for (const row of sorted) {
        const prev = out[out.length - 1];
        const same =
          prev &&
          DRIFT_NAMES.every(
            (n) =>
              (prev.components || {})[n] === (row.components || {})[n] ||
              (!(prev.components || {})[n] && !(row.components || {})[n]),
          ) &&
          JSON.stringify((prev.components || {}).diskAlt || []) ===
            JSON.stringify((row.components || {}).diskAlt || []);
        if (!same) out.push(row);
      }
      return out.slice(-DRIFT_HISTORY_CAP);
    };
    const comps = {};
    const fpComps = componentsOf(fingerprint);
    for (const n of DRIFT_NAMES) comps[n] = hashOrNull(safeField(fpComps, n), n);
    const fpAlt = safeAltHashes(safeField(fpComps, 'diskAlt'), hashOrNull);
    if (fpAlt) comps.diskAlt = fpAlt;
    // JY05-230: пустой отпечаток не входит, но история всё равно
    // проходит finish: соседние дубли не сохраняются.
    if (!DRIFT_NAMES.some((n) => comps[n]) && !(comps.diskAlt && comps.diskAlt.length)) {
      return finish(list);
    }
    // JY11-230: явно заданное невалидное время (Infinity/строка/null)
    // — отказ, а не молчаливое «сейчас»; undefined — время сейчас.
    if (atMs !== undefined && !Number.isFinite(atMs)) return finish(list);
    const at = atMs === undefined ? nowMs : atMs;
    // ПAN1-230: время <=0 (epoch/отрицательное) — битая запись, не история.
    if (at <= 0 || at > nowMs + 60 * 1000) return finish(list); /* DH0106D17-ZLN57 */
    return finish(list.concat([{ at: at, components: comps }]));
  }

  // Скорость изменений по истории: события смены компонента (оба
  // значения известны и различны) за окно; норма — на 30 дней.
  function driftVelocity(history, nowMs, windowDays) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    // CS42-230: огромное окно не даёт Infinity в windowDays.
    // JY14-230: явное окно 0 — ноль, а не молчаливые 90; мусор/минус — 90.
    const wd = Number(windowDays);
    const winDays = windowDays == null || !Number.isFinite(wd) || wd < 0 ? 90 : Math.min(wd, 36500);
    const win = winDays * DRIFT_DAY_MS;
    // JY06-230: снимок истории безопасно, как в append.
    const rawList = [];
    if (Array.isArray(history)) {
      let hLen = 0;
      try {
        hLen = history.length >>> 0;
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      // DH0106D17-ZLN57: кап по времени после сортировки ниже, не по
      // позиции — свежая запись первой не отрезается. Скан ограничен.
      for (let i = 0; i < Math.min(hLen, 100000); i++) {
        let e;
        try {
          e = history[i];
        } catch (err) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(err);
          continue;
        }
        if (e && typeof e === 'object') {
          const c = componentsOf(e);
          const snap = {};
          for (const n of DRIFT_NAMES) snap[n] = safeField(c, n);
          snap.diskAlt = safeField(c, 'diskAlt');
          rawList.push({ at: safeField(e, 'at'), components: snap });
        }
      }
    }
    const sorted = rawList
      .filter((e) => Number.isFinite(e.at) && now - e.at <= win && e.at <= now + 60 * 1000)
      .sort((a, b) => a.at - b.at)
      .slice(-128); /* DH0106D17-ZLN57 */
    // JA27-230: записи в одну миллисекунду — один снимок (последний),
    // а не 9 событий и rapid/270 из дубликатов времени.
    const list = sorted.filter((e, i) => i === sorted.length - 1 || sorted[i + 1].at !== e.at);
    let events = 0;
    const eventTimes = [];
    const transitionTimes230 = new Set(); /* DH0106D17-ZLN56 один апгрейд — одно событие скорости */
    const perComponent = { board: 0, disk: 0, uuid: 0, fallback: 0 };
    for (let i = 1; i < list.length; i++) {
      for (const n of DRIFT_NAMES) {
        // ПBR2-230: диск — пересечение множеств с diskAlt, не primary.
        if (n === 'disk') {
          const diskInter230 = diskSetsIntersect(
            list[i - 1].components || {},
            list[i].components || {},
          );
          const diskGone230 =
            diskHashSet(list[i - 1].components || {}).size > 0 &&
            diskHashSet(list[i].components || {}).size === 0;
          if (diskInter230 === false || diskGone230) {
            /* DH0106D17-ZLN55 исчезновение — событие */
            events += 1;
            perComponent.disk += 1;
            eventTimes.push(list[i].at);
            transitionTimes230.add(list[i].at);
          }
          continue;
        }
        const a = (list[i - 1].components || {})[n];
        const b = (list[i].components || {})[n];
        // DQ-F13-230: сырые не-хэши — не события дрейфа (как weightedDrift).
        const aReal230 =
          typeof a === 'string' &&
          HASH_RE.test(a) &&
          !(isPlaceholderHash && isPlaceholderHash(n, a));
        const bReal230 =
          typeof b === 'string' &&
          HASH_RE.test(b) &&
          !(isPlaceholderHash && isPlaceholderHash(n, b));
        if (
          (aReal230 && bReal230 && a.toLowerCase() !== b.toLowerCase()) ||
          (aReal230 && !bReal230)
        ) {
          /* DH0106D17-ZLN55/ZLN22 */
          events += 1;
          perComponent[n] += 1;
          eventTimes.push(list[i].at);
          transitionTimes230.add(list[i].at);
        }
      }
    }
    const spanDays =
      list.length > 1 ? Math.max(1, (list[list.length - 1].at - list[0].at) / DRIFT_DAY_MS) : null;
    // ПBR2-230: кластер событий в скользящем окне 30 дней не разбавляется
    // старым первой записью истории.
    const uniqTimes230 = [...transitionTimes230].sort((a, b) => a - b);
    let cluster30 = 0;
    for (let i = 0; i < uniqTimes230.length; i++) {
      let c = 0;
      for (
        let j = i;
        j < uniqTimes230.length && uniqTimes230[j] - uniqTimes230[i] <= 30 * DRIFT_DAY_MS;
        j++
      )
        c++;
      if (c > cluster30) cluster30 = c;
    }
    const spanRate =
      spanDays == null ? null : (uniqTimes230.length / spanDays) * 30; /* DH0106D17-ZLN56 */
    return {
      events: events,
      perComponent: perComponent,
      windowDays: win / DRIFT_DAY_MS,
      changesPer30Days: spanRate == null ? null : +Math.max(spanRate, cluster30).toFixed(3),
      rapid: cluster30 >= 3 || (spanRate != null && uniqTimes230.length >= 3 && spanRate >= 3),
    };
  }

  // baseline/current — объекты отпечатка; history — прошлые снимки
  // (включая, возможно, baseline). score 0..1: доля веса совпавших
  // сравнимых компонентов; drift = 1 - score.
  function weightedDrift(baseline, current, history, nowMs) {
    // CS38-230: сравниваем только SHA-256 хэши; сырой серийник не stable.
    const onlyHash = (c) => {
      const out = { diskAlt: safeField(c, 'diskAlt') }; // JY06-230
      for (const n of DRIFT_NAMES) {
        const v = safeField(c, n);
        out[n] =
          typeof v === 'string' &&
          HASH_RE.test(v) &&
          !(isPlaceholderHash && isPlaceholderHash(n, v))
            ? v
            : null; /* ПDH2346D16-ZKR01 хэш заглушки дрейфу не stable */
      }
      return out;
    };
    const a = onlyHash(componentsOf(baseline));
    const b = onlyHash(componentsOf(current));
    let matchedWeight = 0;
    let comparableWeight = 0;
    const changed = [];
    const weakChanged = []; // GC10/BR07-230: fallback — слабый сигнал отдельно
    const missing = [];
    const coreComparableAny =
      ['board', 'uuid'].some((n) => a[n] && b[n]) || diskSetsIntersect(a, b) !== null;
    for (const n of DRIFT_NAMES) {
      // ПBR2-230: fallback вне знаменателя при сравнимом ядре (веса ядра
      // суммируются в 1; с fallback было 1.1 и watch при идеальном ядре).
      if (n === 'fallback' && coreComparableAny) {
        if (a[n] && b[n] && String(a[n]).toLowerCase() !== String(b[n]).toLowerCase())
          weakChanged.push(n);
        // JY03-230: равный fallback с обеих сторон — не missing.
        else if (!(a[n] && b[n]) && (a[n] || b[n])) missing.push(n);
        continue;
      }
      if (n === 'disk') {
        // ПРЕЗ-230: диск сравнивается пересечением множеств (diskAlt):
        // добавление диска — не дрейф железа.
        const diskMatch = diskSetsIntersect(a, b);
        if (diskMatch !== null) {
          comparableWeight += DRIFT_WEIGHTS.disk;
          if (diskMatch) matchedWeight += DRIFT_WEIGHTS.disk;
          else changed.push('disk');
        } else if (diskHashSet(a).size || diskHashSet(b).size) missing.push('disk');
        continue;
      }
      if (a[n] && b[n]) {
        comparableWeight += DRIFT_WEIGHTS[n];
        if (String(a[n]).toLowerCase() === String(b[n]).toLowerCase())
          matchedWeight += DRIFT_WEIGHTS[n];
        else changed.push(n);
      } else if (a[n] || b[n]) missing.push(n);
    }
    const score = comparableWeight > 0 ? matchedWeight / comparableWeight : null;
    const velocity = driftVelocity(history, nowMs);
    const match = matchFingerprints(baseline, current);
    let level = 'unknown';
    if (score != null) {
      // ПХВИД230: без сравнимого ядра (только fallback) или с пропавшим
      // ядром — не stable, как бы ни совпадал слабый сигнал.
      const coreComparable =
        ['board', 'uuid'].some((n) => a[n] && b[n]) || diskSetsIntersect(a, b) !== null;
      const coreMissing = missing.some((n) => n !== 'fallback');
      // JY04-230: идеальное совпадение при быстрой истории — watch
      // (предупреждение), а не rebind-likely при score=1/match=true.
      const perfect =
        score >= 0.999 &&
        coreComparable &&
        !coreMissing &&
        changed.length === 0 &&
        match.match; /* DH0106D17-ZLN55 */
      level = perfect
        ? velocity.rapid
          ? 'watch'
          : 'stable'
        : score >= 0.6 && !velocity.rapid
          ? 'watch'
          : 'rebind-likely';
      if (!coreComparable && level === 'stable') level = 'watch';
    }
    return {
      score: score == null ? null : +score.toFixed(6),
      drift: score == null ? null : +(1 - score).toFixed(6),
      changed: changed,
      weakChanged: weakChanged,
      missing: missing,
      comparableWeight: +comparableWeight.toFixed(6),
      velocity: velocity,
      level: level,
      // Итоговое «тот же ПК» — только правило 2-of-3, не drift.
      match: match.match,
      matchReason: match.reason,
      advisory: true,
    };
  }

  return { DRIFT_WEIGHTS, weightedDrift, driftVelocity, appendFingerprintHistory };
}
module.exports = { createFingerprintDrift };
